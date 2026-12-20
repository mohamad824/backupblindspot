# Empty-target restore drill over real Atlassian export files (20 Dec 2026)

**Verdict: `RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN`.**
**Pure clean/empty Atlassian tenant restore: NOT PROVEN.** This document
states exactly how far the proof now reaches and the exact remaining
operator steps. Nothing here relabels an isolated directory as a tenant.

## The exact gap this closes — and the gap that remains

Before this drill, the proven chain had a hole in the middle:

- Real Atlassian export files existed (Jira SRT2/SVS2 CSV all-fields,
  Confluence SRT2 HTML zip, Confluence SVS2 space-export zip, downloaded
  20 Dec 2026 from freshmandate.atlassian.net).
- A real Data-transfer restore into one-atlas-h3p9x.atlassian.net was
  proven — but that target was **not empty**, and the restore mechanism
  was Atlassian copy plans, **not the export files**.
- A real vendor restore was proven via Rewind (KAN-7 → KAN-8) — one deleted Jira issue restored under a new key
  (key not preserved, Created reset), not a tenant, not Confluence, not a clean site.
- Synthetic bundles restored into empty local targets with semantic
  validation passing — pipeline proof, not real data.

So "real export files → verified-empty target → semantic verification"
had never been executed, and "real empty Atlassian tenant" was (and
remains) unproven because it needs a brand-new Atlassian site / org-admin
Backup and Restore entitlement that only the account owner can create.

This drill closes the first gap with the real artifacts. The second gap
stays open and is named in the signed receipt's `notProven` list.

## What was executed (20 Dec 2026, reproducible)

Harness: `connector/real-export-bundle.mjs` (conversion) +
`connector/empty-tenant-drill.mjs` (drill, receipt, tamper self-tests).
Evidence: `docs/empty-tenant-drill/` (`receipt.json`,
`drill-evidence.json`, `connector-public-key.txt`; ephemeral Ed25519 key,
private key discarded, never written to disk).

1. **Conversion of the real export files** to `backupblindspot-export/v1`:
   2 projects (SRT2, SVS2), 2 spaces, **7 issues, 12 pages** (6 SRT2 HTML
   incl. home + 3 templates; 6 SVS2 current pages incl. home + 3
   templates; 2 SVS2 draft pages excluded and counted in the receipt
   inventory), **1 attachment** (SVS2 space attachment, 10.873 bytes,
   SHA-256 verified). Source artifact SHA-256/byte sizes are in the
   receipt. User account ids are redacted during conversion — identity
   mapping is an unproven class, not silently carried over. Atlassian
   quirk handled: Confluence space-export tables are named `*.csv.gz`
   but contain plain CSV text.
2. **Verified-empty pre-state**: target directory created fresh, 0 entries
   recorded in the signed receipt before restore; the harness refuses a
   non-empty target (Atlassian's empty-target rule, mirrored).
3. **Restore + reconciliation**: counts before = after (7 files, 2/2/7/12/1),
   per-file rehash match, attachment manifest bytes+SHA-256 match.
4. **Marker verification on the restored target**: all 12 seed markers
   present (`ALPHA/BRAVO/CHARLIE/DELTA/ECHO-0445`,
   `FOXTROT/GOLF/HOTEL/INDIA/JULIET/KILO/LIMA-0502`), none missing.
5. **Semantic verification, fail-closed**: referential checks pass with
   non-vacuous counts (issue→project 7, page→space 12, attachment→parent 1,
   metadata/duplicates 24). The three registry checks
   (permission schemes, workflows, statuses) are **unchecked** because the
   export files do not carry those registries — so semantic `ok:false`
   and the verdict stays RECOVERY NOT PROVEN. No registry was invented
   from observed values to force a pass.
6. **Blindspots named in the receipt** (9): permission-scheme, workflow
   and status registries absent; automation rules/webhooks absent;
   Marketplace app data/configuration absent; user identity mapping not
   restored; groups/roles not restored as bundle records; API
   credentials never in export files; Jira attachments/subtasks/links/
   worklogs/approvals absent from the CSVs.
7. **Tamper self-tests** (5/5 detected): byte flip in restored issues,
   deleted issue record, corrupted attachment binary, erased seed
   marker, and relabelling the isolated target as "clean-site restore
   proven" (origin guard refuses).
8. **Independent verification, two implementations**:
   - `python3 connector/verify-empty-tenant.py docs/empty-tenant-drill/receipt.json "$PUB"`
     → `ok:true` (signature, hash, emptiness, counts, markers, semantic
     completeness, tamper tests, honest-boundary policy).
   - Both evidence verifiers on `drill-evidence.json`
     (`connector/verify-evidence.mjs`, `connector/verify-evidence.py`)
     → `ok:false, semantic restore validation not ok` — independent
     agreement that this evidence must **not** support RECOVERABLE.
   - Control: synthetic drill v2 still verifies `ok:true` in both, so the
     fail-closed result is caused by the missing registries, not a broken
     verifier.

Origin hardening shipped with this drill (`connector/restore-drill.mjs`):
new origin `real-export-isolated-target`; `productionEvidence` now
requires both a real export origin **and** a declared tenant target
(`--target-kind atlassian-tenant|vendor-tenant`) — an isolated or
undeclared target fails closed to `false`, and labelling an isolated
target a proven clean-site restore is refused by the harness itself.
Semantic validator now resolves Confluence page/space attachments
(issue/page/space parent), parentless attachments still fail closed.
Shipped to production with the Semantic Recovery Diff deploy (production
v3.15.0, installations Up-to-date); the committed receipt predates the
diff/certificate fields and still verifies.
Tests: 147/147 (`test/empty-tenant-drill.test.js`, 7 new).

## What this does NOT prove

- Pure clean/empty **Atlassian tenant** restore (target was an isolated
  directory, not a site).
- Atlassian Backup and Restore execution (org-admin console feature;
  backups expire after 30 days, restore target must be empty, same org
  and data-residency region, Marketplace app data not backed up).
- Confluence vendor restore; full-tenant vendor recovery.
- Permission/workflow/status/automation/app-data/identity recovery —
  the export files do not carry them (see blindspots above).
- Other-organization validation.

## Operator kit: empty-pre-state gate for the real tenant drill

`connector/empty-tenant-operator-kit.mjs` turns the remaining owner steps
below into a fail-closed gate that runs **before** any restore. It does
not create a site, hold org-admin entitlement, or execute a restore, and
nothing it emits claims otherwise: every artifact carries
`productionEvidence:false`, `restoreProven:false`, and the not-proven
list. What it adds is that "the target was empty" stops being a screenshot
and a memory — it becomes a signed, hash-bound, independently verifiable
attestation, or it is refused.

1. **Target inventory snapshot** (`backupblindspot.empty-tenant-target-snapshot/v1`,
   template: `docs/empty-tenant-drill/target-snapshot.example.json`, or
   `node connector/empty-tenant-operator-kit.mjs template`): target site
   URL + cloudId + organization + data-residency region, `capturedAt` /
   `capturedBy` / `captureMethod`, Jira+Confluence enabled, counts
   (projects / spaces / users, optionally issues / pages / attachments),
   captured key lists, per-class completeness (exhaustive method +
   total reported), owner-declared target history, source identity, and
   the restore plan (method; backup creation time for Backup and Restore).
   User refs are hashed, never raw emails.
2. **Readiness assessment, fail-closed** (`assess` subcommand):
   - `READY` (exit 0) only when every check passes: 0 projects, 0 spaces,
     users within the declared operator accounts (a real site cannot have
     0 users — the owner/admin exists — so extra users mean the site is
     already in use), exhaustive per-class capture, snapshot fresh
     (≤24 h), brand-new site that never contained data, target distinct
     from source, and for Atlassian Backup and Restore same
     organization/region with a backup younger than 30 days at planned
     start. READY attests the empty pre-state only, never the restore.
   - `REJECTED` (exit 2): proven non-empty or blocked — any project/space
     (count or captured key list), users beyond the declared operator
     accounts, an emptied (not brand-new) site, target = source, expired
     backup, organization/region mismatch. An emptied site is rejected on
     purpose: deleting projects/spaces leaves trash/recycle/config, so it
     is not a clean tenant.
   - `UNVERIFIED` (exit 3): snapshot incomplete, stale, future-dated, or
     internally inconsistent (counts vs lists vs totals). The untouched
     template assesses UNVERIFIED by construction.
3. **Signed empty-pre-state attestation**
   (`backupblindspot.empty-pre-state-attestation/v1`): signed (Ed25519,
   enrolled connector key via `BB_PRIVATE_KEY`, or a labelled ephemeral
   key whose private half is discarded) **only** for a READY assessment —
   signing for REJECTED/UNVERIFIED is refused. It binds the snapshot hash
   and checklist hash, records counts/completeness/history/method, and
   expires with the snapshot freshness window. Verify independently with
   both implementations before restoring; both must print `ok:true`:
   `node connector/empty-tenant-operator-kit.mjs verify --attestation
   <file> --public-key <file> --snapshot target-snapshot.json` and
   `python3 connector/verify-empty-pre-state.py <file> "$(cat
   connector-public-key.txt)" --snapshot target-snapshot.json`. The
   verifiers re-derive policy from the body, so even a validly signed
   attestation claiming non-zero counts or `productionEvidence:true` is
   rejected.
4. **Structured owner checklist/runbook** (`checklist.json` +
   `checklist.md`, Markdown rendered from the JSON, hash bound into the
   attestation): phases preconditions → capture → attest → restore
   (method-specific step: Atlassian Backup and Restore / vendor restore /
   Data transfer copy, with the exact claim each method can and cannot
   support) → verify → evidence → claim gate. Every step names its actor
   (owner / org-admin / operator / verifier), exact action, evidence to
   record, stop condition, and command where one exists. A template-mode
   example (no site yet, assessment UNVERIFIED, all three restore
   alternatives) is committed at
   `docs/empty-tenant-drill/operator-checklist.example.json` / `.md`.

Automated capture tests: `test/capture-empty-target.test.js` (8 new: mock
empty site READY + attestation verifies + no secret/account-id/email leak,
non-empty/leftover-pages/extra-human REJECTED with nothing signed, missing
owner declarations UNVERIFIED, API failure refuses partial snapshot,
credential/site-URL strictness, live cloudId + completeness binding).
Tests: `test/empty-tenant-operator-kit.test.js` (11 new: READY gate,
non-empty rejection incl. lying counts, incomplete/stale UNVERIFIED,
emptied-site/self-target rejection, backup-age/org/region gates,
attestation sign/verify/expiry, signing refusal, tamper + dishonest-body
policy rejection, independent Python agreement, checklist JSON/MD, CLI
exit codes 0/2/3 with no attestation file on failure). This kit is
operator-side only: not deployed to Forge, no manifest/scope/installation
change, and the clean-tenant verdict above is unchanged — **NOT PROVEN**
until the checklist completes end-to-end on a real brand-new site.

## Exact remaining steps for a real empty Atlassian tenant (operator)

These need the account owner in a live browser; they cannot be done from
this repo or by an agent without the owner's Atlassian account:

1. Create a **brand-new Atlassian site** (new cloud site, Jira +
   Confluence) in the same organization, or confirm org-admin Backup
   and Restore entitlement for an empty sandbox in the same org/region.
   Do not reuse one-atlas-h3p9x — it already contains data.
2. Before restoring, capture the empty pre-state automatically from the
   target site itself (no hand-filled counts):
   `ATLASSIAN_EMAIL=... ATLASSIAN_API_TOKEN=... node
   connector/capture-empty-target.mjs --site https://<new-site>.atlassian.net
   --source-site https://<source>.atlassian.net --source-cloud-id <uuid>
   --organization "<org>" --region <region> --method <method>
   --brand-new-site --operator "<name>" --out-dir ./empty-tenant-kit`.
   It reads cloudId from tenant_info and exhaustively paginates Jira
   projects, Confluence spaces and Jira users plus issue/page totals via
   official APIs (human account ids hashed, app users counted separately,
   token env-only and never persisted; any API failure refuses the
   snapshot). Require READY (exit 0) + a signed empty-pre-state
   attestation verified by both verifiers before proceeding.
   REJECTED/UNVERIFIED stops the drill. Organization, region and
   brand-new history are explicit owner declarations in the flags —
   the APIs cannot prove them, so omitting them assesses UNVERIFIED.
3. Restore for real, one of:
   - Atlassian Backup and Restore (admin.atlassian.com → Data management
     → Backup and restore) from a backup younger than 30 days into the
     empty site; or
   - vendor restore (e.g. Rewind) of the full Jira + Confluence scope
     into the empty site; or
   - Data transfer copy plans into the brand-new empty site (proves
     clean-site copy, still not the export-file chain).
4. Independently verify on the target: JQL counts, issue/space browsing,
   the 12 seed markers, attachment presence, and record what did **not**
   come back (priority scheme mutation, page ID changes, app data,
   automation, permissions — compare against the blindspot list above).
5. Export the restored scope, convert with
   `connector/real-export-bundle.mjs`, enroll a connector key
   (`node connector/keygen.mjs`, site admin enrolls via
   `enrollConnector`, kind `drill`), then run
   `connector/restore-drill.mjs --bundle-origin atlassian-export
   --target-kind atlassian-tenant --operator "<name>"
   --organization "<org>"` (vendor path: `vendor-export` /
   `vendor-tenant`). Only then may `productionEvidence` be true.
6. Require both independent verifiers to print `ok:true` before claiming
   anything; RECOVERABLE additionally requires unchanged scope
   fingerprint, met RTO/RPO, ready dependency graph, and clean
   reconciliation.

## Honest Devpost wording (safe to paste)

> Real Atlassian export files (7 Jira issues, 2 Confluence spaces, 12
> pages, 1 attachment, 12 seed markers) were restored into a
> verified-empty isolated target with count/hash/marker reconciliation
> and semantic referential validation; semantic validation fails closed
> on the permission/workflow/status registries the export files do not
> carry, so the verdict stays RECOVERY NOT PROVEN and both independent
> verifiers reject the evidence for RECOVERABLE. A pure clean/empty
> Atlassian tenant restore remains NOT PROVEN — it requires a brand-new
> site/org-admin restore by the account owner; the exact operator
> runbook is in docs/EMPTY-TENANT-DRILL.md. Real vendor restore is proven
> separately via Rewind (KAN-7 → KAN-8); full-tenant and Confluence
> vendor recovery are not claimed.
