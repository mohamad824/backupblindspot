// Semantic Restore Validator. A restore that finishes technically can still
// return broken data: orphan issues, pages in deleted spaces, attachments
// pointing at missing issues, projects referencing permission schemes or
// workflows that no longer exist. This validator checks referential
// integrity and metadata completeness over the restored bundle and reports
// per-check detail. It only claims what it actually checked: if a registry
// (permission schemes / workflows / statuses) is absent, that check reports
// checked=false and the overall result cannot pass on its behalf.
export const SEMANTIC_CHECK_IDS = [
  'issue_project_refs', 'page_space_refs', 'attachment_issue_refs',
  'project_permission_refs', 'project_workflow_refs', 'issue_status_refs',
  'metadata_completeness', 'duplicate_keys',
];
const arr = v => Array.isArray(v) ? v : null;
const keyOf = x => x?.key ?? x?.id ?? null;
const cap = list => list.slice(0, 20);

export function validateSemanticRestore(bundle = {}) {
  const projects = arr(bundle.projects) || [];
  const spaces = arr(bundle.spaces) || [];
  const issues = arr(bundle.issues) || [];
  const pages = arr(bundle.pages) || [];
  const attachments = arr(bundle.attachments) || [];
  const schemes = arr(bundle.permissionSchemes);
  const workflows = arr(bundle.workflows);
  const statuses = arr(bundle.statuses);
  const checks = [];
  const add = (id, checked, violations, checkedCount) =>
    checks.push({ id, checked, pass: checked && violations.length === 0,
      checkedCount, violations: cap(violations), violationCount: violations.length });

  const projectKeys = new Set(projects.map(keyOf).filter(Boolean));
  const spaceKeys = new Set(spaces.map(keyOf).filter(Boolean));
  const issueKeys = new Set(issues.map(keyOf).filter(Boolean));

  add('issue_project_refs', true,
    issues.filter(i => {
      const ref = i.projectKey ?? i.project ?? String(keyOf(i) || '').replace(/-\d+$/, '');
      return !ref || !projectKeys.has(ref);
    }).map(i => `orphan issue ${keyOf(i)} -> missing project`),
    issues.length);
  add('page_space_refs', true,
    pages.filter(p => { const ref = p.spaceKey ?? p.space; return ref && !spaceKeys.has(ref); })
      .map(p => `orphan page ${keyOf(p)} -> missing space ${p.spaceKey ?? p.space}`),
    pages.length);
  add('attachment_issue_refs', true,
    attachments.filter(a => a.issueKey && !issueKeys.has(a.issueKey))
      .map(a => `orphan attachment ${keyOf(a) || a.path || '?'} -> missing issue ${a.issueKey}`),
    attachments.length);
  // Registry-dependent checks: absent registry = not checked, never pass.
  add('project_permission_refs', schemes !== null,
    schemes === null ? [] : projects.filter(p => p.permissionScheme &&
      !schemes.some(s => keyOf(s) === p.permissionScheme || s?.name === p.permissionScheme))
      .map(p => `project ${keyOf(p)} -> missing permission scheme ${p.permissionScheme}`),
    projects.length);
  add('project_workflow_refs', workflows !== null,
    workflows === null ? [] : projects.filter(p => p.workflow &&
      !workflows.some(w => keyOf(w) === p.workflow || w?.name === p.workflow))
      .map(p => `project ${keyOf(p)} -> missing workflow ${p.workflow}`),
    projects.length);
  add('issue_status_refs', statuses !== null,
    statuses === null ? [] : issues.filter(i => i.status &&
      !statuses.some(s => keyOf(s) === i.status || s?.name === i.status))
      .map(i => `issue ${keyOf(i)} -> missing status ${i.status}`),
    issues.length);
  const metadataViolations = [
    ...projects.filter(p => !keyOf(p)).map(() => 'project without key'),
    ...spaces.filter(s => !keyOf(s)).map(() => 'space without key'),
    ...issues.filter(i => !keyOf(i)).map(() => 'issue without key'),
    ...pages.filter(p => !keyOf(p)).map(() => 'page without id/key'),
  ];
  add('metadata_completeness', true, metadataViolations,
    projects.length + spaces.length + issues.length + pages.length);
  const dup = (list, label) => {
    const seen = new Set(); const out = [];
    for (const x of list) { const k = keyOf(x); if (k && seen.has(k)) out.push(`duplicate ${label} ${k}`); seen.add(k); }
    return out;
  };
  add('duplicate_keys', true,
    [...dup(projects, 'project'), ...dup(spaces, 'space'), ...dup(issues, 'issue'), ...dup(pages, 'page')],
    projects.length + spaces.length + issues.length + pages.length);

  const orphans = checks.flatMap(c => c.violations);
  const ok = checks.every(c => c.pass);
  return { ok, checks, orphans: cap(orphans),
    violationCount: checks.reduce((n, c) => n + c.violationCount, 0),
    attachmentsChecked: true,
    permissionsChecked: schemes !== null,
    counts: { projects: projects.length, spaces: spaces.length, issues: issues.length,
      pages: pages.length, attachments: attachments.length } };
}

// Engine-side gate over signed drill evidence: boolean claims are not
// enough. The semantic detail must be present, complete (every required
// check), actually checked, and passing with zero violations. A payload
// that asserts ok=true while a check failed or was skipped is rejected.
export function semanticValidationOk(validation) {
  const s = validation?.semantic;
  if (!s || s.ok !== true || !Array.isArray(s.checks)) return false;
  if (s.violationCount !== 0) return false;
  const byId = Object.fromEntries(s.checks.map(c => [c.id, c]));
  return SEMANTIC_CHECK_IDS.every(id => {
    const c = byId[id];
    return c && c.checked === true && c.pass === true && c.violationCount === 0 &&
      Array.isArray(c.violations) && c.violations.length === 0;
  }) && s.checks.length === SEMANTIC_CHECK_IDS.length;
}

// Labelled demo/sample semantic pass, built by actually running the
// validator over a small consistent bundle (never hand-asserted booleans).
export function semanticDemoValidation() {
  return validateSemanticRestore({
    projects: [{ key: 'KAN', permissionScheme: 'default', workflow: 'default' },
      { key: 'OPS', permissionScheme: 'default', workflow: 'default' }],
    spaces: [{ key: 'FIN' }, { key: 'ENG' }],
    issues: [{ key: 'KAN-1', projectKey: 'KAN', status: 'To Do' },
      { key: 'OPS-1', projectKey: 'OPS', status: 'Done' }],
    pages: [{ id: '1', spaceKey: 'FIN', title: 'SOP' }],
    attachments: [{ id: 'a1', issueKey: 'KAN-1' }],
    permissionSchemes: [{ key: 'default' }], workflows: [{ key: 'default' }],
    statuses: [{ name: 'To Do' }, { name: 'Done' }],
  });
}
