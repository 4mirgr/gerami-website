import {accountFromRequest,safeNext} from '../server/account.mjs';
import {handleAccountRequest} from './api/account/[[path]].js';
import {resolveEducationAccess} from '../server/education-access.mjs';
import {echoCineRange} from '../server/echo-cine-range.mjs';
import {INTMED_DOCUMENT_ENTRY,intmedDocumentEntry} from '../server/intmed-document-entry.mjs';
import {isMainSiteDocument,maintenanceResponse} from '../server/site-maintenance.mjs';
const publicEntry=new Set(['/admin/login','/admin/login.html','/admin/login.mjs','/admin/login.css','/admin/github-session.mjs']);
const protectedPath=path=>/^\/(?:admin|dash)(?:\/|$)/i.test(path);
export async function onRequest({request,env,next}){
 const url=new URL(request.url);let decoded=url.pathname;
 // Repair only the published legacy production entry, never preview hosts or
 // credential POSTs. An explicit empty fragment prevents token inheritance.
 if(url.hostname==='gerami-website.pages.dev'&&['GET','HEAD'].includes(request.method)&&/^\/(?:intmed(?:\/|\/index(?:\.html)?)?|pages\/account(?:\.html)?\/?)$/.test(url.pathname)){
  const accountEntry=url.pathname.startsWith('/pages/account');
  const target=new URL(accountEntry?'/pages/account.html':'/intmed/','https://drgerami-md.ir');
  if(accountEntry){if(url.searchParams.has('next'))target.searchParams.set('next',safeNext(url.searchParams.get('next')));const mode=url.searchParams.get('mode');if(['login','signup','recover'].includes(mode))target.searchParams.set('mode',mode);}
  return new Response(null,{status:302,headers:{Location:target.href+'#','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }

 if(request.method==='GET'&&url.pathname+url.search===INTMED_DOCUMENT_ENTRY){
  return intmedDocumentEntry(request,next);
 }

 // Native password submissions retain the account page's return destination, even without JavaScript.
 if(request.method==='POST'&&['/pages/account','/pages/account.html'].includes(url.pathname)){
  return handleAccountRequest(request,'login');
 }
 if(['/pages/projects','/pages/projects/','/pages/projects.html'].includes(url.pathname)&&['GET','HEAD'].includes(request.method)){
  return new Response(null,{status:308,headers:{Location:'/projects'+url.search}});
 }
 if(url.pathname==='/aus'&&['GET','HEAD'].includes(request.method)&&env.ASSETS?.fetch){
  const entry=new Request(new URL('/aus/',url),{method:request.method});
  return env.ASSETS.fetch(entry);
 }
 try{for(let i=0;i<3&&decoded.includes('%');i++)decoded=decodeURIComponent(decoded);}catch{return new Response('Invalid path',{status:400});}
 if(decoded.includes('%'))return new Response('Invalid path',{status:400,headers:{'Cache-Control':'no-store'}});
 const normalized=new URL(url.origin+decoded.replaceAll('\\','/').replace(/\/{2,}/g,'/')).pathname;
 if(/^\/echo(?:\/|$)/i.test(url.pathname)||/^\/echo(?:\/|$)/i.test(normalized)){
  const headers=new Headers({'Cache-Control':'private, no-store','Vary':'Cookie','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Type':'text/plain; charset=utf-8'});
  if(url.pathname!==normalized||!/^\/echo(?:\/|$)/.test(url.pathname))return new Response('Invalid path',{status:400,headers});
  let account,allowed=false;
  try{account=await accountFromRequest(request);allowed=await resolveEducationAccess(account,'echo');}catch(error){
   if(![400,401,403].includes(error.status))return new Response('Account service unavailable',{status:503,headers});
  }
  const entry=['/echo','/echo/','/echo/index','/echo/index.html'].includes(normalized);
  if(!account){
   if(entry){headers.set('Location','/pages/account.html?next=%2Fecho%2F');return new Response(null,{status:302,headers});}
   return new Response('Sign in required',{status:401,headers});
  }
  if(!allowed)return new Response('Module access required',{status:403,headers});
  if(entry&&normalized!=='/echo/'){headers.set('Location','/echo/'+url.search);return new Response(null,{status:308,headers});}
  const response=await next(),privateHeaders=new Headers(response.headers);
  for(const [name,value] of headers){
   if(name==='content-type')continue;
   if(name==='vary')privateHeaders.append(name,value);else privateHeaders.set(name,value);
  }
  if(/^\/echo\/media\/[a-z0-9-]+\.(?:mp4|webm)$/.test(normalized)){
   const partial=await echoCineRange(request,response,privateHeaders);
   if(partial)return partial;
  }
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers:privateHeaders});
 }
 if(/^\/ventilator(?:\/|$)/i.test(normalized)){
  if(url.pathname!==normalized||!/^\/ventilator(?:\/|$)/.test(url.pathname))return new Response('Invalid path',{status:400,headers:{'Cache-Control':'no-store'}});
  const destination='/respiratory'+normalized+url.search;
  return new Response(null,{status:308,headers:{Location:destination,'Cache-Control':'no-store'}});
 }
 if(/^\/respiratory\/ventilator(?:\/|$)/i.test(normalized)){
  const headers=new Headers({'Cache-Control':'private, no-store','Vary':'Cookie','X-Robots-Tag':'noindex, nofollow'});
  if(url.pathname!==normalized||!/^\/respiratory\/ventilator(?:\/|$)/.test(url.pathname))return new Response('Invalid path',{status:400,headers});
  // Installed browsers fetch manifest and launcher art without account cookies.
  if(/^\/respiratory\/ventilator\/manifest(?:\.en)?\.webmanifest$/.test(normalized)||/^\/respiratory\/ventilator\/assets\/[a-zA-Z0-9.-]+\.(?:png|webp|woff2)$/.test(normalized))return next();
  let account;
  try{account=await accountFromRequest(request);}catch(error){
   if(error.status!==400&&error.status!==401&&error.status!==403)return new Response('Account service unavailable',{status:503,headers});
  }
  if(!account){
   if(['/respiratory/ventilator','/respiratory/ventilator/','/respiratory/ventilator/index','/respiratory/ventilator/index.html'].includes(normalized)){
    headers.set('Location','/pages/account.html?next=%2Frespiratory%2Fventilator%2F');
    return new Response(null,{status:302,headers});
   }
   return new Response('Sign in required',{status:401,headers});
  }
  const response=await next(),privateHeaders=new Headers(response.headers);
  for(const [name,value] of headers)privateHeaders.set(name,value);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers:privateHeaders});
 }
 const isAdminPath=protectedPath(url.pathname)||protectedPath(normalized);
 const publicDocument=['GET','HEAD'].includes(request.method)&&isMainSiteDocument(normalized);
 const studioPreview=publicDocument&&url.searchParams.get('studio-preview')==='1';
 if(!isAdminPath&&!studioPreview)return publicDocument?maintenanceResponse(request.method):next();
 if(isAdminPath&&(url.pathname!==normalized||/%|\\|\/\//.test(url.pathname)||!/^\/(?:admin|dash)(?:\/|$)/.test(url.pathname)))return new Response('Invalid path',{status:400,headers:{'Cache-Control':'no-store'}});
 if(['/admin/login','/admin/login.html'].includes(url.pathname))return new Response(null,{status:302,headers:{Location:'/pages/account.html?next=%2Fadmin%2F','Cache-Control':'no-store'}});
 if(publicEntry.has(url.pathname))return next();
 const denialHeaders={'Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow','Referrer-Policy':'no-referrer'};
 let administrator=false;
 try{administrator=(await accountFromRequest(request))?.role==='admin';}catch(error){
  if(![400,401,403].includes(error.status)){
   const limited=error.status===429;
   return new Response(limited?'تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.':'اتصال به سرویس حساب برقرار نشد. دوباره تلاش کنید.',{status:limited?429:503,headers:{...denialHeaders,'Content-Type':'text/plain; charset=utf-8'}});
  }
 }
 if(!administrator){
  if(studioPreview)return maintenanceResponse(request.method);
  if(['GET','HEAD'].includes(request.method)&&(request.headers.get('Accept')||'').includes('text/html')){
   const destination=url.pathname==='/admin/'&&url.searchParams.get('section')==='github-token-connect'?'/admin/#github-token-connect':'/admin/';
   return new Response(null,{status:302,headers:{...denialHeaders,Location:'/pages/account.html?'+new URLSearchParams({next:destination})}});
  }
  return new Response(JSON.stringify({error:'sign_in_required'}),{status:401,headers:{...denialHeaders,'Content-Type':'application/json'}});
 }
 if(/^\/admin\/editor\/?$/.test(url.pathname))return new Response(null,{status:302,headers:{Location:'/admin/#pages','Cache-Control':'no-store'}});
 const result=await next(),headers=new Headers(result.headers);
 headers.set('Cache-Control','private, no-store');headers.set('X-Robots-Tag','noindex,nofollow');headers.set('Referrer-Policy','no-referrer');headers.append('Vary','Cookie');
 return new Response(result.body,{status:result.status,headers});
}
