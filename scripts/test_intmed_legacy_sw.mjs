import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';

const artifact=path.resolve(process.argv[2]||'_site');
const worker=await fs.readFile(path.join(artifact,'intmed/sw.js'),'utf8');
const version=/const VERSION='([^']+)'/.exec(worker)?.[1];
assert(version,'The assembled IntMed worker must declare its cache version');

// Public URLs from IntMed pin 95d6b17b235ed59600958579814d5a3445c59535,
// before the shared-account adapter. Equivalent inert legacy bytes avoid an
// upstream checkout or network dependency and detect any stale script execution.
const legacyPaths=[
 '/intmed/js/intmed-backend.js?v=180f6aa121528e52',
 '/intmed/js/intmed-content-review.js?v=ec53ba9a935b051c',
 '/intmed/js/intmed-login.js?v=1ef28dcd45672d19',
 '/intmed/js/intmed-support.js?v=00ff7ed16170eee9',
 '/intmed/js/intmed-pwa.js?v=824f130f71f1e9ce',
 '/js/intmed-shared-session.mjs',
 '/js/account-client.mjs',
];
const legacy=new Map(legacyPaths.map(url=>[url,'globalThis.__intmedLegacyExecuted=(globalThis.__intmedLegacyExecuted||[]).concat('+JSON.stringify(url)+');']));
const ID='00000000-0000-4000-8000-000000000001';
const account={id:ID,email:'student@example.test',name:'Student',username:'student',role:'user',sessionStartedAt:'2026-11-28T00:00:00Z'};
const profile={...account,full_name:'Student',approved:true,rejected:false};
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};
let updated=false,origin;
const privateCalls=[];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,origin),key=url.pathname+url.search;
 const send=(body,type='text/javascript',status=200)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(body);};
 const json=value=>{res.setHeader('X-Gerami-Subject',ID);send(JSON.stringify(value),'application/json');};
 try{
  if(url.pathname==='/api/account/session')return json({authenticated:true,account,...(url.searchParams.get('app')==='intmed'?{profile}:{})});
  if(url.pathname==='/api/account/providers')return json({google:false,email:true});
  if(url.pathname.startsWith('/api/intmed/')){
   privateCalls.push({subject:req.headers['x-gerami-expected-subject'],authorization:req.headers.authorization});
   if(url.pathname==='/api/intmed/startup')return json([[profile],[{user_id:ID,state:{}}],[]]);
   if(url.pathname==='/api/intmed/session')return json({authenticated:true,account,profile});
   if(url.pathname==='/api/intmed/rest/v1/profiles')return json(req.headers.accept==='application/vnd.pgrst.object+json'?profile:[profile]);
   return json(url.pathname.includes('/functions/')?{ok:true}:[]);
  }
  // Any unintended native provider call stays on loopback. No real provider,
  // credentials or external network is involved in this fixture.
  if(url.pathname==='/intmed/config.js')return send('window.INTMED_CONFIG='+JSON.stringify({supabaseUrl:origin.replace('http:','https:'),supabaseAnonKey:'synthetic-public-key'})+';');
  if(url.pathname==='/intmed/sw.js')return send(worker);
  if(!updated&&legacy.has(key))return send(legacy.get(key));
  if(!updated&&url.pathname==='/intmed/')return send('<!doctype html><title>Legacy IntMed cache fixture</title>','text/html');
  const pathname=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname;
  const filename=path.resolve(artifact,'.'+pathname);
  if(!filename.startsWith(artifact+path.sep))return send('Invalid path','text/plain',400);
  send(await fs.readFile(filename),types[path.extname(filename)]||'application/octet-stream');
 }catch{return send('Missing fixture asset','text/plain',404);}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage(),errors=[],credentialRequests=[],externalRequests=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{
  if(request.headers().authorization)credentialRequests.push(request.url());
  if(new URL(request.url()).origin!==origin)externalRequests.push(request.url());
 });
 // Deliberately use a real HTTP server without Playwright request routing:
 // routing cannot faithfully exercise requests handled by a service worker.
 await page.goto(origin+'/intmed/');
 await page.evaluate(async({entries,cacheName})=>{
  await navigator.serviceWorker.register('/intmed/sw.js',{scope:'/intmed/'});
  await navigator.serviceWorker.ready;
  const cache=await caches.open(cacheName);
  for(const [url,body] of entries)await cache.put(url,new Response(body,{headers:{'Content-Type':'text/javascript'}}));
  sessionStorage.setItem('intmed_supabase_session','legacy-fixture-value');
  localStorage.setItem('intmed_supabase_session','legacy-fixture-value');
 },{entries:[...legacy],cacheName:version+'-public'});
 await page.reload();
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const cachedResponse=page.waitForResponse(response=>response.url()===origin+legacyPaths[0]);
 const cached=await page.evaluate(url=>fetch(url).then(response=>response.text()),legacyPaths[0]);
 assert.equal(cached,legacy.get(legacyPaths[0]),'Precondition: the old worker serves the seeded legacy bytes');
 assert.equal((await cachedResponse).fromServiceWorker(),true);

 updated=true;
 await page.goto(origin+'/intmed/');
 await page.waitForFunction(()=>globalThis.__intmedLegacyExecuted?.length||
  (globalThis.IntMedBackend?.session()?.user?.id&& !document.getElementById('intmed-shared-status')));
 assert.deepEqual(await page.evaluate(()=>globalThis.__intmedLegacyExecuted||[]),[],'The first upgrade must never execute cached pre-adapter scripts');
 await page.locator('#appRoot').waitFor({state:'visible'});
 assert.deepEqual(await page.evaluate(()=>({
  controlled:!!navigator.serviceWorker.controller,
  shared:globalThis.INTMED_SHARED_AUTH.session.user.id,
  native:globalThis.IntMedBackend.session().user.id,
  token:globalThis.IntMedBackend.session().access_token,
  oldTab:sessionStorage.getItem('intmed_supabase_session'),
  oldSaved:localStorage.getItem('intmed_supabase_session'),
 })),{controlled:true,shared:ID,native:ID,token:undefined,oldTab:null,oldSaved:null});
 assert(privateCalls.length>0,'The application must reach the local shared-account boundary');
 assert(privateCalls.every(call=>call.subject===ID&&call.authorization===undefined));
 assert.deepEqual(credentialRequests,[]);
 assert.deepEqual(externalRequests,[]);
 assert.deepEqual(errors,[]);
 console.log('PASS IntMed legacy SW upgrade: real cached legacy response, fresh adapter/loader bytes, safe shared actor and visible application.');
}finally{
 await browser?.close();
 await new Promise(resolve=>server.close(resolve));
}
