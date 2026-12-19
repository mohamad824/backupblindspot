import{generateKeyPairSync,sign as cs,createHmac}from'node:crypto';
import{payloadDigest,evidenceEnvelope,stripSecrets}from'./engine.js';
export function generateConnectorKeyPair(){const{publicKey,privateKey}=generateKeyPairSync('ed25519');
 return{publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64'),
 privateKey:privateKey.export({type:'pkcs8',format:'pem'})};}
export function buildSignedEvidence({connectorId,kind,source,checkedAt,siteId,recordId,items,backup,completeness,privateKey,hmacSecret,keyId,nonce,extra}){
 const payload=stripSecrets({siteId,items,...(backup?{backup}:{}) ,...(extra||{}),completeness});
 const ev={connectorId,kind,source,checkedAt,recordId,nonce:nonce||`${Date.now()}-${Math.random().toString(36).slice(2)}`,
  expiresAt:new Date(Date.parse(checkedAt)+7*864e5).toISOString(),digest:payloadDigest(payload),payload};
 const env=evidenceEnvelope(ev);
 ev.signature=privateKey?{alg:'ed25519',keyId:keyId||null,value:cs(null,Buffer.from(env),privateKey).toString('base64')}
 :{alg:'hmac-sha256',keyId:keyId||null,value:createHmac('sha256',hmacSecret).update(env).digest('base64')};
 return ev;}
export const completenessFor=(items,method,scope,at,attestor)=>({complete:true,method,inventoryScope:scope,itemCount:items.length,attestedAt:at,attestor});
