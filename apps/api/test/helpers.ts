// Shared helpers for the Workers-runtime tests (src/**/*.wtest.ts).
import { SELF } from 'cloudflare:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
export async function api(path: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const res = await SELF.fetch(`https://latch.test${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

export async function onboard(sample: string, set = '214') {
  const partner = (await api('/v1/partners', { name: 'Partner' })).body;
  const conn = (
    await api('/v1/connections', {
      partnerId: partner.id,
      direction: 'inbound',
      transactionSet: set,
      connectivity: { type: 'api' },
    })
  ).body;
  await api(`/v1/connections/${conn.id}/samples`, { samples: [sample] });
  const map = (await api(`/v1/connections/${conn.id}/maps`, {})).body;
  return { conn, map };
}
