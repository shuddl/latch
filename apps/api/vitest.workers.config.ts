// Tests that run INSIDE the Workers runtime (workerd) with real local D1, R2, KV, Queues
// and Durable Objects — the things in-memory stand-ins cannot prove. Files: src/**/*.wtest.ts.
// The node-based unit suite (root vitest.config.ts) excludes them.

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig(async () => {
  const migrations = await readD1Migrations(
    fileURLToPath(new URL('../../infra/migrations', import.meta.url)),
  );
  return {
    plugins: [
      cloudflareTest({
        main: './src/index.ts',
        wrangler: { configPath: './wrangler.toml' },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: {
      include: ['src/**/*.wtest.ts'],
      setupFiles: ['./test/apply-migrations.ts'],
    },
  };
});
