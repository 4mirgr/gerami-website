import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin=process.env.APPEARANCE_TEST_ORIGIN||'http://127.0.0.1:4173';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:360,height:800}});
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 let sends=0,verifications=0;
 await page.clock.install();
 await page.route('**/api/account/*',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/signup-confirm')){
   verifications++;
   assert.equal(route.request().postDataJSON().token,'01234567');
   return route.fulfill({json:{authenticated:true,setPassword:true,account:{id:'student',role:'user',email:'student@example.test'}}});
  }
  if(path.endsWith('/resend')){sends++;return route.fulfill({status:429,json:{error:'signup_rate_limited'}});}
  return route.fulfill({json:{authenticated:false}});
 });
 await page.goto(origin+'/pages/account.html?mode=signup-confirm&next=/intmed/');
 const form=page.locator('[data-account-form=signup-confirm]');
 await form.locator('[name=email]').fill('student@example.test');
 await form.locator('#signup-resend').click();
 await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='error');
 assert(await page.locator('#signup-resend').isDisabled());
 await page.clock.fastForward(61000);assert(await page.locator('#signup-resend').isEnabled());assert.equal(sends,1);
 await form.locator('[name=token]').fill('۰۱۲۳۴۵۶۷');await form.locator('button[type=submit]').click();
 await page.locator('#password-form input').waitFor({state:'visible'});assert.equal(verifications,1);
 await page.route('**/mock-admin',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="fa" dir="rtl"><body></body></html>'}));
 await page.goto(origin+'/mock-admin');
 await page.evaluate(async()=>{
  document.body.innerHTML='<div id="adminUserSearch"></div><div id="adminUsersPanel"></div>';
  const {mountIntmedInvite}=await import('/js/intmed-enrollment.mjs');
  mountIntmedInvite({request:async(path,options)=>{window.sent={path,data:JSON.parse(options.body)};return {invited:true};}});
 });
 await page.addStyleTag({url:'/css/intmed-shared-session.css'});
 const box=page.locator('#intmed-invite');await box.locator('summary').click();
 await box.locator('[name=degree]').selectOption('سایر');
 assert(await box.locator('[name=specialty]').evaluate(e=>e.required));
 await page.evaluate(()=>document.documentElement.lang='en');
 await box.getByText('Invite and grant access').waitFor();
 await box.locator('[name=email]').fill('student@example.test');
 await box.locator('[name=username]').fill('student');
 await box.locator('[name=fullName]').fill('Test Student');
 await box.locator('[name=specialty]').fill('Medicine');
 await box.locator('[type=submit]').click();
 await box.getByText(/Invitation sent/).waitFor();
 const sent=await page.evaluate(()=>window.sent);assert.equal(sent.path,'/functions/v1/intmed-invite');assert.equal(sent.data.degree,'سایر');
 assert(!('password' in sent.data));assert.deepEqual(errors,[]);
 console.log('PASS mobile resend cooldown, Persian codes, invitation password setup and admin form.');
}finally{await browser.close();}
