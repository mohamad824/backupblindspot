import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  captureTargetInventory, buildCapturedSnapshot, runCaptureEmptyTarget,
  normalizeSiteUrl,
} from '../connector/capture-empty-target.mjs';
import { verifyEmptyPreStateAttestation } from '../connector/empty-tenant-operator-kit.mjs';

const CLOUD = '123e4567-e89b-12d3-a456-426614174000';
const SOURCE_CLOUD = '123e4567-e89b-12d3-a456-426614174001';
const NOW = '2026-12-20T05:30:00.000Z';

// Mock Atlassian site. Defaults: brand-new empty site, one human owner,
// one app user. Overrides inject projects/spaces/issues/users.
function mockSite(over = {}) {
  const state = {
    projects: [], spaces: [], issues: 0, pages: 0,
    users: [
      { accountId: 'owner-account-id', accountType: 'atlassian' },
      { accountId: 'app-account-id', accountType: 'app' },
    ],
    failPath: null, ...over,
  };
  const seen = [];
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url);
    seen.push({ path: u.pathname, auth: opts.headers?.Authorization || null });
    const json = body => ({ ok: true, status: 200, json: async () => body });
    if (state.failPath && u.pathname.includes(state.failPath))
      return { ok: false, status: 500, json: async () => ({}) };
    if (u.pathname === '/_edge/tenant_info') return json({ cloudId: CLOUD });
    if (u.pathname === '/rest/api/3/project/search')
      return json({ values: state.projects.map(key => ({ key })), total: state.projects.length });
    if (u.pathname === '/wiki/api/v2/spaces')
      return json({ results: state.spaces.map(key => ({ key })), _links: {} });
    if (u.pathname === '/rest/api/3/users/search') return json(state.users);
    if (u.pathname === '/rest/api/3/search/jql') return json({ issues: Array.from({length: Math.min(state.issues,1)},(_,i)=>({key:'X-'+i})), isLast:true });
    if (u.pathname === '/wiki/rest/api/search') return json({ totalSize: state.pages });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchFn, seen };
}

const declarations = {
  organization: 'org', region: 'us', brandNewSite: true,
  sourceSiteUrl: 'https://source.atlassian.net', sourceCloudId: SOURCE_CLOUD,
  sourceOrganization: 'org', sourceRegion: 'us', method: 'data-transfer-copy',
};

test('capture: empty site READY, attestation signed and verifies, no secrets leak', async () => {
  const { fetchFn, seen } = mockSite();
  const r = await runCaptureEmptyTarget({
    siteUrl: 'https://new-site.atlassian.net', email: 'op@example.com',
    token: 'secret-token-value', fetchFn, declarations, operator: 'op', now: NOW,
  });
  assert.equal(r.assessment.verdict, 'READY');
  assert.deepEqual(r.assessment.counts,
    { projects: 0, spaces: 0, users: 1, allowedOperatorUsers: 1 });
  assert.ok(r.attestation);
  assert.equal(r.attestation.productionEvidence, false);
  assert.equal(r.attestation.restoreProven, false);
  const v = verifyEmptyPreStateAttestation(r.attestation, r.publicKey,
    { snapshot: r.snapshot, checklist: r.checklist, now: NOW });
  assert.equal(v.ok, true, v.reason);
  const blob = JSON.stringify(r);
  assert.ok(!blob.includes('secret-token-value'), 'token must never enter artifacts');
  assert.ok(!blob.includes('owner-account-id'), 'raw account id must be hashed');
  assert.ok(!blob.includes('op@example.com'), 'email must not enter artifacts');
  assert.equal(r.capture.appUsers, 1, 'app user counted separately, not hidden');
  assert.ok(seen.every(s => s.path === '/_edge/tenant_info' || s.auth?.startsWith('Basic ')));
});

test('capture: non-empty target REJECTED, nothing signed', async () => {
  const { fetchFn } = mockSite({ projects: ['KAN'], issues: 3 });
  const r = await runCaptureEmptyTarget({
    siteUrl: 'https://used.atlassian.net', email: 'op@example.com', token: 't',
    fetchFn, declarations, operator: 'op', now: NOW,
  });
  assert.equal(r.assessment.verdict, 'REJECTED');
  assert.equal(r.attestation, null);
  assert.ok(r.assessment.reasons.some(x => x.code === 'count-projects'));
  assert.ok(r.assessment.reasons.some(x => x.code === 'count-issues'));
});

test('capture: leftover pages with zero spaces still REJECTED', async () => {
  const { fetchFn } = mockSite({ pages: 2 });
  const r = await runCaptureEmptyTarget({
    siteUrl: 'https://used.atlassian.net', email: 'op@example.com', token: 't',
    fetchFn, declarations, operator: 'op', now: NOW,
  });
  assert.equal(r.assessment.verdict, 'REJECTED');
  assert.ok(r.assessment.reasons.some(x => x.code === 'count-pages'));
});

test('capture: extra human user REJECTED (site already in use)', async () => {
  const { fetchFn } = mockSite({ users: [
    { accountId: 'a', accountType: 'atlassian' },
    { accountId: 'b', accountType: 'atlassian' },
  ] });
  const r = await runCaptureEmptyTarget({
    siteUrl: 'https://used.atlassian.net', email: 'op@example.com', token: 't',
    fetchFn, declarations, operator: 'op', now: NOW,
  });
  assert.equal(r.assessment.verdict, 'REJECTED');
  assert.ok(r.assessment.reasons.some(x => x.code === 'count-users'));
});

test('capture: missing owner declarations UNVERIFIED, never defaulted', async () => {
  const { fetchFn } = mockSite();
  const r = await runCaptureEmptyTarget({
    siteUrl: 'https://new-site.atlassian.net', email: 'op@example.com', token: 't',
    fetchFn, declarations: {}, operator: 'op', now: NOW,
  });
  assert.equal(r.assessment.verdict, 'UNVERIFIED');
  assert.equal(r.attestation, null);
  assert.equal(r.snapshot.organization, null);
  assert.equal(r.snapshot.targetHistory.brandNewSite, null);
});

test('capture: API failure throws, no partial empty claim', async () => {
  const { fetchFn } = mockSite({ failPath: 'users/search' });
  await assert.rejects(
    captureTargetInventory({ siteUrl: 'https://x.atlassian.net',
      email: 'op@example.com', token: 't', fetchFn }),
    /refusing partial snapshot/);
});

test('capture: credentials required, site URL strictly validated', async () => {
  const { fetchFn } = mockSite();
  await assert.rejects(
    captureTargetInventory({ siteUrl: 'https://x.atlassian.net', fetchFn }),
    /credentials required/);
  assert.throws(() => normalizeSiteUrl('https://evil.example.com'), /atlassian\.net/);
  assert.throws(() => normalizeSiteUrl('http://x.atlassian.net'), /atlassian\.net/);
  assert.equal(normalizeSiteUrl('https://New-Site.atlassian.net/'),
    'https://new-site.atlassian.net');
});

test('capture: snapshot binds live cloudId and exhaustive completeness', async () => {
  const { fetchFn } = mockSite();
  const capture = await captureTargetInventory({
    siteUrl: 'https://new-site.atlassian.net', email: 'op@example.com',
    token: 't', fetchFn });
  const snap = buildCapturedSnapshot(capture,
    { ...declarations, capturedBy: 'op', capturedAt: NOW });
  assert.equal(snap.cloudId, CLOUD);
  for (const kind of ['projects', 'spaces', 'users']) {
    assert.equal(snap.completeness[kind].complete, true);
    assert.match(snap.completeness[kind].method, /paginated/);
  }
  assert.match(snap.captureMethod, /app users 1/);
});
