// A partner's OWN guide and files (not the demo file): the map is generated from the guide,
// the reading of each file is reviewed and confirmed, and only then can the map certify.
// The AI model is a local stand-in (e2e/stub/anthropic.mjs); everything else is real.
import { test, expect, type Page } from '@playwright/test';

const PARTNER_214 =
  'ISA*00*          *00*          *ZZ*ACMESHIP       *ZZ*RLCARRIERS     *260701*0915*U*00401*000000417*0*P*>~' +
  'GS*QM*ACMESHIP*RLCARRIERS*20260701*0915*417*X*004010~' +
  'ST*214*0001~B10*8840112*7777001*RLCA~L11*BOL99812*BM~LX*1~AT7*X1*NS***20260701*0915*LT~MS1*CHICAGO*IL*US~SE*7*0001~' +
  'GE*1*417~IEA*1*000000417~';

const PARTNER_204 =
  'ISA*00*          *00*          *ZZ*ACMESHIP       *ZZ*RLCARRIERS     *260701*1000*U*00401*000000418*0*P*>~' +
  'GS*SM*ACMESHIP*RLCARRIERS*20260701*1000*418*X*004010~' +
  'ST*204*0001~B2**RLCA**LOAD900100**PP~B2A*00~L11*PO55120*OW~' +
  'S5*1*CL~G62*69*20260702~N1*SH*ACME SHIPPING CO*93*ACME01~N3*100 MAIN ST~N4*CHICAGO*IL*60601*US~AT8*G*L*15000*40~' +
  'S5*2*CU~N1*CN*BETA RECEIVING*93*BETA01~N3*200 OAK AVE~N4*DALLAS*TX*75201*US~AT8*G*L*15000*40~' +
  'SE*16*0001~GE*1*418~IEA*1*000000418~';

const GUIDE = 'Companion guide. Required segments and the codes we send are listed per segment below.';

/** Drive the whole flow for one partner file and return the console errors seen. */
async function onboard(page: Page, sample: string, documentType: string, facts: string[]): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  // Screen 1: the partner.
  await page.goto('/');
  await page.getByRole('button', { name: 'Add connection' }).first().click();
  await page.getByLabel('Partner name').fill('R&L Carriers');
  await page.getByRole('button', { name: 'Add files' }).click();

  // Screen 2: their files and guide.
  await page.getByLabel('Sample EDI files from the partner').fill(sample);
  await page.getByLabel('Companion guide (optional)').fill(GUIDE);
  await expect(page.getByText(documentType)).toBeVisible();
  await expect(page.getByText('and a companion guide')).toBeVisible();
  await page.getByRole('button', { name: 'Build & certify' }).click();

  // Screen 3: watch it certify — beginning with the reading of the partner's own file.
  const file = page.getByRole('article', { name: 'File 1' });
  await expect(file.getByText('Needs your check')).toBeVisible();
  for (const fact of facts) await expect(file.getByText(fact, { exact: true }).first()).toBeVisible();
  // The map came from the guide, so there is no "standard map was used" notice.
  await expect(page.getByText('standard')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Certify' })).toBeDisabled();
  if (process.env['E2E_SCREENSHOT_DIR']) {
    await page.screenshot({ path: `${process.env['E2E_SCREENSHOT_DIR']}/review-${documentType.slice(0, 3)}.png`, fullPage: true });
  }

  await file.getByRole('button', { name: 'This is right' }).click();
  await expect(file.getByText('Confirmed')).toBeVisible();
  await page.getByRole('button', { name: 'Certify' }).click();

  await expect(page.getByRole('heading', { name: 'Certified' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('button', { name: 'Live ✓' })).toBeVisible();
  return errors;
}

test('a non-demo 214 with its guide: generated map, reviewed, certified on the partner corpus, live', async ({ page }) => {
  const errors = await onboard(page, PARTNER_214, '214 Shipment Status', ['7777001', 'CHICAGO']);
  expect(errors).toEqual([]);

  // Read back from the API: the map was certified against THIS partner's spec, not a template.
  const connections = (await (await page.request.get('/v1/connections')).json()) as { id: string; status: string }[];
  const live = connections.filter((c) => c.status === 'production');
  let partnerCorpus = false;
  for (const c of live) {
    const detail = await (await page.request.get(`/v1/connections/${c.id}`)).json();
    const report = await (await page.request.get(`/v1/certifications/${detail.latestCert.id}/report`)).json();
    const names: string[] = report.result.records.map((r: { name: string }) => r.name);
    if (names.includes('synthetic: AT7-01 = AF') && !names.some((n) => n.startsWith('reference'))) partnerCorpus = true;
  }
  expect(partnerCorpus).toBe(true);
});

test('a non-demo 204 with its guide: generated map, reviewed, certified, live', async ({ page }) => {
  const errors = await onboard(page, PARTNER_204, '204 Load Tender', ['LOAD900100', 'ACME SHIPPING CO', 'DALLAS']);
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
