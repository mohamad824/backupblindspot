#!/usr/bin/env node
// Bundle the REAL src/frontend/index.jsx for the local Playwright harness,
// aliasing only @forge/react and @forge/bridge to the semantic-DOM mocks in
// e2e/mocks. Everything else (React, all UI copy and logic) is production code.
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
await mkdir(join(here, 'dist'), { recursive: true });
await build({
  entryPoints: [join(root, 'src/frontend/index.jsx')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  outfile: join(here, 'dist/bundle.js'),
  alias: {
    '@forge/react': join(here, 'mocks/forge-react.jsx'),
    '@forge/bridge': join(here, 'mocks/forge-bridge.js'),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});
await writeFile(join(here, 'dist/index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>BackupBlindspot — local e2e harness (not Atlassian)</title></head>
<body>
<p data-testid="harness-banner">LOCAL E2E HARNESS — real frontend + real core,
mocked Forge chrome. Not live Atlassian evidence.</p>
<div id="root"></div>
<script src="/bundle.js"></script>
</body></html>
`);
console.log('e2e harness built: e2e/dist/index.html + bundle.js');
