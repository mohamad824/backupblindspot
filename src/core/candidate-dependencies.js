// Candidate (undeclared) dependency inference from Forge-visible signals.
//
// Honest boundary: Forge cannot enumerate installed Marketplace apps, the
// org IdP/SSO configuration, registered webhooks, automation rules, or
// external databases/APIs. There is no API and no scope for that, so FULL
// auto-discovery is impossible from inside a Forge app. What Forge CAN see
// with the scopes this app already holds (read:jira-work,
// read:confluence-content.*, search:confluence) leaves traces of those
// hidden dependencies inside ordinary content:
//   - external URLs in issue descriptions / page bodies (smart links,
//     runbook links to IdP consoles, vendor dashboards, APIs)
//   - Jira remote links (application name/type recorded by other tools)
//   - Confluence structured macros that are not native (a Marketplace app
//     must be installed for its macro to render; its data/config will not
//     come back from a plain content restore)
//   - entity-property keys namespaced by another app (app data footprint)
//   - webhook / automation send-web-request target hosts, when a connector
//     or export supplies them as signals
//   - explicit identity/database hints in text (Okta/SAML/OIDC, JDBC DSNs)
// This module turns those traces into CANDIDATE dependencies: inferred,
// unverified, never "ready". A candidate that is not declared in the signed
// dependency graph is a blindspot until an admin/connector declares and
// signs it. Inference can miss dependencies that leave no trace in visible
// content, and can over-report (a documentation link is not necessarily a
// runtime dependency) — confidence and evidence are carried so a human can
// adjudicate. Only host + name are retained; URL paths, queries, fragments
// and credentials are stripped before anything is stored or receipted.

export const CANDIDATE_SIGNAL_KINDS = ['external-url', 'remote-link', 'macro',
  'entity-property', 'webhook-url', 'automation-web-request', 'identity-hint',
  'database-hint'];

// Hosts that are Atlassian itself or documentation examples: never a hidden
// recovery dependency of the tenant.
const IGNORED_HOST_SUFFIXES = ['atlassian.com', 'atlassian.net', 'atlassian.io',
  'jira.com', 'example.com', 'example.org', 'example.net', 'localhost'];
// Native Confluence macros (ship with Confluence; no Marketplace app needed).
export const NATIVE_MACROS = new Set(['toc', 'info', 'warning', 'note', 'tip',
  'code', 'panel', 'expand', 'status', 'anchor', 'children', 'excerpt',
  'excerpt-include', 'include', 'jira', 'jiraissues', 'recently-updated',
  'contentbylabel', 'contributors', 'livesearch', 'search', 'pagetree',
  'pagetreesearch', 'spacejump', 'globalreports', 'widget', 'rss', 'html',
  'gallery', 'multimedia', 'viewfile', 'viewpdf', 'viewdoc', 'viewppt',
  'viewxls', 'profile', 'userlister', 'spaces', 'favourite-pages', 'labels',
  'listlabels', 'popular-labels', 'related-labels', 'navmap', 'column',
  'section', 'layout', 'div', 'span', 'center', 'align', 'color', 'bgcolor',
  'tasklist', 'task', 'decision', 'roadmap', 'chart', 'table-filter',
  'content-report-table', 'page-properties', 'page-properties-report',
  'detailssummary', 'details', 'create-from-template', 'blueprint-index',
  'drawio', 'gliffy', 'anchor', 'footnote', 'footnotes', 'mathblock',
  'mathinline', 'latex', 'plantuml', 'mermaid', 'code-block', 'noformat',
  'quote', 'hr', 'br', 'cheese', 'im', 'skype', 'jirachart', 'issuecount']);
// Entity-property namespaces owned by Atlassian/this app, not a third party.
const IGNORED_PROPERTY_NAMESPACES = new Set(['jira', 'confluence', 'atlassian',
  'backupblindspot', 'forge', 'rovo', 'teamwork', 'issue', 'project', 'space',
  'content', 'user', 'group', 'workflow', 'status', 'priority', 'resolution']);
// Known identity providers by host suffix.
const IDP_HOSTS = [['okta.com', 'Okta'], ['oktapreview.com', 'Okta'],
  ['auth0.com', 'Auth0'], ['login.microsoftonline.com', 'Microsoft Entra ID'],
  ['login.microsoft.com', 'Microsoft Entra ID'], ['accounts.google.com', 'Google Workspace'],
  ['onelogin.com', 'OneLogin'], ['pingidentity.com', 'Ping Identity'],
  ['pingone.com', 'PingOne'], ['jumpcloud.com', 'JumpCloud'],
  ['duo.com', 'Duo'], ['duosecurity.com', 'Duo'], ['sailpoint.com', 'SailPoint']];
// Known external systems by host suffix -> [type, label].
const KNOWN_HOSTS = [['hooks.slack.com', 'api', 'Slack webhook'],
  ['slack.com', 'service', 'Slack'], ['teams.microsoft.com', 'service', 'Microsoft Teams'],
  ['github.com', 'application', 'GitHub'], ['gitlab.com', 'application', 'GitLab'],
  ['bitbucket.org', 'application', 'Bitbucket'], ['sentry.io', 'service', 'Sentry'],
  ['datadoghq.com', 'service', 'Datadog'], ['pagerduty.com', 'service', 'PagerDuty'],
  ['salesforce.com', 'application', 'Salesforce'], ['hubspot.com', 'application', 'HubSpot'],
  ['zendesk.com', 'application', 'Zendesk'], ['servicenow.com', 'application', 'ServiceNow'],
  ['snowflakecomputing.com', 'database', 'Snowflake'], ['amazonaws.com', 'service', 'AWS'],
  ['azure.com', 'service', 'Azure'], ['googleapis.com', 'api', 'Google API'],
  ['openai.com', 'api', 'OpenAI API'], ['stripe.com', 'api', 'Stripe'],
  ['twilio.com', 'api', 'Twilio'], ['sendgrid.com', 'api', 'SendGrid']];
const IDENTITY_HINTS = [[/\bokta\b/i, 'Okta'], [/\bauth0\b/i, 'Auth0'],
  [/\bonelogin\b/i, 'OneLogin'], [/\bpingone\b|\bping identity\b/i, 'Ping Identity'],
  [/\bjumpcloud\b/i, 'JumpCloud'], [/\bazure ad\b|\bentra id\b/i, 'Microsoft Entra ID'],
  [/\bgoogle workspace\b/i, 'Google Workspace'], [/\bsaml\b/i, 'SAML IdP'],
  [/\boidc\b|\bopenid connect\b/i, 'OIDC IdP'], [/\bscim\b/i, 'SCIM provisioning']];

const clean = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ')
  .trim().slice(0, n);
export const normalizeName = v => clean(v, 200).toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const hostMatches = (host, suffix) => host === suffix || host.endsWith(`.${suffix}`);

// Parse a URL down to its host. Credentials, path, query and fragment are
// dropped here and never propagate: a webhook URL is a secret-bearing
// endpoint, only its host is dependency evidence.
export function hostOf(value) {
  const raw = clean(value, 2000);
  if (!raw) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host)) return null;
    return host;
  } catch { return null; }
}
export const isIgnoredHost = host => !host ||
  IGNORED_HOST_SUFFIXES.some(s => hostMatches(host, s)) ||
  /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

// Extract external URLs from free text / ADF JSON / storage XHTML. Bounded:
// at most `cap` URLs, each length-capped, hosts only downstream.
export function urlsFromText(text, cap = 200) {
  const out = [];
  const re = /https?:\/\/[^\s"'<>\\)\]]+/gi;
  let m;
  const body = String(text ?? '').slice(0, 200000);
  while ((m = re.exec(body)) && out.length < cap) out.push(m[0].replace(/[.,;:]+$/, ''));
  return out;
}
// Confluence storage-format macro names.
export function macrosFromStorage(storage, cap = 100) {
  const out = [];
  const re = /ac:structured-macro[^>]*ac:name="([^"]+)"/gi;
  let m;
  const body = String(storage ?? '').slice(0, 200000);
  while ((m = re.exec(body)) && out.length < cap) out.push(clean(m[1], 80).toLowerCase());
  return out;
}
// Database connection hints (JDBC/DSN). Host only; credentials in the DSN
// are never retained.
export function databaseHintsFromText(text) {
  const out = [];
  const re = /\b(?:jdbc:)?(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|mssql|sqlserver|oracle|cassandra|elasticsearch):\/\/([^\s"'<>\\)\]]+)/gi;
  let m;
  const body = String(text ?? '').slice(0, 200000);
  while ((m = re.exec(body)) && out.length < 20) {
    const host = hostOf(`https://${m[2].replace(/^[^@/]*@/, '')}`);
    out.push({ engine: m[1].toLowerCase(), host });
  }
  return out;
}
export function identityHintsFromText(text) {
  const body = String(text ?? '').slice(0, 200000);
  return IDENTITY_HINTS.filter(([re]) => re.test(body)).map(([, label]) => label);
}

function classifyHost(host) {
  for (const [suffix, label] of IDP_HOSTS)
    if (hostMatches(host, suffix)) return { type: 'identity', label: `${label} (IdP/SSO)`, confidence: 'high' };
  for (const [suffix, type, label] of KNOWN_HOSTS)
    if (hostMatches(host, suffix)) return { type, label, confidence: 'medium' };
  if (/^(api|hooks?|webhooks?)\./.test(host) || /\.api\./.test(host))
    return { type: 'api', label: host, confidence: 'medium' };
  if (/(^|\.)(db|database|postgres|mysql|mongo|redis)\./.test(host))
    return { type: 'database', label: host, confidence: 'medium' };
  return { type: 'service', label: host, confidence: 'low' };
}

// One signal -> one candidate seed, or null when ignored/native.
function seedFromSignal(signal) {
  if (!signal || typeof signal !== 'object') return null;
  const kind = signal.kind;
  const source = clean(signal.source || 'forge-visible', 60) || 'forge-visible';
  if (kind === 'external-url' || kind === 'webhook-url' || kind === 'automation-web-request') {
    const host = hostOf(signal.url || signal.value);
    if (isIgnoredHost(host)) return null;
    const base = classifyHost(host);
    // A webhook/automation target is a runtime dependency, not a doc link:
    // raise confidence and type it as automation/api.
    const runtime = kind !== 'external-url';
    const type = runtime && base.type !== 'identity' ? 'automation' : base.type;
    return { key: `host:${host}`, type,
      label: runtime ? `${base.label} (webhook/automation target)` : base.label,
      host, confidence: runtime ? 'high' : base.confidence, kind, source };
  }
  if (kind === 'remote-link') {
    const name = clean(signal.name || signal.application || signal.value);
    const host = hostOf(signal.url || '');
    if (!name && isIgnoredHost(host)) return null;
    const base = host && !isIgnoredHost(host) ? classifyHost(host) : null;
    const label = name || base?.label;
    if (!label || /^(jira|confluence|atlassian)$/i.test(label)) return null;
    return { key: `application:${normalizeName(label)}`, type: base?.type || 'application',
      label, host: host && !isIgnoredHost(host) ? host : null,
      confidence: 'high', kind, source };
  }
  if (kind === 'macro') {
    const name = clean(signal.name || signal.value, 80).toLowerCase();
    if (!name || NATIVE_MACROS.has(name)) return null;
    return { key: `marketplaceApp:macro-${normalizeName(name)}`, type: 'marketplaceApp',
      label: `Marketplace app macro "${name}" (app install + data not in content restore)`,
      host: null, confidence: 'medium', kind, source };
  }
  if (kind === 'entity-property') {
    const key = clean(signal.name || signal.value, 120);
    const parts = key.split(/[.:/]/).filter(Boolean);
    const ns = normalizeName(parts.find(x => !['com', 'org', 'io', 'net', 'co', 'app'].includes(x.toLowerCase())) || parts[0]);
    if (!ns || IGNORED_PROPERTY_NAMESPACES.has(ns)) return null;
    return { key: `marketplaceApp:property-${ns}`, type: 'marketplaceApp',
      label: `App entity-property namespace "${ns}" (app data footprint)`,
      host: null, confidence: 'medium', kind, source };
  }
  if (kind === 'identity-hint') {
    const label = clean(signal.name || signal.value);
    if (!label) return null;
    return { key: `identity:${normalizeName(label)}`, type: 'identity',
      label: `${label} (identity hint in visible content)`, host: null,
      confidence: 'low', kind, source };
  }
  if (kind === 'database-hint') {
    const engine = clean(signal.name || signal.engine || 'database', 40).toLowerCase();
    const host = signal.host && !isIgnoredHost(signal.host) ? signal.host : null;
    return { key: `database:${host || engine}`, type: 'database',
      label: host ? `${engine} database at ${host}` : `${engine} database (DSN in visible content)`,
      host, confidence: 'high', kind, source };
  }
  return null;
}

// Declared matching: only SPECIFIC signed-graph nodes count as declaring a
// candidate. The generic core nodes (appsAutomation, identityAdmin, ...)
// declare a category, not this app/IdP/host — matching them would erase
// exactly the blindspot this scan exists to surface.
const CORE_IDS = new Set(['backup', 'restoreTarget', 'identityAdmin',
  'appsAutomation', 'runbookOwner', 'service']);
function declaredTokens(declaredNodes) {
  const tokens = new Set();
  for (const n of declaredNodes || []) {
    if (!n || CORE_IDS.has(n.id)) continue;
    for (const v of [n.id, n.label]) {
      const norm = normalizeName(v);
      if (norm) tokens.add(norm);
      for (const t of norm.split('-')) if (t.length >= 4) tokens.add(t);
      for (const url of urlsFromText(v, 5)) { const h = hostOf(url); if (h) tokens.add(h); }
    }
  }
  return tokens;
}
function isDeclared(seed, tokens) {
  if (seed.host && tokens.has(seed.host)) return true;
  const labelNorm = normalizeName(seed.label);
  if (tokens.has(labelNorm)) return true;
  // Name token match: candidate "okta-idp-sso" declared by node id "idp-sso"
  // or label containing "Okta". Require a distinctive token (>=4 chars)
  // shared between candidate key/label and a specific declared node.
  const seedTokens = new Set([...seed.key.split(/[:\-]/), ...labelNorm.split('-')]
    .filter(t => t.length >= 4 && !['candidate', 'macro', 'property', 'marketplace', 'identity', 'automation', 'webhook', 'target', 'visible', 'content', 'database', 'service', 'application'].includes(t)));
  for (const t of seedTokens) if (tokens.has(t)) return true;
  return false;
}

const CONFIDENCE_RANK = { high: 3, medium: 2, low: 1 };
// Infer undeclared candidate dependencies from Forge-visible signals.
// signals: [{kind, url?|name?|value?, source?}] (bounded internally)
// declaredNodes: signed dependency graph nodes (specific nodes declare).
export function inferCandidateDependencies(signals, declaredNodes = [], cap = 50) {
  const list = Array.isArray(signals) ? signals.slice(0, 2000) : [];
  const tokens = declaredTokens(declaredNodes);
  const byKey = new Map(); let ignored = 0; let matchedDeclared = 0;
  for (const signal of list) {
    const seed = seedFromSignal(signal);
    if (!seed) { ignored += 1; continue; }
    if (isDeclared(seed, tokens)) { matchedDeclared += 1; continue; }
    const existing = byKey.get(seed.key);
    if (existing) {
      existing.occurrences += 1;
      if (seed.type === 'automation' && existing.type !== 'automation') {
        existing.type = 'automation'; existing.label = seed.label;
      }
      if (CONFIDENCE_RANK[seed.confidence] > CONFIDENCE_RANK[existing.confidence])
        existing.confidence = seed.confidence;
      const ev = existing.evidence.find(e => e.kind === seed.kind && e.source === seed.source);
      if (ev) ev.count += 1;
      else if (existing.evidence.length < 5)
        existing.evidence.push({ kind: seed.kind, source: seed.source, count: 1 });
    } else {
      byKey.set(seed.key, { id: `candidate-${normalizeName(seed.key).slice(0, 80)}`,
        type: seed.type, label: seed.label, host: seed.host,
        confidence: seed.confidence, status: 'unverified', declared: false,
        occurrences: 1, evidence: [{ kind: seed.kind, source: seed.source, count: 1 }] });
    }
  }
  const candidates = [...byKey.values()]
    .sort((a, b) => CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence] ||
      b.occurrences - a.occurrences || a.id.localeCompare(b.id))
    .slice(0, cap);
  return { candidates, scannedSignals: list.length, ignored,
    matchedDeclared, truncated: byKey.size > cap,
    note: 'Inferred from Forge-visible traces only (external links, remote links, non-native macros, app property namespaces, webhook/automation targets, identity/database hints). Full auto-discovery is impossible from Forge: installed apps, IdP config, webhooks and automation rules cannot be enumerated. Candidates are unverified until declared in signed dependency evidence; absence of candidates is not proof none exist.' };
}
