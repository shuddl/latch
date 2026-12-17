import { describe, it, expect } from 'vitest';
import {
  MAP_214_STATUSEVENT,
  MAP_990_TENDERRESPONSE,
  MAP_204_TENDER,
  toCanonical,
  type MapArtifact,
} from '@latch/transform';
import { createEdiCore } from '@latch/edi-core';
import type { CanonicalRecord } from '@latch/canonical';
import { buildSpecCorpus, certify, coverageFromSpec, REFERENCE_FIXTURES, type SpecShape } from './index';

const edi = createEdiCore();
/** What an operator would review and confirm: the (correct) map's reading of the sample. */
function reading(map: MapArtifact, input: string): CanonicalRecord[] {
  const parsed = edi.parse(input);
  if (!parsed.ok) throw new Error('sample did not parse');
  const out = toCanonical(map, parsed.value);
  if (!out.ok) throw new Error(`sample did not transform: ${out.errors.map((e) => e.message).join('; ')}`);
  return out.value;
}
const clone = (map: MapArtifact): MapArtifact => {
  const copy = JSON.parse(JSON.stringify(map)) as MapArtifact;
  delete (copy as { compiledHash?: string }).compiledHash;
  return copy;
};

// A partner 214 that is not the repo fixture: one status loop, status X1.
const PARTNER_214 = REFERENCE_FIXTURES['214']!.replace('0510938', '7777001').replace('MEMPHIS*TN', 'CHICAGO*IL');
// What this partner's guide says about their 214s.
const SPEC_214: SpecShape = {
  transactionSet: '214',
  segments: [
    { tag: 'ST', required: true, elements: [] },
    { tag: 'B10', required: true, elements: [{ position: 2 }] },
    { tag: 'L11', required: false, maxUse: 5, elements: [{ position: 2, qualifierCodes: ['BM'] }] },
    { tag: 'LX', required: true, maxUse: 99, elements: [{ position: 1 }] },
    { tag: 'AT7', required: true, elements: [{ position: 1, qualifierCodes: ['X1', 'AF', 'D1'] }] },
    { tag: 'MS1', required: false, elements: [{ position: 1 }] },
    { tag: 'SE', required: true, elements: [] },
  ],
  loops: [{ anchor: 'LX', segments: ['AT7', 'MS1', 'MS2'] }],
};

const PARTNER_990 = REFERENCE_FIXTURES['990']!.replace('SHIP78001', 'LOAD55501');
const SPEC_990: SpecShape = {
  transactionSet: '990',
  segments: [{ tag: 'B1', required: true, elements: [{ position: 2 }, { position: 4, qualifierCodes: ['A', 'D'] }] }],
};

describe('coverageFromSpec', () => {
  it('takes required segments, qualifier codes and loop shapes from the spec, never the envelope', () => {
    const coverage = coverageFromSpec(SPEC_214);
    expect(coverage.requiredSegments).toEqual(['B10', 'LX', 'AT7']);
    expect(coverage.qualifiers).toEqual([
      { tag: 'L11', element: 2, codes: ['BM'] },
      { tag: 'AT7', element: 1, codes: ['X1', 'AF', 'D1'] },
    ]);
    expect(coverage.loops.schema.map((l) => l.start)).toEqual(['LX']); // L11 repeats but is not a loop
    expect(coverage.loops.shapes).toEqual([1, 2]);
  });

  it('declares no loop shapes when the spec has no repeating segment', () => {
    expect(coverageFromSpec(SPEC_990).loops).toEqual({ schema: [], shapes: [] });
  });
});

describe('buildSpecCorpus', () => {
  const corpus214 = () =>
    buildSpecCorpus(SPEC_214, [{ input: PARTNER_214, expectedCanonical: reading(MAP_214_STATUSEVENT, PARTNER_214) }]);

  it('contains only the partner samples and cases derived from them — no template records', () => {
    const corpus = corpus214();
    expect(corpus.records.map((r) => r.name)).toEqual([
      'sample 1',
      'synthetic: AT7-01 = AF',
      'synthetic: AT7-01 = D1',
      'synthetic: LX loop ×2',
      'malformed: not EDI at all',
      'malformed: truncated interchange header',
      "malformed: the partner's own file with a wrong segment count",
    ]);
    expect(corpus.records.some((r) => r.name.startsWith('reference'))).toBe(false);
    // Every synthesized valid case is the partner's own file with one thing changed.
    const af = corpus.records.find((r) => r.name.endsWith('= AF'))!;
    expect(af.input).toContain('B10*4938294*7777001*SCAC');
    expect(af.input).toContain('AT7*AF*');
    const twice = corpus.records.find((r) => r.name.includes('×2'))!;
    // One real repetition (LX + AT7 + MS1) repeated; the L11 before the loop is not.
    expect(twice.input).toContain('~L11*BOL12345*BM~LX*1~AT7*X1*NS***20260618*1300*LT~MS1*CHICAGO*IL*US~LX*1~AT7*X1*NS***20260618*1300*LT~MS1*CHICAGO*IL*US~SE*10*0001~');
    expect(twice.input.match(/~L11\*/g)).toHaveLength(1);
  });

  it('is deterministic: same spec + samples → the same corpus', () => {
    expect(JSON.stringify(corpus214())).toBe(JSON.stringify(corpus214()));
  });

  it('a correct map certifies against the partner-specific corpus', () => {
    const result = certify(MAP_214_STATUSEVENT, corpus214());
    expect(result.shortfalls).toEqual([]);
    expect(result.passed).toBe(true);
    expect(result.dimensions['qualifierCoverage']!.value).toBe(1);
    expect(result.dimensions['loopCoverage']!.value).toBe(1);
    expect(result.dimensions['adversarialGraceful']!.value).toBe(1);
  });

  it('an unconfirmed sample still blocks certification', () => {
    const result = certify(MAP_214_STATUSEVENT, buildSpecCorpus(SPEC_214, [{ input: PARTNER_214 }]));
    expect(result.passed).toBe(false);
    expect(result.records[0]!.unconfirmed).toBe(true);
  });

  it('reports a code the guide names that no sample can exercise, instead of passing quietly', () => {
    const spec: SpecShape = {
      ...SPEC_214,
      segments: [...SPEC_214.segments, { tag: 'K1', required: false, elements: [{ position: 1, qualifierCodes: ['ZZ'] }] }],
    };
    const result = certify(
      MAP_214_STATUSEVENT,
      buildSpecCorpus(spec, [{ input: PARTNER_214, expectedCanonical: reading(MAP_214_STATUSEVENT, PARTNER_214) }]),
    );
    expect(result.passed).toBe(false);
    expect(result.shortfalls).toContain('Qualifier K1_1=ZZ is never exercised');
  });
});

describe('the spec-driven corpus fails wrong maps', () => {
  it('a map that cannot read a code the guide names (990 decline) fails on the synthesized case', () => {
    const expected = reading(MAP_990_TENDERRESPONSE, PARTNER_990); // sample is an accept
    const acceptOnly = clone(MAP_990_TENDERRESPONSE);
    const decision = acceptOnly.rules.find((r) => r.kind === 'codemap' && r.path === 'decision');
    if (decision?.kind !== 'codemap') throw new Error('decision rule missing');
    decision.table = { A: 'accept' }; // forgot "D" → decline

    const corpus = buildSpecCorpus(SPEC_990, [{ input: PARTNER_990, expectedCanonical: expected }]);
    expect(certify(MAP_990_TENDERRESPONSE, corpus).passed).toBe(true); // the correct map passes
    const result = certify(acceptOnly, corpus);
    expect(result.passed).toBe(false);
    // The partner's own sample still reads fine — only the synthesized decline exposes it.
    expect(result.records[0]!.forwardMatch).toBe(true);
    expect(result.shortfalls.some((s) => s.startsWith('synthetic: B1-04 = D'))).toBe(true);
  });

  it('a map that reads the wrong element fails on the confirmed sample', () => {
    const expected = reading(MAP_214_STATUSEVENT, PARTNER_214);
    const wrong = clone(MAP_214_STATUSEVENT);
    const city = wrong.rules.find((r) => r.kind === 'element' && r.path === 'location.city');
    if (city?.kind !== 'element') throw new Error('city rule missing');
    city.source.element = 2;
    const result = certify(wrong, buildSpecCorpus(SPEC_214, [{ input: PARTNER_214, expectedCanonical: expected }]));
    expect(result.passed).toBe(false);
    expect(result.records[0]!.forwardMatch).toBe(false);
  });

  it('a map that drops a stop type the guide names (204 delivery) fails', () => {
    const sample = REFERENCE_FIXTURES['204']!.replace('SHIPABC123', 'LOAD900100');
    const expected = reading(MAP_204_TENDER, sample);
    const spec: SpecShape = {
      transactionSet: '204',
      segments: [
        { tag: 'B2', required: true, elements: [{ position: 4 }] },
        { tag: 'S5', required: true, maxUse: 999, elements: [{ position: 2, qualifierCodes: ['CL', 'CU'] }] },
        { tag: 'N1', required: true, elements: [{ position: 1, qualifierCodes: ['SH', 'CN'] }] },
      ],
      loops: [{ anchor: 'S5', segments: ['N1', 'N3', 'N4', 'G62', 'AT8'] }],
    };
    const corpus = buildSpecCorpus(spec, [{ input: sample, expectedCanonical: expected }]);
    expect(certify(MAP_204_TENDER, corpus).shortfalls).toEqual([]);

    const pickupOnly = JSON.parse(
      JSON.stringify(MAP_204_TENDER).replace(',"CU":"delivery","UL":"delivery","PU":"delivery"', ''),
    ) as MapArtifact;
    delete (pickupOnly as { compiledHash?: string }).compiledHash;
    expect(JSON.stringify(pickupOnly)).not.toContain('"CU"');
    expect(certify(pickupOnly, corpus).passed).toBe(false);
  });
});
