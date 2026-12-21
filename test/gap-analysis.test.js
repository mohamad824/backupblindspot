import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapAnalysis, projectedCredit } from '../src/gap-analysis.js';

// Verified live 87.2 diff shape (21 Dec 2026, app 6.3.0).
const diff872 = {
  score: 87.2, verdictTier: 'PARTIALLY_PROVEN',
  components: [
    { component: 'data', credit: 0.75, sourceCount: 64, restoredCount: 60,
      counts: { identical: 37, changed: 22, missing: 5, extra: 1 },
      changed: Array.from({ length: 22 }, (_, i) => ({ id: `page:${i}` })),
      missing: ['issue:A-1', 'issue:A-2', 'issue:A-3', 'page:9', 'attachment:7'],
      extra: ['issue:KAN-8'] },
    { component: 'configuration', credit: 1, sourceCount: 101, restoredCount: 101,
      counts: { identical: 101, changed: 0, missing: 0, extra: 0 },
      changed: [], missing: [], extra: [] },
    { component: 'permission', credit: 0.99, sourceCount: 715, restoredCount: 715,
      counts: { identical: 710, changed: 3, missing: 2, extra: 2 },
      changed: [{ id: 'permission-scheme:Default' },
        { id: 'permission-scheme:Team' }, { id: 'permission-scheme:Ops' }],
      missing: ['space-permission:FIN:read:space:user:abc'],
      extra: ['space-permission:FIN:read:space:user:def'] },
    { component: 'workflow', credit: 1, sourceCount: 22, restoredCount: 22,
      counts: { identical: 22, changed: 0, missing: 0, extra: 0 },
      changed: [], missing: [], extra: [] },
    { component: 'user', credit: 0.4904, sourceCount: 41, restoredCount: 52,
      counts: { identical: 24, changed: 3, missing: 14, extra: 25 },
      changed: [{ id: 'user:h1' }], missing: ['user:h2'], extra: ['user:h3'] },
    { component: 'dependency', credit: 1, sourceCount: 7, restoredCount: 7,
      counts: { identical: 7, changed: 0, missing: 0, extra: 0 },
      changed: [], missing: [], extra: [] },
  ],
};

test('residuals classify exact ids by kind, capped lists flagged', () => {
  const g = gapAnalysis(diff872);
  assert.equal(g.residuals.data.missing.issue.length, 3);
  assert.equal(g.residuals.data.changed.page.length, 22);
  assert.equal(g.residuals.permission.changed['permission-scheme'].length, 3);
  assert.equal(g.residuals.user.listsCapped, true); // counts exact, lists capped
  assert.equal(g.residuals.data.listsCapped, false);
});

test('projection ladder arithmetic from 87.2, ceiling below 100', () => {
  const { ladder } = gapAnalysis(diff872);
  const rung = name => ladder.rungs.find(r => r.rung === name);
  assert.equal(rung('permission-identical').projectedTotal, 87.4);
  assert.equal(rung('user-identical').projectedTotal, 92.3);
  // remove-extra only: credit (24+1.5)/41=0.6220 -> +1.3
  assert.equal(rung('user-remove-extra-only').projectedTotal, 88.5);
  // aligned, changed remain: (38+1.5)/41=0.9634 -> +4.7
  assert.equal(rung('user-aligned-changed-remain').projectedTotal, 91.9);
  // data recreated+extra removed: (37+13.5)/64=0.7891 -> +1.2
  assert.equal(rung('data-missing-recreated-extra-removed').projectedTotal, 88.4);
  // ceiling: 87.2 +0.2 perm +5.1 user +1.2 data = 93.7, never 100
  assert.equal(ladder.honestCeiling, 93.7);
  assert.match(ladder.ceilingNote, /PARTIALLY PROVEN/);
});

test('projectedCredit mirrors diff formula incl identical cap', () => {
  assert.equal(projectedCredit({ identical: 41, changed: 0,
    sourceCount: 41, restoredCount: 41 }), 1);
  assert.equal(projectedCredit({ identical: 710, changed: 3,
    sourceCount: 715, restoredCount: 715 }), 0.99);
});
