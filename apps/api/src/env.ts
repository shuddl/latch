// apps/api — runtime bindings + per-request context (docs/04, docs/08).

export interface Env {
  LATCH_DB: D1Database;
  LATCH_KV: KVNamespace;
  LATCH_R2: R2Bucket;
  TXN_INGEST: Queue;
  TXN_EGRESS: Queue;
  /** Inbound messages that can never be processed, with the reason (see queue.ts). */
  TXN_DLQ: Queue;
  RECERT: Queue;
  CONNECTION_DO: DurableObjectNamespace;
  HANDSHAKE_DO: DurableObjectNamespace;
  /** The built web app (apps/web/dist), served for every non-API path. */
  ASSETS: Fetcher;
  LATCH_DEV_DEFAULT_ORG?: string;
  // Per-tenant rate limit (requests per 60s window); falls back to the default when unset/invalid.
  LATCH_RATE_LIMIT?: string;
  // Build/heal-time only (never used in the per-transaction runtime).
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  /** Override the AI endpoint (tests point this at a local stand-in). */
  ANTHROPIC_BASE_URL?: string;
}

import type { Store } from './store/store';
import type { Logger, LlmClient } from '@latch/shared';

export type Variables = {
  tenantId: string;
  requestId: string;
  store: Store;
  log: Logger;
  llm: LlmClient | null;
};

export type AppEnv = { Bindings: Env; Variables: Variables };
