import assert from 'node:assert/strict';
import {handleAccountRequest} from '../functions/api/account/[[path]].js';
import {COOKIE_ACCESS} from '../server/account.mjs';
const realFetch=globalThis.fetch,origin='https://drgerami-md.ir';
const subject='00000000-0000-4000-8000-000000000002';let revocations=0;
globalThis.fetch=async (url)=>{
 const path=new URL(url).pathname;
 if(path==='/auth/v1/user')return Response.json({id:subject,email_confirmed_at:'2026-01-01T00:00:00Z'});
 if(path==='/rest/v1/rpc/gerami_account')return Response.json({id:subject,role:'user'});
 if(path==='/auth/v1/logout'){revocations++;return new Response(null,{status:204});}
 throw Error('Unexpected provider request');
};
const logout=body=>handleAccountRequest(new Request(origin+'/api/account/logout',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:COOKIE_ACCESS+'=synthetic.current.token'},body:JSON.stringify(body)}),'logout');
try{
 let r=await logout({expectedSubject:'00000000-0000-4000-8000-000000000001'});
 assert.equal(r.status,409,'A stale module must not revoke the newly signed-in identity');assert.equal(revocations,0);assert.equal(r.headers.get('Set-Cookie'),null);
 r=await logout({expectedSubject:{id:subject}});assert.equal(r.status,400);assert.equal(revocations,0);
 r=await logout({expectedSubject:subject});assert.equal(r.status,200);assert.equal(revocations,1);assert.match(r.headers.get('Set-Cookie'),/Max-Age=0/);
 r=await logout({});assert.equal(r.status,200);assert.equal(revocations,2,'Existing callers without a subject keep their logout contract');
 console.log('PASS account logout: identity-bound module logout rejects actor changes without revocation or cookie clearing, preserving existing callers.');
}finally{globalThis.fetch=realFetch;}
