// Fork-proof receipt append across instances.
//
// Forge KVS has no compare-and-set on a mutable head pointer, but
// set(..., { keyPolicy: 'FAIL_IF_EXISTS' }) is an atomic create. Each
// receipt claims the single child slot of its predecessor
// (`child:<record>:<prevHash|GENESIS>`): exactly one writer can extend a
// given head, so two instances cannot fork the chain. A loser reads the
// winner, rebuilds on top of it, and retries. The head key is only a cache;
// the child-claim chain from the anchor is the authority.
//
// The claim itself carries the full receipt body, and losers never store
// their receipt, so normal contention creates neither forks nor orphans.
// A crash after claiming still leaves a complete chain (body in claim);
// the receipt:<hash> key is a lookup copy written after the claim.
const GENESIS = 'GENESIS';
const childKey = (id, prevHash) => `child:${id}:${prevHash || GENESIS}`;
const anchorKey = id => `chain-anchor:${id}`;

export function createReceiptAppender() {
  const queues = new Map();
  const withLock = (id, fn) => {
    const prev = queues.get(id) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    queues.set(id, run.catch(() => {}));
    return run;
  };
  return { withLock, append: (kv, id, build) => appendInner(kv, id, build, withLock) };
}
const def = createReceiptAppender();
export const appendReceiptSerialized = (kv, id, build) => def.append(kv, id, build);

async function setIfAbsent(kv, key, value) {
  try {
    await kv.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' });
    return { created: true, value };
  } catch (e) {
    const existing = await kv.get(key).catch(() => null);
    if (existing == null) throw e;
    return { created: false, value: existing };
  }
}

const headHash = h => (typeof h === 'string' ? h : h?.hash || null);

// Resolve the current chain tip by walking child claims from the anchor
// (legacy head migrated once) or genesis. Returns { tip, legacyHead }.
export async function chainTip(kv, id, max = 10000) {
  let anchor = await kv.get(anchorKey(id)).catch(() => null);
  let cursor = anchor || null;
  if (!cursor) {
    const genesisChild = await kv.get(childKey(id, null)).catch(() => null);
    if (!genesisChild) {
      const legacy = headHash(await kv.get(`head:${id}`).catch(() => null));
      return { tip: legacy, legacyHead: legacy, anchor: null };
    }
  }
  const seen = new Set();
  for (let i = 0; i < max; i += 1) {
    const claim = await kv.get(childKey(id, cursor)).catch(() => null);
    if (!claim) return { tip: cursor, legacyHead: null, anchor };
    if (seen.has(claim.hash)) throw new Error(`Receipt chain cycle at ${claim.hash}`);
    seen.add(claim.hash);
    cursor = claim.hash;
  }
  throw new Error(`Receipt chain for ${id} exceeds ${max} receipts`);
}

// Load the authoritative chain: legacy segment (via prevHash from the
// migrated anchor) followed by child-claim segment.
export async function loadReceiptChain(kv, id, max = 10000) {
  const anchor = await kv.get(anchorKey(id)).catch(() => null);
  const chain = [];
  if (anchor) {
    const legacy = [];
    let h = anchor;
    const seen = new Set();
    while (h && legacy.length < max && !seen.has(h)) {
      seen.add(h);
      const r = await kv.get(`receipt:${h}`).catch(() => null);
      if (!r) throw new Error(`Legacy receipt ${h} body missing (broken chain)`);
      legacy.unshift(r);
      h = r.prevHash;
    }
    chain.push(...legacy);
  }
  let cursor = anchor || null;
  const seen = new Set(chain.map(r => r.hash));
  for (let i = 0; i < max; i += 1) {
    const claim = await kv.get(childKey(id, cursor)).catch(() => null);
    if (!claim) break;
    if (seen.has(claim.hash)) throw new Error(`Receipt chain cycle at ${claim.hash}`);
    const receipt = await kv.get(`receipt:${claim.hash}`).catch(() => null) || claim.receipt || null;
    if (!receipt) throw new Error(`Claimed receipt ${claim.hash} body missing (broken chain)`);
    if ((receipt.prevHash || null) !== cursor)
      throw new Error(`Claimed receipt ${claim.hash} prevHash mismatch (fork/corruption)`);
    chain.push(receipt);
    seen.add(claim.hash);
    cursor = claim.hash;
  }
  if (!chain.length) {
    // Pre-migration legacy chain only.
    let h = headHash(await kv.get(`head:${id}`).catch(() => null));
    const legacy = [];
    while (h && legacy.length < max) {
      const r = await kv.get(`receipt:${h}`).catch(() => null);
      if (!r) throw new Error(`Legacy receipt ${h} body missing (broken chain)`);
      legacy.unshift(r);
      h = r.prevHash;
    }
    return legacy;
  }
  return chain;
}

// Pure audit over a receipt set + child claims: detects forks (two receipts
// claiming the same predecessor), orphans (stored but never claimed into
// the chain), and missing bodies.
export function auditReceipts(receipts, claims = []) {
  const byPrev = new Map();
  for (const r of receipts) {
    const prev = r.prevHash || GENESIS;
    byPrev.set(prev, [...(byPrev.get(prev) || []), r.hash]);
  }
  const forks = [...byPrev.entries()].filter(([, v]) => v.length > 1)
    .map(([prev, hashes]) => ({ prev, hashes }));
  const claimed = new Set(claims.map(c => c.hash));
  const known = new Set(receipts.map(r => r.hash));
  const orphans = receipts.filter(r => claims.length && !claimed.has(r.hash) &&
    r.prevHash && claimed.has(r.prevHash)).map(r => r.hash);
  const missingBodies = claims.filter(c => !known.has(c.hash)).map(c => c.hash);
  return { ok: !forks.length && !orphans.length && !missingBodies.length,
    forks, orphans, missingBodies };
}

async function appendInner(kv, id, build, withLock) {
  return withLock(id, async () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let { tip, legacyHead } = await chainTip(kv, id);
      if (legacyHead) {
        const legacyBody = await kv.get(`receipt:${legacyHead}`).catch(() => null);
        if (legacyBody) {
          // One-time migration anchor so the legacy segment stays reachable.
          await setIfAbsent(kv, anchorKey(id), legacyHead);
        } else {
          // Orphan legacy head pointer with no persisted body: it cannot be
          // chained on or verified, so recover from genesis instead of
          // returning an empty/broken chain forever.
          tip = null; legacyHead = null;
        }
      }
      const { receipt, bundle } = await build(tip);
      if ((receipt.prevHash || null) !== tip)
        throw new Error('build() must chain on the supplied prevHash');
      const claim = await setIfAbsent(kv, childKey(id, tip),
        { hash: receipt.hash, prevHash: tip, recordId: id, receipt, bundle: bundle || null,
          claimedAt: new Date().toISOString() });
      if (claim.created || claim.value.hash === receipt.hash) {
        await setIfAbsent(kv, `receipt:${receipt.hash}`, receipt).catch(() => {});
        if (bundle) await setIfAbsent(kv, `replay:${receipt.hash}`, bundle).catch(() => {});
        // Head cache only; never the authority. Best-effort, may lag.
        await kv.set(`head:${id}`, receipt.hash).catch(() => {});
        // Persistence proof: read the claim (and body) back before claiming
        // success. KVS can be eventually consistent, so retry briefly; a
        // silently dropped write must fail loudly, never report a receipt
        // that verifyChain later shows as an empty chain.
        let persisted = null;
        for (let i = 0; i < 10 && !persisted; i += 1) {
          const readClaim = await kv.get(childKey(id, tip)).catch(() => null);
          const readBody = readClaim?.hash === receipt.hash
            ? (await kv.get(`receipt:${receipt.hash}`).catch(() => null) || readClaim.receipt)
            : null;
          if (readClaim?.hash === receipt.hash && readBody?.hash === receipt.hash)
            persisted = readBody;
          else if (i < 9) await new Promise(r => setTimeout(r, 100));
        }
        if (!persisted)
          throw new Error(`Receipt persistence read-back failed for ${id}/${receipt.hash}`);
        return receipt;
      }
      // Lost the child slot to a concurrent instance: loop, rebuild on winner.
    }
    throw new Error(`Receipt append for ${id} could not serialize after 50 attempts.`);
  });
}
