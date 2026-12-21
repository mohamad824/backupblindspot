// Playwright e2e over the local harness (e2e/README.md): the REAL frontend
// (src/frontend/index.jsx) driven like a user, verdicts computed by the REAL
// core (src/core) behind the bridge mock. This proves the user-facing flow
// works end to end locally; it is not live Atlassian evidence.
import { test, expect } from '@playwright/test';
import { join } from 'node:path';
const shot = name => join(import.meta.dirname, 'artifacts', name);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('harness-banner')).toContainText('LOCAL E2E HARNESS');
});

test('loads with heading, explainer and judge-demo entry point', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1, name: 'BackupBlindspot' })).toBeVisible();
  await expect(page.getByText('Your backup succeeded. What did it leave behind?')).toBeVisible();
  await expect(page.getByText('Backup success ≠ Recovery proven')).toBeVisible();
  await expect(page.getByRole('button', { name: /Start here: restore OK, dependency missing/ }))
    .toBeVisible();
  await page.screenshot({ path: shot('01-load.png'), fullPage: true });
});

test('judge demo: restore OK but dependency missing renders COVERED / BLOCKED', async ({ page }) => {
  await page.getByRole('button', { name: /Start here: restore OK, dependency missing/ }).click();
  // Provenance banner first: demo evidence is never dressed as production.
  await expect(page.getByText(/SIGNED DEMO — demo connector trust, not production proof/))
    .toBeVisible();
  await expect(page.getByText('Coverage: COVERED · Recovery: BLOCKED')).toBeVisible();
  await expect(page.getByText(/proof level 4\/5/)).toBeVisible();
  await expect(page.getByText(/Recovery is NOT PROVEN at proof 4\/5/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Executive recovery dashboard' })).toBeVisible();
  await expect(page.getByText(/Receipt [0-9a-f]{64}/)).toBeVisible();
  await page.screenshot({ path: shot('02-judge-demo-blocked.png'), fullPage: true });
});

test('fresh validated drill renders RECOVERABLE but stays labelled demo', async ({ page }) => {
  await page.getByRole('button', { name: 'Fresh validated drill' }).click();
  await expect(page.getByText('Coverage: COVERED · Recovery: RECOVERABLE')).toBeVisible();
  await expect(page.getByText(/— proof level 5\/5\./)).toBeVisible();
  await expect(page.getByText(/SIGNED DEMO/)).toBeVisible();
  await expect(page.getByText(/NOT vendor or production proof/)).toBeVisible();
});

test('forged evidence fails closed in the UI: UNVERIFIED / UNVERIFIED', async ({ page }) => {
  await page.getByRole('button', { name: 'Forged evidence' }).click();
  await expect(page.getByText('Coverage: UNVERIFIED · Recovery: UNVERIFIED')).toBeVisible();
  await expect(page.getByText(/Recovery is NOT PROVEN/)).toBeVisible();
});

test('receipt chain verifies after a demo check', async ({ page }) => {
  await page.getByRole('button', { name: /Start here: restore OK, dependency missing/ }).click();
  await expect(page.getByText('Coverage: COVERED · Recovery: BLOCKED')).toBeVisible();
  await page.getByRole('button', { name: 'Verify receipt chain' }).click();
  await expect(page.getByText(/Receipt chain VERIFIED \(integrity only — not source truth\): [1-9]\d* receipt\(s\)/))
    .toBeVisible();
  await page.screenshot({ path: shot('03-receipt-chain.png'), fullPage: true });
});

test('semantic recovery diff renders score below 100 and NOT PROVEN', async ({ page }) => {
  await page.getByRole('button', { name: /Run Semantic Recovery Diff/ }).click();
  await expect(page.getByText(/Recovery Completeness Score 25\/100 — RECOVERY NOT PROVEN/))
    .toBeVisible();
  await expect(page.getByText(/PROJECTED — NOT PROVEN/).first()).toBeVisible();
  await expect(page.getByText(/Recovery Evidence Certificate [0-9a-f]{16}/)).toBeVisible();
});

test('live-only check fails closed in harness instead of faking a verdict', async ({ page }) => {
  await page.getByRole('button', { name: 'Run live inventory check' }).click();
  await expect(page.getByText('Coverage: UNVERIFIED · Recovery: UNVERIFIED')).toBeVisible();
  await expect(page.getByText(/proof level 0\/5/)).toBeVisible();
});
