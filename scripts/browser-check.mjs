import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const combined = process.env.COMBINED_SITE === '1';
const baseURL = (process.env.GERAMI_PREVIEW_URL || 'http://127.0.0.1:4173').replace(/\/$/,'');
const projectOrigin = combined ? baseURL : 'https://drgerami-md.ir';

const dir = await mkdtemp(join(tmpdir(), 'gerami-browser-'));
const proc = spawn(process.env.CHROMIUM_PATH || 'chromium', ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
let socket;
try {
  const endpoint = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('Chromium startup timed out')), 20000);
    proc.stderr.on('data', chunk => {
      output += chunk;
      const found = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (found) { clearTimeout(timer); resolve(found[1]); }
    });
    proc.once('error', reject);
    proc.once('exit', code => { clearTimeout(timer); reject(Error('Chromium exited: ' + code + ' ' + output.slice(-1000))); });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, {once:true}); socket.addEventListener('error', reject, {once:true}); });
  let seq = 0;
  const pending = new Map();
  const errors = [];
  const responses = [];
  const requests = [];
  let loadResolve;
  let ausConfigMode = 'ready';
  let sharedAccountFixtures = false;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Fetch.requestPaused') {
      const requestURL = message.params.request.url;
      const accountFixture = sharedAccountFixtures && [baseURL+'/api/account/session',baseURL+'/api/account/session?app=intmed'].includes(requestURL) ? {authenticated:false,account:null,canRefresh:false}
        : sharedAccountFixtures && requestURL === baseURL+'/api/account/providers' ? {google:false,email:true,signup:true} : null;
      const unavailable = !accountFixture && ausConfigMode === 'unavailable';
      const body = accountFixture || (unavailable ? {error:'AUS_APP binding missing (synthetic test)'} : {mode:'cloud',authRequired:true,supabaseUrl:'https://example.supabase.co',publishableKey:'sb_publishable_synthetic_test'});
      send('Fetch.fulfillRequest',{requestId:message.params.requestId,responseCode:unavailable?503:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],body:Buffer.from(JSON.stringify(body)).toString('base64')},message.sessionId).catch(error=>errors.push(String(error)));
    }
    if (message.id && pending.has(message.id)) {
      const {resolve, reject, timer} = pending.get(message.id);
      pending.delete(message.id); clearTimeout(timer);
      if (message.error) reject(Error(JSON.stringify(message.error))); else resolve(message.result);
    }
    if (message.method === 'Page.loadEventFired') loadResolve?.();
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text + ': ' + (message.params.exceptionDetails.exception?.description || ''));
    if (message.method === 'Network.responseReceived') responses.push({url:message.params.response.url, status:message.params.response.status});
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url);
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {pending.delete(id); reject(Error('Timeout: ' + method));}, 15000);
      pending.set(id, {resolve,reject,timer});
      socket.send(JSON.stringify({id,method,params,...(sessionId ? {sessionId} : {})}));
    });
  }
  const {targetId} = await send('Target.createTarget', {url:'about:blank'});
  const {sessionId} = await send('Target.attachToTarget', {targetId,flatten:true});
  const call = (method, params={}) => send(method,params,sessionId);
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable');
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', {expression,returnByValue:true,awaitPromise:true});
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function navigate(path) {
    let timer;
    const loaded = new Promise((resolve,reject) => {
      loadResolve = resolve;
      timer = setTimeout(() => reject(Error('Navigation timeout: '+path)),15000);
    });
    try {
      const navigation = await call('Page.navigate',{url:baseURL+'/'+path});
      if (navigation.errorText) throw Error('Cannot load '+path+': '+navigation.errorText+'; start the local server at '+baseURL+'.');
      await loaded;
    }
    finally {clearTimeout(timer);loadResolve=null;}
  }
  const pages = ['', 'pages/about.html','pages/services.html','pages/blog.html','pages/projects.html','pages/contact.html','pages/appointments.html','pages/beyond.html'];
  let checks=0;
  for (const width of [1440,390,320]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
    for (const page of pages) {
      await navigate(page);
      await evaluate("localStorage.setItem('ahg-lang','fa'); document.documentElement.lang === 'en' && document.querySelector('[data-language-toggle]').click()");
      const faTitle = await evaluate('document.title');
      for (const language of ['fa','en']) {
        if (language === 'en') await evaluate("document.querySelector('[data-language-toggle]').click()");
        const state = await evaluate(`({lang:document.documentElement.lang,dir:document.documentElement.dir,overflow:document.documentElement.scrollWidth>innerWidth+1, headings:document.querySelectorAll('h1').length, title:document.title, untranslated:[...document.querySelectorAll('[data-fa][data-en]')].filter(e=>(e.tagName === 'META' ? e.content : e.textContent) !== e.dataset[document.documentElement.lang]).map(e=>e.tagName+' '+(e.getAttribute('name') || e.dataset.en))})`);
        assert.equal(state.lang,language,page); assert.equal(state.dir,language==='fa'?'rtl':'ltr',page);
        assert.equal(state.overflow,false,'Horizontal overflow '+width+' '+language+' '+page);
        assert.equal(state.headings,1,page); assert.deepEqual(state.untranslated,[],'Localized values on /'+page+' in '+language);
        if (page === '' || page === 'pages/projects.html') {
          const entries = [['intmed',projectOrigin+'/intmed/'],['echo',baseURL+'/echo/']];
          if (page === 'pages/projects.html') entries.push(['spirometry',projectOrigin+'/respiratory/spirometry/']);
          assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-app-entry]')].map(link=>[link.dataset.appEntry,link.href])"), entries, 'Project entries must stay on the preview or production origin');
        }
        if(language==='en') assert.notEqual(state.title,faTitle,'Localized title '+page);
        checks++;
      }
      await evaluate("document.querySelector('[data-language-toggle]').click()");
    }
  }
  await navigate('');
  await evaluate("document.querySelector('.mobile-menu summary').focus(); document.querySelector('.mobile-menu summary').click()");
  assert.equal(await evaluate("document.querySelector('.mobile-menu').open"),true);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
  assert.equal(await evaluate("document.querySelector('.mobile-menu').open"),false);
  assert.equal(await evaluate("document.activeElement.tagName"),'SUMMARY');
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.signature-copy')).animationName"),'none');
  await call('Emulation.setEmulatedMedia',{features:[]});
  // Blocked storage must not prevent language switching or link hydration.
  const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument',{source:"Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage blocked')}})"});
  await navigate('');
  await evaluate("document.querySelector('[data-language-toggle]').click()");
  assert.equal(await evaluate('document.documentElement.lang'),'en');
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  // Exercise configured destinations and reject unsafe schemes, not just the default fallback.
  const fixture=await call('Page.addScriptToEvaluateOnNewDocument',{source:"addEventListener('DOMContentLoaded',()=>{if(location.pathname.endsWith('/pages/projects.html')){const a=document.createElement('a');a.dataset.destination='aus';a.href='#aus';a.hidden=true;document.body.append(a)}},{once:true})"});
  const config = await call('Page.addScriptToEvaluateOnNewDocument',{source:"addEventListener('DOMContentLoaded',()=>{window.SITE_LINKS={intmed:'/intmed/',aus:'/aus/',linkedin:'https://www.linkedin.com/in/example/',email:'mailto:public@example.com',phone:'tel:+982100000000',appointment:'javascript:alert(1)'};const s=document.createElement('script');s.src='/js/main.js';document.head.append(s)},{once:true})"});
  await navigate('pages/projects.html');
  // A separately appended local script may finish after load in cached runs.
  for(let i=0;i<40;i++) {
    if(await evaluate("document.querySelector('[data-destination=intmed]').pathname==='/intmed/'")) break;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.equal(await evaluate("document.querySelector('[data-destination=intmed]').pathname"),'/intmed/');
  assert.equal(await evaluate("document.querySelector('[data-destination=aus]').pathname"),'/aus/');
  assert.equal(await evaluate("document.querySelector('#intmed [data-app-entry=intmed]').pathname"),'/intmed/');
  await navigate('pages/appointments.html');
  assert.equal(await evaluate("document.querySelector('[data-pending=appointment]').hidden"),false);
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:config.identifier});
  // Remote app URLs must not replace the public .ir entry with a third-party host.
  const remoteConfig = await call('Page.addScriptToEvaluateOnNewDocument',{source:"addEventListener('DOMContentLoaded',()=>{window.SITE_LINKS={intmed:'https://external.example/intmed/',aus:'https://external.example/aus/'};const s=document.createElement('script');s.src='/js/main.js';document.head.append(s)},{once:true})"});
  await navigate('pages/projects.html');
  await evaluate("new Promise(resolve=>setTimeout(resolve,100))");
  assert.equal(await evaluate("document.querySelector('[data-destination=intmed]').href"),projectOrigin+'/intmed/');
  // AUS is deliberately absent from the public page. This synthetic link is
  // appended after its initial link pass, so an unsafe override must preserve
  // its original fragment rather than manufacture a public project entry.
  assert.equal(await evaluate("document.querySelector('[data-destination=aus]').hash"),'#aus');
  assert.equal(await evaluate("document.querySelector('[data-destination=aus]').host"),new URL(baseURL).host);

  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:remoteConfig.identifier});
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:fixture.identifier});
  // JavaScript disabled: content and native mobile menu still work.
  await call('Emulation.setScriptExecutionDisabled',{value:true});
  await navigate('');
  assert.match(await evaluate("document.querySelector('.hero-introduction').textContent"),/دکتر امیرهوشنگ گرامی/);
  assert.equal(await evaluate("document.querySelector('[data-language-toggle]').hidden"),true);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-app-entry]')].map(link=>link.href)"),[projectOrigin+'/intmed/',baseURL+'/echo/']);
  await evaluate("document.querySelector('.mobile-menu summary').click()");
  assert.equal(await evaluate("document.querySelector('.mobile-menu').open"),true);
  await call('Emulation.setScriptExecutionDisabled',{value:false});
  if (combined) {
    await call('Fetch.enable',{patterns:[{urlPattern:baseURL+'/aus/api/public-config*',requestStage:'Request'}]});
    await navigate('aus/');
    for (let i=0;i<100;i++) {
      if (await evaluate("!!document.querySelector('#login-email')")) break;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.equal(await evaluate("!!document.querySelector('#login-email') && !!document.querySelector('#login-password')"),true,'Real AUS login must show before private workspaces');
    assert.equal(await evaluate("document.querySelector('#stats') === null && document.querySelector('#task-form') === null"),true,'Legacy personal dashboard must not be published');
    ausConfigMode='unavailable';
    await navigate('aus/?smoke=missing-binding');
    for (let i=0;i<100;i++) {
      if (await evaluate("!!document.querySelector('[role=alert]')")) break;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.equal(await evaluate("!!document.querySelector('[role=alert]') && document.querySelector('#login-email') === null"),true,'Missing gateway must fail closed');
    await call('Fetch.disable');
    sharedAccountFixtures=true;
    await call('Fetch.enable',{patterns:[
      {urlPattern:baseURL+'/api/account/session',requestStage:'Request'},
      {urlPattern:baseURL+'/api/account/session?app=intmed',requestStage:'Request'},
      {urlPattern:baseURL+'/api/account/providers',requestStage:'Request'},
    ]});
    await navigate('intmed/');
    for(let i=0;i<100;i++){
      if(await evaluate("location.pathname==='/pages/account.html' && !!document.querySelector('[data-account-form=login]')").catch(()=>false))break;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.deepEqual(await evaluate("({path:location.pathname,next:new URLSearchParams(location.search).get('next')})"),{path:'/pages/account.html',next:'/intmed/'},'Anonymous IntMed must return to the common account page with its destination');
    assert.equal(await evaluate("document.querySelector('[data-account-form=login]').offsetParent!==null && document.querySelector('#account-profile').hidden"),true,'The shared password form must be visible for an anonymous visitor');
    assert.equal(await evaluate("typeof window.IntMedBackend === 'undefined' && document.querySelector('#appRoot')===null"),true,'Private IntMed startup must wait for shared identity and native educational authorization');
    const manifest = await evaluate(`(async()=>{
      const entry=new URL('/intmed/',location.origin),documentText=await fetch(entry,{cache:'no-store'}).then(response=>{if(!response.ok)throw Error('IntMed entry unavailable');return response.text()});
      const html=new DOMParser().parseFromString(documentText,'text/html'),manifestURL=new URL(html.querySelector('link[rel=manifest]').getAttribute('href'),entry);
      const data=await fetch(manifestURL).then(response=>{if(!response.ok)throw Error('IntMed manifest unavailable');return response.json()});
      return {path:manifestURL.pathname,scope:new URL(data.scope,manifestURL).pathname,start:new URL(data.start_url,manifestURL).pathname};
    })()`);
    assert.deepEqual(manifest,{path:'/intmed/manifest.webmanifest',scope:'/intmed/',start:'/intmed/'},'The actual IntMed entry and manifest must retain their application scope');
    // Anonymous startup deliberately does not load the private application/PWA.
    // Install the real assembled worker independently; signed-in startup and
    // cached legacy upgrades have dedicated shared-account browser fixtures.
    const scope = await evaluate(`Promise.race([(async()=>{
      const registration=await navigator.serviceWorker.register('/intmed/sw.js',{scope:'/intmed/'});
      if(!registration.active)await new Promise((resolve,reject)=>{
        const worker=registration.installing||registration.waiting;
        if(!worker){reject(Error('IntMed worker did not install'));return;}
        const changed=()=>{if(worker.state==='activated')resolve();else if(worker.state==='redundant')reject(Error('IntMed worker installation failed'));};
        worker.addEventListener('statechange',changed);changed();
      });
      return new URL(registration.scope).pathname;
    })(),new Promise(resolve=>setTimeout(()=>resolve('timeout'),7000))])`);
    assert.equal(scope,'/intmed/','IntMed worker must not control the personal site or AUS');
    await call('Fetch.disable');
    sharedAccountFixtures=false;
    await navigate('');
    assert.equal(await evaluate("navigator.serviceWorker.controller === null"),true,'Personal homepage stays outside the IntMed worker scope');
    console.log('PASS: Real AUS login loads under /aus/ with synthetic public config, no private dashboard before login, and missing gateway fails closed; anonymous IntMed returns to shared sign-in before private startup; its actual manifest and independently installed worker remain scoped to /intmed/. No real user or API writes were made.');
  }
  await navigate('');
  await evaluate("document.documentElement.lang === 'en' && document.querySelector('[data-language-toggle]').click()");
  await evaluate("Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{})))");
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await writeFile('/tmp/gerami-mobile.png',Buffer.from((await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  await writeFile('/tmp/gerami-desktop.png',Buffer.from((await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));
  assert.deepEqual(errors,[],'Runtime errors');
  assert.deepEqual(responses.filter(response=>response.status>=400 && !(combined && response.status===503 && response.url===baseURL+'/aus/api/public-config')),[],'HTTP failures');
  assert.deepEqual(requests.filter(url=>/^https?:/.test(url)&&!url.startsWith(baseURL+'/')),[],'Unexpected external network dependency');
  console.log('PASS: '+checks+' page/viewport/language combinations; native menu & Escape; reduced motion; blocked storage; configured and unsafe links; no JavaScript; no runtime or HTTP errors; no external requests.');
  console.log('Screenshots: /tmp/gerami-desktop.png /tmp/gerami-mobile.png');
} finally {
  socket?.close(); proc.kill('SIGTERM');
}
