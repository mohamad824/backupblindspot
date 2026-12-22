#!/usr/bin/env node
// Local e2e harness server (Playwright webServer). Serves the bundled REAL
// frontend (e2e/dist, built by e2e/build.mjs from src/frontend/index.jsx)
// and answers bridge invoke() calls by running the REAL core from src/core,
// mirroring the production resolver logic in src/index.js for the surfaces
// that do not need a live Atlassian tenant:
//   demo                 -> demoRecord + evaluate + buildModules +
//                           classifyProvenance + hash-chained receipt
//   verifyChain          -> verifyChain over the in-memory receipt chain
//   semanticRecoveryDiff -> recordedRealDiff + signed certificate +
//                           remediationPlan (same as production resolver)
//   attestation          -> buildAttestationRecord over a demo check
//   usageMetrics         -> summarizeUsage over harness-recorded days
// Live-only resolvers (liveCheck, signedDemo, registerRecord, monitor,
// sendAlertTest, semanticCapture, semanticCaptureDiff) fail closed with the
// production refused() shape (UNVERIFIED/UNVERIFIED) and an explicit
// harness-only explanation — the harness must never fake a live verdict.
// This is NOT live Atlassian evidence; see e2e/README.md.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, buildReceipt, verifyChain } from '../src/core/engine.js';
import { demoRecord, demoCandidateScan, DEMO_ID, DEMO_INVENTORY, DEMO_GRAPH, DEMO_SCENARIOS }
  from '../src/core/demo.js';
import { buildModules } from '../src/core/modules.js';
import { classifyProvenance } from '../src/core/provenance.js';
import { buildAttestationRecord } from '../src/core/attestation.js';
import { emptyUsageDay, recordUsage, summarizeUsage } from '../src/core/usage-metrics.js';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { buildRecoveryCertificate, signRecoveryCertificate }
  from '../src/core/semantic-recovery-diff.js';
import { recordedRealDiff, RECORDED_REAL_LABEL } from '../src/core/recovery-diff-fixture.js';
import { remediationPlan } from '../src/core/recovery-remediation.js';
import { formatGraphContext } from '../src/teamwork-graph.js';

const here = dirname(fileURLToPath(import.meta.url));
// No fixed default port: Playwright passes a per-run free port via
// E2E_PORT (see playwright.config.mjs); standalone runs get an ephemeral
// port from the OS. A shared fixed port risks serving/testing the wrong
// project's harness.
const port = Number(process.env.E2E_PORT || 0);
const nowIso = () => new Date().toISOString();

// In-memory stand-ins for Forge KVS (receipt chain + usage days). Process
// lifetime only; each harness start is a fresh install.
const chains = new Map();
const usageDays = new Map();

function runDemoCheck(scenario) {
  const record = demoRecord(scenario);
  const ctx = { checkedAt: nowIso(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH,
    candidateScan: demoCandidateScan(scenario), tenantId: 'demo-site',
    source: 'demo-scenario', scenario, receiptId: randomUUID() };
  const result = evaluate(record, ctx);
  const chain = chains.get(record.id) || [];
  const receipt = buildReceipt(record, ctx, result, chain.at(-1)?.hash || null);
  chains.set(record.id, [...chain, receipt]);
  const provenance = classifyProvenance({ record, ctx, result });
  const date = ctx.checkedAt.slice(0, 10);
  usageDays.set(date, recordUsage(usageDays.get(date) || emptyUsageDay(date),
    { at: ctx.checkedAt, provenanceKind: provenance.kind,
      coverage: result.coverage, recovery: result.recovery }));
  return { ...result, provenance, modules: buildModules(record, ctx, result),
    receiptHash: receipt.hash, receiptWritten: true,
    graphContext: formatGraphContext(DEMO_GRAPH), tenantId: result.tenantId,
    inventory: DEMO_INVENTORY,
    disclaimer: 'Backup success is not recovery proof. Metadata alone never yields RECOVERABLE.' };
}

// Same refused shape as production src/index.js refused(): fail closed.
const refused = error => ({ coverage: 'UNVERIFIED', recovery: 'UNVERIFIED',
  overall: 'UNVERIFIED / UNVERIFIED', proofLevel: 0, passed: 0, total: 0,
  failedRules: ['authorization'], rules: [], receiptHash: null,
  receiptWritten: false, explanation: error, error });

const LIVE_ONLY = new Set(['liveCheck', 'signedDemo', 'registerRecord', 'monitor',
  'sendAlertTest', 'semanticCapture', 'semanticCaptureDiff']);

function invoke(key, payload = {}) {
  if (key === 'demo') {
    const scenario = DEMO_SCENARIOS.includes(payload?.scenario)
      ? payload.scenario : 'covered-not-proven';
    return runDemoCheck(scenario);
  }
  if (key === 'verifyChain') {
    const recordId = payload?.recordId || DEMO_ID;
    let chain = chains.get(recordId) || [];
    let seededDemoReceipt = false;
    if (recordId === DEMO_ID && !chain.length) {
      runDemoCheck('covered-not-proven');
      chain = chains.get(recordId);
      seededDemoReceipt = true;
    }
    return { recordId, ...verifyChain(chain), receipts: chain.length, seededDemoReceipt };
  }
  if (key === 'semanticRecoveryDiff') {
    const { source, restored, diff } = recordedRealDiff();
    const { publicKey, privateKey } = generateConnectorKeyPair();
    const certificate = signRecoveryCertificate(buildRecoveryCertificate({
      diff, sourceManifest: source, restoredManifest: restored, issuedAt: nowIso(),
      issuer: 'ephemeral examiner key (labelled recorded-real fixture; private key discarded)',
    }), privateKey);
    return { label: RECORDED_REAL_LABEL, diff, certificate, publicKey,
      remediation: remediationPlan(diff),
      note: 'Recorded-real fixture diff: green restore, score below 100 because '
        + 'permission/workflow/configuration/user/dependency registries were '
        + 'not carried or not proven (UNVERIFIED) and data changed '
        + '(priority migrated, page id remapped). Pure clean/empty Atlassian '
        + 'tenant restore remains NOT PROVEN. Verify the certificate '
        + 'independently with connector/verify-recovery-certificate.mjs/.py.' };
  }
  if (key === 'attestation') {
    const r = runDemoCheck('covered-not-proven');
    const attestation = buildAttestationRecord({
      record: { id: DEMO_ID, siteId: r.tenantId }, result: r,
      receiptHash: r.receiptHash,
      verifier: { identity: 'e2e harness examiner', role: 'examiner' },
      issuedAt: nowIso() });
    return { attestation,
      note: 'Unsigned examination record. Sign outside Forge with connector/sign-attestation.mjs; verify independently with connector/verify-evidence.mjs. Not a guarantee of recovery.' };
  }
  if (key === 'usageMetrics')
    return { usage: summarizeUsage([...usageDays.values()]), days: [...usageDays.values()] };
  if (LIVE_ONLY.has(key))
    return refused(`Resolver ${key} needs a live Atlassian tenant and is not `
      + 'available in the local e2e harness; refusing fail-closed '
      + '(UNVERIFIED) instead of faking a live verdict.');
  return refused(`Unknown resolver ${key} in e2e harness.`);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript' };
const server = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/invoke') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const { key, payload } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(invoke(key, payload)));
    }
    const file = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!/^[\w.-]+$/.test(file)) { res.writeHead(404); return res.end(); }
    const body = await readFile(join(here, 'dist', file));
    res.writeHead(200, { 'content-type': MIME[file.slice(file.lastIndexOf('.'))] || 'text/plain' });
    res.end(body);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: String(e?.message || e) }));
  }
});
server.listen(port, '127.0.0.1', () =>
  console.log(`e2e harness on http://127.0.0.1:${server.address().port}`));
