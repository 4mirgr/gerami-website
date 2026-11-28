import {AccountError,accountFromRequest,cookieValue,COOKIE_ACCESS} from '../../../server/account.mjs';
import {AUTH_URL,AUTH_PUBLIC_KEY} from '../../../server/shared-auth-config.mjs';
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow'}});
const actions=new Set(['review-groups','detail','publish','list','covers','schedule','settings','run','edit','image','notify','retry','reopen','choose','health']);
export async function onRequest({request}){
 const requestId=crypto.randomUUID(),started=performance.now(),rawAction=new URL(request.url).pathname.split('/').pop(),action=actions.has(rawAction)?rawAction:'other';
 let accountMs=0,upstreamMs=0;
 const send=(body,status=200)=>{
  const response=reply(body,status),durationMs=Math.round(performance.now()-started);
  response.headers.set('X-Gerami-Request-ID',requestId);
  response.headers.set('Server-Timing','account;dur='+Math.round(accountMs)+', editorial;dur='+Math.round(upstreamMs));
  if(status>=500||durationMs>3000||(action==='health'&&status===200))try{console.info(JSON.stringify({component:'editorial-proxy',requestId,action,status,durationMs}));}catch{}
  return response;
 };
 try{
  if(request.method!=='POST')return send({error:'method'},405);
  if(request.headers.get('Origin')!==new URL(request.url).origin)return send({error:'origin'},403);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return send({error:'json_required'},415);
  const accountStarted=performance.now();let account;
  try{account=await accountFromRequest(request);}finally{accountMs=performance.now()-accountStarted;}
  if(!account)return send({error:'sign_in_required'},401);if(account.role!=='admin')return send({error:'admin_required'},403);
  if(action==='other')return send({error:'not_found'},404);
  const reader=request.body?.getReader();let size=0,chunks=[];if(!reader)return send({error:'payload'},400);
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>900000){await reader.cancel();return send({error:'too_large'},413);}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  const upstreamStarted=performance.now();let upstream;
  try{
  const r=await fetch(AUTH_URL+'/functions/v1/gerami-editorial/'+action,{method:'POST',headers:{'Content-Type':'application/json',apikey:AUTH_PUBLIC_KEY,Authorization:'Bearer '+cookieValue(request,COOKIE_ACCESS),'X-Gerami-Request-ID':requestId},body:bytes,redirect:'manual',signal:AbortSignal.timeout(25000)});
  upstream=r.status>=300&&r.status<400?{body:{error:'editorial_upstream_redirect'},status:502}:{body:await r.json(),status:r.status};
  }finally{upstreamMs=performance.now()-upstreamStarted;}
  return send(upstream.body,upstream.status);
 }catch(error){
  if(error instanceof AccountError){
   if([400,401,403].includes(error.status))return send({error:'sign_in_required'},401);
   return send({error:error.message},error.status);
  }
  return send({error:'editorial_unavailable'},503);
 }
}
