# Restore evidence — what is proven, what is not (19 Dec 2026)

**Backup success ≠ recovery proven.** This file is the honest boundary of
restore evidence for BackupBlindspot. Nothing here claims a vendor or
Atlassian restore that did not happen.

## Access reality (checked 19 Dec 2026)

| Path | Access available | Consequence |
|---|---|---|
| Forge app (production v3.16.0) | Live Jira/Confluence inventory APIs only (25 projects, 12 spaces proven in UI). Forge has **no Backup Management API** and cannot list installed Marketplace apps. | Backup/app-data/drill status can only arrive as signed connector evidence. |
| Atlassian Backup and Restore | Org-admin console feature (admin.atlassian.com → Data management → Backup and restore); **no operator API credentials** in this environment, no paid add-on entitlement proven. | A real Atlassian restore execution cannot be run or claimed from here. |
| Vendor backup (Rewind/Revyz/HYCU/…) | **No vendor account, credentials, or export** exists. | A real vendor restore cannot be run or claimed. |
| Operator API token (Jira/Confluence REST) | Not present in this environment (`ATLASSIAN_BASE_URL/EMAIL/API_TOKEN` unset); none was created. | Live-tenant snapshot harness runs its credentialled path only when an operator supplies them. |

Documented Atlassian limits this product treats as first-class blindspots
(Atlassian Support, checked 19 Dec 2026):
backups are stored 30 days then expire and cannot be downloaded;
restore targets must be empty (no active/deleted/archived user data),
same organization and data-residency region; incomplete backups are
missing attachments/spaces; **Marketplace app data is not backed up**.
Sources: https://support.atlassian.com/organization-administration/docs/backup-and-restore-frequently-asked-questions
and https://support.atlassian.com/organization-administration/docs/restore-product-data-from-a-backup

## Evidence that exists (re-verified 19 Dec 2026 evening)

1. **Synthetic export drill v2** — `docs/drill-evidence-v2/`: labelled
   synthetic bundle (8 projects, 5 spaces, 120 issues, 40 pages,
   10 attachments, 12 users, 6 automation rules, 15 app-data records)
   restored into an empty target; counts/rehash/attachment manifest/
   semantic validation matched. Both independent verifiers
   (`connector/verify-evidence.mjs`, `connector/verify-evidence.py`,
   no shared engine code) return `ok:true`. Proves the drill pipeline,
   **not** a vendor/Atlassian restore.
2. **Fresh reruns 19 Dec 2026 19:24 and 21:53 WIB** — same synthetic
   generator + `connector/restore-drill.mjs`, ephemeral Ed25519 key
   (private key discarded): counts 23 files / 8 projects / 5 spaces /
   120 issues / 40 pages / 10 attachments (12 users, 3 groups,
   6 automation rules, 15 app-data records) before = after,
   countsMatch/samplesMatch/attachmentsMatch/semantic all true, origin
   `synthetic`, `productionEvidence:false`; both independent verifiers
   `ok:true` on the fresh evidence and on committed v2. The 21:53 rerun
   also re-verified the committed live-tenant snapshot evidence:
   both verifiers `ok:false, semantic restore validation not ok`
   (fail-closed, as designed). Access re-checked 21:53 WIB:
   `ATLASSIAN_*` env vars = 0, no vendor account/export. Reproducible by
   anyone from this repo; not committed as new evidence because it proves
   nothing v2 did not.
3. **Live-tenant snapshot drill** — `docs/live-tenant-snapshot/`: proven
   live inventory counts (25 projects, 12 spaces) snapshotted → archive →
   empty target → recount/rehash 25/12, 6/6 files identical. Semantic
   validation **fails closed** (keys/registries not captured, 37 metadata
   violations); both verifiers return `ok:false` — authentic signature,
   recovery not proven. Origin `live-tenant-snapshot`,
   `productionEvidence:false`.
4. **Superseded v1 drill evidence** — `docs/drill-evidence/` predates the
   semantic-detail policy; under today's policy both verifiers return
   `ok:false, semantic restore validation not ok`. Kept for audit trail,
   superseded by v2; it must not be cited as passing evidence.

## Harness upgrades (19 Dec 2026; production v3.16.0)

`connector/live-tenant-snapshot.mjs` now also captures, when operator
credentials are supplied, the permission-scheme / workflow / status
registries and per-project permission-scheme associations via official
Jira REST APIs. Each registry read is independent: a failure leaves that
registry absent (semantic check `checked=false`, fail closed) and is
named in `registryFailures` provenance — entries are never invented.
With keys + registries captured, scope/configuration referential
integrity can genuinely pass semantic validation; the origin guard still
forces `productionEvidence:false`, because inventory scope is not
issue/page content recovery.

Operator bundle-shape fixes (21:53 WIB rerun round): a zip wrapping the
export in one top folder and REST-style wrapped arrays
(`{values:[...]}`, `{results:[...]}`, `{projects:[...]}`) are now
resolved/unwrapped — before, attachments counted 0, the attachment
manifest went unchecked, and semantic validation ran over empty arrays
(vacuous pass risk). A present-but-unreadable data file (e.g. XML export
named `.json`) now fails with an explicit format error instead of being
silently treated as absent. Zip-slip backslash/drive-letter entries are
rejected. The Python verifier's canonical JSON now formats tiny floats
exactly like JS, so fast drills with measured RPO < 0.0001 h verify
`ok:true` in both independent verifiers instead of failing digest
agreement. Tests: 130/130. UI states explicitly: real vendor/Atlassian
restore NOT PROVEN.

## What a real proof would require (operator runbook)

Exact access missing tonight: (a) a backup-vendor account/export for a
real tenant, or Atlassian org-admin Backup and Restore entitlement +
an empty sandbox in the same org/region; (b) operator API credentials
(`ATLASSIAN_BASE_URL/EMAIL/API_TOKEN`) for the credentialled
live-tenant snapshot path. None exists in this environment and none was
created. With (a), an operator proves it as follows:

1. Restore for real: vendor restore, or org admin runs Atlassian Backup
   and Restore (admin.atlassian.com → Data management → Backup and
   restore) into an **empty** sandbox, same organization and
   data-residency region, backup younger than 30 days. Note the known
   blindspot: Marketplace app data is not in Atlassian backups — cover
   it via signed dependency/coverage evidence, not by assumption.
2. Export the restored scope as a `backupblindspot-export/v1` bundle:
   JSON arrays (bare or REST-wrapped `{values:[...]}`) named
   `projects.json`, `spaces.json`, `issues.json`, `pages.json`,
   `users.json`, `groups.json`, `automation-rules.json`, `app-data.json`,
   `permission-schemes.json`, `workflows.json`, `statuses.json`,
   `attachments.json` (manifest with `path`, `bytes`, `sha256`,
   `issueKey`) + attachment binaries under `attachments/`, and
   `export.json` with honest `source`/`exportedAt`. A single wrapping
   top folder in the zip is fine; unreadable files fail explicitly.
3. Enroll a connector key: `node connector/keygen.mjs`, site admin
   enrolls the public key via `enrollConnector` bound to the tenant
   cloudId with kind `drill` (record owners cannot self-enroll); keep
   the private key outside Forge.
4. Run the drill into an empty target and sign:
   `BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/restore-drill.mjs --bundle restored-export.zip --target ./restore-target --site-id <tenantCloudId> --record-id BB-LIVE-CHECK --connector-id vendor-drill --bundle-origin vendor-export --operator "<name>" --organization "<org>" --scope-fingerprint <hex from live check> --source "vendor export restore drill"`
   (Atlassian path: `--bundle-origin atlassian-export`). The origin
   guard rejects synthetic/snapshot bundles relabelled as
   vendor/Atlassian and requires operator+organization attestation.
5. Verify before submitting, both independent verifiers must print
   `ok:true`: `node connector/verify-evidence.mjs evidence.json <publicKey>`
   and `python3 connector/verify-evidence.py evidence.json <publicKey>`.
   Then submit the signed evidence to the app; RECOVERABLE additionally
   requires unchanged scope fingerprint, met RTO/RPO, ready dependency
   graph, and clean reconciliation — a passing drill alone is not
   RECOVERABLE.
6. Until one of those exists: verdicts stay fail-closed
   (UNVERIFIED / RECOVERY NOT PROVEN), and other-organization validation
   remains unproven. See docs/EXTERNAL-VALIDATION.md.

## Recheck + anti-vacuous-pass hardening (19 Dec 2026 22:30 WIB)

Access re-checked 22:30 WIB: `ATLASSIAN_*`, `FORGE_*`, `JIRA_*`,
`CONFLUENCE_*` operator credentials all absent; no vendor account/export;
`forge whoami` and headless `forge install --non-interactive` both return
`[NOT_LOGGED_IN]`. Real vendor/Atlassian restore remains **NOT PROVEN**,
and a fresh clean-site installation was **not** performed: it needs an
operator with (a) Forge login (`FORGE_EMAIL` + `FORGE_API_TOKEN`, or
interactive `forge login`) and (b) a clean Atlassian site where they are
admin with Jira + Confluence, then
`forge install -e production -s <site>.atlassian.net -p jira --confirm-scopes --non-interactive`
(and `-p confluence`). Creating that site is an account signup only the
account owner can do; none was fabricated here.

Hardening shipped in repo (tests 140/140): the semantic gate previously
accepted `checkedCount: 0` on every check — a signed drill could claim
120 restored issues while validating none of them (vacuous pass). Engine
gate (`semanticValidationOk`), Node verifier and Python verifier now all
require each check's `checkedCount` to cover the restored counts it
claims (issue/page/attachment/permission/workflow/status floors, plus
metadata/duplicate floors over the four keyed collections) and require
complete semantic counts for all five collections reconciled against
`countsAfter`. Committed evidence verdicts unchanged (v2 `ok:true` both
verifiers; v1 + live-tenant snapshot `ok:false` fail-closed). Fresh
synthetic drill rerun 22:32 WIB (ephemeral key, private key deleted):
23 files, 8/5/120/40/10, semantic ok, both verifiers `ok:true`,
origin `synthetic`, `productionEvidence:false` — pipeline proof only.
Production remains v3.13.0; the engine-side floor is in repo pending the
next operator deploy, the stricter independent verifiers are effective
immediately for anyone checking evidence.

## Recheck 20 Dec 2026 04:41 WIB
Various-data rerun: synthetic drill v2 ok:true (Node+Python), live-tenant
snapshot ok:false fail-closed, restore/snapshot tests 18/18. No vendor
account/export or org-admin entitlement found; real vendor/Atlassian
export, clean-site restore, and vendor restore remain NOT PROVEN. Do not
upgrade any claim until the operator evidence package in
docs/REAL-EXPORT-RESTORE-BLINDSPOT.md exists.

## Update 20 Dec 2026 — vendor restore proven (Rewind, KAN-7 → KAN-8)
Real vendor restore executed via Rewind; the permanently deleted KAN-7 was restored as KAN-8 and verified
(summary/status/priority/reporter preserved; key not preserved, Created
reset). This supersedes the "no vendor account / vendor restore NOT
PROVEN" access notes above. Blindspot scope unchanged: full-tenant,
Confluence, pure clean-site, and app/automation/permission/IdP recovery
remain NOT PROVEN; operator runbook above still applies for those.
Production v3.16.0; tests 140/140.

## Update 20 Dec 2026 — empty-target drill over real export files
The real export files from the 20 Dec run (Jira SRT2/SVS2 CSV all-fields,
Confluence SRT2 HTML zip, Confluence SVS2 space-export zip) were converted
to `backupblindspot-export/v1` (`connector/real-export-bundle.mjs`, user
account ids redacted) and restored into a verified-empty isolated target
(`connector/empty-tenant-drill.mjs`): 2 projects, 2 spaces, 7 issues,
12 pages, 1 attachment; counts/rehash/attachment manifest matched; 12/12
seed markers present in the restored target; semantic referential checks
pass (7/12/1, metadata/duplicates 24) while permission/workflow/status
registry checks are unchecked (registries absent from export files), so
semantic `ok:false` fail-closed. Signed receipt + drill evidence in
`docs/empty-tenant-drill/` (ephemeral key, private key discarded):
independent Python receipt verifier `ok:true`; both evidence verifiers
`ok:false, semantic restore validation not ok`; 5/5 tamper self-tests
detected; verdict RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN,
`productionEvidence:false`. This closes the export-file-to-empty-target
chain; it does NOT prove a pure clean/empty Atlassian tenant restore,
Atlassian Backup and Restore, or Confluence vendor restore — exact
remaining operator steps in docs/EMPTY-TENANT-DRILL.md. Origin hardening:
`productionEvidence` now requires a declared tenant target kind; isolated
targets can never be labelled clean-site proven. Tests 200/200.
Semantic Recovery Diff (20 Dec 2026) now also diffs source vs restored
bundle in the drill harness and embeds the summary + signed Recovery
Evidence Certificate in new empty-target receipts (score never 100 over
unverified/missing/changed; recorded-real fixture 25/100 RECOVERY NOT
PROVEN; docs/SEMANTIC-RECOVERY-DIFF.md). Pure clean/empty Atlassian tenant
restore remains NOT PROVEN.
