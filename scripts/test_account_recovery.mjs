import assert from 'node:assert/strict';
import {handleAccountRequest} from '../functions/api/account/[[path]].js';
import {COOKIE_ACCESS,COOKIE_REFRESH,COOKIE_FLOW} from '../server/account.mjs';
const origin='https://drgerami-md.ir',realFetch=globalThis.fetch;
const recovered={id:'synthetic-recovery-user',role:'user',name:'Member',username:'member',email:'member@example.test'};
const session={access_token:'synthetic.recovered.token',refresh_token:'synthetic-recovered-refresh',expires_in:3600};
let calls=[],used=new Set(),verifyStatus=200,currentStatus=200,currentId=recovered.id,mailStatus=200;
const hash='a'.repeat(56),body={token_hash:hash};
const invoke=(data=body,headers={},method='POST')=>handleAccountRequest(new Request(origin+'/api/account/recovery-confirm',{method,headers:{Origin:origin,'Content-Type':'application/json',...headers},...(method==='POST'?{body:JSON.stringify(data)}:{})}),'recovery-confirm');
globalThis.fetch=async(url,options={})=>{
 const path=new URL(url).pathname,token=options.headers?.Authorization?.slice(7);calls.push({path,options});
 if(path==='/auth/v1/verify'){
  const data=JSON.parse(options.body);assert.deepEqual(Object.keys(data).sort(),['token_hash','type']);assert.equal(data.type,'recovery');assert.equal(options.method,'POST');
  if(verifyStatus!==200)return Response.json({error_code:'otp_expired'},{status:verifyStatus});
  if(used.has(data.token_hash))return Response.json({error_code:'otp_expired'},{status:403});
  used.add(data.token_hash);return Response.json(session);
 }
 if(path==='/auth/v1/user'||path==='/rest/v1/rpc/gerami_account'){
  const isCurrent=token==='synthetic.current.token';
  if(isCurrent&&currentStatus!==200)return Response.json({message:'unavailable'},{status:currentStatus});
  const account=isCurrent?{...recovered,id:currentId,role:'admin'}:recovered;
  return Response.json(path==='/auth/v1/user'?{id:account.id,email_confirmed_at:'2026-01-01T00:00:00Z'}:account);
 }
 if(path==='/auth/v1/recover')return Response.json({}, {status:mailStatus});
 throw Error('Unexpected provider request: '+path);
};
const reset=()=>{calls=[];used.clear();verifyStatus=200;currentStatus=200;currentId=recovered.id;};
try{
 for(const headers of [{Origin:'https://other.example.test'},{Origin:''}]){reset();assert.equal((await invoke(body,headers)).status,403);assert.equal(calls.length,0);}
 reset();assert.equal((await invoke(body,{},'GET')).status,404);assert.equal(calls.length,0,'GET/scanners must never consume a token');
 for(const data of [{},{token_hash:hash,type:'signup'},{token_hash:hash,type:'recovery'},{token_hash:'https://example.test/'+hash},{token_hash:'a'.repeat(512)},{token_hash:{hash}},{token_hash:'<script>'},null]){
  reset();const response=await invoke(data);assert.equal(response.status,400);assert.equal(response.headers.get('Set-Cookie'),null);assert.equal(calls.length,0);
 }
 reset();assert.equal((await invoke(body,{'Content-Type':'text/plain'})).status,415);assert.equal(calls.length,0);
 reset();assert.equal((await invoke({token_hash:'a'.repeat(9000)})).status,413);assert.equal(calls.length,0);
 for(const value of [hash,'b'.repeat(64),'pkce_'+hash,'pkce_'+'b'.repeat(64)]){
  reset();const response=await invoke({token_hash:value});assert.equal(response.status,200);assert.equal(calls[0].path,'/auth/v1/verify');
  assert.deepEqual(await response.json(),{authenticated:true,account:recovered});
  const cookies=response.headers.getSetCookie();assert.equal(cookies.length,3);for(const cookie of cookies)assert.match(cookie,/; Path=\/; HttpOnly; Secure; SameSite=Lax;/);
  assert.match(cookies[0],new RegExp('^'+COOKIE_ACCESS+'='));assert.match(cookies[1],new RegExp('^'+COOKIE_REFRESH+'='));assert.equal(cookies[2],COOKIE_FLOW+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0','Only successful confirmation retires any legacy PKCE flow');
 }
 reset();await invoke();let response=await invoke();assert.equal(response.status,400);assert.deepEqual(await response.json(),{error:'recovery_link_expired'});assert.equal(response.headers.get('Set-Cookie'),null,'Reused link fails without replacing cookies');
 for(const status of [400,401,403]){reset();verifyStatus=status;response=await invoke();assert.equal(response.status,400);assert.deepEqual(await response.json(),{error:'recovery_link_expired'});assert.equal(response.headers.get('Set-Cookie'),null);}
 reset();verifyStatus=503;response=await invoke();assert.equal(response.status,503);assert.equal(response.headers.get('Set-Cookie'),null);
 reset();verifyStatus=429;response=await invoke();assert.equal(response.status,429);assert.deepEqual(await response.json(),{error:'too_many_attempts'});
 const signedIn={Cookie:COOKIE_ACCESS+'=synthetic.current.token'};
 reset();response=await invoke(body,signedIn);assert.equal(response.status,200,'Same account may recover without changing role assignments');assert.equal((await response.json()).account.role,'user','Returned role comes only from live account RPC');
 reset();currentId='synthetic-other-admin';response=await invoke(body,signedIn);assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'recovery_account_conflict'});assert.equal(response.headers.get('Set-Cookie'),null,'Different account cannot replace or clear admin cookies');assert(used.has(hash));
 reset();currentStatus=503;response=await invoke(body,signedIn);assert.equal(response.status,503);assert.equal(calls.some(c=>c.path==='/auth/v1/verify'),false,'Unavailable current identity fails before consumption');
 reset();currentStatus=401;response=await invoke(body,signedIn);assert.equal(response.status,200,'An expired access cookie is not a valid authenticated identity');
 for(const cookie of [COOKIE_REFRESH+'=synthetic-refresh',COOKIE_ACCESS+'=synthetic.current.token; '+COOKIE_REFRESH+'=synthetic-refresh']){reset();currentStatus=401;response=await invoke(body,{Cookie:cookie});assert.equal(response.status,409);assert.equal(calls.some(c=>c.path==='/auth/v1/verify'),false,'An unresolved refresh identity cannot be silently replaced');assert.equal(response.headers.get('Set-Cookie'),null);}
 mailStatus=429;response=await handleAccountRequest(new Request(origin+'/api/account/recover',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic@example.test'})}),'recover');assert.equal(response.status,429);assert.deepEqual(await response.json(),{error:'recovery_rate_limited'});
 console.log('PASS password recovery: explicit POST, fixed recovery type, bounded JSON/hash, live identity binding, HttpOnly cookies, expiry/reuse, provider failure and email rate limits.');
}finally{globalThis.fetch=realFetch;}
