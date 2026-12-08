import siteArt from './site-artwork.json' with {type:'json'};
import {sha,validImage} from './core.mjs';
import {sourceTopic} from './catalog.mjs';
import {coverSubject, isBrand, matchesQuery, plain, samePicture, subjectScore, unsuitableImage} from './image-subjects.mjs';
import {fallbackImages} from './image-fallback.mjs';
import {boundedBytes} from './bounded-bytes.mjs';
export {boundedBytes};
export function selectedDraft(d,o){return {...d,image:o.image,media_path:o.media_path,selected_cover_id:o.id,cover_sha256:o.sha256,cover_selected:true,source:{...d.source,cover:{candidate_id:o.id,sha256:o.sha256,label:o.label,provenance:o.provenance}}};}
function ranked(options,subject){
 return options.filter(o=>!siteArt[o.sha256]&&!unsuitableImage(o.label+' '+(o.provenance?.description||'')))
  .map(o=>({o,score:subjectScore(o,subject)})).filter(item=>item.score>0)
  .sort((a,b)=>b.score-a.score).map(item=>item.o);
}
export function rankedPair(options,copy,topic){
 const chosen=[];
 for(const o of ranked(options.filter(o=>o.sha256),coverSubject(copy,topic))){
  if(!chosen.some(prev=>samePicture(prev,o)))chosen.push(o);
  if(chosen.length===2)break;
 }
 return chosen;
}
export function commonsCandidate(page,query){
 const meta=page.imageinfo?.[0],extra=meta?.extmetadata||{},license=plain(extra.LicenseShortName?.value),licenseUrl=plain(extra.LicenseUrl?.value);
 const licenseNameOk=/^(Public domain|CC0(?: 1.0)?|PDM(?: 1.0)?)$/i.test(license);
 const licenseUrlOk=/^https:\/\/creativecommons\.org\/publicdomain\/(?:zero|mark)\/1\.0\/?$/.test(licenseUrl);
 if(!Number.isSafeInteger(page.pageid)||page.pageid<=0||meta?.mime!=='image/jpeg'||!(licenseNameOk||!license&&licenseUrlOk))return null;
 const description=plain(extra.ImageDescription?.value);
 const names=[extra.ObjectName?.value,page.title].map(s=>plain(s).replace(/^File:/i,'').replace(/\.jpe?g$/i,'').replace(/_/g,' ').trim()).filter(Boolean);
 const subject=[...names,description].join(' ');
 if(!names.length||unsuitableImage(subject)||!matchesQuery(subject,query))return null;
 const label=(names.find(s=>matchesQuery(s,query))||names[0]).slice(0,120);
 let url;try{url=new URL(meta.thumburl||meta.url);}catch{return null;}
 if(url.origin!=='https://upload.wikimedia.org'||!url.pathname.startsWith('/wikipedia/commons/')||url.username||url.password||url.href.length>2000)return null;
 return {url:url.href,label,provenance:{kind:'public-domain',provider:'Wikimedia Commons',description:description.slice(0,350),license,license_url:licenseUrl,source:'https://commons.wikimedia.org/?curid='+page.pageid,artist:plain(extra.Artist?.value).slice(0,160),...(/^[a-z0-9]{31,40}$/i.test(meta.sha1||'')?{original_sha1:meta.sha1}:{})}};
}
export function createEditorialMedia({db,rpc,storage,remote,snapshot}){
 const fresh=async id=>(await db('gerami_editorial_drafts?id=eq.'+id+'&select=*'))[0];
 async function saveLibrary(topic,choices,existing=[]){
  sourceTopic(topic);if(!Array.isArray(choices)||choices.length!==2)throw Error('image_options_pending');
  const saved=[];for(let i=0;i<choices.length;i++){
   const c=choices[i];
   if(existing.includes(c)){saved.push(c);continue;}
   const bytes=c.bytes||Uint8Array.from(atob(c.base64||''),v=>v.charCodeAt(0));if(!validImage(bytes,'image/jpeg'))throw Error('invalid_image');
   const digest=await sha(bytes),media_path='library/'+topic+'/'+digest+'.jpg',image='/assets/uploads/editorial-'+digest+'.jpg';
   const label=plain(c.label).slice(0,140);if(siteArt[digest]||isBrand(label)||label.length<4)throw Error('invalid_image');
   await storage('object/gerami-editorial/'+media_path,{method:'POST',headers:{'Content-Type':'image/jpeg','x-upsert':'false'},body:bytes}).catch(async()=>{const existing=await boundedBytes(await storage('object/gerami-editorial/'+media_path));if(await sha(existing)!==digest)throw Error('invalid_image');});
   const provenance=c.provenance||{kind:'original-illustration',provider:'original editorial artwork',synthetic:true};
   const row={source_topic:topic,ordinal:i+1,label,media_path,image,sha256:digest,provenance,active:true};
   saved.push(row);
  }
  if(samePicture(saved[0],saved[1]))throw Error('invalid_options');
  return rpc('library_pair',{p_topic:topic,p_options:saved});
 }
 async function discover(topic,copy={},existing=[]){
  const subject=coverSubject(copy,topic), deadline=AbortSignal.timeout(18000);
  const searchSignal=AbortSignal.any([deadline,AbortSignal.timeout(6500)]);
  const prior=await db('gerami_editorial_cover_library?source_topic=eq.'+topic+'&select=sha256,label,provenance');
  const seen=new Set(prior.map(o=>o.sha256));
  const results=await Promise.allSettled(subject.queries.map(async query=>{
   const params=new URLSearchParams({action:'query',format:'json',generator:'search',gsrsearch:query+' filetype:bitmap',gsrnamespace:'6',gsrlimit:'16',prop:'imageinfo',iiprop:'url|mime|sha1|extmetadata',iiurlwidth:'800',iiextmetadatafilter:'ObjectName|ImageDescription|LicenseShortName|LicenseUrl|Artist'});
   const response=await remote('https://commons.wikimedia.org/w/api.php?'+params,{signal:searchSignal,headers:{'Api-User-Agent':'GeramiMedicalEditorial/1.0 (https://drgerami-md.ir)'}});
   const data=JSON.parse(new TextDecoder().decode(await boundedBytes(response,300000)));
   return Object.values(data.query?.pages||{}).map(page=>commonsCandidate(page,query)).filter(Boolean);
  }));
  const chosen=[...existing], attempted=new Set();
  async function fill(options){
   let downloads=0;
   for(const c of ranked(options,subject)){
    if(chosen.length===2||downloads===6||deadline.aborted)break;
    if(attempted.has(c.url)||[...prior,...chosen].some(prev=>samePicture(prev,c)))continue;
    attempted.add(c.url);downloads++;
    try{
     const signal=AbortSignal.any([deadline,AbortSignal.timeout(2500)]);
     const bytes=await boundedBytes(await remote(c.url,{signal}));
     if(!validImage(bytes,'image/jpeg'))continue;
     const digest=await sha(bytes);
     if(seen.has(digest)||siteArt[digest])continue;
     seen.add(digest);chosen.push({...c,bytes,sha256:digest});
    }catch{ /* Try the next relevant candidate when the file is absent or unusable. */ }
   }
  }
  await fill(results.flatMap(result=>result.status==='fulfilled'?result.value:[]));
  if(chosen.length<2&&!deadline.aborted){
   const fallback=await fallbackImages(subject.queries,{remote,signal:deadline}).catch(()=>[]);
   await fill(fallback);
  }
  if(chosen.length!==2)throw Error('image_options_pending');
  return saveLibrary(topic,chosen,existing);
 }
 async function ensure(d,{force=false}={}){
  const previous=d.cover_pack?await db('gerami_editorial_cover_options?draft_id=eq.'+d.id+'&pack_id=eq.'+d.cover_pack+'&select=*'):[];
  if(d.cover_pack&&!force&&d.topic===sourceTopic(d.source.topic_id).child.id&&(d.cover_selected||rankedPair(previous,d.content,d.source.topic_id).length===2))return d;
  // Older owner uploads predate cover-selection metadata; verify bytes before preserving.
  const oldImage=/^\/assets\/uploads\/editorial-([a-f0-9]{64})\.(jpg|webp)$/.exec(d.image||'');
  if(d.media_path&&!d.selected_cover_id&&!d.source.cover&&oldImage){const bytes=await boundedBytes(await storage('object/gerami-editorial/'+d.media_path)),mime=oldImage[2]==='webp'?'image/webp':'image/jpeg';if(!validImage(bytes,mime)||await sha(bytes)!==oldImage[1])throw Error('invalid_image');d={...d,cover_selected:true,selected_cover_id:null,cover_sha256:oldImage[1],source:{...d.source,cover:{provider:'owner-upload',sha256:oldImage[1],label:'تصویر انتخابی پزشک'}}};}
  const topic=d.source.topic_id;
  async function candidates(){
   const unused=await rpc('unused_candidates',{p_topic:topic});
   const eligible=unused.filter(o=>!previous.some(old=>samePicture(old,o)));
   return rankedPair(eligible,d.content,topic);
  }
  let library=await candidates();
  if(library.length!==2){
   await discover(topic,d.content,library);
   library=await candidates();
  }
  if(library.length!==2||library[0].sha256===library[1].sha256)throw Error('image_options_pending');
  const t=sourceTopic(topic),pack=crypto.randomUUID(),options=library.map((o,i)=>({...o,id:crypto.randomUUID(),ordinal:i+1}));
  const keepCustom=d.cover_selected&&!d.selected_cover_id&&d.media_path&&d.source.cover?.provider==='owner-upload'&&d.source.cover.sha256===d.cover_sha256;
  const source={...d.source,...(!d.source.reference&&d.source.audience!=='professional'?{reference:'Harrison 2025'}:{}),taxonomy:{source_id:t.source_id,root:t.root.id,child:t.child.id,path_fa:t.root.fa+' / '+t.child.fa}};if(!keepCustom)delete source.cover;
  const next={...d,topic:t.child.id,category:source.taxonomy.path_fa,source,cover_pack:pack,cover_required:true,cover_selected:!!keepCustom,selected_cover_id:null,cover_sha256:keepCustom?d.cover_sha256:null,media_path:keepCustom?d.media_path:null,image:keepCustom?d.image:options[0].image};next.snapshot_hash=await snapshot(next);
  await rpc('prepare_unique',{p_id:d.id,p_revision:d.revision,p_source:source,p_topic:next.topic,p_category:next.category,p_pack:pack,p_options:options,p_snapshot:next.snapshot_hash});return fresh(d.id);
 }
 async function options(d,{includeBoth=false}={}){
  let rows=d.cover_pack?await db('gerami_editorial_cover_options?draft_id=eq.'+d.id+'&pack_id=eq.'+d.cover_pack+'&select=*&order=ordinal.asc'):[];
  if(d.cover_pack&&rows.length!==2)throw Error('image_options_pending');
  if(d.cover_selected&&!d.selected_cover_id)rows=[{id:null,label:'تصویر انتخابی پزشک',image:d.image,media_path:d.media_path,sha256:d.cover_sha256,provenance:{provider:'owner-upload'}},...(includeBoth?rows:rows.filter(o=>o.sha256!==d.cover_sha256).slice(0,1))];
  return rows;
 }
 async function load(o){const bytes=await boundedBytes(await storage('object/gerami-editorial/'+o.media_path));const mime=o.media_path.endsWith('.webp')?'image/webp':'image/jpeg';if(!validImage(bytes,mime)||await sha(bytes)!==o.sha256)throw Error('invalid_image');return {bytes,mime,hash:o.sha256};}
 async function choose(d,o,owner,cap=null){const next=selectedDraft(d,o);next.snapshot_hash=await snapshot(next);if(cap)return rpc('select_cover',{p_hash:cap.hash,p_message:cap.message,p_owner:owner,p_snapshot:next.snapshot_hash});return rpc('mutate',{p_id:d.id,p_action:'choose',p_revision:d.revision,p_data:{candidate_id:o.id,owner,snapshot_hash:next.snapshot_hash}});}
 return {discover,ensure,options,load,choose,saveLibrary};
}
