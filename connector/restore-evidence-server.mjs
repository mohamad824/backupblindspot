#!/usr/bin/env node
// Local read-only evidence server for the Bruno collection in bruno/.
// Every endpoint recomputes from the real core (semantic recovery diff,
// realistic-tenant replica, recorded evidence bundle, verdict engine) —
// no live Atlassian tenant is touched and no secret is needed.
//   npm run bruno:serve        # terminal 1 (127.0.0.1:8792)
//   bru run bruno --env local  # terminal 2, Bruno CLI optional
// Without Bruno CLI, `npm run test:bruno` runs the same checks.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/core/engine.js';
import { demoRecord, demoCandidateScan, DEMO_INVENTORY, DEMO_GRAPH }
  from '../src/core/demo.js';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';
import { recordedRealV2Diff } from '../src/core/recovery-diff-fixture.js';
import { realisticSourceManifest, restoreRealisticToEmpty,
  realisticTenantReport } from '../src/core/realistic-tenant.js';

const bundle = JSON.parse(readFileSync(
  new URL('../docs/EVIDENCE-BUNDLE-20261221.json', import.meta.url),
  'utf8'));
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v)
      .sort(([a], [c]) => a < c ? -1 : 1)
      .map(([k, x]) => [k, sortKeys(x)]))
    : v;
const bundleOk = b => {
  const { canonicalSha256, ...body } = b;
  return createHash('sha256')
    .update(JSON.stringify(sortKeys(body))).digest('hex') ===
    canonicalSha256;
};
const comp = (diff, name) => diff.components
  .find(c => c.component === name);
const ctx = scenario => ({ checkedAt: new Date().toISOString(),
  inventory: DEMO_INVENTORY, graph: DEMO_GRAPH,
  candidateScan: demoCandidateScan(scenario) });

export function restoreEvidence() {
  const report = realisticTenantReport();
  const source = realisticSourceManifest();
  const restored = restoreRealisticToEmpty(source);
  const replicaDiff = semanticRecoveryDiff(source, restored);
  const v2 = recordedRealV2Diff().diff;
  const tampered = structuredClone(bundle);
  tampered.semanticVerification.scoreUpperBound = 100;
  tampered.semanticVerification.verdict = 'RECOVERY PROVEN';
  const noDependency = structuredClone(restored);
  delete noDependency.components.dependency;
  const incompleteDiff = semanticRecoveryDiff(source, noDependency);
  const verdictOf = s => evaluate(demoRecord(s), ctx(s)).recovery;
  return {
    health: { ok: true,
      scope: 'local evidence checks over recorded bundle + labelled ' +
        'replica; not live Atlassian proof, RECOVERY NOT PROVEN' },
    counts: { ok: true,
      live: { projects: bundle.source.jiraProjects,
        workItems: bundle.source.jiraWorkItems,
        spaces: bundle.source.confluenceSpaces,
        pages: bundle.source.confluencePages,
        jiraPlan: bundle.target.jiraPlan,
        confluencePlan: bundle.target.confluencePlan,
        targetPreState: bundle.target.preState },
      replicaSource: report.dataSubCounts.source,
      replicaRestored: report.dataSubCounts.restored,
      droppedInTransfer: report.dataSubCounts.droppedInTransfer },
    semanticDiff: { ok: true,
      liveScoreUpperBound: bundle.semanticVerification.scoreUpperBound,
      liveVerdict: bundle.semanticVerification.verdict,
      recordedRealV2Score: v2.score,
      recordedRealV2Verdict: v2.verdict,
      replicaRawScore: report.raw.score,
      replicaRemediatedScore: report.remediated.score,
      replicaVerdict: report.raw.verdict,
      permission: comp(replicaDiff, 'permission').counts,
      workflowStatus: comp(replicaDiff, 'workflow').status,
      workflowApiCaptureLive:
        bundle.semanticVerification.workflow.apiCapture },
    dependency: { ok: true,
      liveSource: bundle.semanticVerification.dependency.source,
      liveTarget: bundle.semanticVerification.dependency.target,
      liveNote: bundle.semanticVerification.dependency.note,
      replicaMissing: comp(replicaDiff, 'dependency').missing,
      dependencyMissingVerdict:
        verdictOf('restore-succeeds-dependency-missing') },
    tamper: { ok: true,
      originalBundleVerifies: bundleOk(bundle),
      tamperedBundleRejected: !bundleOk(tampered),
      checksumPrefix: bundle.canonicalSha256.slice(0, 8) },
    incomplete: { ok: true,
      dependencyAbsentStatus: comp(incompleteDiff, 'dependency').status,
      dependencyAbsentCredit: comp(incompleteDiff, 'dependency').credit,
      incompleteScore: incompleteDiff.score,
      incompleteVerdict: incompleteDiff.verdict,
      staleDrillVerdict: verdictOf('stale-drill'),
      forgedEvidenceVerdict: verdictOf('forged-evidence'),
      scopeDriftVerdict: verdictOf('scope-drift'),
      freshSignedDrillVerdict: verdictOf('proven-by-drill'),
      freshSignedDrillScope: 'labelled demo only' },
  };
}

const ROUTES = { '/health': 'health', '/evidence/counts': 'counts',
  '/evidence/semantic-diff': 'semanticDiff',
  '/evidence/dependency': 'dependency', '/evidence/tamper': 'tamper',
  '/evidence/incomplete': 'incomplete' };

export function startRestoreEvidenceServer(port = 8792) {
  const evidence = restoreEvidence();
  const server = createServer((req, res) => {
    const key = ROUTES[new URL(req.url, 'http://127.0.0.1').pathname];
    res.writeHead(key ? 200 : 404,
      { 'content-type': 'application/json' });
    res.end(JSON.stringify(key ? evidence[key]
      : { ok: false, error: 'unknown endpoint' }));
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1',
    () => resolve(server)));
}

if (process.argv[1] &&
    import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const server = await startRestoreEvidenceServer(
    Number(process.env.PORT || 8792));
  console.log(`restore evidence server on ` +
    `http://127.0.0.1:${server.address().port} (read-only, local)`);
}
