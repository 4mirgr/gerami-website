import {sourceTopic} from './catalog.mjs';

export const plain = value => String(value || '').replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
const branding = /\b(?:logos?|icons?|emblems?|badges?|favicons?|logotypes?|wordmarks?|wallpapers?|book covers?)\b|لوگو|آیکون|نشان(?:واره| تجاری)|پوستر تبلیغاتی/iu;
export const isBrand = value => branding.test(plain(value).replace(/[_-]/g, ' '));
const words = text => plain(text).normalize('NFKC').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/oedema/g,'edema').replace(/haem/g,'hem').replace(/aemia/g,'emia').replace(/ischaem/g,'ischem').match(/[\p{L}\p{N}]+/gu) || [];
const normalized = text => ' ' + words(text).map(w => /^[a-z]{4,}s$/.test(w) && !w.endsWith('ss') ? w.slice(0,-1) : w).join(' ') + ' ';
const includes = (text, phrase) => text.includes(normalized(phrase));
const nonClinical = /\b(?:portraits?|ceremon(?:y|ies)|football|fundrais\w*|awareness (?:campaign|day)|conferences?|posters?|advertisements?|book covers?|swimming strokes?|brush strokes?|shock absorbers?)\b/i;
export const unsuitableImage = text => isBrand(text) || nonClinical.test(plain(text).replace(/[_-]/g,' '));
const generic = new Set(words('بیمار بیماران بیماری بیماریهای بالینی درمان مراقبت در برای درباره های این آن که با به است شده شود دارد اگر چه کنیم چرا باید شده های یک روش تصویر نمای دکتر نیاز مشکل نشان حاد مزمن بررسی پزشکی برای نکته دیگر مورد پس health care disease clinical patient with from test tests image management when treatment evaluation approach acute chronic medical syndrome disorder the and for photograph view photography diagram reading classification disorders assessment physiology principles complications common interpreting forms types other'));

// Only fixed clinical vocabulary and public taxonomy labels leave the service in search queries.
const conditions = [
 ['hyperkalemia','هایپرکالمی','هیپرکالمی'], ['hypokalemia','هیپوکالمی'], ['hyponatremia','هیپوناترمی'],
 ['pulmonary embolism','آمبولی ریه','آمبولی ریوی'], ['deep vein thrombosis','DVT','ترومبوز ورید عمقی'],
 ['cardiac tamponade','تامپوناد'], ['pericardial effusion','افیوژن پریکارد'], ['pericarditis','پریکاردیت'],
 ['atrial fibrillation','AFib','AF','فیبریلاسیون دهلیزی'], ['atrioventricular block','AV block','بلوک دهلیزی بطنی'],
 ['ventricular tachycardia','VT','تاکی کاردی بطنی'], ['torsades de pointes','تورساد'], ['myocardial infarction','STEMI','سکته قلبی','انفارکتوس میوکارد'],
 ['heart failure','نارسایی قلبی','نارسایی قلب'], ['pulmonary edema','ادم ریه','ادم ریوی'],
 ['pulmonary hypertension','پرفشاری خون ریوی','فشار خون ریوی'], ['pneumothorax','پنوموتوراکس'], ['pneumonia','پنومونی'],
 ['sleep apnea','آپنه خواب','آپنه انسدادی'], ['asthma','آسم'], ['chronic obstructive pulmonary disease','COPD'],
 ['acute kidney injury','AKI','acute renal failure','آسیب حاد کلیه'], ['chronic kidney disease','CKD','بیماری مزمن کلیه'],
 ['nephrotic syndrome','سندرم نفروتیک'], ['hemodialysis','همودیالیز'], ['urinary obstruction','hydronephrosis','هیدرونفروز'],
 ['ascites','آسیت'], ['cirrhosis','سیروز'], ['gastrointestinal bleeding','خونریزی گوارشی'], ['varices','واریس مری'],
 ['diabetic ketoacidosis','DKA','کتواسیدوز دیابتی'], ['hypoglycemia','هیپوگلیسمی'], ['thyrotoxicosis','تیروتوکسیکوز'],
 ['iron deficiency anemia','آنمی فقر آهن','کم خونی فقر آهن'], ['sickle cell','داسی شکل'], ['schistocytes','شیستوسیت'],
 ['neutropenia','نوتروپنی'], ['acute myeloid leukemia','AML','لوسمی میلوئید حاد'],
 ['gout','نقرس'], ['septic arthritis','آرتریت سپتیک'], ['rheumatoid arthritis','آرتریت روماتوئید'],
 ['ischemic stroke','سکته ایسکمیک'], ['meningitis','مننژیت'], ['tuberculosis','TB','سل ریوی']
];
const interventions = [
 ['metered dose inhaler','inhaler','اسپری','استنشاقی','سالبوتامول','salbutamol','albuterol','bronchodilator'],
 ['spirometry','اسپیرومتری','اسپیرومتر','FEV1','spirometer'], ['peak flow','اوج جریان','پیک فلو'],
 ['creatinine','کراتینین','eGFR','glomerular filtration'], ['swallowing','بلع','videofluoroscopy','ویدئوفلوروسکوپی'],
 ['blood pressure measurement','blood pressure','فشار خون','sphygmomanometer','ABPM','HBPM','اندازه گیری فشارخون'],
 ['paracentesis','پاراسنتز'], ['thoracentesis','توراسنتز'], ['pacemaker','ضربان ساز','پیس میکر'],
 ['insulin','انسولین'], ['warfarin','وارفارین'], ['heparin','هپارین'], ['furosemide','فوروزماید'],
 ['naloxone','نالوکسان'], ['mechanical ventilation','تهویه مکانیکی','ونتیلاتور'], ['cardioversion','کاردیوورژن'], ['anticoagulant','anticoagulation','آنتی کوآگولاسیون'], ['capnography','کاپنوگرافی'], ['continuous positive airway pressure','CPAP','سی پپ'], ['peripheral blood smear','اسمیر خون محیطی','لام خون محیطی']
];
// Common imaging/examination methods need a disease or a more specific article subject alongside them.
const modalities = [['ultrasound','سونوگرافی'],['electrocardiogram','ECG','EKG','electrocardiography','نوار قلب'],['echocardiography','اکوکاردیوگرافی'],['radiograph','رادیوگرافی','x ray'],['endoscopy','آندوسکوپی','اندوسکوپی']];
const glossary = [...conditions,...interventions,...modalities];

function catalogGroups(id) {
 if (!id) return [];
 const {child} = sourceTopic(id);
 const phrases = [...(child.image_queries || []), ...child.en.replace(/\([^)]*\)/g,'').split(/\s+(?:and|or)\s+|[:,/]/i)]
  .map(s => s.trim().replace(/^(?:approach to|principles of|types of|other forms of|other|interpreting the) /i,''))
  .filter(s => s && words(s).some(w=>!generic.has(w)));
 return [...new Set(phrases)].map((s, i) => {
  const aliases = glossary.find(group => group.some(alias => normalized(alias) === normalized(s))) || [];
  return [...new Set([s,...aliases,...(i===0 ? [child.fa,child.id.replace(/-/g,' ')] : [])])];
 });
}

export function coverSubject(copy={}, topic) {
 const title = normalized(copy.title), summary = normalized(copy.summary);
 const mentioned = group => group.some(w=>includes(title,w)) ? 2 : group.some(w=>includes(summary,w)) ? 1 : 0;
 const catalog = catalogGroups(topic);
 const clinical = [...conditions,...interventions];
 // Prefer the subject named in the title. A comorbidity mentioned in the summary is a much weaker signal.
 const titleGroups = clinical.filter(group => mentioned(group)===2);
 const catalogTitle = catalog.filter(group => mentioned(group)===2);
 const summaryGroups = clinical.filter(group => mentioned(group)===1);
 const methods = modalities.filter(mentioned);
 const anchor = [titleGroups,catalogTitle,summaryGroups,catalog,methods].find(groups=>groups.length) || [];
 if(anchor.some(group=>group[0]==='pulmonary hypertension')){
  const bloodPressure=anchor.findIndex(group=>group[0]==='blood pressure measurement');
  if(bloodPressure!==-1)anchor.splice(bloodPressure,1);
 }
 const queries = [];
 // Try a bedside finding or modality in context, the most specific subject, then a different clinical angle.
 if(methods.length && anchor.length && !methods[0].some(term=>includes(normalized(anchor[0][0]),term)))queries.push(anchor[0][0]+' '+methods[0][0]);
 const terms = [...new Set(anchor.map(g=>g[0]))];
 queries.push(...terms.slice(0,2));
 for (const group of anchor) {
  const synonym=group.slice(1).find(w=>/^[a-z][a-z -]{3,}$/i.test(w) && normalized(w)!==normalized(group[0]));
  if(synonym)queries.push(synonym);
 }
 const lexical = new Set(words(copy.title).filter(w=>w.length>=3&&!generic.has(w)));
 return {anchor, methods, lexical, queries:[...new Set(queries)].slice(0,3)};
}

export function subjectScore(option,subject) {
 const label=normalized(option.label), description=normalized(option.provenance?.description);
 const matches=group=>group.some(w=>includes(label,w)) ? 3 : group.some(w=>includes(description,w)) ? 1 : 0;
 const anchorScore=Math.max(0,...subject.anchor.map(matches));
 const titleTerms=words(option.label).filter(w=>subject.lexical.has(w));
 const overlap=new Set(titleTerms).size;
 // A shared modality, an incidental paragraph mention or a generic specialty is insufficient.
 if(subject.anchor.length ? !anchorScore : overlap<2)return 0;
 return anchorScore*8 + overlap*2 + subject.methods.filter(matches).length;
}

export function matchesQuery(text,query) {
 const evidence=normalized(text);
 // Polysemous catalog terms need direct medical context outside the search query itself.
 if(query.toLowerCase()==='stroke' && !/\b(?:cerebr\w*|brain|ischemi\w*|hemorrhag\w*|infarct\w*|neurolog\w*)\b/.test(evidence))return false;
 if(query.toLowerCase()==='shock' && !/\b(?:septic|cardiogenic|obstructive|anaphylac\w*|hypovol\w*|circulator\w*)\b/.test(evidence))return false;
 if(includes(evidence,query))return true;
 const group=glossary.find(g=>g.some(w=>normalized(w)===normalized(query)));
 if(group?.some(w=>includes(evidence,w)))return true;
 // Preserve meaningful terms, including acute/chronic qualifiers, but allow inflection,
 // punctuation and extra words between terms. Alternatives are checked separately.
 const tokens=words(query).filter(w=>!['of','and','the','for','clinical','medical','view','photograph'].includes(w));
 return tokens.length>0 && tokens.some(w=>!generic.has(w)) && tokens.every(w=>includes(evidence,w));
}

export function samePicture(a,b){
 if(a.sha256 && a.sha256===b.sha256 || a.url && a.url===b.url)return true;
 const left=a.provenance||{},right=b.provenance||{};
 if(left.source && left.source===right.source || left.original_sha1 && left.original_sha1===right.original_sha1)return true;
 const identity=o=>normalized(o.label).trim().replace(/\b(file|jpe?g|png|cropped|crop|resized|retouched|copy|edited|version|thumbnail|thumb)\b/g,' ').replace(/(?:^|\s)[0-9]+(?:px)?(?=\s|$)/g,' ').replace(/\s+/g,' ').trim();
 return !!identity(a) && identity(a)===identity(b);
}
