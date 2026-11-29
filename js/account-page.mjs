import {accountAPI,getSession,changed,signOut,syncOfflineEducation} from './account-client.mjs';
import {initGoogleConnection} from './google-connection.mjs';
import {initIntmedEnrollment} from './intmed-enrollment.mjs';
const root=document.documentElement,status=document.querySelector('#account-status'),forms=document.querySelector('#account-forms'),profile=document.querySelector('#account-profile');
let account=null,mode='login',busy=false,googleEnabled=false,sessionUnavailable=false;
const googleButton=document.querySelector('#google-signin'),googleNote=document.querySelector('#google-note');
const googleSettings=document.querySelector('#google-settings');
let googleConnection=null,googleConnectionSubject=null;
function renderGoogleConnection(){
 if(!googleSettings.open||!account)return;
 if(!googleConnection){
  googleConnectionSubject=account.id;
  googleConnection=initGoogleConnection(document.querySelector('#google-connection-settings'),{accountAPI,getAccount:()=>account,watchAccount:false});
 }else if(googleConnectionSubject!==account.id){
  googleConnectionSubject=account.id;void googleConnection.refresh();
 }
}
googleSettings.addEventListener('toggle',renderGoogleConnection);
const t=(fa,en)=>root.lang==='en'?en:fa;
const rawNext=new URLSearchParams(location.search).get('next');
const adminSections=/^#(?:dashboard|pages|auto-posts|github-token-connect)$/;
const nextDestination=rawNext==='/admin/'&&adminSections.test(location.hash)?rawNext+location.hash:rawNext;
const adminEntry=nextDestination==='/admin/'||(nextDestination?.startsWith('/admin/#')&&adminSections.test(nextDestination.slice('/admin/'.length)));
const ventilatorEntry=['/ventilator/','/respiratory/ventilator/'].includes(nextDestination);
const educationDestination=ventilatorEntry?'/respiratory/ventilator/':['/echo','/echo/'].includes(nextDestination)?'/echo/':['/intmed','/intmed/'].includes(nextDestination)?'/intmed/':null;
if(educationDestination==='/intmed/')initIntmedEnrollment(document.querySelector('#intmed-signup-enrollment'));
if(educationDestination){
 const badge=document.querySelector('#ventilator-identity');
 const image=badge.querySelector('img');
 const name=educationDestination==='/echo/'?'EchoLab':educationDestination==='/intmed/'?'IntMed':'Ventilator';
 image.src=educationDestination==='/echo/'?'/assets/identity/echo-emblem.svg':educationDestination==='/intmed/'?'/assets/identity/intmed-project-icon.webp':image.dataset.icon;
 badge.querySelector('strong').textContent=name;
 badge.hidden=false;
 const intro=document.querySelector('.account-intro');
 intro.dataset.fa='برای ورود به '+name+' از حساب همین سایت استفاده کنید یا حساب بسازید.';
 intro.dataset.en='Sign in with your website account or create one to open '+name+'.';
 intro.textContent=t(intro.dataset.fa,intro.dataset.en);
}
const errors={
 account_unavailable:['سرویس حساب پاسخ نداد. دوباره تلاش کنید.','The account service did not respond. Please retry.'],
 account_rejected:['اطلاعات ورود یا تأیید معتبر نیست.','The credentials or confirmation are not valid.'],
 email_not_confirmed:['ابتدا ایمیل حساب را تأیید کنید.','Please confirm your email first.'],
 too_many_attempts:['تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره امتحان کنید.','Too many attempts. Please try again later.'],
 google_not_configured:['ورود گوگل هنوز فعال نشده است. از نام کاربری یا ایمیل و رمز استفاده کنید.','Google sign-in is not enabled yet. Use your username or email and password.'],
 invalid_signup:['نام کاربری باید ۳ تا ۶۴ حرف لاتین، عدد یا . _ - و رمز حداقل ۱۲ کاراکتر باشد.','Use a 3–64 character username (letters, digits, . _ -) and a password of at least 12 characters.'],
 invalid_intmed_degree:['نقش آموزشی را انتخاب کنید؛ رزیدنت‌ها باید سال یک تا چهار را مشخص کنند.','Choose your learning role. Residents must select year 1–4.'],
 invalid_intmed_specialty:['نام رشته معتبر را در ۲ تا ۱۲۰ نویسه وارد کنید؛ برای سایر الزامی است.','Enter a valid field of study using 2–120 characters. This is required for Other.'],
 weak_password:['یک رمز قوی با حداقل ۱۲ کاراکتر انتخاب کنید.','Choose a strong password with at least 12 characters.'],
 invalid_email:['ایمیل معتبر وارد کنید.','Enter a valid email address.'],
 invalid_callback:['لینک ورود منقضی یا نامعتبر است؛ دوباره وارد شوید.','The sign-in link expired or is invalid. Please sign in again.']
};
function setStatus(fa='',en=''){
 status.dataset.fa=fa;status.dataset.en=en;status.textContent=t(fa,en);
}
function message(error){const text=errors[error?.message]||errors.account_unavailable;setStatus(...text);status.dataset.kind='error';}
function render(){
 forms.hidden=!!account;profile.hidden=!account;
 if(!account&&googleConnection&&googleConnectionSubject!==null){googleConnectionSubject=null;void googleConnection.refresh();}
 renderGoogleConnection();
 const guestTitle=document.querySelector('#guest-title');
 const titles={login:['ورود به حساب','Sign in'],signup:['ساخت حساب','Create account'],recover:['بازیابی رمز عبور','Reset password']};
 [guestTitle.dataset.fa,guestTitle.dataset.en]=titles[mode];
 guestTitle.textContent=t(...titles[mode]);
 guestTitle.hidden=!!account;
 document.querySelector('.account-intro').hidden=!!account||mode!=='login';
 document.querySelector('#account-social').hidden=mode==='recover';
 document.querySelector('.account-tabs').setAttribute('aria-label',t('گزینه‌های حساب','Account options'));
 document.querySelector('#account-retry').hidden=!sessionUnavailable&&(!!account||googleEnabled);
 document.querySelector('#profile-name').hidden=!account;
 document.querySelector('#profile-role').hidden=!account;
 if(account){
  document.querySelector('#profile-name').textContent=account.name||account.username||account.email;
  document.querySelector('#profile-email').textContent=account.email;
  document.querySelector('#profile-username').textContent=account.username;
  document.querySelector('#profile-role').textContent=account.role==='admin'?t('مدیر','Administrator'):account.role==='secretary'?t('منشی','Secretary'):t('کاربر','User');
  const managerLink=document.querySelector('.account-actions [data-manager-only]');
  managerLink.hidden=account.role!=='admin';
  managerLink.href=adminEntry?nextDestination:'/admin/';
  const params=new URLSearchParams(location.search),next=params.get('next'),continueLink=document.querySelector('#account-continue');
  continueLink.hidden=!(educationDestination||/^\/(?:dash|clinic)\/(?:portal\/)?$/.test(next||''))||params.has('reauth');
  if(!continueLink.hidden)continueLink.href=educationDestination||(next.startsWith('/clinic/')?(['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/'):next);
  if(new URLSearchParams(location.search).has('reset'))document.querySelector('#password-settings').open=true;
 }
 document.querySelectorAll('[data-account-form]').forEach(el=>el.hidden=el.dataset.accountForm!==mode);
 document.querySelectorAll('[data-account-mode]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.accountMode===mode)));
}
document.querySelectorAll('[data-account-mode]').forEach(button=>button.addEventListener('click',()=>{mode=button.dataset.accountMode;setStatus();render();}));
async function action(task){
 if(busy)return;busy=true;setStatus('در حال بررسی…','Working…');status.dataset.kind='pending';
 const buttons=[...document.querySelectorAll('#account-forms button:not(:disabled),#account-profile button:not(:disabled),#account-retry:not(:disabled)')];buttons.forEach(el=>el.disabled=true);
 try{await task();}catch(error){message(error);}finally{busy=false;buttons.forEach(el=>el.disabled=false);googleButton.disabled=!googleEnabled;}
}
for(const form of document.querySelectorAll('form[data-account-form]'))form.addEventListener('submit',event=>{
 event.preventDefault();action(async()=>{
  const data=Object.fromEntries(new FormData(form)),result=await accountAPI(form.dataset.accountForm,form.dataset.accountForm==='signup'&&educationDestination?{...data,next:educationDestination}:data);
  form.querySelectorAll('input[type=password]').forEach(el=>el.value='');
  if(result.authenticated){account=result.account;await syncOfflineEducation(account);changed(account);setStatus();render();
   const next=nextDestination;if(/^\/clinic\/(?:portal\/)?$/.test(next||''))location.assign(['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/');else if(educationDestination)location.assign(educationDestination);else if((account.role==='admin'&&adminEntry)||/^\/dash\/(?:portal\/)?$/.test(next||'')||/^\/articles\/(?:[a-z0-9-]+\/){1,3}#discussion$/.test(next||''))location.assign(next);else location.assign('/');
  }else{setStatus('ایمیل و پوشه اسپم را بررسی کنید. لینک تأیید را در همین مرورگر و ظرف ۱۰ دقیقه باز کنید؛ سپس وارد شوید.','Check your email and spam folder. Open the confirmation link in this browser within 10 minutes, then sign in.');status.dataset.kind='success';}
 });
});
googleButton.addEventListener('click',()=>action(async()=>{
 const result=await accountAPI('google',{next:nextDestination||'/'});location.assign(result.url);
}));
document.querySelector('#account-logout').addEventListener('click',()=>action(async()=>{await signOut();account=null;setStatus('از حساب خارج شدید.','Signed out.');render();}));
document.querySelector('#password-form').addEventListener('submit',event=>{event.preventDefault();const form=event.currentTarget;action(async()=>{
 const data=Object.fromEntries(new FormData(form));await accountAPI('password',data);form.reset();setStatus('رمز ذخیره شد.','Password saved.');status.dataset.kind='success';
});});
document.querySelector('#account-retry').addEventListener('click',()=>action(async()=>{account=await getSession();sessionUnavailable=false;setStatus();render();await checkProviders();}));
new MutationObserver(render).observe(root,{attributes:true,attributeFilter:['lang']});
addEventListener('account:changed',event=>{account=event.detail;render();});
async function initialize(){
 const providerCheck=checkProviders();
 try{
 account=await getSession();render();
 const params=new URLSearchParams(location.search);
 if(account&&(params.has('google')||params.has('google_error'))){googleSettings.open=true;renderGoogleConnection();}
 if(params.has('logout')&&account)setStatus('برای خروج، دکمه خروج از حساب را بزنید.','Use Sign out to end your session.');
 if(params.has('reauth')&&account)setStatus('برای ادامه، از حساب خارج شوید و دوباره وارد شوید.','To continue, sign out and sign in again.');
 if(['invalid_callback','account_unavailable'].includes(params.get('error')))message({message:params.get('error')});
 if(account?.role==='admin'&&adminEntry&&!['reset','error','reauth','logout'].some(key=>params.has(key))){location.replace(nextDestination);return;}
 if(account&&educationDestination&&!['reset','error','reauth','logout'].some(key=>params.has(key)))location.replace(educationDestination);
 if(account&&/^\/clinic\/(?:portal\/)?$/.test(params.get('next')||'')&&!['error','reauth','logout'].some(key=>params.has(key)))location.replace(['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/');
}catch(error){sessionUnavailable=true;message(error);}
await providerCheck;
}
async function checkProviders(){
 const providers=await accountAPI('providers').catch(()=>null);
 googleEnabled=providers?.google===true;
 googleButton.disabled=busy||!googleEnabled;
 googleNote.hidden=googleEnabled;
 document.querySelector('#account-retry').hidden=!sessionUnavailable&&(!!account||googleEnabled);
 googleNote.dataset.fa=providers?'ورود با گوگل فعلا غیرفعال است. با رمز عبور وارد شوید.':'وضعیت ورود با گوگل در دسترس نیست. اتصال را دوباره بررسی کنید.';
 googleNote.dataset.en=providers?'Google sign-in is currently unavailable. Use your password.':'Google sign-in status is unavailable. Check the connection again.';
 googleNote.textContent=t(googleNote.dataset.fa,googleNote.dataset.en);
 if(googleEnabled)googleButton.removeAttribute('aria-describedby');
 else googleButton.setAttribute('aria-describedby','google-note');
}
initialize();
