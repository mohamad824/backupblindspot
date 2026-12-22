# Atlassian integration — proof matrix

**Current state (22 Dec 2026):** production **v6.8.0** (deployed 22 Dec 2026, installations major 6 Up-to-date), tests
**307/307**, live full-tenant diff **90.3/100 RECOVERY PARTIALLY
PROVEN**, honest ceiling **93.7** (not RECOVERABLE); recorded live
export `2026-12-21T23:55:16.618Z`, certificate `437aca17…`,
`itemListsComplete=true`, bundle `docs/recorded-live-90-3/bundle.json`,
recompute with `npm run verify:recorded-live`; screenshot 90.3
pending-browser-video. Workflow IDENTICAL 22/22 is project workflow
status structure per issue type only — the global workflow registry,
workflow schemes/assignments, transitions, validators, conditions and
post-functions are not captured. The workflow-boundary wording in the
UI source (commit `490d751`) is **now deployed** in production
**v6.8.0** (deployed 22 Dec 2026, installations major 6 Up-to-date,
same major as historical v6.7.0).
Historical rungs 51.1 / 87.2 / 89.0 are labelled history below/in
EVIDENCE, not the current verdict. The matrix below was first written
19 Dec 2026; dated figures in it are that day's record.

One page for a judge/verifier: every Atlassian surface BackupBlindspot
claims, how it is wired, what was actually observed live, and what is
**not** proven. Detail and history: `docs/EVIDENCE.md`,
`docs/CONNECTORS.md`, `docs/RESTORE-EVIDENCE.md`,
`docs/EXTERNAL-VALIDATION.md`. App ID (manifest.yml):
`f972ab98-d394-4a4d-8b8b-2ac83a7b32a3`, production v3.16.0 /
development v3.8.0, policy v5, 23 rules, 13 modules, tests then
267/267 (historical 19 Dec record; current suite 307/307, above).

## Surfaces declared in manifest.yml

| Surface | Module | Wiring |
|---|---|---|
| Jira global page + issue panel | `jira:globalPage`, `jira:issuePanel` | UI Kit (`src/frontend/index.jsx`) → Forge resolver (`src/index.js`) |
| Rovo agent | `rovo:agent` (`backupblindspot-agent`) | 4 actions, conversation starters, prompt forbids inventing backup status |
| Rovo skill | `rovo:skill` (`skills/backup-coverage/SKILL.md`) | Same 4 tools; no recordId → default live check, never ask for an id first |
| External MCP | `rovo:mcp` (`backupblindspot-mcp`) | Same 4 actions as MCP tools (below) |
| Drift monitor | `scheduledTrigger` (daily) | `index.scheduledDriftMonitor`, asApp inventory + Teamwork Graph |
| Actions | `action` × 4 | `check_backup_coverage`, `explain_blindspot`, `list_uncovered_surfaces` (GET), `request_restore_drill` (CREATE — requests only: remediation issue when `projectKey` is given, otherwise a Jira comment on `issueKey`; never runs backup/restore) |

Scopes (19): `read:chat:rovo`, `read:jira-work`, `read:jira-user`, `manage:jira-configuration`, `read:workflow:jira`, `read:status:jira`, `write:jira-work`,
Confluence content/space/page/search reads, `storage:app`, and Teamwork
Graph reads (`read:graph:user:atlassian`, `read:graph:team:atlassian`,
`read:graph:issue:jira`, `read:graph:page:confluence`,
`read:graph:goal:atlassian`). No egress to non-Atlassian hosts is
declared; Forge cannot read Atlassian Backup Management and cannot list
installed Marketplace apps — those surfaces arrive only as signed
connector evidence, never claimed live.

## Proven live (observed 19 Dec 2026, production installation)

- **Live inventory — 25 Jira projects, 12 Confluence spaces** on
  one-atlas-h3p9x.atlassian.net, read in the production UI via official
  APIs (`src/inventory.js`: Jira `/rest/api/3/project/search` exhaustive
  pagination; Confluence `/wiki/api/v2/spaces` cursor pagination, v1
  fallback). Incomplete pagination fails closed (`partial`/`unavailable`,
  never `ok`). With no signed evidence the verdict was honestly
  **Coverage UNVERIFIED / Recovery UNVERIFIED** — inventory alone never
  yields COVERED, let alone RECOVERABLE. The same 25/12 counts are the
  input of the committed live-tenant snapshot drill
  (`docs/live-tenant-snapshot/`).
- **Rovo agent live**: answered “Are we actually recoverable?” by calling
  `check_backup_coverage` (default `BB-LIVE-CHECK` live site check) and
  reporting UNVERIFIED / UNVERIFIED, coverage ≠ recoverable, metadata is
  not proof. Action principal is read from
  `context.principal.accountId`, never from model-supplied inputs.
- **Authenticated external MCP `tools/list` = exactly 4 tools**:
  `check_backup_coverage`, `explain_blindspot`,
  `list_uncovered_surfaces`, `request_restore_drill`. Root cause of the
  earlier empty consent site picker: the per-installation admin toggle
  “Expose tools to MCP-compatible apps” is off by default; it was
  Enabled for the production installation (Jira + Confluence, single
  setting), then OAuth via Dynamic Client Registration (DCR) succeeded
  and `initialize` + `tools/list` returned the 4 manifest tools. No
  token/code is recorded in this repo.
- **Receipt chain VERIFIED (integrity only)**: 1 receipt at the v3.1
  live check, 2 receipts at the v3.3 UI check. Hash-chained, atomic
  child-claim append with read-back verification (`src/receipt-store.js`);
  an empty chain is NOT verified. A receipt proves integrity/order of
  checks, not source truth.
- **Teamwork Graph**: `src/teamwork-graph.js` queries
  `atlassianUserInTeams` + `atlassianUserGoalsAndProjects` via
  `api.asUser().requestTeamworkGraph` (asApp in the scheduled monitor),
  with an echo field and edge-shape validation; unreadable graph
  fail-closes the `graph_owner_linked` rule instead of guessing an
  owner. Owner team/goal context is returned in every Rovo/MCP result
  as `graphContext`.
- **Distribution**: Sharing with anyone; installation link regenerated
  and click-tested (Get BackupBlindspot / By M Zul, Jira + Confluence,
  Get app not clicked). The signed link lives only in the submission
  draft, never in this public repo. Terms of Service URL saved in the
  Developer Console distribution controls (persisted after reload).

## Re-verified without a browser (19 Dec 2026 evening)

- `npm test` → **267/267 pass then** (historical; current suite
  307/307) (engine verdicts, adversarial evidence,
  receipt concurrency/fork/orphan, nonce anti-replay, Rovo principal,
  semantic validator, attestation key binding, drift alert kinds,
  dependency-graph scope reconciliation, live-tenant snapshot).
- `npm run check:docs` → `ok:true` (version 3.11.0, test claim 132,
  3 distinct screenshots; guards this file's key claims too).
- MCP endpoint live and OAuth-protected: unauthenticated
  `POST https://mcp.atlassian.com/forge/f972ab98-d394-4a4d-8b8b-2ac83a7b32a3`
  (`tools/list`) → **HTTP 401** `{"error":"invalid_token"}` with
  `WWW-Authenticate` pointing at
  `https://mcp.atlassian.com/.well-known/oauth-protected-resource/forge/f972ab98-d394-4a4d-8b8b-2ac83a7b32a3`;
  that metadata returns the resource URL, an Atlassian authorization
  server, bearer-header method, and `scopes_supported` (Atlassian's
  default set, broader than the manifest scopes — stated, not hidden).
  Authenticated `tools/list` was proven earlier the same day (above);
  it needs an OAuth consent step, so it is not re-run headlessly and
  not re-claimed from the 401.
- Independent evidence verifiers (Node + Python, no shared engine code):
  `docs/drill-evidence-v2/` → `ok:true` in both;
  `docs/live-tenant-snapshot/` → `ok:false`
  “semantic restore validation not ok” in both (authentic signature,
  recovery NOT proven — by design).
- Static checks: `node --check` clean on all `src/`, `connector/`,
  `test/` JS; manifest declares all modules above and the same 4 tool
  keys across agent, skill, MCP, and action modules.
- `forge lint` could **not** be re-run in this environment
  (`NOT_LOGGED_IN`; no Forge credentials are kept here). Lint-clean was
  last recorded at the v3.9.0 production deploy; it is not re-claimed
  from this check.

## Semantic validation, attestation, drift (in the engine, tested)

- **Semantic Restore Validator** (`src/core/semantic-validator.js`):
  per-check referential integrity (issue→project, page→space,
  attachment→issue, permission-scheme/workflow/status registries,
  metadata completeness, duplicate keys). Missing required references
  are violations; absent registries/collections are `checked=false`
  and fail closed; boolean-only claims are rejected.
- **Recovery Attestation Record** (`src/core/attestation.js`,
  `connector/sign-attestation.mjs`): portable examination record signed
  outside Forge; verifier identity bound to keyId + SHA-256 key
  fingerprint inside the signed body; wrong-key presentation rejected
  by the engine and both independent verifiers. Evidence of an
  examination, not a guarantee of recovery.
- **Evidence Drift Monitor** (`src/core/drift-monitor.js`): per-kind
  alerts with severity (verdict-downgrade / evidence-expired critical,
  new-critical-failure / scope-drift high, evidence-expiring ≤7d
  warning), per-kind dedupe, on demand and daily via
  `scheduledTrigger`. **First scheduled execution observed
  2026-12-20T20:38:33Z** in production Forge logs
  (`scheduled-drift-monitor {"monitored":0,"alerts":0,"errors":0}` —
  execution proven, no monitored record/alert claimed from that run).
  Earlier history (superseded): re-checked 20 Dec 2026, `forge logs`
  returned `NOT_LOGGED_IN` from that environment. Repo-only
  observability fixes from that audit (structured per-run `console.log`,
  settable `alertProjectKey`, per-record error isolation,
  `timeoutSeconds: 300`) were deployed 20 Dec 2026 21:53 WIB as
  production v3.16.0; `forge logs` returned no drift-monitor lines
  before/after that deploy, and the first scheduled execution was
  observed later at 2026-12-20T20:38:33Z (monitored 0).
- **Signed dependency graph + reconciliation**: typed nodes, requires
  edges, blocked/unverified propagation, cycle detection, topological
  recovery order, declared scope reconciled exactly against live
  inventory; RECOVERABLE requires live inventory, signed
  coverage/dependency evidence, and the signed drill to agree.
- **Blindspot case** (Judge Demo `restore-succeeds-dependency-missing`,
  DEMO-SCENARIO signed demo evidence, production v3.16.0 deployed 19 Dec 2026 includes it): backup complete, all 8 surfaces covered, signed drill
  restored + semantically validated inside RTO/RPO with unchanged scope
  and clean reconciliation — every ordinary restore check passes — yet
  the Marketplace app install/configuration and external IdP/SSO admin
  path are blocked in the signed dependency graph and the automation
  webhook/API configuration is unverified, so the verdict is
  **COVERED / BLOCKED** (19/23), never RECOVERABLE. The identical setup
  with dependencies ready is RECOVERABLE 23/23. Adversarial tests in
  `test/blindspot-case.test.js` (forgery without re-signing rejected,
  edge-omission hiding still downgrades, self-declared ready cannot
  override, receipt tamper-evident). This proves the verdict machine
  catches the case when dependency evidence is supplied; it is NOT a
  vendor/Atlassian restore (below).

## Vendor restore proven (scoped) + honestly NOT proven

- **Real vendor/Atlassian restore — vendor PROVEN 20 Dec 2026 via Rewind**: the permanently deleted Jira issue KAN-7 was restored through the
  vendor as KAN-8 and verified present (summary/status/priority/reporter
  preserved; key not preserved, Created reset). Blindspot scope:
  one-issue vendor restore does not prove full-tenant recovery,
  Confluence restore, pure clean-site restore, or app/automation/
  permission/IdP dependencies (docs/REAL-EXPORT-RESTORE-BLINDSPOT.md).
  Atlassian Backup and Restore execution itself remains not run; Forge
  has no Backup Management API. The
  drill evidence that exists is a labelled **synthetic** export drill
  (v2, `ok:true`) and a **live-tenant inventory snapshot** drill
  (25/12 counts, semantic fail-closed, `productionEvidence=false`).
  Neither is a vendor/Atlassian restore; the bundle-origin guard
  rejects relabelling either as one. Operator runbook:
  `docs/RESTORE-EVIDENCE.md`.
- Other-organization validation (protocol in
  `docs/EXTERNAL-VALIDATION.md`).
- First scheduled drift-monitor execution; sustained use (claimed only
  after 7 distinct production-check days).
- Backup/app-data status read live from Atlassian — impossible from
  Forge today; signed connector evidence is the only path, and no real
  vendor connector has been run for this submission.

Backup success ≠ recovery proven. Coverage COVERED never automatically
means RECOVERABLE; only a fresh signed restore drill with validated
contents, met RTO/RPO, ready dependencies, reconciled scope, and
unchanged scope fingerprint yields RECOVERABLE (proof 5/5).

## Semantic Recovery Diff (20 Dec 2026)
- **Semantic Recovery Diff** (`src/core/semantic-recovery-diff.js`):
  before/after manifest diff per component (data/configuration/permission/
  workflow/user/dependency) — IDENTICAL/CHANGED/MISSING/UNVERIFIED,
  semantic field diffs, weighted Recovery Completeness Score never 100
  over changed/missing/unverified, hash-chained signed Recovery Evidence
  Certificate with independent Node+Python verifiers. UI panel over the
  recorded-real fixture (score 25/100, RECOVERY NOT PROVEN); engine gate
  over diff summaries in signed drill evidence; drill harness embedding.
  Pure clean/empty Atlassian tenant restore remains NOT PROVEN.
  Detail: docs/SEMANTIC-RECOVERY-DIFF.md.
