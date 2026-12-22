# Judge Evidence Pack — BackupBlindspot

Audit 22 Dec 2026 against an external review checklist; tests
**307/307** (`npm test`), recompute the recorded live score with
`npm run verify:recorded-live`. Production
live cross-tenant diff **90.3/100 — RECOVERY PARTIALLY
PROVEN** (22 Dec 2026, above 90, latest recorded live export
certificate `437aca17…`, exported `2026-12-21T23:55:16.618Z`,
source label **recorded-live-export**, bundle
`docs/recorded-live-90-3/bundle.json`; data
0.7813, user 0.7054, permission 0.99, configuration/workflow/
dependency IDENTICAL; KAN-9..KAN-12 recreated, 11 groups created,
Attester provisioned, 8 empty extra groups deleted after default
group move; honest ceiling 93.7; dead-ends: Chat Notifications /
Microsoft Teams system app users missing, development app users
changed, projectRole ID mismatch, page-ID collision. Billing
resolved 22 Dec 2026: target Standard trial downgraded to Free
without payment, 4 Jan 2027 billing gone; Rewind Backups
uninstalled from both tenants, no active subscription). Scope: one real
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
| 1 | Screenshot before backup | **PARTIAL** | Current source state captured 22 Dec (PDF page captures in `docs/evidence-screenshots/`): Jira 4 projects (`01-source-jira-4-projects.pdf`), Confluence 5 spaces (`02-source-confluence-5-spaces.pdf`). This is the source tenant's current state, **not** a historical screenshot from the original pre-backup moment — that moment was not captured, so this item stays PARTIAL. |
| 2 | Backup manifest | **PARTIAL** | Manifest reconciliation (rungs were previously quoted side by side): the semantic manifests with fingerprints in this repo are the **87.2-rung** captures — source `d1c71d59…` (2026-12-21T14:22:34Z, 118,799 chars / 40 chunks; data 64, configuration 101, permission 715, workflow 22, user 41, dependency 7), target `89713b4a…` (2026-12-21T14:22:28Z; data 60, configuration 101, permission 715, workflow 22, user 52, dependency 7). An earlier source capture (21 Dec 14:22–14:23 WIB, manifest `2dbad318…`, permission 585, workflow UNVERIFIED) predates the app-holder permission capture that raised permission to 715. For the **recorded 90.3 export** the exact counts are shipped in `docs/recorded-live-90-3/bundle.json` (source 64/101/715/22/43/7, restored 64/101/715/22/56/7), but the raw source/restored manifests are **not in this repo and are not fabricated** — hence PARTIAL for this item, not PROVEN. Format: `docs/SEMANTIC-MANIFEST-CAPTURE.md`; earlier bundle `docs/EVIDENCE-BUNDLE-20261221.json`; full reconciliation in `docs/recorded-live-90-3/README.md`. |
| 3 | Checksum / hash | **PROVEN** | 87.2-rung manifest fingerprints above; latest recorded certificate `437aca17…` (prefix only shipped; earlier 90.3 certificate `80663adc…`, 87.2 certificate `5b6bde21…`); recorded-live bundle canonical SHA-256 `c918f8eb…` recomputed by both `node connector/verify-recorded-live-90-3.mjs` and `python3 connector/verify-recorded-live-90-3.py` (ok:true, tamper rejected even with a recomputed checksum); earlier evidence bundle checksum recomputed by `node connector/verify-evidence-bundle.mjs`; proven-scope bundle checksum in `docs/proven-scope-drill/`. |
| 4 | Restore execution log | **PROVEN** | Recorded in `docs/EVIDENCE.md` + `docs/EMPTY-TENANT-DRILL.md`: Data transfer plans `RESTORE-20261221-JIRA` Complete 07:21 WIB (4/4 projects, 25/25 work items, 96.8 KB attachments) and `RESTORE-20261221-CONFLUENCE` Complete 07:26 WIB (5/5 spaces, 23/23 pages, 128 KB). Vendor history screen captured 22 Dec: `docs/evidence-screenshots/07-data-transfer-2-plans-complete.pdf` shows both plans Complete (expires in 13 days at capture). No raw Atlassian plan-export file exists; the vendor history capture plus operator record is the log evidence. |
| 5 | Screenshot after restore | **PROVEN** | Current target state captured 22 Dec (`docs/evidence-screenshots/`): Jira same 4 projects (`03-target-jira-4-projects.pdf`), Confluence same 5 spaces (`04-target-confluence-5-spaces.pdf`), BackupBlindspot target screen showing the then-current 87.2 PARTIALLY PROVEN rung (current score 90.3; screenshot predates it) (`05-target-backupblindspot-87-2-partially-proven.pdf`), semantic diff section (`06-semantic-diff-section.pdf`). **Screenshot 90.3: pending-browser-video** — no 90.3 screenshot is shipped yet. |
| 6 | Object counts before/after | **PROVEN** | Restore counts: Jira 4/4 projects, 25/25 issues; Confluence 5/5 spaces, 23/23 pages. 87.2-rung capture counts source→target: data 64→60, configuration 101→101, permission 715→715, workflow 22→22, user 41→52, dependency 7→7. Recorded 90.3 export counts source→restored: data 64→64, configuration 101→101, permission 715→715, workflow 22→22, user 43→56, dependency 7→7 (`docs/recorded-live-90-3/bundle.json`). |
| 7 | Integrity check result | **PROVEN** | Semantic Recovery Diff printed by the app: latest recorded live export **90.3/100 PARTIALLY PROVEN** (exported `2026-12-21T23:55:16.618Z`, certificate `437aca17…`, `itemListsComplete=true`), complete, zero UNVERIFIED. Exact components: data 0.7813 (37/26/1/1), configuration IDENTICAL 101/101, permission 0.99 (712/3/0/0, near-identical, not labelled IDENTICAL), workflow IDENTICAL 22/22 (project-status scope only, see Honest bounds), user 0.7054 (38/3/2/15), dependency IDENTICAL 7/7. Judges recompute credits/score/ceiling/verdict from `docs/recorded-live-90-3/bundle.json` with the Node + Python verifiers (see `docs/recorded-live-90-3/README.md`). Earlier rungs 87.2 (certificate `5b6bde21…`), 89, and the first 90.3 print (certificate `80663adc…`) also printed live. Verifiers: `npm run verify:evidence` (6 verifiers, tamper rejected). |
| 8 | Objects that failed to recover | **PARTIAL** | Exact counts per component from the recorded live export (below, `docs/recorded-live-90-3/bundle.json`); the live item-level export recorded `itemListsComplete=true` and the three permission residuals are named exactly. Still PARTIAL because the full item-list text and the raw manifests are not shipped in this repo, so every data/user residual item name is not re-derivable from the repo alone — nothing is fabricated to fill that gap. |

### Failed / changed objects (item 8 detail, from the current 90.3 diff)

- **Data** (37 identical, 26 changed, 1 missing, 1 extra): 22
  Confluence pages restored under new page IDs (identityMap pairs,
  half credit — content present, identity changed); recreated issues
  also CHANGED. Since historical production v6.7.0 (22 Dec 2026; current production v6.8.0) the app exports
  an **Item-level verification report** naming every
  changed/missing/extra item per component (all six), so no residual
  item remains unnamed in exported evidence; see below.
- **Permission** (712 identical, 3 changed, 0 missing, 0 extra —
  recorded live export; the earlier 710/4/1/1 wording is superseded):
  after operator remediation landed all 260 app-holder grants
  (10 assignments, HTTP 200), exactly three changed residuals remain,
  named in the bundle: **KAN Simplified Permission Scheme**,
  **SAM1 Simplified Permission Scheme**, and
  **SRT2 Simplified Permission Scheme**. Credit stays capped at 0.99;
  permission is near-identical, not IDENTICAL.
- **User** (38 identical, 3 changed, 2 missing, 15 extra): app/
  system accounts and target provisioning differ; this remains a
  named gap. The item-level report merges the exporting
  installation's user registry in (app/system users hash-only,
  emails never exported).
- **Configuration, workflow, dependency**: nothing missing within
  the captured scope — IDENTICAL (workflow 22/22 project workflow
  status structure per issue type; global workflow registry,
  workflow schemes/assignments, transitions, validators, conditions
  and post-functions are not captured, so nothing is claimed about
  them).

## Test matrix (6 tests)

| Test | Status | Evidence |
|---|---|---|
| Backup Jira export succeeds | **PROVEN** | 20 Dec real export (SRT2/SVS2 CSV) + 21 Dec Data transfer Jira plan Complete, 25/25 work items. Detail `docs/REAL-EXPORT-RESTORE-BLINDSPOT.md`. |
| Backup Confluence export succeeds | **PROVEN** | 20 Dec SRT2 HTML zip / SVS2 zip + 21 Dec Confluence plan Complete, 23/23 pages. |
| Restore Jira to target | **PROVEN** | Initially-empty target: 4/4 projects, 25/25 issues verified in target; board SRT2 shows SRT2-1..3. |
| Restore Confluence pages/structure | **PROVEN** | 5/5 spaces, 23/23 pages; page identity changed (22 ID remaps) — structure present, IDs not preserved. |
| Cross-tenant restore | **PROVEN** | freshmandate → freshmandate-restore-20261221, different tenants, plus earlier freshmandate → one-atlas-h3p9x (4 plans Complete, 7/7 issues, 2/2 spaces). |
| Restore verification (content matches source) | **PARTIAL** | Content-level semantic diff: **90.3/100 PARTIALLY PROVEN**, three components IDENTICAL, permission 0.99. Not a full match: data 0.7813 and user 0.7054 remain changed — which is the product's finding, not a hidden failure. Status SUCCESS was never trusted alone; every score above comes from re-capture and diff of restored content. |

## Screenshot evidence (captured 22 Dec 2026, PDF page captures)

In `docs/evidence-screenshots/`, SHA-256 per file:

| File | Shows | SHA-256 |
|---|---|---|
| `01-source-jira-4-projects.pdf` | Source Jira, 4 projects (current state) | `18b9f2c78e8374dbb50250684456400cae5c4a6a3087b3169538900a7c6adca7` |
| `02-source-confluence-5-spaces.pdf` | Source Confluence, 5 spaces (current state) | `12c43a65465d3ded97c8e7e38bacb40f7fbf02b6aa325e48c7360bb13d9e745f` |
| `03-target-jira-4-projects.pdf` | Target Jira, same 4 projects | `da71d18a48697d4a2dc8fc057ac69a5aa833d7764aac627c06229e5b2116f86a` |
| `04-target-confluence-5-spaces.pdf` | Target Confluence, same 5 spaces | `5eefc4efcbaee29ac43209e81fde3794a6cb52b2ef0b90567305e1372ac034ef` |
| `05-target-backupblindspot-87-2-partially-proven.pdf` | BackupBlindspot target, 87.2 PARTIALLY PROVEN | `6b5b90867b2c6bb24baa2b457b44779cb26fba52b54e9e12fbb29db6bb4a163f` |
| `06-semantic-diff-section.pdf` | Semantic diff section | `0c2cf6597c3282eb6180164a766359cfd3a4c803342b919e08aa1d06df487428` |
| `07-data-transfer-2-plans-complete.pdf` | Data transfer history, 2 plans Complete (expires in 13 days at capture) | `91c85b9d796830a94704c38c15b0384f0267bca4708a24a0163fcd3c1feaa9e0` |

Status: before-state source **PARTIAL** (current capture, not the
historical pre-backup moment); after-state target **PROVEN**;
diff screen **PROVEN** for the 87.2 rung it shows — **screenshot
90.3: pending-browser-video**; data transfer history **PROVEN**.

## Honest bounds

Full-tenant verdict is **PARTIALLY PROVEN, not RECOVERABLE**;
honest ceiling **93.7/100** (page-ID remap, issue `created` reset).
Workflow IDENTICAL 22/22 covers project workflow status structure
per issue type via `GET /rest/api/3/project/{key}/statuses` (plus
status items) only: the global workflow registry, workflow
schemes/assignments, transitions, validators, conditions and
post-functions are not captured. The workflow-boundary wording in the UI source (commit `490d751`) is **now deployed**: production **v6.8.0** was deployed 22 Dec 2026 with installations major 6 Up-to-date (same major as historical v6.7.0), so the production UI shows that exact text. The boundary itself is also stated here and in the docs/manifest. Tests **307/307**, certificate `437aca17…`, `itemListsComplete=true`, screenshot 90.3 pending-browser-video. The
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
The real-tenant result remains 90.3/100 PARTIALLY PROVEN above; the
two are never merged.
