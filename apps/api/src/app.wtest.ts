// Runtime test: the control-plane API on real local D1 + R2 + KV (Workers runtime).
import { describe, it, expect } from 'vitest';
import { REFERENCE_FIXTURES } from '@latch/verify';
import { api, onboard } from '../test/helpers';

const FIXTURE_214 = REFERENCE_FIXTURES['214']!;
const PARTNER_214 = FIXTURE_214.replace('0510938', '7777001').replace('MEMPHIS*TN', 'CHICAGO*IL');

describe('API on the Workers runtime', () => {
  it('serves health', async () => {
    const res = await api('/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('runs the hero flow on D1 + R2: certify → go-live → ingest → read back → replay', async () => {
    const { conn, map } = await onboard(FIXTURE_214);
    const cert = await api(`/v1/maps/${map.id}/certify`, {});
    expect(cert.status).toBe(200);
    expect(cert.body.passed).toBe(true);
    expect((await api(`/v1/connections/${conn.id}/go-live`, {})).body.status).toBe('production');

    const ingest = await api(`/v1/connections/${conn.id}/ingest`, { raw: FIXTURE_214 });
    expect(ingest.status).toBe(201);
    expect(ingest.body.transaction.status).toBe('transformed');
    expect(ingest.body.ackStatus).toBe('accepted');

    const txn = await api(`/v1/transactions/${ingest.body.transaction.id}`);
    expect(txn.body.canonical[0]).toMatchObject({ kind: 'StatusEvent', shipmentId: '0510938' });
    expect((await api(`/v1/transactions/${ingest.body.transaction.id}/replay`, {})).status).toBe(200);
  });

  it('de-duplicates a re-sent interchange instead of storing it twice', async () => {
    const { conn, map } = await onboard(FIXTURE_214);
    await api(`/v1/maps/${map.id}/certify`, {});
    await api(`/v1/connections/${conn.id}/go-live`, {});
    const first = await api(`/v1/connections/${conn.id}/ingest`, { raw: FIXTURE_214 });
    const second = await api(`/v1/connections/${conn.id}/ingest`, { raw: FIXTURE_214 });
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.transaction.id).toBe(first.body.transaction.id);
    expect((await api(`/v1/connections/${conn.id}/transactions`)).body).toHaveLength(1);
  });

  it('persists a sample confirmation in R2 and certifies a non-fixture file', async () => {
    const { conn, map } = await onboard(PARTNER_214);
    expect((await api(`/v1/maps/${map.id}/certify`, {})).status).toBe(422);
    const [sample] = (await api(`/v1/maps/${map.id}/samples`)).body.samples;
    expect(sample.confirmedBy).toBeNull();
    const confirm = await api(`/v1/connections/${conn.id}/samples/${sample.hash}/confirm`, {
      expected: sample.reading,
    });
    expect(confirm.status).toBe(200);
    expect((await api(`/v1/maps/${map.id}/samples`)).body.samples[0].confirmedBy).toBe('operator');
    expect((await api(`/v1/maps/${map.id}/certify`, {})).status).toBe(200);
  });
});

describe('one origin for the app and the API', () => {
  it('serves the web app at / and for client-side routes, and JSON under /v1', async () => {
    const { SELF } = await import('cloudflare:test');
    const root = await SELF.fetch('https://latch.test/');
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toMatch(/text\/html/);
    expect(await root.text()).toContain('<div id="root">');

    const deepLink = await SELF.fetch('https://latch.test/connections/con_123');
    expect(deepLink.status).toBe(200);
    expect(deepLink.headers.get('content-type')).toMatch(/text\/html/);

    const missingApi = await SELF.fetch('https://latch.test/v1/does-not-exist');
    expect(missingApi.status).toBe(404);
    expect(missingApi.headers.get('content-type')).toMatch(/application\/json/);
  });
});

describe('companion guide on the Workers runtime', () => {
  it('accepts a PDF upload into R2 and refuses a non-PDF', async () => {
    const { SELF } = await import('cloudflare:test');
    const { conn } = await onboard(FIXTURE_214);
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
    const upload = (bytes: Uint8Array) =>
      SELF.fetch(`https://latch.test/v1/connections/${conn.id}/guide`, {
        method: 'POST',
        headers: { 'content-type': 'application/pdf' },
        body: bytes,
      });
    const ok = await upload(pdf);
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({ kind: 'pdf', bytes: pdf.byteLength });
    expect((await upload(new TextEncoder().encode('not a pdf'))).status).toBe(400);
  });
});
