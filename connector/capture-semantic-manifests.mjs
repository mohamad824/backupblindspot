// Semantic manifest capture for source AND target Atlassian sites.
//
// The Semantic Recovery Diff (src/core/semantic-recovery-diff.js) compares a
// source manifest (before) against a restored manifest (after) per component
// — data, configuration, permission, workflow, user, dependency — but until
// now manifests came from export bundles or hand-written JSON. This connector
// captures both manifests directly from the two sites through official
// Atlassian REST APIs, so the before/after comparison is read from the sites
// themselves instead of from whatever an export happened to carry.
//
// Fail-closed contract, same posture as capture-empty-target.mjs:
//   - Identity first: cloudId is read from the site (/_edge/tenant_info) and
//     the API token is proven against /rest/api/3/myself. If either fails,
//     NO manifest is emitted — a manifest without a proven site and a proven
//     credential is not evidence.
//   - Per component: exhaustive pagination or nothing. A component whose
//     registry cannot be read completely (HTTP error, unexpected shape,
//     pagination cap, duplicate semantic id, row missing its key) is emitted
//     as present:false with the failure named, and its partial items are
//     discarded. The diff then classifies it UNVERIFIED with zero credit —
//     never IDENTICAL, never silently dropped.
//   - Dependency is present:false by construction unless the operator
//     supplies a complete dependency inventory: Marketplace apps, automation
//     rules and the IdP cannot be listed through an Atlassian API token, so
//     this connector refuses to call its observable subset (webhooks,
//     application roles — recorded under capture.observedDependencies) a
//     complete dependency registry. Operator-supplied items are labelled
//     operator-declared in the capture provenance; they are not API-verified.
//   - Source and target must be different tenants: identical site URL or
//     identical cloudId is refused, because a site diffed against itself is
//     trivially IDENTICAL and proves nothing about a restore.
//   - Semantic ids are stable across tenants where the API allows it
//     (project/issue/space keys, scheme/workflow/status/priority names,
//     SHA-256 of account ids). Numeric ids that a restore remaps (Confluence
//     page ids) stay numeric on purpose: the remap is a finding, not noise
//     to normalize away.
//   - Content is hashed, not copied: issue summaries, page/space/project
//     names, display names, emails and webhook URLs enter the manifest only
//     as SHA-256 hashes. Equality is still decidable; the artifact does not
//     become a second copy of the tenant's content. The API token and the
//     operator email never enter any artifact.
//
// What this does NOT prove: capturing two manifests proves what the APIs
// reported at capture time, within each component's declared scope (see
// capture.componentStatus[*].scope). It is not a backup, not a restore, and
// not proof that a restore preserved anything — that verdict belongs to the
// diff over a source captured BEFORE and a target captured AFTER a real
// restore, and even an IDENTICAL diff is scoped to what was captured
// (comments, worklogs, page bodies and attachment binaries are out of
// scope and named in capture.notCaptured). No live run is claimed by this
// file: without operator env credentials the CLI refuses to run.
//
// Credentials (env only, never argv, never written to disk):
//   source: BB_SOURCE_EMAIL / BB_SOURCE_TOKEN
//   target: BB_TARGET_EMAIL / BB_TARGET_TOKEN
//   fallback for either side: ATLASSIAN_EMAIL / ATLASSIAN_API_TOKEN
// (one Atlassian account with access to both sites may serve both sides).
//
// Usage:
//   BB_SOURCE_TOKEN=... BB_TARGET_TOKEN=... \
//   node connector/capture-semantic-manifests.mjs \
//     --source-site https://<source>.atlassian.net \
//     --target-site https://<target>.atlassian.net \
//     --target-kind atlassian-tenant --out-dir ./semantic-capture
// Writes source-manifest.json, target-manifest.json, diff.json and
// capture-report.json. Exit codes: 0 diff complete (every component
// IDENTICAL), 3 capture succeeded but diff incomplete (changed / missing /
// unverified components named), 1 usage or identity/capture error (no
// manifest claim is emitted).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { normalizeSiteUrl } from './capture-empty-target.mjs';
import { DIFF_COMPONENTS, semanticRecoveryDiff }
  from '../src/core/semantic-recovery-diff.js';

export const CAPTURE_SCHEMA = 'backupblindspot.semantic-manifest-capture/v1';
const PAGE_CAP = 200;
const PAGE_SIZE = 100;

const hashRef = v => createHash('sha256').update(String(v)).digest('hex');
const hashOrNull = v => (v == null || v === '' ? null : hashRef(v));
const sorted = list => [...list].sort();
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// Declared scope per component. present:true means "complete within this
// scope", and the scope travels inside the manifest so a reader can see
// exactly what an IDENTICAL classification does and does not cover.
export const COMPONENT_SCOPES = {
  data: 'Jira projects + issues (key, summary hash, status, priority, ' +
    'resolution, project, created, assignee/reporter account hashes, ' +
    'attachment metadata) and Confluence spaces + pages (id, title hash, ' +
    'space, status, version number); comments, worklogs, page bodies and ' +
    'attachment binaries are not captured',
  configuration: 'Jira priorities, resolutions, issue types and field ' +
    'definitions (name, custom flag, schema type); screens, field ' +
    'configurations, notification schemes and global settings are not captured',
  permission: 'Jira permission schemes with normalized grants and ' +
    'project association, plus Confluence space permissions; issue-level ' +
    'security schemes are not captured',
  workflow: 'Jira workflows (name, status names, default flag) and the ' +
    'status registry (name, status category); transitions, validators, ' +
    'conditions and post-functions are not captured',
  user: 'Jira users (account-id hash, account type, active flag, display-' +
    'name/email hashes) and group names; group membership and product ' +
    'access grants are not captured',
  dependency: 'complete only with an operator-supplied dependency ' +
    'inventory; Marketplace apps, automation rules and IdP configuration ' +
    'cannot be listed through an Atlassian API token',
};

export const NOT_CAPTURED = [
  'issue comments and worklogs',
  'Confluence page bodies and attachment binaries',
  'screens, field configurations, notification schemes, global settings',
  'issue-level security schemes',
  'workflow transitions, validators, conditions and post-functions',
  'group membership and product access grants',
  'Marketplace app data, automation rules and IdP configuration ' +
    '(dependency component stays UNVERIFIED without an operator inventory)',
];

class CaptureError extends Error {}

// One site's API reader. Every list reader is exhaustive or throws; the
// component wrapper turns a throw into present:false for that component.
function siteReader({ siteUrl, email, token, fetchFn }) {
  const base = normalizeSiteUrl(siteUrl);
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const get = async (path, { authenticated = true } = {}) => {
    let res;
    try {
      res = await fetchFn(`${base}${path}`, {
        headers: { Accept: 'application/json',
          ...(authenticated ? { Authorization: auth } : {}) },
        ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? { signal: AbortSignal.timeout(60_000) } : {}),
      });
    } catch (e) {
      throw new CaptureError(`capture ${path} request failed (${e.message}); ` +
        'refusing partial registry');
    }
    if (!res.ok)
      throw new CaptureError(`capture ${path} HTTP ${res.status}; ` +
        'refusing partial registry');
    try { return await res.json(); }
    catch { throw new CaptureError(`capture ${path} returned non-JSON; ` +
      'refusing partial registry'); }
  };

  // startAt/total pagination (Jira project search, issue search, workflow
  // search, group bulk). The reported total must be reached exactly.
  const pagedTotal = async (label, pathFor, rowsOf) => {
    const rows = []; let total = null;
    for (let startAt = 0, page = 0; page < PAGE_CAP; page += 1) {
      const json = await get(pathFor(startAt));
      const batch = rowsOf(json);
      if (!Array.isArray(batch) || typeof json?.total !== 'number')
        throw new CaptureError(`incomplete capture: ${label} page shape unexpected`);
      total = json.total;
      rows.push(...batch);
      if (rows.length >= total) break;
      if (batch.length === 0)
        throw new CaptureError(`incomplete capture: ${label} pagination ended before total`);
      startAt += batch.length;
      if (page === PAGE_CAP - 1)
        throw new CaptureError(`incomplete capture: ${label} pagination cap reached`);
    }
    if (rows.length !== total)
      throw new CaptureError(`incomplete capture: ${label} ${rows.length} rows vs total ${total}`);
    return rows;
  };

  // Cursor pagination (Confluence v2 spaces/pages/space permissions).
  const pagedCursor = async (label, pathFor, rowsOf) => {
    const rows = []; let cursor = null;
    for (let page = 0; page < PAGE_CAP; page += 1) {
      const json = await get(pathFor(cursor));
      const batch = rowsOf(json);
      if (!Array.isArray(batch))
        throw new CaptureError(`incomplete capture: ${label} page shape unexpected`);
      rows.push(...batch);
      const m = String(json?._links?.next || '').match(/[?&]cursor=([^&]+)/);
      if (!m) break;
      const next = decodeURIComponent(m[1]);
      if (next === cursor)
        throw new CaptureError(`incomplete capture: ${label} cursor repeated`);
      cursor = next;
      if (page === PAGE_CAP - 1)
        throw new CaptureError(`incomplete capture: ${label} pagination cap reached`);
    }
    return rows;
  };

  // Short-page pagination for bare-array endpoints (users search). An exact
  // multiple of the page size costs one extra empty page; that is the only
  // way this endpoint signals the end, and guessing earlier would truncate.
  const pagedArray = async (label, pathFor) => {
    const rows = [];
    for (let startAt = 0, page = 0; page < PAGE_CAP; page += 1) {
      const json = await get(pathFor(startAt));
      if (!Array.isArray(json))
        throw new CaptureError(`incomplete capture: ${label} page shape unexpected`);
      rows.push(...json);
      if (json.length < PAGE_SIZE) break;
      startAt += json.length;
      if (page === PAGE_CAP - 1)
        throw new CaptureError(`incomplete capture: ${label} pagination cap reached`);
    }
    return rows;
  };

  return { base, get, pagedTotal, pagedCursor, pagedArray };
}

// Items must be keyable and unique: a duplicate semantic id means the
// registry cannot be diffed item-by-item, so the component fails closed
// here instead of emitting a manifest the diff would mark UNVERIFIED.
function finishItems(component, items) {
  const seen = new Set();
  for (const item of items) {
    if (!item?.id || typeof item.id !== 'string')
      throw new CaptureError(`${component}: item without a semantic id`);
    if (seen.has(item.id))
      throw new CaptureError(`${component}: duplicate semantic id ${item.id}`);
    seen.add(item.id);
  }
  return items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const requireField = (component, row, field) => {
  const v = row?.[field];
  if (v == null || v === '')
    throw new CaptureError(`${component}: row missing required ${field}`);
  return v;
};

// Operator dependency inventory: the only path to a present dependency
// component. Validated strictly; a malformed or incomplete declaration is
// rejected, never repaired into a claim.
export function validateOperatorDependencies(input, role) {
  if (input == null) return null;
  if (!isObj(input) || input.complete !== true ||
      typeof input.method !== 'string' || !input.method.trim() ||
      !Array.isArray(input.items))
    throw new CaptureError(`${role} dependency inventory must be ` +
      '{ complete: true, method: "<how inventoried>", items: [...] }; ' +
      'an incomplete declaration cannot make dependency present');
  const items = input.items.map((item, i) => {
    if (!isObj(item) || typeof item.id !== 'string' || !item.id.trim() ||
        !isObj(item.fields))
      throw new CaptureError(`${role} dependency item ${i} must be ` +
        '{ id: "<stable id>", fields: {...} }');
    return { id: item.id.trim(), fields: item.fields };
  });
  return { method: input.method.trim(),
    items: finishItems('dependency', items) };
}

export async function captureSemanticManifest({
  siteUrl, email, token, fetchFn = fetch, role = 'site',
  label = null, targetKind = null, capturedAt = new Date().toISOString(),
  liveCapture = false, operatorDependencies = null,
} = {}) {
  if (!email || !token)
    throw new CaptureError(`${role} credentials required via env API token ` +
      '(BB_SOURCE_EMAIL/BB_SOURCE_TOKEN, BB_TARGET_EMAIL/BB_TARGET_TOKEN, ' +
      'or ATLASSIAN_EMAIL/ATLASSIAN_API_TOKEN); none is created here and ' +
      'no live capture is claimed without them');
  const dependencies = validateOperatorDependencies(operatorDependencies, role);
  const api = siteReader({ siteUrl, email, token, fetchFn });

  // Identity gate: site identity from the site, credential proven live.
  // Failure here emits nothing.
  const tenant = await api.get('/_edge/tenant_info', { authenticated: false });
  const cloudId = tenant?.cloudId || tenant?.cloudID || null;
  if (!cloudId)
    throw new CaptureError(`${role} tenant_info carried no cloudId; ` +
      'refusing manifest without site identity');
  const myself = await api.get('/rest/api/3/myself');
  if (!myself?.accountId)
    throw new CaptureError(`${role} /myself carried no accountId; ` +
      'credential not proven, refusing manifest');

  // Shared core lists, fetched once; a failure is cached and re-thrown to
  // every component that depends on the list, so each affected component
  // is absent with the same named cause.
  const cache = new Map();
  const once = (name, load) => {
    if (!cache.has(name)) cache.set(name, load());
    return cache.get(name);
  };
  const projects = () => once('projects', () => api.pagedTotal('projects',
    startAt => `/rest/api/3/project/search?startAt=${startAt}&maxResults=${PAGE_SIZE}`,
    j => j.values));
  const spaces = () => once('spaces', () => api.pagedCursor('spaces',
    cursor => cursor
      ? `/wiki/api/v2/spaces?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`
      : `/wiki/api/v2/spaces?limit=${PAGE_SIZE}`,
    j => j.results));

  const captureData = async () => {
    const [projectRows, spaceRows] = await Promise.all([projects(), spaces()]);
    const spaceKeyById = new Map(spaceRows.map(s =>
      [String(requireField('data', s, 'id')), requireField('data', s, 'key')]));
    const issueRows = await api.pagedTotal('issues',
      startAt => '/rest/api/3/search?jql=&startAt=' + startAt +
        `&maxResults=${PAGE_SIZE}&fields=summary,status,priority,resolution,` +
        'project,created,assignee,reporter,attachment',
      j => j.issues);
    const pageRows = await api.pagedCursor('pages',
      cursor => cursor
        ? `/wiki/api/v2/pages?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`
        : `/wiki/api/v2/pages?limit=${PAGE_SIZE}`,
      j => j.results);
    const items = [
      ...projectRows.map(p => ({
        id: `project:${requireField('data', p, 'key')}`,
        fields: { kind: 'project', nameHash: hashOrNull(p.name),
          projectTypeKey: p.projectTypeKey ?? null, style: p.style ?? null,
          leadHash: hashOrNull(p.lead?.accountId) },
      })),
      ...spaceRows.map(s => ({
        id: `space:${requireField('data', s, 'key')}`,
        fields: { kind: 'space', nameHash: hashOrNull(s.name),
          type: s.type ?? null, status: s.status ?? null },
      })),
      ...issueRows.flatMap(issue => {
        const key = requireField('data', issue, 'key');
        const f = issue.fields || {};
        const attachments = Array.isArray(f.attachment) ? f.attachment : [];
        return [{
          id: `issue:${key}`,
          fields: { kind: 'issue', summaryHash: hashOrNull(f.summary),
            status: f.status?.name ?? null,
            priority: f.priority?.name ?? null,
            resolution: f.resolution?.name ?? null,
            projectKey: f.project?.key ?? null,
            created: f.created ?? null,
            assigneeHash: hashOrNull(f.assignee?.accountId),
            reporterHash: hashOrNull(f.reporter?.accountId) },
        }, ...attachments.map(a => ({
          id: `attachment:${requireField('data', a, 'id')}`,
          fields: { kind: 'attachment', issueKey: key,
            filenameHash: hashOrNull(a.filename), size: a.size ?? null,
            mimeType: a.mimeType ?? null },
        }))];
      }),
      ...pageRows.map(p => ({
        id: `page:${requireField('data', p, 'id')}`,
        fields: { kind: 'page', titleHash: hashOrNull(p.title),
          spaceKey: spaceKeyById.get(String(p.spaceId)) ?? null,
          status: p.status ?? null,
          versionNumber: p.version?.number ?? null },
      })),
    ];
    return finishItems('data', items);
  };

  const captureConfiguration = async () => {
    const [priorities, resolutions, issueTypes, fields] = await Promise.all([
      api.get('/rest/api/3/priority'),
      api.get('/rest/api/3/resolution'),
      api.get('/rest/api/3/issuetype'),
      api.get('/rest/api/3/field'),
    ]);
    for (const [name, rows] of [['priorities', priorities],
        ['resolutions', resolutions], ['issue types', issueTypes],
        ['fields', fields]])
      if (!Array.isArray(rows))
        throw new CaptureError(`incomplete capture: ${name} shape unexpected`);
    return finishItems('configuration', [
      ...priorities.map(p => ({
        id: `priority:${requireField('configuration', p, 'name')}`,
        fields: { kind: 'priority', name: p.name,
          isDefault: p.isDefault ?? null },
      })),
      ...resolutions.map(r => ({
        id: `resolution:${requireField('configuration', r, 'name')}`,
        fields: { kind: 'resolution', name: r.name },
      })),
      ...issueTypes.map(t => ({
        id: `issuetype:${requireField('configuration', t, 'name')}`,
        fields: { kind: 'issuetype', name: t.name,
          subtask: t.subtask ?? null,
          hierarchyLevel: t.hierarchyLevel ?? null },
      })),
      ...fields.map(f => ({
        id: `field:${requireField('configuration', f, 'name')}` +
          (f.custom ? ':custom' : ':system'),
        fields: { kind: 'field', name: f.name, custom: f.custom ?? null,
          schemaType: f.schema?.type ?? null,
          schemaItems: f.schema?.items ?? null,
          schemaCustom: f.schema?.custom ?? null },
      })),
    ]);
  };

  const capturePermission = async () => {
    const [projectRows, spaceRows, schemeList, roleRows] = await Promise.all([
      projects(), spaces(),
      api.get('/rest/api/3/permissionscheme'),
      api.get('/rest/api/3/role'),
    ]);
    if (!Array.isArray(schemeList?.permissionSchemes))
      throw new CaptureError('incomplete capture: permission schemes shape unexpected');
    if (!Array.isArray(roleRows))
      throw new CaptureError('incomplete capture: project roles shape unexpected');
    const roleNameById = new Map(roleRows.map(r =>
      [String(requireField('permission', r, 'id')),
        requireField('permission', r, 'name')]));
    // Project -> scheme association, every project or the component fails:
    // a scheme registry without its associations cannot prove who sees what.
    const schemeNameById = new Map(schemeList.permissionSchemes.map(s =>
      [String(requireField('permission', s, 'id')),
        requireField('permission', s, 'name')]));
    const projectKeysByScheme = new Map();
    for (const p of projectRows) {
      const key = requireField('permission', p, 'key');
      const scheme = await api.get(
        `/rest/api/3/project/${encodeURIComponent(key)}/permissionscheme`);
      if (scheme?.id == null)
        throw new CaptureError(`permission: project ${key} scheme association missing`);
      const name = schemeNameById.get(String(scheme.id)) ?? scheme.name;
      if (!name)
        throw new CaptureError(`permission: project ${key} references unknown scheme ${scheme.id}`);
      if (!projectKeysByScheme.has(name)) projectKeysByScheme.set(name, []);
      projectKeysByScheme.get(name).push(key);
    }
    const normalizeGrant = grant => {
      const holder = grant?.holder || {};
      const type = holder.type ?? 'unknown';
      // Account ids are hashed; project-role ids are mapped to role names
      // (ids differ across tenants, names are the semantic identity);
      // group names and other parameters are already semantic.
      const value = holder.accountId ? `account:${hashRef(holder.accountId)}`
        : type === 'projectRole' && holder.parameter != null
          ? `role:${roleNameById.get(String(holder.parameter)) ?? `id:${holder.parameter}`}`
          : String(holder.parameter ?? holder.value ?? '');
      return `${requireField('permission', grant, 'permission')}|${type}|${value}`;
    };
    const schemeItems = [];
    for (const s of schemeList.permissionSchemes) {
      const detail = await api.get(
        `/rest/api/3/permissionscheme/${encodeURIComponent(s.id)}?expand=permissions`);
      if (!Array.isArray(detail?.permissions))
        throw new CaptureError(`permission: scheme ${s.name} grants not readable`);
      schemeItems.push({
        id: `permission-scheme:${s.name}`,
        fields: { kind: 'permission-scheme', name: s.name,
          grants: sorted(detail.permissions.map(normalizeGrant)),
          projectKeys: sorted(projectKeysByScheme.get(s.name) || []) },
      });
    }
    const spaceItems = [];
    for (const s of spaceRows) {
      const spaceId = requireField('permission', s, 'id');
      const spaceKey = requireField('permission', s, 'key');
      const rows = await api.pagedCursor(`space ${spaceKey} permissions`,
        cursor => `/wiki/api/v2/spaces/${encodeURIComponent(spaceId)}/permissions` +
          `?limit=${PAGE_SIZE}` +
          (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''),
        j => j.results);
      for (const row of rows) {
        const principalType = row?.principal?.type ?? 'unknown';
        const principalHash = hashOrNull(row?.principal?.id);
        const operation = row?.operation?.key ?? null;
        const targetType = row?.operation?.targetType ?? null;
        if (!operation)
          throw new CaptureError(`permission: space ${spaceKey} permission row missing operation`);
        spaceItems.push({
          id: `space-permission:${spaceKey}:${operation}:${targetType ?? ''}:` +
            `${principalType}:${principalHash ?? 'none'}`,
          fields: { kind: 'space-permission', spaceKey, operation,
            targetType, principalType, principalHash },
        });
      }
    }
    return finishItems('permission', [...schemeItems, ...spaceItems]);
  };

  const captureWorkflow = async () => {
    const [workflowRows, statusRows] = await Promise.all([
      api.pagedTotal('workflows',
        startAt => `/rest/api/3/workflow/search?startAt=${startAt}&maxResults=${PAGE_SIZE}`,
        j => j.values),
      api.get('/rest/api/3/status'),
    ]);
    if (!Array.isArray(statusRows))
      throw new CaptureError('incomplete capture: statuses shape unexpected');
    return finishItems('workflow', [
      ...workflowRows.map(w => ({
        id: `workflow:${requireField('workflow', w, 'name')}`,
        fields: { kind: 'workflow', name: w.name,
          statusNames: sorted((Array.isArray(w.statuses) ? w.statuses : [])
            .map(s => requireField('workflow', s, 'name'))),
          isDefault: w.isDefault ?? null },
      })),
      ...statusRows.map(s => ({
        id: `status:${requireField('workflow', s, 'name')}`,
        fields: { kind: 'status', name: s.name,
          statusCategory: s.statusCategory?.key ?? null },
      })),
    ]);
  };

  const captureUser = async () => {
    const [userRows, groupRows] = await Promise.all([
      api.pagedArray('users',
        startAt => `/rest/api/3/users/search?startAt=${startAt}&maxResults=${PAGE_SIZE}`),
      api.pagedTotal('groups',
        startAt => `/rest/api/3/group/bulk?startAt=${startAt}&maxResults=${PAGE_SIZE}`,
        j => j.values),
    ]);
    return finishItems('user', [
      ...userRows.map(u => ({
        id: `user:${hashRef(requireField('user', u, 'accountId'))}`,
        fields: { kind: 'user', accountType: u.accountType ?? null,
          active: u.active ?? null,
          displayNameHash: hashOrNull(u.displayName),
          emailHash: hashOrNull(u.emailAddress) },
      })),
      ...groupRows.map(g => ({
        id: `group:${requireField('user', g, 'name')}`,
        fields: { kind: 'group', name: g.name },
      })),
    ]);
  };

  // Observable dependency subset. Recorded for the operator, never promoted
  // to a complete registry on its own (see header). A read failure here is
  // named in the provenance; it does not fabricate completeness either way.
  const observedDependencies = [];
  const observedFailures = [];
  try {
    const webhooks = await api.get('/rest/api/3/webhook');
    if (!Array.isArray(webhooks?.values))
      throw new CaptureError('webhooks shape unexpected');
    for (const w of webhooks.values)
      observedDependencies.push({
        id: `webhook:${requireField('dependency', w, 'name')}`,
        fields: { kind: 'webhook', name: w.name,
          events: sorted(Array.isArray(w.events) ? w.events : []),
          urlHash: hashOrNull(w.url), enabled: w.enabled ?? null },
      });
  } catch (e) { observedFailures.push(`webhooks: ${e.message}`); }
  try {
    const roles = await api.get('/rest/api/3/applicationrole');
    if (!Array.isArray(roles))
      throw new CaptureError('application roles shape unexpected');
    for (const r of roles)
      observedDependencies.push({
        id: `application-role:${requireField('dependency', r, 'key')}`,
        fields: { kind: 'application-role', key: r.key,
          name: r.name ?? null,
          groups: sorted(Array.isArray(r.groups) ? r.groups : []) },
      });
  } catch (e) { observedFailures.push(`application roles: ${e.message}`); }
  // Duplicate observable ids (two webhooks, one name) keep both rows visible
  // in provenance but can never join a present component.
  const observedIds = observedDependencies.map(i => i.id);
  const observedDuplicates = sorted([...new Set(observedIds
    .filter((id, i) => observedIds.indexOf(id) !== i))]);

  const loaders = { data: captureData, configuration: captureConfiguration,
    permission: capturePermission, workflow: captureWorkflow,
    user: captureUser };
  const components = {};
  const componentStatus = {};
  for (const name of DIFF_COMPONENTS) {
    if (name === 'dependency') {
      if (dependencies && !observedDuplicates.length) {
        const items = finishItems('dependency',
          [...observedDependencies, ...dependencies.items]);
        components.dependency = { present: true, items };
        componentStatus.dependency = { present: true, count: items.length,
          scope: COMPONENT_SCOPES.dependency,
          method: `operator-declared complete inventory (${dependencies.method}) ` +
            'plus API-observed webhooks/application roles; operator items ' +
            'are declared, not API-verified' };
      } else {
        components.dependency = { present: false, items: [] };
        componentStatus.dependency = { present: false, count: null,
          scope: COMPONENT_SCOPES.dependency,
          failure: dependencies
            ? `observed dependency ids duplicate (${observedDuplicates.join(', ')}); ` +
              'refusing to merge into a present registry'
            : 'no operator dependency inventory supplied; Marketplace apps, ' +
              'automation rules and IdP configuration cannot be listed ' +
              'through an Atlassian API token, so dependency recovery is ' +
              'UNVERIFIED (observable subset in capture.observedDependencies)' };
      }
      continue;
    }
    try {
      const items = await loaders[name]();
      components[name] = { present: true, items };
      componentStatus[name] = { present: true, count: items.length,
        scope: COMPONENT_SCOPES[name] };
    } catch (e) {
      // Partial items are discarded with the throw; only the named failure
      // survives, so the diff sees UNVERIFIED instead of a truncated list.
      components[name] = { present: false, items: [] };
      componentStatus[name] = { present: false, count: null,
        scope: COMPONENT_SCOPES[name], failure: e.message };
    }
  }

  const complete = DIFF_COMPONENTS.every(n => componentStatus[n].present);
  return {
    label: label || `${role} manifest (${api.base})`,
    origin: liveCapture ? 'atlassian-api-capture' : 'atlassian-api-capture (mock/unproven transport)',
    ...(targetKind ? { targetKind } : {}),
    components,
    capture: {
      schema: CAPTURE_SCHEMA, role, siteUrl: api.base, cloudId,
      capturedAt, liveCapture: liveCapture === true,
      operatorAccountHash: hashRef(myself.accountId),
      method: 'connector/capture-semantic-manifests.mjs: official Atlassian ' +
        'REST APIs, exhaustive pagination per component; a component that ' +
        'cannot be read completely is present:false with the failure named',
      complete, componentStatus, observedDependencies, observedFailures,
      notCaptured: NOT_CAPTURED,
      productionEvidence: false, restoreProven: false,
      note: 'Manifest capture proves what the APIs reported at capture ' +
        'time within each declared component scope. It is not a backup, ' +
        'not a restore, and not recovery proof.',
    },
  };
}

// Capture both sides and diff them. Refuses a self-diff before any fetch
// (same URL) and after identity capture (same cloudId behind two URLs).
export async function captureSemanticManifestPair({
  source, target, fetchFn = fetch, fetchFnForRole = null,
  capturedAt = new Date().toISOString(), liveCapture = false,
} = {}) {
  if (!source?.siteUrl || !target?.siteUrl)
    throw new CaptureError('source and target site URLs are required');
  if (normalizeSiteUrl(source.siteUrl) === normalizeSiteUrl(target.siteUrl))
    throw new CaptureError('source and target are the same site; a site ' +
      'diffed against itself proves nothing about a restore');
  const pick = role => (fetchFnForRole ? fetchFnForRole(role) : fetchFn);
  const sourceManifest = await captureSemanticManifest({
    ...source, role: 'source', fetchFn: pick('source'),
    capturedAt, liveCapture });
  const targetManifest = await captureSemanticManifest({
    ...target, role: 'target', fetchFn: pick('target'),
    capturedAt, liveCapture });
  if (sourceManifest.capture.cloudId === targetManifest.capture.cloudId)
    throw new CaptureError('source and target share one cloudId ' +
      `(${sourceManifest.capture.cloudId}); refusing a self-diff`);
  const diff = semanticRecoveryDiff(sourceManifest, targetManifest);
  return { sourceManifest, targetManifest, diff,
    report: {
      schema: CAPTURE_SCHEMA, capturedAt, liveCapture: liveCapture === true,
      source: { siteUrl: sourceManifest.capture.siteUrl,
        cloudId: sourceManifest.capture.cloudId,
        complete: sourceManifest.capture.complete,
        componentStatus: sourceManifest.capture.componentStatus },
      target: { siteUrl: targetManifest.capture.siteUrl,
        cloudId: targetManifest.capture.cloudId,
        complete: targetManifest.capture.complete,
        componentStatus: targetManifest.capture.componentStatus },
      diff: { score: diff.score, complete: diff.complete,
        verdict: diff.verdict,
        unverifiedComponents: diff.unverifiedComponents,
        missingComponents: diff.missingComponents,
        components: diff.components.map(c => ({ component: c.component,
          status: c.status, sourceCount: c.sourceCount,
          restoredCount: c.restoredCount })) },
      productionEvidence: false, restoreProven: false,
      note: 'Capture + diff only. An IDENTICAL diff is scoped to the ' +
        'captured registries; it does not by itself prove a clean ' +
        'Atlassian tenant restore.',
    } };
}

function argValue(args, name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

const readDependencyFile = (args, name, role) => {
  const path = argValue(args, name);
  if (!path) return null;
  let parsed;
  try { parsed = JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { throw new CaptureError(`${role} dependency file unreadable: ${e.message}`); }
  return validateOperatorDependencies(parsed, role) && parsed;
};

export async function runCaptureSemanticManifestsCli(argv, env = process.env) {
  const sourceSite = argValue(argv, 'source-site', env.BB_SOURCE_SITE || null);
  const targetSite = argValue(argv, 'target-site', env.BB_TARGET_SITE || null);
  if (!sourceSite || !targetSite)
    throw new CaptureError('--source-site and --target-site ' +
      '(https://<site>.atlassian.net) are required');
  const outDir = argValue(argv, 'out-dir', './semantic-capture');
  const result = await captureSemanticManifestPair({
    liveCapture: true,
    source: { siteUrl: sourceSite,
      email: env.BB_SOURCE_EMAIL || env.ATLASSIAN_EMAIL,
      token: env.BB_SOURCE_TOKEN || env.ATLASSIAN_API_TOKEN,
      label: argValue(argv, 'source-label'),
      operatorDependencies: readDependencyFile(argv, 'source-dependencies', 'source') },
    target: { siteUrl: targetSite,
      email: env.BB_TARGET_EMAIL || env.ATLASSIAN_EMAIL,
      token: env.BB_TARGET_TOKEN || env.ATLASSIAN_API_TOKEN,
      label: argValue(argv, 'target-label'),
      targetKind: argValue(argv, 'target-kind'),
      operatorDependencies: readDependencyFile(argv, 'target-dependencies', 'target') },
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'source-manifest.json'),
    JSON.stringify(result.sourceManifest, null, 2));
  writeFileSync(join(outDir, 'target-manifest.json'),
    JSON.stringify(result.targetManifest, null, 2));
  writeFileSync(join(outDir, 'diff.json'), JSON.stringify(result.diff, null, 2));
  writeFileSync(join(outDir, 'capture-report.json'),
    JSON.stringify(result.report, null, 2));
  console.log(JSON.stringify({ ...result.report, outDir,
    next: 'node connector/semantic-recovery-diff.mjs --source ' +
      `${join(outDir, 'source-manifest.json')} --restored ` +
      `${join(outDir, 'target-manifest.json')}` }, null, 2));
  return result.diff.complete ? 0 : 3;
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  runCaptureSemanticManifestsCli(process.argv.slice(2))
    .then(code => process.exit(code))
    .catch(e => {
      console.error(JSON.stringify({ ok: false, error: e.message }));
      process.exit(1);
    });
}
