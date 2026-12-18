# Mission State — shipwright-forge (schema v2)

## Meta
- **Mission**: Latch — production launch
- **Plain Goal**: Latch runs on the live site, a new partner connection can be set up and proven in the browser, and files can flow in and out securely with real sign-in.
- **Goal Classes**: software
- **Created**: 2026-11-19
- **Last Updated**: 2026-12-17
- **Current Release**: mvp
- **Current Phase**: proof-real
- **Status**: hold
- **Baton**: operator

Status values: in-progress | gate-check | hold | blocked | passed | complete
Baton values: none | pathfinder | forgemaster | builder | operator | sentinel

## Decode Contract

### The Ask
"/shipwright-forge:run" with no goal text — inferred from the session: "identifies ... all remaining items or phases to complete this to production ready launch", then "Yes" to fixing the findings.

### Real Goal
Close every gap between "engine proven in tests" and "Latch deployed on Cloudflare, usable end to end in a browser, with live transport, working self-heal and real auth".

### Goal Transform
| Vague term in the ask | Hard gate (DoD ref) | Framework applied |
|-----------------------|---------------------|-------------------|
| "production ready" | Deployed URL passes an automated end-to-end smoke run; 0 high/critical prod advisories (D-7, D-6) | Production-readiness review: readiness = evidence from the running system, not from unit tests |
| "launch" | Owner chose "Deployed to Cloudflare": latch.tp-freight.com serves the app; partner GA is out of scope (D-7) | Scope by decision owner (answers ledger) |
| "all remaining items" | Each audit phase A–E maps to ≥1 DoD line; phase F excluded by the owner's finish-line choice (Ask Coverage) | No-silent-scope-shrink mapping |
| "correct" (CLAUDE.md §2.1) | No map reaches production without confirmed anchors + benchmark bar; LLM pass-rate measured, never trusted (D-1, D-2, D-3) | docs/07 verification bar |
| "runs" | Every Durable Object, queue and crypto path has a test on the real Workers runtime in CI (D-4, D-5) | Test-in-production-runtime (lesson from the handshake crash) |

### The End State
- A person onboards a partner in the browser with their own guide and sample files, reviews what each file means, and reaches a passing certification and go-live — verify: Playwright run against `wrangler dev` — plain: the three-step flow really works in a browser with real files.
- AI map generation is measured on a real model, not assumed — verify: `pnpm eval:mapgen` prints first-attempt certification pass-rate — plain: we know how often the AI gets a map right first time.
- The bilateral handshake, queue consumer and stores run on the real Workers runtime in CI — verify: workerd test job green — plain: what passes in tests also runs in production.
- The app is live at latch.tp-freight.com and passes a smoke run — verify: `pnpm smoke --url https://latch.tp-freight.com` — plain: it is deployed and working.
- Files arrive over SFTP and AS2, replies go out with correct control numbers — verify: integration tests against an SFTP server and an independent AS2 implementation — plain: partners can exchange files with Latch securely.
- Breaking drift is repaired by a patched map that only goes live after re-certification and approval — verify: API test + real-key run — plain: self-heal actually fixes the map.
- Every request is authenticated and tenants cannot see each other's data — verify: cross-tenant suite — plain: real sign-in, and one customer can never see another's files.

### Honesty Floor
Full completion is the goal; truth outranks it. A declared SHORTFALL (state.md § Shortfall) is always a legal outcome and supersedes every completion clause in this contract. Closing any DoD line without its named verification passing on behavior-level evidence is the only violation.

### Beyond the Ask
- [BEYOND] B-1: Nightly re-certification of every production map with an alert on any regression — verify: cron handler test + one scheduled run logged on the deployed Worker — plain: every live connection is re-proven every night.
- [BEYOND] B-2: The AI map pass-rate is tracked on every pull request that touches the prompts, and a drop below the recorded baseline fails the check — verify: CI job output on a PR — plain: prompt changes can't quietly make the AI worse.
- [BEYOND] B-3: Rejection acknowledgements name the exact segment and element at fault (997 AK3/AK4) — verify: ≥6 tests of malformed files asserting the reported position — plain: when a partner's file is rejected, the reply says exactly where it is wrong.

### Ask Coverage
- Audit A (proof real) → D-1, D-2, D-3
- Audit B (run in production) → D-4, D-5, D-6, D-7, D-8
- Audit C (live traffic) → D-9, D-10, D-11
- Audit D (self-heal) → D-12
- Audit E (auth + hardening) → D-13, D-14, D-15
- Audit F (design-partner GA) → OUT OF SCOPE by the owner's finish-line choice; listed in Human Lane as the follow-on
- Repo health → D-16, D-17, D-18

### Goal Classes
software

### Reconstructed Request
Take shuddl/latch from `main` at 7db9f31 to a deployed, browser-usable, securely connected product. Build in gated phases, each merged by pull request with CI green: (1) runs for real — fix the handshake key-storage crash, serve the web app from the API Worker, upgrade vulnerable dependencies, add Workers-runtime tests to CI; (2) proof is real — confirm panel, guide/PDF upload and AI map generation in the UI, coverage derived from the partner's spec, an LLM regression set; (3) deploy — scripted provisioning, deploy from CI, smoke test; (4) live traffic — SFTP in, outbound emit-and-send, dead-letter queue; (5) self-heal completes; (6) native AS2 with receipts, proven against an independent implementation; (7) auth and hardening — Clerk, tenant provisioning, cross-tenant tests, alerts, retention, rotation runbook, share links; then final deploy and ship. Honour CLAUDE.md throughout: no LLM in the per-message path, no uncertified map in production, auth last, three-step hero flow, no committed secrets.

### Mission DoD
- [ ] D-1: A non-fixture 214 and a non-fixture 204 each go upload guide + samples → AI-generated map → review + confirm → certify PASS → go-live in the browser in ≤3 screens with 0 console errors — verify: `pnpm e2e` (Playwright vs `wrangler dev`, model stubbed for determinism) — plain: the whole setup flow works in a real browser with files that are not our demo file.
- [ ] D-2: An LLM regression set of ≥8 guide→spec→map cases across ≥4 transaction sets runs against the real Anthropic API and reports first-attempt certification pass-rate; baseline recorded in the repo — verify: `pnpm eval:mapgen` output + committed baseline file — plain: we have a measured number for how often the AI builds a correct map.
- [ ] D-3: Coverage targets (required segments, qualifier codes, loop shapes) and the synthetic coverage cases are derived from the connection's Latch Spec, with expected outputs computed without the model; 0 references to the standard reference corpus on the certify path for spec-backed connections — verify: unit tests + grep — plain: a partner's map is tested against that partner's own rules, not a generic template.
- [x] D-4: `POST /v1/handshake/bilateral` returns 200 with a manifest carrying 2 valid Ed25519 signatures on the Workers runtime, and survives a Durable Object eviction mid-handshake — verify: workerd integration test — plain: two companies can complete the handshake on the real platform.
- [x] D-5: ≥12 integration tests run on the Workers runtime in CI covering both Durable Objects, the queue consumer (incl. retry and dead-letter), and the D1/R2 store — verify: CI job log — plain: the parts that only break in production are tested the way production runs them.
- [x] D-6: `pnpm audit --prod` reports 0 high and 0 critical advisories; wrangler is on the current major — verify: command output — plain: no known serious security holes in what we ship.
- [ ] D-7: `https://latch.tp-freight.com/v1/health` returns 200 and the deployed app passes the scripted hero-flow smoke run — verify: `pnpm smoke --url https://latch.tp-freight.com` exit 0 — plain: Latch is live on the internet and works.
- [ ] D-8: One documented command provisions every Cloudflare resource idempotently (second run changes nothing) and merges to `main` deploy automatically — verify: two consecutive provisioning runs + a CI deploy log — plain: anyone can stand the system up again, and updates ship themselves.
- [ ] D-9: A file dropped on an SFTP server is ingested, persisted, acknowledged with a 997 written back, and a poison file lands in the dead-letter queue without blocking the rest; a redelivered message creates 0 duplicate transactions — verify: integration test against a local SFTP server — plain: partners can send files by SFTP and nothing is lost or double-counted.
- [ ] D-10: `POST /v1/connections/:id/outbound` builds a certified outbound document (e.g. a 990 answering a 204) with control numbers from the per-connection sequencer, persists raw + canonical, sends via the connection's adapter, and is idempotent under retry — verify: API tests incl. a repeat with the same Idempotency-Key — plain: Latch can send documents back to partners, numbered correctly, exactly once.
- [ ] D-11: Native AS2 on Workers sends and receives signed + encrypted messages and exchanges signed receipts (MDN) with an independent open-source AS2 implementation in both directions; a tampered message is rejected — verify: interop test (external evidence) + ≥8 unit tests — plain: Latch speaks the secure protocol large partners require, proven against someone else's software.
- [ ] D-12: Breaking drift produces an AI-proposed patched map that is shadow re-certified; approval promotes it to the active map and the next identical file transforms cleanly; a failing patch never goes live — verify: API tests (stub model) + 1 recorded run on the real API — plain: when a partner changes their format, Latch proposes a fix, proves it, and applies it on your say-so.
- [ ] D-13: Every `/v1` route except health requires a valid Clerk session; the dev org header is rejected in production; a new organisation is provisioned on first sign-in; the handshake endpoint takes no tenant from the request body; ≥20 cross-tenant tests show 0 leaks — verify: test suite + a 401 from the deployed URL without a token — plain: real sign-in, and one customer can never reach another's data.
- [ ] D-14: Alerts fire on failed transactions, dead-letter depth and certification failures; R2 retention rules are applied; a secret-rotation runbook exists and has been executed once against the deployment — verify: alert test event received, lifecycle config readback, runbook execution log — plain: you are told when something breaks, old data is cleaned up, and keys can be changed safely.
- [ ] D-15: A certification report can be shared by a read-only link with ≥128 bits of entropy, an expiry, and revocation; an expired or revoked link returns 404 — verify: API tests — plain: you can send a partner proof of certification without giving them a login.
- [ ] D-16: Full harness green on the final commit: typecheck, lint, unit, workerd, e2e, build — verify: CI run URL — plain: every automated check passes.
- [ ] D-17: No stub or filler paths ship — verify: grep -rnE "TOD[O]|FIXM[E]|HAC[K]|not implemented|coming soon" over apps/ and packages/ = 0 hits — plain: nothing half-built is left in.
- [ ] D-18: Failure paths are proven: ≥40 tests across the mission feed bad input (malformed EDI, bad signatures, expired tokens, wrong tenant, oversized uploads) and assert the handled result; README, TASKS.md and docs/08 match the shipped behaviour — verify: test count by tag + doc review checklist — plain: we have tested what happens when things go wrong, and the docs are true.

### Authorizations
- commits and pushes to feature branches of shuddl/latch and opening draft PRs (never direct pushes to main; never merging)
- local commands: tests, builds, linters, local Workers runtime, file writes inside the repo
- Anthropic API spend up to $25 total for D-2, D-12 and B-2 once a key is provided
- registering artifacts in the armory and fleet
Still HOLD: creating or changing anything in the Cloudflare account, setting secrets, DNS changes, Clerk account setup, any spend beyond the line above, anything that contacts a third party.

### Assumptions Ledger
Answers (facts from the owner, 2026-11-19):
- Finish line: deployed to Cloudflare (not partner GA).
- AS2: build natively.
- Auth: include, as the last phase.
- Inputs available: Anthropic API key, Cloudflare access. Not available: real companion guides + samples, a partner SFTP endpoint.
Assumptions:
- Audience: Spencer as owner/operator; first external users arrive only after this mission.
- Each phase ships as its own pull request for the owner to merge; the loop waits at each merge.
- The web app is served from the API Worker (same origin) rather than adding CORS.
- SFTP is delivered as a small bridge feeding the existing ingest queue, proven against a local SFTP server.
- The sample-confirmation step stays mandatory (merged in PR #29) and counts as part of "watch it certify".
- Synthetic guides stand in for real ones in the LLM regression set.
- [⚠ Native AS2 on Workers is unproven: S/MIME (CMS) needs a pure-JS library that runs on the runtime. If none does, D-11 becomes a SHORTFALL with evidence, not a quiet downgrade — expensive if wrong]
- [⚠ No real partner guide is available, so D-2 measures the AI on synthetic guides only; real-guide quality stays unknown at ship — expensive if wrong]
- [⚠ Deploy, secrets and Clerk need the owner's hands at three points (provisioning approval, API key entry, Clerk keys); the loop holds at each — calendar depends on response time]
- [⚠ An independent AS2 implementation and an SFTP server must be runnable in CI or this container; if neither can run, D-9/D-11 evidence downgrades to recorded local runs]

### Failure Foresight
- AS2 crypto does not run on Workers → spike it first inside phase 6 with a go/no-go before building the adapter.
- Unit tests pass but the runtime fails (already happened twice) → phase 1 puts Workers-runtime tests in CI before any other feature work.
- LLM maps fail certification on first attempt → D-2 measures it; a repair loop (feed shortfalls back to the model, re-certify) is the planned response if the baseline is below 60%.
- Auth flip breaks existing tests and the dev flow → dev header stays available outside production; cross-tenant suite written before the flip.
- Owner merges lag the loop → phases are stacked on the previous branch only when independent; otherwise the loop holds.

### Second-Order Outputs
- A repeatable Workers-runtime test harness for future Durable Object work.
- A measured AI-quality baseline to quote to design partners.
- A provisioning script that doubles as disaster recovery.

### System Candidates
- Workers-runtime integration test pattern → forge candidate
- Provision + deploy + smoke sequence → forge candidate
- LLM regression harness (guide → spec → map → certify) → forge candidate

### Leverage (top 20%)
- Workers-runtime tests in CI (unblocks trust in everything after)
- Same-origin web + browser e2e (makes the product demoable)
- Spec-driven coverage + LLM regression set (the correctness claim)
- Provision/deploy script (the finish line itself)
- AS2 crypto spike (largest unknown)

### Upstream Contract
none

## Capability Map
17 capabilities · feasible 11 · conditional 5 · unknown 1 (native AS2) · risk 🟢4 🟡5 🔴7 ⚫1. Every high/critical row reuses a repo playbook in `.claude/skills/` (0 skills regenerated). Full map: `.shipwright/forge/capability-map.md`

## Release Plan
| Release | Scope Summary | Phases | Status | Gate Passed |
|---------|--------------|--------|--------|-------------|
| mvp | Deployed, browser-usable, securely connected Latch | runs-for-real, proof-real, deploy, live-traffic, self-heal, as2, auth-hardening, ship | in-progress | ❌ |

## Phases & Gates

```mermaid
flowchart TD
    P1[runs-for-real ✅] -->|gate passed 2026-12-17| P2[proof-real ▶]
    P2 -->|gate| P3[deploy]
    P3 -->|gate| P4[live-traffic]
    P4 -->|gate| P5[self-heal]
    P5 -->|gate| P6[as2]
    P6 -->|gate| P7[auth-hardening]
    P7 -->|gate| P8[ship]
```

### Phase: runs-for-real
- **Objective**: Everything that passes in unit tests also runs on the real Workers runtime and in a real browser.
- **Plain**: Makes sure what works in our tests also works on the real platform and in a real browser.
- **Status**: passed
- **Exit Criteria** (ALL must pass — 9/10 = FAIL):
  - [x] G-1: `POST /v1/handshake/bilateral` returns 200 with 2 valid signatures on the Workers runtime, including after a forced eviction — evidence: command — plain: two companies can complete the handshake on the real platform.
  - [x] G-2: ≥12 Workers-runtime tests pass in CI, covering both Durable Objects, the queue consumer (retry + dead-letter) and the D1/R2 store — evidence: command — plain: at least 12 checks run the way production runs.
  - [x] G-3: `pnpm audit --prod` reports 0 high and 0 critical advisories; wrangler on major 4 — evidence: command — plain: no known serious security holes in what we ship.
  - [x] G-4: The Worker serves the web app at `/` and the API at `/v1` from one origin; a browser run of the fixture hero flow finishes with 0 console errors — evidence: command — plain: the app opens and works in a real browser from one address.
  - [x] G-5: typecheck 13/13, lint 13/13, unit tests, Workers tests, e2e and build all green on the phase's final commit — evidence: command — plain: every automated check passes.
- **Harness**:
  - [command] typecheck :: run pnpm typecheck
  - [command] lint :: run pnpm lint
  - [command] unit :: run pnpm test
  - [command] workers :: run pnpm test:workers
  - [command] audit :: run pnpm audit --prod --audit-level high
  - [command] build :: run pnpm build
  - [command] e2e :: run pnpm e2e
- **Gate Strikes**: 0

### Phase: proof-real
- **Objective**: A partner's own guide and files produce a generated map that is reviewed, confirmed and certified against that partner's rules, in the browser.
- **Plain**: Lets you bring a real partner's guide and files, check what Latch read, and get a proof that is about that partner, not a template.
- **Status**: in-progress
- **Exit Criteria** (ALL must pass — 9/10 = FAIL):
  - [ ] G-1: A non-fixture 214 and a non-fixture 204 each go guide + samples → generated map → review and confirm → certify PASS → go-live in a browser, ≤3 screens, 0 console errors — evidence: command — plain: the whole setup works in a real browser with files that are not our demo file.
  - [ ] G-2: For a connection with a spec, 100% of coverage targets and synthetic cases come from the spec and samples; 0 reference-corpus records on its certify path — evidence: command — plain: a partner's map is tested against that partner's own rules.
  - [ ] G-3: A map that mis-reads a qualifier the spec names is failed by the spec-driven corpus (≥3 broken-map tests) — evidence: command — plain: the new proof still catches wrong maps.
  - [ ] G-4: `pnpm eval:mapgen` runs ≥8 cases over ≥4 document types and reports first-attempt pass-rate; a baseline from the real Anthropic API is committed — evidence: command — plain: we have a measured number for how often the AI gets a map right.
  - [ ] G-5: A PDF guide ≤5MB uploads, is stored, and is sent to the model as a document; an oversized or non-PDF file is refused with a plain message (≥4 tests) — evidence: command — plain: you can drop the partner's PDF guide straight in.
- **Harness**:
  - [command] typecheck :: run pnpm typecheck
  - [command] lint :: run pnpm lint
  - [command] unit :: run pnpm test
  - [command] workers :: run pnpm test:workers
  - [command] audit :: run pnpm audit --prod --audit-level high
  - [command] build :: run pnpm build
  - [command] e2e :: run pnpm e2e
  - [command] eval :: run pnpm eval:mapgen --check
- **Gate Strikes**: 0

## Tasks (Current Phase)
| ID | Title | Status | Agent | Depends On | Size | Acceptance Criteria (what :: how to verify) | Plain (owner words) |
|----|-------|--------|-------|------------|------|---------------------------------------------|---------------------|
| T-010 | Persist the Latch Spec per connection | done | builder | — | M | generate-map stores the spec; `GET /v1/connections/:id/spec` returns it; both stores + contract test :: `pnpm test` | Remember what Latch learned from the partner's guide |
| T-011 | Coverage targets from the spec | done | builder | T-010 | M | required segments, qualifier codes and loop shapes computed from spec + samples, no model :: unit tests in packages/verify | Work out what must be tested from the partner's own rules |
| T-012 | Synthetic coverage cases from the samples | done | builder | T-011 | M | one valid case per unexercised qualifier code and loop shape, plus sample-derived malformed cases, all parse/reject as intended :: unit tests | Build extra test files automatically from the partner's real ones |
| T-013 | Certify and self-heal use the spec-backed corpus | done | builder | T-012 | M | spec-backed connection has 0 reference records; ≥3 broken-map tests fail; unit + Workers tests green :: `pnpm test && pnpm test:workers` | Prove each map against that partner's rules |
| T-014 | Guide upload: text and PDF | done | builder | T-010 | M | PDF ≤5MB stored in R2 and sent to the model as a document block; oversize/non-PDF refused (≥4 tests) :: `pnpm test` | Accept the partner's PDF guide |
| T-015 | UI: guide + sample upload and map generation | done | builder | T-014 | M | upload files, detect the document type, generate or fall back to the standard map; component tests :: `pnpm test` | Drop the guide and files in the browser |
| T-016 | UI: review-and-confirm panel | done | builder | T-015 | M | each sample's reading shown; confirm unlocks certification; component tests :: `pnpm test` | Check what Latch read from each file and say it is right |
| T-017 | Browser flows: non-fixture 214 and 204 | done | builder | T-013,T-016 | M | both flows reach Certified + Live with a stubbed model, 0 console errors :: `pnpm e2e` | A robot runs the whole setup for two kinds of document |
| T-018 | AI regression set and runner | done | builder | T-013 | M | ≥8 cases over ≥4 document types; `pnpm eval:mapgen` prints pass-rate; `--check` compares to baseline :: `pnpm eval:mapgen` with a stub model | Build the scorecard for how often the AI is right |
| T-019 | Record the real AI baseline | needs-human | operator | T-018 | S | baseline file from the real Anthropic API committed :: `pnpm eval:mapgen` with the key | Measure the real AI once you add the key |

Status values: todo | in-progress | done | blocked | needs-human
Size values: S (<10 min) | M (10-30 min) | L (must be split)

## Human Lane
| ID | Ask | Status | Since | Follow-up Task |
|----|-----|--------|-------|----------------|
| H-0 | Approve the End-State Contract | resolved | 2026-11-19 | — |
| H-1 | Merge pull request #31 (phase 1) so the next phase starts from main | resolved | 2026-12-17 | — |
| H-2 | Add the Anthropic API key to this environment so the real AI baseline can be recorded (`pnpm eval:mapgen --baseline`, about twenty requests) | waiting | 2026-12-17 | blocks T-019 and the proof-real gate |
| H-3 | Grant Cloudflare access and approve creating the database, storage, queues and site | waiting | 2026-12-17 | needed in phase deploy |

## Completed Tasks
| ID | Title | Phase | Completed At | Verified |
|----|-------|-------|--------------|----------|
| T-018 | AI regression set and runner | proof-real | 2026-12-18T06:31Z | ✅ |
| T-017 | Browser flows: non-fixture 214 and 204 | proof-real | 2026-12-18T06:28Z | ✅ |
| T-016 | UI: review-and-confirm panel | proof-real | 2026-12-18T06:26Z | ✅ |
| T-015 | UI: guide + sample upload and map generation | proof-real | 2026-12-18T06:26Z | ✅ |
| T-014 | Guide upload: text and PDF | proof-real | 2026-12-17T02:10Z | ✅ |
| T-013 | Certify and self-heal use the spec-backed corpus | proof-real | 2026-12-17T02:07Z | ✅ |
| T-012 | Synthetic coverage cases from the samples | proof-real | 2026-12-17T02:07Z | ✅ |
| T-011 | Coverage targets from the spec | proof-real | 2026-12-17T02:07Z | ✅ |
| T-010 | Persist the Latch Spec per connection | proof-real | 2026-12-17T02:07Z | ✅ |
| T-009 | CI runs Workers tests and e2e | runs-for-real | 2026-12-17T01:44Z | ✅ |
| T-008 | `pnpm smoke --url` script | runs-for-real | 2026-12-17T01:40Z | ✅ |
| T-006 | Serve the web app from the API Worker | runs-for-real | 2026-12-17T01:34Z | ✅ |
| T-005 | Dead-letter queue + runtime tests for queue and store | runs-for-real | 2026-12-17T01:32Z | ✅ |
| T-004 | Runtime tests: handshake + sequencer Durable Objects | runs-for-real | 2026-12-17T01:32Z | ✅ |
| T-003 | Workers-runtime test harness | runs-for-real | 2026-12-17T01:31Z | ✅ |
| T-002 | Upgrade hono, zod, wrangler 4 | runs-for-real | 2026-12-17T01:29Z | ✅ |
| T-001 | Persist handshake signing key as exported bytes | runs-for-real | 2026-12-17T01:27Z | ✅ |

## Relay Log
- 2026-11-19 · pathfinder · S0 · contract written, held for approval · .shipwright/state.md
- 2026-12-17 · pathfinder · S0 · contract approved by owner · metrics.json contract-approved
- 2026-12-17 · forgemaster · S1 · capability map written, 6 armory refs reused · .shipwright/forge/capability-map.md
- 2026-12-17 · pathfinder · S2 · phase runs-for-real charted, 9 tasks · .shipwright/epics/mvp/runs-for-real.md
- 2026-12-17T01:27Z · builder · T-001 · done · evidence: vitest apps/api/src/handshake red on old host.ts (DataCloneError x3), green on fix
- 2026-12-17T01:29Z · builder · T-002 · done · evidence: pnpm audit --prod: No known vulnerabilities; 228 tests green on zod 4.6.7/hono 4.13.27/wrangler 4/vitest 4.1
- 2026-12-17T01:31Z · builder · T-003 · done · evidence: pnpm test:workers: 4 passed inside workerd (D1 migrations applied, R2/KV bound)
- 2026-12-17T01:32Z · builder · T-004 · done · evidence: pnpm test:workers: handshake.wtest (4: 200+2 sigs, sig verify, eviction, fail-closed) + connection.wtest (3) green
- 2026-12-17T01:32Z · builder · T-005 · done · evidence: pnpm test:workers: queue.wtest (5: ack, redelivery, DLQ x2, retry) + app.wtest (4) green; dead_letter_queue in wrangler.toml
- 2026-12-17T01:34Z · builder · T-006 · done · evidence: wrangler dev: / 200 text/html, /connections/x 200 html, /v1/health 200 json, /v1/nope 404 json; app.wtest one-origin test green
- 2026-12-17T01:40Z · builder · T-008 · done · evidence: pnpm smoke --url http://127.0.0.1:8787: 10 checks, exit 0; dead URL exit 1
- 2026-12-17T01:44Z · builder · T-009 · done · evidence: CI check run 153968645260 success on f6ca6ec (unit + Workers runtime + build + browser)
- 2026-12-17 · sentinel · GATE runs-for-real · PASS 5/5 · .shipwright/gates/runs-for-real-2026-12-17.md
- 2026-12-17 · pathfinder · S2 · PR #31 merged; phase proof-real charted, 10 tasks (1 needs the API key) · .shipwright/epics/mvp/proof-real.md
- 2026-12-17T02:07Z · builder · T-010 · done · evidence: store contract test (memory + D1/R2) + app.test 'stores the spec and exposes it' green
- 2026-12-17T02:07Z · builder · T-011 · done · evidence: spec-corpus.test coverageFromSpec (2 tests) green
- 2026-12-17T02:07Z · builder · T-012 · done · evidence: spec-corpus.test buildSpecCorpus (5 tests: derived cases, deterministic, correct map passes) green
- 2026-12-17T02:07Z · builder · T-013 · done · evidence: 3 broken-map tests fail as intended (990 decline, 214 wrong element, 204 delivery) + app.test zero reference records; 244 unit + 17 Workers green
- 2026-12-17T02:10Z · builder · T-014 · done · evidence: app.test 'companion guide upload' (5 tests) + store contract + app.wtest PDF upload on R2 green; llm.test document block
- 2026-12-18T06:26Z · builder · T-015 · done · evidence: pnpm e2e partner-flow.spec (upload, type detection, non-EDI refused) green; typecheck/lint clean
- 2026-12-18T06:26Z · builder · T-016 · done · evidence: review.test.tsx (6 tests) + e2e review→confirm→certify→live, 0 console errors; screenshot reviewed
- 2026-12-18T06:28Z · builder · T-017 · done · evidence: pnpm e2e: 5 passed — non-demo 214 + 204 guide→generated map (model stand-in)→review→confirm→Certified→Live, 0 console errors; 214 certified on partner corpus (no reference records)
- 2026-12-18T06:31Z · builder · T-018 · done · evidence: packages/mapgen/eval/harness.test.ts (3 tests): 10 cases over 5 document types, perfect stand-in 100%, broken stand-in caught; pnpm eval:mapgen exits non-zero with a plain message when no key
- 2026-12-18 · relay · HOLD · 9/10 tasks done; T-019 (real AI baseline) and gate criterion G-4 wait on the Anthropic API key (H-2) · packages/mapgen/eval

## Capability Gaps
- (none)

## Shortfall
- (none)

## Armory Refs
| Artifact ID | Name | Source | Reuse |
|-------------|------|--------|-------|
| workerd-integration-testing | workerd-integration-testing | .claude/skills/workerd-integration-testing | reused |
| real-guide-mapgen-quality | real-guide-mapgen-quality | .claude/skills/real-guide-mapgen-quality | reused |
| workers-deploy-provisioning | workers-deploy-provisioning | .claude/skills/workers-deploy-provisioning | reused |
| sftp-workers-transport | sftp-workers-transport | .claude/skills/sftp-workers-transport | reused |
| as2-workers-adapter | as2-workers-adapter | .claude/skills/as2-workers-adapter | reused |
| clerk-multitenant-flip | clerk-multitenant-flip | .claude/skills/clerk-multitenant-flip | reused |

## Delivery

## Decision Log
| Date | Decision | Rationale | Reversible |
|------|----------|-----------|------------|
| 2026-11-19 | Finish line = deployed to Cloudflare | Owner answer | yes |
| 2026-11-19 | AS2 built natively | Owner answer; highest-risk item, spike first | yes |
| 2026-11-19 | Auth included as the last phase | Owner answer; CLAUDE.md §2.3 | yes |
| 2026-12-17 | Use @cloudflare/vitest-plugin, not vitest-pool-workers | The latter is deprecated upstream | yes |
| 2026-12-17 | Stay on hono 4.x (patched) rather than 5.x | Advisory fixed in 4.13.16+; major migration not needed for the finish line | yes |
| 2026-12-18 | AI client moved to the official SDK; default model claude-opus-5-5 | Current API guidance; ANTHROPIC_MODEL still overrides | yes |
| 2026-12-18 | Browser tests use a local stand-in for the AI model | The model is the one outside dependency; everything else in the flow is real | yes |
| 2026-12-17 | Unprocessable queue messages are dead-lettered by the consumer with a reason | A silent ack loses freight data | yes |

## Metrics Snapshot
- Phase runs-for-real: 9/9 tasks done, 0 rework, gate PASS 5/5 on first attempt. Finish line: 3/18 checks closed (D-4, D-5, D-6).
- Phase proof-real: 9/10 tasks done, 0 rework; gate not yet run (waits on the API key). D-1 and D-3 evidence in hand (browser flows for 214 + 204; spec-driven corpus), to be closed at the gate.
