// Target-80 validation scenarios (21 Dec 2026).
//
// HONEST LABEL: every scenario here is a labelled synthetic /
// remediation-applied dataset used to prove the scoring path can cross 80
// when the missing evidence is actually supplied and a re-diff shows it.
// None of this is live tenant evidence and none of it raises the recorded
// live score: recorded-real v2 stays 66.4/100 RECOVERY NOT PROVEN until
// permission + user evidence is obtained live and re-diffed IDENTICAL.
// The remediated scenario constructs that re-diff at item level (permission
// grants recreated, user identities mapped) instead of merely projecting
// arithmetic, and lands at 85.4/100 on the same v2 aggregate base.
import { semanticRecoveryDiff, DIFF_COMPONENTS }
  from './semantic-recovery-diff.js';
import { recordedRealV2Manifests } from './recovery-diff-fixture.js';

export const TARGET80_LABEL =
  'target-80 validation (labelled synthetic/remediation-applied datasets; ' +
  'not live evidence, recorded-real v2 remains 66.4/100 NOT PROVEN)';

const items = (prefix, n, fields = {}) => Array.from({ length: n },
  (_, i) => ({ id: `${prefix}-${i + 1}`,
    fields: { name: `${prefix} ${i + 1}`, ...fields } }));
const manifest = (label, components) => ({
  label, origin: 'target80-synthetic', targetKind: 'isolated-empty',
  components: Object.fromEntries(Object.entries(components).map(
    ([name, list]) => [name, { present: true, items: list }])) });
const full = (label, counts, mutate) => {
  const source = {}; const restored = {};
  for (const name of DIFF_COMPONENTS) {
    source[name] = items(name, counts[name] ?? 1);
    restored[name] = structuredClone(source[name]);
  }
  if (mutate) mutate(source, restored);
  return { source: manifest(`${label} source`, source),
    restored: manifest(`${label} restored`, restored) };
};

// Item-level remediation of the recorded-real v2 base: the 260 missing +
// 3 changed permission grants are recreated identical and the user
// registry is captured with item identity (40 source users mapped 1:1).
// Data/configuration/dependency blindspots from v2 remain untouched, so
// the verdict is still RECOVERY NOT PROVEN — only the score crosses 80.
export function remediatedV2Manifests() {
  const { source, restored } = recordedRealV2Manifests();
  const permission = items('permission', 585, { grant: 'identical' });
  const user = items('user', 40, { identity: 'mapped' });
  for (const side of [source, restored]) {
    side.components.permission = { present: true,
      items: structuredClone(permission) };
    side.components.user = { present: true, items: structuredClone(user) };
    side.label = `${side.label} + remediation-applied permission/user`;
    side.origin = 'target80-remediation-applied';
  }
  return { source, restored };
}

export function target80Scenarios() {
  const scenarios = [];
  const add = (name, pair, expect) => scenarios.push({ name, ...pair, expect });

  add('remediated-v2-permission-user', remediatedV2Manifests(),
    { minScore: 80, maxScore: 90, complete: false });
  add('tiny-identical', full('tiny',
    { data: 1, configuration: 1, permission: 1, workflow: 1, user: 1,
      dependency: 1 }), { minScore: 100, maxScore: 100, complete: true });
  add('verified-empty', full('empty',
    { data: 0, configuration: 0, permission: 0, workflow: 0, user: 0,
      dependency: 0 }), { minScore: 100, maxScore: 100, complete: true });
  add('small-team-clean', full('small',
    { data: 25, configuration: 12, permission: 40, workflow: 3, user: 8,
      dependency: 4 }), { minScore: 100, maxScore: 100, complete: true });
  add('medium-remaps-and-migrated', full('medium',
    { data: 200, configuration: 60, permission: 300, workflow: 6,
      user: 35, dependency: 9 }, (s, r) => {
      for (let i = 0; i < 10; i++) {
        r.data[i] = { ...r.data[i], id: `data-remapped-${i + 1}`,
          restoredFrom: s.data[i].id };
        r.configuration[i].fields.name += ' (migrated)';
      }
      r.data.splice(190, 5); r.permission.splice(290, 10);
    }), { minScore: 80, maxScore: 99.9, complete: false });
  add('large-scale', full('large',
    { data: 5000, configuration: 800, permission: 4000, workflow: 40,
      user: 500, dependency: 60 }, (s, r) => {
      r.data.splice(4900, 50); r.permission.splice(3900, 80);
      for (let i = 0; i < 25; i++) r.user[i].fields.name += ' renamed';
    }), { minScore: 80, maxScore: 99.9, complete: false });
  add('unicode-attachments-comments-relations', full('unicode',
    { data: 30, configuration: 10, permission: 30, workflow: 2, user: 6,
      dependency: 3 }, (s, r) => {
      s.data.forEach((item, i) => { item.fields = {
        title: `Tugas éè 🚀 ${i + 1}`, attachmentSha256: `a${i}`,
        comments: i % 3, relations: [`REL-${i}`] }; });
      r.data = structuredClone(s.data);
      r.data[0].fields.attachmentSha256 = 'tampered';
      r.data[1].fields.comments = 99;
      r.data[2].fields.relations = [];
    }), { minScore: 80, maxScore: 99.9, complete: false });
  add('permission-collapse', full('perm-collapse',
    { data: 50, configuration: 20, permission: 200, workflow: 4, user: 10,
      dependency: 5 }, (s, r) => { r.permission = r.permission.slice(0, 40); r.user = []; }),
    { minScore: 0, maxScore: 79.9, complete: false });
  add('missing-registries-unverified', (() => {
    const pair = full('missing-reg',
      { data: 20, configuration: 10, permission: 50, workflow: 3, user: 5,
        dependency: 4 });
    delete pair.restored.components.permission;
    delete pair.restored.components.workflow;
    delete pair.restored.components.user;
    delete pair.restored.components.dependency;
    return pair;
  })(), { minScore: 0, maxScore: 79.9, complete: false,
    unverified: ['permission', 'workflow', 'user', 'dependency'] });
  add('extra-records-invented', full('extra',
    { data: 20, configuration: 10, permission: 50, workflow: 3, user: 5,
      dependency: 4 }, (s, r) => {
      r.data.push(...items('data-invented', 20));
      r.user.push(...items('user-invented', 5));
    }), { minScore: 0, maxScore: 99.9, complete: false });
  add('duplicate-ids-unverified', full('dup',
    { data: 10, configuration: 5, permission: 20, workflow: 2, user: 4,
      dependency: 2 }, (s, r) => { r.user.push(structuredClone(r.user[0])); }),
    { minScore: 0, maxScore: 99.9, complete: false, unverified: ['user'] });
  add('dependency-apps-missing', full('dep-missing',
    { data: 40, configuration: 15, permission: 80, workflow: 3, user: 9,
      dependency: 6 }, (s, r) => { r.dependency = r.dependency.slice(0, 3); }),
    { minScore: 80, maxScore: 99.9, complete: false });
  return scenarios;
}

export function runTarget80Scenarios() {
  return target80Scenarios().map(({ name, source, restored, expect }) => {
    const diff = semanticRecoveryDiff(source, restored);
    return { name, score: diff.score, complete: diff.complete,
      verdict: diff.verdict, unverifiedComponents: diff.unverifiedComponents,
      expect,
      ok: diff.score >= expect.minScore && diff.score <= expect.maxScore &&
        diff.complete === expect.complete &&
        (!expect.unverified ||
          JSON.stringify(diff.unverifiedComponents) ===
            JSON.stringify(expect.unverified)) };
  });
}

// Deterministic PRNG (mulberry32) so the mutation sweep is reproducible.
export function seededRandom(seed = 20261221) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Random varied-data sweep: random component sizes and random
// changed/missing/extra/absent mutations. Returns every diff so callers
// can assert invariants (bounds, cap, determinism, monotonic repair).
export function mutationSweep(cases = 200, seed = 20261221) {
  const rand = seededRandom(seed);
  const out = [];
  for (let n = 0; n < cases; n++) {
    const counts = Object.fromEntries(DIFF_COMPONENTS.map(name =>
      [name, Math.floor(rand() * 60)]));
    const pair = full(`sweep-${n}`, counts, (s, r) => {
      for (const name of DIFF_COMPONENTS) {
        const list = r[name];
        for (let i = list.length - 1; i >= 0; i--) {
          const roll = rand();
          if (roll < 0.08) list.splice(i, 1);
          else if (roll < 0.16) list[i].fields.name += ' changed';
        }
        if (rand() < 0.25) list.push(...items(`${name}-extra`,
          Math.floor(rand() * 5)));
      }
    });
    if (rand() < 0.2) {
      const name = DIFF_COMPONENTS[Math.floor(rand() * 6)];
      delete pair.restored.components[name];
    }
    out.push({ ...pair, diff: semanticRecoveryDiff(pair.source, pair.restored) });
  }
  return out;
}
