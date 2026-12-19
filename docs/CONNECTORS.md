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
