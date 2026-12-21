// Semantic Recovery Diff: before/after classification per component,
// weighted completeness score (never 100 over unverified/missing/changed),
// hash-chained signed Recovery Evidence Certificate with independent
// Node+Python verifiers, recorded-real fixture honesty, engine gate over
// diff summaries in signed drill evidence, and empty-target drill wiring.
// Fixtures are labelled synthetic except the recorded-real fixture, which
// encodes only documented 20 Dec 2026 blindspots (composite, not live).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { semanticRecoveryDiff, completenessScore, diffSummary, diffSummaryOk,
  buildRecoveryCertificate, signRecoveryCertificate,
  verifyRecoveryCertificate, DIFF_COMPONENTS }
  from '../src/core/semantic-recovery-diff.js';
import { recordedRealDiff, RECORDED_REAL_LABEL, recordedRealV2Diff,
  RECORDED_REAL_V2_LABEL }
  from '../src/core/recovery-diff-fixture.js';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor }
  from '../src/core/signed-evidence.js';
import { evaluate, CRITICAL_SURFACES, scopeFingerprint }
  from '../src/core/engine.js';
import { semanticDemoValidation } from '../src/core/semantic-validator.js';
import { coreDependencyNodes, coreDependencyEdges, dependencyCompletenessFor }
  from '../src/core/dependency-graph.js';
import { verifyCertificate } from '../connector/verify-recovery-certificate.mjs';

const comp = (items) => ({ present: true, items });
const fullManifest = (overrides = {}, meta = {}) => ({
  label: meta.label || 'manifest', targetKind: meta.targetKind || 'isolated-empty',
  origin: meta.origin || 'synthetic-test',
  components: Object.fromEntries(DIFF_COMPONENTS.map(name => [name,
    comp(overrides[name] ?? [{ id: `${name}-1`, fields: { name: name } }])])),
});
const byComponent = diff => Object.fromEntries(
  diff.components.map(c => [c.component, c]));

test('identical manifests: every component IDENTICAL, score 100, complete', () => {
  const diff = semanticRecoveryDiff(fullManifest(), fullManifest());
  assert.ok(diff.components.every(c => c.status === 'IDENTICAL' && c.credit === 1));
  assert.equal(diff.score, 100);
  assert.equal(diff.complete, true);
  assert.match(diff.verdict, /IDENTICAL/);
  // Verified-empty on both sides is identical, not unverified.
  const empty = fullManifest(Object.fromEntries(
    DIFF_COMPONENTS.map(n => [n, []])));
  assert.equal(semanticRecoveryDiff(empty, empty).score, 100);
});

test('semantic field diffs: key remap, priority migrated, created reset, resolution lost', () => {
  const source = fullManifest({ data: [
    { id: 'KAN-7', fields: { priority: 'Low', status: 'Done',
      resolution: 'Done', created: '2026-12-01T00:00:00Z' } }] });
  const restored = fullManifest({ data: [
    { id: 'KAN-8', restoredFrom: 'KAN-7',
      fields: { priority: 'Low (migrated)', status: 'Done',
        resolution: 'Unresolved', created: '2026-12-20T00:00:00Z' } }] });
  const diff = semanticRecoveryDiff(source, restored);
  const data = byComponent(diff).data;
  assert.equal(data.status, 'CHANGED');
  assert.deepEqual(data.missing, []);
  const kinds = Object.fromEntries(data.changed[0].diffs.map(d => [d.field, d.kind]));
  assert.equal(kinds.id, 'identity-remapped');
  assert.equal(kinds.priority, 'scheme-value-migrated');
  assert.equal(kinds.created, 'created-reset');
  assert.equal(kinds.resolution, 'field-lost');
  assert.ok(diff.score < 100 && !diff.complete);
});

test('missing items and extra items: MISSING/CHANGED, never identical', () => {
  const source = fullManifest({ data: [{ id: 'A-1', fields: {} },
    { id: 'A-2', fields: {} }] });
  const restored = fullManifest({ data: [{ id: 'A-1', fields: {} },
    { id: 'A-9', fields: {} }] });
  const data = byComponent(semanticRecoveryDiff(source, restored)).data;
  assert.equal(data.status, 'CHANGED');
  assert.deepEqual(data.missing, ['A-2']);
  assert.deepEqual(data.extra, ['A-9']);
  const gone = byComponent(semanticRecoveryDiff(
    fullManifest({ permission: [{ id: 'scheme-1', fields: {} }] }),
    fullManifest({ permission: [] }))).permission;
  assert.equal(gone.status, 'MISSING');
  assert.equal(gone.credit, 0);
});

test('absent registry is UNVERIFIED fail-closed, score capped below 100', () => {
  const source = fullManifest();
  const restored = fullManifest();
  delete restored.components.permission;
  delete restored.components.workflow;
  const diff = semanticRecoveryDiff(source, restored);
  const c = byComponent(diff);
  assert.equal(c.permission.status, 'UNVERIFIED');
  assert.equal(c.workflow.status, 'UNVERIFIED');
  assert.equal(c.permission.credit, 0);
  assert.match(c.permission.reason, /absent from restored manifest/);
  assert.deepEqual(diff.unverifiedComponents, ['permission', 'workflow']);
  assert.ok(diff.score < 100 && !diff.complete);
  assert.match(diff.verdict, /RECOVERY NOT PROVEN/);
  // Duplicate/unkeyed items cannot be diffed: UNVERIFIED, not a guess.
  const dup = semanticRecoveryDiff(fullManifest({ user: [
    { id: 'u1', fields: {} }, { id: 'u1', fields: {} }] }), fullManifest());
  assert.equal(byComponent(dup).user.status, 'UNVERIFIED');
});

test('score: weighted, re-derivable, lying summaries rejected', () => {
  const diff = semanticRecoveryDiff(fullManifest(),
    fullManifest({ data: [] }));
  assert.equal(diff.score, 70); // data weight 30 lost, rest identical
  assert.deepEqual(completenessScore(diff.components),
    { score: 70, complete: false, capReason: diff.capReason });
  const summary = diffSummary(diff);
  assert.equal(diffSummaryOk(summary).ok, true);
  assert.equal(diffSummaryOk({ ...summary, score: 100 }).ok, false);
  assert.equal(diffSummaryOk({ ...summary, complete: true }).ok, false);
  const unverifiedCredit = structuredClone(summary);
  unverifiedCredit.components[0].status = 'UNVERIFIED'; // credit stays 0 here
  unverifiedCredit.components[0].credit = 0.5;
  assert.equal(diffSummaryOk(unverifiedCredit).ok, false);
});

test('recorded-real fixture: documented blindspots, score 25, NOT PROVEN', () => {
  const { diff } = recordedRealDiff();
  assert.match(RECORDED_REAL_LABEL, /recorded-real/);
  assert.match(RECORDED_REAL_LABEL, /not a live run/);
  const c = byComponent(diff);
  assert.equal(c.data.status, 'CHANGED');
  assert.ok(!c.data.identical.includes('KAN-7'));
  const kan = c.data.changed.find(x => x.id === 'KAN-7');
  assert.equal(kan.restoredId, 'KAN-8');
  assert.ok(kan.diffs.some(d => d.kind === 'identity-remapped'));
  assert.ok(kan.diffs.some(d => d.field === 'created'));
  const svs = c.data.changed.find(x => x.id === 'SVS2-4');
  assert.ok(svs.diffs.some(d => d.field === 'priority' &&
    d.before === 'Low' && d.after === 'Low (migrated)' &&
    d.kind === 'scheme-value-migrated'));
  const page = c.data.changed.find(x => x.id === '851971');
  assert.equal(page.restoredId, '5439504');
  assert.deepEqual(diff.unverifiedComponents,
    ['configuration', 'permission', 'workflow', 'user', 'dependency']);
  assert.equal(diff.score, 25);
  assert.equal(diff.complete, false);
  assert.match(diff.verdict, /RECOVERY NOT PROVEN/);
  // v2 encodes documented 21 Dec aggregate evidence without rewriting v1:
  // actual 66.4 (user UNVERIFIED), still NOT PROVEN; 80+ is projection-only.
  const v2 = recordedRealV2Diff().diff;
  assert.match(RECORDED_REAL_V2_LABEL, /aggregate evidence/);
  assert.equal(v2.score, 66.4);
  assert.deepEqual(v2.unverifiedComponents, ['user']);
  assert.equal(byComponent(v2).workflow.status, 'IDENTICAL');
  assert.match(v2.verdict, /RECOVERY NOT PROVEN/);
});

function signedCert(diffOpts = {}) {
  const { source, restored, diff } = recordedRealDiff();
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const cert = signRecoveryCertificate(buildRecoveryCertificate({
    diff, sourceManifest: source, restoredManifest: restored,
    prevCertificateHash: 'a'.repeat(64),
    issuedAt: new Date().toISOString(), issuer: 'test examiner',
    ...diffOpts }), privateKey);
  return { cert, publicKey };
}

test('certificate: hash-chained, signed, independently verifiable (Node+Python)', () => {
  const { cert, publicKey } = signedCert();
  assert.equal(cert.productionEvidence, false);
  assert.ok(cert.notProven.includes(
    'pure clean/empty Atlassian tenant restore'));
  assert.equal(verifyRecoveryCertificate(cert, publicKey,
    { expectedPrevHash: 'a'.repeat(64) }).ok, true);
  assert.equal(verifyRecoveryCertificate(cert, publicKey,
    { expectedPrevHash: 'b'.repeat(64) }).ok, false);
  assert.equal(verifyCertificate(cert, publicKey, 'a'.repeat(64)).ok, true);
  const dir = mkdtempSync(join(tmpdir(), 'bb-cert-'));
  const file = join(dir, 'cert.json');
  writeFileSync(file, JSON.stringify(cert, null, 2));
  const py = JSON.parse(execFileSync('python3',
    ['connector/verify-recovery-certificate.py', file, publicKey,
     'a'.repeat(64)], { encoding: 'utf8' }));
  assert.equal(py.ok, true);
  assert.equal(py.score, 25);
  const node = JSON.parse(execFileSync('node',
    ['connector/verify-recovery-certificate.mjs', file, publicKey,
     'a'.repeat(64)], { encoding: 'utf8' }));
  assert.equal(node.ok, true);
});

test('certificate tamper detected by app, Node and Python verifiers', () => {
  const { cert, publicKey } = signedCert();
  const tampered = structuredClone(cert);
  tampered.score = 100; tampered.complete = true;
  assert.equal(verifyRecoveryCertificate(tampered, publicKey).ok, false);
  assert.equal(verifyCertificate(tampered, publicKey).ok, false);
  const dir = mkdtempSync(join(tmpdir(), 'bb-cert-tamper-'));
  const file = join(dir, 'cert.json');
  writeFileSync(file, JSON.stringify(tampered));
  assert.throws(() => execFileSync('python3',
    ['connector/verify-recovery-certificate.py', file, publicKey],
    { encoding: 'utf8' }));
  // Re-signing a tampered body under a new key still fails policy (100 over
  // unverified components is not re-derivable).
  const { privateKey } = generateConnectorKeyPair();
  const { signature, certificateHash, ...body } = tampered;
  assert.throws(() => signRecoveryCertificate(
    { ...body, certificateHash }, privateKey), /hash mismatch/);
});

test('relabel isolated-empty as clean-site is refused at build and verify', () => {
  assert.throws(() => signedCert({ claimCleanSite: true }),
    /refusing to certify isolated-empty/);
  assert.throws(() => signedCert({ productionEvidence: true }),
    /refusing to certify/);
  const { cert, publicKey } = signedCert();
  const relabelled = { ...cert, productionEvidence: true,
    verdict: 'clean-site restore proven' };
  assert.equal(verifyRecoveryCertificate(relabelled, publicKey).ok, false);
  assert.equal(verifyCertificate(relabelled, publicKey).ok, false);
  const summary = { ...diffSummary(recordedRealDiff().diff),
    verdict: 'clean-site restore proven' };
  assert.equal(diffSummaryOk(summary).ok, false);
});

// Engine gate: signed drill evidence carrying a diff summary.
function recordWithDiff(summary) {
  const now = new Date();
  const checkedAt = now.toISOString();
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const inventory = { status: 'ok', projects: ['KAN', 'OPS'],
    spaces: ['FIN', 'ENG'] };
  const fingerprint = scopeFingerprint({ tenantId: 'demo-site',
    projects: inventory.projects, spaces: inventory.spaces,
    surfaces: CRITICAL_SURFACES });
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const base = { connectorId: 'demo-connector', source: 'labelled demo',
    checkedAt, siteId: 'demo-site', recordId: 'BB-DEMO-JUDGE', privateKey };
  const coverageEvidence = buildSignedEvidence({ ...base, kind: 'coverage',
    items, backup: { backupId: 'b1', status: 'complete',
      createdAt: new Date(now - 3600e3).toISOString(),
      expiresAt: new Date(now.getTime() + 29 * 864e5).toISOString() },
    completeness: completenessFor(items, 'demo', 'all surfaces', checkedAt, 'demo') });
  const drillItems = [{ restoreId: 'r1', target: 'empty sandbox (demo)',
    completedAt: new Date(now - 10 * 864e5).toISOString(),
    measuredRtoHours: 3, measuredRpoHours: 12, scopeFingerprint: fingerprint,
    countsAfter: { projects: 2, spaces: 2, issues: 2, pages: 1, attachments: 1 },
    validation: { countsMatch: true, samplesMatch: true,
      attachmentsChecked: true, permissionsChecked: true,
      semantic: semanticDemoValidation(),
      ...(summary ? { semanticRecoveryDiff: summary } : {}) } }];
  const drillEvidence = buildSignedEvidence({ ...base, kind: 'drill',
    items: drillItems,
    completeness: completenessFor(drillItems, 'demo drill', 'drill', checkedAt, 'demo') });
  const depNodes = coreDependencyNodes();
  const dependencyEvidence = buildSignedEvidence({ ...base, kind: 'dependency',
    items: depNodes,
    extra: { edges: coreDependencyEdges(),
      scope: { projects: inventory.projects, spaces: inventory.spaces } },
    completeness: dependencyCompletenessFor(depNodes, 'demo graph',
      'core + per-class', checkedAt, 'demo') });
  const record = { id: 'BB-DEMO-JUDGE', siteId: 'demo-site', demo: true,
    environment: 'demo',
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: 24, rtoHours: 8,
    connectors: { 'demo-connector': { publicKey,
      kinds: ['coverage', 'drill', 'dependency'], trustLevel: 'demo',
      siteId: 'demo-site', status: 'approved' } },
    dependencies: {}, coverageEvidence, drillEvidence, dependencyEvidence };
  const ctx = { checkedAt, inventory, graph: { status: 'ok', teams: [],
    goals: [] }, tenantId: 'demo-site', source: 'demo-scenario' };
  return { record, ctx };
}

test('engine gate: identical diff keeps RECOVERABLE; mutated data drops it', () => {
  const identical = diffSummary(semanticRecoveryDiff(
    fullManifest(), fullManifest()));
  let { record, ctx } = recordWithDiff(identical);
  let r = evaluate(record, ctx);
  assert.equal(r.recovery, 'RECOVERABLE');
  assert.equal(r.semanticRecoveryDiff.score, 100);

  const mutated = diffSummary(semanticRecoveryDiff(fullManifest(),
    fullManifest({ data: [{ id: 'data-1',
      fields: { name: 'data', priority: 'Low (migrated)' } }] })));
  ({ record, ctx } = recordWithDiff(mutated));
  r = evaluate(record, ctx);
  assert.notEqual(r.recovery, 'RECOVERABLE');
  assert.ok(r.failedRules.includes('drill_contents_validated'));
  assert.match(r.rules.find(x => x.id === 'drill_contents_validated').detail,
    /semantic recovery diff shows lost\/mutated/);

  const lying = { ...identical, score: 100,
    components: identical.components.map(c => c.component === 'permission'
      ? { ...c, status: 'UNVERIFIED', credit: 0 } : c) };
  ({ record, ctx } = recordWithDiff(lying));
  r = evaluate(record, ctx);
  assert.notEqual(r.recovery, 'RECOVERABLE');
  assert.match(r.rules.find(x => x.id === 'drill_contents_validated').detail,
    /diff rejected/);
});

test('drill harness embeds diff summary; absent registries stay UNVERIFIED', async () => {
  const { runRestoreDrill } = await import('../connector/restore-drill.mjs');
  const { mkdirSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'bb-diff-drill-'));
  const bundle = join(dir, 'bundle'); mkdirSync(bundle, { recursive: true });
  const write = (name, v) => writeFileSync(join(bundle, name), JSON.stringify(v));
  write('projects.json', [{ key: 'KAN', permissionScheme: 'default', workflow: 'default' }]);
  write('spaces.json', [{ key: 'FIN' }]);
  write('issues.json', [{ key: 'KAN-1', projectKey: 'KAN', status: 'To Do', priority: 'Low' }]);
  write('pages.json', [{ id: '1', spaceKey: 'FIN', title: 'SOP' }]);
  write('attachments.json', []);
  const drill = runRestoreDrill({ bundleDir: bundle,
    archiveDir: join(dir, 'archive'), targetDir: join(dir, 'target'),
    targetKind: 'isolated-empty', origin: 'real-export-isolated-target' });
  const summary = drill.validation.semanticRecoveryDiff;
  assert.equal(summary.targetKind, 'isolated-empty');
  assert.ok(summary.unverifiedComponents.includes('permission'));
  assert.ok(summary.unverifiedComponents.includes('workflow'));
  assert.ok(summary.score < 100 && !summary.complete);
  assert.equal(diffSummaryOk(summary).ok, true);
  assert.equal(byComponent(drill.semanticRecoveryDiff).data.status, 'IDENTICAL');
});

test('CLI recorded-real emits diff + certificate verifiable independently', () => {
  const out = JSON.parse(execFileSync('node',
    ['connector/semantic-recovery-diff.mjs', '--recorded-real'],
    { encoding: 'utf8' }));
  assert.match(out.label, /recorded-real/);
  assert.equal(out.diff.score, 25);
  assert.equal(out.certificate.productionEvidence, false);
  assert.equal(verifyCertificate(out.certificate, out.publicKey).ok, true);
  assert.throws(() => execFileSync('node',
    ['connector/semantic-recovery-diff.mjs', '--recorded-real',
     '--claim-clean-site'], { encoding: 'utf8', stdio: 'pipe' }));
});

test('verdict tiers: PARTIALLY PROVEN only complete >=70 zero UNVERIFIED', () => {
  const items = (name, n) => Array.from({ length: n }, (_, i) =>
    ({ id: `${name}-${i}`, fields: { name: `${name}-${i}` } }));
  const full = Object.fromEntries(DIFF_COMPONENTS.map(n => [n, items(n, 10)]));
  // >=70, every component present, changed/missing named: PARTIALLY PROVEN.
  const partial = semanticRecoveryDiff(fullManifest(full),
    fullManifest({ ...full, data: items('data', 5),
      permission: items('permission', 8) }));
  assert.ok(partial.score >= 70, partial.score);
  assert.equal(partial.verdictTier, 'PARTIALLY_PROVEN');
  assert.match(partial.verdict, /RECOVERY PARTIALLY PROVEN/);
  assert.match(partial.verdict, /data/);
  assert.match(partial.verdict, /not RECOVERABLE/);
  assert.equal(diffSummaryOk(diffSummary(partial)).ok, true);
  // Certificate carries the tier and states RECOVERABLE not proven.
  const cert = buildRecoveryCertificate({ diff: partial,
    sourceManifest: fullManifest(full),
    restoredManifest: fullManifest(full),
    issuedAt: '2026-12-21T12:00:00.000Z' });
  assert.equal(cert.verdictTier, 'PARTIALLY_PROVEN');
  assert.ok(cert.notProven.some(s => /RECOVERABLE/.test(s)));
  // Below 70 stays NOT PROVEN even with zero UNVERIFIED.
  const low = semanticRecoveryDiff(fullManifest(full), fullManifest(
    Object.fromEntries(DIFF_COMPONENTS.map(n => [n, items(n, 2)]))));
  assert.ok(low.score < 70, low.score);
  assert.equal(low.verdictTier, 'NOT_PROVEN');
  assert.match(low.verdict, /RECOVERY NOT PROVEN/);
  // Any UNVERIFIED component stays NOT PROVEN however high the rest score.
  const unverifiedManifest = fullManifest(full);
  delete unverifiedManifest.components.user;
  const unverified = semanticRecoveryDiff(fullManifest(full),
    unverifiedManifest);
  assert.equal(unverified.verdictTier, 'NOT_PROVEN');
  assert.match(unverified.verdict, /RECOVERY NOT PROVEN/);
  // 100/100 identical is its own tier, never PARTIALLY PROVEN.
  const identical = semanticRecoveryDiff(fullManifest(full),
    fullManifest(full));
  assert.equal(identical.score, 100);
  assert.equal(identical.verdictTier, 'IDENTICAL');
  // Forged tier/verdict in a summary fails the gate closed.
  const forged = diffSummary(low);
  forged.verdictTier = 'PARTIALLY_PROVEN';
  forged.verdict = 'RECOVERY PARTIALLY PROVEN — forged';
  assert.equal(diffSummaryOk(forged).ok, false);
  const forgedUnverified = diffSummary(unverified);
  forgedUnverified.verdict = 'RECOVERY PARTIALLY PROVEN — forged';
  assert.equal(diffSummaryOk(forgedUnverified).ok, false);
});
