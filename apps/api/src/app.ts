// The Latch control-plane API (docs/08). Pure of any specific storage or runtime:
// `createApp` takes a Store factory, so the same app runs on Cloudflare (D1R2Store)
// and in tests (InMemoryStore via `app.request()`). Deterministic engine wired in;
// no LLM on this path.

import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { LatchError, createLogger, newId } from '@latch/shared';
import {
  computeCompiledHash,
  mapArtifactSchema,
  type MapArtifact,
} from '@latch/transform';
import { certify, stripRaw } from '@latch/verify';
import { canonicalRecordSchema } from '@latch/canonical';
import { processInbound } from '@latch/pipeline';
import { ingestSpec } from '@latch/spec';
import { generateMap } from '@latch/mapgen';
import type { LlmClient } from '@latch/shared';
import type { AppEnv, Env } from './env';
import type { Store } from './store/store';
import {
  addSamplesInput,
  boundedText,
  createConnectionInput,
  createPartnerInput,
  goLiveInput,
  LIMITS,
} from './domain';
import { ingestInbound } from './ingest';
import { connectionCorpus, loadSamples } from './samples';
import { transactionSetDef, SUPPORTED_TRANSACTION_SETS } from './transaction-sets';
import { type RateLimiter, RATE_LIMIT_DEFAULT, RATE_WINDOW_SEC_DEFAULT } from './ratelimit';
import { buildGoldenFlow } from './handshake-runtime';
import { orchestrateBilateral } from './handshake/orchestrator';
import { DurableObjectPeer } from './handshake/do-runtime';
import type { HostSeed } from './handshake/host';
import { z } from 'zod';

const ORG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** Every PDF starts with these bytes ("%PDF-"). */
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;
export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= PDF_MAGIC.length && PDF_MAGIC.every((b, i) => bytes[i] === b);
}

/** Base64 of raw bytes, encoded in chunks so a multi-megabyte file cannot overflow the stack. */
const BASE64_CHUNK = 0x8000;
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  }
  return btoa(binary);
}

interface Resp {
  status: ContentfulStatusCode;
  body: unknown;
}

/**
 * Parse + Zod-validate a JSON body, raising a typed VALIDATION error on failure.
 * An empty body is treated as `undefined` so endpoints whose schema is fully
 * optional (e.g. `z.object({...}).default({})`) accept a bodyless POST instead of
 * 400ing — required-body schemas still reject `undefined` as before.
 */
async function readJson<S extends z.ZodTypeAny>(
  c: { req: { text: () => Promise<string> } },
  schema: S,
): Promise<z.infer<S>> {
  const body = (await c.req.text()).trim();
  let raw: unknown;
  if (body === '') {
    raw = undefined;
  } else {
    try {
      raw = JSON.parse(body);
    } catch {
      throw new LatchError('VALIDATION', 'Request body must be valid JSON');
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new LatchError('VALIDATION', 'Request did not pass validation', {
      detail: parsed.error.flatten(),
    });
  }
  return parsed.data;
}

export function createApp(
  getStore: (env: Env) => Store,
  getLlm: (env: Env) => LlmClient | null = () => null,
  getRateLimiter: (env: Env) => RateLimiter | null = () => null,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // ── Cross-cutting middleware ───────────────────────────────────────────────
  app.use('*', async (c, next) => {
    const requestId = c.req.header('X-Request-Id') ?? newId('transaction');
    const fallback = c.env.LATCH_DEV_DEFAULT_ORG ?? 'default';
    const header = c.req.header('X-Latch-Dev-Org');
    const tenantId = header && ORG_RE.test(header) ? header : fallback;

    c.set('requestId', requestId);
    c.set('tenantId', tenantId);
    c.set('store', getStore(c.env));
    c.set('llm', getLlm(c.env));
    c.set('log', createLogger({ requestId, tenantId, path: c.req.path, method: c.req.method }));
    c.header('X-Request-Id', requestId);

    // Per-tenant rate limit (PG-1). Health is exempt so liveness probes never trip it.
    const limiter = getRateLimiter(c.env);
    if (limiter && c.req.path !== '/v1/health') {
      // Use the override only if it parses to a positive integer; '0'/negative/NaN → default
      // (treating a stray 0 as "no override" rather than an accidental total lockout).
      const configured = Math.floor(Number(c.env.LATCH_RATE_LIMIT));
      const limit = Number.isFinite(configured) && configured > 0 ? configured : RATE_LIMIT_DEFAULT;
      const decision = await limiter.hit(tenantId, limit, RATE_WINDOW_SEC_DEFAULT);
      c.header('X-RateLimit-Limit', String(decision.limit));
      c.header('X-RateLimit-Remaining', String(decision.remaining));
      if (!decision.allowed) {
        c.header('Retry-After', String(decision.resetSec));
        return c.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many requests; slow down and retry shortly.' } },
          429,
        );
      }
    }
    await next();
  });

  app.onError((errRaw, c) => {
    if (errRaw instanceof LatchError) {
      return c.json(errRaw.toEnvelope(), errRaw.status as ContentfulStatusCode);
    }
    c.get('log')?.error('Unhandled error', { error: String(errRaw) });
    return c.json(
      { error: { code: 'INTERNAL', message: 'Something went wrong on our end.' } },
      500,
    );
  });

  // Anything outside /v1 is the web app. In production the platform serves those files
  // before this Worker runs (wrangler.toml [assets]); this fallback covers any request that
  // reaches the Worker anyway, so the app and the API always share one origin.
  app.notFound((c) => {
    if (!c.req.path.startsWith('/v1/') && c.req.path !== '/v1' && c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } }, 404);
  });

  // Run a mutating handler under optional Idempotency-Key replay protection.
  async function idempotent(c: Context<AppEnv>, run: () => Promise<Resp>) {
    const key = c.req.header('Idempotency-Key');
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    if (key) {
      const cached = await store.getIdempotent(tenantId, key);
      if (cached) return c.json(cached.body, cached.status as ContentfulStatusCode);
    }
    const res = await run();
    if (key && res.status < 300) await store.putIdempotent(tenantId, key, res);
    return c.json(res.body, res.status);
  }

  // ── Health ─────────────────────────────────────────────────────────────────
  app.get('/v1/health', (c) =>
    c.json({
      status: 'ok',
      service: 'latch-api',
      tenant: c.get('tenantId'),
      time: new Date().toISOString(),
      // Whether this server can build maps from a guide (an AI key is configured).
      aiMapGeneration: c.get('llm') !== null,
    }),
  );

  // ── Partners ─────────────────────────────────────────────────────────────────
  app.post('/v1/partners', (c) =>
    idempotent(c, async () => {
      const input = await readJson(c, createPartnerInput);
      const partner = await c.get('store').createPartner(c.get('tenantId'), input);
      return { status: 201, body: partner };
    }),
  );
  app.get('/v1/partners', async (c) =>
    c.json(await c.get('store').listPartners(c.get('tenantId'))),
  );
  app.get('/v1/partners/:id', async (c) => {
    const partner = await c.get('store').getPartner(c.get('tenantId'), c.req.param('id'));
    if (!partner) throw new LatchError('NOT_FOUND', 'Partner not found');
    return c.json(partner);
  });

  // ── Connections ──────────────────────────────────────────────────────────────
  app.post('/v1/connections', (c) =>
    idempotent(c, async () => {
      const input = await readJson(c, createConnectionInput);
      const store = c.get('store');
      const tenantId = c.get('tenantId');
      const partner = await store.getPartner(tenantId, input.partnerId);
      if (!partner) throw new LatchError('VALIDATION', `Unknown partnerId ${input.partnerId}`);
      const connection = await store.createConnection(tenantId, input);
      return { status: 201, body: connection };
    }),
  );
  app.get('/v1/connections', async (c) => {
    const { partnerId, status } = c.req.query();
    return c.json(
      await c.get('store').listConnections(c.get('tenantId'), {
        ...(partnerId ? { partnerId } : {}),
        ...(status ? { status } : {}),
      }),
    );
  });
  app.get('/v1/connections/:id', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    const maps = await store.listMapsByConnection(tenantId, connection.id);
    const activeMap = connection.activeMapId
      ? await store.getMap(tenantId, connection.activeMapId)
      : null;
    const latestCert = activeMap?.latestCertId
      ? await store.getCertification(tenantId, activeMap.latestCertId)
      : null;
    return c.json({ ...connection, maps, activeMap, latestCert });
  });

  // ── Samples (drop the partner's EDI) ─────────────────────────────────────────
  app.post('/v1/connections/:id/samples', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    const { samples } = await readJson(c, addSamplesInput);
    const total = await store.addSamples(tenantId, connection.id, samples);
    return c.json({ connectionId: connection.id, sampleCount: total });
  });

  // ── Companion guide (pasted text, or the partner's PDF) ──────────────────────
  // JSON `{ text }` for a pasted guide, or the raw bytes of a PDF with
  // `Content-Type: application/pdf`. Stored for this connection; `generate-map` reads it.
  app.post('/v1/connections/:id/guide', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');

    const limitMb = Math.round(LIMITS.maxGuideBytes / 1_000_000);
    const tooLarge = () => new LatchError('VALIDATION', `The companion guide exceeds the ${limitMb}MB limit.`, { status: 413 });
    const contentType = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const uploadedAt = Date.now();

    if (contentType === 'application/pdf') {
      // Refuse on the declared size before reading the body, then again on the real size.
      if (Number(c.req.header('content-length') ?? 0) > LIMITS.maxGuideBytes) throw tooLarge();
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.byteLength > LIMITS.maxGuideBytes) throw tooLarge();
      if (!isPdf(bytes)) {
        throw new LatchError('VALIDATION', 'That file is not a PDF. Upload the guide as a PDF, or paste its text.');
      }
      await store.putGuide(tenantId, connection.id, { kind: 'pdf', base64: toBase64(bytes), bytes: bytes.byteLength, uploadedAt });
      return c.json({ connectionId: connection.id, kind: 'pdf', bytes: bytes.byteLength }, 201);
    }
    if (contentType === 'application/json') {
      const { text } = await readJson(c, z.object({ text: boundedText(LIMITS.maxGuideBytes, 'The companion guide') }));
      const bytes = new TextEncoder().encode(text).byteLength;
      await store.putGuide(tenantId, connection.id, { kind: 'text', text, bytes, uploadedAt });
      return c.json({ connectionId: connection.id, kind: 'text', bytes }, 201);
    }
    throw new LatchError('VALIDATION', 'Send the guide as a PDF (application/pdf) or as JSON { "text": "…" }.', { status: 415 });
  });

  // ── Maps (register the declarative map; default to the 214 map) ──────────────
  app.post('/v1/connections/:id/maps', (c) =>
    idempotent(c, async () => {
      const store = c.get('store');
      const tenantId = c.get('tenantId');
      const connection = await store.getConnection(tenantId, c.req.param('id'));
      if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');

      const body = await readJson(c, z.object({ rules: mapArtifactSchema.optional() }).default({}));
      const def = transactionSetDef(connection.transactionSet);
      let artifact: MapArtifact;
      if (body.rules) {
        artifact = body.rules;
      } else if (def) {
        artifact = def.defaultMap; // hand-authored stand-in (AI mapgen needs the key)
      } else {
        throw new LatchError(
          'UNSUPPORTED',
          `No default map for ${connection.transactionSet} (supported: ${SUPPORTED_TRANSACTION_SETS}); provide an explicit map in "rules".`,
        );
      }

      if (artifact.direction !== connection.direction) {
        throw new LatchError(
          'VALIDATION',
          `Map direction (${artifact.direction}) must match the connection direction (${connection.direction}).`,
        );
      }

      const record = await store.createMap(tenantId, {
        connectionId: connection.id,
        transactionSet: connection.transactionSet,
        direction: artifact.direction,
        canonicalVersion: artifact.canonicalVersion,
        compiledHash: computeCompiledHash(artifact),
        artifact,
      });
      return { status: 201, body: record };
    }),
  );

  // ── Generate a map from the guide + samples (build-time AI) ──────────────────
  app.post('/v1/connections/:id/generate-map', (c) =>
    idempotent(c, async () => {
      const store = c.get('store');
      const tenantId = c.get('tenantId');
      const llm = c.get('llm');
      const connection = await store.getConnection(tenantId, c.req.param('id'));
      if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
      if (!llm) {
        throw new LatchError(
          'UNSUPPORTED',
          'AI map generation needs ANTHROPIC_API_KEY; register an explicit map instead.',
        );
      }
      const def = transactionSetDef(connection.transactionSet);
      if (!def) {
        throw new LatchError(
          'UNSUPPORTED',
          `Generation for ${connection.transactionSet} is not supported yet (supported: ${SUPPORTED_TRANSACTION_SETS}).`,
        );
      }
      const samples = await store.getSamples(tenantId, connection.id);
      if (samples.length === 0) {
        throw new LatchError('VALIDATION', 'Upload sample EDI before generating a map.');
      }
      const body = await readJson(
        c,
        z.object({ guideText: boundedText(LIMITS.maxGuideBytes, 'The companion guide').optional() }).default({}),
      );

      // The guide: text sent with this request wins; otherwise whatever was uploaded.
      const stored = body.guideText ? null : await store.getGuide(tenantId, connection.id);
      const guideText = body.guideText ?? (stored?.kind === 'text' ? stored.text : undefined);
      const { spec, lowConfidence } = await ingestSpec(llm, {
        transactionSet: connection.transactionSet,
        x12Version: connection.x12Version,
        ...(guideText ? { guideText } : {}),
        ...(stored?.kind === 'pdf' ? { guidePdfBase64: stored.base64 } : {}),
        samples,
      });
      // Keep what was learned: the spec decides what certification must cover (docs/07).
      await store.putConnectionSpec(tenantId, connection.id, spec);
      const artifact = await generateMap(llm, spec, {
        direction: connection.direction,
        canonicalVersion: '1',
        recordKind: def.recordKind,
      });
      const record = await store.createMap(tenantId, {
        connectionId: connection.id,
        transactionSet: connection.transactionSet,
        direction: artifact.direction,
        canonicalVersion: artifact.canonicalVersion,
        compiledHash: artifact.compiledHash ?? computeCompiledHash(artifact),
        artifact,
      });
      c.get('log').info('map generated', { connectionId: connection.id, mapId: record.id, lowConfidence });
      return { status: 201, body: { ...record, lowConfidence } };
    }),
  );

  // What Latch learned from this connection's guide + samples (null until a map is generated).
  app.get('/v1/connections/:id/spec', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    const spec = await store.getConnectionSpec(tenantId, connection.id);
    if (!spec) throw new LatchError('NOT_FOUND', 'No spec yet — generate a map from the guide and samples first.');
    return c.json(spec);
  });

  // ── Certify (the Proof) ──────────────────────────────────────────────────────
  app.post('/v1/maps/:id/certify', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const mapId = c.req.param('id');

    const record = await store.getMap(tenantId, mapId);
    if (!record) throw new LatchError('NOT_FOUND', 'Map not found');
    const artifact = await store.getMapArtifact(tenantId, mapId);
    if (!artifact) throw new LatchError('INTERNAL', 'Map artifact missing');

    const def = transactionSetDef(record.transactionSet);
    if (!def) {
      throw new LatchError(
        'UNSUPPORTED',
        `Corpus synthesis for ${record.transactionSet} is not supported yet (supported: ${SUPPORTED_TRANSACTION_SETS}).`,
      );
    }
    const samples = await loadSamples(store, tenantId, record.connectionId);
    if (samples.length === 0) {
      throw new LatchError('VALIDATION', 'Upload at least one sample EDI file before certifying.');
    }

    // Every sample is a golden record; each needs a confirmed expected output (docs/07).
    // With a spec, coverage is the partner's own rules; without one, the set's reference corpus.
    const spec = await store.getConnectionSpec(tenantId, record.connectionId);
    const corpus = connectionCorpus(def, samples, spec);
    const result = certify(artifact, corpus);

    const cert = await store.createCertification(tenantId, {
      mapId,
      connectionId: record.connectionId,
      result,
    });
    await store.updateMap(tenantId, mapId, {
      latestCertId: cert.id,
      ...(result.passed ? { status: 'certified' as const } : {}),
    });

    // The Spec Library accretes on every PASSING cert — each pass is independent proof that
    // this spec works (docs/04 the moat). Best-effort: never fail the cert on a library hiccup.
    if (result.passed) {
      try {
        const connection = await store.getConnection(tenantId, record.connectionId);
        if (connection) {
          await store.accreteSpecLibrary(tenantId, {
            partnerSignature: `${tenantId}::${connection.partnerId}`,
            transactionSet: record.transactionSet,
            x12Version: artifact.x12Version,
            spec: artifact,
          });
        }
      } catch (err) {
        c.get('log').error('spec-library accretion failed (non-fatal)', { error: String(err) });
      }
    }

    c.get('log').info('certification complete', { mapId, certId: cert.id, passed: result.passed });
    return c.json(cert, result.passed ? 200 : 422);
  });

  // ── Review + confirm what each sample means (the forward-oracle anchors) ─────
  // The map's reading of every uploaded sample, for the operator to check once. Until a
  // sample is confirmed the map cannot certify: without an independent expectation the
  // engine could only grade the map against its own interpretation (docs/07).
  app.get('/v1/maps/:id/samples', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const mapId = c.req.param('id');
    const record = await store.getMap(tenantId, mapId);
    if (!record) throw new LatchError('NOT_FOUND', 'Map not found');
    const artifact = await store.getMapArtifact(tenantId, mapId);
    if (!artifact) throw new LatchError('INTERNAL', 'Map artifact missing');
    const def = transactionSetDef(record.transactionSet);

    const samples = await loadSamples(store, tenantId, record.connectionId);
    return c.json({
      mapId,
      connectionId: record.connectionId,
      samples: samples.map((s, i) => {
        const outcome = processInbound(s.input, artifact);
        const reading = outcome.canonical ? outcome.canonical.map(stripRaw) : null;
        const confirmedBy = s.expected ? 'operator' : def && s.input === def.referenceFixture ? 'reference' : null;
        return {
          index: i + 1,
          hash: s.hash,
          confirmedBy,
          ...(s.confirmedAt ? { confirmedAt: s.confirmedAt } : {}),
          ...(s.expected ? { expected: s.expected } : {}),
          // What THIS map reads the sample as — the thing to check and confirm.
          reading,
          ...(outcome.error ? { error: outcome.error } : {}),
        };
      }),
    });
  });

  app.post('/v1/connections/:id/samples/:hash/confirm', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    const hash = c.req.param('hash');
    const samples = await loadSamples(store, tenantId, connection.id);
    if (!samples.some((s) => s.hash === hash)) {
      throw new LatchError('NOT_FOUND', 'No uploaded sample matches that hash for this connection.');
    }
    // The caller sends back exactly what was reviewed (optionally corrected), so what gets
    // locked is what a person saw — never something re-derived from the map at confirm time.
    const { expected } = await readJson(
      c,
      z.object({ expected: z.array(canonicalRecordSchema).min(1, 'Confirm at least one expected record') }),
    );
    const confirmedAt = Date.now();
    await store.putSampleAnchor(tenantId, connection.id, hash, { expected, confirmedAt });
    c.get('log').info('sample confirmed', { connectionId: connection.id, sampleHash: hash });
    return c.json({ connectionId: connection.id, hash, confirmedBy: 'operator', confirmedAt });
  });

  // The accreting Spec Library — proven specs available for reuse (the network moat).
  app.get('/v1/spec-library', async (c) => {
    const { transactionSet } = c.req.query();
    return c.json(
      await c.get('store').listSpecLibrary(c.get('tenantId'), {
        ...(transactionSet ? { transactionSet } : {}),
      }),
    );
  });
  app.get('/v1/spec-library/:id', async (c) => {
    const spec = await c.get('store').getSpecLibrarySpec(c.get('tenantId'), c.req.param('id'));
    if (!spec) throw new LatchError('NOT_FOUND', 'Spec not found');
    return c.json(spec);
  });

  app.get('/v1/certifications/:id', async (c) => {
    const cert = await c.get('store').getCertification(c.get('tenantId'), c.req.param('id'));
    if (!cert) throw new LatchError('NOT_FOUND', 'Certification not found');
    return c.json(cert);
  });

  app.get('/v1/certifications/:id/report', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const cert = await store.getCertification(tenantId, c.req.param('id'));
    if (!cert) throw new LatchError('NOT_FOUND', 'Certification not found');
    const result = await store.getCertificationResult(tenantId, cert.id);
    return c.json({ certification: cert, result });
  });

  // ── Go live (promote a certified map → production) ───────────────────────────
  app.post('/v1/connections/:id/go-live', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');

    const body = await readJson(c, goLiveInput);
    // Choose the map: explicit, else the connection's most recently certified map.
    const maps = await store.listMapsByConnection(tenantId, connection.id);
    const chosen = body.mapId
      ? maps.find((m) => m.id === body.mapId)
      : maps.filter((m) => m.status === 'certified').sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!chosen) throw new LatchError('CONFLICT', 'No certified map to promote; certify first.');

    const cert = chosen.latestCertId
      ? await store.getCertification(tenantId, chosen.latestCertId)
      : null;
    if (!cert?.passed) {
      throw new LatchError('CONFLICT', 'That map has not passed certification at the benchmark bar.');
    }

    await store.updateMap(tenantId, chosen.id, { status: 'production' });
    const updated = await store.updateConnection(tenantId, connection.id, {
      status: 'production',
      activeMapId: chosen.id,
    });
    return c.json(updated);
  });

  // ── Live traffic ─────────────────────────────────────────────────────────────
  // Inbound ingest (API/webhook transport; SFTP/AS2 adapters enqueue the same work).
  app.post('/v1/connections/:id/ingest', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    if (connection.status !== 'production' || !connection.activeMapId) {
      throw new LatchError('CONFLICT', 'Connection is not live; certify and go live first.');
    }
    const artifact = await store.getMapArtifact(tenantId, connection.activeMapId);
    if (!artifact) throw new LatchError('INTERNAL', 'Active map artifact missing');

    const { raw } = await readJson(c, z.object({ raw: boundedText(LIMITS.maxIngestBytes, 'The inbound EDI payload') }));
    const result = await ingestInbound(store, tenantId, connection, connection.activeMapId, artifact, raw);
    c.get('log').info('ingest', {
      connectionId: connection.id,
      txnId: result.transaction.id,
      status: result.transaction.status,
      duplicate: result.duplicate,
    });
    return c.json(result, result.duplicate ? 200 : 201);
  });

  app.get('/v1/connections/:id/transactions', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    const limit = Math.min(Number(c.req.query('limit') ?? 100) || 100, 500);
    return c.json(await store.listTransactions(tenantId, connection.id, limit));
  });

  app.get('/v1/transactions/:id', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const txn = await store.getTransaction(tenantId, c.req.param('id'));
    if (!txn) throw new LatchError('NOT_FOUND', 'Transaction not found');
    const canonical = await store.getTransactionCanonical(tenantId, txn.id);
    return c.json({ ...txn, canonical });
  });

  // Replay a stored transaction through the current (or a specified) map — a dry run
  // that recomputes canonical + ack without persisting, for diffing and debugging.
  app.post('/v1/transactions/:id/replay', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const txn = await store.getTransaction(tenantId, c.req.param('id'));
    if (!txn) throw new LatchError('NOT_FOUND', 'Transaction not found');
    const raw = await store.getTransactionRawIn(tenantId, txn.id);
    if (!raw) throw new LatchError('NOT_FOUND', 'Raw inbound for this transaction is unavailable');

    const body = await readJson(c, z.object({ mapId: z.string().optional() }).default({}));
    const connection = await store.getConnection(tenantId, txn.connectionId);
    const mapId = body.mapId ?? connection?.activeMapId ?? txn.mapId;
    if (!mapId) throw new LatchError('CONFLICT', 'No map to replay through.');
    const artifact = await store.getMapArtifact(tenantId, mapId);
    if (!artifact) throw new LatchError('NOT_FOUND', 'Map not found');

    const outcome = processInbound(raw, artifact);
    return c.json({ transactionId: txn.id, mapId, outcome });
  });

  // ── Self-heal (drift) ────────────────────────────────────────────────────────
  app.get('/v1/connections/:id/drift', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const connection = await store.getConnection(tenantId, c.req.param('id'));
    if (!connection) throw new LatchError('NOT_FOUND', 'Connection not found');
    return c.json(await store.listDriftEvents(tenantId, connection.id));
  });

  app.get('/v1/drift/:id', async (c) => {
    const ev = await c.get('store').getDriftEvent(c.get('tenantId'), c.req.param('id'));
    if (!ev) throw new LatchError('NOT_FOUND', 'Drift event not found');
    return c.json(ev);
  });

  app.post('/v1/drift/:id/approve', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const ev = await store.getDriftEvent(tenantId, c.req.param('id'));
    if (!ev) throw new LatchError('NOT_FOUND', 'Drift event not found');
    if (ev.status !== 'awaiting_approval') {
      throw new LatchError('CONFLICT', `Drift event is ${ev.status}, not awaiting approval.`);
    }
    return c.json(await store.updateDriftEvent(tenantId, ev.id, { status: 'applied', resolvedAt: Date.now() }));
  });

  app.post('/v1/drift/:id/dismiss', async (c) => {
    const store = c.get('store');
    const tenantId = c.get('tenantId');
    const ev = await store.getDriftEvent(tenantId, c.req.param('id'));
    if (!ev) throw new LatchError('NOT_FOUND', 'Drift event not found');
    if (ev.status === 'applied' || ev.status === 'dismissed' || ev.status === 'auto_applied') {
      throw new LatchError('CONFLICT', `Drift event is already resolved (${ev.status}).`);
    }
    return c.json(await store.updateDriftEvent(tenantId, ev.id, { status: 'dismissed', resolvedAt: Date.now() }));
  });

  // ── Bilateral handshake (HSP, docs/05 / M6) ────────────────────────────────
  // Drive two HandshakeDOs through HELLO→…→ATTEST→ACTIVATE to a co-signed manifest. Each
  // party references a registered, certified map and the golden EDI samples it will send
  // (the product's own input — partner samples). The manifest is the cryptographic proof
  // that replaces the human cert round-trip; it lives in the initiator DO (GET below).
  const handshakePartyInput = z.object({
    org: z.string().regex(ORG_RE, 'org must be a slug'),
    tenantId: z.string().regex(ORG_RE).optional(),
    mapId: boundedText(256, 'mapId'),
    set: boundedText(16, 'transaction set'),
    cases: z
      .array(z.object({ name: boundedText(128, 'case name'), input: boundedText(LIMITS.maxSampleBytes, 'golden case input') }))
      .min(1)
      .max(LIMITS.maxSamples),
  });
  const handshakeBilateralInput = z.object({
    sessionId: z
      .string()
      .regex(/^[a-zA-Z0-9_:-]{1,128}$/)
      .optional(),
    canonicalVersion: boundedText(16, 'canonical version').default('1'),
    initiator: handshakePartyInput,
    responder: handshakePartyInput,
  });

  app.post('/v1/handshake/bilateral', async (c) => {
    if (!c.env.HANDSHAKE_DO) {
      throw new LatchError('INTERNAL', 'Handshake runtime is only available on the Workers deployment.');
    }
    const store = c.get('store');
    const defaultTenant = c.get('tenantId');
    const body = await readJson(c, handshakeBilateralInput);

    // Build each side's seed: load its certified map and compute its intended canonical for the
    // sets it sends (buildGoldenFlow), so co-cert compares like-for-like.
    const buildSeed = async (
      role: 'initiator' | 'responder',
      party: z.infer<typeof handshakePartyInput>,
      peerSet: string,
    ): Promise<{ seed: HostSeed; tenantId: string }> => {
      const tenantId = party.tenantId ?? defaultTenant;
      const map = await store.getMapArtifact(tenantId, party.mapId);
      if (!map) throw new LatchError('NOT_FOUND', `Map ${party.mapId} not found for ${role}`);
      const seed: HostSeed = {
        role,
        org: party.org,
        keyId: `${party.org}-key`,
        latchVersion: '1.0',
        canonicalVersions: [body.canonicalVersion],
        sets: [party.set],
        connectivity: ['as2'],
        sends: [party.set],
        receives: [peerSet],
        golden: { [party.set]: buildGoldenFlow(map, party.set, party.cases) },
        mapDigest: map.compiledHash ?? `digest-${party.org}`,
        commitments: {},
      };
      return { seed, tenantId };
    };

    const init = await buildSeed('initiator', body.initiator, body.responder.set);
    const resp = await buildSeed('responder', body.responder, body.initiator.set);
    const sessionId = body.sessionId ?? newId('handshake');

    const ns = c.env.HANDSHAKE_DO;
    const initPeer = new DurableObjectPeer(ns.get(ns.idFromName(`${sessionId}:initiator`)), {
      tenantId: init.tenantId,
      mapId: body.initiator.mapId,
    });
    const respPeer = new DurableObjectPeer(ns.get(ns.idFromName(`${sessionId}:responder`)), {
      tenantId: resp.tenantId,
      mapId: body.responder.mapId,
    });

    const out = await orchestrateBilateral(initPeer, respPeer, init.seed, resp.seed, sessionId);
    return c.json(
      {
        sessionId,
        ok: out.ok,
        initiatorStatus: out.initiatorStatus,
        responderStatus: out.responderStatus,
        signedManifest: out.signedManifest,
        ...(out.error ? { error: out.error } : {}),
      },
      out.ok ? 200 : 422,
    );
  });

  app.get('/v1/handshake/:sessionId', async (c) => {
    if (!c.env.HANDSHAKE_DO) {
      throw new LatchError('INTERNAL', 'Handshake runtime is only available on the Workers deployment.');
    }
    const sessionId = c.req.param('sessionId');
    const ns = c.env.HANDSHAKE_DO;
    const res = await ns.get(ns.idFromName(`${sessionId}:initiator`)).fetch('https://handshake.internal/state');
    if (!res.ok) throw new LatchError('NOT_FOUND', 'No such handshake session');
    return c.json((await res.json()) as Record<string, unknown>);
  });

  return app;
}

