import test from 'node:test';
import assert from 'node:assert/strict';
import { runHundredTenantDrill } from '../connector/hundred-tenant-drill.mjs';

test('synthetic 100-tenant drill: deterministic, labelled, >85 both', () => {
  const a = runHundredTenantDrill(); const b = runHundredTenantDrill();
  assert.equal(a.checksum, b.checksum);
  assert.equal(a.tenantsTested, 100);
  assert.equal(a.productionEvidence, false);
  assert.match(a.label, /synthetic/);
  assert.ok(a.fullRecoverySuccess > 85, `success ${a.fullRecoverySuccess}`);
  assert.ok(a.scoreDistribution.mean > 85);
  assert.ok(a.scoreDistribution.median > 85);
  assert.ok(a.rawRestore.fullRecoverySuccess < a.fullRecoverySuccess);
  for (const t of a.tenants) {
    assert.ok(t.sourceManifestHash && t.restoreLog.length >= 3);
    if (t.integrity.verdictTier !== 'IDENTICAL')
      assert.ok(t.failedAfterRemediation.length > 0);
  }
});
