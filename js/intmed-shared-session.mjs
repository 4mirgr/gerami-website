// Hosted IntMed consumes only safe identity metadata. JWTs stay in HttpOnly cookies.
import {accountAPI,getSession,changed} from './account-client.mjs';

const NEXT='/intmed/',REAUTH_KEY='intmed_shared_reauth';
const SCRIPT_NAMES=['config.js','js/intmed-backend.js','js/intmed-content-review.js','js/intmed-theme.js','js/intmed-registration.js','js/intmed-login.js','js/intmed-datetime.js','js/intmed-exams.js','js/intmed-library.js','js/intmed-dashboard.js','js/intmed-support.js','js/intmed-motion.js','js/intmed-app.js','js/intmed-pwa.js'];
const error=(code,status=0)=>Object.assign(new Error(({sign_in_required:'برای ورود از حساب مشترک سایت استفاده کنید.',intmed_access_pending:'حساب سایت معتبر است؛ دسترسی آموزشی IntMed هنوز تایید نشده یا معلق است.',account_changed:'حساب فعال تغییر کرده است؛ صفحه دوباره باز می‌شود.',account_unavailable:'ارتباط با سرویس حساب برقرار نشد. دوباره تلاش کنید.'})[code]||'درخواست انجام نشد؛ دوباره تلاش کنید.'),{code,status});
const accountURL=(mode='login',reauth=false)=>'/pages/account.html?'+new URLSearchParams({next:NEXT,...(mode!=='login'?{mode}:{}),...(reauth?{reauth:'1'}:{})});
function hidePrivateUI(){const app=document.getElementById('appRoot');if(app)app.style.display='none';const gate=document.getElementById('loginGate');if(gate)gate.style.display='none';}
function status(message,{retry}={}){
 let region=document.getElementById('intmed-shared-status');
 if(!region){region=document.createElement('section');region.id='intmed-shared-status';region.className='login-gate';region.setAttribute('role','status');document.body.append(region);}
 region.hidden=false;region.style.display='flex';region.replaceChildren();
 const card=document.createElement('div');card.className='login-card';
 const heading=document.createElement('h1');heading.textContent='حساب مشترک IntMed';const text=document.createElement('p');text.textContent=message;
 const account=document.createElement('a');account.href=accountURL();account.textContent='حساب کاربری سایت';const projects=document.createElement('a');projects.href='/projects';projects.textContent='پروژه های آموزشی';projects.style.marginInlineStart='1rem';
 card.append(heading,text,account,projects);
 if(retry){const button=document.createElement('button');button.type='button';button.textContent='تلاش مجدد';button.onclick=retry;card.append(button);}
 region.append(card);
}
function clearUiAge(){try{['bp_authed','bp_user_id','intmed_session_started','intmed_last_activity'].forEach(key=>{sessionStorage.removeItem(key);localStorage.removeItem(key);});}catch{}}
function clearLegacyCredentials(){try{sessionStorage.removeItem('intmed_supabase_session');localStorage.removeItem('intmed_supabase_session');localStorage.removeItem('intmed_session_persistent');}catch{}}
function needsReauth(account){try{const marker=JSON.parse(sessionStorage.getItem(REAUTH_KEY)||'null');return marker?.subject===account.id&&marker?.started===String(account.sessionStartedAt||'unknown');}catch{return false;}}
async function bridgeFetch(path,options={},owner,refreshed=false){
 if(typeof path!=='string'||path.length>4400||/[#\\\r\n]/.test(path)||!/^\/(?:rest\/v1\/(?:rpc\/)?[a-z][a-z0-9_]*|functions\/v1\/[a-z0-9-]+|auth\/v1\/user)$/.test(path.split('?')[0]))throw error('invalid_path',400);
 const method=(options.method||'GET').toUpperCase();const headers={Accept:options.headers?.Accept||'application/json','X-Gerami-Expected-Subject':owner};
 if(options.headers?.Prefer)headers.Prefer=options.headers.Prefer;
 if(options.body!==undefined)headers['Content-Type']='application/json';
 let response;
 try{response=await fetch('/api/intmed'+path,{method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',...(options.body===undefined?{}:{body:options.body}),signal:AbortSignal.timeout(40000)});}catch{throw error('account_unavailable',503);}
 if(response.status===401&&!refreshed){
  const refreshedAccount=await accountAPI('refresh',{});
  if(refreshedAccount?.account?.id!==owner)throw error('account_changed',409);
  return bridgeFetch(path,options,owner,true);
 }
 let body;try{body=response.status===204?null:await response.json();}catch{throw error('invalid_response',502);}
 if(!response.ok)throw error(body?.error||body?.code||(response.status===401?'sign_in_required':'account_unavailable'),response.status);
 if(response.headers.get('X-Gerami-Subject')!==owner)throw error('account_changed',409);
 return body;
}
function readScripts(){
 let paths;try{paths=JSON.parse(document.getElementById('intmed-shared-scripts')?.textContent||'null');}catch{throw error('invalid_script_contract');}
 if(!Array.isArray(paths)||paths.length!==SCRIPT_NAMES.length||paths.some((path,i)=>typeof path!=='string'||path.split('?')[0]!==SCRIPT_NAMES[i]||!/^[-a-z0-9/.]+(?:\?v=[a-f0-9]+)?$/.test(path)))throw error('invalid_script_contract');
 return paths;
}
const loadScript=path=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=NEXT+path;script.async=false;script.onload=resolve;script.onerror=()=>reject(error('script_unavailable'));document.body.append(script);});
let started=false,booting=false;
export async function bootstrapIntmed(){
 if(started||booting)return;
 booting=true;let scriptsStarted=false;
 hidePrivateUI();clearLegacyCredentials();
 const fragment=new URLSearchParams(location.hash.slice(1));
 if(fragment.has('access_token')||fragment.has('refresh_token')){history.replaceState(null,'',location.pathname+location.search);booting=false;location.replace(accountURL('recover'));return;}
 status('در حال بررسی حساب سایت و مجوز آموزشی…');
 try{
  const account=await getSession();
  if(!account){location.replace(accountURL());return;}
  if(needsReauth(account)){location.replace(accountURL('login',true));return;}
  const response=await fetch('/api/intmed/session',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','X-Gerami-Expected-Subject':account.id},signal:AbortSignal.timeout(40000)});
  const verified=await response.json();
  if(!response.ok)throw error(verified.error||'account_unavailable',response.status);
  if(verified.account?.id!==account.id||verified.profile?.approved!==true||verified.profile?.rejected===true)throw error('intmed_access_pending',403);
  const paths=readScripts();
  let loggedOut=false,checking=false,expiring=false;
  const owner=account.id;
  const clear=()=>{loggedOut=true;hidePrivateUI();globalThis.INTMED_SHARED_AUTH.session=null;clearUiAge();};
  const failSession=err=>{
   if(err.status===401||err.status===409||err.code==='intmed_access_pending'){
    clear();if(err.status===409)location.replace(NEXT);else if(err.status===401)location.replace(accountURL());else status(err.message);
   }
   return err;
  };
  const shared={
   session:{user:{id:owner,email:account.email||''},shared:true},
   request:async(path,options={})=>{
    if(loggedOut)throw error('sign_in_required',401);
    if(path==='/auth/v1/health')return accountAPI('providers');
    try{return await bridgeFetch(path,options,owner);}catch(err){throw failSession(err);}
   },
   refresh:async()=>{
    try{const result=await accountAPI('refresh',{});if(result.account?.id!==owner)throw error('account_changed',409);return shared.session;}catch(err){throw failSession(err);}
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
     shared.signOut().then(()=>location.replace(accountURL('login',true))).catch(()=>{status('زمان نشست آموزشی تمام شده است. برای ادامه دوباره وارد حساب مشترک شوید.');const link=document.querySelector('#intmed-shared-status a');if(link)link.href=accountURL('login',true);}).finally(()=>{expiring=false;});
    }catch{hidePrivateUI();status('نشست آموزشی قابل بررسی نیست؛ از صفحه حساب دوباره وارد شوید.');}
   }
  };
  globalThis.INTMED_SHARED_AUTH=shared;
  try{if(sessionStorage.getItem('bp_user_id')!==owner)clearUiAge();sessionStorage.removeItem(REAUTH_KEY);}catch{}
  scriptsStarted=true;
  for(const path of paths)await loadScript(path);
  // Verify once more before revealing the application, even if the native
  // login script's concurrent profile retry encountered a temporary failure.
  const resumed=await globalThis.IntMedBackend.resumeSignIn();
  if(resumed.session?.user?.id!==owner)throw error('account_changed',409);
  try{sessionStorage.setItem('bp_authed','1');sessionStorage.setItem('bp_user_id',owner);if(!sessionStorage.getItem('intmed_session_started'))sessionStorage.setItem('intmed_session_started',String(Date.now()));sessionStorage.setItem('intmed_last_activity',String(Date.now()));}catch{}
  const app=document.getElementById('appRoot');if(app)app.style.display='';
  const nativeGate=document.getElementById('loginGate');if(nativeGate)nativeGate.style.display='none';
  started=true;
  const region=document.getElementById('intmed-shared-status');if(region)region.remove();
  // Recheck existing account/approval on return from other tabs. Data mutations
  // are independently identity-bound at the server on every request.
  async function checkOwner(){if(document.hidden||loggedOut||checking)return;checking=true;try{const current=await getSession();if(!current)throw error('sign_in_required',401);if(current.id!==owner)throw error('account_changed',409);await shared.request('/rest/v1/profiles?id=eq.'+encodeURIComponent(owner)+'&select=id,approved,rejected&limit=1');}catch(err){failSession(err);}finally{checking=false;}}
  addEventListener('focus',checkOwner);document.addEventListener('visibilitychange',checkOwner);
 }catch(err){
  hidePrivateUI();
  if(err.status===401){location.replace(accountURL());return;}
  status(err.message||'ورود مشترک کامل نشد؛ دوباره تلاش کنید.',{retry:err.status===403?null:scriptsStarted?()=>location.reload():bootstrapIntmed});
 }finally{booting=false;}
}
if(typeof document!=='undefined'&&/^\/intmed(?:\/|$)/.test(location.pathname))void bootstrapIntmed();
