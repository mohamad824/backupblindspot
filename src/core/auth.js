// Authorization from trusted Forge principal only.
export const principalOf=c=>c?.accountId||null;
export function isAuthorized(r,p){if(!r?.ownerAccountId)return true;if(!p)return false;
 return p===r.ownerAccountId||(r.authorizedAccountIds||[]).includes(p);}
export function authorizeRecord(r,p,a='inspect'){return isAuthorized(r,p)?{ok:true}:
 {ok:false,error:`Forbidden: principal ${p||'anonymous'} is not authorized to ${a} record ${r?.id}.`};}
export function authorizeRegistration(existing,p,id){
 if(!p)return{ok:false,error:'Forbidden: no trusted principal; cannot register anonymously.'};
 if(existing?.ownerAccountId&&!isAuthorized(existing,p))
  return{ok:false,error:`Forbidden: record ${id} is owned by another principal.`};
 return{ok:true,ownerAccountId:existing?.ownerAccountId||p};}
