// Live Atlassian inventory via official APIs. Forge cannot access the
// Backup Management API or list installed Marketplace apps; those surfaces
// only ever arrive as signed connector evidence, never claimed live here.
import { buildRoute } from './forge-route.js';

async function paginate(fetchPage, extract, cap = 100) {
  const items = []; let startAt = 0;
  for (let page = 0; page < cap; page += 1) {
    const json = await fetchPage(startAt);
    const batch = extract(json);
    if (!Array.isArray(batch)) throw new Error('incomplete inventory: page shape unexpected');
    items.push(...batch);
    const total = json.total ?? json.size;
    if (batch.length === 0) return items;
    if (typeof total === 'number' && items.length >= total) return items;
    if (json.isLast === true) return items;
    startAt += batch.length;
    if (page === cap - 1) throw new Error('incomplete inventory: pagination cap reached with data remaining');
  }
  return items;
}
export async function fetchLiveInventory({ requestJira, requestConfluence, route }) {
  try {
    const projects = await paginate(
      startAt => requestJira(buildRoute(route, `/rest/api/3/project/search?startAt=${startAt}&maxResults=50`))
        .then(async r => { if (!r.ok) throw new Error(`Jira project search HTTP ${r.status}`); return r.json(); }),
      j => j.values);
    const spaces = await paginate(
      startAt => requestConfluence(buildRoute(route, `/wiki/rest/api/space?start=${startAt}&limit=50`))
        .then(async r => { if (!r.ok) throw new Error(`Confluence space list HTTP ${r.status}`); return r.json(); }),
      j => j.results);
    return { status: 'ok', projects: projects.map(p => p.key).filter(Boolean),
      spaces: spaces.map(s => s.key).filter(Boolean),
      note: 'LIVE INVENTORY from official Jira/Confluence APIs' };
  } catch (e) {
    return { status: 'unavailable', projects: [], spaces: [], note: e.message };
  }
}
export { paginate };
