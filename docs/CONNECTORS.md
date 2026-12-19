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
