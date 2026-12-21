// Realistic-tenant replica: calibrated shape, empty-target restore,
// full semantic verification (comment/attachment/relation identity),
// raw below 80, remediation crosses 80, independent Python verifier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';
import { realisticSourceManifest, restoreRealisticToEmpty,
  remediateRealistic, realisticTenantReport, emptyTargetPreState,
  REALISTIC_LABEL } from '../src/core/realistic-tenant.js';

test('realistic: shape calibrated to documented live capture', () => {
  const s = realisticSourceManifest();
  const n = k => s.components[k].items.length;
  assert.equal(n('configuration'), 101);
  assert.equal(n('permission'), 585);
  assert.equal(n('user'), 40);
  assert.equal(n('dependency'), 7);
  assert.equal(n('workflow'), 4);
  const kinds = {};
  for (const i of s.components.data.items)
    kinds[i.fields.kind] = (kinds[i.fields.kind] || 0) + 1;
  assert.deepEqual(kinds, { issue: 96, comment: 202, attachment: 61,
    relation: 79, page: 47 });
  // Attachment identity carries content hash + size, comment carries
  // author + body hash, relation carries both endpoints.
  const att = s.components.data.items.find(i => i.fields.kind === 'attachment');
  assert.match(att.fields.sha256, /^[0-9a-f]{64}$/);
  assert.ok(att.fields.sizeBytes > 0 && att.fields.issueKey);
  const com = s.components.data.items.find(i => i.fields.kind === 'comment');
  assert.ok(com.fields.author && com.fields.bodyHash && com.fields.issueKey);
  const rel = s.components.data.items.find(i => i.fields.kind === 'relation');
  assert.ok(rel.fields.from && rel.fields.to && rel.fields.type);
});

test('realistic: deterministic — same seed, same tenant', () => {
  assert.deepEqual(realisticSourceManifest(), realisticSourceManifest());
  assert.notDeepEqual(realisticSourceManifest(1), realisticSourceManifest(2));
});

test('realistic: restore refuses a non-empty target', () => {
  const s = realisticSourceManifest();
  assert.throws(() => restoreRealisticToEmpty(s,
    { verifiedEmpty: false, counts: { issues: 3 } }), /not verified empty/);
  assert.throws(() => restoreRealisticToEmpty(s,
    { verifiedEmpty: true, counts: { issues: 1 } }), /not verified empty/);
  assert.ok(restoreRealisticToEmpty(s, emptyTargetPreState()));
});

test('realistic: raw empty-target restore 72.1, zero UNVERIFIED, PARTIALLY PROVEN tier', () => {
  const r = realisticTenantReport();
  assert.match(r.label, /not live evidence/);
  assert.equal(r.productionEvidence, false);
  assert.equal(r.raw.score, 72.1);
  assert.ok(r.raw.score < 80);
  assert.deepEqual(r.raw.unverifiedComponents, []);
  assert.match(r.raw.verdict, /RECOVERY PARTIALLY PROVEN/);
  // Observed transformations, item-level: permission 322/3/260,
  // configuration 80 identical / 21 missing / 8 migrated extra,
  // dependency apps missing, users mapped + 9 extra.
  assert.deepEqual(r.raw.components.permission.counts,
    { identical: 322, changed: 3, missing: 260, extra: 0 });
  assert.deepEqual(r.raw.components.configuration.counts,
    { identical: 80, changed: 0, missing: 21, extra: 8 });
  assert.equal(r.raw.components.dependency.counts.missing, 3);
  assert.equal(r.raw.components.user.counts.identical, 40);
  assert.equal(r.raw.components.user.counts.extra, 9);
  assert.deepEqual(r.dataSubCounts.droppedInTransfer,
    { comment: 5, attachment: 2, relation: 2 });
});

test('realistic: vendor issue + page remaps stay changed after remediation', () => {
  const s = realisticSourceManifest();
  const restored = restoreRealisticToEmpty(s);
  const vendor = restored.components.data.items
    .find(i => i.restoredFrom === 'KAN-7');
  assert.equal(vendor.id, 'KAN-35');
  assert.notEqual(vendor.fields.created,
    s.components.data.items.find(i => i.id === 'KAN-7').fields.created);
  const pages = restored.components.data.items
    .filter(i => i.fields.kind === 'page');
  assert.ok(pages.every(p => p.restoredFrom && p.id !== p.restoredFrom));
  const diff = semanticRecoveryDiff(s, remediateRealistic(s, restored));
  const data = diff.components.find(c => c.component === 'data');
  assert.equal(data.counts.changed, 48); // 47 pages + vendor issue
  assert.equal(data.counts.missing, 0);
});

test('realistic: remediation crosses 80 (91.0) without laundering to 100', () => {
  const r = realisticTenantReport();
  assert.equal(r.remediated.score, 91);
  assert.ok(r.remediated.score >= 80 && r.remediated.score < 100);
  assert.match(r.remediated.verdict, /RECOVERY PARTIALLY PROVEN/);
  for (const name of ['configuration', 'permission', 'user', 'dependency'])
    assert.equal(r.remediated.components[name].status, 'IDENTICAL', name);
  // Live boundary untouched by replica success.
  assert.match(r.liveBoundary, /51\.1\/100/);
  assert.match(r.liveBoundary, /66\.4\/100/);
});

test('realistic: CLI writes bundle; Python verifier independently ok', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bb-realistic-'));
  const bundle = join(dir, 'evidence-bundle.json');
  execFileSync('node', ['connector/realistic-tenant-drill.mjs',
    '--write', bundle], { encoding: 'utf8' });
  const out = JSON.parse(execFileSync('python3',
    ['connector/verify-realistic-tenant.py', bundle], { encoding: 'utf8' }));
  assert.equal(out.ok, true);
  assert.equal(out.rawScore, 72.1);
  assert.equal(out.remediatedScore, 91);
  // Committed bundle matches a fresh run (deterministic evidence).
  const committed = JSON.parse(readFileSync(
    'docs/realistic-tenant/evidence-bundle.json', 'utf8'));
  assert.equal(committed.checksum, JSON.parse(readFileSync(bundle, 'utf8')).checksum);
});

test('realistic: tampered bundle fails Python verifier', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bb-realistic-'));
  const bundle = join(dir, 'evidence-bundle.json');
  const b = realisticTenantReport();
  writeFileSync(bundle, JSON.stringify({ ...b,
    raw: { ...b.raw, score: 99.9 } }));
  assert.throws(() => execFileSync('python3',
    ['connector/verify-realistic-tenant.py', bundle], { encoding: 'utf8' }));
  assert.match(REALISTIC_LABEL, /not a vendor\/Atlassian restore/);
});
