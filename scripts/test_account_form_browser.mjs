import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin=process.env.APPEARANCE_TEST_ORIGIN||'http://127.0.0.1:4173';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 const page=await browser.newPage(),submissions=[],errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await page.route('**/api/account/*',route=>{
  const name=new URL(route.request().url()).pathname.split('/').at(-1);
  if(name==='providers')return route.fulfill({json:{google:false,email:true,signup:true}});
  if(name==='signup'){submissions.push(route.request().postDataJSON());return route.fulfill({json:{confirmationRequired:true}});}
  return route.fulfill({json:{authenticated:false}});
 });
 for(const next of ['', '/intmed/', '/echo/']){
  await page.goto(origin+'/pages/account.html'+(next?'?next='+encodeURIComponent(next):''));await page.locator('[data-account-mode=signup]').click();
  assert(await page.locator('#intmed-signup-enrollment').isVisible());assert(await page.locator('.site-header').isHidden());assert(await page.locator('.site-footer').isHidden());assert(await page.locator('#account-card-language').isVisible());assert(await page.locator('#account-card-theme').isVisible());assert.equal(await page.locator('#intmed-signup-degree option').count(),13);
  assert(await page.locator('[name=passwordConfirm]').isVisible());assert(await page.locator('[name=province]').isVisible());assert(await page.locator('[name=idNumber]').isVisible());assert(await page.locator('[name=phone]').isVisible());
  for(const lang of ['fa','en'])for(const theme of ['light','dark'])for(const width of [320,390,900,1440]){
   await page.setViewportSize({width,height:900});await page.evaluate(({lang,theme})=>{document.documentElement.lang=lang;document.documentElement.dir=lang==='fa'?'rtl':'ltr';document.documentElement.dataset.theme=theme;},{lang,theme});
   const layout=await page.evaluate(()=>{
    const card=document.querySelector('.account-card'),style=getComputedStyle(card),rect=card.getBoundingClientRect();
    return {background:style.backgroundColor,backdrop:style.backdropFilter,webkit:style.webkitBackdropFilter,glass:card.classList.contains('glass-surface'),overflow:document.documentElement.scrollWidth>innerWidth,cardInside:rect.left>=0&&rect.right<=innerWidth,controls:[...document.querySelectorAll('[data-account-form=signup] input,[data-account-form=signup] select')].map(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth;}),geometry:Object.fromEntries(['name','email','username','password','passwordConfirm','degree','specialty','province','idNumber','phone'].map(name=>{const r=document.querySelector('[data-account-form=signup] [name='+name+']').getBoundingClientRect();return [name,{x:r.x,y:r.y,width:r.width,height:r.height}];})),cardWidth:rect.width,formWidth:document.querySelector('[data-account-form=signup]').getBoundingClientRect().width,fieldsetWidth:document.querySelector('#intmed-signup-enrollment').getBoundingClientRect().width};
   });
   const geometry=layout.geometry;
   assert(Math.abs(layout.formWidth-layout.fieldsetWidth)<2,'Education group fills the form width');
   if(width>=900){
    assert(layout.cardWidth>=Math.min(width-40,1000),'Signup fills available desktop width');
    for(const [left,right] of [['email','username'],['password','passwordConfirm'],['degree','specialty'],['province','idNumber']]){
     assert(Math.abs(geometry[left].width-geometry[right].width)<2,'Paired fields have equal width');assert(Math.abs(geometry[left].y-geometry[right].y)<2,'Paired inputs align on one row');assert(Math.abs(geometry[left].x-geometry[right].x)>geometry[left].width,'Paired fields occupy adjacent columns');
    }
    assert(Math.abs(geometry.name.width-layout.formWidth)<2);assert(geometry.phone.width>geometry.degree.width*1.9,'Final optional field fills its row');
   }else{
    assert(geometry.email.y<geometry.username.y&&geometry.password.y<geometry.passwordConfirm.y,'Phone fields use one ordered column');
   }
   assert.equal(layout.glass,false);assert.equal(layout.backdrop,'none');assert(['none',undefined].includes(layout.webkit));assert.match(layout.background,/^rgb\(/,'Account card must be fully opaque');assert.equal(layout.overflow,false,JSON.stringify({next,lang,theme,width}));assert.equal(layout.cardInside,true);assert(layout.controls.every(Boolean));
  }
 }
 await page.locator('[data-account-mode=login]').click();assert((await page.locator('.account-card').boundingBox()).width<=520,'Login remains compact after leaving wide signup');
 await page.goto(origin+'/pages/account.html');
 assert((await page.locator('#ventilator-identity img').getAttribute('src')).includes('logo-night.webp'));
 assert.equal(await page.locator('.account-modes button:visible svg').count(),2);
 assert.equal(await page.locator('.site-header,.site-footer,#google-settings,#google-signin').count(),0);
 await page.locator('[data-account-mode=recover]').click();await page.locator('[data-account-form=recover] [name=email]').waitFor();
 await page.locator('[data-account-mode=login]').click();assert.equal(await page.locator('[data-account-form=login] [name=identity]').evaluate(el=>el===document.activeElement),true);
 const beforeTheme=await page.locator('html').getAttribute('data-theme');await page.locator('#account-card-theme').click();assert.notEqual(await page.locator('html').getAttribute('data-theme'),beforeTheme);const beforeLang=await page.locator('html').getAttribute('lang');await page.locator('#account-card-language').click();assert.notEqual(await page.locator('html').getAttribute('lang'),beforeLang);await page.locator('[data-account-mode=signup]').click();
 const form=page.locator('[data-account-form=signup]');await form.locator('[name=name]').fill('Synthetic learner');await form.locator('[name=email]').fill('synthetic@example.test');await form.locator('[name=username]').fill('synthetic');await form.locator('[name=password]').fill('synthetic-password');
 await form.locator('[name=passwordConfirm]').fill('different-password');assert.equal(await form.locator('[name=passwordConfirm]').evaluate(el=>el.checkValidity()),false);await form.locator('button[type=submit]').click();assert.equal(submissions.length,0);
 await form.locator('[name=passwordConfirm]').fill('synthetic-password');await form.locator('[name=degree]').selectOption('سایر');assert.equal(await form.locator('[name=specialty]').evaluate(el=>el.required),true);await form.locator('[name=specialty]').fill('Public health');
 await form.locator('[name=province]').fill('Tehran');await form.locator('[name=idNumber]').fill('۱۲۳۴');await form.locator('[name=phone]').fill('۰۹۱۲۳۴۵۶۷۸۹');assert.equal(await form.locator('[name=idNumber]').inputValue(),'1234');assert.equal(await form.locator('[name=phone]').inputValue(),'09123456789');
 await form.locator('button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#account-status').dataset.kind==='success');assert.equal(submissions.length,1);assert.equal(submissions[0].degree,'سایر');assert.equal(submissions[0].province,'Tehran');assert.equal(submissions[0].phone,'09123456789');assert.equal(submissions[0].next,undefined,'Generic signup retains its destination semantics');
 assert.equal(await form.locator('[name=password]').inputValue(),'');assert.equal(await form.locator('[name=passwordConfirm]').inputValue(),'');assert.deepEqual(errors,[]);
 const alternate='/intmed/?connection=document';
 let nativeSubmission;
 await page.route('**/pages/account.html?next=*',route=>{
  const request=route.request();
  if(request.method()!=='POST')return route.continue();
  nativeSubmission={destination:new URL(request.url()).searchParams.get('next'),body:new URLSearchParams(request.postData())};
  return route.fulfill({status:303,headers:{Location:alternate}});
 });
 await page.route('**/intmed/?connection=document',route=>route.fulfill({contentType:'text/html',body:'<h1>Alternate IntMed entry</h1>'}));
 await page.goto(origin+'/pages/account.html?next='+encodeURIComponent(alternate));
 await page.locator('#account-return').waitFor({state:'visible'});
 const login=page.locator('[data-account-form=login]');
 await login.locator('[name=identity]').fill('synthetic');
 await login.locator('[name=password]').fill('synthetic-password');
 await login.locator('button[type=submit]').click();
 await page.waitForURL(origin+alternate);
 assert.equal(nativeSubmission.destination,alternate);
 assert.equal(nativeSubmission.body.get('identity'),'synthetic');
 assert.equal(nativeSubmission.body.get('password'),'synthetic-password');
 console.log('PASS solid account forms: opaque day/night cards without blur, rich FA/EN signup for generic/IntMed/Echo, aligned side-by-side900/1440px fields and complete320/390px controls, password confirmation and optional normalized profile details.');
}finally{await browser.close();}
