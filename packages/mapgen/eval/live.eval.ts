// The live AI regression run: every case against the real model, scored by the real
// Verification Engine. Started by `pnpm eval:mapgen` (scripts/eval-mapgen.mjs), which sets:
//   LATCH_EVAL_KEY      the Anthropic API key (required)
//   LATCH_EVAL_MODEL    optional model override
//   LATCH_EVAL_MODE     "report" (default) | "check" (fail below baseline) | "baseline" (record it)
// Writes eval/last-run.json every time; eval/baseline.json only in "baseline" mode.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import { createAnthropicClient, DEFAULT_ANTHROPIC_MODEL } from '@latch/shared';
import { EVAL_CASES } from './cases';
import { runAll, type Scoreboard } from './run';

const here = (name: string): string => fileURLToPath(new URL(`./${name}`, import.meta.url));
const BASELINE = here('baseline.json');
const LAST_RUN = here('last-run.json');

/** Ten sequential cases, two model calls each, with room for retries. */
const RUN_TIMEOUT_MS = 20 * 60 * 1000;

const pct = (n: number): string => `${Math.round(n * 100)}%`;

it(
  'AI map generation regression set',
  async () => {
    const apiKey = process.env['LATCH_EVAL_KEY'];
    if (!apiKey) throw new Error('No API key was passed to the eval run.');
    const model = process.env['LATCH_EVAL_MODEL'] || DEFAULT_ANTHROPIC_MODEL;
    const mode = process.env['LATCH_EVAL_MODE'] ?? 'report';

    const board = await runAll(createAnthropicClient({ apiKey, model }), EVAL_CASES, model);
    writeFileSync(LAST_RUN, `${JSON.stringify(board, null, 2)}\n`);

    console.log(`\nAI map generation — ${board.cases} cases on ${model}`);
    for (const r of board.results) {
      const mark = r.matchesTruth ? '✓' : r.certifies ? '~' : '✗';
      console.log(
        `  ${mark} ${r.name}${r.matchesTruth ? '' : ` — ${r.shortfalls[0] ?? 'failed'}`}`,
      );
    }
    console.log(
      `  certifies first time: ${pct(board.certifyRate)} · matches the hand-verified reading: ${pct(board.truthRate)}`,
    );
    console.log(
      '  (✓ both · ~ certifies but reads differently from the hand-verified map · ✗ does not certify)\n',
    );

    if (mode === 'baseline') {
      writeFileSync(BASELINE, `${JSON.stringify(board, null, 2)}\n`);
      console.log(`baseline recorded → ${BASELINE}`);
      return;
    }
    if (mode === 'check') {
      if (!existsSync(BASELINE)) {
        throw new Error(
          'No baseline has been recorded yet. Run `pnpm eval:mapgen --baseline` once with the API key.',
        );
      }
      const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Scoreboard;
      // Fail the regressing members by name, never just an aggregate.
      const regressed = board.results
        .filter(
          (r) => !r.matchesTruth && baseline.results.find((b) => b.name === r.name)?.matchesTruth,
        )
        .map((r) => r.name);
      expect(regressed, 'cases that passed in the baseline and fail now').toEqual([]);
      expect(board.truthRate).toBeGreaterThanOrEqual(baseline.truthRate);
      expect(board.certifyRate).toBeGreaterThanOrEqual(baseline.certifyRate);
    }
  },
  RUN_TIMEOUT_MS,
);
