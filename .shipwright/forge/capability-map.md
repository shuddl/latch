# Capability Map — Latch production launch (S1 FORGE, 2026-12-17)

Class: software. Risk = mean of 8 factors (1–5). Skills column: repo playbooks in `.claude/skills/` are reused as armory refs (armory-first — nothing regenerated).

| # | Capability | Dimension | Cx | Feasibility | Risk | Deps | Effort | Disposition |
|---|---|---|---|---|---|---|---|---|
| C1 | Handshake key persistence on Workers | Backend | 3 | ✅ | 🟢 | — | S | build (phase runs-for-real) |
| C2 | Same-origin web serving (Workers assets) | Infra | 3 | ✅ | 🟢 | — | M | build (runs-for-real) |
| C3 | Dependency upgrades (hono, zod, wrangler 4) | Infra | 4 | ✅ | 🟡 | — | M | build (runs-for-real) |
| C4 | Workers-runtime integration tests in CI | Testing | 5 | ✅ | 🔴 | C3 | M×3 | armory: `.claude/skills/workerd-integration-testing` |
| C5 | Browser e2e rig (Playwright) | Testing | 3 | ✅ | 🟢 | C2 | M | build (runs-for-real) |
| C6 | Confirm panel + guide/PDF upload + AI mapgen in UI | Frontend | 6 | ✅ | 🟡 | C2,C5 | M×5 | build (proof-real) |
| C7 | Spec-driven golden synthesis | Backend | 7 | ✅ | 🔴 | — | M×4 | armory: `.claude/skills/real-guide-mapgen-quality` |
| C8 | LLM regression set + baseline | AI | 6 | ⚠️ key | 🔴 | C7 | M×3 | armory: `.claude/skills/real-guide-mapgen-quality` |
| C9 | Provision + deploy + smoke + CD | Infra | 4 | ⚠️ creds | 🔴 | C1–C5 | M×4 | armory: `.claude/skills/workers-deploy-provisioning` |
| C10 | SFTP bridge → queue, DLQ, idempotent consume | Integration | 7 | ⚠️ | 🔴 | C4 | M×5 | armory: `.claude/skills/sftp-workers-transport` |
| C11 | Outbound emit + send with sequencer | Backend | 5 | ✅ | 🟡 | C4 | M×3 | build (live-traffic) |
| C12 | Self-heal patch → shadow cert → promote | Backend/AI | 5 | ✅ | 🟡 | C7 | M×3 | build (self-heal) |
| C13 | Native AS2 (CMS sign/encrypt, MDN) on Workers | Integration | 9 | ❓ | ⚫ | C4 | spike + M×8 | armory: `.claude/skills/as2-workers-adapter`; spike first; pivot = declared SHORTFALL |
| C14 | Clerk auth + tenant provisioning + isolation suite | Security | 6 | ⚠️ keys | 🔴 | C9 | M×6 | armory: `.claude/skills/clerk-multitenant-flip` |
| C15 | Alerts, retention, rotation runbook | Ops | 4 | ⚠️ creds | 🟡 | C9 | M×3 | build (auth-hardening) |
| C16 | Share-link certification | Backend | 3 | ✅ | 🟢 | C14 | M | build (auth-hardening) |
| C17 | [BEYOND] nightly re-cert cron, AI-quality PR gate, 997 AK3/AK4 positions | Mixed | 4 | ✅ | 🟡 | C8,C9 | M×4 | build (in owning phases) |

Exit gate S1: every 🔴/⚫ row (C4, C7, C8, C9, C10, C13, C14) links an armory ref. ✅
