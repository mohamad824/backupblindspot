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
import { verifyAttestationIndependent, verifyEvidenceIndependent } from '../connector/verify-evidence.mjs';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor } from '../src/core/signed-evidence.js';
import { dependencyCompletenessFor } from '../src/core/dependency-graph.js';
import { evaluate, CRITICAL_SURFACES, evidenceEnvelope } from '../src/core/engine.js';
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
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
    completeness: dependencyCompletenessFor(depItems, 'cmdb', 'deps + per-class inventory', checkedAt, 'cmdb'), privateKey });
  assert.match(runPy(dep).reason, /declares no scope/);
});

test('audit P1 node verifier enforces engine policy, not only signature', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const checkedAt = new Date().toISOString();
  const pub = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
  // Every case below is signed as-is: prove the Ed25519 signature itself is
  // valid, so the Node verifier's rejection can only be the policy gate
  // (ported from policy_check in connector/verify-evidence.py).
  const assertPolicyRejected = (ev, pattern) => {
    assert.equal(cryptoVerify(null, Buffer.from(evidenceEnvelope(ev)), pub,
      Buffer.from(ev.signature.value, 'base64')), true, 'signature must be valid');
    const rejected = verifyEvidenceIndependent(ev, publicKey);
    assert.equal(rejected.ok, false);
    assert.match(rejected.reason, pattern);
  };
  const coverage = (items, extra = {}) => buildSignedEvidence({ connectorId: 'vendor-1',
    kind: 'coverage', source: 'vendor', checkedAt, siteId: 'tenant-1', recordId: 'BB-1',
    items, completeness: completenessFor(items, 'vendor inventory', 'all critical', checkedAt, 'vendor'),
    privateKey, ...extra });
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  assert.equal(verifyEvidenceIndependent(coverage(items, {
    backup: { backupId: 'b1', status: 'complete',
      createdAt: new Date(Date.now() - 3600e3).toISOString(),
      expiresAt: new Date(Date.now() + 29 * 864e5).toISOString() } }), publicKey).ok, true);
  // Unknown surface status, missing critical surface, lying itemCount.
  assertPolicyRejected(coverage(items.map(i =>
    i.surface === 'jira' ? { ...i, status: 'probably' } : i)), /unknown coverage status/);
  assertPolicyRejected(coverage(items.slice(1)), /missing critical surfaces/);
  assertPolicyRejected(coverage(items, { completeness: {
    ...completenessFor(items, 'vendor inventory', 'all critical', checkedAt, 'vendor'),
    itemCount: items.length + 1 } }), /itemCount lies/);
  // Unknown kind, stale evidence, non-existent calendar date (Date.parse
  // would normalize 30 Feb; the strict policy timestamp must reject it).
  assertPolicyRejected(buildSignedEvidence({ connectorId: 'vendor-1', kind: 'bogus',
    source: 'vendor', checkedAt, siteId: 'tenant-1', recordId: 'BB-1', items,
    completeness: completenessFor(items, 'vendor inventory', 'all critical', checkedAt, 'vendor'),
    privateKey }), /unknown evidence kind/);
  const staleAt = new Date(Date.now() - 8 * 864e5).toISOString();
  assertPolicyRejected(coverage(items, { checkedAt: staleAt, completeness:
    completenessFor(items, 'vendor inventory', 'all critical', staleAt, 'vendor') }),
    /evidence stale/);
  assertPolicyRejected(coverage(items, { checkedAt: '2026-02-30T00:00:00.000Z' }),
    /checkedAt is not a valid ISO timestamp/);
  // Dependency evidence without declared scope, and with a recovery cycle.
  const depItems = [{ id: 'service', type: 'service', status: 'ready' }];
  assertPolicyRejected(buildSignedEvidence({ connectorId: 'vendor-1', kind: 'dependency',
    source: 'cmdb', checkedAt, siteId: 'tenant-1', recordId: 'BB-1', items: depItems,
    extra: { edges: [] },
    completeness: dependencyCompletenessFor(depItems, 'cmdb', 'deps + per-class inventory', checkedAt, 'cmdb'), privateKey }),
    /declares no scope/);
  const core = [['backup', 'backup'], ['restoreTarget', 'restoreTarget'],
    ['identityAdmin', 'identity'], ['appsAutomation', 'automation'],
    ['runbookOwner', 'runbook'], ['service', 'service']]
    .map(([id, type]) => ({ id, type, status: 'ready' }));
  assertPolicyRejected(buildSignedEvidence({ connectorId: 'vendor-1', kind: 'dependency',
    source: 'cmdb', checkedAt, siteId: 'tenant-1', recordId: 'BB-1', items: core,
    extra: { scope: { projects: ['KAN'], spaces: ['FIN'] },
      edges: [...core.filter(n => n.id !== 'service')
        .map(n => ({ from: 'service', to: n.id, relation: 'requires' })),
        { from: 'backup', to: 'service', relation: 'requires' }] },
    completeness: dependencyCompletenessFor(core, 'cmdb', 'deps + per-class inventory', checkedAt, 'cmdb'), privateKey }),
    /dependency cycle/);
  // Drill evidence whose semantic validation detail has a failed check.
  const checkIds = ['issue_project_refs', 'page_space_refs', 'attachment_issue_refs',
    'project_permission_refs', 'project_workflow_refs', 'issue_status_refs',
    'metadata_completeness', 'duplicate_keys'];
  const drillItem = { restoreId: 'd1', completedAt: checkedAt,
    measuredRtoHours: 1, measuredRpoHours: 1, countsAfter: { projects: 1, spaces: 1 },
    validation: { semantic: {
    ok: true, violationCount: 0, counts: { projects: 1, spaces: 1 },
    checks: checkIds.map(id => ({ id, checked: true, pass: id !== 'duplicate_keys',
      checkedCount: 1, violationCount: 0, violations: [] })) } } };
  assertPolicyRejected(buildSignedEvidence({ connectorId: 'drill-conn', kind: 'drill',
    source: 'drill harness', checkedAt, siteId: 'tenant-1', recordId: 'BB-1',
    items: [drillItem],
    completeness: completenessFor([drillItem], 'manifest recount', 'bundle', checkedAt, 'op'),
    privateKey }), /semantic check duplicate_keys failed\/skipped/);
});
