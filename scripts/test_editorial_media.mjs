import assert from 'node:assert/strict';import {rankedPair,commonsCandidate,boundedBytes,createEditorialMedia} from '../backend/editorial/functions/gerami-editorial/media.mjs';
const generic={pageid:99,title:'File:Acute football.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Football.jpg',extmetadata:{LicenseShortName:{value:'Public domain'},ImageDescription:{value:'A football player holding a camera after an acute sports event'}}}]};assert.equal(commonsCandidate(generic,'acute kidney injury'),null,'A generic token cannot establish medical relevance');
const file={pageid:12,title:'File:Asthma clinical view.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Asthma.jpg/1000px-Asthma.jpg',extmetadata:{LicenseShortName:{value:'Public domain'},Artist:{value:'Original author'},ImageDescription:{value:'Asthma inhaler in clinical use'}}}]};
assert.equal(commonsCandidate(file,'asthma').provenance.kind,'public-domain');for(const changed of [{...file,imageinfo:[{...file.imageinfo[0],thumburl:'https://attacker.test/image.jpg'}]},{...file,imageinfo:[{...file.imageinfo[0],extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'}}}]},{...file,title:'File:Unrelated football.jpg',imageinfo:[{...file.imageinfo[0],extmetadata:{LicenseShortName:{value:'Public domain'}}}]}])assert.equal(commonsCandidate(changed,'asthma'),null);
assert.equal((await boundedBytes(new Response(new Uint8Array(120)))).length,120);await assert.rejects(boundedBytes(new Response(new Uint8Array(120),{headers:{'Content-Length':'900000'}})),/invalid_image/);let cancelled=false;const stream=new ReadableStream({pull(c){c.enqueue(new Uint8Array(400000));},cancel(){cancelled=true;}});await assert.rejects(boundedBytes(new Response(stream)),/invalid_image/);assert.equal(cancelled,true);
let committed=false;const stored=new Map(),media=createEditorialMedia({db:async()=>[],rpc:async()=>{committed=true;},snapshot:async()=>'',remote:async()=>{throw Error('not allowed');},storage:async(path,o={})=>{if(o.method==='POST'){if(stored.has(path))throw Error('exists');stored.set(path,o.body);return new Response();}return new Response(stored.get(path));}}),jpeg=new Uint8Array([255,216,255,...new Uint8Array(197)]);
await assert.rejects(media.saveLibrary('pulm-asthma',[{bytes:jpeg,label:'تصویر آسم'},{bytes:new Uint8Array(200),label:'تصویر نامعتبر'}]),/invalid_image/);assert.equal(committed,false,'A partial pair must not replace the active library');await assert.rejects(media.saveLibrary('pulm-asthma',[{bytes:jpeg,label:'تصویر آسم'},{bytes:jpeg,label:'تصویر یکسان'}]),/invalid_options/);assert.equal(committed,false);
const webp=new Uint8Array([82,73,70,70,0,0,0,0,87,69,66,80,...new Uint8Array(120)]),loader=createEditorialMedia({storage:async()=>new Response(webp)});const loaded=await loader.load({media_path:'owner/example.webp',sha256:await (await import('../backend/editorial/functions/gerami-editorial/core.mjs')).sha(webp)});assert.equal(loaded.mime,'image/webp');
console.log('Media bounds and provenance passed: public-domain only, exact host/MIME/topic match, header/body limits, duplicate rejection and atomic pair admission.');

const logo={...file,title:'File:Asthma institute logo.jpg'};
assert.equal(commonsCandidate(logo,'asthma'),null);
const {readFile}=await import('node:fs/promises');
const {sha}=await import('../backend/editorial/functions/gerami-editorial/core.mjs');
const embedded=await readFile('assets/editorial/lungs.jpg');
await assert.rejects(media.saveLibrary('pulm-asthma',[{bytes:embedded,label:'تصویر درمان'},{bytes:jpeg,label:'داروی تنفسی'}]),/invalid_image/);
const candidate=(label,sha256)=>({label,sha256});
const pictures=[candidate('نمای بالینی ریه','1'),candidate('Inhaler technique','2'),candidate('استفاده از اسپری','3'),candidate('اسپری آسم',await sha(embedded))];
assert.deepEqual(rankedPair(pictures,{title:'روش استفاده از اسپری استنشاقی',paragraphs:[]}).map(o=>o.sha256).sort(),['2','3']);

const {coverSubject,samePicture}=await import('../backend/editorial/functions/gerami-editorial/image-subjects.mjs');
const challenge={title:'در هیپرکالمی با تغییر ECG چه تصمیمی می‌گیریم؟',summary:'این بیمار سابقه آسم هم دارد.',paragraphs:['سابقه وارفارین و دیالیز']};
const subject=coverSubject(challenge,'cardio-ecg');
assert.deepEqual(subject.queries,['hyperkalemia electrocardiogram','hyperkalemia']);
assert.deepEqual(rankedPair([
 candidate('Normal 12-lead ECG','generic'),candidate('Warfarin','incidental'),
 candidate('Hyperkalaemia: tall peaked T waves','finding'),candidate('ECG at asthma awareness campaign','event')
],challenge,'cardio-ecg').map(o=>o.sha256),['finding']);
assert.deepEqual(rankedPair([candidate('Sphygmomanometer','1')],{title:'فشار خون ریوی'},'cardio-pulm-htn'),[]);
assert(samePicture(candidate('Hyperkalemia tracing.jpg','a'),candidate('Hyperkalemia tracing (cropped) 2.jpg','b')));
assert(samePicture({label:'X',provenance:{source:'same original'}},{label:'Y',provenance:{source:'same original'}}));
const page=(id,title,description='')=>({pageid:id,title:'File:'+title+'.jpg',imageinfo:[{
 mime:'image/jpeg',thumburl:'https://upload.wikimedia.org/wikipedia/commons/a/ab/'+id+'.jpg',
 extmetadata:{LicenseShortName:{value:'CC0 1.0'},ImageDescription:{value:description}}
}]});
assert(commonsCandidate(page(70,'Acute renal failure'),'acute kidney injury'));
assert.equal(commonsCandidate(page(71,'Chronic kidney disease'),'acute kidney injury'),null);
assert.equal(commonsCandidate(page(72,'Football fundraiser','Asthma awareness day'),'asthma'),null);

// A single relevant library image plus one new file is a valid pair, even when the most
// specific search fails and older packs already used a different copy of the first search result.
const first={label:'ECG with peaked T waves in hyperkalemia',sha256:'2'.repeat(64),media_path:'library/cardio-ecg/one.jpg',image:'/one.jpg'};
const used={label:'Hyperkalemia rhythm strip',sha256:'3'.repeat(64),provenance:{source:'original work'}};
const draft={id:'draft-id',revision:4,topic:'cardio-ecg',source:{audience:'professional',topic_id:'cardio-ecg',reference:'Verified clinical guideline'},content:challenge};
let pool=[first],prepared,uploads=0,searches=[],downloads=[];
const discovery=createEditorialMedia({
 db:async path=>path.startsWith('gerami_editorial_cover_library?')?[first,used]:[{}],
 rpc:async(name,params)=>{
  if(name==='unused_candidates')return pool;
  if(name==='library_pair'){pool=params.p_options;return {};}
  if(name==='prepare_unique'){prepared=params;return {};}
  throw Error('unexpected RPC '+name);
 },
 storage:async(path,options)=>{assert.equal(options.method,'POST');uploads++;return new Response();},
 remote:async url=>{
  if(url.startsWith('https://commons.wikimedia.org/')){
   const query=new URL(url).searchParams.get('gsrsearch');searches.push(query);
   if(query.includes('electrocardiogram'))throw Error('timeout');
   return Response.json({query:{pages:{
    12:page(12,'Asthma photograph'),13:page(13,'Hyperkalemia rhythm strip (cropped)'),
    14:page(14,'Hyperkalemia conduction changes')
   }}});
  }
  downloads.push(url);return new Response(jpeg);
 },snapshot:async()=> 'hash'
});
await discovery.ensure(draft);
assert.equal(searches.length,2);
assert.deepEqual(downloads,['https://upload.wikimedia.org/wikipedia/commons/a/ab/14.jpg']);
assert.equal(uploads,1);
assert.deepEqual(prepared.p_options.map(o=>o.label),[first.label,'Hyperkalemia conduction changes']);
assert.equal(prepared.p_source.reference,draft.source.reference);
const previousPack={...draft,cover_pack:'old-pack',cover_selected:false};
const failedRefresh=createEditorialMedia({
 db:async path=>path.startsWith('gerami_editorial_cover_options?')?[first,used]:[],
 rpc:async(name)=>{assert.equal(name,'unused_candidates');return [{...first,sha256:'4'.repeat(64),label:first.label+' (cropped)'}];},
 remote:async()=>{throw Error('providers offline');},snapshot:async()=>{throw Error('draft must remain intact');}
});
await assert.rejects(failedRefresh.ensure(previousPack,{force:true}),/image_options_pending/);
assert.equal(previousPack.cover_pack,'old-pack');
console.log('Article-specific image ranking, mixed-library pair, preserved reference and failed refresh rollback passed.');
