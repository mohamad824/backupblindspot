// Sign a Recovery Attestation Record outside Forge with the verifier's
// Ed25519 private key (never stored in Forge KVS).
// Usage: BB_PRIVATE_KEY="$(cat verifier-key.pem)" \
//   node connector/sign-attestation.mjs attestation.json > attestation.signed.json
// Verify: node connector/verify-evidence.mjs attestation.signed.json <publicKeyBase64Der>
import { readFileSync } from 'node:fs';
import { signAttestation } from '../src/core/attestation.js';

if (!process.env.BB_PRIVATE_KEY) {
  console.error('BB_PRIVATE_KEY not set: refusing to emit an unsigned attestation as signed.');
  process.exit(1);
}
const record = JSON.parse(readFileSync(process.argv[2], 'utf8'));
console.log(JSON.stringify(signAttestation(record, process.env.BB_PRIVATE_KEY,
  process.env.BB_KEY_ID || null), null, 2));
