# Semantic Recovery Diff + Recovery Evidence Certificate (20 Dec 2026)

**The flagship before/after surface: a green restore is compared against
what existed before, component by component — and what the export never
carried stays UNVERIFIED.** Pure clean/empty Atlassian tenant restore
remains **NOT PROVEN**; nothing here relabels an isolated target as a
tenant.

## Why this exists

The Semantic Restore Validator checks referential integrity *inside* the
restored bundle. It cannot answer "what changed versus before?" — the
blindspots a green restore hides, all observed in the real 20 Dec 2026
runs (docs/REAL-EXPORT-RESTORE-BLINDSPOT.md):

- priority scheme mutated: Low → "Low (migrated)";
- Done issue with Resolution Unresolved after transfer;
- Confluence page ids remapped (checklist 851971 → 5439504);
- permission/workflow/status registries absent from the export files;
- configuration, user identity mapping, Marketplace app/automation/IdP
  dependencies untested or not carried.

## What it does

`src/core/semantic-recovery-diff.js` (pure module, no IO) diffs a source
manifest (before) against a restored manifest (after) per component —
**data, configuration, permission, workflow, user, dependency** — and
classifies each **IDENTICAL / CHANGED / MISSING / UNVERIFIED** with
field-level semantic diffs:

- `identity-remapped` — issue key / page id changed (matched via
  `restoredFrom` or an explicit identity map; remapping is a change, not
  identity);
- `scheme-value-migrated` — e.g. Low → Low (migrated);
- `created-reset` — Created timestamp reset to restore time;
- `field-lost` — e.g. resolution present before, Unresolved/absent after;
- `field-added`, `value-changed`, plus missing and extra items named.

Fail-closed rules: a component registry absent on either side is
**UNVERIFIED** with zero credit (an explicit empty list on both sides is
verified-empty and may be IDENTICAL); duplicate/unkeyed items make the
component UNVERIFIED. The **Recovery Completeness Score** is weighted
(data 30, permission 20, configuration 15, workflow 15, user 10,
dependency 10; identical items full credit, changed half, missing zero,
extra items enlarge the denominator) and **can never reach 100 while any
component is CHANGED, MISSING or UNVERIFIED** — weighted credit plus an
explicit cap, so rounding cannot launder an incomplete diff.

## Recovery Evidence Certificate

`buildRecoveryCertificate` binds one diff into a hash-chained certificate
(`backupblindspot.recovery-evidence-certificate/v1`): source/restored
manifest hashes, diff hash, per-component classification, score, target
kind, `prevCertificateHash`, `notProven` list, expiry. It is signed
Ed25519 by the examiner/connector outside Forge (private keys never stored
in Forge KVS) and verified independently — no shared code with the engine:

```bash
node connector/verify-recovery-certificate.mjs cert.json <publicKeyBase64Der> [prevHash]
python3 connector/verify-recovery-certificate.py cert.json <publicKeyBase64Der> [prevHash]
```

Both verifiers re-derive the score from component credits, reject 100 over
an incomplete diff, reject tampering, and enforce the honest boundary: a
non-tenant target must carry `productionEvidence=false`, must state pure
clean/empty Atlassian tenant restore as not proven, and can never claim
clean-site proven. Building such a certificate with a clean-site claim is
refused by the builder itself.

## Surfaces

- **UI**: "Semantic Recovery Diff — before vs after restore" panel runs the
  recorded-real fixture and renders per-component status, field diffs,
  score and certificate hash.
- **Engine gate**: signed drill evidence carrying a diff summary
  (`validation.semanticRecoveryDiff`) must be honest (score re-derivable)
  and must not show lost records or mutated data/permission components, or
  `drill_contents_validated` fails — still 23 rules, no new scopes.
  Receipts bind the diff score/completeness; Rovo/MCP explanation carries
  the diff line when present; the drill-verification module shows it.
- **Drill harness**: `connector/restore-drill.mjs` computes the diff over
  source bundle vs restored bundle and embeds the summary in drill
  evidence; `connector/empty-tenant-drill.mjs` additionally embeds the
  summary + signed certificate (hash-chained to the drill evidence digest)
  in the receipt. Receipt verifiers validate them when present; the
  committed 20 Dec receipt predates this and still verifies.
- **CLI**: `node connector/semantic-recovery-diff.mjs --recorded-real`, or
  `--source before.json --restored after.json`, or
  `--source-bundle ./export --restored-bundle ./restored --target-kind …`.
  `--claim-clean-site` over a non-tenant target is refused.
- **Manifest capture**: `connector/capture-semantic-manifests.mjs` captures
  source and target manifests directly from both Atlassian sites (official
  REST APIs, operator API token via env only) for all six components, then
  diffs the pair. Fail-closed per component (unreadable registry =
  `present: false`, UNVERIFIED, partial items discarded); dependency stays
  UNVERIFIED without an operator-supplied complete inventory (ceiling
  90/100); self-diff refused; content/account ids hashed. Mock-proven only
  — no live capture claimed without operator tokens. Detail:
  docs/SEMANTIC-MANIFEST-CAPTURE.md.

## Recorded-real fixture (honest label)

`src/core/recovery-diff-fixture.js` is a **composite fixture of documented 20 Dec 2026 blindspots — not a live run
and not new evidence**:
KAN-7 deleted and restored as KAN-8 via Rewind (identity remapped,
Created reset),
SRT2/SVS2 issues verified 7/7 after Data transfer (presence only), SVS2-4
priority Low → Low (migrated) with Done/Resolution Unresolved (source
resolution value was not recorded, encoded absent-before/Unresolved-after
and flagged for adjudication), checklist page 851971 → 5439504, and
configuration/permission/workflow/user/dependency UNVERIFIED. Result:
data CHANGED, five components UNVERIFIED, **Recovery Completeness Score
25/100, verdict RECOVERY NOT PROVEN** — exactly the point: the restore was
green, recovery completeness was not.

## Recorded-real v2 fixture (21 Dec 2026 aggregate evidence)

`recordedRealV2Diff()` / CLI `--recorded-real-v2` encodes documented
aggregate counts only (placeholder ids are count carriers, not invented
identities): data 37 identical / 23 changed-remapped / 2 missing,
configuration 80 / 0 / 21 missing / 8 extra, permission 322 / 3 / 260
missing, workflow 4 structures manually verified identical
(operator-attested; API capture still UNVERIFIED live), user UNVERIFIED
(item identity not fully verified, zero credit), dependency inventory
3 identical / 3 missing. Actual score **66.4/100, RECOVERY NOT PROVEN**;
the 20 Dec fixture remains 25/100. If permission and user evidence are
obtained AND a re-diff shows both IDENTICAL, the score projects to
**85.4/100 — PROJECTED — NOT PROVEN**, crossing the 80 target only as a
projection. Actual 80+ requires that live evidence and re-diff.
Thorough varied-data validation (`connector/target80-validation.mjs`,
`test/target80-validation.test.js`): the remediation-applied item-level
re-diff reaches 85.4/100 on labelled synthetic data, with 12 named
scenarios (tiny/empty/small/medium/large/unicode/collapse/missing/
extra/duplicate/dependency) and a seeded 200-case mutation sweep —
not live evidence, recorded-real v2 remains 66.4/100 NOT PROVEN.

## Recovery Remediation / What-If (PROJECTED — NOT PROVEN)

A 25/100 score is honest; the remediation engine
(`src/core/recovery-remediation.js`, detail docs/RECOVERY-REMEDIATION.md)
does not raise it. From any diff it derives per component the exact
evidence needed to reach IDENTICAL, points at stake (fixture: 75),
priority order (permission > workflow > configuration > user >
dependency > data) and PROJECTED — NOT PROVEN what-if scores (ladder
25 → 45 → 60 → 75 → 85 → 95 → 100 if evidence is obtained AND a re-diff
shows identity). Projections never change the actual score/verdict, are
rejected by `diffSummaryOk` as summaries, are never embedded in the
certificate, and are hash-bound to the diff (`remediationPlanOk`
re-derives; tampering detected). Capturing a missing registry may
reveal changed/missing items; a source registry never captured cannot
be proven retroactively; an identity remap cannot be upgraded by
evidence alone. CLI: `connector/recovery-remediation.mjs
--recorded-real [--assume …] [--text]`; UI/resolver plan beside the
diff, no new scopes. Deployed 20 Dec 2026
(deployed production v3.16.0).

## What this does NOT prove

- Pure clean/empty Atlassian tenant restore (still NOT PROVEN; operator
  runbook in docs/EMPTY-TENANT-DRILL.md).
- That a manifest diff equals tenant recovery: manifests only contain what
  the export/connector carried, and absent registries stay UNVERIFIED.
- Live source/target manifest capture: the capture connector is
  mock-proven only until an operator run with real API tokens is recorded.
- Other-organization validation.

Deployed production v3.16.0 20 Dec 2026 (minor only, no new
scopes/modules; installations Up-to-date). Live UI panel not yet observed
in a browser; resolver proven by tests + CLI.

Tests then: 267/267 (historical 20 Dec suite; current suite
307/307, live full-tenant 90.3/100 RECOVERY PARTIALLY PROVEN,
ceiling 93.7, production v6.8.0 deployed 22 Dec 2026, installations major 6 Up-to-date, UI workflow-boundary wording commit `490d751` now deployed, historical v6.7.0 superseded — see `docs/recorded-live-90-3/`)
(`test/semantic-recovery-diff.test.js`, 12: identical,
semantic field diffs, missing/extra, unverified fail-closed, score cap +
lying-summary rejection, recorded-real fixture, certificate Node+Python
verification, tamper detection, relabel refusal, engine gate, drill
harness wiring, CLI; plus `test/recovery-remediation.test.js`, 11:
roadmap/ladder, exact evidence, field actions, what-if subsets,
projection-cannot-prove, plan tamper, invalid-diff refusal,
missing/extra/duplicate, identical, CLI, resolver/UI wiring).
