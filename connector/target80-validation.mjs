#!/usr/bin/env node
// Target-80 validation pack: varied-data scenarios + seeded mutation
// sweep proving the >=80 path when remediation evidence is supplied and
// re-diffed. Labelled synthetic/remediation-applied — NOT live evidence;
// recorded-real v2 remains 66.4/100 RECOVERY NOT PROVEN until live
// permission + user evidence exists and re-diffs IDENTICAL.
import { resolve } from 'node:path';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';
import { recordedRealV2Diff } from '../src/core/recovery-diff-fixture.js';
import { remediatedV2Manifests, runTarget80Scenarios, mutationSweep,
  TARGET80_LABEL } from '../src/core/target80-scenarios.js';

export function target80Report() {
  const { source, restored } = remediatedV2Manifests();
  const scenarios = runTarget80Scenarios();
  const sweep = mutationSweep(200);
  const scores = sweep.map(x => x.diff.score);
  return {
    label: TARGET80_LABEL,
    recordedRealV2Score: recordedRealV2Diff().diff.score,
    remediatedV2Score: semanticRecoveryDiff(source, restored).score,
    target: 80,
    scenarios,
    sweep: { cases: sweep.length,
      atOrAbove80: scores.filter(s => s >= 80).length,
      below80: scores.filter(s => s < 80).length,
      min: Math.min(...scores), max: Math.max(...scores) },
    liveBoundary: 'Actual live 80+ requires live permission + user ' +
      'evidence obtained and re-diffed IDENTICAL; this pack proves the ' +
      'scoring/remediation path on labelled datasets only.',
  };
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const report = target80Report();
  console.log(JSON.stringify(report, null, 2));
  if (!report.scenarios.every(s => s.ok) ||
      report.remediatedV2Score < 80) process.exit(1);
}
