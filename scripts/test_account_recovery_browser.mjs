import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin=process.env.APPEARANCE_TEST_ORIGIN||'http://127.0.0.1:4173';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const token='a'.repeat(56),member={id:'recovered-user',role:'user',name:'Recovered',username:'member',email:'member@example.test'};
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});let account=null,confirms=0,passwords=[],outcome='',mailLimited=false;
 const requests=[];page.on('request',request=>requests.push({url:request.url(),headers:request.headers(),method:request.method()}));
 await page.route('**/api/account/*',async route=>{
  const request=route.request(),name=new URL(request.url()).pathname.split('/').at(-1);
  if(name==='providers')return route.fulfill({json:{google:false}});
  if(name==='recovery-confirm'){
   confirms++;assert.equal(request.method(),'POST');assert.equal(request.headers().origin,origin);assert.deepEqual(request.postDataJSON(),{token_hash:token});
   if(outcome)return route.fulfill({status:outcome==='recovery_account_conflict'?409:400,json:{error:outcome}});
   account=member;
  }
  if(name==='password'){passwords.push(request.postDataJSON());return route.fulfill({json:{saved:true}});}
  if(name==='logout')account=null;
  if(name==='recover')return route.fulfill(mailLimited?{status:429,json:{error:'recovery_rate_limited'}}:{json:{confirmationRequired:true}});
  return route.fulfill({json:{authenticated:!!account,account}});
 });
 const entry='/pages/account.html?recovery=confirm&next='+encodeURIComponent('/intmed/');
 await page.goto(origin+entry+'#token_hash='+token);await page.locator('#recovery-confirm').waitFor();
 assert.equal(new URL(page.url()).hash,'');assert.equal(confirms,0,'Opening the email must not consume a token');
 assert(await page.locator('#account-forms').isHidden());assert.match(await page.locator('#recovery-confirm').innerText(),/تایید/);
 await page.locator('#account-card-language').click();assert.equal(await page.locator('#recovery-confirm').innerText(),'Confirm password reset');
 assert.match(await page.locator('#recovery-confirmation p').innerText(),/did not request/);
 assert.equal(await page.evaluate(value=>document.documentElement.outerHTML.includes(value),token),false,'Credential must not enter DOM or attributes');
 assert.equal(await page.evaluate(value=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]).includes(value),token),false);
 assert(requests.every(r=>!r.url.includes(token)&&!Object.values(r.headers).some(v=>v.includes(token))),'No GET, resource URL, header or referrer contains the hash');
 await page.locator('#recovery-confirm').click();await page.locator('#password-form [name=password]').waitFor({state:'visible'});
 assert.equal(confirms,1);assert.equal(new URL(page.url()).searchParams.get('reset'),'1');assert.equal(new URL(page.url()).searchParams.get('next'),'/intmed/');assert.equal(new URL(page.url()).pathname,'/pages/account.html');
 await page.locator('#password-form [name=password]').fill('synthetic-new-password');await page.locator('#password-form button').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='success');
 assert.deepEqual(passwords,[{password:'synthetic-new-password'}]);assert.match(await page.locator('#account-status').innerText(),/Password saved/);
 assert.equal(new URL(page.url()).pathname,'/pages/account.html','Recovery completion stays at password management');
 await page.reload();await page.locator('#account-profile').waitFor({state:'visible'});assert.equal(confirms,1);assert(await page.locator('#password-form').isVisible());
 // Current admin + a conflicting recovery must neither redirect nor expose its password form.
 account={...member,id:'different-admin',role:'admin',name:'Administrator'};outcome='recovery_account_conflict';
 await page.goto(origin+'/pages/account.html?recovery=confirm&next='+encodeURIComponent('/admin/#auto-posts')+'#token_hash='+token);
 await page.locator('#recovery-confirm').waitFor();await page.locator('#account-profile').waitFor({state:'visible'});
 assert(await page.locator('#password-settings').isHidden());await page.locator('#recovery-confirm').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='error');
 assert.match(await page.locator('#account-status').innerText(),/Sign out.*new reset link/);assert(await page.locator('#recovery-confirm').isDisabled());assert.equal(account.id,'different-admin');
 await page.locator('#account-logout').click();await page.locator('[data-account-form=recover]').waitFor({state:'visible'});
 assert.equal(account,null);mailLimited=true;await page.locator('[data-account-form=recover] [name=email]').fill('member@example.test');await page.locator('[data-account-form=recover] button').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='error');
 assert.match(await page.locator('#account-status').innerText(),/email sending is temporarily limited/);
 mailLimited=false;await page.locator('[data-account-form=recover] button').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='success');assert.match(await page.locator('#account-status').innerText(),/open the link and confirm/);assert.doesNotMatch(await page.locator('#account-status').innerText(),/this browser/);
 outcome='recovery_link_expired';await page.goto(origin+entry+'#token_hash='+token);await page.locator('#recovery-confirm').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='error');assert.match(await page.locator('#account-status').innerText(),/expired or was already used/);assert(await page.locator('#recovery-confirm').isDisabled());
 await page.locator('#account-card-language').click();assert.match(await page.locator('#account-status').innerText(),/قبلا استفاده/);assert.match(await page.locator('#recovery-request-again').innerText(),/لینک بازیابی جدید/);
 await page.locator('#recovery-request-again').click();await page.locator('[data-account-form=recover]').waitFor({state:'visible'});
 const before=confirms;await page.goto(origin+entry);await page.locator('#recovery-confirm').waitFor();assert(await page.locator('#recovery-confirm').isDisabled());assert.match(await page.locator('#account-status').innerText(),/لینک جدید/);assert.equal(confirms,before);
 // A recovery call can have three consecutive provider deadlines. Exercise a
 // response beyond the old 16s client deadline with actual abort behavior.
 const delayed=await browser.newPage();await delayed.clock.install();await delayed.addInitScript(()=>{AbortSignal.timeout=ms=>{const controller=new AbortController();setTimeout(()=>controller.abort(new DOMException('Timed out','TimeoutError')),ms);return controller.signal;};});
 let release;const held=new Promise(resolve=>release=resolve);
 await delayed.route('**/api/account/*',async route=>{const name=new URL(route.request().url()).pathname.split('/').at(-1);if(name==='providers')return route.fulfill({json:{google:false}});if(name==='recovery-confirm'){await held;return route.fulfill({json:{authenticated:true,account:member}}).catch(()=>{});}return route.fulfill({json:{authenticated:false}});});
 await delayed.goto(origin+entry+'#token_hash='+token);const posted=delayed.waitForRequest('**/api/account/recovery-confirm');await delayed.locator('#recovery-confirm').click();await posted;
 try{await delayed.clock.fastForward(18000);}finally{release();}
 await delayed.locator('#password-form').waitFor({state:'visible',timeout:3500});await delayed.close();
 console.log('PASS recovery UI: explicit confirmation, private fragment removal, bilingual errors/actions, cross-browser session acceptance, account conflict, password management, no navigation/storage/token leaks and sufficient timeout.');
}finally{await browser.close();}
