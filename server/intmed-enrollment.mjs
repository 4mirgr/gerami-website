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
 return {degree,specialty};
}
