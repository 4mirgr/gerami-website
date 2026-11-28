// Bounded read-only metadata; no text, identifiers, credentials or totals.
const job='gerami_editorial_jobs?kind=neq.maintenance&select=status,created_at,updated_at,next_attempt_at,scheduled_at';
const draft='gerami_editorial_drafts?select=status,created_at,updated_at,approved_at,scheduled_for,publication_retry_at';
const checks={
 oldestJob:[job+'&status=in.(queued,waiting_provider)&order=created_at.asc&limit=1',['queued','waiting_provider']],
 activeJob:[job+'&status=eq.processing&order=created_at.asc&limit=1',['processing']],
 lastCompleteJob:[job+'&status=eq.complete&order=updated_at.desc&limit=1',['complete']],
 oldestApproved:[draft+'&status=eq.approved&order=approved_at.asc.nullslast&limit=1',['approved']],
 activePublication:[draft+'&status=in.(publishing,verifying)&order=updated_at.asc&limit=1',['publishing','verifying']],
 lastPublishedState:[draft+'&status=eq.published&order=updated_at.desc&limit=1',['published']],
 lastPublicationError:[draft+'&status=eq.publish_error&order=updated_at.desc&limit=1',['publish_error']]
};
const fields=['created_at','updated_at','next_attempt_at','scheduled_at','approved_at','scheduled_for','publication_retry_at'];
function metadata(rows,statuses){
 if(!Array.isArray(rows)||rows.length>1)throw Error('health_response_invalid');
 if(!rows.length)return null;
 const row=rows[0];if(!row||!statuses.includes(row.status))throw Error('health_response_invalid');
 const result={status:row.status};
 for(const key of fields){
  const value=row[key];
  if(value==null){if(['created_at','updated_at'].includes(key))throw Error('health_response_invalid');result[key]=null;continue;}
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))throw Error('health_response_invalid');
  result[key]=new Date(value).toISOString();
 }
 return result;
}
export async function queueHealth(db,now=()=>new Date()){
 const entries=await Promise.all(Object.entries(checks).map(async([key,[path,statuses]])=>[key,metadata(await db(path),statuses)]));
 return {observedAt:now().toISOString(),...Object.fromEntries(entries)};
}
