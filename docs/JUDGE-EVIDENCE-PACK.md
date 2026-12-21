# Judge Evidence Pack — BackupBlindspot

Audit 22 Dec 2026 against an external review checklist. Production
v6.4.0; live cross-tenant diff **87.2/100 — RECOVERY PARTIALLY
PROVEN**, Recovery Evidence Certificate `5b6bde21…`. Scope: one real
source tenant (`freshmandate.atlassian.net`) restored to one real
initially-empty target tenant
(`freshmandate-restore-20261221.atlassian.net`), plus a separate
narrow operator drill (PRV1/PRV, RECOVERABLE — PROVEN BY DRILL).
**No 100-tenant claim is made**; a "74/100 tenants" figure in the
reviewer's screenshot is their example format, not our result.

Status key: **PROVEN** = artefact exists and is verifiable in this
repo or was printed by the live app; **PARTIAL** = evidence exists
but incomplete or aggregate-only; **MISSING** = not captured, named
honestly with the exact capture still needed.

## Checklist per tenant (8 items)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Screenshot before backup | **MISSING** | `docs/screenshots/` holds three distinct demo-state UI captures (19 Dec), not a before-backup tenant state. Needed captures listed below. |
| 2 | Backup manifest | **PROVEN** | Semantic manifests captured live in-app: source `d1c71d59…` (2026-12-21T14:22:34Z, 118,799 chars / 40 chunks; data 64, configuration 101, permission 715, workflow 22, user 41, dependency 7), target `89713b4a…` (2026-12-21T14:22:28Z; data 60, configuration 101, permission 715, workflow 22, user 52, dependency 7). Format: `docs/SEMANTIC-MANIFEST-CAPTURE.md`; earlier bundle `docs/EVIDENCE-BUNDLE-20261221.json`. |
| 3 | Checksum / hash | **PROVEN** | Manifest fingerprints above; certificate `5b6bde21…`; evidence bundle canonical SHA-256 recomputed by `node connector/verify-evidence-bundle.mjs` (ok:true, tamper breaks checksum); proven-scope bundle checksum in `docs/proven-scope-drill/`. |
| 4 | Restore execution log | **PARTIAL** | Recorded in `docs/EVIDENCE.md` + `docs/EMPTY-TENANT-DRILL.md`: Data transfer plans `RESTORE-20261221-JIRA` Complete 07:21 WIB (4/4 projects, 25/25 work items, 96.8 KB attachments) and `RESTORE-20261221-CONFLUENCE` Complete 07:26 WIB (5/5 spaces, 23/23 pages, 128 KB). No raw Atlassian plan-export file is in the repo; the log is operator-recorded, not a vendor artefact. |
| 5 | Screenshot after restore | **MISSING** | Same gap as item 1. Needed captures listed below. |
| 6 | Object counts before/after | **PROVEN** | Restore counts: Jira 4/4 projects, 25/25 issues; Confluence 5/5 spaces, 23/23 pages. Final capture counts source→target: data 64→60, configuration 101→101, permission 715→715, workflow 22→22, user 41→52, dependency 7→7. |
| 7 | Integrity check result | **PROVEN** | Semantic Recovery Diff printed by the app: 87.2/100 PARTIALLY PROVEN, complete, zero UNVERIFIED. Configuration IDENTICAL 101/101, workflow IDENTICAL 22/22, dependency IDENTICAL 7/7, permission 0.99 near-identical (710 identical, 3 changed, 2 missing, 2 extra — not labelled IDENTICAL), data 0.75, user 0.4904. Verifiers: `npm run verify:evidence` (4 verifiers, tamper rejected). |
| 8 | Objects that failed to recover | **PARTIAL** | Aggregate list from the diff (below). Item-level names for every missing/extra object were not all exported from the UI; categories and counts are exact, individual identities are hashed in manifests. |

### Failed / changed objects (item 8 detail, from the 87.2 diff)

- **Data** (37 identical, 22 changed, 5 missing, 1 extra): 22
  Confluence pages restored under new page IDs (identityMap pairs,
  half credit — content present, identity changed); 5 missing and
  1 extra data items remain unnamed at item level in exported
  evidence.
- **Permission** (710 identical, 3 changed, 2 missing, 2 extra):
  after operator remediation landed all 260 app-holder grants
  (10 assignments, HTTP 200), a small residue differs.
- **User** (24 identical, 3 changed, 14 missing, 25 extra): app/
  system accounts and target provisioning differ; this is the
  largest remaining gap.
- **Configuration, workflow, dependency**: nothing missing —
  IDENTICAL.

## Test matrix (6 tests)

| Test | Status | Evidence |
|---|---|---|
| Backup Jira export succeeds | **PROVEN** | 20 Dec real export (SRT2/SVS2 CSV) + 21 Dec Data transfer Jira plan Complete, 25/25 work items. Detail `docs/REAL-EXPORT-RESTORE-BLINDSPOT.md`. |
| Backup Confluence export succeeds | **PROVEN** | 20 Dec SRT2 HTML zip / SVS2 zip + 21 Dec Confluence plan Complete, 23/23 pages. |
| Restore Jira to target | **PROVEN** | Initially-empty target: 4/4 projects, 25/25 issues verified in target; board SRT2 shows SRT2-1..3. |
| Restore Confluence pages/structure | **PROVEN** | 5/5 spaces, 23/23 pages; page identity changed (22 ID remaps) — structure present, IDs not preserved. |
| Cross-tenant restore | **PROVEN** | freshmandate → freshmandate-restore-20261221, different tenants, plus earlier freshmandate → one-atlas-h3p9x (4 plans Complete, 7/7 issues, 2/2 spaces). |
| Restore verification (content matches source) | **PARTIAL** | Content-level semantic diff: 87.2/100, three components IDENTICAL, permission 0.99. Not a full match: data 0.75 and user 0.4904 remain changed — which is the product's finding, not a hidden failure. Status SUCCESS was never trusted alone; every score above comes from re-capture and diff of restored content. |

## Screenshots still needed (browser capture list)

1. Source tenant before-state: Jira project list + Confluence space
   list on freshmandate.atlassian.net (labelled current state, not
   the original pre-backup moment — that moment was not captured).
2. Target tenant after-state: same lists on
   freshmandate-restore-20261221.atlassian.net.
3. BackupBlindspot diff result screen showing 87.2/100 PARTIALLY
   PROVEN with per-component credits and certificate.
4. Data transfer plan history screens (Jira + Confluence Complete)
   if Atlassian still shows them.

## Honest bounds

Full-tenant verdict is **PARTIALLY PROVEN, not RECOVERABLE**;
ceiling ~94.8/100 (page-ID remap, issue `created` reset). The
narrow PRV1/PRV drill is separately **RECOVERABLE — PROVEN BY
DRILL** (100/100, 23/23 rules, RTO 19 ms / RPO 5 ms on a small
operator dataset). One tenant pair, operator-run, non-production;
no other-organisation validation.

## Synthetic 100-tenant drill (separate from real tenant evidence)

Deterministic labelled-synthetic datasets (`connector/hundred-tenant-drill.mjs`,
seed 20261222, report `docs/hundred-tenant-drill/report.json`,
`productionEvidence: false`) — **not 100 real Atlassian tenants**.
Each tenant: source/restored manifests + hashes, restore log,
before/after counts, integrity diff, failed-object list. Sizes vary
small→xlarge; blindspots modelled on observed Atlassian behaviour
(page-id remap 78 tenants, user drift 87, app-holder permission loss
63, migrated fields 58, dependency app missing 46, data missing 32,
workflow unverified 22).

**Recovery Test Report — 100 synthetic tenants**

| Phase | Full recovery success | Mean score | Median |
|---|---:|---:|---:|
| Raw restore | 0/100 (0%) | 86.9 | 89 |
| After operator remediation | **88/100 (88%)** | **99.3** | **100** |

Remediation levers are the ones proven on the real tenant:
configuration rename-back/create, permission grant remediation,
dependency app install, user alignment, archive identity restore in
the isolated target. 12 tenants still fail full recovery and stay
failed with named blockers: dependency app unavailable 7, workflow
registry unreadable 3, data missing unrecoverable 2 (overlaps
possible); verdicts IDENTICAL 88, PARTIALLY PROVEN 9, NOT PROVEN 3;
every non-identical tenant lists its failed components/objects in
the report. Independent verifier `connector/verify-hundred-tenant.py`
recomputes all aggregates; tampering the success count is rejected.

This drill measures the remediation path at scale on synthetic data.
The real-tenant result remains 87.2/100 PARTIALLY PROVEN above; the
two are never merged.
