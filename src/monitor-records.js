// Evidence Drift Monitor record loop, extracted from src/index.js with
// injected dependencies so the alert-delivery path (Jira issue creation,
// per-event-kind dedupe, failure handling) is unit-testable with mock
// KVS + mock Jira. Production wiring in src/index.js passes the real
// Forge KVS/API/runCheck; behaviour is unchanged. Mock tests prove the
// code path only — they are NOT evidence of live alert delivery, which
// still requires an observed alert issue / scheduled log with alerts > 0
// on a real site.
export function createMonitorRecords(deps) {
  const { kvs, api, route, loadChain, scheduledCtx, liveCtx, runCheck,
    authorizeRecord, detectDrift, alertDedupeKeys, nowIso } = deps;
  return async function monitorRecords({ principal, tenantId, projectKey, scheduled }) {
    const index = (await kvs.get('record-index')) || [];
    const out = [];
    for (const id of index) {
      const record = await kvs.get(`record:${id}`);
      if (!record) continue;
      if (scheduled) {
        // System run: only this tenant's production records, never demo records.
        if (record.demo || record.environment === 'demo') continue;
        if (tenantId && record.siteId !== tenantId && record.siteId !== 'unbound-live-site') continue;
      } else if (!authorizeRecord(record, principal, 'monitor', tenantId).ok) continue;
      // Per-record isolation: one failing record (KVS/API error) must not
      // abort the whole run — scheduled invocations are never retried, so
      // an abort would silently skip every remaining record that day.
      try {
      const chain = await loadChain(id);
      const prev = chain.length ? chain[chain.length - 1] : null;
      const ctx = scheduled ? await scheduledCtx(record, tenantId)
        : await liveCtx(principal, tenantId);
      const r = await runCheck(record, ctx);
      if (r.error) { out.push({ recordId: id, error: r.error }); continue; }
      const drift = detectDrift(prev, r, record, Date.now());
      // Per-event-kind dedupe: each alert kind (downgrade / scope-drift /
      // evidence-expired / evidence-expiring / new-critical-failure) alerts
      // once per identity; a new kind alerts even if another was seen.
      const eventKeys = drift.alert ? alertDedupeKeys(id, drift) : [];
      const newEvents = [];
      for (const ek of eventKeys) {
        const seen = await kvs.get(ek.key).catch(() => null);
        if (!seen) newEvents.push(ek);
      }
      let alert = { status: drift.alert ? 'alert-due' : 'none',
        severity: drift.severity || null,
        events: (drift.alertEvents || []).map(e => `${e.severity}:${e.kind}`),
        newEvents: newEvents.map(e => e.kind) };
      const alertProject = projectKey || record.alertProjectKey || null;
      if (drift.alert && !newEvents.length) {
        alert = { ...alert, status: 'deduplicated' };
      } else if (drift.alert && alertProject) {
        try {
          const requester = scheduled ? api.asApp() : api.asUser();
          const res = await requester.requestJira(route`/rest/api/3/issue`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: { project: { key: alertProject },
              summary: `BackupBlindspot drift alert [${drift.severity}] ${id}: ${newEvents.map(e => e.kind).join(', ')} (${drift.from} -> ${drift.to})`,
              issuetype: { name: 'Task' },
              description: { type: 'doc', version: 1, content: [{ type: 'paragraph',
                content: [{ type: 'text', text: `Evidence drift detected${scheduled ? ' by scheduled monitor' : ''}. ${drift.reasons.join('; ')}. Receipt ${r.receiptHash}. A safe verdict does not stay safe forever: re-sign evidence / re-run drill.` }] }] } } }) });
          const body = await res.json().catch(() => ({}));
          if (res.ok) {
            for (const ek of newEvents)
              await kvs.set(ek.key, { issueKey: body.key || null, kind: ek.kind, at: nowIso() });
            alert = { ...alert, status: 'created', issueKey: body.key || null };
          } else alert = { ...alert, status: `failed HTTP ${res.status}` };
        } catch (e) { alert = { ...alert, status: `failed: ${e.message}` }; }
      } else if (drift.alert) {
        // No alert project configured: record pending alerts deduplicated
        // per event kind so the next UI/Rovo run surfaces each exactly once.
        for (const ek of newEvents)
          await kvs.set(ek.key, { issueKey: null, pending: true, kind: ek.kind, at: nowIso() });
        alert = { ...alert, status: 'pending-no-alert-project' };
      }
      out.push({ recordId: id, coverage: r.coverage, recovery: r.recovery,
        overall: r.overall, drift, alert });
      } catch (e) {
        out.push({ recordId: id, error: String(e?.message || e).slice(0, 300) });
      }
    }
    return out;
  };
}
