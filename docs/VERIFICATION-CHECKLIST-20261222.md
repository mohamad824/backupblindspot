# BackupBlindspot verification checklist — 22 Dec 2026

Exported **2026-12-22 06:16:47 WIB** (`2026-12-21T23:16:47Z`) in
response to Zul's external-review checklist at 06:11 WIB.

Current live result being checked: **90.3/100 RECOVERY PARTIALLY
PROVEN**, honest ceiling **93.7**, latest recorded live export
certificate `437aca17…` (exported `2026-12-21T23:55:16.618Z`,
`itemListsComplete=true`, source label recorded-live-export, bundle
`docs/recorded-live-90-3/bundle.json`; earlier 90.3 certificate
`80663adc…`),
production v6.8.0 (deployed 22 Dec 2026, installations major 6 Up-to-date; UI workflow-boundary wording commit `490d751` now deployed; historical v6.7.0 superseded; tests 307/307). Components: data 0.7813, configuration IDENTICAL,
permission 0.99, workflow IDENTICAL 22/22 (project workflow status
structure per issue type only — global workflow registry, workflow
schemes/assignments, transitions, validators, conditions and
post-functions are not captured), user 0.7054, dependency
IDENTICAL. This report does not change that verdict and does not
merge synthetic, replica, drill, and live-tenant evidence.

Status key: **PROVEN** = existing live/repo evidence verifies it;
**DETERMINISTIC** = newly added labelled-synthetic test verifies the
detector; **PARTIAL** = exact aggregate evidence exists but a named
gap remains; **PENDING-LIVE** = parent browser re-check still needed.

## Ten scenarios

| # | Scenario | Expected | Status | Evidence |
|---|---|---|---|---|
| 1 | Backup Jira | All projects/issues recorded | **PROVEN + DETERMINISTIC** | Live Data transfer Jira Complete: 4/4 projects, 25/25 work items (`docs/JUDGE-EVIDENCE-PACK.md`, `docs/EVIDENCE.md`). `test/verification-checklist.test.js` checklist 1 records 2 projects + 2 issues and a SHA-256 checksum in a labelled-synthetic manifest. |
| 2 | Backup Confluence | All spaces/pages recorded | **PROVEN + DETERMINISTIC** | Live Data transfer Confluence Complete: 5/5 spaces, 23/23 pages. Checklist 2 records 2 spaces + 2 pages and verifies 8/8 data items identical in the synthetic baseline. |
| 3 | Delete one issue | Missing issue detected | **DETERMINISTIC** | Checklist 3 removes `issue:KAN-1`; diff returns data CHANGED and `missing: [issue:KAN-1]`. Existing semantic-diff tests also cover missing/extra items. No live issue was deleted for this checklist. |
| 4 | Delete one page | Missing page detected | **DETERMINISTIC** | Checklist 4 removes `page:101`; diff returns `missing: [page:101]` and data credit below 1. No live page was deleted for this checklist. |
| 5 | Change permission | Permission drift detected | **PROVEN + DETERMINISTIC** | Live permission component is 0.99, not IDENTICAL: 712 identical, 3 changed, 0 missing, 0 extra at the recorded 90.3 export (residuals KAN/SAM1/SRT2 Simplified Permission Scheme; earlier 710/4/1/1 wording superseded). Checklist 5 changes one grant operation and verifies permission CHANGED with the field named. |
| 6 | Change user | User mismatch detected | **PARTIAL + DETERMINISTIC** | Live user component is 0.7054: 38 identical, 3 changed, 2 missing, 15 extra. Named missing system app users are Chat Notifications and Microsoft Teams for Confluence Cloud; development app users remain changed. Checklist 6 verifies missing app user, extra app user, and changed operator in one diff. |
| 7 | Change workflow | Configuration drift detected | **DETERMINISTIC** | Live workflow and configuration are both IDENTICAL at 90.3, so no live drift is claimed. Checklist 7 changes workflow statuses and a configuration field type; both components return CHANGED. |
| 8 | Restore to empty tenant | Data restored | **PROVEN (scoped)** | Real initially-empty target `freshmandate-restore-20261221.atlassian.net`: Jira 4/4 projects + 25/25 issues, Confluence 5/5 spaces + 23/23 pages. Checklist 8 separately proves an isolated-empty synthetic target is MISSING before restore and IDENTICAL after, while retaining the label that isolated-empty is not an Atlassian tenant. Full-tenant semantic recovery remains PARTIALLY PROVEN, not RECOVERABLE. |
| 9 | Compare source and target | Every difference identified | **PROVEN + DETERMINISTIC** | Item-level verification report export (introduced in historical production v6.7.0, 22 Dec 2026; current production v6.8.0): every changed/missing/extra item named per component (all six) with field diffs, structured permission residuals, and user registry merged in (app users hash-only); uncapped lists, `itemListsComplete` only when lengths match exact counts. Proven by `test/item-level-export.test.js` (5 tests). Checklist 9 also combines a missing issue, page-ID remap, missing permission registry items, and extra user; each is returned by component/id. The live item-level export is recorded (`2026-12-21T23:55:16.618Z`, `itemListsComplete=true`, certificate `437aca17…`) and shipped as counts + named permission residuals in `docs/recorded-live-90-3/bundle.json`; the full item-list text and raw manifests are not shipped, so data/user residual names are not re-derivable from the repo alone. |
| 10 | Repeat restore verification | Consistent and reproducible | **DETERMINISTIC; PENDING-LIVE for a fresh browser diff** | Checklist 10 runs the same source/restored manifests twice and requires deep-equal diffs, including `created-reset` detection. Existing evidence verifiers reject tampering. A fresh live browser capture/diff after this report is parent-owned and is not claimed here. |

## Eight-item verification checklist

| # | Item | Status | Evidence / remaining gap |
|---|---|---|---|
| 1 | Re-run verifier on source and target | **PENDING-LIVE** | Repo verifiers are run with this change (`npm run verify:evidence`); a fresh in-app source/target capture and diff must be repeated by the parent browser agent. Last recorded live diff remains 90.3, certificate `437aca17…`, recomputable from `docs/recorded-live-90-3/bundle.json` by the Node + Python verifiers; screenshot 90.3 is pending-browser-video. |
| 2 | Re-check all missing users and app users | **PARTIAL; PENDING-LIVE** | At 90.3: user 38 identical, 3 changed, 2 missing, 15 extra, credit 0.7054. Missing Chat Notifications and Microsoft Teams system app users and changed development app users are named dead-ends, not normalized. Fresh registry export is parent-live work. |
| 3 | Verify permission drift | **PARTIAL; PENDING-LIVE** | At the recorded 90.3 export: permission 712 identical, 3 changed, 0 missing, 0 extra, credit 0.99; residuals are the KAN, SAM1 and SRT2 Simplified Permission Schemes. The 260 app-holder grants landed earlier; residual drift remains visible. Fresh capture is parent-live work. |
| 4 | Check page-ID remapping and Created timestamp | **PROVEN** | Live data remains CHANGED at 0.7813: 37 identical, 26 changed, 1 missing, 1 extra; page identity remaps receive half credit, recreated issues remain CHANGED because `created` resets. Checklist 9 verifies `identity-remapped`; checklist 10 verifies `created-reset`. |
| 5 | Match Jira project and issue counts | **PROVEN** | Restore counts 4/4 projects and 25/25 issues. Screenshot PDFs: `docs/evidence-screenshots/01-source-jira-4-projects.pdf` SHA-256 `18b9f2c78e8374dbb50250684456400cae5c4a6a3087b3169538900a7c6adca7`; target `03-target-jira-4-projects.pdf` SHA-256 `da71d18a48697d4a2dc8fc057ac69a5aa833d7764aac627c06229e5b2116f86a`. |
| 6 | Match Confluence space and page counts | **PROVEN** | Restore counts 5/5 spaces and 23/23 pages. Screenshot PDFs: `02-source-confluence-5-spaces.pdf` SHA-256 `12c43a65465d3ded97c8e7e38bacb40f7fbf02b6aa325e48c7360bb13d9e745f`; target `04-target-confluence-5-spaces.pdf` SHA-256 `5eefc4efcbaee29ac43209e81fde3794a6cb52b2ef0b90567305e1372ac034ef`. |
| 7 | Export test report with timestamp | **PROVEN** | This file, exported 2026-12-22 06:16:47 WIB. Test file SHA-256 at export: `3c7ad00a3ca88169a78325e1770835aa7954760546ea0c9924c32af7d35aed81`. |
| 8 | Confirm final result is consistent with 90.3 | **PROVEN in repo; PENDING-LIVE for fresh diff** | README, evidence pack, full-tenant path, UI text, and consistency guard all state 90.3/100 PARTIALLY PROVEN, ceiling 93.7, production v6.8.0 (deployed 22 Dec 2026, installations major 6 Up-to-date). Adding the 10 deterministic tests changed the suite claim to 298/298, the 5 item-level export tests to 303/303, and the 4 recorded-live bundle verifier/tamper tests to 307/307; none of these changes the live score. |

## Evidence hashes at export

| File | SHA-256 |
|---|---|
| `test/verification-checklist.test.js` | `3c7ad00a3ca88169a78325e1770835aa7954760546ea0c9924c32af7d35aed81` |
| `docs/JUDGE-EVIDENCE-PACK.md` | `8ac587aafc861d1e33221f9913857782c096fdb8f4b489480d2c3986e899f09d` |
| `docs/EVIDENCE.md` | `02073b47fd36c5c2ceac20e63fe234933b9b54051ac6efa457e5d595a7fa7adf` |
| `docs/EVIDENCE-BUNDLE-20261221.json` | `51e6b03749cd452f55b63fbca3c3ed280bf53e8ed4eec7483552cda7000bd507` |
| `docs/proven-scope-drill/evidence-bundle.json` | `4e4982836473bf57484307744c3fb3eca2c4f6dc6196c1df9f46ae13ba5b7216` |
| `docs/hundred-tenant-drill/report.json` | `a0fd9f8cb630c68a91481bc4b982b72f3eb946f7617214b1ae60640d44dca839` |

## Ideal scheme mapping

Source Atlassian tenant (Jira + Confluence + users + permissions)
→ backup/snapshot baseline with checksum and timestamp → restore to
initially-empty target tenant → BackupBlindspot verifier compares
data, users, permissions, configuration, workflow, and dependency.
The live outcome is **PARTIALLY PROVEN** because differences remain.
**RECOVERABLE** is reserved for the separate PRV1/PRV proven-scope
drill (100/100, 23/23 rules) and is not claimed for the full tenant.
