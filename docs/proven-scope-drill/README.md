# Proven narrow-scope operator drill (PRV1/PRV)

**Verdict for this scope only: RECOVERABLE — PROVEN BY DRILL**
(coverage COVERED, recovery RECOVERABLE, 23/23 engine rules,
proofLevel 5).

Honest label, carried in every artifact:
**operator drill dataset, isolated empty target, not live tenant
data, not Atlassian/vendor restore.** `productionEvidence` is
`false`. This is not production evidence, not a demo-scenario, and
not a clean/empty Atlassian tenant restore. The full live tenant
semantic diff at drill time was **69.5/100, RECOVERY NOT PROVEN**
(historical rung; current full-tenant live diff is **90.3/100
RECOVERY PARTIALLY PROVEN**, ceiling 93.7 — see
`docs/recorded-live-90-3/`); this drill does not change the
full-tenant verdict and claims no other project, space, or
tenant.

## What was proven

An explicitly narrow scope — one Jira project (**PRV1**) and one
Confluence space (**PRV**) — in an operator drill dataset on disk
(1 project, 4 issues with comments/relations, 1 space, 3 pages,
3 binary attachments with sha256+bytes manifest, permission scheme,
workflow, statuses, 2 users, 2 groups, 2 automation rules, app-data
records, configuration) was archived, restored into an isolated
**empty** target directory (non-empty targets are refused), recounted
and rehashed file by file, semantically validated (referential
integrity, permissions, attachment hashes), and diffed
source-vs-restored: Semantic Recovery Diff **identical, score
100/100, complete** (all 6 components IDENTICAL). Signed coverage,
dependency-graph, and drill evidence (ephemeral operator-drill
connector key, explicit enrollment bound to the drill scope, private
key never stored) then satisfied all 23 engine rules at check time:
backup complete/unexpired, dependency graph ready with a clean
candidate-dependency scan over the dataset text, drill fresh,
contents validated, measured RTO/RPO within target, scope
fingerprint unchanged, evidence reconciled.

Measured on the committed run (small dataset — the point is the
measured chain, not scale): RTO 19 ms (0.000005278 h, target 1 h),
RPO 5 ms (0.000001389 h, target 24 h), scope fingerprint
`b794d359…`, receipt `43e90915…`, bundle canonical SHA-256 checksum
`8259b721…`. Exact values are in `evidence-bundle.json`.

Widening the inventory beyond PRV1/PRV breaks the scope fingerprint
and dependency-scope reconciliation and the verdict falls from
RECOVERABLE (regression-tested) — the proof is bound to this scope.

## Re-run / verify

```bash
npm run drill:proven    # regenerate dataset + drill + evidence bundle
npm run verify:proven   # Node verifier (re-evaluates) + Python verifier
```

`source-bundle/` is the operator drill dataset, `restored-target/`
the restored empty-target result, `restore-archive/manifest.json`
the archive manifest, and `evidence-bundle.json` the signed evidence
+ verdict + receipt + checksum. Tampering with the bundle or verdict
fails both verifiers, including tampering that fixes the checksum
(the Node verifier re-evaluates the engine from the bundled
record+ctx; the Python verifier shares no code with the engine).
