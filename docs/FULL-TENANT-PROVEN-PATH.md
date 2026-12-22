# Full-tenant proven path — root causes, lawful fixes, hard limits

**Current status (22 Dec 2026): 90.3/100 RECOVERY PARTIALLY PROVEN, ceiling 93.7, production v6.8.0 (deployed 22 Dec 2026, installations major 6 Up-to-date; UI workflow-boundary wording commit `490d751` now deployed, historical v6.7.0 superseded), tests 307/307; data 0.7813 (37/26/1/1), configuration IDENTICAL 101/101, permission 0.99 (712/3/0/0, residuals KAN/SAM1/SRT2 Simplified Permission Scheme), workflow IDENTICAL 22/22 (project-status scope only), user 0.7054 (38/3/2/15), dependency IDENTICAL 7/7. Latest recorded live export `2026-12-21T23:55:16.618Z`, certificate `437aca17…`, `itemListsComplete=true`, source label recorded-live-export, bundle `docs/recorded-live-90-3/bundle.json` (raw manifests not shipped, not fabricated; screenshot 90.3 pending-browser-video).** Historical status at first writing (21 Dec), all labelled, none merged:

- Raw restore score: **51.1/100 upper bound, RECOVERY NOT PROVEN** (unchanged).
- First live remediation diff (Forge app 5.3.0): **69.5/100, RECOVERY NOT PROVEN**.
- Latest live remediation diff (Forge app **5.4.0**, default-group
  normalization in application-role capture): **70.2/100, RECOVERY NOT
  PROVEN** — verified in the app, complete=true on both sides, source
  manifest `e51d6f4e…`, target manifest `5be832d0…`, certificate
  `419a36e6…`. Dependency **IDENTICAL 7/7 credit 1**, workflow
  **IDENTICAL 22/22 credit 1**, data credit 0.5859, configuration 0.7921,
  permission 0.553, user 0.4722. The earlier "~70.2 if a fresh capture
  confirms it" projection is replaced by this verified result.
- Narrow-scope operator drill PRV1/PRV: **RECOVERABLE 23/23** for that
  labelled scope only (`docs/proven-scope-drill/`). It does not widen to
  the full tenant; its bundle recorded the full tenant at 69.5/100 at
  drill time.
- Target Standard trial was downgraded to **Free** on 22 Dec 2026
  without payment; the 4 Jan 2027 billing date is gone. Rewind
  Backups was uninstalled from both tenants the same day with no
  active subscription.

## The three gates for "full tenant proven"

All three must hold at once; any one alone proves nothing about the
others.

1. **Semantic diff gate** — Semantic Recovery Diff **100/100 complete**,
   all six components (data, configuration, permission, workflow, user,
   dependency) **IDENTICAL** over a source manifest captured before and a
   target manifest captured after a real restore, complete=true both
   sides, no UNVERIFIED/MISSING/CHANGED component.
2. **Engine gate** — all **23/23 rules** pass: COVERED coverage plus a
   fresh (≤90 d) signed drill whose contents validate (counts, samples,
   attachment hashes, permissions, referential integrity, semantic diff
   with no missing records and no changed data/permission), measured
   RTO/RPO inside targets, scope fingerprint unchanged since the drill,
   dependency scope reconciled, all evidence reconciled.
3. **Production-evidence gate** — the drill is a signed drill over the
   real tenant scope with `productionEvidence=true` on an
   `atlassian-tenant`/`vendor-tenant` target. An isolated-empty target,
   an operator dataset, or a replica can never be relabelled into this
   gate; the certificate builder refuses it in code.

## Component root causes (evidence, not estimates)

Counts below are the verified 70.2 diff (identical/changed/missing/extra).

### Data — credit 0.5859 (37/1/26/22), weight 30

- **22 page-id remaps** (missing+extra pairs): Confluence restore/import
  mints new numeric page ids. This is Atlassian behaviour, not an
  operator error: space import always generates new content IDs
  (Atlassian KB "Page version history Page IDs are randomised": "Space
  import will always generate new Content IDs for each piece of content
  being imported"; CONFCLOUD-75205 asks Atlassian to preserve page IDs
  even when re-importing into the same instance and records that today
  they change). No API lets an admin set a page id.
  - Lawful code fix, done in this change: `derivePageIdentityMap` pairs
    a source page with a restored page **only** when the
    `spaceKey+titleHash` key is unique on both sides, ids differ, and
    neither id exists on the other side. A pair scores **CHANGED
    (`identity-remapped`, half credit), never IDENTICAL**. Duplicate
    titles in one space, missing title/space, or any ambiguity stay
    missing+extra (fail-closed). Wired into the live diff path
    (`diffSemanticManifests`, used by the Forge resolver and the
    connector pair capture) for both full manifests and the compact
    cross-tenant transfer (compact page tuples now carry a truncated
    spaceKey+titleHash pairing key; older compact payloads without it
    derive no pairs). Regression-tested both directions.
  - Hard limit: with 22 remapped pages the data component can never be
    IDENTICAL after a cross-tenant restore under the current capture
    scope. Even if everything else matches, data credit caps at
    (42 + 0.5·22)/64 = 0.8281 and the total score was then estimated to cap at **94.8/100** (corrected later to **93.7**).
    Gate 1 (100/100 IDENTICAL) is therefore **not reachable
    cross-tenant** unless Atlassian ships an identity-preserving restore
    or the restore target is the same tenant with ids preserved. This is
    proven impossibility of the current Atlassian behaviour, not a
    missing feature in this app; normalizing page ids to IDENTICAL would
    be score laundering and is refused.
- **4 issues missing** on target: issues present on source at capture
  time that the restore did not carry (post-restore source drift and/or
  vendor-restore gaps). Recreating them by API sets a new `created`
  timestamp (captured field), so a recreated issue scores CHANGED
  (`created-reset`, half credit) even with the same key/summary; only an
  identity-preserving vendor/Atlassian restore of those exact issues
  could make them IDENTICAL, and the observed vendor restore
  (KAN-7→KAN-8, key and Created not preserved) proves the current vendor
  path does not. Admin path: freeze source changes, identify the 4 keys
  from the diff missing list, restore exactly those via the vendor tool
  or recreate them, then re-capture both sides. Expect CHANGED, not
  IDENTICAL, for recreated issues.
- **1 changed**: the vendor-restored issue (key/Created mutation) or a
  migrated-priority issue; same hard limit as above — a real mutation,
  kept CHANGED.

### Configuration — credit 0.7921 (80/0/21/8), weight 15

- **8 "(migrated)" fields**: import/migration creates copies such as
  `Low (migrated)` / `Start Date (migrated)` instead of matching the
  existing target item when details differ or no mapping is supplied —
  documented Atlassian migration behaviour (JCMA merges shared list
  items only when every detail matches, otherwise creates a
  "(migrated)" copy). In the diff these 8 are extra under the migrated
  name while the original names sit in the 21 missing.
- **3 resolutions missing + 10 other missing** configuration items: the
  restore did not recreate them on target.
- Lawful admin fix (additive, no code): on the target, rename each
  "(migrated)" field back to its source name where the field is
  renameable (Jira admin → Issues → Custom fields), or create the
  missing item under the exact source name and delete the migrated copy
  only after confirming nothing references it; create the 3 missing
  resolutions and 10 other missing items with exact source names
  (Jira admin → Issues → Resolutions / Priorities / Issue types /
  Fields, or the equivalent REST create calls with an admin token).
  Configuration can then reach IDENTICAL — this component has no hard
  Atlassian limit. Exact item names come from the diff missing/extra
  lists (`field:<name>:…`, `resolution:<name>`, …); do not guess names.
- Not done in code, deliberately: "(migrated)" names are **not**
  normalized away. They are a real configuration difference until an
  admin actually fixes the target.

### Permission — credit 0.553 (322/3/260/0), weight 20

- **260 missing grants = 2 Confluence app holders** (Chat Notifications,
  Microsoft Teams for Confluence Cloud) **× 26 operations × 5 spaces**.
  Root cause proven live: app holders cannot be added manually in the
  Confluence space-permissions UI ("No options"), so the restore left
  them behind and an admin cannot recreate them by hand in the UI.
- **3 changed**: permission schemes whose grant holder is the Atlassian
  default access group `jira-users-<sitename>` — same default grant,
  tenant-identifier suffix differs. Lawful code fix, done in this
  change: scheme grant holders of type `group` normalize only the
  sitename suffix of `<product>-users-<sitename>` default groups;
  custom group names and every principal id/hash stay verbatim.
  Documented in the manifest permission scope; regression-tested both
  directions (default pair IDENTICAL, custom drift still CHANGED).
- Lawful admin/API path for the 260 (needs parent browser/admin, not
  done here): Confluence space role assignments —
  `GET /wiki/api/v2/spaces/{spaceId}/role-assignments` on source and
  target to read the exact `principalType`/`principalId`/`roleId`
  values, then `POST /wiki/api/v2/spaces/{spaceId}/role-assignments`
  on target (array of `{principal:{principalType,principalId},roleId}`,
  scope `write:space.permission:confluence`, Confluence admin) for each
  of the 5 spaces, reproducing the source principal ids **exactly** —
  principal hashes in the diff must match bit-for-bit, so a different
  app installation's principal will not score IDENTICAL. First verify
  the two app holders exist on target (install Chat Notifications and
  Microsoft Teams for Confluence Cloud on target if absent; installing
  may itself create the grants). If the API rejects app principals, or
  the target principal ids differ from source, that is the recorded
  dead end for this path and the next lawful path is Atlassian support /
  vendor restore of space permissions — not principal-hash
  normalization, which is refused in code. Re-capture permission after
  any attempt; the diff decides.

### User — credit 0.4722 (24/3/14/27), weight 10

- **Default groups** `jira-users-<sitename>` /
  `confluence-users-<sitename>` split missing+extra across tenants.
  Lawful code fix, done in this change: captured group names normalize
  only the sitename suffix of default `<product>-users-<sitename>`
  groups, custom names verbatim, and two distinct raw groups colliding
  after normalization fail the user component closed instead of merging.
  Documented in the manifest user scope; regression-tested both
  directions.
- **App users**: capture hashes each `accountId`; app-user hashes are
  **never normalized**. Evidence check on the earlier assumption: a
  Forge app user is one account per app environment (development and
  production have different accountIds; the same production app user is
  reported across sites), and Connect app users are one account per app
  key — so the same app, same environment, installed on both tenants
  should present the **same** accountId. The observed user gap is
  therefore primarily an **app-set mismatch** (apps installed on one
  tenant only — e.g. remediation installs on target) plus provisioning
  drift, not a proven per-installation identity split. Lawful admin
  fix: align the installed app set exactly on source and target (same
  apps, production environment), then re-capture; if a same-app
  accountId still differs between tenants after alignment, record the
  two hashes as the dead-end evidence for that app — do not normalize.
- **Extra provisioning on target (27 extra) + 14 missing + 3 changed**:
  target was seeded/provisioned differently (sample users, app users
  from remediation installs, active/display-name/email drift on the 3
  changed). Admin path: compare the diff missing/extra user hashes
  against Atlassian admin user management on both sites, deactivate or
  remove target-only provisioned users that should not exist, provision
  the missing source users with the same Atlassian accounts (same
  accountId — a new account with the same email is a different hash),
  and fix active/name/email drift. Users that cannot be removed (app
  users of apps that must stay installed) keep the component CHANGED;
  that is a real difference, recorded, not normalized.

### Workflow — IDENTICAL 22/22 credit 1 (verified 70.2 diff)

Project workflow status structure matches. Scope limit stands: global
workflow registry, transitions, validators, conditions and
post-functions are not captured, so IDENTICAL covers the declared scope
only.

### Dependency — IDENTICAL 7/7 credit 1 (verified 70.2 diff)

Operator inventory identical on both sites plus API-observed
application-role with default-group normalization. Operator items are
declared, not API-verified; Marketplace apps/automation/IdP still cannot
be listed through these APIs.

## Projection ladder (labelled PROJECTED — NOT PROVEN)

From the verified 70.2/100. Each rung is arithmetic on the verified
component credits, claimed only when a fresh capture+diff verifies it.
Weights and verdict criteria never change.

| Rung | Change | Δ points | Projected total |
|---|---|---:|---:|
| Verified now (app 5.4.0) | dependency + workflow IDENTICAL | — | **70.2** |
| Code in this change | page identityMap: 22 remaps missing+extra → CHANGED half credit (data 0.5859 → 0.7578) | +5.2 | ~75.4 |
| Code in this change | default-group normalization in user groups + scheme holders (user ≈ +0.4 if both default groups pair, permission 3 changed → identical ≈ +0.1; exact value from next diff) | ~+0.5 | ~75.9 |
| Admin | configuration fixed additively to IDENTICAL (0.7921 → 1) | +3.1 | ~79.0 |
| Admin/API | 260 app-holder grants recreated exactly (permission → IDENTICAL with rung 3) | +8.9 | ~87.9 |
| Admin | user registry aligned exactly (app set + provisioning → IDENTICAL) | ~+4.9 | ~92.8 |
| Admin/vendor | 4 missing issues restored + 1 changed resolved as far as Atlassian allows (data → 0.8281 ceiling) | ~+2.1 | **~94.8 ceiling** |

The ceiling is the honest end of the cross-tenant ladder: **94.8/100,
RECOVERY NOT PROVEN**, because 22 remapped page ids stay CHANGED by
Atlassian behaviour. 100/100 IDENTICAL (gate 1) additionally requires an
identity-preserving restore that Atlassian does not currently provide
cross-tenant. The proven claim that exists today is the narrow-scope
PRV1/PRV drill (23/23, labelled operator dataset, isolated target,
`productionEvidence=false`); widening that scope to the full tenant
without gates 1–3 would be a false claim and the engine refuses it
(scope fingerprint + diff gate).

## What is done in code vs what needs parent browser/admin

Done in code in this change (mock/regression-proven, no tenant touched):

1. Default-group sitename normalization extended to user group names and
   permission-scheme `group` holders (dependency application-role was
   already done in 5.4.0); custom names verbatim; collision fail-closed;
   scopes documented in the manifest.
2. Page identityMap derived and wired into the live diff (full +
   compact), unique spaceKey+titleHash only, CHANGED half credit,
   duplicate/ambiguous fail-closed.
3. Explicitly not normalized: app-user accountId hashes, space
   permission principal ids/hashes, page ids to IDENTICAL, "(migrated)"
   configuration names, or any real difference.

Needs parent browser/admin, exact next steps in order:

1. Deploy this change as a new Forge production minor (no scope/module
   change), confirm source + target installations Up-to-date, fresh
   capture both sides in the app, cross-tenant diff. Expected, not
   claimed: ~75.9/100 with data changed-count including the 22 paired
   pages and user/permission default groups paired. Record manifest
   hashes, certificate, per-component counts exactly as observed.
2. Configuration admin fix on target from the diff missing/extra names
   (rename "(migrated)" fields back or create exact names + remove
   migrated copies after reference check; create 3 resolutions + 10
   other missing items). Re-capture + diff; configuration IDENTICAL is
   the success criterion.
3. Permission: install the two app holders on target if absent;
   `GET …/spaces/{id}/role-assignments` both sides for the 5 spaces;
   `POST …/spaces/{id}/role-assignments` on target with exact source
   principalType/principalId/roleId. If rejected or principal ids
   differ, record the exact error/hashes as dead-end evidence and stop
   that path (next lawful path: Atlassian support/vendor permission
   restore). Re-capture + diff after any success.
4. User: align installed app set exactly (same apps, production) on
   both tenants; remove/deactivate target-only provisioned users;
   provision missing source accounts as the same Atlassian accounts;
   fix 3 changed. Re-capture + diff; record any same-app accountId
   mismatch hashes as dead-end evidence for that app.
5. Data: freeze source, identify the 4 missing issue keys from the
   diff, restore/recreate exactly those on target, accept CHANGED for
   recreated issues. Re-capture + diff.
6. Done 22 Dec 2026: target Standard trial downgraded to Free, no
   payment method entered, 4 Jan 2027 billing date gone.
7. Only if a future identity-preserving restore makes all six
   components IDENTICAL: run the signed full-tenant drill (gate 2) with
   production evidence (gate 3) and let the engine decide. Until then
   the verdict stays **RECOVERY NOT PROVEN** at whatever verified score
   the ladder reaches, and the raw 51.1/100 upper bound stays the raw
   restore record.

## Update 21 Dec 2026 evening: 70.4 verified, PARTIALLY PROVEN tier, ladder above 85

Verified live diff on app 5.5.0: **70.4/100** (data 0.75 with 22
page identityMap half credits, configuration 0.7921, permission
0.553, workflow IDENTICAL, dependency IDENTICAL, user UNVERIFIED
credit 0). User was UNVERIFIED only because the target holds both
tenant default groups (`jira-users-freshmandate-restore-20261221`
and `jira-users-freshmandate`) and capture refused the merged
registry; app 5.7.0 dedupes genuine default groups (custom/literal
collisions still fail closed) and adds the explicit
**RECOVERY PARTIALLY PROVEN** tier: semantic diff complete (zero
UNVERIFIED) at score >= 70, changed/missing named, not RECOVERABLE.
Below 70 or any UNVERIFIED stays RECOVERY NOT PROVEN; the PRV1/PRV
drill stays RECOVERABLE — PROVEN BY DRILL 100/100, stated separately.

Labelled ladder above 85 (PROJECTED — NOT PROVEN until each fresh
capture + app diff verifies it; no Atlassian admin API token is
available in the agent environment, so the admin rungs need parent
browser/admin):

| Rung | Change | Projected total |
|---|---|---:|
| Verified (app 5.5.0) | data identityMap live, user UNVERIFIED | **70.4** |
| App 5.7.0 diff | user readable again + default groups paired | ~75-76 PARTIALLY PROVEN |
| Admin additive | configuration IDENTICAL (0.7921 -> 1, +3.1) | ~79 |
| Admin/API | 260 app-holder grants recreated exactly (permission -> IDENTICAL, +8.9) | ~88 |
| Admin | user registry aligned exactly (+~4.9) | ~92.8 |
| Ceiling | 4 missing issues + 1 changed resolved as far as Atlassian allows | ~94.8 |

Exact parent browser/admin steps, in order:

1. **Diff on 5.7.0 first.** Capture source + target in the app,
   chunk-transfer, cross-tenant diff. Record score, verdict tier,
   per-component counts, and the configuration missing/extra item
   names exactly as listed (`field:<name>:...`, `resolution:<name>`,
   etc.) — names are not guessed here because the diff lists are the
   only source.
2. **Configuration additive fix on target** from those exact names:
   rename each "(migrated)" field back to its source name where
   renameable (Jira admin -> Issues -> Custom fields); otherwise
   create the missing item under the exact source name and delete
   the migrated copy only after confirming nothing references it;
   create the 3 missing resolutions + 10 other missing items with
   exact source names (Resolutions / Priorities / Issue types /
   Fields). Re-capture + diff; success = configuration IDENTICAL.
3. **Permission one-holder/one-space test before all 260:** pick one
   space; `GET /wiki/api/v2/spaces/{spaceId}/role-assignments` on
   source and target; record exact `principalType`/`principalId`/
   `roleId` for Chat Notifications and Microsoft Teams for
   Confluence Cloud. Install both apps on target if absent first.
   `POST /wiki/api/v2/spaces/{spaceId}/role-assignments` on target
   with ONE holder's exact source principal + roleId. If accepted
   and the re-capture shows that holder's grants identical, repeat
   for the second holder and the remaining 4 spaces. If rejected,
   or target principal ids differ from source, record the exact
   error/hashes as dead-end evidence and stop — principal-hash
   normalization is refused.
4. **User alignment:** align installed app set exactly (same apps,
   production environment) on both tenants; compare diff
   missing/extra user hashes in Atlassian admin; deactivate/remove
   target-only provisioned users, provision missing source users
   with the same Atlassian accounts, fix active/name/email drift.
5. Re-capture + diff after each rung; claim only the score the app
   diff prints. Above 85 requires rungs 2+3 both verified.

## Update: 78.5 verified, permission API path built (21 Dec 2026)

Live diff on app 5.7.0 verified **78.5/100 RECOVERY PARTIALLY
PROVEN**: configuration IDENTICAL 101/101, workflow IDENTICAL,
dependency IDENTICAL, data 0.75, permission 0.553 (322/3/260),
user 0.4904. The permission rung is now an in-app operator flow
(export plan in source -> test one holder/one space in target via
POST /wiki/api/v2/spaces/{id}/role-assignments -> apply all only
after the recorded test passes; fail-closed, exact error recorded,
no substitute holder). New read/write space-permission scopes make
this a major Forge version needing admin upgrade approval on both
installations. If all 260 grants land exact, projected total
~87-88/100 (PROJECTED — NOT PROVEN until capture + diff).

Update (21 Dec 2026, later): first live export on app 6.0.0
dead-ended with candidateCount 0 / operations [] on all assignments
(permissionCount 147/space) — Atlassian v2 principal-type casing
differs per endpoint (role-assignments "USER"/"GROUP" vs space
permissions "user"/"group"), so the operations join never matched.
Fixed by lowercasing the type in the join key only (ids byte-exact,
POST type preserved, candidate gate unchanged, empty join now
refused with diagnosis). Re-run export -> test-one -> apply-all ->
capture -> diff; above 85 stays PROJECTED until that diff.

## Candidate diff fix (21 Dec 2026, after 6.1.0 live export)

Live 6.1.0 export: 4 pattern candidates (joinedOperations 540),
27 operation rows/space each (26 unique, `delete:comment` twice).
Only 2 are missing in the target; 2 already exist there, so the
exactly-2 candidate gate refused before any grant. The plan now
carries all pattern candidates and the target selects candidates
missing in every target space — exactly 2 required, existing
holders never re-granted, partial presence refused outside the
recorded test-one landing. Operation verification dedupes to the
unique 26 set and checks the raw count rise (27) separately.
Browser rerun: export in source (expect candidateCount 4), carry
plan to target, test-one (expect missing holders 2, existing
holders 2, one verified landing), apply-all, then capture + diff.
Above 85 stays PROJECTED — NOT PROVEN until that diff prints it.

## Operation-set classification fix (21 Dec 2026, after 6.2.0 test)

Live 6.2.0 test-one refused: existing 4 / missing 0 by assignment
existence, while capture showed source 715 vs target 455 permission
items (260 grants missing). The assignment rows exist in the target;
their operation grants do not. Classification now compares each
candidate's unique operation set per space against the source set:
missing = set absent in every space, existing = full set everywhere
(never re-granted), mixed = partial (refused outside the recorded
test-one landing). Exactly 2 missing required, zero POSTs otherwise.
Browser rerun: export in source (candidateCount 4), carry plan to
target, test-one (expect missing holders 2, existing holders 2,
assignmentPresentWithoutOperations 10, one verified landing +27 raw
rows / 26 unique), apply-all (remaining 9), then capture + diff.
Above 85 stays PROJECTED — NOT PROVEN until that diff prints it.

## Update: 87.2 verified live, above 85 (21 Dec 2026)

The permission rung landed live on app 6.3.0: operation-set
classification selected exactly 2 missing holders (2 already
existing), test-one verified HTTP 200 with +27 raw rows / exact
unique 26-operation set, apply-all completed the remaining 9
assignments — **10 assignments / 260 grants, all HTTP 200**.
Fresh capture + cross-tenant diff: **87.2/100 RECOVERY PARTIALLY
PROVEN**, certificate `5b6bde21…`. Data 0.75, configuration
IDENTICAL 101/101, permission 0.99 (710 identical, 3 changed,
2 missing, 2 extra; counts 715 = 715 — near-identical, not
IDENTICAL), workflow IDENTICAL 22/22, user 0.4904, dependency
IDENTICAL 7/7.

Above 85 is now verified by the app diff, no longer projected.
Remaining gap to the then-estimated ~94.8 ceiling (corrected to 93.7) is user alignment
(0.4904) and data changed/missing/extra (0.75); 100/100 IDENTICAL
cross-tenant stays impossible today (page-ID remap, issue
`created`). Full-tenant verdict remains PARTIALLY PROVEN, not
RECOVERABLE; PRV1/PRV PROVEN BY DRILL stays a separate scope.

## Chase to the highest score: gap analysis from 87.2 (22 Dec 2026)

Verified base stays **87.2/100 RECOVERY PARTIALLY PROVEN** (app 6.3.0
diff, certificate `5b6bde21…`). The app now derives the residual gap
and a labelled projection ladder from any diff (`src/gap-analysis.js`,
shown under the diff in the UI; arithmetic on verified counts only,
weights/criteria unchanged, verdict stays PARTIALLY PROVEN below
100/100 IDENTICAL). An operator-only user registry export in each
installation maps captured user hashes to display name / account type /
active flag so missing/extra/changed users can be identified in
Atlassian admin; hashes are never normalized.

Residuals at 87.2: user 0.4904 (24 identical, 3 changed, 14 missing,
25 extra; source 41, target 52), permission 0.99 (710/3/2/2, counts
715=715), data 0.75 (37 identical, 22 page remaps changed, 5 missing,
1 extra). Configuration/workflow/dependency IDENTICAL.

Labelled rungs (PROJECTED — NOT PROVEN until fresh capture + diff):

| Rung | Δ | Projected |
|---|---:|---:|
| Permission residual fixed exactly -> IDENTICAL | +0.2 | 87.4 |
| User extra removed only | +1.3 | 88.5 |
| User missing provisioned only (same accounts) | +1.1 | 88.3 |
| User extra removed + missing provisioned, changed remain | +4.7 | 91.9 |
| User IDENTICAL (app set + provisioning + drift aligned) | +5.1 | 92.3 |
| Data missing recreated (CHANGED) + extra removed | +1.2 | 88.4 |
| All rungs combined = honest ceiling | +6.5 | **93.7** |

Ceiling correction: earlier ~94.8 assumed the missing data items
could return IDENTICAL. Recreated issues score CHANGED (created
reset) and page remaps stay CHANGED half credit, so data credit caps
at (37 + 0.5·27)/64 = 0.789 and the honest ceiling from the verified
87.2 counts is **93.7/100, PARTIALLY PROVEN** — not 100, not
RECOVERABLE. Only an identity-preserving Atlassian/vendor restore
could lift it, which does not exist cross-tenant today.

Exact parent browser/admin steps, in order (re-capture + diff after
each; claim only the printed score):

1. **Identify users.** In source and target installations, Export user
   registry; match hashes against the diff user missing/extra/changed
   ids. Classify each: app user (which app/environment), human,
   inactive. Align installed app set exactly (same apps, production)
   on both tenants first — app-set mismatch is the expected main
   cause; record any same-app accountId mismatch hashes as dead-end
   evidence, never normalize.
2. **User alignment.** Deactivate/remove target-only provisioned
   users that should not exist (never app users of apps that must
   stay); provision missing source users as the same Atlassian
   accounts; fix changed active/name/email drift. Re-capture + diff.
3. **Permission residual.** From gap residuals, read the 3 changed
   scheme names and 2 missing / 2 extra space-permission ids; fix
   scheme grants and space rows exactly in admin/API (exact principal,
   no substitute). Re-capture + diff; success = permission IDENTICAL.
4. **Data missing.** Freeze source changes; from gap residuals read
   the 5 missing ids (issue keys readable) and 1 extra; recreate
   missing items on target with same key/summary/fields (expect
   CHANGED, created reset), remove the extra only if it is a
   restore artefact and nothing references it. Re-capture + diff.
5. Stop at the printed score; if a rung dead-ends (app user cannot be
   removed, same-app accountId differs, principal rejected), record
   the exact hashes/error and keep the gap CHANGED.

## 89/100 PARTIALLY PROVEN live — chase continues (22 Dec 2026)

Browser operator remediation after the 87.2 diff: missing issues
KAN-9, KAN-10, KAN-11, KAN-12 recreated on target; 11 missing groups
created. Fresh capture + cross-tenant app diff: **89/100 RECOVERY
PARTIALLY PROVEN**. Data credit **0.7813**, user credit **0.5794**,
permission credit **0.99**; configuration, workflow and dependency
remain IDENTICAL. Ladder verified live: 51.1 -> 70.4 -> 75.3 ->
78.5 -> 87.2 -> **89**. Honest ceiling from the 89 counts:
**93.6/100, PARTIALLY PROVEN** — not 100, not RECOVERABLE.

Named dead-ends at 89 (recorded, not normalized): permission-scheme
projectRole IDs differ cross-tenant; Confluence page-ID collision on
recreate; FreshMandate/LastDayProof production apps are not public
Marketplace listings visible in target admin; 2 system apps missing;
inviting test accounts risks a paid seat, so no invite was sent and
no payment made.

Forge CLI check (22 Dec 2026, operator Forge home): FreshMandate
production and LastDayProof production are **already installed
Up-to-date on freshmandate-restore-20261221.atlassian.net** (Jira +
Confluence, major 3 / major 5); `forge install --upgrade` confirms
"Site is already at the latest version" for both. Source
freshmandate.atlassian.net carries only the development installations
of both apps, BackupBlindspot production major 6 Up-to-date on both
tenants. So the target app set is not missing these two apps; the
remaining user gap is app-user/provisioning identity, not installation
absence. Next diff expectation: unchanged ~89 unless user alignment
moves; any claim waits for fresh capture + printed diff.

## Above 90 rung: user alignment from 89 (22 Dec 2026)

Gap projection from the verified 89 counts: user-remove-extra
**+3.1 -> 92.1**, user-aligned **+3.8 -> 92.8** (PROJECTED — NOT
PROVEN until fresh capture + printed diff). Target: above 90.

Done via Forge CLI (22 Dec 2026): FreshMandate production and
LastDayProof production installed on source
freshmandate.atlassian.net (Jira + Confluence, Up-to-date), matching
the production installations already Up-to-date on target. Development
installations on source are **kept** — they carry live evidence and
must not be removed; their app users remain a named extra gap.
BackupBlindspot production major 6 Up-to-date on both tenants.

Exact browser/admin steps for the remaining rung (re-capture + diff
after each; claim only the printed score; no hash normalization, no
paid seat, never delete a required app):

1. **Export user registry** in BackupBlindspot on source and target;
   match diff user missing/extra/changed hashes to display name /
   account type / active flag. Classify: production app user,
   development app user, system app, human, group.
2. **Extra groups:** for target-only default/restore/loom groups,
   check membership and product access first. Delete only a group
   that is empty, grants no product access, and is not a system
   default group (`<product>-users-<site>`, admins, site-admins).
   If it grants access or has members, keep it and record it as a
   named gap.
3. **Changed users:** reactivate a changed user only if it is the
   same Atlassian account on both tenants and activation needs no
   paid seat; otherwise record hash + reason.
4. **Missing users:** provision only existing Atlassian accounts;
   do not invite test accounts if the invite consumes a paid seat.
5. **Extra users:** deactivate target-only provisioned humans that
   should not exist; never deactivate app/system users of installed
   apps.
6. Fresh capture source + target, transfer chunks exact, diff.
   Above 90 is claimed only if the printed diff exceeds 90 with
   verdict PARTIALLY PROVEN (complete, zero UNVERIFIED).

## 90.3/100 PARTIALLY PROVEN live — above 90 verified (22 Dec 2026)

The above-90 rung printed: fresh capture + cross-tenant app diff
**90.3/100 RECOVERY PARTIALLY PROVEN**, certificate `80663adc…`
(first 90.3 print; superseded as latest by the recorded live export
below, same score).
Remediation that got there: production app set aligned on both
tenants (development kept), Attester test account provisioned on
target, 8 empty extra groups deleted after moving the default
group. Components: data **0.7813**, configuration **IDENTICAL**,
permission **0.99**, workflow **IDENTICAL**, user **0.7054**,
dependency **IDENTICAL**. Ladder: 51.1 -> 87.2 -> 89 -> **90.3**;
honest ceiling **93.7/100 PARTIALLY PROVEN**, not RECOVERABLE.

Remaining named dead-ends: Chat Notifications / Microsoft Teams
system app users missing on target; development app users changed
(kept for evidence); permission-scheme projectRole ID mismatch;
page-ID collision. No hash normalization was used.

**Billing resolved 22 Dec 2026:** target downgraded to Free
without payment, 4 Jan 2027 billing gone; Rewind Backups
uninstalled from both tenants, no active subscription.

## Recorded live 90.3 export bundle (22 Dec 2026)

The item-level live export (`2026-12-21T23:55:16.618Z`,
`itemListsComplete=true`, certificate `437aca17…`) is shipped as
`docs/recorded-live-90-3/bundle.json`, source label
**recorded-live-export**, so judges recompute credits, score 90.3,
ceiling 93.7 and the PARTIALLY PROVEN verdict from the exact recorded
counts with `node connector/verify-recorded-live-90-3.mjs` and
`python3 connector/verify-recorded-live-90-3.py` (tamper rejected,
including with a recomputed checksum). Exact components: data 0.7813
(37/26/1/1), configuration IDENTICAL 101/101, permission 0.99
(712/3/0/0; residuals KAN, SAM1, SRT2 Simplified Permission Scheme —
superseding the earlier 710/4/1/1 wording), workflow IDENTICAL 22/22
(project-status scope only), user 0.7054 (38/3/2/15), dependency
IDENTICAL 7/7. Manifest reconciliation: the `d1c71d59…`/`89713b4a…`
fingerprints and 64→60 / 41→52 counts belong to the 87.2 rung; the
`2dbad318…` permission-585 capture is earlier still; the recorded
90.3 counts are source 64/101/715/22/43/7 → restored
64/101/715/22/56/7. Raw manifests for the recorded export are not in
this repo and are not fabricated; screenshot 90.3 is
pending-browser-video. See `docs/recorded-live-90-3/README.md`.
