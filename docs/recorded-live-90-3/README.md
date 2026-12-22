# Recorded live 90.3 export bundle — judge recomputation

Source label: **recorded-live-export**. This directory ships the
recorded live full-tenant diff result so a judge can recompute the
score from the artefact, without a tenant, credentials, or deploy:

- `bundle.json` — the recorded live export: exact component counts and
  credits, named permission residuals, certificate hash prefix,
  export timestamp, honest ceiling, and a canonical SHA-256 checksum
  (`c918f8eb…`) over the bundle body.
- `connector/verify-recorded-live-90-3.mjs` and
  `connector/verify-recorded-live-90-3.py` — two independent verifiers
  (neither imports the app engine; the Python one shares no code with
  the Node one).

## Recompute it (2 commands)

```sh
node connector/verify-recorded-live-90-3.mjs
python3 connector/verify-recorded-live-90-3.py
```

Both print `ok: true`, `derivedScore: 90.3`,
`derivedCeiling: 93.7`, the derived per-component credits, and exit 0.
They are also wired into `npm run verify:evidence` and asserted,
including tamper rejection, by `test/recorded-live-90-3.test.js`.

## What the verifiers re-derive

Recorded live export `2026-12-21T23:55:16.618Z`, certificate
`437aca17…` (prefix only — see Honest limits), item-level export with
`itemListsComplete=true`, verdict **90.3/100 RECOVERY PARTIALLY
PROVEN**, honest ceiling **93.7**:

| Component | Weight | Counts identical/changed/missing/extra | Source → restored | Credit |
|---|---:|---|---|---:|
| data | 30 | 37 / 26 / 1 / 1 | 64 → 64 | 0.7813 |
| configuration | 15 | 101 / 0 / 0 / 0 IDENTICAL | 101 → 101 | 1 |
| permission | 20 | 712 / 3 / 0 / 0 | 715 → 715 | 0.99 |
| workflow | 15 | 22 / 0 / 0 / 0 IDENTICAL | 22 → 22 | 1 |
| user | 10 | 38 / 3 / 2 / 15 | 43 → 56 | 0.7054 |
| dependency | 10 | 7 / 0 / 0 / 0 IDENTICAL | 7 → 7 | 1 |

- Credit: IDENTICAL = 1; otherwise
  `min(0.99, round4((identical + 0.5·changed) / max(source, restored)))`.
  Data `(37 + 13)/64 = 0.7813`; permission is capped at 0.99 (changed
  residuals: KAN, SAM1 and SRT2 Simplified Permission Scheme — near-
  identical, never labelled IDENTICAL); user `(38 + 1.5)/56 = 0.7054`.
- Score: `30·0.7813 + 15·1 + 20·0.99 + 15·1 + 10·0.7054 + 10·1
  = 90.293 → 90.3`, capped below 100 because not every component is
  IDENTICAL. Zero UNVERIFIED and score ≥ 70 derives the
  PARTIALLY_PROVEN tier — never RECOVERABLE.
- Ceiling: `90.3 + 20·(1 − 0.99) + 10·(1 − 0.7054)
  + 30·(0.7891 − 0.7813) = 93.7`, where the data ceiling credit
  `0.7891 = (37 + 0.5·27)/64` assumes the missing item is recreated
  as CHANGED and the extra removed, while page-ID remaps stay CHANGED
  half credit. 100/100 IDENTICAL cross-tenant stays unreachable today.
- Counts arithmetic: `source = identical + changed + missing`,
  `restored = identical + changed + extra`, per component, and the
  manifest counts in the bundle must agree with the component counts.
- Checksum: canonical SHA-256 (recursively sorted keys) over the
  bundle without its `canonicalSha256` field.

Tamper rule: the recorded facts above are pinned inside both
verifiers, so editing the bundle — score, verdict, counts, credits,
residual names, certificate prefix, timestamp, or the honest labels —
is rejected **even if the checksum is recomputed** after the edit.
`test/recorded-live-90-3.test.js` proves that for both verifiers.

## Manifest reconciliation (which numbers belong to which rung)

Earlier documents quoted manifests from different rungs side by side;
this is the reconciled mapping, also recorded inside `bundle.json`:

- **This bundle (recorded-live-export 90.3):** exported
  `2026-12-21T23:55:16.618Z`, certificate `437aca17…`, source counts
  data 64, configuration 101, permission 715, workflow 22, user 43,
  dependency 7; restored 64 / 101 / 715 / 22 / 56 / 7.
- **90.3 first printed (superseded as latest, same score):**
  certificate `80663adc…`. The judge pack then wrote permission as
  710 identical / 4 changed / 1 missing / 1 extra; the recorded live
  export supersedes that with **712 / 3 / 0 / 0**. The score is
  unchanged because non-identical permission credit caps at 0.99.
- **87.2 rung manifests (historical):** source `d1c71d59…`
  (64 / 101 / 715 / 22 / 41 / 7), restored `89713b4a…`
  (60 / 101 / 715 / 22 / 52 / 7). These are the fingerprints and
  counts in `docs/JUDGE-EVIDENCE-PACK.md` items 2 and 6 — they belong
  to the 87.2 diff (data 37/22/5/1, permission 710/3/2/2, user
  24/3/14/25), not to the 90.3 export.
- **Earlier source capture, 21 Dec 14:22–14:23 WIB (historical):**
  manifest `2dbad318…`, permission 585, workflow UNVERIFIED. The 585
  predates the app-holder permission capture/remediation that raised
  the permission registry to 715; it is a capture record, not the
  90.3 diff manifest.

## Honest limits

- **Raw manifests are not shipped and not fabricated.** The raw
  source/restored semantic manifests for this recorded live export
  are not in this repo (`rawManifests.included=false`,
  `fabricated=false`). Judges can recompute credits, score, ceiling
  and verdict from the exact recorded counts; they cannot re-derive
  manifest hashes or item identities beyond the named permission
  residuals from this bundle alone.
- **Certificate prefix only.** Only `437aca17…` is recorded here; the
  full certificate hash and signature are not shipped, so signature
  verification cannot be recomputed from this bundle alone.
- **Full item-list text is not shipped.** The live export recorded
  `itemListsComplete=true`; this bundle carries the exact counts and
  the three named permission residuals, not every data/user residual
  item name.
- **Workflow scope:** IDENTICAL 22/22 is project workflow status
  structure per issue type only. The global workflow registry,
  workflow schemes/assignments, transitions, validators, conditions
  and post-functions are not captured.
- **App version at export (historical):** the bundle records
  `productionAppVersion` 6.7.0, the historical production version at
  export time; current production is **v6.8.0**, deployed 22 Dec 2026
  with installations major 6 Up-to-date and the UI workflow-boundary
  wording (commit `490d751`) now deployed. The bundle itself is a
  recorded artefact and is not edited to the new version.
- **Screenshot 90.3: pending-browser-video.** No 90.3 screenshot is
  shipped yet; `docs/evidence-screenshots/05-target-backupblindspot-87-2-partially-proven.pdf`
  shows the earlier 87.2 rung and predates 90.3.
- Verdict stays **PARTIALLY PROVEN, not RECOVERABLE**; one tenant
  pair, operator-run, non-production; no other-organisation
  validation.
