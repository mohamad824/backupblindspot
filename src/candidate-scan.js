// Forge-visible candidate-dependency scan. Uses only scopes the app already
// holds (read:jira-work, read:confluence-content.*, search:confluence) —
// no new scopes, so the installation link and consent are unchanged.
// Each source is read independently and capped; a failing source yields a
// partial scan (fail-closed in the engine), never a silent "none found".
// Raw content is never retained: extractors emit only signal kinds, names
// and URLs whose host is kept downstream (paths/queries/credentials are
// stripped in candidate-dependencies.js).
import { buildRoute } from './forge-route.js';
import { urlsFromText, macrosFromStorage, databaseHintsFromText,
  identityHintsFromText } from './core/candidate-dependencies.js';

const textSignals = (text, source) => [
  ...urlsFromText(text).map(url => ({ kind: 'external-url', url, source })),
  ...databaseHintsFromText(text).map(d => ({ kind: 'database-hint', name: d.engine, host: d.host, source })),
  ...identityHintsFromText(text).map(name => ({ kind: 'identity-hint', name, source })),
];

// Jira issue search payload -> signals from summary/description (ADF JSON
// stringified; link hrefs survive as URLs).
export function signalsFromJiraSearch(json) {
  const issues = json?.issues || json?.values || [];
  const signals = []; const keys = [];
  for (const issue of Array.isArray(issues) ? issues.slice(0, 50) : []) {
    if (issue?.key) keys.push(issue.key);
    const text = JSON.stringify(issue?.fields || {}).slice(0, 50000);
    signals.push(...textSignals(text, 'jira-issue'));
  }
  return { signals, keys };
}
// Jira remote links: other tools record themselves here (application name).
export function signalsFromRemoteLinks(json) {
  const links = Array.isArray(json) ? json : [];
  return links.slice(0, 50).map(l => ({ kind: 'remote-link',
    name: l?.application?.name || l?.object?.title || '',
    url: l?.object?.url || '', source: 'jira-remote-link' }));
}
// Entity-property key list ({keys:[{key}]} or [keys]): namespaces only.
export function signalsFromPropertyKeys(json, source) {
  const keys = (json?.keys || []).map(k => k?.key || k).filter(k => typeof k === 'string');
  return keys.slice(0, 100).map(name => ({ kind: 'entity-property', name, source }));
}
// Confluence content search with body.storage: external links + macros.
export function signalsFromConfluenceSearch(json) {
  const pages = json?.results || [];
  const signals = []; let count = 0;
  for (const page of Array.isArray(pages) ? pages.slice(0, 25) : []) {
    count += 1;
    const storage = page?.body?.storage?.value || '';
    signals.push(...textSignals(storage, 'confluence-page'));
    signals.push(...macrosFromStorage(storage)
      .map(name => ({ kind: 'macro', name, source: 'confluence-page' })));
  }
  return { signals, count };
}

async function getJson(request, route, path) {
  const res = await request(buildRoute(route, path));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path.split('?')[0]}`);
  return res.json();
}

// Bounded live scan: <=50 issues, remote links + properties for <=20 of
// them, project properties for <=10 projects, <=25 Confluence pages.
export async function fetchCandidateScan({ requestJira, requestConfluence, route, projects = [] }) {
  const signals = []; const failures = []; let jiraOk = false; let confluenceOk = false;
  const scanned = { issues: 0, remoteLinkIssues: 0, propertySets: 0, pages: 0 };
  let issueKeys = [];
  try {
    const jql = encodeURIComponent('ORDER BY updated DESC');
    let json;
    try {
      json = await getJson(requestJira, route,
        `/rest/api/3/search/jql?jql=${jql}&maxResults=50&fields=summary,description`);
    } catch {
      json = await getJson(requestJira, route,
        `/rest/api/3/search?jql=${jql}&maxResults=50&fields=summary,description`);
    }
    const out = signalsFromJiraSearch(json);
    signals.push(...out.signals); issueKeys = out.keys; scanned.issues = out.keys.length; jiraOk = true;
  } catch (e) { failures.push(`jira search: ${e.message}`); }
  for (const key of issueKeys.slice(0, 20)) {
    try {
      signals.push(...signalsFromRemoteLinks(
        await getJson(requestJira, route, `/rest/api/3/issue/${encodeURIComponent(key)}/remotelink`)));
      scanned.remoteLinkIssues += 1;
    } catch (e) { failures.push(`remotelink ${key}: ${e.message}`); }
    try {
      signals.push(...signalsFromPropertyKeys(
        await getJson(requestJira, route, `/rest/api/3/issue/${encodeURIComponent(key)}/properties`),
        'jira-issue-property'));
      scanned.propertySets += 1;
    } catch (e) { failures.push(`issue properties ${key}: ${e.message}`); }
  }
  for (const key of (projects || []).slice(0, 10)) {
    try {
      signals.push(...signalsFromPropertyKeys(
        await getJson(requestJira, route, `/rest/api/3/project/${encodeURIComponent(key)}/properties`),
        'jira-project-property'));
      scanned.propertySets += 1;
    } catch (e) { failures.push(`project properties ${key}: ${e.message}`); }
  }
  try {
    const cql = encodeURIComponent('type=page ORDER BY lastmodified DESC');
    const json = await getJson(requestConfluence, route,
      `/wiki/rest/api/content/search?cql=${cql}&limit=25&expand=body.storage`);
    const out = signalsFromConfluenceSearch(json);
    signals.push(...out.signals); scanned.pages = out.count; confluenceOk = true;
  } catch (e) { failures.push(`confluence search: ${e.message}`); }

  const sourcesOk = jiraOk || confluenceOk;
  return { status: failures.length === 0 ? 'ok' : sourcesOk ? 'partial' : 'unavailable',
    signals: signals.slice(0, 2000), scanned,
    note: failures.length
      ? `candidate scan incomplete (fail-closed): ${failures.slice(0, 5).join('; ')}`
      : 'candidate scan read Forge-visible Jira/Confluence traces (links, remote links, macros, app property namespaces)' };
}
