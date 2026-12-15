import assert from 'node:assert/strict';
import {intmedSharedText} from '../js/intmed-shared-session.mjs';

for(const key of ['sign_in_required','intmed_access_pending','account_changed','account_unavailable','network_timeout','network_busy','network_challenge','checking_access','loading_app','starting_app','invalid_path','invalid_response','invalid_script_contract','script_unavailable','session_expired','session_unverifiable','checking','heading','tagline','loading','attention','account','projects','retry','boot_failed','request_failed']){
 assert(/[\u0600-\u06ff]/.test(intmedSharedText(key,'fa')));
 assert(!/[\u0600-\u06ff]/.test(intmedSharedText(key,'en')),key+' must have fully English copy');
}
assert.equal(intmedSharedText('untrusted private provider response','en'),intmedSharedText('request_failed','en'));
console.log('PASS IntMed shared gate language: all auth/session/error labels translated, unknown provider messages never echoed.');

if(process.argv.includes('--browser')){
 const {chromium}=await import('playwright'),{readFile}=await import('node:fs/promises');
 const modules={};for(const name of ['intmed-shared-session','account-client'])modules['/js/'+name+'.mjs']=await readFile(new URL('../js/'+name+'.mjs',import.meta.url),'utf8');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage();let mode='pending',calls=0,releaseSession;
  await page.addInitScript(()=>localStorage.setItem('ahg-lang',localStorage.getItem('ahg-lang')||'en'));
  await page.route('https://intmed-gate.test/**',async route=>{
   const url=new URL(route.request().url());
   if(modules[url.pathname])return route.fulfill({contentType:'text/javascript',body:modules[url.pathname]});
   if(url.pathname==='/pages/account.html')return route.fulfill({contentType:'text/html',body:'<h1>Shared account fixture</h1>'});
   if(url.pathname==='/api/account/session'){
    calls++;if(mode==='unauth')await new Promise(resolve=>releaseSession=resolve);
    assert.equal(url.searchParams.get('app'),'intmed');
    return route.fulfill(mode==='unavailable'?{status:504,contentType:'text/html',body:'<h1>Gateway timeout</h1>'}:mode==='unauth'?{json:{authenticated:false,canRefresh:false}}:{status:403,json:{error:'intmed_access_pending'}});
   }
   assert.notEqual(url.pathname,'/api/intmed/session','Entry must not make a second access request');
   return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="fa" dir="rtl"><div id="appRoot">private</div><div id="loginGate">native</div><script type="module" src="/js/intmed-shared-session.mjs"></script>'});
  });
  await page.goto('https://intmed-gate.test/intmed/');
  const region=page.locator('#intmed-shared-status'),toggle=page.locator('[data-shared-language]');
  await page.getByText(/awaiting approval or is suspended/).waitFor();
  assert(!/[\u0600-\u06ff]/.test(await region.innerText()));assert.equal(await page.locator('#appRoot').isVisible(),false);
  assert.equal(await region.getAttribute('data-state'),'attention');assert.equal(await region.getAttribute('aria-busy'),'false');assert.equal(await region.getByRole('progressbar').count(),0);
  const before=calls;await toggle.click();await page.getByText('حساب سایت معتبر است؛ دسترسی آموزشی IntMed هنوز تایید نشده یا معلق است.').waitFor();assert.equal(calls,before,'Language changes must not repeat Auth requests');
  assert.equal(await page.evaluate(()=>localStorage.getItem('ahg-lang')),'fa');
  await toggle.click();assert.equal(await page.evaluate(()=>document.documentElement.dir),'ltr');assert.equal(await region.getAttribute('dir'),'ltr');
  mode='unavailable';await page.reload();await page.getByText('The account service could not be reached. Please try again.').waitFor();
  assert(!/[\u0600-\u06ff]/.test(await region.innerText()));assert.equal(await page.getByRole('button',{name:'Try again'}).count(),1);
  const unavailableCalls=calls;await toggle.click();await toggle.click();assert.equal(calls,unavailableCalls);
  mode='unauth';await page.reload();await page.getByText('Checking educational access…').waitFor();
  assert.equal(await region.getAttribute('data-state'),'loading');assert.equal(await region.getAttribute('aria-busy'),'true');assert.equal(await region.getByRole('progressbar').count(),1);
  assert(!/[\u0600-\u06ff]/.test(await region.innerText()));const checkingCalls=calls;await toggle.click();assert.equal(calls,checkingCalls);
  await page.waitForFunction(()=>document.documentElement.lang==='fa');
  releaseSession();await page.waitForURL(/\/pages\/account.html\?next=%2Fintmed%2F/);
  assert.equal(await page.evaluate(()=>localStorage.getItem('ahg-lang')),'fa');
  // A real legacy installation starts on the owned domain without carrying
  // credentials or querying the old origin's account boundary.
  const legacy=await browser.newPage();let legacyAPICalls=0;
  await legacy.route('https://gerami-website.pages.dev/**',async route=>{const url=new URL(route.request().url());if(modules[url.pathname])return route.fulfill({contentType:'text/javascript',body:modules[url.pathname]});if(url.pathname.startsWith('/api/'))legacyAPICalls++;return route.fulfill({contentType:'text/html',body:'<!doctype html><script type="module" src="/js/intmed-shared-session.mjs"></script>'});});
  await legacy.route('https://drgerami-md.ir/**',route=>route.fulfill({contentType:'text/html',body:'<h1>Canonical entry fixture</h1>'}));
  await legacy.goto('https://gerami-website.pages.dev/intmed/?token=do-not-transfer#access_token=do-not-transfer');await legacy.waitForURL('https://drgerami-md.ir/intmed/#');assert.equal(legacyAPICalls,0);assert(!legacy.url().includes('do-not-transfer'));await legacy.close();
  // A stalled script used to leave "checking account" forever. Preloads may
  // download in parallel, but execution remains in the reviewed strict order.
  const stalled=await browser.newPage();await stalled.clock.install();await stalled.addInitScript(()=>{AbortSignal.timeout=undefined;localStorage.setItem('ahg-lang','en');});
  const paths=/const SCRIPT_NAMES=(\[[^;]+\]);/.exec(modules['/js/intmed-shared-session.mjs'])[1].replaceAll("'",'"');let releaseConfig,holdConfig=true;const configHeld=new Promise(resolve=>releaseConfig=resolve),assetRequests=[];const fixtureAccount={id:'synthetic-owner',role:'user'};
 const startup=route=>route.fulfill({headers:{'X-Gerami-Subject':fixtureAccount.id},json:[[{id:fixtureAccount.id,approved:true,rejected:false}],[{user_id:fixtureAccount.id,state:{}}],[]]});
 const consume='delete window.INTMED_SHARED_AUTH.initialRows;window.INTMED_SHARED_AUTH.initialState=Promise.resolve(true);';
 let entryCalls=0,releaseEntry;const firstEntryHeld=new Promise(resolve=>releaseEntry=resolve);
  await stalled.route('https://asset-stall.test/**',async route=>{const url=new URL(route.request().url());if(modules[url.pathname])return route.fulfill({contentType:'text/javascript',body:modules[url.pathname]});if(url.pathname==='/api/account/session'){assert.equal(url.searchParams.get('app'),'intmed');entryCalls++;if(entryCalls===1)await firstEntryHeld;return route.fulfill({json:{authenticated:true,account:fixtureAccount,profile:{id:fixtureAccount.id,approved:true,rejected:false}}}).catch(()=>{});}if(url.pathname==='/api/intmed/startup')return startup(route);assert.notEqual(url.pathname,'/api/intmed/session');if(url.pathname.startsWith('/intmed/')&&url.pathname!=='/intmed/'){assetRequests.push(url.pathname);if(url.pathname==='/intmed/config.js'&&holdConfig)await configHeld;const body=url.pathname==='/intmed/js/intmed-app.js'?consume:url.pathname==='/intmed/config.js'?'window.IntMedBackend={resumeSignIn:async()=>({session:{user:{id:"synthetic-owner"}}})};':'window.__executed=(window.__executed||[]).concat('+JSON.stringify(url.pathname)+');';return route.fulfill({contentType:'text/javascript',body}).catch(()=>{});}return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><div id="appRoot" style="display:none">private</div><div id="loginGate">native</div><script type="application/json" id="intmed-shared-scripts">'+paths+'</script><script type="module" src="/js/intmed-shared-session.mjs"></script>'});});
  const firstAccessRequest=stalled.waitForRequest(request=>new URL(request.url()).search==='?app=intmed');
  await stalled.goto('https://asset-stall.test/intmed/',{waitUntil:'domcontentloaded'});
  await firstAccessRequest;await stalled.getByText('Checking educational access…').waitFor();
  await stalled.clock.fastForward(16001);await stalled.getByText('Loading your learning panel…').waitFor();assert.equal(entryCalls,2);releaseEntry();await stalled.waitForFunction(()=>document.querySelectorAll('link[rel=preload][as=script]').length===15);
  assert.equal(await stalled.evaluate(()=>window.__executed?.length||0),0,'Prefetched code does not execute out of order while the first script is stalled');
  await stalled.clock.fastForward(20001);await stalled.getByText('The application files did not finish loading. Please try again.').waitFor();assert.equal(await stalled.locator('#appRoot').isVisible(),false);assert.equal(await stalled.getByRole('progressbar').count(),0);assert.equal(await stalled.getByRole('button',{name:'Try again'}).count(),1);assert(assetRequests.length>=15,'The verified public assets begin downloading in parallel');
  holdConfig=false;releaseConfig();await stalled.getByRole('button',{name:'Try again'}).click();await stalled.waitForFunction(()=>window.INTMED_SHARED_AUTH?.session?.user?.id==='synthetic-owner'&&!document.getElementById('intmed-shared-status'));await stalled.locator('#appRoot').waitFor({state:'visible'});assert.equal(await stalled.locator('#intmed-shared-status').count(),0);await stalled.close();
  // The fallback must load over normal page navigation even if session fetches
  // never reach the application. The embedded identity represents server approval.
  const documentLane=await browser.newPage();let blockedSessionRequests=0,documentLaneCalls=0,unblockOriginal;
  await documentLane.clock.install();
  const blockedOriginal=new Promise(resolve=>unblockOriginal=resolve);
  await documentLane.route('https://document-lane.test/**',async route=>{
   const url=new URL(route.request().url());
   if(modules[url.pathname])return route.fulfill({contentType:'text/javascript',body:modules[url.pathname]});
   if(url.pathname==='/api/account/session'){
    blockedSessionRequests++;
    await blockedOriginal;
    return route.abort().catch(()=>{});
   }
   if(url.pathname==='/intmed/'){
    const alternate=url.searchParams.get('connection')==='document';
    if(alternate)documentLaneCalls++;
    const verification=alternate?'<script type="application/json" id="intmed-document-entry">'+JSON.stringify({authenticated:true,account:fixtureAccount,profile:{id:fixtureAccount.id,approved:true,rejected:false}})+'</script>':'';
    return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><div id="appRoot" style="display:none">private</div><div id="loginGate">native</div>'+verification+'<script type="application/json" id="intmed-shared-scripts">'+paths+'</script><script type="module" src="/js/intmed-shared-session.mjs"></script>'});
   }
   if(url.pathname==='/api/intmed/startup')return startup(route);
   const script=url.pathname==='/intmed/js/intmed-app.js'?consume:url.pathname==='/intmed/config.js'?'window.IntMedBackend={resumeSignIn:async()=>({session:{user:{id:"synthetic-owner"}}})};':'';
   return route.fulfill({contentType:'text/javascript',body:script});
  });
  const blockedAccess=documentLane.waitForRequest(request=>new URL(request.url()).search==='?app=intmed');
  await documentLane.goto('https://document-lane.test/intmed/');
  await blockedAccess;
  await documentLane.getByRole('link',{name:'Open alternate sign-in route'}).click();
  await documentLane.locator('#appRoot').waitFor({state:'visible'});
  assert.equal(documentLaneCalls,1);assert.equal(blockedSessionRequests,1);
  assert.equal(await documentLane.locator('#intmed-document-entry').count(),0);
  // A fresh launch with no click recovers after the two bounded GETs.
  const firstBlocked=documentLane.waitForRequest(request=>new URL(request.url()).search==='?app=intmed');
  await documentLane.goto('https://document-lane.test/intmed/');
  await firstBlocked;
  const secondBlocked=documentLane.waitForRequest(request=>new URL(request.url()).search==='?app=intmed');
  await documentLane.clock.fastForward(5001);await secondBlocked;
  await documentLane.clock.fastForward(5001);
  await documentLane.waitForURL('https://document-lane.test/intmed/?connection=document');
  await documentLane.locator('#appRoot').waitFor({state:'visible'});
  assert.equal(documentLaneCalls,2);assert.equal(blockedSessionRequests,3);
  unblockOriginal();
  await documentLane.close();
  console.log('PASS shared gate browser: pending/unavailable/checking, complete English labels, local language toggle/persistence without API calls, hidden private UI and unchanged anonymous account redirect.');
 }finally{await browser.close();}
}
