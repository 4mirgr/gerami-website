import {AccountError} from './account.mjs';
import {readIntmedEntry} from './intmed-bridge.mjs';

export const INTMED_DOCUMENT_ENTRY='/intmed/?connection=document';

export async function intmedDocumentEntry(request,next){
 const page=await next();
 if(!page.ok||!/^text\/html\b/i.test(page.headers.get('Content-Type')||''))return page;

 let entry;
 try{
  const verified=await readIntmedEntry(request);
  if(verified.authenticated){
   const {id,email,sessionStartedAt}=verified.account;
   entry={authenticated:true,account:{id,email,sessionStartedAt},profile:verified.profile};
  }else{
   entry={authenticated:false};
  }
 }catch(error){
  if(error instanceof AccountError&&[400,401].includes(error.status))entry={authenticated:false};
  else if(error instanceof AccountError&&error.status===403)entry={error:'intmed_access_pending',status:403};
  else entry={error:'account_unavailable',status:503};
 }

 const json=JSON.stringify(entry).replaceAll('<','\\u003c');
 const marker='<script type="application/json" id="intmed-document-entry">'+json+'</script>';
 const html=await page.text();
 // IntMed's published HTML omits the optional head tags. Place the verified
 // marker immediately before the script descriptor added by the build adapter.
 const descriptor='<script type="application/json" id="intmed-shared-scripts">';
 const index=html.indexOf(descriptor);
 if(index<0||index!==html.lastIndexOf(descriptor)||html.includes('id="intmed-document-entry"')){
  return new Response('IntMed entry unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
 }
 const headers=new Headers(page.headers);
 for(const name of ['Content-Length','Content-Encoding','ETag','Last-Modified','Access-Control-Allow-Origin','Access-Control-Allow-Credentials'])headers.delete(name);
 headers.set('Cache-Control','private, no-store');
 headers.set('CDN-Cache-Control','no-store');
 headers.append('Vary','Cookie');
 headers.set('Referrer-Policy','no-referrer');
 headers.set('X-Robots-Tag','noindex, nofollow');
 return new Response(html.slice(0,index)+marker+html.slice(index),{status:entry.status||200,headers});
}
