// Runs one regression case end to end with a given model client and scores it with the
// real Verification Engine. Two verdicts per case:
//   certifies      — the generated map passes the benchmark bar when its own reading of the
//                    sample is confirmed (what a user confirming on screen would get);
//   matchesTruth   — it ALSO passes when graded against the hand-verified reading.

import { createEdiCore } from '@latch/edi-core';
import type { CanonicalRecord } from '@latch/canonical';
import { toCanonical, type MapArtifact } from '@latch/transform';
import { ingestSpec } from '@latch/spec';
import { buildSpecCorpus, certify, coverageFromSpec } from '@latch/verify';
import type { LlmClient } from '@latch/shared';
import { generateMap } from '../src/generate';
import type { EvalCase } from './cases';

export interface CaseScore {
  name: string;
  transactionSet: string;
  certifies: boolean;
  matchesTruth: boolean;
  /** Why it fell short, in the engine's own words (empty when both verdicts pass). */
  shortfalls: string[];
  lowConfidence: number;
}

const edi = createEdiCore();

function reading(map: MapArtifact, sample: string): CanonicalRecord[] | null {
  const parsed = edi.parse(sample);
  if (!parsed.ok) return null;
  const out = toCanonical(map, parsed.value);
  return out.ok ? out.value : null;
}

export async function runCase(client: LlmClient, c: EvalCase): Promise<CaseScore> {
  const base = { name: c.name, transactionSet: c.transactionSet };
  try {
    const { spec, lowConfidence } = await ingestSpec(client, {
      transactionSet: c.transactionSet,
      x12Version: c.truthMap.x12Version,
      guideText: c.guideText,
      samples: [c.sample],
    });
    if (coverageFromSpec(spec).requiredSegments.length === 0) {
      return { ...base, certifies: false, matchesTruth: false, shortfalls: ['the spec names no required segments'], lowConfidence: lowConfidence.length };
    }
    const map = await generateMap(client, spec, {
      direction: 'inbound',
      canonicalVersion: '1',
      recordKind: c.truthMap.recordKind,
    });

    const own = reading(map, c.sample);
    const truth = reading(c.truthMap, c.sample);
    if (!truth) throw new Error('the truth map cannot read its own sample');
    const score = (expected: CanonicalRecord[] | null) =>
      expected ? certify(map, buildSpecCorpus(spec, [{ input: c.sample, expectedCanonical: expected }])) : null;
    const self = score(own);
    const strict = score(truth);
    return {
      ...base,
      certifies: self?.passed ?? false,
      matchesTruth: strict?.passed ?? false,
      shortfalls: strict?.passed ? [] : (strict?.shortfalls ?? self?.shortfalls ?? ['the generated map could not read the sample']),
      lowConfidence: lowConfidence.length,
    };
  } catch (e) {
    return { ...base, certifies: false, matchesTruth: false, shortfalls: [e instanceof Error ? e.message : String(e)], lowConfidence: 0 };
  }
}

export interface Scoreboard {
  model: string;
  cases: number;
  certifyRate: number;
  truthRate: number;
  results: CaseScore[];
}

export async function runAll(client: LlmClient, cases: EvalCase[], model: string): Promise<Scoreboard> {
  const results: CaseScore[] = [];
  for (const c of cases) results.push(await runCase(client, c)); // sequential: stays under rate limits
  const rate = (pick: (r: CaseScore) => boolean) => results.filter(pick).length / results.length;
  return { model, cases: results.length, certifyRate: rate((r) => r.certifies), truthRate: rate((r) => r.matchesTruth), results };
}

/**
 * A stand-in model that answers perfectly: a spec built from the sample's own segments and
 * the hand-verified rules. It proves the harness itself (a perfect model scores 100%), and
 * lets a deliberately broken variant prove the harness can fail.
 */
export function perfectModel(cases: EvalCase[], breakSet?: string): LlmClient {
  return {
    extractJson: async ({ system, user }) => {
      const set = /Transaction set: (\d{3})|"transactionSet":\s*"(\d{3})"/.exec(user);
      const c = cases.find((x) => x.transactionSet === (set?.[1] ?? set?.[2]));
      if (!c) throw new Error('stand-in model: unknown document type');
      if (system.includes('transform rules')) {
        if (c.transactionSet !== breakSet) return c.truthMap.rules;
        // Broken on purpose: drop the first element rule, so a field goes unread.
        const i = c.truthMap.rules.findIndex((r) => r.kind === 'element');
        return c.truthMap.rules.filter((_, k) => k !== i);
      }
      const parsed = edi.parse(c.sample);
      if (!parsed.ok) throw new Error('stand-in model: sample did not parse');
      const tags = [...new Set(parsed.value.segments.map((s) => s.tag))].filter(
        (t) => !['ISA', 'GS', 'ST', 'SE', 'GE', 'IEA'].includes(t),
      );
      return {
        transactionSet: c.transactionSet,
        x12Version: c.truthMap.x12Version,
        segments: tags.map((tag) => ({ tag, required: true, elements: [] })),
        loops: [],
        deviations: [],
        confidence: 1,
      };
    },
  };
}
