// Runtime test: the txn-ingest queue consumer against real local D1 + R2 — ack, retry and
// dead-letter outcomes, and safe redelivery.
import { createExecutionContext, createMessageBatch, env, getQueueResult } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { REFERENCE_FIXTURES } from '@latch/verify';
import worker from './index';
import { api, onboard } from '../test/helpers';
import type { DeadLetter } from './queue';
import type { Env } from './env';

const E = env as unknown as Env;
const FIXTURE_214 = REFERENCE_FIXTURES['214']!;

/** Deliver bodies to the consumer; capture what it dead-letters. */
async function deliver(bodies: unknown[], overrides: Partial<Env> = {}) {
  const deadLetters: DeadLetter[] = [];
  const dlq = { send: async (letter: DeadLetter) => void deadLetters.push(letter) } as unknown as Queue;
  const batch = createMessageBatch(
    'txn-ingest',
    bodies.map((body, i) => ({ id: `msg-${i}`, timestamp: new Date(), attempts: 1, body })),
  );
  const ctx = createExecutionContext();
  await worker.queue(batch, { ...E, TXN_DLQ: dlq, ...overrides });
  const result = await getQueueResult(batch, ctx);
  return { result, deadLetters };
}

async function liveConnection() {
  const { conn, map } = await onboard(FIXTURE_214);
  await api(`/v1/maps/${map.id}/certify`, {});
  await api(`/v1/connections/${conn.id}/go-live`, {});
  return conn;
}
const transactions = async (connId: string) => (await api(`/v1/connections/${connId}/transactions`)).body;

describe('txn-ingest consumer on the Workers runtime', () => {
  it('processes a good file: acked, persisted, nothing dead-lettered', async () => {
    const conn = await liveConnection();
    const { result, deadLetters } = await deliver([{ tenantId: 'default', connectionId: conn.id, raw: FIXTURE_214 }]);
    expect(result.explicitAcks).toEqual(['msg-0']);
    expect(result.retryMessages).toEqual([]);
    expect(deadLetters).toEqual([]);
    const txns = await transactions(conn.id);
    expect(txns).toHaveLength(1);
    expect(txns[0].status).toBe('transformed');
  });

  it('a redelivered message creates no second transaction', async () => {
    const conn = await liveConnection();
    const body = { tenantId: 'default', connectionId: conn.id, raw: FIXTURE_214 };
    await deliver([body]);
    const again = await deliver([body, body]);
    expect(again.result.explicitAcks).toEqual(['msg-0', 'msg-1']);
    expect(await transactions(conn.id)).toHaveLength(1);
  });

  it('dead-letters a message that can never succeed, with a plain reason, and does not block the rest', async () => {
    const conn = await liveConnection();
    const { result, deadLetters } = await deliver([
      { nonsense: true },
      { tenantId: 'default', connectionId: 'con_missing', raw: FIXTURE_214 },
      { tenantId: 'default', connectionId: conn.id, raw: FIXTURE_214 },
    ]);
    expect(result.explicitAcks).toEqual(['msg-0', 'msg-1', 'msg-2']);
    expect(deadLetters.map((d) => d.messageId)).toEqual(['msg-0', 'msg-1']);
    expect(deadLetters[0]!.reason).toMatch(/not a valid inbound envelope/);
    expect(deadLetters[1]!.reason).toMatch(/does not exist/);
    expect(deadLetters[1]!.body).toMatchObject({ connectionId: 'con_missing' });
    expect(await transactions(conn.id)).toHaveLength(1); // the good file still landed
  });

  it('dead-letters a file for a connection that is not live yet', async () => {
    const { conn } = await onboard(FIXTURE_214); // onboarded, never certified
    const { deadLetters } = await deliver([{ tenantId: 'default', connectionId: conn.id, raw: FIXTURE_214 }]);
    expect(deadLetters).toHaveLength(1);
    expect(deadLetters[0]!.reason).toMatch(/not live/);
  });

  it('retries on a transient storage failure instead of losing the file', async () => {
    const conn = await liveConnection();
    const brokenDb = { prepare: () => { throw new Error('D1 unavailable'); } } as unknown as D1Database;
    const { result, deadLetters } = await deliver(
      [{ tenantId: 'default', connectionId: conn.id, raw: FIXTURE_214 }],
      { LATCH_DB: brokenDb },
    );
    expect(result.retryMessages).toEqual([{ msgId: 'msg-0' }]);
    expect(result.explicitAcks).toEqual([]);
    expect(deadLetters).toEqual([]);
  });
});
