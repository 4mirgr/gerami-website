// Invitations never accept a password, role, approval flag or redirect address.
const degrees=new Set(['دانشجوی پزشکی','اینترن','پزشکی عمومی','رزیدنت سال ۱','رزیدنت سال ۲','رزیدنت سال ۳','رزیدنت سال ۴','پرستار','متخصص','فلوشیپ','فوق تخصص','سایر']);
const reply=(status,error)=>Response.json(error?{error}:{invited:true},{status,headers:{'Cache-Control':'private, no-store'}});
const invalidText=/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/u;
export async function invite(request,{url,anon,service},send=fetch){
 if(request.method!=='POST')return reply(405,'method_not_allowed');
 if(!url||!anon||!service)return reply(503,'invite_unavailable');
 const Authorization=request.headers.get('authorization');
 if(!Authorization?.startsWith('Bearer '))return reply(401,'sign_in_required');
 if(!/^application\/json\b/i.test(request.headers.get('content-type')||''))return reply(415,'json_required');
 if(Number(request.headers.get('content-length'))>8192)return reply(413,'invalid_invite');
 const actor={apikey:anon,Authorization,'Content-Type':'application/json'};
 const call=(path,headers,body)=>send(url+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(9000)});
 try{
  // Resolve the live shared session, then check IntMed's independent admin role.
  const session=await call('/rest/v1/rpc/gerami_account',actor,{});
  if(!session.ok)return reply(session.status>=500?503:403,'invite_denied');
  const {id}=await session.json();
  if(!id)return reply(403,'invite_denied');
  const access=await call('/rest/v1/profiles?id=eq.'+encodeURIComponent(id)+'&select=id,role,approved,rejected&limit=1',actor);
  const admin=access.ok?(await access.json())[0]:null;
  if(admin?.id!==id||admin.role!=='admin'||admin.approved!==true||admin.rejected!==false)return reply(403,'invite_denied');
  const raw=await request.text();
  if(raw.length>8192)return reply(413,'invalid_invite');
  let form;try{form=JSON.parse(raw);}catch{return reply(400,'invalid_invite');}
  const keys=['email','username','fullName','degree','specialty'];
  if(!form||Object.keys(form).length!==keys.length||keys.some(k=>typeof form[k]!=='string'||invalidText.test(form[k])))return reply(400,'invalid_invite');
  const email=form.email.trim().toLowerCase(),username=form.username.trim().toLowerCase(),fullName=form.fullName.trim(),degree=form.degree,specialty=form.specialty.trim();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!/^[a-z0-9_.-]{3,64}$/.test(username)||!fullName||fullName.length>100||!degrees.has(degree))return reply(400,'invalid_invite');
  if((specialty||degree==='سایر')&&(specialty.length<2||specialty.length>120||!/\p{L}/u.test(specialty)||/^(other|سایر)$/i.test(specialty)))return reply(400,'invalid_invite');
  const privileged={apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'};
  // Check exact identifiers separately. Never edit, reinvite or unsuspend an existing profile here.
  for(const [key,value] of [['email',email],['username',username]]){
   const filter=value.replace(/[\\%_*]/g,'\\$&');
   const found=await call('/rest/v1/profiles?select=id&limit=1&'+key+'=ilike.'+encodeURIComponent(filter),privileged);
   if(!found.ok)return reply(503,'invite_unavailable');
   if((await found.json()).length)return reply(409,key==='email'?'email_exists':'username_exists');
  }
  // The existing enrollment trigger grants ordinary IntMed access at creation.
  // The email owner must still confirm and set their own password.
  const redirect='https://drgerami-md.ir/pages/account?mode=signup-confirm&next=/intmed/';
  const result=await call('/auth/v1/invite?redirect_to='+encodeURIComponent(redirect),privileged,{email,data:{app:'intmed',username,fullName,degree,specialty}});
  if(result.status===429)return reply(429,'invite_limit');
  if(!result.ok)return reply(result.status===422?409:503,result.status===422?'invite_conflict':'invite_unavailable');
  const user=await result.json();
  if(!user.id||user.email?.toLowerCase()!==email||user.user_metadata?.username!==username)return reply(409,'invite_conflict');
  return reply(200);
 }catch{return reply(503,'invite_unavailable');}
}
