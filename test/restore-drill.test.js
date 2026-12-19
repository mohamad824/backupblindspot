import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRestoreDrill, inventoryBundle, findBundleRoot, assertSafeZipEntries } from '../connector/restore-drill.mjs';
import { verifyEvidenceIndependent } from '../connector/verify-evidence.mjs';
import { buildSignedEvidence, completenessFor, generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { verifySignedEvidence } from '../src/core/engine.js';
import { semanticDemoValidation, semanticValidationOk } from '../src/core/semantic-validator.js';

function makeBundle() {
  const dir = mkdtempSync(join(tmpdir(), 'bb-bundle-'));
  writeFileSync(join(dir, 'projects.json'), JSON.stringify([{ key: 'KAN' }, { key: 'OPS' }]));
  writeFileSync(join(dir, 'spaces.json'), JSON.stringify([{ key: 'FIN' }]));
  writeFileSync(join(dir, 'issues.json'), JSON.stringify([{ key: 'KAN-1' }, { key: 'KAN-2' }, { key: 'OPS-1' }]));
  writeFileSync(join(dir, 'pages.json'), JSON.stringify([{ id: '1', title: 'SOP' }]));
  mkdirSync(join(dir, 'attachments'));
  writeFileSync(join(dir, 'attachments', 'a.txt'), 'attachment-bytes');
  return dir;
}

test('restore drill: real backup->empty target->validate cycle', () => {
  const bundle = makeBundle();
  const root = mkdtempSync(join(tmpdir(), 'bb-drill-'));
  const drill = runRestoreDrill({ bundleDir: bundle, archiveDir: join(root, 'archive'), targetDir: join(root, 'target') });
  assert.equal(drill.validation.countsMatch, true);
  assert.equal(drill.validation.samplesMatch, true);
  assert.equal(drill.countsAfter.projects, 2);
  assert.equal(drill.countsAfter.issues, 3);
  assert.equal(drill.countsAfter.attachments, 1);
  assert.ok(drill.measuredRtoHours > 0);
});

test('restore drill refuses non-empty target (empty-target rule)', () => {
  const bundle = makeBundle();
  const root = mkdtempSync(join(tmpdir(), 'bb-drill-'));
  const target = join(root, 'target'); mkdirSync(target);
  writeFileSync(join(target, 'existing.txt'), 'x');
  assert.throws(() => runRestoreDrill({ bundleDir: bundle, archiveDir: join(root, 'a'), targetDir: target }),
    /not empty/);
});

test('tampered archive is detected by validation rehash', () => {
  const bundle = makeBundle();
  const root = mkdtempSync(join(tmpdir(), 'bb-drill-'));
  const drill = runRestoreDrill({ bundleDir: bundle, archiveDir: join(root, 'archive'), targetDir: join(root, 'target') });
  writeFileSync(join(root, 'target', 'issues.json'), '[]');
  const after = inventoryBundle(join(root, 'target'));
  assert.notEqual(after.counts.issues, drill.countsBefore.issues);
});

test('drill evidence: engine and independent verifier agree; forgery rejected by both', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const now = new Date().toISOString();
  const item = { restoreId: 'd1', target: 'empty sandbox', completedAt: now,
    measuredRtoHours: 0.01, measuredRpoHours: 0.00008472222222222222, scopeFingerprint: 'abc',
    countsAfter: { projects: 2, spaces: 1 },
    validation: { countsMatch: true, samplesMatch: true, attachmentsMatch: true,
      attachmentsChecked: true, permissionsChecked: true,
      semantic: semanticDemoValidation() } };
  const ev = buildSignedEvidence({ connectorId: 'drill-conn', kind: 'drill',
    source: 'export-bundle restore drill harness', checkedAt: now,
    siteId: 'tenant-1', recordId: 'BB-LIVE-CHECK', items: [item],
    completeness: completenessFor([item], 'manifest recount+rehash', 'bundle', now, 'op'),
    privateKey });
  const record = { id: 'BB-LIVE-CHECK', siteId: 'tenant-1' };
  const ctx = { tenantId: 'tenant-1', trustedConnectors: { 'drill-conn':
    { publicKey, kinds: ['drill'], siteId: 'tenant-1', status: 'approved', approvedBy: 'admin' } } };
  assert.equal(verifySignedEvidence(ev, record, 'drill', Date.now(), ctx).ok, true);
  assert.equal(verifyEvidenceIndependent(ev, publicKey).ok, true);
  const evFile = join(mkdtempSync(join(tmpdir(), 'bb-ev-')), 'evidence.json');
  writeFileSync(evFile, JSON.stringify(ev));
  const py = JSON.parse(execFileSync('python3',
    ['connector/verify-evidence.py', evFile, publicKey], { encoding: 'utf8' }));
  assert.equal(py.ok, true, `python verifier disagrees: ${py.reason || ''}`);
  const forged = structuredClone(ev);
  forged.payload.items[0].measuredRtoHours = 0;
  assert.equal(verifySignedEvidence(forged, record, 'drill', Date.now(), ctx).ok, false);
  assert.equal(verifyEvidenceIndependent(forged, publicKey).ok, false);
  const other = generateConnectorKeyPair();
  assert.equal(verifyEvidenceIndependent(ev, other.publicKey).ok, false);
});

test('synthetic export generator + attachment manifest validation', async () => {
  const { makeSyntheticExport } = await import('../connector/make-synthetic-export.mjs');
  const root = mkdtempSync(join(tmpdir(), 'bb-synth-'));
  const bundle = makeSyntheticExport(join(root, 'export'));
  const drill = runRestoreDrill({ bundleDir: bundle, archiveDir: join(root, 'a'), targetDir: join(root, 't') });
  assert.equal(drill.countsAfter.users, 12);
  assert.equal(drill.countsAfter.automationRules, 6);
  assert.equal(drill.countsAfter.appDataRecords, 15);
  assert.equal(drill.validation.attachmentManifestChecked, 10);
  assert.deepEqual(drill.validation.attachmentFailures, []);
  assert.equal(drill.validation.semantic.ok, true);
  // Corrupt a restored attachment binary: manifest hash must catch it.
  writeFileSync(join(root, 't', 'attachments', 'att-1.bin'), 'corrupted');
  const manifest = JSON.parse(readFileSync(join(root, 't', 'attachments.json'), 'utf8'));
  const actual = createHash('sha256').update(readFileSync(join(root, 't', 'attachments', 'att-1.bin'))).digest('hex');
  assert.notEqual(actual, manifest[0].sha256);
});

test('operator bundle wrapped in one top folder (typical vendor zip) drills fully', () => {
  const root = mkdtempSync(join(tmpdir(), 'bb-nested-'));
  const inner = join(root, 'bundle', 'export-2026');
  mkdirSync(join(inner, 'attachments'), { recursive: true });
  writeFileSync(join(inner, 'projects.json'),
    JSON.stringify([{ key: 'KAN', permissionScheme: 'default', workflow: 'default' }]));
  writeFileSync(join(inner, 'spaces.json'), JSON.stringify([{ key: 'FIN' }]));
  writeFileSync(join(inner, 'issues.json'),
    JSON.stringify([{ key: 'KAN-1', projectKey: 'KAN', status: 'Done' }]));
  writeFileSync(join(inner, 'pages.json'),
    JSON.stringify([{ id: '1', spaceKey: 'FIN', title: 'SOP' }]));
  writeFileSync(join(inner, 'permission-schemes.json'), JSON.stringify([{ key: 'default' }]));
  writeFileSync(join(inner, 'workflows.json'), JSON.stringify([{ key: 'default' }]));
  writeFileSync(join(inner, 'statuses.json'), JSON.stringify([{ name: 'Done' }]));
  writeFileSync(join(inner, 'attachments', 'a.txt'), 'attachment-bytes');
  writeFileSync(join(inner, 'attachments.json'), JSON.stringify([{ id: 'a1', issueKey: 'KAN-1',
    path: 'attachments/a.txt', bytes: 16,
    sha256: createHash('sha256').update('attachment-bytes').digest('hex') }]));
  const drill = runRestoreDrill({ bundleDir: join(root, 'bundle'),
    archiveDir: join(root, 'archive'), targetDir: join(root, 'target') });
  assert.equal(drill.countsAfter.projects, 1);
  assert.equal(drill.countsAfter.attachments, 1);
  assert.equal(drill.validation.attachmentManifestChecked, 1);
  assert.deepEqual(drill.validation.attachmentFailures, []);
  assert.equal(drill.validation.semantic.ok, true);
});

test('REST-style wrapped arrays are counted and semantically checked, not vacuous', () => {
  const root = mkdtempSync(join(tmpdir(), 'bb-wrapped-'));
  const bundle = join(root, 'bundle'); mkdirSync(bundle, { recursive: true });
  writeFileSync(join(bundle, 'projects.json'), JSON.stringify({ values: [{ key: 'KAN' }] }));
  writeFileSync(join(bundle, 'spaces.json'), JSON.stringify({ results: [{ key: 'FIN' }] }));
  // Issue references a project that does not exist: must be caught, proving
  // the wrapped issues array was really read (not treated as empty).
  writeFileSync(join(bundle, 'issues.json'),
    JSON.stringify({ issues: [{ key: 'GHOST-1', projectKey: 'GHOST', status: 'Done' }] }));
  const drill = runRestoreDrill({ bundleDir: bundle,
    archiveDir: join(root, 'archive'), targetDir: join(root, 'target') });
  assert.equal(drill.countsAfter.projects, 1);
  assert.equal(drill.countsAfter.spaces, 1);
  assert.equal(drill.countsAfter.issues, 1);
  const refs = drill.validation.semantic.checks.find(c => c.id === 'issue_project_refs');
  assert.equal(refs.checked, true);
  assert.equal(refs.pass, false);
  assert.equal(drill.validation.semantic.ok, false);
});

test('present-but-unreadable data file fails explicitly, never silently absent', () => {
  const root = mkdtempSync(join(tmpdir(), 'bb-badshape-'));
  const bundle = join(root, 'bundle'); mkdirSync(bundle, { recursive: true });
  writeFileSync(join(bundle, 'projects.json'), '<entities>xml export</entities>');
  assert.throws(() => inventoryBundle(bundle), /projects\.json is not valid JSON/);
  writeFileSync(join(bundle, 'projects.json'), JSON.stringify({ unexpected: 1 }));
  assert.throws(() => inventoryBundle(bundle), /projects\.json has an unrecognized shape/);
});

test('zip-slip variants rejected; ambiguous bundle root fails closed', () => {
  assert.doesNotThrow(() => assertSafeZipEntries(['export/projects.json', 'export/attachments/a.txt']));
  for (const bad of [['../evil'], ['..\\evil'], ['/abs/path'], ['C:\\evil'], ['a/../../b']])
    assert.throws(() => assertSafeZipEntries(bad), /zip-slip/);
  const root = mkdtempSync(join(tmpdir(), 'bb-ambig-'));
  for (const sub of ['jira', 'confluence']) {
    mkdirSync(join(root, sub), { recursive: true });
    writeFileSync(join(root, sub, 'projects.json'), '[]');
  }
  assert.equal(findBundleRoot(root), root);
  assert.equal(inventoryBundle(root).counts.projects, 0);
});

test('vacuous semantic pass: checkedCount 0 fails engine contents gate + both verifiers', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const now = new Date().toISOString();
  const semantic = semanticDemoValidation();
  for (const c of semantic.checks) c.checkedCount = 0;
  const item = { restoreId: 'd-vacuous', target: 'empty sandbox', completedAt: now,
    measuredRtoHours: 0.01, measuredRpoHours: 0.01, scopeFingerprint: 'abc',
    countsAfter: { projects: 2, spaces: 2, issues: 2, pages: 1, attachments: 1 },
    validation: { countsMatch: true, samplesMatch: true, attachmentsMatch: true,
      attachmentsChecked: true, permissionsChecked: true, semantic } };
  const ev = buildSignedEvidence({ connectorId: 'drill-conn', kind: 'drill',
    source: 'export-bundle restore drill harness', checkedAt: now,
    siteId: 'tenant-1', recordId: 'BB-LIVE-CHECK', items: [item],
    completeness: completenessFor([item], 'manifest recount+rehash', 'bundle', now, 'op'),
    privateKey });
  const record = { id: 'BB-LIVE-CHECK', siteId: 'tenant-1' };
  const ctx = { tenantId: 'tenant-1', trustedConnectors: { 'drill-conn':
    { publicKey, kinds: ['drill'], siteId: 'tenant-1', status: 'approved', approvedBy: 'admin' } } };
  // Signature layer: authentic evidence. Contents layer: vacuous, never
  // RECOVERABLE-grade; both independent verifiers reject it outright.
  assert.equal(verifySignedEvidence(ev, record, 'drill', Date.now(), ctx).ok, true);
  assert.equal(semanticValidationOk(item.validation), false);
  const node = verifyEvidenceIndependent(ev, publicKey);
  assert.equal(node.ok, false);
  assert.match(node.reason, /vacuous pass/);
  const evFile = join(mkdtempSync(join(tmpdir(), 'bb-ev-')), 'evidence.json');
  writeFileSync(evFile, JSON.stringify(ev));
  let py;
  try {
    py = JSON.parse(execFileSync('python3',
      ['connector/verify-evidence.py', evFile, publicKey], { encoding: 'utf8' }));
  } catch (e) { py = JSON.parse(e.stdout); }
  assert.equal(py.ok, false);
  assert.match(py.reason, /vacuous pass/);
});
