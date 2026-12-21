// Cross-tenant manifest transfer for Forge UI Kit (native render).
// UI Kit has no file download/upload and browser clipboard can be blocked,
// while a compact manifest (~50k chars) is truncated by DOM observation.
// The equivalent file path: split the compact manifest JSON into numbered
// 3,000-char chunks shown one at a time for export, and append chunks one
// at a time on import. Reassembly is exact and validated before any diff.
export const MANIFEST_CHUNK_SIZE = 3000;

export function chunkManifestText(text, size = MANIFEST_CHUNK_SIZE) {
  if (typeof text !== 'string' || !text)
    throw new Error('manifest text required for chunk export');
  if (!Number.isInteger(size) || size < 100 || size > 10000)
    throw new Error('chunk size must be 100..10000');
  const chunks = [];
  for (let i = 0; i < text.length; i += size)
    chunks.push(text.slice(i, i + size));
  return { chunks, total: chunks.length, bytes: text.length, size };
}

export function appendManifestChunk(accumulated, chunk) {
  if (typeof accumulated !== 'string')
    throw new Error('accumulated manifest text must be a string');
  if (typeof chunk !== 'string' || !chunk)
    throw new Error('manifest chunk required');
  // A pasted chunk may carry surrounding whitespace/newlines from the UI;
  // interior JSON whitespace is insignificant, but trimming chunk edges
  // would corrupt a split inside a string, so only strip a trailing
  // newline the textarea may add when the chunk itself has none.
  const clean = chunk.replace(/\r?\n$/, '');
  const next = accumulated + clean;
  if (next.length > 1_000_000)
    throw new Error('manifest import exceeds 1MB cap');
  return next;
}

export function parseImportedManifest(text) {
  if (typeof text !== 'string' || !text)
    throw new Error('no manifest imported yet');
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error(`imported manifest is not complete JSON yet (${text.length} chars received)`); }
  if (!parsed || parsed.v !== 2 || !parsed.components)
    throw new Error('imported manifest must be compact manifest v2');
  return parsed;
}

// Operator dependency inventory validation (per-installation, KVS-stored).
// Operator-declared, never API-verified; shape-checked fail-closed so a
// malformed inventory cannot silently become a complete registry.
export function validateOperatorInventory(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('operator inventory must be an object');
  if (input.complete !== true)
    throw new Error('operator inventory must declare complete:true');
  if (typeof input.method !== 'string' || !input.method.trim())
    throw new Error('operator inventory method required');
  if (!Array.isArray(input.items) || !input.items.length)
    throw new Error('operator inventory items required');
  if (input.items.length > 200)
    throw new Error('operator inventory exceeds 200 items');
  const ids = new Set();
  for (const item of input.items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim())
      throw new Error('every inventory item needs a string id');
    if (ids.has(item.id))
      throw new Error(`duplicate inventory item id ${item.id}`);
    ids.add(item.id);
    if (!item.fields || typeof item.fields !== 'object'
      || typeof item.fields.kind !== 'string' || !item.fields.kind)
      throw new Error(`inventory item ${item.id} needs fields.kind`);
  }
  return {
    complete: true,
    method: input.method.slice(0, 500),
    items: input.items.map(i => ({ id: i.id, fields: { ...i.fields } })),
  };
}

// Verified 21 Dec 2026 state for BOTH installations after remediation:
// source freshmandate.atlassian.net and target
// freshmandate-restore-20261221.atlassian.net each have BackupBlindspot,
// FreshMandate, LastDayProof and Rewind installed (target Rewind free
// trial installed 21 Dec 2026, ends 20 Jan 2027, no payment), automation
// none-declared, IdP Atlassian Cloud native. Six operator items plus the
// API-observed application-role item read dependency 7 on capture.
export const OPERATOR_INVENTORY_20261221 = {
  complete: true,
  method: 'Operator inventory 21 Dec 2026: admin connected apps + known '
    + 'installs; automation none declared, IdP Atlassian Cloud native. '
    + 'Operator-declared, not API-verified.',
  items: [
    { id: 'app:backupblindspot', fields: { kind: 'marketplace-app', name: 'BackupBlindspot', status: 'installed' } },
    { id: 'app:freshmandate', fields: { kind: 'marketplace-app', name: 'FreshMandate', status: 'installed' } },
    { id: 'app:lastdayproof', fields: { kind: 'marketplace-app', name: 'LastDayProof', status: 'installed' } },
    { id: 'app:rewind-backups-jira', fields: { kind: 'marketplace-app', name: 'Rewind Backups for Jira', status: 'trial' } },
    { id: 'automation:none-declared', fields: { kind: 'automation', status: 'none-declared' } },
    { id: 'idp:atlassian-cloud', fields: { kind: 'idp', name: 'Atlassian Cloud native', status: 'active' } },
  ],
};
