// Serialized receipt append. Forge KVS has no compare-and-set: per-record
// promise queue + best-effort cross-instance KVS lock + head verify/rebuild.
// Without CAS this narrows the race window; it does not erase it.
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

async function acquire(kv, id) {
  const key = `receipt-lock:${id}`;
  const owner = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  for (let i = 0; i < 20; i += 1) {
    const cur = await kv.get(key);
    if (!cur || cur.expiresAt < Date.now() || cur.owner === owner) {
      await kv.set(key, { owner, expiresAt: Date.now() + 10000 });
      if ((await kv.get(key))?.owner === owner) return { key, owner };
    }
    await new Promise(r => setTimeout(r, 50));
  }
  return null;
}
async function appendInner(kv, id, build, withLock) {
  return withLock(id, async () => {
    const lock = await acquire(kv, id);
    try {
      for (let a = 0; a < 5; a += 1) {
        const head = await kv.get(`head:${id}`);
        const prevHash = typeof head === 'string' ? head : head?.hash || null;
        const { receipt, bundle } = await build(prevHash);
        await kv.set(`receipt:${receipt.hash}`, receipt);
        if (bundle) await kv.set(`replay:${receipt.hash}`, bundle);
        await kv.set(`head:${id}`, receipt.hash);
        const verify = await kv.get(`head:${id}`);
        if ((typeof verify === 'string' ? verify : verify?.hash) === receipt.hash) return receipt;
      }
      throw new Error(`Receipt append for ${id} could not serialize after 5 attempts.`);
    } finally {
      if (lock && (await kv.get(lock.key))?.owner === lock.owner)
        await kv.set(lock.key, { owner: null, expiresAt: 0 });
    }
  });
}
