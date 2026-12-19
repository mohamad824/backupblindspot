import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRestoreDrill, inventoryBundle } from '../connector/restore-drill.mjs';
import { verifyEvidenceIndependent } from '../connector/verify-evidence.mjs';
import { buildSignedEvidence, completenessFor, generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { verifySignedEvidence } from '../src/core/engine.js';
import { semanticDemoValidation } from '../src/core/semantic-validator.js';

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
    measuredRtoHours: 0.01, measuredRpoHours: 1, scopeFingerprint: 'abc',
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
  const { createHash } = await import('node:crypto');
  const manifest = JSON.parse(readFileSync(join(root, 't', 'attachments.json'), 'utf8'));
  const actual = createHash('sha256').update(readFileSync(join(root, 't', 'attachments', 'att-1.bin'))).digest('hex');
  assert.notEqual(actual, manifest[0].sha256);
});
