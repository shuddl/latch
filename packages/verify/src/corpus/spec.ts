// The spec-driven golden corpus (docs/07 "Golden Record Synthesis", steps 1–5).
//
// For a connection whose guide has been read into a Latch Spec, certification is graded
// against THAT partner's rules, not a generic template:
//   - coverage targets (required segments, qualifier codes, loop shapes) come from the spec;
//   - every uploaded sample is a golden record needing an operator-confirmed expectation;
//   - coverage cases the samples do not already exercise are synthesized by mutating the
//     partner's own samples — one per missing qualifier code and loop shape;
//   - malformed cases are derived from the partner's own sample.
//
// Everything here is deterministic. No model is involved: the same spec + samples always
// produce the same corpus. Synthesized cases carry no expected output (nothing independent
// exists to grade them against), so they are judged by the invariant and differential
// oracles — and by whether the map can read them at all, which is what catches a map that
// does not handle a code the guide names.

import { createEdiCore, type EdiInterchange, type EdiSegment } from '@latch/edi-core';
import type { CorpusCoverage, GoldenCorpus, GoldenRecord, QualifierTarget } from '../types';
import type { SampleAnchor } from './connection';

/** The part of a Latch Spec this module reads (structural, so verify does not depend on
 *  the spec package). */
export interface SpecShape {
  transactionSet: string;
  segments: {
    tag: string;
    required: boolean;
    maxUse?: number | undefined;
    elements: { position: number; qualifierCodes?: string[] | undefined }[];
  }[];
  /** Repeating groups: the segment opening each repetition and the segments inside it. */
  loops?: { anchor: string; segments: string[] }[] | undefined;
}

/** Interchange/group/transaction-set envelope segments: checked by the parser, never a
 *  business-coverage target. */
const ENVELOPE_TAGS: ReadonlySet<string> = new Set(['ISA', 'GS', 'ST', 'SE', 'GE', 'IEA']);

/** Repetition counts every repeating segment must be exercised at: once and more than once. */
const LOOP_SHAPE_SINGLE = 1;
const LOOP_SHAPE_REPEATED = 2;

/** A deliberately wrong SE01 segment count for the malformed-count case. */
const WRONG_SEGMENT_COUNT = '99';

const edi = createEdiCore();

function businessSegments(spec: SpecShape): SpecShape['segments'] {
  return spec.segments.filter((s) => !ENVELOPE_TAGS.has(s.tag));
}

/** What certification must cover for this partner, read straight from the spec. */
export function coverageFromSpec(spec: SpecShape): CorpusCoverage {
  const qualifiers: QualifierTarget[] = [];
  for (const seg of businessSegments(spec)) {
    for (const el of seg.elements) {
      if (el.qualifierCodes && el.qualifierCodes.length > 0) {
        qualifiers.push({
          tag: seg.tag,
          element: el.position,
          codes: [...new Set(el.qualifierCodes)],
        });
      }
    }
  }
  const loops = (spec.loops ?? []).filter((l) => !ENVELOPE_TAGS.has(l.anchor));
  return {
    requiredSegments: businessSegments(spec)
      .filter((s) => s.required)
      .map((s) => s.tag),
    qualifiers,
    loops: {
      schema: loops.map((l) => ({ name: l.anchor, start: l.anchor, terminators: ['SE'] })),
      shapes: loops.length > 0 ? [LOOP_SHAPE_SINGLE, LOOP_SHAPE_REPEATED] : [],
    },
  };
}

interface Parsed {
  doc: EdiInterchange;
  stIndex: number;
  seIndex: number;
}

/** Parse a sample that holds exactly one transaction set (what synthesis can mutate). */
function parseSingleSet(input: string): Parsed | null {
  const parsed = edi.parse(input);
  if (!parsed.ok) return null;
  const segs = parsed.value.segments;
  const stIndexes = segs.flatMap((s, i) => (s.tag === 'ST' ? [i] : []));
  if (stIndexes.length !== 1) return null;
  const stIndex = stIndexes[0]!;
  const seIndex = segs.findIndex((s, i) => i > stIndex && s.tag === 'SE');
  if (seIndex < 0) return null;
  return { doc: parsed.value, stIndex, seIndex };
}

/** Rebuild the interchange around a new body, recomputing the SE01 segment count. */
function withBody(p: Parsed, body: EdiSegment[], segmentCount?: string): string {
  const segs = p.doc.segments;
  const se = segs[p.seIndex]!;
  const count = segmentCount ?? String(body.length + 2); // ST + body + SE
  const newSe: EdiSegment = { ...se, elements: [count, ...se.elements.slice(1)] };
  return edi.serialize({
    ...p.doc,
    segments: [...segs.slice(0, p.stIndex + 1), ...body, newSe, ...segs.slice(p.seIndex + 1)],
  });
}

const bodyOf = (p: Parsed): EdiSegment[] => p.doc.segments.slice(p.stIndex + 1, p.seIndex);

/** One repetition of a loop inside a body: [start, end) segment indexes. A repetition is the
 *  anchor plus the following segments that belong to the loop. */
function repetitions(body: EdiSegment[], loop: { anchor: string; segments: string[] }): [number, number][] {
  const members = new Set(loop.segments);
  const out: [number, number][] = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i]!.tag !== loop.anchor) continue;
    let end = i + 1;
    while (end < body.length && body[end]!.tag !== loop.anchor && members.has(body[end]!.tag)) end++;
    out.push([i, end]);
  }
  return out;
}

function setElement(seg: EdiSegment, position: number, value: string): EdiSegment {
  const elements = [...seg.elements];
  while (elements.length < position) elements.push('');
  elements[position - 1] = value;
  return { ...seg, elements };
}

function synthesizeQualifierCases(coverage: CorpusCoverage, parsed: Parsed[]): GoldenRecord[] {
  const out: GoldenRecord[] = [];
  for (const target of coverage.qualifiers) {
    for (const code of target.codes) {
      const seen = parsed.some((p) =>
        bodyOf(p).some((s) => s.tag === target.tag && s.elements[target.element - 1] === code),
      );
      if (seen) continue;
      // Mutate the first sample that carries the segment at all; if none does, the code
      // stays unexercised and certification reports exactly that.
      const host = parsed.find((p) => bodyOf(p).some((s) => s.tag === target.tag));
      if (!host) continue;
      const body = bodyOf(host);
      const at = body.findIndex((s) => s.tag === target.tag);
      const mutated = body.map((s, i) => (i === at ? setElement(s, target.element, code) : s));
      out.push({
        name: `synthetic: ${target.tag}-${String(target.element).padStart(2, '0')} = ${code}`,
        category: 'qualifier',
        input: withBody(host, mutated),
      });
    }
  }
  return out;
}

/** For every loop the guide defines, make sure it is exercised once and repeated — by
 *  repeating (or trimming to) one real repetition taken from the partner's own sample. */
function synthesizeLoopCases(spec: SpecShape, parsed: Parsed[]): GoldenRecord[] {
  const out: GoldenRecord[] = [];
  for (const loop of spec.loops ?? []) {
    if (ENVELOPE_TAGS.has(loop.anchor)) continue;
    const observed = new Set(parsed.map((p) => repetitions(bodyOf(p), loop).length).filter((n) => n > 0));
    const host = parsed.find((p) => repetitions(bodyOf(p), loop).length > 0);
    if (!host) continue; // no sample carries this loop → coverage reports it unexercised
    const body = bodyOf(host);
    const reps = repetitions(body, loop);
    const [firstStart] = reps[0]!;
    const [lastStart, lastEnd] = reps[reps.length - 1]!;
    const one = body.slice(lastStart, lastEnd);
    for (const shape of [LOOP_SHAPE_SINGLE, LOOP_SHAPE_REPEATED]) {
      if (observed.has(shape)) continue;
      // Everything before the first repetition and after the last is kept as it was;
      // segments between repetitions (if any) are dropped along with the repetitions.
      const mutated = [
        ...body.slice(0, firstStart),
        ...Array.from({ length: shape }, () => one).flat(),
        ...body.slice(lastEnd),
      ];
      out.push({ name: `synthetic: ${loop.anchor} loop ×${shape}`, category: 'loop', input: withBody(host, mutated) });
    }
  }
  return out;
}

function adversarialCases(parsed: Parsed[]): GoldenRecord[] {
  const out: GoldenRecord[] = [
    {
      name: 'malformed: not EDI at all',
      category: 'adversarial',
      input: 'this is definitely not an EDI interchange',
      expectGraceful: true,
    },
    {
      name: 'malformed: truncated interchange header',
      category: 'adversarial',
      input: 'ISA*00*too short~GS*XX~ST*000*0001~SE*2*0001~',
      expectGraceful: true,
    },
  ];
  const host = parsed[0];
  if (host) {
    out.push({
      name: "malformed: the partner's own file with a wrong segment count",
      category: 'adversarial',
      input: withBody(host, bodyOf(host), WRONG_SEGMENT_COUNT),
      expectGraceful: true,
    });
  }
  return out;
}

/**
 * Build the corpus that certifies one connection's map from its Latch Spec and samples.
 * No reference/template records are included.
 */
export function buildSpecCorpus(spec: SpecShape, samples: SampleAnchor[]): GoldenCorpus {
  const coverage = coverageFromSpec(spec);
  const sampleRecords: GoldenRecord[] = samples.map((s, i) => ({
    name: `sample ${i + 1}`,
    category: 'valid',
    input: s.input,
    requireAnchor: true,
    ...(s.expectedCanonical ? { expectedCanonical: s.expectedCanonical } : {}),
  }));
  const parsed = samples.flatMap((s) => {
    const p = parseSingleSet(s.input);
    return p ? [p] : [];
  });
  return {
    transactionSet: spec.transactionSet,
    records: [
      ...sampleRecords,
      ...synthesizeQualifierCases(coverage, parsed),
      ...synthesizeLoopCases(spec, parsed),
      ...adversarialCases(parsed),
    ],
    coverage,
  };
}
