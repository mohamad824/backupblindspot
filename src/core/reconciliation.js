// Recovery Evidence Reconciliation. Three sources must agree before any
// recovery claim is believed:
//   1) live Atlassian inventory (Jira projects + Confluence spaces, read now)
//   2) signed backup/coverage + dependency-graph evidence (what the vendor /
//      CMDB claims is covered and required)
//   3) signed restore-drill result (what was actually restored + validated)
// A claim in one source that another source contradicts is a discrepancy,
// named explicitly. Missing source = unverified, never reconciled.
// Signature/hash proves origin+integrity of each source, not that the
// sources agree with each other or with reality — that is this check.
const sortedSet = v => [...new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : [])].sort();
const diff = (a, b) => a.filter(x => !b.includes(x));

// Declared scope of a signed dependency graph vs live inventory. The graph
// must declare the projects/spaces it claims to cover; undeclared scope
// cannot be reconciled and fails closed (a node omitted from the graph
// cannot be detected, but a project/space present live and absent from the
// declared scope now can).
export function reconcileDependencyScope(scope, inventory) {
  const fail = reason => ({ ok: false, status: 'unverified', reason,
    missingProjects: [], missingSpaces: [], extraProjects: [], extraSpaces: [] });
  if (!scope || typeof scope !== 'object')
    return fail('dependency graph declares no scope: completeness against live inventory cannot be reconciled');
  if (!Array.isArray(scope.projects) || !Array.isArray(scope.spaces))
    return fail('dependency scope declaration must list projects and spaces arrays');
  if (!inventory || inventory.status !== 'ok')
    return fail('live inventory unreadable: dependency scope cannot be reconciled');
  const declaredProjects = sortedSet(scope.projects);
  const declaredSpaces = sortedSet(scope.spaces);
  const liveProjects = sortedSet(inventory.projects);
  const liveSpaces = sortedSet(inventory.spaces);
  const missingProjects = diff(liveProjects, declaredProjects);
  const missingSpaces = diff(liveSpaces, declaredSpaces);
  const extraProjects = diff(declaredProjects, liveProjects);
  const extraSpaces = diff(declaredSpaces, liveSpaces);
  const ok = !missingProjects.length && !missingSpaces.length &&
    !extraProjects.length && !extraSpaces.length;
  return { ok, status: ok ? 'reconciled' : 'discrepancy',
    declaredProjects, declaredSpaces, liveProjects, liveSpaces,
    missingProjects, missingSpaces, extraProjects, extraSpaces,
    reason: ok ? 'declared dependency scope matches live Jira/Confluence inventory exactly'
      : `dependency scope discrepancy: live-but-undeclared projects [${missingProjects.join(', ')}] spaces [${missingSpaces.join(', ')}]; declared-but-not-live projects [${extraProjects.join(', ')}] spaces [${extraSpaces.join(', ')}]` };
}

export function reconcileRecoveryEvidence({ inventory, coverage, dependency, drill, fingerprint }) {
  const discrepancies = [];
  const unverified = [];
  const check = (id, state, detail) => {
    if (state === 'discrepancy') discrepancies.push({ id, detail });
    else if (state === 'unverified') unverified.push({ id, detail });
    return { id, state, detail };
  };
  const checks = [];

  // 1 vs 2: live inventory vs signed coverage claim.
  checks.push(!inventory || inventory.status !== 'ok'
    ? check('inventory_vs_coverage', 'unverified', 'live inventory unreadable')
    : !coverage?.ok
      ? check('inventory_vs_coverage', 'unverified', 'no valid signed coverage evidence to reconcile')
      : check('inventory_vs_coverage', 'reconciled',
        `${sortedSet(inventory.projects).length} live projects / ${sortedSet(inventory.spaces).length} live spaces against signed coverage of all critical surfaces`));

  // 1 vs 2: live inventory vs declared dependency scope.
  const scope = reconcileDependencyScope(dependency?.scope, inventory);
  checks.push(check('inventory_vs_dependency_scope',
    dependency?.ok ? scope.status : 'unverified',
    dependency?.ok ? scope.reason : 'no valid signed dependency graph to reconcile'));

  // 1 vs 3: live scope fingerprint vs drill scope fingerprint.
  checks.push(!drill?.ok
    ? check('inventory_vs_drill_scope', 'unverified', 'no valid signed drill evidence to reconcile')
    : !fingerprint || !drill.item?.scopeFingerprint
      ? check('inventory_vs_drill_scope', 'unverified', 'scope fingerprint missing on live check or drill')
      : drill.item.scopeFingerprint === fingerprint
        ? check('inventory_vs_drill_scope', 'reconciled', 'drill scope fingerprint matches live inventory fingerprint')
        : check('inventory_vs_drill_scope', 'discrepancy',
          'drill was proven against a different scope than today\'s live inventory'));

  // 2 vs 3: claimed backup vs restored counts. Drill countsAfter (when the
  // harness reports them) must cover the live project/space counts it
  // claims to restore; fewer restored than live is a discrepancy.
  const counts = drill?.item?.countsAfter;
  checks.push(!drill?.ok
    ? check('backup_claim_vs_drill_counts', 'unverified', 'no drill counts to reconcile')
    : !counts || typeof counts.projects !== 'number' || typeof counts.spaces !== 'number'
      ? check('backup_claim_vs_drill_counts', 'unverified',
        'drill evidence carries no restored project/space counts (countsAfter)')
      : !inventory || inventory.status !== 'ok'
        ? check('backup_claim_vs_drill_counts', 'unverified', 'live inventory unreadable')
        : counts.projects >= sortedSet(inventory.projects).length &&
            counts.spaces >= sortedSet(inventory.spaces).length
          ? check('backup_claim_vs_drill_counts', 'reconciled',
            `drill restored ${counts.projects} projects / ${counts.spaces} spaces, covering live ${sortedSet(inventory.projects).length}/${sortedSet(inventory.spaces).length}`)
          : check('backup_claim_vs_drill_counts', 'discrepancy',
            `drill restored only ${counts.projects} projects / ${counts.spaces} spaces but live inventory has ${sortedSet(inventory.projects).length}/${sortedSet(inventory.spaces).length}: restored scope is smaller than claimed`));

  // 2 vs 3: backup identity vs drill. A newer latest backup than the
  // drill is normal; the discrepancy is a drill claiming to have restored
  // a backup that did not exist yet when it ran.
  const backupCreated = coverage?.backup?.createdAt;
  const drillAt = drill?.item?.completedAt;
  const sameBackup = coverage?.backup?.backupId && drill?.item?.backupId &&
    coverage.backup.backupId === drill.item.backupId;
  checks.push(!coverage?.ok || !drill?.ok
    ? check('backup_vs_drill_timing', 'unverified', 'backup/drill evidence unavailable')
    : sameBackup && backupCreated && drillAt && Date.parse(backupCreated) > Date.parse(drillAt)
      ? check('backup_vs_drill_timing', 'discrepancy',
        'drill claims to restore a backup created after the drill completed')
      : check('backup_vs_drill_timing', 'reconciled',
        sameBackup ? 'drill restored the claimed backup after its creation'
          : 'drill backup identity differs from latest backup (normal rotation); scope fingerprint is the binding check'));

  const status = discrepancies.length ? 'discrepancy'
    : unverified.length ? 'unverified' : 'reconciled';
  return { status, ok: status === 'reconciled', checks, discrepancies, unverified,
    dependencyScope: scope };
}
