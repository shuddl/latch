#!/usr/bin/env node
// Post-deploy smoke test: drives the hero flow over HTTP against a running Latch and exits
// non-zero on the first thing that is wrong. Usage:
//   pnpm smoke --url https://latch.example.com
//   pnpm smoke --url http://127.0.0.1:8787 --org default
// It creates one partner + connection named "smoke-<timestamp>" each run.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REQUEST_TIMEOUT_MS = 15_000;

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const base = (arg('url') ?? '').replace(/\/+$/, '');
if (!base) {
  console.error('smoke: pass --url <base url>');
  process.exit(2);
}
const org = arg('org');
const fixture = readFileSync(
  fileURLToPath(new URL('../fixtures/214/sample-214-001.edi', import.meta.url)),
  'utf8',
).trim();

let step = 0;
function check(condition, label, detail = '') {
  step += 1;
  if (!condition) {
    console.error(`✗ ${step}. ${label}${detail ? ` — ${detail}` : ''}`);
    process.exit(1);
  }
  console.log(`✓ ${step}. ${label}`);
}

async function call(path, body) {
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(org ? { 'X-Latch-Dev-Org': org } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`✗ could not reach ${base}${path}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON (e.g. the web app's HTML)
  }
  return { status: res.status, type: res.headers.get('content-type') ?? '', text, json };
}

const health = await call('/v1/health');
check(health.status === 200 && health.json?.status === 'ok', 'API is healthy', `status ${health.status}`);

const home = await call('/');
check(
  home.status === 200 && home.type.includes('text/html') && home.text.includes('id="root"'),
  'web app is served at /',
  `status ${home.status}, ${home.type}`,
);

const name = `smoke-${Date.now()}`;
const partner = await call('/v1/partners', { name });
check(partner.status === 201, 'partner created', `status ${partner.status}`);

const conn = await call('/v1/connections', {
  partnerId: partner.json.id,
  direction: 'inbound',
  transactionSet: '214',
  connectivity: { type: 'api' },
});
check(conn.status === 201, 'connection created', `status ${conn.status}`);

const samples = await call(`/v1/connections/${conn.json.id}/samples`, { samples: [fixture] });
check(samples.status === 200 && samples.json.sampleCount === 1, 'sample uploaded', `status ${samples.status}`);

const map = await call(`/v1/connections/${conn.json.id}/maps`, {});
check(map.status === 201, 'map registered', `status ${map.status}`);

const cert = await call(`/v1/maps/${map.json.id}/certify`, {});
check(cert.status === 200 && cert.json.passed === true, 'map certified at the benchmark bar', `status ${cert.status}`);

const live = await call(`/v1/connections/${conn.json.id}/go-live`, {});
check(live.status === 200 && live.json.status === 'production', 'connection is live', `status ${live.status}`);

const ingest = await call(`/v1/connections/${conn.json.id}/ingest`, { raw: fixture });
check(
  ingest.status === 201 && ingest.json.transaction.status === 'transformed' && ingest.json.ackStatus === 'accepted',
  'inbound file transformed and acknowledged',
  `status ${ingest.status}`,
);

const txn = await call(`/v1/transactions/${ingest.json.transaction.id}`);
check(
  txn.status === 200 && txn.json.canonical?.[0]?.kind === 'StatusEvent',
  'transaction readable with its canonical record',
  `status ${txn.status}`,
);

console.log(`\nsmoke passed against ${base} (${step} checks)`);
