#!/usr/bin/env node
// Realistic-tenant replica drill: calibrated-shape source -> verified-empty
// target -> semantic verification (issues/comments/attachments/relations/
// pages + configuration/permission/workflow/user/dependency) -> operator
// remediation re-diff. Labelled replica, NOT live evidence.
// Usage: node connector/realistic-tenant-drill.mjs [--write docs/realistic-tenant/evidence-bundle.json]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { realisticTenantReport } from '../src/core/realistic-tenant.js';

export function realisticDrillReport() { return realisticTenantReport(); }

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const report = realisticDrillReport();
  const wi = process.argv.indexOf('--write');
  if (wi >= 0 && process.argv[wi + 1]) {
    mkdirSync(dirname(process.argv[wi + 1]), { recursive: true });
    writeFileSync(process.argv[wi + 1], JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.raw.score >= 80 || report.remediated.score < 80 ||
      report.raw.unverifiedComponents.length) process.exit(1);
}
