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
  const connectors = read('docs/CONNECTORS.md');
  const manifest = read('manifest.yml'); const index = read('src/index.js');
  const integration = read('docs/ATLASSIAN-INTEGRATION.md');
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
  // CONNECTORS provenance section must carry current version/test claim and
  // the live-tenant snapshot provenance, not a superseded round's figures.
  if (!connectors.includes(`v${pkg.version}`) ||
      (testClaims[0] && !connectors.includes(`${testClaims[0]}/${testClaims[0]} tests`)) ||
      !connectors.includes('live-tenant-snapshot') ||
      !connectors.includes('productionEvidence = false'))
    problems.push('CONNECTORS provenance section stale or live-tenant snapshot missing');
  // request_restore_drill also creates a remediation issue when projectKey
  // is given; no surface may describe it as comment-only.
  for (const [name, text] of [['manifest.yml', manifest], ['src/index.js', index],
      ['src/frontend/index.jsx', frontend]])
    if (/only posts a Jira comment/i.test(text))
      problems.push(`${name} understates request_restore_drill as comment-only`);
  for (const [name, text] of [['manifest.yml', manifest], ['src/index.js', index]])
    if (!/remediation issue/i.test(text))
      problems.push(`${name} missing request_restore_drill remediation-issue path`);
  // AUDIT round-3 section keeps round-3 figures; later state belongs above.
  const round3 = audit.split('## Round 3')[1] || '';
  if (testClaims[0] && round3.includes(`${testClaims[0]}/${testClaims[0]}`))
    problems.push('AUDIT-REPORT round-3 section mixes in current test claim');
  if (round3.includes(`v${pkg.version}`))
    problems.push('AUDIT-REPORT round-3 section mixes in current version');
  // Integration proof matrix must keep its key proven/not-proven claims.
  for (const claim of ['25 Jira projects, 12 Confluence spaces',
      'tools/list` = exactly 4 tools', 'check_backup_coverage',
      'explain_blindspot', 'list_uncovered_surfaces',
      'request_restore_drill', 'Teamwork Graph', 'Receipt chain VERIFIED',
      'Semantic Restore Validator', 'Recovery Attestation Record',
      'Evidence Drift Monitor', 'Real vendor/Atlassian restore',
      'productionEvidence=false', `production v${pkg.version}`])
    if (!integration.includes(claim))
      problems.push(`ATLASSIAN-INTEGRATION missing claim: ${claim}`);
  if (!readme.includes('docs/ATLASSIAN-INTEGRATION.md'))
    problems.push('README does not link docs/ATLASSIAN-INTEGRATION.md');
  // Blindspot case must stay documented with its honest label + verdict:
  // restore succeeds yet app/SSO/config missing = COVERED / BLOCKED,
  // DEMO-SCENARIO signed demo, never a vendor restore claim.
  const evidence = read('docs/EVIDENCE.md');
  // Final demo video (22 Dec 2026) must stay synced on current surfaces;
  // the 19 Dec 2026 v3 link may remain only in dated history (EVIDENCE/AUDIT).
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence], ['AUDIT-REPORT', audit]])
    if (!text.includes('https://youtu.be/EsVnLO6ZqGs')) problems.push(`${name} missing final demo video link`);
  if (readme.includes('https://youtu.be/WkrM4BC6R7s'))
    problems.push('README still carries the superseded 19 Dec demo video link');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['ATLASSIAN-INTEGRATION', integration]])
    for (const claim of ['restore-succeeds-dependency-missing', 'COVERED / BLOCKED'])
      if (!text.includes(claim))
        problems.push(`${name} missing blindspot-case claim: ${claim}`);
  if (!/restore-succeeds-dependency-missing[\s\S]{0,400}DEMO-SCENARIO/.test(readme) ||
      !/not a vendor\/Atlassian restore/i.test(readme))
    problems.push('README blindspot case lost its DEMO-SCENARIO / not-vendor label');
  // Vendor restore honesty boundary (Rewind KAN-7→KAN-8, scoped) must stay explicit
  // in UI + restore-evidence doc, with the operator runbook reachable.
  const restoreEvidence = read('docs/RESTORE-EVIDENCE.md');
  const externalValidation = read('docs/EXTERNAL-VALIDATION.md');
  if (!/vendor restore: PROVEN 20 Dec 2026 via Rewind \(deleted KAN-7/.test(frontend))
    problems.push('frontend lost explicit Rewind KAN-7→KAN-8 vendor restore statement');
  if (!restoreEvidence.includes(`production v${pkg.version}`) ||
      !/NOT PROVEN|not proven/i.test(restoreEvidence) ||
      !/operator runbook/i.test(restoreEvidence))
    problems.push('RESTORE-EVIDENCE stale version or missing NOT PROVEN / operator runbook');
  for (const [name, text] of [['README', readme], ['ATLASSIAN-INTEGRATION', integration],
      ['RESTORE-EVIDENCE', restoreEvidence], ['CONNECTORS', connectors]]) {
    const versions = [...text.matchAll(/production v(\d+\.\d+\.\d+)/gi)].map(m => m[1]);
    if (versions.some(v => v !== pkg.version && v !== '6.8.0'))
      problems.push(`${name} carries stale production version(s): ${[...new Set(versions)].join(',')}`);
  }
  // Semantic Recovery Diff claims must stay explicit + honest everywhere.
  const diffDoc = read('docs/SEMANTIC-RECOVERY-DIFF.md');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['ATLASSIAN-INTEGRATION', integration], ['CONNECTORS', connectors],
      ['SEMANTIC-RECOVERY-DIFF', diffDoc]])
    for (const claim of ['Semantic Recovery Diff', 'Recovery Completeness Score',
        'NOT PROVEN'])
      if (!text.includes(claim))
        problems.push(`${name} missing semantic-recovery-diff claim: ${claim}`);
  if (!readme.includes('score 25/100') || !diffDoc.includes('25/100') ||
      !/recorded-real/i.test(readme) || !/not a live run/i.test(diffDoc))
    problems.push('recorded-real fixture label/score missing or relabelled');
  if (!frontend.includes('Semantic Recovery Diff'))
    problems.push('frontend lost Semantic Recovery Diff panel');
  // Recovery Remediation projections must stay labelled PROJECTED — NOT
  // PROVEN with the actual 25/100 verdict restated, everywhere they appear.
  const remediationDoc = read('docs/RECOVERY-REMEDIATION.md');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['SEMANTIC-RECOVERY-DIFF', diffDoc],
      ['RECOVERY-REMEDIATION', remediationDoc]])
    for (const claim of ['Recovery Remediation', 'PROJECTED — NOT PROVEN',
        '25/100', 'RECOVERY NOT PROVEN'])
      if (!text.includes(claim))
        problems.push(`${name} missing remediation honesty claim: ${claim}`);
  if (!frontend.includes('PROJECTED — NOT PROVEN') ||
      !frontend.includes('Actual score stays'))
    problems.push('frontend remediation section lost PROJECTED — NOT PROVEN / actual-score label');
  if (!remediationDoc.includes(`production v${pkg.version}`))
    problems.push('RECOVERY-REMEDIATION lost deployed production version');
  if (!externalValidation.includes(`"version": "${pkg.version}"`))
    problems.push('EXTERNAL-VALIDATION expected check:docs version stale');
  // One-command external validation pack must stay documented with its
  // honest boundary: self-declared identity, never a verified org, and
  // other-organization validation still NOT proven.
  for (const claim of ['connector/external-validation.mjs',
      'connector/verify-external-validation.mjs', 'self-declared',
      'identityVerified', 'NOT proven',
      'Other-organization validation is NOT proven by this report alone'])
    if (!externalValidation.includes(claim))
      problems.push(`EXTERNAL-VALIDATION missing external-validation-pack claim: ${claim}`);
  // Automated empty-target capture must stay documented with its boundary:
  // API-captured pre-state, owner declarations never defaulted, restore
  // itself still NOT PROVEN.
  const emptyDoc = read('docs/EMPTY-TENANT-DRILL.md');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['EMPTY-TENANT-DRILL', emptyDoc]])
    for (const claim of ['capture-empty-target.mjs', 'NOT PROVEN'])
      if (!text.includes(claim))
        problems.push(`${name} missing automated-capture claim: ${claim}`);
  if (!/never defaulted|assesses UNVERIFIED/.test(readme + emptyDoc))
    problems.push('automated capture lost owner-declaration UNVERIFIED boundary');
  // Consolidated tenant-trial record must stay linked and keep its honest
  // boundary: brand-new mzul7734 install proven but seeded/not empty,
  // pure empty-tenant restore NOT PROVEN, failures published beside passes.
  const tenantTrial = read('docs/TENANT-TRIAL-EVIDENCE.md');
  if (!readme.includes('docs/TENANT-TRIAL-EVIDENCE.md'))
    problems.push('README does not link docs/TENANT-TRIAL-EVIDENCE.md');
  for (const claim of ['mzul7734.atlassian.net',
      '9c7b759c-f6e8-4e4b-95c9-f3364fb81f3d', 'KAN-1', 'KAN-7 → KAN-8',
      'SRT2', 'SVS2', 'Semantic Restore Validator', '25/100',
      'COVERED / BLOCKED', 'Failed and passed results',
      'Pure clean/empty Atlassian tenant restore',
      'NOT PROVEN', `production v${pkg.version}`])
    if (!tenantTrial.includes(claim))
      problems.push(`TENANT-TRIAL-EVIDENCE missing claim: ${claim}`);
  if (!/brand-new but not empty|brand-new site \+ clean-site install proven; empty-tenant/.test(tenantTrial))
    problems.push('TENANT-TRIAL-EVIDENCE lost brand-new-but-not-empty boundary');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['TENANT-TRIAL-EVIDENCE', tenantTrial], ['frontend', frontend]])
    if (/KAN-7 \+ KAN-8|two-issue vendor|two Jira issues/.test(text))
      problems.push(`${name} regressed to two-issue KAN-7+KAN-8 claim (truth: deleted KAN-7 restored as KAN-8)`);
  // Forge asApp semantic capture must stay wired + honestly labelled:
  // resolvers present, no live-capture claim before deploy/invocation,
  // and the capture doc keeps the NOT PROVEN boundary.
  const captureDoc = read('docs/SEMANTIC-MANIFEST-CAPTURE.md');
  for (const [name, text] of [['README', readme],
      ['SEMANTIC-MANIFEST-CAPTURE', captureDoc], ['frontend', frontend]])
    for (const claim of ['semanticCapture', 'asApp'])
      if (!text.includes(claim))
        problems.push(`${name} missing Forge semantic capture claim: ${claim}`);
  if (!index.includes("resolver.define('semanticCapture'") ||
      !index.includes("resolver.define('semanticCaptureDiff'"))
    problems.push('index lost semanticCapture/semanticCaptureDiff resolvers');
  if (!/no live capture is claimed/i.test(captureDoc) ||
      !captureDoc.includes('NOT PROVEN'))
    problems.push('SEMANTIC-MANIFEST-CAPTURE lost no-live-claim boundary');
  // Realistic-tenant replica must stay labelled + bounded everywhere.
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence]])
    for (const claim of ['realistic-tenant', '72.1', '91.0',
        'verify-realistic-tenant.py', 'NOT live evidence'])
      if (!text.includes(claim))
        problems.push(`${name} missing realistic-tenant claim: ${claim}`);
  // Judge one-screen summary must stay present + complete in README.
  for (const claim of ['Latest evidence (22 Dec 2026)', '90.3/100 RECOVERY PARTIALLY PROVEN', 'ceiling 93.7', 'production **v6.8.0**', '307/307',
      'freshmandate-restore-20261221', '4/4 projects, 25/25 work items',
      '5/5 spaces, 23/23 pages', '904e5fcf', '2dbad318',
      'data 64, configuration 101, permission 585',
      '51.1/100', '66.4/100', '72.1 → 91.0',
      'npm run verify:evidence', 'verify-evidence-bundle.mjs',
      'd263b48f', 'bfbfe038', 'KAN-11', 'Playwright e2e 7/7',
      'RECOVERY NOT PROVEN', 'workflow IDENTICAL 22/22'])
    if (!readme.includes(claim))
      problems.push(`README latest-evidence summary missing claim: ${claim}`);
  // Restore adversarial suite + Bruno must stay wired in docs and CI.
  const testing = read('docs/TESTING.md');
  const workflow = read('.github/workflows/audit.yml');
  for (const claim of ['test:adversarial', 'test:bruno',
      'restore-adversarial-suite'])
    if (!testing.includes(claim) || !workflow.includes(claim.split('-')[0] === 'restore' ? 'test:adversarial' : claim))
      problems.push(`TESTING/CI missing restore-suite claim: ${claim}`);
  if (!readme.includes('Restore adversarial suite'))
    problems.push('README missing restore adversarial suite summary');
  // Version naming must stay explicit: Forge production app version
  // (Atlassian numbering, major 6) is not the package/source version.
  // Dated production v<pkg> claims are historical deployment records.
  if (!readme.includes('Forge production app version 6.8.0') ||
      !readme.includes(`package/source version ${pkg.version}`) ||
      !testing.includes('Audit checklist (21 Dec 2026)'))
    problems.push('version-naming distinction or 21 Dec audit table missing');
  const fullTenant = read('docs/FULL-TENANT-PROVEN-PATH.md');
  for (const claim of ['70.2/100', '419a36e6', 'e51d6f4e', '5be832d0',
      'RECOVERY NOT PROVEN', 'PROJECTED — NOT PROVEN', '94.8', '90.3/100', '93.7',
      '4 Jan 2027', 'role-assignments'])
    if (!fullTenant.includes(claim) || !readme.includes('70.2/100'))
      problems.push(`FULL-TENANT-PROVEN-PATH/README missing claim: ${claim}`);
  // Item-level verification export must stay documented + wired.
  const itemExport = read('src/item-level-export.js');
  if (!readme.includes('Item-level verification report') ||
      !evidence.includes('Item-level verification report') ||
      !frontend.includes('Item-level verification report export') ||
      !itemExport.includes('itemListsComplete'))
    problems.push('item-level verification report export missing from README/EVIDENCE/UI/module');
  // Workflow IDENTICAL is project-status scope only: every surface that
  // states the current workflow result must also state what capture does
  // NOT cover (global registry / transitions / validators / conditions /
  // post-functions), and the stale pre-fix honest-boundary bullet
  // (workflow API capture UNVERIFIED as current state) must not return.
  const judge = read('docs/JUDGE-EVIDENCE-PACK.md');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['JUDGE-EVIDENCE-PACK', judge], ['frontend', frontend],
      ['manifest.yml', manifest],
      ['SEMANTIC-MANIFEST-CAPTURE', captureDoc]])
    for (const frag of ['global workflow registry', 'transitions',
        'validators', 'conditions', 'post-functions', 'not captured'])
      if (!text.toLowerCase().replace(/\s+/g, ' ').includes(frag))
        problems.push(`${name} missing workflow scope limit: ${frag}`);
  if (readme.includes('**Honest boundary:** RECOVERY NOT PROVEN. Workflow API capture'))
    problems.push('README stale honest-boundary bullet (pre-fix workflow UNVERIFIED as current)');

  // Recorded live 90.3 bundle: latest certificate/counts/labels must agree
  // across README, JUDGE pack, EVIDENCE, FULL-TENANT, checklist and the
  // bundle itself; the stale permission wording and a shipped-screenshot
  // or shipped-raw-manifest claim must not return.
  const recordedBundle = JSON.parse(read('docs/recorded-live-90-3/bundle.json'));
  const recordedReadme = read('docs/recorded-live-90-3/README.md');
  const checklist = read('docs/VERIFICATION-CHECKLIST-20261222.md');
  if (recordedBundle.sourceLabel !== 'recorded-live-export' ||
      recordedBundle.certificate?.hashPrefix !== '437aca17' ||
      recordedBundle.exportedAt !== '2026-12-21T23:55:16.618Z' ||
      recordedBundle.itemLevelExport?.itemListsComplete !== true ||
      recordedBundle.rawManifests?.included !== false ||
      recordedBundle.rawManifests?.fabricated !== false ||
      recordedBundle.screenshot90_3?.status !== 'pending-browser-video' ||
      recordedBundle.score !== 90.3 || recordedBundle.honestCeiling !== 93.7)
    problems.push('recorded-live bundle labels/certificate/score drifted');
  const permComp = (recordedBundle.components || [])
    .find(c => c.component === 'permission');
  if (permComp?.counts?.identical !== 712 || permComp?.counts?.changed !== 3 ||
      permComp?.counts?.missing !== 0 || permComp?.counts?.extra !== 0 ||
      !(permComp?.changedResiduals || []).includes('KAN Simplified Permission Scheme') ||
      !(permComp?.changedResiduals || []).includes('SAM1 Simplified Permission Scheme') ||
      !(permComp?.changedResiduals || []).includes('SRT2 Simplified Permission Scheme'))
    problems.push('recorded-live permission counts/residuals drifted');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['JUDGE-EVIDENCE-PACK', judge], ['FULL-TENANT-PROVEN-PATH', fullTenant],
      ['VERIFICATION-CHECKLIST', checklist],
      ['recorded-live README', recordedReadme]])
    for (const claim of ['437aca17', 'recorded-live-export',
        '2026-12-21T23:55:16.618Z', 'pending-browser-video'])
      if (!text.includes(claim))
        problems.push(`${name} missing recorded-live claim: ${claim}`);
  for (const [name, text] of [['JUDGE-EVIDENCE-PACK', judge],
      ['VERIFICATION-CHECKLIST', checklist]])
    if (/710 identical, 4 changed, 1 missing, 1 extra(?!.*superseded)/.test(text) &&
        !text.includes('712 identical, 3 changed, 0 missing, 0 extra'))
      problems.push(`${name} regressed to stale permission 710/4/1/1 as current`);
  if (!judge.includes('712 identical, 3 changed, 0 missing, 0 extra') ||
      !judge.includes('KAN Simplified Permission Scheme') ||
      !judge.includes('87.2-rung'))
    problems.push('JUDGE item 8 / manifest reconciliation regressed');

  // Final-state pin (22 Dec 2026, deploy completed): production v6.8.0
  // deployed 22 Dec 2026, installations major 6 Up-to-date, and the UI
  // workflow-boundary wording (commit 490d751) is now deployed. Every
  // current-state surface must carry the same latest numbers; v6.7.0 may
  // appear only as labelled history, and the undeployed / revoked-token /
  // skipped-deploy wording must never return as the current state.
  const auditDoc = audit;
  const provenScope = read('docs/proven-scope-drill/README.md');
  for (const [name, text] of [['README', readme], ['EVIDENCE', evidence],
      ['JUDGE-EVIDENCE-PACK', judge], ['TESTING', testing],
      ['ATLASSIAN-INTEGRATION', integration], ['AUDIT-REPORT', auditDoc],
      ['EXTERNAL-VALIDATION', externalValidation]])
    for (const claim of ['307/307', '90.3', '93.7', '437aca17',
        'itemListsComplete', 'pending-browser-video', '490d751',
        'v6.8.0', 'deployed 22 Dec 2026', 'major 6 Up-to-date'])
      if (!text.includes(claim))
        problems.push(`${name} missing final-state claim: ${claim}`);
  for (const [name, text] of [['README', readme], ['TESTING', testing],
      ['ATLASSIAN-INTEGRATION', integration], ['AUDIT-REPORT', auditDoc],
      ['EXTERNAL-VALIDATION', externalValidation]])
    if (!text.includes('verify:recorded-live'))
      problems.push(`${name} missing verify:recorded-live command`);
  const currentSurfaces = [['README', readme], ['EVIDENCE', evidence],
      ['JUDGE-EVIDENCE-PACK', judge], ['TESTING', testing],
      ['ATLASSIAN-INTEGRATION', integration], ['AUDIT-REPORT', auditDoc],
      ['EXTERNAL-VALIDATION', externalValidation],
      ['FULL-TENANT-PROVEN-PATH', fullTenant],
      ['VERIFICATION-CHECKLIST', checklist],
      ['SEMANTIC-RECOVERY-DIFF', diffDoc],
      ['recorded-live README', recordedReadme]];
  for (const [name, text] of currentSurfaces) {
    const flat = text.replace(/\s+/g, ' ');
    if (!text.includes('v6.8.0') ||
        !/490d751[^.]{0,240}(now deployed|deployed 22 Dec 2026)/.test(flat) ||
        !flat.includes('major 6 Up-to-date'))
      problems.push(`${name} lost deployed-v6.8.0 / 490d751-now-deployed / major-6-Up-to-date state`);
    if (/490d751[^.]{0,300}not yet deployed|not yet deployed[^.]{0,300}490d751/.test(flat) ||
        /token (was )?revoked/.test(flat) ||
        /skip (the )?deploy|deploy skipped/.test(flat) ||
        /production remains \*\*v6\.7\.0/.test(flat) ||
        /(current (state|status|score|live|production)|production remains)[^.]{0,80}v6\.7\.0/i.test(flat))
      problems.push(`${name} regressed to undeployed-490d751 / revoked-token / skipped-deploy / v6.7.0-as-current`);
    for (const m of text.matchAll(/6\.7\.0/g)) {
      const window = text.slice(Math.max(0, m.index - 200), m.index + 200);
      if (!/historical/i.test(window))
        problems.push(`${name} carries unlabelled v6.7.0 (must be labelled historical)`);
    }
  }
  if (/reports 267\/267|Current state 21 Dec 2026:[^\n]*267/.test(externalValidation + auditDoc))
    problems.push('stale 267/267 presented as current/expected');
  if (/semantic diff remains \*\*69\.5/.test(provenScope) ||
      !provenScope.includes('90.3/100') || !/historical/i.test(provenScope))
    problems.push('proven-scope drill README regressed to 69.5 as current full-tenant state');
  if (!integration.includes('Current state (22 Dec 2026)') ||
      !auditDoc.includes('Current state (22 Dec 2026)'))
    problems.push('integration/audit current-state header regressed');
  return { ok: problems.length === 0, problems, version: pkg.version,
    testClaim: testClaims[0] || null, screenshots: shots.length };
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const r = checkConsistency(process.argv[2] || process.cwd());
  console.log(JSON.stringify(r, null, 2));
  if (!r.ok) process.exit(1);
}
