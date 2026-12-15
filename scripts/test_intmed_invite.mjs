import assert from 'node:assert/strict';
import {invite} from '../backend/shared-auth/intmed-invite/invite.mjs';
import {handleAccountRequest} from '../functions/api/account/[[path]].js';
const origin='https://drgerami-md.ir',env={url:'https://provider.test',anon:'public',service:'server-only'};
const email='resident@example.test',form={email,username:'resident_1',fullName:'Test Resident',degree:'رزیدنت سال ۱',specialty:''};
const post=(path,input)=>new Request(origin+'/api/account/'+path,{method:'POST',headers:{Origin:origin,Authorization:'Bearer actor','Content-Type':'application/json'},body:JSON.stringify(input)});
let calls=[],role='user',duplicate=false,rejected=false;
const fake=async(url,params)=>{
 const path=new URL(url).pathname;
 calls.push({url,path,params});
 if(path==='/rest/v1/rpc/gerami_account')return Response.json({id:'admin-test'});
 if(path==='/rest/v1/profiles'&&params.headers.apikey===env.anon)return Response.json([{id:'admin-test',role,approved:true,rejected}]);
 if(path==='/rest/v1/profiles')return Response.json(duplicate?[{id:'other'}]:[]);
 if(path==='/auth/v1/invite')return Response.json({id:'user-test',email,user_metadata:form});
 throw Error('unexpected path');
};
const send=(data=form)=>invite(post('invite',data),env,fake);
assert.equal((await send()).status,403);
role='admin';rejected=true;assert.equal((await send()).status,403);
rejected=false;
for(const bad of [{password:'no'},{approved:true},{role:'admin'},{degree:'سایر'},{username:'!'}])assert.equal((await send({...form,...bad})).status,400);
duplicate=true;assert.equal((await send()).status,409);
assert(!calls.some(c=>c.path==='/auth/v1/invite'));
duplicate=false;
const result=await send();assert.deepEqual(await result.json(),{invited:true});
const sent=calls.at(-1);
assert.equal(sent.params.headers.apikey,env.service);
assert.equal(new URL(sent.url).searchParams.get('redirect_to'),origin+'/pages/account?mode=signup-confirm&next=/intmed/');
assert.deepEqual(JSON.parse(sent.params.body),{email,data:{app:'intmed',username:form.username,fullName:form.fullName,degree:form.degree,specialty:''}});
const saved=globalThis.fetch;
let limit=true,verified=0;
try{
 globalThis.fetch=async(url,options)=>{
  const path=new URL(url).pathname;
  if(path==='/auth/v1/resend'){
   const data=JSON.parse(options.body);assert.equal(data.type,'signup');assert(!data.password);
   return limit?Response.json({},{status:429}):Response.json({});
  }
  if(path==='/auth/v1/verify'){
   verified++;assert.deepEqual(JSON.parse(options.body),{type:'signup',email,token:'01234567'});
   return Response.json({access_token:'synthetic.access.jwt',refresh_token:'private-refresh',user:{invited_at:'2026-12-15'}});
  }
  if(path==='/auth/v1/user')return Response.json({id:'learner',email_confirmed_at:'confirmed'});
  if(path==='/rest/v1/rpc/gerami_account')return Response.json({id:'learner',email,role:'user'});
  throw Error('unexpected upstream');
 };
 const call=(path,data)=>handleAccountRequest(post(path,data),path);
 assert.deepEqual(await (await call('resend',{email})).json(),{error:'signup_rate_limited'});
 limit=false;const resent=await call('resend',{email,type:'recovery',password:'ignored'});
 assert.equal(resent.status,200);assert.match(resent.headers.get('Set-Cookie'),/HttpOnly/);
 for(const bad of [{token:'1234'},{type:'recovery'},{token_hash:'test'}])assert.equal((await call('signup-confirm',{email,token:'01234567',...bad})).status,400);
 assert.equal(verified,0);
 const accepted=await call('signup-confirm',{email,token:'01234567'});
 assert.equal(accepted.status,200);assert(accepted.headers.getSetCookie().every(cookie=>cookie.includes('HttpOnly')));
 const body=await accepted.json();assert(body.setPassword&&body.authenticated);assert(!JSON.stringify(body).includes('synthetic.access'));
}finally{globalThis.fetch=saved;}
console.log('PASS admin-only invitation, conflicts, OTP verification and protected cookies.');
