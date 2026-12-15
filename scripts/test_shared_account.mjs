import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/account/[[path]].js';
import {safeNext,newFlow,encode,COOKIE_FLOW} from '../server/account.mjs';
import {onRequest as gate} from '../functions/_middleware.js';
import {onRequestDelete as cmsLogout} from '../functions/api/cms/session.js';
const origin='https://drgerami-md.ir';
const invoke=(path,body,headers={})=>onRequest({request:new Request(origin+'/api/account/'+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env:{}});
const realFetch=globalThis.fetch;let calls=[],role='user',revoked=false,fail=false,intmedApproved=true;
const session={access_token:'signed.synthetic.token',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:'synthetic-user'}};
globalThis.fetch=async(url,options={})=>{
 calls.push({url:String(url),options});if(fail)throw Error('network');
 if(String(url).endsWith('/auth/v1/settings'))return Response.json({external:{google:false,email:true},disable_signup:false});
 if(String(url).includes('/auth/v1/logout'))return new Response(null,{status:204});
 if(String(url).includes('/auth/v1/user'))return Response.json({id:'synthetic-user',email_confirmed_at:'2026-01-01',user_metadata:{role:'admin'}});
 if(String(url).endsWith('/rpc/gerami_account'))return revoked?Response.json({message:'session revoked'},{status:403}):Response.json({id:'synthetic-user',role,username:'member',email:'member@example.test',name:'Member'});
 if(String(url).includes('/rest/v1/profiles?'))return Response.json([{id:'synthetic-user',approved:intmedApproved,rejected:false,role:'user'}]);
 if(String(url).includes('/auth/v1/signup?'))return Response.json({id:'pending'});
 if(String(url).includes('/token?')||String(url).endsWith('/intmed-login'))return Response.json(session);
 throw Error('Unexpected upstream '+url);
};
try{
 assert.equal(safeNext('/ventilator/'),'/respiratory/ventilator/'); assert.equal(safeNext(undefined),'/');assert.equal(safeNext('/'),'/');assert.equal(safeNext('//evil.test'),'/');
 for(const kind of ['signup','recovery']){const {flow}=await newFlow(kind);const callback=await invoke('callback?flow='+flow.state+'&code=synthetic-code',undefined,{Cookie:COOKIE_FLOW+'='+encode(flow)});assert.equal(callback.status,303);assert.equal(callback.headers.get('Location'),kind==='recovery'?'/pages/account.html?reset=1':'/pages/account.html');}
 const signup=await invoke('signup',{email:'learner@example.test',username:'learner',name:'Learner',password:'synthetic-password',next:'/respiratory/ventilator/'});
 const flowCookie=signup.headers.getSetCookie()[0].split(';')[0],pending=JSON.parse(Buffer.from(flowCookie.split('=')[1],'base64url').toString());
 const confirmed=await invoke('callback?flow='+pending.state+'&code=synthetic',undefined,{Cookie:flowCookie});
 assert.equal(confirmed.headers.get('Location'),'/respiratory/ventilator/');
 calls=[];
 assert.equal((await invoke('session')).status,200);assert.equal(calls.length,0);
 assert.equal((await invoke('login',{identity:'member',password:'valid-password'},{Origin:'https://evil.test'})).status,403);assert.equal(calls.length,0);
 const login=await invoke('login',{identity:'member',password:'valid-password',role:'admin'});assert.equal(login.status,200);
 const result=await login.json();assert.equal(result.account.role,'user');assert.equal(JSON.stringify(result).includes('signed.synthetic'),false);
 const cookies=login.headers.getSetCookie();assert.equal(cookies.length,2);for(const c of cookies){assert.match(c,/^__Host-gerami-/);assert.match(c,/Path=\/; HttpOnly; Secure; SameSite=Lax/);}
 assert(calls.some(c=>c.url.endsWith('/intmed-login')));
 const cookie=cookies.map(c=>c.split(';')[0]).join('; ');
 calls=[];
 const anonymousEntry=await invoke('session?app=intmed');
 assert.equal(anonymousEntry.status,200);assert.equal(calls.length,0);
 assert.deepEqual(await anonymousEntry.json(),{authenticated:false,account:null,canRefresh:false});
 const entryResponse=await invoke('session?app=intmed',undefined,{Cookie:cookie});
 assert.equal(entryResponse.status,200);
 assert.match(entryResponse.headers.get('Cache-Control'),/private, no-store/);
 const entryValue=await entryResponse.json();
 assert.equal(entryValue.account.id,entryValue.profile.id);
 assert.deepEqual(entryValue.profile,{id:'synthetic-user',approved:true,rejected:false,role:'user'});
 assert(!JSON.stringify(entryValue).includes(session.access_token));
 assert.equal(calls.length,3,'IntMed entry verifies identity and approval in one same-origin request');
 intmedApproved=false;
 assert.equal((await invoke('session?app=intmed',undefined,{Cookie:cookie})).status,403);
 assert.equal((await invoke('session',undefined,{Cookie:cookie})).status,200);
 intmedApproved=true;
 const documentPath='/intmed/?connection=document';
 const documentEntry=(headers={},method='GET',path=documentPath)=>gate({
  request:new Request(origin+path,{method,headers}),env:{},
  next:()=>new Response('<meta charset="utf-8"><title>IntMed</title><div>shell</div><script type="application/json" id="intmed-shared-scripts">[]</script>',{headers:{'Content-Type':'text/html','ETag':'test-etag','Access-Control-Allow-Origin':'*'}})
 });
 const privateDocument=await documentEntry({Cookie:cookie});
 assert.equal(privateDocument.status,200);
 assert.equal(privateDocument.headers.get('Cache-Control'),'private, no-store');
 assert.match(privateDocument.headers.get('Vary'),/Cookie/);
 assert.equal(privateDocument.headers.has('ETag'),false);
 assert.equal(privateDocument.headers.has('Access-Control-Allow-Origin'),false);
 const privateHtml=await privateDocument.text();
 assert.match(privateHtml,/id="intmed-document-entry">\{"authenticated":true/);
 assert(privateHtml.indexOf('id="intmed-document-entry"')<privateHtml.indexOf('id="intmed-shared-scripts"'));
 const missingShell=await gate({request:new Request(origin+documentPath,{headers:{Cookie:cookie}}),env:{},next:()=>new Response('<p>Wrong asset</p>',{headers:{'Content-Type':'text/html'}})});
 assert.equal(missingShell.status,503);assert(!(await missingShell.text()).includes(entryValue.account.id));
 assert(!privateHtml.includes(session.access_token)&&!privateHtml.includes(session.refresh_token));
 const anonHtml=await (await documentEntry()).text();
 assert.match(anonHtml,/id="intmed-document-entry">\{"authenticated":false\}/);
 assert(!anonHtml.includes(entryValue.account.id));
 intmedApproved=false;
 const deniedDocument=await documentEntry({Cookie:cookie});
 assert.equal(deniedDocument.status,403);
 assert.match(await deniedDocument.text(),/"error":"intmed_access_pending"/);
 intmedApproved=true;
 const normalHtml=await (await documentEntry({Cookie:cookie},'GET','/intmed/')).text();
 assert(!normalHtml.includes('intmed-document-entry'));
 revoked=true;
 assert.match(await (await documentEntry({Cookie:cookie})).text(),/"authenticated":false/);
 assert.equal((await invoke('session?app=intmed',undefined,{Cookie:cookie})).status,401);
 revoked=false;
 // The password form must work even before the account-page module attaches.
 const accountPage='/pages/account?next=%2Frespiratory%2Fventilator%2F';
 const validForm={identity:'member',password:'valid-password'};
 function nativeLogin(path,fields=validForm,headers={}){
  const request=new Request(origin+path,{method:'POST',headers:{Origin:origin,Accept:'text/html',...headers},body:new URLSearchParams(fields)});
  if(path.startsWith('/api/account/'))return onRequest({request});
  return gate({request,env:{},next:()=>new Response('unexpected asset fallback',{status:405})});
 }
 for(const [suffix, destination] of [['','/pages/account.html'],['?next=%2F','/'],['?next=https%3A%2F%2Fexample.test','/pages/account.html']]){
  assert.equal((await nativeLogin('/pages/account'+suffix)).headers.get('Location'),destination);
 }
 const nativeDocumentEntry=await nativeLogin('/pages/account?'+new URLSearchParams({next:documentPath}));
 assert.equal(nativeDocumentEntry.headers.get('Location'),documentPath);
 const oldNative=await nativeLogin('/pages/account?next=%2Fventilator%2F');
 assert.equal(oldNative.headers.get('Location'),'/respiratory/ventilator/');
 for(const path of [accountPage,'/pages/account.html?next=%2Frespiratory%2Fventilator%2F','/api/account/login']){
  const headers=path.startsWith('/api/')?{Referer:origin+accountPage}:{};
  const completed=await nativeLogin(path,validForm,headers);
  assert.equal(completed.status,303);
  assert.equal(new URL(completed.headers.get('Location'),origin).href,origin+'/respiratory/ventilator/');
  assert.deepEqual(completed.headers.getSetCookie(),cookies);
 }
 const tokenPanel='/admin/#github-token-connect';
 const tokenEntry=await gate({request:new Request(origin+'/admin/?section=github-token-connect',{headers:{Accept:'text/html'}}),env:{},next:()=>new Response('unexpected')});
 const loginEntry=tokenEntry.headers.get('Location');
 assert.equal(new URL(loginEntry,origin).searchParams.get('next'),tokenPanel);
 for(const testRole of ['admin','user','secretary']){
  role=testRole;
  const expected=testRole==='admin'?tokenPanel:'/pages/account.html';
  assert.equal((await nativeLogin(loginEntry)).headers.get('Location'),expected);
  const {flow}=await newFlow('signup');
  flow.next=tokenPanel;
  const callback=await invoke('callback?flow='+flow.state+'&code=synthetic-code',undefined,{Cookie:COOKIE_FLOW+'='+encode(flow)});
  assert.equal(callback.headers.get('Location'),expected);
 }
 role='user';
 const direct=await invoke('login?next=%2Frespiratory%2Fventilator%2F',undefined,{Accept:'text/html'});
 assert([302,303].includes(direct.status));
 const entry=new URL(direct.headers.get('Location'),origin);
 assert.equal(entry.origin,origin);
 assert.match(entry.pathname,/^\/pages\/account(?:\.html)?$/);
 assert.equal(entry.searchParams.get('next'),'/respiratory/ventilator/');
 const rejectedForm=await nativeLogin(accountPage,{identity:'',password:'never-echo-this-value'});
 assert.equal(rejectedForm.status,400);
 assert.match(rejectedForm.headers.get('Content-Type'),/^text\/html/i);
 const retry=await rejectedForm.text();
 assert.match(retry,/[آ-ی]/u);
 assert.match(retry,/href=["'][^"']*\/pages\/account(?:\.html)?\?[^"']*next=%2Frespiratory%2Fventilator%2F/i);
 assert(!retry.includes('never-echo-this-value'));
 const beforeRejectedForm=calls.length;
 assert.equal((await nativeLogin(accountPage,validForm,{Origin:'https://different.example'})).status,403);
 assert.equal((await nativeLogin(accountPage,{identity:'member',password:'x'.repeat(8300)})).status,413);
 assert.equal(calls.length,beforeRejectedForm);
 assert.equal((await nativeLogin('/api/account/signup')).status,415);
 const clinic=await nativeLogin('/pages/account?next=%2Fclinic%2F');
 assert.equal(new URL(clinic.headers.get('Location'),origin).href,origin+'/clinic/portal/');
 const simulation=await gate({request:new Request(origin+'/respiratory/ventilator/',{headers:{Cookie:cookie}}),env:{},next:()=>new Response('monitor')});
 assert.equal(await simulation.text(),'monitor');assert.match(simulation.headers.get('Cache-Control'),/private, no-store/);
 role='secretary';assert.equal((await (await invoke('session',undefined,{Cookie:cookie})).json()).account.role,'secretary');
 const enter=()=>gate({request:new Request(origin+'/admin/',{headers:{Cookie:cookie,Accept:'text/html'}}),env:{},next:()=>new Response('private editor')});
 assert.equal((await enter()).status,302);role='user';assert.equal((await enter()).status,302);
 role='admin';assert.equal((await enter()).status,200);
 role='user';assert.equal((await enter()).status,302); // A live role change takes effect without trusting the old token.
 // Direct asset URLs must enforce the live gate even when the shell embeds their content.
 const stylesheet=()=>gate({request:new Request(origin+'/admin/dompet.css',{headers:{Cookie:cookie}}),env:{},next:()=>new Response('private stylesheet')});
 role='admin';
 const allowedStyle=await stylesheet();
 assert.equal(await allowedStyle.text(),'private stylesheet');
 assert.match(allowedStyle.headers.get('Cache-Control'),/private, no-store/);
 role='user';assert.equal((await stylesheet()).status,401);
 role='admin';revoked=true;assert.equal((await stylesheet()).status,401);
 assert.equal((await invoke('session',undefined,{Cookie:cookie})).status,401);revoked=false;role='user';
 fail=true;assert.equal((await invoke('logout',{}, {Cookie:cookie})).status,503);fail=false;
 const logout=await invoke('logout',{}, {Cookie:cookie});assert.equal(logout.status,200);assert(logout.headers.getSetCookie().every(c=>c.includes('Max-Age=0')));
 const cmsOut=await cmsLogout({request:new Request(origin+'/api/cms/session',{method:'DELETE',headers:{Origin:origin,Cookie:cookie}})});assert.equal(cmsOut.status,200);assert(cmsOut.headers.getSetCookie().some(c=>c.startsWith('__Host-gerami-access=;')));
 const formOut=await onRequest({request:new Request(origin+'/api/account/logout',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded',Cookie:cookie},body:'csrfmiddlewaretoken=synthetic'})});assert.equal(formOut.status,303);assert.equal(formOut.headers.get('Location'),'/pages/account.html');
 assert.equal((await invoke('google',{})).status,404);
 const badCallback=await invoke('callback');assert.equal(badCallback.status,303);assert.equal(badCallback.headers.get('Location'),'/pages/account.html?error=invalid_callback');
 assert.equal((await invoke('unknown')).status,404);
 console.log('PASS shared account: same-origin CSRF, existing username Auth, server roles, HttpOnly tokens, live revocation, retryable logout and disabled Google.');
}finally{globalThis.fetch=realFetch;}

// The account transport must terminate when a mobile connection stalls after
// headers, and older PWA browsers must not require AbortSignal.timeout.
const {accountFetchJSON,accountAPI,getIntmedEntry,refreshAccount}=await import('../js/account-client.mjs');
const nativeAbortSignal=globalThis.AbortSignal,nativeAbortController=globalThis.AbortController,nativeNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
let transportCalls=[];
try{
 globalThis.AbortSignal=undefined;
 globalThis.fetch=async(path,options)=>{transportCalls.push({path,options});return Response.json({authenticated:true});};
 const value=await accountFetchJSON('/api/account/session',{credentials:'same-origin'},1000);
 assert.equal(value.data.authenticated,true);assert(transportCalls[0].options.signal,'Older browsers use the AbortController signal');
 globalThis.AbortSignal=nativeAbortSignal;
 let bodyController;
 globalThis.fetch=async()=>new Response(new ReadableStream({start(controller){bodyController=controller;controller.enqueue(new TextEncoder().encode('{"authenticated":'));}}),{headers:{'Content-Type':'application/json'}});
 await assert.rejects(()=>accountFetchJSON('/api/account/session',{},15),error=>error.code==='network_timeout'&&error.status===503,'Deadline covers the response body rather than headers only');bodyController.close();
 await assert.rejects(()=>accountFetchJSON('/api/intmed/startup',{},15),error=>error.code==='network_timeout');bodyController.close();
 const parts=new TextEncoder().encode('["درس"]');
 globalThis.fetch=async()=>new Response(new ReadableStream({async start(c){
  for(const part of [parts.slice(0,3),parts.slice(3,6),parts.slice(6)]){
   await new Promise(resolve=>setTimeout(resolve,70));c.enqueue(part);
  }
  c.close();
 }}));
 assert.deepEqual((await accountFetchJSON('/api/intmed/startup',{},160)).data,['درس'],'A slow but progressing body survives the idle limit including a split Persian character');
 transportCalls=[];
 globalThis.fetch=async(path,options)=>{transportCalls.push({path,options});return transportCalls.length===1?Response.json({error:'account_unavailable'},{status:503}):Response.json({authenticated:true});};
 assert.equal((await accountFetchJSON('/api/account/session')).data.authenticated,true);assert.equal(transportCalls.length,2,'A transient read is retried once');
 for(const [status,headers,body,expected]of [[403,{'cf-mitigated':'challenge','Content-Type':'text/html'},'<html>challenge</html>','network_challenge'],[200,{'Content-Type':'text/html'},'<html>captive portal</html>','network_challenge']]){
  transportCalls=[];globalThis.fetch=async(path,options)=>{transportCalls.push({path,options});return new Response(body,{status,headers});};
  await assert.rejects(()=>accountAPI('login',{identity:'synthetic',password:'synthetic-password'}),error=>error.code===expected&&error.status===503);assert.equal(transportCalls.length,1,'An ambiguous password POST is never replayed');
 }
 transportCalls=[];globalThis.fetch=async(path,options)=>{transportCalls.push({path,options});return Response.json({error:'account_rejected'},{status:401});};
 await assert.rejects(()=>accountAPI('login',{identity:'synthetic',password:'incorrect'}),error=>error.message==='account_rejected'&&error.status===401);assert.equal(transportCalls.length,1,'Rejected credentials are not retried');
 await assert.rejects(()=>accountFetchJSON('https://other.example/api/account/session'),error=>error.code==='invalid_path');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request:(_name,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}))}}});
 globalThis.fetch=async()=>Response.json({authenticated:true,account:{id:'safe-read'},profile:{id:'safe-read',approved:true,rejected:false}});
 assert.equal((await getIntmedEntry()).account.id,'safe-read','The first-party entry read must continue while a different tab holds the cookie-rotation lock');
 const heldLocks=globalThis.navigator;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
 let rotations=0;
 globalThis.fetch=async(path,options)=>{
  assert.equal(path,'/api/account/refresh');assert.equal(options.method,'POST');rotations++;
  return Response.json({error:'account_rejected'},{status:400});
 };
 const invalid=await Promise.allSettled([refreshAccount(),refreshAccount(),refreshAccount()]);
 assert.equal(rotations,1,'Parallel expired reads share one cookie refresh');
 assert(invalid.every(r=>r.status==='rejected'&&r.reason.status===401&&r.reason.code==='sign_in_required'));
 globalThis.fetch=async()=>Response.json({authenticated:true,account:{id:'next-session'}});
 assert.equal((await refreshAccount()).account.id,'next-session','A failed rotation must not poison a later login');
 globalThis.fetch=async()=>Response.json({error:'account_unavailable'},{status:503});
 await assert.rejects(refreshAccount,error=>error.status===503,'Temporary failure must not be interpreted as logout');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:heldLocks});
 const nativeSetTimeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...rest)=>nativeSetTimeout(fn,ms===12000?10:ms,...rest);
 try{await assert.rejects(()=>accountAPI('session'),error=>error.code==='network_busy'&&error.status===503,'A suspended tab cannot hold the cross-tab session lock forever');}finally{globalThis.setTimeout=nativeSetTimeout;}
 // A lock implementation that ignores abort must also be bounded, and it
 // must not run a queued credential submission after its failure was shown.
 let lateGrant;transportCalls=[];
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request:(_name,_options,callback)=>new Promise(resolve=>{lateGrant=()=>resolve(callback());})}}});
 globalThis.AbortController=undefined;
 const fastTimer=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...rest)=>fastTimer(fn,ms===12000?10:ms,...rest);
 try{await assert.rejects(()=>accountAPI('login',{identity:'synthetic',password:'never-send-after-timeout'}),error=>error.code==='network_busy');}finally{globalThis.setTimeout=fastTimer;globalThis.AbortController=nativeAbortController;}
 assert.throws(()=>lateGrant(),error=>error.code==='network_busy');assert.equal(transportCalls.length,0,'A late lock grant does not send the password');
 console.log('PASS account transport: bounded full-body reads, older PWA compatibility, safe GET retry, explicit challenge errors, no credential replay and bounded cross-tab lock.');
}finally{
 globalThis.fetch=realFetch;globalThis.AbortSignal=nativeAbortSignal;globalThis.AbortController=nativeAbortController;
 if(nativeNavigator)Object.defineProperty(globalThis,'navigator',nativeNavigator);else delete globalThis.navigator;
}

for(const method of ['GET','HEAD'])for(const path of ['/intmed','/intmed/','/intmed/index.html','/pages/account.html?next=%2Fintmed%2F&mode=login&token=must-not-transfer']){
 const result=await gate({request:new Request('https://gerami-website.pages.dev'+path,{method}),env:{},next:()=>new Response('unexpected')});assert.equal(result.status,302);const target=result.headers.get('Location');assert(target.startsWith('https://drgerami-md.ir/'));assert(target.endsWith('#'),'An explicit empty fragment prevents inherited bearer/recovery fragments');assert(!target.includes('must-not-transfer'));assert.match(result.headers.get('Cache-Control'),/no-store/);
}
for(const host of ['preview.gerami-website.pages.dev','gerami-website-preview.pages.dev','drgerami-md.ir']){
 const result=await gate({request:new Request('https://'+host+'/intmed/'),env:{},next:()=>new Response('unchanged')});assert.equal(await result.text(),'unchanged','Preview and canonical origins are not rewritten');
}
const oldPost=await gate({request:new Request('https://gerami-website.pages.dev/intmed/',{method:'POST',body:'never-forward'}),env:{},next:()=>new Response('original-origin')});assert.equal(await oldPost.text(),'original-origin','Credentials/writes are never redirected across origins');
console.log('PASS legacy PWA entry: exact production host only, GET/HEAD document repair, no query/token propagation and no POST replay.');
