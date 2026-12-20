# Tenant trial evidence — complete record (20 Dec 2026)

One consolidated, judge-verifiable record of everything BackupBlindspot has
actually executed against real Atlassian tenants, real export files, a real
vendor restore, and a brand-new trial site — **including every failure**.
Detail documents are linked per section; this page is the index and the
honest boundary. Deployed production v3.16.0, tests 196/196 (re-run 20 Dec 2026,
see "Fresh re-verification" below).

**The boundary in one paragraph:** real Atlassian export, real Data-transfer
restore into a non-empty site, real vendor restore of one deleted Jira issue (KAN-7→KAN-8)
(Rewind KAN-7 → KAN-8), real export files restored into a verified-empty
isolated target, and installation into a brand-new site
(mzul7734.atlassian.net) are **PROVEN** exactly as scoped below. A restore
into a **pure empty Atlassian tenant** is **NOT PROVEN** — the brand-new
site was seeded by Atlassian onboarding (sample KAN project, one
unpublished Confluence draft), so it is brand-new but not empty, and no
restore has been executed into it yet. Full-tenant recovery, Confluence
vendor restore, other-organization validation, and sustained use are also
NOT PROVEN. Nothing in this document relabels synthetic, snapshot,
isolated-target, or demo evidence as tenant recovery.

## 1. Brand-new trial tenant: mzul7734.atlassian.net

| Fact | Evidence |
|---|---|
| Site | https://mzul7734.atlassian.net — created 20 Dec 2026 by the owner flow |
| cloudId | `9c7b759c-f6e8-4e4b-95c9-f3364fb81f3d`, from the site's own `/_edge/tenant_info` (HTTP 200); re-verified live 20 Dec 2026 afternoon WIB, same cloudId returned |
| Plan | Jira Free + Confluence Free, 1 user, no payment method. An initial Jira Standard trial was immediately downgraded to Free — no paid entitlement is claimed or used |
| Seeded data (not empty) | Atlassian onboarding seeded a sample KAN project (KAN-1, KAN-2) and one unpublished Confluence draft |
| BackupBlindspot install | Production app installed to the brand-new site via Forge CLI: Jira install complete, Confluence install complete, existing scopes only, manifest and installation link unchanged. **Fresh clean-site installation is PROVEN** |
| Empty pre-state gate | Would **REJECT** this site: `connector/empty-tenant-operator-kit.mjs` requires 0 projects / 0 spaces freshly and completely captured; the seeded KAN project and draft fail that. No empty-pre-state attestation was signed for this site |
| Restore into this site | **Not executed yet — NOT PROVEN.** No Data-transfer copy, no Backup and Restore, and no vendor restore has targeted mzul7734.atlassian.net as of this record |

Honest label: **brand-new site + clean-site install proven; empty-tenant
restore NOT PROVEN.** Next operator steps, in order: (a) Data-transfer copy
of SRT2/SVS2 into this brand-new site via the admin browser would prove
clean-site copy (still not pure-empty, because of the seed); (b) a truly
empty target needs a site created without sample data, or explicit owner
acceptance of the weaker "sample removed" label — the gate signs nothing
until the captured pre-state is actually empty
(`connector/capture-empty-target.mjs` captures projects/spaces/users via
official APIs; organization/region/brand-new history remain owner
declarations and are never defaulted — missing declarations assess
UNVERIFIED).

## 2. The other real tenants and their Jira/Confluence data

| Tenant | Role | Proven data |
|---|---|---|
| freshmandate.atlassian.net | Export source | Seed projects SRT2 + SVS2 (below); real export files downloaded 20 Dec 2026 |
| one-atlas-h3p9x.atlassian.net | Live-inventory + Data-transfer target | Live inventory **25 Jira projects, 12 Confluence spaces** (production UI, exhaustive pagination, incomplete pagination fails closed); verdict **UNVERIFIED / UNVERIFIED** with no signed evidence — fail-closed by design; receipt chain VERIFIED (integrity only); Rovo agent answered UNVERIFIED/UNVERIFIED via `check_backup_coverage`; authenticated external MCP `tools/list` returned exactly 4 tools (check_backup_coverage, explain_blindspot, list_uncovered_surfaces, request_restore_drill) after the per-installation admin toggle was Enabled |
| mzul7734.atlassian.net | Brand-new trial site | Section 1 above |

Seed data created to make omissions detectable (markers in summaries):

- **SRT2** — Jira Task/Bug/Story SRT2-1..3 (ALPHA/BRAVO/CHARLIE-0445);
  Confluence space SRT2, 2 authored pages (DELTA/ECHO-0445).
- **SVS2** (Scrum, company-managed) — Epic SVS2-1 High, label
  `seed-variasi`, due 27 Dec 2026 (FOXTROT-0502); Story SVS2-2 Medium
  In Progress, parent Epic, Sprint 1 (GOLF-0502); Bug SVS2-3 Highest
  To Do, comment JULIET-0502 (HOTEL-0502); Task SVS2-4 Low Done
  (INDIA-0502); Confluence matrix/table (KILO-0502) and checklist/action
  item (LIMA-0502).
- **KAN-7 → KAN-8** — one Jira issue backed up, permanently deleted, then
  restored through the Rewind vendor as KAN-8 (section 3), verified present;
  key not preserved, Created reset.

All assignees were Unassigned and a single operator account was used, so
other-user identity mapping is unproven (named blindspot, not hidden).

## 3. Export / restore: what ran, what each run proves

| Run | Result | Proves | Does NOT prove |
|---|---|---|---|
| Real Atlassian export (20 Dec 2026, freshmandate) | Jira SRT2 CSV all-fields, Confluence SRT2 HTML zip (export 100%), Jira SVS2 CSV, Confluence SVS2 zip | Real export files exist | That export files are restorable backups (they are not) |
| Data-transfer restore (20 Dec 2026 04:45–05:29 WIB, freshmandate → one-atlas-h3p9x) | 4 plans Complete: Confluence SRT2 `8b7a1696-ccc0-474d-ba2e-a88700f801a6`, Jira SRT2 `901a931e-a616-4c96-baaf-a3a71bbb4648`, Confluence SVS2 `2966de3c-592b-448e-bbb4-637b284def91`, Jira SVS2 `00a5037f-7340-4e7f-a44c-5799fc6bdb79`. Independent target check: JQL `project IN (SRT2,SVS2)` = 7 of 7; spaces SRT2/SVS2 browsable; evidence manifest page SVS2/5668865 on target | Real restore of 7 Jira issues + 2 Confluence spaces into a live site; Epic parent, sprint, label, due date, status, comment, table, action item preserved | Pure clean-site restore (target already held other projects/spaces; only seed keys were absent); export-file import (mechanism was copy plans, not the files). Plans expire after 14 days |
| Vendor restore via Rewind (20 Dec 2026) | Deleted KAN-7 restored through the vendor as KAN-8, verified present; key not preserved, Created reset | Real vendor restore path for that one Jira issue | Full-tenant recovery, Confluence vendor restore, app/automation/permission/IdP recovery, clean-site restore |
| Real export files → verified-empty isolated target (20 Dec 2026) | Converted bundle restored: 2 projects, 2 spaces, 7 issues, 12 pages, 1 attachment (10.873 bytes, SHA-256 verified), counts/rehash/manifest matched, 12/12 seed markers present; signed receipt in `docs/empty-tenant-drill/` | The file-to-empty-target chain over real artifacts, with fail-closed semantic verdict `RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN`, `productionEvidence:false` | Anything about an Atlassian tenant — the target was an isolated directory |
| Brand-new site install (20 Dec 2026, mzul7734) | Jira + Confluence install complete | Fresh clean-site installation | Empty-tenant restore (site seeded, no restore executed) |
| Atlassian Backup and Restore execution | **Never run** | — | Forge has no Backup Management API; documented limits are first-class blindspots (backups expire after 30 days, restore target must be empty, same org/region, Marketplace app data not backed up) |

Blindspots the green Data-transfer hid (full list:
`docs/REAL-EXPORT-RESTORE-BLINDSPOT.md`): target not clean/empty;
export files not the restore mechanism; priority scheme mutated
Low → "Low (migrated)"; Done kept Resolution Unresolved; migration index
lag up to 12h; Confluence page IDs changed (checklist 851971 → 5439504)
while Jira keys survived only because no collision existed (collision
untested); "6 pages" per space includes home + 3 templates, not only the
2 authored pages; timezone shift in displayed timestamps; groups, roles,
permissions, notifications, automation, apps, filters, dashboards, org
configuration, attachments, subtasks, linked issues, worklogs, approvals,
dev links, page restrictions, labels/blog/comments and smart links
outside plan scope or untested; single-user/Unassigned identity mapping.

## 4. Semantic validator and Semantic Recovery Diff

**Semantic Restore Validator** (`src/core/semantic-validator.js`) checks
referential integrity inside the restored bundle: issue→project,
page→space, attachment→issue/page/space, permission-scheme / workflow /
status registries, metadata completeness, duplicate keys. Missing required
references are violations, not skipped checks; an absent registry is
`checked=false` and fails closed; anti-vacuous floors require
`checkedCount` to cover the restored counts, so an empty-collection pass
is rejected by the engine and both independent verifiers.

Results over real and synthetic bundles:

- Isolated-empty drill over the real export files: referential checks pass
  non-vacuously (issue→project 7, page→space 12, attachment→parent 1,
  metadata/duplicates 24); permission/workflow/status registries are
  absent from the export files, so semantic `ok:false` — **fail-closed,
  verdict RECOVERY NOT PROVEN**. No registry was invented from observed
  values to force a pass.
- Live-tenant snapshot (25 projects / 12 spaces, counts only): semantic
  fails closed (37 metadata violations from keyless placeholder records;
  registries not captured) — both verifiers `ok:false`.
- Synthetic drill v2 (labelled, 8 projects / 5 spaces / 120 issues /
  40 pages / 10 attachments): semantic ok, both verifiers `ok:true` —
  pipeline proof, not real data, and the control showing the failures
  above are caused by missing registries, not a broken verifier.
- Drill evidence v1 is superseded and now **fails** the current semantic
  policy in both verifiers; it must not be cited as a pass.

**Semantic Recovery Diff** (`src/core/semantic-recovery-diff.js`, detail
`docs/SEMANTIC-RECOVERY-DIFF.md`) diffs before vs after per component
(data, configuration, permission, workflow, user, dependency) as
IDENTICAL / CHANGED / MISSING / UNVERIFIED with field-level diffs
(identity-remapped, scheme-value-migrated Low → "Low (migrated)",
created-reset, field-lost). The weighted Recovery Completeness Score can
never reach 100 while any component is changed, missing or unverified.
The recorded-real fixture (composite of the documented 20 Dec 2026
blindspots — not a live run, not new evidence) scores **25/100, RECOVERY
NOT PROVEN**: data CHANGED (SVS2-4 priority migrated + resolution
Unresolved, page 851971 → 5439504), five components UNVERIFIED.
Recovery Remediation derives the exact evidence needed per component and
PROJECTED — NOT PROVEN what-if scores (ladder 25 → 45 → 60 → 75 → 85 →
95 → 100 conditional on evidence plus a re-diff showing identity);
projections never change the actual 25/100 verdict and cannot be passed
as a diff, summary or certificate. The diff is bound into a hash-chained,
Ed25519-signed Recovery Evidence Certificate verified independently by
`connector/verify-recovery-certificate.mjs` and `.py` (score re-derived,
tamper detected, isolated target never relabelled clean-site proven).

## 5. Dependency verifier

Recovery dependencies are proven only by **signed dependency-graph
evidence** (`connector/sign-dependency-graph.mjs`, admin-enrolled,
tenant-bound trust): typed nodes (application, database, identity, API,
service, restore target, runbook, automation, Marketplace app, backup),
requires edges, blocked/unverified propagation, cycle detection (no valid
recovery order = fail closed), orphan core nodes rejected, topological
recovery order, and declared scope (projects/spaces) reconciled exactly
against live inventory. Self-declared `record.dependencies` never count
as ready.

- **Per-class inventory attestation:** each required class
  (`marketplaceApp`, `identity`, `automation`, `api`, `database`,
  `application`) must carry a signed entry stating inventory method,
  `complete: true`, and an `itemCount` exactly matching the graph nodes
  of that type. Omitting a whole class, or a lying count, fails closed
  inside `dependency_evidence_signed` with the class named. Honest
  boundary: a connector can still lie in a signed attestation; the lie
  becomes explicit, signed and auditable — not impossible. Forge cannot
  auto-discover installed Marketplace apps, IdP/SSO config, webhooks,
  automation rules or external databases/APIs.
- **Candidate-dependency inference:** undeclared dependencies that leave
  traces in Forge-visible content (external/remote links, non-native
  Confluence macros, app entity-property namespaces, webhook/automation
  targets, identity/database hints with paths/queries/credentials
  stripped) are inferred as candidates, downgrade readiness, and appear
  in UI/Rovo/MCP output and the receipt; a partial scan fail-closes.
  Traceless dependencies are still missed; documentation links can
  over-report (confidence + evidence carried for adjudication).
- **Blindspot case** `restore-succeeds-dependency-missing`
  (DEMO-SCENARIO, signed demo evidence — not a vendor/Atlassian restore,
  not production evidence): backup complete, 8/8 surfaces covered, signed
  drill semantically valid, RTO/RPO inside targets, scope unchanged,
  reconciliation clean — yet the Marketplace app install/configuration
  (`app-asset-register`) and IdP/SSO admin path (`idp-sso`, blocking
  `identityAdmin` and transitively `restoreTarget`) are blocked and the
  automation webhook config is unverified. Verdict **COVERED / BLOCKED**,
  19/23 rules; the identical control with dependencies ready verdicts
  RECOVERABLE 23/23, so the difference is exactly the missing
  dependencies. Adversarial tests prove flipping blocked→ready without
  re-signing is rejected and hiding a blocked app by omitting its edge
  still downgrades the verdict.
- **Independent verifiers:** `connector/verify-evidence.mjs` (Node) and
  `connector/verify-evidence.py` (Python) share no code with the engine
  and enforce the full policy gate (kind, timestamps, completeness,
  coverage shape, dependency structure + scope + per-class attestation,
  drill semantic detail), so signature-valid but policy-invalid evidence
  is rejected by both. A 331-mutation parity check found 0 reason
  mismatches between them.

## 6. Failed and passed results, side by side

Failures are published, not filtered. "Fail-closed" means the system
refused a claim the evidence could not support — the intended behaviour,
recorded here so judges can check it.

| Check | Result | Meaning |
|---|---|---|
| Live inventory verdict, one-atlas-h3p9x (25/12), no signed evidence | UNVERIFIED / UNVERIFIED | Fail-closed: inventory alone never yields RECOVERABLE |
| Synthetic drill v2 evidence, Node + Python verifiers | `ok:true` / `ok:true` | Pipeline + semantic pass on labelled synthetic data (expires 26 Dec 2026) |
| Drill evidence v1, both verifiers | `ok:false` semantic | Superseded; fails current policy, not citable as a pass |
| Live-tenant snapshot evidence, both verifiers | `ok:false` semantic | Counts-only snapshot cannot prove recovery |
| Empty-tenant drill evidence (real files), both verifiers | `ok:false` semantic | Registries absent from export files; RECOVERY NOT PROVEN |
| Empty-tenant receipt, Python receipt verifier | `ok:true`, verdict `RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN`, `semanticOk:false`, 12 markers | Receipt authentic; recovery explicitly not proven |
| Tamper self-tests on the isolated drill | 5/5 detected (byte flip, deleted record, corrupted attachment, erased marker, clean-site relabel refused) | Evidence is tamper-evident |
| Recorded-real Semantic Recovery Diff | 25/100, RECOVERY NOT PROVEN | Green restore, incomplete recovery — the product claim |
| Blindspot demo case vs ready control | COVERED / BLOCKED 19/23 vs RECOVERABLE 23/23 | Dependency evidence decides, not backup status |
| Empty-pre-state gate on mzul7734.atlassian.net | Would REJECT (seeded KAN-1/KAN-2 + draft); nothing signed | Brand-new ≠ empty |
| MCP endpoint without auth | HTTP 401 `invalid_token` | OAuth-protected; authenticated `tools/list` = exactly 4 tools proven separately |
| Test suite + docs guard | 196/196 pass; `npm run check:docs` ok (version 3.15.0, testClaim 196, 3 distinct screenshots) | Re-run 20 Dec 2026 afternoon WIB for this record |
| GitHub CI (Independent Audit Pipeline) | Latest run before this record: 50589939977 success (commit e898522) | Public repo, audit pipeline green |
| mzul7734 tenant_info | HTTP 200, cloudId `9c7b759c-f6e8-4e4b-95c9-f3364fb81f3d` | Site live; re-verified for this record |

## 7. Reproduce it yourself

```bash
npm ci && npm test                     # 196/196
npm run check:docs                     # stale-claim guard
# Committed evidence, both independent verifiers (pass and fail cases):
node connector/verify-evidence.mjs docs/drill-evidence-v2/drill-evidence.json "$(cat docs/drill-evidence-v2/connector-public-key.txt)"
python3 connector/verify-evidence.py docs/drill-evidence-v2/drill-evidence.json "$(cat docs/drill-evidence-v2/connector-public-key.txt)"
node connector/verify-evidence.mjs docs/empty-tenant-drill/drill-evidence.json "$(cat docs/empty-tenant-drill/connector-public-key.txt)"   # ok:false, fail-closed
python3 connector/verify-empty-tenant.py docs/empty-tenant-drill/receipt.json "$(cat docs/empty-tenant-drill/connector-public-key.txt)"  # ok:true, RECOVERY NOT PROVEN
node connector/semantic-recovery-diff.mjs --recorded-real        # 25/100 fixture
node connector/recovery-remediation.mjs --recorded-real          # PROJECTED — NOT PROVEN roadmap
curl https://mzul7734.atlassian.net/_edge/tenant_info            # cloudId of the brand-new site
```

No private keys, tokens, API credentials or signed installation links are
in this repo; committed evidence carries public keys only, and ephemeral
drill private keys were discarded. Operator tokens are env-only and never
written to artifacts.

## 8. NOT PROVEN — the complete list

- Pure clean/empty Atlassian tenant restore (brand-new site seeded; no
  restore executed into it; isolated directory is not a tenant).
- Full-tenant vendor recovery; Confluence vendor restore.
- Atlassian Backup and Restore execution (no org-admin entitlement run;
  Forge has no Backup Management API).
- Permission/workflow/status/automation/app-data/identity recovery from
  the real export files (registries not carried; semantic fail-closed).
- Other-organization validation (protocol + one-command pack in
  `docs/EXTERNAL-VALIDATION.md`; identity there is self-declared,
  `identityVerified` is never claimed from the report alone).
- First scheduled drift-monitor execution; sustained use (claimed only
  after 7 distinct production-check days).
- Live UI observation of the Semantic Recovery Diff / remediation panels
  (resolver proven by tests + CLI; panel not yet observed in a browser).
- Jira key-collision restore, other-user identity mapping, attachments /
  subtasks / links / worklogs beyond the scoped runs above.

Detail: `docs/EVIDENCE.md` (dated log), `docs/REAL-EXPORT-RESTORE-BLINDSPOT.md`,
`docs/EMPTY-TENANT-DRILL.md`, `docs/SEMANTIC-RECOVERY-DIFF.md`,
`docs/RECOVERY-REMEDIATION.md`, `docs/RESTORE-EVIDENCE.md`,
`docs/ATLASSIAN-INTEGRATION.md`, `docs/CONNECTORS.md`,
`docs/EXTERNAL-VALIDATION.md`, `docs/AUDIT-REPORT.md`.
