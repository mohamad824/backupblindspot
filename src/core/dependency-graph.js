// Signed recovery dependency graph. Forge cannot auto-discover external
// databases, IdPs, APIs or installed Marketplace apps, so the graph is
// supplied as signed connector evidence (admin-enrolled trust, completeness
// attestation) and evaluated deterministically here: typed nodes, requires
// edges, blocked/unverified propagation, cycle detection, and a topological
// recovery order (dependencies restored before the things that need them).
// Self-declared record.dependencies are NEVER trusted as ready.
export const DEPENDENCY_NODE_TYPES = ['application', 'database', 'identity', 'api',
  'service', 'restoreTarget', 'runbook', 'owner', 'automation', 'marketplaceApp', 'backup'];
export const DEPENDENCY_STATUSES = ['ready', 'blocked', 'unverified'];
// Core nodes every recovery needs; a graph without them cannot prove readiness.
export const CORE_DEPENDENCY_NODES = [
  { id: 'backup', type: 'backup', label: 'Signed backup' },
  { id: 'restoreTarget', type: 'restoreTarget', label: 'Empty restore target/sandbox' },
  { id: 'identityAdmin', type: 'identity', label: 'Identity/admin recovery path' },
  { id: 'appsAutomation', type: 'automation', label: 'Marketplace apps + automation' },
  { id: 'runbookOwner', type: 'runbook', label: 'Runbook + accountable owner' },
  { id: 'service', type: 'service', label: 'Recovered service' },
];
export const coreDependencyNodes = (statuses = {}) => CORE_DEPENDENCY_NODES.map(n =>
  ({ ...n, status: statuses[n.id] || 'ready' }));
// Structured per-class inventory attestation. A free-text inventoryScope
// ("core recovery dependencies") let a connector attest completeness over
// core nodes only and silently omit a whole class — Marketplace apps, IdP,
// automation webhooks, APIs, databases — yielding service=ready for a graph
// that never looked. Dependency evidence must now carry exactly one signed
// inventorySources entry per required class, each stating HOW that class was
// inventoried and how many graph nodes of that type it produced. Zero is a
// claim that must be made explicitly with its method ("...: none installed"),
// never by silence. This does not make a lying connector impossible — Forge
// still cannot auto-discover these classes — it makes the omission/claim
// explicit, signed, and auditable instead of invisible.
export const REQUIRED_DEPENDENCY_INVENTORY_CLASSES = ['marketplaceApp', 'identity',
  'automation', 'api', 'database', 'application'];

export function validateDependencyInventory(items, completeness) {
  const fail = reason => ({ ok: false, reason });
  const sources = completeness?.inventorySources;
  if (!Array.isArray(sources))
    return fail('dependency inventory attestation missing inventorySources for classes: '
      + REQUIRED_DEPENDENCY_INVENTORY_CLASSES.join(', ')
      + ' (free-text inventoryScope cannot prove a dependency class was inventoried; '
      + 'silent omission of a whole class fails closed)');
  const counts = Object.fromEntries(REQUIRED_DEPENDENCY_INVENTORY_CLASSES.map(c =>
    [c, (Array.isArray(items) ? items : []).filter(n => n?.type === c).length]));
  const problems = []; const seen = new Set();
  for (const entry of sources) {
    const cls = entry?.class;
    if (!REQUIRED_DEPENDENCY_INVENTORY_CLASSES.includes(cls)) {
      problems.push(`unknown dependency inventory class ${cls}`); continue;
    }
    if (seen.has(cls)) { problems.push(`duplicate dependency inventory class ${cls}`); continue; }
    seen.add(cls);
    if (typeof entry.method !== 'string' || !entry.method.trim())
      problems.push(`dependency inventory class ${cls} has no inventory method`
        + (counts[cls] === 0 ? ' (a zero count must state how the class was checked, e.g. "inventory export: none installed")' : ''));
    if (entry.complete !== true)
      problems.push(`dependency inventory class ${cls} is not attested complete (complete !== true)`);
    if (!Number.isSafeInteger(entry.itemCount) || entry.itemCount !== counts[cls])
      problems.push(`dependency inventory class ${cls} itemCount ${entry.itemCount} != ${counts[cls]} graph node(s) of that type`);
  }
  for (const cls of REQUIRED_DEPENDENCY_INVENTORY_CLASSES)
    if (!seen.has(cls)) problems.push(`dependency inventory attestation missing class ${cls}`);
  return problems.length ? fail(problems.join('; ')) : { ok: true };
}

// Builder so producers cannot forget a class: emits the full completeness
// object including one inventorySources entry per required class, counts
// derived from the nodes themselves. methodsByClass overrides the per-class
// method wording; the default states the operator inventoried that class
// (never claims auto-discovery Forge cannot do).
export function dependencyCompletenessFor(nodes, method, scope, at, attestor, methodsByClass = {}) {
  const list = Array.isArray(nodes) ? nodes : [];
  return { complete: true, method, inventoryScope: scope, itemCount: list.length,
    attestedAt: at, attestor,
    inventorySources: REQUIRED_DEPENDENCY_INVENTORY_CLASSES.map(cls => {
      const itemCount = list.filter(n => n?.type === cls).length;
      const stated = methodsByClass?.[cls];
      return { class: cls, itemCount, complete: true,
        method: typeof stated === 'string' && stated.trim() ? stated
          : `operator inventory of ${cls} dependencies (signed attestation, not auto-discovered)`
            + (itemCount === 0 ? `: none declared after operator inventory of ${cls}` : '') };
    }) };
}

export const coreDependencyEdges = () => [
  { from: 'service', to: 'backup', relation: 'requires' },
  { from: 'service', to: 'restoreTarget', relation: 'requires' },
  { from: 'service', to: 'identityAdmin', relation: 'requires' },
  { from: 'service', to: 'appsAutomation', relation: 'requires' },
  { from: 'service', to: 'runbookOwner', relation: 'requires' },
  { from: 'restoreTarget', to: 'identityAdmin', relation: 'requires' },
];

export function validateDependencyGraph(items, edges) {
  const fail = reason => ({ ok: false, reason });
  if (!Array.isArray(items) || !items.length) return fail('dependency graph nodes missing');
  if (!Array.isArray(edges)) return fail('dependency graph edges missing');
  if (items.length > 200 || edges.length > 1000) return fail('dependency graph too large');
  const nodes = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object') return fail('dependency node is not an object');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(String(item.id || '')))
      return fail(`dependency node id invalid: ${item.id}`);
    if (nodes.has(item.id)) return fail(`duplicate dependency node ${item.id}`);
    if (!DEPENDENCY_NODE_TYPES.includes(item.type))
      return fail(`unknown dependency node type ${item.type} for ${item.id}`);
    if (!DEPENDENCY_STATUSES.includes(item.status))
      return fail(`unknown dependency status ${item.status} for ${item.id}`);
    nodes.set(item.id, { id: item.id, type: item.type,
      label: String(item.label || item.id).slice(0, 120), status: item.status });
  }
  for (const core of CORE_DEPENDENCY_NODES) {
    const node = nodes.get(core.id);
    if (!node) return fail(`dependency graph missing core node ${core.id}`);
    if (node.type !== core.type)
      return fail(`core dependency ${core.id} must be type ${core.type}, got ${node.type}`);
  }
  const seenEdges = new Set(); const cleanEdges = [];
  for (const edge of edges) {
    if (!edge || !nodes.has(edge.from) || !nodes.has(edge.to))
      return fail(`dependency edge endpoint unknown: ${edge?.from} -> ${edge?.to}`);
    if (edge.from === edge.to) return fail(`dependency self-loop on ${edge.from}`);
    if (edge.relation !== undefined && edge.relation !== 'requires')
      return fail(`unknown dependency relation ${edge.relation}`);
    const key = `${edge.from}->${edge.to}`;
    if (seenEdges.has(key)) return fail(`duplicate dependency edge ${key}`);
    seenEdges.add(key); cleanEdges.push({ from: edge.from, to: edge.to, relation: 'requires' });
  }
  // Every core dependency must actually be required by the service, directly
  // or transitively; an orphan core node proves nothing about recovery.
  const requires = new Map([...nodes.keys()].map(id => [id, []]));
  for (const e of cleanEdges) requires.get(e.from).push(e.to);
  const reachable = new Set(); const stack = ['service'];
  while (stack.length) { const id = stack.pop();
    for (const dep of requires.get(id) || []) if (!reachable.has(dep)) { reachable.add(dep); stack.push(dep); } }
  const orphanCore = CORE_DEPENDENCY_NODES.map(n => n.id)
    .filter(id => id !== 'service' && !reachable.has(id));
  if (orphanCore.length)
    return fail(`core dependencies not required by service: ${orphanCore.join(', ')}`);

  // Topological recovery order via DFS post-order (dependencies first).
  // A cycle means no valid recovery order exists: fail closed.
  const state = new Map(); const order = []; let cycle = null;
  const visit = (id, path) => {
    if (cycle) return;
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') { cycle = [...path, id]; return; }
    state.set(id, 'visiting');
    for (const dep of requires.get(id) || []) visit(dep, [...path, id]);
    state.set(id, 'done'); order.push(id);
  };
  for (const id of nodes.keys()) visit(id, []);
  if (cycle) return fail(`dependency cycle: ${cycle.join(' -> ')} — no valid recovery order`);

  // Effective status propagation in recovery order: a node is only ready
  // when it and every transitive dependency are ready.
  const effective = {};
  for (const id of order) {
    const own = nodes.get(id).status;
    const deps = requires.get(id) || [];
    effective[id] = own === 'blocked' || deps.some(d => effective[d] === 'blocked') ? 'blocked'
      : own !== 'ready' || deps.some(d => effective[d] !== 'ready') ? 'unverified' : 'ready';
  }
  const blockedBy = id => (requires.get(id) || []).filter(d => effective[d] !== 'ready');
  return { ok: true, nodes: [...nodes.values()].map(n =>
      ({ ...n, effectiveStatus: effective[n.id], blockedBy: blockedBy(n.id) })),
    edges: cleanEdges, recoveryOrder: order, effective,
    // Any declared node blocked/unverified — even disconnected from the
    // service — downgrades the graph: omitting an edge must not erase a
    // declared dependency from the verdict.
    serviceStatus: [...nodes.values()].some(n => effective[n.id] === 'blocked') ? 'blocked'
      : [...nodes.values()].some(n => effective[n.id] !== 'ready') ? 'unverified'
      : effective.service,
    blockers: [...nodes.values()].filter(n => effective[n.id] === 'blocked').map(n => n.id),
    unverified: [...nodes.values()].filter(n => effective[n.id] === 'unverified').map(n => n.id) };
}
