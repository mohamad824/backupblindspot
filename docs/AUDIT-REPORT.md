# Independent Audit Report

Pipeline (.github/workflows/audit.yml): fresh npm ci, full test suite,
restore adversarial suite, Bruno checks, check:docs, Gitleaks, OSV-Scanner, Trivy, Semgrep, zizmor, actionlint,
CodeQL, OWASP ZAP baseline on push/PR.

**Current state (22 Dec 2026):** production **v6.8.0** (deployed 22 Dec 2026, installations major 6 Up-to-date), tests
**307/307**, live full-tenant diff **90.3/100 RECOVERY PARTIALLY
PROVEN**, ceiling **93.7**; recorded live export
`2026-12-21T23:55:16.618Z`, certificate `437aca17…`,
`itemListsComplete=true`, bundle `docs/recorded-live-90-3/bundle.json`,
`npm run verify:recorded-live`; screenshot 90.3
pending-browser-video. Workflow IDENTICAL 22/22 is project-status
scope only (global registry/schemes/transitions/validators/
conditions/post-functions not captured); UI workflow-boundary wording
in source commit `490d751` is **now deployed** in production
**v6.8.0** (deployed 22 Dec 2026, installations major 6 Up-to-date,
same major as historical v6.7.0).
Historical ladder 51.1 → 87.2 → 89.0 → 90.3, labelled as history.
Demo video (public, 3:03, final, published 22 Dec 2026): https://youtu.be/EsVnLO6ZqGs
(supersedes the 19 Dec 2026 v3 video link in the dated audit below).

State at 21 Dec 2026 (historical): policy v5, 23 rules, 13 modules,
**267/267 tests** then passed locally (Semantic Recovery Diff + Recovery Evidence Certificate added
20 Dec 2026; recorded-real fixture score 25/100 RECOVERY NOT PROVEN, pure
clean/empty Atlassian tenant restore NOT PROVEN). Version naming: package/
source version 3.16.0 (Production v3.16.0 as deployed 20 Dec 2026) is not
the Forge app version — Forge production app version 5.2.0, major version
5 Up-to-date on freshmandate + restore sites (`forge install list`,
21 Dec 2026; two older sites still major 3 Outdated). See README
"Version naming". Full 7-item audit checklist (21 Dec 2026, commit
ca3bb95): docs/TESTING.md — unit 249/249, check:docs ok, Forge lint
production clean, CI security scan run 50761755213 success, live
installs Up-to-date (tunnel not run, reason recorded), Playwright 7/7
local harness, Node+Python evidence verifiers pass originals and
reject tampered copies. No deploy in that audit; installation link
unaffected.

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
verifiers (Node + Python, no shared code; both enforce the full engine
policy gate, so signature-valid but policy-invalid evidence is rejected;
331-mutation parity, 0 reason mismatches), and the live-tenant snapshot
harness (origin/productionEvidence labelling, counts-only fail-closed,
registry capture).

Audit round 2 (19 Dec 2026): dependency overrides updated, OSV scan over
the lockfile reports 0 vulnerable packages, and CI OSV-Scanner is now
blocking (continue-on-error removed). Scope-drift alert identity carries
old->new fingerprint; remediation owner derives from the signed dependency
graph runbook node. Screenshots are three distinct demo states.

Authenticated external MCP proven 19 Dec 2026 (admin toggle Enabled, DCR
OAuth, tools/list = 4 tools). Still NOT proven and not claimed: real
vendor/Atlassian restore, other-organization validation, first scheduled
drift execution observed. Demo video public (4:20):
https://youtu.be/WkrM4BC6R7s. Not yet submitted as of the 19 Dec 2026
pre-submit audit. CI status on GitHub is the public evidence; latest
run before this sync: 50491241221 success (commit ebcb66a).

## Round 3 (19 Dec 2026, audited commit 0740847)

Full report: [INDEPENDENT-SECURITY-AUDIT.md](../INDEPENDENT-SECURITY-AUDIT.md).
Gitleaks 8.30.1, Semgrep 1.190.0, OSV-Scanner 2.8.0, Trivy 0.77.0 and
actionlint 1.7.12 clean; CodeQL 2.27.7 one test-file false positive
(rewritten); zizmor 1.33.1 found 7 High unpinned actions + archived
Semgrep action (all SHA-pinned now, Semgrep pinned CLI blocking, Trivy /
zizmor / actionlint / ZAP baseline in CI, Dependabot on). Logic audit
F-01..F-19 fixed: verdict gating (all 23 rules for RECOVERABLE), harness
failure fields, forged-evidence display, semantic count reconciliation,
RTO/RPO types, dependency nonce, temporal consistency, canonical JSON /
base64, attestation consistency, calendar timestamps. Verifier parity
403 cases: 0 decision / 0 reason mismatches. fast-check 9/10 properties
(1 over-strict, documented); Stryker pre-fix baseline 72.80%. At round-3
close: tests 113/113, production v3.8.0 / development v3.6.0, minor only
(fix commit 94141dc). Later state is under Current state above.
