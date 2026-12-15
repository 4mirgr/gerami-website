import {accountAPI,getSession,changed,signOut} from './account-client.mjs';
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
const requestedMode=new URLSearchParams(location.search).get('mode');
let account=null,mode=recoveryPending?'recover':['signup','recover','signup-confirm'].includes(requestedMode)?requestedMode:'login',busy=false,sessionUnavailable=false;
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
function signedInDestination(){
 if(!account)return null;
 if(educationDestination)return educationDestination;
 if(/^\/clinic\/(?:portal\/)?$/.test(nextDestination||''))return ['admin','secretary'].includes(account.role)?'/clinic/':'/clinic/portal/';
 if(adminEntry||/^\/dash\/(?:portal\/)?$/.test(nextDestination||''))return account.role==='admin'?nextDestination:null;
 if(nextDestination==='/'||/^\/articles\/(?:[a-z0-9-]+\/){1,3}#discussion$/.test(nextDestination||''))return nextDestination;
 return null;
}
initIntmedEnrollment(document.querySelector('#intmed-signup-enrollment'));
if(educationDestination){
 const badge=document.querySelector('#ventilator-identity');
 const image=badge.querySelector('img');
 const name=educationDestination==='/echo/'?'EchoLab':intmedEntry?'IntMed':'Ventilator';
 image.src=educationDestination==='/echo/'?'/assets/identity/echo-emblem.svg':intmedEntry?'/intmed/assets/logo.png':image.dataset.icon;
 if(intmedEntry)image.addEventListener('error',()=>{image.src='/assets/identity/intmed-project-icon.webp';},{once:true});
 image.alt=name;image.dataset.altFa=name;image.dataset.altEn=name;
 const returnLink=document.querySelector('#account-return');returnLink.href=educationDestination;returnLink.hidden=false;returnLink.dataset.fa='بازگشت به '+name;returnLink.dataset.en='Back to '+name;returnLink.textContent=t(returnLink.dataset.fa,returnLink.dataset.en);
}
const signupPassword=document.querySelector('[data-account-form=signup] [name=password]'),signupConfirmation=document.querySelector('[data-account-form=signup] [name=passwordConfirm]');
function confirmSignupPassword(){signupConfirmation.setCustomValidity(signupConfirmation.value&&signupConfirmation.value!==signupPassword.value?t('تکرار رمز عبور با رمز انتخابی یکسان نیست.','The passwords do not match.'):'');}
signupPassword.addEventListener('input',confirmSignupPassword);signupConfirmation.addEventListener('input',confirmSignupPassword);
new MutationObserver(confirmSignupPassword).observe(root,{attributes:true,attributeFilter:['lang']});
const errors={
 signup_rate_limited:['ارسال ایمیل موقتا محدود شده است. آخرین کد را بررسی کنید. اگر کد نرسید، پس از پایان شمارش دوباره درخواست دهید. نیازی به ثبت‌نام مجدد نیست.','Email is temporarily limited. Check the latest code or request another after the countdown. No need to sign up again.'],
 invalid_signup_code:['کد نامعتبر یا منقضی است. ایمیل و آخرین کد ۸ رقمی را بررسی کنید.','Invalid or expired code. Check your email address and latest 8-digit code.'],
 signed_in_conflict:['ابتدا از حساب فعلی خارج شوید.','Sign out of the current account first.'],
 login_rejected:['نام کاربری یا ایمیل و رمز حساب سایت را بررسی کنید. اگر رمز را به یاد ندارید، بازیابی رمز عبور را انتخاب کنید.','Check your website username or email and password. If you forgot your password, choose Reset password.'],
 network_timeout:['زمان پاسخ شبکه تمام شد. دوباره تلاش کنید.','The network response timed out. Please try again.'],
 network_busy:['بررسی دیگری برای حساب در جریان است. دوباره تلاش کنید.','Another account check is still running. Please try again.'],
 network_challenge:['درخواست ورود در مسیر شبکه کامل نشد. از نشانی drgerami-md.ir دوباره تلاش کنید.','The network did not complete sign-in. Retry from drgerami-md.ir.'],
 account_unavailable:['سرویس حساب پاسخ نداد. دوباره تلاش کنید.','The account service did not respond. Please retry.'],
 account_rejected:['اطلاعات ورود یا تأیید معتبر نیست.','The credentials or confirmation are not valid.'],
 email_not_confirmed:['ابتدا ایمیل حساب را تأیید کنید.','Please confirm your email first.'],
 too_many_attempts:['تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره امتحان کنید.','Too many attempts. Please try again later.'],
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
const verification=document.querySelector('[data-account-form=signup-confirm]');
const resend=document.querySelector('#signup-resend');
const signupUser=document.querySelector('[data-account-form=signup] [name=username]');
signupUser.addEventListener('input',()=>{signupUser.value=signupUser.value.toLowerCase();});
const cooldownKey='intmed.confirmation.next';
let retryAt=0,tick;
try{retryAt=Math.min(Number(sessionStorage.getItem(cooldownKey))||0,Date.now()+60000);}catch{}
function updateCountdown(){
 clearTimeout(tick);
 const left=Math.max(0,Math.ceil((retryAt-Date.now())/1000));
 resend.disabled=busy||left>0;
 resend.textContent=left?t('ارسال دوباره پس از '+left.toLocaleString('fa-IR')+' ثانیه','Resend in '+left+'s'):t('ارسال دوباره کد','Resend code');
 if(left&&mode==='signup-confirm')tick=setTimeout(updateCountdown,1000);
}
function showVerification(email,limited=false){
 verification.elements.email.value=email;
 verification.elements.token.value='';
 mode='signup-confirm';
 retryAt=Date.now()+60000;
 try{sessionStorage.setItem(cooldownKey,String(retryAt));}catch{}
 render();
 if(limited)message(new Error('signup_rate_limited'));
 else{
  setStatus('ایمیل را بررسی کنید. برای ادامه، آخرین کد را وارد کنید.','Check your email and enter the latest code to continue.');
  status.dataset.kind='success';
 }
 verification.elements.token.focus();
}
resend.addEventListener('click',()=>{
 if(Date.now()<retryAt||!verification.elements.email.reportValidity())return;
 action(async()=>{
  const email=verification.elements.email.value.trim();
  try{await accountAPI('resend',{email,next:educationDestination});}
  catch(error){if(error.status===429)return showVerification(email,true);throw error;}
  showVerification(email);
 });
});
function render(){
 updateCountdown();
 document.body.dataset.accountState=account&&!recoveryPending?'profile':'guest';
 document.body.dataset.accountMode=mode;
 const returnLink=document.querySelector('#account-return');if(!returnLink.hidden)returnLink.textContent=t(returnLink.dataset.fa,returnLink.dataset.en);
 forms.hidden=!!account||recoveryPending;profile.hidden=!account;
 recoveryPanel.hidden=!recoveryPending;
 for(const el of [recoveryNote,recoveryButton,recoveryAgain])el.textContent=t(el.dataset.fa,el.dataset.en);
 recoveryButton.disabled=busy||!recoveryHash;
 document.querySelector('#password-settings').hidden=recoveryPending;
 const guestTitle=document.querySelector('#guest-title');
 const titles={'signup-confirm':['تایید ایمیل','Confirm email'],login:['ورود به حساب','Sign in'],signup:['ساخت حساب','Create account'],recover:['بازیابی رمز عبور','Reset password']};
 [guestTitle.dataset.fa,guestTitle.dataset.en]=titles[mode];
 guestTitle.textContent=t(...titles[mode]);
 guestTitle.hidden=!!account;
 document.querySelector('#account-retry').hidden=!sessionUnavailable;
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
  const params=new URLSearchParams(location.search),destination=signedInDestination(),continueLink=document.querySelector('#account-continue');
  continueLink.hidden=recoveryPending||!destination||params.has('reauth');
  if(!continueLink.hidden)continueLink.href=destination;
  if(new URLSearchParams(location.search).has('reset'))document.querySelector('#password-settings').open=true;
 }
 document.querySelectorAll('[data-account-form]').forEach(el=>el.hidden=el.dataset.accountForm!==mode);
 document.querySelectorAll('button[data-account-mode]').forEach(el=>{el.hidden=mode==='login'?el.dataset.accountMode==='login':el.dataset.accountMode!=='login';});
 document.querySelectorAll('.account-policy-link').forEach(el=>{el.hidden=!account&&mode!=='signup';});
 document.querySelector('.account-entry-links').hidden=returnLink.hidden&&!account&&mode!=='signup';
}
document.querySelectorAll('button[data-account-mode]').forEach(button=>button.addEventListener('click',()=>{mode=button.dataset.accountMode;
 if(mode==='signup-confirm'){
  const identity=document.querySelector('[name=identity]').value.trim();
  if(identity.includes('@'))verification.elements.email.value=identity;
 }
 setStatus();render();document.querySelector('[data-account-form]:not([hidden]) input')?.focus();}));
async function action(task){
 if(busy)return;busy=true;setStatus('در حال بررسی…','Working…');status.dataset.kind='pending';
 const buttons=[...document.querySelectorAll('#account-forms button:not(:disabled),#account-profile button:not(:disabled),#account-retry:not(:disabled),#recovery-confirmation button:not(:disabled)')];buttons.forEach(el=>el.disabled=true);
 try{await task();}catch(error){message(error);}finally{busy=false;buttons.forEach(el=>el.disabled=false);recoveryButton.disabled=!recoveryHash;updateCountdown();}
}
for(const form of document.querySelectorAll('form[data-account-form]'))form.addEventListener('submit',event=>{
 if(intmedDestination==='/intmed/?connection=document'&&form.dataset.accountForm==='login')return;
 event.preventDefault();action(async()=>{
  const data=Object.fromEntries(new FormData(form)),kind=form.dataset.accountForm;
  if(kind==='signup-confirm')data.token=data.token.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)&15));
  if(kind==='signup'&&Date.now()<retryAt&&verification.elements.email.value.toLowerCase()===data.email.trim().toLowerCase()){
   mode='signup-confirm';render();message(new Error('signup_rate_limited'));return;
  }
  let result;
  try{result=await accountAPI(kind,kind==='signup'&&educationDestination?{...data,next:educationDestination}:data);}
  catch(error){
   if(kind==='signup'&&error.status===429){
    form.querySelectorAll('input[type=password]').forEach(el=>el.value='');
    return showVerification(data.email,true);
   }
   if(kind==='login'&&error.message==='email_not_confirmed'){
    mode='signup-confirm';verification.elements.email.value=data.identity.includes('@')?data.identity:'';render();
   }
   if(kind==='login'&&error.message==='account_rejected')throw new Error('login_rejected');
   throw error;
  }
  form.querySelectorAll('input[type=password]').forEach(el=>el.value='');
  if(kind==='signup'&&!result.authenticated)return showVerification(data.email);
  if(result.authenticated){
   if(kind==='signup-confirm'){verification.reset();mode='login';}
   account=result.account;changed(account);setStatus();render();
   if(kind==='signup-confirm'&&result.setPassword){
    document.querySelector('#password-settings').open=true;
    setStatus('یک رمز برای ورودهای بعدی تعیین کنید.','Set a password for future sign-ins.');
    status.dataset.kind='success';document.querySelector('#password-form [name=password]').focus();return;
   }
   const destination=signedInDestination();if(destination)location.assign(destination);
  }else if(kind==='recover'){setStatus('اگر این ایمیل حساب داشته باشد، لینک بازیابی ارسال می‌شود. ایمیل و پوشه اسپم را بررسی کنید؛ لینک را باز کنید و بازیابی را تایید کنید.','If an account uses this email, a reset link will be sent. Check your email and spam folder, open the link and confirm the reset.');status.dataset.kind='success';}
 });
});
document.querySelector('#account-logout').addEventListener('click',()=>action(async()=>{await signOut();account=null;if(recoveryPending&&!recoveryHash){recoveryPending=false;mode='recover';}setStatus('از حساب خارج شدید.','Signed out.');render();}));
document.querySelector('#password-form').addEventListener('submit',event=>{event.preventDefault();const form=event.currentTarget;action(async()=>{
 const data=Object.fromEntries(new FormData(form));await accountAPI('password',data);form.reset();setStatus('رمز ذخیره شد.','Password saved.');status.dataset.kind='success';
});});
document.querySelector('#account-retry').addEventListener('click',()=>action(initialize));
new MutationObserver(render).observe(root,{attributes:true,attributeFilter:['lang','data-theme']});
addEventListener('account:changed',event=>{account=event.detail;render();});
async function initialize(){
 try{
 account=await getSession();sessionUnavailable=false;setStatus();render();
 if(recoveryPending&&!recoveryHash)message({message:'invalid_recovery_link'});
 const params=new URLSearchParams(location.search);
 if(params.has('logout')&&account)setStatus('برای خروج، دکمه خروج از حساب را بزنید.','Use Sign out to end your session.');
 if(account&&!recoveryPending&&mode==='recover')setStatus(...errors.recovery_sign_out);
 if(params.has('reauth')&&account)setStatus('برای ادامه، از حساب خارج شوید و دوباره وارد شوید.','To continue, sign out and sign in again.');
 if(['invalid_callback','account_unavailable'].includes(params.get('error')))message({message:params.get('error')});
 const destination=signedInDestination();
 if(destination&&!recoveryPending&&mode==='login'&&!['reset','error','reauth','logout'].some(key=>params.has(key)))location.replace(destination);
}catch(error){sessionUnavailable=true;message(error);render();}
}
initialize();
