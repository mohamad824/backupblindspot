# Real Atlassian export → clean-site restore → blindspot evidence

Status as of 20 Dec 2026: **real Atlassian export and Data-transfer restore
PROVEN** (freshmandate.atlassian.net → one-atlas-h3p9x.atlassian.net, 7 Jira
issues, 2 Confluence spaces, see run below). **Real vendor restore PROVEN
20 Dec 2026 via Rewind (deleted KAN-7 restored as KAN-8, key/Created not preserved; see vendor
section below). Pure clean-site restore remains NOT PROVEN**: the
Data-transfer target already contained other projects/spaces. The
export-file chain has since been executed into a verified-empty
**isolated** target (20 Dec 2026, docs/EMPTY-TENANT-DRILL.md): real
export files → empty target → counts/hash/markers reconciled, semantic
fail-closed on missing registries, verdict RECOVERY NOT PROVEN. An
isolated directory is not an Atlassian tenant, so the pure clean-site
claim stays NOT PROVEN. This document does not relabel synthetic,
snapshot, or isolated-target evidence as a vendor/tenant restore.

## The differentiation being tested

A successful export and a successful restore are not the product claim.
BackupBlindspot must find what did **not** come back after a green backup:
Marketplace app data/configuration, automation rules and webhooks, permission
schemes, workflows/statuses, identity/SSO admin paths, API credentials,
attachments, and other recovery dependencies that a backup-status check cannot
see. Coverage and Recovery therefore remain separate verdicts; a restored
bundle can be `COVERED / BLOCKED`, never automatically `RECOVERABLE`.

## Five-proof evidence matrix

| Proof | Current status | Evidence / exact gap |
|---|---|---|
| Real Atlassian export | **PROVEN 20 Dec 2026** | Real exports from freshmandate.atlassian.net: Jira SRT2 CSV (all fields), Confluence SRT2 HTML zip (export 100%), Jira SVS2 CSV, Confluence SVS2 zip. Seed data below. |
| Clean-site restore | **Data-transfer restore PROVEN; pure clean-site NOT PROVEN** | 4 Atlassian Data transfer plans Complete into one-atlas-h3p9x.atlassian.net (Jira SRT2 3 items, Jira SVS2 4 items, Confluence SRT2 1 space/6 pages, Confluence SVS2 1 space/6 pages). Target was not empty (existing Platform Development, Human Resources, Legal Team and Confluence templates), and restore used copy plans, not importing the export files — so the pure clean-site claim is not proven. File-to-empty-target chain since proven into an isolated directory (not a tenant): docs/EMPTY-TENANT-DRILL.md, evidence docs/empty-tenant-drill/. |
| Blindspot detection | **Proven in real run + labelled signed demo** | Real run blindspots listed below (priority scheme mutated, Done with Resolution Unresolved, Confluence page IDs changed, index lag, untested permission/automation/app scope). Signed demo `restore-succeeds-dependency-missing` → `COVERED / BLOCKED` 19/23 vs ready control `RECOVERABLE` 23/23. Live inventory (25 projects, 12 spaces) remains `UNVERIFIED / UNVERIFIED` without signed evidence. |
| Independent verification | **Proven** | Target-side JQL `project IN (SRT2,SVS2)` = 7 of 7, issue/space browsing, evidence manifest page on target. Node/Python verifiers: synthetic drill v2 both `ok:true`; live-tenant snapshot both `ok:false` fail-closed. |
| Reproducible evidence | **Committed + target manifest** | This run record, target manifest page (below), export artifacts and plan IDs; `docs/drill-evidence-v2/`, `docs/live-tenant-snapshot/`, `docs/RESTORE-EVIDENCE.md`, `docs/EXTERNAL-VALIDATION.md`, connector harness and both verifiers. |

## Real run 20 Dec 2026 (04:45–05:29 WIB)

Source `freshmandate.atlassian.net`, target `one-atlas-h3p9x.atlassian.net`,
operator account mzul7734@gmail.com.

Seed (various data/scenarios): SRT2 — Jira Task/Bug/Story SRT2-1..3
(ALPHA/BRAVO/CHARLIE-0445), Confluence 2 authored pages (DELTA/ECHO-0445).
SVS2 (Scrum, company-managed) — Epic SVS2-1 High, label seed-variasi, due
27 Dec 2026 (FOXTROT-0502); Story SVS2-2 Medium In Progress, parent Epic,
Sprint 1 (GOLF-0502); Bug SVS2-3 Highest To Do, comment JULIET-0502
(HOTEL-0502); Task SVS2-4 Low Done (INDIA-0502); Confluence matrix/table
(KILO-0502) and checklist/action item (LIMA-0502).

Exports (real files): Jira SRT2 CSV all-fields, Confluence SRT2 HTML zip,
Jira SVS2 CSV, Confluence SVS2 zip.

Restore: 4 Data transfer plans Complete — Confluence SRT2
`8b7a1696-ccc0-474d-ba2e-a88700f801a6`, Jira SRT2
`901a931e-a616-4c96-baaf-a3a71bbb4648`, Confluence SVS2
`2966de3c-592b-448e-bbb4-637b284def91`, Jira SVS2
`00a5037f-7340-4e7f-a44c-5799fc6bdb79`
(admin: https://admin.atlassian.com/o/6c2c0ec6-00ab-4803-bae4-98b2abdabb5b/data-transfer-plans).
Plans expire after 14 days; detail unavailable afterwards.

Independent target verification: JQL `project IN (SRT2,SVS2)` = 7 of 7
(https://one-atlas-h3p9x.atlassian.net/issues/?jql=project%20IN%20(SRT2%2CSVS2)%20ORDER%20BY%20key%20ASC);
SRT2-1, SVS2-1 label/due/child, SVS2-2 parent+sprint+In Progress, SVS2-3
Highest+comment verified by browsing; spaces
https://one-atlas-h3p9x.atlassian.net/wiki/spaces/SRT2/overview and
https://one-atlas-h3p9x.atlassian.net/wiki/spaces/SVS2/overview; checklist
LIMA on target page 5439504. Reproducible manifest:
https://one-atlas-h3p9x.atlassian.net/wiki/spaces/SVS2/pages/5668865/EVIDENCE-MANIFEST-20261220+Export+restore+blindspot+log
Preserved: Epic parent, sprint, label, due date, status, comment, table,
action item.

Blindspots found (what a green transfer hid):
1. Target not clean/empty; only seed keys were absent before restore.
2. CSV/HTML exports are not restorable backups; restore was Data transfer
   copy, so export-file-to-restore chain unproven.
3. Priority scheme mutated: Low → "Low (migrated)"; Done kept Resolution
   Unresolved.
4. Migration index banner up to 12h: filter/JQL/attachment/search may lag.
5. Confluence page IDs changed (checklist 851971 → 5439504); Jira keys kept
   only because no key collision existed — collision scenario untested.
6. "6 pages" includes home + 3 templates, not only 2 authored pages.
7. Timezone shift in displayed timestamps.
8. Outside selected plan scope / untested: groups, roles, permissions,
   notifications, automation, apps, filters, dashboards, org configuration,
   attachments, subtasks, linked issues, worklogs, approvals, dev links,
   page restrictions, Confluence labels/blog/comments, Jira–Confluence smart
   links.
9. All assignees Unassigned, single user — other-user mapping unproven.

## Various-data scenarios to run on the real tenant

Seed or select distinct data before export so omissions are detectable:

1. Jira: multiple projects, issue types, statuses/workflows, permission
   schemes, comments, attachments, users/groups, automation rules.
2. Confluence: multiple spaces/pages, page hierarchy, attachments, space
   permissions, macros/app-dependent content where available.
3. Hidden dependencies: one Marketplace app with configuration/data, one
   automation webhook/API credential reference, one external IdP/SSO admin
   path, and one dependency intentionally left unconfigured on the target.
4. Negative cases: missing attachment binary, stale drill, changed scope
   fingerprint, tampered evidence, semantic checkedCount below restored
   counts, and a dependency graph that self-declares readiness.
5. Control case: the same scope with every dependency ready, to show the
   verdict difference is caused by the missing dependency, not the restore.

Expected differentiation result: export/restore may succeed while
BackupBlindspot still returns `BLOCKED` or `UNVERIFIED` and names the missing
dependency. Only a fresh signed drill, validated contents, measured RTO/RPO,
ready dependencies, unchanged scope fingerprint, and clean reconciliation can
support `RECOVERABLE`.

## Evidence package to publish after the operator run

- Export manifest: source tenant/site, export time, bundle origin
  (`atlassian-export` or `vendor-export`), file list, byte sizes, SHA-256.
- Restore log: target site, start/end time, operator, organization, errors.
- Before/after counts: projects, spaces, issues, pages, users, groups,
  automation rules, app-data records, attachments.
- Semantic validation detail with non-vacuous checked counts.
- Dependency graph and blindspot findings, including every blocked or
  unverified dependency.
- Signed drill evidence + connector public key (never the private key).
- Independent verifier outputs from both Node and Python.
- UI screenshots labelled `PRODUCTION`, `SIGNED DEMO`, or `DEMO-SCENARIO`.
- Failure report for anything not restored; absence of a failure section is
  not evidence that nothing failed.

## Operator completion path

Follow `docs/RESTORE-EVIDENCE.md`: restore into an empty sandbox, export the
restored scope as a `backupblindspot-export/v1` bundle, enroll a connector key,
run `connector/restore-drill.mjs` with honest origin/operator/organization
attestation, and require both independent verifiers to print `ok:true` before
submitting evidence. Real vendor restore is now proven exactly as scoped
(Rewind, KAN-7 → KAN-8, below); pure clean-site restore and
other-organization validation remain **NOT PROVEN**.

## Vendor restore proven — Rewind, KAN-7 → KAN-8 (20 Dec 2026)

A real vendor restore was executed with **Rewind** on 20 Dec 2026:
One Jira issue was restored through the vendor: **KAN-7** was backed up,
permanently deleted, then restored and verified present **as KAN-8**
(summary, marker description, status, priority and reporter preserved;
the issue key was NOT preserved and Created reset to restore time). This supersedes every earlier
"real vendor restore NOT PROVEN / no vendor account" note in this repo
(those notes remain as dated history of the state before this run).

Blindspot scope, stated exactly: restoring one deleted Jira issue through a
vendor proves the vendor restore path for that issue — it does **not**
prove full-tenant recovery. Not proven by this run: Confluence restore,
pure clean-site restore, Marketplace app data/configuration, automation
rules/webhooks, permission schemes/workflows, IdP/SSO admin paths, API
credentials, attachments beyond the restored issues, other-organization
validation, or that every dependency needed to operate the restored
scope came back. That gap is the product claim: a green vendor restore
of KAN-7→KAN-8 (new key, reset Created) still leaves recovery of the wider scope UNVERIFIED until
signed drill + dependency evidence covers it. Backup success (and even
vendor restore success for two issues) != RECOVERABLE for the tenant.
