# Testing — unit, security, e2e, evidence verification, CI

Every check below runs locally from a fresh clone and again in GitHub
Actions (`.github/workflows/audit.yml`) on every push/PR. Nothing here
deploys, installs, or touches a live Atlassian tenant.

## Current state (22 Dec 2026) — read this first

- **307/307** unit/security tests (`npm test`), adversarial suite
  **7/7** (`npm run test:adversarial`), Playwright e2e **7/7**
  (`npm run test:e2e`), `npm run check:docs` and
  `npm run verify:evidence` green; production **v6.8.0** (deployed 22 Dec 2026, installations major 6 Up-to-date).
- Live full-tenant score **90.3/100 RECOVERY PARTIALLY PROVEN**,
  ceiling **93.7** (not RECOVERABLE). Historical rungs — raw restore
  upper bound 51.1/100, then 66.4, 69.5, 70.2, 70.4, 78.5, 87.2, 89.0 —
  are labelled historical wherever they appear below; they are not the
  current verdict.
- Workflow **IDENTICAL 22/22**: project workflow **status structure**
  per issue type, captured via `GET /rest/api/3/project/{key}/statuses`
  (plus status items). Scope limit: the global workflow registry,
  workflow schemes/assignments, transitions, validators, conditions and
  post-functions are not captured, so workflow recovery beyond project
  statuses is NOT PROVEN. The earlier "workflow API capture UNVERIFIED"
  wording describes the pre-fix recorded bundle (21 Dec, before the
  status-structure capture shipped) — it is not the current state.
- Item-level verification report (introduced in historical v6.7.0; current production v6.8.0): every
  changed/missing/extra item named per component with uncapped lists;
  checked by `node --test test/item-level-export.test.js` (5/5, also
  inside `npm test`).
- Recorded live 90.3 export bundle (`docs/recorded-live-90-3/`,
  source label recorded-live-export, certificate `437aca17…`,
  exported `2026-12-21T23:55:16.618Z`, `itemListsComplete=true`):
  judges recompute credits/score 90.3/ceiling 93.7/verdict from the
  exact recorded counts with `npm run verify:recorded-live`
  (independent Node + Python verifiers, also inside
  `npm run verify:evidence`); tamper rejection — including tamper
  with a recomputed checksum — is asserted by
  `test/recorded-live-90-3.test.js` (4 tests). Raw manifests are not
  shipped and not fabricated; screenshot 90.3 is
  pending-browser-video.
- UI workflow-boundary wording in source commit `490d751` is **now deployed**:
  production **v6.8.0** was deployed 22 Dec 2026, installations major 6
  Up-to-date (same major as historical v6.7.0). The production UI shows
  that exact text; the boundary is also stated in README/docs/manifest
  and in the source.

## Unit + security suite

```sh
npm ci
npm test          # 307/307
npm run check:docs
```

The suite covers the deterministic verdict engine, demo scenarios, and the
security surface that must never produce a bypass:

- `test/adversarial.test.js` — tampered drill payload, cross-site replay,
  completeness lies, self-declared dependencies: never RECOVERABLE.
- `test/auth.test.js` — owner/authorized principals only; a stranger cannot
  overwrite a registration.
- `test/critical-fixes.test.js` / `test/audit-round3.test.js` — atomic nonce
  consumption (exact reuse idempotent; same nonce with a different payload,
  record, kind or site rejected), signature binds nonce/expiry/record/tenant,
  forged evidence renders UNVERIFIED in the modules, never covered.
- `test/attestation.test.js` — tampered verdict, wrong key, unsigned and
  expired attestations rejected by both verifiers.
- `test/evidence-verifier.test.js` — the recorded evidence bundle verifies;
  inflating its score/verdict, dropping a not-proven item, or forging its
  checksum is rejected by the independent verifier.
- `test/realistic-tenant.test.js` — tampered replica bundle fails the
  independent Python verifier.
- `test/restore-adversarial-suite.test.js` — the seven named restore
  scenarios below (`npm run test:adversarial`, 7/7).
- `test/recorded-live-90-3.test.js` — recorded live 90.3 bundle:
  Node + Python verifiers recompute 90.3/93.7 from exact counts;
  tampered score/verdict/counts/residuals/certificate/labels rejected
  by both, even with a recomputed checksum.
- `test/item-level-export.test.js` — item-level verification report:
  uncapped full lists, residuals for all six components, every item
  named with structured permission residuals, user registry merged with
  app users hash-only (no email exported), capped diff warns it is not
  exhaustive.

## Restore adversarial suite + Bruno (21 Dec 2026)

The seven scenarios assert the **recorded** 21 Dec evidence bundles
(the historical rungs) plus the labelled replica — that is what makes
tampering/incompleteness checks meaningful. Where a scenario describes
that recorded state (e.g. permission 585→325, workflow API capture
UNVERIFIED in the old bundle), the current live state has since moved
to 90.3/100 RECOVERY PARTIALLY PROVEN (ceiling 93.7) with workflow
IDENTICAL 22/22 project-status structure; see "Current state" above.

```sh
npm run test:adversarial   # 7/7 named scenarios
npm run test:bruno         # 25/25 Bruno-collection checks, no CLI needed
npm run bruno:serve        # optional: bru run bruno --env local
```

1. Empty target only — recorded live target verified empty before
   restore; replica restore refuses any non-empty/unverified pre-state.
2. Counts — live 4/4 projects, 25/25 work items, 5/5 spaces, 23/23
   pages, attachments 96.8 KB (Jira) + 128 KB (Confluence); replica
   issue 96 / comment 202→197 / attachment 61→59 / relation 79→77 /
   page 47, drops named, semantic counts 62→60 and 101→88 kept visible.
3. Identity — vendor key/Created change (live KAN-7→KAN-8; replica
   KAN-7→KAN-35, created-reset), 47 page-id remaps CHANGED, comment
   author+body-hash / attachment filename+size+SHA-256 / relation
   type+endpoints mutation-detected item-level. Live comment/relation
   identity remains UNVERIFIED, zero credit.
4. Permission + workflow — in the recorded bundle, permission
   585→325 (322 identical / 3 changed / 260 missing) lowers
   score/verdict and workflow was only manually identical
   (operator-attested) with API capture UNVERIFIED; replica workflow
   metadata CHANGED. Current live state (22 Dec, after remediation):
   permission credit 0.99 and workflow **IDENTICAL 22/22**
   project-status structure via `/project/{key}/statuses` — global
   workflow registry, schemes/assignments, transitions, validators,
   conditions and post-functions not captured.
5. Dependency — live 7→4, missing target apps named as blindspot
   (replica: FreshMandate, LastDayProof, Rewind apps); absent registry
   UNVERIFIED zero credit; restore-OK/dependency-missing = BLOCKED.
6. Tampering — score/verdict/fingerprint/timestamp/checksum/counts
   edits to the recorded bundle rejected by the Node verifier;
   score/verdict/fingerprint/checksum/pre-state edits to the replica
   bundle rejected by the independent Python verifier; originals
   verify ok:true.
7. Incomplete never RECOVERABLE — any component registry removed =>
   UNVERIFIED zero credit, score <100, RECOVERY NOT PROVEN; stale
   drill STALE-DRILL, forged evidence UNVERIFIED, scope drift not
   RECOVERABLE; only the fresh signed complete drill reaches
   RECOVERABLE, labelled demo. Replica remediation 91.0 still
   RECOVERY NOT PROVEN (replica label; the live full tenant is
   separately 90.3/100 RECOVERY PARTIALLY PROVEN, ceiling 93.7).

Bruno: `bruno/` holds six read-only requests (counts, semantic diff,
dependency, tamper, incomplete, health) against
`connector/restore-evidence-server.mjs`, which recomputes from the
real core and recorded bundle on 127.0.0.1:8792 — no secret/token,
no live tenant. `npm run test:bruno` executes the same checks (25/25)
and runs in CI; with Bruno CLI installed, `bru run bruno --env local`
runs the collection itself. Honest scope: local checks over recorded
bundle + labelled replica, not live Atlassian proof.

## Playwright e2e (user-facing flow)

```sh
npx playwright install chromium   # once
npm run test:e2e                  # builds harness, runs 7 specs (7/7)
```

Port safety: `reuseExistingServer` is always **false** and the harness
binds a per-run free ephemeral port (OS-assigned; `E2E_PORT` overrides
explicitly) — never a fixed shared port. A run therefore cannot
silently test a different application that happens to be listening on
a well-known port; if the chosen port is taken, Playwright fails
loudly instead.

`e2e/` bundles the **real** `src/frontend/index.jsx` with esbuild, aliasing
only `@forge/react` (semantic DOM: Button→button, Heading→h1/h2/h3,
Textfield/TextArea→input/textarea, SectionMessage, Lozenge, …) and
`@forge/bridge`. Bridge `invoke()` calls go to a local harness server that
runs the **real core** from `src/core` — demo record, engine, modules,
provenance, hash-chained receipts, semantic recovery diff — mirroring the
production resolvers. Specs click like a user and assert what renders:
judge demo COVERED / BLOCKED at proof 4/5 with the SIGNED DEMO banner,
fresh drill RECOVERABLE at 5/5 still labelled demo, forged evidence
UNVERIFIED / UNVERIFIED, receipt chain VERIFIED, semantic diff 25/100
RECOVERY NOT PROVEN, and the live-only check failing closed instead of
faking a verdict. Screenshots land in `e2e/artifacts/` (gitignored).

**Honest boundary:** this is a local UI harness, not live Atlassian
evidence. It proves the shipped frontend + core work end to end from the
user's side; live installation/inventory/MCP proof is recorded separately
in docs/EVIDENCE.md and docs/ATLASSIAN-INTEGRATION.md. Live-only resolvers
(live inventory, semantic capture, registration, alerts) refuse
fail-closed in the harness. Details: `e2e/README.md`.

## Evidence verifier (results cannot be quietly edited)

```sh
npm run verify:evidence
```

Runs the independent verifiers over the recorded bundles. Those
bundles record historical rungs, so their verdicts are the verdicts
**at record time**, not the current live state (90.3/100 RECOVERY
PARTIALLY PROVEN, ceiling 93.7):

- `connector/verify-evidence-bundle.mjs` over
  `docs/EVIDENCE-BUNDLE-20261221.json` — recomputes the canonical SHA-256;
  recorded verdict RECOVERY NOT PROVEN, raw-restore score upper bound
  51.1 (the historical starting rung).
- `connector/verify-realistic-tenant.py` over
  `docs/realistic-tenant/evidence-bundle.json` — no shared code with the
  Node engine; recomputes checksum and both scores from component
  credits × weights (raw 72.1, remediated 91; labelled replica, NOT
  live evidence).
- `connector/verify-proven-scope-drill.mjs` + `.py` over
  `docs/proven-scope-drill/` — the narrow PRV1/PRV operator drill,
  RECOVERABLE — PROVEN BY DRILL under its labelled scope only.
- `connector/verify-recorded-live-90-3.mjs` + `.py` over
  `docs/recorded-live-90-3/bundle.json` — the recorded live export
  (recorded-live-export, certificate `437aca17…`): credits, score
  90.3, ceiling 93.7 and PARTIALLY PROVEN verdict re-derived from the
  exact counts (data 37/26/1/1, configuration IDENTICAL 101,
  permission 712/3/0/0, workflow IDENTICAL 22, user 38/3/2/15,
  dependency IDENTICAL 7); recorded facts pinned in each verifier,
  so tampering is rejected even with a recomputed checksum. Raw
  manifests not shipped, not fabricated.

Tampering is detected, not just claimed: editing a copy of either bundle
(score inflated to 100 / verdict flipped / raw score 99.9) makes the
verifier exit non-zero, and `test/evidence-verifier.test.js` +
`test/realistic-tenant.test.js` assert that in the suite. Signed-evidence
verification has two more independent implementations
(`connector/verify-evidence.mjs`, `connector/verify-evidence.py`) covered
by the attestation/dependency/restore-drill tests.

## CI — GitHub Actions

`.github/workflows/audit.yml` runs on every push and pull request:
`npm ci`, `npm test`, `npm run test:adversarial`, `npm run test:bruno`,
`npm run check:docs`, `npm run verify:evidence`,
Playwright e2e (Chromium installed with `--with-deps`; screenshots/traces
uploaded as artifacts on failure), Gitleaks, OSV-Scanner, Trivy, Semgrep,
zizmor, actionlint, CodeQL, and the OWASP ZAP baseline. Actions are pinned
by commit SHA.

## Audit checklist (21 Dec 2026)

Historical snapshot, kept verbatim as the audit record: figures in
this table (249 tests, score upper bound 51.1, workflow API capture
UNVERIFIED, RECOVERY NOT PROVEN) are the state **at audit time** and
are superseded by "Current state (22 Dec 2026)" at the top of this
file (307/307, 90.3/100 RECOVERY PARTIALLY PROVEN, ceiling 93.7,
workflow IDENTICAL 22/22 project-status structure).

Run at commit ca3bb95 (package/source version 3.16.0; Forge production
app version 5.1.0 — see README "Version naming"). No deploy, no
installation-link or video change in this audit.

| # | Check | Verdict | Evidence (exact) |
|---|---|---|---|
| 1 | Unit/regression: `npm ci && npm test` | PASS | First `npm ci` failed `EPERM` on the root-owned default npm cache (`~/.npm/_cacache`); retry with an isolated cache (`--cache /tmp/bb-npm-cache`) exit 0, `package-lock.json` SHA-256 unchanged (`401a7733…`), git tree clean. `npm test`: tests 249, pass 249, fail 0, skipped 0. |
| 2 | Docs/consistency: `npm run check:docs` | PASS | `{"ok": true, "problems": [], "version": "3.16.0", "testClaim": "249", "screenshots": 3}`. Version wording debt resolved by explicit distinction, not renumbering: README now states Forge production app version 5.1.0 (major 5) vs package/source version 3.16.0, and the guard requires that note. Renumbering `package.json` to 5.1.0 was rejected as unsafe: dated "production v3.16.0" claims are true 20 Dec deployment records, the lockfile root version + external-validation expected output are tied to 3.16.0, and no deploy was performed to make a new package version live. |
| 3 | Forge lint | PASS | `forge lint -e production`: "No issues found", exit 0 (0 errors, 0 warnings). Default (development) lint: 0 errors, 0 warnings, 1 approval `MAJOR_VERSION_RULE` (scope modification vs the development environment, still on major 3) — approval not granted, nothing deployed. |
| 4 | Security scan CodeQL + Semgrep + Gitleaks | PASS (via CI) | GitHub Actions run 50761755213, commit ca3bb95, job `audit`, conclusion success; steps Gitleaks, Semgrep (pinned CLI, blocking), CodeQL init, CodeQL analyze all success (plus OSV-Scanner, Trivy, zizmor, actionlint, OWASP ZAP). Locally none of semgrep/gitleaks/codeql/trivy/osv-scanner/zizmor/actionlint is installed; no global install was made, so local scan is not claimed — CI is the evidence. No findings reported by the green run. |
| 5 | Live integration | PASS (tunnel not run) | Read-only `forge install list` (21 Dec 2026): production major version 5, Up-to-date on freshmandate.atlassian.net and freshmandate-restore-20261221.atlassian.net (Jira + Confluence); two older sites remain major 3, Outdated app; development installs major 3, Up-to-date. Recorded live evidence unchanged: empty-target restore (4/4 projects, 25/25 work items, 5/5 spaces, 23/23 pages), live capture 21 Dec 14:22–14:23 WIB (receipt `904e5fcf…`, manifest `2dbad318…`), alert issue KAN-11, scheduled Drift Monitor execution 2026-12-20T20:38:33Z (monitored 0), authenticated MCP `tools/list` = exactly 4 tools. `forge tunnel` was NOT run: it targets the development environment, whose scope set predates the manifest (lint approval above), so tunnelling safely would first need a major-version development deploy/approval — out of scope for this no-deploy audit. No new tunnel or live UI click is claimed. |
| 6 | Playwright e2e: `npm run test:e2e` | PASS | 7 passed (7 specs, real frontend + core over a local harness, labelled not live evidence; live-only check fails closed in the harness). |
| 7 | Evidence tampering: Node + Python verifiers | PASS | `npm run verify:evidence` exit 0: Node bundle ok:true, canonical SHA-256 `d263b48f…`, verdict RECOVERY NOT PROVEN, score upper bound 51.1; Python replica ok:true, raw 72.1, remediated 91, checksum `bfbfe038…`. Tampered copies rejected: Node verifier with score inflated to 100 → ok:false, exit 1; Python verifier with raw score 99.9 → ok:false ("checksum mismatch (tampered)", "raw: score 99.9 != derived 72.1"), exit 1. Originals untouched. |

Honest boundary at audit time (21 Dec, superseded): RECOVERY NOT
PROVEN, live 80+ score not proven, workflow API capture UNVERIFIED,
pure clean/empty Atlassian tenant restore NOT PROVEN. Current honest
boundary (22 Dec): live full tenant **90.3/100 RECOVERY PARTIALLY
PROVEN**, ceiling **93.7**, not RECOVERABLE; workflow **IDENTICAL
22/22** covers only project workflow status structure per issue type —
the global workflow registry, workflow schemes/assignments,
transitions, validators, conditions and post-functions are not
captured. This audit proves the checks above at ca3bb95 plus the
docs/guard sync that records them; it is not a new live restore,
deploy, or UI session.
