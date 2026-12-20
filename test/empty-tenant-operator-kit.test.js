// Empty-tenant operator kit: readiness gate over a target inventory
// snapshot (non-empty REJECTED, incomplete/stale UNVERIFIED, READY only
// when every check passes), signed empty-pre-state attestation verified by
// Node + independent Python, and the structured owner checklist JSON/MD.
// Fixture data only — no real tenant, no restore is claimed anywhere here:
// pure clean/empty Atlassian tenant restore stays NOT PROVEN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SNAPSHOT_SCHEMA, assessEmptyTenantReadiness, buildEmptyPreStateAttestation,
  buildOperatorChecklist, renderChecklistMarkdown, signAttestationBody,
  snapshotHash, snapshotTemplate, verifyEmptyPreStateAttestation,
} from '../connector/empty-tenant-operator-kit.mjs';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';

const NOW = '2026-12-20T05:00:00.000Z';
function readySnapshot(overrides = {}) {
  const snap = {
    schema: SNAPSHOT_SCHEMA,
    siteUrl: 'https://bb-empty-target.atlassian.net',
    cloudId: '123e4567-e89b-12d3-a456-426614174000',
    organization: 'Fixture Org',
    dataResidencyRegion: 'us-east',
    capturedAt: '2026-12-20T04:30:00.000Z',
    capturedBy: 'fixture operator',
    captureMethod: 'admin project/space/user lists, exhaustive',
    products: { jira: true, confluence: true },
    counts: { projects: 0, spaces: 0, users: 1, issues: 0, pages: 0, attachments: 0 },
    lists: { projectKeys: [], spaceKeys: [], userRefsHashed: ['sha256:fixture-owner'] },
    completeness: {
      projects: { complete: true, method: 'Jira project list, all pages', totalReported: 0 },
      spaces: { complete: true, method: 'Confluence space list, all pages', totalReported: 0 },
      users: { complete: true, method: 'admin user list, all pages', totalReported: 1 },
    },
    allowedOperatorUsers: 1,
    targetHistory: { brandNewSite: true, previouslyContainedData: false },
    source: { siteUrl: 'https://bb-source.atlassian.net',
      cloudId: '123e4567-e89b-12d3-a456-426614174001',
      organization: 'Fixture Org', dataResidencyRegion: 'us-east' },
    restorePlan: { method: 'atlassian-backup-restore',
      plannedStartAt: '2026-12-20T06:00:00.000Z',
      backupCreatedAt: '2026-12-19T06:00:00.000Z' },
  };
  return { ...snap, ...overrides };
}
const assess = snap => assessEmptyTenantReadiness(snap, { now: NOW });
const codes = a => a.reasons.map(r => r.code);

test('ready snapshot: READY attests empty pre-state only, never the restore', () => {
  const a = assess(readySnapshot());
  assert.equal(a.verdict, 'READY');
  assert.equal(a.ready, true);
  assert.deepEqual(a.reasons, []);
  assert.equal(a.productionEvidence, false);
  assert.equal(a.restoreProven, false);
  assert.ok(a.notProven.includes('pure clean/empty Atlassian tenant restore'));
  assert.match(a.snapshotHash, /^[0-9a-f]{64}$/);
  assert.ok(a.checks.every(c => c.status === 'pass'));
});

test('non-empty target is REJECTED: projects, spaces, extra users, captured keys', () => {
  const byProjects = assess(readySnapshot({
    counts: { projects: 2, spaces: 0, users: 1 },
    lists: { projectKeys: ['KAN', 'SRT2'], spaceKeys: [], userRefsHashed: ['sha256:x'] },
    completeness: { ...readySnapshot().completeness,
      projects: { complete: true, method: 'list', totalReported: 2 } },
  }));
  assert.equal(byProjects.verdict, 'REJECTED');
  assert.ok(codes(byProjects).includes('count-projects'));
  const bySpaces = assess(readySnapshot({ counts: { projects: 0, spaces: 1, users: 1 } }));
  assert.equal(bySpaces.verdict, 'REJECTED');
  assert.ok(codes(bySpaces).includes('count-spaces'));
  const byUsers = assess(readySnapshot({
    counts: { projects: 0, spaces: 0, users: 4 },
    completeness: { ...readySnapshot().completeness,
      users: { complete: true, method: 'list', totalReported: 4 } },
    lists: { projectKeys: [], spaceKeys: [],
      userRefsHashed: ['sha256:a', 'sha256:b', 'sha256:c', 'sha256:d'] },
  }));
  assert.equal(byUsers.verdict, 'REJECTED');
  assert.ok(codes(byUsers).includes('count-users'));
  // Count says 0 but the captured key list proves otherwise: still rejected.
  const lyingCount = assess(readySnapshot({
    lists: { projectKeys: ['KAN'], spaceKeys: [], userRefsHashed: ['sha256:x'] } }));
  assert.equal(lyingCount.verdict, 'REJECTED');
  assert.ok(codes(lyingCount).includes('list-projects'));
});

test('incomplete snapshot is UNVERIFIED: missing counts, completeness, identity, template', () => {
  assert.equal(assess(snapshotTemplate()).verdict, 'UNVERIFIED');
  assert.equal(assess(null).verdict, 'UNVERIFIED');
  assert.equal(assess({}).verdict, 'UNVERIFIED');
  const noUsers = readySnapshot(); delete noUsers.counts.users;
  const a = assess(noUsers);
  assert.equal(a.verdict, 'UNVERIFIED');
  assert.ok(codes(a).includes('count-users'));
  const noCompleteness = readySnapshot({
    completeness: { projects: { complete: true, method: 'list' } } });
  assert.equal(assess(noCompleteness).verdict, 'UNVERIFIED');
  assert.ok(codes(assess(noCompleteness)).includes('completeness-spaces'));
  const zeroUsers = assess(readySnapshot({ counts: { projects: 0, spaces: 0, users: 0 },
    completeness: { ...readySnapshot().completeness,
      users: { complete: true, method: 'list', totalReported: 0 } },
    lists: { projectKeys: [], spaceKeys: [], userRefsHashed: [] } }));
  assert.equal(zeroUsers.verdict, 'UNVERIFIED'); // implausible, not a pass
  const inconsistent = assess(readySnapshot({
    completeness: { ...readySnapshot().completeness,
      spaces: { complete: true, method: 'list', totalReported: 3 } } }));
  assert.equal(inconsistent.verdict, 'UNVERIFIED');
});

test('stale/future snapshot UNVERIFIED; emptied site and self-target REJECTED', () => {
  const stale = assess(readySnapshot({ capturedAt: '2026-12-18T04:30:00.000Z' }));
  assert.equal(stale.verdict, 'UNVERIFIED');
  assert.ok(codes(stale).includes('snapshot-freshness'));
  const future = assess(readySnapshot({ capturedAt: '2026-12-20T07:00:00.000Z' }));
  assert.equal(future.verdict, 'UNVERIFIED');
  const emptied = assess(readySnapshot({
    targetHistory: { brandNewSite: false, previouslyContainedData: true } }));
  assert.equal(emptied.verdict, 'REJECTED');
  assert.ok(codes(emptied).includes('target-history'));
  const selfTarget = assess(readySnapshot({
    source: { siteUrl: 'https://bb-empty-target.atlassian.net',
      cloudId: '123e4567-e89b-12d3-a456-426614174001',
      organization: 'Fixture Org', dataResidencyRegion: 'us-east' } }));
  assert.equal(selfTarget.verdict, 'REJECTED');
  assert.ok(codes(selfTarget).includes('source-identity'));
});

test('backup-restore plan gates: expired backup / org / region mismatch REJECTED, missing date UNVERIFIED', () => {
  const expired = assess(readySnapshot({ restorePlan: {
    method: 'atlassian-backup-restore', plannedStartAt: NOW,
    backupCreatedAt: '2026-11-01T00:00:00.000Z' } }));
  assert.equal(expired.verdict, 'REJECTED');
  assert.ok(codes(expired).includes('backup-age'));
  const orgMismatch = assess(readySnapshot({ source: {
    ...readySnapshot().source, organization: 'Other Org' } }));
  assert.equal(orgMismatch.verdict, 'REJECTED');
  assert.ok(codes(orgMismatch).includes('same-organization'));
  const regionMismatch = assess(readySnapshot({ source: {
    ...readySnapshot().source, dataResidencyRegion: 'eu-west' } }));
  assert.equal(regionMismatch.verdict, 'REJECTED');
  assert.ok(codes(regionMismatch).includes('same-region'));
  const noDate = assess(readySnapshot({ restorePlan: {
    method: 'atlassian-backup-restore', plannedStartAt: NOW } }));
  assert.equal(noDate.verdict, 'UNVERIFIED');
  // Vendor/data-transfer plans do not need a Backup-and-Restore backup date.
  const vendor = assess(readySnapshot({ restorePlan: { method: 'vendor-restore' } }));
  assert.equal(vendor.verdict, 'READY');
});

function signedFixture() {
  const snapshot = readySnapshot();
  const assessment = assess(snapshot);
  const checklist = buildOperatorChecklist({ snapshot, assessment,
    operator: 'fixture operator', organization: 'Fixture Org', generatedAt: NOW });
  const keys = generateConnectorKeyPair();
  const attestation = buildEmptyPreStateAttestation({ snapshot, assessment, checklist,
    operator: 'fixture operator', organization: 'Fixture Org',
    privateKey: keys.privateKey, publicKey: keys.publicKey, issuedAt: NOW });
  return { snapshot, assessment, checklist, keys, attestation };
}

test('signed attestation verifies (Node), binds snapshot+checklist hashes, expires with freshness', () => {
  const f = signedFixture();
  assert.equal(f.attestation.verdict, 'READY-FOR-EMPTY-TENANT-DRILL');
  assert.equal(f.attestation.productionEvidence, false);
  assert.equal(f.attestation.restoreProven, false);
  assert.equal(f.attestation.snapshotHash, snapshotHash(f.snapshot));
  assert.equal(f.attestation.checklistHash, f.checklist.checklistHash);
  // Expiry is capturedAt + 24h (the tighter bound), not issuedAt + 24h.
  assert.equal(f.attestation.expiresAt, '2026-12-21T04:30:00.000Z');
  const ok = verifyEmptyPreStateAttestation(f.attestation, f.keys.publicKey,
    { snapshot: f.snapshot, checklist: f.checklist, now: NOW });
  assert.equal(ok.ok, true, ok.reason);
  const wrongSnapshot = verifyEmptyPreStateAttestation(f.attestation, f.keys.publicKey,
    { snapshot: readySnapshot({ capturedBy: 'someone else' }), now: NOW });
  assert.equal(wrongSnapshot.ok, false);
  const expired = verifyEmptyPreStateAttestation(f.attestation, f.keys.publicKey,
    { now: '2026-12-22T00:00:00.000Z' });
  assert.equal(expired.ok, false);
  assert.match(expired.reason, /expired/);
});

test('attestation signing is refused for REJECTED and UNVERIFIED assessments', () => {
  const keys = generateConnectorKeyPair();
  for (const snapshot of [
    readySnapshot({ counts: { projects: 1, spaces: 0, users: 1 } }),
    snapshotTemplate(),
  ]) {
    const assessment = assess(snapshot);
    const checklist = buildOperatorChecklist({ snapshot, assessment, generatedAt: NOW });
    assert.throws(() => buildEmptyPreStateAttestation({ snapshot, assessment, checklist,
      operator: 'fixture operator', organization: 'Fixture Org',
      privateKey: keys.privateKey, publicKey: keys.publicKey, issuedAt: NOW }),
    /refusing to sign/);
  }
});

test('tampered or dishonestly-signed attestation is rejected (policy, not just signature)', () => {
  const f = signedFixture();
  const tampered = JSON.parse(JSON.stringify(f.attestation));
  tampered.counts.projects = 5;
  assert.equal(verifyEmptyPreStateAttestation(tampered, f.keys.publicKey, { now: NOW }).ok, false);
  const otherKeys = generateConnectorKeyPair();
  assert.equal(verifyEmptyPreStateAttestation(f.attestation, otherKeys.publicKey, { now: NOW }).ok, false);
  // Even a validly signed body that relabels the pre-state as production
  // restore evidence fails the verifier policy.
  const { signature, attestationHash, ...body } = f.attestation;
  const dishonest = signAttestationBody(
    { ...body, productionEvidence: true, restoreProven: true },
    f.keys.privateKey, f.keys.publicKey);
  const r = verifyEmptyPreStateAttestation(dishonest, f.keys.publicKey, { now: NOW });
  assert.equal(r.ok, false);
  assert.match(r.reason, /productionEvidence=false/);
  const nonEmpty = signAttestationBody(
    { ...body, counts: { ...body.counts, spaces: 2 } },
    f.keys.privateKey, f.keys.publicKey);
  assert.equal(verifyEmptyPreStateAttestation(nonEmpty, f.keys.publicKey, { now: NOW }).ok, false);
});

test('independent Python verifier agrees on genuine attestation, rejects tampered', () => {
  const f = signedFixture();
  const dir = mkdtempSync(join(tmpdir(), 'bb-operator-kit-'));
  const attPath = join(dir, 'attestation.json');
  const snapPath = join(dir, 'snapshot.json');
  writeFileSync(attPath, JSON.stringify(f.attestation, null, 2));
  writeFileSync(snapPath, JSON.stringify(f.snapshot, null, 2));
  // Python verifier checks expiry against wall clock; fixture issuedAt is
  // fixed in 2026, so re-issue at wall-clock now for this cross-check.
  const nowIso = new Date().toISOString();
  const snapshot = readySnapshot({ capturedAt: nowIso,
    restorePlan: { method: 'atlassian-backup-restore', plannedStartAt: nowIso,
      backupCreatedAt: nowIso } });
  const assessment = assessEmptyTenantReadiness(snapshot, { now: nowIso });
  assert.equal(assessment.verdict, 'READY');
  const checklist = buildOperatorChecklist({ snapshot, assessment,
    operator: 'fixture operator', organization: 'Fixture Org', generatedAt: nowIso });
  const attestation = buildEmptyPreStateAttestation({ snapshot, assessment, checklist,
    operator: 'fixture operator', organization: 'Fixture Org',
    privateKey: f.keys.privateKey, publicKey: f.keys.publicKey, issuedAt: nowIso });
  writeFileSync(attPath, JSON.stringify(attestation, null, 2));
  writeFileSync(snapPath, JSON.stringify(snapshot, null, 2));
  const py = JSON.parse(execFileSync('python3',
    ['connector/verify-empty-pre-state.py', attPath, f.keys.publicKey,
     '--snapshot', snapPath], { encoding: 'utf8' }));
  assert.equal(py.ok, true);
  assert.equal(py.verifier, 'python-independent');
  const tampered = { ...attestation, restoreProven: true };
  writeFileSync(attPath, JSON.stringify(tampered, null, 2));
  assert.throws(() => execFileSync('python3',
    ['connector/verify-empty-pre-state.py', attPath, f.keys.publicKey],
    { encoding: 'utf8' }));
});

test('checklist JSON+MD: structured owner steps, method-specific restore, honest banner', () => {
  const f = signedFixture();
  const c = f.checklist;
  assert.equal(c.productionEvidence, false);
  assert.equal(c.restoreProven, false);
  assert.match(c.banner, /NOT PROVEN/);
  assert.deepEqual(c.phases,
    ['preconditions', 'capture', 'attest', 'restore', 'verify', 'evidence', 'claim']);
  const ids = c.steps.map(s => s.id);
  for (const id of ['create-brand-new-site', 'capture-empty-pre-state', 'assess-readiness',
      'sign-pre-state-attestation', 'execute-restore', 'verify-restored-target',
      'export-and-drill-evidence', 'independent-verification', 'claim-gate'])
    assert.ok(ids.includes(id), `missing step ${id}`);
  // Exactly one restore step, for the chosen method, owner/org-admin actor.
  const restore = c.steps.filter(s => s.phase === 'restore');
  assert.equal(restore.length, 1);
  assert.match(restore[0].action, /Backup and restore/);
  assert.ok(c.steps.every(s => s.actor && s.action && s.evidenceToRecord && s.stopIf));
  const md = renderChecklistMarkdown(c);
  assert.match(md, /pure clean\/empty Atlassian tenant restore NOT PROVEN/);
  assert.match(md, /empty-tenant-operator-kit\.mjs assess/);
  assert.match(md, /verify-empty-pre-state\.py/);
  for (const id of ids) assert.ok(md.includes(id), `MD missing step ${id}`);
  // Template mode (no snapshot/method): all three restore alternatives,
  // still NOT PROVEN, assessment UNVERIFIED.
  const template = buildOperatorChecklist({ generatedAt: NOW });
  assert.equal(template.assessmentVerdict, 'UNVERIFIED');
  assert.equal(template.steps.filter(s => s.phase === 'restore').length, 3);
  assert.match(renderChecklistMarkdown(template), /NOT PROVEN/);
});

test('CLI end-to-end: assess READY signs, non-empty exits 2 unsigned, verify + template', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bb-operator-kit-cli-'));
  const nowIso = new Date().toISOString();
  const snapshot = readySnapshot({ capturedAt: nowIso,
    restorePlan: { method: 'vendor-restore', plannedStartAt: nowIso } });
  const snapPath = join(dir, 'target-snapshot.json');
  writeFileSync(snapPath, JSON.stringify(snapshot, null, 2));
  const outDir = join(dir, 'kit');
  const run = args => spawnSync('node',
    ['connector/empty-tenant-operator-kit.mjs', ...args], { encoding: 'utf8' });
  const ready = run(['assess', '--snapshot', snapPath, '--operator', 'fixture operator',
    '--organization', 'Fixture Org', '--out-dir', outDir]);
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(JSON.parse(ready.stdout).verdict, 'READY');
  for (const name of ['assessment.json', 'checklist.json', 'checklist.md',
      'empty-pre-state-attestation.json', 'connector-public-key.txt'])
    assert.ok(existsSync(join(outDir, name)), `missing ${name}`);
  const verify = run(['verify',
    '--attestation', join(outDir, 'empty-pre-state-attestation.json'),
    '--public-key', join(outDir, 'connector-public-key.txt'),
    '--snapshot', snapPath, '--checklist', join(outDir, 'checklist.json')]);
  assert.equal(verify.status, 0, verify.stderr);
  assert.equal(JSON.parse(verify.stdout).ok, true);
  // Non-empty target: exit 2, assessment+checklist written, NO attestation.
  const badSnap = { ...snapshot, counts: { projects: 1, spaces: 0, users: 1 } };
  writeFileSync(snapPath, JSON.stringify(badSnap, null, 2));
  const badOut = join(dir, 'kit-bad');
  const rejected = run(['assess', '--snapshot', snapPath, '--operator', 'fixture operator',
    '--organization', 'Fixture Org', '--out-dir', badOut]);
  assert.equal(rejected.status, 2, rejected.stderr);
  assert.equal(JSON.parse(rejected.stdout).verdict, 'REJECTED');
  assert.ok(existsSync(join(badOut, 'assessment.json')));
  assert.ok(!existsSync(join(badOut, 'empty-pre-state-attestation.json')));
  // Untouched template: exit 3 UNVERIFIED, no attestation.
  const templatePath = join(dir, 'template.json');
  assert.equal(run(['template', '--out', templatePath]).status, 0);
  const unverified = run(['assess', '--snapshot', templatePath,
    '--operator', 'fixture operator', '--organization', 'Fixture Org',
    '--out-dir', join(dir, 'kit-template')]);
  assert.equal(unverified.status, 3, unverified.stderr);
  assert.equal(JSON.parse(unverified.stdout).verdict, 'UNVERIFIED');
  assert.ok(readFileSync(join(outDir, 'checklist.md'), 'utf8').includes('NOT PROVEN'));
});
