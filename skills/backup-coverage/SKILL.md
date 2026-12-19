---
name: backup-coverage
description: Independent backup coverage and recovery readiness verification. Coverage never automatically means recoverable.
---

# BackupBlindspot skill

Your backup succeeded. What did it leave behind?

Use `check_backup_coverage` for both verdicts, `explain_blindspot` for
per-rule reasons, `list_uncovered_surfaces` for blindspots and the five
answers, `request_restore_drill` to request (never run) a drill.

Rules: coverage and recovery are separate machines. COVERED never
automatically means RECOVERABLE. Metadata alone never proves recovery.
Only a fresh signed restore drill with validated contents, met RTO/RPO,
ready dependencies, and unchanged scope fingerprint yields RECOVERABLE.
Never invent backup status; Forge cannot read Backup Management APIs.

If the user gives no recordId or issueKey, call the tool with no inputs:
it defaults to the live site check (BB-LIVE-CHECK) and returns a real
verdict. Never ask for a record id first.
