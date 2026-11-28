const actions=new Set(['review-groups','detail','publish','list','covers','schedule','settings','run','edit','image','notify','retry','reopen','choose','health']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createRequestMetrics(){
 const samples=[],listeners=new Set();
 return {
  record({action,status,durationMs,requestId,at=new Date().toISOString()}){
   if(!actions.has(action)||!Number.isInteger(status)||status<0||status>599||!Number.isFinite(durationMs)||durationMs<0)return;
   samples.push({action,status,durationMs:Math.round(durationMs),requestId:uuid.test(requestId||'')?requestId:'',at:Number.isFinite(Date.parse(at))?new Date(at).toISOString():null});
   if(samples.length>50)samples.shift();
   for(const listener of listeners)try{listener();}catch{/* Monitoring must never interrupt a save. */}
  },
  summary(){
   const sorted=samples.map(s=>s.durationMs).sort((a,b)=>a-b),failed=s=>s.status<200||s.status>=300,error=samples.findLast(failed);
   return {count:samples.length,failures:samples.filter(failed).length,p95:samples.length>=5?sorted[Math.ceil(.95*sorted.length)-1]:null,
    lastSuccessAt:samples.findLast(s=>!failed(s))?.at||null,lastError:error?{...error}:null};
  },
  subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}
 };
}
const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const digits=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:1});
const date=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'});
const stamp=value=>value&&Number.isFinite(Date.parse(value))?date.format(new Date(value)):'ثبت نشده';
const states={queued:'در صف',waiting_provider:'منتظر سرویس',processing:'در حال تولید',approved:'تاییدشده و در صف',publishing:'در حال ثبت',verifying:'منتظر نسخه زنده',published:'منتشرشده',complete:'انجام‌شده',publish_error:'خطای انتشار'};
function age(value,observedAt){
 const seconds=(Date.parse(observedAt)-Date.parse(value))/1000;
 if(!Number.isFinite(seconds))return 'زمان نامشخص';
 if(seconds<0)return 'زمان ثبت جلوتر از ساعت سرور است';
 if(seconds<60)return digits.format(Math.floor(seconds))+' ثانیه پیش';
 if(seconds<3600)return digits.format(Math.floor(seconds/60))+' دقیقه پیش';
 return digits.format(Math.floor(seconds/3600))+' ساعت پیش';
}
export function createHealthPanel({api,metrics,active}){
 const element=node('details','','panel editorial-health'),summary=node('summary','سلامت و سرعت تولید محتوا');
 const readings=node('div','','editorial-health-readings'),queue=node('div','','editorial-health-queue'),notice=node('p');notice.setAttribute('role','status');
 const refresh=node('button','تازه‌کردن وضعیت صف','tool-button');refresh.type='button';
 element.append(summary,node('p','زمان درخواست‌ها فقط مربوط به همین تب است؛ با بارگذاری دوباره پاک می‌شود. اطلاعات صف هنگام باز کردن این بخش یا تازه‌کردن دریافت می‌شود.'),readings,refresh,notice,queue);
 let snapshot=null,requested=false,loading=false;
 function render(){
  if(!active()||!element.open)return;
  const m=metrics.summary();
  readings.replaceChildren(node('p','نمونه‌های اخیر این تب: '+digits.format(m.count)+' از حداکثر ۵۰؛ ناموفق: '+digits.format(m.failures)),
   node('p',m.p95==null?'برای نمایش صدک ۹۵ دست‌کم ۵ درخواست لازم است.':'۹۵٪ درخواست‌های اخیر این تب در حدود '+digits.format(m.p95/1000)+' ثانیه یا کمتر پایان یافته‌اند؛ شامل زمان شبکه و سرور.'),
   node('p','آخرین پاسخ موفق در این نمونه‌ها: '+stamp(m.lastSuccessAt)));
  if(m.lastError){
   const e=m.lastError;readings.append(node('p','آخرین درخواست ناموفق: '+e.action+'؛ '+(e.status?'HTTP '+e.status:'ارتباط یا پاسخ نامعتبر')));
   if(e.requestId){const line=node('p','شناسه پیگیری خطا: '),code=node('code',e.requestId);code.dir='ltr';code.style.unicodeBidi='isolate';code.style.display='inline-block';code.style.maxWidth='100%';code.style.overflowWrap='anywhere';line.append(code);readings.append(line);}
  }
  if(!snapshot)return;
  queue.replaceChildren(node('p','زمان دریافت وضعیت از سرور: '+stamp(snapshot.observedAt)));
  for(const [key,label] of [['oldestJob','قدیمی‌ترین کار منتظر تولید'],['activeJob','کار تولید در حال اجرا'],['lastCompleteJob','آخرین ثبت کار انجام‌شده'],['oldestApproved','قدیمی‌ترین تایید در صف انتشار'],['activePublication','انتشار در حال اجرا'],['lastPublishedState','آخرین به‌روزرسانی مورد منتشرشده'],['lastPublicationError','آخرین خطای ثبت‌شده انتشار']]){
   const row=snapshot[key];queue.append(node('p',label+': '+(row?(states[row.status]||'نامشخص')+'؛ آخرین تغییر '+age(row.updated_at,snapshot.observedAt):'موردی ثبت نشده')));
   if(row&&['oldestJob','oldestApproved'].includes(key))queue.append(node('small','زمان ورود: '+stamp(row.approved_at||row.created_at)+'؛ برنامه اجرا: '+stamp(row.scheduled_for||row.scheduled_at)+'؛ تلاش بعدی: '+stamp(row.publication_retry_at||row.next_attempt_at)));
  }
  queue.append(node('small','زمان‌ها مربوط به آخرین تغییر وضعیت هستند. موعدهای آینده به معنی توقف صف نیستند. این بخش آمار کل سایت یا سرعت اینترنت کاربران دیگر را نشان نمی‌دهد.'));
 }
 async function load(){
  if(loading||!active())return;loading=true;requested=true;refresh.disabled=true;notice.textContent='در حال دریافت وضعیت صف…';
  try{const data=await api('health');if(!active())return;if(!data||!Number.isFinite(Date.parse(data.observedAt)))throw Error('invalid_health');snapshot=data;notice.textContent='وضعیت صف دریافت شد.';render();}
  catch{if(active())notice.textContent='دریافت وضعیت صف کامل نشد. اطلاعات قبلی با زمان دریافت خودش باقی می‌ماند؛ ویرایش پیش‌نویس‌ها ادامه دارد.';}
  finally{loading=false;refresh.disabled=false;}
 }
 const unsubscribe=metrics.subscribe(()=>{if(!active())dispose();else render();});
 function check(){if(!active())dispose();}
 function dispose(){unsubscribe();window.removeEventListener('hashchange',check);}
 window.addEventListener('hashchange',check);
 element.ontoggle=()=>{if(element.open){render();if(!requested)load();}};
 refresh.onclick=load;return {element,dispose};
}
