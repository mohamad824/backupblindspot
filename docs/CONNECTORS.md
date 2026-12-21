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
First run 19 Dec 2026 on a clearly synthetic export bundle (8 projects,
5 spaces, 120 issues, 40 pages, 10 attachments): counts/samples/attachments
all matched, 15 files rehashed, signed evidence + public key in
docs/drill-evidence/ (ephemeral private key discarded after signing).
**That v1 evidence is superseded — use docs/drill-evidence-v2/ (harness v2
section below).** v1 predates the semantic-detail policy; under current
policy both independent verifiers return
`{"ok": false, "reason": "semantic restore validation not ok"}` (exit 1)
for it. It is kept only as audit trail and must not be cited as passing
evidence; the current passing evidence is docs/drill-evidence-v2/, verified
`ok:true` by both verifiers (exact commands and expected output in
docs/EXTERNAL-VALIDATION.md). Either run proves only the drill pipeline
end-to-end on a labelled synthetic bundle. It is NOT an Atlassian Backup
and Restore execution and NOT a vendor restore: no vendor credentials were
available, and that remains unproven and unclaimed. A vendor/admin runs the
same harness on their real export, or signs their own drill job evidence.

## Dependency graph evidence + harness v2 (19 Dec 2026)
Dependency evidence kind `dependency`: items are typed graph nodes, payload
carries `edges` (requires). Sign with connector/sign-dependency-graph.mjs
(admin/CMDB/IdP owner; Forge cannot auto-discover external dependencies).
Enroll the connector with kinds including `dependency`.
Completeness must include `inventorySources`: exactly one signed entry per
required class (`marketplaceApp`, `identity`, `automation`, `api`,
`database`, `application`), each `{class, method, itemCount, complete: true}`
with `itemCount` exactly matching the graph nodes of that type. Zero is
allowed only with a stated method (e.g. "Marketplace app inventory export:
none installed"); missing/duplicate/unknown class, missing method,
`complete !== true`, or a count mismatch is rejected fail-closed with the
class named — by the engine and both independent verifiers. The signer
accepts optional per-class `inventoryMethods` in its input JSON; defaults
state the operator inventoried that class and never fabricate
auto-discovery. Honest boundary: a connector can still lie in a signed
per-class attestation, and Forge still cannot auto-discover these classes;
attestation makes the lie explicit, signed, and auditable, not impossible.
Free-text `inventoryScope` alone no longer proves completeness.
Restore harness accepts .zip exports (zip-slip rejected), validates the
attachment manifest against restored binaries, and derives RPO from
export.json. Second independent verifier: connector/verify-evidence.py
(Python, RFC 8032 Ed25519, no shared code).

## Policy v5 connector surface (19 Dec 2026)
- Dependency evidence must declare its scope (projects/spaces); the engine
  reconciles it exactly against live Jira/Confluence inventory.
  Live-but-undeclared or declared-but-not-live entries fail closed.
- Dependency evidence must attest a per-class inventory (`inventorySources`,
  see above): omission of a whole dependency class is rejected, not
  silently treated as "none".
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
  validation. Not submitted.

## Provenance labels + usage metrics + live-tenant snapshot (19 Dec 2026, v3.13.0, 257/257 tests)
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
- Operator bundle shapes (v3.16.0): one-top-folder zip wrapping and
  REST-style wrapped arrays are resolved/unwrapped; unreadable data files
  fail explicitly instead of counting as absent; zip-slip backslash/drive
  entries rejected. Python verifier canonical floats match JS exactly
  (tiny RPO/RTO hours). Rerun 19 Dec 2026 21:53 WIB: synthetic drill
  matched, both verifiers `ok:true`; snapshot evidence `ok:false`.
- Live-tenant snapshot (`connector/live-tenant-snapshot.mjs`, evidence in
  `docs/live-tenant-snapshot/`): snapshot of the proven live inventory
  (25 Jira projects, 12 Confluence spaces) -> archive -> EMPTY local
  target -> recount/rehash -> semantic validation -> signed evidence with
  `bundleProvenance.origin = live-tenant-snapshot` and
  `productionEvidence = false`; relabelling it as a vendor/Atlassian
  restore is rejected, and it can never alone yield RECOVERABLE. The
  committed run matched counts 25/12 -> 25/12 and 6/6 file hashes, but
  project/space keys and permission/workflow/status registries were not
  captured (keys are never invented), so semantic validation fails closed
  and both independent verifiers return `ok:false` — authentic signature,
  recovery NOT proven. Registry capture (permission schemes, workflows,
  statuses, per-project scheme association) was added code-only for
  operator-credential runs; capture failure stays absent, fails closed,
  and is named in provenance. This is NOT a vendor restore and NOT an
  Atlassian Backup and Restore execution; no issue/page contents were
  restored.
- Docs consistency is CI-blocking: `npm run check:docs` fails if
  README/AUDIT/CONNECTORS version or test claims differ from
  package.json/README, the live-tenant snapshot provenance section or
  labels go missing, screenshots duplicate, AUDIT round-3 figures are
  mixed with later state, or the request_restore_drill description
  understates the remediation-issue path.

## Update 20 Dec 2026 — Rewind vendor restore proven (KAN-7 → KAN-8)
Supersedes earlier "no real vendor connector / vendor restore NOT
proven" notes: Rewind restored the permanently deleted Jira issue KAN-7 as KAN-8
(summary/status/priority/reporter preserved; key not preserved, Created
reset to restore time), verified present.
Scoped proof only — full-tenant/Confluence/clean-site/dependency
recovery remains NOT PROVEN (docs/REAL-EXPORT-RESTORE-BLINDSPOT.md).

## Semantic Recovery Diff certificate (20 Dec 2026)
- `connector/semantic-recovery-diff.mjs` diffs source vs restored manifests
  (or bundle directories, or `--recorded-real`) per component
  (data/configuration/permission/workflow/user/dependency):
  IDENTICAL/CHANGED/MISSING/UNVERIFIED, weighted Recovery Completeness Score
  never 100 over changed/missing/unverified, and emits a hash-chained
  Ed25519 Recovery Evidence Certificate
  (`backupblindspot.recovery-evidence-certificate/v1`, canonical JSON per
  the spec above). Verify independently with
  `connector/verify-recovery-certificate.mjs` / `.py` (score re-derived,
  tamper/relabel rejected). Drill evidence may carry the diff summary at
  `validation.semanticRecoveryDiff`; the engine re-derives its score and
  fails contents validation on lost/mutated data or permission components.
  Isolated-empty targets stay `productionEvidence = false`; pure
  clean/empty Atlassian tenant restore remains NOT PROVEN.
  Detail: docs/SEMANTIC-RECOVERY-DIFF.md.

## Semantic manifest capture — source/target (21 Dec 2026, mock-proven)
- `connector/capture-semantic-manifests.mjs` captures source and target
  semantic manifests directly from both Atlassian sites (official REST
  APIs, operator API token via env only: `BB_SOURCE_EMAIL`/`BB_SOURCE_TOKEN`,
  `BB_TARGET_EMAIL`/`BB_TARGET_TOKEN`, fallback `ATLASSIAN_EMAIL`/
  `ATLASSIAN_API_TOKEN`) for all six diff components
  (data/configuration/permission/workflow/user/dependency), then runs the
  Semantic Recovery Diff over the pair. Manifests are directly consumable
  by `connector/semantic-recovery-diff.mjs --source/--restored`.
- Fail-closed: site cloudId + `/myself` identity unproven emits no
  manifest; any component not readable exhaustively (HTTP error, shape,
  pagination short of the reported total, duplicate semantic id) is
  `present: false` with the failure named and partial items discarded, so
  the diff marks it UNVERIFIED with zero credit. Dependency is
  `present: false` by construction unless the operator supplies a complete
  inventory file per side (Marketplace apps, automation rules and IdP
  cannot be listed through an API token; webhooks/application roles are
  recorded as observed-only), capping the score at 90/100 without it.
  Same-site / same-cloudId self-diff is refused. Content, display names,
  emails, webhook URLs and account ids are SHA-256 hashed; token and
  operator email never enter artifacts.
- **Mock-proven only** (12 tests, mock sites): no live capture is claimed
  without operator tokens — the CLI refuses and writes nothing — and
  capture is not a backup, not a restore, and not recovery proof
  (`productionEvidence = false`, `restoreProven = false`). Pure
  clean/empty Atlassian tenant restore remains NOT PROVEN.
  Detail: docs/SEMANTIC-MANIFEST-CAPTURE.md.
- Forge transport (21 Dec 2026, repo-only, not yet deployed): resolver
  `semanticCapture` captures this installation via `api.asApp()` (install
  on source + target, one role per installation; stored latest pair in
  KVS, manifest JSON returned for cross-tenant carry-over) and
  `semanticCaptureDiff` diffs stored/payload pairs over the same shared
  core (`src/semantic-capture.js`). No new scopes/modules, installation
  link unchanged; components the held scopes cannot read fail closed
  `present: false` named. Mock-proven only (7 tests,
  `test/semantic-capture-forge.test.js`); production remains v3.16.0
  until a Forge-login deploy + live invocation on both installations —
  no live Forge capture is claimed yet.
