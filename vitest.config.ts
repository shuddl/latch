import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.{ts,tsx}', 'apps/**/*.test.{ts,tsx}'],
    // *.wtest.ts run inside the Workers runtime (apps/api/vitest.workers.config.ts).
    exclude: ['**/node_modules/**', '**/*.wtest.ts'],
    environment: 'node',
    // Enable Node's built-in SQLite so the production D1 store can be integration-tested
    // against the real migration (apps/api store contract). Harmless elsewhere.
    pool: 'forks',
    execArgv: ['--experimental-sqlite'],
  },
});
