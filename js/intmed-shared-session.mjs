// Hosted IntMed consumes only safe identity metadata. JWTs stay in HttpOnly cookies.
import {accountAPI,getSession,getIntmedEntry,refreshAccount,changed,accountFetchJSON} from './account-client.mjs?v=7d23c611e1932832';

const NEXT='/intmed/',REAUTH_KEY='intmed_shared_reauth';
const DOCUMENT_ENTRY=NEXT+'?connection=document';
const documentEntry=()=>location.pathname+location.search===DOCUMENT_ENTRY;
const SCRIPT_NAMES=['config.js','js/intmed-backend.js','js/intmed-content-review.js','js/intmed-theme.js','js/intmed-registration.js','js/intmed-login.js','js/intmed-datetime.js','js/intmed-exams.js','js/intmed-library.js','js/intmed-dashboard.js','js/intmed-support.js','js/intmed-motion.js','js/intmed-workshop.js','js/intmed-app.js','js/intmed-pwa.js'];
const messages={
 sign_in_required:['برای ورود از حساب مشترک سایت استفاده کنید.','Sign in with your shared website account.'],
 intmed_access_pending:['حساب سایت معتبر است؛ دسترسی آموزشی IntMed هنوز تایید نشده یا معلق است.','Your website account is valid. IntMed educational access is awaiting approval or is suspended.'],
 account_changed:['حساب فعال تغییر کرده است؛ صفحه دوباره باز می‌شود.','The active account changed. The page will reopen.'],
 network_timeout:['زمان پاسخ شبکه تمام شد. دوباره تلاش کنید.','The network response timed out. Please try again.'],
 network_busy:['بررسی دیگری برای حساب در جریان است. دوباره تلاش کنید.','Another account check is still running. Please try again.'],
 network_challenge:['درخواست در مسیر شبکه کامل نشد. از نشانی drgerami-md.ir دوباره تلاش کنید.','The network did not complete this request. Retry from drgerami-md.ir.'],
 account_unavailable:['ارتباط با سرویس حساب برقرار نشد. دوباره تلاش کنید.','The account service could not be reached. Please try again.'],
 invalid_path:['مسیر درخواست معتبر نیست.','The request path is invalid.'],
 invalid_response:['پاسخ سرویس حساب معتبر نیست. دوباره تلاش کنید.','The account service returned an invalid response. Please try again.'],
 invalid_script_contract:['فایل‌های برنامه قابل بررسی نیستند. صفحه را دوباره باز کنید.','The application files could not be verified. Reopen the page.'],
 script_unavailable:['بارگیری فایل‌های برنامه کامل نشد. دوباره تلاش کنید.','The application files did not finish loading. Please try again.'],
 session_expired:['زمان نشست آموزشی تمام شده است. برای ادامه دوباره وارد حساب مشترک شوید.','Your study session has expired. Sign in to your shared account again to continue.'],
 session_unverifiable:['نشست آموزشی قابل بررسی نیست؛ از صفحه حساب دوباره وارد شوید.','Your study session could not be verified. Sign in again from the account page.'],
 checking_access:['در حال بررسی دسترسی آموزشی…','Checking educational access…'],
 loading_app:['در حال بارگیری پنل آموزشی…','Loading your learning panel…'],
 document_connection:['ورود از مسیر جایگزین','Open alternate sign-in route'],
 starting_app:['در حال دریافت پروفایل و سوابق مطالعه…','Loading your profile and study history…'],
 startup_unavailable:['دریافت اطلاعات کامل نشد. اتصال را بررسی کنید و دوباره تلاش کنید.','Your data could not be loaded. Check your connection and try again.'],
 checking:['در حال بررسی حساب سایت و مجوز آموزشی…','Checking your website account and educational access…'],
 heading:['به IntMed خوش آمدید','Welcome to IntMed'],account:['حساب کاربری سایت','Website account'],projects:['پروژه های آموزشی','Educational projects'],retry:['تلاش مجدد','Try again'],
 tagline:['همراه یادگیری پزشکی شما','Your medical learning companion'],loading:['در حال بررسی دسترسی','Checking your access'],attention:['وضعیت دسترسی','Access status'],
 boot_failed:['ورود مشترک کامل نشد؛ دوباره تلاش کنید.','Shared sign-in did not complete. Please try again.'],
 request_failed:['درخواست انجام نشد؛ دوباره تلاش کنید.','The request did not complete. Please try again.']
};
function language(){try{const saved=localStorage.getItem('ahg-lang');if(saved==='en'||saved==='fa')return saved;}catch{}return globalThis.document?.documentElement.lang==='en'?'en':'fa';}
function entryTheme(){let saved;try{saved=localStorage.getItem('bp_theme');}catch{}const theme=['light','dark','night-shift'].includes(saved)?saved:globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme==='dark'?'dark':'light';}
export const intmedSharedText=(key,locale=language())=>(messages[key]||messages.request_failed)[locale==='en'?1:0];
const error=(code,status=0)=>Object.assign(new Error(intmedSharedText(code)),{code,status});
const accountURL=(mode='login',reauth=false)=>'/pages/account.html?'+new URLSearchParams({next:documentEntry()?DOCUMENT_ENTRY:NEXT,...(mode!=='login'?{mode}:{}),...(reauth?{reauth:'1'}:{})});
function hidePrivateUI(){const app=document.getElementById('appRoot');if(app)app.style.display='none';const gate=document.getElementById('loginGate');if(gate)gate.style.display='none';}
function status(message,{retry,accountHref=accountURL()}={}){
 let region=document.getElementById('intmed-shared-status');
 if(!region){region=document.createElement('section');region.id='intmed-shared-status';region.className='login-gate';region.setAttribute('role','status');document.body.append(region);}
 const waiting=['checking','checking_access','loading_app','starting_app'].includes(message);
 region.hidden=false;region.style.display='flex';region.dataset.state=waiting?'loading':'attention';region.setAttribute('aria-busy',String(waiting));region.replaceChildren();
 const card=document.createElement('div');card.className='login-card shared-entry-card';
 const locale=language();document.documentElement.lang=locale;document.documentElement.dir=locale==='en'?'ltr':'rtl';
 region.lang=locale;region.dir=locale==='en'?'ltr':'rtl';
 const top=document.createElement('div');top.className='shared-entry-top';
 const brand=document.createElement('span');brand.className='shared-entry-wordmark';brand.textContent='IntMed';brand.lang='en';
 const toggle=document.createElement('button');toggle.className='shared-entry-language';toggle.type='button';toggle.textContent=locale==='en'?'FA':'English';toggle.lang='en';toggle.setAttribute('aria-label',locale==='en'?'Switch language to Persian':'تغییر زبان به انگلیسی');toggle.dataset.sharedLanguage='true';
 toggle.onclick=()=>{const next=language()==='en'?'fa':'en';try{localStorage.setItem('ahg-lang',next);localStorage.setItem('intmed-language',next);}catch{}document.documentElement.lang=next;document.documentElement.dir=next==='en'?'ltr':'rtl';globalThis.IntMedI18n?.setLanguage?.(next);status(message,{retry,accountHref});};top.append(brand,toggle);
 const emblem=document.createElement('div');emblem.className='shared-entry-emblem';emblem.setAttribute('aria-hidden','true');
 const logo=document.createElement('img');logo.src=NEXT+'assets/logo.png';logo.alt='';logo.width=104;logo.height=104;logo.draggable=false;emblem.append(logo);
 const tagline=document.createElement('p');tagline.className='shared-entry-tagline';tagline.textContent=intmedSharedText('tagline');
 const heading=document.createElement('h1');heading.textContent=intmedSharedText('heading');
 const text=document.createElement('p');text.className='shared-entry-message';text.textContent=intmedSharedText(message);
 const state=document.createElement('div');state.className='shared-entry-state';
 const dot=document.createElement('span');dot.className='shared-entry-dot';dot.setAttribute('aria-hidden','true');
 const label=document.createElement('span');label.textContent=intmedSharedText(waiting?'loading':'attention');state.append(dot,label);
 card.append(top,emblem,tagline,heading,text,state);
 if(waiting){const progress=document.createElement('div');progress.className='shared-entry-progress';progress.setAttribute('role','progressbar');progress.setAttribute('aria-label',intmedSharedText('loading'));card.append(progress);}
 if(retry){const button=document.createElement('button');button.className='shared-entry-retry';button.type='button';button.textContent=intmedSharedText('retry');button.onclick=retry;card.append(button);}
 const links=document.createElement('nav');links.className='shared-entry-links';links.setAttribute('aria-label',intmedSharedText('projects'));
 const account=document.createElement('a');account.href=accountHref;account.textContent=intmedSharedText('account');const projects=document.createElement('a');projects.href='/projects';projects.textContent=intmedSharedText('projects');links.append(account,projects);
 if(!documentEntry()&&(message==='checking_access'||['network_timeout','account_unavailable','network_busy','network_challenge'].includes(message))){
  const alternate=document.createElement('a');alternate.href=DOCUMENT_ENTRY;alternate.className='shared-entry-alternate';alternate.textContent=intmedSharedText('document_connection');links.append(alternate);
 }
 card.append(links);
 region.append(card);
}
function clearUiAge(){try{['bp_authed','bp_user_id','intmed_session_started','intmed_last_activity'].forEach(key=>{sessionStorage.removeItem(key);localStorage.removeItem(key);});}catch{}}
function clearLegacyCredentials(){try{sessionStorage.removeItem('intmed_supabase_session');localStorage.removeItem('intmed_supabase_session');localStorage.removeItem('intmed_session_persistent');}catch{}}
function needsReauth(account){try{const marker=JSON.parse(sessionStorage.getItem(REAUTH_KEY)||'null');return marker?.subject===account.id&&marker?.started===String(account.sessionStartedAt||'unknown');}catch{return false;}}
async function bridgeFetch(path,options={},owner,refreshed=false){
 if(typeof path!=='string'||path.length>4400||/[#\\\r\n]/.test(path)||!/^\/(?:startup|rest\/v1\/(?:rpc\/)?[a-z][a-z0-9_]*|functions\/v1\/[a-z0-9-]+|auth\/v1\/user)$/.test(path.split('?')[0]))throw error('invalid_path',400);
 const method=(options.method||'GET').toUpperCase();const headers={Accept:options.headers?.Accept||'application/json','X-Gerami-Expected-Subject':owner};
 if(options.headers?.Prefer)headers.Prefer=options.headers.Prefer;
 if(options.body!==undefined)headers['Content-Type']='application/json';
 const {response,data:body}=await accountFetchJSON('/api/intmed'+path,{method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',...(options.body===undefined?{}:{body:options.body})},path==='/startup'?12000:40000);
 if(response.status===401&&!refreshed){
  const refreshedAccount=await refreshAccount();
  if(refreshedAccount?.account?.id!==owner)throw error('account_changed',409);
  return bridgeFetch(path,options,owner,true);
 }
 if(!response.ok)throw error(body?.error||body?.code||(response.status===401?'sign_in_required':'account_unavailable'),response.status);
 if(response.headers.get('X-Gerami-Subject')!==owner)throw error('account_changed',409);
 return body;
}
async function initialRows(shared,owner){
 const started=Date.now();
 let rows;
 try{rows=await shared.request('/startup');}
 catch(err){
  // If a mobile route cuts a large response, fall back to the original
  // separately protected reads. Never retry a denial or a subject change.
  if(![404,408,502,503,504].includes(err.status)||err.code==='unsafe_upstream_response')throw err;
  rows=await Promise.all(['profiles?select=*','study_state?select=user_id,state,updated_at','tickets?select=id,user_id,payload,updated_at'].map(query=>shared.request('/rest/v1/'+query)));
 }
 if(!Array.isArray(rows)||rows.length!==3||!rows.every(Array.isArray))throw error('startup_unavailable',502);
 const profile=rows[0].find(row=>row.id===owner);
 if(!profile||profile.approved!==true||profile.rejected===true)throw error('intmed_access_pending',403);
 if(!rows[1].some(row=>row.user_id===owner&&row.state&&typeof row.state==='object'&&!Array.isArray(row.state)))throw error('startup_unavailable',503);
 return {rows,started};
}
function readScripts(){
 let paths;try{paths=JSON.parse(document.getElementById('intmed-shared-scripts')?.textContent||'null');}catch{throw error('invalid_script_contract');}
 if(!Array.isArray(paths)||paths.length!==SCRIPT_NAMES.length||paths.some((path,i)=>typeof path!=='string'||path.split('?')[0]!==SCRIPT_NAMES[i]||!/^[-a-z0-9/.]+(?:\?v=[a-f0-9]+)?$/.test(path)))throw error('invalid_script_contract');
 return paths;
}
const loadScript=path=>new Promise((resolve,reject)=>{
 const script=document.createElement('script');let settled=false;
 const finish=err=>{if(settled)return;settled=true;clearTimeout(timer);script.onload=script.onerror=null;if(err){script.remove();reject(err);}else resolve();};
 const timer=setTimeout(()=>finish(error('script_unavailable',503)),20000);
 script.src=NEXT+path;script.async=false;script.onload=()=>finish();script.onerror=()=>finish(error('script_unavailable',503));document.body.append(script);
});
function preloadScripts(paths){return paths.map(path=>{const link=document.createElement('link');link.rel='preload';link.as='script';link.href=NEXT+path;document.head.append(link);return link;});}
function repairLegacyOrigin(){
 if(location.hostname!=='gerami-website.pages.dev')return false;
 // A published old installation must start again on the owned domain. Cookies
 // remain host-bound, and no query, recovery hash or bearer token is carried.
 clearLegacyCredentials();clearUiAge();location.replace('https://drgerami-md.ir/intmed/#');return true;
}
let started=false,booting=false;
function verifiedDocumentEntry(){
 if(!documentEntry())return undefined;
 const marker=document.getElementById('intmed-document-entry');
 if(!marker)return undefined;
 let entry;try{entry=JSON.parse(marker.textContent);}catch{throw error('invalid_response',502);}
 marker.remove();
 if(entry?.error)throw error(entry.error,entry.status);
 return entry?.authenticated===true?entry:null;
}
export async function bootstrapIntmed(){
 if(started||booting||repairLegacyOrigin())return;
 booting=true;let scriptsStarted=false,preloads=[];
 entryTheme();hidePrivateUI();clearLegacyCredentials();
 const fragment=new URLSearchParams(location.hash.slice(1));
 if(fragment.has('access_token')||fragment.has('refresh_token')){history.replaceState(null,'',location.pathname+location.search);booting=false;location.replace(accountURL('recover'));return;}
 status('checking_access');
 try{
  const fromDocument=verifiedDocumentEntry();
  const verified=fromDocument===undefined?await getIntmedEntry():fromDocument;
  const account=verified?.account;
  if(!account?.id){location.replace(accountURL());return;}
  if(needsReauth(account)){location.replace(accountURL('login',true));return;}
  if(verified.profile?.id!==account.id||verified.profile.approved!==true||verified.profile.rejected===true)throw error('intmed_access_pending',403);
  const paths=readScripts();
  let loggedOut=false,checking=false,expiring=false;
  const owner=account.id;
  const clear=()=>{loggedOut=true;hidePrivateUI();globalThis.INTMED_SHARED_AUTH.session=null;clearUiAge();};
  const failSession=err=>{
   if(loggedOut)return err;
   if(err.status===401||err.code==='account_changed'||err.code==='intmed_access_pending'){
    clear();if(err.status===409)location.replace(NEXT);else if(err.status===401)location.replace(accountURL());else status(err.code||err.message);
   }
   return err;
  };
  const shared={
   session:{user:{id:owner,email:account.email||''},shared:true},
   request:async(path,options={})=>{
    if(loggedOut)throw error('sign_in_required',401);
    if(path==='/auth/v1/health')return accountAPI('providers');
    try{
     const body=await bridgeFetch(path,options,owner);
     if(loggedOut)throw error('sign_in_required',401);
     return body;
    }catch(err){throw failSession(err);}
   },
   refresh:async()=>{
    try{const result=await refreshAccount();if(result.account?.id!==owner)throw error('account_changed',409);return shared.session;}catch(err){throw failSession(err);}
   },
   signOut:async()=>{
    const current=await getSession();if(current?.id!==owner)throw failSession(error('account_changed',409));
    // Identity binding is checked again in the account handler before revocation.
    await accountAPI('logout',{expectedSubject:owner});try{localStorage.removeItem('decap-cms-user');}catch{}changed(null);clear();
   },
   openLogin:(mode='login')=>{location.assign(accountURL(mode));return Promise.reject(error('sign_in_required',401));},
   recover:identity=>typeof identity==='string'&&identity.includes('@')?accountAPI('recover',{email:identity}):shared.openLogin('recover'),
   updatePassword:password=>accountAPI('password',{password}),
   enforceSessionAge:()=>{
    if(loggedOut||expiring)return;
    try{
     const now=Date.now(),begin=Number(sessionStorage.getItem('intmed_session_started')||now),active=Number(sessionStorage.getItem('intmed_last_activity')||begin);
     if(now-begin<=12*60*60*1000&&now-active<=2*60*60*1000)return;
     expiring=true;sessionStorage.setItem(REAUTH_KEY,JSON.stringify({subject:owner,started:String(account.sessionStartedAt||'unknown')}));hidePrivateUI();
     shared.signOut().then(()=>location.replace(accountURL('login',true))).catch(()=>{status('session_expired',{accountHref:accountURL('login',true)});}).finally(()=>{expiring=false;});
    }catch{hidePrivateUI();status('session_unverifiable');}
   }
  };
  globalThis.INTMED_SHARED_AUTH=shared;
  try{if(sessionStorage.getItem('bp_user_id')!==owner)clearUiAge();sessionStorage.removeItem(REAUTH_KEY);}catch{}
  // Overlap one authenticated read with public script downloads. The private
  // app starts only after the complete, owner-bound snapshot is available.
  status('loading_app');
  let first=initialRows(shared,owner).catch(failure=>({failure}));
  preloads=preloadScripts(paths);scriptsStarted=true;
  for(const path of paths){
   if(loggedOut)return;
   if(path.split('?')[0]==='js/intmed-app.js'){
    status('starting_app');
    const result=await first;first=null;
    if(loggedOut)return;
    if(result.failure)throw result.failure;
    if(Date.now()-result.started>12000){
     const latest=await getIntmedEntry();
     if(!latest)throw error('sign_in_required',401);
     if(latest.account?.id!==owner||latest.profile?.id!==owner)throw failSession(error('account_changed',409));
     if(latest.profile.approved!==true||latest.profile.rejected===true)throw error('intmed_access_pending',403);
    }
    shared.initialRows=result.rows;
   }
   await loadScript(path);
  }
  if(loggedOut)return;
  if(await shared.initialState!==true||shared.initialRows)throw error('startup_unavailable',503);
  if(loggedOut)return;
  if(shared.session?.user?.id!==owner)throw error('account_changed',409);
  try{sessionStorage.setItem('bp_authed','1');sessionStorage.setItem('bp_user_id',owner);if(!sessionStorage.getItem('intmed_session_started'))sessionStorage.setItem('intmed_session_started',String(Date.now()));sessionStorage.setItem('intmed_last_activity',String(Date.now()));}catch{}
  const app=document.getElementById('appRoot');if(app)app.style.display='';
  const nativeGate=document.getElementById('loginGate');if(nativeGate)nativeGate.style.display='none';
  started=true;
  if(verified.profile.role==='admin'){
   import('./intmed-enrollment.mjs?v=1ba3bc4146c2ccf1')
    .then(({mountIntmedInvite})=>{if(!loggedOut)mountIntmedInvite(shared);})
    .catch(()=>{console.warn('IntMed invitation form unavailable');});
  }
  const region=document.getElementById('intmed-shared-status');if(region)region.remove();
  // Recheck existing account/approval on return from other tabs. Data mutations
  // are independently identity-bound at the server on every request.
  async function checkOwner(){if(document.hidden||loggedOut||checking)return;checking=true;try{const current=await getIntmedEntry();if(!current)throw error('sign_in_required',401);if(current.account?.id!==owner||current.profile?.id!==owner)throw error('account_changed',409);if(!current.profile.approved||current.profile.rejected)throw error('intmed_access_pending',403);}catch(err){failSession(err);}finally{checking=false;}}
  addEventListener('focus',checkOwner);document.addEventListener('visibilitychange',checkOwner);
 }catch(err){
  hidePrivateUI();
  if(err.entryReadFailed&&!documentEntry()&&!scriptsStarted){
   location.replace(DOCUMENT_ENTRY);return;
  }
  if(err.status===401){location.replace(accountURL());return;}
  status(err.code||err.message||'boot_failed',{retry:err.status===403?null:scriptsStarted||documentEntry()?()=>location.reload():bootstrapIntmed});
 }finally{preloads.forEach(link=>link.remove());booting=false;}
}
if(typeof document!=='undefined'&&/^\/intmed(?:\/|$)/.test(location.pathname))void bootstrapIntmed();
