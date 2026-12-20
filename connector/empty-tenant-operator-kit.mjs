// Empty-tenant operator kit: the pre-state gate for a REAL clean/empty
// Atlassian tenant restore drill.
//
// What this proves, exactly: given an operator-captured inventory snapshot
// of a target Atlassian site, whether that snapshot is complete and fresh
// enough to attest the target was empty (0 Jira projects, 0 Confluence
// spaces, only the declared operator user account(s)) at capture time, and
// it binds that judgement into a signed, hash-chained empty-pre-state
// attestation plus a structured owner checklist/runbook (JSON + Markdown).
//
// What this does NOT prove: that any restore happened, or that a pure
// clean/empty Atlassian tenant restore works. Creating a brand-new site,
// holding org-admin Backup and Restore entitlement, and executing the
// restore are owner-only steps in a live browser; this kit cannot do them
// and never claims them. Every artifact it emits carries
// productionEvidence=false, restoreProven=false, and the notProven list
// below. A non-empty target is REJECTED, an incomplete/stale snapshot is
// UNVERIFIED, and no attestation is signed for either (fail closed).
//
// Usage:
//   node connector/empty-tenant-operator-kit.mjs template > target-snapshot.json
//   BB_PRIVATE_KEY="$(cat connector-key.pem)" \
//   node connector/empty-tenant-operator-kit.mjs assess \
//     --snapshot target-snapshot.json --operator "<name>" \
//     --organization "<org>" --out-dir ./empty-tenant-kit
//   node connector/empty-tenant-operator-kit.mjs verify \
//     --attestation ./empty-tenant-kit/empty-pre-state-attestation.json \
//     --public-key ./empty-tenant-kit/connector-public-key.txt \
//     --snapshot target-snapshot.json
//   node connector/empty-tenant-operator-kit.mjs checklist --out-dir ./kit
// Exit codes (assess): 0 READY, 2 REJECTED, 3 UNVERIFIED, 1 usage/error.
// Without BB_PRIVATE_KEY an ephemeral Ed25519 key signs the attestation,
// the public key is written beside it, and the private key is discarded
// (labelled keyOrigin=ephemeral-discarded; an enrolled connector key is
// preferred for a real drill).
import { createHash, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { canonical, sha256 } from '../src/core/engine.js';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';

export const SNAPSHOT_SCHEMA = 'backupblindspot.empty-tenant-target-snapshot/v1';
export const ASSESSMENT_SCHEMA = 'backupblindspot.empty-tenant-readiness-assessment/v1';
export const ATTESTATION_SCHEMA = 'backupblindspot.empty-pre-state-attestation/v1';
export const CHECKLIST_SCHEMA = 'backupblindspot.empty-tenant-operator-checklist/v1';
export const RESTORE_METHODS = ['atlassian-backup-restore', 'vendor-restore', 'data-transfer-copy'];
export const NOT_PROVEN = [
  'pure clean/empty Atlassian tenant restore',
  'Atlassian Backup and Restore execution',
  'Confluence vendor restore',
  'full-tenant vendor recovery',
  'other-organization validation',
];
export const DEFAULT_MAX_SNAPSHOT_AGE_HOURS = 24;
export const BACKUP_MAX_AGE_DAYS = 30;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = v => Number.isSafeInteger(v) && v >= 0;
const nonEmptyStr = v => typeof v === 'string' && v.trim().length > 0;
const parseTime = v => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64_RE = /^[0-9a-f]{64}$/;

export const snapshotHash = snapshot => sha256(canonical(snapshot ?? null));

// A fill-in skeleton that is incomplete by construction: assessing it must
// yield UNVERIFIED, never READY, so an untouched template cannot pass.
export function snapshotTemplate() {
  return {
    schema: SNAPSHOT_SCHEMA,
    siteUrl: 'https://REPLACE-WITH-NEW-SITE.atlassian.net',
    cloudId: null,
    organization: null,
    organizationId: null,
    dataResidencyRegion: null,
    capturedAt: null,
    capturedBy: null,
    captureMethod: null,
    products: { jira: null, confluence: null },
    counts: { projects: null, spaces: null, users: null,
      issues: null, pages: null, attachments: null },
    lists: { projectKeys: null, spaceKeys: null, userRefsHashed: null },
    completeness: {
      projects: { complete: null, method: null, totalReported: null },
      spaces: { complete: null, method: null, totalReported: null },
      users: { complete: null, method: null, totalReported: null },
    },
    allowedOperatorUsers: 1,
    targetHistory: { brandNewSite: null, previouslyContainedData: null },
    source: { siteUrl: null, cloudId: null, organization: null, dataResidencyRegion: null },
    restorePlan: { method: null, plannedStartAt: null, backupCreatedAt: null },
  };
}

// Assess readiness from a target inventory snapshot. Pure and fail-closed:
// proven non-empty / proven blocker -> REJECTED; anything missing, stale,
// inconsistent or unproven -> UNVERIFIED; READY only when every check
// passes. READY attests the empty pre-state only — never the restore.
export function assessEmptyTenantReadiness(snapshot, { now = new Date().toISOString(),
  maxSnapshotAgeHours = DEFAULT_MAX_SNAPSHOT_AGE_HOURS } = {}) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, status, detail });
  const pass = (id, detail) => add(id, 'pass', detail);
  const reject = (id, detail) => add(id, 'reject', detail);
  const unverified = (id, detail) => add(id, 'unverified', detail);
  const s = isObj(snapshot) ? snapshot : null;
  if (!s) unverified('snapshot-object', 'snapshot is not a JSON object; nothing can be attested');
  const snap = s || {};
  const nowMs = parseTime(now) ?? Date.now();

  if (snap.schema === SNAPSHOT_SCHEMA) pass('snapshot-schema', `schema ${SNAPSHOT_SCHEMA}`);
  else unverified('snapshot-schema', `schema must be ${SNAPSHOT_SCHEMA}`);

  // Target identity: a real Atlassian Cloud site, named exactly.
  let siteHost = null;
  try {
    const u = new URL(snap.siteUrl);
    if (u.protocol === 'https:' && /^[a-z0-9][a-z0-9-]*\.atlassian\.net$/i.test(u.hostname)
        && (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash)
      siteHost = u.hostname.toLowerCase();
  } catch { /* handled below */ }
  if (siteHost && !/replace/i.test(siteHost)) pass('target-site-url', `https://${siteHost}`);
  else unverified('target-site-url', 'siteUrl must be the exact https://<site>.atlassian.net URL of the new target site');
  if (nonEmptyStr(snap.cloudId) && UUID_RE.test(snap.cloudId.trim()))
    pass('target-cloud-id', 'cloudId recorded (UUID)');
  else unverified('target-cloud-id', 'cloudId missing or not a UUID; record the target cloudId exactly');
  if (nonEmptyStr(snap.organization)) pass('target-organization', 'organization recorded');
  else unverified('target-organization', 'organization missing');
  if (nonEmptyStr(snap.dataResidencyRegion)) pass('target-region', `region ${snap.dataResidencyRegion}`);
  else unverified('target-region', 'dataResidencyRegion missing (Backup and Restore requires same region as source)');

  // Freshness: an empty pre-state decays; a stale snapshot proves nothing
  // about the target at restore time.
  const capturedMs = parseTime(snap.capturedAt);
  if (capturedMs === null) unverified('snapshot-freshness', 'capturedAt missing or unparseable');
  else if (capturedMs > nowMs + 5 * 60 * 1000)
    unverified('snapshot-freshness', 'capturedAt is in the future; clock or capture is wrong');
  else if (nowMs - capturedMs > maxSnapshotAgeHours * 3600 * 1000)
    unverified('snapshot-freshness',
      `snapshot is older than ${maxSnapshotAgeHours}h; re-capture the empty pre-state before restoring`);
  else pass('snapshot-freshness', `captured ${snap.capturedAt}, within ${maxSnapshotAgeHours}h`);
  if (nonEmptyStr(snap.capturedBy) && nonEmptyStr(snap.captureMethod))
    pass('snapshot-capture', 'capturedBy + captureMethod recorded');
  else unverified('snapshot-capture', 'capturedBy and captureMethod are both required (who counted, and how)');

  // Products: the drill restores Jira + Confluence scope, so both must be
  // enabled on the empty target before the restore starts.
  const products = isObj(snap.products) ? snap.products : {};
  if (products.jira === true && products.confluence === true)
    pass('target-products', 'Jira + Confluence enabled on target');
  else if (products.jira === false || products.confluence === false)
    reject('target-products', 'Jira and Confluence must both be enabled on the target before restoring');
  else unverified('target-products', 'products.jira / products.confluence not recorded');

  // Counts: the emptiness core. Projects/spaces must be exactly 0. Users
  // cannot be 0 on a real site (the owner/admin account exists), so the
  // gate is: at least the owner, at most the declared operator accounts —
  // any additional user means the site is already in use.
  const counts = isObj(snap.counts) ? snap.counts : {};
  for (const kind of ['projects', 'spaces']) {
    if (!isCount(counts[kind]))
      unverified(`count-${kind}`, `counts.${kind} missing or not a non-negative integer`);
    else if (counts[kind] > 0)
      reject(`count-${kind}`, `target is not empty: ${counts[kind]} ${kind} already present`);
    else pass(`count-${kind}`, `0 ${kind}`);
  }
  const allowedUsers = snap.allowedOperatorUsers === undefined ? 1 : snap.allowedOperatorUsers;
  if (!Number.isSafeInteger(allowedUsers) || allowedUsers < 1 || allowedUsers > 5)
    unverified('count-users', 'allowedOperatorUsers must be an integer 1..5 (declared operator accounts only)');
  else if (!isCount(counts.users))
    unverified('count-users', 'counts.users missing or not a non-negative integer');
  else if (counts.users === 0)
    unverified('count-users', '0 users is implausible for a real site (owner/admin exists); snapshot is suspect');
  else if (counts.users > allowedUsers)
    reject('count-users',
      `${counts.users} users present but only ${allowedUsers} operator account(s) declared; target already in use`);
  else pass('count-users', `${counts.users} user(s), within ${allowedUsers} declared operator account(s)`);
  // Optional content counts gate when present; absence is recorded, and
  // projects/spaces = 0 already bounds them, so absence alone is not a pass
  // claim about them.
  const notCapturedCounts = [];
  for (const kind of ['issues', 'pages', 'attachments']) {
    if (counts[kind] === undefined || counts[kind] === null) { notCapturedCounts.push(kind); continue; }
    if (!isCount(counts[kind]))
      unverified(`count-${kind}`, `counts.${kind} present but not a non-negative integer`);
    else if (counts[kind] > 0)
      reject(`count-${kind}`, `target is not empty: ${counts[kind]} ${kind} already present`);
    else pass(`count-${kind}`, `0 ${kind}`);
  }

  // Lists, when captured, must agree with counts; a captured non-empty
  // project/space list proves non-emptiness whatever the count says.
  const lists = isObj(snap.lists) ? snap.lists : {};
  for (const [listName, kind] of [['projectKeys', 'projects'], ['spaceKeys', 'spaces']]) {
    const list = lists[listName];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list) || list.some(k => !nonEmptyStr(k)))
      unverified(`list-${kind}`, `lists.${listName} present but not an array of keys`);
    else if (list.length > 0)
      reject(`list-${kind}`, `target is not empty: lists.${listName} = [${list.join(', ')}]`);
    else if (isCount(counts[kind]) && counts[kind] !== 0)
      unverified(`list-${kind}`, `lists.${listName} is empty but counts.${kind} = ${counts[kind]}; snapshot inconsistent`);
    else pass(`list-${kind}`, `lists.${listName} captured empty`);
  }
  if (lists.userRefsHashed !== undefined && lists.userRefsHashed !== null) {
    const refs = lists.userRefsHashed;
    if (!Array.isArray(refs) || refs.some(r => !nonEmptyStr(r))
        || new Set(refs).size !== refs.length
        || (isCount(counts.users) && refs.length !== counts.users))
      unverified('list-users', 'lists.userRefsHashed must be unique hashed refs matching counts.users (never raw emails)');
    else pass('list-users', 'hashed user refs match counts.users');
  }

  // Completeness per class: a count without an exhaustive-capture claim
  // (method + pagination/list exhausted) is a sample, not a pre-state.
  const completeness = isObj(snap.completeness) ? snap.completeness : {};
  for (const kind of ['projects', 'spaces', 'users']) {
    const c = completeness[kind];
    if (!isObj(c) || c.complete !== true || !nonEmptyStr(c.method))
      unverified(`completeness-${kind}`,
        `completeness.${kind} must record complete:true and the exhaustive capture method`);
    else if (c.totalReported !== undefined && c.totalReported !== null
        && (!isCount(c.totalReported) || (isCount(counts[kind]) && c.totalReported !== counts[kind])))
      unverified(`completeness-${kind}`,
        `completeness.${kind}.totalReported disagrees with counts.${kind}; snapshot inconsistent`);
    else pass(`completeness-${kind}`, `${kind} capture complete via: ${c.method}`);
  }

  // Brand-new vs emptied: deleting projects/spaces does not make a clean
  // tenant (trash, recycle bin, retained config). Only a site that never
  // contained data qualifies.
  const history = isObj(snap.targetHistory) ? snap.targetHistory : {};
  if (history.previouslyContainedData === true || history.brandNewSite === false)
    reject('target-history', 'target previously contained data or is not brand-new; an emptied site is not a clean tenant');
  else if (history.brandNewSite === true && history.previouslyContainedData === false)
    pass('target-history', 'brand-new site, never contained data (owner-declared)');
  else unverified('target-history',
    'targetHistory.brandNewSite=true and previouslyContainedData=false must both be owner-declared');

  // Source identity + restore plan.
  const source = isObj(snap.source) ? snap.source : {};
  let sourceHost = null;
  try { sourceHost = new URL(source.siteUrl).hostname.toLowerCase(); } catch { /* below */ }
  if (!sourceHost || !nonEmptyStr(source.cloudId))
    unverified('source-identity', 'source.siteUrl and source.cloudId are required');
  else if (siteHost && sourceHost === siteHost)
    reject('source-identity', 'target site is the source site; restoring onto itself proves nothing');
  else if (nonEmptyStr(snap.cloudId) && source.cloudId.trim() === snap.cloudId.trim())
    reject('source-identity', 'target cloudId equals source cloudId; target is not a distinct site');
  else pass('source-identity', `source ${sourceHost} is distinct from target`);

  const plan = isObj(snap.restorePlan) ? snap.restorePlan : {};
  const method = RESTORE_METHODS.includes(plan.method) ? plan.method : null;
  if (!method)
    unverified('restore-plan', `restorePlan.method must be one of ${RESTORE_METHODS.join(' | ')}`);
  else pass('restore-plan', `method ${method}`);
  if (method === 'atlassian-backup-restore') {
    if (!nonEmptyStr(source.organization) || !nonEmptyStr(snap.organization))
      unverified('same-organization', 'Backup and Restore requires same organization; source/target organization not both recorded');
    else if (source.organization.trim() !== snap.organization.trim())
      reject('same-organization', 'source and target organizations differ; Backup and Restore cannot cross organizations');
    else pass('same-organization', 'source and target in the same organization');
    if (!nonEmptyStr(source.dataResidencyRegion) || !nonEmptyStr(snap.dataResidencyRegion))
      unverified('same-region', 'Backup and Restore requires same data-residency region; source/target region not both recorded');
    else if (source.dataResidencyRegion.trim() !== snap.dataResidencyRegion.trim())
      reject('same-region', 'source and target data-residency regions differ');
    else pass('same-region', 'source and target in the same data-residency region');
    const backupMs = parseTime(plan.backupCreatedAt);
    const plannedMs = parseTime(plan.plannedStartAt) ?? nowMs;
    if (backupMs === null)
      unverified('backup-age', 'restorePlan.backupCreatedAt required for Atlassian Backup and Restore');
    else if (plannedMs - backupMs > BACKUP_MAX_AGE_DAYS * 86400 * 1000)
      reject('backup-age', `backup is older than ${BACKUP_MAX_AGE_DAYS} days at planned restore start; it will have expired`);
    else if (backupMs > nowMs + 5 * 60 * 1000)
      unverified('backup-age', 'backupCreatedAt is in the future; record the real backup time');
    else pass('backup-age', `backup within ${BACKUP_MAX_AGE_DAYS} days at planned restore start`);
  }

  const rejected = checks.filter(c => c.status === 'reject');
  const unverifiedChecks = checks.filter(c => c.status === 'unverified');
  const verdict = rejected.length ? 'REJECTED' : unverifiedChecks.length ? 'UNVERIFIED' : 'READY';
  return {
    schema: ASSESSMENT_SCHEMA,
    assessedAt: new Date(nowMs).toISOString(),
    verdict,
    ready: verdict === 'READY',
    // READY means only: the empty pre-state may be attested and the owner
    // may start the restore. It is never a recovery claim.
    productionEvidence: false,
    restoreProven: false,
    notProven: [...NOT_PROVEN],
    snapshotHash: s ? snapshotHash(snap) : null,
    target: { siteUrl: siteHost ? `https://${siteHost}` : null,
      cloudId: nonEmptyStr(snap.cloudId) ? snap.cloudId.trim() : null,
      organization: nonEmptyStr(snap.organization) ? snap.organization.trim() : null,
      dataResidencyRegion: nonEmptyStr(snap.dataResidencyRegion) ? snap.dataResidencyRegion.trim() : null },
    counts: { projects: isCount(counts.projects) ? counts.projects : null,
      spaces: isCount(counts.spaces) ? counts.spaces : null,
      users: isCount(counts.users) ? counts.users : null,
      allowedOperatorUsers: Number.isSafeInteger(allowedUsers) ? allowedUsers : null },
    notCapturedCounts,
    restoreMethod: method,
    checks,
    reasons: checks.filter(c => c.status !== 'pass')
      .map(c => ({ code: c.id, severity: c.status, message: c.detail })),
    nextActions: verdict === 'READY'
      ? ['Sign the empty-pre-state attestation, then the owner executes the restore step in the checklist before the attestation expires.',
         'Do not create any project/space/user on the target between capture and restore; if anything changes, re-capture and re-assess.']
      : checks.filter(c => c.status !== 'pass').map(c =>
          `${c.status === 'reject' ? 'Fix or abandon this target' : 'Capture/record'}: ${c.detail}`),
  };
}

// Structured owner checklist/runbook. One source of truth: the Markdown is
// rendered from this JSON, and the attestation binds its hash, so the steps
// the owner followed cannot be quietly swapped after the fact.
export function buildOperatorChecklist({ snapshot = null, assessment = null,
  operator = null, organization = null, generatedAt = new Date().toISOString() } = {}) {
  const a = assessment || assessEmptyTenantReadiness(snapshot, { now: generatedAt });
  const snap = isObj(snapshot) ? snapshot : {};
  const targetUrl = a.target.siteUrl || 'https://<new-site>.atlassian.net';
  const method = a.restoreMethod;
  const step = (id, phase, actor, title, action, evidence, stopIf, command = null) =>
    ({ id, phase, actor, title, action, evidenceToRecord: evidence, stopIf, command, status: 'pending' });
  const steps = [
    step('create-brand-new-site', 'preconditions', 'owner',
      'Create a brand-new Atlassian site (owner, live browser)',
      'In the same organization as the source, create a NEW cloud site with Jira + Confluence enabled. Do not reuse any site that has ever contained data — deleting projects/spaces does not make a clean tenant (trash/recycle/config remain). Do not create sample projects, spaces, or invite users.',
      'New site URL, cloudId, organization, data-residency region, creation timestamp, screenshot of the empty site home.',
      'Stop if the only available target previously contained data, is in another organization/region (Backup and Restore), or lacks Jira or Confluence.'),
    step('confirm-entitlement', 'preconditions', 'org-admin',
      'Confirm restore entitlement for the chosen method',
      'Atlassian Backup and Restore: confirm org-admin access to admin.atlassian.com Data management -> Backup and restore, a source backup younger than 30 days, and that Marketplace app data is understood to be out of scope. Vendor restore: confirm the vendor backup covers the full Jira + Confluence scope and can target a different site. Data-transfer copy: confirm copy plans can target the new site (proves clean-site copy, not the export-file chain).',
      'Chosen method, entitlement screenshot/note, backup creation timestamp (Backup and Restore) or vendor backup id/scope.',
      'Stop if entitlement, backup age, or scope cannot be confirmed; record the blocker instead of improvising a different claim.'),
    step('capture-empty-pre-state', 'capture', 'owner',
      'Capture the empty pre-state inventory',
      `On ${targetUrl}, list ALL Jira projects, ALL Confluence spaces, and ALL users (exhaustive lists, pagination followed to the end). Expected: 0 projects, 0 spaces, only the declared operator account(s). Fill target-snapshot.json from the template (node connector/empty-tenant-operator-kit.mjs template) with counts, capture method per class, capturedBy, capturedAt, target history, source identity, and restore plan. Hash user refs; never record raw emails.`,
      'target-snapshot.json plus screenshots of the empty project list, space list, and user list.',
      'Stop if any project/space exists, users exceed the declared operator accounts, or any list cannot be captured exhaustively — the kit will REJECT or mark UNVERIFIED.',
      'node connector/empty-tenant-operator-kit.mjs template > target-snapshot.json'),
    step('assess-readiness', 'capture', 'operator',
      'Assess readiness (fail-closed gate)',
      'Run the assess command. READY (exit 0) is the only outcome that may proceed. REJECTED (exit 2) means the target is non-empty or blocked — abandon or fix the target, never edit counts to pass. UNVERIFIED (exit 3) means the snapshot is incomplete/stale — capture what the reasons name and re-run.',
      'assessment.json, checklist.json, checklist.md from the out-dir; exit code.',
      'Stop on any non-READY verdict. Do not create content on the target between capture and restore; any change voids the snapshot.',
      'BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/empty-tenant-operator-kit.mjs assess --snapshot target-snapshot.json --operator "<name>" --organization "<org>" --out-dir ./empty-tenant-kit'),
    step('sign-pre-state-attestation', 'attest', 'operator',
      'Sign and independently verify the empty-pre-state attestation',
      'The assess run signs empty-pre-state-attestation.json (Ed25519, snapshot + checklist hashes bound, short expiry) only when READY. Verify it with the Node verifier and the independent Python verifier before restoring; both must print ok:true. Prefer an enrolled connector key; an ephemeral key is labelled and its private half discarded.',
      'empty-pre-state-attestation.json, connector-public-key.txt, both verifier outputs.',
      'Stop if either verifier fails, the attestation expires before the restore starts, or the target changed after capture — re-capture and re-attest.',
      'node connector/empty-tenant-operator-kit.mjs verify --attestation ./empty-tenant-kit/empty-pre-state-attestation.json --public-key ./empty-tenant-kit/connector-public-key.txt --snapshot target-snapshot.json && python3 connector/verify-empty-pre-state.py ./empty-tenant-kit/empty-pre-state-attestation.json "$(cat ./empty-tenant-kit/connector-public-key.txt)" --snapshot target-snapshot.json'),
  ];
  const restoreSteps = {
    'atlassian-backup-restore': step('execute-restore', 'restore', 'org-admin',
      'Execute Atlassian Backup and Restore into the empty site',
      'admin.atlassian.com -> Data management -> Backup and restore: restore the recorded backup (younger than 30 days) into the attested empty site, same organization and region. Record start/end times and the exact backup id/timestamp restored.',
      'Restore job id/status screenshots, start/end timestamps, backup id.',
      'Stop and record if the console refuses the target as non-empty, the backup expired, or app-data exclusions differ from expectations.'),
    'vendor-restore': step('execute-restore', 'restore', 'owner',
      'Execute the vendor restore into the empty site',
      'In the vendor console, restore the full recorded Jira + Confluence scope into the attested empty site (not the source site). Record the vendor job id, scope, and start/end times.',
      'Vendor job id/status, restored scope list, start/end timestamps.',
      'Stop and record if the vendor cannot target a different empty site or the scope is partial; a partial restore proves only its scope.'),
    'data-transfer-copy': step('execute-restore', 'restore', 'org-admin',
      'Execute Data transfer copy plans into the empty site',
      'Run the copy plans for the recorded projects/spaces into the attested empty site. Record plan ids and start/end times. This proves clean-site copy only — not Atlassian Backup and Restore and not the export-file chain; label it exactly that way.',
      'Copy plan ids/status, start/end timestamps.',
      'Stop and record if plans mutate scope (priority schemes, page ids) beyond the known blindspot list.'),
  };
  if (method && restoreSteps[method]) steps.push(restoreSteps[method]);
  else for (const m of RESTORE_METHODS)
    steps.push({ ...restoreSteps[m], id: `execute-restore-${m}`,
      title: `${restoreSteps[m].title} [choose exactly one method]` });
  steps.push(
    step('verify-restored-target', 'verify', 'owner',
      'Independently verify the restored target',
      'On the target site: JQL/project counts, space/page browsing, every seed marker, attachment presence and download. Record what did NOT come back (priority scheme mutation, page ID changes, Marketplace app data, automation rules, permissions, identity mapping) against the blindspot list in docs/EMPTY-TENANT-DRILL.md.',
      'Counts before/after, marker checklist, attachment check, missing/mutated list with screenshots.',
      'Stop claiming at whatever actually verified; a missing marker or count mismatch is a finding, not a rounding error.'),
    step('export-and-drill-evidence', 'evidence', 'operator',
      'Export the restored scope and produce signed drill evidence',
      'Export the restored scope, convert with connector/real-export-bundle.mjs, enroll a connector key (node connector/keygen.mjs; site admin enrolls via enrollConnector, kind drill), then run the restore drill declaring the real target kind. Only a declared Atlassian/vendor tenant target with a real export origin may yield productionEvidence=true.',
      'Export artifacts + hashes, bundle, signed drill evidence, enrolled public key.',
      'Stop if the export cannot be produced or the target kind cannot be honestly declared; isolated/undeclared targets fail closed to productionEvidence=false.',
      'node connector/real-export-bundle.mjs --out ./restored-bundle --jira-csv <jira.csv> --confluence-html-zip <space.html.zip> --confluence-space-zip <space.zip> && BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/restore-drill.mjs --bundle ./restored-bundle --target ./restore-target --site-id <targetCloudId> --bundle-origin atlassian-export --target-kind atlassian-tenant --operator "<name>" --organization "<org>"'),
    step('independent-verification', 'evidence', 'verifier',
      'Require both independent verifiers to agree',
      'Run connector/verify-evidence.mjs and connector/verify-evidence.py on the drill evidence, and re-verify the empty-pre-state attestation. All must print ok:true before any claim; RECOVERABLE additionally requires unchanged scope fingerprint, met RTO/RPO, ready dependency graph, and clean reconciliation.',
      'Verifier outputs (both implementations) stored with the evidence.',
      'Stop at NOT PROVEN if any verifier disagrees; disagreement is the fail-closed system working.',
      'node connector/verify-evidence.mjs <drill-evidence.json> <publicKey> && python3 connector/verify-evidence.py <drill-evidence.json> <publicKey>'),
    step('claim-gate', 'claim', 'owner',
      'Claim only what the evidence chain proves',
      'Update docs/EMPTY-TENANT-DRILL.md and any Devpost wording from the verified artifacts only: method executed, target attested empty before restore, counts/markers verified, blindspots that remain. Until this checklist completes end-to-end on a real site, the wording stays: pure clean/empty Atlassian tenant restore NOT PROVEN.',
      'Updated doc wording citing attestation hash, evidence digest, verifier outputs.',
      'Stop if any link (empty pre-state, restore execution, post-restore verification, independent verification) is missing; name the missing link instead of upgrading the claim.'),
  );
  const checklist = {
    schema: CHECKLIST_SCHEMA,
    generatedAt,
    operator: operator || snap.capturedBy || null,
    organization: organization || a.target.organization,
    target: a.target,
    restoreMethod: method,
    assessmentVerdict: a.verdict,
    snapshotHash: a.snapshotHash,
    productionEvidence: false,
    restoreProven: false,
    notProven: [...NOT_PROVEN],
    banner: 'Pure clean/empty Atlassian tenant restore: NOT PROVEN until every step below completes on a real brand-new site and both independent verifiers agree.',
    phases: [...new Set(steps.map(s => s.phase))],
    steps,
  };
  checklist.checklistHash = sha256(canonical({ ...checklist }));
  return checklist;
}

export function renderChecklistMarkdown(checklist) {
  const lines = [
    '# Empty-tenant restore drill — owner checklist',
    '',
    `> ${checklist.banner}`,
    '',
    `- Generated: ${checklist.generatedAt}`,
    `- Target: ${checklist.target.siteUrl || '(not yet created)'}`
      + `${checklist.target.cloudId ? ` (cloudId ${checklist.target.cloudId})` : ''}`,
    `- Organization: ${checklist.organization || '(record before starting)'}`,
    `- Restore method: ${checklist.restoreMethod || '(choose exactly one: '
      + `${RESTORE_METHODS.join(' | ')})`}`,
    `- Readiness assessment: ${checklist.assessmentVerdict}`
      + ' (READY attests the empty pre-state only, never the restore)',
    `- Snapshot hash: ${checklist.snapshotHash || '(no snapshot captured yet)'}`,
    `- Checklist hash: ${checklist.checklistHash}`,
    '- productionEvidence: false · restoreProven: false',
    `- Not proven: ${checklist.notProven.join('; ')}`,
    '',
  ];
  let phase = null;
  for (const s of checklist.steps) {
    if (s.phase !== phase) { phase = s.phase; lines.push(`## Phase: ${phase}`, ''); }
    lines.push(`- [ ] **${s.id}** (${s.actor}) — ${s.title}`,
      `  - Action: ${s.action}`,
      `  - Evidence to record: ${s.evidenceToRecord}`,
      `  - Stop if: ${s.stopIf}`);
    if (s.command) lines.push('  - Command:', '', '    ```bash', `    ${s.command}`, '    ```');
    lines.push('');
  }
  lines.push('Until this checklist completes end-to-end on a real site, the honest',
    'wording stays: **pure clean/empty Atlassian tenant restore NOT PROVEN**.',
    'Detail and evidence chain: docs/EMPTY-TENANT-DRILL.md.', '');
  return lines.join('\n');
}

// Signed empty-pre-state attestation. Issued ONLY for a READY assessment:
// signing an "empty" attestation for a non-empty or unverified target is
// refused here, and the verifiers (Node + independent Python) re-derive
// the policy from the attestation body, so even a validly signed dishonest
// body (non-zero counts, productionEvidence=true, missing notProven) is
// rejected. The attestation binds snapshot + checklist hashes and expires
// with the snapshot freshness window.
export function signAttestationBody(body, privateKeyPem, publicKeyB64Der) {
  const attestationHash = sha256(canonical(body));
  const unsigned = { ...body, attestationHash };
  const value = cryptoSign(null, Buffer.from(canonical(unsigned)), privateKeyPem).toString('base64');
  return { ...unsigned, signature: { alg: 'ed25519', value,
    keyFingerprint: createHash('sha256').update(Buffer.from(publicKeyB64Der, 'base64')).digest('hex') } };
}

export function buildEmptyPreStateAttestation({ snapshot, assessment, checklist,
  operator, organization, privateKey, publicKey, keyOrigin = 'enrolled-connector',
  issuedAt = new Date().toISOString(),
  maxSnapshotAgeHours = DEFAULT_MAX_SNAPSHOT_AGE_HOURS }) {
  if (!assessment?.ready || assessment.verdict !== 'READY')
    throw new Error(`refusing to sign empty-pre-state attestation: assessment is ${assessment?.verdict || 'missing'}, not READY`);
  if (!nonEmptyStr(operator)) throw new Error('--operator attestation is required');
  if (!nonEmptyStr(organization)) throw new Error('--organization attestation is required');
  if (assessment.target.organization
      && organization.trim() !== assessment.target.organization)
    throw new Error('organization does not match the snapshot target organization');
  if (!privateKey || !publicKey) throw new Error('signing key pair required');
  if (!checklist?.checklistHash) throw new Error('checklist with checklistHash required');
  const issuedMs = parseTime(issuedAt);
  const capturedMs = parseTime(snapshot?.capturedAt);
  if (issuedMs === null || capturedMs === null) throw new Error('issuedAt/capturedAt unparseable');
  const expiresMs = Math.min(issuedMs + maxSnapshotAgeHours * 3600 * 1000,
    capturedMs + maxSnapshotAgeHours * 3600 * 1000);
  if (expiresMs <= issuedMs)
    throw new Error('snapshot freshness window already expired; re-capture the empty pre-state');
  const body = {
    schema: ATTESTATION_SCHEMA,
    issuedAt: new Date(issuedMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    operator: operator.trim(),
    organization: organization.trim(),
    keyOrigin,
    verdict: 'READY-FOR-EMPTY-TENANT-DRILL',
    // The attestation covers the pre-state only. It must never be read as
    // restore evidence, so both flags are pinned false and verifier-checked.
    productionEvidence: false,
    restoreProven: false,
    notProven: [...NOT_PROVEN],
    target: assessment.target,
    counts: assessment.counts,
    notCapturedCounts: assessment.notCapturedCounts,
    capturedAt: snapshot.capturedAt,
    capturedBy: snapshot.capturedBy,
    captureMethod: snapshot.captureMethod,
    completeness: Object.fromEntries(['projects', 'spaces', 'users'].map(k =>
      [k, { complete: true, method: snapshot.completeness[k].method }])),
    targetHistory: { brandNewSite: true, previouslyContainedData: false },
    source: { siteUrl: snapshot.source.siteUrl, cloudId: snapshot.source.cloudId },
    restoreMethod: assessment.restoreMethod,
    snapshotHash: assessment.snapshotHash,
    checklistHash: checklist.checklistHash,
    assessmentChecks: assessment.checks.map(c => ({ id: c.id, status: c.status })),
  };
  return signAttestationBody(body, privateKey, publicKey);
}

export function verifyEmptyPreStateAttestation(attestation, publicKeyB64Der,
  { snapshot = null, checklist = null, now = new Date().toISOString() } = {}) {
  const fail = reason => ({ ok: false, reason, verifier: 'node-operator-kit' });
  const a = attestation;
  if (!isObj(a) || a.schema !== ATTESTATION_SCHEMA)
    return fail('not an empty-pre-state attestation');
  if (a.verdict !== 'READY-FOR-EMPTY-TENANT-DRILL')
    return fail('attestation verdict is not READY-FOR-EMPTY-TENANT-DRILL');
  if (a.productionEvidence !== false || a.restoreProven !== false)
    return fail('pre-state attestation must carry productionEvidence=false and restoreProven=false');
  if (!Array.isArray(a.notProven) || !a.notProven.includes('pure clean/empty Atlassian tenant restore'))
    return fail('attestation must state pure clean/empty Atlassian tenant restore as not proven');
  const counts = isObj(a.counts) ? a.counts : {};
  if (counts.projects !== 0 || counts.spaces !== 0)
    return fail('attested target is not empty (projects/spaces must be 0)');
  if (!isCount(counts.users) || counts.users < 1
      || !Number.isSafeInteger(counts.allowedOperatorUsers)
      || counts.users > counts.allowedOperatorUsers)
    return fail('attested user count exceeds declared operator accounts');
  for (const kind of ['projects', 'spaces', 'users'])
    if (a.completeness?.[kind]?.complete !== true || !nonEmptyStr(a.completeness?.[kind]?.method))
      return fail(`completeness.${kind} not attested complete with method`);
  if (a.targetHistory?.brandNewSite !== true || a.targetHistory?.previouslyContainedData !== false)
    return fail('target history not attested brand-new / never contained data');
  if (!RESTORE_METHODS.includes(a.restoreMethod)) return fail('restore method not declared');
  if (!HEX64_RE.test(a.snapshotHash || '') || !HEX64_RE.test(a.checklistHash || ''))
    return fail('snapshot/checklist hash missing or malformed');
  if (snapshot !== null && snapshotHash(snapshot) !== a.snapshotHash)
    return fail('snapshot hash mismatch: attestation does not bind this snapshot');
  if (checklist !== null) {
    const { checklistHash, ...rest } = checklist;
    if (checklistHash !== a.checklistHash || sha256(canonical(rest)) !== checklistHash)
      return fail('checklist hash mismatch: attestation does not bind this checklist');
  }
  const issuedMs = parseTime(a.issuedAt); const expiresMs = parseTime(a.expiresAt);
  const nowMs = parseTime(now);
  if (issuedMs === null || expiresMs === null || expiresMs <= issuedMs)
    return fail('attestation validity window malformed');
  if (nowMs !== null && nowMs > expiresMs)
    return fail('attestation expired; re-capture the empty pre-state');
  const { signature, attestationHash, ...body } = a;
  if (sha256(canonical(body)) !== attestationHash)
    return fail('attestation hash mismatch (tampered)');
  if (signature?.alg !== 'ed25519' || !signature.value) return fail('unsigned attestation');
  let der;
  try { der = Buffer.from(publicKeyB64Der, 'base64'); } catch { return fail('public key not base64'); }
  if (signature.keyFingerprint !== createHash('sha256').update(der).digest('hex'))
    return fail('signature keyFingerprint does not match supplied public key');
  let key;
  try { key = createPublicKey({ key: der, type: 'spki', format: 'der' }); }
  catch { return fail('public key is not an Ed25519 SPKI key'); }
  const unsigned = { ...body, attestationHash };
  if (!cryptoVerify(null, Buffer.from(canonical(unsigned)), key,
      Buffer.from(signature.value, 'base64')))
    return fail('Ed25519 signature invalid');
  return { ok: true, verdict: a.verdict, target: a.target, counts: a.counts,
    expiresAt: a.expiresAt, verifier: 'node-operator-kit' };
}

// --- CLI -------------------------------------------------------------------
function argValue(args, name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
function writeKit(outDir, { assessment, checklist, attestation = null, publicKey = null }) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'assessment.json'), JSON.stringify(assessment, null, 2));
  writeFileSync(join(outDir, 'checklist.json'), JSON.stringify(checklist, null, 2));
  writeFileSync(join(outDir, 'checklist.md'), renderChecklistMarkdown(checklist));
  if (attestation)
    writeFileSync(join(outDir, 'empty-pre-state-attestation.json'),
      JSON.stringify(attestation, null, 2));
  if (publicKey)
    writeFileSync(join(outDir, 'connector-public-key.txt'), `${publicKey}\n`);
}

export function runOperatorKitCli(argv, env = process.env) {
  const [command, ...args] = argv;
  if (command === 'template') {
    const out = argValue(args, 'out');
    const text = JSON.stringify(snapshotTemplate(), null, 2);
    if (out) writeFileSync(out, `${text}\n`); else console.log(text);
    return 0;
  }
  if (command === 'checklist') {
    const outDir = argValue(args, 'out-dir', './empty-tenant-kit');
    const snapshot = argValue(args, 'snapshot') ? readJson(argValue(args, 'snapshot')) : null;
    const checklist = buildOperatorChecklist({ snapshot,
      operator: argValue(args, 'operator'), organization: argValue(args, 'organization') });
    const assessment = assessEmptyTenantReadiness(snapshot);
    writeKit(outDir, { assessment, checklist });
    console.log(JSON.stringify({ outDir, assessmentVerdict: assessment.verdict,
      checklistHash: checklist.checklistHash, steps: checklist.steps.length,
      restoreProven: false }, null, 2));
    return 0;
  }
  if (command === 'assess') {
    const snapshotPath = argValue(args, 'snapshot');
    if (!snapshotPath) throw new Error('--snapshot <target-snapshot.json> is required');
    const outDir = argValue(args, 'out-dir', './empty-tenant-kit');
    const snapshot = readJson(snapshotPath);
    const assessment = assessEmptyTenantReadiness(snapshot);
    const checklist = buildOperatorChecklist({ snapshot, assessment,
      operator: argValue(args, 'operator'), organization: argValue(args, 'organization') });
    let attestation = null; let publicKey = null; let keyOrigin = null;
    if (assessment.ready) {
      let privateKey = env.BB_PRIVATE_KEY || null;
      if (privateKey) {
        publicKey = createPublicKey(privateKey)
          .export({ type: 'spki', format: 'der' }).toString('base64');
        keyOrigin = 'enrolled-connector';
      } else {
        ({ privateKey, publicKey } = generateConnectorKeyPair());
        keyOrigin = 'ephemeral-discarded';
      }
      attestation = buildEmptyPreStateAttestation({ snapshot, assessment, checklist,
        operator: argValue(args, 'operator'), organization: argValue(args, 'organization'),
        privateKey, publicKey, keyOrigin });
    }
    writeKit(outDir, { assessment, checklist, attestation, publicKey });
    console.log(JSON.stringify({ verdict: assessment.verdict, ready: assessment.ready,
      reasons: assessment.reasons, counts: assessment.counts,
      snapshotHash: assessment.snapshotHash, checklistHash: checklist.checklistHash,
      attestation: attestation ? join(outDir, 'empty-pre-state-attestation.json') : null,
      keyOrigin, productionEvidence: false, restoreProven: false, outDir }, null, 2));
    return assessment.verdict === 'READY' ? 0 : assessment.verdict === 'REJECTED' ? 2 : 3;
  }
  if (command === 'verify') {
    const attestationPath = argValue(args, 'attestation');
    const publicKeyArg = argValue(args, 'public-key');
    if (!attestationPath || !publicKeyArg)
      throw new Error('--attestation <file> and --public-key <base64|file> are required');
    const publicKey = existsSync(publicKeyArg)
      ? readFileSync(publicKeyArg, 'utf8').trim() : publicKeyArg;
    const result = verifyEmptyPreStateAttestation(readJson(attestationPath), publicKey, {
      snapshot: argValue(args, 'snapshot') ? readJson(argValue(args, 'snapshot')) : null,
      checklist: argValue(args, 'checklist') ? readJson(argValue(args, 'checklist')) : null,
      now: argValue(args, 'now', new Date().toISOString()),
    });
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }
  throw new Error('usage: empty-tenant-operator-kit.mjs template|assess|checklist|verify [options]');
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  try { process.exit(runOperatorKitCli(process.argv.slice(2))); }
  catch (e) { console.error(JSON.stringify({ ok: false, error: e.message })); process.exit(1); }
}
