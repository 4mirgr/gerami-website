import assert from 'node:assert/strict';
import {lookupClinicalGuidance} from '../backend/editorial/functions/gerami-editorial/clinical-literature.mjs';

const topic = {source_id:'rheum-gout', child:{en:'PRIVATE user-provided text'}};
const year = new Date().getUTCFullYear()-1;
const statement = 'We recommend monitoring adults with gout who are receiving urate-lowering therapy, taking kidney function into account.';
const exception = 'However, this does not apply during acute kidney injury.';
const base = {
 id:'99991', pmid:'99991', source:'MED', language:'eng', firstPublicationDate:year+'-04-04',
 title:'Clinical practice guideline on the management of gout in adults',
 pubTypeList:{pubType:['Journal Article','Practice Guideline']}, abstractText:'<h4>Recommendations</h4>'+statement+' '+exception
};
const returned = rows => Response.json({resultList:{result:rows}});
const lookup = rows => lookupClinicalGuidance(topic,{remote:async()=>returned(rows)});
const [doc] = await lookupClinicalGuidance(topic,{remote:async(url, options)=>{
 const request = new URL(url);
 assert.equal(request.origin+request.pathname,'https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 assert.equal(options.redirect,'error');
 assert.ok(options.signal instanceof AbortSignal);
 assert.equal(request.searchParams.get('pageSize'),'4');
 assert.ok(!decodeURIComponent(url).includes('PRIVATE'));
 return returned([base]);
}});
assert.deepEqual(doc,{id:'pubmed-99991', title:base.title, url:'https://pubmed.ncbi.nlm.nih.gov/99991/',statements:[statement+' '+exception]});
const scope = 'Adults with a confirmed diagnosis of gout and normal kidney function.';
const scoped = await lookup([{...base,abstractText:'ObjectiveTo evaluate clinical management.Population'+scope+'Evidence assessmentThe panel reviewed the evidence.Recommendation'+statement}]);
assert.deepEqual(scoped[0].statements,[scope+' '+statement]);
for (const patch of [
 {title:'Formal recommendations for lung cancer'}, {pubTypeList:{pubType:['Review','Journal Article']}},
 {abstractText:undefined}, {abstractText:'Methods: We reviewed the evidence and searched the databases.'},
 {abstractText:'We recommend further research to evaluate long-term treatment decisions for adults with gout.'},
 {abstractText:'We recommend treating hypertension in patients with early kidney disease.'},
 {title:'Revised gout guideline for children'}, {title:'Adult gout guidelines are withdrawn'},
 {title:'Gout guidelines',abstractText:statement.replace('adults','people')}, {firstPublicationDate:'2004-01-03'},
 {isRetracted:'Y'}, {commentCorrectionList:{commentCorrection:[{type:'Update in'}]}},
 {abstractText:statement+' However, '+ 'additional clinical detail '.repeat(60)+'matters.'},
 {pmid:'nonnumeric-pmid'}, {language:'fra'}, {source:'PPR'}
]) assert.deepEqual(await lookup([{...base,...patch}]),[],JSON.stringify(patch));
const updated = {...base,pmid:'99992',firstPublicationDate:year+'-08-08',abstractText:'No clinical recommendations in the abstract.',commentCorrectionList:{commentCorrection:[{type:'Update of',id:'99991'}]}};
assert.deepEqual(await lookup([base,updated]),[]);
assert.deepEqual(await lookupClinicalGuidance({source_id:'made-up'}, {remote:()=>assert.fail()}),[]);
assert.deepEqual(await lookupClinicalGuidance(topic, {signal:AbortSignal.abort(),remote:()=>assert.fail()}),[]);
assert.deepEqual(await lookupClinicalGuidance(topic, {remote:async()=>new Response('x'.repeat(300001))}),[]);
assert.deepEqual(await lookupClinicalGuidance(topic, {remote:async()=>new Response('not json')}),[]);
const controller = new AbortController();
const pending = lookupClinicalGuidance(topic,{signal:controller.signal,remote:(_url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))});
controller.abort();
assert.deepEqual(await pending,[]);
console.log('Public-topic-only clinical literature requests enforce provenance, scope, complete recommendations, cancellation and response bounds.');
