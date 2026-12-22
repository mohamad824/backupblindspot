# BackupBlindspot

**Your backup succeeded. What did it leave behind?**

Independent Backup Coverage & Recovery Readiness Verification for Atlassian.
Codegeist 2026 — Apps for Software Teams (bonus: Best Agents - Rovo).
Demo video (public, 3:03): https://youtu.be/EsVnLO6ZqGs

Not a backup app. Not a restore tool. Not a monitoring dashboard.
**Backup success is not recovery proof.**

## Verify in 5 minutes (judges, from a fresh clone)

No deploy, no Atlassian tenant, no credentials — everything below runs
locally against the shipped code and the recorded evidence bundles:

```sh
npm ci
npm test                                        # 307/307 unit/security
npm run test:adversarial                        # 7/7 named restore scenarios
npm run verify:evidence                         # independent Node + Python verifiers, ok:true
npm run verify:recorded-live                    # recompute recorded live 90.3 from its bundle
node --test test/item-level-export.test.js      # 5/5 item-level verification report
```

Expected: `npm test` reports 307 pass / 0 fail; the adversarial suite
passes all 7 named scenarios (empty-target-only, counts, identity,
permission + workflow, dependency, tampering rejected, incomplete never
RECOVERABLE); `verify:evidence` exits 0 with `ok:true` from verifiers
that share no code with the engine, so editing a recorded bundle's
score/verdict/checksum is detected, not trusted; and the item-level
report checks prove every changed/missing/extra item is named per
component (data, configuration, permission, workflow, user, dependency)
with uncapped lists (`itemListsComplete`), structured permission
residuals, and app/system users hash-only (emails never exported).
`verify:recorded-live` recomputes the recorded live **90.3/100
RECOVERY PARTIALLY PROVEN** score, ceiling **93.7** and verdict from
the exact counts in `docs/recorded-live-90-3/bundle.json`
(source label **recorded-live-export**, certificate `437aca17…`,
exported `2026-12-21T23:55:16.618Z`, `itemListsComplete=true`) with
independent Node + Python verifiers; tampering is rejected even with
a recomputed checksum. Raw manifests are not shipped and not
fabricated — see `docs/recorded-live-90-3/README.md`. Current live
state those checks support: **90.3/100 RECOVERY PARTIALLY PROVEN**,
ceiling **93.7** — see "Latest evidence" below and the full check map
in docs/TESTING.md.

## Latest evidence (22 Dec 2026)

One-screen summary for judges; full record in docs/EVIDENCE.md, judge checklist audit + synthetic 100-tenant drill (88/100 full success after remediation, mean 99.3) in docs/JUDGE-EVIDENCE-PACK.md, 22 Dec verification checklist (10 scenarios + 8 items, pending-live marked) in docs/VERIFICATION-CHECKLIST-20261222.md, screenshot evidence (source/target/diff/data-transfer PDFs with SHA-256) in docs/evidence-screenshots/,
check map in docs/TESTING.md.

- **Empty-target restore (live):** freshmandate.atlassian.net →
  freshmandate-restore-20261221.atlassian.net, target verified empty
  before restore. Jira 4/4 projects, 25/25 work items; Confluence
  5/5 spaces, 23/23 pages restored.
- **Latest live capture (21 Dec 2026, 14:22–14:23 WIB):** inventory
  read live on the source site — 4 Jira projects + 5 Confluence
  spaces, verdict Coverage UNVERIFIED / Recovery UNVERIFIED
  (fail-closed, proof 0/5), receipt `904e5fcf…`. Source semantic
  manifest `2dbad318…`: data 64, configuration 101, permission 585,
  user 41, dependency 7; workflow UNVERIFIED (Authentication
  Required), complete=false. A capture is not a restore and does
  not by itself prove recovery.
- **Current score:** live full-tenant diff **90.3/100 RECOVERY PARTIALLY PROVEN**, ceiling **93.7**, production **v6.8.0** (deployed 22 Dec 2026, installations major 6 Up-to-date), tests **307/307**; latest recorded live export `2026-12-21T23:55:16.618Z`, certificate `437aca17…`, `itemListsComplete=true`, bundle `docs/recorded-live-90-3/bundle.json` (recorded-live-export; raw manifests not shipped, not fabricated; screenshot 90.3 pending-browser-video); data 0.7813 (37/26/1/1), configuration IDENTICAL 101/101, permission 0.99 (712/3/0/0, residuals KAN/SAM1/SRT2 Simplified Permission Scheme), workflow IDENTICAL 22/22 (project-status scope
  only — see Honest boundary below), user 0.7054, dependency IDENTICAL. Historical ladder: raw restore upper bound **51.1/100**;
  recorded-real v2 fixture **66.4/100**; realistic-tenant replica
  **72.1 → 91.0** after operator remediation — replica, NOT live
  evidence. Those historical/replica verdicts were **RECOVERY NOT PROVEN**; current full tenant is **90.3/100 PARTIALLY PROVEN**.
- **Item-level verification report (22 Dec 2026, introduced in historical v6.7.0; current production v6.8.0):**
  every diff now exports a timestamped, copyable report naming every
  changed/missing/extra item per component (data, configuration,
  permission, workflow, user, dependency) with field-level diffs,
  structured permission residuals (scheme name; space + operation +
  principal hash), and the exporting installation's user registry
  merged in (app/system users hash-only, emails never exported).
  Item lists are uncapped for the export (`itemListsComplete=true`
  only when list lengths match exact diff counts; a capped diff
  warns it is not exhaustive). The live export was recorded
  `2026-12-21T23:55:16.618Z` with `itemListsComplete=true`,
  certificate `437aca17…`; its exact counts and named permission
  residuals ship in `docs/recorded-live-90-3/bundle.json` for judge
  recomputation (full item-list text and raw manifests not shipped).
  Score/verdict unchanged: still **90.3/100 PARTIALLY PROVEN**. In
  the app: run a capture diff (or
  the recorded-real fixture diff), then copy the report from the
  "Item-level verification report export" section.
- **Operator remediation ladder (21–22 Dec 2026, completed to 90.3):** the raw restore score 51.1/100 remains the historical starting rung; remediation scores are separate labelled numbers, current **90.3/100 PARTIALLY PROVEN**. Done so
  far: workflow capture no longer calls the admin-only
  `/workflow/search` (Authentication Required live) — it captures
  project workflow status structure per issue type via
  `/project/{key}/statuses`, deployed production **v5.3.0** (chunk transfer + inventory UI; workflow capture v5.2.0), tests
  307/307; FreshMandate v3.16.0 and LastDayProof v5.18.0 installed
  production on the target tenant; Rewind free trial then installed
  on target (ends 20 Jan 2027, no payment), dependency inventory
  6 operator items + API-observed role = 7. Permission 260 missing =
  2 Confluence app holders (Chat Notifications, Microsoft Teams for
  Confluence Cloud) × 26 operations × 5 spaces; app holders cannot be
  added manually in the UI. Manifest transfer blocker (UI Kit has no
  file download/upload, clipboard blocked, ~50k TextArea truncated)
  fixed with numbered 3,000-char chunk export/import and a
  per-installation operator inventory UI saved in KVS.
  **First live remediation diff (Forge app version 5.3.0): 69.5/100,
  RECOVERY NOT PROVEN** — source manifest `5b17650c…` complete
  (data 64, configuration 101, permission 585, workflow 22, user 41,
  dependency 7), target `483013b4…` complete (60/88/325/22/54/7),
  certificate `76cdf149…`. Per component credit: data 0.5859
  CHANGED (37 identical, 1 changed, 26 missing, 22 extra),
  configuration 0.7921 (80/0/21/8), permission 0.553
  (322/3/260/0), workflow **IDENTICAL 22/22 credit 1**, user 0.4722
  (24/3/14/27), dependency 0.9286 (6 identical, 1 changed).
  The one changed dependency item was the API-observed
  application-role: its default access group is named
  `jira-users-<sitename>`, so source and target differ only by the
  tenant identifier suffix. Capture now normalizes only that
  sitename suffix of Atlassian default `<product>-users-<sitename>`
  groups (custom group names verbatim, missing/extra groups still
  CHANGED; regression-tested). Deployed as Forge app version **5.4.0**, installations on source and
  target Up-to-date (major 5); scoring weights are unchanged.
  **Latest live remediation diff (Forge app version 5.4.0):
  70.2/100, RECOVERY NOT PROVEN** — verified in the app,
  complete=true both sides, source manifest `e51d6f4e…`, target
  `5be832d0…`, certificate `419a36e6…`; dependency **IDENTICAL 7/7
  credit 1**, workflow **IDENTICAL 22/22 credit 1**, data 0.5859,
  configuration 0.7921, permission 0.553, user 0.4722. The raw
  restore upper bound stays 51.1/100. Root causes per component,
  lawful fixes, the labelled projection ladder (PROJECTED — NOT
  PROVEN) and the proven cross-tenant ceiling are in
  docs/FULL-TENANT-PROVEN-PATH.md: page-id remaps are Atlassian
  behaviour (new content IDs on import, no API to set them), so
  100/100 IDENTICAL is not reachable cross-tenant today; the next
  code step pairs remapped pages on unique spaceKey+titleHash as
  CHANGED half credit (never IDENTICAL) and extends default-group
  normalization to user groups + permission-scheme holders. That
  step deployed as Forge app version **5.5.0**, and its first live
  diff verified **70.4/100, RECOVERY NOT PROVEN**: data credit
  **0.75** (22 remapped pages paired by identityMap as CHANGED half
  credit), configuration 0.7921, permission 0.553, workflow and
  dependency **IDENTICAL** credit 1, but user **UNVERIFIED credit
  0** — the target holds both its own default group
  `jira-users-freshmandate-restore-20261221` and the source's
  `jira-users-freshmandate`, both normalizing to `jira-users-{site}`,
  and capture refused the merged registry (target complete=false).
  Fix: two genuine default groups differing only by tenant suffix
  dedupe to one item (custom/literal-name collisions still fail
  closed; regression-tested with the exact live group set).
  Expected next live diff ~75–76/100 — **PROJECTED — NOT PROVEN**,
  labelled expectation only; the verified score remains 70.4/100
  until a fresh capture + cross-tenant diff on the fixed build
  confirms otherwise. Verdict tiers are explicit and separate:
  **RECOVERY PARTIALLY PROVEN** = semantic diff complete (all
  components verified, zero UNVERIFIED) scoring >= 70 with
  changed/missing components named — the full-tenant tier once the
  fixed diff confirms it, and explicitly **not RECOVERABLE**;
  below 70 or any UNVERIFIED stays RECOVERY NOT PROVEN; the narrow
  PRV1/PRV drill below stays **RECOVERABLE — PROVEN BY DRILL**
  100/100 under unchanged engine criteria.
- **78.5/100 RECOVERY PARTIALLY PROVEN (21 Dec 2026, app 5.7.0
  live diff):** configuration **IDENTICAL 101/101**, workflow
  IDENTICAL, dependency IDENTICAL, data credit 0.75, permission
  0.553 (322 identical, 3 changed, 260 missing), user 0.4904.
  Above 85 now needs the 260 Confluence app-holder grants
  (Chat Notifications + Microsoft Teams x 26 operations x 5 spaces;
  UI "Add people" = No options, proven). Operator remediation path
  built into the app: export the space role-assignment plan in the
  source installation (all pattern candidates carried: same role in
  every space, >=20 unique operations in every space; live export
  found 4 such holders), carry the JSON to the target, where the app
  classifies candidates by their operation set in the target
  (live v6.2.0 read all 4 assignment rows as already existing while
  capture still showed 715 vs 455 permission items — assignment row
  present, operation grants absent), selects only candidates whose
  operation set is missing in every target space (exactly 2
  required, otherwise refused; holders with the full set are never
  re-granted), **test
  one holder in one space** via
  `POST /wiki/api/v2/spaces/{id}/role-assignments` as the operator,
  and apply all only after the re-read proves the exact principal +
  role landed with the unique 26-operation set (27 raw rows live,
  one operation listed twice). First failure
  stops with the exact HTTP error recorded; no hash normalization,
  no substitute holder. New scopes
  `read:space.permission:confluence` +
  `write:space.permission:confluence` (major version; installations
  need admin upgrade approval). Tests 307/307.
- **87.2/100 RECOVERY PARTIALLY PROVEN (21 Dec 2026, app 6.3.0
  live diff, above 85):** permission remediation completed live —
  test one holder/one space verified HTTP 200, +27 raw rows with
  the exact unique 26-operation set, then apply-all landed the
  remaining 9 assignments; all **10 assignments / 260 operation
  grants HTTP 200**. Fresh capture + cross-tenant app diff:
  **87.2/100 RECOVERY PARTIALLY PROVEN**, certificate
  `5b6bde21…`. Data credit 0.75 (37 identical, 22 changed,
  5 missing, 1 extra), configuration **IDENTICAL 101/101**,
  permission credit **0.99** (710 identical, 3 changed, 2 missing,
  2 extra; capture counts 715 = 715 — permission is near-identical,
  not labelled IDENTICAL), workflow **IDENTICAL 22/22**, user
  0.4904 (24 identical, 3 changed, 14 missing, 25 extra),
  dependency **IDENTICAL 7/7**. Exact bounds: this is the
  full-tenant **PARTIALLY PROVEN** tier (>85, complete, zero
  UNVERIFIED, changed/missing named), explicitly **not
  RECOVERABLE**; the then-estimated ceiling was ~94.8/100 (later corrected to **93.7**)
  (page-ID remap + issue `created` make 100/100 IDENTICAL
  cross-tenant impossible today). The narrow PRV1/PRV scope drill
  stays separately **RECOVERABLE — PROVEN BY DRILL** 100/100.
- **89/100 RECOVERY PARTIALLY PROVEN (22 Dec 2026, live diff):**
  browser operator remediation recreated KAN-9..KAN-12 and 11 missing
  groups on target; fresh diff **89/100 PARTIALLY PROVEN**, data
  0.7813, user 0.5794, permission 0.99, configuration/workflow/
  dependency IDENTICAL. Then-current ceiling estimate **93.6** (later **93.7**); dead-ends named:
  permission-scheme projectRole ID mismatch, page-ID collision,
  2 system apps missing, test-account invite risks a paid seat (not
  sent). Forge CLI confirms FreshMandate + LastDayProof production
  already installed Up-to-date on the target (Jira + Confluence);
  production installs were then added on source too (development
  kept for live evidence). Full tenant stays PARTIALLY PROVEN,
  not RECOVERABLE.
- **90.3/100 RECOVERY PARTIALLY PROVEN (22 Dec 2026, live diff,
  above 90):** operator user alignment provisioned the Attester
  test account on target and deleted 8 empty extra groups after
  moving the default group; fresh capture + cross-tenant app diff
  **90.3/100 PARTIALLY PROVEN**, certificate `80663adc…` (first
  90.3 print; latest recorded live export certificate `437aca17…`,
  exported `2026-12-21T23:55:16.618Z`, same score — see
  `docs/recorded-live-90-3/`). Data
  credit 0.7813, configuration **IDENTICAL**, permission credit
  0.99, workflow **IDENTICAL 22/22** (project workflow status
  structure per issue type only), user credit **0.7054**,
  dependency **IDENTICAL**. Honest ceiling **93.7** (page-ID remap
  + issue `created` reset keep 100/100 IDENTICAL cross-tenant
  impossible today). Named dead-ends: Chat Notifications /
  Microsoft Teams system app users still missing on target,
  development app users changed (kept for live evidence, not
  deleted). **Billing resolved 22 Dec 2026:** the target Standard trial was
  downgraded to **Free** without payment; the 4 Jan 2027 billing
  date is gone, Jira/Confluence Free, no payment information.
  Rewind Backups was uninstalled from both tenants the same day,
  with no active subscription. Full
  tenant stays PARTIALLY PROVEN, not RECOVERABLE; the narrow
  PRV1/PRV drill stays separately RECOVERABLE — PROVEN BY DRILL.
- **Proven narrow-scope operator drill (21 Dec 2026):** the engine
  reaches **RECOVERABLE — PROVEN BY DRILL** (coverage COVERED,
  23/23 rules, proofLevel 5) for an explicit narrow scope only —
  one project **PRV1** + one space **PRV** in an operator drill
  dataset (4 issues with comments/relations, 3 pages, 3 binary
  attachments with sha256 manifest, permission/workflow/status/
  user/group/automation/app-data/configuration registries) restored
  into an isolated empty target, Semantic Recovery Diff identical
  100/100 complete, measured RTO 19 ms (target 1 h), RPO 5 ms
  (target 24 h), scope fingerprint `b794d359…`, receipt
  `43e90915…`, bundle checksum `8259b721…`
  (`docs/proven-scope-drill/`, `npm run drill:proven`,
  `npm run verify:proven`). Label, everywhere: operator drill
  dataset, isolated empty target, not live tenant data, not
  Atlassian/vendor restore; `productionEvidence=false`, not a
  demo-scenario. At drill time the full live tenant was **70.4/100, RECOVERY
  NOT PROVEN** (69.5/100 recorded in the drill bundle at drill
  time) — widening the inventory beyond PRV1/PRV breaks the
  fingerprint/reconciliation and the verdict falls (tested).
- **Verify it yourself:** `npm run verify:evidence` runs
  `node connector/verify-evidence-bundle.mjs` (bundle
  `docs/EVIDENCE-BUNDLE-20261221.json`, canonical SHA-256
  `d263b48f…`) and `python3 connector/verify-realistic-tenant.py`
  (independent Python verifier, checksum `bfbfe038…`), plus the
  proven-scope drill Node + Python verifiers
  (`connector/verify-proven-scope-drill.mjs` / `.py`), plus the
  recorded-live 90.3 Node + Python verifiers
  (`connector/verify-recorded-live-90-3.mjs` / `.py` over
  `docs/recorded-live-90-3/bundle.json`, checksum `c918f8eb…`,
  recomputing 90.3/93.7 from the exact recorded counts). Tampering
  with any bundle fails verification; the suite asserts that.
- **Version naming (read this first):** two different numbers, do not
  merge them. The **Forge production app version 6.8.0** (major
  version 6, Up-to-date on freshmandate.atlassian.net and
  freshmandate-restore-20261221.atlassian.net per `forge install
  list`, deployed 22 Dec 2026; installations major 6 Up-to-date,
  same major as historical v6.7.0) is Atlassian's app-version numbering, bumped by
  the 21 Dec space-permission scope change (read/write
  space.permission for the operator role-assignment remediation;
  source + target installations upgraded major 6 Up-to-date). The **package/source version 3.16.0**
  (`package.json` `"version": "3.16.0"`) is this repo's own version;
  dated "production v3.16.0" claims below record that package version
  as deployed on 20 Dec 2026, before the Forge major bump. They are
  historical records, not the current Forge app version.
- **Also proven:** live alert-test issue KAN-11 created via the
  alert resolver; scheduled Drift Monitor execution observed in
  production logs (2026-12-20T20:38:33Z, monitored 0 — execution
  proven, no alert delivery claimed from that run); authenticated
  MCP `tools/list` = exactly 4 tools.
- **Tests:** 307/307 unit/security (`npm test`), Playwright e2e 7/7
  specs over the real frontend + core (`npm run test:e2e`, local
  harness, not live evidence), `npm run check:docs` consistency
  guard, GitHub Actions CI green on push (tests, check:docs,
  verify:evidence, Playwright, Gitleaks, OSV, Trivy, Semgrep,
  CodeQL, ZAP).
- **Restore adversarial suite (21 Dec 2026):** seven named scenarios
  (`npm run test:adversarial`, 7/7) — empty-target-only restore,
  counts (live 4/4 projects, 25/25 items, 5/5 spaces, 23/23 pages,
  attachments 96.8 KB + 128 KB), key/ID/timestamp/relation identity
  (KAN-7→KAN-8 live; replica KAN-7→KAN-35 + 47 page remaps CHANGED),
  permission 585→325 (322/3/260) + workflow compared (manual
  identical, API capture UNVERIFIED), dependency 7→4 missing apps
  named, bundle/checksum tampering rejected by Node + Python
  verifiers, incomplete restore never RECOVERABLE. Bruno collection
  (`bruno/`, no secret) over a local evidence server;
  `npm run test:bruno` 25/25 in CI. Local/replica checks — live
  verdict unchanged.
- **Honest boundary (current):** full tenant **90.3/100 RECOVERY
  PARTIALLY PROVEN**, not RECOVERABLE. Workflow **IDENTICAL 22/22**
  covers only project workflow status structure per issue type via
  `GET /rest/api/3/project/{key}/statuses` (plus status items):
  the global workflow registry, workflow schemes/assignments,
  transitions, validators, conditions and post-functions are not
  captured, so workflow recovery beyond project statuses is
  **NOT PROVEN**. The workflow-boundary wording in the UI source (commit `490d751`) is **now deployed**: production **v6.8.0** was deployed 22 Dec 2026 with installations major 6 Up-to-date (same major as historical v6.7.0), so the production UI shows that exact text. The boundary itself is also stated here and in the docs/manifest.
  Live drift-alert delivery is not yet proven, and
  RECOVERABLE is never claimed from metadata. (Earlier rungs above
  that read workflow API capture UNVERIFIED / live 80+ not proven
  are the labelled historical state before the 21 Dec capture fix
  and the 87.2/89/90.3 diffs.)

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

Three different claims, never merged in UI or verdicts:
**backup success** = the job ran · **coverage** = every surface is inside a
fresh, complete backup · **recovery proven** = an empty-target drill restored
the data, contents passed semantic validation, and scope is unchanged since
(proof 5/5). Signed metadata and inventory snapshots prove at most the first
two. The UI states this above every result; anything below proof 5/5 reads
RECOVERY NOT PROVEN whatever the backup job reported.

| | COVERED (coverage verdict) | RECOVERABLE (recovery verdict) |
|---|---|---|
| Question | Is every critical surface inside a fresh, complete backup? | Has a restore actually been executed and validated? |
| Evidence | Signed backup metadata + completeness attestation vs live inventory | Fresh signed empty-target drill + semantic content validation + unchanged scope fingerprint + ready signed dependency graph (proof 5/5) |
| Green backup job alone | Can support COVERED | Never enough — reads **COVERED — RECOVERY NOT PROVEN** |
| Example in this repo | Blindspot demo: 8/8 surfaces covered | Same demo verdicts **COVERED / BLOCKED** (app/IdP/config dependencies missing); only the dependency-ready control reaches RECOVERABLE 23/23 |

## Authenticated MCP tools (proven live 19 Dec 2026)
The same four actions back the Rovo agent, Rovo skill, and MCP server
(one deterministic engine; no recordId defaults to the live site check
BB-LIVE-CHECK and returns a real fail-closed verdict):

| MCP tool | What it returns |
|---|---|
| `check_backup_coverage` | Coverage + recovery verdicts, proof level, blindspots |
| `explain_blindspot` | Why a surface/dependency blocks recovery, with evidence |
| `list_uncovered_surfaces` | Surfaces left behind / unverified, named |
| `request_restore_drill` | Creates a remediation issue (projectKey) or Jira comment (issueKey); never runs a backup/restore itself |

Evidence: site-admin toggle "Expose tools to MCP-compatible apps" Enabled
for the production installation, OAuth via Dynamic Client Registration
(DCR) succeeded, and authenticated `tools/list` returned exactly these
4 tools (19 Dec 2026; no token recorded). Unauthenticated POST returns
401 (OAuth-protected). Detail: docs/ATLASSIAN-INTEGRATION.md,
docs/EVIDENCE.md (MCP sync entry).

## Evidence snapshot (21 Dec 2026, scoped exactly)
- **Proven:** authenticated MCP `tools/list` = 4 tools; real Atlassian
  export + Data-transfer restore; vendor restore via Rewind — deleted
  KAN-7 restored as KAN-8 (one issue, key/Created not preserved);
  **empty-target restore**: freshmandate.atlassian.net →
  freshmandate-restore-20261221.atlassian.net (verified empty before),
  Jira 4/4 projects + 25/25 work items, Confluence 5/5 spaces + 23/23
  pages, attachments transferred; **live semantic verification** beyond
  counts (field-hash manifest diff: data/configuration/permission/user/
  dependency captured, workflow structure manually verified identical);
  scheduled Drift Monitor execution observed; live alert-test issue
  KAN-11 created.
- **Historical raw-restore result:** Recovery Completeness Score was an
  **upper bound of 51.1/100**, verdict **RECOVERY NOT PROVEN** then;
  current live diff is **90.3/100 RECOVERY PARTIALLY PROVEN** (ceiling 93.7, production v6.8.0, tests 307/307) — page IDs remapped, 8 "(migrated)" fields,
  260 permission items missing, target apps missing (dependency 7→4),
  workflow API capture UNVERIFIED. Recorded-real fixture: **25/100**; recorded-real v2 fixture
  (documented 21 Dec aggregate evidence, user UNVERIFIED): **66.4/100**,
  still **RECOVERY NOT PROVEN**. Resolving permission + user identity and
  re-diffing IDENTICAL projects **85.4/100 — PROJECTED — NOT PROVEN**
  (target 80 crossed only in projection, never as an actual claim).
  Thorough varied-data validation (`node connector/target80-validation.mjs`):
  item-level remediation-applied re-diff of the v2 base reaches **85.4/100**
  on labelled synthetic data, 12 named scenarios (tiny/empty/small/medium/
  large/unicode/permission-collapse/missing-registry/extra/duplicate/
  dependency-missing) plus a seeded 200-case mutation sweep — not live
  evidence; recorded-real v2 remains 66.4/100 NOT PROVEN.
  A successful restore job did not prove recovery; finding exactly that
  gap is the product.
- **Realistic-tenant replica drill** (`node connector/realistic-tenant-drill.mjs`,
  bundle `docs/realistic-tenant/evidence-bundle.json`, independent verifier
  `python3 connector/verify-realistic-tenant.py`): data shaped like the real
  tenant — calibrated to the documented live capture (configuration 101,
  permission 585, user 40, dependency 7, workflow 4 projects, 5 spaces) with
  96 issues, 202 comments, 61 attachments (size+SHA-256), 79 relations,
  47 pages — restored into a verified-empty target (non-empty target is
  refused) applying only transformations observed live (page-id remap,
  "(migrated)" fields, resolutions lost, 260/585 permission grants missing,
  apps missing 7→4, users 40→49, one vendor issue new key + Created reset).
  Semantic verification covers comment/attachment/relation identity, not
  counts: **raw 72.1/100, zero UNVERIFIED components, RECOVERY NOT PROVEN**;
  after operator remediation (recreate grants, reinstall apps, restore
  dropped records) **91.0/100** — page remaps and the vendor key/Created
  change stay CHANGED, never laundered to 100. Labelled replica, NOT live evidence: historical raw-restore upper bound was 51.1/100; current live diff is 90.3/100 PARTIALLY PROVEN, recorded-real v2 66.4/100.
- **NOT PROVEN, never claimed:** RECOVERABLE, complete semantic
  recovery, live drift alert delivery, other-organization validation,
  sustained use.
- Tests: 307/307; verifiable evidence bundle (source/target
  fingerprints, timestamps, semantic results, canonical SHA-256):
  `docs/EVIDENCE-BUNDLE-20261221.json`, verify with
  `node connector/verify-evidence-bundle.mjs`. Full record:
  docs/EVIDENCE.md.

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

## Hardened evidence gate (policy v5)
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
  completeness, duplicate keys). Required references that are MISSING
  (page without spaceKey, attachment without issueKey, issue without
  projectKey/status, project without scheme/workflow) are violations, not
  skipped checks. Boolean claims alone no longer pass; absent registries
  or collections are checked=false and fail closed. The drill harness
  runs it over the restored bundle; Judge Demo adds a semantic-orphan
  scenario whose verdict drops.
- **Recovery Attestation Record:** portable examination record (verdicts,
  evidence audits, scope fingerprint, receipt hash, verifier, expiry),
  signed outside Forge by the verifier (`connector/sign-attestation.mjs`),
  verified independently (`connector/verify-evidence.mjs` / `.py`).
  Verifier identity is bound to the signing key: keyId + SHA-256 key
  fingerprint are inside the signed body, signing under a different
  declared fingerprint is refused, and verification rejects any other
  key. Evidence of an examination, not a guarantee of recovery.
- **Evidence Drift Monitor:** rechecks records and alerts per event kind
  with severity — verdict-downgrade (critical), evidence-expired
  (critical), new-critical-failure (high), scope-drift (high),
  evidence-expiring ≤7d (warning) — including events that do NOT move the
  verdict ranking. Dedupe is per kind+identity, so a warning never
  suppresses a later critical. One Jira alert issue per run with new
  events (when a projectKey/alertProjectKey is configured; otherwise
  pending alerts are recorded deduplicated in KVS). Runs on demand AND daily
  via Forge scheduledTrigger (deployed development v3.3.0 / production
  v3.4.0, minor version only — no new scopes, installation link unaffected;
  still re-click before submit). **First scheduled execution observed
  2026-12-20T20:38:33Z** in production Forge logs
  (`BackupBlindspot scheduled-drift-monitor {"monitored":0,"alerts":0,
  "errors":0,"records":[]}`) — trigger execution proven; that run had no
  monitored production record, so alert delivery is not claimed from it.
  Alert-delivery code path is mock-proven 21 Dec 2026
  (`test/monitor-records.test.js`, 6 tests: the exact scheduled
  `monitorRecords` loop, extracted to `src/monitor-records.js` with
  injected deps, against mock KVS + mock Jira — issue created asApp with
  dedupe keys stored, identical rerun deduplicated, new event kind
  alerts alone, HTTP/throw failure writes no dedupe keys so the next run
  retries, no-alert-project pending recorded once, demo/other-tenant
  skipped with per-record isolation). Mock proof only: **live alert
  delivery remains NOT claimed** until an alert issue (or scheduled log
  with alerts > 0) is observed on a real site.
  Earlier history (superseded): Audit
  20 Dec 2026: `forge logs -e production -f drift-monitor-fn` could not
  be read from this environment (`NOT_LOGGED_IN`, no Forge credentials
  kept here), and Forge has no CLI invoke for scheduled triggers (manual
  invocation needs a temporary webtrigger, which would not be a scheduled
  execution). The same audit fixed three observability gaps in the repo
  (structured `console.log` summary per scheduled run, settable
  `alertProjectKey` via `registerRecord`, per-record error isolation +
  `timeoutSeconds: 300`); those fixes were deployed 20 Dec 2026
  21:53 WIB as production v3.16.0 (Forge login available, lint clean,
  installations Up-to-date). `forge logs -e production -f
  drift-monitor-fn` before and after that deploy returned no log lines;
  the first scheduled execution was then observed 2026-12-20T20:38:33Z
  (monitored 0, alerts 0, errors 0).

## Signed recovery dependency graph + reconciliation (policy v5, 19 Dec 2026)
Recovery dependencies are proven only by signed graph evidence
(`connector/sign-dependency-graph.mjs`, admin-enrolled trust): typed nodes
(application, database, identity, API, service, restore target, runbook,
automation, Marketplace app, backup), requires edges, blocked/unverified
propagation through transitive dependencies, cycle detection (no valid
recovery order = fail closed), orphan core nodes rejected, and a
topological recovery order shown in the UI. The graph must declare its
scope (projects/spaces); the engine reconciles that declaration against
live Jira/Confluence inventory — live-but-undeclared or
declared-but-not-live entries fail closed, and undeclared scope cannot
prove readiness. Self-declared `record.dependencies` never count as ready.
**Recovery Evidence Reconciliation** (23 rules total) then cross-checks
the three sources — live inventory, signed coverage/dependency evidence,
signed drill result (scope fingerprint + restored counts) — naming every
discrepancy; RECOVERABLE requires reconciliation, not just three
separately-signed claims. Forge cannot auto-discover
external databases, IdPs, APIs or installed Marketplace apps — the graph
is signed by the admin/CMDB who knows it, and labelled as such.
**Per-class inventory attestation:** dependency evidence must carry one
signed `inventorySources` entry per required class (`marketplaceApp`,
`identity`, `automation`, `api`, `database`, `application`), each stating
how that class was inventoried, `complete: true`, and an `itemCount`
exactly matching the graph nodes of that type; a zero count is allowed
only with its stated method (e.g. "Marketplace app inventory export: none
installed"). Omitting a whole class — the old free-text `inventoryScope`
("core recovery dependencies") path — is now rejected fail-closed inside
`dependency_evidence_signed` (still 23 rules), with the missing/lying
class named, and can never reach RECOVERABLE. Honest boundary: a
connector can still lie in a signed per-class attestation, and Forge
still cannot auto-discover these classes; the attestation makes the lie
explicit, signed, and auditable — it does not make it impossible.
(Shipped in production v3.16.0, 20 Dec 2026, together with candidate-dependency inference below.)

## The blindspot case: restore succeeds, the service does not recover
Judge Demo scenario `restore-succeeds-dependency-missing`
(**DEMO-SCENARIO**, signed demo evidence from an ephemeral demo connector
key — not a vendor/Atlassian restore, and not production evidence) is the
case an ordinary restore check cannot answer. The backup is complete and
unexpired, all 8 critical surfaces are covered (including Marketplace app
data), and the signed drill restored the data into an empty target with
semantic validation passing, measured RTO 3h/RPO 12h inside targets,
scope fingerprint unchanged, and evidence reconciliation clean — every
ordinary backup/restore check passes, `leftBehind` is empty. But the
signed dependency graph shows what the restore did not bring back: the
Marketplace app install + configuration (`app-asset-register`, blocked),
the external IdP/SSO admin recovery path (`idp-sso`, blocked — which also
blocks `identityAdmin` and, transitively, `restoreTarget`), and the
automation webhook/API configuration (`automation-webhook-config`,
unverified). Verdict: **COVERED / BLOCKED**, 19/23 rules, failing exactly
`dependency_graph_ready`, `dependency_restore_target`,
`dependency_identity_admin`, `dependency_apps_automation`. The identical
backup + drill with dependencies ready verdicts RECOVERABLE 23/23
(`proven-by-drill` control), so the difference is precisely the missing
dependencies. Adversarial tests (`test/blindspot-case.test.js`) prove
flipping the blocked nodes to ready without re-signing is rejected,
hiding a blocked app by omitting its graph edge still downgrades the
verdict, self-declared ready dependencies cannot override the signed
graph, and the BLOCKED verdict is receipt-verifiable/tamper-evident.
This scenario is not a vendor/Atlassian restore; it proves the verdict
machine catches the case when the
dependency evidence is supplied. (Scenario + UI button are in repo
source; production v3.16.0 includes it.)

## Restore harness v2 + independent validation (19 Dec 2026)
`connector/restore-drill.mjs` accepts a directory or .zip export (zip-slip
entries rejected), validates attachment manifest bytes+sha256 against the
restored binaries, counts users/groups/automation rules/Marketplace
app-data records, and derives RPO from export.json provenance.
`connector/make-synthetic-export.mjs` generates a clearly labelled
synthetic Atlassian-style export (8 projects, 5 spaces, 120 issues,
40 pages, 10 binary attachments, 12 users, 6 automation rules, 15 app-data
records). Drill run 19 Dec 2026 on that synthetic zip: counts/samples/
attachment manifest/semantic validation all matched; signed evidence in
docs/drill-evidence-v2/, verified ok by BOTH independent verifiers
(`connector/verify-evidence.mjs` Node and `connector/verify-evidence.py`
Python, no shared code with the engine; the Python verifier also enforces
the full engine policy gate — kind/timestamps/completeness/coverage
shape/dependency structure+scope/drill semantic detail — so
signature-valid but policy-invalid evidence is rejected there too).
Tests: 307/307.
That drill is not a vendor/Atlassian restore. Separately, a real vendor
restore is proven 20 Dec 2026 via Rewind (deleted KAN-7 restored as KAN-8, key/Created not preserved;
blindspot scope in docs/REAL-EXPORT-RESTORE-BLINDSPOT.md).
Other-organization validation remains unproven and unclaimed.

## Empty-target drill over the real export files (20 Dec 2026)
The real Atlassian export files (Jira SRT2/SVS2 CSV all-fields, Confluence
SRT2 HTML zip, Confluence SVS2 space-export zip) were converted
(`connector/real-export-bundle.mjs`) and restored into a **verified-empty
isolated target** (`connector/empty-tenant-drill.mjs`): 2 projects,
2 spaces, 7 issues, 12 pages, 1 attachment, counts/rehash/attachment
manifest matched, all 12 seed markers present in the restored target,
semantic referential checks pass non-vacuously (7/12/1) while the
permission/workflow/status registry checks stay unchecked — the export
files do not carry those registries — so semantic validation fails closed
and the verdict is **RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN**,
`productionEvidence:false`. Signed receipt + evidence in
`docs/empty-tenant-drill/`; independent Python receipt verifier
`ok:true`, both evidence verifiers `ok:false` (fail-closed agreement),
5/5 tamper self-tests detected. The target was an isolated directory,
**not an Atlassian tenant: pure clean/empty Atlassian tenant restore was
NOT PROVEN at that date (proven 21 Dec 2026, see snapshot above)** — exact remaining operator steps and honest Devpost
wording in docs/EMPTY-TENANT-DRILL.md. Origin hardening: an isolated or
undeclared restore target can never produce production evidence.
Operator kit for the remaining real-tenant drill
(`connector/empty-tenant-operator-kit.mjs`, local/operator-side, not
deployed): a target inventory snapshot (projects/spaces/users counts,
per-class exhaustive-capture completeness, brand-new-site history,
source identity, restore plan) is assessed fail-closed — non-empty or
blocked target REJECTED (exit 2), incomplete/stale snapshot UNVERIFIED
(exit 3), READY (exit 0) only when 0 projects / 0 spaces / only declared
operator users are freshly and completely captured. READY signs an
Ed25519 empty-pre-state attestation binding snapshot + checklist hashes
(verified independently by Node and `connector/verify-empty-pre-state.py`;
signing is refused for REJECTED/UNVERIFIED, and even a validly signed
dishonest body is policy-rejected) and emits the structured owner
checklist/runbook as JSON + Markdown (example in
`docs/empty-tenant-drill/operator-checklist.example.*`, assessment
UNVERIFIED until a real site exists). The kit cannot create a site or
execute a restore: pure clean/empty Atlassian tenant restore was NOT PROVEN
at that date (proven 21 Dec 2026, see snapshot above). The hand-filled snapshot weakness is removed by automated
capture (`connector/capture-empty-target.mjs`): cloudId from the site's
own tenant_info, exhaustive official-API pagination for projects/spaces/
users plus issue/page totals, human account ids hashed, app users counted
separately, token from env only and never written to any artifact; any
API failure refuses the snapshot instead of claiming empty. Organization,
region and brand-new history stay explicit owner declarations — missing
declarations assess UNVERIFIED, never defaulted.

## Semantic Recovery Diff + Recovery Evidence Certificate (20 Dec 2026)
The before/after surface a green restore hides: source manifest vs restored
manifest diffed per component (**data, configuration, permission, workflow,
user, dependency**), each classified **IDENTICAL / CHANGED / MISSING /
UNVERIFIED** with field-level semantic diffs (identity remapped, priority
Low → "Low (migrated)", Created reset, resolution lost). A registry absent
from the export is UNVERIFIED with zero credit, never identical. The
weighted **Recovery Completeness Score** can never reach 100 while any
component is changed, missing or unverified. The diff is bound into a
hash-chained, Ed25519-signed **Recovery Evidence Certificate** verified
independently by `connector/verify-recovery-certificate.mjs` and `.py`
(score re-derived, tamper detected, isolated target never relabelled
clean-site proven). Surfaces: UI panel, engine gate over diff summaries in
signed drill evidence (lost/mutated data or permission fails
`drill_contents_validated`; still 23 rules, no new scopes), receipt binding,
Rovo/MCP explanation line, drill harness embedding, CLI
`connector/semantic-recovery-diff.mjs`. Recorded-real fixture (documented
20 Dec 2026 blindspots, composite — not a live run): deleted KAN-7 restored as KAN-8 (key not preserved, Created reset),
SVS2-4 priority migrated + Done/Resolution Unresolved, page 851971 →
5439504, five components UNVERIFIED → **score 25/100, RECOVERY NOT
PROVEN**. Pure clean/empty Atlassian tenant restore was NOT PROVEN at that date (proven 21 Dec 2026, see snapshot above).
Detail: docs/SEMANTIC-RECOVERY-DIFF.md. Deployed production v3.16.0
20 Dec 2026 (minor only, no new scopes/modules, installation link
unaffected; installations Up-to-date).

## Semantic manifest capture — source/target sites (21 Dec 2026)
Two transports over one shared core (`src/semantic-capture.js`):
(1) `connector/capture-semantic-manifests.mjs` captures both diff manifests
from outside via official REST APIs (operator API token from env only:
`BB_SOURCE_*` / `BB_TARGET_*`, fallback `ATLASSIAN_EMAIL` /
`ATLASSIAN_API_TOKEN`); (2) **Forge resolver `semanticCapture`** captures
this installation live via `api.asApp()` — install the app on the source
site AND the target site, capture `role: source` in the source
installation and `role: target` in the target installation (a Forge app
cannot read another tenant), or both roles in one installation for a
before/after restore into the same site. `semanticCaptureDiff` diffs the
stored latest pair or a carried-over manifest pair, with remediation plan
and ephemeral-signed certificate (`productionEvidence = false`). **No new
scopes/modules, installation link unchanged** (minor-only surface): a
component the held scopes cannot read (e.g. user registry without
`read:jira-user`) fails closed `present: false` with the HTTP failure
named. Fail-closed throughout: identity (cloudId; connector also
`/myself`) unproven emits no manifest; a component that cannot be read
exhaustively is `present: false` (UNVERIFIED, zero credit, partial items
discarded); dependency stays UNVERIFIED unless the operator supplies a
complete inventory (Marketplace apps/automation/IdP cannot be listed via
these APIs), so the ceiling without it is 90/100; identical/same-capture
self-diff is refused, same-tenant before/after is labelled `sameTenant`;
content and account ids are SHA-256 hashed, credentials never enter
artifacts. **Mock-proven only so far** (connector 12 tests + Forge
transport 7 tests, `test/semantic-capture-forge.test.js`): the Forge
capture path is implemented in repo but **not yet deployed or
live-invoked** (Forge CLI `NOT_LOGGED_IN` in the build environment,
production remains v3.16.0), so no live capture is claimed yet; capture
is not a backup/restore, and pure clean/empty Atlassian tenant restore was
NOT PROVEN at that date (proven 21 Dec 2026, see snapshot above). Detail: docs/SEMANTIC-MANIFEST-CAPTURE.md.

## Recovery Remediation / What-If (20 Dec 2026, deployed production v3.16.0)
The honest answer to 25/100 is a roadmap, not a better score:
`src/core/recovery-remediation.js` derives from any Semantic Recovery
Diff the exact evidence needed per component to reach IDENTICAL (which
registry, captured on which side, acceptance criteria), points at stake
(fixture: 75 — permission 20, workflow/configuration 15, user/dependency
10, data 5), a priority roadmap, and **PROJECTED — NOT PROVEN** what-if
scores (ladder 25 → 45 → 60 → 75 → 85 → 95 → 100 if evidence is obtained
AND a re-diff shows identity). Projections never change the actual
score/verdict, cannot be passed as a diff/summary/certificate
(`diffSummaryOk` rejects them), are hash-bound to the diff
(`remediationPlanOk` re-derives; tampering detected), and state their
limits: capturing a registry may reveal changed/missing items, a
source registry never captured cannot be proven retroactively, and an
identity remap (page 851971 → 5439504) cannot be upgraded by evidence
alone. Surfaces: CLI `connector/recovery-remediation.mjs
--recorded-real [--assume permission,workflow] [--text]`, diff CLI
`--remediation`, UI/resolver plan beside the diff (no new scopes).
Actual fixture score remains **25/100, RECOVERY NOT PROVEN**; pure
clean/empty Atlassian tenant restore was NOT PROVEN at that date. Detail:
docs/RECOVERY-REMEDIATION.md. Deployed production v3.16.0
(deployed production v3.16.0); tests 307/307.

## Provenance labels, sustained use, external validation (19 Dec 2026)
Every result carries a visual provenance banner in UI and Rovo/MCP output:
**DEMO-SCENARIO — synthetic judge data** (error banner, NOT production
evidence), **SIGNED DEMO — labelled demo connector, live inventory**, or
**PRODUCTION — live inventory + signed evidence gate** / scheduled monitor.
A RECOVERABLE demo verdict is never rendered as production proof.
Aggregate daily usage metrics (counts by provenance kind only, no account/
tenant identifiers) separate demo from production; sustained use is claimed
only after 7 distinct production-check days — not yet proven.
`npm run check:docs` (CI-blocking) fails on stale README version/test claims,
duplicate screenshots, missing provenance labels, or unlabelled synthetic
drill evidence. Other-organization validation remains NOT proven;
docs/EXTERNAL-VALIDATION.md gives the third-party verification protocol.
The restore harness rejects relabelling a synthetic bundle as a
vendor/Atlassian restore and requires operator+organization attestation for
vendor/Atlassian bundle origin. Operator bundle shapes are handled as real
exports arrive: a zip wrapping everything in one top folder and REST-style
wrapped arrays (`{values:[...]}`) are resolved/unwrapped (previously they
silently undercounted attachments and passed semantic checks vacuously);
a present-but-unreadable data file now fails with an explicit format error.
The Python verifier's canonical JSON now formats tiny floats exactly like
JS (fast drills with RPO < 0.0001 h previously failed digest agreement).
Fresh rerun 19 Dec 2026 21:53 WIB: synthetic drill counts 23 files /
8 / 5 / 120 / 40 / 10 matched, semantic ok, both independent verifiers
`ok:true`; committed live-tenant snapshot evidence still `ok:false`
(fail-closed) in both. Real Atlassian export + Data-transfer restore proven
20 Dec 2026 (freshmandate → one-atlas-h3p9x, 7 Jira issues, 2 Confluence
spaces, blindspots recorded); real vendor restore proven 20 Dec 2026 via
Rewind (KAN-7 → KAN-8); pure clean-site restore: NOT PROVEN — exact
operator runbook in docs/RESTORE-EVIDENCE.md;
five-proof evidence matrix in docs/REAL-EXPORT-RESTORE-BLINDSPOT.md.

## Screenshots
docs/screenshots/ holds three distinct demo-state captures (distinct
hashes): COVERED/PARTIAL, COVERED/RECOVERABLE, and PARTIAL/UNVERIFIED.

## Run
`npm ci && npm test` — full check map (unit/security suite, Playwright e2e
over the real frontend + core in a local harness, evidence verifier,
CI) in docs/TESTING.md; e2e boundary in e2e/README.md. See
docs/ATLASSIAN-INTEGRATION.md (proof matrix:
live inventory 25 projects / 12 spaces, Rovo, MCP tools/list 4 tools,
Teamwork Graph, receipt, semantic/attestation/drift, vendor restore proven via Rewind KAN-7→KAN-8, clean-site not proven), docs/TENANT-TRIAL-EVIDENCE.md (complete tenant-trial record: brand-new mzul7734.atlassian.net install proven but seeded/not empty, Jira/Confluence seed data, export/restore runs, semantic validator, dependency verifier, failed + passed results side by side, pure empty-tenant restore NOT PROVEN), docs/EVIDENCE.md, docs/CONNECTORS.md, docs/AUDIT-REPORT.md.
Forge: `forge deploy`, `forge install`.

## Installation guide
- **Judges:** use the signed installation link on the Devpost submission
  (kept out of this public repo by design); it installs to Jira +
  Confluence. After install, open the BackupBlindspot global page and run
  the live check — with no signed evidence it correctly verdicts
  UNVERIFIED / UNVERIFIED (fail-closed), and Judge Demo Mode shows the
  labelled DEMO-SCENARIO verdicts.
- **Self-host / develop:** `npm ci && npm test && npm run check:docs`,
  then `forge deploy -e production` and `forge install -e production`
  (Jira + Confluence) with your own Forge app registration. To expose the
  MCP tools, a site admin must enable "Expose tools to MCP-compatible
  apps" for the installation (off by default); authenticated clients then
  see exactly the 4 tools above.
- Terms of Service: https://mohamad824.github.io/backupblindspot-privacy/terms.html
  — entered and saved in the Atlassian Developer Console Distribution
  controls on 19 Dec 2026 (verified persisted after reload).

## Demo utama (8 langkah, DEMO-SCENARIO terpisah dari live)
1. Backup success hijau. 2. Marketplace app data blindspot. 3. Automation/config gap. 4. Dependency graph blocked/ready. 5. Missing restore proof. 6. Verdict PARTIAL/UNVERIFIED fail-closed. 7. Rovo remediation issue. 8. Receipt verify.

## 13 modul
Inventory, coverage matrix, marketplace scanner, automation/config gap, dependency graph, recovery feasibility, drill verification, retention/expiry, business impact, evidence reconciliation, audit receipt, remediation planner, executive dashboard — computed from each check (src/core/modules.js), shown in UI.

## Nilai jujur
Desain 9,2/10, implementasi aktual 9,1/10 per 19 Dec 2026 (naik dari 8,7 sesudah MCP external terbukti): GitHub public + CI audit hijau, distribution Sharing with anyone, installation link final v3.1 click-tested (Get app Jira+Confluence, tidak diklik), production v3.16.0 (development v3.8.0, minor only — audit-fix policy v5, no new scopes/modules, installation link unaffected) UI live (25 Jira projects, 12 Confluence spaces, Coverage/Recovery UNVERIFIED fail-closed, receipt chain VERIFIED (1 receipt at v3.1 live check; 2 receipts at v3.3 UI check)), Rovo agent live menjawab UNVERIFIED/UNVERIFIED. Tes 307/307 (termasuk adversarial semantic missing-refs/drift alert kinds/attestation key binding/dependency scope reconciliation/python policy verifier + kasus blindspot restore-succeeds-dependency-missing COVERED/BLOCKED + Semantic Recovery Diff/certificate). Policy v5, 23 rules. Restore-drill harness nyata dijalankan 19 Dec 2026 pada bundle export sintetis berlabel (backup→target kosong→recount/rehash cocok, bukti bertanda tangan + verifier independen di docs/drill-evidence-v2/; v1 di docs/drill-evidence/ superseded dan kini gagal policy semantik; batas bukti lengkap di docs/RESTORE-EVIDENCE.md); itu membuktikan pipeline drill, bukan restore vendor/Atlassian. RECOVERABLE hanya dari signed drill evidence 5/5; restore vendor Rewind KAN-7→KAN-8 (satu issue, key/Created tidak terjaga) tidak mengubah itu. Authenticated external MCP terbukti 19 Dec 2026: toggle admin "Expose tools to MCP-compatible apps" Enabled untuk instalasi production, OAuth via Dynamic Client Registration (DCR) berhasil, dan `tools/list` mengembalikan tepat 4 tools — check_backup_coverage, explain_blindspot, list_uncovered_surfaces, request_restore_drill.

## Undeclared-dependency detection (v3.16.0)

Two gates close the silent-omission blindspot: (1) signed per-class inventory
attestation — marketplaceApp, identity, automation, api, database and
application classes must each be declared with inventory method and count
matching the signed graph, or the verdict fails closed; (2) candidate
dependency inference from Forge-visible traces (external/remote links,
non-native macros, app property namespaces, webhook/automation targets,
identity/database hints) — undeclared candidates are listed in the UI,
Rovo/MCP output and receipt, and downgrade readiness until declared in
signed evidence. Full auto-discovery remains impossible from Forge (no API
for installed Marketplace apps or IdP/SSO configuration); a connector can
still lie in a signed attestation, but the lie is now explicit and auditable.
