#!/usr/bin/env node
// Proven narrow-scope operator drill.
//
// Purpose: prove the BackupBlindspot engine CAN reach RECOVERABLE —
// 23/23 rules, proofLevel 5 — when, and only when, a fresh signed
// coverage + dependency + drill evidence set actually satisfies every
// rule, over an explicitly narrow scope: one Jira project (PRV1) and
// one Confluence space (PRV) in an operator drill dataset restored
// into an isolated empty target directory.
//
// Honest scope, stated everywhere this evidence appears:
//   - operator drill dataset, isolated empty target, not live tenant
//     data, not Atlassian/vendor restore;
//   - productionEvidence is false; this is NOT production evidence and
//     NOT a demo-scenario (no demo key, no demo record flag — trust is
//     an explicit operator-drill enrollment of an ephemeral connector
//     key, bound to the drill scope siteId, supplied via
//     ctx.trustedConnectors exactly as an admin enrollment would be);
//   - the full live tenant remains 69.5/100, RECOVERY NOT PROVEN.
//     Nothing here claims the live tenant, any other project/space,
//     or a clean Atlassian tenant restore. Widening the inventory
//     beyond PRV1/PRV breaks the scope fingerprint and reconciliation
//     and the verdict falls (regression-tested).
//
// The drill itself is the real harness (connector/restore-drill.mjs):
// dataset on disk -> archive + manifest -> restore into an EMPTY
// target (non-empty refused) -> recount + rehash every file ->
// semantic referential validation -> Semantic Recovery Diff
// source-vs-restored. RTO is the measured elapsed restore time; RPO
// is drill start minus the dataset export time. The private key is
// ephemeral, used in memory only, and never written to disk.
//
// Usage: node connector/proven-scope-drill.mjs [--out docs/proven-scope-drill]
// The CLI regenerates only its own generated subdirectories
// (source-bundle/, restored-target/, restore-archive/) under --out;
// the drill function itself refuses a non-empty target.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync,
  statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CRITICAL_SURFACES, buildReceipt, canonical, evaluate,
  scopeFingerprint, sha256, verifyReceipt } from '../src/core/engine.js';
import { generateConnectorKeyPair, buildSignedEvidence,
  completenessFor } from '../src/core/signed-evidence.js';
import { coreDependencyNodes, coreDependencyEdges,
  dependencyCompletenessFor } from '../src/core/dependency-graph.js';
import { macrosFromStorage, urlsFromText }
  from '../src/core/candidate-dependencies.js';
import { runRestoreDrill, validateBundleOrigin } from './restore-drill.mjs';

export const DRILL_LABEL = 'operator drill dataset, isolated empty target, '
  + 'not live tenant data, not Atlassian/vendor restore';
export const DRILL_SITE_ID = 'operator-drill-scope-prv1-prv';
export const DRILL_RECORD_ID = 'BB-PROVEN-SCOPE-DRILL-PRV1-PRV';
export const DRILL_CONNECTOR_ID = 'operator-drill-connector';
export const DRILL_PROJECTS = ['PRV1'];
export const DRILL_SPACES = ['PRV'];
export const RTO_TARGET_HOURS = 1;
export const RPO_TARGET_HOURS = 24;
const round9 = v => Math.round(v * 1e9) / 1e9;
const sha256Bytes = b => createHash('sha256').update(b).digest('hex');

// Deterministic binary attachment bodies (real bytes with real magic
// headers, labelled drill content). Deterministic so a re-run produces
// the same attachment hashes; the manifest in attachments.json carries
// the sha256 + byte count the harness re-verifies after restore.
function binaryBody(magic, label, size) {
  const head = Buffer.concat([Buffer.from(magic),
    Buffer.from(`\nBackupBlindspot operator drill attachment: ${label}\n`, 'utf8')]);
  const body = Buffer.alloc(Math.max(size, head.length));
  head.copy(body);
  for (let i = head.length; i < body.length; i += 1)
    body[i] = (i * 31 + label.length * 17) % 251;
  return body;
}

// The narrow-scope operator dataset. One project, one space, and every
// registry the semantic validator + diff need carried explicitly:
// permission schemes, workflows, statuses, users, groups, automation
// rules, app-data records, configuration. Issues carry comments and
// relations; pages carry parent relations and a native toc macro; one
// issue links to an atlassian.net page (candidate-scan signal that is
// native/ignored, not an undeclared dependency).
export function buildDrillDataset(exportedAt) {
  const attachments = [
    { id: 'att-prv1-diagram', issueKey: 'PRV1-1',
      path: 'attachments/prv1-1-recovery-diagram.png',
      fileName: 'prv1-1-recovery-diagram.png',
      body: binaryBody([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        'PRV1-1 recovery diagram (drill)', 4096) },
    { id: 'att-prv-runbook', pageId: 'prv-page-1',
      path: 'attachments/prv-recovery-runbook.pdf',
      fileName: 'prv-recovery-runbook.pdf',
      body: binaryBody(Buffer.from('%PDF-1.7', 'utf8'),
        'PRV recovery runbook (drill)', 6144) },
    { id: 'att-prv-register', spaceKey: 'PRV',
      path: 'attachments/prv-asset-register.bin',
      fileName: 'prv-asset-register.bin',
      body: binaryBody([0x42, 0x42, 0x50, 0x52, 0x56, 0x31],
        'PRV asset register export (drill)', 2048) },
  ].map(a => ({ ...a, sha256: sha256Bytes(a.body), bytes: a.body.length }));
  const files = {
    'export.json': {
      schema: 'backupblindspot-export/v1', exportedAt, source: DRILL_LABEL,
      scope: { projects: DRILL_PROJECTS, spaces: DRILL_SPACES },
      productionEvidence: false,
      statement: 'Narrow-scope operator drill dataset (PRV1/PRV only). '
        + 'Not live tenant data; restoring it into an isolated empty '
        + 'directory is not an Atlassian/vendor tenant restore.',
    },
    'projects.json': [{
      key: 'PRV1', name: 'Proven-scope drill project',
      permissionScheme: 'prv-permission-scheme', workflow: 'prv-workflow',
      lead: 'user-operator',
      description: 'Operator drill dataset project. Scope is PRV1 only.',
    }],
    'spaces.json': [{
      key: 'PRV', name: 'Proven-scope drill space',
      description: 'Operator drill dataset space. Scope is PRV only.',
    }],
    'issues.json': [
      { key: 'PRV1-1', projectKey: 'PRV1', summary: 'Restore drill scope definition',
        status: 'Done', priority: 'High', resolution: 'Done',
        created: '2026-12-20T01:00:00.000Z', reporter: 'user-operator',
        assignee: 'user-operator', labels: ['drill', 'scope'],
        description: 'Narrow scope: project PRV1 and space PRV only. '
          + 'Reference: https://operator-drill.atlassian.net/wiki/spaces/PRV',
        comments: [
          { id: 'comment-prv1-1-1', author: 'user-operator',
            created: '2026-12-20T01:05:00.000Z',
            body: 'Scope frozen to PRV1/PRV for the proven-scope drill.' },
          { id: 'comment-prv1-1-2', author: 'user-reviewer',
            created: '2026-12-20T01:10:00.000Z',
            body: 'Full live tenant stays RECOVERY NOT PROVEN; this drill '
              + 'claims the narrow scope only.' },
        ],
        relations: [{ type: 'blocks', target: 'PRV1-2' }] },
      { key: 'PRV1-2', projectKey: 'PRV1', summary: 'Empty-target restore execution',
        status: 'Done', priority: 'High', resolution: 'Done',
        created: '2026-12-20T02:00:00.000Z', reporter: 'user-operator',
        assignee: 'user-operator', labels: ['drill', 'restore'],
        description: 'Restore the drill dataset into an isolated empty target; '
          + 'a non-empty target must be refused.',
        comments: [{ id: 'comment-prv1-2-1', author: 'user-operator',
          created: '2026-12-20T02:05:00.000Z',
          body: 'Empty-target rule verified before restore.' }],
        relations: [{ type: 'is blocked by', target: 'PRV1-1' },
          { type: 'relates to', target: 'PRV1-3' }] },
      { key: 'PRV1-3', projectKey: 'PRV1', summary: 'Semantic validation of restored contents',
        status: 'In Progress', priority: 'Medium', resolution: null,
        created: '2026-12-20T03:00:00.000Z', reporter: 'user-reviewer',
        assignee: 'user-operator', labels: ['drill', 'validation'],
        description: 'Counts, samples, attachment hashes, permissions and '
          + 'referential integrity checked on the restored target.',
        comments: [],
        relations: [{ type: 'relates to', target: 'PRV1-2' }] },
      { key: 'PRV1-4', projectKey: 'PRV1', summary: 'Receipt and independent verification',
        status: 'To Do', priority: 'Medium', resolution: null,
        created: '2026-12-20T04:00:00.000Z', reporter: 'user-operator',
        assignee: 'user-reviewer', labels: ['drill', 'receipt'],
        description: 'Node and Python verifiers re-check the evidence bundle; '
          + 'tampering must fail.',
        comments: [{ id: 'comment-prv1-4-1', author: 'user-reviewer',
          created: '2026-12-20T04:05:00.000Z',
          body: 'Private key is ephemeral and never stored.' }],
        relations: [{ type: 'relates to', target: 'PRV1-3' }] },
    ],
    'pages.json': [
      { id: 'prv-page-1', spaceKey: 'PRV', title: 'PRV recovery runbook',
        parentId: null,
        body: '<ac:structured-macro ac:name="toc"/>'
          + '<p>Restore PRV1/PRV from the operator drill dataset into an '
          + 'isolated empty target, then validate contents semantically.</p>' },
      { id: 'prv-page-2', spaceKey: 'PRV', title: 'PRV scope boundary',
        parentId: 'prv-page-1',
        body: '<p>This drill proves the narrow PRV1/PRV scope only. The '
          + 'full live tenant remains RECOVERY NOT PROVEN.</p>' },
      { id: 'prv-page-3', spaceKey: 'PRV', title: 'PRV verification checklist',
        parentId: 'prv-page-1',
        body: '<p>Re-run the drill, then both independent verifiers. '
          + 'Tampering with the bundle must fail verification.</p>' },
    ],
    'attachments.json': attachments.map(({ body, ...rest }) => rest),
    'permission-schemes.json': [{
      key: 'prv-permission-scheme', name: 'PRV permission scheme',
      grants: [
        { permission: 'BROWSE_PROJECTS', holder: 'group-prv-users' },
        { permission: 'CREATE_ISSUES', holder: 'group-prv-users' },
        { permission: 'EDIT_ISSUES', holder: 'group-prv-users' },
        { permission: 'ADMINISTER_PROJECTS', holder: 'group-prv-admins' },
      ],
    }],
    'workflows.json': [{
      key: 'prv-workflow', name: 'PRV workflow',
      statuses: ['To Do', 'In Progress', 'Done'],
      transitions: [
        { from: 'To Do', to: 'In Progress', name: 'Start progress' },
        { from: 'In Progress', to: 'Done', name: 'Complete' },
        { from: 'Done', to: 'In Progress', name: 'Reopen' },
      ],
    }],
    'statuses.json': [
      { name: 'To Do', category: 'new' },
      { name: 'In Progress', category: 'indeterminate' },
      { name: 'Done', category: 'done' },
    ],
    'users.json': [
      { id: 'user-operator', displayName: 'Drill Operator',
        email: 'operator@drill.invalid', active: true },
      { id: 'user-reviewer', displayName: 'Drill Reviewer',
        email: 'reviewer@drill.invalid', active: true },
    ],
    'groups.json': [
      { id: 'group-prv-admins', name: 'prv-admins',
        members: ['user-operator'] },
      { id: 'group-prv-users', name: 'prv-users',
        members: ['user-operator', 'user-reviewer'] },
    ],
    'automation-rules.json': [
      { id: 'automation-prv-triage', name: 'PRV triage label', enabled: true,
        trigger: 'issue-created',
        actions: [{ type: 'add-label', label: 'drill' }] },
      { id: 'automation-prv-digest', name: 'PRV weekly digest', enabled: true,
        trigger: 'scheduled-weekly',
        actions: [{ type: 'add-comment', body: 'Weekly drill digest.' }] },
    ],
    'app-data.json': [
      { id: 'app-data-prv-register', name: 'PRV asset register (app data)',
        records: [
          { id: 'asset-1', name: 'drill-target', state: 'ready' },
          { id: 'asset-2', name: 'drill-archive', state: 'ready' },
        ] },
      { id: 'app-data-prv-settings', name: 'PRV app settings (app data)',
        records: [{ id: 'setting-1', name: 'scope', value: 'PRV1/PRV' }] },
    ],
    'configuration.json': [
      { id: 'config-prv-priorities', name: 'priorities',
        value: ['Highest', 'High', 'Medium', 'Low'] },
      { id: 'config-prv-resolutions', name: 'resolutions',
        value: ['Done', 'Duplicate', "Won't Do"] },
      { id: 'config-prv-issue-types', name: 'issue-types',
        value: ['Task', 'Story', 'Bug'] },
      { id: 'config-prv-fields', name: 'custom-fields',
        value: ['drill-scope', 'recovery-evidence'] },
    ],
  };
  return { files, attachments };
}

function writeDataset(dir, dataset) {
  mkdirSync(join(dir, 'attachments'), { recursive: true });
  for (const [name, value] of Object.entries(dataset.files))
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + '\n');
  for (const a of dataset.attachments)
    writeFileSync(join(dir, a.path), a.body);
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, base));
    else out.push({ path: p.slice(base.length + 1),
      sha256: sha256Bytes(readFileSync(p)), bytes: statSync(p).size });
  }
  return out;
}

// Candidate-dependency signals derived from the dataset itself: URLs in
// issue text/comments and macros in page bodies. The only traces in
// this dataset are native (atlassian.net link, toc macro), so the scan
// must find zero undeclared candidates.
function candidateScanFor(dataset) {
  const signals = [];
  const textOf = v => typeof v === 'string' ? v : '';
  for (const issue of dataset.files['issues.json']) {
    const text = [issue.description,
      ...(issue.comments || []).map(c => c.body)].map(textOf).join('\n');
    for (const url of urlsFromText(text))
      signals.push({ kind: 'external-url', url, source: 'jira-issue' });
  }
  for (const page of dataset.files['pages.json']) {
    for (const url of urlsFromText(page.body))
      signals.push({ kind: 'external-url', url, source: 'confluence-page' });
    for (const name of macrosFromStorage(page.body))
      signals.push({ kind: 'macro', name, source: 'confluence-page' });
  }
  return { status: 'ok', signals,
    scanned: { issues: dataset.files['issues.json'].length,
      pages: dataset.files['pages.json'].length,
      automationRules: dataset.files['automation-rules.json'].length,
      appDataRecords: dataset.files['app-data.json'].length,
      attachments: dataset.attachments.length },
    note: 'candidate scan over the operator drill dataset text '
      + '(issue descriptions/comments, page bodies); only native '
      + 'atlassian.net / toc traces present' };
}

// Run the whole proven-scope drill and return the evidence bundle.
// outDir receives source-bundle/, restored-target/, restore-archive/
// (manifest only) and evidence-bundle.json. With clean=false (default)
// a non-empty restored-target is refused before anything is written;
// the CLI passes clean=true to regenerate its own generated dirs.
export function runProvenScopeDrill({ outDir, clean = false } = {}) {
  if (!outDir) throw new Error('runProvenScopeDrill: outDir is required');
  const sourceDir = join(outDir, 'source-bundle');
  const targetDir = join(outDir, 'restored-target');
  const archiveDir = join(outDir, 'restore-archive');
  if (clean) for (const d of [sourceDir, targetDir, archiveDir])
    rmSync(d, { recursive: true, force: true });
  if (existsSync(targetDir) && readdirSync(targetDir).length)
    throw new Error('restore target is not empty: refusing (empty-target rule)');
  if (existsSync(sourceDir) && readdirSync(sourceDir).length)
    throw new Error('source bundle directory is not empty: refusing to '
      + 'overwrite an existing dataset (pass clean for generated dirs)');

  const exportedAt = new Date().toISOString();
  const dataset = buildDrillDataset(exportedAt);
  mkdirSync(sourceDir, { recursive: true });
  writeDataset(sourceDir, dataset);

  // RTO is the real measured elapsed time of the restore drill
  // (archive -> empty target -> recount/rehash -> semantic validation),
  // timed here, not the harness floor value.
  const rtoStart = performance.now();
  const drill = runRestoreDrill({ bundleDir: sourceDir, archiveDir,
    targetDir, targetKind: 'isolated-empty', origin: 'synthetic' });
  const rtoElapsedMs = Math.max(Math.round(performance.now() - rtoStart), 1);
  // Keep the archive manifest as evidence; the archive data copy is a
  // byte duplicate of source-bundle/ and is not retained.
  rmSync(join(archiveDir, 'data'), { recursive: true, force: true });

  const checkedAt = new Date().toISOString();
  const fingerprint = scopeFingerprint({ tenantId: DRILL_SITE_ID,
    projects: DRILL_PROJECTS, spaces: DRILL_SPACES,
    surfaces: CRITICAL_SURFACES });
  const rpoElapsedMs = Math.max(
    Date.parse(drill.startedAt) - Date.parse(exportedAt), 0);
  const measuredRtoHours = round9(rtoElapsedMs / 3600000);
  const measuredRpoHours = round9(rpoElapsedMs / 3600000);
  const provenance = validateBundleOrigin({ origin: 'synthetic',
    source: DRILL_LABEL, exportMeta: drill.exportMeta,
    targetKind: 'isolated-empty' });

  const { publicKey, privateKey } = generateConnectorKeyPair();
  const surfaces = CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true }));
  const counts = drill.countsAfter;
  const coverageItems = CRITICAL_SURFACES.map(surface => ({
    surface, status: 'covered',
    detail: {
      jira: `${counts.projects} project(s), ${counts.issues} issue(s) with comments/relations in the drill dataset`,
      confluence: `${counts.spaces} space(s), ${counts.pages} page(s) in the drill dataset`,
      attachments: `${counts.attachments} binary attachment(s) with sha256+bytes manifest`,
      automation: `${counts.automationRules} automation rule(s), no external webhook target`,
      assets: 'asset register records carried as app-data in the drill dataset',
      marketplaceAppData: `${counts.appDataRecords} app-data record set(s) in the drill dataset; no Marketplace app installed in drill scope`,
      configuration: 'permission schemes, workflows, statuses and configuration carried in the drill dataset',
      identityAdmin: `${counts.users} user(s), ${counts.groups} group(s) in the drill dataset`,
    }[surface],
  }));
  const backup = { backupId: 'operator-drill-backup-prv1-prv',
    status: 'complete', createdAt: exportedAt,
    expiresAt: new Date(Date.parse(exportedAt) + 30 * 864e5).toISOString(),
    scope: { projects: DRILL_PROJECTS, spaces: DRILL_SPACES } };
  const coverageEvidence = buildSignedEvidence({
    connectorId: DRILL_CONNECTOR_ID, kind: 'coverage',
    source: `operator drill coverage (${DRILL_LABEL})`, checkedAt,
    siteId: DRILL_SITE_ID, recordId: DRILL_RECORD_ID,
    items: coverageItems, backup,
    completeness: completenessFor(coverageItems,
      'operator drill dataset inventory (files on disk, counted)',
      'all 8 critical surfaces within narrow scope PRV1/PRV only',
      checkedAt, 'drill operator'),
    privateKey });

  const drillItem = {
    restoreId: 'operator-proven-scope-drill-prv1-prv',
    target: 'isolated empty target directory (operator drill, not an Atlassian tenant)',
    completedAt: drill.completedAt, startedAt: drill.startedAt,
    measuredRtoHours, measuredRpoHours,
    scopeFingerprint: fingerprint, backupId: backup.backupId,
    countsBefore: drill.countsBefore, countsAfter: drill.countsAfter,
    validation: drill.validation,
    bundleProvenance: { ...provenance,
      datasetKind: 'operator drill dataset',
      bundleFiles: drill.countsBefore.files },
  };
  const drillEvidence = buildSignedEvidence({
    connectorId: DRILL_CONNECTOR_ID, kind: 'drill',
    source: `operator proven-scope restore drill (${DRILL_LABEL})`,
    checkedAt, siteId: DRILL_SITE_ID, recordId: DRILL_RECORD_ID,
    items: [drillItem],
    completeness: completenessFor([drillItem],
      'restore drill harness manifest recount+rehash + semantic validation',
      'operator drill dataset files (PRV1/PRV)', checkedAt, 'drill operator'),
    privateKey });

  const depNodes = [...coreDependencyNodes(),
    { id: 'drill-app-data', type: 'marketplaceApp', status: 'ready',
      label: 'App-data records in operator drill dataset (no Marketplace app installed in drill scope)' },
    { id: 'drill-automation-rules', type: 'automation', status: 'ready',
      label: 'Automation rules in operator drill dataset (no external webhook target)' }];
  const depEdges = [...coreDependencyEdges(),
    { from: 'service', to: 'drill-app-data', relation: 'requires' },
    { from: 'appsAutomation', to: 'drill-automation-rules', relation: 'requires' }];
  const dependencyEvidence = buildSignedEvidence({
    connectorId: DRILL_CONNECTOR_ID, kind: 'dependency',
    source: `operator drill dependency graph (${DRILL_LABEL})`,
    checkedAt, siteId: DRILL_SITE_ID, recordId: DRILL_RECORD_ID,
    items: depNodes,
    extra: { edges: depEdges,
      scope: { projects: DRILL_PROJECTS, spaces: DRILL_SPACES,
        surfaces: CRITICAL_SURFACES,
        declaredBy: 'operator drill dataset inventory (narrow scope PRV1/PRV only)' } },
    completeness: dependencyCompletenessFor(depNodes,
      'operator drill dataset dependency inventory',
      'core recovery dependencies + per-class inventory attestation (operator drill scope PRV1/PRV)',
      checkedAt, 'drill operator', {
        marketplaceApp: 'operator drill dataset inventory: app-data records carried, no Marketplace app installed in drill scope',
        identity: 'operator drill dataset inventory: users/groups carried, identity/admin path is the drill operator',
        automation: 'operator drill dataset inventory: automation rules carried, no external webhook target',
        api: 'operator drill dataset inventory: no external API dependency in drill scope (none declared)',
        database: 'operator drill dataset inventory: no external database dependency in drill scope (none declared)',
        application: 'operator drill dataset inventory: no external application dependency in drill scope (none declared)',
      }),
    privateKey });

  const record = { id: DRILL_RECORD_ID, siteId: DRILL_SITE_ID, surfaces,
    rpoHours: RPO_TARGET_HOURS, rtoHours: RTO_TARGET_HOURS,
    environment: 'operator-drill',
    dependencies: { restoreTarget: 'ready', identityAdmin: 'ready',
      appsAutomation: 'ready', runbookOwner: 'ready' },
    coverageEvidence, drillEvidence, dependencyEvidence };
  const ctx = { checkedAt, tenantId: DRILL_SITE_ID,
    source: `operator proven-scope drill (${DRILL_LABEL})`,
    scenario: 'operator-proven-scope-drill',
    inventory: { status: 'ok', projects: DRILL_PROJECTS, spaces: DRILL_SPACES,
      note: 'operator drill dataset inventory (PRV1/PRV only, not live tenant inventory)' },
    graph: { status: 'empty',
      note: 'no Teamwork Graph in operator drill scope (verified empty for this scope)' },
    candidateScan: candidateScanFor(dataset),
    trustedConnectors: { [DRILL_CONNECTOR_ID]: { publicKey,
      kinds: ['coverage', 'drill', 'dependency'], siteId: DRILL_SITE_ID,
      status: 'approved', trustLevel: 'operator-drill',
      approvedBy: 'drill operator (explicit enrollment of the ephemeral '
        + 'drill key for scope PRV1/PRV only; not admin enrollment on a '
        + 'live tenant, not a demo key)' } } };

  const result = evaluate(record, ctx);
  const receipt = buildReceipt(record, ctx, result, null);
  if (!verifyReceipt(receipt)) throw new Error('receipt self-verify failed');

  const bundle = {
    schema: 'backupblindspot.proven-scope-drill/v1',
    label: DRILL_LABEL,
    productionEvidence: false,
    scope: { projects: DRILL_PROJECTS, spaces: DRILL_SPACES,
      surfaces: CRITICAL_SURFACES, tenantId: DRILL_SITE_ID,
      siteId: DRILL_SITE_ID, recordId: DRILL_RECORD_ID,
      description: 'Explicit narrow scope: one Jira project (PRV1) and '
        + 'one Confluence space (PRV) in an operator drill dataset, '
        + 'restored into an isolated empty target directory. This scope '
        + 'only — no other project, space, or tenant is claimed.' },
    notClaims: [
      'not live tenant data',
      'not Atlassian/vendor restore',
      'not a clean/empty Atlassian tenant restore',
      'not production evidence (productionEvidence=false)',
      'not a demo-scenario (operator-drill trust, no demo key)',
      'full live tenant recovery is not claimed',
    ],
    fullTenant: { score: 69.5, verdict: 'RECOVERY NOT PROVEN',
      statement: 'The full live tenant semantic diff remains 69.5/100, '
        + 'RECOVERY NOT PROVEN. This narrow-scope drill does not change '
        + 'that verdict.' },
    timestamps: { exportedAt, drillStartedAt: drill.startedAt,
      drillCompletedAt: drill.completedAt, checkedAt },
    targets: { rtoHours: RTO_TARGET_HOURS, rpoHours: RPO_TARGET_HOURS },
    measured: { rtoHours: measuredRtoHours, rpoHours: measuredRpoHours,
      rtoElapsedMs,
      rpoElapsedMs,
      method: 'RTO = measured elapsed restore-drill time (archive -> '
        + 'empty target -> recount/rehash -> semantic validation), '
        + 'hours rounded to 9dp; RPO = drill start minus dataset '
        + 'exportedAt, hours rounded to 9dp' },
    counts: { before: drill.countsBefore, after: drill.countsAfter },
    semanticDiff: drill.validation.semanticRecoveryDiff,
    fingerprint,
    verdict: { coverage: result.coverage, recovery: result.recovery,
      overall: result.overall, proofLevel: result.proofLevel,
      passed: result.passed, total: result.total,
      failedRules: result.failedRules,
      rules: result.rules.map(r => ({ id: r.id, axis: r.axis,
        pass: r.pass, detail: r.detail })) },
    record, ctx, publicKey, receipt,
    dataset: { sourceDir: 'source-bundle', restoredDir: 'restored-target',
      archiveManifest: 'restore-archive/manifest.json',
      sourceFiles: listFiles(sourceDir),
      restoredFiles: listFiles(targetDir),
      note: 'Issue comments/relations and permission grants are carried '
        + 'in the dataset files and byte-hash validated (samplesMatch); '
        + 'the Semantic Recovery Diff field-compares the manifest '
        + 'fields per component.' },
  };
  bundle.checksum = sha256(canonical(bundle));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'evidence-bundle.json'),
    JSON.stringify(bundle, null, 2) + '\n');
  return bundle;
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const oi = process.argv.indexOf('--out');
  const outDir = resolve(oi >= 0 && process.argv[oi + 1]
    ? process.argv[oi + 1] : 'docs/proven-scope-drill');
  const bundle = runProvenScopeDrill({ outDir, clean: true });
  console.log(JSON.stringify({
    label: bundle.label, productionEvidence: bundle.productionEvidence,
    scope: bundle.scope, verdict: { coverage: bundle.verdict.coverage,
      recovery: bundle.verdict.recovery, overall: bundle.verdict.overall,
      proofLevel: bundle.verdict.proofLevel,
      passed: bundle.verdict.passed, total: bundle.verdict.total,
      failedRules: bundle.verdict.failedRules },
    measured: bundle.measured, targets: bundle.targets,
    counts: bundle.counts, semanticDiff: bundle.semanticDiff,
    fingerprint: bundle.fingerprint, receiptHash: bundle.receipt.hash,
    checksum: bundle.checksum, outDir,
  }, null, 2));
  if (bundle.verdict.recovery !== 'RECOVERABLE' ||
      bundle.verdict.passed !== bundle.verdict.total) process.exit(1);
}
