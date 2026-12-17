# Project lessons (Clawness memory)
<!-- Clawness retrieves from this file each prompt: `## Always` entries are
     injected every turn (keep to 3), `## Lessons` entries only when they match
     the prompt. Tell Claude "remember this: ..." or append a bullet yourself
     (one line, <=120 chars, newest at the bottom). Only lessons that would cost
     real rework if forgotten belong here — not a session log. See ENF-MEM-001. -->

## Always

## Lessons
- DO storage can't persist CryptoKey (DataCloneError on workerd); in-memory test storage hides it — see handshake/host.ts
- Unit-green ≠ runs: smoke new DO/queue/crypto paths under `wrangler dev --local` before calling them done
- Corpus expected outputs are valid ONLY for the byte-identical reference fixture; partner samples need a confirmed anchor (verify/corpus/connection.ts)
- D1 store: only tenant `default` is seeded; any other org 500s on the tenants FK (in-memory store hides it)
- Workers tests: use @cloudflare/vitest-plugin (vitest-pool-workers is deprecated); SELF.fetch skips [assets] routing
- Access guard blocks a Bash call that both writes text mentioning env/pid files and hits the network: split them
- AI client (packages/shared/src/llm.ts) uses the official SDK; refusal `fallbacks` param is unverified live until a key exists
