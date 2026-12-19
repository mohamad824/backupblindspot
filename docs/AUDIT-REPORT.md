# Independent Audit Report

Pipeline (.github/workflows/audit.yml): fresh npm ci, full test suite,
Gitleaks, OSV-Scanner, Semgrep, CodeQL on push/PR.
Local suite covers engine verdicts, demo scenarios, adversarial evidence
(forgery, replay, completeness lies, future evidence, bogus dependencies),
authorization, receipt concurrency, pagination, privacy (no hardcoded
identity, secret stripping). Results recorded at submission time in the
draft; CI status is the public evidence.
