#!/usr/bin/env node
// Runs the AI map-generation regression set against the real model. Each run spends a small
// amount on the Anthropic API (about twenty requests), so it never runs as part of `pnpm test`.
//
//   pnpm eval:mapgen              report the pass-rates
//   pnpm eval:mapgen --baseline   also record them as the baseline (commit eval/baseline.json)
//   pnpm eval:mapgen --check      fail if any case regressed against the recorded baseline
//
// Needs the API key in the ANTHROPIC_API_KEY environment variable.

import { spawnSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const mode = args.has('--baseline') ? 'baseline' : args.has('--check') ? 'check' : 'report';

const apiKey = process.env['ANTHROPIC_API_KEY'];
if (!apiKey) {
  console.error(
    'eval:mapgen needs the Anthropic API key in ANTHROPIC_API_KEY.\n' +
      'It measures the real model, so there is nothing to report without it.\n' +
      '(The scorer itself is proven without a key by `pnpm test` — packages/mapgen/eval/harness.test.ts.)',
  );
  process.exit(2);
}

const result = spawnSync(
  'npx',
  ['vitest', 'run', '--config', 'packages/mapgen/eval/vitest.live.config.ts'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      LATCH_EVAL_KEY: apiKey,
      LATCH_EVAL_MODEL: process.env['ANTHROPIC_MODEL'] ?? '',
      LATCH_EVAL_MODE: mode,
    },
  },
);
process.exit(result.status ?? 1);
