import {queueHealth} from '../backend/editorial/functions/gerami-editorial/health.mjs';
import {ENGLISH_PROMPT,ENGLISH_SCHEMA,englishMaterial,validateEnglish} from '../backend/editorial/functions/gerami-editorial/english.mjs';
import {CLINICAL_PROMPT, clinicalEdition, prioritizeClinicalTopics} from '../backend/editorial/functions/gerami-editorial/clinical.mjs';
import {lookupClinicalGuidance} from '../backend/editorial/functions/gerami-editorial/clinical-literature.mjs';
import fs from 'node:fs/promises';import assert from 'node:assert/strict';import * as core from '../backend/editorial/functions/gerami-editorial/core.mjs';import {createTelegramEditorial} from '../backend/editorial/functions/gerami-editorial/telegram.mjs';import {createEditorialMedia} from '../backend/editorial/functions/gerami-editorial/media.mjs';import {sourceTopic,sourceCategories} from '../backend/editorial/functions/gerami-editorial/catalog.mjs';import {verifyPublicDelivery} from '../backend/editorial/functions/gerami-editorial/publication.mjs';import {createTrendSelector} from '../backend/editorial/functions/gerami-editorial/trends.mjs';
let imagesAvailable=true,discoveries=0,lastCoverEdit;
let listedModels=null,modelLists=0,alternateStatus=200,primaryAnswer,attemptedModels=[];
let claimed,claimReceipt,englishAnswer,firstAnswer,prompts=[],translationCalls=0,translationStatus=200,translationFinish='STOP';
let audience,handler,pending=[],drafts=[],sent=[],inserted=0,modelCalls=0,enabledRole='admin',hashMismatch=false,receiptFailure=false,clinicalRemaining=0,jobStatus,jobPhase,jobKind,slotIndex;
const clinicalParagraphs = [
 'بیمار برای تمدید نسخه آمده و حال عمومی خوبی دارد. فشار خونش در مطب بالاتر از معمول ثبت می‌شود، اما می‌گوید در خانه چنین عددهایی نمی‌بیند. همین‌جا یک تصمیم بالینی داریم: امروز دارو را زیاد کنیم یا اول مطمئن شویم با فشار خون کنترل‌نشده طرفیم؟ پیش از هر تصمیم بپرسید عدد خانه چطور ثبت شده، دستگاه بازویی بوده یا مچی، و آیا علائمی به نفع آسیب حاد اندام هدف وجود دارد. اگر بیمار بدحال است، بررسی اندازه‌گیری‌های خانه را به بعد موکول کنید.',
 'در بیمار پایدار، اختلاف مطب و خانه چند توضیح دارد. اثر روپوش سفید، کاف نامتناسب یا اندازه‌گیری بلافاصله پس از راه رفتن می‌تواند فشار مطب را بالاتر نشان دهد. از طرف دیگر، یک فشار خوب در خانه کنترل پایدار را ثابت نمی‌کند؛ ممکن است فقط عددهای پایین ثبت شده باشند. درباره زمان مصرف دارو، نحوه ثبت و شرایط هر اندازه‌گیری دقیق بپرسید. ارزش این شرح حال در آن است که به‌جای نسبت دادن فوری اختلاف به اضطراب، بدانیم کدام مشاهده قابل تکرار است.',
 'اندازه‌گیری مطب را با کاف متناسب، پس از استراحت، با تکیه‌گاه برای پشت و بازو تکرار کنید. بعد از بیمار بخواهید اندازه‌گیری خانگی را با دستگاه معتبر و روش استاندارد تکرار کند و همه نتایج را بیاورد. اگر اختلاف پابرجا ماند، ABPM می‌تواند الگوی بیرون مطب را روشن‌تر کند. مزیت ABPM همین دیدن الگوست؛ یک عدد بالای منفرد در گزارش هم به‌تنهایی پاسخ پرسش بالینی نیست. نتیجه را با علائم و زمان مصرف دارو کنار هم ببینید.',
 'اگر فشار بیرون مطب هم بالا باشد، مسیر ارزیابی به سمت کنترل ناکافی می‌رود. پیش از تغییر دارو، پایبندی بیمار، تحمل درمان و علل برگشت‌پذیر را مرور کنید. اگر فشار بیرون مطب مناسب است و اندازه‌گیری‌ها قابل اتکا هستند، افزایش عجولانه دارو می‌تواند بیمار را در خانه دچار افت فشار کند. در هر دو مسیر، ثبت علت تصمیم اهمیت دارد تا در ویزیت بعدی مشخص باشد چرا درمان تغییر کرد یا چرا فعلاً همان برنامه ادامه یافته است.',
 'دام رایج این است که یک عدد چشمگیر تمام توجه تیم را بگیرد. فشار بالا همراه درد قفسه سینه، تنگی نفس تازه، تغییر سطح هوشیاری یا علامت عصبی جدید به ارزیابی فوری از نظر آسیب حاد اندام هدف نیاز دارد. در چنین وضعی نباید برای ثبت خانگی یا ABPM منتظر ماند. از آن طرف، صرف بزرگی عدد بدون بررسی بالینی، فوریت فشار خون را ثابت نمی‌کند. تفاوت این دو وضعیت در شواهد آسیب حاد است و همین تفاوت مسیر اقدام را عوض می‌کند.',
 'وقت پیگیری فقط درباره آخرین عدد نپرسید. دفترچه ثبت، روش اندازه‌گیری، علائم افت فشار و تحمل دارو را با هم مرور کنید؛ اگر الگوی مطب و خانه همچنان ناسازگار است، اعتبار دستگاه و داده‌های ABPM را دوباره بررسی کنید. اگر علائم جدید ایجاد شده‌اند، ارزیابی را از وضعیت فعلی بیمار شروع کنید. پیام عملی کنار تخت این است که تصمیم درمانی باید هم بر یک اندازه‌گیری قابل اعتماد تکیه کند و هم با شواهد آسیب اندام هدف و وضعیت واقعی بیمار سازگار باشد.'
];
const roles=['presentation','differential','discriminator','decision','pitfall','reassessment'];
const professionalAnswer={title:'فشار خون در مطب بالاست اما در خانه طبیعی است؛ دارو را زیاد کنیم؟',summary:'چه وقت تکرار اندازه‌گیری یا ABPM مسیر تصمیم را تغییر می‌دهد؟',paragraphs:clinicalParagraphs,tags:['فشار خون','قلب'],hashtags:['فشار خون','قلب'],support:roles.map((role,i)=>({role,evidenceIds:['e'+(i+1)]}))};
const sourcePassages=[
 'اختلاف فشار مطب و منزل در فردی که حال عمومی خوب دارد باید با بررسی نحوهٔ ثبت فشار و نشانه‌های آسیب حاد اندام هدف ارزیابی شود.',
 'یک اندازه‌گیری منفرد، اثر روپوش سفید را از کنترل ناکافی جدا نمی‌کند. اندازهٔ کاف، فعالیت اخیر و گزینشی بودن یادداشت‌های خانگی بر نتیجه اثر می‌گذارند.',
 'فشار پس از استراحت، با کاف متناسب و تکیه‌گاه بازو تکرار می‌شود. در صورت تداوم اختلاف، ABPM یا ثبت خانگی استاندارد برای بررسی الگو کاربرد دارد.',
 'در صورت بالا بودن فشار خارج از مطب پایبندی و تحمل دارو را بررسی کنید. افزایش دارو با فشار خارج مطب طبیعی ممکن است به افت فشار بینجامد.',
 'علائم جدید قلبی، تنفسی یا نورولوژیک همراه فشار بالا می‌تواند ناشی از آسیب حاد اندام هدف باشد و ارزیابی فوری بخواهد. صرف یک عدد بالا این تشخیص را ثابت نمی‌کند.',
 'در پیگیری روش ثبت فشار، تحمل دارو و علائم افت فشار ارزیابی می‌شوند. تغییر علائم، بازبینی وضعیت بیمار را ایجاب می‌کند و ثبت ABPM باید در کنار شرح حال تفسیر شود.'
];
const topic={sources:[{id:'confirmed-guideline',type:'guideline',title:'Hypertension in adults: diagnosis and management',url:'https://www.nice.org.uk/guidance/ng136'}],lesson:[{id:'bp',heading:'ارزیابی فشار خون',paragraphs:sourcePassages.map((text,i)=>({id:'bp-'+(i+1),text,sourceRefs:[{sourceId:'confirmed-guideline'}]}))}],flashcards:[]},bytes=new TextEncoder().encode(JSON.stringify(topic)),digest=await core.sha(bytes),art=new Uint8Array(200).fill(2),manifest={buildId:'published-build',topics:{'cardio-htn':{path:'content/topics/cardio-htn.json',sha256:digest,bytes:bytes.length,counts:{lesson:1,flashcards:0}}}};
const paragraph='فشار خون گاهی بدون نشانه بالا می‌رود. اندازه‌گیری درست و پیگیری منظم کمک می‌کند وضعیت بدن را بهتر بشناسیم و برای مراقبت تصمیم بگیریم.';
const copy={title:'فشار خون را جدی بگیریم',summary:'اندازه‌گیری منظم کمک‌کننده است.',paragraphs:[paragraph,paragraph,paragraph],tags:['فشار خون','قلب'],hashtags:['فشار خون','سلامت']};
const photo1=new Uint8Array([255,216,255,...new Uint8Array(197).fill(1)]),photo2=new Uint8Array([255,216,255,...new Uint8Array(197).fill(2)]);const covers=await Promise.all([photo1,photo2].map(async(bytes,i)=>({id:'00000000-0000-4000-8000-00000000000'+(i+4),source_topic:'cardio-htn',ordinal:i+1,label:i?'اندازه‌گیری فشار خون با بازوبند':'ثبت فشار خون سرپایی',media_path:'library/test/'+i+'.jpg',image:'/assets/uploads/editorial-'+await core.sha(bytes)+'.jpg',sha256:await core.sha(bytes),provenance:{kind:'original-illustration'},active:true})));let coverOptions=[];
const env={SUPABASE_SERVICE_ROLE_KEY:'private-service',SUPABASE_ANON_KEY:'public-key',TELEGRAM_BOT_TOKEN:'private-bot',GEMINI_API_KEY:'private-gemini'};
const fakeFetch=async(url,options={})=>{
 if(url.includes('/auth/v1/user'))return Response.json({id:'owner',email_confirmed_at:'2026-01-01'});
 if(url.includes('/rpc/gerami_account'))return Response.json({id:'owner',role:enabledRole});
 if(url.includes('/rest/v1/')){
  const path=url.split('/rest/v1/')[1],body=options.body?JSON.parse(options.body):null;
  if(path==='rpc/gerami_editorial_schedule_publication'){
   assert.equal(body.p_owner,'owner');assert.equal(body.p_snapshot,drafts[0].snapshot_hash);
   assert.equal(body.p_revision,drafts[0].revision);
   const scheduled=body.p_mode==='now'?null:'2040-01-01T20:45:00Z';
   return Response.json({status:'approved',publication_mode:body.p_mode,scheduled_for:scheduled});
  }
  if(path==='rpc/gerami_editorial_next_generation')return Response.json('2026-11-26T05:30:00Z');
  if(path==='rpc/gerami_editorial_request_generation')return Response.json(body.p_request);
  if(path==='rpc/gerami_editorial_claim')return Response.json(claimed||null);
  if(path==='rpc/gerami_editorial_mutate'&&body.p_action==='receipt'){claimReceipt=body;return Response.json({ok:true});}
  if(path.includes('lease_hash=eq.')&&options.method==='PATCH'){assert(path.includes('snapshot_hash=eq.'+claimed.snapshot_hash));Object.assign(claimed,body);return Response.json([{id:claimed.id}]);}
  if(path==='rpc/gerami_editorial_claim_job')return Response.json(body.p_hash===await core.sha('a'.repeat(64))?{id:body.p_id,day:'2026-11-20',audience,kind:jobKind,slot_index:slotIndex}:null);
  if(path==='rpc/gerami_editorial_claim_signal')return Response.json(false);
  if(path==='rpc/gerami_editorial_telegram_owner')return Response.json(true);
  if(path.startsWith('gerami_accounts'))return Response.json([{user_id:'owner'}]);
  if(path.startsWith('gerami_editorial_previews')||path.startsWith('gerami_editorial_telegram_sessions'))return Response.json([]);
  if(path.startsWith('gerami_editorial_trend_snapshots'))return Response.json([{signals:[]}]);
  if(path.startsWith('gerami_editorial_cover_library'))return Response.json(covers);
  if(path.startsWith('gerami_editorial_cover_options'))return Response.json(coverOptions);
  if(path==='rpc/gerami_editorial_unused_candidates')return Response.json(imagesAvailable?covers:[]);
  if(path==='rpc/gerami_editorial_prepare_unique'){const d=drafts.find(d=>d.id===body.p_id);Object.assign(d,{source:body.p_source,topic:body.p_topic,category:body.p_category,cover_pack:body.p_pack,cover_selected:false,cover_required:true,selected_cover_id:null,cover_sha256:null,image:body.p_options[0].image,media_path:null,snapshot_hash:body.p_snapshot,revision:d.revision+1});coverOptions=body.p_options;return Response.json(d);}
  if(path==='rpc/gerami_editorial_register_manual_preview'){
   const d=drafts.find(d=>d.id===body.p_id);
   assert.equal(d.snapshot_hash,body.p_snapshot);
   assert.equal(body.p_photo_hash,null);
   d.notified_revision=d.revision;
   d.telegram_message_id=body.p_message;
   d.approval_hash=null;
   return Response.json(true);
  }
  if(path==='rpc/gerami_editorial_register_choices'){const d=drafts.find(d=>d.id===body.p_id);d.notified_revision=d.revision;d.telegram_message_id=body.p_entries[0].message_id;d.approval_hash=null;return Response.json(true);}
  if(path==='rpc/gerami_editorial_begin_preview'){const d=drafts.find(d=>d.id===body.p_id);d.notification_nonce=body.p_hash;d.approval_hash=body.p_hash;return Response.json(true);}
  if(path==='rpc/gerami_editorial_register_preview')return Response.json(true);
  if(path==='rpc/gerami_editorial_mutate'){
   if(body.p_action==='edit'&&body.p_data.cover_reset)lastCoverEdit=body.p_data;
   return Response.json(drafts.find(d=>d.id===body.p_id));
  }
  if(path.startsWith('gerami_editorial_settings'))return Response.json([{categories:['cardio'],enabled:true,hour:9}]);
  if(path.startsWith('intmed_notification_settings'))return Response.json([{chat_id:'123'}]);
  if(path.startsWith('gerami_editorial_jobs')){if(options.method==='PATCH'){jobStatus=body.status;jobPhase=body.phase;return Response.json([{id:'claimed-job'}]);}return Response.json([]);}
  if(path==='gerami_editorial_drafts'&&options.method==='POST'){inserted++;const d={...body,id:'00000000-0000-4000-8000-000000000002',revision:1,status:'draft',notification_attempts:0,next_notification_at:'2020-01-01'};drafts.push(d);return Response.json([d]);}
  if(path.startsWith('gerami_editorial_drafts')){
   if(path.includes('limit=26'))return Response.json(drafts.filter(d=>!path.includes('&status=')||(path.includes('status=eq.draft')?d.status==='draft':d.status!=='draft')));
   if(path.includes('status=eq.draft')){assert(path.includes('notified_revision=is.null')&&path.includes('notification_attempts=lt.3')&&path.includes('next_notification_at=lte.'),'Three older notified drafts would starve the next notification');return Response.json(drafts);}
   if(path.includes('status=in.')||path.includes('or=(')){if(receiptFailure)return new Response('{}',{status:503});return Response.json([]);}
   if(path.includes('select=source'))return Response.json(drafts.map(d=>({source:d.source})));
   if(path.includes('job_id=eq.'))return Response.json(drafts.filter(d=>path.includes('job_id=eq.'+d.job_id)));
   return Response.json(drafts);
  }
  throw Error('Unexpected REST '+path);
 }
 if(url.startsWith('https://commons.wikimedia.org/w/api.php?')){
  discoveries++;
  assert(drafts.some(d=>d.job_id===payload.id&&d.content.paragraphs.length),'Image search must run after durable draft insertion');
  return new Response('',{status:503});
 }
 if(url.includes('/gerami-website/main/deploy/projects.json'))return Response.json({intmed:{commit:'c'.repeat(40)}});
 if(url.includes('manifest.json')&&url.includes('/intMed-study-plan/'))return Response.json(manifest);
 if(url.endsWith('/intmed/content/manifest.json'))return Response.json({...manifest,buildId:hashMismatch?'wrong':manifest.buildId});
 if(url.endsWith('content/taxonomy.json'))return Response.json({categories:[{id:'cardio',label:'قلب',topics:[{id:'cardio-htn',label:'فشار خون'}]}]});
 if(url.endsWith('assets/optimized/manifest.json'))return Response.json({images:{'/assets/topics/heart.webp':'/assets/optimized/heart.012d14fb0e841a4f.webp'}});
 if(url.endsWith('/intmed/content/topics/cardio-htn.json'))return new Response(bytes);
 if(url.endsWith('/cardio/cardio-htn/data.json'))return Response.json({sourceNote:'بر پایهٔ بانک سؤال؛ بررسی مستقل هاریسون ادعا نمی‌شود.'});
 if(url==='https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'){
  modelLists++;assert.equal(options.headers['x-goog-api-key'],'private-gemini');assert.equal(options.body,undefined);
  return listedModels?Response.json({models:listedModels}):new Response(null,{status:503});
 }
 if(url.includes('generativelanguage.googleapis.com')&&JSON.parse(options.body).systemInstruction.parts[0].text.startsWith(ENGLISH_PROMPT)){
  translationCalls++;const request=JSON.parse(options.body);
  assert.deepEqual(request.generationConfig.responseSchema,ENGLISH_SCHEMA);prompts.push(request.systemInstruction.parts[0].text);
  assert.equal(options.headers['x-goog-api-key'],'private-gemini');const sent=JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
  assert.deepEqual(Object.keys(sent).sort(),['audience','hashtags','image_alt','paragraphs','title']);
  assert.equal(request.generationConfig.maxOutputTokens,sent.paragraphs.length===8?8192:5000);

  const model=url.split('/').at(-1).split(':')[0],primary=model===(env.INTMED_GEMINI_MODEL||'gemini-3.1-flash-lite');
  attemptedModels.push(model);
  const answer=firstAnswer??(primary?primaryAnswer:null)??englishAnswer;firstAnswer=null;return Response.json({candidates:[{finishReason:translationFinish,content:{parts:[{text:JSON.stringify(answer)}]}}]},{status:primary?translationStatus:alternateStatus});
 }
 if(url.includes('generativelanguage.googleapis.com')&&JSON.parse(options.body).systemInstruction.parts[0].text===CLINICAL_PROMPT){
  modelCalls++;const req=JSON.parse(options.body),input=JSON.parse(req.contents[0].parts[0].text);
  assert.equal(input.focus,topic.lesson[0].heading);assert.equal(req.generationConfig.maxOutputTokens,8192);
  assert(input.evidence.some(e=>e.id==='e6'));assert(!JSON.stringify(input).includes('private-service'));
  return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(professionalAnswer)}]}}]});
 }
 if(url.includes('generativelanguage.googleapis.com')){modelCalls++;assert.equal(options.headers['x-goog-api-key'],'private-gemini');assert(!options.body.includes('private-service'));const candidate=clinicalRemaining-->0?{...copy,paragraphs:[copy.paragraphs[0]+' درمان با کورتیکواستروئید.',...copy.paragraphs.slice(1)]}:copy;return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(candidate)}]}}]});}
 if(url.endsWith('/assets/optimized/heart.012d14fb0e841a4f.webp'))return new Response(art);
 if(url.endsWith('/assets/editorial/heart.jpg'))return new Response(new Uint8Array([255,216,255,...new Uint8Array(197)]),{headers:{'Content-Type':'image/jpeg'}});
 if(url.includes('/storage/v1/object/sign/'))return Response.json({signedURL:'/object/sign/test/preview.jpg'});
 if(url.includes('/storage/v1/object/gerami-editorial/'))return new Response(url.endsWith('/0.jpg')?photo1:photo2,{headers:{'Content-Type':'image/jpeg'}});
 if(url.includes('api.telegram.org')){sent.push({method:url.split('/').pop(),...(options.body instanceof FormData?Object.fromEntries(options.body):JSON.parse(options.body))});return Response.json({ok:true,result:{message_id:sent.length+1}});}
 throw Error('Unexpected network '+url);
};
const source=(await fs.readFile('backend/editorial/functions/gerami-editorial/index.ts','utf8')).replace(/^import[^\n]+\n/gm,'');
const bindings={queueHealth,ENGLISH_PROMPT,ENGLISH_SCHEMA,englishMaterial,validateEnglish,clinicalEdition,prioritizeClinicalTopics,lookupClinicalGuidance,createTelegramEditorial,createEditorialMedia,sourceTopic,sourceCategories,createTrendSelector,verifyPublicDelivery};const run=new Function('Deno','EdgeRuntime','fetch',...Object.keys(bindings),...Object.keys(core),source);
run({env:{get:key=>env[key]},serve:fn=>handler=fn},{waitUntil:p=>pending.push(p)},fakeFetch,...Object.values(bindings),...Object.entries(core).map(([key,value])=>key==='verifyOIDC'?async token=>{assert.equal(token,'fixture-publisher');return {run_id:'123'};}:value));
const post=(action,body={},authorization='Bearer valid.session.token.value')=>handler(new Request(core.PROJECT+'/functions/v1/gerami-editorial/'+action,{method:'POST',headers:{Authorization:authorization},body:JSON.stringify(body)}));
assert.equal((await handler(new Request(core.PROJECT+'/functions/v1/gerami-editorial/list'))).status,405);
for(enabledRole of ['user','secretary'])assert.equal((await post('list')).status,403);enabledRole='admin';assert.equal((await post('list')).status,200);
for(enabledRole of ['user','secretary'])assert.equal((await post('health')).status,403);enabledRole='admin';
const health=await post('health',{table:'auth.users',limit:1000});assert.equal(health.status,200);const healthBody=await health.json();assert.equal(healthBody.oldestApproved,null);assert.equal(Object.keys(healthBody).length,8);assert.equal(modelCalls,0,'health never invokes generation');
assert.equal((await post('callback',{callback_query:{from:{id:999},message:{chat:{id:123,type:'private'}},data:'webpost:a:'+'b'.repeat(32)}},'Bearer private-service')).status,403);
assert.equal((await post('job',{id:'00000000-0000-4000-8000-000000000001',capability:'b'.repeat(64)})).status,403);
const payload={id:'00000000-0000-4000-8000-000000000001',capability:'a'.repeat(64)};
assert.equal((await post('job',payload)).status,200);await Promise.all(pending);pending=[];
assert.equal(modelCalls,1);assert.equal(inserted,1);assert.equal(jobStatus,'complete');assert.equal(sent[0].method,'sendPhoto');assert(sent[0].photo instanceof Blob);assert(sent.find(s=>s.text?.includes('#')));assert(!sent.some(s=>s.text?.includes('تگ‌ها:')));assert(sent.find(s=>s.method==='editMessageReplyMarkup'&&s.reply_markup.inline_keyboard.length).reply_markup.inline_keyboard[0][0].callback_data.startsWith('webpost:i:'));
// Changed deployed manifest is rejected before any provider call or second draft.
drafts=[];hashMismatch=true;await post('job',payload);await Promise.all(pending);assert.equal(modelCalls,1);assert.equal(inserted,1);assert.equal(jobStatus,'error');assert.equal(jobPhase,null);
hashMismatch=false;receiptFailure=true;pending=[];await post('job',payload);await Promise.all(pending);assert.equal(modelCalls,2,'Receipt outage blocked new daily generation');assert.equal(jobStatus,'complete');
drafts=[];pending=[];receiptFailure=false;clinicalRemaining=1;await post('job',payload);await Promise.all(pending);assert.equal(modelCalls,4);assert.equal(jobStatus,'complete','One editorial rewrite should produce plain public copy');
const sentBefore=sent.length;drafts=[];pending=[];clinicalRemaining=2;await post('job',payload);await Promise.all(pending);assert.equal(modelCalls,6);assert.equal(jobStatus,'error','Persistently specialist copy must stop after one rewrite');assert.equal(sent.length,sentBefore,'Rejected specialist copy was sent as a ready draft');
console.log('Editorial Edge integration: live roles, private callbacks/job capabilities, verified published source, natural-copy validation, image/full-text review, and fail-closed source mismatch passed.');

drafts=[];sent=[];pending=[];audience='professional';jobKind='manual';
await post('job',payload);await Promise.all(pending);
assert.equal(jobStatus,'complete');assert.equal(modelCalls,7);
const specialist=drafts[0];
assert.equal(specialist.source.audience,'professional');
assert.equal(specialist.slug,'clinical-20261120-cardio-htn-m'+(await core.sha('gerami-public-article/v1/'+payload.id)).slice(0,24));
assert(!specialist.slug.includes(payload.id));
assert.deepEqual(specialist.source.excerpt.item_ids,clinicalParagraphs.map((_,i)=>'bp-'+(i+1)));
assert.equal(specialist.source.clinical_support.length,6);
assert.deepEqual(specialist.content.paragraphs,clinicalParagraphs);
assert(!specialist.content.paragraphs.includes(topic.lesson[0].paragraphs[0].text));
assert.equal(sent.filter(s=>s.method==='sendPhoto'&&s.caption.includes('ویژه پزشکان')).length,2);
assert(sent.some(s=>s.method==='sendMessage'&&s.text.includes(specialist.content.paragraphs[2])));
const article=core.publicArticle({...specialist,cover_selected:true,media_path:covers[0].media_path,cover_sha256:covers[0].sha256});
assert.equal(article.audience,'professional');assert.equal(article.body_fa,specialist.content.paragraphs.join('\n\n'));
assert.equal(article.sources[0].title,'Hypertension in adults: diagnosis and management');
assert(article.sources.every(r=>!r.url.includes('/intMed-study-plan/')));
assert.equal(article.sources.some(r=>r.title==='Harrison 2025'),false,'Unverified topic-level attribution must not enter this edition');
const fixtureOpts={commit:'c'.repeat(40),generate:async()=>professionalAnswer};
assert.equal(await clinicalEdition({lesson:[{id:'empty',heading:'ناقص',paragraphs:[]}]},sourceTopic('cardio-htn'),[],fixtureOpts),null);
let retries=0;
const recovered=await clinicalEdition(topic,sourceTopic('cardio-htn'),[],{...fixtureOpts,generate:async(prompt,input)=>{
 if(retries++){assert.equal(input.correction,'clinical_evidence_ids');return professionalAnswer;}
 return {...professionalAnswer,support:roles.map(role=>({role,evidenceIds:['nonexistent']}))};
}});
assert.equal(retries,2);assert.equal(recovered.copy.paragraphs.length,6);
await assert.rejects(clinicalEdition(topic,sourceTopic('cardio-htn'),[],{...fixtureOpts,generate:async()=>({...professionalAnswer,paragraphs:[clinicalParagraphs[0]+' دارو را ۹۹ میلی‌گرم تجویز کنید.',...clinicalParagraphs.slice(1)]})}),/copy_style_review_required/);

const waitingGuide={id:'cardio-htn',score:-1000,cooldown:true};
const busyDay=prioritizeClinicalTopics([...Array.from({length:16},(_,i)=>({id:'new-topic-'+i,score:0})),waitingGuide]);
assert.equal(busyDay.length,10);assert(busyDay.includes(waitingGuide),'Keep a suitable decision even when all known topics are cooling down');
const decisionOnly=structuredClone(topic);decisionOnly.lesson[0].paragraphs[3].sourceRefs=[];
await assert.rejects(clinicalEdition(decisionOnly,sourceTopic('cardio-htn'),[],fixtureOpts),/copy_style_review_required/);
const unsupported=structuredClone(topic);unsupported.sources[0].type='user-supplied-question-bank';
assert.equal(await clinicalEdition(unsupported,sourceTopic('gi-weight-loss'),[],{generate:()=>assert.fail('Uncited material must not reach the model')}),null);
const newTopic={...sourceTopic('cardio-htn'),source_id:'cardio-out-of-office-bp'};
const clinicalRef=topic.sources[0];
let externalLookups=0;
const findGuidance=async publicTopic=>{
 externalLookups++;assert.deepEqual(publicTopic,newTopic);assert(!('lesson' in publicTopic));
 return [{id:'guideline-fixture',title:clinicalRef.title,url:clinicalRef.url,statements:[sourcePassages[3]]}];
};
const enriched=await clinicalEdition(unsupported,newTopic,[],{findGuidance,generate:async(prompt,input)=>{
 const evidence=input.evidence.find(u=>u.clinicalReference.includes(clinicalRef.title));assert(evidence);
 return {...professionalAnswer,support:professionalAnswer.support.map(s=>s.role==='decision'?{...s,evidenceIds:[...s.evidenceIds,evidence.id]}:s)};
}});
assert.equal(externalLookups,1);assert.deepEqual(enriched.references,[{title:clinicalRef.title,url:clinicalRef.url}]);
assert(enriched.support.find(s=>s.role==='decision').item_ids.includes('guideline-fixture:1'));
assert.equal(await clinicalEdition(unsupported,newTopic,[],{findGuidance:async()=>[],generate:()=>assert.fail('Unqualified external results must not reach writing')}),null);
await clinicalEdition(topic,sourceTopic('cardio-htn'),[],{...fixtureOpts,findGuidance:()=>assert.fail('Known evidence must not use a remote search')});
assert.equal(await clinicalEdition({lesson:[]},newTopic,[],{...fixtureOpts,findGuidance:()=>assert.fail('An empty lesson must not trigger a literature lookup')}),null);
let completions=0;
await clinicalEdition(topic,sourceTopic('cardio-htn'),[],{generate:async(prompt,input)=>{
 if(completions++===0)throw Error('provider_incomplete');
 assert.match(input.correction,/provider_incomplete/);return professionalAnswer;
}});
assert.equal(completions,2);
await assert.rejects(clinicalEdition(topic,sourceTopic('cardio-htn'),[],{generate:async()=>{throw Error('provider_incomplete');}}),/provider_unavailable/);
const unitTest=structuredClone(topic);unitTest.lesson[0].paragraphs[0].text+=' مقدار ۹ میلی‌گرم.';
await assert.rejects(clinicalEdition(unitTest,sourceTopic('cardio-htn'),[],{generate:async()=>({...professionalAnswer,paragraphs:[clinicalParagraphs[0]+' مقدار ۹ گرم.',...clinicalParagraphs.slice(1)]})}),/copy_style_review_required/);
const repeatUrl=structuredClone(topic);repeatUrl.sources.push({...repeatUrl.sources[0],id:'other-section',title:'Hypertension in adults — review and monitoring'});
repeatUrl.lesson[0].paragraphs[5].sourceRefs=[{sourceId:'other-section'}];
const citedSections=await clinicalEdition(repeatUrl,sourceTopic('cardio-htn'),[],fixtureOpts);
assert.equal(citedSections.references.length,2,'Distinct referenced recommendation sections sharing a URL must survive');
console.log('PASS clinician bedside edition, linked decision evidence and section provenance, numeric safeguards, source rejection and bounded provider recovery.');

const inbox=await (await post('list',{view:'drafts'})).json();
assert.deepEqual(inbox.drafts.map(d=>d.id),[specialist.id]);
assert.equal(inbox.drafts[0].options,undefined);
assert.equal(inbox.drafts[0].notified_revision,specialist.revision);
assert.deepEqual((await (await post('list',{view:'history'})).json()).drafts,[]);
const selected={id:specialist.id,revision:specialist.revision};
assert.equal((await post('covers',{...selected,revision:selected.revision-1})).status,409);
assert.equal((await (await post('covers',selected)).json()).options.length,2);
enabledRole='user';assert.equal((await post('covers',selected)).status,403);

// A new approved snapshot gets one English edition. Failed validation keeps the
// approval recoverable; both restaging and live verification use the cached edition.
env.GEMINI_API_KEY='private-gemini';
claimed={...specialist,cover_selected:true,media_path:covers[0].media_path,cover_sha256:covers[0].sha256,image:covers[0].image,
 content:{...copy,paragraphs:[paragraph,paragraph,paragraph+' مقدار ≥۳۰۰ با ICS سنجیده می‌شود.']},snapshot_hash:'e'.repeat(64)};
const healthyParagraph='Blood pressure can rise without causing symptoms. Taking accurate measurements and following up regularly can help you understand your health and make care decisions.';
englishAnswer={title:'Understanding blood pressure',paragraphs:[healthyParagraph,healthyParagraph,healthyParagraph+' Consider a threshold of ≥300 with ICS.'],image_alt:'Blood pressure illustration',hashtags:['#BloodPressure','#Health']};
const claim=()=>post('publisher',{action:'claim'},'Bearer fixture-publisher');
const initialClaim=await claim(),claimPayload=await initialClaim.json();assert.equal(initialClaim.status,200,JSON.stringify({response:claimPayload.error,source:englishMaterial(core.publicArticle(claimed))}));const translated=claimPayload.draft.article;assert.equal(translated.body_en,englishAnswer.paragraphs.join('\n\n'));assert.equal(translated.author_en,'Dr. Amir Houshang Gerami');assert.equal(translated.body_fa,claimed.content.paragraphs.join('\n\n'));assert.equal(translationCalls,1);
assert.deepEqual(core.publicArticle(claimed),translated);
assert.deepEqual((await (await claim()).json()).draft.article,translated);assert.equal(translationCalls,1);
claimed.snapshot_hash='f'.repeat(64);englishAnswer.paragraphs[2]=healthyParagraph+' Consider a threshold of ≤300 with ICS.';assert.equal((await claim()).status,503);
assert.equal(claimReceipt.p_data.error,'translation_invalid');assert.equal(translationCalls,3);
assert.match(prompts.at(-1),/paragraph 3.*quantities.*≥300/);
englishAnswer.paragraphs[2]='Threshold ≥300 with ICS.';assert.equal((await claim()).status,503,'reject obvious truncation');
englishAnswer.paragraphs[2]=healthyParagraph+' Consider a threshold of ≥300 with ICS.';
translationFinish='MAX_TOKENS';assert.equal((await claim()).status,503);assert.equal(claimReceipt.p_data.error,'translation_incomplete');
translationFinish='STOP';translationStatus=429;const beforeQuota=translationCalls;assert.equal((await claim()).status,503);assert.equal(claimReceipt.p_data.error,'translation_quota');assert.equal(translationCalls,beforeQuota+1);
translationStatus=503;assert.equal((await claim()).status,503);assert.equal(claimReceipt.p_data.error,'translation_unavailable');
assert.equal(claimed.english_edition.snapshot_hash,'e'.repeat(64),'a failed translation must not replace the existing edition');
translationStatus=200;const beforeRepair=translationCalls;firstAnswer={...englishAnswer,paragraphs:[]};const repaired=await (await claim()).json();
assert.equal(repaired.draft.article.body_en,englishAnswer.paragraphs.join('\n\n'));assert.equal(translationCalls,beforeRepair+2);
assert.match(prompts.at(-1),/exactly 3 translated paragraph strings/);
const ecg={...englishMaterial(core.publicArticle(claimed)),paragraphs:['aVL و V4R در این متن به طور کامل بررسی شدند.']};
const ecgResponse={...englishAnswer,paragraphs:['The aVR and V4 leads were both discussed in detail here.']};
assert.throws(()=>validateEnglish(ecg,ecgResponse),/translation_invalid/);
ecgResponse.paragraphs=['Both aVL and V4R were discussed in detail in this text.'];assert.doesNotThrow(()=>validateEnglish(ecg,ecgResponse));
const goodPath=claimed.media_path;claimed.media_path='bad-digest.jpg';assert.equal((await claim()).status,503);
assert.equal(claimReceipt.p_data.error,'invalid_image');claimed.media_path=goodPath;
const primaryModel='gemini-3.1-flash-lite',backup='gemini-2.5-flash-lite';
listedModels=[primaryModel,'gemini-3-flash','gemini-2.5-flash-image',backup,'gemini-3.5-pro','gemini-9-flash-lite']
 .map(name=>({name:'models/'+name,supportedGenerationMethods:name==='gemini-9-flash-lite'?['embedContent']:['generateContent']}));
claimed.snapshot_hash='1'.repeat(64);translationStatus=429;attemptedModels=[];
const beforeDiscovery=modelLists;
assert.equal((await claim()).status,200);assert.deepEqual(attemptedModels,[primaryModel,backup]);assert.equal(modelLists,beforeDiscovery+1);
assert.equal(claimed.english_edition.model,backup);assert.equal(claimed.english_edition.snapshot_hash,claimed.snapshot_hash);
assert.equal((await claim()).status,200);assert.equal(attemptedModels.length,2,'cached alternate is reused');
claimed.snapshot_hash='2'.repeat(64);translationStatus=200;attemptedModels=[];primaryAnswer={...englishAnswer,paragraphs:[]};
assert.equal((await claim()).status,200);assert.deepEqual(attemptedModels,[primaryModel,primaryModel,backup]);assert.equal(modelLists,beforeDiscovery+1,'catalogue cached');
primaryAnswer=null;env.GERAMI_EDITORIAL_TRANSLATION_FALLBACKS='not-advertised,gemini-3-flash';
claimed.snapshot_hash='3'.repeat(64);translationStatus=503;alternateStatus=429;attemptedModels=[];
assert.equal((await claim()).status,503);assert.equal(claimReceipt.p_data.error,'translation_quota');assert.deepEqual(attemptedModels,[primaryModel,'gemini-3-flash']);
translationStatus=200;alternateStatus=200;translationFinish='SAFETY';attemptedModels=[];
assert.equal((await claim()).status,503);assert.equal(claimReceipt.p_data.error,'translation_review_required');assert.deepEqual(attemptedModels,[primaryModel]);
assert.equal(claimed.english_edition.snapshot_hash,'2'.repeat(64));
translationStatus=200;translationFinish='STOP';delete env.GERAMI_EDITORIAL_TRANSLATION_FALLBACKS;
claimed.snapshot_hash='4'.repeat(64);
claimed.content={...claimed.content,paragraphs:Array.from({length:8},(_,i)=>'بند '+i+' '+paragraph.repeat(5))};
englishAnswer={...englishAnswer,paragraphs:claimed.content.paragraphs.map((_,i)=>'Paragraph '+i+' '+healthyParagraph.repeat(5))};
const longRelease=await claim();assert.equal(longRelease.status,200);
const longArticle=(await longRelease.json()).draft.article;
assert.equal(longArticle.body_en,englishAnswer.paragraphs.join('\n\n'));
assert.equal(longArticle.body_fa,claimed.content.paragraphs.join('\n\n'));
assert.deepEqual(longArticle.sources,specialist.source.clinical_references);

console.log('PASS English snapshot reuse, constrained response and guided correction, clinical fidelity, provider errors and media failure receipts.');

enabledRole='admin';
const newJob='00000000-0000-4000-8000-000000000007';
assert.deepEqual(await (await post('run',{request_id:newJob,audience:'professional'})).json(),{queued:true,job_id:newJob});
assert.equal((await post('run',{audience:'unknown'})).status,400);
assert.equal((await post('settings',{enabled:true,hour:9,categories:['pulm'],daily_count:97})).status,400);
assert.equal((await post('settings',{enabled:true,hour:9,categories:['pulm'],daily_count:10})).status,200);
assert.equal((await (await post('schedule',{job_id:newJob})).json()).next_generation_at,'2026-11-26T05:30:00Z');

const exact={id:specialist.id,revision:specialist.revision,snapshot_hash:specialist.snapshot_hash};
assert.equal((await post('publish',{...exact,snapshot_hash:'stale',mode:'auto'})).status,409);
assert.equal((await post('publish',{...exact,mode:'manual',local_time:'2040-01-02T00:15Z'})).status,400);
assert.equal((await post('publish',{...exact,mode:'now',local_time:'2040-01-02T00:15'})).status,400);
for(const request of [{mode:'auto'},{mode:'manual',local_time:'2040-01-02T00:15'},{}]){
 const before=pending.length,result=await (await post('publish',{...exact,...request})).json();
 assert.equal(result.publication_mode,request.mode||'now');assert.equal(result.status,'approved');
 assert.equal(pending.length-before,request.mode?0:1,'Only an immediately due version wakes dispatch');
}
console.log('PASS exact-version dashboard scheduling, Tehran timestamp contract, future dispatch suppression and immediate release.');

// A temporary image-provider outage must not suppress either edition or recreate
// a durable draft when the same worker is resumed.
imagesAvailable=false;
for(audience of ['patients','professional']){
 drafts=[];pending=[];
 const before=inserted,searches=discoveries;
 await post('job',payload);await Promise.all(pending);
 assert.equal(jobStatus,'complete');
 assert.equal(inserted,before+1);
 assert.equal(drafts[0].status,'draft');
 assert.equal(drafts[0].source.audience,audience);
 assert(drafts[0].content.paragraphs.length>=3);
 assert.equal(drafts[0].image,'');
 assert.equal(drafts[0].cover_selected,false);
 assert.equal(drafts[0].notified_revision,drafts[0].revision);
 const queries=discoveries-searches;assert(queries>0&&queries<=3,'One bounded search of up to three distinct subject queries per draft run');
 pending=[];await post('job',payload);await Promise.all(pending);
 assert.equal(inserted,before+1);
}
console.log('PASS durable public and specialist drafts during image-provider outage and no duplicates after worker retry.');

const textOnly=drafts[0],editKey={id:textOnly.id,revision:textOnly.revision},searchCount=discoveries;
assert.deepEqual(await (await post('covers',editKey)).json(),{options:[],preview:null,revision:textOnly.revision});
assert.equal(discoveries,searchCount);
assert.equal((await post('covers',{...editKey,revision:textOnly.revision-1,discover:true})).status,409);
assert.equal(discoveries,searchCount,'Stale cover discovery must not search');
textOnly.status='approved';assert.equal((await post('covers',{...editKey,discover:true})).status,409);textOnly.status='draft';
assert.equal(discoveries,searchCount,'A locked draft must not search');
await post('covers',{...editKey,discover:true});
assert(discoveries>searchCount,'An explicit request must attempt fresh discovery');
// An invalid edit must identify the field while leaving the approved inputs alone.
for(const [patch,code] of [
 [{title:''},'invalid_text_title'],[{summary:'x'.repeat(241)},'invalid_text_summary'],
 [{paragraphs:[paragraph]},'paragraph_count'],[{paragraphs:['x',paragraph,paragraph]},'body_length'],
 [{paragraphs:['x'.repeat(1601),paragraph,paragraph]},'invalid_text_paragraph'],
 [{hashtags:['#OK','#invalid/tag']},'invalid_tag']
]){
 const response=await post('edit',{...editKey,content:{...copy,...patch}});
 assert.equal(response.status,422);
 assert.deepEqual(await response.json(),{error:code});
}
const ownerImage={base64:Buffer.from(photo1).toString('base64'),mime:'image/jpeg'};
assert.equal((await post('image',{...editKey,...ownerImage})).status,200);
assert.equal(lastCoverEdit.cover_custom,true);assert.equal(lastCoverEdit.cover_reset,true);
assert.equal(lastCoverEdit.media_path,textOnly.id+'/'+covers[0].sha256+'.jpg');
Object.assign(textOnly,{media_path:lastCoverEdit.media_path,image:lastCoverEdit.image,cover_sha256:covers[0].sha256,
 cover_selected:true,selected_cover_id:null,source:{...textOnly.source,cover:{provider:'owner-upload',sha256:covers[0].sha256,label:'تصویر انتخابی پزشک'}}});
assert.equal(await core.snapshotHash(textOnly),lastCoverEdit.snapshot_hash);
const customGallery=await (await post('covers',editKey)).json();
assert.equal(customGallery.options.length,1);assert.equal(customGallery.options[0].selected,true);
const afterDiscovery=discoveries;assert.equal((await post('covers',{...editKey,discover:true})).status,409);assert.equal(discoveries,afterDiscovery);
assert(customGallery.preview);assert.equal(customGallery.options[0].preview,customGallery.preview);
assert.equal((await post('image',{...editKey,reset:true})).status,200);
assert.equal(lastCoverEdit.image,'');assert.equal(lastCoverEdit.media_path,null);assert.equal(lastCoverEdit.cover_custom,false);
console.log('PASS text-only gallery, private owner upload snapshot, selected preview and reset without automatic candidates.');
