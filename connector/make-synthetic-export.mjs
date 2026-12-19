// Generate a clearly-labelled synthetic Atlassian-style export bundle for
// restore-drill rehearsal: projects/spaces/issues/pages with referential
// integrity, users/groups, automation rules, Marketplace app-data records,
// permission/workflow/status registries, binary attachments with a sha256
// manifest, and export.json provenance. This is NOT real tenant data and a
// drill on it proves the pipeline, never a vendor/Atlassian restore.
// Usage: node connector/make-synthetic-export.mjs --out ./synthetic-export
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function makeSyntheticExport(outDir) {
  mkdirSync(join(outDir, 'attachments'), { recursive: true });
  const write = (name, value) => writeFileSync(join(outDir, name), JSON.stringify(value, null, 2));
  const projects = ['KAN', 'OPS', 'SEC', 'PAY', 'HR', 'ENG', 'DATA', 'SUP'].map(key =>
    ({ key, name: `${key} project`, permissionScheme: 'default', workflow: 'default' }));
  const spaces = ['FIN', 'ENG', 'OPS', 'SEC', 'HR'].map(key => ({ key, name: `${key} space` }));
  const statuses = [{ name: 'To Do' }, { name: 'In Progress' }, { name: 'Done' }];
  const issues = []; const attachments = [];
  for (let i = 1; i <= 120; i += 1) {
    const projectKey = projects[i % projects.length].key;
    issues.push({ key: `${projectKey}-${i}`, projectKey, status: statuses[i % 3].name,
      summary: `Synthetic issue ${i}`, assignee: `user-${(i % 12) + 1}` });
  }
  for (let i = 1; i <= 10; i += 1) {
    const bytes = randomBytes(2048 + i * 137);
    const path = `attachments/att-${i}.bin`;
    writeFileSync(join(outDir, path), bytes);
    attachments.push({ id: `att-${i}`, issueKey: issues[i].key, path,
      bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  write('projects.json', projects); write('spaces.json', spaces);
  write('issues.json', issues);
  write('pages.json', Array.from({ length: 40 }, (_, i) =>
    ({ id: String(i + 1), spaceKey: spaces[i % spaces.length].key, title: `Synthetic page ${i + 1}` })));
  write('attachments.json', attachments);
  write('users.json', Array.from({ length: 12 }, (_, i) =>
    ({ id: `user-${i + 1}`, displayName: `Synthetic User ${i + 1}`, active: true })));
  write('groups.json', ['jira-users', 'jira-admins', 'confluence-users'].map(name => ({ name })));
  write('automation-rules.json', Array.from({ length: 6 }, (_, i) =>
    ({ id: `rule-${i + 1}`, name: `Synthetic automation ${i + 1}`, enabled: true })));
  write('app-data.json', Array.from({ length: 15 }, (_, i) =>
    ({ appKey: `synthetic-marketplace-app-${(i % 3) + 1}`, recordId: `apprec-${i + 1}`,
      note: 'Marketplace app data: outside Atlassian Backup and Restore coverage' })));
  write('permission-schemes.json', [{ key: 'default' }]);
  write('workflows.json', [{ key: 'default' }]);
  write('statuses.json', statuses);
  write('export.json', { source: 'synthetic export generator (labelled, not a real tenant)',
    exportedAt: new Date().toISOString(), format: 'backupblindspot-export/v1' });
  return outDir;
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const i = process.argv.indexOf('--out');
  console.log(makeSyntheticExport(i >= 0 ? process.argv[i + 1] : './synthetic-export'));
}
