// Applies the real D1 migrations (infra/migrations) to the local test database before each
// test file, so runtime tests exercise the production schema.
import { applyD1Migrations, env } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';

const testEnv = env as unknown as { LATCH_DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
await applyD1Migrations(testEnv.LATCH_DB, testEnv.TEST_MIGRATIONS);
