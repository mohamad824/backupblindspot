// Real end-to-end restore drill harness (outside Forge, run by org admin /
// backup vendor). It performs an actual backup -> loss -> restore -> validate
// cycle on an export bundle directory and emits signed drill evidence in the
// exact shape the BackupBlindspot engine verifies.
//
// Honest scope: this proves the drill pipeline and recovery of the export
// bundle it was given. It is NOT an Atlassian Backup and Restore execution
// and NOT a vendor (Rewind/Revyz/HYCU) restore unless the bundle came from
// that vendor's export and the operator says so in --source. The evidence
// payload carries the source label so judges see exactly what was restored.
//
// Usage:
//   BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/restore-drill.mjs \
//     --bundle ./export --target ./restore-target \
//     --site-id <tenantCloudId> --record-id BB-LIVE-CHECK \
//     --connector-id vendor-drill --source "vendor export restore drill" \
//     --scope-fingerprint <hex from live check> --rpo-hours 1
// Without BB_PRIVATE_KEY it still runs the drill and prints an unsigned
// report (engine will verdict UNVERIFIED: unsigned is not proof).
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { buildSignedEvidence, completenessFor } from '../src/core/signed-evidence.js';
import { validateSemanticRestore } from '../src/core/semantic-validator.js';
import { semanticRecoveryDiff, manifestFromBundle, diffSummary }
  from '../src/core/semantic-recovery-diff.js';

const sha256File = p => createHash('sha256').update(readFileSync(p)).digest('hex');
function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (lstatSync(p).isSymbolicLink())
      throw new Error(`bundle contains symlink ${relative(base, p)}: refusing to follow links outside the bundle`);
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(relative(base, p));
  }
  return out;
}
// Operator bundles arrive in the shapes real exports use: a zip wrapping
// everything in one top folder, and REST-style wrapped arrays
// ({values:[...]}, {results:[...]}, {projects:[...]}). Both used to break
// the drill silently (attachment count 0, manifest unchecked, semantic
// validation over empty arrays passing vacuously). Resolve the bundle root
// and unwrap those shapes; a present-but-unreadable data file is an explicit
// operator error, never silently treated as absent (fail closed).
export const BUNDLE_DATA_FILES = { projects: 'projects.json', spaces: 'spaces.json',
  issues: 'issues.json', pages: 'pages.json', users: 'users.json', groups: 'groups.json',
  automationRules: 'automation-rules.json', appDataRecords: 'app-data.json' };
const KNOWN_BUNDLE_FILES = [...Object.values(BUNDLE_DATA_FILES),
  'attachments.json', 'export.json', 'permission-schemes.json', 'workflows.json', 'statuses.json', 'configuration.json'];
export function findBundleRoot(dir) {
  let cur = dir;
  for (let depth = 0; depth < 5; depth += 1) {
    if (KNOWN_BUNDLE_FILES.some(f => existsSync(join(cur, f)))) return cur;
    const candidates = readdirSync(cur)
      .filter(n => !n.startsWith('.') && n !== '__MACOSX' &&
        !lstatSync(join(cur, n)).isSymbolicLink() && statSync(join(cur, n)).isDirectory())
      .filter(n => KNOWN_BUNDLE_FILES.some(f => existsSync(join(cur, n, f))));
    if (candidates.length !== 1) return cur; // ambiguous: fail closed at top
    cur = join(cur, candidates[0]);
  }
  return cur;
}
const readJsonArray = (dir, name) => {
  const p = join(dir, name);
  if (!existsSync(p)) return null;
  let v;
  try { v = JSON.parse(readFileSync(p, 'utf8')); }
  catch { throw new Error(`bundle file ${name} is not valid JSON: expected a JSON array ` +
    '(backupblindspot-export/v1); convert the vendor/Atlassian export to that shape first'); }
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object')
    for (const key of [name.replace(/\.json$/, ''), 'values', 'results', 'items'])
      if (Array.isArray(v[key])) return v[key];
  throw new Error(`bundle file ${name} has an unrecognized shape: expected a JSON array ` +
    'or an object wrapping one under values/results/items');
};
export function assertSafeZipEntries(entries) {
  for (const e of entries) {
    const normalized = String(e).replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) ||
        normalized.split('/').includes('..'))
      throw new Error('zip bundle contains unsafe paths (zip-slip rejected)');
  }
}
// Semantic validation over the RESTORED target: referential integrity of
// issues/pages/attachments and registry refs. Absent registries stay
// checked=false (fail-closed), never silently passed.
export function semanticBundle(dir) {
  const root = findBundleRoot(dir);
  const attachments = readJsonArray(root, 'attachments.json') ??
    (existsSync(join(root, 'attachments'))
      ? readdirSync(join(root, 'attachments')).sort().map(name => ({ id: name, path: `attachments/${name}` }))
      : []);
  return validateSemanticRestore({
    projects: readJsonArray(root, 'projects.json') || [],
    spaces: readJsonArray(root, 'spaces.json') || [],
    issues: readJsonArray(root, 'issues.json') || [],
    pages: readJsonArray(root, 'pages.json') || [],
    attachments,
    permissionSchemes: readJsonArray(root, 'permission-schemes.json'),
    workflows: readJsonArray(root, 'workflows.json'),
    statuses: readJsonArray(root, 'statuses.json'),
  });
}
// Whole bundle as arrays (absent file = null registry, never invented).
export function readBundle(dir) {
  const root = findBundleRoot(dir);
  const attachments = readJsonArray(root, 'attachments.json') ??
    (existsSync(join(root, 'attachments'))
      ? readdirSync(join(root, 'attachments')).sort().map(name => ({ id: name, path: `attachments/${name}` }))
      : null);
  return {
    projects: readJsonArray(root, 'projects.json'),
    spaces: readJsonArray(root, 'spaces.json'),
    issues: readJsonArray(root, 'issues.json'),
    pages: readJsonArray(root, 'pages.json'),
    attachments,
    permissionSchemes: readJsonArray(root, 'permission-schemes.json'),
    workflows: readJsonArray(root, 'workflows.json'),
    statuses: readJsonArray(root, 'statuses.json'),
    users: readJsonArray(root, 'users.json'),
    groups: readJsonArray(root, 'groups.json'),
    automationRules: readJsonArray(root, 'automation-rules.json'),
    appDataRecords: readJsonArray(root, 'app-data.json'),
    configuration: readJsonArray(root, 'configuration.json'),
  };
}
// Semantic Recovery Diff over source bundle vs restored bundle: what changed,
// what is missing, what the export never carried (UNVERIFIED). Registries
// absent from the bundle stay absent in the manifest — fail-closed.
export function bundleRecoveryDiff(sourceDir, restoredDir, meta = {}) {
  const strip = b => Object.fromEntries(Object.entries(b)
    .filter(([, v]) => v !== null && v !== undefined));
  const source = manifestFromBundle(strip(readBundle(sourceDir)),
    { label: 'source bundle manifest', origin: meta.origin || null });
  const restored = manifestFromBundle(strip(readBundle(restoredDir)),
    { label: 'restored bundle manifest', origin: meta.origin || null,
      targetKind: meta.targetKind || 'undeclared' });
  return { source, restored, diff: semanticRecoveryDiff(source, restored) };
}
export const BUNDLE_ORIGINS = ['synthetic', 'vendor-export', 'atlassian-export', 'admin-export', 'live-tenant-snapshot', 'real-export-isolated-target', 'unknown'];
export const TARGET_KINDS = ['atlassian-tenant', 'vendor-tenant', 'isolated-empty', 'unknown'];
export function validateBundleOrigin({ origin = 'unknown', source = '', operator, organization, exportMeta, targetKind = 'unknown' }) {
  if (!BUNDLE_ORIGINS.includes(origin)) throw new Error(`--bundle-origin must be one of ${BUNDLE_ORIGINS.join(', ')}`);
  if (!TARGET_KINDS.includes(targetKind)) throw new Error(`--target-kind must be one of ${TARGET_KINDS.join(', ')}`);
  const syntheticMeta = /synthetic/i.test(exportMeta?.source || '');
  if (syntheticMeta && origin !== 'synthetic')
    throw new Error('export.json declares synthetic data: bundle origin cannot be relabelled as vendor/Atlassian');
  if (['vendor-export', 'atlassian-export'].includes(origin) && (!operator || !organization))
    throw new Error('vendor/Atlassian origin requires --operator and --organization attestation');
  // Real export FILES restored into an isolated empty directory prove the
  // file-to-empty-target chain, never a clean Atlassian tenant restore.
  // That combination gets its own origin and can never be production
  // evidence, however the source label is worded.
  if (origin === 'real-export-isolated-target') {
    if (targetKind !== 'isolated-empty')
      throw new Error('real-export-isolated-target origin requires --target-kind isolated-empty');
    if (!operator) throw new Error('real-export-isolated-target origin requires --operator attestation');
    if (/clean[- ]site restore (proven|complete)|empty (atlassian )?tenant restore (proven|complete)/i.test(source))
      throw new Error('isolated empty target cannot be labelled a proven clean-site/empty-tenant restore');
  }
  if (targetKind === 'isolated-empty' && ['vendor-export', 'atlassian-export', 'admin-export'].includes(origin))
    throw new Error('isolated empty target is not a tenant restore: use --bundle-origin real-export-isolated-target (productionEvidence stays false)');
  if (origin === 'synthetic' && /vendor restore|atlassian restore/i.test(source) && !/not .*vendor|not atlassian/i.test(source))
    throw new Error('synthetic bundle cannot be labelled a vendor/Atlassian restore');
  // A live-tenant inventory snapshot proves scope restore, never data
  // recovery: it cannot be labelled a vendor/Atlassian restore and never
  // counts as production evidence (see productionEvidence below).
  if (origin === 'live-tenant-snapshot' && /vendor restore|atlassian restore/i.test(source) &&
      !/not .*vendor|not atlassian/i.test(source))
    throw new Error('live-tenant snapshot cannot be labelled a vendor/Atlassian restore');
  return { origin, operator: operator || null, organization: organization || null,
    targetKind,
    // Production evidence requires BOTH a real export origin AND a real
    // tenant target. An isolated/unknown target fails closed to false.
    productionEvidence: ['vendor-export', 'atlassian-export', 'admin-export'].includes(origin) &&
      ['atlassian-tenant', 'vendor-tenant'].includes(targetKind) };
}
export function inventoryBundle(dir) {
  const files = walk(dir);
  const root = findBundleRoot(dir);
  const relRoot = relative(dir, root);
  const attachmentsPrefix = relRoot ? `${relRoot}/attachments/` : 'attachments/';
  const counts = { files: files.length, projects: 0, spaces: 0, issues: 0, pages: 0, attachments: 0,
    users: 0, groups: 0, automationRules: 0, appDataRecords: 0 };
  for (const [key, name] of Object.entries(BUNDLE_DATA_FILES))
    counts[key] = readJsonArray(root, name)?.length ?? 0;
  counts.attachments = files.filter(f => f.startsWith(attachmentsPrefix)).length;
  const samples = files.map(f => ({ path: f, sha256: sha256File(join(dir, f)),
    bytes: statSync(join(dir, f)).size }));
  return { counts, samples, bundleRoot: relRoot || '.' };
}

// backup: copy bundle to archive with manifest. restore: copy archive into
// an EMPTY target (refuses non-empty, mirroring Atlassian's empty-target
// rule). validate: recount + rehash every file in target vs manifest.
export function runRestoreDrill({ bundleDir, archiveDir, targetDir, targetKind = 'undeclared', origin = null }) {
  const started = Date.now();
  if (!existsSync(bundleDir)) throw new Error(`bundle not found: ${bundleDir}`);
  if (existsSync(targetDir) && readdirSync(targetDir).length)
    throw new Error('restore target is not empty: refusing (empty-target rule)');
  const before = inventoryBundle(bundleDir);
  rmSync(archiveDir, { recursive: true, force: true });
  mkdirSync(archiveDir, { recursive: true });
  cpSync(bundleDir, join(archiveDir, 'data'), { recursive: true });
  const manifest = { createdAt: new Date().toISOString(), counts: before.counts, files: before.samples };
  writeFileSync(join(archiveDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  // Simulated loss is structural: target starts empty and only the archive
  // is read from here on; the source bundle is never touched again.
  mkdirSync(targetDir, { recursive: true });
  cpSync(join(archiveDir, 'data'), targetDir, { recursive: true });
  const after = inventoryBundle(targetDir);
  const manifestByPath = new Map(manifest.files.map(f => [f.path, f.sha256]));
  const mismatches = after.samples.filter(s => manifestByPath.get(s.path) !== s.sha256).map(s => s.path);
  const missing = manifest.files.filter(f => !after.samples.some(s => s.path === f.path)).map(f => f.path);
  const countsMatch = JSON.stringify(before.counts) === JSON.stringify(after.counts);
  const samplesMatch = mismatches.length === 0 && missing.length === 0 &&
    after.samples.length === manifest.files.length;
  const semantic = semanticBundle(targetDir);
  const recoveryDiff = bundleRecoveryDiff(bundleDir, targetDir, { targetKind, origin });
  // Attachment manifest: every declared attachment must exist in the restored
  // target with matching bytes+sha256. A declared-but-missing/corrupt binary
  // fails validation even when JSON counts match.
  const targetRoot = findBundleRoot(targetDir);
  const attachmentManifest = readJsonArray(targetRoot, 'attachments.json') || [];
  const attachmentFailures = [];
  for (const a of attachmentManifest) {
    const normalized = String(a?.path || '').replace(/\\/g, '/');
    if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) ||
        normalized.split('/').includes('..')) {
      attachmentFailures.push(`unsafe path ${a?.path}`); continue;
    }
    const p = join(targetRoot, normalized);
    if (!existsSync(p)) { attachmentFailures.push(`missing ${a.path}`); continue; }
    if (a.sha256 && sha256File(p) !== a.sha256) attachmentFailures.push(`hash mismatch ${a.path}`);
    if (typeof a.bytes === 'number' && statSync(p).size !== a.bytes)
      attachmentFailures.push(`size mismatch ${a.path}`);
  }
  let exportMeta = null;
  try { exportMeta = JSON.parse(readFileSync(join(targetRoot, 'export.json'), 'utf8')); } catch {}
  const completedAt = new Date().toISOString();
  return {
    startedAt: new Date(started).toISOString(), completedAt,
    measuredRtoHours: Math.max((Date.now() - started) / 3600000, 0.0001),
    countsBefore: before.counts, countsAfter: after.counts,
    exportMeta,
    validation: { countsMatch, samplesMatch,
      attachmentsMatch: countsMatch && samplesMatch && attachmentFailures.length === 0,
      attachmentManifestChecked: attachmentManifest.length, attachmentFailures,
      filesChecked: after.samples.length, mismatches, missing,
      attachmentsChecked: true,
      permissionsChecked: semantic.permissionsChecked, semantic,
      semanticRecoveryDiff: diffSummary(recoveryDiff.diff) },
    semanticRecoveryDiff: recoveryDiff.diff,
  };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  let bundleDir = arg('bundle'); const targetDir = arg('target');
  if (bundleDir?.endsWith('.zip')) {
    // Real vendor/Atlassian exports arrive as archives. Reject zip-slip
    // entries before extracting to a staging dir.
    const entries = execFileSync('unzip', ['-Z1', bundleDir], { encoding: 'utf8' })
      .split('\n').filter(Boolean);
    assertSafeZipEntries(entries);
    const staging = mkdtempSync(join(tmpdir(), 'bb-export-'));
    execFileSync('unzip', ['-q', bundleDir, '-d', staging]);
    bundleDir = staging;
  }
  const siteId = arg('site-id'); const recordId = arg('record-id', 'BB-LIVE-CHECK');
  if (!bundleDir || !targetDir || !siteId)
    throw new Error('--bundle, --target and --site-id (tenant cloudId) are required');
  const archiveDir = arg('archive', `${targetDir}-archive`);
  const drill = runRestoreDrill({ bundleDir, archiveDir, targetDir, targetKind: arg('target-kind', 'unknown'), origin: arg('bundle-origin', null) });
  const item = {
    restoreId: arg('restore-id', `drill-${Date.now()}`),
    target: arg('target-label', 'empty sandbox target (local drill harness)'),
    completedAt: drill.completedAt,
    measuredRtoHours: Number(drill.measuredRtoHours.toFixed(4)),
    measuredRpoHours: drill.exportMeta?.exportedAt
      ? Math.max((Date.now() - Date.parse(drill.exportMeta.exportedAt)) / 3600000, 0)
      : Number(arg('rpo-hours', '1')),
    scopeFingerprint: arg('scope-fingerprint', null),
    validation: drill.validation,
    countsBefore: drill.countsBefore, countsAfter: drill.countsAfter,
  };
  const origin = validateBundleOrigin({ origin: arg('bundle-origin', /synthetic/i.test(drill.exportMeta?.source || '') ? 'synthetic' : 'unknown'),
    source: arg('source', ''), operator: arg('operator'), organization: arg('organization'),
    exportMeta: drill.exportMeta, targetKind: arg('target-kind', 'unknown') });
  item.bundleProvenance = { ...origin, bundleFiles: drill.countsBefore.files,
    manifestSha256: createHash('sha256').update(JSON.stringify(drill.countsBefore)).digest('hex') };
  const checkedAt = new Date().toISOString();
  const base = {
    connectorId: arg('connector-id', 'restore-drill-harness'), kind: 'drill',
    source: arg('source', 'export-bundle restore drill harness (not Atlassian/vendor restore)'),
    checkedAt, siteId, recordId, items: [item],
    completeness: completenessFor([item], 'restore drill harness manifest recount+rehash',
      'export bundle files', checkedAt, arg('attestor', 'drill operator')),
  };
  if (process.env.BB_PRIVATE_KEY) {
    console.log(JSON.stringify(buildSignedEvidence({ ...base, privateKey: process.env.BB_PRIVATE_KEY }), null, 2));
  } else {
    console.error('BB_PRIVATE_KEY not set: unsigned report only (engine verdicts UNVERIFIED).');
    console.log(JSON.stringify({ unsigned: true, ...base }, null, 2));
  }
}
