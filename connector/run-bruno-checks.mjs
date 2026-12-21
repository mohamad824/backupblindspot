#!/usr/bin/env node
// Executes the same checks as the Bruno collection in bruno/ without
// requiring the Bruno CLI: starts the local restore evidence server on
// an ephemeral port, fetches every endpoint the collection calls, and
// asserts the expected counts/verdicts. Also validates the collection
// files themselves (one .bru per endpoint, no secret-like values).
// With Bruno CLI installed, judges can instead run:
//   npm run bruno:serve        (terminal 1)
//   bru run bruno --env local  (terminal 2)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { startRestoreEvidenceServer } from './restore-evidence-server.mjs';

const root = new URL('..', import.meta.url).pathname;
const bruDir = join(root, 'bruno');
const bruFiles = readdirSync(bruDir).filter(f => f.endsWith('.bru'));
const checks = [];
const check = (name, ok, detail = '') =>
  checks.push({ name, ok: !!ok, ...(detail ? { detail } : {}) });

// Collection hygiene: no credentials may ever be committed in .bru
// files; only {{baseUrl}} placeholders and assertions.
const secretLike = /(bearer\s+[a-z0-9._-]{12,}|api[_-]?key\s*[:=]\s*\S+|password\s*[:=]\s*\S+|-----BEGIN)/i;
for (const f of bruFiles) {
  const text = readFileSync(join(bruDir, f), 'utf8');
  check(`bruno/${f} has no secret-like value`, !secretLike.test(text));
  check(`bruno/${f} targets {{baseUrl}}`, text.includes('{{baseUrl}}'));
}
check('bruno/environments/local.bru defines baseUrl',
  readFileSync(join(bruDir, 'environments/local.bru'), 'utf8')
    .includes('baseUrl: http://127.0.0.1:8792'));

const server = await startRestoreEvidenceServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const get = async path => {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
  };
  const health = await get('/health');
  check('GET /health ok, local labelled scope',
    health.status === 200 && health.body.ok &&
    health.body.scope.includes('RECOVERY NOT PROVEN'));
  const counts = await get('/evidence/counts');
  check('GET /evidence/counts live 4/25/5/23 + replica sub-counts',
    counts.body.ok && counts.body.live.projects === 4 &&
    counts.body.live.workItems === 25 && counts.body.live.spaces === 5 &&
    counts.body.live.pages === 23 &&
    counts.body.replicaSource.issue === 96 &&
    counts.body.replicaRestored.attachment === 59 &&
    counts.body.droppedInTransfer.comment === 5);
  const diff = await get('/evidence/semantic-diff');
  check('GET /evidence/semantic-diff 51.1 / 66.4 / 72.1->91.0 NOT PROVEN',
    diff.body.ok && diff.body.liveScoreUpperBound === 51.1 &&
    diff.body.recordedRealV2Score === 66.4 &&
    diff.body.replicaRawScore === 72.1 &&
    diff.body.replicaRemediatedScore === 91 &&
    diff.body.permission.missing === 260 &&
    diff.body.workflowApiCaptureLive.includes('UNVERIFIED'));
  const dependency = await get('/evidence/dependency');
  check('GET /evidence/dependency live 7->4, missing apps named, BLOCKED',
    dependency.body.ok && dependency.body.liveSource === 7 &&
    dependency.body.liveTarget === 4 &&
    dependency.body.replicaMissing.length === 3 &&
    dependency.body.dependencyMissingVerdict === 'BLOCKED');
  const tamper = await get('/evidence/tamper');
  check('GET /evidence/tamper original verifies, tamper rejected',
    tamper.body.ok && tamper.body.originalBundleVerifies &&
    tamper.body.tamperedBundleRejected);
  const incomplete = await get('/evidence/incomplete');
  check('GET /evidence/incomplete never RECOVERABLE except labelled demo',
    incomplete.body.ok &&
    incomplete.body.dependencyAbsentStatus === 'UNVERIFIED' &&
    incomplete.body.dependencyAbsentCredit === 0 &&
    incomplete.body.staleDrillVerdict === 'STALE-DRILL' &&
    incomplete.body.forgedEvidenceVerdict === 'UNVERIFIED' &&
    incomplete.body.scopeDriftVerdict !== 'RECOVERABLE' &&
    incomplete.body.freshSignedDrillVerdict === 'RECOVERABLE');
  // Every endpoint above must have a Bruno request file.
  const collectionText = bruFiles
    .map(f => readFileSync(join(bruDir, f), 'utf8')).join('\n');
  for (const path of ['/health', '/evidence/counts',
      '/evidence/semantic-diff', '/evidence/dependency',
      '/evidence/tamper', '/evidence/incomplete'])
    check(`bruno collection covers ${path}`,
      collectionText.includes(`{{baseUrl}}${path}`));
} finally {
  server.close();
}
const ok = checks.every(c => c.ok);
console.log(JSON.stringify({ ok,
  passed: checks.filter(c => c.ok).length, total: checks.length,
  note: 'Node runner executing the Bruno collection checks; ' +
    'Bruno CLI itself is optional (bru run bruno --env local)',
  checks }, null, 2));
if (!ok) process.exit(1);
