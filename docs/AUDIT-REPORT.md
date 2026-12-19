# Independent Audit Report

Pipeline (.github/workflows/audit.yml): fresh npm ci, full test suite,
Gitleaks, OSV-Scanner, Semgrep, CodeQL on push/PR.
Local suite covers engine verdicts, demo scenarios, adversarial evidence
(forgery, replay, completeness lies, future evidence, bogus dependencies),
authorization, distributed receipt concurrency (8 instances, fork/orphan
audit, legacy migration), atomic nonce replay, strict timestamps,
admin-enrolled trust vs self-registered keys, coverage allowlist/duplicate
rejection, tenant fingerprint, pagination, privacy (no hardcoded identity,
secret stripping). 61/61 tests (incl. Rovo principal normalization, receipt read-back persistence, empty-chain rejection). Results recorded at submission time in the
draft; CI status is the public evidence.
