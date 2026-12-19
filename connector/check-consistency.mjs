#!/usr/bin/env node
// Stale-claim guard: README/AUDIT current-state claims must match package.json,
// screenshots must be distinct, and synthetic drill evidence must stay labelled.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
export function checkConsistency(root = process.cwd()) {
  const read = p => readFileSync(join(root, p), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const readme = read('README.md'); const audit = read('docs/AUDIT-REPORT.md');
  const frontend = read('src/frontend/index.jsx');
  const problems = [];
  if (!readme.includes(`production v${pkg.version}`)) problems.push(`README production version != package ${pkg.version}`);
  if (!audit.includes(`Production v${pkg.version}`)) problems.push(`AUDIT-REPORT production version != package ${pkg.version}`);
  const testClaims = [...readme.matchAll(/Tests?: (\d+)\/(\d+)|Tes (\d+)\/(\d+)/g)]
    .map(m => m[1] || m[3]);
  if (!testClaims.length || new Set(testClaims).size !== 1) problems.push(`README test claims inconsistent: ${testClaims.join(',')}`);
  for (const stale of ['61/61 tes', 'production v3.1.0', 'Tests: 61/61'])
    if (readme.includes(stale)) problems.push(`README stale claim: ${stale}`);
  for (const label of ['DEMO-SCENARIO', 'SIGNED DEMO', 'PRODUCTION', 'NOT production evidence'])
    if (!frontend.includes(label) && !read('src/core/provenance.js').includes(label))
      problems.push(`missing visual provenance label: ${label}`);
  const shots = readdirSync(join(root, 'docs/screenshots')).filter(f => f.endsWith('.png')).sort();
  const hashes = shots.map(f => createHash('sha256').update(readFileSync(join(root, 'docs/screenshots', f))).digest('hex'));
  if (shots.length < 3 || new Set(hashes).size !== shots.length) problems.push('screenshots missing or duplicate');
  for (const dir of ['docs/drill-evidence', 'docs/drill-evidence-v2']) {
    const ev = JSON.parse(read(`${dir}/drill-evidence.json`));
    if (!/synthetic/i.test(ev.source || '') || !/not Atlassian\/vendor/i.test(ev.source || ''))
      problems.push(`${dir} synthetic/not-vendor label missing`);
  }
  const snap = JSON.parse(read('docs/live-tenant-snapshot/snapshot-evidence.json'));
  const snapItem = snap.payload?.items?.[0] || {};
  if (!/live-tenant inventory snapshot/i.test(snap.source || '') ||
      !/NOT a vendor restore/i.test(snap.source || '') ||
      snapItem.bundleProvenance?.origin !== 'live-tenant-snapshot' ||
      snapItem.bundleProvenance?.productionEvidence !== false)
    problems.push('live-tenant snapshot evidence label/provenance missing or relabelled');
  if (!frontend.includes('Backup success ≠ Recovery proven'))
    problems.push('frontend backup-success vs recovery-proven explainer missing');
  return { ok: problems.length === 0, problems, version: pkg.version,
    testClaim: testClaims[0] || null, screenshots: shots.length };
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const r = checkConsistency(process.argv[2] || process.cwd());
  console.log(JSON.stringify(r, null, 2));
  if (!r.ok) process.exit(1);
}
