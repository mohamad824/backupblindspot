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

// Confluence spaces via the v2 API (scope read:space:confluence), cursor
// pagination through _links.next. The v1 /wiki/rest/api/space endpoint
// returned HTTP 401 on the enterprise demo site, so v1 is only a fallback
// and both statuses are reported when neither works.
export async function fetchSpaces({ requestConfluence, route }) {
  const errors = [];
  try {
    const spaces = []; let cursor = null;
    for (let page = 0; page < 100; page += 1) {
      const path = cursor
        ? `/wiki/api/v2/spaces?limit=50&cursor=${encodeURIComponent(cursor)}`
        : '/wiki/api/v2/spaces?limit=50';
      const res = await requestConfluence(buildRoute(route, path));
      if (!res.ok) throw new Error(`Confluence spaces v2 HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.results)) throw new Error('incomplete inventory: spaces page shape unexpected');
      spaces.push(...json.results);
      const next = json._links?.next || '';
      const m = String(next).match(/[?&]cursor=([^&]+)/);
      if (!m) return spaces;
      const nextCursor = decodeURIComponent(m[1]);
      if (nextCursor === cursor) throw new Error('incomplete inventory: spaces cursor repeated');
      cursor = nextCursor;
      if (page === 99) throw new Error('incomplete inventory: spaces pagination cap reached');
    }
    return spaces;
  } catch (e) { errors.push(e.message); }
  try {
    return await paginate(
      startAt => requestConfluence(buildRoute(route, `/wiki/rest/api/space?start=${startAt}&limit=50`))
        .then(async r => { if (!r.ok) throw new Error(`Confluence space list HTTP ${r.status}`); return r.json(); }),
      j => j.results);
  } catch (e) { errors.push(e.message); }
  throw new Error(errors.join('; '));
}

export async function fetchLiveInventory({ requestJira, requestConfluence, route }) {
  // Each source is read independently: one failing source yields a partial
  // inventory (fail-closed in the engine, never 'ok') instead of discarding
  // the source that did read, so the UI can show what was actually seen.
  let projects = []; let spaces = []; const failures = [];
  try {
    const rows = await paginate(
      startAt => requestJira(buildRoute(route, `/rest/api/3/project/search?startAt=${startAt}&maxResults=50`))
        .then(async r => { if (!r.ok) throw new Error(`Jira project search HTTP ${r.status}`); return r.json(); }),
      j => j.values);
    projects = [...new Set(rows.map(p => p.key).filter(Boolean))];
  } catch (e) { failures.push(e.message); }
  try {
    const rows = await fetchSpaces({ requestConfluence, route });
    spaces = [...new Set(rows.map(s => s.key).filter(Boolean))];
  } catch (e) { failures.push(e.message); }
  if (failures.length === 0)
    return { status: 'ok', projects, spaces,
      note: 'LIVE INVENTORY from official Jira/Confluence APIs' };
  return { status: failures.length === 2 ? 'unavailable' : 'partial', projects, spaces,
    note: `live inventory incomplete (fail-closed): ${failures.join('; ')}` };
}
export { paginate };
