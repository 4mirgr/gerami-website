// Account credentials stay in Secure HttpOnly cookies, never localStorage.
let pending,queue=Promise.resolve();
// These exchanges can use two consecutive 12s provider deadlines before the
// server returns the verified session or confirms the password change.
// Recovery can also check an existing account before verifying the link.
const twoStageRequests=new Set(['login','refresh','signup','password','google-connection','google-link']);
async function signalVentilatorWorker(message){
 try{
  const registration=await globalThis.navigator?.serviceWorker?.getRegistration('/respiratory/ventilator/');
  const worker=registration?.active;if(!worker)return;
  await new Promise(resolve=>{
   const channel=new MessageChannel(),timer=setTimeout(resolve,800);
   channel.port1.onmessage=()=>{clearTimeout(timer);channel.port1.close();resolve();};
   worker.postMessage(message,[channel.port2]);
  });
 }catch{} // Online account actions must not depend on an optional installed app.
}
export const syncOfflineEducation=account=>account?.id?signalVentilatorWorker({type:'SYNC_SUBJECT',subject:account.id}):Promise.resolve();
export const clearOfflineEducation=()=>signalVentilatorWorker({type:'CLEAR_LEASE'});
async function transport(path,body){
 const timeoutMs=path==='recovery-confirm'?42000:twoStageRequests.has(path.split('?')[0])?30000:16000;
 const controller=typeof AbortSignal.timeout==='function'?null:new AbortController();
 const timeout=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
 const signal=controller?controller.signal:AbortSignal.timeout(timeoutMs);
 try{
  const response=await fetch('/api/account/'+path,{
   method:body===undefined?'GET':'POST',
   credentials:'same-origin',
   cache:'no-store',
   headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),
   signal
  });
  const data=await response.json();
  if(!response.ok){const error=new Error(data.error||'account_unavailable');error.status=response.status;throw error;}
  return data;
 }finally{if(timeout!==null)clearTimeout(timeout);}
}
export function accountAPI(path,body){
 // Provider settings are public and never read or update the session cookies.
 if(path==='providers'&&body===undefined)return transport(path);
 const task=()=>globalThis.navigator?.locks?navigator.locks.request('gerami-account-session',()=>transport(path,body)):transport(path,body);
 const result=queue.then(task);queue=result.catch(()=>{});return result;
}
export function getSession(){
 if(pending)return pending;
 pending=(async()=>{
  let value;
  try{value=await accountAPI('session');}catch(error){if(error.status!==401)throw error;}
  if(!value||value.canRefresh){
   try{value=await accountAPI('refresh',{});}catch(error){if(error.status===400||error.status===401)return null;throw error;}
  }
  const account=value.authenticated===true?value.account:null;
  if(account?.id)await syncOfflineEducation(account);
  return account;
 })().finally(()=>{pending=undefined;});
 return pending;
}
export const changed=account=>dispatchEvent(new CustomEvent('account:changed',{detail:account}));
export async function signOut(){
 await accountAPI('logout',{});
 await clearOfflineEducation();
 try{localStorage.removeItem('decap-cms-user');}catch{}
 changed(null);
}
