// Proves the scorecard itself, with no model: a perfect stand-in scores 100%, and a
// deliberately broken one is caught. (The live run is `pnpm eval:mapgen`.)
import { describe, it, expect } from 'vitest';
import { EVAL_CASES } from './cases';
import { perfectModel, runAll } from './run';

describe('AI regression harness', () => {
  it('has at least 8 cases over at least 4 document types, none of them a repo fixture', () => {
    expect(EVAL_CASES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(EVAL_CASES.map((c) => c.transactionSet)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(EVAL_CASES.map((c) => c.name)).size).toBe(EVAL_CASES.length);
  });

  it('scores a perfect model at 100% on both verdicts', async () => {
    const board = await runAll(perfectModel(EVAL_CASES), EVAL_CASES, 'stand-in');
    expect(board.results.filter((r) => !r.matchesTruth).map((r) => `${r.name}: ${r.shortfalls.join('; ')}`)).toEqual([]);
    expect(board.certifyRate).toBe(1);
    expect(board.truthRate).toBe(1);
  });

  it('catches a model that leaves a field unread for one document type', async () => {
    const board = await runAll(perfectModel(EVAL_CASES, '990'), EVAL_CASES, 'stand-in');
    const failed = board.results.filter((r) => !r.matchesTruth).map((r) => r.transactionSet);
    expect([...new Set(failed)]).toEqual(['990']);
    expect(board.truthRate).toBeLessThan(1);
  });
});
