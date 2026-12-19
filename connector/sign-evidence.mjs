// Usage: BB_PRIVATE_KEY=... node connector/sign-evidence.mjs evidence.json
// evidence.json: {connectorId,kind,source,siteId,items,backup?,completeness}
import{readFileSync}from'node:fs';
import{buildSignedEvidence}from'../src/core/signed-evidence.js';
const input=JSON.parse(readFileSync(process.argv[2],'utf8'));
console.log(JSON.stringify(buildSignedEvidence({...input,checkedAt:new Date().toISOString(),
 privateKey:process.env.BB_PRIVATE_KEY||undefined,hmacSecret:process.env.BB_HMAC_SECRET||undefined}),null,2));
