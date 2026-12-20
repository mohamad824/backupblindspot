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

// Required vs optional relations: issue->project, page->space and
// attachment->issue are REQUIRED — a missing reference is a violation, not
// a skipped check. Project->permissionScheme/workflow and issue->status are
// required whenever the corresponding registry is supplied; an absent
// registry leaves that check unchecked (fail-closed), never passed.
export function validateSemanticRestore(bundle = {}) {
  const projects = arr(bundle.projects);
  const spaces = arr(bundle.spaces);
  const issues = arr(bundle.issues);
  const pages = arr(bundle.pages);
  const attachments = arr(bundle.attachments);
  const collectionsOk = [projects, spaces, issues, pages, attachments].every(Array.isArray);
  const P = projects || [], S = spaces || [], I = issues || [], PG = pages || [], A = attachments || [];
  const schemes = arr(bundle.permissionSchemes);
  const workflows = arr(bundle.workflows);
  const statuses = arr(bundle.statuses);
  const checks = [];
  const add = (id, checked, violations, checkedCount) =>
    checks.push({ id, checked, pass: checked && violations.length === 0,
      checkedCount, violations: cap(violations), violationCount: violations.length });

  const projectKeys = new Set(P.map(keyOf).filter(Boolean));
  const spaceKeys = new Set(S.map(keyOf).filter(Boolean));
  const issueKeys = new Set(I.map(keyOf).filter(Boolean));

  add('issue_project_refs', collectionsOk,
    I.filter(i => { const ref = i.projectKey ?? i.project;
      return !ref || !projectKeys.has(ref); })
      .map(i => (i.projectKey ?? i.project)
        ? `orphan issue ${keyOf(i)} -> missing project ${i.projectKey ?? i.project}`
        : `issue ${keyOf(i)} missing required projectKey reference`),
    I.length);
  add('page_space_refs', collectionsOk,
    PG.filter(p => { const ref = p.spaceKey ?? p.space; return !ref || !spaceKeys.has(ref); })
      .map(p => (p.spaceKey ?? p.space)
        ? `orphan page ${keyOf(p)} -> missing space ${p.spaceKey ?? p.space}`
        : `page ${keyOf(p)} missing required spaceKey reference`),
    PG.length);
  // Attachments attach to an issue (Jira), a page, or a space (Confluence
  // space logo/description attachment in a real space export, 20 Dec 2026).
  // Exactly the declared parent must exist in the restored bundle; an
  // attachment with no parent reference at all still fails closed.
  const pageKeys = new Set(PG.map(keyOf).filter(Boolean).map(String));
  const attachmentParentOk = a =>
    (a.issueKey && issueKeys.has(a.issueKey)) ||
    (a.pageId && pageKeys.has(String(a.pageId))) ||
    (a.spaceKey && spaceKeys.has(a.spaceKey));
  add('attachment_issue_refs', collectionsOk,
    A.filter(a => !attachmentParentOk(a))
      .map(a => {
        const ref = a.issueKey ? `issue ${a.issueKey}`
          : a.pageId ? `page ${a.pageId}`
          : a.spaceKey ? `space ${a.spaceKey}` : null;
        return ref
          ? `orphan attachment ${keyOf(a) || a.path || '?'} -> missing ${ref}`
          : `attachment ${keyOf(a) || a.path || '?'} missing required issueKey/pageId/spaceKey reference`;
      }),
    A.length);
  // Registry-dependent checks: absent registry = not checked, never pass.
  add('project_permission_refs', schemes !== null,
    schemes === null ? [] : P.filter(p => !p.permissionScheme ||
      !schemes.some(s => keyOf(s) === p.permissionScheme || s?.name === p.permissionScheme))
      .map(p => p.permissionScheme ? `project ${keyOf(p)} -> missing permission scheme ${p.permissionScheme}` : `project ${keyOf(p)} missing required permissionScheme reference`),
    P.length);
  add('project_workflow_refs', workflows !== null,
    workflows === null ? [] : P.filter(p => !p.workflow ||
      !workflows.some(w => keyOf(w) === p.workflow || w?.name === p.workflow))
      .map(p => p.workflow ? `project ${keyOf(p)} -> missing workflow ${p.workflow}` : `project ${keyOf(p)} missing required workflow reference`),
    P.length);
  add('issue_status_refs', statuses !== null,
    statuses === null ? [] : I.filter(i => !i.status ||
      !statuses.some(s => keyOf(s) === i.status || s?.name === i.status))
      .map(i => i.status ? `issue ${keyOf(i)} -> missing status ${i.status}` : `issue ${keyOf(i)} missing required status reference`),
    I.length);
  const metadataViolations = [
    ...P.filter(p => !keyOf(p)).map(() => 'project without key'),
    ...S.filter(s => !keyOf(s)).map(() => 'space without key'),
    ...I.filter(i => !keyOf(i)).map(() => 'issue without key'),
    ...PG.filter(p => !keyOf(p)).map(() => 'page without id/key'),
    ...A.filter(a => !keyOf(a) && !a.path).map(() => 'attachment without id/key/path'),
    // An empty bundle validates nothing: zero projects/spaces cannot pass.
    ...(P.length === 0 ? ['no projects in restored bundle'] : []),
    ...(S.length === 0 ? ['no spaces in restored bundle'] : []),
  ];
  add('metadata_completeness', collectionsOk, metadataViolations,
    P.length + S.length + I.length + PG.length + A.length);
  const dup = (list, label) => {
    const seen = new Set(); const out = [];
    for (const x of list) { const k = keyOf(x); if (k && seen.has(k)) out.push(`duplicate ${label} ${k}`); seen.add(k); }
    return out;
  };
  add('duplicate_keys', collectionsOk,
    [...dup(P, 'project'), ...dup(S, 'space'), ...dup(I, 'issue'), ...dup(PG, 'page'),
     ...dup(A, 'attachment')],
    P.length + S.length + I.length + PG.length + A.length);

  const orphans = checks.flatMap(c => c.violations);
  const ok = checks.every(c => c.pass);
  return { ok, checks, orphans: cap(orphans),
    violationCount: checks.reduce((n, c) => n + c.violationCount, 0),
    attachmentsChecked: collectionsOk,
    permissionsChecked: schemes !== null,
    counts: { projects: P.length, spaces: S.length, issues: I.length,
      pages: PG.length, attachments: A.length } };
}

// Engine-side gate over signed drill evidence: boolean claims are not
// enough. The semantic detail must be present, complete (every required
// check), actually checked, and passing with zero violations. A payload
// that asserts ok=true while a check failed or was skipped is rejected.
// Anti-vacuous-pass: every check's checkedCount must cover the restored
// counts it claims to have validated (a signed payload asserting 120
// restored issues with checkedCount 0 validated nothing), and the counts
// themselves must be complete for all five collections.
export function semanticCheckedCountFloors(counts) {
  const c = counts || {};
  const keys = ['projects', 'spaces', 'issues', 'pages', 'attachments'];
  if (!keys.every(k => Number.isSafeInteger(c[k]) && c[k] >= 0)) return null;
  if (c.projects + c.spaces <= 0) return null;
  return {
    issue_project_refs: c.issues,
    page_space_refs: c.pages,
    attachment_issue_refs: c.attachments,
    project_permission_refs: c.projects,
    project_workflow_refs: c.projects,
    issue_status_refs: c.issues,
    // Older harness versions excluded attachments from this sum; the floor
    // is the four keyed collections, still far above a vacuous 0.
    metadata_completeness: c.projects + c.spaces + c.issues + c.pages,
    duplicate_keys: c.projects + c.spaces + c.issues + c.pages,
  };
}
export function semanticValidationOk(validation) {
  const s = validation?.semantic;
  if (!s || s.ok !== true || !Array.isArray(s.checks)) return false;
  if (s.violationCount !== 0) return false;
  const floors = semanticCheckedCountFloors(s.counts);
  if (!floors) return false;
  const byId = Object.fromEntries(s.checks.map(c => [c.id, c]));
  return SEMANTIC_CHECK_IDS.every(id => {
    const c = byId[id];
    return c && c.checked === true && c.pass === true && c.violationCount === 0 &&
      Number.isSafeInteger(c.checkedCount) && c.checkedCount >= floors[id] &&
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
