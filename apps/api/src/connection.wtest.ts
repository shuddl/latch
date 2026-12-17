// Runtime test: outbound control-number sequencing in a REAL ConnectionDO — real input
// gates, real storage transactions, real eviction.
import { env, evictDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import type { ControlNumbers } from './connection/sequencer';
import type { Env } from './env';

const E = env as unknown as Env;
const stubFor = (name: string) => E.CONNECTION_DO.get(E.CONNECTION_DO.idFromName(name));
const allocate = async (stub: DurableObjectStub): Promise<ControlNumbers> =>
  (await stub.fetch('https://connection.internal/allocate', { method: 'POST' })).json();

describe('ConnectionDO sequencer on the Workers runtime', () => {
  it('issues unique, gap-free control numbers under 25 concurrent sends', async () => {
    const stub = stubFor('con-burst');
    const BURST = 25;
    const issued = await Promise.all(Array.from({ length: BURST }, () => allocate(stub)));
    const isa = issued.map((c) => Number(c.interchangeControlNumber)).sort((a, b) => a - b);
    expect(new Set(isa).size).toBe(BURST);
    expect(isa).toEqual(Array.from({ length: BURST }, (_, i) => i + 1));
    expect(issued.every((c) => /^\d{9}$/.test(c.interchangeControlNumber))).toBe(true);
  });

  it('continues the sequence after the Durable Object is evicted', async () => {
    const stub = stubFor('con-evict');
    const first = await allocate(stub);
    await evictDurableObject(stub);
    const second = await allocate(stub);
    expect(Number(second.interchangeControlNumber)).toBe(Number(first.interchangeControlNumber) + 1);

    const peek = (await (await stub.fetch('https://connection.internal/sequence')).json()) as ControlNumbers;
    expect(peek.interchangeControlNumber).toBe(second.interchangeControlNumber); // peek does not advance
  });

  it('keeps each connection on its own sequence', async () => {
    const a = await allocate(stubFor('con-a'));
    await allocate(stubFor('con-a'));
    const b = await allocate(stubFor('con-b'));
    expect(b.interchangeControlNumber).toBe(a.interchangeControlNumber);
  });
});
