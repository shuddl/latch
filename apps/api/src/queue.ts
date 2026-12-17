// The txn-ingest queue consumer (docs/04). Delivery is at-least-once, so every outcome is
// explicit and nothing is ever silently dropped:
//   - processed (or a duplicate of something already processed) → ack
//   - can never succeed (malformed body, unknown connection, no live map) → dead-letter + ack
//   - transient failure (storage/network) → retry; the platform dead-letters after max_retries
// Redelivery is safe: `ingestInbound` de-duplicates on the interchange control numbers.

import { z } from 'zod';
import { ingestInbound } from './ingest';
import type { Env } from './env';
import type { Store } from './store/store';

export const inboundMessageSchema = z.object({
  tenantId: z.string().min(1),
  connectionId: z.string().min(1),
  raw: z.string().min(1),
});
export type InboundMessage = z.infer<typeof inboundMessageSchema>;

/** What lands on the dead-letter queue: the original body plus why it could not be processed. */
export interface DeadLetter {
  reason: string;
  messageId: string;
  body: unknown;
}

export async function handleIngestBatch(
  batch: MessageBatch<unknown>,
  env: Pick<Env, 'TXN_DLQ'>,
  store: Store,
): Promise<void> {
  for (const msg of batch.messages) {
    const deadLetter = async (reason: string): Promise<void> => {
      const letter: DeadLetter = { reason, messageId: msg.id, body: msg.body };
      await env.TXN_DLQ.send(letter);
      console.error(JSON.stringify({ msg: 'inbound message dead-lettered', id: msg.id, reason }));
      msg.ack();
    };
    try {
      const parsed = inboundMessageSchema.safeParse(msg.body);
      if (!parsed.success) {
        await deadLetter('Message is not a valid inbound envelope (tenantId, connectionId, raw).');
        continue;
      }
      const { tenantId, connectionId, raw } = parsed.data;
      const connection = await store.getConnection(tenantId, connectionId);
      if (!connection) {
        await deadLetter('The connection this file was sent to does not exist.');
        continue;
      }
      if (connection.status !== 'production' || !connection.activeMapId) {
        await deadLetter('The connection is not live, so there is no certified map to read this file with.');
        continue;
      }
      const artifact = await store.getMapArtifact(tenantId, connection.activeMapId);
      if (!artifact) {
        await deadLetter('The connection\'s active map could not be loaded.');
        continue;
      }
      await ingestInbound(store, tenantId, connection, connection.activeMapId, artifact, raw);
      msg.ack();
    } catch (err) {
      console.error(JSON.stringify({ msg: 'queue processing failed; will retry', id: msg.id, error: String(err) }));
      msg.retry();
    }
  }
}
