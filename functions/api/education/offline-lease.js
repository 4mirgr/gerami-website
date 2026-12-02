import {AccountError,accountFromRequest,cookieValue,upstream,COOKIE_ACCESS} from '../../../server/account.mjs';
import {leaseClaims,signOfflineLease} from '../../../server/offline-lease.mjs';

const headers={'Cache-Control':'private, no-store','Vary':'Cookie','Content-Type':'application/json; charset=utf-8',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'};
const reply=(value,status)=>new Response(JSON.stringify(value),{status,headers});

export async function onRequest({request,env}){
 const url=new URL(request.url);
 if(request.method!=='GET')return reply({error:'method_not_allowed'},405);
 if(url.searchParams.size!==1||url.searchParams.get('module')!=='ventilator')return reply({error:'invalid_module'},400);
 try{
  const account=await accountFromRequest(request);
  if(!account)return reply({error:'sign_in_required'},401);
  const token=cookieValue(request,COOKIE_ACCESS);
  const rows=await upstream('/rest/v1/gerami_education_entitlements?'+new URLSearchParams({
   user_id:'eq.'+account.id,product_id:'eq.ventilator',select:'scope,active,expires_at',limit:'1',
  }),{token});
  if(!Array.isArray(rows)||rows.length>1)throw Error('invalid_entitlement_response');
  const claims=leaseClaims(account,rows[0]??null);
  const privateJwk=JSON.parse(env?.VENTILATOR_OFFLINE_SIGNING_JWK??'null');
  const lease=await signOfflineLease(claims,privateJwk);
  return reply({lease},200);
 }catch(error){
  if(error instanceof AccountError&&[400,401,403].includes(error.status))return reply({error:'sign_in_required'},401);
  return reply({error:'offline_lease_unavailable'},503);
 }
}
