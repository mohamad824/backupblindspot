# External validation — honest substitute and protocol

Status 20 Dec 2026: **other-organization validation is NOT proven.**
No second organization has installed BackupBlindspot or signed evidence.
This file does not convert self-validation into external validation. It
gives an independent organization everything needed to validate (or refute)
the claims without trusting us, and states exactly what result would count.

## One-command external validation pack (20 Dec 2026)

The fastest honest path for a third party: one command in a fresh clone
re-verifies **all** committed evidence and emits a signed report. No
`npm install` needed (Node ≥20 standard library + this repo's pure
modules); Python 3 is used for the independent Python verifiers when
present.

```sh
git clone https://github.com/mohamad824/backupblindspot
cd backupblindspot
node connector/external-validation.mjs \
  --org "Your Organization" --validator "Your Name" --role "site admin" \
  --generate-key validator-key.pem \
  --out-dir ./external-validation-report
echo "exit=$?"   # 0 = ALL-CHECKS-PASS
node connector/verify-external-validation.mjs \
  external-validation-report/external-validation-report.json
echo "exit=$?"   # 0 = signature + internal consistency verified
```

(Or `npm run validate:external -- --org …` / `npm run verify:external -- …`.
`--generate-key` writes a new Ed25519 private key, mode 0600, refusing to
overwrite; `--key <pem>` or env `BB_VALIDATOR_PRIVATE_KEY` reuses your own
key; with neither, an ephemeral key is generated, labelled ephemeral, and
its private half discarded. The private key never enters the report.)

The pack runs 18 checks and records each expectation, status, detail,
verifier, and evidence-file SHA-256:

- docs-consistency guard (`check:docs`) and committed-evidence honest
  labels (synthetic/not-vendor, `productionEvidence=false`, `notProven`);
- drill v2 evidence in the Node verifier **as-of `checkedAt`**
  (cryptographic + policy validity) and **as-of now** (freshness), plus
  the independent Python verifier as-of now — after the 7-day window the
  as-of-now checks are expected to fail closed with a stale/expired
  reason, and that expected failure is recorded as a pass;
- negative controls that must fail the semantic policy gate: superseded
  drill v1, the live-tenant snapshot, and the empty-tenant drill evidence
  (Node + Python);
- the empty-tenant receipt in the independent Python verifier (verdict
  must carry RECOVERY NOT PROVEN);
- the recorded-real Semantic Recovery Diff fixture (score 25/100, data
  CHANGED, five components UNVERIFIED) and a Recovery Evidence
  Certificate over it signed with **the validator's own key**, verified
  by both independent certificate verifiers;
- tamper controls (mutated drill v2 and receipt rejected by Node/Python)
  and policy controls (a certificate re-signed by the validator key
  claiming score 100 over an incomplete diff, or relabelling the
  isolated target as clean-site proven, is rejected — signature validity
  is not policy validity).

Output: `external-validation-report.json` (authoritative, signed) and
`external-validation-report.md` (rendering), containing the
**self-declared** organization/validator/role, environment (Node,
platform, Python), repository commit + dirty-working-tree flag, package
version, per-check results, summary, verdict
(`ALL-CHECKS-PASS` / `PASS-WITH-SKIPPED-CHECKS` /
`INCOMPLETE-SKIPPED-CHECKS` / `CHECKS-FAILED`), boundary statements, the
public key + fingerprint, report hash, and the Ed25519 signature. Without
Python 3 the Python checks are recorded `skipped` and the verdict is
INCOMPLETE (exit 1) unless `--allow-missing-python` is passed, which is
disclosed in the report. A failing run still writes its signed report —
a failing report is still evidence.

**Identity boundary (read this before citing a report):** the identity is
self-declared by the signer and `identityVerified` is always `false`; the
signature proves only that the holder of that key produced that report.
Other-organization validation is NOT proven by this report alone. It
becomes evidence of other-organization validation only when an
independent organization publishes the report (and ideally pins its
public key) through a channel that binds it to that organization — a
reader can then pin the key:
`node connector/verify-external-validation.mjs report.json <publicKeyBase64Der>`.
The independent report verifier (`connector/verify-external-validation.mjs`,
no imports from the builder or engine) re-derives the summary and verdict
from the per-check results, requires all 18 checks and the boundary
statements, rejects any `identityVerified:true` claim, and verifies hash
+ signature + fingerprint binding. Re-verifying committed evidence is
not a new restore, historical validity is not freshness, and pure
clean/empty Atlassian tenant restore remains NOT PROVEN — the pack
lowers the cost of real external validation; it does not substitute for
an organization actually doing it. Tests:
`test/external-validation.test.js` (7 tests, incl. re-signed tamper /
verdict-laundering / verified-org-claim rejection and stale-evidence
fail-closed behaviour).

## What a third party can verify today without trusting us

1. Fresh clone, full suite, docs guard:

   ```sh
   git clone https://github.com/mohamad824/backupblindspot
   cd backupblindspot
   npm ci && npm test && npm run check:docs
   ```

   Expected (22 Dec 2026): `npm test` reports 307/307 passing;
   `npm run check:docs` prints `{"ok": true, "problems": [],
   "version": "3.16.0", "testClaim": "307", "screenshots": 3}`
   (pretty-printed). Current live state those checks support:
   90.3/100 RECOVERY PARTIALLY PROVEN, ceiling 93.7, production
   v6.8.0 (deployed 22 Dec 2026, installations major 6 Up-to-date),
   recorded-live bundle certificate `437aca17…`,
   `itemListsComplete=true`, `npm run verify:recorded-live`;
   screenshot 90.3 pending-browser-video; workflow IDENTICAL 22/22
   project-status scope only; UI workflow-boundary wording in source
   commit `490d751` is now deployed in production v6.8.0
   (historical v6.7.0 was the previous production version).

2. Verify the committed drill evidence with two independent implementations
   — `connector/verify-evidence.mjs` (Node) and
   `connector/verify-evidence.py` (Python) — neither importing the app
   engine. Exact commands and expected output are in the next section.

3. Inspect CI on GitHub: tests, Gitleaks, blocking OSV-Scanner, Semgrep,
   CodeQL.

4. Check the three screenshots in `docs/screenshots/` have distinct hashes
   and the drill-evidence source labels say synthetic / not
   Atlassian-vendor.

5. Install via the distribution link on a clean site, run the live
   inventory check (expect UNVERIFIED / UNVERIFIED without signed
   evidence — fail-closed is the correct result, not a bug), then Judge
   Demo (banner must read DEMO-SCENARIO — synthetic judge data, NOT
   production evidence).

## Exact verifier commands and expected output

The verifier takes the evidence file and the enrolled **public** key
(base64 DER, as committed in `connector-public-key.txt`) as arguments.
Exit code 0 means `ok:true`; exit code 1 means `ok:false` with a reason.
Both verifiers enforce the full policy gate (kind, strict/fresh
timestamps, completeness, coverage shape, dependency structure + declared
scope, drill semantic detail), not the signature alone — signature-valid
but policy-invalid evidence is rejected.

Current synthetic drill evidence (v2), verified 19 Dec 2026:

```sh
PUB=$(cat docs/drill-evidence-v2/connector-public-key.txt)
node connector/verify-evidence.mjs docs/drill-evidence-v2/drill-evidence.json "$PUB"
echo "exit=$?"
python3 connector/verify-evidence.py docs/drill-evidence-v2/drill-evidence.json "$PUB"
echo "exit=$?"
```

Expected output, Node verifier (exit 0):

```json
{
  "ok": true,
  "connectorId": "drill-harness-v2",
  "kind": "drill",
  "recordId": "BB-LIVE-CHECK",
  "siteId": "synthetic-tenant",
  "checkedAt": "2026-12-19T08:31:17.929Z",
  "expiresAt": "2026-12-26T08:31:17.929Z"
}
```

Expected output, Python verifier (exit 0):

```json
{
  "ok": true,
  "connectorId": "drill-harness-v2",
  "kind": "drill",
  "recordId": "BB-LIVE-CHECK",
  "verifier": "python-independent"
}
```

Superseded v1 evidence and the live-tenant snapshot must **fail** — that
failure is the expected, correct result under current policy:

```sh
PUB1=$(cat docs/drill-evidence/connector-public-key.txt)
node connector/verify-evidence.mjs docs/drill-evidence/drill-evidence.json "$PUB1"
echo "exit=$?"
PUBS=$(cat docs/live-tenant-snapshot/connector-public-key.txt)
node connector/verify-evidence.mjs docs/live-tenant-snapshot/snapshot-evidence.json "$PUBS"
echo "exit=$?"
```

Expected output for both (exit 1):

```json
{
  "ok": false,
  "reason": "semantic restore validation not ok"
}
```

v1 predates the semantic-detail policy and is superseded by v2 (kept for
audit trail; never cite it as passing evidence). The snapshot's signature
is authentic but its semantic validation fails closed (project/space keys
and registries were not captured and are never invented), so recovery is
not proven by it.

Empty-target drill over the real export files (20 Dec 2026,
`docs/empty-tenant-drill/`, detail in `docs/EMPTY-TENANT-DRILL.md`): the
signed receipt verifies `ok:true` in the independent Python receipt
verifier, while the drill evidence must **fail** in both evidence
verifiers — the export files carry no permission/workflow/status
registries, so semantic validation fails closed and the isolated target
is not an Atlassian tenant (`productionEvidence:false`):

```sh
PUBE=$(cat docs/empty-tenant-drill/connector-public-key.txt)
python3 connector/verify-empty-tenant.py docs/empty-tenant-drill/receipt.json "$PUBE"
echo "exit=$?"   # 0, ok:true, verdict RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN
node connector/verify-evidence.mjs docs/empty-tenant-drill/drill-evidence.json "$PUBE"
echo "exit=$?"   # 1, ok:false semantic restore validation not ok
python3 connector/verify-evidence.py docs/empty-tenant-drill/drill-evidence.json "$PUBE"
echo "exit=$?"   # 1, ok:false semantic restore validation not ok
```

Freshness note: evidence is only fresh for 7 days. After
`2026-12-26T08:31:17.929Z` the v2 commands above are expected to return
`ok:false` with reason `evidence stale (>7d)` or `evidence expired`.
That is correct fail-closed behaviour for old evidence, not tampering;
re-running the drill harness produces fresh evidence.

## Criteria: COVERED is not RECOVERABLE

Two separate verdict machines; no code path turns one into the other.

**COVERED** (coverage axis) requires all of: fresh (≤7d), unexpired,
tenant-bound signed coverage evidence from an admin-enrolled connector;
exactly one item per critical surface (jira, confluence, attachments,
automation, assets, marketplaceAppData, configuration, identityAdmin),
every surface `covered`; completeness attestation whose itemCount matches;
strict ISO timestamps, nonce anti-replay. Anything missing, stale,
duplicated, or unknown fails closed (PARTIAL / UNCOVERED / UNVERIFIED).

**RECOVERABLE** (recovery axis, proof level 5/5) requires COVERED **plus**
all of: a fresh signed restore drill into an **empty** target; semantic
content validation passing all 8 per-check referential-integrity checks
(issue→project, page→space, attachment→issue, permission-scheme,
workflow, status registries, metadata completeness, duplicate keys —
missing required references are violations, boolean-only claims are
rejected); restored counts reconciling with the live scope; measured
RTO/RPO; signed dependency graph reconciled against live inventory with
no blocked/unverified core dependency; Recovery Evidence Reconciliation
across live inventory + signed evidence + drill result; and an unchanged
live scope fingerprint since the drill.

Consequences an external validator should check explicitly:

- Green backup job + COVERED + no drill verdicts
  **COVERED — RECOVERY NOT PROVEN**, never RECOVERABLE.
- Signed metadata / inventory snapshot alone proves at most coverage
  (proof ≤2/5); metadata alone never yields RECOVERABLE.
- A DEMO-SCENARIO or SIGNED DEMO result, even RECOVERABLE, is never
  production proof; the provenance banner must say so.
- Scope drift after a drill, expired evidence, or a stale drill must
  downgrade the verdict (PARTIAL / STALE-DRILL / UNVERIFIED), not keep a
  cached green.

## Evidence Drift Monitor: what counts as observed

The monitor rechecks records and alerts per event kind with severity —
verdict-downgrade (critical), evidence-expired (critical),
new-critical-failure (high), scope-drift (high), evidence-expiring ≤7d
(warning) — with per-kind dedupe, on demand and daily via the Forge
`scheduledTrigger` (`evidence-drift-monitor`, interval `day`, handler
`index.scheduledDriftMonitor`; deployed production v3.4.0, minor version,
no new scopes).

**First scheduled execution: OBSERVED 2026-12-20T20:38:33Z** in
production Forge logs: `BackupBlindspot scheduled-drift-monitor
{"monitored":0,"alerts":0,"errors":0,"records":[]}`. That proves the
scheduled trigger executed; with monitored 0 it does not prove alert
delivery. Earlier history (superseded): deployment alone was not
observation. Re-check 20 Dec 2026: `forge logs -e production -f drift-monitor-fn
--since 3d` returned `NOT_LOGGED_IN` (no Forge credentials are kept in
this environment), and the Forge CLI has no invoke command for scheduled
triggers — manual invocation would need a temporary webtrigger module,
and a webtrigger invocation must never be reported as a scheduled
execution. Per Atlassian's scheduled-trigger docs a trigger starts
shortly after deployment (~5 minutes) and then runs on its interval, so
an artefact may already exist in the installed site's logs/KVS; until it
is read, it is unobserved and unclaimed. The 20 Dec audit also fixed, in
the repo (deployed 20 Dec 2026 21:53 WIB as production v3.16.0): the
handler emitted no `console.log` (return values are ignored by the
platform), `alertProjectKey` could not be set by any resolver (scheduled
alerts could only pend in KVS), one failing record aborted the whole
run (scheduled invocations are not retried), and the function had the
55s default timeout. After the next deploy, each scheduled run emits one
`BackupBlindspot scheduled-drift-monitor {...}` log line.
An execution counts as observed only with a timestamped artefact: a Forge
log invocation of `drift-monitor-fn`, a scheduled-provenance receipt /
usage-metric day (SCHEDULED-PRODUCTION), or the deduplicated Jira alert
issue it created. An external validator reporting drift behaviour must
state which artefact they saw, its timestamp, the event kinds/severities
raised, and whether dedupe suppressed repeats — on-demand runs must be
labelled on-demand, never reported as scheduled executions.

## Protocol for real other-organization validation

An independent org admin:

1. Installs the app on their own site and runs the live check. Expected
   without signed evidence: UNVERIFIED / UNVERIFIED (fail-closed).
2. Generates a connector keypair outside Forge
   (`connector/keygen.mjs`), keeps the private key in their own secret
   store, and enrolls only the public key as site admin
   (`enrollConnector`, bound to their tenant cloudId). Record owners
   cannot self-enroll.
3. Signs coverage and dependency evidence from their CMDB/vendor
   (`connector/sign-evidence.mjs`,
   `connector/sign-dependency-graph.mjs`) and submits it; checks whether
   COVERED is reached only when every critical surface is covered.
4. Restores a real vendor/Atlassian export into an empty sandbox target
   and runs the drill harness on it, e.g.:

   ```sh
   BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/restore-drill.mjs \
     --bundle ./export --target ./restore-target \
     --site-id <tenantCloudId> --record-id BB-LIVE-CHECK \
     --connector-id vendor-drill --source "vendor export restore drill" \
     --bundle-origin vendor-export \
     --operator <name> --organization <org> \
     --scope-fingerprint <hex from live check> --rpo-hours 1
   ```

   `--bundle-origin` is one of `synthetic`, `live-tenant-snapshot`,
   `vendor-export`, `atlassian-export`, `unknown`; vendor/Atlassian
   origin requires `--operator` + `--organization` attestation, and the
   origin guard rejects a synthetic/snapshot bundle relabelled as
   vendor/Atlassian. The harness refuses a non-empty target.
5. Verifies the signed drill evidence with both independent verifiers
   (commands above, with their enrolled public key) and records the exact
   output and exit codes.
6. Re-runs the live check and records both verdicts and the provenance
   label. RECOVERABLE is expected only if every criterion in the
   COVERED≠RECOVERABLE section holds; anything less must read
   RECOVERY NOT PROVEN / PARTIAL / STALE-DRILL / UNVERIFIED.
7. Optionally leaves the app installed ≥24h and reports whether a
   scheduled drift execution artefact (above) appears, and sustained use
   only after 7 distinct production-check days.

## Report template

Copy, fill in, publish or send. Every field that does not apply is
`n/a — <reason>`, never silently omitted. Attach the signed
`external-validation-report.json` from the one-command pack above (and
state the channel that binds the signing key to your organization);
the template below covers the live-tenant parts the pack cannot check.

```text
BackupBlindspot external validation report
Organization: <name, or "anonymous org, <industry/size>">
Validator role: <site admin / vendor / other>
Date (UTC): <YYYY-MM-DD>
App version / environment: <e.g. production v3.16.0>
Site type: <Jira+Confluence, approx. projects/spaces counts only>
Install result: <ok / error + message>
Live check before evidence: Coverage <…> / Recovery <…>, provenance <…>
Connector: <connectorId, kinds enrolled, public-key SHA-256 fingerprint>
Coverage evidence: <source system, checkedAt, verifier output + exit code>
Dependency evidence: <source, scope declared, verifier output + exit code>
Drill: <bundle origin, operator, organization, empty target yes/no,
        counts before/after, semantic checks passed x/8,
        measured RTO/RPO hours, verifier output + exit code (Node + Python)>
Live check after evidence: Coverage <…> / Recovery <…>, proof level <x/5>,
        provenance <…>, scope fingerprint unchanged yes/no
COVERED without drill shown as RECOVERY NOT PROVEN: <yes/no/not tested>
Drift monitor: <on-demand result; scheduled artefact seen yes/no + type +
        timestamp; event kinds/severities; dedupe behaviour>
Sustained use: <distinct production-check days observed>
What this proves: <…>
What this does NOT prove: <…>
Deviations / surprises / bugs found: <…>
```

## Never send secrets

A validation report must never contain any of:

- connector **private** keys or HMAC signing material;
- Atlassian or vendor API tokens;
- passwords or session cookies;
- signed installation links;
- customer content (issue/page bodies, attachment binaries, personal data).

Only the public key (base64 DER or
its SHA-256 fingerprint), the signed evidence JSON after reviewing its
payload, verifier output, hashes, and aggregate counts are shareable.
Note the evidence payload contains `siteId` (tenant binding) inside the
signed envelope: publishing the evidence as-is discloses that identifier,
so publish it only with the organization's consent — otherwise keep the
evidence private and report the verifier commands, outputs, and exit
codes from the local run instead. Redacting fields from signed evidence
breaks the signature by design; a redacted file failing verification is
expected and proves nothing either way.

## Sustained-use evidence

The app records aggregate daily check counts by provenance kind
(DEMO-SCENARIO / SIGNED-DEMO / LIVE-PRODUCTION / SCHEDULED-PRODUCTION) with
no account or tenant identifiers. Demo checks never count toward sustained
use; the UI reports sustained use proven only after 7 distinct
production-check days. Until then operational impact is unmeasured and
unclaimed.
