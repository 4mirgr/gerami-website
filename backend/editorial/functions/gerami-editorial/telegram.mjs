import {SITE,PROJECT,sha,validateCopy,validImage,publicArticle,editorialReferences} from './core.mjs';
const marker='✏️ ویرایش پست سایت';
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const stateLabels={draft:'منتظر بازبینی',approved:'تأیید شما ثبت شده؛ در صف انتشار',publishing:'در حال بررسی و ثبت نسخه',verifying:'در انتظار تأیید نسخهٔ زنده',published:'منتشرشده',publish_error:'انتشار کامل نشده؛ نسخهٔ تأییدشده محفوظ است',rejected:'کنار گذاشته‌شده'};
const readership=d=>d.source?.audience==='professional'?'ویژه پزشکان':'برای عموم';
const sourcesLine=d=>'منابع:\n'+editorialReferences(d.source).map(ref=>ref.title+'\n'+ref.url).join('\n');
const editorLink={text:'✏️ ویرایش متن کامل در پنل',url:SITE+'/admin/#auto-posts'};
const panelEdit=d=>d.content.paragraphs.join('\n\n').length>4096;
const editButton=(d,capability)=>panelEdit(d)?editorLink:{text:'✏️ ویرایش متن',callback_data:'webpost:e:'+capability};
const paragraphRange=d=>d.source?.audience==='professional'?'۳ تا ۱۰':'۳ تا ۵';
function previewParts(text){
 const parts=[];
 while(text.length>3500){
  let end=text.lastIndexOf('\n',3499)+1;
  if(end<1000)end=text.lastIndexOf(' ',3499)+1;
  if(end<1000)end=/[\uD800-\uDBFF]/.test(text[3499])?3499:3500;
  parts.push(text.slice(0,end));
  text=text.slice(end);
 }
 parts.push(text);
 return parts;
}
export function createTelegramEditorial({db,rpc,mutate,telegram,chat,owner,storage,remote,snapshot,githubToken,background,media,fetcher=fetch}){
 const say=async(text,reply_markup)=>telegram('sendMessage',{chat_id:await chat(),text,...(reply_markup?{reply_markup}:{}),link_preview_options:{is_disabled:true}});
 const current=async id=>(await db('gerami_editorial_drafts?id=eq.'+id+'&select=*'))[0];
 async function verifiedOwner(){const id=await owner();if(!await rpc('telegram_owner',{p_owner:id}))throw Error('owner_disabled');return id;}
 async function retire(d){
  const scope='&revision=eq.'+d.revision+'&snapshot_hash=eq.'+d.snapshot_hash+(d.notification_nonce?'&notification_nonce=eq.'+d.notification_nonce:'');
  const previews=await db('gerami_editorial_previews?draft_id=eq.'+d.id+scope+'&select=control_message_id');
  const ids=new Set([d.telegram_message_id,...previews.map(p=>p.control_message_id)].filter(Boolean));
  for(const id of ids){await telegram('editMessageReplyMarkup',{chat_id:await chat(),message_id:id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});await db('gerami_editorial_previews?draft_id=eq.'+d.id+'&control_message_id=eq.'+id+scope,{retired_at:new Date().toISOString()},'PATCH');}
 }
 async function cover(d){
  if(!d.media_path)throw Error('image_options_pending');
  const r=await storage('object/gerami-editorial/'+d.media_path);
  const bytes=new Uint8Array(await r.arrayBuffer()),mime=(r.headers.get('Content-Type')||'image/jpeg').split(';')[0];
  if(!validImage(bytes,mime))throw Error('invalid_image');return {bytes,mime,hash:await sha(bytes)};
 }
 async function notify(d,{force=false}={}){
  if(d.status!=='draft'||!force&&(d.notified_revision===d.revision||d.notification_attempts>=3||Date.parse(d.next_notification_at)>Date.now()))return false;
  await verifiedOwner();
  const sessions=await db('gerami_editorial_telegram_sessions?draft_id=eq.'+d.id+'&revision=eq.'+d.revision+'&select=expires_at');
  if(sessions.some(s=>Date.parse(s.expires_at)>Date.now()))return false;
  if(media||d.cover_required){
   const manual=d.cover_required&&!d.cover_pack&&(!d.image||d.cover_selected&&!d.selected_cover_id&&d.source?.cover?.provider==='owner-upload');
   const prepared=manual?d:await media.ensure(d);
   if(prepared.revision!==d.revision)await retire(d);
   return notifyChoices(prepared);
  }
  const selected=await cover(d);await retire(d);
  const capability=crypto.randomUUID().replaceAll('-',''),hash=await sha(capability),target=await chat();
  await rpc('begin_preview',{p_id:d.id,p_revision:d.revision,p_hash:hash});
  const form=new FormData();form.append('chat_id',target);form.append('photo',new Blob([selected.bytes],{type:selected.mime}),'cover.'+(selected.mime==='image/jpeg'?'jpg':'webp'));
  form.append('caption','📝 پیش‌نویس سایت · '+readership(d)+' · نسخه '+d.revision+'\n'+d.content.title+'\n\n'+d.content.summary+'\n\nمتن کامل در پاسخ همین تصویر آمده است. انتشار فقط با تأیید شماست.');
  const photo=await telegram('sendPhoto',form);
  const text=d.content.title+'\n\n'+d.content.paragraphs.join('\n\n')+'\n\n'+d.content.hashtags.join(' ')+'\n\nدسته: '+d.category+'\n'+sourcesLine(d);
  const messages=[];for(const part of previewParts(text)){const sent=await telegram('sendMessage',{chat_id:target,text:'📝 متن کامل · '+readership(d)+'\n'+part,reply_parameters:{message_id:photo.message_id},link_preview_options:{is_disabled:true}});messages.push(sent.message_id);}
  await rpc('register_preview',{p_id:d.id,p_revision:d.revision,p_snapshot:d.snapshot_hash,p_hash:hash,p_photo:photo.message_id,p_text:messages,p_photo_hash:selected.hash});
  const keyboard={inline_keyboard:[[{text:'✅ انتشار همین نسخه',callback_data:'webpost:a:'+capability}],[editButton(d,capability),{text:'ویرایش عنوان',callback_data:'webpost:t:'+capability}],[{text:'🖼 تغییر تصویر',callback_data:'webpost:c:'+capability},{text:'کنار گذاشتن',callback_data:'webpost:r:'+capability}],[{text:'مدیریت سایت',url:SITE+'/admin/#auto-posts'}]]};
  try{await telegram('editMessageReplyMarkup',{chat_id:target,message_id:photo.message_id,reply_markup:keyboard});}catch(e){await db('gerami_editorial_drafts?id=eq.'+d.id+'&revision=eq.'+d.revision+'&approval_hash=eq.'+hash,{notified_revision:null},'PATCH');throw e;}
  const fresh=await current(d.id);if(fresh.revision!==d.revision||fresh.status!=='draft'||fresh.approval_hash!==hash)await telegram('editMessageReplyMarkup',{chat_id:target,message_id:photo.message_id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});
  return true;
 }
 async function notifyChoices(d){
  const candidates=await media.options(d),loaded=[];for(const o of candidates)loaded.push(await media.load(o));
  const variants=await Promise.all(candidates.map(async(o,i)=>{const capability=crypto.randomUUID().replaceAll('-','');return {o,capability,hash:await sha(capability),loaded:loaded[i],selected:!!d.cover_selected&&o.id===d.selected_cover_id};}));
  const textOnly=variants.length===0;
  if(textOnly){
   const capability=crypto.randomUUID().replaceAll('-','');
   variants.push({capability,hash:await sha(capability),selected:false});
  }
  const attempt=(variants.find(v=>v.selected)||variants[0]).hash;await retire(d);await rpc('begin_preview',{p_id:d.id,p_revision:d.revision,p_hash:attempt});
  const target=await chat();for(let i=0;i<variants.length;i++){
   const v=variants[i];
   if(textOnly){
    v.control=await say('📝 پیش‌نویس سایت · '+readership(d)+' · نسخه '+d.revision+'\n'+d.content.title+'\n'+d.content.summary+'\n\nمتن آماده است. برای افزودن تصویر، «تصویر دلخواه» را بزنید یا لینک عکس را در پنل مدیریت وارد کنید.');
    continue;
   }
   const form=new FormData();form.append('chat_id',target);form.append('photo',new Blob([v.loaded.bytes],{type:v.loaded.mime}),'cover.'+(v.loaded.mime==='image/webp'?'webp':'jpg'));
   form.append('caption','📝 پیش‌نویس سایت · '+readership(d)+' · نسخه '+d.revision+'\nگزینهٔ '+(i+1)+(v.selected?' · ✅ تصویر انتخاب‌شده':'')+'\n'+v.o.label+'\n\n'+d.content.title+'\n'+d.content.summary+'\n\n'+d.category);
   v.control=await telegram('sendPhoto',form);
  }
  const text=d.content.title+'\n\n'+d.content.paragraphs.join('\n\n')+'\n\n'+d.content.hashtags.join(' ')+'\n\nمسیر موضوع: '+d.category+'\n'+sourcesLine(d)+'\n'+(candidates.length===2?'یکی از دو تصویر را انتخاب کنید.':textOnly?'تصویر شاخص را پیش از انتشار اضافه کنید.':'تصویر دلخواه شما به همین نسخه پیوست شده است.');
  const messages=[];for(const part of previewParts(text)){const m=await telegram('sendMessage',{chat_id:target,text:'📝 متن کامل · '+readership(d)+'\n'+part,reply_parameters:{message_id:variants[0].control.message_id},link_preview_options:{is_disabled:true}});messages.push(m.message_id);}
  try{
   if(variants.length===1){
    const v=variants[0];
    await rpc('register_manual_preview',{p_id:d.id,p_revision:d.revision,p_snapshot:d.snapshot_hash,p_attempt:attempt,p_message:v.control.message_id,p_text:messages,p_photo_hash:v.loaded?.hash??null});
   }else await rpc('register_choices',{p_id:d.id,p_revision:d.revision,p_snapshot:d.snapshot_hash,p_entries:variants.map(v=>({message_id:v.control.message_id,hash:v.hash,candidate_id:v.o.id,photo_hash:v.loaded.hash})),p_text:messages,p_attempt:attempt});
  for(const v of variants){const rows=[];
   if(v.selected)rows.push([{text:'✅ انتشار با همین تصویر و متن',callback_data:'webpost:a:'+v.capability}]);
   else if(!textOnly)rows.push([{text:'انتخاب این تصویر',callback_data:'webpost:i:'+v.capability}]);
   rows.push([editButton(d,v.capability),{text:'ویرایش عنوان',callback_data:'webpost:t:'+v.capability}],[{text:'🖼 تصویر دلخواه',callback_data:'webpost:c:'+v.capability},{text:'کنار گذاشتن',callback_data:'webpost:r:'+v.capability}]);
   if(textOnly)rows.push([{text:'افزودن عکس یا لینک در پنل',url:SITE+'/admin/#auto-posts'}]);
   await telegram('editMessageReplyMarkup',{chat_id:target,message_id:v.control.message_id,reply_markup:{inline_keyboard:rows}});
  }}catch(e){
   for(const v of variants)await telegram('editMessageReplyMarkup',{chat_id:target,message_id:v.control.message_id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});
   if(['stale_approval','stale_revision','draft_locked'].includes(e.message))return false;
   await db('gerami_editorial_drafts?id=eq.'+d.id+'&revision=eq.'+d.revision+'&notification_nonce=eq.'+attempt,{notified_revision:null},'PATCH');await retire({...d,notification_nonce:attempt});throw e;
  }
  const updated=await current(d.id);if(updated.revision!==d.revision||updated.status!=='draft'||updated.notification_nonce!==attempt){for(const v of variants)await telegram('editMessageReplyMarkup',{chat_id:target,message_id:v.control.message_id,reply_markup:{inline_keyboard:[]}}).catch(()=>{});return false;}
  return true;
 }
 async function wake(force=false){
  if(!await rpc('claim_signal',{p_force:force}))return {requested:false};
  const credential=githubToken();let code='github_token_missing',diagnostic=null;
  if(credential){try{const r=await fetcher('https://api.github.com/repos/4mirgr/gerami-website/actions/workflows/editorial-publish.yml/dispatches',{method:'POST',headers:{Authorization:'Bearer '+credential,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'gerami-editorial'},body:JSON.stringify({ref:'main'}),redirect:'error',signal:AbortSignal.timeout(10000)});if(r.status===204)code=null;else{code='github_dispatch_'+r.status;const problem=await r.json().catch(()=>({}));diagnostic={github_response:r.headers.has('x-github-request-id'),reason:/Resource not accessible/.test(problem.message||'')?'token_permission_denied':problem.message==='Bad credentials'?'invalid_token':/rate limit/i.test(problem.message||'')?'rate_limited':'unclassified',rate_remaining:Number(r.headers.get('x-ratelimit-remaining')||-1)};}}catch{code='github_dispatch_unavailable';}}
  await db('gerami_editorial_publisher_signal?singleton=eq.true',{last_error:code},'PATCH');return {requested:!code,error:code,...(diagnostic?{diagnostic}:{})};
 }
 async function wakeAndReport(){const result=await wake();if(result.error)await say('تأیید شما محفوظ است، اما شروع فوری انتشار انجام نشد. پیگیری اتصال انتشار لازم است؛ پست بدون تأیید تازه تغییر نمی‌کند.',{inline_keyboard:[[{text:'پیشنهادها',callback_data:'webpost:list'}]]});}
 async function showState(d){
  const markup={inline_keyboard:[[{text:'تازه‌سازی وضعیت',callback_data:'webpost:status:'+d.id},{text:'پیشنهادهای آماده',callback_data:'webpost:list'}]]};
  if(d.status==='approved')markup.inline_keyboard.unshift([{text:'شروع انتشار نسخهٔ تأییدشده',callback_data:'webpost:retry:'+d.id}]);
  if(d.status==='publish_error')markup.inline_keyboard.unshift([{text:'تلاش دوبارهٔ انتشار نسخهٔ تأییدشده',callback_data:'webpost:retry:'+d.id}]);
  await say('وضعیت پست «'+d.content.title+'»\n'+(stateLabels[d.status]||d.status)+(d.status==='published'?'\n'+SITE+publicArticle(d).url:''),markup);
 }
 async function listing(){await rpc('request_operation',{p_kind:'resend_previews',p_payload:{}});await say('ارسال پیش‌نویس‌های آماده برای بازبینی آغاز شد. برای هر پست از آخرین نسخه استفاده کنید.');}
 async function callback(c,actor){
  if(c.data==='webpost:list'){await listing();return {outcome:'previews_sent'};}
  if(/^webpost:(status|retry):[a-f0-9-]{36}$/.test(c.data||'')){
   const id=c.data.split(':')[2],d=await current(id);if(!d)return {outcome:'not_found'};
   if(c.data.startsWith('webpost:retry:')&&['approved','publish_error'].includes(d.status)&&d.approved_by===actor){if(d.status==='publish_error')await mutate(d,'retry');background(wakeAndReport());}
   await showState(await current(id));return {outcome:'status',draft_id:id,revision:d.revision};
  }
  if(!/^webpost:[aertci]:[a-f0-9]{32}$/.test(c.data||''))return {outcome:'unsupported'};
  const hash=await sha(c.data.slice(10)),p=(await db('gerami_editorial_previews?approval_hash=eq.'+hash+'&control_message_id=eq.'+c.message.message_id+'&select=*'))[0];
  if(!p||p.retired_at){await say('این دکمه مربوط به پیام قدیمی است. برای بازبینی، پیشنهاد فعلی را با دکمه‌های تازه می‌فرستم.');await listing();return {outcome:'stale_preview'};}
  let d=await current(p.draft_id);if(!d||d.revision!==p.revision||d.snapshot_hash!==p.snapshot_hash){await say('این نسخه ویرایش شده است؛ دکمهٔ قبلی اجازهٔ انتشار متن جدید را ندارد.');if(d?.status==='draft')await notify(d,{force:true});return {outcome:'stale_revision',draft_id:p.draft_id,revision:p.revision};}
  if(c.data[8]==='i'){
   const option=(await media.options(d)).find(o=>o.id===p.candidate_id);if(!option)throw Error('stale_approval');
   await media.choose(d,option,actor,{hash,message:c.message.message_id});await retire(d);await say('✅ تصویر انتخاب شد. نسخهٔ تازه را با هر دو گزینه می‌فرستم؛ دکمهٔ انتشار زیر تصویر انتخاب‌شده است.');await notify(await current(d.id),{force:true});return {outcome:'cover_selected',draft_id:d.id,revision:d.revision+1};
  }
  const action=({a:'approve',r:'reject',e:'body',t:'title',c:'image'})[c.data[8]];
  if(['approved','publishing','verifying','published','publish_error'].includes(d.status)){await showState(d);if(d.status==='approved')background(wakeAndReport());return {outcome:'already_approved',draft_id:d.id,revision:d.revision};}
  if(action==='body'&&panelEdit(d)){
   await say('برای ویرایش همهٔ پاراگراف‌های این مطلب، متن کامل آن را در پنل باز کنید.',{inline_keyboard:[[editorLink]]});
   return {outcome:'edit_in_panel',draft_id:d.id,revision:d.revision};
  }
  const result=await rpc('preview_action',{p_hash:hash,p_message:c.message.message_id,p_owner:actor,p_action:action,p_chat:await chat()});
  await retire(d);
  if(action==='approve'){await say('✅ تأیید شما برای پست «'+d.content.title+'» ثبت شد. بررسی انتشار شروع می‌شود؛ پس از نمایش روی سایت، لینک نهایی را می‌فرستم.',{inline_keyboard:[[{text:'وضعیت انتشار',callback_data:'webpost:status:'+d.id}]]});background(wakeAndReport());return {outcome:'approved',draft_id:d.id,revision:d.revision};}
  if(action==='reject'){await say('پیش‌نویس «'+d.content.title+'» کنار گذاشته شد.');return {outcome:'rejected',draft_id:d.id,revision:d.revision};}
  const instructions=action==='body'?'متن کامل جدید را در '+paragraphRange(d)+' پاراگراف با یک خط خالی بین آن‌ها بفرستید.':action==='title'?'عنوان جدید را بفرستید.':'تصویر جدید را به‌صورت عکس بفرستید (نه فایل).';
  const prompt=await say(marker+'\n«'+d.content.title+'» · نسخهٔ '+d.revision+'\n'+instructions+'\nپاسخ بعدی فقط ویرایش همین پست است و آن را منتشر نمی‌کند. برای لغو /cancel را بفرستید.',{force_reply:true,selective:true});
  await db('gerami_editorial_telegram_sessions?chat_id=eq.'+await chat()+'&draft_id=eq.'+d.id+'&revision=eq.'+d.revision+'&session_id=eq.'+result.session_id,{prompt_message_id:prompt.message_id},'PATCH');
  return {outcome:'editing_'+action,draft_id:d.id,revision:d.revision};
 }
 async function message(m,actor){
  const target=await chat(),s=(await db('gerami_editorial_telegram_sessions?chat_id=eq.'+target+'&select=*'))[0];
  if(String(m.text||'').trim()==='/cancel'){const id=await rpc('cancel_telegram',{p_chat:target,p_owner:actor,p_session:s?.session_id||null});await say('ویرایش لغو شد؛ متن ذخیره‌شده تغییر نکرد.');if(id)await notify(await current(id),{force:true});return {outcome:'edit_cancelled'};}
  if(!s){await say('برای تغییر پست، ابتدا «ویرایش متن» یا «تصویر دلخواه» در پیام پیش‌نویس را بزنید.',{inline_keyboard:[[{text:'پیشنهادهای آماده',callback_data:'webpost:list'}]]});return {outcome:'no_edit_session'};}
  const d=await current(s.draft_id);if(Date.parse(s.expires_at)<=Date.now()||d.revision!==s.revision){await rpc('cancel_telegram',{p_chat:target,p_owner:actor,p_session:s?.session_id||null});await say('این ویرایش منقضی یا با نسخهٔ تازه جایگزین شده است. متن شما وارد منابع IntMed نشد.');if(d.status==='draft')await notify(d,{force:true});return {outcome:'edit_expired'};}
  if(!s.prompt_message_id||m.reply_to_message?.message_id!==s.prompt_message_id){await say('برای ذخیرهٔ ویرایش، روی پیام «ویرایش پست سایت» مربوط به همین نسخه پاسخ (Reply) بدهید. می‌توانید با /cancel ویرایش را لغو کنید.');return {outcome:'wrong_edit_prompt'};}
  let next={...d,content:{...d.content}};
  if(s.field==='image'){
   const image=(m.photo||[]).filter(p=>Number(p.file_size)>100&&Number(p.file_size)<=650000).sort((a,b)=>Number(b.file_size)-Number(a.file_size))[0];
   if(!image){await say('لطفاً تصویر را با گزینهٔ «عکس» بفرستید تا تلگرام آن را کوچک کند. متن پست تغییری نکرده است.');return {outcome:'image_required'};}
   const file=await telegram('getFile',{file_id:image.file_id}),path=String(file.file_path||'');if(!/^[A-Za-z0-9_./-]{1,240}$/.test(path)||path.includes('..'))throw Error('invalid_image');
   const r=await telegram('downloadFile',{path}),bytes=new Uint8Array(await r.arrayBuffer());if(!validImage(bytes,'image/jpeg'))throw Error('invalid_image');
   const hash=await sha(bytes),key=d.id+'/'+hash+'.jpg';await storage('object/gerami-editorial/'+key,{method:'POST',headers:{'Content-Type':'image/jpeg','x-upsert':'true'},body:bytes});next.image='/assets/uploads/editorial-'+hash+'.jpg';next.media_path=key;next.cover_selected=true;next.selected_cover_id=null;next.cover_sha256=hash;next.source={...d.source,cover:{provider:'owner-upload',sha256:hash,label:'تصویر انتخابی پزشک'}};
  }else{
   const text=String(m.text||'').trim();if(s.field==='body')next.content.paragraphs=text.split(/\n\s*\n/).map(t=>t.trim()).filter(Boolean);else next.content.title=text;
   try{next.content=validateCopy(next.content,d.source?.audience);}catch{await say(s.field==='body'?'متن ذخیره نشد. لطفاً متن کامل را در '+paragraphRange(d)+' پاراگراف مفید با یک خط خالی بینشان بفرستید. برای لغو /cancel بزنید.':'عنوان ذخیره نشد؛ یک عنوان کوتاه و ساده بفرستید.');return {outcome:'edit_validation_failed'};}
  }
  next.snapshot_hash=await snapshot(next);
  const saved=await rpc('save_telegram',{p_chat:target,p_owner:actor,p_session:s.session_id,p_reply:m.reply_to_message?.message_id||null,p_data:{content:next.content,image:next.image,media_path:next.media_path||null,snapshot_hash:next.snapshot_hash,...(s.field==='image'?{cover_reset:true,cover_custom:true,cover_sha256:next.cover_sha256}:{})}});
  await say('✅ ویرایش ذخیره شد. نسخهٔ '+saved.revision+' را با متن کامل می‌فرستم؛ برای انتشار، همین نسخه را تأیید کنید.');await notify(await current(d.id),{force:true});return {outcome:'edit_saved',draft_id:d.id,revision:saved.revision};
 }
 async function handle(body){
  const c=body.callback_query,m=body.message||c?.message,target=await chat(),sender=c?.from||body.message?.from;
  if(!m||m.chat?.type!=='private'||String(m.chat.id)!==target||String(sender?.id)!==target)throw Error('telegram_sender_denied');
  const actor=await verifiedOwner(),key=c?'cb:'+String(c.id):'msg:'+String(body.update_id);
  if(!/^cb:[A-Za-z0-9_-]{1,128}$/.test(key)&&!/^msg:\d{1,18}$/.test(key))throw Error('invalid_update');
  if(!await rpc('claim_update',{p_key:key}))return {handled:true,duplicate:true};
  if(c&&!body.acknowledged)await telegram('answerCallbackQuery',{callback_query_id:c.id,text:'در حال بررسی…'}).catch(()=>{});
  try{const result=c?await callback(c,actor):await message(body.message,actor);await db('gerami_editorial_telegram_updates?update_key=eq.'+encodeURIComponent(key),{status:'complete',...result},'PATCH');return {handled:true,...result};}
  catch(e){const known=['stale_revision','stale_approval','draft_locked','edit_expired','wrong_edit_prompt','cover_required','image_options_pending'].includes(e.message)?e.message:'telegram_action_failed';await db('gerami_editorial_telegram_updates?update_key=eq.'+encodeURIComponent(key),{status:'complete',outcome:known},'PATCH');await say(known==='draft_locked'?'این نسخه در حال انتشار یا ویرایش است. از «پیشنهادهای آماده» نسخهٔ فعلی را باز کنید.':'این عملیات کامل نشد؛ متن و تصویر ذخیره‌شده محفوظ‌اند. برای ادامه، پیشنهاد فعلی را باز کنید.',{inline_keyboard:[[{text:'پیشنهادهای آماده',callback_data:'webpost:list'}]]}).catch(()=>{});return {handled:true,outcome:known};}
 }
 return {notify,handle,wake,retire,verifiedOwner};
}
