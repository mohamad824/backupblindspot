# BackupBlindspot — Independent Security Audit (Round 3)

- **Audited commit:** `074084752abc250d08093a1d6100e55404db4e1a` (v3.7.0)
- **Date:** 19 December 2026
- **Scope:** evidence forgery, signature bypass, replay, restore integrity,
  dependency-graph false positives, 23-rule policy bypass combinations,
  Node/Python verifier parity, secrets, SAST, dependency vulnerabilities,
  GitHub Actions supply chain, property-based testing, mutation testing,
  DAST of the public privacy/terms pages.
- **Method:** two independent audit passes (scanner suite + adversarial
  logic audit) against the audited commit, then fixes, regression tests,
  and retest. This is an independent-tool/agent audit pipeline, **not**
  validation by an external organization; other-organization validation
  remains unproven (see `docs/EXTERNAL-VALIDATION.md`).

## Tools and versions

| Tool | Version | Result on audited commit |
|---|---|---|
| Gitleaks | 8.30.1 | Clean: 34 commits + working tree, 0 leaks |
| Semgrep | 1.190.0 | Clean: `p/javascript` + `p/security-audit`, 168 rules, 46 files, 0 findings |
| CodeQL | CLI 2.27.7, js-queries 2.5.2 | 1 finding in a test file, false positive (F-20) |
| OSV-Scanner | 2.8.0 | Clean: 876 lockfile packages, 0 known vulnerabilities |
| Trivy | 0.77.0 | Clean: vuln 0 (incl. dev deps), secret 0, misconfig 0* |
| zizmor | 1.33.1 (offline) | 7 High `unpinned-uses`, 1 Medium `archived-uses`, 1 Medium `artipacked` |
| actionlint | 1.7.12 | Clean (shellcheck/pyflakes rules unavailable locally) |
| OpenSSF Scorecard | 5.7.0 (local) | 5.9/10 local checks; remote mode needs a GitHub token, not scored |
| Stryker | 10.2.0 | Mutation score 72.80% (250 mutants, 182 killed) on verdict/graph/semantic ranges, pre-fix |
| fast-check | 5.0.1 | 10 properties × 1000 runs, seed 20261219: 2 pass / 8 fail pre-fix |
| OWASP ZAP | 2.17.1 | Local run could not reach the target through this VM's proxy (502); **not** counted as clean. Prior valid result: 0 alerts on privacy/terms, 19 Dec 2026. ZAP baseline now runs in CI. |
| Verifier parity harness | custom | 403 cases: 9 decision mismatches + 22 reason mismatches pre-fix |

\* Trivy misconfig evaluated 0 config files in this repo; workflow posture
is covered by zizmor/actionlint/Scorecard instead.

## Findings, fixes, and retest

Core cryptography held: post-signing mutation, evidence transplant,
re-dating, alg confusion, self-registered keys, demo key on a production
record, unknown/duplicate/missing coverage surfaces, graph cycles/orphans,
and stale/future evidence all failed closed. The main weakness was
**verdict gating**: several FAIL rules did not gate the top verdict, so
validly signed but contradictory evidence (a buggy or partially lying
connector) could still produce COVERED/RECOVERABLE. No finding required
less than a valid connector signature except F-03 (display) and F-20
(test code).

### High

- **F-01 Dependency graph not gating.** `backup`/`service` blocked or
  unverified, or an extra blocked node, still yielded
  `COVERED/RECOVERABLE 22/23`. Fix: RECOVERABLE now requires
  `serviceStatus === 'ready'`, no graph blockers, and **all 23 rules
  pass**. Retest: blocked → BLOCKED, unverified → PARTIAL.
- **F-02 Harness failures ignored.** A restore drill whose attachment
  hashes mismatched (`attachmentsMatch=false`) still produced
  RECOVERABLE 23/23 end-to-end. Fix: drill-contents gate rejects
  `attachmentsMatch/countsMatch/samplesMatch === false`, non-empty
  `attachmentFailures`/`mismatches`/`missing`, and `filesChecked === 0`.
  Retest: tampered attachment → PARTIAL, `drill_contents_validated` FAIL.
- **F-03 Forged evidence rendered as coverage.** The verdict was correctly
  UNVERIFIED, but the dashboard matrix showed 8× covered from forged
  evidence. Fix: modules render only evidence whose signed rule passed
  with digest+signature verified; forged evidence shows unverified.
  Retest: matrix 0 covered / 8 unverified.
- **Workflow supply chain (zizmor ×7 High, 2 Medium).** Actions were
  tag-pinned, Semgrep used an archived action with
  `continue-on-error: true`, checkout persisted credentials, and
  `security-events: write` was top-level. Fix: all actions SHA-pinned,
  Semgrep is now a pinned CLI (`semgrep==1.190.0`) and blocking,
  `persist-credentials: false`, permissions least-privilege, Trivy +
  zizmor + actionlint + ZAP baseline added to CI, Dependabot enabled for
  npm and github-actions. Retest: zizmor 1.33.1 and actionlint 1.7.12
  report no findings on the new workflow.

### Medium

- **F-04 Semantic empty bundle passed** (`ok=true` on zero objects) and
  semantic counts were not reconciled. Fix: empty projects/spaces are
  violations; semantic counts must be safe integers ≥ countsAfter and ≥
  live inventory, with projects+spaces > 0.
- **F-05 RTO/RPO type confusion.** `null`, `-999`, `"0"`, `""`, `true`,
  `[]`, `[0]` passed the RTO/RPO gate. Fix: finite numbers ≥ 0 required.
- **F-06 Dependency-evidence nonce never consumed.** Same nonce with a
  different dependency payload was accepted. Fix: dependency nonces are
  consumed; nonce keys are kind-scoped (F-11 false-positive replay of the
  same nonce across kinds fixed at the same time).
- **F-10 Demo trust mislabelled.** A demo-trust result could be labelled
  LIVE-PRODUCTION. Fix: provenance follows audit `trustLevel`; any demo
  trust → SIGNED-DEMO, never production evidence.
- **F-12 Harness manifest authenticity (limitation, documented).** The
  restore-drill manifest is built from the bundle at drill time, so
  content tampering *before* the drill is not detectable except through
  declared attachment hashes. The drill proves copy integrity, not
  authenticity against the original backup. Only a vendor/Atlassian
  restore with vendor-side manifests closes this; still unproven.
- **F-14 Disconnected blocked node ignored.** Any declared node now
  downgrades `serviceStatus`; omitting an edge no longer erases a
  declared dependency.
- **F-15/F-16 Coverage gating.** `covered` + `access:'active'` and
  duplicate live inventory still produced COVERED despite rule FAILs.
  Fix: COVERED requires every coverage-axis rule to pass.
- **F-17 Temporal inconsistency.** Drill completed after evidence
  checkedAt, backup created after checkedAt, and retention expiry in
  year 9999 all passed. Fix: all three rejected (retention claim capped
  at 5 years).

### Low

- **F-07** Non-canonical base64 signatures (junk-appended, byte arrays)
  accepted. Fix: canonical base64 string required in engine and both
  verifiers.
- **F-08** Canonical-JSON ambiguities (`NaN→null`, unsafe integers,
  lone surrogates, astral-key sort order). Fix: explicit canonical spec —
  UTF-16 key order, unsafe/non-finite numbers and lone surrogates throw
  and fail closed.
- **F-09** Signature alg chosen from the envelope, HMAC keyId unchecked.
  Fix: HMAC only for HMAC-only trust; keyId checked when enrolled.
- **F-13** Symlinks inside a restore bundle were followed outside the
  bundle. Fix: harness refuses any symlink in the bundle.
- **F-18** Attestation verifier accepted RECOVERABLE with 0/23 rules and
  a 3650-day window. Fix: internal consistency required (COVERED,
  passed=total, no failed rules, proofLevel 5) and window capped at
  90 days, in engine and both verifiers.
- **F-19** `parseTimestamp` normalized impossible dates (2026-02-30 →
  Mar 2, T24:00). Fix: real calendar validation by component round-trip.
- **F-20 CodeQL false positive.** `js/incomplete-multi-character-sanitization`
  (severity 7.8) in `test/live-fixes.test.js` — a label-length assertion
  stripping tags, never reaching HTML/DOM. The assertion was rewritten
  without the regex so code scanning returns to zero.

### Verifier parity

403 generated cases (baseline, 360 random mutations half re-signed,
targeted semantic/edge/signature mutations, raw-JSON edge cases) run
through both independent verifiers. Pre-fix: 9 decision mismatches
(non-string nonce, integral floats, unsafe integers, lone surrogates,
astral keys) and 22 reason mismatches (Python crashes on malformed
types). Both verifiers were aligned to one canonical spec without
importing the engine. **Retest: 403 cases, 0 decision mismatches,
0 reason mismatches** (43 both-accept, 360 both-reject; stricter policy
rejects 8 previously accepted malformed cases in both).

### Property and mutation testing

fast-check pre-fix: 2/10 properties passed. Post-fix: **9/10 pass**; the
remaining property demanded `checkedCount > 0` for every semantic check,
which legitimately fails for a bundle with zero attachments — the
property was over-strict, and empty-project/space proof is already
rejected by count reconciliation. A deterministic subset (seed
20261219) now runs in CI as `test/property.test.js`.

Stryker pre-fix mutation score was **72.80%** on the verdict, graph
propagation, and semantic gate ranges; manual targeted mutants survived
15/34 against the old suite. The survivors (expiry, freshness, recordId,
site, completeness, trust kinds/site, reconciliation, semantic check-set
length, and F-01…F-19) are now explicit regression tests in
`test/audit-round3.test.js`. Mutation score was not re-measured after
fixes; the 72.80% figure is the pre-fix baseline.

## Before / after

| Measure | Audited commit | After fixes |
|---|---|---|
| Tests | 96/96 | 113/113 |
| fast-check properties | 2/10 | 9/10 (1 over-strict, documented) |
| Verifier parity (403 cases) | 9 decision + 22 reason mismatches | 0 + 0 |
| Blocked dependency node | RECOVERABLE 22/23 | BLOCKED |
| Tampered attachment drill | RECOVERABLE 23/23 | PARTIAL |
| Forged evidence in dashboard | 8× covered shown | 0 covered / 8 unverified |
| zizmor workflow findings | 7 High + 2 Medium | 0 |
| Semgrep in CI | archived action, non-blocking | pinned CLI, blocking |
| Gitleaks / OSV / Trivy / Semgrep / actionlint | clean | clean (now all blocking in CI) |

## Limitations — not proven by this audit

- No real vendor or Atlassian restore drill has been run; Forge cannot
  access the Atlassian Backup Management API and no vendor credentials
  were available. RECOVERABLE is proven only against signed evidence and
  the labelled synthetic drill.
- No other organization has validated the app; sustained production use
  (7 distinct check days) and the first scheduled Drift Monitor execution
  are unobserved.
- The receipt hash-chain proves integrity and order, not source truth; a
  chain forged from zero or a truncated prefix verifies by design, and
  chains over 200 receipts need the documented head-verify path.
- Authorization reachability for edge cases (ownerless record, shared-site
  binding, payload principal) depends on Forge platform context
  guarantees and was not proven exploitable from the repository alone.
- ZAP could not scan from this VM (proxy CONNECT failure); DAST evidence
  is the 19 Dec 2026 0-alert result plus the new CI ZAP baseline.
  Scorecard remote checks (branch protection, code review, maintained)
  were not scored without a GitHub token. zizmor ran offline.
- License file: not added — that is the owner's legal decision
  (Scorecard License check remains 0 until then).
