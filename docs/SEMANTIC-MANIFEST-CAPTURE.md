# Semantic Manifest Capture — source/target Atlassian sites (21 Dec 2026)

**Capture both sides of the Semantic Recovery Diff directly from the sites
themselves, instead of trusting whatever an export bundle happened to
carry.** `connector/capture-semantic-manifests.mjs` reads a source site and
a target site through official Atlassian REST APIs with an operator API
token, emits one semantic manifest per site in the exact shape
`connector/semantic-recovery-diff.mjs --source/--restored` consumes, and
diffs them per component — **data, configuration, permission, workflow,
user, dependency**.

**No live capture is claimed.** This connector was built and proven against
mock Atlassian sites only (`test/capture-semantic-manifests.test.js`, 12
tests). Without operator env credentials the CLI refuses to run and writes
nothing. A live run happens only when an operator supplies tokens for two
real sites; until then, live source/target capture is **NOT PROVEN**, and
pure clean/empty Atlassian tenant restore remains **NOT PROVEN**.

## Run it (operator, with real tokens)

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
| workflow | Jira workflows (name, status names, default flag) + status registry (name, category) | transitions, validators, conditions, post-functions not captured |
| user | Jira users (account-id hash, type, active, display-name/email hashes) + group names | group membership, product access grants not captured |
| dependency | API-observable subset only: webhooks, application roles (recorded under `capture.observedDependencies`) | **present:false by construction** unless the operator supplies a complete inventory — see below |

Semantic ids are stable across tenants where the API allows it (project /
issue / space keys; scheme / workflow / status / priority / field names;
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
  configuration cannot be listed through an Atlassian API token, so the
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

`test/capture-semantic-manifests.test.js` (12, mock sites with real
pagination semantics): identical semantics across tenants with differing
numeric ids (score 90, dependency UNVERIFIED), operator dependency
inventory completing the diff (100), restore mutations surfacing as
semantic diffs (priority migrated, resolution lost, Created reset, page id
remapped, attachment missing), component read failure → `present:false`
with named cause, incomplete pagination and duplicate semantic ids failing
closed, exhaustive pagination beyond one page (205 issues, 150 users),
identity/credential failure emitting no manifest, self-diff refused by URL
and by cloudId, secret/content non-leakage, malformed operator inventory
rejected, manifest round-trip through the diff, and CLI refusing without
env token before writing anything.
