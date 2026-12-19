import{generateConnectorKeyPair}from'../src/core/signed-evidence.js';
const{publicKey,privateKey}=generateConnectorKeyPair();
console.log(JSON.stringify({publicKey,privateKey},null,2));
console.error('A site admin must enroll publicKey via enrollConnector (tenant-bound). Record owners cannot self-enroll. Keep privateKey outside Forge/KVS.');
