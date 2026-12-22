import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Code, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Text, TextArea, Textfield } from '@forge/react';
import { invoke, view } from '@forge/bridge';

const SCENARIOS = [
  ['restore-succeeds-dependency-missing', '★ Start here: Restore OK, app/SSO/config missing → BLOCKED'],
  ['undeclared-dependency-candidate', 'Undeclared candidate dependencies inferred → PARTIAL'],
  ['covered-not-proven', 'Backup green, no drill'],
  ['marketplace-uncovered', 'Marketplace data left behind'],
  ['partial-coverage', 'Partial + unknown surfaces'],
  ['dependency-blocked', 'No empty restore target'],
  ['proven-by-drill', 'Fresh validated drill'],
  ['scope-drift', 'Scope changed since drill'],
  ['stale-drill', 'Drill 120 days old'],
  ['forged-evidence', 'Forged evidence'],
  ['metadata-only', 'Metadata only, unsigned'],
  ['incomplete-backup', 'Incomplete backup'],
  ['expired-backup', 'Expired backup'],
  ['unvalidated-restore', 'Restore unvalidated'],
  ['semantic-orphan', 'Semantic orphan after restore'],
];
const shortList = (items, n = 8) => !items?.length ? 'none'
  : items.slice(0, n).join(', ') + (items.length > n ? ` +${items.length - n} more` : '');
const statusAppearance = st => st === 'covered' || st === 'ready' || st === 'RECOVERABLE' ? 'success'
  : st === 'partial' || st === 'STALE-DRILL' ? 'inprogress'
  : st === 'uncovered' || st === 'blocked' || st === 'BLOCKED' ? 'removed' : 'moved';
const riskBar = score => '█'.repeat(Math.round(score / 10)) + '░'.repeat(10 - Math.round(score / 10));
const App = () => {
  const [moduleKey, setModuleKey] = useState('');
  const [result, setResult] = useState(null);
  const [chain, setChain] = useState(null);
  const [attestation, setAttestation] = useState(null);
  const [drift, setDrift] = useState(null);
  const [usage, setUsage] = useState(null);
  const [recoveryDiff, setRecoveryDiff] = useState(null);
  const [capture, setCapture] = useState(null);
  const [captureDiff, setCaptureDiff] = useState(null);
  const [busy, setBusy] = useState(false);
  const [alertKey, setAlertKey] = useState('KAN');
  const [registered, setRegistered] = useState(null);
  const [manifestJson, setManifestJson] = useState('');
  const [otherManifestJson, setOtherManifestJson] = useState('');
  const [inventoryJson, setInventoryJson] = useState('');
  const [inventoryStatus, setInventoryStatus] = useState(null);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [importChunk, setImportChunk] = useState('');
  const [importCount, setImportCount] = useState(0);
  const [rolePlanJson, setRolePlanJson] = useState('');
  const [roleReport, setRoleReport] = useState(null);
  const [userRegistry, setUserRegistry] = useState(null);
  const CHUNK = 3000;
  const manifestChunks = manifestJson
    ? Array.from({ length: Math.ceil(manifestJson.length / CHUNK) },
      (_, i) => manifestJson.slice(i * CHUNK, (i + 1) * CHUNK)) : [];
  const INVENTORY_20261221 = { complete: true,
    method: 'Operator inventory 21 Dec 2026: admin connected apps + known installs; automation none declared, IdP Atlassian Cloud native. Operator-declared, not API-verified.',
    items: [
      { id: 'app:backupblindspot', fields: { kind: 'marketplace-app', name: 'BackupBlindspot', status: 'installed' } },
      { id: 'app:freshmandate', fields: { kind: 'marketplace-app', name: 'FreshMandate', status: 'installed' } },
      { id: 'app:lastdayproof', fields: { kind: 'marketplace-app', name: 'LastDayProof', status: 'installed' } },
      { id: 'app:rewind-backups-jira', fields: { kind: 'marketplace-app', name: 'Rewind Backups for Jira', status: 'trial' } },
      { id: 'automation:none-declared', fields: { kind: 'automation', status: 'none-declared' } },
      { id: 'idp:atlassian-cloud', fields: { kind: 'idp', name: 'Atlassian Cloud native', status: 'active' } }] };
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
      <Inline space="space.100" shouldWrap>
        <Lozenge appearance="inprogress">Intelligence</Lozenge>
        <Lozenge appearance="moved">Control</Lozenge>
        <Lozenge appearance="success">Trust</Lozenge>
      </Inline>
      <Text>Intelligence: Rovo, MCP, Teamwork Graph. Control: two deterministic
        verdict machines. Trust: signed evidence, hash-chained receipt.</Text>
      <SectionMessage appearance="warning" title="Backup success ≠ Recovery proven">
        <Text>Two separate verdicts, never merged. COVERAGE asks: is every surface
          inside a fresh, complete backup? RECOVERY asks: has a restore into an
          empty target actually been executed, contents semantically validated,
          scope unchanged since? A green backup job, signed metadata, or an
          inventory snapshot can prove coverage at most — RECOVERABLE requires
          proof level 5/5: fresh signed drill + validated contents + unchanged
          scope fingerprint. Anything less reads RECOVERY NOT PROVEN. Real
          vendor restore: PROVEN 20 Dec 2026 via Rewind (deleted KAN-7
          restored as KAN-8; key not preserved, Created reset) — scoped to
          that one issue; it does not prove
          full-tenant, Confluence, clean-site, or app/automation/permission/
          IdP recovery, and no Atlassian Backup and Restore execution exists.
          The drills shown are labelled synthetic / live-inventory snapshot.
          Evidence: docs/REAL-EXPORT-RESTORE-BLINDSPOT.md.</Text>
      </SectionMessage>
      <Inline space="space.100" shouldWrap>
        <Lozenge appearance="success">Backup success: job ran</Lozenge>
        <Lozenge appearance="inprogress">Coverage: surfaces in backup</Lozenge>
        <Lozenge appearance="removed">Recovery: drill validated</Lozenge>
      </Inline>
      <Heading size="medium">Five questions</Heading>
      <Text>1. What is actually backed up? 2. What was left behind?
        3. What has no recovery dependency? 4. What has been restore-tested?
        5. What cannot be proven yet?</Text>
      <Text>Judge path (30 seconds): 1) Run the blindspot case below — restore succeeds,
        yet app/SSO/config do not come back, verdict COVERED / BLOCKED. 2) Compare with
        “Fresh validated drill” → RECOVERABLE. 3) Verify the receipt chain.</Text>
      <Button appearance="primary" isDisabled={busy} onClick={() => run('demo', { scenario: 'restore-succeeds-dependency-missing' })}>
        ★ Start here: restore OK, dependency missing (Judge Demo)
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
          <Text>Requesting a drill only creates a remediation issue when a project is
            given, otherwise posts a Jira comment (status: requested). BackupBlindspot
            does NOT run backups or restores and a request is NOT proof of recoverability.
            Only a fresh signed drill with validated contents and unchanged scope proves it.</Text>
          <Heading size="medium">Judge Demo Mode</Heading>
          <Text>Labelled DEMO-SCENARIO in UI and receipt. Click in any order.</Text>
          <Stack space="space.100">
            {SCENARIOS.map(([key, label]) => (
              <Button key={key} isDisabled={busy} onClick={() => run('demo', { scenario: key })}>{label}</Button>
            ))}
          </Stack>
          <Text>Alert project key for drift issues (register before creating drift):</Text>
          <Textfield value={alertKey} onChange={e => setAlertKey(e.target.value)} />
          <Button isDisabled={busy} onClick={async () => setRegistered(await invoke('registerRecord', { recordId: 'BB-LIVE-CHECK', alertProjectKey: alertKey }))}>
            Register live record with alert project
          </Button>
          {registered && <Text>Register: {JSON.stringify(registered)}</Text>}
          <Button isDisabled={busy} onClick={async () => setDrift(await invoke('monitor', { projectKey: alertKey }))}>
            Run evidence drift monitor
          </Button>
          <Button isDisabled={busy} onClick={async () => setDrift(await invoke('sendAlertTest', { projectKey: alertKey }))}>Send alert test issue</Button>
          {drift?.monitored && <Text>Drift monitor: {drift.monitored.map(m =>
            `${m.recordId} ${m.drift ? `${m.drift.transition} (${m.drift.from || 'baseline'} -> ${m.drift.to})` : m.error || ''} alert=${m.alert?.status || 'none'}`).join(' | ') || 'no records'} — {drift.note}</Text>}
          <Button isDisabled={busy} onClick={async () => setChain(await invoke('verifyChain', { recordId: 'BB-DEMO-JUDGE' }))}>
            Verify receipt chain
          </Button>
          <Button isDisabled={busy} onClick={async () => setUsage(await invoke('usageMetrics', {}))}>
            Sustained-use metrics (aggregate, demo counted separately)
          </Button>
          {usage?.usage && <Text>Usage: {usage.usage.productionChecks} production check(s) on {usage.usage.productionDays} day(s);
            {usage.usage.demoChecks} demo check(s) excluded. {usage.usage.note}</Text>}
          <Button isDisabled={busy} onClick={async () => setAttestation(await invoke('attestation', {}))}>
            Recovery Attestation Record (unsigned, sign outside Forge)
          </Button>
          {attestation?.attestation && <Text>Attestation {attestation.attestation.coverage} / {attestation.attestation.recovery},
            issued {attestation.attestation.issuedAt}, expires {attestation.attestation.expiresAt},
            hash {String(attestation.attestation.attestationHash).slice(0, 16)}… — {attestation.note}</Text>}
          <Heading size="medium">Semantic Recovery Diff — before vs after restore</Heading>
          <Text>A green restore can still mutate what it returns: priority
            Low → “Low (migrated)”, Done with Resolution Unresolved, page ids
            remapped, and permission/workflow/configuration/user/dependency
            registries the export never carried. The diff classifies every
            component IDENTICAL / CHANGED / MISSING / UNVERIFIED, scores
            Recovery Completeness (never 100 while anything is unverified,
            missing or changed), and binds it into a signed Recovery
            Evidence Certificate verifiable independently
            (connector/verify-recovery-certificate.mjs/.py). Shown here over
            the recorded-real fixture: documented 20 Dec 2026 blindspots
            (KAN-7→KAN-8 vendor restore, Data-transfer mutations), composite
            — not a live run, not new evidence. Pure clean/empty Atlassian
            tenant restore remains NOT PROVEN.</Text>
          <Button isDisabled={busy} onClick={async () => setRecoveryDiff(await invoke('semanticRecoveryDiff', {}))}>
            Run Semantic Recovery Diff (recorded-real fixture)
          </Button>
          {recoveryDiff?.diff && (
            <Stack space="space.100">
              <SectionMessage appearance="warning"
                title={`Recovery Completeness Score ${recoveryDiff.diff.score}/100 — ${recoveryDiff.diff.verdict}`}>
                <Text>{recoveryDiff.label}. {recoveryDiff.note}</Text>
              </SectionMessage>
              {recoveryDiff.diff.components.map(c => (
                <Text key={c.component}>{c.status === 'IDENTICAL' ? '✓' : '✗'} {c.component}
                  {' '}[{c.status}, weight {c.weight}, credit {c.credit}] {c.reason}
                  {c.changed?.length ? ` Changed: ${c.changed.map(x =>
                    `${x.id}${x.restoredId !== x.id ? ` → ${x.restoredId}` : ''} (${x.diffs.map(d =>
                      `${d.field}: ${d.before ?? '∅'} → ${d.after ?? '∅'} [${d.kind}]`).join('; ')})`).join(' | ')}` : ''}
                  {c.missing?.length ? ` Missing: ${c.missing.join(', ')}` : ''}
                  {c.extra?.length ? ` Extra: ${c.extra.join(', ')}` : ''}</Text>
              ))}
              {recoveryDiff.gapAnalysis?.ladder && (
                <Stack space="space.050">
                  <Heading size="small">Gap analysis — chase to the honest ceiling</Heading>
                  <Text>Base {recoveryDiff.gapAnalysis.ladder.baseScore}/100,
                    {' '}honest ceiling {recoveryDiff.gapAnalysis.ladder.honestCeiling}/100.
                    {' '}{recoveryDiff.gapAnalysis.ladder.ceilingNote}</Text>
                  {recoveryDiff.gapAnalysis.ladder.rungs.map(r => (
                    <Text key={r.rung}>{r.rung}: +{r.deltaPoints} pts
                      {' '}→ {r.projectedTotal}/100 PROJECTED — {r.action}</Text>
                  ))}
                  {Object.entries(recoveryDiff.gapAnalysis.residuals).map(([name, g]) => (
                    <Text key={name}>{name} residual: changed
                      {' '}{JSON.stringify(Object.fromEntries(Object.entries(g.changed).map(([k, v]) => [k, v.length])))},
                      {' '}missing {JSON.stringify(Object.fromEntries(Object.entries(g.missing).map(([k, v]) => [k, v.length])))},
                      {' '}extra {JSON.stringify(Object.fromEntries(Object.entries(g.extra).map(([k, v]) => [k, v.length])))}
                      {g.listsCapped ? ' (id lists capped at 50, counts exact)' : ''}</Text>
                  ))}
                </Stack>
              )}
              <Text>Recovery Evidence Certificate {String(recoveryDiff.certificate.certificateHash).slice(0, 16)}…
                {' '}target {recoveryDiff.certificate.targetKind}, productionEvidence=
                {String(recoveryDiff.certificate.productionEvidence)}, not proven:
                {' '}{recoveryDiff.certificate.notProven.join('; ')}. Signed with an
                ephemeral labelled examiner key (private key discarded).</Text>
              {recoveryDiff.verificationReportText && (
                <Stack space="space.050">
                  <Heading size="small">Item-level verification report export</Heading>
                  <Text>Every changed/missing/extra item named per component
                    (data, configuration, permission, workflow, user,
                    dependency), timestamped
                    {' '}{recoveryDiff.verificationReport.exportedAt},
                    item lists complete=
                    {String(recoveryDiff.verificationReport.itemListsComplete)}.
                    Copy the report below. App/system users stay hash-only;
                    score and verdict are unchanged by this export.</Text>
                  <TextArea value={recoveryDiff.verificationReportText}
                    onChange={() => {}} placeholder="Item-level verification report" />
                </Stack>
              )}
              {recoveryDiff.remediation && (
                <Stack space="space.100">
                  <Heading size="small">Recovery Remediation / What-If — PROJECTED — NOT PROVEN</Heading>
                  <Text>Actual score stays {recoveryDiff.remediation.actual.score}/100
                    ({recoveryDiff.remediation.actual.verdict});{' '}
                    {recoveryDiff.remediation.totalPointsAtStake} points are at stake.
                    Projected scores below assume the named evidence is obtained AND a
                    re-diff shows IDENTICAL — capturing a missing registry may instead
                    reveal changed/missing items. A projection is not evidence and never
                    changes the actual score or verdict.</Text>
                  {recoveryDiff.remediation.priorityOrder.map(name => {
                    const c = recoveryDiff.remediation.components
                      .find(x => x.component === name);
                    return (
                      <Text key={name}>#{c.priority} {c.component} [actual {c.actualStatus},
                        {' '}at stake {c.pointsAtStake} pts] projected if only this resolved:
                        {' '}{c.projectedScoreIfOnlyThisResolved}/100 (PROJECTED — NOT PROVEN).
                        {' '}Evidence needed: {c.evidenceNeeded.map(s =>
                          s.action || s.artifact).join(' ')}</Text>
                    );
                  })}
                  <Text>Cumulative ladder (priority order, PROJECTED — NOT PROVEN):{' '}
                    {recoveryDiff.remediation.ladder.map(r =>
                      `after ${r.afterResolving} ${r.projectedScoreIfEvidenceShowsIdentical}/100`)
                      .join(' → ')}. Even a projected 100 becomes actual only when a real
                    re-diff over captured evidence shows every component IDENTICAL, and a
                    manifest diff alone still does not prove a pure clean/empty Atlassian
                    tenant restore.</Text>
                </Stack>
              )}
            </Stack>
          )}
          <Heading size="medium">Live semantic capture — this site, as the app (asApp)</Heading>
          <Text>Capture this installation's semantic manifest live via official
            Jira/Confluence APIs as the app: data, configuration, permission,
            workflow, user, dependency. Install BackupBlindspot on the source
            site AND the target site — capture “source” in the source
            installation and “target” in the target installation (a Forge app
            cannot read another tenant), or capture both roles here for a
            before/after restore into this same site. Scopes read:jira-user + manage:jira-configuration added for permission/user registries and project workflow statuses; workflow capture is project workflow status structure per issue type via /rest/api/3/project/KEY/statuses (plus status items) only — the global workflow registry, workflow schemes/assignments, transitions, validators, conditions and post-functions are not captured, so workflow IDENTICAL covers that scope only; a
            component the held scopes cannot read fails closed present:false
            with the failure named and diffs as UNVERIFIED, never identical;
            dependency stays UNVERIFIED without an operator inventory
            (Marketplace apps/automation/IdP cannot be listed). Content and
            account ids are hashed. Capture is not a backup or restore and
            does not by itself prove recovery.</Text>
          <Heading size="small">Operator dependency inventory (this installation)</Heading>
          <Text>Forge cannot list Marketplace apps, automation or IdP. Declare
            them here per installation; saved in app storage and used by every
            capture on this site. Operator-declared, not API-verified. The
            21 Dec 2026 preset (BackupBlindspot, FreshMandate, LastDayProof,
            Rewind trial, automation none-declared, Atlassian Cloud IdP) plus
            the API-observed application-role item reads dependency 7.</Text>
          <TextArea value={inventoryJson} onChange={e => setInventoryJson(e.target.value)}
            placeholder="Operator inventory JSON {complete, method, items[]}" />
          <Inline space="space.100" shouldWrap>
            <Button isDisabled={busy} onClick={() => setInventoryJson(JSON.stringify(INVENTORY_20261221))}>
              Fill 21 Dec 2026 inventory preset (6 operator items)
            </Button>
            <Button isDisabled={busy} onClick={async () => setInventoryStatus(
              await invoke('saveOperatorInventory', { inventory: inventoryJson }))}>
              Save inventory for this installation
            </Button>
            <Button isDisabled={busy} onClick={async () => { const r =
              await invoke('getOperatorInventory', {});
              if (r.inventory) setInventoryJson(JSON.stringify(r.inventory));
              setInventoryStatus(r); }}>
              Load saved inventory
            </Button>
          </Inline>
          {inventoryStatus && <Text>Inventory: {JSON.stringify(inventoryStatus)}</Text>}
          <Inline space="space.100" shouldWrap>
            <Button isDisabled={busy} onClick={async () => { setBusy(true);
              try { const r=await invoke('semanticCapture', { role: 'source', includeManifest: true, operatorDependencies: inventoryJson ? JSON.parse(inventoryJson) : undefined }); setCapture(r); if(r.compact) setManifestJson(JSON.stringify(r.compact)); }
              finally { setBusy(false); } }}>
              Capture source manifest (this site, asApp)
            </Button>
            <Button isDisabled={busy} onClick={async () => { setBusy(true);
              try { const r=await invoke('semanticCapture', { role: 'target', includeManifest: true, operatorDependencies: inventoryJson ? JSON.parse(inventoryJson) : undefined }); setCapture(r); if(r.compact) setManifestJson(JSON.stringify(r.compact)); }
              finally { setBusy(false); } }}>
              Capture target manifest (this site, asApp)
            </Button>
            <Button isDisabled={busy} onClick={async () => { setBusy(true);
              try { setCaptureDiff(await invoke('semanticCaptureDiff', {})); }
              finally { setBusy(false); } }}>
              Diff stored source vs target captures
            </Button>
          </Inline>
          <Text>Cross-tenant diff: UI Kit has no file download/upload and
            clipboard can be blocked, so transfer the compact manifest as
            numbered 3,000-character chunks. Export: after capture, read
            chunk 1..N below one at a time. Import: on the other site,
            paste each chunk and press Append chunk in order, then diff.
            Reassembly is exact; incomplete JSON is refused.</Text>
          {manifestChunks.length > 0 && (
            <Stack space="space.050">
              <Text>Export chunk {Math.min(chunkIndex + 1, manifestChunks.length)}
                {' '}of {manifestChunks.length} ({manifestJson.length} chars total)</Text>
              <TextArea value={manifestChunks[Math.min(chunkIndex, manifestChunks.length - 1)]}
                onChange={() => {}} placeholder="Export chunk" />
              <Inline space="space.100" shouldWrap>
                <Button isDisabled={chunkIndex <= 0}
                  onClick={() => setChunkIndex(chunkIndex - 1)}>Previous chunk</Button>
                <Button isDisabled={chunkIndex >= manifestChunks.length - 1}
                  onClick={() => setChunkIndex(chunkIndex + 1)}>Next chunk</Button>
              </Inline>
            </Stack>
          )}
          <TextArea value={importChunk} onChange={e => setImportChunk(e.target.value)}
            placeholder="Paste one import chunk here, then Append chunk" />
          <Inline space="space.100" shouldWrap>
            <Button isDisabled={!importChunk} onClick={() => {
              setOtherManifestJson(otherManifestJson + importChunk.replace(/\r?\n$/, ''));
              setImportCount(importCount + 1); setImportChunk(''); }}>
              Append chunk
            </Button>
            <Button onClick={() => { setOtherManifestJson(''); setImportCount(0); }}>
              Clear imported manifest
            </Button>
          </Inline>
          <Text>Imported so far: {importCount} chunk(s), {otherManifestJson.length} chars.
            {' '}{otherManifestJson ? (() => { try { JSON.parse(otherManifestJson);
              return 'JSON complete — ready to diff.'; }
              catch { return 'JSON not complete yet — keep appending chunks.'; } })() : ''}</Text>
          <TextArea value={manifestJson} onChange={e => setManifestJson(e.target.value)} placeholder="This site manifest JSON (filled after capture)" />
          <TextArea value={otherManifestJson} onChange={e => setOtherManifestJson(e.target.value)} placeholder="Other site manifest JSON" />
          <Button isDisabled={busy} onClick={async () => { setBusy(true);
            try { setCaptureDiff(await invoke('semanticCaptureDiff', { sourceCompact: JSON.parse(otherManifestJson), targetCompact: JSON.parse(manifestJson) })); }
            catch(e) { setCaptureDiff({ error: String(e.message || e) }); }
            finally { setBusy(false); } }}>
            Diff compact other-source vs this-target (cross-tenant)
          </Button>

          <Heading size="medium">Operator permission remediation — 260 app-holder grants</Heading>
          <Text>Live diff 22 Dec 2026: 90.3/100 RECOVERY PARTIALLY
            PROVEN, above 90 (ladder 51.1 raw restore, 87.2 after the
            260 app-holder grants landed live — 10 assignments, all
            HTTP 200 — then 89, then 90.3 after user alignment:
            Attester provisioned, 8 empty extra groups deleted).
            Data credit 0.7813, configuration IDENTICAL, permission
            credit 0.99, workflow IDENTICAL 22/22 (project statuses only; global workflow registry, transitions, validators, conditions and post-functions are not captured), user credit 0.7054,
            dependency IDENTICAL; certificate 80663adc. Full-tenant
            verdict is PARTIALLY PROVEN, not RECOVERABLE; honest
            ceiling 93.7/100 (page-ID remap + issue created reset).
            The narrow PRV1/PRV drill stays separately RECOVERABLE
            — PROVEN BY DRILL. To repeat this
            remediation: export the
            role-assignment plan in the SOURCE installation, carry the JSON
            here to the TARGET, test ONE holder in ONE space, and apply all
            only after the re-read proves the exact principal + role landed
            with the unique 26-operation set. The source plan carries every
            pattern candidate (live: 4 holders); the target classifies
            candidates by operation set (an assignment row can exist
            without its operation grants — proven live) and grants only
            candidates whose operation set is missing in every target
            space — that missing set must be exactly 2, or apply refuses. Apply runs as you: you must hold permission
            to manage roles in the space. Fail-closed: first failure stops,
            no substitute holder, no hash normalization. Plan JSON contains
            principal ids — operator only, do not publish it.</Text>
          <TextArea value={rolePlanJson} onChange={e => setRolePlanJson(e.target.value)}
            placeholder="Space role plan JSON (exported in the source installation)" />
          <Inline space="space.100" shouldWrap>
            <Button isDisabled={busy} onClick={async () => { setBusy(true);
              try { const r = await invoke('exportSpaceRolePlan', {});
                if (r.planJson) setRolePlanJson(r.planJson); setRoleReport(r); }
              finally { setBusy(false); } }}>
              Export space role plan (source site)
            </Button>
            <Button isDisabled={busy || !rolePlanJson} onClick={async () => { setBusy(true);
              try { setRoleReport(await invoke('applySpaceRolePlan',
                { plan: rolePlanJson, mode: 'test-one' })); }
              finally { setBusy(false); } }}>
              Test one holder in one space (target site)
            </Button>
            <Button isDisabled={busy || !rolePlanJson} onClick={async () => { setBusy(true);
              try { setRoleReport(await invoke('applySpaceRolePlan',
                { plan: rolePlanJson, mode: 'all' })); }
              finally { setBusy(false); } }}>
              Apply all missing app-holder assignments (after test passes)
            </Button>
          </Inline>
          <Inline space="space.100" shouldWrap>
            <Button isDisabled={busy} onClick={async () => { setBusy(true);
              try { setUserRegistry(await invoke('exportUserRegistry', {})); }
              finally { setBusy(false); } }}>
              Export user registry (this site, operator-only)
            </Button>
          </Inline>
          {userRegistry?.error && <Text>User registry refused: {userRegistry.error}</Text>}
          {userRegistry?.users && (
            <Stack space="space.050">
              <Text>User registry this site: {userRegistry.count} user(s),
                {' '}by type {JSON.stringify(userRegistry.byType)}. {userRegistry.note}</Text>
              {userRegistry.users.map(u => (
                <Text key={u.userHash}>{String(u.userHash).slice(0, 12)}… {u.displayName}
                  {' '}[{u.accountType}, active={String(u.active)},
                  {' '}emailVisible={String(u.emailVisible)}]</Text>
              ))}
            </Stack>
          )}
          {roleReport?.error && <Text>Permission remediation refused: {roleReport.error}</Text>}
          {roleReport?.plan && <Text>Plan exported: {roleReport.candidateCount} candidate
            app holder(s), {roleReport.plan.spaces.length} space(s), plan hash
            {' '}{String(roleReport.plan.planHash).slice(0, 16)}… {roleReport.note}</Text>}
          {roleReport?.report && (
            <Stack space="space.050">
              <Text>Remediation {roleReport.report.mode}: applied {roleReport.report.applied},
                {' '}missing before {roleReport.report.missingBefore} (missing
                holders {(roleReport.report.missingCandidateHashes || []).length},
                already-existing holders
                {' '}{(roleReport.report.existingCandidateHashes || []).length}),
                already present
                {' '}{roleReport.report.alreadyPresent}
                {roleReport.report.remainingMissing != null
                  ? `, remaining missing ${roleReport.report.remainingMissing}` : ''}.
                {' '}{roleReport.note}</Text>
              {roleReport.report.attempts.map((a, i) => (
                <Text key={i}>{a.verified ? '✓' : '✗'} {a.spaceKey} holder
                  {' '}{String(a.principalHash).slice(0, 12)}… role {a.roleId} HTTP
                  {' '}{a.httpStatus}, permissions {a.permissionCountBefore}
                  {a.permissionCountAfter != null ? ` → ${a.permissionCountAfter}` : ''}
                  {a.error ? ` — ${a.error}` : ''}</Text>
              ))}
              {roleReport.report.deadEnd &&
                <Text>Dead-end (fail-closed): {roleReport.report.deadEnd}</Text>}
            </Stack>
          )}
          {capture?.error && <Text>Capture refused: {capture.error}</Text>}
          {capture?.summary && (
            <Stack space="space.050">
              <Text>Captured {capture.role} manifest {String(capture.summary.manifestHash).slice(0, 16)}…
                {' '}at {capture.summary.capturedAt}, liveCapture={String(capture.summary.liveCapture)},
                {' '}complete={String(capture.summary.complete)}, stored={String(capture.stored)}
                {capture.storeNote ? ` (${capture.storeNote})` : ''}. {capture.note}</Text>
              {capture.summary.components.map(c => (
                <Text key={c.component}>{c.present ? '✓' : '✗'} {c.component}
                  {' '}[{c.present ? `present, ${c.count} item(s)` : 'present:false — UNVERIFIED in any diff'}]
                  {c.failure ? ` — ${c.failure}` : ''}</Text>
              ))}
            </Stack>
          )}
          {captureDiff?.error && <Text>Capture diff refused: {captureDiff.error}</Text>}
          {captureDiff?.diff && (
            <Stack space="space.050">
              <SectionMessage appearance="warning"
                title={`Live capture diff score ${captureDiff.diff.score}/100 — ${captureDiff.diff.verdict}`}>
                <Text>{captureDiff.pairSource}; sameTenant={String(captureDiff.sameTenant)}.
                  {' '}{captureDiff.note}</Text>
              </SectionMessage>
              {captureDiff.diff.components.map(c => (
                <Text key={c.component}>{c.status === 'IDENTICAL' ? '✓' : '✗'} {c.component}
                  {' '}[{c.status}, weight {c.weight}, credit {c.credit}] {c.reason}</Text>
              ))}
              {captureDiff.gapAnalysis?.ladder && (
                <Stack space="space.050">
                  <Heading size="small">Gap analysis — chase to the honest ceiling</Heading>
                  <Text>Base {captureDiff.gapAnalysis.ladder.baseScore}/100,
                    {' '}honest ceiling {captureDiff.gapAnalysis.ladder.honestCeiling}/100.
                    {' '}{captureDiff.gapAnalysis.ladder.ceilingNote}</Text>
                  {captureDiff.gapAnalysis.ladder.rungs.map(r => (
                    <Text key={r.rung}>{r.rung}: +{r.deltaPoints} pts
                      {' '}→ {r.projectedTotal}/100 PROJECTED — {r.action}</Text>
                  ))}
                </Stack>
              )}
              <Text>Recovery Evidence Certificate {String(captureDiff.certificate.certificateHash).slice(0, 16)}…
                {' '}target {captureDiff.certificate.targetKind}, productionEvidence=
                {String(captureDiff.certificate.productionEvidence)} (ephemeral examiner
                key, private key discarded).</Text>
              {captureDiff.verificationReportText && (
                <Stack space="space.050">
                  <Heading size="small">Item-level verification report export</Heading>
                  <Text>Every changed/missing/extra item named per component
                    (data, configuration, permission, workflow, user,
                    dependency), permission residual schemes/rows named,
                    user registry of this installation merged in (app users
                    hash-only), timestamped
                    {' '}{captureDiff.verificationReport.exportedAt},
                    item lists complete=
                    {String(captureDiff.verificationReport.itemListsComplete)}.
                    Copy the report below.</Text>
                  <TextArea value={captureDiff.verificationReportText}
                    onChange={() => {}} placeholder="Item-level verification report" />
                </Stack>
              )}
            </Stack>
          )}
          {chain && (chain.count !== undefined || chain.error) &&
            <Text>Receipt chain {chain.ok ? 'VERIFIED (integrity only — not source truth)' : 'NOT VERIFIED'}: {chain.count ?? 0} receipt(s){chain.error ? ` — ${chain.error}` : ''}{chain.seededDemoReceipt ? ' (first labelled DEMO-SCENARIO receipt written and read back)' : ''}</Text>}
        </Stack>
      )}
      {busy && <Spinner />}
      {result && (
        <Stack space="space.100">
          <SectionMessage appearance={result.provenance?.isDemo ? 'error' : 'info'}
            title={result.provenance?.label || 'PRODUCTION — live inventory + signed evidence gate'}>
            <Text>{result.provenance?.warning || 'Live site inventory. Backup/drill claims count only when signed by an admin-enrolled connector.'}</Text>
          </SectionMessage>
          <SectionMessage appearance={result.recovery === 'RECOVERABLE' && !result.provenance?.isDemo ? 'success' : 'warning'}
            title={`Coverage: ${result.coverage} · Recovery: ${result.recovery}`}>
            <Text>{result.overall} — proof level {result.proofLevel}/5.
              Coverage does not automatically mean recoverable.</Text>
            <Text>Backup success (job ran) ≠ coverage (every surface inside the backup)
              ≠ recovery proven (empty-target drill restored, contents semantically
              validated, scope unchanged). {result.recovery === 'RECOVERABLE'
                ? 'This result reached proof 5/5.'
                : `Recovery is NOT PROVEN at proof ${result.proofLevel}/5, whatever the backup job reported.`}</Text>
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
            <Inline space="space.100" shouldWrap>
              <Lozenge appearance={statusAppearance(result.coverage === 'COVERED' ? 'covered' : result.coverage.toLowerCase())}>{result.coverage}</Lozenge>
              <Lozenge appearance={statusAppearance(result.recovery)}>{result.recovery}</Lozenge>
              <Lozenge appearance="inprogress">Proof {result.proofLevel}/5</Lozenge>
              <Lozenge appearance={result.modules.businessImpact.riskScore >= 50 ? 'removed' : 'inprogress'}>
                Risk {result.modules.businessImpact.riskScore}/100</Lozenge>
            </Inline>
            <Text>Risk {riskBar(result.modules.businessImpact.riskScore)} {result.modules.businessImpact.statement}</Text>
            <Text>Tenant {result.modules.executiveDashboard.tenantId || 'unbound'} · Scope fingerprint {String(result.modules.executiveDashboard.fingerprint || 'none').slice(0, 16)}…</Text>
            <Heading size="small">Backup coverage matrix</Heading>
            <Stack space="space.050">
              {result.modules.coverageMatrix.map(m => (
                <Inline key={m.surface} space="space.100" shouldWrap>
                  <Lozenge appearance={statusAppearance(m.status)}>{m.status}</Lozenge>
                  <Text>{m.surface}</Text>
                </Inline>
              ))}
            </Stack>
            <Heading size="small">Recovery dependency graph (signed evidence)</Heading>
            <Text>{result.modules.dependencyGraph.source}. Forge cannot fully auto-discover external
              databases, IdPs, APIs or installed Marketplace apps (no enumeration API/scope);
              the graph arrives as signed connector evidence, blocked/unverified status
              propagates through requires edges, and undeclared candidates inferred from
              visible traces downgrade readiness below.</Text>
            {result.modules.dependencyGraph.recoveryOrder?.length > 0 &&
              <Text>Recovery order: {result.modules.dependencyGraph.recoveryOrder.join(' → ')}</Text>}
            {result.modules.dependencyGraph.edges.map(([from, to]) => {
              const node = id => result.modules.dependencyGraph.nodes.find(n => n.id === id);
              return <Text key={`${from}-${to}`}>{node(from)?.label} ({node(from)?.state})
                {' → '}{node(to)?.label} ({node(to)?.state})</Text>;
            })}
            <Heading size="small">Candidate dependencies (inferred, undeclared)</Heading>
            <Text>Full auto-discovery is impossible from Forge: there is no API or scope to
              enumerate installed Marketplace apps, IdP/SSO configuration, registered
              webhooks, automation rules, or external databases/APIs. BackupBlindspot
              instead infers CANDIDATES from traces visible in ordinary content —
              external links, Jira remote links, non-native Confluence macros, app
              entity-property namespaces, webhook/automation targets, identity/database
              hints. Candidates are unverified until declared in signed dependency
              evidence; finding none is not proof none exist.</Text>
            <Text>Candidate scan: {result.candidateScan?.status || 'not-run'}
              {result.candidateScan ? ` — ${result.candidateScan.scannedSignals} signal(s), ${result.candidateScan.matchedDeclared} matched declared node(s). ${result.candidateScan.note}` : ''}</Text>
            {(result.candidateDependencies || []).length === 0
              ? <Text>No undeclared candidate dependencies inferred from visible traces.</Text>
              : result.candidateDependencies.map(c => (
                <Text key={c.id}>⚠ {c.label} [{c.type}, {c.confidence} confidence, {c.occurrences} trace(s):
                  {' '}{c.evidence.map(e => `${e.kind} via ${e.source} ×${e.count}`).join(', ')}]
                  {' '}— undeclared, unverified; declare it in signed dependency evidence.</Text>))}
            <Heading size="small">13 modules</Heading>
            <Text>Inventory ({result.modules.inventory.status}): {result.modules.inventory.projects.length} Jira projects
              [{shortList(result.modules.inventory.projects)}], {result.modules.inventory.spaces.length} Confluence
              spaces [{shortList(result.modules.inventory.spaces)}]</Text>
            <Text>Marketplace scanner: {result.modules.marketplaceScanner.status} — {result.modules.marketplaceScanner.note}</Text>
            <Text>Automation/config gap: {result.modules.automationConfigGap.map(m => `${m.surface}=${m.status}`).join(' · ')}</Text>
            <Text>Evidence reconciliation: {result.modules.evidenceReconciliation.status}
              {result.modules.evidenceReconciliation.discrepancies.length > 0
                ? ` — discrepancies: ${result.modules.evidenceReconciliation.discrepancies.map(d => d.id).join(', ')}`
                : result.modules.evidenceReconciliation.unverified.length > 0
                  ? ` — unverified: ${result.modules.evidenceReconciliation.unverified.join(', ')}` : ' — live inventory, signed evidence and drill agree'}</Text>
            <Text>Recovery feasibility: {result.modules.recoveryFeasibility.verdict}, blockers {result.modules.recoveryFeasibility.blockers.join(', ') || 'none'}</Text>
            <Text>Drill verification: {JSON.stringify(result.modules.drillVerification)}</Text>
            <Text>Semantic restore validation: {result.modules.drillVerification.validation?.semantic
              ? `${result.modules.drillVerification.validation.semantic.ok ? 'PASS' : 'FAIL'} — ${result.modules.drillVerification.validation.semantic.checks.filter(c => c.pass).length}/${result.modules.drillVerification.validation.semantic.checks.length} referential checks, ${result.modules.drillVerification.validation.semantic.violationCount} violations`
              : 'not proven (no semantic detail in drill evidence)'}</Text>
            <Text>Semantic Recovery Diff: {result.modules.drillVerification.semanticRecoveryDiff
              ? `score ${result.modules.drillVerification.semanticRecoveryDiff.score}/100, complete=${result.modules.drillVerification.semanticRecoveryDiff.complete}, unverified=[${(result.modules.drillVerification.semanticRecoveryDiff.unverifiedComponents || []).join(', ')}] (before/after diff in signed drill evidence; never 100 over unverified/missing/changed)`
              : 'not carried by drill evidence (before/after diff unproven)'}</Text>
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
