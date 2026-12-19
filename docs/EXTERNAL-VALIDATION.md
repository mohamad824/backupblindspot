# External validation — honest substitute and protocol

Status 19 Dec 2026: **other-organization validation is NOT proven.**
No second organization has installed BackupBlindspot or signed evidence.
This file does not convert self-validation into external validation.

## What a third party can verify today without trusting us
1. Fresh clone: `npm ci && npm test && npm run check:docs`.
2. Verify committed drill evidence with two independent implementations:
   `connector/verify-evidence.mjs` (Node) and `connector/verify-evidence.py`
   (Python), neither importing the app engine.
3. Inspect CI: tests, Gitleaks, blocking OSV-Scanner, Semgrep, CodeQL.
4. Check screenshot hashes are distinct and drill-evidence source labels say
   synthetic / not Atlassian-vendor.
5. Install via the distribution link on a clean site, run Live inventory
   (expect UNVERIFIED without signed evidence), then Judge Demo (banner must
   read DEMO-SCENARIO — synthetic judge data, NOT production evidence).

## Protocol for real other-organization validation
An independent org admin: installs the app, enrolls their connector key
(site-admin enrollment, tenant-bound), signs coverage/dependency evidence
from their CMDB/vendor, runs `connector/restore-drill.mjs` on a real
vendor/Atlassian export with `--bundle-origin vendor-export|atlassian-export
--operator <name> --organization <org>`, restores into an empty sandbox,
and publishes the signed evidence + verifier output. Synthetic bundles are
rejected if relabelled vendor/Atlassian by the harness origin guard.

## Sustained-use evidence
The app records aggregate daily check counts by provenance kind
(DEMO-SCENARIO / SIGNED-DEMO / LIVE-PRODUCTION / SCHEDULED-PRODUCTION) with
no account or tenant identifiers. Demo checks never count toward sustained
use; the UI reports sustained use proven only after 7 distinct
production-check days. Until then operational impact is unmeasured and
unclaimed.
