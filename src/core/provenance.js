// Evidence provenance classification. The visual label is part of the
// verdict: a demo result must never be mistaken for production proof.
export function classifyProvenance({ record = {}, ctx = {}, result = {} } = {}) {
  const source = String(ctx.source || result.source || '');
  // Trust level beats labels: evidence signed by a demo connector is demo
  // evidence even if the record claims production environment.
  if ((result.audits || []).some(a => a.trustLevel === 'demo'))
    return { kind: 'SIGNED-DEMO', label: 'SIGNED DEMO — demo connector trust, not production proof',
      isDemo: true, isProductionEvidence: false,
      warning: 'At least one evidence item was signed by a demo connector. NOT vendor or production proof.' };
  if (source === 'demo-scenario' || record.demo === true && record.id === 'BB-DEMO-JUDGE')
    return { kind: 'DEMO-SCENARIO', label: 'DEMO-SCENARIO — synthetic judge data', isDemo: true,
      isProductionEvidence: false,
      warning: 'Synthetic scenario only. This is NOT production evidence and does not prove this site can recover.' };
  if (source === 'signed-demo' || record.id === 'BB-SIGNED-DEMO' || record.environment === 'demo')
    return { kind: 'SIGNED-DEMO', label: 'SIGNED DEMO — labelled demo connector, live inventory', isDemo: true,
      isProductionEvidence: false,
      warning: 'Inventory is live, but coverage/drill evidence was signed by an ephemeral demo connector. NOT vendor or production proof.' };
  if (source === 'scheduled-drift-monitor')
    return { kind: 'SCHEDULED-PRODUCTION', label: 'PRODUCTION — scheduled drift monitor', isDemo: false,
      isProductionEvidence: true,
      warning: 'Production record checked automatically. Verdict still depends on signed evidence freshness.' };
  return { kind: 'LIVE-PRODUCTION', label: 'PRODUCTION — live inventory + signed evidence gate', isDemo: false,
    isProductionEvidence: true,
    warning: 'Live site inventory. Backup/drill claims count only when signed by an admin-enrolled connector.' };
}
