// Convert REAL Atlassian export files into a backupblindspot-export/v1
// bundle that connector/restore-drill.mjs can restore into an empty target.
//
// Inputs are the artifacts an operator actually downloads:
//   - Jira issue export, CSV all-fields (one file per project/search)
//   - Confluence space export, HTML zip
//   - Confluence space export, CSV zip (table-per-file; entries are named
//     *.csv.gz but Atlassian Cloud writes plain CSV text — verified against
//     the 20 Dec 2026 SVS2 export, magic bytes are CSV headers, not gzip)
//
// Honest scope: conversion proves what the export FILES contain. It does
// not prove a vendor restore, an Atlassian Backup and Restore execution, or
// a clean/empty Atlassian tenant restore. Classes the export files do not
// carry (permission-scheme/workflow/status registries, automation rules,
// Marketplace app data, IdP/SSO, API credentials, user identity mapping)
// are reported as blindspots, never invented to make semantic validation
// pass. User account ids/names are redacted during conversion: identity
// mapping is exactly one of the unproven classes.
//
// Usage:
//   node connector/real-export-bundle.mjs --out ./bundle \
//     --jira-csv SRT2.csv --jira-csv SVS2.csv \
//     --confluence-html-zip SRT2.html.zip \
//     --confluence-space-zip SVS2.zip
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { assertSafeZipEntries } from './restore-drill.mjs';

export const MARKER_RE = /\b[A-Z]{4,}-\d{4}\b/g;
export const markersIn = text => [...new Set(String(text || '').match(MARKER_RE) || [])]
  .filter(m => !/^(SEED|RESTORE|VARIASI)-/.test(m)).sort();

// Minimal RFC-4180 CSV parser: quoted fields, embedded commas/newlines,
// doubled quotes, CRLF. Real Jira CSV exports quote descriptions/comments.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0];
  return rows.slice(1).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const zipEntries = zipPath => {
  // Real Confluence HTML exports carry directory entries ("/", "SRT2/");
  // drop directory entries, then apply the same zip-slip rejection as the
  // restore harness to every file entry that remains.
  const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' })
    .split('\n').filter(e => e && !e.endsWith('/'));
  assertSafeZipEntries(entries);
  return entries;
};
const zipRead = (zipPath, entry) =>
  execFileSync('unzip', ['-p', zipPath, entry], { maxBuffer: 64 * 1024 * 1024 });

// Jira comment cells are "date;accountId;text" — strip the account id.
const redactComment = cell => String(cell || '').replace(/^[^;]*;[^;]*;/, '');

export function convertJiraCsv(text) {
  const rows = parseCsv(text);
  const projects = new Map(); const issues = [];
  for (const r of rows) {
    const key = r['Issue key']; const projectKey = r['Project key'];
    if (!key || !projectKey) continue;
    if (!projects.has(projectKey))
      projects.set(projectKey, { key: projectKey, name: r['Project name'] || projectKey,
        projectType: r['Project type'] || null });
    const description = r.Description || '';
    const comment = redactComment(r.Comment);
    issues.push({
      key, projectKey, type: r['Issue Type'] || null, status: r.Status || null,
      priority: r.Priority || null,
      resolution: r.Resolution || null,
      labels: (r.Labels || '').split(/[ ,]+/).filter(Boolean),
      dueDate: r['Due date'] || null,
      parentKey: r['Parent key'] || null,
      sprint: r.Sprint || null,
      summary: r.Summary || '',
      description,
      ...(comment ? { comment } : {}),
      assigneePresent: Boolean(r.Assignee),
      markers: markersIn(`${description} ${comment}`),
    });
  }
  return { projects: [...projects.values()], issues,
    observedStatuses: [...new Set(issues.map(i => i.status).filter(Boolean))].sort() };
}

export function convertConfluenceHtmlZip(zipPath) {
  const entries = zipEntries(zipPath).filter(e => e.endsWith('.html') && !e.endsWith('/index.html') && e !== 'index.html');
  const pages = []; let spaceKey = null; let spaceName = null;
  for (const entry of entries) {
    const html = zipRead(zipPath, entry).toString('utf8');
    const title = (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
    const [spacePart, ...rest] = title.split(' : ');
    if (rest.length) { spaceName = spaceName || spacePart; }
    spaceKey = spaceKey || entry.split('/')[0];
    const idMatch = entry.match(/_(\d+)\.html$/) || entry.match(/\/(\d+)\.html$/);
    const pageTitle = rest.length ? rest.join(' : ') : title;
    pages.push({
      id: idMatch ? idMatch[1] : entry, spaceKey,
      title: pageTitle,
      template: /^Template - /.test(pageTitle),
      markers: markersIn(html.replace(/<[^>]+>/g, ' ')),
    });
  }
  return { space: spaceKey ? { key: spaceKey, name: spaceName || spaceKey } : null, pages };
}

export function convertConfluenceSpaceZip(zipPath) {
  const entries = zipEntries(zipPath);
  const table = name => entries.includes(name)
    ? parseCsv(zipRead(zipPath, name).toString('utf8')) : [];
  const spaces = table('spaces.csv.gz');
  const content = table('content.csv.gz');
  const bodies = new Map(table('bodycontent.csv.gz').map(b => [b.contentid, b.body || '']));
  const space = spaces[0]
    ? { key: spaces[0].spacekey, name: spaces[0].spacename } : null;
  const currentPages = content.filter(c => c.contenttype === 'PAGE' && c.content_status === 'current');
  const draftPages = content.filter(c => c.contenttype === 'PAGE' && c.content_status !== 'current');
  const pages = currentPages.map(c => ({
    id: c.contentid, spaceKey: space?.key, title: c.title,
    template: /^Template - /.test(c.title || ''),
    parentId: c.parentid || null,
    markers: markersIn(bodies.get(c.contentid) || ''),
  }));
  const attachments = [];
  for (const c of content.filter(x => x.contenttype === 'ATTACHMENT')) {
    const entry = entries.find(e => e.startsWith('attachments/') && e.includes(`/${c.contentid}/`));
    if (!entry) continue;
    const bytes = zipRead(zipPath, entry);
    attachments.push({
      id: c.contentid, spaceKey: space?.key, title: c.title,
      attachedToContentId: c.pageid || null,
      path: `attachments/${space?.key || 'space'}-${c.contentid}.bin`,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      _bytes: bytes,
    });
  }
  const counts = Object.fromEntries(table('space_export_counts.csv.gz')
    .map(r => [r.entityName, Number(r.exportCount)]));
  return { space, pages, attachments,
    inventory: {
      draftPages: draftPages.length,
      userMappingRows: table('user_mapping.csv.gz').length,
      spacePermissionRows: table('spacepermissions.csv.gz').length,
      contentPermissionRows: table('content_permissions.csv.gz').length,
      inlineTaskRows: table('AO_BAF3AA_AOINLINE_TASK.csv.gz').length,
      exportCounts: counts,
      tables: entries.filter(e => e.endsWith('.csv.gz')).length,
    } };
}

// Classes a green export/restore does NOT prove. Derived from what the
// converted bundle actually carries, so a future richer export shrinks the
// list instead of the list being hard-coded praise.
export function blindspotsFor(bundle) {
  const out = [];
  const has = name => Array.isArray(bundle[name]) && bundle[name].length > 0;
  if (!has('permissionSchemes'))
    out.push('permission-scheme registry absent from export files: project permission recovery UNVERIFIED');
  if (!has('workflows'))
    out.push('workflow registry absent from export files: workflow/status-transition recovery UNVERIFIED');
  if (!has('statuses'))
    out.push('status registry absent (only observed issue status values): status scheme recovery UNVERIFIED');
  if (!has('automationRules'))
    out.push('automation rules/webhooks absent from export files: automation recovery UNVERIFIED');
  if (!has('appDataRecords'))
    out.push('Marketplace app data/configuration absent (Atlassian backups exclude it): app recovery UNVERIFIED');
  if (!has('users'))
    out.push('user identity mapping not restored (account ids redacted in conversion): identity/SSO admin recovery UNVERIFIED');
  if (!has('groups'))
    out.push('groups/roles not restored as bundle records (permission rows exist only inside the Confluence space-export tables)');
  out.push('API credentials/webhook secrets are never in export files: credential recovery UNVERIFIED');
  out.push('Jira attachments, subtasks, issue links, worklogs and approvals: none present in the CSV exports, recovery UNVERIFIED');
  return out;
}

export function buildRealExportBundle({ jiraCsvPaths = [], confluenceHtmlZipPaths = [],
  confluenceSpaceZipPaths = [], outDir, exportedAt = new Date().toISOString() }) {
  const projects = new Map(); const spaces = new Map();
  const issues = []; const pages = []; const attachments = [];
  const sourceArtifacts = []; const inventories = [];
  const artifact = (path, kind) => sourceArtifacts.push({
    name: basename(path), kind, bytes: statSync(path).size,
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
  for (const p of jiraCsvPaths) {
    artifact(p, 'jira-csv-all-fields');
    const r = convertJiraCsv(readFileSync(p, 'utf8'));
    for (const pr of r.projects) projects.set(pr.key, pr);
    issues.push(...r.issues);
    inventories.push({ artifact: basename(p), observedStatuses: r.observedStatuses });
  }
  for (const p of confluenceHtmlZipPaths) {
    artifact(p, 'confluence-html-zip');
    const r = convertConfluenceHtmlZip(p);
    if (r.space) spaces.set(r.space.key, r.space);
    pages.push(...r.pages);
  }
  for (const p of confluenceSpaceZipPaths) {
    artifact(p, 'confluence-space-export-zip');
    const r = convertConfluenceSpaceZip(p);
    if (r.space) spaces.set(r.space.key, r.space);
    pages.push(...r.pages);
    attachments.push(...r.attachments);
    inventories.push({ artifact: basename(p), ...r.inventory });
  }
  const bundle = {
    projects: [...projects.values()], spaces: [...spaces.values()],
    issues, pages,
    attachments: attachments.map(({ _bytes, ...a }) => a),
  };
  const markers = [...new Set([...issues, ...pages].flatMap(x => x.markers || []))].sort();
  mkdirSync(join(outDir, 'attachments'), { recursive: true });
  const write = (name, value) => writeFileSync(join(outDir, name), JSON.stringify(value, null, 2));
  write('projects.json', bundle.projects);
  write('spaces.json', bundle.spaces);
  write('issues.json', bundle.issues);
  write('pages.json', bundle.pages);
  write('attachments.json', bundle.attachments);
  for (const a of attachments) writeFileSync(join(outDir, a.path), a._bytes);
  write('export.json', {
    source: 'real Atlassian export files (Jira CSV all-fields + Confluence HTML/space export) ' +
      'converted to backupblindspot-export/v1; NOT a vendor restore; restore target is an ' +
      'isolated empty directory, NOT an Atlassian tenant',
    exportedAt, format: 'backupblindspot-export/v1',
    sourceArtifacts, markers,
  });
  return { bundle, markers, sourceArtifacts, inventories,
    blindspots: blindspotsFor(bundle) };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const all = name => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
  const one = name => all(name)[0];
  if (!one('out')) throw new Error('--out <bundleDir> is required');
  const r = buildRealExportBundle({
    outDir: one('out'),
    jiraCsvPaths: all('jira-csv'),
    confluenceHtmlZipPaths: all('confluence-html-zip'),
    confluenceSpaceZipPaths: all('confluence-space-zip'),
  });
  console.log(JSON.stringify({ counts: {
    projects: r.bundle.projects.length, spaces: r.bundle.spaces.length,
    issues: r.bundle.issues.length, pages: r.bundle.pages.length,
    attachments: r.bundle.attachments.length },
    markers: r.markers, blindspots: r.blindspots }, null, 2));
}
