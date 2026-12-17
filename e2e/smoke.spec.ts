// The floor: the app is served and the hero flow works in a real browser. Every later UI
// capability adds its own flow spec next to this one.
import { test, expect, type Page } from '@playwright/test';

/** Fail the test on any console error or uncaught page error. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

test('the app is served from the same origin as the API', async ({ page, request }) => {
  const errors = watchForErrors(page);
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('button', { name: 'Add connection' }).first()).toBeVisible();

  const health = await request.get('/v1/health');
  expect(health.status()).toBe(200);
  expect((await health.json()).status).toBe('ok');
  expect(errors).toEqual([]);
});

test('hero flow: add a partner, drop a sample, certify, go live', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Add connection' }).first().click();

  await page.getByLabel('Partner name').fill('Smoke Test Carrier');
  await page.getByRole('button', { name: 'Add files' }).click();

  await page.getByRole('button', { name: 'Use a sample 214' }).click();
  await expect(page.getByText('Found a 214 Shipment Status sample')).toBeVisible();
  await page.getByRole('button', { name: 'Build & certify' }).click();

  // The proof ran against the real engine and passed.
  await expect(page.getByRole('heading', { name: 'Certified' })).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('button', { name: 'Live ✓' })).toBeVisible();

  // Post-action state, read back from the API: one connection, in production.
  const connections = await (await page.request.get('/v1/connections')).json();
  expect(connections.some((c: { status: string }) => c.status === 'production')).toBe(true);
  expect(errors).toEqual([]);
});
