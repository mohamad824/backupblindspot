import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAttestationRecord, signAttestation, verifyAttestation } from '../src/core/attestation.js';
import { verifyAttestationIndependent } from '../connector/verify-evidence.mjs';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { evaluate } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';

function makeRecord() {
  const result = evaluate(demoRecord('proven-by-drill'),
    { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, tenantId: 'demo-site' });
  return buildAttestationRecord({ record: { id: 'BB-DEMO-JUDGE', siteId: 'demo-site' },
    result, receiptHash: 'abc123', verifier: { identity: 'auditor-1', role: 'examiner' },
    issuedAt: new Date().toISOString() });
}

test('attestation: sign + verify (engine and independent verifier agree)', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const signed = signAttestation(makeRecord(), privateKey);
  assert.equal(signed.coverage, 'COVERED');
  assert.equal(signed.recovery, 'RECOVERABLE');
  assert.match(signed.statement, /not a guarantee/);
  assert.equal(verifyAttestation(signed, publicKey).ok, true);
  assert.equal(verifyAttestationIndependent(signed, publicKey).ok, true);
});

test('attestation adversarial: tampered verdict, wrong key, unsigned, expired rejected', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const signed = signAttestation(makeRecord(), privateKey);
  const tampered = structuredClone(signed); tampered.recovery = 'RECOVERABLE'; tampered.coverage = 'COVERED';
  tampered.failedRules = ['x'];
  assert.equal(verifyAttestation(tampered, publicKey).ok, false);
  assert.equal(verifyAttestationIndependent(tampered, publicKey).ok, false);
  const other = generateConnectorKeyPair();
  assert.equal(verifyAttestation(signed, other.publicKey).ok, false);
  const unsigned = makeRecord();
  assert.equal(verifyAttestation(unsigned, publicKey).ok, false);
  const expired = signAttestation(buildAttestationRecord({
    record: { id: 'BB-X' }, result: { coverage: 'COVERED', recovery: 'PARTIAL', tenantId: 't' },
    receiptHash: null, verifier: { identity: 'v' },
    issuedAt: new Date(Date.now() - 30 * 864e5).toISOString(), validDays: 7 }), privateKey);
  assert.equal(verifyAttestation(expired, publicKey).ok, false);
  assert.match(verifyAttestation(expired, publicKey).reason, /expired/);
  assert.throws(() => signAttestation({ ...makeRecord(), recovery: 'RECOVERABLE', attestationHash: 'deadbeef' }, privateKey),
    /hash mismatch/);
});
