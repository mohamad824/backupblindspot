# Testing — unit, security, e2e, evidence verification, CI

Every check below runs locally from a fresh clone and again in GitHub
Actions (`.github/workflows/audit.yml`) on every push/PR. Nothing here
deploys, installs, or touches a live Atlassian tenant.

## Unit + security suite

```sh
npm ci
npm test          # 249/249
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

## Restore adversarial suite + Bruno (21 Dec 2026)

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
4. Permission + workflow — live permission 585→325 (322 identical /
   3 changed / 260 missing) lowers score/verdict; workflow structure
   manually identical (operator-attested), API capture UNVERIFIED;
   replica workflow metadata CHANGED.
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
   RECOVERY NOT PROVEN.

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
npm run test:e2e                  # builds harness, runs 7 specs
```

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

Runs the independent verifiers over the recorded bundles:

- `connector/verify-evidence-bundle.mjs` over
  `docs/EVIDENCE-BUNDLE-20261221.json` — recomputes the canonical SHA-256;
  verdict RECOVERY NOT PROVEN, score upper bound 51.1.
- `connector/verify-realistic-tenant.py` over
  `docs/realistic-tenant/evidence-bundle.json` — no shared code with the
  Node engine; recomputes checksum and both scores from component
  credits × weights (raw 72.1, remediated 91).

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
