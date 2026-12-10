# 0006. Monorepo, tooling and the `scripts/verify` contract

- Status: Accepted (2026-11-29). Its 2026-11-30 'Before a PR' rule is superseded by [0012](0012-tiered-verification.md).
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- CLAUDE.md makes `scripts/verify` the only definition of green, with three modes:
  - `--fast <files>` runs after every edit (PostToolUse hook), with a target of about 2 s;
  - `--quick` runs at the Stop hook and in implementer loops, and is never green;
  - full is the real check.
- The repo holds a mobile app, an API, a database and shared TypeScript packages.
- Facts measured on this machine on 2026-11-28 (superseded by the Node pin in the Amendment below):
  - present: Node 22.15.0, corepack 0.32.0, macOS `/bin/bash` 3.2, Docker installed;
  - the Docker daemon is not running by default;
  - not installed: pnpm, the Supabase CLI and Maestro.
- Expo recommends `nodeLinker: hoisted` for pnpm.

## Decision

- **Node 22.23.5** (`.nvmrc`) and **corepack 0.36**, **JDK 21** (Maestro, Android).
- **pnpm 12 workspaces through corepack**: `packageManager: "pnpm@12.23.0"` and `nodeLinker: hoisted` in `pnpm-workspace.yaml`. Build scripts are approved through `allowBuilds`.
- Workspaces:
  - `apps/mobile`, `apps/api`;
  - `packages/{contracts,domain,theme,eslint-plugin-local}`;
  - `supabase/` (not a workspace package: a workspace named `supabase` stops pnpm installing the hoisted CLI; Turbo hashes it through task `inputs`);
  - `e2e` (`@sm/e2e`).
- **Turborepo 2** handles the task graph and caching. Tasks are `build`, `typecheck`, `lint`, `test:unit`, `test:integration` and `e2e:ios`.
  - `e2e:ios` depends on `@sm/mobile#typecheck` and `@sm/api#build`, and its `inputs` list the mobile, packages, API, `supabase/` and `e2e` sources, so its cache key changes when any of them changes.
- **API build**: `apps/api/build.mjs` bundles with esbuild (`@sm/*` compiled in, npm dependencies external); `pnpm --filter @sm/api start` runs `node dist/index.js`. Workspace packages export TypeScript source, so plain `tsc` output can't run.
- **TypeScript ~6.0.3 everywhere**, strict. This matches Expo's template and typescript-eslint's supported range.
- **Biome 2** does format and lint repo-wide. **ESLint 9** runs only on `apps/mobile/src` for the token and accessibility rules (ADR 0005). It is not type-aware, to keep it fast.
- **Tests**:
  - Vitest for packages and the API (unit, plus integration against the local stack);
  - jest-expo + React Native Testing Library for mobile;
  - pgTAP (`supabase test db`) for the database;
  - Maestro for e2e against a local Release simulator build.
- **The Supabase CLI is a root devDependency** (`supabase ^3.4.0`), run as `pnpm exec supabase …`. There's no global install.
- **`scripts/verify`** (body in `specs/001-family-profiles/plan.md`) is bash-3.2 compatible.
  - **`--fast <files>`**: Biome `check --write` on JS/TS/JSON files; ESLint on `apps/mobile/src` files; `scripts/checks/sql-static.sh` on migrations. No Docker.
  - **`--quick`**: guard-hook cases; `biome ci`; the SQL static check; the no-secrets-in-mobile check; `turbo typecheck lint test:unit`; pgTAP only if the local stack is already running (otherwise it says it skipped).
  - **full**:
    - everything in `--quick` plus `build`;
    - **requires Docker** and starts the stack if it's down, without PostgREST, postgres-meta and the other unused services (`supabase start -x ...`);
    - `supabase db reset`, pgTAP, `db lint --schema app,authz,audit --fail-on warning` and `db advisors --type security --fail-on warn`;
    - API integration tests;
    - `turbo e2e:ios` (Maestro; Turbo-cached). Default is the core set: every flow on iPhone 15, an SE smoke set, and the dark, largest-text and iPad passes. `scripts/verify --e2e-all` (`E2E_ALL=1`, part of the cache key) runs every flow on the SE too.
    - `VERIFY_E2E=0` skips e2e and exits 4 ("not green"). Whether e2e belongs in full verify is plan decision D2.
- Timings are in `specs/001-family-profiles/verification/timings.md`. Measured: the full e2e suite takes about 2 h 05 min on one machine (cold iOS build 346 s). The first green full `verify` took 4,540 s (75 min 40 s) on 2026-11-30, e2e core set (`turbo e2e:ios` was a cache miss at 1 h 14 min 40 s). CI timings are unknown until CI exists.

## Alternatives considered

- **npm or Yarn workspaces**: pnpm is faster with a stricter lockfile, and Expo supports it with the hoisted linker.
- **Nx**: heavier than needed for six workspaces.
- **ESLint + Prettier everywhere**: slower for the per-edit hook. Biome covers formatting and general lint, and ESLint is kept only where custom AST rules are needed.
- **Vitest for React Native components**: React Native doesn't run faithfully under Vitest. jest-expo is the supported path.
- **A global Supabase CLI install (Homebrew)**: the version would drift per machine. A devDependency pins it in the lockfile.
- **Detox instead of Maestro**: heavier setup (04 §2.9).

## Consequences

- `pnpm install` is the only bootstrap after the machine setup in the quickstart.
- Full verify needs Docker, and also Xcode and Maestro while e2e is included. `--fast` and `--quick` don't need Docker.
- Full verify resets the local database every run.
- Upgrading the Supabase CLI is a lockfile change, and it re-runs the `auth.sessions` column guards (ADR 0004).
- When CI arrives it runs the same script. Its macOS e2e runner or EAS Workflows choice, and its cost, are decided then.

## Amendment (2026-11-29)

- Node is pinned to 22.23.5 (`.nvmrc`) with corepack 0.36 and JDK 21: Node 22.15's corepack can't start pnpm 12, and corepack 0.36 needs Node 22.22.2 or later. Replaces the 2026-11-28 measurements in Context.
- The API production build is an esbuild bundle (`apps/api/build.mjs`) rather than `tsc` output, because workspace packages export TypeScript source.
- The e2e suite is far slower than the "Turbo-cached" framing implied (about 2 h 05 min uncached). Decided with the user 2026-11-29: full verify runs the core set (about 1 h uncached); `scripts/verify --e2e-all` runs every flow on both phones and is required before a PR and on CI.

## Amendment (2026-11-30)

Decided with the user after feature 001, whose full checks took 75 min (core set) and 2 h 6 min (`--e2e-all`):
- **Before a PR**: full `scripts/verify` (core set). `--e2e-all` moves to **before a release**, and is listed in `docs/release-blockers.md`. What this gives up: a small-screen bug in a flow outside the SE smoke set is caught at release, not at the PR.
- **While building**: `scripts/verify --flows a,b` runs only the e2e flows whose names contain a or b, on the iPhone 15 (DB reset, warm build, no retry, no Turbo cache). Measured: one flow 3 min 45 s including a stack restart. It is never green; the full check still runs at stage 6, after review fixes and before a commit.
- `--quick` and full stop early when Node differs from `.nvmrc`, and full and `--flows` restart the stack when the email template mount has gone stale after a branch switch (Kong bind-mounts that single file).
