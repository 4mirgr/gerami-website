import assert from 'node:assert/strict';
import {handleAccountRequest} from '../functions/api/account/[[path]].js';
import {COOKIE_ACCESS,COOKIE_FLOW,newFlow,encode,decode} from '../server/account.mjs';
import {googleAuthorizationURL} from '../server/google-link.mjs';

const origin='https://drgerami-md.ir',subject='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const access='synthetic.current.token',exchange='synthetic.exchanged.token',realFetch=globalThis.fetch;
let calls=[],configured=true,linked=false,manual=true,currentSubject=subject,exchangedSubject=subject,providerURL='https://accounts.google.com/o/oauth2/v2/auth?scope=openid+email+profile',outage=false;
globalThis.fetch=async(url,options={})=>{
 const target=new URL(url),path=target.pathname;
 calls.push({target,options});
 if(outage)throw Error('synthetic outage');
 if(path==='/auth/v1/settings')return Response.json({external:{google:configured,email:true}});
 if(path==='/auth/v1/user/identities/authorize'){
  if(!manual)return Response.json({error_code:'manual_linking_disabled',message:'private upstream details'},{status:404});
  return Response.json({url:providerURL,provider_token:'never-expose-provider-token'});
 }
 if(path==='/auth/v1/token')return Response.json({access_token:exchange,refresh_token:'do-not-replace-browser-session',provider_token:'never-expose-provider-token'});
 const actor=options.token===exchange||options.headers?.Authorization==='Bearer '+exchange?exchangedSubject:currentSubject;
 if(path==='/auth/v1/user')return Response.json({id:actor,email_confirmed_at:'2026-01-01',identities:[{provider:'email',id:'private-email-id',identity_data:{email:'private@example.test'}},...(linked?[{provider:'google',id:'private-google-id',identity_data:{email:'private-google@example.test'}}]:[])]});
 if(path==='/rest/v1/rpc/gerami_account')return Response.json({id:actor,role:'user'});
 throw Error('Unexpected provider path '+path);
};
function invoke(path,{body,cookies=COOKIE_ACCESS+'='+access,originHeader=origin}={}){
 const target=new URL(origin+'/api/account/'+path);
 return handleAccountRequest(new Request(target,{method:body===undefined?'GET':'POST',headers:{Origin:originHeader,'Content-Type':'application/json',Cookie:cookies},...(body===undefined?{}:{body:JSON.stringify(body)})}),target.pathname.slice('/api/account/'.length));
}
const start=(body={expectedSubject:subject},options={})=>invoke('google-link',{body,...options});
async function flowCookie(){
 const response=await start();assert.equal(response.status,200);
 const cookie=response.headers.getSetCookie()[0];assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);
 const pair=cookie.split(';')[0];return {pair,flow:decode(pair.slice(pair.indexOf('=')+1))};
}
const callback=(flow,pair,query='code=synthetic-code',cookies=COOKIE_ACCESS+'='+access)=>invoke('callback?flow='+flow.state+'&'+query,{cookies:cookies+'; '+pair});
function assertNoSessionCookies(response){for(const c of response.headers.getSetCookie()){assert(!c.startsWith(COOKIE_ACCESS+'='));assert(!c.startsWith('__Host-gerami-refresh='));}}
try{
 calls=[];
 assert.equal((await start(undefined,{originHeader:'https://attacker.test'})).status,403);assert.equal(calls.length,0,'CSRF must fail before provider access');
 assert.equal((await start(undefined,{cookies:''})).status,401);assert.equal(calls.length,0,'Anonymous linking must fail before provider access');
 assert.equal((await start({})).status,400);
 assert.equal((await start({expectedSubject:other})).status,409);assert(!calls.some(c=>c.target.pathname.endsWith('/authorize')));
 calls=[];
 let response=await invoke('google-connection?expectedSubject='+other);assert.equal(response.status,409);
 response=await invoke('google-connection');assert.deepEqual(await response.json(),{connected:false,googleConfigured:true,providers:['email']});
 assert.match(response.headers.get('Cache-Control'),/private, no-store/);
 configured=false;
 response=await start();assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'google_not_configured'});assert.equal(response.headers.get('Set-Cookie'),null);
 configured=true;manual=false;
 response=await start();assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'google_linking_disabled'});assert.equal(response.headers.get('Set-Cookie'),null);
 manual=true;calls=[];
 let {pair,flow}=await flowCookie();
 assert.equal(flow.kind,'google-link');assert.equal(flow.subject,subject);assert.equal(flow.origin,origin);
 const authorize=calls.find(c=>c.target.pathname==='/auth/v1/user/identities/authorize');
 assert(authorize);assert.equal(authorize.options.redirect,'manual');assert.equal(authorize.options.headers.Authorization,'Bearer '+access);
 assert.equal(authorize.target.searchParams.get('skip_http_redirect'),'true');assert.equal(authorize.target.searchParams.get('provider'),'google');assert.equal(authorize.target.searchParams.get('code_challenge_method'),'s256');assert.equal(authorize.target.searchParams.get('scopes'),'openid email profile');
 assert.equal(new URL(authorize.target.searchParams.get('redirect_to')).origin,origin);
 assert.equal(new URL(authorize.target.searchParams.get('redirect_to')).searchParams.get('flow'),flow.state);
 assert.equal(authorize.target.searchParams.has('access_token'),false);assert.equal(authorize.target.searchParams.has('code_verifier'),false);
 // An untrusted provider response may neither redirect credentials nor request Calendar access.
 for(const candidate of ['https://accounts.google.com.attacker.test/o/oauth2/v2/auth','http://accounts.google.com/o/oauth2/v2/auth','https://user:pass@accounts.google.com/o/oauth2/v2/auth','https://accounts.google.com/Logout','https://accounts.google.com/o/oauth2/v2/auth?scope=https://www.googleapis.com/auth/calendar.events'])assert.throws(()=>googleAuthorizationURL(candidate));
 providerURL='https://attacker.test/collect';response=await start();assert.equal(response.status,503);assert.equal(response.headers.get('Set-Cookie'),null);providerURL='https://accounts.google.com/o/oauth2/v2/auth?scope=openid+email+profile';
 calls=[];response=await callback({...flow,state:'f'.repeat(64)},pair);assert.match(response.headers.get('Location'),/google_error=invalid_callback/);assert.equal(calls.length,0);assertNoSessionCookies(response);
 for(const changes of [{exp:Date.now()-1},{exp:Date.now()+660000},{origin:'https://attacker.test'},{verifier:'invalid'},{exp:'NaN'}]){
  const broken={...flow,...changes};calls=[];response=await callback(broken,COOKIE_FLOW+'='+encode(broken));assert.match(response.headers.get('Location'),/google_error=invalid_callback/);assert.equal(calls.length,0);assertNoSessionCookies(response);
 }
 currentSubject=other;calls=[];response=await callback(flow,pair);assert.match(response.headers.get('Location'),/google_error=account_changed/);assert(!calls.some(c=>c.target.pathname==='/auth/v1/token'));assertNoSessionCookies(response);currentSubject=subject;
 response=await callback(flow,pair,'error=access_denied&error_description=private-upstream-description');assert.match(response.headers.get('Location'),/google_error=google_link_cancelled/);assert(!response.headers.get('Location').includes('private'));assertNoSessionCookies(response);
 response=await callback(flow,pair,'error=server_error&error_code=identity_already_exists');assert.match(response.headers.get('Location'),/google_error=google_identity_in_use/);
 exchangedSubject=other;response=await callback(flow,pair);assert.match(response.headers.get('Location'),/google_error=account_changed/);assertNoSessionCookies(response);exchangedSubject=subject;
 response=await callback(flow,pair);assert.match(response.headers.get('Location'),/google_error=google_link_failed/);assertNoSessionCookies(response);
 linked=true;response=await callback(flow,pair);assert.equal(response.headers.get('Location'),'/pages/account.html?google=returned');assertNoSessionCookies(response);assert.equal(response.headers.getSetCookie().length,1);assert.match(response.headers.getSetCookie()[0],/Max-Age=0/);
 response=await invoke('google-connection');const connected=await response.json();assert.deepEqual(connected,{connected:true,googleConfigured:true,providers:['email','google']});assert(!JSON.stringify(connected).includes('private'));assert(!JSON.stringify(connected).includes('token'));
 calls=[];response=await start();assert.deepEqual(await response.json(),{connected:true});assert(!calls.some(c=>c.target.pathname.endsWith('/authorize')));
 // Existing recovery still creates website session cookies and opens reset UI.
 const recovery=(await newFlow('recovery')).flow;response=await callback(recovery,COOKIE_FLOW+'='+encode(recovery));assert.equal(response.headers.get('Location'),'/pages/account.html?reset=1');assert(response.headers.getSetCookie().some(c=>c.startsWith(COOKIE_ACCESS+'=')));
 outage=true;response=await invoke('google-connection');assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'account_unavailable'});assertNoSessionCookies(response);
 console.log('PASS Google self-link: CSRF, live subject, fixed PKCE endpoint, HttpOnly state, safe status, disabled setup, provider URL/scopes, callback expiry/denial/mismatch, no account replacement and preserved recovery.');
}finally{globalThis.fetch=realFetch;}

// Query parameters used by subject-bound status must retain the two-stage
// deadline; a valid provider exchange must not be cancelled after 16 seconds.
{
 const originalSetTimeout=globalThis.setTimeout,originalClearTimeout=globalThis.clearTimeout;
 const timers=new Map(),deadlines=[];let now=0,timerID=0,held;
 globalThis.setTimeout=(callback,milliseconds)=>{const id=++timerID;timers.set(id,{callback,due:now+milliseconds,milliseconds});return id;};
 globalThis.clearTimeout=id=>timers.delete(id);
 const advance=milliseconds=>{now+=milliseconds;for(const [id,timer]of [...timers])if(timer.due<=now){timers.delete(id);timer.callback();}};
 const waitForFetch=async()=>{for(let turn=0;turn<30&&!held;turn++)await Promise.resolve();assert(held,'The queued account request starts');return held;};
 try{
  globalThis.fetch=(path,options)=>{
   const active=[...timers.values()];assert.equal(active.length,1,'Only the active transport deadline remains after acquiring the session lock');
   deadlines.push(active[0].milliseconds);
   return new Promise((resolve,reject)=>{
    held={path,signal:options.signal,resolve};
    options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
   });
  };
  const {accountAPI}=await import('../js/account-client.mjs');
  for(const [path,body]of [['google-connection?expectedSubject='+subject,undefined],['google-link',{expectedSubject:subject}]]){
   held=undefined;const request=accountAPI(path,body),call=await waitForFetch();
   assert.equal(call.signal.aborted,false);advance(18000);
   assert.equal(call.signal.aborted,false,'A valid Google exchange arriving after18s keeps its two-stage30s allowance');
   call.resolve(Response.json({connected:false}));assert.deepEqual(await request,{connected:false});assert.equal(timers.size,0,'Successful reads clear their deadlines');
  }
  held=undefined;const ordinary=accountAPI('providers'),call=await waitForFetch();advance(15999);assert.equal(call.signal.aborted,false);
  advance(1);await assert.rejects(ordinary,error=>error.code==='network_timeout'&&error.status===503,'An ordinary stalled read ends at16s');assert.equal(call.signal.aborted,true);
  assert.deepEqual(deadlines,[30000,30000,16000],'Subject query parameters do not shrink Google budgets or enlarge ordinary reads');
 }finally{globalThis.fetch=realFetch;globalThis.setTimeout=originalSetTimeout;globalThis.clearTimeout=originalClearTimeout;}
}
