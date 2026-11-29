// Parent supplies the shared account transport and live account getter. This
// panel never receives access/refresh tokens or writes to browser storage.
export function initGoogleConnection(host,{accountAPI,getAccount,navigate=url=>location.assign(url),watchAccount=true}={}){
 if(!host||typeof accountAPI!=='function'||typeof getAccount!=='function')throw new TypeError('Google connection requires a host, accountAPI and getAccount');
 const doc=host.ownerDocument,root=doc.documentElement;
 const text=(fa,en)=>root.lang==='en'?en:fa;
 const title=doc.createElement('h3'),status=doc.createElement('p'),note=doc.createElement('p'),button=doc.createElement('button');
 button.type='button';button.className='button button-secondary';status.className='account-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 note.className='account-small';
 host.replaceChildren(title,status,note,button);
 let result=null,error='',loading=false,generation=0,destroyed=false;
 const messages={
  google_not_configured:['اتصال گوگل هنوز توسط مدیر سایت فعال نشده است.','Google connection has not been enabled by the site administrator.'],
  google_linking_disabled:['اتصال حساب در سرویس ورود هنوز فعال نشده است؛ مدیر سایت باید اتصال دستی هویت را فعال کند.','Account linking is not enabled in the sign-in service. The administrator must enable manual identity linking.'],
  google_identity_in_use:['این حساب گوگل به حساب دیگری متصل است. از حساب گوگل دیگری استفاده کنید.','This Google identity is already linked to another account. Choose another Google account.'],
  google_link_cancelled:['اتصال گوگل لغو شد. می‌توانید دوباره تلاش کنید.','Google connection was cancelled. You can try again.'],
  account_changed:['حساب فعال تغییر کرده است. این صفحه را دوباره باز کنید.','The active account changed. Reopen this page.'],
  sign_in_required:['برای اتصال گوگل، ابتدا دوباره به حساب سایت وارد شوید.','Sign in to your website account again to connect Google.'],
  invalid_callback:['لینک اتصال منقضی یا نامعتبر است. اتصال را دوباره شروع کنید.','The connection link expired or is invalid. Start again.'],
  google_link_failed:['اتصال گوگل تأیید نشد. دوباره تلاش کنید.','Google connection was not confirmed. Please try again.'],
  too_many_attempts:['تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره امتحان کنید.','Too many attempts. Please try again later.'],
  account_unavailable:['سرویس حساب پاسخ نداد. برای بررسی دوباره دکمه را بزنید.','The account service did not respond. Use the button to check again.']
 };
 function render(){
  if(destroyed)return;
  title.textContent=text('اتصال به گوگل','Google connection');
  note.textContent=text('این اتصال فقط هویت حساب شما را به گوگل متصل می‌کند و مجوز نوشتن در Google Calendar نمی‌دهد. افزودن برنامه با لینک تقویم یا فایل ICS مستقل از این اتصال است.','This connects your account identity to Google. It does not grant permission to write to Google Calendar. Calendar links and ICS files work independently.');
  const connected=result?.connected===true;
  status.textContent=error?text(...(messages[error]||messages.account_unavailable)):loading?text('در حال بررسی اتصال…','Checking connection…'):connected?text('حساب گوگل به همین حساب سایت متصل است.','Google is connected to this website account.'):result?.googleConfigured===false?text(...messages.google_not_configured):text('حساب گوگل متصل نیست.','Google is not connected.');
  status.dataset.kind=error?'error':connected?'success':'pending';
  button.textContent=error?text('بررسی دوباره','Check again'):text('اتصال حساب گوگل','Connect Google account');
  button.hidden=connected&&!error;
  button.disabled=loading||!getAccount()||(!error&&result?.googleConfigured===false);
 }
 async function refresh(){
  const current=getAccount(),ticket=++generation;
  result=null;error='';loading=!!current;host.hidden=!current;render();
  if(!current)return;
  try{
   const value=await accountAPI('google-connection?expectedSubject='+encodeURIComponent(current.id));
   if(destroyed||ticket!==generation)return;
   if(getAccount()?.id!==current.id){error='account_changed';return;}
   result=value;
  }catch(reason){if(!destroyed&&ticket===generation)error=reason?.message||'account_unavailable';}
  finally{if(!destroyed&&ticket===generation){loading=false;render();}}
 }
 async function connect(){
  if(loading)return;
  if(error){await refresh();return;}
  const current=getAccount();if(!current){error='sign_in_required';render();return;}
  const ticket=++generation;loading=true;render();
  try{
   const value=await accountAPI('google-link',{expectedSubject:current.id});
   if(destroyed||ticket!==generation)return;
   if(getAccount()?.id!==current.id){error='account_changed';return;}
   if(value.connected===true){await refresh();return;}
   const target=new URL(value.url);
   if(target.origin!=='https://accounts.google.com'||target.username||target.password||target.hash)throw new Error('account_unavailable');
   navigate(target.href);
  }catch(reason){if(!destroyed&&ticket===generation)error=reason?.message||'account_unavailable';}
  finally{if(!destroyed&&ticket===generation){loading=false;render();}}
 }
 button.addEventListener('click',connect);
 const observer=new MutationObserver(render);observer.observe(root,{attributes:true,attributeFilter:['lang']});
 const changed=()=>{void refresh();};if(watchAccount)globalThis.addEventListener('account:changed',changed);
 void refresh().then(()=>{
  const callbackError=new URLSearchParams(location.search).get('google_error');
  if(!destroyed&&callbackError&&messages[callbackError]){error=callbackError;render();}
 });
 return {refresh,destroy(){destroyed=true;generation++;observer.disconnect();button.removeEventListener('click',connect);globalThis.removeEventListener('account:changed',changed);host.replaceChildren();}};
}
