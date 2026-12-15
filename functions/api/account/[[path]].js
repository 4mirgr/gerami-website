import {AccountError,upstream,readAccount,accountFromRequest,cookieValue,cookie,clearAccountCookies,sessionCookies,newFlow,encode,decode,safeNext,COOKIE_ACCESS,COOKIE_REFRESH,COOKIE_FLOW} from '../../../server/account.mjs';
import {clearCMSCookie} from '../../../server/cms-access.mjs';
import {googleActor,googleUser,googleContext,googleProviders,authorizeGoogleLink} from '../../../server/google-link.mjs';
import {intmedEnrollment} from '../../../server/intmed-enrollment.mjs';
import {readIntmedEntry} from '../../../server/intmed-bridge.mjs';
import {INTMED_DOCUMENT_ENTRY} from '../../../server/intmed-document-entry.mjs';
const reply=(data,status=200,cookies=[])=>{
 const headers=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow','Vary':'Cookie'});
 for(const c of cookies)headers.append('Set-Cookie',c);
 return new Response(JSON.stringify(data),{status,headers});
};
async function input(request,form=false){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')&&!form)throw new AccountError(415,'json_required');
 const reader=request.body?.getReader();if(!reader)throw new AccountError(400,'invalid_payload');
 let bytes=0,chunks=[];
 for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192){await reader.cancel();throw new AccountError(413,'payload_too_large');}chunks.push(value);}
 const joined=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength;}
 if(form)return Object.fromEntries(new URLSearchParams(new TextDecoder().decode(joined)));
 try{const data=JSON.parse(new TextDecoder().decode(joined));if(!data||Array.isArray(data)||typeof data!=='object')throw Error();return data;}catch{throw new AccountError(400,'invalid_payload');}
}
const validPassword=value=>typeof value==='string'&&value.length>=12&&value.length<=128;
const email=value=>typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const flowRedirect=(request,flow)=>new URL('/api/account/callback?flow='+flow.state,new URL(request.url).origin).href;
async function accepted(session,extraCookies=[]){const account=await readAccount(session.access_token);return reply({authenticated:true,account},200,[...sessionCookies(session),...extraCookies]);}
function accountNext(value){
 const next=safeNext(value);
 return next==='/'&&value!=='/'?null:next;
}
function loginNext(url,request){
 if(url.searchParams.has('next'))return accountNext(url.searchParams.get('next'));
 // Older account forms submit directly to the API with the return address in their referrer.
 try{
  const page=new URL(request.headers.get('Referer'));
  if(page.origin===url.origin&&['/pages/account','/pages/account.html'].includes(page.pathname))return accountNext(page.searchParams.get('next'));
 }catch{}
 return null;
}
function accountPage(next){
 return '/pages/account.html'+(next?'?'+new URLSearchParams({next}):'');
}
function afterLogin(next,role){
 if(!next)return '/pages/account.html';
 if(next.startsWith('/clinic/'))return ['admin','secretary'].includes(role)?'/clinic/':'/clinic/portal/';
 if((next.startsWith('/admin/')||next.startsWith('/dash/'))&&role!=='admin')return '/pages/account.html';
 return next;
}
const loginErrors={
 account_rejected:['نام کاربری یا رمز عبور را بررسی کنید.','Check your username and password.'],
 invalid_credentials:['نام کاربری و رمز عبور را وارد کنید.','Enter your username and password.'],
 email_not_confirmed:['برای ورود، ابتدا ایمیل حساب را تایید کنید.','Confirm your email address before signing in.'],
 too_many_attempts:['تعداد تلاش\u200cها زیاد است. کمی بعد دوباره وارد شوید.','Too many attempts. Please try again later.'],
 payload_too_large:['اطلاعات واردشده بیش از اندازه طولانی است.','The information you entered is too long.']
};
function formError(error,next){
 const message=loginErrors[error.message]||['ورود انجام نشد. دوباره تلاش کنید.','Sign-in failed. Please try again.'];
 const title=['ورود به حساب','Sign in'];
 const label=([fa,en])=>'data-fa="'+fa+'" data-en="'+en+'">'+fa;
 const html='<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title '+label(title)+'</title><script defer src="/js/main.js"></script><main><h1 '+label(title)+'</h1><p '+label(message)+'</p><a href="'+accountPage(next)+'" '+label(['بازگشت به فرم ورود','Back to sign in'])+'</a></main></html>';
 return new Response(html,{status:error instanceof AccountError?error.status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
}
export function onRequest({request}){
 return handleAccountRequest(request,new URL(request.url).pathname.slice('/api/account/'.length));
}
export async function handleAccountRequest(request,path){
 const url=new URL(request.url);
 const urlEncoded=/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type')||'');
 const formLogin=request.method==='POST'&&path==='login'&&urlEncoded;
 let googleCallback=false;
 try{
  if(['GET','HEAD'].includes(request.method)&&path==='login'&&(request.headers.get('Accept')||'').includes('text/html')){
   return new Response(null,{status:302,headers:{Location:accountPage(loginNext(url,request)),'Cache-Control':'no-store','Vary':'Accept','Referrer-Policy':'no-referrer'}});
  }
  if(request.method==='GET'&&path==='session'){
   if(url.searchParams.get('app')==='intmed')return reply(await readIntmedEntry(request));
   const account=await accountFromRequest(request);
   return reply({authenticated:!!account,account,canRefresh:!account&&!!cookieValue(request,COOKIE_REFRESH)});
  }
  if(request.method==='GET'&&path==='providers'){
   const value=await upstream('/auth/v1/settings');return reply({google:false,email:value.external?.email===true,signup:value.disable_signup!==true});
  }
  if(request.method==='GET'&&path==='google-connection'){
   const {user,settings}=await googleContext(request,url.searchParams.has('expectedSubject')?url.searchParams.get('expectedSubject'):undefined);
   const providers=googleProviders(user);
   return reply({connected:providers.includes('google'),googleConfigured:settings.external?.google===true,providers});
  }
  if(request.method==='GET'&&path==='callback'){
   let flow;try{flow=decode(cookieValue(request,COOKIE_FLOW));}catch{throw new AccountError(400,'invalid_callback');}
   googleCallback=flow?.kind==='google-link';
   if(googleCallback){
    if(!Number.isFinite(flow.exp)||flow.exp<Date.now()||flow.exp>Date.now()+600000||flow.origin!==url.origin||typeof flow.verifier!=='string'||!/^[a-f0-9]{64}$/.test(flow.verifier)||typeof flow.state!=='string'||!/^[a-f0-9]{64}$/.test(flow.state)||flow.state!==url.searchParams.get('flow')||typeof flow.subject!=='string'||!flow.subject||flow.subject.length>128)throw new AccountError(400,'invalid_callback');
    await googleActor(request,flow.subject);
    if(url.searchParams.has('error')){
     const code=url.searchParams.get('error_code')||url.searchParams.get('error');
     throw new AccountError(400,code==='access_denied'?'google_link_cancelled':code==='identity_already_exists'?'google_identity_in_use':'google_link_failed');
    }
    const code=url.searchParams.get('code');
    if(!code||code.length>4096)throw new AccountError(400,'invalid_callback');
    const value=await upstream('/auth/v1/token?grant_type=pkce',{body:{auth_code:code,code_verifier:flow.verifier}});
    const account=await readAccount(value.access_token);
    if(!account||account.id!==flow.subject)throw new AccountError(409,'account_changed');
    // Re-read the browser's original session. Never replace it with the OAuth
    // result: a different Google identity must not switch the website account.
    const current=await googleUser(request,flow.subject);
    if(!googleProviders(current).includes('google'))throw new AccountError(409,'google_link_failed');
    return new Response(null,{status:303,headers:{Location:'/pages/account.html?google=returned','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Set-Cookie':cookie(COOKIE_FLOW,'',0)}});
   }
   if(!['signup','recovery'].includes(flow?.kind)||flow.exp<Date.now()||flow.exp>Date.now()+600000||typeof flow.verifier!=='string'||!/^[a-f0-9]{64}$/.test(flow.verifier)||flow.state!==url.searchParams.get('flow')||!url.searchParams.get('code'))throw new AccountError(400,'invalid_callback');
   const value=await upstream('/auth/v1/token?grant_type=pkce',{body:{auth_code:url.searchParams.get('code'),code_verifier:flow.verifier}});
   const account=await readAccount(value.access_token);
   const headers=new Headers({'Location':flow.kind==='recovery'?'/pages/account.html?reset=1':afterLogin(accountNext(flow.next),account.role),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
   for(const c of [...sessionCookies(value),cookie(COOKIE_FLOW,'',0)])headers.append('Set-Cookie',c);
   return new Response(null,{status:303,headers});
  }
  if(request.method!=='POST')return reply({error:'not_found'},404);
  if(request.headers.get('Origin')!==url.origin)return reply({error:'origin_rejected'},403);
  const formLogout=path==='logout'&&urlEncoded;
  const data=await input(request,formLogin||formLogout);
  if(path==='signup-confirm'){
   if(!email(data.email)||typeof data.token!=='string'||!/^[0-9]{8}$/.test(data.token)||Object.keys(data).length!==2)throw new AccountError(400,'invalid_signup_code');
   // Use only signup confirmation tokens, never a recovery or magic link.
   let current;
   try{current=await accountFromRequest(request);}catch(error){if(![400,401].includes(error.status))throw error;}
   if(current)throw new AccountError(409,'signed_in_conflict');
   let session;
   try{session=await upstream('/auth/v1/verify',{body:{email:data.email.trim().toLowerCase(),token:data.token,type:'signup'}});}
   catch(error){if([400,401,403].includes(error.status))throw new AccountError(400,'invalid_signup_code');throw error;}
   const account=await readAccount(session.access_token);
   if(!account||account.email.toLowerCase()!==data.email.trim().toLowerCase())throw new AccountError(409,'signed_in_conflict');
   return reply({authenticated:true,account,setPassword:!!session.user?.invited_at},200,[...sessionCookies(session),cookie(COOKIE_FLOW,'',0)]);
  }
  if(path==='recovery-confirm'){
   // A recovery link is only consumed by this explicit same-origin JSON POST.
   // Keep the action fixed: a supplied signup/invite token cannot select its type.
   if(Object.keys(data).length!==1||typeof data.token_hash!=='string'||!/^(?:pkce_)?(?:[a-f0-9]{56}|[a-f0-9]{64})$/.test(data.token_hash))throw new AccountError(400,'invalid_recovery_link');
   let current=null;
   try{current=await accountFromRequest(request);}catch(error){if(!(error instanceof AccountError)||![400,401].includes(error.status))throw error;}
   // An unverified refresh cookie may still belong to a different live
   // account. Require the normal session refresh or explicit sign-out first.
   if(!current&&cookieValue(request,COOKIE_REFRESH))throw new AccountError(409,'recovery_account_conflict');
   let value;
   try{value=await upstream('/auth/v1/verify',{body:{token_hash:data.token_hash,type:'recovery'}});}catch(error){
    if(error instanceof AccountError&&[400,401,403].includes(error.status))throw new AccountError(400,'recovery_link_expired');
    throw error;
   }
   const account=await readAccount(value.access_token);
   if(!account)throw new AccountError(401,'recovery_link_expired');
   // The live browser identity wins over a different recovered identity. No
   // cookie is written on conflict; request a fresh link after signing out.
   if(current&&current.id!==account.id)throw new AccountError(409,'recovery_account_conflict');
   return reply({authenticated:true,account},200,[...sessionCookies(value),cookie(COOKIE_FLOW,'',0)]);
  }
  if(path==='login'){
   const identity=typeof data.identity==='string'?data.identity.trim().toLowerCase():'';
   if(!identity||identity.length>254||typeof data.password!=='string'||!data.password||data.password.length>4096)throw new AccountError(400,'invalid_credentials');
   const value=await upstream(identity.includes('@')?'/auth/v1/token?grant_type=password':'/functions/v1/intmed-login',{body:identity.includes('@')?{email:identity,password:data.password}:{username:identity,password:data.password},headers:request.headers.get('CF-Connecting-IP')?{'X-Forwarded-For':request.headers.get('CF-Connecting-IP')}: {}});
   if(formLogin){
    const account=await readAccount(value.access_token);
    if(!account)throw new AccountError(401,'sign_in_required');
    const headers=new Headers({Location:afterLogin(loginNext(url,request),account.role),'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
    for(const c of sessionCookies(value))headers.append('Set-Cookie',c);
    return new Response(null,{status:303,headers});
   }
   return await accepted(value);
  }
  if(path==='refresh'){
   const refresh=cookieValue(request,COOKIE_REFRESH);if(!/^[A-Za-z0-9_-]{1,1024}$/.test(refresh))throw new AccountError(401,'sign_in_required');
   const value=await upstream('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:refresh}});return await accepted(value);
  }
  if(path==='logout'){
   if(data.expectedSubject!==undefined){
    if(typeof data.expectedSubject!=='string'||!data.expectedSubject||data.expectedSubject.length>128)throw new AccountError(400,'invalid_expected_subject');
    const current=await accountFromRequest(request);
    if(!current)throw new AccountError(401,'sign_in_required');
    if(current.id!==data.expectedSubject)throw new AccountError(409,'account_changed');
   }
   let access=cookieValue(request,COOKIE_ACCESS),refresh=cookieValue(request,COOKIE_REFRESH);
   if(access||refresh){
    try{await upstream('/auth/v1/logout?scope=local',{token:access,body:{}});}catch(error){
     if(error.status!==401)throw error;
     if(refresh){
      try{const value=await upstream('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:refresh}});access=value.access_token;}catch(error){if(error.status!==400&&error.status!==401)throw error;access='';}
      if(access)await upstream('/auth/v1/logout?scope=local',{token:access,body:{}});
     }
    }
   }
   const response=reply({authenticated:false},200,[...clearAccountCookies(),clearCMSCookie()]);
   if(formLogout){response.headers.set('Location','/pages/account.html');return new Response(null,{status:303,headers:response.headers});}
   return response;
  }
  if(path==='google-link'){
   if(data.expectedSubject===undefined)throw new AccountError(400,'invalid_expected_subject');
   const {account,user,settings}=await googleContext(request,data.expectedSubject);
   if(googleProviders(user).includes('google'))return reply({connected:true});
   if(settings.external?.google!==true)throw new AccountError(409,'google_not_configured');
   const value=await newFlow('google-link');
   Object.assign(value.flow,{subject:account.id,origin:url.origin});
   const target=await authorizeGoogleLink(request,{challenge:value.challenge,redirectTo:flowRedirect(request,value.flow)});
   return reply({url:target},200,[cookie(COOKIE_FLOW,encode(value.flow),600)]);
  }
  if(path==='signup'||path==='resend'||path==='recover'){
   if(!email(data.email))throw new AccountError(400,'invalid_email');
   const value=await newFlow(path==='recover'?'recovery':'signup');
   const body={email:data.email.trim().toLowerCase(),code_challenge:value.challenge,code_challenge_method:'s256'};
   if(path==='resend'){
    value.flow.next=accountNext(data.next);
    value.cookie=cookie(COOKIE_FLOW,encode(value.flow),600);
    body.type='signup';
   }
   if(path==='signup'){
    value.flow.next=accountNext(data.next);
    value.cookie=cookie(COOKIE_FLOW,encode(value.flow),600);
    if(!validPassword(data.password)||typeof data.username!=='string'||!/^[a-z0-9_.-]{3,64}$/.test(data.username)||typeof data.name!=='string'||!data.name.trim()||data.name.length>100)throw new AccountError(400,'invalid_signup');
    if(data.passwordConfirm!==undefined&&data.passwordConfirm!==data.password)throw new AccountError(400,'password_mismatch');
    const enrollment=['/intmed/',INTMED_DOCUMENT_ENTRY].includes(value.flow.next)||data.degree!==undefined?intmedEnrollment(data):{};
    Object.assign(body,{password:data.password,data:{app:'gerami',username:data.username,fullName:data.name.trim(),...enrollment}});
   }
   const result=await upstream('/auth/v1/'+path+'?redirect_to='+encodeURIComponent(flowRedirect(request,value.flow)),{body});
   if(path==='signup'&&result.access_token)return await accepted(result);
   return reply({confirmationRequired:true},200,[value.cookie]);
  }
  if(path==='password'){
   if(!validPassword(data.password))throw new AccountError(400,'weak_password');
   const token=cookieValue(request,COOKIE_ACCESS);if(!await readAccount(token))throw new AccountError(401,'sign_in_required');
   await upstream('/auth/v1/user',{token,method:'PUT',body:{password:data.password}});return reply({saved:true});
  }
  return reply({error:'not_found'},404);
 }catch(error){
  if(formLogin)return formError(error,loginNext(url,request));
  const status=error instanceof AccountError?error.status:503;
  if(path==='callback'){
   const linkErrors=['google_link_cancelled','google_identity_in_use','account_changed','sign_in_required','google_link_failed'];
   const outcome=googleCallback?(linkErrors.includes(error.message)?error.message:status===503?'account_unavailable':'invalid_callback'):status===503?'account_unavailable':'invalid_callback';
   const headers=new Headers({'Location':'/pages/account.html?'+(googleCallback?'google_error=':'error=')+outcome,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
   headers.append('Set-Cookie',cookie(COOKIE_FLOW,'',0));return new Response(null,{status:303,headers});
  }
  if((path==='signup'||path==='resend')&&status===429)return reply({error:'signup_rate_limited'},429);
  if(path==='recover'&&status===429)return reply({error:'recovery_rate_limited'},429);
  return reply({error:error instanceof AccountError?error.message:'account_unavailable'},path==='session'&&(status===400||status===401)?401:status,path==='callback'?[cookie(COOKIE_FLOW,'',0)]:[]);
 }
}
