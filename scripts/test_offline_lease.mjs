import assert from 'node:assert/strict';
import {leaseClaims,signOfflineLease} from '../server/offline-lease.mjs';
import {onRequest} from '../functions/api/education/offline-lease.js';
import {COOKIE_ACCESS} from '../server/account.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const owner='00000000-0000-4000-8000-000000000001';
const learner='00000000-0000-4000-8000-000000000002';
const now=1_800_000_000;
const grant={scope:'full',active:true,expires_at:new Date((now+2*86400+0.123)*1000).toISOString()};
assert.equal(leaseClaims({id:owner},grant,now).scope,'full');
assert.equal(leaseClaims({id:owner},grant,now).expiresAt,now+2*86400);
assert.equal(leaseClaims({id:owner},{...grant,active:false},now).scope,'free');
assert.equal(leaseClaims({id:owner},{...grant,expires_at:new Date((now-10)*1000).toISOString()},now).scope,'free');
assert.equal(leaseClaims({id:owner},null,now).expiresAt,now+7*86400);
assert.throws(()=>leaseClaims({id:'owner'},grant,now),/subject/);
assert.throws(()=>leaseClaims({id:owner},{scope:'full',active:true,expires_at:'not-a-date'},now),/expiry/);

const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const privateJwk=await crypto.subtle.exportKey('jwk',keys.privateKey);
const publicJwk=await crypto.subtle.exportKey('jwk',keys.publicKey);
const verify=async token=>{
 const [header,body,signature]=token.split('.');
 const from64=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),v=>v.charCodeAt(0));
 const key=await crypto.subtle.importKey('jwk',publicJwk,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 const valid=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,from64(signature),new TextEncoder().encode(header+'.'+body));
 return {valid,claims:JSON.parse(new TextDecoder().decode(from64(body))),header:JSON.parse(new TextDecoder().decode(from64(header)))};
};
const signed=await signOfflineLease(leaseClaims({id:owner},grant,now),privateJwk);
assert.equal((await verify(signed)).valid,true);
assert.equal((await verify(signed)).header.alg,'ES256');
assert.equal((await verify(signed)).claims.sub,owner);
assert.equal((await verify(signed)).claims.expiresAt,now+2*86400);
await assert.rejects(signOfflineLease(leaseClaims({id:owner},grant,now),null),/unavailable/);

const realFetch=globalThis.fetch;
let subject=owner,role='admin',revoked=false,outage=false,rows=[grant],queries=[];
globalThis.fetch=async(input,options={})=>{
 const url=new URL(input),path=url.pathname;queries.push(url);
 if(outage)throw Error('synthetic provider unavailable');
 if(path==='/auth/v1/user')return revoked?Response.json({},{status:401}):Response.json({id:subject,email_confirmed_at:'2026-01-01T00:00:00Z'});
 if(path==='/rest/v1/rpc/gerami_account')return revoked?Response.json({},{status:403}):Response.json({id:subject,role});
 if(path==='/rest/v1/gerami_education_entitlements')return Response.json(rows);
 throw Error('unexpected upstream: '+path);
};
const request=(path='/api/education/offline-lease?module=ventilator',method='GET',cookie=true)=>new Request('https://drgerami-md.ir'+path,{method,headers:cookie?{Cookie:COOKIE_ACCESS+'=synthetic-token'}:{}});
const invoke=(req=request(),env={VENTILATOR_OFFLINE_SIGNING_JWK:JSON.stringify(privateJwk)})=>onRequest({request:req,env});
try{
 assert.equal((await invoke(request(undefined,'POST'))).status,405);
 assert.equal((await invoke(request('/api/education/offline-lease?module=echo'))).status,400);
 assert.equal((await invoke(request('/api/education/offline-lease?module=ventilator&extra=1'))).status,400);
 const guest=await invoke(request(undefined,'GET',false));assert.equal(guest.status,401);
 assert.equal(guest.headers.get('Cache-Control'),'private, no-store');
 const full=await invoke();assert.equal(full.status,200);
 assert.equal(full.headers.get('Cache-Control'),'private, no-store');
 assert.equal(full.headers.get('Vary'),'Cookie');
 const fullBody=await full.json();assert.deepEqual(Object.keys(fullBody),['lease']);
 const fullLease=await verify(fullBody.lease);assert.equal(fullLease.valid,true);
 assert.equal(fullLease.claims.scope,'full');assert.equal(fullLease.claims.sub,owner);
 assert(!JSON.stringify(fullLease.claims).includes('email'));
 assert(queries.at(-1).searchParams.get('user_id')==='eq.'+owner);
 subject=learner;role='admin';rows=[];
 const free=await invoke();assert.equal(free.status,200);
 const freeLease=await verify((await free.json()).lease);assert.equal(freeLease.claims.scope,'free');
 rows=[{scope:'full',active:false,expires_at:null}];
 assert.equal((await verify((await (await invoke()).json()).lease)).claims.scope,'free');
 revoked=true;assert.equal((await invoke()).status,401);revoked=false;
 outage=true;assert.equal((await invoke()).status,503);outage=false;
 assert.equal((await invoke(request(),{})).status,503,'Missing signing secret fails closed');
 assert.equal((await invoke(request(),{VENTILATOR_OFFLINE_SIGNING_JWK:'invalid'})).status,503);
 console.log('PASS offline lease: live subject checks, owner/free grants, expired or revoked access, ES256 signature, bounded expiry, private no-store responses and missing-secret denial.');
}finally{globalThis.fetch=realFetch;}

if(process.argv[2]){
 const source=resolve(process.argv[2],'offline-access.js');
 const {verifySignedLease}=await import(pathToFileURL(source));
 // Expired production-key fixture: proves the hosted signer and pinned PWA
 // verification key match, without granting a usable offline session.
 const fixture='eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJ2IjoxLCJtb2R1bGUiOiJ2ZW50aWxhdG9yIiwic3ViIjoiMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAwMDAwMDAwMDAxIiwic2NvcGUiOiJmdWxsIiwiaXNzdWVkQXQiOjE1Nzc4MzY4MDAsImV4cGlyZXNBdCI6MTU3ODQ0MTYwMCwicmVuZXdCeSI6MTU3ODQ0MTYwMH0.Zu3JZeWGbGJDzzbPpcBzBL4wUpQQujpvmsGD0LS4NtQHw4cp23fPs3sspPaXsg3QgCoxSKmdLD5P34zjmHW16w';
 const lease=await verifySignedLease(fixture,1577836801000);
 assert.equal(lease.scope,'full');
 const tampered=fixture.split('.');tampered[2]=(tampered[2][0]==='A'?'B':'A')+tampered[2].slice(1);
 await assert.rejects(verifySignedLease(tampered.join('.'),1577836801000),/signature/);
 await assert.rejects(verifySignedLease(fixture,Date.now()),/expired/);
 console.log('PASS pinned PWA public key verifies the server signer fixture and rejects tampering/expiry.');
}
