# Playwright e2e harness — what it is and is not

Run: `npx playwright install chromium` once, then `npm run test:e2e`
from the repo root. Overview of all checks: `docs/TESTING.md`.

Port safety: `reuseExistingServer` is always false and the harness
binds a per-run free ephemeral port (`E2E_PORT` overrides explicitly),
never a fixed shared port — a run cannot silently test a different
application listening on a well-known port; a taken port fails loudly.

## What runs

- `build.mjs` bundles the **real** `src/frontend/index.jsx` with esbuild.
  Only two imports are aliased: `@forge/react` →
  `mocks/forge-react.jsx` (semantic DOM elements: Button→`<button>`,
  Heading→`<h1>/<h2>/<h3>`, Textfield→`<input>`, TextArea→`<textarea>`,
  SectionMessage/Lozenge/Stack/Inline/Code/Spinner→labelled elements) and
  `@forge/bridge` → `mocks/forge-bridge.js` (`view.getContext` returns the
  real `backupblindspot-page` module key; `invoke` posts to the harness
  server).
- `server.mjs` answers `invoke()` by running the **real core** from
  `src/core`, mirroring the production resolvers in `src/index.js`:
  `demo` (demoRecord + evaluate + buildModules + classifyProvenance +
  hash-chained receipt), `verifyChain` (real chain verification over the
  receipts the checks wrote), `semanticRecoveryDiff` (recorded-real
  fixture + signed certificate + remediation plan), `attestation`,
  `usageMetrics`. No canned verdicts: every number the specs assert is
  computed by the shipped engine from the shipped demo evidence.
- `backupblindspot.spec.mjs` drives the page like a user: heading and
  explainer render; judge demo click → SIGNED DEMO banner +
  COVERED / BLOCKED, proof 4/5, NOT PROVEN; fresh drill → RECOVERABLE
  5/5 still labelled demo; forged evidence → UNVERIFIED / UNVERIFIED;
  receipt chain VERIFIED; semantic diff 25/100 RECOVERY NOT PROVEN;
  live-only check fails closed. Screenshots go to `e2e/artifacts/`
  (gitignored; uploaded by CI on failure together with traces).

## Honest boundary

This is a **local UI harness, not live Atlassian evidence**. The Forge
chrome (Atlassian rendering, KVS, asUser/asApp APIs, tenant context) is
mocked or replaced by in-memory stand-ins, so a green run proves the
shipped frontend and core work end to end from the user's side — it does
not prove anything about the live installation. Live proof (production
v3.16.0 UI, live inventory, Rovo, authenticated MCP, receipt chain on the
real site) is recorded separately in `docs/EVIDENCE.md` and
`docs/ATLASSIAN-INTEGRATION.md`.

Resolvers that need a live tenant (`liveCheck`, `signedDemo`,
`registerRecord`, `monitor`, `sendAlertTest`, `semanticCapture`,
`semanticCaptureDiff`) are **not** faked: the harness returns the
production refused shape (UNVERIFIED / UNVERIFIED, proof 0/5) with an
explicit harness-only explanation, and a spec asserts that fail-closed
behaviour.
