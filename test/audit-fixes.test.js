import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateSemanticRestore } from '../src/core/semantic-validator.js';
import { detectDrift, alertDedupeKeys, alertEventDedupeKey } from '../src/core/drift-monitor.js';
import { reconcileDependencyScope, reconcileRecoveryEvidence } from '../src/core/reconciliation.js';
import { buildAttestationRecord, signAttestation, verifyAttestation, publicKeyFingerprint } from '../src/core/attestation.js';
import { verifyAttestationIndependent } from '../connector/verify-evidence.mjs';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor } from '../src/core/signed-evidence.js';
import { evaluate, CRITICAL_SURFACES } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';

const goodBundle = () => ({
  projects: [{ key: 'KAN', permissionScheme: 'default', workflow: 'wf' }],
  spaces: [{ key: 'FIN' }],
  issues: [{ key: 'KAN-1', projectKey: 'KAN', status: 'To Do' }],
  pages: [{ id: '1', spaceKey: 'FIN' }],
  attachments: [{ id: 'a1', issueKey: 'KAN-1' }],
  permissionSchemes: [{ key: 'default' }], workflows: [{ key: 'wf' }],
  statuses: [{ name: 'To Do' }],
});

test('audit P0 semantic: missing required references fail, never skip', () => {
  for (const [mutate, pattern] of [
    [b => delete b.pages[0].spaceKey, /missing required spaceKey/],
    [b => delete b.attachments[0].issueKey, /missing required issueKey/],
    [b => delete b.issues[0].projectKey, /missing required projectKey/],
    [b => delete b.projects[0].permissionScheme, /missing required permissionScheme/],
    [b => delete b.projects[0].workflow, /missing required workflow/],
    [b => delete b.issues[0].status, /missing required status/],
  ]) {
    const b = goodBundle(); mutate(b);
    const r = validateSemanticRestore(b);
    assert.equal(r.ok, false);
    assert.ok(r.orphans.some(o => pattern.test(o)), r.orphans.join(';'));
  }
  const noCollections = validateSemanticRestore({ projects: [] });
  assert.equal(noCollections.ok, false);
  assert.equal(noCollections.checks.find(c => c.id === 'page_space_refs').checked, false);
});

const now = Date.parse('2026-12-19T00:00:00.000Z');
const prev = { coverage: 'COVERED', recovery: 'RECOVERABLE', failedRules: [], fingerprint: 'fp1' };

test('audit P0 drift: scope drift / expiry / expiring / new failure alert without downgrade', () => {
  const scopeOnly = detectDrift(prev, { ...prev, fingerprint: 'fp2' }, {}, now);
  assert.equal(scopeOnly.transition, 'unchanged');
  assert.equal(scopeOnly.alert, true);
  assert.deepEqual(scopeOnly.alertEvents.map(e => [e.kind, e.severity]), [['scope-drift', 'high']]);

  const record = { coverageEvidence: { expiresAt: '2026-12-18T00:00:00.000Z', payload: {} },
    drillEvidence: { expiresAt: '2026-12-24T00:00:00.000Z', payload: { items: [{}] } } };
  const expiry = detectDrift(prev, { ...prev }, record, now);
  assert.equal(expiry.alert, true);
  assert.ok(expiry.alertEvents.some(e => e.kind === 'evidence-expired' && e.severity === 'critical'));
  assert.ok(expiry.alertEvents.some(e => e.kind === 'evidence-expiring' && e.severity === 'warning'));
  assert.equal(expiry.severity, 'critical');

  const newFailure = detectDrift({ ...prev, recovery: 'PARTIAL', failedRules: ['a'] },
    { ...prev, recovery: 'PARTIAL', failedRules: ['a', 'b'] }, {}, now);
  assert.equal(newFailure.transition, 'unchanged');
  assert.equal(newFailure.alert, true);
  assert.equal(newFailure.alertEvents[0].kind, 'new-critical-failure');
});

test('audit P0 drift: dedupe per event kind, kinds never suppress each other', () => {
  const record = { coverageEvidence: { expiresAt: '2026-12-24T00:00:00.000Z', payload: {} } };
  const warning = detectDrift(prev, { ...prev }, record, now);
  const later = detectDrift(prev, { ...prev },
    { coverageEvidence: { expiresAt: '2026-12-18T00:00:00.000Z', payload: {} } }, now);
  const wKeys = alertDedupeKeys('BB-1', warning);
  const cKeys = alertDedupeKeys('BB-1', later);
  assert.equal(wKeys[0].kind, 'evidence-expiring');
  assert.equal(cKeys[0].kind, 'evidence-expired');
  assert.notEqual(wKeys[0].key, cKeys[0].key);
  assert.equal(alertEventDedupeKey('BB-1', warning.alertEvents[0]), wKeys[0].key);
  assert.equal(alertDedupeKeys('BB-1', warning)[0].key, wKeys[0].key); // stable
});

test('audit P1 dependency scope reconciliation vs live inventory', () => {
  const inv = { status: 'ok', projects: ['KAN', 'OPS'], spaces: ['FIN'] };
  assert.equal(reconcileDependencyScope({ projects: ['OPS', 'KAN'], spaces: ['FIN'] }, inv).ok, true);
  const missing = reconcileDependencyScope({ projects: ['KAN'], spaces: ['FIN'] }, inv);
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missingProjects, ['OPS']);
  assert.equal(reconcileDependencyScope(null, inv).status, 'unverified');
  assert.equal(reconcileDependencyScope({ projects: [], spaces: [] },
    { status: 'unavailable' }).status, 'unverified');
});

test('audit reconciliation: three sources agree or discrepancy is named', () => {
  const base = { inventory: { status: 'ok', projects: ['KAN'], spaces: ['FIN'] },
    coverage: { ok: true, backup: { backupId: 'b1', createdAt: '2026-12-18T00:00:00.000Z' } },
    dependency: { ok: true, scope: { projects: ['KAN'], spaces: ['FIN'] } },
    drill: { ok: true, item: { scopeFingerprint: 'fp', countsAfter: { projects: 1, spaces: 1 } } },
    fingerprint: 'fp' };
  assert.equal(reconcileRecoveryEvidence(base).status, 'reconciled');
  const small = structuredClone(base); small.drill.item.countsAfter.projects = 0;
  const r = reconcileRecoveryEvidence(small);
  assert.equal(r.status, 'discrepancy');
  assert.ok(r.discrepancies.some(d => d.id === 'backup_claim_vs_drill_counts'));
  const noDrill = structuredClone(base); noDrill.drill = { ok: false, item: null };
  assert.equal(reconcileRecoveryEvidence(noDrill).status, 'unverified');
});

test('engine policy v5: reconciliation gates RECOVERABLE, 23 rules', () => {
  const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY,
    graph: DEMO_GRAPH, tenantId: 'demo-site' };
  const ok = evaluate(demoRecord('proven-by-drill'), ctx);
  assert.equal(ok.total, 23);
  assert.equal(ok.recovery, 'RECOVERABLE');
  assert.equal(ok.reconciliation.status, 'reconciled');
  const drifted = evaluate(demoRecord('scope-drift'), ctx);
  assert.notEqual(drifted.recovery, 'RECOVERABLE');
  assert.ok(drifted.failedRules.includes('evidence_reconciled'));
});

test('audit P1 attestation: verifier identity bound to signing key', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const other = generateConnectorKeyPair();
  const result = evaluate(demoRecord('proven-by-drill'),
    { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, tenantId: 'demo-site' });
  const record = buildAttestationRecord({ record: { id: 'BB-X', siteId: 'demo-site' },
    result, receiptHash: 'abc', verifier: { identity: 'auditor-1', keyId: 'key-1' },
    issuedAt: new Date().toISOString() });
  const signed = signAttestation(record, privateKey, 'key-1');
  assert.equal(signed.verifier.keyFingerprint, publicKeyFingerprint(publicKey));
  assert.equal(signed.signature.keyFingerprint, publicKeyFingerprint(publicKey));
  assert.equal(verifyAttestation(signed, publicKey).ok, true);
  assert.equal(verifyAttestationIndependent(signed, publicKey).ok, true);
  // Same record presented with another key: identity binding rejects.
  assert.match(verifyAttestation(signed, other.publicKey).reason, /identity not bound/);
  assert.match(verifyAttestationIndependent(signed, other.publicKey).reason, /identity not bound/);
  // Signing under a declared different fingerprint is refused.
  const declaredOther = buildAttestationRecord({ record: { id: 'BB-X' }, result,
    receiptHash: null, issuedAt: new Date().toISOString(),
    verifier: { identity: 'auditor-1', keyFingerprint: publicKeyFingerprint(other.publicKey) } });
  assert.throws(() => signAttestation(declaredOther, privateKey), /does not match verifier keyFingerprint/);
});

test('audit P1 python verifier enforces engine policy, not only signature', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const checkedAt = new Date().toISOString();
  const dir = mkdtempSync(join(tmpdir(), 'bb-py-'));
  const runPy = ev => {
    const f = join(dir, 'ev.json'); writeFileSync(f, JSON.stringify(ev));
    try {
      return JSON.parse(execFileSync('python3',
        ['connector/verify-evidence.py', f, publicKey], { encoding: 'utf8' }));
    } catch (e) { return JSON.parse(e.stdout); }
  };
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const good = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'coverage',
    source: 'vendor', checkedAt, siteId: 'tenant-1', recordId: 'BB-1', items,
    backup: { backupId: 'b1', status: 'complete',
      createdAt: new Date(Date.now() - 3600e3).toISOString(),
      expiresAt: new Date(Date.now() + 29 * 864e5).toISOString() },
    completeness: completenessFor(items, 'vendor inventory', 'all critical', checkedAt, 'vendor'),
    privateKey });
  assert.equal(runPy(good).ok, true);
  // Signature-valid but policy-invalid: unknown surface status, signed as-is.
  const badItems = items.map(i => i.surface === 'jira' ? { ...i, status: 'probably' } : i);
  const bad = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'coverage',
    source: 'vendor', checkedAt, siteId: 'tenant-1', recordId: 'BB-1', items: badItems,
    completeness: completenessFor(badItems, 'vendor inventory', 'all critical', checkedAt, 'vendor'),
    privateKey });
  const rejected = runPy(bad);
  assert.equal(rejected.ok, false);
  assert.match(rejected.reason, /unknown coverage status/);
  // Dependency evidence without declared scope: policy-invalid.
  const depItems = [{ id: 'service', type: 'service', status: 'ready' }];
  const dep = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'dependency',
    source: 'cmdb', checkedAt, siteId: 'tenant-1', recordId: 'BB-1', items: depItems,
    extra: { edges: [] },
    completeness: completenessFor(depItems, 'cmdb', 'deps', checkedAt, 'cmdb'), privateKey });
  assert.match(runPy(dep).reason, /declares no scope/);
});
