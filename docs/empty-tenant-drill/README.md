# Empty-target drill evidence (20 Dec 2026)

Signed evidence from restoring the **real** Atlassian export files
(Jira SRT2/SVS2 CSV all-fields, Confluence SRT2 HTML zip, Confluence SVS2
space-export zip) into a **verified-empty isolated directory**.
Target is **NOT an Atlassian tenant**; this is **NOT** a vendor restore
and **NOT** Atlassian Backup and Restore. Pure clean/empty Atlassian
tenant restore remains **NOT PROVEN** — see `docs/EMPTY-TENANT-DRILL.md`.

- `receipt.json` — signed drill receipt
  (`backupblindspot.empty-tenant-drill-receipt/v1`): pre-state emptiness
  (0 entries), source artifact SHA-256/sizes, counts before/after
  (2 projects, 2 spaces, 7 issues, 12 pages, 1 attachment), 12/12 seed
  markers found in the restored target, semantic checks (referential
  pass; permission/workflow/status registries unchecked → semantic
  `ok:false`, fail-closed), 9 blindspots, 5/5 tamper self-tests
  detected, verdict `RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN`,
  `productionEvidence:false`.
- `drill-evidence.json` — signed drill evidence in the engine shape,
  origin `real-export-isolated-target`. Both independent verifiers
  return `ok:false, semantic restore validation not ok` — by design:
  this evidence must not support RECOVERABLE.
- `connector-public-key.txt` — ephemeral Ed25519 public key. The private
  key was discarded by the harness and never written to disk.

Verify:

```sh
PUB=$(cat docs/empty-tenant-drill/connector-public-key.txt)
python3 connector/verify-empty-tenant.py docs/empty-tenant-drill/receipt.json "$PUB"
# {"ok": true, "verdict": "RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN", ...}
node connector/verify-evidence.mjs docs/empty-tenant-drill/drill-evidence.json "$PUB"
python3 connector/verify-evidence.py docs/empty-tenant-drill/drill-evidence.json "$PUB"
# both: {"ok": false, "reason": "semantic restore validation not ok"} (fail-closed)
```

The export artifacts themselves are not committed (operator downloads);
their SHA-256 hashes and byte sizes in the receipt bind this evidence to
those exact files. Anyone holding the same exports can reproduce the
drill with `connector/empty-tenant-drill.mjs` (see
`docs/EMPTY-TENANT-DRILL.md`).
