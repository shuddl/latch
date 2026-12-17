// Runtime test: the bilateral handshake across two REAL HandshakeDO instances, including
// eviction between transitions. This path crashed in production-shaped runs while every
// in-memory test passed (a CryptoKey cannot be stored in Durable Object storage).
import { env, evictDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { verifyManifestSig, type HspEnvelope } from '@latch/handshake';
import { MAP_214_STATUSEVENT } from '@latch/transform';
import { REFERENCE_FIXTURES } from '@latch/verify';
import { api, onboard } from '../test/helpers';
import { buildGoldenFlow } from './handshake-runtime';
import { DurableObjectPeer } from './handshake/do-runtime';
import { orchestrateBilateral } from './handshake/orchestrator';
import type { HostSeed } from './handshake/host';
import type { Env } from './env';

const E = env as unknown as Env;
const FIXTURE_214 = REFERENCE_FIXTURES['214']!;
const CASES = [{ name: '214-real', input: FIXTURE_214 }];

const party = (org: string, mapId: string) => ({ org, mapId, set: '214', cases: CASES });

function seed(role: 'initiator' | 'responder', org: string): HostSeed {
  return {
    role,
    org,
    keyId: `${org}-key`,
    latchVersion: '1.0',
    canonicalVersions: ['1'],
    sets: ['214'],
    connectivity: ['as2'],
    sends: ['214'],
    receives: ['214'],
    golden: { '214': buildGoldenFlow(MAP_214_STATUSEVENT, '214', CASES) },
    mapDigest: `digest-${org}`,
    commitments: {},
  };
}

/** The public key each side announced in its HELLO / HELLO_ACK. */
function announcedKey(transcript: HspEnvelope[], org: string): string {
  const hello = transcript.find(
    (e) => e.sender.latchOrg === org && typeof (e.payload as { publicKey?: unknown }).publicKey === 'string',
  );
  if (!hello) throw new Error(`no key announced by ${org}`);
  return (hello.payload as { publicKey: string }).publicKey;
}

describe('bilateral handshake on the Workers runtime', () => {
  it('POST /v1/handshake/bilateral co-certifies and returns a manifest with both signatures', async () => {
    const { map } = await onboard(FIXTURE_214);
    const res = await api('/v1/handshake/bilateral', {
      initiator: party('shipper', map.id),
      responder: party('carrier', map.id),
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.initiatorStatus).toBe('ACTIVE');
    expect(res.body.responderStatus).toBe('ACTIVE');
    expect(res.body.signedManifest.initiatorSig).toEqual(expect.any(String));
    expect(res.body.signedManifest.responderSig).toEqual(expect.any(String));

    // The session is readable afterwards from the initiator's Durable Object.
    const state = await api(`/v1/handshake/${res.body.sessionId}`);
    expect(state.status).toBe(200);
    expect(state.body.status).toBe('ACTIVE');
  });

  it('both manifest signatures verify against the keys each side announced', async () => {
    const { map } = await onboard(FIXTURE_214);
    const ns = E.HANDSHAKE_DO;
    const ref = { tenantId: 'default', mapId: map.id };
    const out = await orchestrateBilateral(
      new DurableObjectPeer(ns.get(ns.idFromName('sig:initiator')), ref),
      new DurableObjectPeer(ns.get(ns.idFromName('sig:responder')), ref),
      seed('initiator', 'shipper'),
      seed('responder', 'carrier'),
      'sig-session',
    );
    expect(out.ok).toBe(true);
    const signed = out.signedManifest!;
    expect(await verifyManifestSig(signed.manifest, signed.initiatorSig!, announcedKey(out.transcript, 'shipper'))).toBe(true);
    expect(await verifyManifestSig(signed.manifest, signed.responderSig!, announcedKey(out.transcript, 'carrier'))).toBe(true);
    // A signature must not verify under the other party's key.
    expect(await verifyManifestSig(signed.manifest, signed.initiatorSig!, announcedKey(out.transcript, 'carrier'))).toBe(false);
  });

  it('survives both Durable Objects being evicted before every transition', async () => {
    const { map } = await onboard(FIXTURE_214);
    const ns = E.HANDSHAKE_DO;
    const ref = { tenantId: 'default', mapId: map.id };
    const stubs = [ns.get(ns.idFromName('evict:initiator')), ns.get(ns.idFromName('evict:responder'))];
    let evictions = 0;
    /** A peer that throws its Durable Object out of memory before each step. */
    const evicting = (stub: DurableObjectStub) => {
      const peer = new DurableObjectPeer(stub, ref);
      const evictFirst = async <T>(run: () => Promise<T>): Promise<T> => {
        await evictDurableObject(stub);
        evictions += 1;
        return run();
      };
      return {
        configure: (s: HostSeed) => peer.configure(s),
        start: (id: string) => evictFirst(() => peer.start(id)),
        receive: (e: HspEnvelope) => evictFirst(() => peer.receive(e)),
        state: () => evictFirst(() => peer.state()),
      };
    };
    const out = await orchestrateBilateral(
      evicting(stubs[0]!),
      evicting(stubs[1]!),
      seed('initiator', 'shipper'),
      seed('responder', 'carrier'),
      'evict-session',
    );
    expect(evictions).toBeGreaterThan(4);
    expect(out.error).toBeUndefined();
    expect(out.ok).toBe(true);
    expect(out.signedManifest?.responderSig).toEqual(expect.any(String));
  });

  it('fails closed (422, no manifest) when one side reads the files differently', async () => {
    const good = await onboard(FIXTURE_214);
    // The responder's map reads the state into the city — a real semantic disagreement.
    const wrong = JSON.parse(JSON.stringify(MAP_214_STATUSEVENT));
    delete wrong.compiledHash;
    wrong.rules.find((r: { path?: string }) => r.path === 'location.city').source.element = 2;
    const bad = (await api(`/v1/connections/${good.conn.id}/maps`, { rules: wrong })).body;

    const res = await api('/v1/handshake/bilateral', {
      initiator: party('shipper', good.map.id),
      responder: party('carrier', bad.id),
    });
    expect(res.status).toBe(422);
    expect(res.body.ok).toBe(false);
    expect(res.body.signedManifest).toBeNull();
    expect(res.body.error).toEqual(expect.any(String));
  });
});
