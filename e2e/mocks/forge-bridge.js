// Local e2e mock of @forge/bridge. invoke() posts to the harness server
// (e2e/server.mjs), which runs the REAL core logic from src/core — the same
// demo record, engine, modules, provenance, receipt chain and semantic diff
// the production resolvers use. Live-only resolvers (live inventory, semantic
// capture, registration, alerts) fail closed there with an explicit
// harness-only refusal; nothing here talks to Atlassian.
export const view = {
  getContext: async () => ({ moduleKey: 'backupblindspot-page' }),
};

export async function invoke(key, payload) {
  const res = await fetch('/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key, payload: payload ?? {} }),
  });
  if (!res.ok) throw new Error(`harness invoke ${key} HTTP ${res.status}`);
  return res.json();
}
