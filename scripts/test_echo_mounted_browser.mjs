import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
import {onRequest as gate} from '../functions/_middleware.js';
import {onRequest as accountAPI} from '../functions/api/account/[[path]].js';
import {COOKIE_ACCESS} from '../server/account.mjs';
import {AUTH_URL} from '../server/shared-auth-config.mjs';

// Tests the combined *compiled* artifact, not Vite or a substitute module page.
// Every identity is synthetic; all provider calls are handled in memory.
const artifact=path.resolve(process.argv[2]||path.join(import.meta.dirname,'..','_site'));
const entry=await readFile(path.join(artifact,'echo','index.html'),'utf8');
const modulePath=entry.match(/<script\b[^>]*\bsrc="([^"]+)"/)?.[1];
const cssPath=entry.match(/<link\b[^>]*\bhref="([^"]+\.css)"/)?.[1];
assert(modulePath?.startsWith('/echo/assets/'),'The artifact must contain an Echo-base compiled module');
if(cssPath)assert(cssPath.startsWith('/echo/assets/'),'An entry stylesheet must stay within the Echo mount');
assert(!entry.includes('/@vite/client'),'A development server is not a compiled mount');
const realFetch=globalThis.fetch,access='echo.mounted.synthetic.access',refresh='echo-mounted-synthetic-refresh';
const identity={id:'echo-mounted-learner',email:'mounted@example.test',name:'Echo learner',username:'echo-mounted',role:'user',session_started_at:'2026-11-28T00:00:00Z'};
let revoked=false;
const providerCalls=[];
globalThis.fetch=async(input,options={})=>{
 const url=new URL(input);assert.equal(url.origin,new URL(AUTH_URL).origin,'No network provider may escape the isolated fixture');
 const route=url.pathname;providerCalls.push(route);
 if(route==='/auth/v1/settings')return Response.json({external:{google:false,email:true},disable_signup:false});
 if(route==='/functions/v1/intmed-login'||route==='/auth/v1/token'){
  const body=JSON.parse(options.body||'{}');
  if(url.searchParams.get('grant_type')==='refresh_token')assert.equal(body.refresh_token,refresh);
  else assert.equal(body.password,'synthetic-mounted-password','Only a synthetic password may be submitted');
  return Response.json({access_token:access,refresh_token:refresh,expires_in:3600});
 }
 const authorized=!revoked&&new Headers(options.headers).get('Authorization')==='Bearer '+access;
 if(route==='/auth/v1/user')return authorized?Response.json({id:identity.id,email_confirmed_at:'2026-11-01T00:00:00Z'}):Response.json({},{status:401});
 if(route==='/rest/v1/rpc/gerami_account')return authorized?Response.json(identity):Response.json({message:'Session inactive'},{status:403});
 if(route==='/auth/v1/logout'){assert(authorized);revoked=true;return new Response(null,{status:204});}
 throw Error('Unexpected synthetic provider route: '+route);
};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.woff2':'font/woff2','.woff':'font/woff','.webm':'video/webm','.mp4':'video/mp4','.jpg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
const serverErrors=[];
const server=createServer(async(req,res)=>{
 try{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
  const pathname=new URL(request.url).pathname;
  const assets=async()=>{
   let file=path.resolve(artifact,'.'+decodeURIComponent(pathname));
   if(file!==artifact&&!file.startsWith(artifact+path.sep))return new Response('missing',{status:404});
   try{if((await stat(file)).isDirectory())file=path.join(file,'index.html');}catch{}
   let bytes;try{bytes=await readFile(file);}catch{return new Response('missing',{status:404});}
   // Like Pages, this static origin returns a full 200 even to range requests.
   const headers={'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':String(bytes.length)};
   return new Response(request.method==='HEAD'?null:bytes,{headers});
  };
  const response=pathname.startsWith('/api/account/')?await accountAPI({request}):await gate({request,env:{},next:assets});
  res.statusCode=response.status;
  for(const [key,value]of response.headers)if(key!=='set-cookie')res.setHeader(key,value);
  if(response.headers.getSetCookie().length)res.setHeader('Set-Cookie',response.headers.getSetCookie());
  res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){serverErrors.push(error.message);res.statusCode=500;res.end('isolated compiled Echo fixture failure');}
});
let browser;
const timeout=setTimeout(()=>{console.error('Compiled Echo mount check exceeded its 90-second deadline');process.exit(1);},90000);timeout.unref();
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
 await context.addInitScript(()=>Object.defineProperty(AbortSignal,'timeout',{value:undefined,configurable:true}));
 const external=[],resources=[],failed=[],runtime=[];
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){external.push(url.origin+url.pathname);return route.abort('blockedbyclient');}
  return route.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(15000);
 page.on('pageerror',error=>runtime.push(error.message));
 page.on('response',response=>{
  const request=response.request(),url=new URL(response.url());
  resources.push({path:url.pathname,status:response.status(),type:request.resourceType()});
  if(response.status()>=400&&['script','stylesheet','font','image','media'].includes(request.resourceType()))failed.push(url.pathname+' '+response.status());
 });
 await page.goto(origin+'/echo/');await page.waitForURL(origin+'/pages/account.html?next=%2Fecho%2F');
 assert.equal(await page.getByTestId('ultrasound-canvas').count(),0,'Anonymous entry must not render protected application bytes');
 await page.locator('[data-account-form=login] [name=identity]').fill('echo-mounted');
 await page.locator('[data-account-form=login] [name=password]').fill('synthetic-mounted-password');
 await page.locator('[data-account-form=login] button').click();await page.waitForURL(origin+'/echo/');
 await page.getByRole('heading',{name:'کارگاه اکوکاردیوگرافی'}).waitFor({state:'visible'});
 await page.getByTestId('reference-player').waitFor({state:'visible'});
 await page.waitForFunction(()=>{const v=document.querySelector('[data-testid="reference-video"]');return v&&v.readyState>=2&&v.videoWidth>=300&&!v.error;});
 assert.equal(await page.getByTestId('ultrasound-canvas').count(),0,'The initial view must show real cine before the simulation is selected');
 const firstFrame=await page.getByTestId('reference-video').evaluate(video=>{
  const image=document.createElement('canvas');image.width=video.videoWidth;image.height=video.videoHeight;
  const context=image.getContext('2d');context.drawImage(video,0,0);
  const pixels=context.getImageData(0,0,image.width,image.height).data;
  let dark=0,bright=0;
  for(let i=0;i<pixels.length;i+=4){const value=Math.max(pixels[i],pixels[i+1],pixels[i+2]);if(value<25)dark++;if(value>100)bright++;}
  return {dark,bright,width:video.videoWidth,height:video.videoHeight,paused:video.paused,poster:new URL(video.poster).pathname,source:new URL(video.currentSrc).pathname};
 });
 assert(firstFrame.dark>500&&firstFrame.bright>500,'The actual decoded entry cine must contain visible image pixels rather than a blank video surface');
 assert.equal(firstFrame.paused,true,'Reduced-motion entry must retain the real first frame without autoplay');
 assert.equal(firstFrame.poster,'/echo/media/a4c-normal.jpg','The first-frame poster must stay within the protected mounted media');
 assert.match(firstFrame.source,/^\/echo\/media\/a4c-normal\.(?:webm|mp4)$/);
 assert.equal(await page.getByLabel('Gain',{exact:true}).count(),0,'The recorded-window exercise must not change measured cine intensity');
 assert(await page.getByLabel('Rotation',{exact:true}).isEnabled(),'Learners can turn the probe to select a recorded window');
 assert(!resources.some(r=>r.path.startsWith('/echo/volume/')),'The default screen must not request the 4D study');
 await page.getByRole('button',{name:'برش از حجم واقعی',exact:true}).click();
 const volumeCanvas=page.getByTestId('volume-canvas');
 await volumeCanvas.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>{
  const c=document.querySelector('[data-testid="volume-canvas"]');
  if(!c)return false;
  const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  let tissue=0;for(let i=0;i<data.length;i+=16)if(data[i]>35)tissue++;
  return tissue>100;
 });
 const volumePhase=page.getByRole('slider',{name:'فاز ثبت‌شده'});
 await volumePhase.fill('4');
 assert.equal(await volumePhase.inputValue(),'4');
 assert.equal(new Set(resources.filter(r=>r.path.startsWith('/echo/volume/')&&r.status===200).map(r=>r.path)).size,8,'All eight protected recorded phases decode');
 await page.getByRole('button',{name:'مدل تعاملی',exact:true}).click();
 const canvas=page.getByTestId('ultrasound-canvas');await canvas.waitFor({state:'visible'});
 await page.waitForFunction(()=>{
  const c=document.querySelector('[data-testid="ultrasound-canvas"]'),pixels=c?.getContext('2d')?.getImageData(0,0,c.width,c.height).data;
  if(!pixels)return false;let strong=0;for(let i=0;i<pixels.length;i+=4)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])>75)strong++;
  return strong>500;
 });
 await page.evaluate(()=>document.fonts.ready);
 assert(resources.some(r=>r.path===modulePath&&r.status===200),'Compiled Echo-base JS must load');
 const compiledStyles=resources.filter(r=>r.type==='stylesheet'&&/^\/echo\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.css$/.test(r.path)&&r.status===200).map(r=>r.path);
 assert(compiledStyles.length>0,'The actual compiled workstation stylesheet must load within the Echo mount, including when its import is deferred');
 if(cssPath)assert(compiledStyles.includes(cssPath),'The declared Echo entry stylesheet must load');
 assert(resources.some(r=>/^\/echo\/fonts\/Vazirmatn(?:-(?:Regular|Bold))?\.woff2?$/.test(r.path)&&r.status===200),'A reviewed mounted Persian font must load');
 const cookies=await context.cookies();assert(cookies.some(c=>c.name===COOKIE_ACCESS&&c.httpOnly&&c.secure&&c.sameSite==='Lax'));
 const freeze=page.getByRole('button',{name:'Freeze',exact:true});
 if(await freeze.count())await freeze.click();
 else assert(await page.getByRole('button',{name:'Resume',exact:true}).isVisible(),'Reduced-motion mode should already be frozen');
 const before=await canvas.screenshot();
 await page.getByLabel('Tilt',{exact:true}).fill('25');
 await page.waitForFunction(()=>document.querySelector('input[aria-label="Tilt"]').value==='25');
 assert(!before.equals(await canvas.screenshot()),'The compiled probe control must change the actual rendered scan');
 await page.getByRole('button',{name:'Reset probe',exact:true}).click();
 await page.getByRole('button',{name:'PW',exact:true}).click();
 await page.getByTestId('spectral-canvas').waitFor({state:'visible'});
 assert(await page.getByLabel('Gate depth',{exact:true}).isEnabled());
 await page.getByRole('button',{name:'CW',exact:true}).click();
 assert.equal(await page.getByLabel('Gate depth',{exact:true}).count(),0);
 await page.getByLabel('Velocity scale',{exact:true}).fill('3.2');
 assert.equal(await page.getByLabel('Velocity scale',{exact:true}).inputValue(),'3.2');
 const menu=page.getByRole('button',{name:'حساب کاربری',exact:true});
 await page.waitForFunction(()=>document.querySelector('.site-account-trigger')?.textContent.includes('Echo learner'));
 await menu.click();
 const nav=page.locator('nav[aria-label="حساب مشترک سایت"]');await nav.waitFor({state:'visible'});
 for(const href of ['/','/pages/account.html','/intmed/','/respiratory/ventilator/','/echo/'])assert.equal(await nav.locator(`a[href="${href}"]`).count(),1,'Shared navigation: '+href);
 assert.equal(await nav.locator('a[href="/echo/"]').getAttribute('aria-current'),'page');
 await page.keyboard.press('Escape');assert(await menu.evaluate(button=>button===document.activeElement));
 await page.getByRole('button',{name:'کلیپ واقعی',exact:true}).click();
 await page.getByTestId('reference-player').waitFor({state:'visible'});
 await page.waitForFunction(()=>{const v=document.querySelector('[data-testid="reference-video"]');return v&&v.readyState>=2&&!v.error;});
 const mediaPath=await page.getByTestId('reference-video').evaluate(v=>new URL(v.currentSrc).pathname);
 assert.match(mediaPath,/^\/echo\/media\/a4c-normal\.(?:webm|mp4)$/);
 assert(await page.getByLabel('Gain',{exact:true}).isDisabled());
 for(const resource of new Set([mediaPath,'/echo/media/a4c-normal.webm','/echo/media/a4c-normal.mp4'])){
  const partial=await page.evaluate(async url=>{const response=await fetch(url,{credentials:'same-origin',headers:{Range:'bytes=0-31'}});return {status:response.status,range:response.headers.get('Content-Range'),cache:response.headers.get('Cache-Control'),bytes:Array.from(new Uint8Array(await response.arrayBuffer()))};},origin+resource);
  const file=await readFile(path.join(artifact,resource));
  assert.equal(partial.status,206);assert.equal(partial.range,'bytes 0-31/'+file.length);assert.match(partial.cache,/private, no-store/);assert.deepEqual(partial.bytes,[...file.subarray(0,32)]);
 }
 const fallback=await page.evaluate(async()=>{
  const video=document.createElement('video');video.preload='auto';video.muted=true;video.hidden=true;document.body.append(video);
  let timer;
  try{
   await new Promise((resolve,reject)=>{
    video.onloadeddata=resolve;video.onerror=()=>reject(Error('Mounted H.264 fallback could not decode'));
    timer=setTimeout(()=>reject(Error('Mounted H.264 fallback decode timed out')),10000);
    video.src='/echo/media/a4c-normal.mp4';video.load();
   });
   return {ready:video.readyState,width:video.videoWidth,height:video.videoHeight};
  }finally{clearTimeout(timer);video.remove();video.removeAttribute('src');video.load();}
 });
 assert(fallback.ready>=2&&fallback.width>=300&&fallback.height>=200,'The compatible mounted MP4 must decode through the browser video pipeline');
 for(const filename of ['Vazirmatn-Regular.woff','Vazirmatn-Bold.woff']){
  const font=await page.evaluate(async filename=>{const response=await fetch('/echo/fonts/'+filename,{credentials:'same-origin'});return {status:response.status,type:response.headers.get('Content-Type'),cache:response.headers.get('Cache-Control'),bytes:(await response.arrayBuffer()).byteLength};},filename);
  assert.equal(font.status,200);assert.equal(font.type,'font/woff');assert.match(font.cache,/private, no-store/);assert(font.bytes>1000,'The static fallback must contain actual font bytes');
 }
 assert.deepEqual(external,[],'The browser must not call any external provider or fetch missing mounted assets externally');
 assert.deepEqual(failed,[],'No compiled script, CSS, font, image or media may be missing');assert.deepEqual(runtime,[],'No browser runtime errors');assert.deepEqual(serverErrors,[]);
 await menu.click();await page.getByRole('button',{name:'خروج از حساب',exact:true}).click();
 await page.waitForURL(origin+'/pages/account.html?next=%2Fecho%2F');
 const compiledScripts=resources.filter(r=>r.type==='script'&&r.path.startsWith('/echo/assets/')&&r.status===200).map(r=>r.path);
 for(const resource of new Set([modulePath,...compiledScripts,...compiledStyles,mediaPath,'/echo/volume/vol-a-aw1-p00.jpg','/echo/media/suprasternal-normal.mp4','/echo/media/a4c-normal.mp4',firstFrame.poster,'/echo/fonts/Vazirmatn-Regular.woff'])){
  const denied=await context.request.get(origin+resource);
  assert.equal(denied.status(),401,'Logged-out clients must not receive protected bytes');
  assert(!/text\/html/.test(denied.headers()['content-type']||''));
 }
 assert(providerCalls.includes('/functions/v1/intmed-login')&&providerCalls.includes('/auth/v1/logout'));
 assert.deepEqual(runtime,[]);assert.deepEqual(serverErrors,[]);
 console.log('PASS mounted compiled Echo: shared sign-in, real default cine pixels/poster, modeled scan/probe/PW/CW controls, shared menu, native MP4 decode, private media ranges/WOFF delivery and logout asset denial.');
 await context.close();
}finally{
 clearTimeout(timeout);globalThis.fetch=realFetch;
 if(browser)await browser.close();
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
}
