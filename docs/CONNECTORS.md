# Connectors

Forge cannot access Backup Management REST APIs (Atlassian documents Forge/
OAuth2 exclusion) and cannot list installed Marketplace apps. A connector
run by the org admin / backup vendor outside Forge signs evidence payloads
(Ed25519 public key enrolled by a site admin via enrollConnector and bound
to the tenant cloudId, or tenant+kind-bound HMAC secret via
BACKUPBLINDSPOT_HMAC_CONNECTORS env, never stored). Record owners cannot
self-enroll keys; demo keys are accepted only on labelled demo records.
Evidence signatures bind connector, kind, recordId, siteId, nonce and expiry;
nonces are consumed atomically and replay with a different payload is rejected. Payload: siteId, items,
backup metadata, completeness attestation; drill payload: restore id, target,
completedAt, measured RTO/RPO, scope fingerprint, content validation.
`connector/keygen.mjs` + `connector/sign-evidence.mjs` are the reference.
Signature proves origin/integrity, not source truth; content validation and
live scope fingerprint are the independent checks. No real vendor connector
has been run for this submission; the in-app signed demo is labelled.

## Restore drill harness + independent verifier (19 Dec 2026)
`connector/restore-drill.mjs` performs a real backup -> empty-target restore
-> recount/rehash validation cycle on an export bundle directory and emits
signed drill evidence in the engine's exact shape. It refuses a non-empty
target (empty-target rule). `connector/verify-evidence.mjs` re-implements
canonical JSON/digest/envelope from this spec without importing the app
engine, so a third party can verify evidence with only the enrolled public
key; engine and independent verifier are tested to agree, and to both
reject forgery.
Run 19 Dec 2026 on a clearly synthetic export bundle (8 projects, 5 spaces,
120 issues, 40 pages, 10 attachments): counts/samples/attachments all
matched, 15 files rehashed, signed evidence + public key in
docs/drill-evidence/ (ephemeral private key discarded after signing).
This proves the drill pipeline end-to-end. It is NOT an Atlassian Backup
and Restore execution and NOT a vendor restore: no vendor credentials were
available, and that remains unproven and unclaimed. A vendor/admin runs the
same harness on their real export, or signs their own drill job evidence.

## Dependency graph evidence + harness v2 (19 Dec 2026)
Dependency evidence kind `dependency`: items are typed graph nodes, payload
carries `edges` (requires). Sign with connector/sign-dependency-graph.mjs
(admin/CMDB/IdP owner; Forge cannot auto-discover external dependencies).
Enroll the connector with kinds including `dependency`.
Restore harness accepts .zip exports (zip-slip rejected), validates the
attachment manifest against restored binaries, and derives RPO from
export.json. Second independent verifier: connector/verify-evidence.py
(Python, RFC 8032 Ed25519, no shared code).

## Policy v5 connector surface (19 Dec 2026)
- Dependency evidence must declare its scope (projects/spaces); the engine
  reconciles it exactly against live Jira/Confluence inventory.
  Live-but-undeclared or declared-but-not-live entries fail closed.
- Drill evidence must carry Semantic Restore Validator per-check detail;
  missing required references (page spaceKey, attachment issueKey, issue
  projectKey/status, project permissionScheme/workflow) are violations,
  absent registries/collections fail closed, boolean-only claims rejected.
- Recovery Evidence Reconciliation cross-checks live inventory, signed
  coverage/dependency evidence, and drill result (fingerprint + restored
  counts); RECOVERABLE requires reconciliation.
- Attestation: `connector/sign-attestation.mjs` signs outside Forge;
  verifier identity is bound to keyId + SHA-256 key fingerprint inside the
  signed body. Wrong-key presentation is rejected by the engine and both
  independent verifiers.
- Python verifier enforces the full engine policy gate (kind, strict/fresh
  timestamps, completeness, coverage shape, dependency structure+scope,
  drill semantic detail), not signature alone.
- Evidence Drift Monitor alerts per event kind with severity and per-kind
  dedupe, on demand and daily via scheduledTrigger. First scheduled
  execution not yet observed; not claimed.
- Still NOT proven: real vendor/Atlassian restore, other-organization
  validation. Video HELD; not submitted.

## Provenance labels + usage metrics (19 Dec 2026, v3.8.0, 113/113 tests)
- Every check result carries a provenance label in the UI banner and in
  Rovo/MCP output: DEMO-SCENARIO (synthetic judge data, NOT production
  evidence), SIGNED DEMO (labelled demo connector, live inventory), or
  PRODUCTION (live inventory + signed evidence gate / scheduled monitor).
  A demo RECOVERABLE is never rendered as production proof.
- Aggregate daily usage metrics count checks by provenance kind only (no
  account/tenant identifiers); demo checks never count toward sustained
  use, which is claimed only after 7 distinct production-check days.
  Sustained use is not yet proven; operational impact unmeasured.
- Bundle-origin guard: a synthetic bundle relabelled as vendor/Atlassian
  is rejected; vendor/Atlassian origin requires operator+organization
  attestation. Real vendor/Atlassian restore remains NOT proven.
- Docs consistency is CI-blocking: `npm run check:docs` fails if
  README/AUDIT version differs from package.json, test claims diverge,
  screenshots duplicate, or provenance/synthetic labels go missing.
