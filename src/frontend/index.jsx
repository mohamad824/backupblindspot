import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Code, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke, view } from '@forge/bridge';

const SCENARIOS = [
  ['covered-not-proven', 'Backup green, no drill → COVERED — RECOVERY NOT PROVEN'],
  ['marketplace-uncovered', 'Marketplace app data left behind → PARTIAL'],
  ['partial-coverage', 'Partial + unknown surfaces → PARTIAL'],
  ['dependency-blocked', 'No empty restore target → BLOCKED'],
  ['proven-by-drill', 'Fresh validated drill → RECOVERABLE'],
  ['scope-drift', 'Scope changed since drill → PARTIAL'],
  ['stale-drill', 'Drill 120d old → STALE-DRILL'],
  ['forged-evidence', 'Forged evidence → UNVERIFIED'],
  ['metadata-only', 'Metadata only, unsigned → UNVERIFIED'],
  ['incomplete-backup', 'Incomplete backup → PARTIAL'],
  ['expired-backup', 'Expired backup → PARTIAL'],
  ['unvalidated-restore', 'Restore unvalidated → PARTIAL'],
];
const statusAppearance = st => st === 'covered' || st === 'ready' || st === 'RECOVERABLE' ? 'success'
  : st === 'partial' || st === 'STALE-DRILL' ? 'inprogress'
  : st === 'uncovered' || st === 'blocked' || st === 'BLOCKED' ? 'removed' : 'moved';
const riskBar = score => '█'.repeat(Math.round(score / 10)) + '░'.repeat(10 - Math.round(score / 10));
const App = () => {
  const [moduleKey, setModuleKey] = useState('');
  const [result, setResult] = useState(null);
  const [chain, setChain] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { view.getContext().then(c => setModuleKey(c.moduleKey || '')); }, []);
  const run = async (key, payload) => { setBusy(true);
    try { setResult(await invoke(key, payload)); } finally { setBusy(false); } };
  const isPanel = moduleKey === 'backupblindspot-panel';
  return (
    <Stack space="space.200">
      <Heading size="large">BackupBlindspot</Heading>
      <Text>Your backup succeeded. What did it leave behind?</Text>
      <Text>Independent Backup Coverage &amp; Recovery Readiness Verification for Atlassian.
        Not a backup app. Not a restore tool. Not a monitoring dashboard.
        Backup success is not recovery proof.</Text>
      <Inline space="space.100">
        <Lozenge appearance="inprogress">Intelligence: Rovo · MCP · Teamwork Graph</Lozenge>
        <Lozenge appearance="moved">Control: two deterministic verdict machines</Lozenge>
        <Lozenge appearance="success">Trust: signed evidence + hash-chained receipt</Lozenge>
      </Inline>
      <Heading size="medium">Five questions</Heading>
      <Text>1. What is actually backed up? 2. What was left behind?
        3. What has no recovery dependency? 4. What has been restore-tested?
        5. What cannot be proven yet?</Text>
      <Button appearance="primary" isDisabled={busy} onClick={() => run('demo', { scenario: 'covered-not-proven' })}>
        Check backup coverage (Judge Demo)
      </Button>
      {!isPanel && (
        <Stack space="space.100">
          <Heading size="medium">Live inventory check (real Atlassian site)</Heading>
          <Text>Reads live Jira projects and Confluence spaces via official APIs (LIVE INVENTORY)
            and computes the scope fingerprint. Forge cannot access the Atlassian Backup
            Management API or list installed Marketplace apps, so backup/app-data status only
            ever arrives as signed connector evidence — without it the verdict is UNVERIFIED,
            never COVERED. Metadata alone never yields RECOVERABLE. Production connector keys must be enrolled by a site admin and bound to this tenant; record owners cannot self-enroll. Nonces are consumed atomically; replay with a different payload is rejected.</Text>
          <Button isDisabled={busy} onClick={() => run('liveCheck')}>Run live inventory check</Button>
          <Text>Signed-connector demo (labelled, not a real backup vendor): ephemeral Ed25519
            connector signs demo coverage + drill evidence, verified through the production
            signature/completeness gate against today's live inventory fingerprint.</Text>
          <Button isDisabled={busy} onClick={() => run('signedDemo')}>Run signed-connector demo (labelled)</Button>
          <Heading size="medium">Restore drill requests — read this first</Heading>
          <Text>Requesting a drill only posts a Jira comment (status: requested). BackupBlindspot
            does NOT run backups or restores and a request is NOT proof of recoverability.
            Only a fresh signed drill with validated contents and unchanged scope proves it.</Text>
          <Heading size="medium">Judge Demo Mode</Heading>
          <Text>Labelled DEMO-SCENARIO in UI and receipt. Click in any order.</Text>
          <Inline space="space.100">
            {SCENARIOS.map(([key, label]) => (
              <Button key={key} isDisabled={busy} onClick={() => run('demo', { scenario: key })}>{label}</Button>
            ))}
          </Inline>
          <Button isDisabled={busy} onClick={async () => setChain(await invoke('verifyChain', { recordId: 'BB-DEMO-JUDGE' }))}>
            Verify receipt chain
          </Button>
          {chain && chain.count !== undefined &&
            <Text>Receipt chain {chain.ok ? 'VERIFIED (integrity only — not source truth)' : 'BROKEN'}: {chain.count} receipt(s)</Text>}
        </Stack>
      )}
      {busy && <Spinner />}
      {result && (
        <Stack space="space.100">
          <SectionMessage appearance={result.recovery === 'RECOVERABLE' ? 'success' : 'warning'}
            title={`Coverage: ${result.coverage} · Recovery: ${result.recovery}`}>
            <Text>{result.overall} — proof level {result.proofLevel}/5.
              Coverage does not automatically mean recoverable.</Text>
            <Text>{result.passed}/{result.total} rules passed
              {result.failedRules?.length ? ` — failing: ${result.failedRules.join(', ')}` : ''}</Text>
          </SectionMessage>
          {result.answers && <Text>Backed up: {result.answers.backedUp.join(', ') || 'none proven'} ·
            Left behind: {result.answers.leftBehind.join(', ') || 'none'} ·
            Missing dependencies: {result.answers.missingDependencies.join(', ') || 'none'} ·
            Restore-tested: {result.answers.restoreTested.join('; ') || 'not proven'} ·
            Unproven: {result.answers.unproven.join(', ') || 'none'}</Text>}
          {result.rules?.map(r => <Text key={r.id}>{r.pass ? '✓' : '✗'} [{r.axis}] {r.id}: {r.detail}</Text>)}
          {result.modules && <Stack space="space.150">
            <Heading size="medium">Executive recovery dashboard</Heading>
            <Inline space="space.100">
              <Lozenge appearance={statusAppearance(result.coverage === 'COVERED' ? 'covered' : result.coverage.toLowerCase())}>
                Coverage {result.coverage}</Lozenge>
              <Lozenge appearance={statusAppearance(result.recovery)}>Recovery {result.recovery}</Lozenge>
              <Lozenge appearance="inprogress">Proof {result.proofLevel}/5</Lozenge>
              <Lozenge appearance={result.modules.businessImpact.riskScore >= 50 ? 'removed' : 'inprogress'}>
                Risk {result.modules.businessImpact.riskScore}/100</Lozenge>
            </Inline>
            <Text>Risk {riskBar(result.modules.businessImpact.riskScore)} {result.modules.businessImpact.statement}</Text>
            <Text>Tenant {result.modules.executiveDashboard.tenantId || 'unbound'} · Scope fingerprint {String(result.modules.executiveDashboard.fingerprint || 'none').slice(0, 16)}…</Text>
            <Heading size="small">Backup coverage matrix</Heading>
            <Inline space="space.100">
              {result.modules.coverageMatrix.map(m => (
                <Lozenge key={m.surface} appearance={statusAppearance(m.status)}>{m.surface}: {m.status}</Lozenge>
              ))}
            </Inline>
            <Heading size="small">Dependency impact graph</Heading>
            {result.modules.dependencyGraph.edges.map(([from, to]) => {
              const node = id => result.modules.dependencyGraph.nodes.find(n => n.id === id);
              return <Inline key={`${from}-${to}`} space="space.100">
                <Lozenge appearance={statusAppearance(node(from)?.state)}>{node(from)?.label}: {node(from)?.state}</Lozenge>
                <Text>→</Text>
                <Lozenge appearance={statusAppearance(node(to)?.state)}>{node(to)?.label}: {node(to)?.state}</Lozenge>
              </Inline>;
            })}
            <Heading size="small">12 modules</Heading>
            <Text>Inventory: {result.modules.inventory.projects.join(', ')} / {result.modules.inventory.spaces.join(', ')}</Text>
            <Text>Marketplace scanner: {result.modules.marketplaceScanner.status} — {result.modules.marketplaceScanner.note}</Text>
            <Text>Automation/config gap: {result.modules.automationConfigGap.map(m => `${m.surface}=${m.status}`).join(' · ')}</Text>
            <Text>Recovery feasibility: {result.modules.recoveryFeasibility.verdict}, blockers {result.modules.recoveryFeasibility.blockers.join(', ') || 'none'}</Text>
            <Text>Drill verification: {JSON.stringify(result.modules.drillVerification)}</Text>
            <Text>Retention/expiry: {JSON.stringify(result.modules.retentionExpiry)}</Text>
            <Text>Remediation planner: {result.modules.remediationPlanner.map(r => `#${r.priority} ${r.action} (${r.owner})`).join(' | ') || 'none'}</Text>
            <Text>Audit trust: {(result.audits || []).map(a => `${a.connectorId} (${a.trustLevel})`).join(', ') || 'no signed evidence accepted'}</Text>
          </Stack>}
          <Text>{result.graphContext}</Text>
          <Text>Receipt <Code>{result.receiptHash || 'none (refused checks write no receipt)'}</Code></Text>
        </Stack>
      )}
    </Stack>
  );
};
ForgeReconciler.render(<App />);
