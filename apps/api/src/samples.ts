// A connection's samples as golden records (docs/07). One place builds the corpus that
// certifies a map — used by `certify` and by self-heal's shadow re-certification — so both
// grade against every uploaded sample and its operator-confirmed expected output.

import {
  buildConnectionCorpus,
  buildSpecCorpus,
  coverageFromSpec,
  referenceExpectation,
  type GoldenCorpus,
} from '@latch/verify';
import type { LatchSpec } from '@latch/spec';
import type { CanonicalRecord } from '@latch/canonical';
import type { Store } from './store/store';
import type { TransactionSetDef } from './transaction-sets';

/** SHA-256 (hex) of a sample's text: the key a confirmation is locked to. */
export async function sampleHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ConnectionSample {
  hash: string;
  input: string;
  /** Present once an operator has confirmed what this sample means. */
  expected?: CanonicalRecord[];
  confirmedAt?: number;
}

/** The connection's samples (trimmed, de-duplicated) joined with their confirmations. */
export async function loadSamples(store: Store, tenantId: string, connectionId: string): Promise<ConnectionSample[]> {
  const [raw, anchors] = await Promise.all([
    store.getSamples(tenantId, connectionId),
    store.getSampleAnchors(tenantId, connectionId),
  ]);
  const seen = new Set<string>();
  const out: ConnectionSample[] = [];
  for (const text of raw) {
    const input = text.trim();
    const hash = await sampleHash(input);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const anchor = Object.prototype.hasOwnProperty.call(anchors, hash) ? anchors[hash] : undefined;
    out.push({ hash, input, ...(anchor ? { expected: anchor.expected, confirmedAt: anchor.confirmedAt } : {}) });
  }
  return out;
}

/** A spec can drive certification only if it actually names what must be covered. An empty
 *  or hollow spec would make every coverage score trivially 100%, so it is not trusted. */
export function specIsUsable(spec: LatchSpec | null): spec is LatchSpec {
  return spec !== null && coverageFromSpec(spec).requiredSegments.length > 0;
}

/**
 * The golden corpus for a connection. Once the partner's guide has been read into a usable
 * spec, coverage and synthetic cases come from THAT spec and the partner's own samples.
 * Otherwise (a hand-registered map, or a hollow spec) the set's standard reference corpus
 * supplies coverage. Either way every sample needs a confirmed expectation; the built-in one
 * applies only to the byte-identical reference fixture.
 */
export function connectionCorpus(
  def: TransactionSetDef,
  samples: ConnectionSample[],
  spec: LatchSpec | null = null,
): GoldenCorpus {
  if (!specIsUsable(spec)) {
    return buildConnectionCorpus(
      def.buildCorpus,
      def.referenceFixture,
      samples.map((s) => ({ input: s.input, ...(s.expected ? { expectedCanonical: s.expected } : {}) })),
    );
  }
  const builtIn = referenceExpectation(def.buildCorpus, def.referenceFixture);
  return buildSpecCorpus(
    spec,
    samples.map((s) => {
      const expected = s.expected ?? (s.input === def.referenceFixture ? builtIn : undefined);
      return { input: s.input, ...(expected ? { expectedCanonical: expected } : {}) };
    }),
  );
}
