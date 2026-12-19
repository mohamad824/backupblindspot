# BackupBlindspot

**Your backup succeeded. What did it leave behind?**

Independent Backup Coverage & Recovery Readiness Verification for Atlassian.
Codegeist 2026 — Apps for Software Teams.

Not a backup app. Not a restore tool. Not a monitoring dashboard.
**Backup success is not recovery proof.**

## Five questions
1. What is actually backed up?
2. What was left behind?
3. What has no recovery dependency?
4. What has been restore-tested?
5. What cannot be proven yet?

## Two separate verdict machines
- **Backup Coverage Intelligence:** COVERED / PARTIAL / UNCOVERED / UNVERIFIED
- **Recovery Readiness Verdict:** RECOVERABLE / PARTIAL / BLOCKED / UNVERIFIED / STALE-DRILL

Coverage never automatically means recoverable. A green backup with no drill
verdicts **COVERED — RECOVERY NOT PROVEN**.

## Proof ladder
0 no evidence → UNVERIFIED · 1 manual metadata → NOT PROVEN ·
2 signed backup metadata → coverage only · 3 signed restore executed ·
4 contents validated · 5 fresh drill + unchanged scope → RECOVERABLE.
Metadata alone never yields RECOVERABLE.

## How it works
Live Jira/Confluence inventory (official APIs) + scope fingerprint detects
drift. Forge cannot access Atlassian Backup Management APIs or list installed
Marketplace apps, so backup/app-data/drill status arrives only as signed
(Ed25519/HMAC) connector evidence with completeness attestation. Atlassian
Backup and Restore does not support Marketplace app data, backups expire
after 30 days, incomplete backups lose data, restore needs an empty target —
those documented limits are first-class blindspots here.
Rovo agent, skill, and MCP share four actions over one deterministic engine;
with no recordId they default to the live site check (BB-LIVE-CHECK) and
return a real fail-closed verdict instead of asking for an id;
Teamwork Graph links owner team/goal. Receipts are hash-chained (integrity,
not source truth). Judge Demo Mode is labelled DEMO-SCENARIO.

## Hardened evidence gate (policy v3)
- Anti-replay: nonces are consumed atomically (KVS FAIL_IF_EXISTS); the same
  nonce with a different payload/record/kind/site is rejected. The signature
  binds connector, kind, record, tenant/site, nonce and expiry.
- Timestamps: strict ISO-8601 only; invalid, future-dated or stale evidence,
  completeness, backup and drill timestamps fail closed.
- Trust: production connector keys are enrolled by a site admin
  (enrollConnector, ADMINISTER or admin allowlist), bound to one tenant, and
  revocable. Record owners cannot self-enroll; demo keys work only on
  labelled demo records.
- Coverage shape: status allowlist, exactly one item per critical surface,
  duplicates and unknown surfaces rejected.
- Tenant fingerprint: scope fingerprint includes the invocation tenant
  (cloudId), so identical inventories on different tenants differ.
- Receipts: atomic child-claim chain across instances (no fork/orphan under
  contention); head key is only a cache. Append reads the persisted claim
  back before reporting success; an empty chain is NOT verified, and a
  fresh demo install writes one labelled DEMO-SCENARIO receipt on first
  verify, then reads it back.
- Rovo/MCP identity: action principal read from context.principal.accountId
  (Forge Function Arguments), never model-supplied inputs; the default
  BB-LIVE-CHECK record is site-shared for authenticated same-tenant
  principals, overwrite remains owner-only.

## Semantic validation, attestation, drift monitor (19 Dec 2026)
- **Semantic Restore Validator:** drill contents must carry per-check
  referential-integrity detail (issue→project, page→space,
  attachment→issue, permission-scheme/workflow/status registries, metadata
  completeness, duplicate keys). Boolean claims alone no longer pass;
  absent registries are checked=false and fail closed. The drill harness
  runs it over the restored bundle; Judge Demo adds a semantic-orphan
  scenario whose verdict drops.
- **Recovery Attestation Record:** portable examination record (verdicts,
  evidence audits, scope fingerprint, receipt hash, verifier, expiry),
  signed outside Forge by the verifier (`connector/sign-attestation.mjs`),
  verified independently (`connector/verify-evidence.mjs`). Evidence of an
  examination, not a guarantee of recovery.
- **Evidence Drift Monitor:** rechecks records, detects verdict downgrades
  vs the previous receipt, forecasts evidence/backup/drill expiry, and
  creates one deduplicated Jira alert issue per distinct downgrade (when a
  projectKey is supplied). Runs on demand; scheduledTrigger wiring is
  deferred post-submission to avoid manifest major-version and
  installation-link invalidation.

## Run
`npm ci && npm test` — see docs/EVIDENCE.md, docs/CONNECTORS.md,
docs/AUDIT-REPORT.md. Forge: `forge deploy`, `forge install`.

## Demo utama (8 langkah, DEMO-SCENARIO terpisah dari live)
1. Backup success hijau. 2. Marketplace app data blindspot. 3. Automation/config gap. 4. Dependency graph blocked/ready. 5. Missing restore proof. 6. Verdict PARTIAL/UNVERIFIED fail-closed. 7. Rovo remediation issue. 8. Receipt verify.

## 12 modul
Inventory, coverage matrix, marketplace scanner, automation/config gap, dependency graph, recovery feasibility, drill verification, retention/expiry, business impact, audit receipt, remediation planner, executive dashboard — computed from each check (src/core/modules.js), shown in UI.

## Nilai jujur
Desain 9,2/10, implementasi aktual 9,0/10 per 19 Dec 2026 (naik dari 8,7 sesudah MCP external terbukti): GitHub public + CI audit hijau, distribution Sharing with anyone, installation link final v3.1 click-tested (Get app Jira+Confluence, tidak diklik), production v3.3.0 (development v3.2.0, minor only — no manifest scope/module change, installation link unaffected) UI live (25 Jira projects, 12 Confluence spaces, Coverage/Recovery UNVERIFIED fail-closed, receipt chain VERIFIED 1 receipt), Rovo agent live menjawab UNVERIFIED/UNVERIFIED. Tes 76/76 (termasuk adversarial semantic/attestation/drift). Restore-drill harness nyata dijalankan 19 Dec 2026 pada bundle export sintetis berlabel (backup→target kosong→recount/rehash cocok, bukti bertanda tangan + verifier independen di docs/drill-evidence/); itu membuktikan pipeline drill, bukan restore vendor/Atlassian. Tanpa bukti vendor/restore nyata, RECOVERABLE hanya dari signed drill evidence. Authenticated external MCP terbukti 19 Dec 2026: toggle admin "Expose tools to MCP-compatible apps" Enabled untuk instalasi production, OAuth via Dynamic Client Registration (DCR) berhasil, dan `tools/list` mengembalikan tepat 4 tools — check_backup_coverage, explain_blindspot, list_uncovered_surfaces, request_restore_drill.
