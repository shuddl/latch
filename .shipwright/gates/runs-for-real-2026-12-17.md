# Gate report — runs-for-real — 2026-12-17 — VERDICT: PASS (5/5)

Commit f6ca6ec · PR #31 · CI run https://github.com/shuddl/latch/actions/runs/49952816792 (success)

| # | Criterion | Evidence | Tag | Result |
|---|---|---|---|---|
| G-1 | Handshake 200 with 2 valid signatures on the Workers runtime, incl. eviction | `pnpm test:workers` → `handshake.wtest.ts` (4 tests: API 200 + both signatures; signatures verify against announced keys and not the other party's; both DOs evicted before every transition; mismatch fails closed 422) | command | ✅ |
| G-2 | ≥12 Workers-runtime tests in CI | 17 tests, 4 files, green locally and in CI: app (5), handshake (4), connection (3), queue (5) | command | ✅ |
| G-3 | 0 high/critical prod advisories; wrangler major 4 | `pnpm audit --prod --audit-level high` → "No known vulnerabilities found"; wrangler ^4.124.0 | command | ✅ |
| G-4 | App at `/` and API at `/v1` on one origin; browser hero flow, 0 console errors | `pnpm e2e` → 2 passed; curl on `wrangler dev`: `/` 200 html, `/v1/health` 200 json | command | ✅ |
| G-5 | typecheck, lint, unit, Workers, e2e, build all green | `verify.sh` 7/7 (transcript `.shipwright/gates/harness-2026-12-17.log`); CI success | command | ✅ |

## Harness proven able to fail
- **e2e:** with the web client pointed back at a cross-origin API base (the original defect), both browser tests failed (console errors; "Certified" never appeared); restored → 2 passed.
- **unit:** with the old `host.ts`, the handshake host tests failed 3× with `DataCloneError` under the runtime-faithful storage; with the fix → green.

## Evidence mix
7 command / 0 external / 0 self-authored. Behaviour evidence: the hero flow driven in a browser with post-action state read back from the API (connection in `production`).

## Not covered by this gate (by design)
- Nothing is deployed; all runtime evidence is local workerd and CI.
- Dev-dependency advisories (46, in build tooling) are outside G-3, which covers shipped dependencies.
- The queue dead-letter path is proven for consumer-sent letters; platform dead-lettering after `max_retries` is configuration only (cannot be exercised locally).
