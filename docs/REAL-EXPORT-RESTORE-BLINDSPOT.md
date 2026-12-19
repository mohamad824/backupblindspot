# Real Atlassian export → clean-site restore → blindspot evidence

Status as of 20 Dec 2026: **real vendor/Atlassian restore NOT PROVEN**.
This document records exactly what is proven, what remains operator/browser
work, and the reproducible evidence package required to close the gap. It does
not relabel synthetic or snapshot evidence as a real restore.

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
| Real Atlassian export | **NOT PROVEN in repo** | Requires an operator-owned Jira + Confluence tenant export. No vendor account/export or Atlassian org-admin Backup and Restore entitlement is available in this environment. |
| Clean-site restore | **NOT PROVEN in repo** | Requires restoring that export into an empty tenant/site, same organization and data-residency region for Atlassian Backup and Restore. Synthetic empty-target drills prove only the drill pipeline. |
| Blindspot detection | **Proven in labelled signed demo; live inventory fail-closed** | `restore-succeeds-dependency-missing`: backup complete, surfaces covered, signed drill semantically validated inside RTO/RPO, but Marketplace app install/configuration and IdP/SSO admin path blocked and automation webhook/API configuration unverified → `COVERED / BLOCKED` 19/23. Identical ready-dependency control → `RECOVERABLE` 23/23. Live tenant inventory (25 Jira projects, 12 Confluence spaces) remains `UNVERIFIED / UNVERIFIED` without signed evidence. |
| Independent verification | **Proven for committed drill/snapshot evidence** | Node and Python verifiers share no engine code. Synthetic drill v2: both `ok:true`. Live-tenant snapshot: both `ok:false, semantic restore validation not ok` (fail-closed). Anti-vacuous-pass floors require semantic `checkedCount` to cover restored counts. |
| Reproducible evidence | **Committed** | `docs/drill-evidence-v2/`, `docs/live-tenant-snapshot/`, `docs/RESTORE-EVIDENCE.md`, `docs/EXTERNAL-VALIDATION.md`, connector harness and both verifiers in `connector/`. Screenshots are labelled demo states in `docs/screenshots/`. |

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
submitting evidence. Until that package exists, real Atlassian/vendor restore
and other-organization validation remain **NOT PROVEN**, and no Devpost claim
should be upgraded.
