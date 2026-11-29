const LEASE_SECONDS=7*24*60*60;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const segment=value=>b64url(encoder.encode(JSON.stringify(value)));

export function leaseClaims(account,grant,nowSeconds=Math.floor(Date.now()/1000)){
 if(!UUID.test(account?.id||'')||!Number.isSafeInteger(nowSeconds)||nowSeconds<0)throw Error('invalid_lease_subject');
 let scope='free',expiresAt=nowSeconds+LEASE_SECONDS;
 if(grant!==null){
  if(!grant||typeof grant!=='object'||grant.scope!=='full'||typeof grant.active!=='boolean')throw Error('invalid_entitlement');
  const grantEnd=grant.expires_at===null?null:Math.floor(Date.parse(grant.expires_at)/1000);
  if(grantEnd!==null&&!Number.isSafeInteger(grantEnd))throw Error('invalid_entitlement_expiry');
  if(grant.active&& (grantEnd===null||grantEnd>nowSeconds)){
   scope='full';
   if(grantEnd!==null)expiresAt=Math.min(expiresAt,grantEnd);
  }
 }
 return {v:1,module:'ventilator',sub:account.id,scope,issuedAt:nowSeconds,expiresAt,renewBy:expiresAt};
}

export async function signOfflineLease(claims,privateJwk){
 if(!privateJwk||privateJwk.kty!=='EC'||privateJwk.crv!=='P-256'||typeof privateJwk.d!=='string')throw Error('offline_signing_unavailable');
 const key=await crypto.subtle.importKey('jwk',privateJwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const body=segment({alg:'ES256',typ:'JWT'})+'.'+segment(claims);
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,encoder.encode(body));
 if(signature.byteLength!==64)throw Error('invalid_offline_signature');
 return body+'.'+b64url(new Uint8Array(signature));
}
