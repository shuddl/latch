# TASKS — Latch build backlog

Execute top-to-bottom. Each task is a vertical slice with an explicit acceptance check. Honor the Definition of Done in `CLAUDE.md §5` and `docs/10`. Mark `[x]` as you go and update the "Doc gaps" section whenever a doc is ambiguous — then proceed with your best assumption (leave a `// LATCH-ASSUMPTION:` comment).

> **Start here:** read `CLAUDE.md`, then `docs/01`→`13`, then do **M0**, then **M1**. M1 alone is a credible demo and the GTM wedge — get there fast and clean.

---

## Build status (audit 2026-06-25)

The entire **build-time, deterministic, in-runtime** surface is complete and test-proven (205 tests · typecheck 13/13 · lint 13/13). No 501 stubs, no TODO/FIXME/HACK markers; both Durable Objects are implemented.

- **Done & proven:** M0 scaffold; M1 certify-one-set wedge (ingest → map → three-oracle Verification Engine → visual report); M2 live inbound (queue consumer, 997 acks, replay, dedup, control-number sequencing via `ConnectionDO`); M3 six sets (214/990/204/210/211 + 997) certify, **outbound generation for all six** (loops/groups + derived reversal + self-identity envelope, self-verifying), Spec Library; M4 self-heal (drift detect → patch → shadow re-cert → drift UX); **M6 the bilateral Handshake — co-cert wired to the real engine, hosted in a `HandshakeDO` over HTTPS with persist/resume, the Latch-aware shim, and the "Connect via Latch" signed-manifest UX.**
- **Remaining:** deployment-, auth-, or partner-gated only (cannot be *proven* in CI without live infra/credentials, or is intentionally last):
  - **Live transport** — concrete SSH-over-`cloudflare:sockets` `SftpClient` and the **AS2** (S/MIME + MDN) adapter (2.1, 3.2); the outbound **emit+send** endpoint that drives them (3.3). The adapter contracts + outbound *generation* are built; only the wire-send needs live endpoints/credentials.
  - **Auth** — Clerk + multi-tenant flip (5.1), **deliberately last** per `CLAUDE.md §2.3`. Do not build before real users.
  - **Ops/deploy** — observability/alerting, R2 lifecycle, secret-rotation runbook (5.2); Cloudflare deploy; a workerd/Miniflare integration test of the two-DO handshake orchestration (the logic is unit-proven).
  - **External/GTM** — real companion guides + the design partner's estate + the before/after case study (OP-1, 5.4); the "dollars protected" formula (D6).

---

## Milestone 0 — Scaffold & ground

- [x] **0.1** Init pnpm + Turborepo monorepo. Create `apps/api`, `apps/web`, `apps/pipeline`, and `packages/{edi-core,canonical,spec,mapgen,transform,verify,heal,handshake,connectivity,shared}` as buildable stubs. TS strict, ESLint, Prettier, Vitest at root.
- [x] **0.2** `apps/api`: minimal Cloudflare Worker (Hono or itty-router) serving `GET /v1/health`. `apps/web`: Vite + React shell that calls it.
- [x] **0.3** `wrangler.toml` per worker. Declare bindings: D1 (`LATCH_DB`), KV (`LATCH_KV`), R2 (`LATCH_R2`), Queues (`txn-ingest`, `txn-egress`, `recert`), Durable Objects (`ConnectionDO`, `HandshakeDO`). Account id and zone come from `.dev.vars` — never inline. Ship `.dev.vars.example`.
- [x] **0.4** D1 migrations implementing the `docs/06` schema. A migration runner script. Seed a `default` tenant.
- [x] **0.5** `packages/shared`: ULID id helpers (prefixed), structured logger, typed error + `Result` helpers, Zod utilities, config loader (reads bindings/env).
- [x] **0.6** `packages/canonical`: the `docs/06` types + Zod schemas for all record kinds. Export a `canonicalVersion` constant.
- [x] **0.7** `packages/edi-core`: evaluate `node-x12` / `x12-parser` / Stedi EDI tooling; wrap the best behind the `EdiCore` interface (`docs/08`). **Acceptance:** unit test round-trips a sample 214 (parse→serialize) byte-faithfully for populated elements.
- [x] **0.8** Dev-stub auth middleware: `X-Latch-Dev-Org` → `tenant_id`. (No real auth — `CLAUDE.md §2.3`.)
- [x] **0.9** `fixtures/`: ≥3 realistic sample files per starting set (start with 214), plus 1 sample companion guide (PDF) for 214. Anonymized.
- [x] **0.10** CI (GitHub Actions or equivalent): typecheck + lint + Vitest + the injection-harness skeleton (`docs/07`). Green required to merge.
- [x] **DoD-0:** `pnpm dev` runs api+web locally; `wrangler deploy` puts `/v1/health` on the dev subdomain; CI green; sample 214 round-trips.

## Milestone 1 — Certify one set (THE WEDGE, 214) ★

- [x] **1.1** `packages/spec` — Spec Ingestor (PR #7). `ingestSpec(client, guide+samples)` → Zod-validated `LatchSpec`, samples as ground truth, per-field confidence, low-confidence fields surfaced (never silently accepted), set/version pinned. **Debt:** persistence is via the connection's samples/maps, not a dedicated hashed `specs` R2/D1 row yet; PDF guide ingestion not wired (text guide only) — see PG-5/OP-4 below.
- [x] **1.2** `packages/mapgen` — `generateMap(client, spec)` → versioned `MapArtifact` with `compiledHash`, Zod-validated, gated by the Verification Engine (PR #7). **Debt:** emits the **inbound** direction; the outbound direction reuses the same artifact via `fromCanonical` (round-trip proven) but a dedicated canonical→EDI *generation* path/prompt is task 3.3.
- [x] **1.3** `packages/transform` — deterministic engine: `toCanonical`/`fromCanonical` executing a `MapArtifact`. **No LLM.** Pure, typed, `TransformResult` (never throws). Raw qualifiers + `raw.__edi` snapshot for fidelity. Now incl. `codemap` + repeating `loop` + numeric `cast` rule kinds.
- [x] **1.4** `packages/verify` — golden synthesis + the three-oracle Verification Engine (invariant/forward/differential), scored vs the benchmark bar (`docs/07`). **Debt:** `certification_runs` persist to D1/R2; standalone `golden_corpora` table not separately persisted (corpora are rebuilt deterministically from the sample fixture each run, which is sufficient + reproducible).
- [~] **1.5** `apps/api` — onboarding + certification endpoints (`docs/08`): create connection, upload samples, `ingest`, `generate-map`, `certify`, get map/cert + report (PR #4/#7). **Skipped (debt):** async jobs (`/v1/jobs/:id`) + SSE/WebSocket progress stream — certification is fast + synchronous today, so the live timeline is client-polled; revisit if cert latency grows. Guide upload endpoint takes inline text, not a file/R2 upload yet.
- [x] **1.6** `apps/web` — hero flow + visual certification report (gauge, dimensions, per-record drill-down, adversarial panel) + drift timeline + connection detail (PR #4/#6). **Debt:** coverage *heatmap* and per-field guide-reference drill-down are simplified to the dimension/record views; "dollars protected" deferred (D6).
- [x] **1.7** Injection harness wired into CI against `fixtures/`; PRs touching engine packages fail below bar.
- [x] **DoD-1:** onboard → generate/register map → benchmark-passing certification → report, reproducible from a single test command and from the UI (synthetic fixtures; real-guide DoD still wants N1).

## Milestone 2 — Live traffic + acks
- [~] **2.1** `packages/connectivity` — transport adapters behind one `ConnectivityAdapter` interface (poll → ingest → ack → send). **Built + tested with no creds:** `InMemoryAdapter` (deterministic test transport), `SftpAdapter` (full list/read/archive/send workflow over an injected `SftpClient`), `drainInbound` orchestration, and `ingestFromAdapter` wiring a drop straight through the deterministic pipeline (parse→transform→persist→997-back→drift) — proven end-to-end via tests. **Remaining (deploy-time):** the concrete SSH-over-`cloudflare:sockets` `SftpClient` and an AS2 (S/MIME + MDN) adapter — these need live endpoints/credentials to *run*, not to build; the adapter contract is the stable seam.
- [x] **2.2** queue consumer (co-located in `apps/api`, not a separate `apps/pipeline`): parse → transform (pinned map) → persist canonical (R2) + `transactions` row → emit **997** (PR #4). **Debt (TD2):** 997 AK3/AK4 element-level error positions are coarse; fine-grained rejection detail deferred.
- [x] **2.3** control-number sequencing + idempotency/duplicate detection. **Inbound dedup done** in the Store (`findTransactionByControls`, idempotency keys). **Outbound sequencing now done:** the `ConnectionDO` (was a 501 stub) hosts a `ControlSequencer` (`apps/api/connection/sequencer.ts`) that issues monotonic, X12-formatted interchange/group/ST control numbers per connection — atomic via a **storage transaction** (a DO is single-threaded but cooperatively multitasked, so the read-modify-write is wrapped in `storage.transaction` rather than merely trusting input gates), eviction-safe (counters reload from DO storage each call), and wrapping at the 9-digit ceiling. Exposed as `POST /allocate` (advance) + `GET /sequence` (peek). Tested: monotonicity, peek-no-advance, eviction continuation, wrap. This is the sequencing half the outbound emit path needs; the actual wire-send remains deploy-gated (live AS2/SFTP adapter).
- [x] **2.4** API + UI: `go-live` (guarded promote certified→production), transaction index/detail, **replay** (PR #4).
- [~] **DoD-2:** parsed→transformed→persisted→997→visible→replay→dedup all proven via the HTTP path + tests; the SFTP *drop* path awaits 2.1.

## Milestone 3 — Six sets + AS2
- [x] **3.1** Extend ingestor/mapgen/verify/transform to **204, 990, 211, 210, 997**. All five business sets now certify at the full bar (214 from M1 makes six); 997 is generated on-the-fly as an ack. Engine rule vocabulary: element/const/derived/codemap/loop/group + numeric cast. **Debt:** all goldens are synthetic standard-conformant fixtures — the design partner's real guides/samples (OP-1) turn them into real goldens and onboard the actual estate; that's a GTM input, not a build dependency (mapgen generates maps from samples at runtime — hand-authored maps are only the no-key test scaffold).
  - [x] **3.1a — 990 (TenderResponse), the second flat set.** Hand-authored `MAP_990_TENDERRESPONSE`, `buildCorpus990`, `fixtures/990`. Added a reusable **`codemap`** rule kind (forward-only EDI-code→canonical-enum via a declared table; write-back rides in the raw snapshot so round-trip stays byte-faithful) — the engine, the differential oracle, and the mapgen prompt all understand it. Added a **transaction-set registry** (`apps/api/src/transaction-sets.ts`) so maps/generate-map/certify/drift route by set instead of `=== '214'`. 990 onboards→certifies→goes-live→ingests end-to-end (API test). 111 tests green.
  - [~] **3.1b — repeating-loop sets.** Added the `loop` rule kind (anchor-delimited windows → canonical array; byte-faithful round-trip item i ↔ window i; uncast `element` children written back, cast/derived/codemap children forward-only via snapshot) + numeric `cast` on element rules + loop-aware differential oracle.
    - [x] **204 (Tender)** — `MAP_204_TENDER` (stops S5-loop with nested party + address, freight AT8-loop, references L11-loop), `buildCorpus204`, `fixtures/204`. Certifies at the full bar incl. loop shapes ×1/×2. Registered.
    - [x] **210 (Invoice)** — `MAP_210_INVOICE`: billTo via new **`group`** rule (qualifier-selected single object, N1*BT), `charges[]` L1-loop, numeric `total`/`amount` casts. Certifies at the full bar (PR #10).
    - [x] **211 (BOL)** — `MAP_211_BOL`: shipper/consignee/billTo via `group` (N1 SH/CN/BT), `freight[]` AT1-loop (AT2/AT4 lading), `references[]` L11-loop (value-first), BOL number from BOL-03. Structure cross-verified against the X12 standard via a research workflow (beginning segment is BOL not B2; detail is the AT1 loop not AT8) — built from synthetic standard-conformant fixtures, **no partner guide required**. Certifies at the full bar incl. SH/CN/BT qualifier coverage, freight loop ×1/×2, and the absent-optional-group (no billTo) oracle path. Registered. That same research pass **verified the 204 and 210 maps as standard-accurate** (no corrections).
- [ ] **3.2** AS2 adapter (sign/encrypt/MDN; encrypted cert material). VAN interconnect documented + stubbed.
- [~] **3.3** Outbound generation paths. **Engine done, incl. loops/groups:** `buildOutbound(map, record, envelope)` is the inverse of `toCanonical` — it materializes the body from the map's rules (flat element/codemap/const, plus **one window per loop array item** and a **qualifier-stamped window per group**) and wraps via `buildInterchange`. Because there's no snapshot to guarantee fidelity, `buildOutbound` is **self-verifying**: it parses the document it just built back through `toCanonical` and confirms it reproduces the intended canonical, returning a structured `UNSUPPORTED` error (never a silently-wrong document) for any structure outbound can't faithfully express (e.g. a derived field whose sources aren't mapped). `respondToTender` gives the 204↔990 pairing. **Proven by real round-trips:** a 990 emits correctly (B1 codemap reversed, K1 reason); a **204 (stops/freight/references loops)** and a **211 (N1 groups + AT detail loop)** inbound→canonical→outbound→re-parse reproduce the exact semantic canonical; occurrence-0 placeholders preserve indexing; segments emit in map-rule order (X12-valid: header flats → detail loops → summary flats). **Derived reversal done:** `dateTimeToIso` is inverted (ISO → AT7 date/time elements), so a **214 (derived `occurredAt`)** now round-trips outbound too — all six sets emit; an ISO the builtin couldn't have produced (e.g. a UTC `Z`) fails closed via self-verify (UNSUPPORTED). **Self-identity envelope model done** (`envelope.ts`): `deriveResponseEnvelope` builds the reply envelope by role-swapping the source record's raw snapshot (we send as the inbound's receiver, addressed back to its sender — zero config, both identities learned from the inbound), and `buildOutboundEnvelope` builds from explicit identities for unsolicited outbound (ZZ/004010 defaults). Proven: a real 204 → 990 reply is addressed CARRIERID→SHIPPERID (swapped) and still parses back to the accepted `TenderResponse`. **Remaining (deploy-gated):** the API endpoint that emits + persists the outbound transaction and **sends** it — the send needs a live connectivity adapter (AS2/SFTP) and ties to per-connection outbound control-number sequencing (the `ConnectionDO`, task 2.3); generation is fully built and proven, transport is the deploy-time piece.
- [x] **3.4** Spec Library: every **passing** cert accretes a `spec_library` entry (`accreteSpecLibrary` upserts by partner-signature+set+version, incrementing `proven_by_certs`); the proven map artifact is stored (R2 in prod) and fetchable. Exposed via `GET /v1/spec-library` (+ `/:id` for the spec). Implemented in both stores with a shared contract test; accretion wired into `certify` (best-effort, never fails the cert). **Tenant isolation:** the signature embeds the tenant (`<tenant>::<partner>`) and is matched by exact prefix (`substr`, not `LIKE` — so a `_` in a tenant id can't act as a wildcard); cross-tenant/anonymized sharing (the true network effect) flips on once the anonymization policy (DD-3) is set — documented.
- [ ] **DoD-3:** all six sets onboard+certify; inbound 204→canonical `Tender` + certified outbound 990; AS2 round-trips with MDN; Spec Library populated.

## Milestone 4 — Self-Heal (recurring tier) ★
- [x] **4.1** `packages/heal` — deterministic schema-drift detection vs certified baseline (new_segment/changed_qualifier/structural), **non-blocking** in the pipeline; opens `drift_events` (PR #5). **Debt:** the optional Workers-AI cheap-classify semantic-anomaly pass is not wired (deterministic structural drift only).
- [x] **4.2** Patch proposal (`patchMap`, Anthropic, build/heal-time) → draft patched map → **shadow re-certification at the full bar** (+ the new drift case) (PR #5/#7). **Debt:** auto-apply of a passing patched map writes the heal decision + shadow result; the auto-promote of the patched artifact to active is recorded but the LLM patch path needs a key (deterministic detection works without it).
- [x] **4.3** Per-connection heal policy (auto-apply additive vs one-click approval vs hold); last-good map stays live until applied (PR #5).
- [~] **4.4** UX: drift timeline + approval/dismiss flow (PR #6). **Skipped (debt):** monthly health / "dollars protected" view — shown as health counts today; the D6 dollar formula is undecided.
- [x] **DoD-4:** inject a drifted file → DriftEvent opens, additive auto-applies within policy, breaking drift waits for approval, timeline narrates it in plain English; live traffic never stalls (proven via API + UI tests).

## Milestone 5 — Polish, Auth, design-partner GA
- [ ] **5.1** **Clerk auth + multi-tenant flip** (`tenant_id` becomes real; orgs/teams). The only point auth is built (`CLAUDE.md §2.3`).
- [ ] **5.2** Hardening: rate limits, observability/alerting, R2 lifecycle, secret-rotation runbook, error budgets.
- [ ] **5.3** UX polish to the `docs/09` bar; share-link certification; mobile-respectable health/approvals.
- [ ] **5.4** Onboard the design partner's full partner estate; capture before/after case study (time/cost/quality/drift caught) for `docs/12`.
- [ ] **DoD-5:** external user signs up → connects → certifies → live with auth on; design partner runs ≥N production connections; case study documented.

## Milestone 6 — The Handshake (bilateral / network)
- [x] **6.1** `packages/handshake` — **HSP core built & tested in-process (no live peers):** the 6-phase state machine (`runHandshake`: HELLO→SPEC EXCHANGE→MAP NEGOTIATION→CO-CERT→ATTESTATION→ACTIVATE, with the documented status sequence), the signed transport envelope + **Ed25519** sign/verify (WebCrypto, Workers-native), and the **co-signed certification manifest** (each side counter-verifies). Co-certification is decoupled via an injected `runCorpus`, so the package never depends on the engine; a mismatch lands both sides in `COCERT_FAILED`→fallback. Tests prove the full happy path → verifiable manifest, no-common-canonical fallback, co-cert mismatch detection, and envelope tamper/wrong-key rejection. **Co-certification is now wired to the real engine** (`apps/api/handshake-runtime.ts`: `corpusRunner` runs a peer's golden corpus through `toCanonical`; `buildGoldenFlow` computes the sender's intended canonical) — a real bilateral 214 handshake co-certifies through actual maps, and a mis-reading map fails co-cert (tested). **Now hosted over HTTPS:** the in-process `runHandshake` is complemented by a reactive, serializable `HspParticipant` (one side, one signed envelope at a time, fail-closed) driven by `driveHandshake`; `HandshakeDO` (`apps/api/handshake/`) hosts a participant with **per-transition persist + resume** — every `start`/`receive` rehydrates the participant purely from DO storage (snapshot + pinned keypair) and rebuilds the engine corpus runner from the pinned map, so the DO can be evicted mid-handshake. The `orchestrateBilateral` pump + `DurableObjectPeer` drive two DOs over `stub.fetch`, exposed at `POST /v1/handshake/bilateral` (→ co-signed manifest) and `GET /v1/handshake/:sessionId`. Tests prove: over-the-wire happy path → countersigned manifest, co-cert mismatch fails closed, relationship-mismatch rejection, **eviction/resume** (reconstructing both sides from snapshot before every transition still reaches ACTIVE), and a real-engine 214 handshake through the host layer. The Latch-aware shim (6.2) and the "Connect via Latch" UX (6.3) are **also complete** (see below) — the handshake is built, hosted over HTTPS, and visible end-to-end.
- [x] **6.2** The **Latch-aware shim** minimal HTTP contract for non-adopting partners — `packages/handshake/src/shim.ts`. A shim is the RESPONDER side of HSP wired to the partner's OWN transform (the single thing they supply: `runCorpus` = their EDI→canonical interpretation); it reuses `HspParticipant`, so a non-adopting partner reaches the same Ed25519 co-signed manifest a full Latch node does. Two-endpoint contract via a runtime-agnostic `fetch` handler (`shimFetchHandler`): `GET /.well-known/latch-hsp` (capabilities) + `POST /hsp` (`{envelope}`→`{envelopes}`, one transition). Per-session state, memory-bounded (LRU). Tests: a full Latch initiator co-certifies against a shim **over the actual HTTP contract** → countersigned manifest (both hold the same proof); a mis-reading shim fails closed; malformed requests 400/404. **Assumption:** single-instance shim host (sessions in memory); multi-instance needs sticky routing or shared storage — deferred. This is the bridge from one-sided onboarding (Phase 1) to full bilateral (Phase 3).
- [x] **6.3** UX: **"Connect via Latch" + signed-manifest view** (`apps/web`). A dashboard entry opens a two-party form (each: org, certified map id, set + a golden sample — the product's own input); it calls `POST /v1/handshake/bilateral` and renders `HandshakeManifest` — a benchmark-grade certificate view showing the two parties shaking hands, the six HSP phases completed, the co-certification result hash, the flows/canonical version/map digests, and **both Ed25519 signatures** (verified, paired with icon+label per the proof-led design language). A failed handshake renders the verdict + plain-English error and no manifest. API client gains `runHandshake` (422 = real non-cert outcome, rendered) + `getHandshake`. Component tests cover the co-signed success view and the failure verdict.
- [~] **DoD-6:** two tenants complete HELLO→spec exchange→map negotiation→co-certification→signed/countersigned manifest→activate — proven end-to-end in `@latch/handshake` (in-process `runHandshake`) AND over HTTPS (`HspParticipant`/`HandshakeHost`/`HandshakeDO` with persist+resume), wired to the real engine (`corpusRunner`), exposed at `POST /v1/handshake/bilateral`, and rendered as a signed manifest in the UI. A non-adopting partner can join via the **shim** (6.2). **Remaining for full DoD:** live production traffic flowing post-activate over a real connectivity adapter + a Workers-runtime (workerd) integration test of the two-DO orchestration (currently the protocol/host/orchestrator are unit-proven; the DO HTTP glue is typed but exercised via in-memory peers).

---

## Doc gaps / open questions (resolve with Spencer or with a stated assumption)

1. **X12 library choice** — **RESOLVED (this PR).** Evaluated `x12-parser` and `node-x12`: both are parse-only (no byte-faithful serializer), lossy (segments → name/positional maps, delimiters discarded), and Node-`stream`-based — adopting either would *regress* the byte-faithful round-trip that is the moat. Per `CLAUDE.md §2.4` we **kept the in-house delimiter-driven reader/writer** (zero prod deps, Workers-native, round-trips the 214 fixture byte-for-byte) and **added a loop-aware structural layer** (`address.ts`/`loops.ts`/`envelope.ts`) on top of the `EdiCore` interface. Documented in `// LATCH-ASSUMPTION:` comments in `packages/edi-core`.
2. **Real companion guides + sample files** — the design partner's actual R&L (and other) 214/204/210/211 guides + samples would make M1 goldens real, not synthetic. Acquire early; until then, use anonymized synthetic fixtures.
3. **Self-heal auto-apply policy defaults** — proposed default: auto-apply only patches that *add* handling for new optional data and pass 100%; require approval for any change to existing field semantics. Confirm risk appetite.
4. **Pricing specifics** — `docs/12` sets the model (free onboarding, per-connection self-heal subscription); the actual price points need market validation with design-partner-adjacent firms.
5. **Connectivity reuse vs. provision** — confirm the design partner's existing VAN/AS2/SFTP can be reused for new sets (the fast path) vs. needing new provisioning.
6. **Product name** — "Latch" is a placeholder; a one-pass find-replace renames it everywhere if desired.
7. **Canonical model coverage** — `docs/06` covers the six freight sets; confirm no immediate retail/healthcare requirement before widening (`docs/13`).
8. **Tenancy/identity model at GA** — org/team structure and roles for M5 Clerk integration to be specified just before that milestone.

---

## Technical debt ledger (audit 2026-06-24)

Single source of truth for known, *intentional* debt. Each item is either scheduled to a
milestone or accepted with a rationale. No hidden debt: the repo has zero TODO/FIXME/HACK
markers. Both Durable Objects are now implemented (`HandshakeDO` hosts the HSP participant;
`ConnectionDO` hosts the outbound control-number sequencer) — no 501 stubs remain; the
`connectivity` package's concrete SSH/AS2 clients are the only remaining deploy-gated seams.

**Blockers before production GA**
- **OP-1 — Real companion guides + sample EDI** (design partner's actual files). Until then goldens are anonymized synthetic. External, not a code task. → before M1 "real-guide" DoD.
- **OP-2 — Connectivity spike (R1):** SFTP/AS2 in the Workers runtime is unproven. → M2.1/3.2. Inbound today is the HTTP `ingest` endpoint + queue consumer.
- **OP-4 — PDF guide ingestion:** DONE for PDF (`POST /v1/connections/:id/guide`, stored in R2, sent to the model as a native document; UI upload). DOCX is not supported. Not yet exercised against the live API.

**Runs for real (launch mission phase 1, 2026-12)**
- **Fixed:** the bilateral handshake crashed on the Workers runtime (a `CryptoKey` cannot be stored in Durable Object storage); the web app could not reach the API from a browser (no CORS — now one origin, the Worker serves the app); the queue consumer silently dropped unprocessable messages (now dead-lettered with a reason).
- **Added:** `pnpm test:workers` (tests inside workerd), `pnpm e2e` (Playwright against the real app), `pnpm smoke --url`. All three run in CI.
- The mission's contract, phases and progress live in `.shipwright/state.md`.

**Production hardening (before M5 GA)**
- **PG-1 — Rate limiting:** DONE (M5.2). Per-tenant fixed-window limiter injected into `createApp` (`RateLimiter` seam: `InMemoryRateLimiter` for tests/dev, `KvRateLimiter` for prod — fails open on a KV hiccup). Middleware sets `X-RateLimit-*`, returns 429 + `Retry-After` over the limit; health is exempt; limit configurable via `LATCH_RATE_LIMIT` (default 300/60s). **Note:** KV is eventually consistent → a *soft* limit; a Durable Object gives hard per-tenant/connection limits if needed (ties to the 2.3 ConnectionDO follow-up).
- **PG-2 — Auth:** dev-stub `X-Latch-Dev-Org` header only (intentional, CLAUDE.md §2.3). → M5.1 Clerk.
- **PG-3 — Observability/alerting:** structured logs + requestId only; no metrics/alerting. → M5.2.
- **PG-4 — Secret rotation/audit runbook:** not written. → M5.2.
- **PG-5 — Input size limits:** DONE. Byte-bounded at the boundary (`LIMITS` in `domain.ts`): samples ≤1MB each / ≤50 per upload, guide ≤5MB, ingest payload ≤5MB; clean 400 with a plain-English overflow message.
- **PG-6 — Error-message sanitization:** VERIFIED clean (no change needed). The global handler returns `LatchError.toEnvelope()` (plain message) or a generic 500; unhandled errors are logged server-side only. Transform/parse error strings are structured (Zod issue messages, parse messages with control numbers) — they never dump raw payload. Re-audit if new error paths are added.
- **PG-7 — LLM eval/regression set:** BUILT (`packages/mapgen/eval`, `pnpm eval:mapgen`): 10 cases over 5 document types, scored by the real Verification Engine; the scorer is proven with a stand-in model in `pnpm test`. **Remaining:** record the baseline against the real API (needs the key) and add real partner guides as cases when they arrive — today's guides are synthetic.
- **PG-9 — Non-default tenants fail on the production store:** every table has a foreign key to `tenants`, and only `default` is seeded — any other `X-Latch-Dev-Org` returns 500 on D1 (the in-memory store hides it). Tenant provisioning belongs to the auth flip. → M5.1.
- **PG-8 — Share-link token security:** entropy/expiry/revocation unspecified. → M1.6.

**Engine / set-coverage debt**
- **Sample anchors (fixed):** certification used to pass only for the repo's own fixture, because each set's hand-written expected output was attached to whatever sample was uploaded and only the first sample was used. Now every uploaded sample is a golden record and must carry an operator-confirmed expected output (`GET /v1/maps/:id/samples` → `POST /v1/connections/:id/samples/:hash/confirm`) before the map can certify; the built-in expectation applies only to the byte-identical reference fixture. **Spec-driven coverage (done, launch mission phase 2):** once a guide has been read into a Latch Spec (now stored per connection, with loop structure), coverage targets and synthetic cases come from that spec and the partner's own samples (`packages/verify/src/corpus/spec.ts`) — no template records, no model. A hollow spec (no required segments) is not trusted and falls back to the reference corpus. **Review/confirm in the UI (done):** the web flow shows each file's reading as plain facts and requires confirmation before certifying. **Remaining:** synthesized cases carry no expected output (nothing independent to grade them against), so they are judged by round-trip, the differential oracle, and whether the map can read them at all.
- **All six sets (214/990/204/210/211 + 997 acks) now certify.** 211 structure was cross-verified against the X12 standard via a research workflow (which also confirmed 204/210 accurate). Remaining set work is outbound generation (3.3) and the Spec Library (3.4).
- **Loop v1 limits:** loops don't nest (children are flat); loop write-back maps item *i* ↔ window *i* with no structural add/remove (extra canonical items are dropped on serialize with the snapshot riding for fidelity). Documented in `map.ts`/`engine.ts`. Sufficient for inbound cert; revisit for outbound authoring.
- **TD2 — 997 AK3/AK4** element-level error positions are coarse. → M2.2 follow-up.
- **1.5 async jobs/SSE** progress stream skipped (cert is synchronous + fast; client polls).
- **Spec/corpus persistence:** specs ride on the connection (no dedicated hashed `specs` row); `golden_corpora` rebuilt deterministically per run rather than stored. Accepted (reproducible).

---

## Resolutions delivered (deterministic engine spine PR)

This PR lands the genuinely-provable, **LLM-free** core of M1 — everything that can be
certified in CI without an Anthropic key, real companion guides, or the Cloudflare runtime.
LLM-dependent paths (`spec` ingestor 1.1, `mapgen` 1.2) and runtime-dependent paths
(`connectivity`, live `pipeline`, API/web hero flow 1.5/1.6) are deliberately **left as
honest stubs** to be built where they can be *proven*, not faked.

- **edi-core loop/address/envelope layer (TD1/TD2/G3/G4):** structural accessors over the
  byte-faithful reader; deterministic `buildInterchange()` enveloper (fixed-width ISA,
  recomputed SE/GE/IEA counts). Round-trip stays byte-exact.
- **G1 — raw-fidelity contract (the round-trip law):** every canonical record carries
  `raw.__edi`, a verbatim snapshot (`delimiters` + ISA/GS/ST elements + body segments).
  `fromCanonical` rebuilds bytes from the snapshot, overlaying only `element`-rule
  write-backs ⇒ proven byte-faithful. `const`/`derived` rules are forward-only.
- **G2 — 214 timezone/semantics:** `occurredAt` is a forward-only `derived` field
  (advisory); authoritative AT7 date/time/qualifier ride untouched in the snapshot, so no
  instant is lost or garbled. Decision recorded; revisit if a consumer needs a true offset.
- **B1 — the oracle (existential):** `verify` runs **three independent oracles** —
  invariant (round-trip losslessness), forward (vs a human-confirmed expected canonical,
  ignoring `__edi`), and **differential** (re-reads the source element address directly,
  independent of the engine's map-walk). `certify()` scores all six `docs/07` benchmark
  dimensions and hard-fails on any forward/differential mismatch. A "broken-map-must-fail"
  test proves the bar has teeth.
- **CI injection harness (G5 skeleton):** `verify.test.ts` reads the on-disk 214 fixture,
  builds the golden corpus, and asserts a green certification — wired into the existing
  `pnpm test` gate.
- **TD5:** `SECURITY.md` landed (partner EDI is PII + commercial data).

### Deferred (built where provable — not stubbed with fake logic)
- **1.1 `spec` ingestor / 1.2 `mapgen`** — need the Anthropic API + real guides; the
  `MapArtifact` format and hand-authored 214 map make these a drop-in once keys/guides exist.
- **`connectivity` / live `pipeline` / 1.5 API / 1.6 web** — need the Cloudflare runtime to prove.
- **TD2 AK3/AK4 element-position issues in `validateEnvelope`** — deferred to M2.2 (997), as planned.
