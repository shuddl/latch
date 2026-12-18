# Phase: proof-real
**Objective:** a person can bring a partner's own guide and files, have a map generated, review what each file means, and reach a real certification — tested against that partner's rules.
**Scope:** persist the Latch Spec per connection; coverage targets + synthetic cases derived from the spec and samples (no model); guide upload (text + PDF → R2, native PDF to the model); UI for guide/sample upload, AI generation, and the confirm panel; browser flows for non-fixture 214 and 204 with a stubbed model; LLM regression set + baseline.
**Entry:** phase runs-for-real passed and merged (PR #31, 2026-12-17). **Exit:** gate G-1…G-5 in state.md.
**Out of scope:** deploy, transport, self-heal patching, auth.
**Mini-decode:** real goal = close D-1, D-2, D-3. Leverage = spec-driven corpus (T-011/T-012) and the browser flow (T-017). Gap filled by assumption: no real guide and no API key yet, so the model is stubbed for determinism in tests and D-2's real run waits on the key (Human Lane H-2).
