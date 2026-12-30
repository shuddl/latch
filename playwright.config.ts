// Browser tests against the REAL app: the API Worker serving the built web app, with local
// D1/R2/KV/Queues/Durable Objects. No mocked backend. `pnpm e2e` boots it; set E2E_BASE_URL
// to point at an already-running or deployed instance instead.
import { defineConfig } from '@playwright/test';

const PORT = 8799;
const AI_STUB_PORT = 8798;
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
        webServer: [
          {
            // The AI model is the one outside service the flow depends on; a local stand-in
            // keeps the "guide → generated map" path deterministic and offline.
            command: `node e2e/stub/anthropic.mjs ${AI_STUB_PORT}`,
            url: `http://127.0.0.1:${AI_STUB_PORT}/`,
            reuseExistingServer: false,
            timeout: 30_000,
          },
          {
            // Fresh local state each run: build the web app, apply migrations, start the Worker.
            command:
              'pnpm --filter @latch/web build && cd apps/api && rm -rf .wrangler/e2e && ' +
              'npx wrangler d1 migrations apply latch --local --persist-to .wrangler/e2e && ' +
              `npx wrangler dev --local --port ${PORT} --persist-to .wrangler/e2e ` +
              `--var ANTHROPIC_API_KEY:e2e-stand-in --var ANTHROPIC_BASE_URL:http://127.0.0.1:${AI_STUB_PORT}`,
            url: `${baseURL}/v1/health`,
            reuseExistingServer: false,
            timeout: 180_000,
          },
        ],
      }),
});
