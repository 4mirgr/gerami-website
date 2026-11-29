// Link one Google identity to the live website account. This is independent of
// Calendar: no calendar scope, provider token storage, merge or unlink endpoint.
import {AccountError,accountFromRequest,cookieValue,COOKIE_ACCESS,upstream} from './account.mjs';
import {AUTH_URL,AUTH_PUBLIC_KEY} from './shared-auth-config.mjs';

export function googleProviders(user){
 const known=new Set(['email','phone','google','apple','azure','github','gitlab','bitbucket','discord','facebook','figma','keycloak','linkedin','linkedin_oidc','notion','slack','slack_oidc','spotify','twitch','twitter','workos','zoom']);
 return [...new Set((Array.isArray(user?.identities)?user.identities:[]).map(value=>value?.provider).filter(value=>known.has(value)))].sort();
}
export async function googleActor(request,expectedSubject){
 const account=await accountFromRequest(request);
 if(!account)throw new AccountError(401,'sign_in_required');
 if(expectedSubject!==undefined){
  if(typeof expectedSubject!=='string'||!expectedSubject||expectedSubject.length>128)throw new AccountError(400,'invalid_expected_subject');
  if(account.id!==expectedSubject)throw new AccountError(409,'account_changed');
 }
 return account;
}
export async function googleUser(request,subject){
 const user=await upstream('/auth/v1/user',{token:cookieValue(request,COOKIE_ACCESS)});
 if(user?.id!==subject)throw new AccountError(409,'account_changed');
 return user;
}
export async function googleContext(request,expectedSubject){
 const token=cookieValue(request,COOKIE_ACCESS);
 if(!token)throw new AccountError(401,'sign_in_required');
 const [account,user,settings]=await Promise.all([
  googleActor(request,expectedSubject),
  upstream('/auth/v1/user',{token}),
  upstream('/auth/v1/settings')
 ]);
 if(user?.id!==account.id)throw new AccountError(409,'account_changed');
 return {account,user,settings};
}
export function googleAuthorizationURL(value){
 let target;try{target=new URL(value);}catch{throw new AccountError(503,'invalid_google_response');}
 if(typeof value!=='string'||value.length>8192||target.origin!=='https://accounts.google.com'||target.username||target.password||target.hash||!['/o/oauth2/auth','/o/oauth2/v2/auth'].includes(target.pathname))throw new AccountError(503,'invalid_google_response');
 // Only identity scopes are requested. In particular, this does not authorize
 // Calendar access or offline provider credentials.
 const scopes=target.searchParams.get('scope')?.split(/\s+/)||[];
 if(scopes.some(scope=>!['openid','email','profile','https://www.googleapis.com/auth/userinfo.email','https://www.googleapis.com/auth/userinfo.profile'].includes(scope)))throw new AccountError(503,'invalid_google_response');
 return target.href;
}
export async function authorizeGoogleLink(request,{challenge,redirectTo}){
 const target=new URL(AUTH_URL+'/auth/v1/user/identities/authorize');
 target.search=new URLSearchParams({provider:'google',redirect_to:redirectTo,scopes:'openid email profile',code_challenge:challenge,code_challenge_method:'s256',skip_http_redirect:'true'}).toString();
 let response,data;
 try{
  response=await fetch(target.href,{headers:{apikey:AUTH_PUBLIC_KEY,Authorization:'Bearer '+cookieValue(request,COOKIE_ACCESS)},redirect:'manual',signal:AbortSignal.timeout(12000)});
  data=await response.json();
 }catch{throw new AccountError(503,'account_unavailable');}
 if(!response.ok){
  const code=data?.error_code||data?.code;
  if(code==='manual_linking_disabled')throw new AccountError(409,'google_linking_disabled');
  if(code==='provider_disabled')throw new AccountError(409,'google_not_configured');
  if(code==='identity_already_exists')throw new AccountError(409,'google_identity_in_use');
  if(response.status===429)throw new AccountError(429,'too_many_attempts');
  if(response.status===401||response.status===403)throw new AccountError(401,'sign_in_required');
  throw new AccountError(503,'account_unavailable');
 }
 return googleAuthorizationURL(data?.url);
}
