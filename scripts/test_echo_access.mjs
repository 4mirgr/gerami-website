import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {onRequest as gate} from '../functions/_middleware.js';
import {onRequest as accountAPI} from '../functions/api/account/[[path]].js';
import {COOKIE_ACCESS, COOKIE_FLOW, safeNext, encode, newFlow} from '../server/account.mjs';

const origin='https://drgerami-md.ir', realFetch=globalThis.fetch;
const access='echo.synthetic.access', refresh='echo-synthetic-refresh';
const fixture={role:'user',revoked:false,unavailable:false};
const account=()=>({id:'echo-learner',email:'learner@example.test',name:'Echo learner',username:'echo-learner',role:fixture.role,session_started_at:'2026-11-28T00:00:00Z'});
globalThis.fetch=async(url,options={})=>{
 const pathname=new URL(url).pathname;
 if(fixture.unavailable)throw Error('isolated provider outage');
 if(pathname==='/auth/v1/settings')return Response.json({external:{google:true,email:true},disable_signup:false});
 if(pathname==='/auth/v1/token'||pathname==='/functions/v1/intmed-login')return Response.json({access_token:access,refresh_token:refresh,expires_in:3600});
 if(pathname==='/auth/v1/signup')return Response.json({id:'confirmation-pending'});
 if(pathname==='/auth/v1/user')return options.headers.Authorization==='Bearer '+access?Response.json({id:'echo-learner',email_confirmed_at:'2026-11-01T00:00:00Z'}):Response.json({},{status:401});
 if(pathname==='/rest/v1/rpc/gerami_account')return fixture.revoked?Response.json({message:'Session inactive'},{status:403}):Response.json(account());
 throw Error('unexpected provider route: '+pathname);
};
const invoke=(pathname,headers={},next=()=>new Response('protected echo bytes'))=>gate({request:new Request(origin+pathname,{headers}),env:{},next});
const invokeAPI=(pathname,body,headers={})=>accountAPI({request:new Request(origin+'/api/account/'+pathname,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})})});
const authenticated={Cookie:COOKIE_ACCESS+'='+access};

async function boundaryChecks(){
 // Removing the mount guard must expose bytes and fail these entry/asset assertions.
 for(const entry of ['/echo','/echo/','/echo/index','/echo/index.html']){
  const response=await invoke(entry);
  assert.equal(response.status,302,'Anonymous Echo entry must use the existing sign-in page: '+entry);
  assert.equal(response.headers.get('Location'),'/pages/account.html?next=%2Fecho%2F');
  assert.match(response.headers.get('Cache-Control'),/private, no-store/);
 }
 for(const asset of ['/echo/assets/app.js','/echo/assets/app.css','/echo/media/a4c-normal.webm','/echo/assets/font.woff2','/echo/assets/logo.svg']){
  const response=await invoke(asset);
  assert.equal(response.status,401,'Anonymous asset must not receive application bytes: '+asset);
  assert.equal(response.headers.get('Location'),null);
  assert(!/text\/html/.test(response.headers.get('Content-Type')||''));
 }
 for(const alias of ['/Echo/','/%65cho/','/%2565cho/','/echo//assets/app.js','/echo%2fassets/app.js','/echo/%252e%252e/public.js','/echo%5cassets/app.js','/%2525252565cho/']){
  const response=await invoke(alias,authenticated);
  assert.equal(response.status,400,'Noncanonical Echo alias must fail closed: '+alias);
 }
 for(const role of ['user','secretary','admin']){
  fixture.role=role;
  assert.equal((await invoke('/echo/',authenticated)).status,200,'Verified website role enters Echo: '+role);
  const canonical=await invoke('/echo?lesson=2',authenticated);
  assert.equal(canonical.status,308);
  assert.equal(canonical.headers.get('Location'),'/echo/?lesson=2');
 }
 fixture.role='user';
 const range=await invoke('/echo/media/a4c-normal.webm',{...authenticated,Range:'bytes=0-31'},()=>new Response('partial cine',{status:206,headers:{'Content-Range':'bytes 0-31/100','Accept-Ranges':'bytes','Content-Type':'video/webm','Vary':'Accept-Encoding'}}));
 assert.equal(range.status,206);assert.equal(range.headers.get('Content-Range'),'bytes 0-31/100');assert.equal(range.headers.get('Content-Type'),'video/webm');
 assert.match(range.headers.get('Cache-Control'),/private, no-store/);assert.match(range.headers.get('Vary'),/Cookie/);
 assert.equal((await invoke('/echo/assets/app.js',{Cookie:COOKIE_ACCESS+'=forged.admin.token','X-Role':'admin'})).status,401);
 fixture.revoked=true;
 assert.equal((await invoke('/echo/',authenticated)).status,302);
 assert.equal((await invoke('/echo/assets/app.js',authenticated)).status,401);
 fixture.revoked=false;fixture.unavailable=true;
 for(const resource of ['/echo/','/echo/assets/app.js']){
  const response=await invoke(resource,authenticated);assert.equal(response.status,503);assert.equal(response.headers.get('Location'),null);
 }
 fixture.unavailable=false;
 assert.equal(safeNext('/echo'),'/echo/');assert.equal(safeNext('/echo/'),'/echo/');
 assert.equal(safeNext('/intmed'),'/intmed/');assert.equal(safeNext('/intmed/'),'/intmed/');
 for(const bad of ['//evil.test','/echo/../admin/','https://evil.test/echo/','/Echo/'])assert.equal(safeNext(bad),'/');
 const native=await gate({request:new Request(origin+'/pages/account.html?next=%2Fecho%2F',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({identity:'echo-learner',password:'synthetic-browser-password'})}),env:{},next:()=>new Response('unexpected form fallback')});
 assert.equal(native.status,303);assert.equal(native.headers.get('Location'),'/echo/');
 const cookies=native.headers.getSetCookie();assert.equal(cookies.length,2);
 for(const value of cookies)assert.match(value,/^__Host-gerami-.*; Path=\/; HttpOnly; Secure; SameSite=Lax;/);
 const signup=await invokeAPI('signup',{email:'learner@example.test',username:'echo-learner',name:'Echo learner',password:'synthetic-browser-password',next:'/echo/'});
 const flowCookie=signup.headers.getSetCookie()[0].split(';')[0];
 const flow=JSON.parse(Buffer.from(flowCookie.split('=')[1],'base64url').toString());
 const confirmed=await invokeAPI('callback?flow='+flow.state+'&code=synthetic-confirmation',undefined,{Cookie:flowCookie});
 assert.equal(confirmed.headers.get('Location'),'/echo/');
 const {flow:legacyLogin}=await newFlow('login');
 const retired=await invokeAPI('callback?flow='+legacyLogin.state+'&code=synthetic-code',undefined,{Cookie:COOKIE_FLOW+'='+encode(legacyLogin)});
 assert.equal(retired.headers.get('Location'),'/pages/account.html?error=invalid_callback');
 assert(!retired.headers.getSetCookie().some(c=>c.startsWith('__Host-gerami-access=')));
 const google=await invokeAPI('google',{next:'/echo/'});
 assert.equal(google.status,404);
 assert.equal(google.headers.get('Set-Cookie'),null);
 assert.equal((await (await invokeAPI('providers')).json()).google,false);
 const intmed=await gate({request:new Request(origin+'/pages/account.html?next=%2Fintmed%2F',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({identity:'echo-learner',password:'synthetic-browser-password'})}),env:{},next:()=>new Response('unexpected form fallback')});
 assert.equal(intmed.headers.get('Location'),'/intmed/');
 console.log('PASS Echo boundary: shared real handlers, all verified roles, anonymous/forged/revoked denial, aliases, private range responses and preserved account returns.');
}

async function policyChecks(){
 const {resolveEducationAccess}=await import('../server/education-access.mjs');
 for(const role of ['user','secretary','admin'])assert.equal(await resolveEducationAccess({...account(),role},'echo'),true);
 assert.equal(await resolveEducationAccess(null,'echo'),false);
 assert.equal(await resolveEducationAccess({...account(),role:'owner'},'echo'),false);
 assert.equal(await resolveEducationAccess(account(),'unknown-module'),false);
 assert.equal(await resolveEducationAccess(account(),'echo',async()=>false),false);
 assert.equal(await resolveEducationAccess(account(),'echo',async()=>({allowed:true})),false,'Only an explicit trusted boolean grant permits restricted access');
 assert.equal(await resolveEducationAccess(account(),'echo',async()=>true),true);
 await assert.rejects(resolveEducationAccess(account(),'echo',async()=>{throw Error('entitlement service unavailable');}),/unavailable/);
 console.log('PASS Echo policy seam: current verified access, no role-derived purchases, explicit trusted future grants and unavailable resolver fails closed.');
}

async function cineRanges(){
 const name='/echo/media/plax-normal.mp4',recording='0123456789abcdef';
 const file=(length=true)=>new Response(recording,{headers:{'Content-Type':'video/mp4',
  'ETag':'"revision-1"',...(length?{'Content-Length':String(recording.length)}:{})}});
 for(const [range,expected,body] of [
  ['bytes=0-1','0-1','01'],['bytes=5-11','5-11','56789ab'],['bytes=12-','12-15','cdef'],
  ['bytes=-3','13-15','def'],['bytes=13-99','13-15','def'],['bytes=0-','0-15',recording],
 ]){
  for(const length of [true,false]){
   const response=await invoke(name,{...authenticated,Range:range,'If-Range':'"revision-1"'},()=>file(length));
   assert.equal(response.status,206);assert.equal(response.headers.get('Content-Range'),'bytes '+expected+'/16');
   assert.equal(response.headers.get('Content-Length'),String(body.length));assert.equal(response.headers.get('Accept-Ranges'),'bytes');
   assert.match(response.headers.get('Cache-Control'),/private, no-store/);assert.match(response.headers.get('Vary'),/Cookie/);
   assert.equal(await response.text(),body);
  }
 }
 for(const range of ['bytes=16-','bytes=-0']){
  const response=await invoke(name,{...authenticated,Range:range},file);
  assert.equal(response.status,416);assert.equal(response.headers.get('Content-Range'),'bytes */16');assert.equal(await response.text(),'');
 }
 for(const conditions of [{Range:'bytes=0-1','If-Range':'"old-revision"'},{Range:'bytes=0-1','If-Range':'W/"revision-1"'},{Range:'bytes=0-1,4-5'},{Range:'bytes=5-2'},{}]){
  const response=await invoke(name,{...authenticated,...conditions},file);
  assert.equal(response.status,200);assert.equal(await response.text(),recording);
 }
 let reads=0,cancelled=false;
 const stream=new ReadableStream({
  pull(controller){reads++;controller.enqueue(Uint8Array.from([0,1,2,3]));},
  cancel(){cancelled=true;},
 },{highWaterMark:0});
 const probe=await invoke(name,{...authenticated,Range:'bytes=0-1'},()=>new Response(stream,{headers:{'Content-Type':'video/mp4','Content-Length':'16'}}));
 assert.deepEqual([...new Uint8Array(await probe.arrayBuffer())],[0,1]);assert.equal(reads,1);assert(cancelled,'Stop the origin stream after a two-byte media probe');
 const denied=await invoke(name,{Range:'bytes=0-1'},()=>{throw Error('Attempted to read private bytes before sign-in');});
 assert.equal(denied.status,401);assert.equal(denied.headers.get('Content-Range'),null);
 console.log('PASS Echo cine: full-file origin, two-byte probe, closed/open/suffix/read-through ranges, exact payloads, stale validators and protected delivery.');
}

async function browserChecks(){
 const {chromium}=await import('playwright');
 const root=new URL('../',import.meta.url).pathname;
 const types={'.html':'text/html; charset=utf-8','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon'};
 const server=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
   const pathname=new URL(request.url).pathname;
   const assets=async()=>{
    if(['/echo/','/intmed/','/respiratory/ventilator/'].includes(pathname))return new Response('<h1>Protected educational module</h1>',{headers:{'Content-Type':'text/html'}});
    let file=path.resolve(root,'.'+pathname);if(!file.startsWith(root))return new Response('missing',{status:404});
    try{if((await stat(file)).isDirectory())file=path.join(file,'index.html');}catch{}
    try{return new Response(await readFile(file),{headers:{'Content-Type':types[path.extname(file)]||'application/octet-stream'}});}catch{return new Response('missing',{status:404});}
   };
   const response=pathname.startsWith('/api/account/')?await accountAPI({request}):await gate({request,env:{},next:assets});
   res.statusCode=response.status;for(const [key,value] of response.headers)if(key!=='set-cookie')res.setHeader(key,value);
   if(response.headers.getSetCookie().length)res.setHeader('Set-Cookie',response.headers.getSetCookie());res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.statusCode=500;res.end('isolated fixture failure');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const local='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const role of ['user','secretary','admin']){
   fixture.role=role;
   const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
   await page.goto(local+'/echo/');await page.waitForURL('**/pages/account.html?**');
   await page.locator('[data-account-form=login] [name=identity]').fill('echo-learner');
   await page.locator('[data-account-form=login] [name=password]').fill('synthetic-browser-password');
   await page.locator('[data-account-form=login] button').click();await page.waitForURL(local+'/echo/');
   const sessionCookies=await context.cookies();assert(sessionCookies.some(cookie=>cookie.name===COOKIE_ACCESS&&cookie.httpOnly&&cookie.secure&&cookie.sameSite==='Lax'));
   await page.goto(local+'/respiratory/ventilator/');assert.equal(new URL(page.url()).pathname,'/respiratory/ventilator/');
   await page.goto(local+'/pages/account.html?next=%2Fecho%2F');await page.waitForURL(local+'/echo/');
   await page.goto(local+'/pages/account.html?next=%2Fintmed%2F');await page.waitForURL(local+'/intmed/');
   await page.goto(local+'/pages/account.html');await page.locator('#account-profile').waitFor({state:'visible'});
   assert.equal(await page.locator('[data-account-form=login]').isVisible(),false);
   if(role==='user'){
    await page.goto(local+'/pages/account.html?next=%2Fdash%2F');
    await page.locator('#account-profile').waitFor({state:'visible'});
    assert.equal(await page.locator('#account-continue').isVisible(),false);
    await context.clearCookies({name:COOKIE_ACCESS});
    const refreshed=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/account/refresh');
    await page.goto(local+'/pages/account.html?next=%2Fecho%2F');await refreshed;await page.waitForURL(local+'/echo/');
    fixture.unavailable=true;
    await page.goto(local+'/pages/account.html?next=%2Fecho%2F');
    await page.locator('#account-retry').waitFor({state:'visible'});
    fixture.unavailable=false;
    await page.locator('#account-retry').click();await page.waitForURL(local+'/echo/');
   }
   await page.goto(local+'/pages/account.html?next=%2Fecho%2F&reset=1');await page.locator('#account-profile').waitFor({state:'visible'});assert.equal(new URL(page.url()).pathname,'/pages/account.html');
   await page.goto(local+'/pages/account.html?next=%2Fecho%2F&reauth=1');await page.locator('#account-profile').waitFor({state:'visible'});assert.equal(new URL(page.url()).pathname,'/pages/account.html');
   await context.close();
  }
  for(const destination of ['/echo/','/intmed/']){
  const signup=await browser.newContext(),page=await signup.newPage();let submitted;
  await page.route('**/api/account/signup',route=>{submitted=route.request().postDataJSON();return route.fulfill({json:{confirmationRequired:true}});});
  const protectedRequests=[];page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/echo/'))protectedRequests.push(request.url());});
  await page.goto(local+'/pages/account.html?mode=signup&next='+encodeURIComponent(destination));
  await page.locator('[data-account-form=signup]').waitFor({state:'visible'});
  for(const [name,value] of Object.entries({email:'learner@example.test',username:'echo-learner',name:'Echo learner',password:'synthetic-browser-password',passwordConfirm:'synthetic-browser-password'}))await page.locator('[data-account-form=signup] [name='+name+']').fill(value);
  const degree=destination==='/intmed/'?'رزیدنت سال ۴':'پرستار';
  await page.locator('#intmed-signup-degree').selectOption(degree);
  await page.locator('[data-account-form=signup] button').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='success');
  assert.equal(submitted.next,destination);assert.equal(submitted.degree,degree);assert.equal(submitted.passwordConfirm,submitted.password);assert.deepEqual(protectedRequests,[],'Anonymous account branding must use public assets');
  await signup.close();
  }
  console.log('PASS Echo browser: existing account cookies open both modules, login/current-session return to Echo, recovery/reauth stay put and signup preserves destination without protected branding requests.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
}

try{
 await boundaryChecks();await policyChecks();await cineRanges();
 if(process.argv.includes('--browser'))await browserChecks();
}finally{globalThis.fetch=realFetch;}
