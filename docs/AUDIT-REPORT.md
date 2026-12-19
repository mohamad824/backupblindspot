# Independent Audit Report

Pipeline (.github/workflows/audit.yml): fresh npm ci, full test suite,
Gitleaks, OSV-Scanner, Semgrep, CodeQL on push/PR.

Current state 19 Dec 2026: policy v5, 23 rules, 13 modules, **89/89 tests**
pass locally (re-verified 19 Dec 2026 before this sync). Production v3.5.0 /
development v3.4.0 (minor only, no new scopes/modules; installation link
unaffected, re-click before submit).

Suite coverage: engine verdicts (coverage/recovery separate, fail-closed),
demo scenarios, adversarial evidence (forgery, replay, completeness lies,
future/stale evidence, bogus dependencies), authorization, distributed
receipt concurrency (atomic child-claim, fork/orphan audit, legacy
migration, read-back persistence, empty-chain rejection), atomic nonce
anti-replay, strict timestamps, admin-enrolled tenant-bound trust vs
self-registered keys, coverage allowlist/duplicate rejection, tenant
fingerprint, exhaustive pagination, privacy (no hardcoded identity, secret
stripping), Rovo principal normalization, Semantic Restore Validator
(missing required references are violations; absent registries fail
closed; boolean-only claims rejected), Recovery Attestation Record
(verifier identity bound to keyId + SHA-256 key fingerprint; wrong-key
presentation rejected), Evidence Drift Monitor (alert per event kind with
severity, per-kind dedupe, scheduled + on-demand), signed dependency
graph (typed nodes, propagation, cycle detection, scope declaration
reconciled against live inventory), Recovery Evidence Reconciliation
(live inventory vs signed evidence vs drill), restore harness v2 (zip
export, zip-slip rejection, attachment manifest), and independent
verifiers (Node + Python, no shared code; Python enforces the full engine
policy gate, so signature-valid but policy-invalid evidence is rejected).

Authenticated external MCP proven 19 Dec 2026 (admin toggle Enabled, DCR
OAuth, tools/list = 4 tools). Still NOT proven and not claimed: real
vendor/Atlassian restore, other-organization validation, first scheduled
drift execution observed. Video HELD by Zul; not submitted. CI status on
GitHub is the public evidence; latest run before this sync:
50467972145 success.
