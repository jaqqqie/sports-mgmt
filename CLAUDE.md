# sports-mgmt

Youth sports management platform: leagues, organizations, teams and players (with portfolios), registration with eligibility documents, multi-guardian access, communications (SMS/push), play-count and weigh-in tracking, coach certifications and background checks, scheduling, reporting, and payments. **Mobile-first:** the phone app is the product, admin work included; a browser portal for some admin tasks comes later (`docs/research/2026-11/05-synthesis.md` §7). Rough notes: **`docs/beginnings.md`** and `docs/Sports_App_Business_Plan.docx` (read them before specifying or planning anything; a product brief will replace them).

## Stack

Chosen in `specs/001-family-profiles/plan.md`; ADRs 0001–0009 in `docs/adr/`.

- **Mobile (the only client):** Expo SDK 58 + Expo Router, React Native 0.88, TypeScript ~6.0 — `apps/mobile`. Development/Release builds, not Expo Go. Every colour/size comes from `packages/theme` tokens (lint-enforced).
- **API:** Node 22 + Hono 4 — `apps/api`. Verifies Supabase JWTs and runs each request in Postgres as `authenticated` with the caller's claims, so RLS applies. The app never calls PostgREST; all reads and writes go through the API. Production build is an esbuild bundle (`apps/api/build.mjs`, run with `node dist/index.js`) because workspace packages export TS source.
- **Database/Auth:** Supabase (Postgres + Auth: email OTP/magic link). Schemas `app`/`authz`/`audit`, RLS on every table, writes only via `app.*` command functions, granted to `authenticated` (`api_service` is NOINHERIT and runs each request as `authenticated`, so `has_function_privilege('api_service', …)` is false by design) — `supabase/migrations/`; pgTAP tests in `supabase/tests/database/` (to time a query by hand on a clean database: a `scripts/verify --flows` run resets it; then load `00000_supabase_test_helpers.sql` and `00001_helpers.sql` with psql for the `tests.*` helpers); CLI config in `supabase/config.jsonc` (CLI 3.4 writes JSONC, not `config.toml`); PostgREST and postgres-meta are not started locally (hosted projects must turn the Data API off). `supabase/` is not a pnpm workspace package (a project dir named `supabase` stops pnpm's hoisted linker installing the CLI); Turbo hashes it through `inputs` in `turbo.json`.
- **Shared:** `packages/contracts` (zod API/link/push contracts), `packages/domain`, `packages/theme`, `packages/eslint-plugin-local`.
- **Tooling:** pnpm 12 workspaces (via corepack) + Turborepo; Biome (format/lint); ESLint only for the mobile token/a11y rules; Vitest; jest-expo for RN components; Maestro for e2e (needs JDK 21). Mobile's `metro.config.js` maps `.js` import specifiers to `.ts` inside workspace packages.

Key commands (run from the repo root):

- `nvm use` (reads `.nvmrc`, Node 22.23.5) then `pnpm install` — install everything (Supabase CLI included, as a devDependency)
- `pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta` / `stop` — local Postgres + Auth + Mailpit, the set `scripts/verify` uses (**needs Docker running**); a bare `start` also runs PostgREST, which the app must not reach
- `pnpm --filter @sm/api dev` — API on :8787 · `pnpm --filter @sm/mobile ios` — app on the iOS simulator
- `pnpm --filter @sm/api build` then `pnpm --filter @sm/api start` — production bundle on :8787
- `pnpm --filter @sm/api operator <command>` — operator CLI (create league/org, first-admin invite, MFA reset, restore); needs `OPERATOR_DATABASE_URL` as `sm_operator` — `specs/002-org-admin-mfa/quickstart.md` §4
- `pnpm --filter @sm/e2e seed:demo --reset --serve` — fill the local DB with a demo org, people and fees and run the API with fake Stripe — `docs/demo-data.md`
- `scripts/verify --fast <files>` (no Docker) · `scripts/verify --quick` (no Docker; runs pgTAP only if the stack is up) · `scripts/verify` (the PR check: the static, unit and database checks, plus the API integration tests and phone tests chosen from the branch's changes against `origin/main` and their core sets; prints what it chose and why; needs Docker, Xcode, Maestro, JDK 21) · `scripts/verify --flows us2,nav-03` (only those e2e flows on iPhone 15, a few minutes: while building; never green) · `scripts/verify --all` (every check, every integration file, every phone test on every phone setup, about 6 h: the release check; run it at a quiet moment, never beside another project's simulator work; `docs/release-blockers.md`)

## How work flows here

- **Features / substantial changes:** `/feature <description>` — the pipeline (specify → plan → tasks → tests → implement → verify → review). Resume with `/feature`, check progress with `/status`, close out with `/retro`.
- **Delegation rules:** the `orchestrate` skill (triage, parallelism, cost). Small, obvious changes are done inline — no pipeline.
- **Spec Kit is the planning system for this repo.** Don't use other plan/execute skills (e.g. claude-mem's `make-plan` / `do` / `build`) for features here; mixing them splits state across two systems.
- **Project rules:** `.specify/memory/constitution.md` — non-negotiable; every agent reads it. Ratified v1.0.0 (2026-11-28).
- **Decisions that outlive a feature:** `docs/adr/`.
- **Must-dos before real users:** `docs/release-blockers.md` (each feature's wrap-up adds to it).
- **Two sessions at once:** while one feature is uncommitted, a second session writes spec/plan docs only (no code, branches, Docker or simulators). See the `orchestrate` skill.

## Verification contract

`scripts/verify` is the only definition of green. Agents, hooks, and humans call it rather than stack-specific commands.

- `scripts/verify --fast <files>` runs after every edit (PostToolUse hook).
- `scripts/verify --quick` runs before the main session ends a turn with uncommitted changes (Stop hook), unless only specs, docs or `.claude/` tooling changed. It skips slow tests and is never green. Use it while working.
- `scripts/verify` is the PR check and the only green for a PR. Run it at the start of `/feature` stage 6, after review fixes and before committing a code change. Phone and integration tests the PR check doesn't choose run only in `scripts/verify --all`: before a release, or when the user asks.
- Phone tests are chosen through `e2e/selection/areas.ts`: every source file maps to an area, `shared` or `none`, and every flow's `tags:` names its areas, and so does line 1 of every API integration test file (`// areas: rosters, teams`). An unmapped file, an untagged flow or an integration file without areas fails `--quick` (ADR 0012).
- Filled in for the chosen stack (ADR 0006). Full needs Docker, Xcode and Maestro; `VERIFY_E2E=0` skips e2e and is not green.

## Guardrails (enforced by `.claude/hooks/guard.sh`)

Secret files (`.env*` except `.env.example`, `*.pem`, `*.key`) are unreadable to agents; a `.pem`/`.key` name in a command is blocked only when it is an existing file, a redirect target or a `$VAR/` path. Force-push, `reset --hard`, `clean -f`, `git stash`, discarding all changes, and `--no-verify` are blocked — ask the user. If a block is wrong, fix the hook (and add a case to `.claude/hooks/test-guard.sh`) rather than working around it. Secrets never reach git: `scripts/checks/no-secret-values.sh` (in verify, and in the pre-commit hook `.githooks/pre-commit`, which `pnpm install` turns on) fails on a secret-shaped value or a secret file, tracked or staged; GitHub's secret scanning is off for this private repo.

## Git

- One branch per feature, named after its spec dir (`001-short-name`), off `main`.
- Commits: imperative subject ≤ 72 chars, body explains why; reference the spec dir.
- Never commit or push unless the user asks. PRs go through the review gate in `/feature` first.
