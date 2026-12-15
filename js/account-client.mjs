// Account credentials stay in Secure HttpOnly cookies, never localStorage.
let pending,queue=Promise.resolve();
const twoStageRequests=new Set(['login','refresh','signup','password','google-connection','google-link']);
const transportError=(code,status=503)=>Object.assign(new Error(code),{code,status});
// One deadline covers headers AND the JSON body. Avoid requiring the newer
// AbortSignal.timeout API in an already installed Safari/PWA.
export async function accountFetchJSON(path,options={},timeoutMs=16000,{retryTimeout=false}={}){
 if(typeof path!=='string'||!/^\/api\/(?:account|intmed)\//.test(path)||/[\\\r\n#]/.test(path))throw transportError('invalid_path',400);
 if(typeof AbortController!=='function')throw transportError('account_unavailable');
 const method=(options.method||'GET').toUpperCase();
 const startup=method==='GET'&&path==='/api/intmed/startup';
 async function attempt(){
  const controller=new AbortController();let timer;
  // The study snapshot can be several MB. Allow a progressing download
  // extra time, with an absolute cap and a separate deadline for a stall.
  const ceiling=Date.now()+90000;
  let arm;
  const expired=new Promise((_,reject)=>{
   arm=()=>{clearTimeout(timer);timer=setTimeout(()=>{controller.abort();reject(transportError('network_timeout'));},startup?Math.min(timeoutMs,ceiling-Date.now()):timeoutMs);};
   arm();
  });
  try{return await Promise.race([(async()=>{
   const response=await fetch(path,{...options,signal:controller.signal});
   const type=response.headers.get('Content-Type')||'';
   if(response.headers.get('cf-mitigated')==='challenge')throw transportError('network_challenge');
   if(/text\/html/i.test(type)){
    // Edge-generated gateway errors can be HTML. Keep their HTTP status so
    // the same safe GET retry policy applies without parsing the error page.
    if([502,503,504].includes(response.status)){
     await response.body?.cancel().catch(()=>{});
     return {response,data:{error:'account_unavailable'}};
    }
    throw transportError('network_challenge');
   }
   let data;try{
    if(startup&&response.ok&&response.body?.getReader){
     const reader=response.body.getReader(),decoder=new TextDecoder();
     let json='',bytes=0;
     for(;;){
      const part=await reader.read();
      if(part.done)break;
      bytes+=part.value.byteLength;
      if(bytes>48*1024*1024){reader.cancel().catch(()=>{});throw Error('oversize');}
      if(part.value.byteLength&&!controller.signal.aborted)arm();
      json+=decoder.decode(part.value,{stream:true});
     }
     data=JSON.parse(json+decoder.decode());
    }else data=response.status===204?null:await response.json();
   }catch{if(controller.signal.aborted)throw transportError('network_timeout');throw transportError('invalid_response',502);}
   return {response,data};
  })(),expired]);}catch(error){
   if(controller.signal.aborted)throw transportError('network_timeout');
   if(error?.code&&['network_challenge','invalid_response'].includes(error.code))throw error;
   throw transportError('account_unavailable');
  }finally{clearTimeout(timer);}
 }
 // Never replay passwords, refreshes or other writes after an ambiguous result.
 // A single read retry handles an interrupted mobile connection; timeouts and
 // interactive challenges need an explicit retry. The IntMed entry opts into
 // a second attempt after a timed-out safe read.
 for(let retry=0;;retry++){
  let value;
  try{value=await attempt();}catch(error){if(!startup&&method==='GET'&&retry===0&&(error.code==='account_unavailable'||retryTimeout&&error.code==='network_timeout'))continue;throw error;}
  if(!startup&&method==='GET'&&retry===0&&[502,503,504].includes(value.response.status))continue;
  return value;
 }
}
async function transport(path,body){
 const timeoutMs=(path==='recovery-confirm'||path==='signup-confirm')?42000:twoStageRequests.has(path.split('?')[0])?30000:16000;
 const educationEntry=path==='session?app=intmed';
 const {response,data}=await accountFetchJSON('/api/account/'+path,{
  method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
  headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 },educationEntry?5000:timeoutMs,{retryTimeout:educationEntry});
 if(!response.ok){const error=new Error(data?.error||'account_unavailable');error.status=response.status;throw error;}
 return data;
}
async function withSessionLock(task){
 if(!globalThis.navigator?.locks)return task();
 const controller=typeof AbortController==='function'?new AbortController():null;let cancelled=false,timer;
 const expired=new Promise((_,reject)=>{timer=setTimeout(()=>{cancelled=true;controller?.abort();reject(transportError('network_busy'));},12000);});
 try{const request=navigator.locks.request('gerami-account-session',controller?{signal:controller.signal}:{},()=>{
  // Some older lock shims ignore AbortSignal. A callback granted after the
  // reported timeout must never send a stale password or refresh request.
  if(cancelled||controller?.signal.aborted)throw transportError('network_busy');
  clearTimeout(timer);return task();
 });
 return await Promise.race([request,expired]);}
 catch(error){if(cancelled||controller?.signal.aborted)throw transportError('network_busy');throw error;}
 finally{clearTimeout(timer);}
}
export function accountAPI(path,body){
 // Provider settings never read or rotate the session cookies.
 if(path==='providers'&&body===undefined)return transport(path);
 const result=queue.then(()=>withSessionLock(()=>transport(path,body)));queue=result.catch(()=>{});return result;
}
// The foreground check, profile and study requests can all encounter the
// same expired cookie. Share one rotation and keep the cross-tab lock.
let rotating;
export function refreshAccount(){
 if(!rotating){
  rotating=accountAPI('refresh',{}).catch(error=>{
   if(error.status===400||error.status===401)throw transportError('sign_in_required',401);
   throw error;
  }).finally(()=>{rotating=undefined;});
 }
 return rotating;
}
export function getSession(){
 if(pending)return pending;
 pending=(async()=>{
  let value;
  try{value=await accountAPI('session');}catch(error){if(error.status!==401)throw error;}
  if(!value||value.canRefresh){
   try{value=await refreshAccount();}catch(error){if(error.status===401)return null;throw error;}
  }
  return value.authenticated===true?value.account:null;
 })().finally(()=>{pending=undefined;});
 return pending;
}
export async function getIntmedEntry(){
 const path='session?app=intmed';
 let value;
 try{value=await transport(path);}catch(error){
  // Only an interrupted initial GET can trigger a document handoff. Never
  // repeat a refresh POST on timeout or redirect an explicit access denial.
  if(['network_timeout','account_unavailable'].includes(error.code))error.entryReadFailed=true;
  if(error.status!==401)throw error;
 }
 if(!value||value.canRefresh){
  let refreshed;
  try{refreshed=await refreshAccount();}catch(error){if(error.status===401)return null;throw error;}
  if(refreshed.authenticated!==true||!refreshed.account?.id)return null;
  try{value=await transport(path);}catch(error){if(error.status===401)return null;throw error;}
  if(value.account?.id!==refreshed.account.id)throw transportError('account_changed',409);
 }
 return value.authenticated===true?value:null;
}
export const changed=account=>dispatchEvent(new CustomEvent('account:changed',{detail:account}));
export async function signOut(){
 await accountAPI('logout',{});
 try{localStorage.removeItem('decap-cms-user');}catch{}
 changed(null);
}
