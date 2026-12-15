import {AccountError,accountFromRequest,cookieValue,COOKIE_ACCESS,COOKIE_REFRESH} from './account.mjs';
import {AUTH_URL,AUTH_PUBLIC_KEY} from './shared-auth-config.mjs';

// The bridge uses the existing user's JWT and upstream RLS/RPC/function checks.
// It never uses a service-role key or exchanges a password/token in the browser.
const TABLES=new Map([
 ['profiles',new Set(['GET','PATCH'])],['study_state',new Set(['GET','POST','PATCH'])],
 ['tickets',new Set(['GET','POST'])],['intmed_conversations',new Set(['GET'])],
 ['intmed_recovery_tickets',new Set(['GET','PATCH'])]
]);
const RPCS=new Set(['set_intmed_user_approval','delete_intmed_user','update_intmed_username','send_intmed_message','mark_intmed_conversation_read','merge_intmed_study_delta']);
const FUNCTIONS=new Set(['intmed-invite','intmed-admin-user','intmed-newsletter','intmed-study-event','intmed-signup-notify','intmed-telegram-bot','intmed-content-review','intmed-recovery']);
const PRIVATE={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'};
const json=(value,status=200,subject)=>Response.json(value,{status,headers:{...PRIVATE,...(subject?{'X-Gerami-Subject':subject}:{})}});
const invalid=(status,code)=>{throw new AccountError(status,code);};
function route(path,method){
 if(path==='startup')return method==='GET'?'startup':null;
 if(path==='session')return method==='GET'?'session':null;
 if(path==='auth/v1/user')return method==='GET'?'user':method==='PUT'?'email':null;
 const table=/^rest\/v1\/([a-z][a-z0-9_]*)$/.exec(path);
 if(table&&TABLES.get(table[1])?.has(method))return 'proxy';
 const rpc=/^rest\/v1\/rpc\/([a-z][a-z0-9_]*)$/.exec(path);
 if(rpc&&RPCS.has(rpc[1])&&method==='POST')return 'proxy';
 const fn=/^functions\/v1\/([a-z][a-z0-9-]*)$/.exec(path);
 return fn&&FUNCTIONS.has(fn[1])&&method==='POST'?'proxy':null;
}
async function boundedText(stream,limit){
 if(!stream)return '';
 const reader=stream.getReader(),chunks=[];let length=0;
 for(;;){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;if(length>limit){await reader.cancel();invalid(413,'payload_too_large');}chunks.push(part.value);}
 const joined=new Uint8Array(length);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.length;}
 return new TextDecoder().decode(joined);
}
async function provider(path,token,options={}){
 let response;
 try{response=await fetch(AUTH_URL+path,{...options,headers:{apikey:AUTH_PUBLIC_KEY,Authorization:'Bearer '+token,...options.headers},redirect:'manual',signal:AbortSignal.timeout(12000)});}catch{invalid(503,'account_unavailable');}
 if(response.status>=300&&response.status<400)invalid(502,'upstream_redirect_rejected');
 return response;
}
export async function readApprovedIntmedProfile(token,id){
 const response=await provider('/rest/v1/profiles?id=eq.'+encodeURIComponent(id)+'&select=id,approved,rejected,role&limit=1',token,{headers:{Accept:'application/json'}});
 if(!response.ok){if(response.status===401)invalid(401,'sign_in_required');invalid(response.status===429?429:503,'profile_unavailable');}
 let body;try{body=JSON.parse(await boundedText(response.body,16384));}catch(error){if(error instanceof AccountError)throw error;invalid(503,'profile_unavailable');}
 const row=Array.isArray(body)?body[0]:body;
 if(row?.id!==id||row.approved!==true||row.rejected===true)invalid(403,'intmed_access_pending');
 return row;
}
export async function readIntmedEntry(request){
 const account=await accountFromRequest(request);
 if(!account)return {authenticated:false,account:null,canRefresh:!!cookieValue(request,COOKIE_REFRESH)};
 const profile=await readApprovedIntmedProfile(cookieValue(request,COOKIE_ACCESS),account.id);
 return {authenticated:true,account,canRefresh:false,profile:{id:profile.id,approved:true,rejected:false,role:profile.role}};
}
function checkCredentials(text,token){
 if(text.includes(token)||/"(?:access_token|refresh_token|id_token)"\s*:/.test(text))invalid(502,'unsafe_upstream_response');
}
// Startup reads exactly the same three RLS-scoped collections as loadLegacyState.
// One verified request avoids re-running the account and approval checks per table.
async function startupResponse(request,token,owner){
 const paths=['profiles?select=*','study_state?select=user_id,state,updated_at','tickets?select=id,user_id,payload,updated_at'];
 const rows=await Promise.all(paths.map(async path=>{
  const response=await provider('/rest/v1/'+path,token,{headers:{Accept:'application/json'}});
  if(!response.ok)invalid([401,403,429].includes(response.status)?response.status:503,'startup_unavailable');
  const raw=await boundedText(response.body,16*1024*1024);
  let value;
  try{value=JSON.parse(raw);}catch{invalid(502,'invalid_upstream_response');}
  if(!Array.isArray(value))invalid(502,'invalid_upstream_response');
  return value;
 }));
 const own=rows[0].find(row=>row.id===owner);
 if(!own||own.approved!==true||own.rejected===true)invalid(403,'intmed_access_pending');
 if(!rows[1].some(row=>row.user_id===owner&&row.state&&typeof row.state==='object'&&!Array.isArray(row.state)))invalid(503,'startup_unavailable');
 const text=JSON.stringify(rows);
 checkCredentials(text,token);
 const headers={...PRIVATE,'Content-Type':'application/json','X-Gerami-Subject':owner,'Vary':'Cookie, Accept-Encoding'};
 // Some mobile routes receive uncompressed private JSON. Keep it private and
 // negotiate gzip using the actual browser capabilities at the Cloudflare edge.
 const accepts=request.cf?.clientAcceptEncoding??request.headers.get('Accept-Encoding')??'';
 if(text.length>16384&&/(?:^|,)\s*gzip\s*(?:,|$)/i.test(accepts)&&typeof CompressionStream==='function'){
  const body=new Response(text).body.pipeThrough(new CompressionStream('gzip'));
  return new Response(body,{headers:{...headers,'Content-Encoding':'gzip'},encodeBody:'manual'});
 }
 return new Response(text,{headers});
}
export async function handleIntmedBridge(request){
 try{
  const url=new URL(request.url),prefix='/api/intmed/';
  if(!url.pathname.startsWith(prefix)||url.pathname.length>256||url.search.length>4096||/%|\\|\/\//.test(url.pathname))invalid(400,'invalid_path');
  const path=url.pathname.slice(prefix.length),kind=route(path,request.method);
  if(!kind)invalid(404,'not_found');
  if(!['GET','HEAD'].includes(request.method)&&request.headers.get('Origin')!==url.origin)invalid(403,'origin_rejected');
  const account=await accountFromRequest(request);if(!account)invalid(401,'sign_in_required');
  const expected=request.headers.get('X-Gerami-Expected-Subject');
  if(expected&&expected!==account.id)invalid(409,'account_changed');
  if(kind!=='session'&&!expected)invalid(409,'account_context_required');
  const token=cookieValue(request,COOKIE_ACCESS),p=await readApprovedIntmedProfile(token,account.id);
  if(kind==='startup')return await startupResponse(request,token,account.id);
  if(path==='functions/v1/intmed-invite'&&p.role!=='admin')invalid(403,'invite_denied');
  if(kind==='session')return json({authenticated:true,account:{id:account.id,email:account.email,name:account.name,username:account.username},profile:{id:p.id,approved:true,rejected:false,role:p.role}},200,account.id);
  if(kind==='user')return json({id:account.id,email:account.email},200,account.id);
  if(kind==='email'){
   if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))invalid(415,'json_required');
   const raw=await boundedText(request.body,1024);let input;try{input=JSON.parse(raw);}catch{invalid(400,'invalid_payload');}
   if(!input||Array.isArray(input)||Object.keys(input).length!==1||typeof input.email!=='string'||input.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email))invalid(400,'invalid_email');
   const response=await provider('/auth/v1/user',token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:input.email.trim()})});
   if(!response.ok)invalid(response.status===429?429:response.status===401?401:400,'email_update_rejected');
   let user;try{user=JSON.parse(await boundedText(response.body,65536));}catch{invalid(502,'invalid_upstream_response');}
   const safe={};for(const key of ['id','email','new_email','email_confirmed_at','created_at','updated_at'])if(typeof user?.[key]==='string')safe[key]=user[key];
   return json(safe,200,account.id);
  }
  const headers={Accept:request.headers.get('Accept')==='application/vnd.pgrst.object+json'?'application/vnd.pgrst.object+json':'application/json'};
  const prefer=request.headers.get('Prefer');
  if(prefer){if(prefer.length>160||!prefer.split(',').every(v=>/^(?:return=(?:minimal|representation)|resolution=(?:merge-duplicates|ignore-duplicates)|count=exact)$/.test(v.trim())))invalid(400,'invalid_preference');headers.Prefer=prefer;}
  let body;
  if(request.method!=='GET'){
   if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))invalid(415,'json_required');
   body=await boundedText(request.body,8*1024*1024);
   try{JSON.parse(body);}catch{invalid(400,'invalid_payload');}
   headers['Content-Type']='application/json';
  }
  const response=await provider('/'+path+url.search,token,{method:request.method,headers,...(body===undefined?{}:{body})});
  if(response.status===204)return new Response(null,{status:204,headers:{...PRIVATE,'X-Gerami-Subject':account.id}});
  const raw=await boundedText(response.body,16*1024*1024);let value;
  try{value=raw?JSON.parse(raw):null;}catch{invalid(502,'invalid_upstream_response');}
  checkCredentials(JSON.stringify(value),token);
  return json(value,response.status,account.id);
 }catch(error){return json({error:error instanceof AccountError?error.message:'account_unavailable'},error instanceof AccountError?error.status:503);}
}
