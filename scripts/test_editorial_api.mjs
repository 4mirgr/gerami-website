import assert from 'node:assert/strict';
import {onRequest} from '../functions/api/editorial/[[path]].js';
const original=globalThis.fetch,originalInfo=console.info,origin='https://drgerami-md.ir',logs=[];let role='user',forwarded=0,redirect=false,expired=false,unavailable=false,lastRequestId;
console.info=line=>logs.push(JSON.parse(line));
globalThis.fetch=async(url,options)=>{
 if(url.endsWith('/auth/v1/user')&&expired)return Response.json({code:'bad_jwt'},{status:401});
 if(url.endsWith('/auth/v1/user'))return Response.json({id:'owner',email_confirmed_at:'2026-01-01'});
 if(url.endsWith('/rpc/gerami_account'))return Response.json({id:'owner',role});
 assert.equal(options.redirect,'manual','Cloudflare requires manual redirect handling for credentialed subrequests');
 assert(url.startsWith('https://upwbktvnybsjugdegjji.supabase.co/functions/v1/gerami-editorial/'));
 lastRequestId=options.headers['X-Gerami-Request-ID'];assert.match(lastRequestId,/^[0-9a-f-]{36}$/);
 if(unavailable){await new Promise(resolve=>setTimeout(resolve,5));throw Error('PRIVATE_PROVIDER_PAYLOAD');}
 if(redirect)return Response.redirect('https://example.org/redirected',307);
 assert.equal(options.headers.Authorization,'Bearer valid.session.token.value');forwarded++;return Response.json({drafts:[]});
};
const request=(action='list',extra={})=>onRequest({request:new Request(origin+'/api/editorial/'+action,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'__Host-gerami-access=valid.session.token.value',...extra},body:'{}'})});
try{
 assert.equal((await request('list',{Origin:'https://evil.test'})).status,403);
 assert.equal((await request('list',{Cookie:''})).status,401);
 for(role of ['user','secretary'])assert.equal((await request()).status,403);
 role='admin';assert.equal((await request('callback')).status,404);assert.equal((await request()).status,200);assert.equal((await request('covers')).status,200);assert.equal((await request('schedule')).status,200);assert.equal((await request('reopen')).status,200);assert.equal(forwarded,4);
 for(role of ['user','secretary'])assert.equal((await request('health')).status,403);assert.equal(forwarded,4);
 role='admin';const health=await request('health',{'X-Gerami-Request-ID':'PRIVATE_FORGED_ID'});assert.equal(health.status,200);assert.equal(health.headers.get('X-Gerami-Request-ID'),lastRequestId);assert.equal(health.headers.get('Cache-Control'),'private, no-store');assert.match(health.headers.get('Server-Timing'),/^account;dur=\d+, editorial;dur=\d+$/);
 assert(!JSON.stringify(logs).includes('PRIVATE_'));assert(!JSON.stringify(logs).includes('valid.session.token'));assert(logs.some(l=>l.requestId===lastRequestId&&l.action==='health'));
 unavailable=true;const failed=await request('health');assert.equal(failed.status,503);assert.deepEqual(await failed.json(),{error:'editorial_unavailable'});assert(Number(failed.headers.get('Server-Timing').match(/editorial;dur=(\d+)/)[1])>=1,'failed upstream requests retain elapsed time');assert(!JSON.stringify(logs).includes('PRIVATE_'));unavailable=false;
 redirect=true;
 const moved=await request();assert.equal(moved.status,502);assert.deepEqual(await moved.json(),{error:'editorial_upstream_redirect'});
 expired=true;
 const denied=await request();assert.equal(denied.status,401);assert.deepEqual(await denied.json(),{error:'sign_in_required'});
 console.log('Editorial proxy: CSRF, anonymous/user/secretary denial, fixed action allowlist and HttpOnly session forwarding passed.');
}finally{globalThis.fetch=original;console.info=originalInfo;}
