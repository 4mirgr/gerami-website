import assert from 'node:assert/strict';
import {queueHealth} from '../backend/editorial/functions/gerami-editorial/health.mjs';
import {createRequestMetrics} from '../admin/editorial-health.mjs';
const at='2026-11-28T10:00:00.000Z',id='00000000-0000-4000-8000-000000000001';
const pending=[],paths=[];
const task=queueHealth(path=>{paths.push(path);return new Promise(resolve=>pending.push(resolve));},()=>new Date(at));
assert.equal(paths.length,7,'independent queue lookups start together');
for(const [index,path] of paths.entries()){
 assert(path.endsWith('&limit=1'));assert(!path.includes('rpc/')&&!path.includes('select=*'));
 const select=new URL('https://fixture.invalid/'+path).searchParams.get('select').split(',');
 for(const key of ['id','content','source','token_hash','lease_hash','email','error_code'])assert(!select.includes(key),'no private payload field '+key);
 const status=path.includes('status=in.(queued')?'queued':path.includes('status=in.(publishing')?'verifying':path.match(/status=eq\.([a-z_]+)/)[1];
 pending[index]([{status,created_at:at,updated_at:at,id:'PRIVATE_ID',content:'PRIVATE_TEXT',token_hash:'PRIVATE_TOKEN'}]);
}
const result=await task;assert.equal(result.observedAt,at);assert.equal(result.oldestJob.status,'queued');assert.equal(result.activePublication.status,'verifying');
assert(!JSON.stringify(result).includes('PRIVATE_'));assert.equal(Object.keys(result).length,8,'no invented totals');
const empty=await queueHealth(async()=>[],()=>new Date(at));assert.equal(empty.oldestApproved,null);
await assert.rejects(()=>queueHealth(async()=>{throw Error('offline');}),/offline/);
for(const rows of [{},[{},{}],[{status:'unexpected',created_at:at,updated_at:at}],[{status:'queued',created_at:'invalid',updated_at:at}]]){
 await assert.rejects(()=>queueHealth(async()=>rows),/health_response_invalid/);
}
const metrics=createRequestMetrics();let notifications=0;
const dispose=metrics.subscribe(()=>{notifications++;});metrics.subscribe(()=>{throw Error('observer');});
const entry=n=>({action:'review-groups',status:200,durationMs:n,requestId:id,at});
assert.equal(metrics.summary().p95,null);
for(let n=1;n<=4;n++)metrics.record(entry(n));assert.equal(metrics.summary().p95,null,'do not present a tiny sample as p95');
metrics.record(entry(5));assert.equal(metrics.summary().p95,5);
dispose();metrics.record({...entry(6),status:503,requestId:'PRIVATE_HEADER_VALUE',body:'PRIVATE_BODY'});
assert.equal(notifications,5);assert.equal(metrics.summary().lastError.requestId,'');assert(!JSON.stringify(metrics.summary()).includes('PRIVATE_'));
metrics.summary().lastError.status=200;assert.equal(metrics.summary().lastError.status,503,'summary cannot mutate the stored sample');
for(let n=7;n<=56;n++)metrics.record(entry(n));
assert.equal(metrics.summary().count,50);assert.equal(metrics.summary().p95,54);assert.equal(metrics.summary().failures,0,'evicted failures are outside the displayed cohort');
for(const bad of [{...entry(1),durationMs:NaN},{...entry(1),durationMs:-1},{...entry(1),action:'unsafe/path'},{...entry(1),status:900}])metrics.record(bad);
assert.equal(metrics.summary().count,50);assert.equal(metrics.summary().lastSuccessAt,at);
const fresh=createRequestMetrics();assert.equal(fresh.summary().count,0,'new tab/module state does not inherit persisted samples');
fresh.record({...entry(100),status:0});assert.equal(fresh.summary().failures,1);
console.log('Editorial health: parallel bounded read-only metadata, no private payloads/totals, failure handling, bounded tab metrics, honest percentiles and observer isolation passed.');
