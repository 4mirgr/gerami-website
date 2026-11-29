import assert from 'node:assert/strict';
import {intmedSharedText} from '../js/intmed-shared-session.mjs';

for(const key of ['sign_in_required','intmed_access_pending','account_changed','account_unavailable','invalid_path','invalid_response','invalid_script_contract','script_unavailable','session_expired','session_unverifiable','checking','heading','tagline','loading','attention','account','projects','retry','boot_failed','request_failed']){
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
    return route.fulfill(mode==='unavailable'?{status:503,json:{error:'account_unavailable'}}:mode==='unauth'?{json:{authenticated:false,canRefresh:false}}:{json:{authenticated:true,account:{id:'synthetic-owner',role:'user'}}});
   }
   if(url.pathname==='/api/intmed/session'){calls++;return route.fulfill({status:403,json:{error:'intmed_access_pending'}});}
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
  mode='unauth';await page.reload();await page.getByText('Checking your website account and educational access…').waitFor();
  assert.equal(await region.getAttribute('data-state'),'loading');assert.equal(await region.getAttribute('aria-busy'),'true');assert.equal(await region.getByRole('progressbar').count(),1);
  assert(!/[\u0600-\u06ff]/.test(await region.innerText()));const checkingCalls=calls;await toggle.click();assert.equal(calls,checkingCalls);
  await page.waitForFunction(()=>document.documentElement.lang==='fa');
  releaseSession();await page.waitForURL(/\/pages\/account.html\?next=%2Fintmed%2F/);
  assert.equal(await page.evaluate(()=>localStorage.getItem('ahg-lang')),'fa');
  console.log('PASS shared gate browser: pending/unavailable/checking, complete English labels, local language toggle/persistence without API calls, hidden private UI and unchanged anonymous account redirect.');
 }finally{await browser.close();}
}
