// Playwright config for the local e2e harness. The webServer is the harness
// server (real core behind the bridge mock); build first via npm run test:e2e.
//
// Port safety: never reuse an existing server and never default to a fixed
// well-known port. A fixed port (previously 4173, also used by another
// project's harness) plus reuseExistingServer meant a run could silently
// test a different application that happened to be listening there. So:
// reuseExistingServer is always false, and unless E2E_PORT is set explicitly
// we ask the OS for a free ephemeral port for this run only. If that port
// is taken by the time the harness starts, Playwright fails loudly instead
// of testing the wrong app.
import { createServer } from 'node:net';
import { defineConfig } from '@playwright/test';

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// Pin the chosen port into the environment on first load: Playwright
// re-loads this config in each worker process, and workers inherit the
// main process env — without pinning, every load would pick a different
// random port and baseURL would not match the webServer.
if (!process.env.E2E_PORT) process.env.E2E_PORT = String(await freePort());
const port = Number(process.env.E2E_PORT);
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'artifacts/html-report' }]] : 'list',
  outputDir: 'artifacts/test-results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node server.mjs',
    cwd: import.meta.dirname,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: { E2E_PORT: String(port) },
  },
});
