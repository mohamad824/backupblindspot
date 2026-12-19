// Live-tenant inventory snapshot -> empty-target restore -> semantic
// validation -> signed drill evidence, honestly labelled.
//
// What this proves: the inventory scope that the live tenant reported
// (Jira project keys + Confluence space keys, read through the official
// APIs) can be snapshotted, restored into an EMPTY local target, recounted
// and rehashed, and semantically validated (referential integrity,
// duplicate keys, metadata completeness; absent registries fail closed).
//
// What this does NOT prove: it is NOT a vendor (Rewind/Revyz/HYCU) restore,
// NOT an Atlassian Backup and Restore execution, and NOT recovery of issue
// or page contents — an inventory snapshot carries scope, not data. The
// evidence source label and bundleProvenance.origin say so, and
// productionEvidence stays false, so the engine can never verdict
// RECOVERABLE from this evidence alone. Backup success != recovery proven.
//
// Inventory input, in order of preference:
//   1. Live fetch with operator-supplied Atlassian API credentials in env
//      (ATLASSIAN_BASE_URL, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN). No new
//      credential is created; without them this path is skipped, never faked.
//   2. --inventory <file.json>: { site, capturedAt, projects: [keys],
//      spaces: [keys] } captured from the live check. Counts-only input
//      ({ projectCount, spaceCount }) is accepted but records are written
//      keyless with placeholder:true — keys are never invented, so semantic
//      metadata validation fails closed on them, exactly as it should.
//
// Usage:
//   BB_PRIVATE_KEY="$(cat connector-key.pem)" \
//   node connector/live-tenant-snapshot.mjs --inventory inventory.json \
//     --bundle ./snapshot-bundle --target ./restore-target \
//     --site-id <tenantCloudId> [--record-id BB-LIVE-CHECK]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runRestoreDrill, validateBundleOrigin } from './restore-drill.mjs';
import { buildSignedEvidence, completenessFor } from '../src/core/signed-evidence.js';

export const SNAPSHOT_SOURCE =
  'live-tenant inventory snapshot restore drill (official Jira/Confluence ' +
  'inventory APIs; NOT a vendor restore, NOT an Atlassian Backup and Restore ' +
  'execution, inventory scope only — no issue/page contents)';

// Same endpoints + exhaustive pagination contract as src/inventory.js:
// incomplete pagination throws (fail closed), never a partial "ok".
export async function fetchLiveTenantInventory({ baseUrl, email, token, fetchFn = fetch }) {
  if (!baseUrl || !email || !token)
    throw new Error('live fetch needs ATLASSIAN_BASE_URL, ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN (operator-supplied; none is created here)');
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const get = async path => {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, '')}${path}`,
      { headers: { Authorization: auth, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`live inventory ${path} HTTP ${res.status}`);
    return res.json();
  };
  const projects = [];
  for (let startAt = 0, page = 0; page < 100; page += 1) {
    const json = await get(`/rest/api/3/project/search?startAt=${startAt}&maxResults=50`);
    if (!Array.isArray(json.values)) throw new Error('incomplete inventory: project page shape unexpected');
    projects.push(...json.values.map(p => p.key).filter(Boolean));
    if (json.values.length === 0 || (typeof json.total === 'number' && projects.length >= json.total)) break;
    startAt += json.values.length;
    if (page === 99) throw new Error('incomplete inventory: project pagination cap reached');
  }
  const spaces = [];
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const json = await get(cursor
      ? `/wiki/api/v2/spaces?limit=50&cursor=${encodeURIComponent(cursor)}`
      : '/wiki/api/v2/spaces?limit=50');
    if (!Array.isArray(json.results)) throw new Error('incomplete inventory: spaces page shape unexpected');
    spaces.push(...json.results.map(s => s.key).filter(Boolean));
    const m = String(json._links?.next || '').match(/[?&]cursor=([^&]+)/);
    if (!m) break;
    const next = decodeURIComponent(m[1]);
    if (next === cursor) throw new Error('incomplete inventory: spaces cursor repeated');
    cursor = next;
    if (page === 99) throw new Error('incomplete inventory: spaces pagination cap reached');
  }
  // Registries (permission schemes / workflows / statuses) + per-project
  // permission-scheme association, via official Jira REST APIs. Each read
  // is independent: a failure leaves that registry ABSENT (semantic check
  // checked=false, fail closed) and is named in registryFailures — never
  // replaced with invented entries. Workflow-per-project association has
  // no single official read for all project types, so project records do
  // not claim a workflow here; the workflow registry alone does not pass
  // project_workflow_refs without per-project references.
  const registryFailures = [];
  const tryRegistry = async (name, path, extract) => {
    try { const rows = extract(await get(path));
      if (!Array.isArray(rows)) throw new Error('shape unexpected');
      return rows;
    } catch (e) { registryFailures.push(`${name}: ${e.message}`); return null; }
  };
  const permissionSchemes = await tryRegistry('permissionSchemes',
    '/rest/api/3/permissionscheme', j => j.permissionSchemes?.map(s => ({ key: String(s.id), name: s.name })));
  const statuses = await tryRegistry('statuses',
    '/rest/api/3/status', j => Array.isArray(j) ? j.map(s => ({ key: String(s.id), name: s.name })) : null);
  const workflows = await tryRegistry('workflows',
    '/rest/api/3/workflow/search?maxResults=100',
    j => j.values?.map(w => ({ key: w.id?.entityId || w.name, name: w.name })));
  const projectRecords = [];
  for (const key of [...new Set(projects)]) {
    const rec = { key };
    try { const scheme = await get(`/rest/api/3/project/${encodeURIComponent(key)}/permissionscheme`);
      if (scheme?.id != null) rec.permissionScheme = String(scheme.id);
    } catch (e) { registryFailures.push(`project ${key} permissionScheme: ${e.message}`); }
    projectRecords.push(rec);
  }
  return { site: baseUrl, capturedAt: new Date().toISOString(),
    projects: [...new Set(projects)], spaces: [...new Set(spaces)],
    projectRecords,
    registries: { permissionSchemes, workflows, statuses },
    registryFailures,
    captureMethod: 'official Jira project search + Confluence v2 spaces + ' +
      'Jira permission-scheme/status/workflow registry APIs (operator credentials)' };
}

const keyList = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : null;

// Normalizes either real keys or proven counts. Counts-only records stay
// keyless placeholders: inventing keys would turn a proven count into
// fabricated scope, which this harness refuses to do.
export function normalizeInventory(inv) {
  if (!inv || typeof inv !== 'object') throw new Error('inventory object required');
  const projects = keyList(inv.projects); const spaces = keyList(inv.spaces);
  const projectCount = projects ? projects.length : inv.projectCount;
  const spaceCount = spaces ? spaces.length : inv.spaceCount;
  if (!Number.isSafeInteger(projectCount) || projectCount < 0 ||
      !Number.isSafeInteger(spaceCount) || spaceCount < 0)
    throw new Error('inventory needs projects/spaces key arrays or projectCount/spaceCount');
  if (projects && new Set(projects).size !== projects.length)
    throw new Error('duplicate project keys in inventory input');
  if (spaces && new Set(spaces).size !== spaces.length)
    throw new Error('duplicate space keys in inventory input');
  // Optional richer capture: projectRecords [{key, permissionScheme?,
  // workflow?}] and registries {permissionSchemes, workflows, statuses}
  // (arrays of {key|name} or null when not captured). Records must match
  // the project keys exactly; a registry present but empty is a capture
  // failure, not proof — both are rejected rather than silently trusted.
  let projectRecords = null;
  if (inv.projectRecords != null) {
    if (!Array.isArray(inv.projectRecords) || !projects ||
        inv.projectRecords.length !== projects.length ||
        inv.projectRecords.some((r, i) => r?.key !== projects[i]))
      throw new Error('projectRecords must match project keys exactly, in order');
    projectRecords = inv.projectRecords.map(r => ({ key: r.key,
      ...(r.permissionScheme ? { permissionScheme: String(r.permissionScheme) } : {}),
      ...(r.workflow ? { workflow: String(r.workflow) } : {}) }));
  }
  const registries = { permissionSchemes: null, workflows: null, statuses: null };
  for (const name of Object.keys(registries)) {
    const rows = inv.registries?.[name];
    if (rows == null) continue;
    if (!Array.isArray(rows) || rows.length === 0 ||
        rows.some(r => !(r?.key || r?.name)))
      throw new Error(`registry ${name} must be a non-empty array of {key|name} or null`);
    registries[name] = rows.map(r => ({ ...(r.key ? { key: String(r.key) } : {}),
      ...(r.name ? { name: String(r.name) } : {}) }));
  }
  return { site: inv.site || null, capturedAt: inv.capturedAt || null,
    captureMethod: inv.captureMethod || 'operator-captured live inventory',
    projects, spaces, projectCount, spaceCount, projectRecords, registries,
    registryFailures: Array.isArray(inv.registryFailures) ? inv.registryFailures : [],
    keysCaptured: Boolean(projects && spaces) };
}

export function buildSnapshotBundle(inv, bundleDir) {
  const n = normalizeInventory(inv);
  if (existsSync(bundleDir) && readdirSync(bundleDir).length)
    throw new Error('snapshot bundle dir is not empty: refusing to overwrite');
  mkdirSync(bundleDir, { recursive: true });
  const records = (keys, count, kind) => keys
    ? keys.map(key => ({ key }))
    : Array.from({ length: count }, (_, i) => ({
        placeholder: true, ordinal: i + 1,
        note: `${kind} key not captured in this run; count proven by live check, key never invented` }));
  const registriesCaptured = Object.fromEntries(
    Object.entries(n.registries).map(([k, v]) => [k, v !== null]));
  const files = {
    'projects.json': n.projectRecords || records(n.projects, n.projectCount, 'project'),
    'spaces.json': records(n.spaces, n.spaceCount, 'space'),
    // An inventory snapshot carries scope, not contents. Empty collections
    // are stated, not hidden; semantic checks over them check zero items.
    'issues.json': [], 'pages.json': [], 'attachments.json': [],
    // Registry files are written ONLY when actually captured; an absent
    // file keeps that semantic check checked=false (fail closed).
    ...(n.registries.permissionSchemes
      ? { 'permission-schemes.json': n.registries.permissionSchemes } : {}),
    ...(n.registries.workflows ? { 'workflows.json': n.registries.workflows } : {}),
    ...(n.registries.statuses ? { 'statuses.json': n.registries.statuses } : {}),
    'export.json': {
      source: SNAPSHOT_SOURCE, exportedAt: n.capturedAt || new Date().toISOString(),
      site: n.site, captureMethod: n.captureMethod, keysCaptured: n.keysCaptured,
      counts: { projects: n.projectCount, spaces: n.spaceCount },
      contentsIncluded: false,
      registriesIncluded: registriesCaptured,
      registryFailures: n.registryFailures,
      note: 'registries not captured stay absent: their semantic checks ' +
        'report checked=false and fail closed; captured registries prove ' +
        'configuration scope only, never issue/page content recovery',
    },
  };
  for (const [name, data] of Object.entries(files))
    writeFileSync(join(bundleDir, name), JSON.stringify(data, null, 2));
  return n;
}

// Full cycle: snapshot bundle -> archive -> EMPTY target -> recount/rehash
// -> semantic validation -> signed evidence (origin live-tenant-snapshot,
// productionEvidence false by construction in validateBundleOrigin).
export function runLiveTenantSnapshot({ inventory, bundleDir, targetDir, archiveDir,
  siteId, recordId = 'BB-LIVE-CHECK', connectorId = 'live-tenant-snapshot-harness',
  privateKey = null, scopeFingerprint = null }) {
  const n = buildSnapshotBundle(inventory, bundleDir);
  const drill = runRestoreDrill({ bundleDir, archiveDir: archiveDir || `${targetDir}-archive`, targetDir });
  const origin = validateBundleOrigin({ origin: 'live-tenant-snapshot', source: SNAPSHOT_SOURCE,
    exportMeta: drill.exportMeta });
  const checkedAt = new Date().toISOString();
  const item = {
    restoreId: `live-tenant-snapshot-${Date.parse(checkedAt)}`,
    target: 'empty local restore target (snapshot drill harness)',
    completedAt: drill.completedAt,
    measuredRtoHours: Number(drill.measuredRtoHours.toFixed(4)),
    measuredRpoHours: drill.exportMeta?.exportedAt
      ? Number(Math.max((Date.now() - Date.parse(drill.exportMeta.exportedAt)) / 3600000, 0).toFixed(4))
      : 0,
    scopeFingerprint,
    validation: drill.validation,
    countsBefore: drill.countsBefore, countsAfter: drill.countsAfter,
    bundleProvenance: { ...origin, bundleFiles: drill.countsBefore.files,
      keysCaptured: n.keysCaptured,
      registriesCaptured: Object.fromEntries(
        Object.entries(n.registries).map(([k, v]) => [k, v !== null])),
      registryFailures: n.registryFailures,
      site: n.site, capturedAt: n.capturedAt,
      captureMethod: n.captureMethod,
      manifestSha256: createHash('sha256').update(JSON.stringify(drill.countsBefore)).digest('hex') },
  };
  const base = { connectorId, kind: 'drill', source: SNAPSHOT_SOURCE, checkedAt,
    siteId, recordId, items: [item],
    completeness: completenessFor([item],
      'live-tenant snapshot manifest recount+rehash into empty target',
      'live inventory scope (project/space keys or proven counts)', checkedAt,
      'snapshot drill operator') };
  return privateKey ? buildSignedEvidence({ ...base, privateKey })
    : { unsigned: true, ...base };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const targetDir = arg('target'); const siteId = arg('site-id');
  if (!targetDir || !siteId) throw new Error('--target and --site-id (tenant cloudId) are required');
  let inventory;
  if (arg('inventory')) inventory = JSON.parse(readFileSync(arg('inventory'), 'utf8'));
  else inventory = await fetchLiveTenantInventory({ baseUrl: process.env.ATLASSIAN_BASE_URL,
    email: process.env.ATLASSIAN_EMAIL, token: process.env.ATLASSIAN_API_TOKEN });
  const evidence = runLiveTenantSnapshot({ inventory,
    bundleDir: arg('bundle', `${targetDir}-bundle`), targetDir,
    archiveDir: arg('archive'), siteId, recordId: arg('record-id', 'BB-LIVE-CHECK'),
    connectorId: arg('connector-id', 'live-tenant-snapshot-harness'),
    privateKey: process.env.BB_PRIVATE_KEY || null,
    scopeFingerprint: arg('scope-fingerprint', null) });
  if (!process.env.BB_PRIVATE_KEY)
    console.error('BB_PRIVATE_KEY not set: unsigned report only (engine verdicts UNVERIFIED).');
  console.log(JSON.stringify(evidence, null, 2));
}
