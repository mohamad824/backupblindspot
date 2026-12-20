# Empty-tenant restore drill — owner checklist

> Pure clean/empty Atlassian tenant restore: NOT PROVEN until every step below completes on a real brand-new site and both independent verifiers agree.

- Generated: 2026-12-20T04:48:48.176Z
- Target: (not yet created)
- Organization: (record before starting)
- Restore method: (choose exactly one: atlassian-backup-restore | vendor-restore | data-transfer-copy)
- Readiness assessment: UNVERIFIED (READY attests the empty pre-state only, never the restore)
- Snapshot hash: (no snapshot captured yet)
- Checklist hash: bd389d89da242d71e4bb5ca1b23db058bb96b9d46ee1ff91a193be44de266957
- productionEvidence: false · restoreProven: false
- Not proven: pure clean/empty Atlassian tenant restore; Atlassian Backup and Restore execution; Confluence vendor restore; full-tenant vendor recovery; other-organization validation

## Phase: preconditions

- [ ] **create-brand-new-site** (owner) — Create a brand-new Atlassian site (owner, live browser)
  - Action: In the same organization as the source, create a NEW cloud site with Jira + Confluence enabled. Do not reuse any site that has ever contained data — deleting projects/spaces does not make a clean tenant (trash/recycle/config remain). Do not create sample projects, spaces, or invite users.
  - Evidence to record: New site URL, cloudId, organization, data-residency region, creation timestamp, screenshot of the empty site home.
  - Stop if: Stop if the only available target previously contained data, is in another organization/region (Backup and Restore), or lacks Jira or Confluence.

- [ ] **confirm-entitlement** (org-admin) — Confirm restore entitlement for the chosen method
  - Action: Atlassian Backup and Restore: confirm org-admin access to admin.atlassian.com Data management -> Backup and restore, a source backup younger than 30 days, and that Marketplace app data is understood to be out of scope. Vendor restore: confirm the vendor backup covers the full Jira + Confluence scope and can target a different site. Data-transfer copy: confirm copy plans can target the new site (proves clean-site copy, not the export-file chain).
  - Evidence to record: Chosen method, entitlement screenshot/note, backup creation timestamp (Backup and Restore) or vendor backup id/scope.
  - Stop if: Stop if entitlement, backup age, or scope cannot be confirmed; record the blocker instead of improvising a different claim.

## Phase: capture

- [ ] **capture-empty-pre-state** (owner) — Capture the empty pre-state inventory
  - Action: On https://<new-site>.atlassian.net, list ALL Jira projects, ALL Confluence spaces, and ALL users (exhaustive lists, pagination followed to the end). Expected: 0 projects, 0 spaces, only the declared operator account(s). Fill target-snapshot.json from the template (node connector/empty-tenant-operator-kit.mjs template) with counts, capture method per class, capturedBy, capturedAt, target history, source identity, and restore plan. Hash user refs; never record raw emails.
  - Evidence to record: target-snapshot.json plus screenshots of the empty project list, space list, and user list.
  - Stop if: Stop if any project/space exists, users exceed the declared operator accounts, or any list cannot be captured exhaustively — the kit will REJECT or mark UNVERIFIED.
  - Command:

    ```bash
    node connector/empty-tenant-operator-kit.mjs template > target-snapshot.json
    ```

- [ ] **assess-readiness** (operator) — Assess readiness (fail-closed gate)
  - Action: Run the assess command. READY (exit 0) is the only outcome that may proceed. REJECTED (exit 2) means the target is non-empty or blocked — abandon or fix the target, never edit counts to pass. UNVERIFIED (exit 3) means the snapshot is incomplete/stale — capture what the reasons name and re-run.
  - Evidence to record: assessment.json, checklist.json, checklist.md from the out-dir; exit code.
  - Stop if: Stop on any non-READY verdict. Do not create content on the target between capture and restore; any change voids the snapshot.
  - Command:

    ```bash
    BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/empty-tenant-operator-kit.mjs assess --snapshot target-snapshot.json --operator "<name>" --organization "<org>" --out-dir ./empty-tenant-kit
    ```

## Phase: attest

- [ ] **sign-pre-state-attestation** (operator) — Sign and independently verify the empty-pre-state attestation
  - Action: The assess run signs empty-pre-state-attestation.json (Ed25519, snapshot + checklist hashes bound, short expiry) only when READY. Verify it with the Node verifier and the independent Python verifier before restoring; both must print ok:true. Prefer an enrolled connector key; an ephemeral key is labelled and its private half discarded.
  - Evidence to record: empty-pre-state-attestation.json, connector-public-key.txt, both verifier outputs.
  - Stop if: Stop if either verifier fails, the attestation expires before the restore starts, or the target changed after capture — re-capture and re-attest.
  - Command:

    ```bash
    node connector/empty-tenant-operator-kit.mjs verify --attestation ./empty-tenant-kit/empty-pre-state-attestation.json --public-key ./empty-tenant-kit/connector-public-key.txt --snapshot target-snapshot.json && python3 connector/verify-empty-pre-state.py ./empty-tenant-kit/empty-pre-state-attestation.json "$(cat ./empty-tenant-kit/connector-public-key.txt)" --snapshot target-snapshot.json
    ```

## Phase: restore

- [ ] **execute-restore-atlassian-backup-restore** (org-admin) — Execute Atlassian Backup and Restore into the empty site [choose exactly one method]
  - Action: admin.atlassian.com -> Data management -> Backup and restore: restore the recorded backup (younger than 30 days) into the attested empty site, same organization and region. Record start/end times and the exact backup id/timestamp restored.
  - Evidence to record: Restore job id/status screenshots, start/end timestamps, backup id.
  - Stop if: Stop and record if the console refuses the target as non-empty, the backup expired, or app-data exclusions differ from expectations.

- [ ] **execute-restore-vendor-restore** (owner) — Execute the vendor restore into the empty site [choose exactly one method]
  - Action: In the vendor console, restore the full recorded Jira + Confluence scope into the attested empty site (not the source site). Record the vendor job id, scope, and start/end times.
  - Evidence to record: Vendor job id/status, restored scope list, start/end timestamps.
  - Stop if: Stop and record if the vendor cannot target a different empty site or the scope is partial; a partial restore proves only its scope.

- [ ] **execute-restore-data-transfer-copy** (org-admin) — Execute Data transfer copy plans into the empty site [choose exactly one method]
  - Action: Run the copy plans for the recorded projects/spaces into the attested empty site. Record plan ids and start/end times. This proves clean-site copy only — not Atlassian Backup and Restore and not the export-file chain; label it exactly that way.
  - Evidence to record: Copy plan ids/status, start/end timestamps.
  - Stop if: Stop and record if plans mutate scope (priority schemes, page ids) beyond the known blindspot list.

## Phase: verify

- [ ] **verify-restored-target** (owner) — Independently verify the restored target
  - Action: On the target site: JQL/project counts, space/page browsing, every seed marker, attachment presence and download. Record what did NOT come back (priority scheme mutation, page ID changes, Marketplace app data, automation rules, permissions, identity mapping) against the blindspot list in docs/EMPTY-TENANT-DRILL.md.
  - Evidence to record: Counts before/after, marker checklist, attachment check, missing/mutated list with screenshots.
  - Stop if: Stop claiming at whatever actually verified; a missing marker or count mismatch is a finding, not a rounding error.

## Phase: evidence

- [ ] **export-and-drill-evidence** (operator) — Export the restored scope and produce signed drill evidence
  - Action: Export the restored scope, convert with connector/real-export-bundle.mjs, enroll a connector key (node connector/keygen.mjs; site admin enrolls via enrollConnector, kind drill), then run the restore drill declaring the real target kind. Only a declared Atlassian/vendor tenant target with a real export origin may yield productionEvidence=true.
  - Evidence to record: Export artifacts + hashes, bundle, signed drill evidence, enrolled public key.
  - Stop if: Stop if the export cannot be produced or the target kind cannot be honestly declared; isolated/undeclared targets fail closed to productionEvidence=false.
  - Command:

    ```bash
    node connector/real-export-bundle.mjs --out ./restored-bundle --jira-csv <jira.csv> --confluence-html-zip <space.html.zip> --confluence-space-zip <space.zip> && BB_PRIVATE_KEY="$(cat connector-key.pem)" node connector/restore-drill.mjs --bundle ./restored-bundle --target ./restore-target --site-id <targetCloudId> --bundle-origin atlassian-export --target-kind atlassian-tenant --operator "<name>" --organization "<org>"
    ```

- [ ] **independent-verification** (verifier) — Require both independent verifiers to agree
  - Action: Run connector/verify-evidence.mjs and connector/verify-evidence.py on the drill evidence, and re-verify the empty-pre-state attestation. All must print ok:true before any claim; RECOVERABLE additionally requires unchanged scope fingerprint, met RTO/RPO, ready dependency graph, and clean reconciliation.
  - Evidence to record: Verifier outputs (both implementations) stored with the evidence.
  - Stop if: Stop at NOT PROVEN if any verifier disagrees; disagreement is the fail-closed system working.
  - Command:

    ```bash
    node connector/verify-evidence.mjs <drill-evidence.json> <publicKey> && python3 connector/verify-evidence.py <drill-evidence.json> <publicKey>
    ```

## Phase: claim

- [ ] **claim-gate** (owner) — Claim only what the evidence chain proves
  - Action: Update docs/EMPTY-TENANT-DRILL.md and any Devpost wording from the verified artifacts only: method executed, target attested empty before restore, counts/markers verified, blindspots that remain. Until this checklist completes end-to-end on a real site, the wording stays: pure clean/empty Atlassian tenant restore NOT PROVEN.
  - Evidence to record: Updated doc wording citing attestation hash, evidence digest, verifier outputs.
  - Stop if: Stop if any link (empty pre-state, restore execution, post-restore verification, independent verification) is missing; name the missing link instead of upgrading the claim.

Until this checklist completes end-to-end on a real site, the honest
wording stays: **pure clean/empty Atlassian tenant restore NOT PROVEN**.
Detail and evidence chain: docs/EMPTY-TENANT-DRILL.md.
