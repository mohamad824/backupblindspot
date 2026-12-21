# Semantic Manifest Capture — source/target Atlassian sites (21 Dec 2026)

**Capture both sides of the Semantic Recovery Diff directly from the sites
themselves, instead of trusting whatever an export bundle happened to
carry.** `connector/capture-semantic-manifests.mjs` reads a source site and
a target site through official Atlassian REST APIs with an operator API
token, emits one semantic manifest per site in the exact shape
`connector/semantic-recovery-diff.mjs --source/--restored` consumes, and
diffs them per component — **data, configuration, permission, workflow,
user, dependency**.

**No live capture is claimed.** Both transports were built and proven
against mock Atlassian sites / a mock asApp transport only (connector 12
tests, Forge transport 7 tests). Without operator env credentials the CLI
refuses to run and writes nothing; the Forge capture path is implemented
in repo but not yet deployed or live-invoked (production remains
v3.16.0). Until a live run is observed on real sites, live source/target
capture is **NOT PROVEN**, and pure clean/empty Atlassian tenant restore
remains **NOT PROVEN**.

## Forge transport — live capture via resolver asApp (21 Dec 2026, repo-only)

The same shared core (`src/semantic-capture.js`) also runs inside Forge:
resolver `semanticCapture` in `src/index.js` captures **this installation**
live via `api.asApp()` (Jira + Confluence), and `semanticCaptureDiff`
diffs two captured manifests. **Install the app on the source site and on
the target site**: capture `role: "source"` in the source installation and
`role: "target"` in the target installation — a Forge app cannot read
another tenant, and nothing here pretends otherwise. Capturing both roles
in one installation is the before/after path for a restore into the same
site (labelled `sameTenant`, not cross-tenant restore proof).

- Identity gate: invoking principal + invocation cloudId required; no
  cloudId, no manifest. `capture.liveCapture: true`,
  `origin: "forge-asapp-capture"`, operator recorded as principal hash.
- **No new scopes, no new modules, installation link unchanged**
  (minor-only surface; adding scopes such as `read:jira-user` would be a
  major version with admin re-consent, deliberately not done). A
  component the held scopes cannot read fails closed `present: false`
  with the HTTP status named (e.g. user registry without
  `read:jira-user`), so the diff marks it UNVERIFIED with zero credit.
  Which components read successfully asApp is only known after a live
  invocation; the mock tests prove the fail-closed behaviour, not the
  live scope outcome.
- Bounds: page cap 50 × 100, item cap 5,000 per component — exhaustive
  within the caps or `present: false`, never truncated-as-complete.
  Latest capture per role is stored in KVS
  (`semantic-manifest:latest:<role>`) when ≤200 KB; the manifest JSON is
  also returned (`includeManifest`, default true) for cross-tenant
  carry-over into the other installation's `semanticCaptureDiff` payload
  or `connector/semantic-recovery-diff.mjs`. UI buttons capture
  source/target and diff the stored pair.
- Diff guards: identical manifests and the same capture (same cloudId +
  same capturedAt) are refused; payload manifests are shape/size
  validated (≤1 MB, keyed items) before diffing. Certificate is
  ephemeral-signed with `productionEvidence: false`.
- Status: implemented + mock-proven (`test/semantic-capture-forge.test.js`,
  7 tests incl. scope-denied fail-closed scoring 65/100 and a
  scopes-unchanged wiring guard), **not yet deployed** — Forge CLI was
  `NOT_LOGGED_IN` in the build environment, production remains v3.16.0.
  Deploy (minor, no scope change) then invoke capture on both
  installations to claim live capture; until then it is NOT PROVEN live.

## Run it (connector transport) (operator, with real tokens)

```bash
BB_SOURCE_EMAIL=you@example.com BB_SOURCE_TOKEN=<api-token> \
BB_TARGET_EMAIL=you@example.com BB_TARGET_TOKEN=<api-token> \
node connector/capture-semantic-manifests.mjs \
  --source-site https://<source>.atlassian.net \
  --target-site https://<target>.atlassian.net \
  --target-kind atlassian-tenant \
  --out-dir ./semantic-capture
# then, optionally, certify the same pair:
node connector/semantic-recovery-diff.mjs \
  --source ./semantic-capture/source-manifest.json \
  --restored ./semantic-capture/target-manifest.json
```

Credentials are env-only, never argv, never written to disk or into any
artifact: `BB_SOURCE_EMAIL`/`BB_SOURCE_TOKEN` and
`BB_TARGET_EMAIL`/`BB_TARGET_TOKEN`, with `ATLASSIAN_EMAIL` /
`ATLASSIAN_API_TOKEN` as fallback for either side (one account with access
to both sites may serve both). Output: `source-manifest.json`,
`target-manifest.json`, `diff.json`, `capture-report.json`. Exit codes:
`0` diff complete (every component IDENTICAL), `3` capture succeeded but
the diff is incomplete (changed/missing/unverified components named), `1`
usage or identity/capture error — no manifest claim is emitted.

## What is captured, per component

Each manifest carries `capture.componentStatus[<component>].scope`: the
declared scope inside which `present: true` means complete. An IDENTICAL
classification covers exactly that scope, no more.

| Component | Captured (official APIs, exhaustive pagination) | Declared scope limits |
|---|---|---|
| data | Jira projects + issues (key, summary hash, status, priority, resolution, project, created, assignee/reporter account hashes, attachment metadata); Confluence spaces + pages (id, title hash, space, status, version number) | comments, worklogs, page bodies, attachment binaries not captured |
| configuration | Jira priorities, resolutions, issue types, field definitions (name, custom flag, schema type) | screens, field configurations, notification schemes, global settings not captured |
| permission | Jira permission schemes with normalized grants + project association; Confluence space permissions | issue-level security schemes not captured |
| workflow | Jira project workflow status structure per issue type (project key + issue type name, sorted status names, status categories) via `GET /rest/api/3/project/{key}/statuses` for every project; status items from `GET /rest/api/3/status` when readable, otherwise derived from project statuses with the scope saying so (statuses unused by any project issue type then not captured) | global workflow registry, workflow schemes/assignments, transitions, validators, conditions, post-functions not captured |
| user | Jira users (account-id hash, type, active, display-name/email hashes) + group names | group membership, product access grants not captured |
| dependency | API-observable subset only: webhooks, application roles (recorded under `capture.observedDependencies`) | **present:false by construction** unless the operator supplies a complete inventory — see below |

Semantic ids are stable across tenants where the API allows it (project /
issue / space keys; project key + issue type name for workflow status
structure; scheme / status / priority / field names;
SHA-256 of account ids; project-role ids mapped to role names). Numeric
ids a restore remaps — Confluence page ids, attachment ids — stay numeric
on purpose: the remap is a finding (`identity-remapped` / missing+extra),
not noise to normalize away. Content is hashed, not copied: summaries,
titles, names, display names, emails and webhook URLs enter the manifest
only as SHA-256 hashes, so equality stays decidable without the artifact
becoming a second copy of tenant content.

## Fail-closed rules

- **Identity first.** `cloudId` is read from the site
  (`/_edge/tenant_info`) and the token is proven against
  `/rest/api/3/myself`. Either failing emits **no manifest at all**.
- **Exhaustive or absent.** A component whose registry cannot be read
  completely — HTTP error, unexpected shape, pagination ending before the
  reported total, pagination cap, duplicate semantic id, row missing its
  key — is emitted `present: false` with the failure named in
  `capture.componentStatus`, and its partial items are discarded. The diff
  classifies it UNVERIFIED with zero credit, never IDENTICAL.
- **Dependency never faked.** Marketplace apps, automation rules and IdP
  configuration cannot be listed through these APIs, so the
  observable subset is never promoted to a complete registry. Dependency
  becomes present only with an operator inventory file per side
  (`--source-dependencies` / `--target-dependencies`):
  `{ "complete": true, "method": "<how inventoried>", "items": [{ "id": "...", "fields": {...} }] }`.
  A malformed or incomplete declaration is rejected, not repaired, and
  operator items are labelled operator-declared (not API-verified) in the
  capture provenance. Without it, the best possible score is 90/100 with
  dependency UNVERIFIED — by design.
- **No self-diff.** Identical source/target URL is refused before any
  fetch; identical `cloudId` behind two URLs is refused after identity
  capture. A site diffed against itself proves nothing about a restore.
- **No secrets in artifacts.** Token, operator email, raw account ids and
  raw content never enter a manifest, diff or report (mock-tested).

## What this does NOT prove

- That a restore happened or preserved anything. Capture proves what the
  APIs reported at capture time, within each declared scope. The recovery
  claim belongs to a source captured **before** and a target captured
  **after** a real restore — and even an IDENTICAL diff is scoped to the
  captured registries (`capture.notCaptured` names the rest).
- Pure clean/empty Atlassian tenant restore: still **NOT PROVEN**.
  `--target-kind` is an operator declaration recorded in the manifest; it
  is not verified by capture and never upgrades the verdict by itself.
- Live capture itself: mock-proven only until an operator run with real
  tokens is recorded. `capture.liveCapture` is `true` only on the CLI path
  with env credentials; mock/test manifests carry `liveCapture: false`,
  `productionEvidence: false`, `restoreProven: false`.

## Tests

`test/capture-semantic-manifests.test.js` (15, mock sites with real
pagination semantics): identical semantics across tenants with differing
numeric ids (score 90, dependency UNVERIFIED), operator dependency
inventory completing the diff (100), restore mutations surfacing as
semantic diffs (priority migrated, resolution lost, Created reset, page id
remapped, attachment missing), component read failure → `present:false`
with named cause, incomplete pagination and duplicate semantic ids failing
closed, status registry unreadable → derived status set with honest
scope, lost workflow status → changed item + missing status, malformed
project statuses failing closed, exhaustive pagination beyond one page
(205 issues, 150 users),
identity/credential failure emitting no manifest, self-diff refused by URL
and by cloudId, secret/content non-leakage, malformed operator inventory
rejected, manifest round-trip through the diff, and CLI refusing without
env token before writing anything. Forge transport
(`test/semantic-capture-forge.test.js`, 10, mock asApp): readable
registries present with dependency UNVERIFIED and no content leakage,
scope-denied user/workflow fail-closed named (diff 65/100, UNVERIFIED zero
credit), status-registry-denied derived status set, asApp-denied
project statuses falling back to the invoking user, identity gate +
item cap, operator inventory completion/rejection,
identical/same-capture refusal with same-tenant before/after labelled,
untrusted payload validation, and resolver/scopes-unchanged wiring guard.
