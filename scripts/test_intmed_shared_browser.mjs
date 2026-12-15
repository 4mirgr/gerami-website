import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {onRequest as siteMiddleware} from '../functions/_middleware.js';
const ROOT=path.resolve(import.meta.dirname,'..');
const sourceMode=process.argv[2]==='--source',source=path.resolve(process.argv[3]||'/workspace/intmed-source');
const artifact=sourceMode?null:path.resolve(process.argv[2]||path.join(ROOT,'_site'));
const patched=sourceMode?JSON.parse(execFileSync('python3',['-c','import sys,json,base64;sys.path.insert(0,"scripts");from intmed_shared_account_adapter import expected_adapted_files;print(json.dumps({k:base64.b64encode(v).decode() for k,v in expected_adapted_files(sys.argv[1]).items()}))',source],{cwd:ROOT,encoding:'utf8'})):{};
// Exercise the real compiled document shape with the production middleware.
const compiledEntry=sourceMode?Buffer.from(patched['index.html'],'base64'):await fs.readFile(path.join(artifact,'intmed','index.html'));
const documentResponse=await siteMiddleware({
 request:new Request('https://drgerami-md.ir/intmed/?connection=document'),
 env:{},
 next:()=>new Response(compiledEntry,{headers:{'Content-Type':'text/html; charset=utf-8'}})
});
assert.equal(documentResponse.status,200);
assert.match(documentResponse.headers.get('Cache-Control'),/private, no-store/);
const documentHtml=await documentResponse.text();
assert.match(documentHtml,/<script type="application\/json" id="intmed-document-entry">\{"authenticated":false\}<\/script><script type="application\/json" id="intmed-shared-scripts">/);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};
const server=http.createServer(async(req,res)=>{
 try{
  let pathname=new URL(req.url,'http://localhost').pathname;
  if(sourceMode&&pathname.startsWith('/pages/account')){res.writeHead(200,{'content-type':'text/html'});res.end('<h1>Shared account fixture</h1>');return;}
  if(pathname.endsWith('/'))pathname+='index.html';
  let bytes,filename;
  if(sourceMode&&pathname.startsWith('/intmed/')){const relative=pathname.slice('/intmed/'.length);bytes=patched[relative]?Buffer.from(patched[relative],'base64'):null;filename=path.join(source,'docs',relative);}
  else filename=path.join(sourceMode?ROOT:artifact,pathname);
  bytes??=await fs.readFile(filename);res.writeHead(200,{'content-type':types[path.extname(filename)]||'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404);res.end('missing');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
const ID='00000000-0000-4000-8000-000000000001';let signedIn=true,approved=true,logoutFails=false,holdStartup=true,resumeStartup;
const account={id:ID,email:'student@example.test',name:'Student',username:'student',role:'user',sessionStartedAt:'2026-11-28T00:00:00Z'};
const profile={id:ID,username:'student',email:account.email,full_name:'Student',role:'user',approved:true,rejected:false};
let finishRead,readMode='slow';
const slowRead=new Promise(resolve=>finishRead=resolve);
const study=[{user_id:ID,state:{itemState:{},loginLog:[]}}];
const calls=[];const context=await browser.newContext({viewport:{width:1280,height:900}});
await context.addInitScript(()=>{localStorage.setItem('bp_theme','dark');sessionStorage.setItem('intmed_supabase_session',JSON.stringify({access_token:'forged-old-token',user:{id:'forged-owner'}}));localStorage.setItem('intmed_supabase_session','forged-old-token');});
await context.route('**/api/account/**',async route=>{
 const url=new URL(route.request().url()),action=url.pathname.split('/').pop();
 const intmedEntry=action==='session'&&url.searchParams.get('app')==='intmed';
 if(intmedEntry&&holdStartup)await new Promise(resolve=>resumeStartup=resolve);
 if(intmedEntry&&signedIn&&!approved){await route.fulfill({status:403,json:{error:'intmed_access_pending'}});return;}
 if(action==='logout'){if(logoutFails){await route.fulfill({status:503,json:{error:'account_unavailable'}});return;}signedIn=false;}
 await route.fulfill({json:action==='providers'?{google:false,email:true}:signedIn?{authenticated:true,account,...(intmedEntry?{profile}:{})}:{authenticated:false,account:null,canRefresh:false}});
});
await context.route('**/api/intmed/**',async route=>{
 const request=route.request(),url=new URL(request.url()),name=url.pathname.slice('/api/intmed/'.length);calls.push({path:name,method:request.method(),headers:request.headers(),body:request.postData()});
 if(!signedIn){await route.fulfill({status:401,json:{error:'sign_in_required'}});return;}
 if(!approved){await route.fulfill({status:403,json:{error:'intmed_access_pending'}});return;}
 let json=[];
 assert.notEqual(name,'session','IntMed startup must use the single account/access endpoint');
 if(name==='startup'){
  if(readMode==='slow')await slowRead;
  if(readMode==='cut')return route.fulfill({status:200,contentType:'application/json',body:'[['});
  if(readMode==='denied')return route.fulfill({status:403,json:{error:'intmed_access_pending'}});
  json=[[profile],study,[]];
 }
 else if(name==='rest/v1/study_state')json=study;
 else if(name==='rest/v1/profiles')json=request.headers().accept==='application/vnd.pgrst.object+json'?profile:[profile];
 else if(name==='rest/v1/rpc/merge_intmed_study_delta')json={applied:true,duplicate:false,updated_at:'2026-12-08T07:00:00Z'};
 else if(name==='auth/v1/user')json={id:ID,email:'changed@example.test'};
 else if(name.startsWith('functions/v1/'))json={ok:true};
 await route.fulfill({headers:{'X-Gerami-Subject':ID,'Cache-Control':'private, no-store'},json});
});
const page=await context.newPage();const credentialRequests=[];page.on('request',req=>{if(req.headers().authorization)credentialRequests.push(req.url());});const pageErrors=[];page.on('pageerror',err=>pageErrors.push(err.message));
try{
 await page.goto(origin+'/intmed/');
 const waiting=page.locator('#intmed-shared-status');await waiting.getByRole('progressbar').waitFor();
 assert.equal(await waiting.getAttribute('data-state'),'loading');
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark','Saved IntMed theme applies before the native app loads');
 assert.equal(await waiting.locator('img').evaluate(img=>img.complete&&img.naturalWidth>0),true,'The actual site logo loads');
 for(const width of [320,390,900,1440]){
  await page.setViewportSize({width,height:900});
  const view=await waiting.locator('.shared-entry-card').evaluate(card=>{const rect=card.getBoundingClientRect(),css=getComputedStyle(card),emblem=card.querySelector('.shared-entry-emblem');return{left:rect.left,right:rect.right,width:rect.width,height:rect.height,font:css.fontFamily,animation:getComputedStyle(emblem,'::after').animationName,overflow:document.documentElement.scrollWidth>innerWidth};});
  assert(view.left>=0&&view.right<=width&&view.width<=440&&view.height<=900,JSON.stringify(view));assert(!view.overflow);assert.match(view.font,/Vazirmatn/);assert.equal(view.animation,'shared-entry-orbit');
  for(const link of await waiting.locator('nav a').all())assert((await link.boundingBox()).height>=44);
  if(process.env.INTMED_GATE_SCREENSHOT_DIR){await fs.mkdir(process.env.INTMED_GATE_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.INTMED_GATE_SCREENSHOT_DIR,'waiting-'+width+'.png')});}
 }
 await waiting.locator('[data-shared-language]').click();await page.setViewportSize({width:320,height:900});
 assert(!/[\u0600-\u06ff]/.test(await waiting.innerText()));assert.equal(await waiting.getAttribute('dir'),'ltr');assert.equal(await waiting.locator('.shared-entry-card').evaluate(el=>getComputedStyle(el).direction),'ltr');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 if(process.env.INTMED_GATE_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.INTMED_GATE_SCREENSHOT_DIR,'waiting-en-320.png')});
 await waiting.locator('[data-shared-language]').click();
 await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await waiting.locator('.shared-entry-emblem').evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.setViewportSize({width:1280,height:900});
 const firstRead=page.waitForRequest(req=>req.url().endsWith('/api/intmed/startup'));
 holdStartup=false;resumeStartup();await firstRead;
 await waiting.getByText('در حال دریافت پروفایل و سوابق مطالعه…').waitFor();
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 assert.equal(await page.locator('#appRoot').isVisible(),false);
 assert(!calls.some(c=>c.method!=='GET'));
 readMode='ok';finishRead();await page.locator('#appRoot').waitFor({state:'visible',timeout:25000});
 assert.equal(calls.filter(c=>c.path==='startup').length,1);
 assert(!calls.some(c=>c.path==='rest/v1/profiles'||c.path==='rest/v1/study_state'));
 assert.equal(await page.locator('#profileInput-fullName').inputValue(),'Student');
 assert(!/نشست پایان یافته/.test(await page.locator('#connStatus').innerText()));
 const state=await page.evaluate(()=>({id:window.IntMedBackend.session().user.id,token:window.IntMedBackend.session().access_token,legacy:sessionStorage.getItem('intmed_supabase_session'),saved:localStorage.getItem('intmed_supabase_session')}));
 assert.deepEqual(state,{id:ID,token:undefined,legacy:null,saved:null});
 await page.evaluate(async()=>{const state=await window.IntMedBackend.loadLegacyState();state.users[window.IntMedBackend.session().user.id].itemState['classroom-note:synthetic:lesson']={text:'Private note',updatedAt:'2026-12-08T07:00:00Z'};await window.IntMedBackend.saveLegacyState(state);});
 const delta=calls.find(c=>c.path==='rest/v1/rpc/merge_intmed_study_delta'&&JSON.parse(c.body).p_changes.some(x=>x.key==='classroom-note:synthetic:lesson'));
 assert.ok(delta,'Hosted study saves use the reviewed atomic delta RPC');assert.equal(delta.method,'POST');assert.equal(delta.headers['x-gerami-expected-subject'],ID);assert.equal(delta.headers.authorization,undefined);assert(Buffer.byteLength(delta.body)<2048,'Small notes do not resend lesson payloads');assert.equal(Object.hasOwn(JSON.parse(delta.body),'user_id'),false,'The database determines the authenticated owner');

 await page.evaluate(()=>window.INTMED_SHARED_AUTH.request('/rest/v1/study_state?user_id=eq.00000000-0000-4000-8000-000000000001&updated_at=eq.2026-01-01T12%3A30%3A00Z',{method:'PATCH',body:'{}'}));
 const write=calls.find(c=>c.path==='rest/v1/study_state'&&c.method==='PATCH');assert.equal(write.headers['x-gerami-expected-subject'],ID);assert.equal(write.headers.authorization,undefined);
 readMode='denied';calls.length=0;await page.reload();
 await waiting.getByText('حساب سایت معتبر است؛ دسترسی آموزشی IntMed هنوز تایید نشده یا معلق است.').waitFor();
 assert.equal(await page.locator('#appRoot').isVisible(),false);
 assert(!calls.some(c=>c.path.startsWith('rest/')));
 readMode='cut';calls.length=0;await page.reload();await page.locator('#appRoot').waitFor({state:'visible'});
 assert.equal(calls.filter(c=>c.path==='rest/v1/study_state').length,1);
 assert.equal(await page.locator('#profileInput-fullName').inputValue(),'Student');
 readMode='ok';logoutFails=true;
 assert.equal(await page.evaluate(()=>window.IntMedBackend.signOut().then(()=>false,()=>true)),true);
 assert.equal(await page.evaluate(()=>window.IntMedBackend.session().user.id),ID);
 approved=false;await page.reload();await page.getByText('حساب سایت معتبر است؛ دسترسی آموزشی IntMed هنوز تایید نشده یا معلق است.').waitFor();assert.equal(await page.locator('#appRoot').isVisible(),false);
 assert.equal(await waiting.getAttribute('data-state'),'attention');assert.equal(await waiting.getByRole('progressbar').count(),0);assert.equal(await waiting.locator('.shared-entry-emblem').evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
 approved=true;await page.goto(origin+'/intmed/');await page.locator('#appRoot').waitFor({state:'visible'});
 await page.evaluate(()=>{sessionStorage.setItem('intmed_session_started',String(Date.now()-13*60*60*1000));window.INTMED_SHARED_AUTH.enforceSessionAge();});
 await page.getByText('زمان نشست آموزشی تمام شده است. برای ادامه دوباره وارد حساب مشترک شوید.').waitFor();
 await page.reload();await page.waitForURL(/\/pages\/account(?:\.html)?\?next=%2Fintmed%2F.*reauth=1/);
 signedIn=false;approved=true;logoutFails=false;await page.goto(origin+'/intmed/');await page.waitForURL(/\/pages\/account(?:\.html)?\?next=%2Fintmed%2F/);
 assert.deepEqual(pageErrors,[]);assert.deepEqual(credentialRequests,[]);console.log('IntMed shared browser checks passed: startup actor, memory-only identity, data transport, failed logout, native timeout reauthentication, pending approval, anonymous return.');
}finally{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
