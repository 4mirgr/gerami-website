import {accountAPI,getSession,changed,signOut} from './account-client.mjs';
import {initGoogleConnection} from './google-connection.mjs';
import {initIntmedEnrollment} from './intmed-enrollment.mjs';
// Capture the credential into module-private memory, then remove it before
// session checks, rendering or any automatic destination navigation.
let [recoveryPending,recoveryHash]=(()=>{
 const fragment=new URLSearchParams(location.hash.slice(1));
 const pending=new URLSearchParams(location.search).get('recovery')==='confirm'||fragment.has('token_hash');
 const hash=pending&&location.hash.length<=140&&fragment.getAll('token_hash').length===1&&/^(?:pkce_)?(?:[a-f0-9]{56}|[a-f0-9]{64})$/.test(fragment.get('token_hash')||'')?fragment.get('token_hash'):'';
 if(pending&&location.hash)history.replaceState(null,'',location.pathname+location.search);
 return [pending,hash];
})();
const root=document.documentElement,status=document.querySelector('#account-status'),forms=document.querySelector('#account-forms'),profile=document.querySelector('#account-profile');
let account=null,mode=recoveryPending?'recover':'login',busy=false,googleEnabled=false,sessionUnavailable=false;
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
const recoveryPanel=document.createElement('section');recoveryPanel.id='recovery-confirmation';recoveryPanel.hidden=!recoveryPending;
const recoveryNote=document.createElement('p');
recoveryNote.dataset.fa='برای بازیابی رمز حساب این ایمیل، دکمه تایید را بزنید. اگر ایمیل را درخواست نکرده‌اید، این صفحه را ببندید.';
recoveryNote.dataset.en='To reset the password for this email account, select Confirm. If you did not request this email, close this page.';
const recoveryButton=document.createElement('button');recoveryButton.type='button';recoveryButton.id='recovery-confirm';recoveryButton.className='button';
recoveryButton.dataset.fa='تایید بازیابی رمز';recoveryButton.dataset.en='Confirm password reset';recoveryButton.disabled=!recoveryHash;
const recoveryAgain=document.createElement('button');recoveryAgain.type='button';recoveryAgain.id='recovery-request-again';recoveryAgain.className='button button-secondary';
recoveryAgain.dataset.fa='درخواست لینک بازیابی جدید';recoveryAgain.dataset.en='Request a new reset link';
const recoveryActions=document.createElement('div');recoveryActions.className='account-actions';recoveryActions.append(recoveryButton,recoveryAgain);
recoveryPanel.append(recoveryNote,recoveryActions);forms.before(recoveryPanel);
recoveryAgain.addEventListener('click',()=>{recoveryHash='';recoveryPending=false;mode='recover';setStatus(...(account?errors.recovery_sign_out:['','']));render();});
recoveryButton.addEventListener('click',()=>action(async()=>{
 if(!recoveryHash)return;
 try{
  const result=await accountAPI('recovery-confirm',{token_hash:recoveryHash});
  recoveryHash='';recoveryPending=false;account=result.account;sessionUnavailable=false;
  const url=new URL(location.href);url.searchParams.delete('recovery');url.searchParams.set('reset','1');history.replaceState(null,'',url.pathname+url.search);
  changed(account);render();setStatus('اکنون رمز جدید را وارد و ذخیره کنید.','Enter and save your new password now.');status.dataset.kind='success';
  document.querySelector('#password-form [name=password]').focus();
 }catch(error){
  if(['invalid_recovery_link','recovery_link_expired','recovery_account_conflict'].includes(error.message)){recoveryHash='';recoveryButton.disabled=true;}
  throw error;
 }
}));

const rawNext=new URLSearchParams(location.search).get('next');
const adminSections=/^#(?:dashboard|pages|auto-posts|github-token-connect)$/;
const nextDestination=rawNext==='/admin/'&&adminSections.test(location.hash)?rawNext+location.hash:rawNext;
const adminEntry=nextDestination==='/admin/'||(nextDestination?.startsWith('/admin/#')&&adminSections.test(nextDestination.slice('/admin/'.length)));
const ventilatorEntry=['/ventilator/','/respiratory/ventilator/'].includes(nextDestination);
const intmedEntry=['/intmed','/intmed/','/intmed/?connection=document'].includes(nextDestination);
const intmedDestination=intmedEntry?(nextDestination==='/intmed'?'/intmed/':nextDestination):null;
const educationDestination=ventilatorEntry?'/respiratory/ventilator/':['/echo','/echo/'].includes(nextDestination)?'/echo/':intmedDestination;
initIntmedEnrollment(document.querySelector('#intmed-signup-enrollment'));
if(educationDestination){
 const badge=document.querySelector('#ventilator-identity');
 const image=badge.querySelector('img');
 const name=educationDestination==='/echo/'?'EchoLab':intmedEntry?'IntMed':'Ventilator';
 image.src=educationDestination==='/echo/'?'/assets/identity/echo-emblem.svg':intmedEntry?'/intmed/assets/logo.png':image.dataset.icon;
 if(intmedEntry)image.addEventListener('error',()=>{image.src='/assets/identity/intmed-project-icon.webp';},{once:true});
 document.querySelector('#account-wordmark').textContent=name;
 const returnLink=document.querySelector('#account-return');returnLink.href=educationDestination;returnLink.hidden=false;returnLink.dataset.fa='بازگشت به '+name;returnLink.dataset.en='Back to '+name;returnLink.textContent=t(returnLink.dataset.fa,returnLink.dataset.en);
 badge.querySelector('strong').textContent=name;
 badge.hidden=false;
 const intro=document.querySelector('.account-intro');
 intro.dataset.fa='برای ورود به '+name+' از حساب همین سایت استفاده کنید یا حساب بسازید.';
 intro.dataset.en='Sign in with your website account or create one to open '+name+'.';
 intro.textContent=t(intro.dataset.fa,intro.dataset.en);
}
document.querySelector('#account-card-language').addEventListener('click',()=>document.querySelector('[data-language-toggle]').click());
document.querySelector('#account-card-theme').addEventListener('click',()=>document.querySelector('[data-theme-toggle]').click());
const signupPassword=document.querySelector('[data-account-form=signup] [name=password]'),signupConfirmation=document.querySelector('[data-account-form=signup] [name=passwordConfirm]');
function confirmSignupPassword(){signupConfirmation.setCustomValidity(signupConfirmation.value&&signupConfirmation.value!==signupPassword.value?t('تکرار رمز عبور با رمز انتخابی یکسان نیست.','The passwords do not match.'):'');}
signupPassword.addEventListener('input',confirmSignupPassword);signupConfirmation.addEventListener('input',confirmSignupPassword);
new MutationObserver(confirmSignupPassword).observe(root,{attributes:true,attributeFilter:['lang']});
const errors={
 network_timeout:['زمان پاسخ شبکه تمام شد. دوباره تلاش کنید.','The network response timed out. Please try again.'],
 network_busy:['بررسی دیگری برای حساب در جریان است. دوباره تلاش کنید.','Another account check is still running. Please try again.'],
 network_challenge:['درخواست ورود در مسیر شبکه کامل نشد. از نشانی drgerami-md.ir دوباره تلاش کنید.','The network did not complete sign-in. Retry from drgerami-md.ir.'],
 account_unavailable:['سرویس حساب پاسخ نداد. دوباره تلاش کنید.','The account service did not respond. Please retry.'],
 account_rejected:['اطلاعات ورود یا تأیید معتبر نیست.','The credentials or confirmation are not valid.'],
 email_not_confirmed:['ابتدا ایمیل حساب را تأیید کنید.','Please confirm your email first.'],
 too_many_attempts:['تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره امتحان کنید.','Too many attempts. Please try again later.'],
 google_not_configured:['ورود گوگل هنوز فعال نشده است. از نام کاربری یا ایمیل و رمز استفاده کنید.','Google sign-in is not enabled yet. Use your username or email and password.'],
 invalid_signup:['نام کاربری باید ۳ تا ۶۴ حرف لاتین، عدد یا . _ - و رمز حداقل ۱۲ کاراکتر باشد.','Use a 3–64 character username (letters, digits, . _ -) and a password of at least 12 characters.'],
 invalid_intmed_degree:['نقش آموزشی را انتخاب کنید؛ رزیدنت‌ها باید سال یک تا چهار را مشخص کنند.','Choose your learning role. Residents must select year 1–4.'],
 invalid_profile_details:['استان، کد نظام پزشکی یا شماره دانشجویی و موبایل را بررسی کنید. این موارد اختیاری هستند.','Check your province, medical or student ID and mobile number. These fields are optional.'],
 password_mismatch:['تکرار رمز عبور با رمز انتخابی یکسان نیست.','The passwords do not match.'],
 invalid_intmed_specialty:['نام رشته معتبر را در ۲ تا ۱۲۰ نویسه وارد کنید؛ برای سایر الزامی است.','Enter a valid field of study using 2–120 characters. This is required for Other.'],
 weak_password:['یک رمز قوی با حداقل ۱۲ کاراکتر انتخاب کنید.','Choose a strong password with at least 12 characters.'],
 invalid_email:['ایمیل معتبر وارد کنید.','Enter a valid email address.'],
 invalid_recovery_link:['لینک بازیابی ناقص یا نامعتبر است. لینک جدید درخواست کنید.','This reset link is incomplete or invalid. Request a new reset link.'],
 recovery_link_expired:['لینک بازیابی منقضی شده یا قبلا استفاده شده است. لینک جدید درخواست کنید.','This reset link expired or was already used. Request a new reset link.'],
 recovery_account_conflict:['این مرورگر به حساب دیگری وارد شده است. ابتدا خارج شوید، سپس لینک بازیابی جدید درخواست کنید.','This browser is signed in to another account. Sign out, then request a new reset link.'],
 recovery_sign_out:['برای بازیابی حساب دیگر، ابتدا از حساب فعلی خارج شوید و سپس لینک جدید درخواست کنید.','To reset another account, sign out first, then request a new reset link.'],
 recovery_rate_limited:['ارسال ایمیل موقتا محدود شده است. کمی بعد دوباره لینک بازیابی درخواست کنید.','Reset email sending is temporarily limited. Wait a little, then request a new link.'],
 invalid_callback:['لینک ورود منقضی یا نامعتبر است؛ دوباره وارد شوید.','The sign-in link expired or is invalid. Please sign in again.']
};
function setStatus(fa='',en=''){
 status.dataset.fa=fa;status.dataset.en=en;status.textContent=t(fa,en);
}
function message(error){const text=errors[error?.message]||errors.account_unavailable;setStatus(...text);status.dataset.kind='error';}
function render(){
 document.body.dataset.accountState=account&&!recoveryPending?'profile':'guest';
 document.body.dataset.accountMode=mode;
 const themeButton=document.querySelector('#account-card-theme'),dark=root.dataset.theme==='dark';themeButton.textContent=dark?'☀︎':'☾';themeButton.setAttribute('aria-label',dark?t('فعال‌کردن حالت روز','Switch to day mode'):t('فعال‌کردن حالت شب','Switch to night mode'));themeButton.setAttribute('aria-pressed',String(dark));
 const returnLink=document.querySelector('#account-return');if(!returnLink.hidden)returnLink.textContent=t(returnLink.dataset.fa,returnLink.dataset.en);
 const languageButton=document.querySelector('#account-card-language');languageButton.textContent=t('English','فارسی');languageButton.setAttribute('aria-label',t('Switch to English','Switch to Persian'));
 forms.hidden=!!account||recoveryPending;profile.hidden=!account;
 recoveryPanel.hidden=!recoveryPending;
 for(const el of [recoveryNote,recoveryButton,recoveryAgain])el.textContent=t(el.dataset.fa,el.dataset.en);
 recoveryButton.disabled=busy||!recoveryHash;
 document.querySelector('#password-settings').hidden=recoveryPending;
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
  continueLink.hidden=recoveryPending||!(educationDestination||/^\/(?:dash|clinic)\/(?:portal\/)?$/.test(next||''))||params.has('reauth');
  if(!continueLink.hidden)continueLink.href=educationDestination||(next.startsWith('/clinic/')?(['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/'):next);
  if(new URLSearchParams(location.search).has('reset'))document.querySelector('#password-settings').open=true;
 }
 document.querySelectorAll('[data-account-form]').forEach(el=>el.hidden=el.dataset.accountForm!==mode);
 document.querySelectorAll('[data-account-mode]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.accountMode===mode)));
}
document.querySelectorAll('[data-account-mode]').forEach(button=>button.addEventListener('click',()=>{mode=button.dataset.accountMode;setStatus();render();}));
async function action(task){
 if(busy)return;busy=true;setStatus('در حال بررسی…','Working…');status.dataset.kind='pending';
 const buttons=[...document.querySelectorAll('#account-forms button:not(:disabled),#account-profile button:not(:disabled),#account-retry:not(:disabled),#recovery-confirmation button:not(:disabled)')];buttons.forEach(el=>el.disabled=true);
 try{await task();}catch(error){message(error);}finally{busy=false;buttons.forEach(el=>el.disabled=false);googleButton.disabled=!googleEnabled;recoveryButton.disabled=!recoveryHash;}
}
for(const form of document.querySelectorAll('form[data-account-form]'))form.addEventListener('submit',event=>{
 if(intmedDestination==='/intmed/?connection=document'&&form.dataset.accountForm==='login')return;
 event.preventDefault();action(async()=>{
  const data=Object.fromEntries(new FormData(form)),result=await accountAPI(form.dataset.accountForm,form.dataset.accountForm==='signup'&&educationDestination?{...data,next:educationDestination}:data);
  form.querySelectorAll('input[type=password]').forEach(el=>el.value='');
  if(result.authenticated){account=result.account;changed(account);setStatus();render();
   const next=nextDestination;if(/^\/clinic\/(?:portal\/)?$/.test(next||''))location.assign(['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/');else if(educationDestination)location.assign(educationDestination);else if((account.role==='admin'&&adminEntry)||/^\/dash\/(?:portal\/)?$/.test(next||'')||/^\/articles\/(?:[a-z0-9-]+\/){1,3}#discussion$/.test(next||''))location.assign(next);else location.assign('/');
  }else{if(form.dataset.accountForm==='recover')setStatus('اگر این ایمیل حساب داشته باشد، لینک بازیابی ارسال می‌شود. ایمیل و پوشه اسپم را بررسی کنید؛ لینک را باز کنید و بازیابی را تایید کنید.','If an account uses this email, a reset link will be sent. Check your email and spam folder, open the link and confirm the reset.');else setStatus('ایمیل و پوشه اسپم را بررسی کنید. لینک تأیید را در همین مرورگر و ظرف ۱۰ دقیقه باز کنید؛ سپس وارد شوید.','Check your email and spam folder. Open the confirmation link in this browser within 10 minutes, then sign in.');status.dataset.kind='success';}
 });
});
googleButton.addEventListener('click',()=>action(async()=>{
 const result=await accountAPI('google',{next:nextDestination||'/'});location.assign(result.url);
}));
document.querySelector('#account-logout').addEventListener('click',()=>action(async()=>{await signOut();account=null;if(recoveryPending&&!recoveryHash){recoveryPending=false;mode='recover';}setStatus('از حساب خارج شدید.','Signed out.');render();}));
document.querySelector('#password-form').addEventListener('submit',event=>{event.preventDefault();const form=event.currentTarget;action(async()=>{
 const data=Object.fromEntries(new FormData(form));await accountAPI('password',data);form.reset();setStatus('رمز ذخیره شد.','Password saved.');status.dataset.kind='success';
});});
document.querySelector('#account-retry').addEventListener('click',()=>action(async()=>{account=await getSession();sessionUnavailable=false;setStatus();render();await checkProviders();}));
new MutationObserver(render).observe(root,{attributes:true,attributeFilter:['lang','data-theme']});
addEventListener('account:changed',event=>{account=event.detail;render();});
async function initialize(){
 const providerCheck=checkProviders();
 try{
 account=await getSession();render();
 if(recoveryPending&&!recoveryHash)message({message:'invalid_recovery_link'});
 const params=new URLSearchParams(location.search);
 if(account&&(params.has('google')||params.has('google_error'))){googleSettings.open=true;renderGoogleConnection();}
 if(params.has('logout')&&account)setStatus('برای خروج، دکمه خروج از حساب را بزنید.','Use Sign out to end your session.');
 if(params.has('reauth')&&account)setStatus('برای ادامه، از حساب خارج شوید و دوباره وارد شوید.','To continue, sign out and sign in again.');
 if(['invalid_callback','account_unavailable'].includes(params.get('error')))message({message:params.get('error')});
 if(!recoveryPending&&account?.role==='admin'&&adminEntry&&!['reset','error','reauth','logout'].some(key=>params.has(key))){location.replace(nextDestination);return;}
 if(!recoveryPending&&account&&educationDestination&&!['reset','error','reauth','logout'].some(key=>params.has(key)))location.replace(educationDestination);
 if(!recoveryPending&&account&&/^\/clinic\/(?:portal\/)?$/.test(params.get('next')||'')&&!['reset','error','reauth','logout'].some(key=>params.has(key)))location.replace(['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/');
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
