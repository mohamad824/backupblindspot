// Empty-target restore drill over REAL Atlassian export files.
//
// What this proves, exactly: the real export files an operator downloaded
// (Jira CSV all-fields + Confluence HTML/space exports) convert to a
// backupblindspot-export/v1 bundle, restore into an isolated target that
// was verified EMPTY before the restore (pre-state recorded in the signed
// receipt), and come back with matching counts, per-file hashes, semantic
// referential integrity for the classes the exports carry, and every seed
// marker present. Tamper self-tests prove the verification actually bites.
//
// What this does NOT prove: a pure clean/empty Atlassian tenant restore.
// The target is an isolated empty directory, not an Atlassian site; no
// Atlassian Backup and Restore or vendor restore executed here. Semantic
// validation fails closed on the registries the export files do not carry
// (permission schemes, workflows, statuses), so the verdict stays
// RECOVERY NOT PROVEN and productionEvidence stays false. That gap is the
// blindspot the product exists to name. The exact remaining operator steps
// for a real empty Atlassian tenant are in docs/EMPTY-TENANT-DRILL.md.
//
// Usage:
//   node connector/empty-tenant-drill.mjs --workdir ./drill-work \
//     --evidence-dir docs/empty-tenant-drill \
//     --operator "<name>" \
//     --jira-csv SRT2.csv --jira-csv SVS2.csv \
//     --confluence-html-zip SRT2.html.zip \
//     --confluence-space-zip SVS2.zip
// Without BB_PRIVATE_KEY an ephemeral Ed25519 key is generated, the public
// key is written beside the evidence, and the private key is discarded
// (never written to disk by this harness).
import { createHash, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildRealExportBundle } from './real-export-bundle.mjs';
import { runRestoreDrill, validateBundleOrigin, inventoryBundle } from './restore-drill.mjs';
import { buildSignedEvidence, completenessFor, generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { payloadDigest } from '../src/core/engine.js';
import { buildRecoveryCertificate, signRecoveryCertificate, diffSummary,
  manifestFromBundle } from '../src/core/semantic-recovery-diff.js';
import { readBundle } from './restore-drill.mjs';

export const RECEIPT_SCHEMA = 'backupblindspot.empty-tenant-drill-receipt/v1';
export const DRILL_SOURCE = 'real Atlassian export files restored into an isolated empty ' +
  'target (NOT an Atlassian tenant, NOT a vendor restore, NOT Atlassian Backup and Restore)';

// Canonical JSON per the published spec (docs/CONNECTORS.md): sorted keys,
// JSON undefined semantics. Re-implemented here for the receipt; the Python
// verifier (connector/verify-empty-tenant.py) implements it independently.
export function canonicalJson(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('canonical: non-finite number');
    return JSON.stringify(v);
  }
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(x => (x === undefined ? 'null' : canonicalJson(x))).join(',')}]`;
  if (typeof v === 'object')
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => `${canonicalJson(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  throw new Error(`canonical: unsupported type ${typeof v}`);
}

export function signReceipt(body, privateKeyPem, publicKeyB64Der) {
  const receiptHash = createHash('sha256').update(canonicalJson(body)).digest('hex');
  const unsigned = { ...body, receiptHash };
  const value = cryptoSign(null, Buffer.from(canonicalJson(unsigned)), privateKeyPem).toString('base64');
  return { ...unsigned, signature: { alg: 'ed25519', value,
    keyFingerprint: createHash('sha256').update(Buffer.from(publicKeyB64Der, 'base64')).digest('hex') } };
}

export function verifyReceipt(receipt, publicKeyB64Der) {
  const fail = reason => ({ ok: false, reason });
  if (!receipt || receipt.schema !== RECEIPT_SCHEMA) return fail('not an empty-tenant drill receipt');
  if (receipt.targetKind !== 'isolated-empty' || receipt.targetIsAtlassianTenant !== false)
    return fail('receipt does not declare an isolated non-tenant target');
  if (receipt.productionEvidence !== false)
    return fail('isolated-target receipt must carry productionEvidence=false');
  if (!receipt.preState?.empty || receipt.preState.entries !== 0)
    return fail('pre-state emptiness not recorded');
  const { signature, receiptHash, ...body } = receipt;
  if (createHash('sha256').update(canonicalJson(body)).digest('hex') !== receiptHash)
    return fail('receipt hash mismatch (tampered)');
  if (signature?.alg !== 'ed25519' || !signature.value) return fail('unsigned receipt');
  const fp = createHash('sha256').update(Buffer.from(publicKeyB64Der, 'base64')).digest('hex');
  if (signature.keyFingerprint !== fp) return fail('signature keyFingerprint mismatch');
  const key = createPublicKey({ key: Buffer.from(publicKeyB64Der, 'base64'), type: 'spki', format: 'der' });
  const unsigned = { ...body, receiptHash };
  if (!cryptoVerify(null, Buffer.from(canonicalJson(unsigned)), key, Buffer.from(signature.value, 'base64')))
    return fail('Ed25519 signature invalid');
  // Semantic Recovery Diff + certificate, when present, must stay honest:
  // incomplete diff never scores 100, isolated target never production.
  const rd = receipt.semanticRecoveryDiff;
  if (rd !== undefined) {
    if (!rd || rd.targetKind !== 'isolated-empty' || rd.score >= 100 && !rd.complete)
      return fail('semantic recovery diff summary dishonest for isolated target');
    if ((rd.unverifiedComponents || []).length && rd.complete)
      return fail('diff claims complete over unverified components');
  }
  const cert = receipt.recoveryCertificate;
  if (cert !== undefined && (!cert || cert.targetKind !== 'isolated-empty' ||
      cert.productionEvidence !== false ||
      !(cert.notProven || []).includes('pure clean/empty Atlassian tenant restore')))
    return fail('recovery certificate relabels isolated target');
  const found = receipt.markers?.found || [];
  const expected = receipt.markers?.expected || [];
  if (expected.some(m => !found.includes(m))) return fail('seed markers missing from restored target');
  if (receipt.countsBefore?.issues !== receipt.countsAfter?.issues ||
      receipt.countsBefore?.pages !== receipt.countsAfter?.pages)
    return fail('restored counts do not match source counts');
  return { ok: true, verdict: receipt.verdict, verifier: 'node-receipt' };
}

// Tamper self-tests run against COPIES of the restored target: each mutation
// must be detected by the same recount/rehash the drill itself uses.
export function tamperSelfTests({ targetDir, workDir, expectedMarkers }) {
  const results = [];
  const clone = name => {
    const dir = join(workDir, name);
    rmSync(dir, { recursive: true, force: true });
    cpSync(targetDir, dir, { recursive: true });
    return dir;
  };
  const baseline = inventoryBundle(targetDir);
  const baseHashes = new Map(baseline.samples.map(s => [s.path, s.sha256]));
  const detected = dir => {
    // A mutation that makes a restored file unreadable is detected by the
    // harness refusing it outright (fail closed), not by a silent pass.
    let inv;
    try { inv = inventoryBundle(dir); } catch { return true; }
    return inv.samples.some(s => baseHashes.get(s.path) !== s.sha256) ||
      inv.samples.length !== baseline.samples.length ||
      JSON.stringify(inv.counts) !== JSON.stringify(baseline.counts);
  };
  // 1. Flip one byte in a restored data file.
  {
    const dir = clone('tamper-byte-flip');
    const p = join(dir, 'issues.json');
    const buf = readFileSync(p); buf[10] ^= 0xff; writeFileSync(p, buf);
    results.push({ id: 'byte-flip-in-restored-issues', detected: detected(dir) });
  }
  // 2. Delete one restored issue record (counts + hash must diverge).
  {
    const dir = clone('tamper-delete-issue');
    const p = join(dir, 'issues.json');
    const issues = JSON.parse(readFileSync(p, 'utf8'));
    writeFileSync(p, JSON.stringify(issues.slice(1), null, 2));
    results.push({ id: 'deleted-issue-record', detected: detected(dir) });
  }
  // 3. Corrupt the restored attachment binary.
  {
    const dir = clone('tamper-attachment');
    const att = baseline.samples.find(s => s.path.startsWith('attachments/'));
    if (att) {
      const p = join(dir, att.path);
      const buf = readFileSync(p); buf[0] ^= 0xff; writeFileSync(p, buf);
      results.push({ id: 'corrupted-attachment-binary', detected: detected(dir) });
    }
  }
  // 4. Erase a seed marker from the restored bundle (marker check must bite).
  {
    const dir = clone('tamper-marker');
    const p = join(dir, 'issues.json');
    const text = readFileSync(p, 'utf8');
    const marker = expectedMarkers[0];
    writeFileSync(p, text.split(marker).join('ERASED-0000'));
    const after = readFileSync(p, 'utf8');
    results.push({ id: 'erased-seed-marker', detected: !after.includes(marker) && detected(dir) });
  }
  // 5. Relabel the isolated target as a proven clean-site restore: the
  // origin guard must refuse, however the label is worded.
  {
    let refused = false;
    try {
      validateBundleOrigin({ origin: 'real-export-isolated-target', operator: 'op',
        targetKind: 'isolated-empty', source: 'clean-site restore proven' });
    } catch { refused = true; }
    results.push({ id: 'relabel-isolated-as-clean-site', detected: refused });
  }
  return results;
}

export function runEmptyTenantDrill({ jiraCsvPaths = [], confluenceHtmlZipPaths = [],
  confluenceSpaceZipPaths = [], workDir, operator, organization = null,
  privateKey = null, publicKey = null, siteId = 'isolated-empty-target',
  recordId = 'BB-EMPTY-TENANT-DRILL', checkedAt = new Date().toISOString() }) {
  if (!operator) throw new Error('--operator attestation is required');
  mkdirSync(workDir, { recursive: true });
  const bundleDir = join(workDir, 'bundle');
  const targetDir = join(workDir, 'empty-target');
  const archiveDir = join(workDir, 'archive');
  const converted = buildRealExportBundle({ jiraCsvPaths, confluenceHtmlZipPaths,
    confluenceSpaceZipPaths, outDir: bundleDir, exportedAt: checkedAt });
  // Pre-state: the target must be verifiably empty BEFORE the restore, and
  // that emptiness is part of the signed receipt (not an after-the-fact claim).
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  const preState = { entries: readdirSync(targetDir).length, empty: true,
    targetKind: 'isolated-empty', checkedAt };
  if (preState.entries !== 0) throw new Error('restore target is not empty before drill');
  const drill = runRestoreDrill({ bundleDir, archiveDir, targetDir, targetKind: 'isolated-empty', origin: 'real-export-isolated-target' });
  // Marker verification against the RESTORED target files, not the source.
  const restoredText = ['issues.json', 'pages.json']
    .map(f => readFileSync(join(targetDir, f), 'utf8')).join('\n');
  const found = converted.markers.filter(m => restoredText.includes(m));
  const missing = converted.markers.filter(m => !found.includes(m));
  const tamperTests = tamperSelfTests({ targetDir, workDir, expectedMarkers: converted.markers });
  const origin = validateBundleOrigin({ origin: 'real-export-isolated-target',
    source: DRILL_SOURCE, operator, organization, exportMeta: drill.exportMeta,
    targetKind: 'isolated-empty' });
  const semantic = drill.validation.semantic;
  const item = {
    restoreId: `empty-tenant-drill-${Date.parse(checkedAt)}`,
    target: 'isolated empty directory (verified empty pre-restore; NOT an Atlassian tenant)',
    completedAt: drill.completedAt,
    measuredRtoHours: Number(drill.measuredRtoHours.toFixed(4)),
    measuredRpoHours: 0,
    scopeFingerprint: null,
    validation: drill.validation,
    countsBefore: drill.countsBefore, countsAfter: drill.countsAfter,
    bundleProvenance: { ...origin, bundleFiles: drill.countsBefore.files,
      manifestSha256: createHash('sha256').update(JSON.stringify(drill.countsBefore)).digest('hex') },
  };
  const keys = privateKey && publicKey ? { privateKey, publicKey } : generateConnectorKeyPair();
  const evidence = buildSignedEvidence({
    connectorId: 'empty-tenant-drill-harness', kind: 'drill', source: DRILL_SOURCE,
    checkedAt, siteId, recordId, items: [item],
    completeness: completenessFor([item],
      'real export conversion + empty-target restore + recount/rehash/marker/semantic validation',
      'real Atlassian export files (Jira CSV + Confluence exports)', checkedAt, operator),
    privateKey: keys.privateKey,
  });
  // Recovery Evidence Certificate over the before/after diff, hash-chained
  // to the drill evidence digest and signed with the same connector key.
  // Target stays isolated-empty: productionEvidence false, clean tenant
  // restore listed not proven — the certificate cannot upgrade the target.
  const stripNull = b => Object.fromEntries(Object.entries(b)
    .filter(([, v]) => v !== null && v !== undefined));
  const recoveryCertificate = signRecoveryCertificate(buildRecoveryCertificate({
    diff: drill.semanticRecoveryDiff,
    sourceManifest: manifestFromBundle(stripNull(readBundle(bundleDir)),
      { label: 'source export bundle manifest', origin: 'real-export-isolated-target' }),
    restoredManifest: manifestFromBundle(stripNull(readBundle(targetDir)),
      { label: 'restored isolated-empty target manifest',
        origin: 'real-export-isolated-target', targetKind: 'isolated-empty' }),
    prevCertificateHash: evidence.digest, issuedAt: checkedAt,
    issuer: operator }), keys.privateKey);
  const receiptBody = {
    schema: RECEIPT_SCHEMA,
    checkedAt,
    expiresAt: new Date(Date.parse(checkedAt) + 90 * 864e5).toISOString(),
    operator, organization,
    targetKind: 'isolated-empty',
    targetIsAtlassianTenant: false,
    productionEvidence: false,
    preState,
    sourceArtifacts: converted.sourceArtifacts,
    sourceInventories: converted.inventories,
    countsBefore: drill.countsBefore,
    countsAfter: drill.countsAfter,
    validation: {
      countsMatch: drill.validation.countsMatch,
      samplesMatch: drill.validation.samplesMatch,
      attachmentsMatch: drill.validation.attachmentsMatch,
      attachmentManifestChecked: drill.validation.attachmentManifestChecked,
      filesChecked: drill.validation.filesChecked,
    },
    semantic: {
      ok: semantic.ok,
      counts: semantic.counts,
      checks: semantic.checks.map(c => ({ id: c.id, checked: c.checked, pass: c.pass,
        checkedCount: c.checkedCount, violationCount: c.violationCount })),
    },
    markers: { expected: converted.markers, found, missing },
    blindspots: converted.blindspots,
    tamperTests,
    drillEvidenceDigest: evidence.digest,
    semanticRecoveryDiff: diffSummary(drill.semanticRecoveryDiff),
    recoveryCertificate,
    verdict: 'RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN',
    notProven: [
      'pure clean/empty Atlassian tenant restore',
      'Atlassian Backup and Restore execution',
      'Confluence vendor restore',
      'other-organization validation',
    ],
  };
  const receipt = signReceipt(receiptBody, keys.privateKey, keys.publicKey);
  return { converted, drill, evidence, receipt, recoveryCertificate, publicKey: keys.publicKey,
    targetDir, bundleDir, payloadDigest: payloadDigest(evidence.payload) };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const all = name => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
  const one = name => all(name)[0];
  const workDir = one('workdir') || './empty-tenant-drill-work';
  const evidenceDir = one('evidence-dir');
  const r = runEmptyTenantDrill({
    workDir,
    operator: one('operator'),
    organization: one('organization') || null,
    jiraCsvPaths: all('jira-csv'),
    confluenceHtmlZipPaths: all('confluence-html-zip'),
    confluenceSpaceZipPaths: all('confluence-space-zip'),
    privateKey: process.env.BB_PRIVATE_KEY || null,
    publicKey: one('public-key') || null,
  });
  if (evidenceDir) {
    mkdirSync(evidenceDir, { recursive: true });
    writeFileSync(join(evidenceDir, 'drill-evidence.json'), JSON.stringify(r.evidence, null, 2));
    writeFileSync(join(evidenceDir, 'receipt.json'), JSON.stringify(r.receipt, null, 2));
    writeFileSync(join(evidenceDir, 'connector-public-key.txt'), `${r.publicKey}\n`);
  }
  console.log(JSON.stringify({
    verdict: r.receipt.verdict,
    countsBefore: r.receipt.countsBefore, countsAfter: r.receipt.countsAfter,
    markers: r.receipt.markers, semanticOk: r.receipt.semantic.ok,
    semanticChecks: r.receipt.semantic.checks,
    tamperTests: r.receipt.tamperTests,
    blindspots: r.receipt.blindspots,
    productionEvidence: r.receipt.productionEvidence,
    receiptVerify: verifyReceipt(r.receipt, r.publicKey),
    evidenceDir: evidenceDir || null,
  }, null, 2));
  if (existsSync(join(workDir, 'empty-target')) && r.receipt.markers.missing.length)
    process.exit(1);
}
