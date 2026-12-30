// Config for the live AI regression run only (see live.eval.ts). Kept separate so the
// normal test suite never calls the model.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/mapgen/eval/**/*.eval.ts'],
    environment: 'node',
    // Print the scoreboard the run logs.
    silent: false,
  },
});
