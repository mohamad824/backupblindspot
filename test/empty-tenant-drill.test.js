// Empty-target drill over real-export-shaped artifacts: conversion,
// verified-empty pre-state, marker/count/hash reconciliation, semantic
// fail-closed on missing registries, tamper detection, receipt signing and
// independent Python verification. Fixtures mimic the real 20 Dec 2026
// Atlassian export shapes (Jira CSV all-fields, Confluence HTML zip,
// Confluence space-export zip with plain-CSV *.csv.gz tables) with fixture
// data only — no real tenant data in tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCsv, convertJiraCsv, markersIn } from '../connector/real-export-bundle.mjs';
import { runEmptyTenantDrill, verifyReceipt } from '../connector/empty-tenant-drill.mjs';
import { validateBundleOrigin, runRestoreDrill } from '../connector/restore-drill.mjs';
import { validateSemanticRestore } from '../src/core/semantic-validator.js';

function fixtureArtifacts() {
  const dir = mkdtempSync(join(tmpdir(), 'bb-fixture-'));
  const jiraCsv = join(dir, 'Jira.csv');
  writeFileSync(jiraCsv, [
    'Summary,Issue key,Issue Type,Status,Project key,Project name,Priority,Resolution,Labels,Due date,Description,Comment,Parent key,Sprint,Assignee',
    '"[SEED] Task, with comma",FIX-1,Task,To Do,FIX,Fixture Project,High,,seed-fix,,"Marker ALPHA-0001 in ""quoted"" text",,,',
    '[SEED] Bug,FIX-2,Bug,Done,FIX,Fixture Project,Low,,,"27/Dec/26 12:00 AM",Marker BRAVO-0002,"20/Dec/26 5:08 AM;account-id-must-not-leak;Triase CHARLIE-0003",FIX-1,Fixture Sprint 1,',
  ].join('\n'));
  // Confluence HTML zip (directory entries included, like the real export).
  const htmlRoot = join(dir, 'html');
  mkdirSync(join(htmlRoot, 'FIXS'), { recursive: true });
  writeFileSync(join(htmlRoot, 'FIXS', 'index.html'), '<title>FIXS (Fixture Space)</title>');
  writeFileSync(join(htmlRoot, 'FIXS', '111.html'),
    '<title>Fixture Space : [SEED] Page one</title><body>Marker DELTA-0004</body>');
  writeFileSync(join(htmlRoot, 'FIXS', 'Template---Notes_112.html'),
    '<title>Fixture Space : Template - Notes</title><body>template</body>');
  const htmlZip = join(dir, 'confluence.html.zip');
  execFileSync('zip', ['-qr', htmlZip, 'FIXS'], { cwd: htmlRoot });
  // Confluence space-export zip: plain CSV in *.csv.gz entries + attachment.
  const spaceRoot = join(dir, 'space');
  mkdirSync(join(spaceRoot, 'attachments', '900', '901'), { recursive: true });
  writeFileSync(join(spaceRoot, 'attachments', '900', '901', '1'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  writeFileSync(join(spaceRoot, 'spaces.csv.gz'),
    'spaceid,spacename,spacekey\n900,Fixture Space Two,FIXT\n');
  writeFileSync(join(spaceRoot, 'content.csv.gz'), [
    'contentid,contenttype,title,content_status,pageid,spaceid,parentid',
    '910,PAGE,Fixture Space Two,current,,900,',
    '911,PAGE,[SEED] Checklist,current,,900,910',
    '912,PAGE,[SEED] Checklist draft,draft,,900,910',
    '901,ATTACHMENT,FIXT,current,900,900,',
  ].join('\n'));
  writeFileSync(join(spaceRoot, 'bodycontent.csv.gz'),
    'bodycontentid,body,contentid,bodytypeid\n1,"<p>Marker ECHO-0005</p>",911,2\n');
  writeFileSync(join(spaceRoot, 'space_export_counts.csv.gz'),
    'entityName,exportCount\nPage,2\nAttachment,1\n');
  writeFileSync(join(spaceRoot, 'user_mapping.csv.gz'), 'user_key,username,aaid\nk1,u1,a1\n');
  const spaceZip = join(dir, 'confluence-space.zip');
  execFileSync('zip', ['-qr', spaceZip, '.'], { cwd: spaceRoot });
  return { dir, jiraCsv, htmlZip, spaceZip };
}

test('csv parser: quoted commas, doubled quotes, embedded newline', () => {
  const rows = parseCsv('a,b\n"x,\ny","q""z"\n1,2\n');
  assert.equal(rows[0].a, 'x,\ny');
  assert.equal(rows[0].b, 'q"z');
  assert.equal(rows[1].a, '1');
});

test('jira csv conversion: markers kept, account ids redacted', () => {
  const { issues, projects } = convertJiraCsv(
    'Summary,Issue key,Status,Project key,Description,Comment\n' +
    'S,FIX-1,To Do,FIX,Marker ALPHA-0001,"d;secret-account-id;note BRAVO-0002"\n');
  assert.equal(projects[0].key, 'FIX');
  assert.deepEqual(issues[0].markers, ['ALPHA-0001', 'BRAVO-0002']);
  assert.ok(!JSON.stringify(issues).includes('secret-account-id'));
  assert.deepEqual(markersIn('SEED-RESTORE-20261220 ALPHA-0445'), ['ALPHA-0445']);
});

test('empty-tenant drill: real-export shapes restore into verified-empty target, semantic fails closed on missing registries', () => {
  const f = fixtureArtifacts();
  const workDir = mkdtempSync(join(tmpdir(), 'bb-empty-drill-'));
  const r = runEmptyTenantDrill({
    workDir, operator: 'fixture operator',
    jiraCsvPaths: [f.jiraCsv], confluenceHtmlZipPaths: [f.htmlZip],
    confluenceSpaceZipPaths: [f.spaceZip],
  });
  assert.equal(r.receipt.preState.entries, 0);
  assert.equal(r.receipt.targetIsAtlassianTenant, false);
  assert.equal(r.receipt.productionEvidence, false);
  assert.equal(r.receipt.countsAfter.issues, 2);
  assert.equal(r.receipt.countsAfter.pages, 4); // 2 HTML + 2 current space pages (draft excluded)
  assert.equal(r.receipt.countsAfter.attachments, 1);
  assert.deepEqual(r.receipt.markers.missing, []);
  assert.ok(r.receipt.markers.found.includes('ECHO-0005'));
  // Referential checks pass non-vacuously; registry checks unchecked.
  const checks = Object.fromEntries(r.receipt.semantic.checks.map(c => [c.id, c]));
  assert.equal(checks.issue_project_refs.pass, true);
  assert.equal(checks.page_space_refs.checkedCount, 4);
  assert.equal(checks.attachment_issue_refs.pass, true);
  assert.equal(checks.project_permission_refs.checked, false);
  assert.equal(r.receipt.semantic.ok, false);
  assert.equal(r.receipt.verdict, 'RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN');
  assert.ok(r.receipt.blindspots.some(b => /Marketplace app data/.test(b)));
  assert.ok(r.receipt.tamperTests.every(t => t.detected));
  assert.equal(verifyReceipt(r.receipt, r.publicKey).ok, true);
  // Signed drill evidence carries the honest origin, never production.
  const item = r.evidence.payload.items[0];
  assert.equal(item.bundleProvenance.origin, 'real-export-isolated-target');
  assert.equal(item.bundleProvenance.productionEvidence, false);
  assert.match(r.evidence.source, /NOT an Atlassian tenant/);
});

test('receipt tampering and relabelling are rejected (Node + independent Python)', () => {
  const f = fixtureArtifacts();
  const workDir = mkdtempSync(join(tmpdir(), 'bb-empty-drill-'));
  const r = runEmptyTenantDrill({
    workDir, operator: 'fixture operator',
    jiraCsvPaths: [f.jiraCsv], confluenceHtmlZipPaths: [f.htmlZip],
    confluenceSpaceZipPaths: [f.spaceZip],
  });
  const tampered = JSON.parse(JSON.stringify(r.receipt));
  tampered.countsAfter.issues = 999;
  assert.equal(verifyReceipt(tampered, r.publicKey).ok, false);
  const relabelled = JSON.parse(JSON.stringify(r.receipt));
  relabelled.productionEvidence = true;
  assert.equal(verifyReceipt(relabelled, r.publicKey).ok, false);
  // Independent Python verifier agrees on the genuine receipt and rejects
  // the tampered one.
  const receiptPath = join(workDir, 'receipt.json');
  writeFileSync(receiptPath, JSON.stringify(r.receipt));
  const py = JSON.parse(execFileSync('python3',
    ['connector/verify-empty-tenant.py', receiptPath, r.publicKey], { encoding: 'utf8' }));
  assert.equal(py.ok, true);
  assert.equal(py.verifier, 'python-independent');
  writeFileSync(receiptPath, JSON.stringify(tampered));
  assert.throws(() => execFileSync('python3',
    ['connector/verify-empty-tenant.py', receiptPath, r.publicKey], { encoding: 'utf8' }));
});

test('origin guard: isolated target can never be production evidence or clean-site proven', () => {
  assert.throws(() => validateBundleOrigin({ origin: 'atlassian-export',
    operator: 'A', organization: 'B', targetKind: 'isolated-empty' }), /not a tenant restore/);
  assert.throws(() => validateBundleOrigin({ origin: 'real-export-isolated-target',
    operator: 'A', targetKind: 'isolated-empty', source: 'empty tenant restore proven' }),
    /cannot be labelled/);
  assert.equal(validateBundleOrigin({ origin: 'real-export-isolated-target',
    operator: 'A', targetKind: 'isolated-empty' }).productionEvidence, false);
  // Unknown target kind fails closed even for a real vendor origin.
  assert.equal(validateBundleOrigin({ origin: 'vendor-export',
    operator: 'A', organization: 'B' }).productionEvidence, false);
});

test('semantic validator: Confluence space/page attachments resolve, parentless fails closed', () => {
  const base = {
    projects: [{ key: 'FIX', permissionScheme: 's', workflow: 'w' }],
    spaces: [{ key: 'FIXS' }],
    issues: [{ key: 'FIX-1', projectKey: 'FIX', status: 'To Do' }],
    pages: [{ id: '910', spaceKey: 'FIXS' }],
    permissionSchemes: [{ key: 's' }], workflows: [{ key: 'w' }],
    statuses: [{ name: 'To Do' }],
  };
  const ok = validateSemanticRestore({ ...base, attachments: [
    { id: 'a1', spaceKey: 'FIXS', path: 'attachments/a1.bin' },
    { id: 'a2', pageId: 910, path: 'attachments/a2.bin' },
    { id: 'a3', issueKey: 'FIX-1', path: 'attachments/a3.bin' },
  ] });
  assert.equal(ok.ok, true, JSON.stringify(ok.orphans));
  const orphan = validateSemanticRestore({ ...base, attachments: [
    { id: 'a9', path: 'attachments/a9.bin' }] });
  assert.equal(orphan.ok, false);
  assert.match(orphan.orphans.join(' '), /missing required issueKey\/pageId\/spaceKey/);
});

test('restore drill still refuses a non-empty target', () => {
  const f = fixtureArtifacts();
  const workDir = mkdtempSync(join(tmpdir(), 'bb-empty-drill-'));
  const r = runEmptyTenantDrill({
    workDir, operator: 'fixture operator', jiraCsvPaths: [f.jiraCsv],
    confluenceHtmlZipPaths: [f.htmlZip], confluenceSpaceZipPaths: [f.spaceZip],
  });
  assert.throws(() => runRestoreDrill({ bundleDir: r.bundleDir,
    archiveDir: join(workDir, 'archive2'), targetDir: r.targetDir }), /not empty/);
  // Restored target really contains the seed markers.
  const issues = readFileSync(join(r.targetDir, 'issues.json'), 'utf8');
  assert.ok(issues.includes('ALPHA-0001') && issues.includes('CHARLIE-0003'));
  assert.ok(!issues.includes('account-id-must-not-leak'));
});
