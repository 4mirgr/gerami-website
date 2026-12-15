import test from 'node:test';
import assert from 'node:assert/strict';
import {handleIntmedBridge} from '../server/intmed-bridge.mjs';
const ID='00000000-0000-4000-8000-000000000001',OTHER='00000000-0000-4000-8000-000000000002';
const req=(path='session',options={})=>new Request('https://example.test/api/intmed/'+path,{headers:{Cookie:'__Host-gerami-access=valid.token.value','X-Gerami-Expected-Subject':ID,...options.headers},...options, ...(options.headers?{headers:{Cookie:'__Host-gerami-access=valid.token.value','X-Gerami-Expected-Subject':ID,...options.headers}}:{})});
function fixture({approved=true,rejected=false,role='user',actor=ID,redirect=false,revoked=false,unsafe=false}={}){
 const calls=[];const original=globalThis.fetch;
 globalThis.fetch=async(url,options={})=>{calls.push({url:String(url),options});const path=new URL(url).pathname;
  if(path==='/auth/v1/user'&&revoked)return Response.json({error_code:'invalid_token'},{status:401});
  if(path==='/auth/v1/user')return Response.json({id:actor,email_confirmed_at:'2026-01-01'});
  if(path==='/rest/v1/rpc/gerami_account')return Response.json({id:actor,email:'student@example.test',role,name:'Student'});
  if(path==='/rest/v1/profiles')return Response.json({id:actor,approved,rejected,role});
  if(redirect)return new Response(null,{status:302,headers:{Location:'https://evil.test/steal'}});
  if(unsafe)return Response.json({access_token:'unexpected-provider-token'});
  return Response.json([{user_id:actor,state:{notes:'own study state'}}]);
 };
 return {calls,restore:()=>{globalThis.fetch=original;}};
}
async function run(options,fn){const f=fixture(options);try{await fn(f);}finally{f.restore();}}
test('anonymous sessions never receive private data',()=>run({},async()=>{const r=await handleIntmedBridge(new Request('https://example.test/api/intmed/session'));assert.equal(r.status,401);}));
test('same verified account receives safe identity and no cookie credentials',()=>run({},async()=>{const r=await handleIntmedBridge(req());assert.equal(r.status,200);const text=await r.text();assert.match(text,new RegExp(ID));assert.ok(!text.includes('valid.token.value'));assert.ok(!text.includes('access_token'));assert.match(r.headers.get('cache-control'),/private, no-store/);}));
test('website admin does not bypass IntMed approval',()=>run({approved:false,role:'admin'},async()=>{const r=await handleIntmedBridge(req('rest/v1/study_state?select=*'));assert.equal(r.status,403);}));
test('rejected IntMed profiles are denied even if approved',()=>run({rejected:true},async()=>{assert.equal((await handleIntmedBridge(req())).status,403);}));
test('cookie actor change is rejected before private writes',()=>run({actor:OTHER},async f=>{const r=await handleIntmedBridge(req('rest/v1/study_state',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:'[]'}));assert.equal(r.status,409);assert.ok(!f.calls.some(c=>c.url.includes('/study_state')));}));
test('cross-site writes and unknown/auth routes never proxy',()=>run({},async f=>{const cross=await handleIntmedBridge(req('rest/v1/study_state',{method:'POST',headers:{Origin:'https://evil.test','Content-Type':'application/json'},body:'[]'}));assert.equal(cross.status,403);assert.equal((await handleIntmedBridge(req('auth/v1/token?grant_type=password'))).status,404);assert.equal((await handleIntmedBridge(req('rest/v1/gerami_accounts'))).status,404);assert.equal((await handleIntmedBridge(req('%72est/v1/profiles'))).status,400);assert.equal(f.calls.length,0);}));
test('approved reads preserve RLS bearer, filters, and bounded safe headers',()=>run({},async f=>{const r=await handleIntmedBridge(req('rest/v1/study_state?user_id=eq.'+ID+'&select=state'));assert.equal(r.status,200);const call=f.calls.find(c=>c.url.includes('/study_state'));assert.ok(call);assert.equal(call.options.headers.Authorization,'Bearer valid.token.value');assert.equal(call.options.redirect,'manual');assert.ok(!new URL(call.url).searchParams.has('token'));assert.equal(r.headers.get('x-gerami-subject'),ID);}));
test('upstream redirects are rejected without forwarding credentials',()=>run({redirect:true},async f=>{assert.equal((await handleIntmedBridge(req('rest/v1/study_state'))).status,502);assert.ok(!f.calls.some(c=>c.url.startsWith('https://evil.test')));}));
test('email updates accept only own exact email field and return safe identity',()=>run({},async f=>{const r=await handleIntmedBridge(req('auth/v1/user',{method:'PUT',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({email:'new@example.test'})}));assert.equal(r.status,200);assert.ok(f.calls.some(c=>new URL(c.url).pathname==='/auth/v1/user'&&c.options.method==='PUT'&&c.options.body==='{"email":"new@example.test"}'));const data=await r.json();assert.ok(!('access_token' in data));}));
test('email updates reject role/metadata/password smuggling before forwarding',()=>run({},async f=>{const r=await handleIntmedBridge(req('auth/v1/user',{method:'PUT',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({email:'new@example.test',data:{role:'admin'}})}));assert.equal(r.status,400);assert.ok(!f.calls.some(c=>c.options.method==='PUT'));}));

test('revoked website sessions cannot reach IntMed state even with an approved profile',()=>run({revoked:true},async f=>{assert.equal((await handleIntmedBridge(req('rest/v1/study_state'))).status,401);assert.ok(!f.calls.some(c=>c.url.includes('/study_state')));}));
test('unexpected upstream credential-shaped responses fail closed',()=>run({unsafe:true},async()=>{const r=await handleIntmedBridge(req('rest/v1/study_state'));assert.equal(r.status,502);assert.ok(!(await r.text()).includes('unexpected-provider-token'));}));

test('approved delta saves preserve account binding and proxy only the reviewed RPC',()=>run({},async f=>{
 const payload=JSON.stringify({p_operation_id:'00000000-0000-4000-8000-000000000003',p_changes:[{section:'itemState',key:'note:topic',deleted:false,value:{text:'new note'}}],p_login_log:[]});
 const r=await handleIntmedBridge(req('rest/v1/rpc/merge_intmed_study_delta',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:payload}));
 assert.equal(r.status,200);const call=f.calls.find(c=>c.url.includes('/rpc/merge_intmed_study_delta'));assert.ok(call);assert.equal(call.options.body,payload);assert.equal(call.options.headers.Authorization,'Bearer valid.token.value');
 assert.equal((await handleIntmedBridge(req('rest/v1/rpc/merge_intmed_study_delta'))).status,404);
 assert.equal((await handleIntmedBridge(req('rest/v1/rpc/merge_intmed_study_delta_admin',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:payload}))).status,404);
}));
test('invites require an active IntMed administrator',()=>run({},async f=>{
 const res=await handleIntmedBridge(req('functions/v1/intmed-invite',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:'{}'}));
 assert.equal(res.status,403);assert(!f.calls.some(c=>c.url.includes('/intmed-invite')));
}));
