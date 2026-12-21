#!/usr/bin/env python3
"""Independent verifier for the synthetic 100-tenant drill report.
Recomputes aggregates from per-tenant records; any tampered summary
count, score, or verdict distribution fails."""
import json, pathlib, sys

path = pathlib.Path(__file__).parent.parent / 'docs/hundred-tenant-drill/report.json'
r = json.loads(path.read_text())
tenants = r['tenants']
assert r['tenantsTested'] == 100 and len(tenants) == 100, 'tenant count'
assert r['productionEvidence'] is False, 'must stay synthetic-labelled'
assert 'synthetic' in r['label'], 'label'
full = sum(1 for t in tenants if t['integrity']['verdictTier'] == 'IDENTICAL')
partial = sum(1 for t in tenants if t['integrity']['verdictTier'] == 'PARTIALLY_PROVEN')
notp = sum(1 for t in tenants if t['integrity']['verdictTier'] == 'NOT_PROVEN')
assert full == r['fullRecoverySuccess'], (full, r['fullRecoverySuccess'])
assert 100 - full == r['recoveryFailure']
assert r['verdictDistribution'] == {'IDENTICAL': full,
    'PARTIALLY_PROVEN': partial, 'NOT_PROVEN': notp}
scores = sorted(t['integrity']['score'] for t in tenants)
assert abs(sum(scores) / 100 - r['scoreDistribution']['mean']) < 0.05
assert scores[50] == r['scoreDistribution']['median']
for t in tenants:
    assert t['sourceManifestHash'] and t['restoredManifestHash']
    assert t['restoreLog'] and t['countsBefore'] and t['countsAfter']
    if t['integrity']['verdictTier'] == 'IDENTICAL':
        assert t['integrity']['score'] == 100 and not t['failedAfterRemediation']
    else:
        assert t['failedAfterRemediation'], f"tenant {t['tenant']} failure unnamed"
print(json.dumps({'ok': True, 'fullRecoverySuccess': full,
    'mean': r['scoreDistribution']['mean'],
    'median': r['scoreDistribution']['median'],
    'checksum': r['checksum'][:16]}))
