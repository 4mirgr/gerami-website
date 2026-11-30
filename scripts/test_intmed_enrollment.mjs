import assert from 'node:assert/strict';
import {intmedEnrollment} from '../server/intmed-enrollment.mjs';
import {handleAccountRequest} from '../functions/api/account/[[path]].js';

const degrees=['دانشجوی پزشکی','اینترن','پزشکی عمومی','رزیدنت سال ۱','رزیدنت سال ۲','رزیدنت سال ۳','رزیدنت سال ۴','پرستار','متخصص','فلوشیپ','فوق تخصص','سایر'];
for(const degree of degrees)assert.deepEqual(intmedEnrollment({degree,specialty:degree==='سایر'?'بهداشت حرفه‌ای':''}),{degree,specialty:degree==='سایر'?'بهداشت حرفه‌ای':''});
for(let year=1;year<=4;year++){
 assert.equal(intmedEnrollment({degree:'رزیدنت سال '+year}).degree,degrees[year+2]);
 assert.equal(intmedEnrollment({degree:'رزیدنت سال '+'١٢٣٤'[year-1]}).degree,degrees[year+2]);
}
for(const value of [undefined,'','رزیدنت','رزیدنت سال ۵','Resident year 4','admin',{},'a'.repeat(100)])assert.throws(()=>intmedEnrollment({degree:value}),/invalid_intmed_degree/);
for(const specialty of [undefined,'',' ','سایر','Other','12345','x','a'.repeat(121),'<script>foo</script>','به\u0000داشت','به\u202eداشت',{}])assert.throws(()=>intmedEnrollment({degree:'سایر',specialty}),/invalid_intmed_specialty/);
assert.deepEqual(intmedEnrollment({degree:'پرستار',specialty:'  پرستاری  ',role:'admin',approved:true}),{degree:'پرستار',specialty:'پرستاری'});

const realFetch=globalThis.fetch,origin='https://drgerami-md.ir',base={email:'learning@example.test',username:'learner',name:'Learner',password:'synthetic-password'};
let sent=[];
globalThis.fetch=async(url,options={})=>{
 assert.equal(new URL(url).pathname,'/auth/v1/signup');
 sent.push(JSON.parse(options.body));return Response.json({id:'pending-confirmation'});
};
const signup=(body,source=origin)=>handleAccountRequest(new Request(origin+'/api/account/signup',{method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify({...base,...body})}),'signup');
try{
 let result=await signup({next:'/intmed/'});assert.equal(result.status,400);assert.equal(sent.length,0,'Missing IntMed role must fail before provider signup');
 result=await signup({next:'/intmed/',degree:'سایر',specialty:''});assert.equal(result.status,400);assert.equal(sent.length,0);
 result=await signup({next:'/intmed/',degree:'پرستار',specialty:'پرستاری',role:'admin',approved:true,rejected:false,app:'intmed'});
 assert.equal(result.status,200);assert.deepEqual(sent.at(-1).data,{app:'gerami',username:'learner',fullName:'Learner',degree:'پرستار',specialty:'پرستاری'});
 for(const year of ['۱','۲','۳','۴']){result=await signup({next:'/intmed',degree:'رزیدنت سال '+year});assert.equal(result.status,200);assert.equal(sent.at(-1).data.degree,'رزیدنت سال '+year);}
 for(const next of [undefined,'/','/echo/','/respiratory/ventilator/','https://evil.test/intmed/']){
  result=await signup({next,specialty:{bad:true},role:'admin',app:'intmed'});
  assert.equal(result.status,200,'Legacy generic/Echo API signup without degree remains supported');
  assert.deepEqual(sent.at(-1).data,{app:'gerami',username:'learner',fullName:'Learner'});
 }
 result=await signup({degree:'پرستار',specialty:'پرستاری',province:'تهران',idNumber:'۱۲ ۳۴',phone:'+۹۸ (۹۱۲) ۳۴۵-۶۷۸۹',passwordConfirm:base.password,role:'admin',approved:true});
 assert.equal(result.status,200);assert.deepEqual(sent.at(-1).data,{app:'gerami',username:'learner',fullName:'Learner',degree:'پرستار',specialty:'پرستاری',province:'تهران',idNumber:'1234',phone:'+989123456789'});
 for(const details of [{degree:'admin'},{degree:'پرستار',province:'<script>'},{degree:'پرستار',province:'x'},{degree:'پرستار',idNumber:'not-numeric'},{degree:'پرستار',phone:'123'},{degree:'پرستار',phone:'1'.repeat(25)},{degree:'پرستار',phone:{bad:true}},{passwordConfirm:'different-password'}]){
  const before=sent.length;result=await signup(details);assert.equal(result.status,400);assert.equal(sent.length,before,'Invalid rich profile fields fail before signup');
 }
 const count=sent.length;result=await signup({next:'/intmed/',degree:'پرستار'},'https://attacker.test');assert.equal(result.status,403);assert.equal(sent.length,count);
 console.log('PASS rich registration: nurse and R1–4, Other named field, bounded optional province/ID/phone, digit normalization, password confirmation, allowlisted metadata, no role/approval injection, legacy generic signup and CSRF.');
}finally{globalThis.fetch=realFetch;}

if(process.argv.includes('--browser')){
 const {chromium}=await import('playwright');
 const {readFile}=await import('node:fs/promises');
 const html=(await readFile(new URL('../pages/account.html',import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>tag.includes('/js/account-page.mjs')?tag:'');
 const modules={};for(const name of ['account-page','account-client','google-connection','intmed-enrollment'])modules['/js/'+name+'.mjs']=await readFile(new URL('../js/'+name+'.mjs',import.meta.url),'utf8');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),submitted=[],errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.route('https://intmed-enrollment.test/**',async route=>{
   const target=new URL(route.request().url());
   if(modules[target.pathname])return route.fulfill({contentType:'text/javascript',body:modules[target.pathname]});
   if(target.pathname==='/pages/account.html')return route.fulfill({contentType:'text/html',body:html});
   if(target.pathname==='/api/account/session')return route.fulfill({json:{authenticated:false,canRefresh:false}});
   if(target.pathname==='/api/account/providers')return route.fulfill({json:{google:false,email:true,signup:true}});
   if(target.pathname==='/api/account/signup'){submitted.push(route.request().postDataJSON());return route.fulfill({json:{confirmationRequired:true}});}
   return route.fulfill({body:'',contentType:target.pathname.endsWith('.css')?'text/css':'text/plain'});
  });
  await page.goto('https://intmed-enrollment.test/pages/account.html?next=%2Fintmed%2F');
  await page.locator('[data-account-mode=signup]').click();
  const degree=page.locator('#intmed-signup-degree'),specialty=page.locator('#intmed-signup-specialty'),host=page.locator('#intmed-signup-enrollment');
  await degree.waitFor({state:'visible'});assert.equal(await degree.locator('option').count(),13);
  assert.equal(await degree.locator('option[value="رزیدنت"]').count(),0);
  await degree.selectOption('سایر');assert.equal(await specialty.evaluate(node=>node.required),true);assert.equal(await specialty.evaluate(node=>node.checkValidity()),false);
  await specialty.fill('Other');assert.equal(await specialty.evaluate(node=>node.checkValidity()),false);
  await specialty.fill('بهداشت حرفه‌ای');assert.equal(await specialty.evaluate(node=>node.checkValidity()),true);
  await page.evaluate(()=>document.documentElement.lang='en');
  await page.waitForFunction(()=>document.querySelector('#intmed-signup-enrollment legend')?.textContent==='Education and professional details');
  assert(!/[\u0600-\u06ff]/.test((await host.innerText()).replace('بهداشت حرفه‌ای','')),'English labels/options/help must not contain Persian');
  assert.equal(await degree.inputValue(),'سایر','Language changes must preserve canonical metadata');
  await degree.selectOption('رزیدنت سال ۴');assert.equal(await specialty.evaluate(node=>node.required),false);await specialty.fill('');
  await page.locator('[data-account-form=signup] [name=name]').fill('Learning user');await page.locator('[data-account-form=signup] [name=email]').fill('learner@example.test');await page.locator('[data-account-form=signup] [name=username]').fill('learner');await page.locator('[data-account-form=signup] [name=password]').fill('synthetic-password');await page.locator('[data-account-form=signup] [name=passwordConfirm]').fill('synthetic-password');
  await page.locator('[data-account-form=signup] button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#account-status')?.textContent.includes('Check your email'));
  assert.equal(submitted.length,1);assert.equal(submitted[0].next,'/intmed/');assert.equal(submitted[0].degree,'رزیدنت سال ۴');assert.equal(submitted[0].specialty,'');
  for(const suffix of ['', '?next=%2Fecho%2F']){
   await page.goto('https://intmed-enrollment.test/pages/account.html'+suffix);await page.locator('[data-account-mode=signup]').click();
   assert.equal(await page.locator('#intmed-signup-enrollment').isVisible(),true);assert.equal(await page.locator('[data-account-form=signup] [name=degree]').count(),1,'Every signup offers rich registration without choosing an app role');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS enrollment browser: rich shared signup fields, Other required, canonical resident year, EN labels/help, no passive privilege and generic/Echo compatibility.');
 }finally{await browser.close();}
}
