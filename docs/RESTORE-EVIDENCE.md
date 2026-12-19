# Restore evidence — what is proven, what is not (19 Dec 2026)

**Backup success ≠ recovery proven.** This file is the honest boundary of
restore evidence for BackupBlindspot. Nothing here claims a vendor or
Atlassian restore that did not happen.

## Access reality (checked 19 Dec 2026)

| Path | Access available | Consequence |
|---|---|---|
| Forge app (production v3.9.0) | Live Jira/Confluence inventory APIs only (25 projects, 12 spaces proven in UI). Forge has **no Backup Management API** and cannot list installed Marketplace apps. | Backup/app-data/drill status can only arrive as signed connector evidence. |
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
2. **Fresh rerun 19 Dec 2026 19:24 WIB** — same synthetic generator +
   `connector/restore-drill.mjs`, ephemeral Ed25519 key (private key
   discarded): counts 23 files / 8 / 5 / 120 / 40 / 10 before = after,
   countsMatch/samplesMatch/attachmentsMatch/semantic all true, origin
   `synthetic`, `productionEvidence:false`; both verifiers `ok:true`.
   Reproducible by anyone from this repo; not committed as new evidence
   because it proves nothing v2 did not.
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

## Harness upgrade (19 Dec 2026, code-only; production stays v3.9.0)

`connector/live-tenant-snapshot.mjs` now also captures, when operator
credentials are supplied, the permission-scheme / workflow / status
registries and per-project permission-scheme associations via official
Jira REST APIs. Each registry read is independent: a failure leaves that
registry absent (semantic check `checked=false`, fail closed) and is
named in `registryFailures` provenance — entries are never invented.
With keys + registries captured, scope/configuration referential
integrity can genuinely pass semantic validation; the origin guard still
forces `productionEvidence:false`, because inventory scope is not
issue/page content recovery. Tests: 121/121.

## What a real proof would require (operator runbook)

1. Vendor path: a backup-vendor account/export for a real tenant, restore
   into an empty target, export the restored bundle, run
   `connector/restore-drill.mjs --bundle-origin vendor-export
   --operator <name> --organization <org>` with an admin-enrolled
   connector key, submit the signed evidence. The origin guard rejects
   synthetic/snapshot bundles relabelled as vendor/Atlassian.
2. Atlassian path: org admin runs Backup and Restore into an empty
   sandbox (same org/region, backup <30 days), then the restored scope
   is inventoried and drilled the same way (`--bundle-origin
   atlassian-export` + operator/organization attestation).
3. Until one of those exists: verdicts stay fail-closed
   (UNVERIFIED / RECOVERY NOT PROVEN), and other-organization validation
   remains unproven. See docs/EXTERNAL-VALIDATION.md.
