import {AccountError} from './account.mjs';

// Self-reported teaching context only. Website roles and native IntMed
// approval/entitlements are set by their existing authoritative services.
const degrees=new Set(['دانشجوی پزشکی','اینترن','پزشکی عمومی','رزیدنت سال ۱','رزیدنت سال ۲','رزیدنت سال ۳','رزیدنت سال ۴','پرستار','متخصص','فلوشیپ','فوق تخصص','سایر']);
export function intmedEnrollment(data){
 if(typeof data.degree!=='string'||data.degree.length>64)throw new AccountError(400,'invalid_intmed_degree');
 const degree=data.degree.normalize('NFC').trim().replace(/[1-4١-٤]/g,digit=>'۱۲۳۴'[(digit.charCodeAt(0)>=0x661?digit.charCodeAt(0)-0x661:Number(digit)-1)]);
 if(!degrees.has(degree))throw new AccountError(400,'invalid_intmed_degree');
 if(data.specialty!==undefined&&typeof data.specialty!=='string')throw new AccountError(400,'invalid_intmed_specialty');
 const specialty=(data.specialty||'').normalize('NFC').trim();
 if((specialty||degree==='سایر')&&(specialty.length<2||specialty.length>120||specialty==='سایر'||specialty.toLowerCase()==='other'||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/u.test(specialty)||!/[\p{L}]/u.test(specialty)))throw new AccountError(400,'invalid_intmed_specialty');
 const optional={};
 const digits=value=>value.replace(/[۰-۹٠-٩]/g,digit=>String(digit.charCodeAt(0)>0x6ef?digit.charCodeAt(0)-0x6f0:digit.charCodeAt(0)-0x660));
 for(const [name,limit] of [['province',80],['idNumber',24],['phone',24]]){
  if(data[name]===undefined||data[name]==='')continue;
  if(typeof data[name]!=='string'||data[name].length>limit)throw new AccountError(400,'invalid_profile_details');
  let value=data[name].normalize('NFC').trim();
  if(!value)continue;
  if(name==='province'){
   if(value.length<2||!/[\p{L}]/u.test(value)||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/u.test(value))throw new AccountError(400,'invalid_profile_details');
  }else{
   value=digits(value).replace(name==='phone'?/[ ()-]/g:/ /g,'');
   if(!(name==='phone'?/^\+?[0-9]{7,15}$/:/^[0-9]{1,24}$/).test(value))throw new AccountError(400,'invalid_profile_details');
  }
  optional[name]=value;
 }
 return {degree,specialty,...optional};
}
