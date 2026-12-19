import{generateConnectorKeyPair}from'../src/core/signed-evidence.js';
const{publicKey,privateKey}=generateConnectorKeyPair();
console.log(JSON.stringify({publicKey,privateKey},null,2));
console.error('Register publicKey on the record; keep privateKey outside Forge/KVS.');
