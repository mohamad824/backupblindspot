# Bruno collection — restore evidence checks

Six read-only requests against a local evidence server that recomputes
from the real core (semantic recovery diff, realistic-tenant replica,
recorded evidence bundle, verdict engine). No secret or token is in
this collection; only `{{baseUrl}}` (127.0.0.1:8792). No live
Atlassian tenant is touched.

```sh
npm run bruno:serve        # terminal 1
bru run bruno --env local  # terminal 2, Bruno CLI
```

Without the Bruno CLI, the same checks run in CI:

```sh
npm run test:bruno
```

Endpoints: `/health`, `/evidence/counts` (live 4/25/5/23 + replica
sub-counts), `/evidence/semantic-diff` (51.1 live upper bound, 66.4
recorded-real v2, replica 72.1 → 91.0, permission missing 260,
workflow API capture UNVERIFIED), `/evidence/dependency` (live 7 → 4,
missing apps named, BLOCKED), `/evidence/tamper` (original bundle
verifies, tampered rejected), `/evidence/incomplete` (UNVERIFIED /
STALE-DRILL, never RECOVERABLE except the labelled demo drill).

Honest scope: local checks over the recorded bundle and labelled
replica — not live Atlassian proof. Live verdict remains
**RECOVERY NOT PROVEN**.
