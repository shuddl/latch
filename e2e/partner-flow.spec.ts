// A partner's OWN file (not the demo file): the reading must be reviewed and confirmed
// before the map can certify.
import { test, expect } from '@playwright/test';

const PARTNER_214 =
  'ISA*00*          *00*          *ZZ*ACMESHIP       *ZZ*RLCARRIERS     *260701*0915*U*00401*000000417*0*P*>~' +
  'GS*QM*ACMESHIP*RLCARRIERS*20260701*0915*417*X*004010~' +
  'ST*214*0001~B10*8840112*7777001*RLCA~L11*BOL99812*BM~LX*1~AT7*X1*NS***20260701*0915*LT~MS1*CHICAGO*IL*US~SE*7*0001~' +
  'GE*1*417~IEA*1*000000417~';

test('a non-demo 214 is reviewed, confirmed, certified and taken live', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    // A 422 from certify-before-confirm would be a real bug; the flow never sends one.
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/');
  await page.getByRole('button', { name: 'Add connection' }).first().click();
  await page.getByLabel('Partner name').fill('R&L Carriers');
  await page.getByRole('button', { name: 'Add files' }).click();

  await page.getByLabel('Sample EDI files from the partner').fill(PARTNER_214);
  await expect(page.getByText('214 Shipment Status')).toBeVisible();
  await page.getByRole('button', { name: 'Build & certify' }).click();

  // The reading of the partner's file, as plain facts.
  const file = page.getByRole('article', { name: 'File 1' });
  await expect(file.getByText('Needs your check')).toBeVisible();
  await expect(file.getByText('7777001')).toBeVisible();
  await expect(file.getByText('CHICAGO')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Certify' })).toBeDisabled();
  if (process.env['E2E_SCREENSHOT_DIR']) {
    await page.screenshot({ path: `${process.env['E2E_SCREENSHOT_DIR']}/review.png`, fullPage: true });
  }

  await file.getByRole('button', { name: 'This is right' }).click();
  await expect(file.getByText('Confirmed')).toBeVisible();
  await page.getByRole('button', { name: 'Certify' }).click();

  await expect(page.getByRole('heading', { name: 'Certified' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('button', { name: 'Live ✓' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a file that is not EDI is refused before anything is created', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add connection' }).first().click();
  await page.getByRole('button', { name: 'Add files' }).click();
  await page.getByLabel('Sample EDI files from the partner').fill('hello, this is a spreadsheet');
  await expect(page.getByRole('alert')).toContainText('does not look like an EDI file');
  await expect(page.getByRole('button', { name: 'Build & certify' })).toBeDisabled();
});
