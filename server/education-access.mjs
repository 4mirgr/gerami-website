/**
 * Server-only policy, called after live shared-account verification.
 * Echo currently admits every verified website role. A future paid policy must
 * supply a trusted server resolver; no role, browser claim or request parameter
 * represents a purchase. Unknown modules and nonboolean grants deny access.
 * Resolver failures propagate so the boundary can report a retryable 503.
 */
export async function resolveEducationAccess(account,module,resolver){
 if(!account?.id||!['user','secretary','admin'].includes(account.role)||module!=='echo')return false;
 if(resolver===undefined)return true;
 return typeof resolver==='function'&&(await resolver(account,module))===true;
}
