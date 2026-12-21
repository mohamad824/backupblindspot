#!/usr/bin/env node
import {createHash} from 'node:crypto'; import {readFileSync} from 'node:fs';
const p=process.argv[2]||'docs/EVIDENCE-BUNDLE-20261221.json';
const b=JSON.parse(readFileSync(p,'utf8')); const claimed=b.canonicalSha256; delete b.canonicalSha256;
const canon=JSON.stringify(Object.fromEntries(Object.entries(b).sort(([a],[c])=>a<c?-1:1)));
// canonical: recursively sort keys to match generator
const sort=v=>Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[c])=>a<c?-1:1).map(([k,x])=>[k,sort(x)])):v;
const hash=createHash('sha256').update(JSON.stringify(sort(b))).digest('hex');
console.log(JSON.stringify({ok:hash===claimed,canonicalSha256:hash,verdict:b.semanticVerification.verdict,scoreUpperBound:b.semanticVerification.scoreUpperBound},null,2));
if(hash!==claimed)process.exit(1);
