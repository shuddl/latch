// Browser tests against the REAL app: the API Worker serving the built web app, with local
// D1/R2/KV/Queues/Durable Objects. No mocked backend. `pnpm e2e` boots it; set E2E_BASE_URL
// to point at an already-running or deployed instance instead.
import { defineConfig } from '@playwright/test';

const PORT = 8799;
const external = process.env.E2E_BASE_URL;
const baseURL = external ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  workers: 1, // one local Worker + one local database
  reporter: [['list']],
  use: { baseURL, trace: 'retain-on-failure' },
  ...(external
    ? {}
    : {
        webServer: {
          // Fresh local state each run: build the web app, apply migrations, start the Worker.
          command:
            'pnpm --filter @latch/web build && cd apps/api && rm -rf .wrangler/e2e && ' +
            'npx wrangler d1 migrations apply latch --local --persist-to .wrangler/e2e && ' +
            `npx wrangler dev --local --port ${PORT} --persist-to .wrangler/e2e`,
          url: `${baseURL}/v1/health`,
          reuseExistingServer: false,
          timeout: 180_000,
        },
      }),
});
