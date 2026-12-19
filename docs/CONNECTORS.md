# Connectors

Forge cannot access Backup Management REST APIs (Atlassian documents Forge/
OAuth2 exclusion) and cannot list installed Marketplace apps. A connector
run by the org admin / backup vendor outside Forge signs evidence payloads
(Ed25519 public key registered on the record, or HMAC secret via
BACKUPBLINDSPOT_HMAC_CONNECTORS env, never stored). Payload: siteId, items,
backup metadata, completeness attestation; drill payload: restore id, target,
completedAt, measured RTO/RPO, scope fingerprint, content validation.
`connector/keygen.mjs` + `connector/sign-evidence.mjs` are the reference.
Signature proves origin/integrity, not source truth; content validation and
live scope fingerprint are the independent checks. No real vendor connector
has been run for this submission; the in-app signed demo is labelled.
