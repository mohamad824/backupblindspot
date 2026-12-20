#!/usr/bin/env node
// Recovery Remediation / What-If CLI (operator/examiner surface).
//
//   node connector/recovery-remediation.mjs --recorded-real
//   node connector/recovery-remediation.mjs --recorded-real --assume permission,workflow --text
//   node connector/recovery-remediation.mjs --source before.json --restored after.json
//   node connector/recovery-remediation.mjs --diff diff.json --assume data
//
// Output: per-component evidence needed to reach IDENTICAL, points at
// stake, priority roadmap, and PROJECTED — NOT PROVEN what-if scores.
// The actual score/verdict are copied from the diff and never changed by
// a projection; projected numbers assume the named evidence is obtained
// AND a re-diff shows identity (capturing a registry may instead reveal
// changed/missing items). A projection is not evidence and is never
// embedded in a Recovery Evidence Certificate.
import { readFileSync } from 'node:fs';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';
import { remediationPlan, remediationPlanOk, PROJECTION_LABEL }
  from '../src/core/recovery-remediation.js';
import { recordedRealManifests, RECORDED_REAL_LABEL }
  from '../src/core/recovery-diff-fixture.js';

const args = process.argv.slice(2);
const one = name => { const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined; };
const has = name => args.includes(`--${name}`);

function renderText(label, plan) {
  const lines = [
    `Recovery Remediation / What-If — ${label}`,
    `ACTUAL score ${plan.actual.score}/100 — ${plan.actual.verdict}`,
    `${PROJECTION_LABEL}: projected scores assume the named evidence is `
      + 'obtained AND a re-diff shows IDENTICAL. They do not change the '
      + 'actual score or verdict.',
    `Total points at stake: ${plan.totalPointsAtStake} `
      + `(priority: ${plan.priorityOrder.join(' > ') || 'none'})`,
    '',
  ];
  for (const name of plan.priorityOrder) {
    const c = plan.components.find(x => x.component === name);
    lines.push(`#${c.priority} ${c.component} [actual ${c.actualStatus}, `
      + `weight ${c.weight}, earned ${c.pointsEarned}, at stake `
      + `${c.pointsAtStake}] projected score if only this resolved: `
      + `${c.projectedScoreIfOnlyThisResolved}/100 (${PROJECTION_LABEL})`);
    for (const s of c.evidenceNeeded)
      lines.push(`   ${s.step}. [${s.kind}] ${s.action || s.artifact}`
        + (s.acceptance ? ` Acceptance: ${s.acceptance}.` : ''));
    for (const b of c.blockers) lines.push(`   ! ${b}`);
  }
  lines.push('', 'Cumulative ladder (priority order):');
  for (const rung of plan.ladder)
    lines.push(`   after ${rung.afterResolving}: projected `
      + `${rung.projectedScoreIfEvidenceShowsIdentical}/100 `
      + `(${PROJECTION_LABEL}; remaining: `
      + `${rung.remainingComponents.join(', ') || 'none'})`);
  const req = plan.requestedScenario;
  if (req.assumedComponents.length)
    lines.push('', `What-if assuming [${req.assumedComponents.join(', ')}] `
      + `resolved: projected ${req.projectedScoreIfEvidenceShowsIdentical}`
      + `/100, range if no regression `
      + `[${req.projectedRangeIfNoRegression.join('..')}] `
      + `(${PROJECTION_LABEL}; actual remains ${req.actualScore}/100, `
      + `${req.actualVerdict})`);
  lines.push('', `Not proven: ${plan.notProven.join('; ')}.`);
  return lines.join('\n');
}

try {
  let diff; let label;
  if (has('recorded-real')) {
    const { source, restored } = recordedRealManifests();
    diff = semanticRecoveryDiff(source, restored);
    label = RECORDED_REAL_LABEL;
  } else if (one('diff')) {
    diff = JSON.parse(readFileSync(one('diff'), 'utf8'));
    label = 'operator diff file';
  } else if (one('source') && one('restored')) {
    const source = JSON.parse(readFileSync(one('source'), 'utf8'));
    const restored = JSON.parse(readFileSync(one('restored'), 'utf8'));
    if (one('target-kind')) restored.targetKind = one('target-kind');
    diff = semanticRecoveryDiff(source, restored);
    label = 'operator manifest diff';
  } else {
    console.error('usage: --recorded-real | --source before.json '
      + '--restored after.json | --diff diff.json [--assume a,b] [--text]');
    process.exit(2);
  }
  const assume = (one('assume') || '').split(',').map(s => s.trim())
    .filter(Boolean);
  const plan = remediationPlan(diff, { assumeComponents: assume });
  const check = remediationPlanOk(plan, diff);
  if (!check.ok) throw new Error(`plan self-check failed: ${check.reason}`);
  if (has('text')) console.log(renderText(label, plan));
  else console.log(JSON.stringify({ label, plan, planCheck: check }, null, 2));
} catch (e) {
  console.error(`recovery-remediation: ${e.message}`);
  process.exit(2);
}
