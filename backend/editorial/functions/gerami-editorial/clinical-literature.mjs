import {allTopics} from './catalog.mjs';
import {boundedBytes} from './bounded-bytes.mjs';

const catalog = new Map(allTopics().map(topic => [topic.source_id, topic.child.en]));
const aliases = {
 'cardio-acs': ['acute coronary syndrome', 'myocardial infarction'],
 'cardio-ecg': ['electrocardiography', 'electrocardiogram'],
 'cardio-arrhythmia': ['bradycardia', 'atrioventricular block'],
 'cardio-svt': ['supraventricular tachycardia'],
 'crit-vent': ['mechanical ventilation'],
 'endo-obesity': ['obesity'],
 'gi-esophagus': ['achalasia', 'eosinophilic esophagitis'],
 'gi-mafld': ['metabolic dysfunction-associated steatotic liver disease', 'MASLD'],
 'gi-mesenteric-ischemia': ['mesenteric ischemia'],
 'heme-iron-anemia': ['iron deficiency anemia', 'iron deficiency anaemia'],
 'heme-lung-cancer': ['lung cancer'],
 'nephro-dialysis': ['hemodialysis', 'peritoneal dialysis'],
 'nephro-stone': ['kidney stones', 'urolithiasis'],
 'rheum-gout': ['gout', 'calcium pyrophosphate deposition'],
 'rheum-spa': ['spondyloarthritis']
};

const endpoint = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const eligibleType = /^(?:Practice Guideline|Guideline|Consensus Development Conference(?:, NIH)?)$/i;
const ageRestricted = /\b(?:p[aæ]?ediatric\w*|paediatric\w*|child(?:ren|hood)?|adolescen\w*|neonat\w*|newborns?|infants?|pregnan\w*)\b/i;
const ineligibleTitle = /\b(?:protocol|withdrawn|retraction|retracted|erratum|corrigendum|commentary|editorial|executive summary of research)\b/i;
const decision = /\b(?:(?:we|panel|committee|task force|USPSTF) (?:strongly |conditionally )?(?:recommends?|suggests?)(?!ations)|(?:should|must) (?:not )?(?:be |undergo|receive|avoid|use|start|continue|stop|consider|have|offer|monitor)|(?:is|are) (?:not |strongly |conditionally )?(?:recommended|suggested|contraindicated)|recommend(?:ed|s)? against)\b/i;
const clinicalAction = /\b(?:screen\w*|diagnos\w*|test\w*|initiat\w*|assess\w*|monitor\w*|evaluat\w*|treat\w*|therap\w*|medication\w*|surger\w*|surgic\w*|intervention\w*|dose\w*|dosing|prescrib\w*|measur\w*|imag\w*|biops\w*|anticoagula\w*|antibiotic\w*|transfus\w*|referr\w*|management|administration)\b/i;
const notGuidance = /\b(?:further (?:research|studies|trials)|future (?:studies|research)|implementation research|methodolog\w*|search strateg\w*|databases?|Delphi|PICO|consensus was reached|guidelines? (?:aim|provide|present)|recommendations? (?:address|cover|were developed|were based)|research is needed)\b/i;
const dependent = /^(?:however|except|unless|nevertheless|this does not|this recommendation|the exception|an exception|in contrast|but\b|caution|these recommendations)/i;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', {granularity:'sentence'}) : null;

function cleanText(text) {
 return text.replace(/<h[1-6][^>]*>([^<>]+)<\/h[1-6]>/gi, ' $1: ')
  .replace(/<\/?[a-z][\w-]*(?:\s+[^<>]*?)?\/?>/gi, ' ').replace(/&(?:lt|gt|amp|nbsp|quot|apos|le|ge);/gi, entity =>
  ({'&lt;':'<','&gt;':'>','&amp;':'&','&nbsp;':' ','&quot;':'"','&apos;':"'",'&le;':'≤','&ge;':'≥'}[entity.toLowerCase()]))
  .replace(/\s+/g,' ').trim();
}

function phrasesFor(topic) {
 const label = catalog.get(topic?.source_id);
 if (!label || ageRestricted.test(label)) return [];
 if (aliases[topic.source_id]) return aliases[topic.source_id];
 return label.replace(/\([^)]*\)/g,'').split(/\s+and\s+|[,;]/i)
  .map(term => term.replace(/^(?:approach to|principles of|disorders of)\s+/i,'').trim())
  .filter(term => term.length >= 4 && /^[\p{L}\p{N} –/-]+$/u.test(term) && !/^(?:treatment|management|disease|complications|other|related|their|common|physiology|classification)\b/i.test(term)).slice(0,3);
}

const normalize = text => ' '+text.toLowerCase().replace(/[-–]/g,' ').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim()+' ';
const includesTopic = (text,terms) => terms.some(term => normalize(text).includes(normalize(term)));
const corrections = row => row.commentCorrectionList?.commentCorrection || [];

function recommendations(row, terms, minYear, today) {
 const types = row.pubTypeList?.pubType || [];
 const title = cleanText(String(row.title || ''));
 const date = String(row.firstPublicationDate || '');
 if (row.source !== 'MED' || !/^\d{1,9}$/.test(row.pmid) || row.language !== 'eng' ||
     !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < minYear+'-01-01' || date > today ||
     !types.some(type => eligibleType.test(type)) || types.some(type => /retract|erratum|comment|editorial/i.test(type)) ||
     row.isRetracted === 'Y' || ineligibleTitle.test(title) || title.length > 240 || !includesTopic(title,terms) ||
     corrections(row).some(link => /retract|expression of concern|update in|republished in|erratum in|corrected and republished/i.test(link.type))) return null;

 const abstract = row.abstractText;
 if (typeof abstract !== 'string' || abstract.length > 18000) return null;
 // Some core records concatenate structured labels and their first word (e.g. ".PopulationAdults").
 const text = cleanText(abstract).replace(/(?:^|(?<=[.!?]))(Population|Importance|Objective|Evidence assessment|Recommendations?|Results|Methods|Conclusions?)(?=[A-Z])/g, ' $1: ').trim();
 const headings = (row.meshHeadingList?.meshHeading || []).map(h => h.descriptorName || '').join(' ');
 const adult = /\b(?:adults?|elderly|older people|older patients)\b/i.test(title+' '+text) || /\b(?:adult|aged)\b/i.test(headings);
 if (!adult || ageRestricted.test(title+' '+text+' '+headings)) return null;

 // A later caveat can reverse an otherwise sound recommendation. Never clip a sentence or orphan the caveat.
 const population = text.match(/(?:^|[.!?]\s+)population:?\s+(.+?)(?=\s+(?:evidence assessment|recommendations?|methods?|findings|results|conclusions?)[:\s]|$)/i)?.[1]?.trim();
 const sentences = Array.from(segmenter.segment(text), item => item.segment.trim());
 for (let i=0; i<sentences.length; i++) {
  let statement = sentences[i].replace(/^(?:recommendations?|conclusions?|results|interpretation)\s*[:.]?\s+/i,'');
  if (!decision.test(statement) || !clinicalAction.test(statement) || notGuidance.test(statement) ||
      !includesTopic(statement,terms) || dependent.test(statement) || /\b(?:these patients|this population|this subgroup|in this setting)\b/i.test(statement) || !/[.!?]$/.test(statement)) continue;
  while (i+1 < sentences.length && dependent.test(sentences[i+1])) statement += ' '+sentences[++i];
  if (population && !statement.includes(population)) statement = population+' '+statement;
  const words = statement.split(/\s+/).length;
  if (words < 10 || words > 55 || statement.length > 480 || /&#?\w+;|https?:|<\/?[a-z]/i.test(statement)) continue;
  return {id:'pubmed-'+row.pmid, title, url:'https://pubmed.ncbi.nlm.nih.gov/'+row.pmid+'/', statements:[statement]};
 }
 return null;
}

export async function lookupClinicalGuidance(topic, {remote=fetch, signal}={}) {
 const terms = phrasesFor(topic);
 if (!segmenter || !terms.length || signal?.aborted) return [];
 const today = new Date().toISOString().slice(0,10), minYear = Number(today.slice(0,4))-5;
 const title = terms.map(term => 'TITLE:"'+term+'"').join(' OR ');
 const query = 'SRC:MED AND ('+title+') AND (PUB_TYPE:"Practice Guideline" OR PUB_TYPE:"Guideline" OR PUB_TYPE:"Consensus Development Conference") AND FIRST_PDATE:['+minYear+'-01-01 TO '+today+'] sort_date:y';
 const url = new URL(endpoint);
 url.search = new URLSearchParams({query,format:'json',resultType:'core',pageSize:'4'}).toString();
 try {
  const timeout = AbortSignal.timeout(4500);
  const response = await remote(url.href,{redirect:'error',headers:{Accept:'application/json'},signal:signal?AbortSignal.any([signal,timeout]):timeout});
  const payload = JSON.parse(new TextDecoder().decode(await boundedBytes(response,300000)));
  const rows = (payload.resultList?.result || []).slice(0,4).sort((a,b)=>String(b.firstPublicationDate).localeCompare(String(a.firstPublicationDate)));
  const obsolete = new Set(rows.flatMap(row=>corrections(row).filter(link=>/^(?:update of|corrected and republished from)$/i.test(link.type)).map(link=>link.id)));
  for (const row of rows) {
   if (obsolete.has(row.pmid)) continue;
   const result = recommendations(row,terms,minYear,today);
   if (result) return [result];
  }
 } catch { /* Optional evidence. A failed search is never a citation. */ }
 return [];
}
