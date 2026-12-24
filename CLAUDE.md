# sports-mgmt

Youth sports management platform: leagues, organizations, teams, players, registration, multi-guardian access, communications, sideline tracking, coach compliance, scheduling and payments. **Mobile-first:** the phone app is the product, admin work included. Rough notes: `docs/beginnings.md`, `docs/Sports_App_Business_Plan.docx` (read before a brief for a new area).

## Stack

Each folder below has its own `CLAUDE.md`.

- **Mobile (the only client):** Expo SDK 58 + Expo Router, React Native 0.88, TypeScript ~6.0 — `apps/mobile`. Development/Release builds, not Expo Go.
- **API:** Node 22 + Hono 4 — `apps/api`. Verifies Supabase JWTs and runs each request in Postgres as `authenticated` with the caller's claims, so RLS applies. The app never calls PostgREST; all reads and writes go through the API.
- **Database/Auth:** Supabase (Postgres + Auth: email OTP/magic link) — `supabase/`. Schemas `app`/`authz`/`audit`, RLS on every table, writes only via `app.*` command functions. `supabase/` is not a pnpm workspace package; Turbo hashes it through `inputs` in `turbo.json`. CLI config is `supabase/config.jsonc`.
- **Shared:** `packages/contracts` (zod contracts), `packages/domain`, `packages/theme`, `packages/eslint-plugin-local`.
- **Tooling:** pnpm 12 workspaces (corepack) + Turborepo; Biome; ESLint only for the mobile token/a11y rules; Vitest; jest-expo; Maestro for phone flows (needs JDK 21).

Commands, from the repo root:

- `nvm use` then `pnpm install`
- `pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta` / `stop` — the local stack (**needs Docker**). A bare `start` also runs PostgREST, which the app must not reach.
- `pnpm --filter @sm/api dev` — API on :8787 · `pnpm --filter @sm/mobile ios` — app on the simulator
- `pnpm --filter @sm/api operator <command>` — operator CLI; needs `OPERATOR_DATABASE_URL` (`specs/002-org-admin-mfa/quickstart.md` §4)
- `pnpm --filter @sm/e2e seed:demo --reset --serve` — demo data and the API with fake Stripe (`docs/demo-data.md`)

## How work flows here

**Every change goes through the leanflow plugin** (`github.com/jaqqqie/leanflow`, enabled in `.claude/settings.json`), whoever asks. Cursor: use `/quick` and `/feature` (`docs/cursor.md`). Otherwise, if `/leanflow:quick` is missing, stop, ask. Pick the lane first:

- **Trivial** (a typo, a doc line): done directly.
- **Most changes:** `/leanflow:quick <description>`: a one-page brief (`specs/NNN-name/brief.md`) approved before building; one agent builds it with tests, the quick check, one review.
- **Risky changes** (the areas in `docs/rules.md`): `/leanflow:feature <description>`: adds a plan, tests written first by a separate agent, a security review and the full check. **Only the owner (jaqqqie) approves these briefs**; for anyone else, write the brief and stop.
- Not everyone here is a developer: plain words, one recommendation, small changes; ask, don't guess.
- Owner only: merging, changes to staging or any hosted service (database pushes, deploys, dashboards), secrets, and edits to `docs/rules.md`, ADRs or this file.
- Never break `docs/rules.md`. Lasting decisions: `docs/adr/`. Must-dos before real users: `docs/release-blockers.md`. What's next: `docs/roadmap.md`.
- Things that went wrong: one line in `docs/lessons.md`. `/leanflow:retro` turns repeats into checks or rules (`.leanflow/budgets`).
- One brief per session. `specs/` folders without a `brief.md` are history; leave them.
- No other plan/execute skills here (Spec Kit, claude-mem's `make-plan`/`do`/`build`).

## Tests

Tests protect behaviour, not appearance.

- Write tests for logic that branches, access rules, money and anything that writes data. Database access rules (pgTAP, the persona × table matrix) are always kept complete.
- Don't pin wording, layout, whole lists or counts. When such a test breaks because of an intended change, delete or loosen it and say so in the wrap-up.

## Checks

`scripts/verify` is the only definition of passing.

- `scripts/verify --fast <files>` — after every edit (hook).
- `scripts/verify --quick` — before a turn ends with code changes (hook) and before any agent reports. No Docker; runs pgTAP only if the stack is up and clean. Never a full pass.
- **Slower tests for a fast-lane change:** `scripts/verify --e2e-plan` prints the API integration files and phone flows the change calls for. Run those integration files (`pnpm --filter @sm/api exec vitest run test/integration/<file>.test.ts`, stack up) and, while simulators are in use, the flows with `scripts/verify --flows <full-prefix>`.
- `scripts/verify` — the full check: once per full-lane feature, after review fixes. Needs Docker, Xcode, Maestro. `VERIFY_E2E=0` skips phone flows and is not a pass. Ask before a second full run.
- `scripts/verify --all` — every test on every phone setup, about 6 h: before a release.
- Test selection: `e2e/selection/areas.ts` maps every source file to an area; an unmapped file, an untagged flow or an integration file without `// areas:` on line 1 fails `--quick` (ADR 0012).

## Guardrails

The leanflow guard hook blocks reading secret files (`.env*` except `.env.example`, `*.pem`, `*.key`), force-push, `reset --hard`, `clean -f`, `git stash`, discarding all changes and `--no-verify` — ask the owner. A wrong block is fixed in the leanflow repo. `scripts/checks/no-secret-values.sh` keeps secrets out of git.

## Git

- One branch per brief, named like its folder (`NNN-short-name`), off `main`.
- Commits: imperative subject ≤ 72 chars, body explains why; reference the brief's folder.
- Never commit or push unasked.
