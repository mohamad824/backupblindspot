# Live-tenant inventory snapshot drill — 19 Dec 2026

Run: `connector/live-tenant-snapshot.mjs` over the live inventory proven in
the production UI on 19 Dec 2026 (one-atlas-h3p9x.atlassian.net:
25 Jira projects, 12 Confluence spaces). Snapshot bundle -> archive ->
EMPTY local target -> recount/rehash -> semantic validation -> signed
evidence (`snapshot-evidence.json`, ephemeral Ed25519 key, public key in
`connector-public-key.txt`, private key discarded).

Result: counts 25/12 -> 25/12 matched, 6/6 files rehashed identical.
Semantic validation FAILS CLOSED, honestly: project/space keys were not
captured in this run (counts only, keys never invented -> 37 metadata
violations) and permission/workflow/status registries were not captured
(checked=false). Both independent verifiers therefore return
`ok:false, reason: semantic restore validation not ok` — the signature is
authentic, the recovery claim is not proven. That is the point:
**backup/inventory success is not recovery proof.**

This is NOT a vendor (Rewind/Revyz/HYCU) restore and NOT an Atlassian
Backup and Restore execution; no issue/page contents were restored.
`bundleProvenance.origin = live-tenant-snapshot`,
`productionEvidence = false`, so the engine can never verdict RECOVERABLE
from this evidence alone. With operator credentials
(ATLASSIAN_BASE_URL/EMAIL/API_TOKEN) or a keys-captured inventory file the
same harness snapshots real keys; a real vendor/Atlassian restore remains
unproven and unclaimed.
