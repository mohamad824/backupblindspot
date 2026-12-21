// Semantic manifest capture core, shared by two transports:
//   1. connector/capture-semantic-manifests.mjs — operator API token against
//      a source site and a target site from outside Atlassian.
//   2. Forge resolver (src/index.js `semanticCapture`) — api.asApp() inside
//      the installation on ONE site. Install the app on the source site and
//      on the target site and capture each side in its own installation;
//      a Forge app cannot read another tenant, and this module never
//      pretends otherwise. The two manifests are then diffed wherever both
//      are available (stored pair in one installation, manifest payloads,
//      or the connector CLI over exported manifest JSON).
//
// Fail-closed contract (both transports):
//   - Identity first: no cloudId, no manifest.
//   - Per component: exhaustive pagination or nothing. A component whose
//     registry cannot be read completely (HTTP error — including a scope
//     the app does not hold — unexpected shape, pagination cap, item cap,
//     duplicate semantic id, row missing its key) is emitted present:false
//     with the failure named, partial items discarded. The diff classifies
//     it UNVERIFIED with zero credit, never IDENTICAL.
//   - Dependency is present:false by construction unless the operator
//     supplies a complete dependency inventory: Marketplace apps, automation
//     rules and the IdP cannot be listed through these APIs, so the
//     observable subset (webhooks, application roles, recorded under
//     capture.observedDependencies) is never promoted to a complete
//     registry. Operator items are labelled operator-declared, not
//     API-verified.
//   - Semantic ids are stable across tenants where the API allows it
//     (project/issue/space keys, project key + issue type name for the
//     workflow status structure, scheme/status/priority names,
//     SHA-256 of account ids). Numeric ids a restore remaps (Confluence
//     page ids, attachment ids) stay numeric on purpose: the remap is a
//     finding, not noise to normalize away.
//   - Content is hashed, not copied: summaries, titles, names, display
//     names, emails and webhook URLs enter the manifest only as SHA-256
//     hashes. Credentials never enter any artifact (the Forge transport
//     has none; the connector token stays in env).
//
// What this does NOT prove: capturing manifests proves what the APIs
// reported at capture time, within each component's declared scope. It is
// not a backup, not a restore, and not recovery proof — that verdict
// belongs to the diff over a source captured BEFORE and a target captured
// AFTER a real restore, and even an IDENTICAL diff is scoped to what was
// captured (capture.notCaptured names the rest).
import { createHash } from 'node:crypto';
import { DIFF_COMPONENTS, semanticRecoveryDiff, manifestHash }
  from './core/semantic-recovery-diff.js';
import { canonical } from './core/engine.js';

export const CAPTURE_SCHEMA = 'backupblindspot.semantic-manifest-capture/v1';
export const hashRef = v => createHash('sha256').update(String(v)).digest('hex');
const hashOrNull = v => (v == null || v === '' ? null : hashRef(v));
const sorted = list => [...list].sort();

// Atlassian default product-access groups are named
// <product>-users-<sitename> (e.g. jira-users-freshmandate on the source,
// jira-users-freshmandate-restore-20261221 on the target). The sitename
// suffix is a tenant identifier, not a semantic difference: both name the
// default access group of their own site. Normalizing ONLY that suffix
// keeps a real difference visible (a missing or extra group still changes
// the registry, custom group names are untouched) while not scoring the
// same default group as missing+extra across tenants. Applied in exactly
// three places where the name is a group name: application-role groups
// (dependency), captured group names (user), and permission-scheme grant
// holders of type 'group' (permission). App-user account ids, space
// permission principal ids/hashes and every other identifier are NOT
// normalized. Live diff 21 Dec 2026: dependency 6 identical / 1 changed
// with identical operator inventory on both sites — the changed item was
// this group name; the same suffix also splits the user group registry
// and scheme holders across tenants.
export const normalizeDefaultAccessGroup = name =>
  String(name).replace(
    /^(jira|confluence|bitbucket|opsgenie|statuspage|compass|atlas|trello|loom)-users-.+$/,
    '$1-users-{site}');
// A genuine Atlassian default access group: the pattern above with a real
// sitename suffix. The literal normalized form ('jira-users-{site}') is
// NOT one — a group actually named that is a custom group borrowing the
// normalized name, and colliding with it stays fail-closed.
const isDefaultAccessGroup = name =>
  normalizeDefaultAccessGroup(name) !== String(name);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// Declared scope per component. present:true means "complete within this
// scope", and the scope travels inside the manifest so a reader can see
// exactly what an IDENTICAL classification does and does not cover.
export const COMPONENT_SCOPES = {
  data: 'Jira projects + issues (key, summary hash, status, priority, ' +
    'resolution, project, created, assignee/reporter account hashes, ' +
    'attachment metadata) and Confluence spaces + pages (id, title hash, ' +
    'space, status, version number); comments, worklogs, page bodies and ' +
    'attachment binaries are not captured; a remapped page id pairs only ' +
    'on a spaceKey+titleHash key unique on both sides and then scores ' +
    'CHANGED (identity-remapped, half credit), never IDENTICAL; ' +
    'ambiguous pages stay missing+extra',
  configuration: 'Jira priorities, resolutions, issue types and field ' +
    'definitions (name, custom flag, schema type); screens, field ' +
    'configurations, notification schemes and global settings are not captured',
  permission: 'Jira permission schemes with normalized grants and ' +
    'project association, plus Confluence space permissions; issue-level ' +
    'security schemes are not captured; scheme grant holders of type ' +
    'group normalize only the sitename suffix of Atlassian default ' +
    '<product>-users-<sitename> access groups (tenant identifier, not a ' +
    'semantic difference); custom group names and all principal ' +
    'ids/hashes are captured verbatim',
  workflow: 'Jira project workflow status structure per issue type ' +
    '(project key, issue type name, sorted status names, status ' +
    'categories where reported) via GET /rest/api/3/project/{key}/statuses; ' +
    'the global workflow registry, workflow schemes/assignments, ' +
    'transitions, validators, conditions and post-functions are not captured',
  user: 'Jira users (account-id hash, account type, active flag, display-' +
    'name/email hashes) and group names; group membership and product ' +
    'access grants are not captured; group names normalize only the ' +
    'sitename suffix of Atlassian default <product>-users-<sitename> ' +
    'access groups (tenant identifier, not a semantic difference); ' +
    'two genuine default groups differing only by tenant suffix ' +
    'dedupe to one item, any other normalization collision fails ' +
    'closed; custom group names and app-user account-id hashes are ' +
    'captured verbatim, never normalized',
  dependency: 'complete only with an operator-supplied dependency ' +
    'inventory; Marketplace apps, automation rules and IdP configuration ' +
    'cannot be listed through these APIs; API-observed application-role ' +
    'groups normalize only the sitename suffix of Atlassian default ' +
    '<product>-users-<sitename> access groups (tenant identifier, not a ' +
    'semantic difference); custom group names are captured verbatim',
};

export const NOT_CAPTURED = [
  'issue comments and worklogs',
  'Confluence page bodies and attachment binaries',
  'screens, field configurations, notification schemes, global settings',
  'issue-level security schemes',
  'global Jira workflow registry and workflow scheme assignments',
  'workflow transitions, validators, conditions and post-functions',
  'group membership and product access grants',
  'Marketplace app data, automation rules and IdP configuration ' +
    '(dependency component stays UNVERIFIED without an operator inventory)',
];

export class CaptureError extends Error {}

// Transport reader over injected getJira/getConfluence(path) -> parsed JSON
// (throwing on any failure). Every list reader is exhaustive or throws; the
// component wrapper turns a throw into present:false for that component.
function transportReader({ getJira, getConfluence, pageCap, pageSize }) {
  const get = path => (path.startsWith('/wiki/') ? getConfluence(path)
    : getJira(path));

  // startAt/total pagination (Jira project search, group bulk). The
  // reported total must be reached exactly.
  const pagedTotal = async (label, pathFor, rowsOf) => {
    const rows = []; let total = null;
    for (let startAt = 0, page = 0; page < pageCap; page += 1) {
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
      if (page === pageCap - 1)
        throw new CaptureError(`incomplete capture: ${label} pagination cap reached`);
    }
    if (rows.length !== total)
      throw new CaptureError(`incomplete capture: ${label} ${rows.length} rows vs total ${total}`);
    return rows;
  };

  // Cursor pagination (Confluence v2 spaces/pages/space permissions).
  const pagedCursor = async (label, pathFor, rowsOf) => {
    const rows = []; let cursor = null;
    for (let page = 0; page < pageCap; page += 1) {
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
      if (page === pageCap - 1)
        throw new CaptureError(`incomplete capture: ${label} pagination cap reached`);
    }
    return rows;
  };

  // Short-page pagination for bare-array endpoints (users search). An exact
  // multiple of the page size costs one extra empty page; that is the only
  // way this endpoint signals the end, and guessing earlier would truncate.
  const pagedArray = async (label, pathFor) => {
    const rows = [];
    for (let startAt = 0, page = 0; page < pageCap; page += 1) {
      const json = await get(pathFor(startAt));
      if (!Array.isArray(json))
        throw new CaptureError(`incomplete capture: ${label} page shape unexpected`);
      rows.push(...json);
      if (json.length < pageSize) break;
      startAt += json.length;
      if (page === pageCap - 1)
        throw new CaptureError(`incomplete capture: ${label} pagination cap reached`);
    }
    return rows;
  };

  return { get, pagedTotal, pagedCursor, pagedArray };
}

// Items must be keyable, unique and within the item cap: a duplicate
// semantic id means the registry cannot be diffed item-by-item, and an
// over-cap registry cannot be returned/stored whole — both fail closed
// here instead of emitting a manifest the diff would mark UNVERIFIED or a
// truncated list dressed as complete.
function finishItems(component, items, itemCap) {
  if (items.length > itemCap)
    throw new CaptureError(`${component}: ${items.length} items exceeds ` +
      `capture item cap ${itemCap}; refusing truncated registry`);
  const byId = new Map();
  for (const item of items) {
    if (!item?.id || typeof item.id !== 'string')
      throw new CaptureError(`${component}: item without a semantic id`);
    const prev = byId.get(item.id);
    if (prev) {
      // Identical duplicates (pagination overlap, duplicate field/status
      // rows) merge; conflicting duplicates fail closed.
      if (JSON.stringify(prev.fields) !== JSON.stringify(item.fields))
        throw new CaptureError(`${component}: duplicate semantic id ${item.id}`);
      continue;
    }
    byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
export function validateOperatorDependencies(input, role, itemCap = 10000) {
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
    items: finishItems('dependency', items, itemCap) };
}

// Capture one site's semantic manifest over an injected transport.
// identity.cloudId is mandatory (identity gate); operatorAccountHash is
// recorded when the transport proved an operator (connector /myself, Forge
// invoking principal) and is a hash either way.
export async function captureManifestWithTransport({
  getJira, getConfluence, getJiraUser = null, cloudId, operatorAccountHash = null,
  role = 'site', label = null, targetKind = null,
  capturedAt = new Date().toISOString(), liveCapture = false,
  operatorDependencies = null, siteUrl = null, origin = null,
  method = null, pageCap = 200, pageSize = 100, itemCap = 10000,
} = {}) {
  if (!cloudId || typeof cloudId !== 'string')
    throw new CaptureError(`${role} cloudId unavailable; refusing manifest ` +
      'without site identity');
  const dependencies = validateOperatorDependencies(
    operatorDependencies, role, itemCap);
  const api = transportReader({ getJira, getConfluence, pageCap, pageSize });
  const finish = (component, items) => finishItems(component, items, itemCap);

  // Shared core lists, fetched once; a failure is cached and re-thrown to
  // every component that depends on the list, so each affected component
  // is absent with the same named cause.
  const cache = new Map();
  const once = (name, load) => {
    if (!cache.has(name)) cache.set(name, load());
    return cache.get(name);
  };
  const projects = () => once('projects', () => api.pagedTotal('projects',
    startAt => `/rest/api/3/project/search?startAt=${startAt}&maxResults=${pageSize}`,
    j => j.values));
  const spaces = () => once('spaces', async () => {
    try {
      return await api.pagedCursor('spaces',
        cursor => cursor
          ? `/wiki/api/v2/spaces?limit=${pageSize}&cursor=${encodeURIComponent(cursor)}`
          : `/wiki/api/v2/spaces?limit=${pageSize}`,
        j => j.results);
    } catch (e) {
      if (!/HTTP 401|HTTP 403/.test(e.message)) throw e;
      // Confluence v2 401/403 asApp on some sites: v1 fallback, mapped.
      const rows = []; let start = 0;
      for (let page = 0; page < pageCap; page++) {
        const j = await api.get(`/wiki/rest/api/space?start=${start}&limit=${pageSize}`);
        if (!Array.isArray(j?.results)) throw new CaptureError('incomplete capture: spaces v1 shape unexpected');
        rows.push(...j.results.map(r => ({ id: r.id, key: r.key, name: r.name, type: r.type, status: r.status })));
        if (j.results.length < pageSize) break;
        start += j.results.length;
      }
      return rows;
    }
  });

  const captureData = async () => {
    const [projectRows, spaceRows] = await Promise.all([projects(), spaces()]);
    const spaceKeyById = new Map(spaceRows.map(s =>
      [String(requireField('data', s, 'id')), requireField('data', s, 'key')]));
    // /rest/api/3/search removed (410): bounded per-project search/jql
    // with nextPageToken pagination, explicit fields.
    const issueRows = [];
    for (const proj of projectRows) {
      const pk = requireField('data', proj, 'key');
      let token = null;
      for (let page = 0; page < pageCap; page++) {
        const jql = encodeURIComponent(`project = "${pk}" ORDER BY created ASC`);
        const j = await api.get('/rest/api/3/search/jql?jql=' + jql +
          `&maxResults=${Math.min(pageSize,100)}&fields=summary,status,priority,resolution,project,created,assignee,reporter,attachment` +
          (token ? `&nextPageToken=${encodeURIComponent(token)}` : ''));
        if (!Array.isArray(j?.issues)) throw new CaptureError('incomplete capture: issues shape unexpected');
        issueRows.push(...j.issues);
        if (j.isLast || !j.nextPageToken) break;
        if (j.nextPageToken === token) throw new CaptureError('incomplete capture: issues token repeated');
        token = j.nextPageToken;
        if (page === pageCap - 1) throw new CaptureError('incomplete capture: issues pagination cap reached');
      }
    }
    let pageRows;
    try {
      pageRows = await api.pagedCursor('pages',
        cursor => cursor
          ? `/wiki/api/v2/pages?limit=${pageSize}&cursor=${encodeURIComponent(cursor)}`
          : `/wiki/api/v2/pages?limit=${pageSize}`,
        j => j.results);
    } catch (e) {
      if (!/HTTP 401|HTTP 403/.test(e.message)) throw e;
      pageRows = []; let start = 0;
      const spaceIdByKey = new Map(spaceRows.map(s2 => [s2.key, s2.id]));
      for (let page = 0; page < pageCap; page++) {
        const j = await api.get(`/wiki/rest/api/content?type=page&start=${start}&limit=${pageSize}&expand=version,space`);
        if (!Array.isArray(j?.results)) throw new CaptureError('incomplete capture: pages v1 shape unexpected');
        pageRows.push(...j.results.map(r => ({ id: r.id, title: r.title,
          spaceId: spaceIdByKey.get(r.space?.key), status: r.status,
          version: { number: r.version?.number } })));
        if (j.results.length < pageSize) break;
        start += j.results.length;
      }
    }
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
    return finish('data', items);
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
    return finish('configuration', [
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
          (f.custom ? ':custom' : ':system') + `:${f.schema?.custom || f.schema?.type || ''}`,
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
          : type === 'group' && holder.parameter != null
            ? normalizeDefaultAccessGroup(holder.parameter)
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
          // Dedupe after normalization: both tenant-suffix spellings of
          // the same default group granting the same permission are one
          // semantic grant, not two.
          grants: sorted([...new Set(detail.permissions.map(normalizeGrant))]),
          projectKeys: sorted(projectKeysByScheme.get(s.name) || []) },
      });
    }
    const spaceItems = [];
    for (const s of spaceRows) {
      const spaceId = requireField('permission', s, 'id');
      const spaceKey = requireField('permission', s, 'key');
      const rows = await api.pagedCursor(`space ${spaceKey} permissions`,
        cursor => `/wiki/api/v2/spaces/${encodeURIComponent(spaceId)}/permissions` +
          `?limit=${pageSize}` +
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
    return finish('permission', [...schemeItems, ...spaceItems]);
  };

  const captureWorkflow = async () => {
    // Project workflow status structure, NOT the admin-only global
    // workflow registry: GET /rest/api/3/workflow/search requires
    // Administer Jira and answered Authentication Required asApp and
    // asUser live, while per-project statuses are readable with the
    // scopes already held (read:jira-work, read:workflow:jira,
    // read:status:jira, manage:jira-configuration). Item identity is
    // project key + issue type name; numeric workflow/status/issue-type
    // ids a restore remaps never enter an item id or field.
    const categoryOf = (status, where) => {
      const cat = status.statusCategory?.key ?? null;
      if (status.statusCategory != null && typeof cat !== 'string')
        throw new CaptureError(
          `incomplete capture: workflow ${where} status category shape unexpected`);
      return cat;
    };
    const readWith = async (reader, projectRows) => {
      const items = [];
      const derived = new Map(); // status name -> category key | null
      const noteStatus = (name, category, where) => {
        const prev = derived.get(name);
        if (prev != null && category != null && prev !== category)
          throw new CaptureError(`workflow: status ${name} reports ` +
            `conflicting categories (${prev} vs ${category}, ${where})`);
        derived.set(name, prev ?? category ?? null);
      };
      for (const proj of projectRows) {
        const key = requireField('workflow', proj, 'key');
        const rows = await reader.get(
          `/rest/api/3/project/${encodeURIComponent(key)}/statuses`);
        if (!Array.isArray(rows))
          throw new CaptureError(
            `incomplete capture: project ${key} statuses shape unexpected`);
        for (const row of rows) {
          const issueType = requireField('workflow', row, 'name');
          if (typeof issueType !== 'string' || !Array.isArray(row.statuses))
            throw new CaptureError(`incomplete capture: project ${key} ` +
              `issue type ${issueType} statuses shape unexpected`);
          const byName = new Map();
          for (const status of row.statuses) {
            const name = requireField('workflow', status, 'name');
            if (typeof name !== 'string')
              throw new CaptureError(`incomplete capture: project ${key} ` +
                'status shape unexpected');
            const category = categoryOf(status, `project ${key}`);
            const prev = byName.get(name);
            if (prev != null && category != null && prev !== category)
              throw new CaptureError(`workflow: status ${name} reports ` +
                `conflicting categories (${prev} vs ${category}, ` +
                `project ${key} ${issueType})`);
            byName.set(name, prev ?? category ?? null);
            noteStatus(name, category, `project ${key}`);
          }
          items.push({
            id: `project-workflow:${key}:${issueType}`,
            fields: { kind: 'project-workflow-statuses', projectKey: key,
              issueType, statusNames: sorted(byName.keys()),
              statusCategories: sorted([...byName]
                .filter(([, c]) => c != null)
                .map(([n, c]) => `${n}:${c}`)) },
          });
        }
      }
      // Status registry when readable. When it is not (the live
      // Authentication Required case), the status set is derived from
      // the project statuses just read and the scope says exactly that:
      // statuses no project issue type uses are then not captured, and
      // no complete-registry claim is made either way. A registry that
      // answers with an unexpected shape still fails closed below.
      let registry = null; let registryFailure = null;
      try { registry = await reader.get('/rest/api/3/status'); }
      catch (e) { registryFailure = e.message; }
      let statusItems; let scopeNote;
      if (registryFailure != null) {
        statusItems = [...derived].map(([name, statusCategory]) => ({
          id: `status:${name}`,
          fields: { kind: 'status', name, statusCategory } }));
        scopeNote = `; GET /rest/api/3/status could not be read ` +
          `(${registryFailure}), so status items are derived from ` +
          'project statuses only and statuses unused by any project ' +
          'issue type are not captured';
      } else {
        if (!Array.isArray(registry))
          throw new CaptureError(
            'incomplete capture: statuses shape unexpected');
        const registered = new Map();
        for (const status of registry) {
          const name = requireField('workflow', status, 'name');
          if (typeof name !== 'string')
            throw new CaptureError(
              'incomplete capture: statuses shape unexpected');
          const category = categoryOf(status, 'status registry');
          const prev = registered.get(name);
          if (prev != null && category != null && prev !== category)
            throw new CaptureError(`workflow: status ${name} reports ` +
              `conflicting categories (${prev} vs ${category}, ` +
              'status registry)');
          const inProjects = derived.get(name);
          if (inProjects != null && category != null &&
              inProjects !== category)
            throw new CaptureError(`workflow: status ${name} reports ` +
              `conflicting categories (${inProjects} in project ` +
              `statuses vs ${category} in status registry)`);
          registered.set(name, prev ?? category ?? null);
        }
        statusItems = [...registered].map(([name, statusCategory]) => ({
          id: `status:${name}`,
          fields: { kind: 'status', name, statusCategory } }));
        scopeNote = '; status items from GET /rest/api/3/status as ' +
          'reported (name, status category)';
      }
      return { items: finish('workflow', [...items, ...statusItems]),
        scope: COMPONENT_SCOPES.workflow + scopeNote };
    };
    try {
      return await readWith(api, await projects());
    } catch (e) {
      if (!getJiraUser || !/HTTP 401|HTTP 403/.test(e.message)) throw e;
      // asApp cannot browse some project on some tenants; the invoking
      // user's view is the fallback, re-enumerated exhaustively so the
      // project set and its statuses come from one principal.
      const u = transportReader({ getJira: getJiraUser, getConfluence,
        pageCap, pageSize });
      const userProjects = await u.pagedTotal('projects',
        startAt => `/rest/api/3/project/search?startAt=${startAt}&maxResults=${pageSize}`,
        j => j.values);
      return readWith(u, userProjects);
    }
  };

  const captureUser = async () => {
    const [userRows, groupRows] = await Promise.all([
      api.pagedArray('users',
        startAt => `/rest/api/3/users/search?startAt=${startAt}&maxResults=${pageSize}`),
      api.pagedTotal('groups',
        startAt => `/rest/api/3/group/bulk?startAt=${startAt}&maxResults=${pageSize}`,
        j => j.values),
    ]);
    // Default-group sitename normalization (see normalizeDefaultAccessGroup).
    // A restored tenant can legitimately hold BOTH its own default group
    // (jira-users-<target-site>) and the source tenant's default group
    // carried over by the restore (jira-users-<source-site>): live target
    // 21 Dec 2026 held exactly that pair, and refusing the merged registry
    // made the whole user component UNVERIFIED. Both names denote the
    // same semantic default access group and the captured fields are only
    // {kind, name}, so two genuine default groups collapsing to one
    // normalized name dedupe into one registry item. Any other collision
    // — a custom group, or a group literally named the normalized form —
    // still fails the component closed instead of hiding an extra group.
    const rawByNormalized = new Map();
    const groupItems = [];
    for (const g of groupRows) {
      const raw = requireField('user', g, 'name');
      const name = normalizeDefaultAccessGroup(raw);
      const prev = rawByNormalized.get(name);
      if (prev != null && prev !== raw) {
        if (isDefaultAccessGroup(prev) && isDefaultAccessGroup(raw))
          continue; // same default group, two tenant suffixes: dedupe
        throw new CaptureError(`user: groups ${prev} and ${raw} collide ` +
          `after default-group normalization (${name}); refusing merged registry`);
      }
      if (prev == null) {
        rawByNormalized.set(name, raw);
        groupItems.push({ id: `group:${name}`,
          fields: { kind: 'group', name } });
      }
    }
    return finish('user', [
      ...userRows.map(u => ({
        id: `user:${hashRef(requireField('user', u, 'accountId'))}`,
        fields: { kind: 'user', accountType: u.accountType ?? null,
          active: u.active ?? null,
          displayNameHash: hashOrNull(u.displayName),
          emailHash: hashOrNull(u.emailAddress) },
      })),
      ...groupItems,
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
          groups: sorted([...new Set((Array.isArray(r.groups) ? r.groups : [])
            .map(normalizeDefaultAccessGroup))]) },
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
        const items = finish('dependency',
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
              'through these APIs, so dependency recovery is ' +
              'UNVERIFIED (observable subset in capture.observedDependencies)' };
      }
      continue;
    }
    try {
      // A loader may return { items, scope } when the honest scope depends
      // on what was actually readable (workflow status registry vs
      // derived status set); plain item arrays use the declared scope.
      const result = await loaders[name]();
      const items = Array.isArray(result) ? result : result.items;
      components[name] = { present: true, items };
      componentStatus[name] = { present: true, count: items.length,
        scope: (Array.isArray(result) ? null : result.scope) ||
          COMPONENT_SCOPES[name] };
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
    label: label || `${role} manifest (${siteUrl || 'this installation'})`,
    origin: origin || (liveCapture ? 'atlassian-api-capture'
      : 'atlassian-api-capture (mock/unproven transport)'),
    ...(targetKind ? { targetKind } : {}),
    components,
    capture: {
      schema: CAPTURE_SCHEMA, role, siteUrl: siteUrl || null, cloudId,
      capturedAt, liveCapture: liveCapture === true,
      operatorAccountHash: operatorAccountHash || null,
      method: method || 'official Atlassian REST APIs, exhaustive ' +
        'pagination per component; a component that cannot be read ' +
        'completely is present:false with the failure named',
      complete, componentStatus, observedDependencies, observedFailures,
      notCaptured: NOT_CAPTURED,
      productionEvidence: false, restoreProven: false,
      note: 'Manifest capture proves what the APIs reported at capture ' +
        'time within each declared component scope. It is not a backup, ' +
        'not a restore, and not recovery proof.',
    },
  };
}


// Page pairing key: hash of spaceKey + titleHash (title already hashed at
// capture). A restore remaps Confluence page ids, so the same page returns
// under a new numeric id; space+title is the only captured identity that
// can pair it. The key never makes a remapped page IDENTICAL — a pair is
// scored CHANGED (identity-remapped, half credit) by the diff.
export const pagePairKeyOf = item => {
  if (typeof item?.pagePairKey === 'string' && item.pagePairKey)
    return item.pagePairKey;
  const f = item?.fields;
  if (f?.kind === 'page' && f.spaceKey && f.titleHash)
    return hashRef(`${f.spaceKey}\0${f.titleHash}`).slice(0, 16);
  return null;
};

// Derive the page identity map for one diff, fail-closed: a source page
// pairs with a restored page only when their spaceKey+titleHash key is
// unique on BOTH sides, the ids actually differ, and neither id exists on
// the other side (an id present on both sides is a direct match or a
// collision, never a remap pair). Duplicate titles in one space, a
// missing title/space, or any ambiguity leaves the pages unpaired:
// missing + extra in the diff, zero pairing credit guessed.
export function derivePageIdentityMap(sourceManifest, targetManifest) {
  const pagesOf = manifest => {
    const c = manifest?.components?.data;
    if (!c || c.present === false || !Array.isArray(c.items)) return null;
    return c.items;
  };
  const srcItems = pagesOf(sourceManifest);
  const dstItems = pagesOf(targetManifest);
  if (!srcItems || !dstItems) return {};
  const srcIds = new Set(srcItems.map(i => i.id));
  const dstIds = new Set(dstItems.map(i => i.id));
  const byKey = items => {
    const map = new Map();
    for (const item of items) {
      if (!String(item?.id || '').startsWith('page:')) continue;
      const key = pagePairKeyOf(item);
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item.id);
    }
    return map;
  };
  const srcByKey = byKey(srcItems); const dstByKey = byKey(dstItems);
  const identityMap = {};
  for (const [key, sids] of srcByKey) {
    const rids = dstByKey.get(key);
    if (sids.length !== 1 || !rids || rids.length !== 1) continue;
    const [sid] = sids; const [rid] = rids;
    if (sid === rid || dstIds.has(sid) || srcIds.has(rid)) continue;
    identityMap[sid] = rid;
  }
  return identityMap;
}

// Compact cross-tenant transfer: item id + truncated field hash only,
// plus a truncated page pairing key (spaceKey+titleHash hash) as an
// optional third tuple element on page items so the live compact diff can
// pair remapped page ids exactly like the full-manifest diff. Older
// readers ignore the third element; older compact payloads without it
// simply derive no page pairs (missing+extra, fail-closed).
// Full manifest stays chunked in KVS; compact code is ~10x smaller so a
// browser agent can carry it between installations without clipboard.
export function compactManifest(manifest){
  const components={};
  for(const name of DIFF_COMPONENTS){
    const c=manifest.components?.[name];
    components[name]=c?.present?{p:1,i:c.items.map(it=>{const{id,...rest}=it;const tuple=[id,hashRef(canonical(rest)).slice(0,16)];const pk=name==='data'?pagePairKeyOf(it):null;if(pk)tuple.push(pk);return tuple;})}:{p:0,i:[]};
  }
  return {v:2,label:manifest.label,origin:manifest.origin,targetKind:manifest.targetKind||null,
    capture:{cloudId:manifest.capture?.cloudId,role:manifest.capture?.role,capturedAt:manifest.capture?.capturedAt,liveCapture:manifest.capture?.liveCapture,complete:manifest.capture?.complete,componentStatus:manifest.capture?.componentStatus},
    components};
}
export function expandCompactManifest(compact){
  if(!compact||compact.v!==2) throw new CaptureError('compact manifest v2 required');
  const components={};
  for(const name of DIFF_COMPONENTS){const c=compact.components?.[name];
    components[name]={present:c?.p===1,items:(c?.i||[]).map(([id,h,pk])=>({id,fieldHash:h,...(pk?{pagePairKey:pk}:{})}))};}
  return {label:compact.label,origin:compact.origin,targetKind:compact.targetKind,components,capture:compact.capture};
}
export const chunkString=(str,size=80000)=>{const out=[];for(let i=0;i<str.length;i+=size)out.push(str.slice(i,i+size));return out.length?out:[''];};

// Compact per-manifest summary for UI/resolver responses (no item bodies).
export function summarizeManifest(manifest) {
  const status = manifest?.capture?.componentStatus || {};
  return {
    role: manifest?.capture?.role || null,
    cloudId: manifest?.capture?.cloudId || null,
    capturedAt: manifest?.capture?.capturedAt || null,
    liveCapture: manifest?.capture?.liveCapture === true,
    complete: manifest?.capture?.complete === true,
    manifestHash: manifestHash(manifest),
    components: DIFF_COMPONENTS.map(name => ({
      component: name,
      present: status[name]?.present === true,
      count: status[name]?.count ?? null,
      failure: status[name]?.failure || null,
    })),
    observedDependencies: (manifest?.capture?.observedDependencies || []).length,
    observedFailures: manifest?.capture?.observedFailures || [],
  };
}

// Validate an untrusted manifest arriving as a resolver payload (captured
// in another installation and carried over). Shape and size only — the
// diff itself fail-closes on unkeyed/duplicate items and absent registries.
export function validateManifestInput(input, role, { itemCap = 10000 } = {}) {
  if (!isObj(input) || !isObj(input.components))
    throw new CaptureError(`${role} manifest must be an object with a components object`);
  let total = 0;
  for (const name of DIFF_COMPONENTS) {
    const c = input.components[name];
    if (c == null) continue;
    if (!isObj(c) || typeof c.present !== 'boolean' ||
        (c.present && !Array.isArray(c.items)))
      throw new CaptureError(`${role} manifest component ${name} malformed`);
    if (Array.isArray(c.items)) {
      total += c.items.length;
      if (total > itemCap * DIFF_COMPONENTS.length)
        throw new CaptureError(`${role} manifest exceeds item cap`);
      for (const item of c.items)
        if (!isObj(item) || typeof item.id !== 'string' || !item.id)
          throw new CaptureError(`${role} manifest component ${name} has an unkeyed item`);
    }
  }
  return input;
}

// Diff two captured manifests with the self-diff guards. Identical
// manifests, and the same capture (same cloudId + same capturedAt), are
// refused: a capture diffed against itself is trivially IDENTICAL and
// proves nothing. Same tenant at two different times is a legitimate
// before/after diff (restore into the same site) and is labelled
// sameTenant — it is not cross-tenant restore proof. The connector pair
// path additionally refuses any same-cloudId pair (its documented
// source-site vs target-site contract) via refuseSameTenant.
export function diffSemanticManifests(sourceManifest, targetManifest,
    { refuseSameTenant = false, fullItemLists = false } = {}) {
  validateManifestInput(sourceManifest, 'source');
  validateManifestInput(targetManifest, 'target');
  const sCloud = sourceManifest.capture?.cloudId || null;
  const tCloud = targetManifest.capture?.cloudId || null;
  const sAt = sourceManifest.capture?.capturedAt || null;
  const tAt = targetManifest.capture?.capturedAt || null;
  if (manifestHash(sourceManifest) === manifestHash(targetManifest))
    throw new CaptureError('source and target manifests are identical; ' +
      'a capture diffed against itself proves nothing about a restore');
  const sameTenant = !!sCloud && sCloud === tCloud;
  if (sameTenant && refuseSameTenant)
    throw new CaptureError('source and target share one cloudId ' +
      `(${sCloud}); refusing a self-diff`);
  if (sameTenant && sAt && sAt === tAt)
    throw new CaptureError('source and target are the same capture ' +
      '(same cloudId, same capturedAt); refusing a self-diff');
  const pageIdentityMap = derivePageIdentityMap(
    sourceManifest, targetManifest);
  const diff = semanticRecoveryDiff(sourceManifest, targetManifest,
    { identityMap: { data: pageIdentityMap }, fullItemLists });
  return { diff, sameTenant, pageIdentityMap,
    source: summarizeManifest(sourceManifest),
    target: summarizeManifest(targetManifest) };
}
