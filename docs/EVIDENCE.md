# Evidence

- Live inventory: official Jira project search + Confluence space list,
  exhaustive pagination (incomplete pagination fails closed).
- Signed evidence gate: digest vs payload, Ed25519/HMAC, registered
  connector + kind authorization, site subject, freshness, nonce/expiry,
  completeness itemCount.
- Judge Demo scenarios labelled DEMO-SCENARIO in UI and receipt.
- Tests + audit CI: see AUDIT-REPORT.md. MCP endpoint is OAuth-protected;
  authenticated external tools/list is not claimed unless verified live.
