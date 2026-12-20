# Recovery Remediation / What-If Engine (20 Dec 2026)

**The honest answer to a 27/100 score is not a better score — it is a
roadmap.** The recorded-real Semantic Recovery Diff scores **27/100,
RECOVERY NOT PROVEN** because five registries were never carried by the
export (UNVERIFIED) and data changed. That score is honest and this
engine does not raise it. Instead `src/core/recovery-remediation.js`
turns the diff into, per component:

- the **exact evidence needed** to reach IDENTICAL (which registry, captured
  on which side, in which schema, with which acceptance criteria);
- the **points at stake** (weight × (1 − actual credit));
- a **priority order** and step-by-step roadmap;
- **PROJECTED — NOT PROVEN** what-if scores: what the Recovery
  Completeness Score *would* become if that evidence were obtained **and**
  a re-run diff showed identity.

Pure clean/empty Atlassian tenant restore remains **NOT PROVEN**. A
projection is not evidence, never changes the actual score or verdict,
and is never embedded in a Recovery Evidence Certificate.

## Recorded-real fixture roadmap (actual 27/100, 73 points at stake)

Priority = points at stake weighted by known-loss severity (MISSING
×1.5, CHANGED ×1.25, UNVERIFIED ×1), then points, then criticality
(permission > data > workflow > configuration > user > dependency):

| # | Component | Actual | At stake | Projected if only this resolved |
|---|-----------|--------|----------|---------------------------------|
| 1 | permission | UNVERIFIED | 20 | 47/100 PROJECTED — NOT PROVEN |
| 2 | workflow | UNVERIFIED | 15 | 42/100 PROJECTED — NOT PROVEN |
| 3 | configuration | UNVERIFIED | 15 | 42/100 PROJECTED — NOT PROVEN |
| 4 | user | UNVERIFIED | 10 | 37/100 PROJECTED — NOT PROVEN |
| 5 | dependency | UNVERIFIED | 10 | 37/100 PROJECTED — NOT PROVEN |
| 6 | data | CHANGED (27 earned) | 3 | 30/100 PROJECTED — NOT PROVEN |

Cumulative ladder in priority order (all PROJECTED — NOT PROVEN):
27 → 47 (permission) → 62 (workflow) → 77 (configuration) → 87 (user)
→ 97 (dependency) → 100 (data). Data ranks last by points because 8/10
items are identical and changed items earn half credit; it is still
flagged as the one **known defect** (`knownDefects: [data]`).

## Evidence needed, exactly

For an UNVERIFIED component the plan names three steps: capture the
source registry before/at backup time (e.g. for permission: every
scheme/grant/role-actor id with permission and holder fields), capture
the restored registry in the identical schema after restore, then re-run
the diff with acceptance = same ids, equal fields, no missing/extra/
changed. Each component has its own registry definition and its own
"does not prove" line (grant identity ≠ runtime enforcement — a
negative-access test is separate; login success ≠ identity mapping;
core data ≠ apps/automation/SSO).

For CHANGED/MISSING components the plan emits field-level actions from
the actual diffs, e.g. on the fixture: SVS2-4 priority Low → "Low
(migrated)" requires repairing the scheme and re-diffing (an explanation
does not upgrade it); SVS2-4 resolution absent → Unresolved requires
adjudication against source evidence; page 851971 → 5439504 identity
remap **cannot be upgraded by evidence alone** — documenting the mapping
leaves it CHANGED, IDENTICAL requires a restore preserving the original
id, and if the platform cannot preserve it that projection is
unreachable. Missing items must be restored; extra items must be
source-evidenced or removed. Duplicate/unkeyed items (UNVERIFIED with
registries present) require fixing item identity first.

## Honest limits built into the engine

- **Obtaining evidence may lower the outlook, not raise it.** Capturing a
  missing registry can reveal CHANGED/MISSING items instead of identity.
  Projections are conditional upper bounds with a stated no-regression
  range `[actual, projected]`, not expected values.
- **Retroactivity limit.** If no source-side registry capture exists from
  before/at backup time, that backup can never prove the component;
  proof requires a new backup with the registry captured, then a restore
  and re-diff. The plan says so per component.
- **A projection cannot be laundered into proof.** The plan has no
  top-level `score`/`complete`/`verdict` keys, components keep their
  actual status/credit, every projected number lives in a `projected*`
  field under the `PROJECTED — NOT PROVEN` label, and
  `diffSummaryOk` rejects both the plan and any scenario. Certificates
  are built from diffs only and contain no projected fields.
- **Tamper-evident.** The plan is deep-frozen and hash-bound to the diff
  (`diffHash` + `planHash`); `remediationPlanOk(plan, diff)` re-derives
  it exactly, so raising the actual score, stripping the label or
  inflating a projected score fails verification. An inflated or
  verdict-flipped diff is refused as input (score must re-derive from
  component credits; incomplete must carry RECOVERY NOT PROVEN).
- Even a projected 100 becomes actual only when a real re-diff over
  captured evidence classifies every component IDENTICAL — and a
  manifest diff alone still does not prove a pure clean/empty Atlassian
  tenant restore.

## Surfaces

- **CLI**: `node connector/recovery-remediation.mjs --recorded-real
  [--assume permission,workflow] [--text]`, or `--source before.json
  --restored after.json`, or `--diff diff.json`. Also
  `connector/semantic-recovery-diff.mjs --recorded-real --remediation
  [--assume …]` (plan beside the diff; certificate unchanged).
- **UI/resolver**: the existing `semanticRecoveryDiff` resolver also
  returns the remediation plan for the recorded-real fixture and the
  panel renders the roadmap + ladder under the PROJECTED — NOT PROVEN
  heading with the actual score restated. Pure computation, no new
  scopes or modules.
- **Engine**: `remediationPlan(diff, { assumeComponents })`,
  `projectRemediation(diff, assumeComponents)`,
  `remediationPlanOk(plan, diff)` in `src/core/recovery-remediation.js`.

## What this does NOT prove

- Anything about actual recovery beyond the diff's actual score/verdict
  (fixture: 27/100, RECOVERY NOT PROVEN).
- That the named evidence, once obtained, will show identity.
- Pure clean/empty Atlassian tenant restore (still NOT PROVEN).
- Other-organization validation.

Status: deployed production v3.15.0, 20 Dec 2026; live UI rendering of the remediation section not yet
observed in a browser — resolver/CLI proven by tests. Tests:
`test/recovery-remediation.test.js`, 11 new (fixture roadmap/ladder,
exact evidence, field actions, what-if subsets, projection-cannot-prove,
tamper detection, invalid-diff refusal, missing/extra/duplicate paths,
identical diff, CLI, resolver/UI wiring).
