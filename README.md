# sports-mgmt (Sideline360)

A youth sports management app for leagues, organizations, teams and families: registration, rosters, schedules, team chat and fees. The phone app is the product, admin work included. A browser portal for some admin tasks comes later.

**Status:** in development, not released. A small staging copy runs for the owner's TestFlight beta with demo data only (`docs/staging.md`). What must happen before real users is listed in `docs/release-blockers.md`.

## What is built

| Area                                                                 | Spec                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Family profiles, children, multi-guardian access                     | `specs/001-family-profiles`                                   |
| Org admins with a second sign-in step (passkey or authenticator app) | `specs/002-org-admin-mfa`                                     |
| Seasons, divisions and teams                                         | `specs/004-seasons-divisions`, `specs/005-teams`              |
| Coaches and office staff, roles and permissions as data              | `specs/006-staff-roles`, `specs/007-office-staff`             |
| League layer and league admins                                       | `specs/008-league-layer`, `specs/008b-league-admin`           |
| Registration and rosters                                             | `specs/009-registration`, `specs/010-rosters`                 |
| Schedules and team chat                                              | `specs/011-schedules`, `specs/012-team-chat`                  |
| Registration fees through Stripe Connect                             | `specs/013-registration-fees`                                 |
| The app's look and navigation                                        | `specs/014-ui-building-blocks` to `specs/023-scoreboard-look` |

## Picking this project up

Read these first, in this order:

1. `CLAUDE.md`: the working rules, commands and guardrails (written for AI coding agents, useful to anyone).
2. `docs/rules.md`: the non-negotiable project rules (the constitution).
3. `docs/staging.md`, section "Where it stands": the hosted staging stack and the TestFlight upload, what is done, what is blocked and the exact next commands.
4. `docs/release-blockers.md`: what is still open before real users.

Open work as of 2026-12-19:

- **TestFlight beta ("Sideline360 Beta"):** staging is live, the EAS project is set up, and no build has been uploaded yet. The upload waits on the Apple Developer account holder for an unlocked Apple ID and an App Store Connect API key. Details and commands are in `docs/staging.md`.
- **Registration fees (013):** merged to `main`. One task is left, T123 in `specs/013-registration-fees/tasks.md`: a live smoke test of card payments in Stripe test mode on a phone.

## Stack

- **Mobile (the only client):** Expo SDK 58 with Expo Router, React Native 0.88, TypeScript, in `apps/mobile`. It runs as a development or release build, not in Expo Go.
- **API:** Node 22 with Hono 4, in `apps/api`. It verifies Supabase sign-ins and runs each request in Postgres as the caller, so row-level security applies. The app never talks to the database directly.
- **Database and sign-in:** Supabase (Postgres and Auth with emailed codes). Row-level security is on every table and writes go through `app.*` functions. Migrations are in `supabase/migrations`, database tests in `supabase/tests/database`.
- **Shared packages:** `packages/contracts` (zod API contracts), `packages/domain`, `packages/theme` (every colour and size the app uses), `packages/eslint-plugin-local`.
- **Tooling:** pnpm workspaces with Turborepo, Biome, Vitest, jest-expo, and Maestro for phone tests.

The reasons behind these choices are in `docs/adr/`.

## Layout

```
apps/api          the API and the operator CLI
apps/mobile       the phone app
packages/         contracts, domain, theme, lint rules
supabase/         migrations, database tests, local stack config
e2e/              Maestro phone flows, their runner, test selection, demo seed
scripts/verify    the one check that defines "green"
scripts/checks    the static checks verify runs
deploy/staging    the staging environment's variable lists
specs/            one folder per feature: spec, plan, tasks
docs/             ADRs, research, staging guide, release blockers
```

## Getting started

You need Node 22 (see `.nvmrc`), corepack for pnpm, and Docker running. The phone app also needs Xcode; the phone tests need Maestro and JDK 21.

```sh
nvm use
pnpm install        # also installs the Supabase CLI and turns on the pre-commit hook
```

Copy `apps/api/.env.example` and `apps/mobile/.env.example` to your own env files and fill them in. Env files are ignored by git and must stay out of it.

The quickest way to a working app is the demo seed. It starts the local Supabase stack, fills it with a demo org, people and fees, and runs the API with a fake Stripe:

```sh
pnpm --filter @sm/e2e seed:demo --reset --serve    # wipes the local database
pnpm --filter @sm/mobile ios                       # the app on the iOS simulator
```

Who the demo people are and how to sign in as each of them is in `docs/demo-data.md`. Sign-in codes arrive in the local mail catcher at <http://127.0.0.1:54324>.

To run the pieces yourself instead:

```sh
pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta
pnpm --filter @sm/api dev                          # the API on :8787
pnpm exec supabase stop
```

Use that exact `start` line. A bare `supabase start` also runs services the app must not reach and downloads several gigabytes of images nothing here uses.

## Checking your work

`scripts/verify` is the only definition of green. Use it instead of calling the test tools directly.

| Command                             | What it is for                                                                                                          | Needs                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `scripts/verify --fast <files>`     | A quick check of the files you just edited                                                                              | nothing                                          |
| `scripts/verify --quick`            | While working. Skips slow tests, so it is never green                                                                   | nothing (runs database tests if the stack is up) |
| `scripts/verify --flows us2,nav-03` | Only the named phone flows, while building. Never green                                                                 | Docker, Xcode, Maestro                           |
| `scripts/verify`                    | The pull request check: static, unit and database checks, plus the integration and phone tests chosen from your changes | Docker, Xcode, Maestro, JDK 21                   |
| `scripts/verify --all`              | The release check: everything on every phone setup, about 6 hours                                                       | the same                                         |

How tests are chosen from a change is in `docs/adr/0012-tiered-verification.md`.

## Other commands

- `pnpm --filter @sm/api build` then `pnpm --filter @sm/api start`: the production bundle on :8787.
- `pnpm --filter @sm/api operator <command>`: the operator CLI (create a league or org, invite a first admin, reset an admin's second step). Setup is in `specs/002-org-admin-mfa/quickstart.md` §4.

## How work happens here

- Each change starts from a one-page brief (`specs/NNN-name/brief.md`) on a branch of the same name. Most changes take the fast lane (build, quick check, one review); changes in the risky areas listed in `docs/rules.md` take the full lane (plan, tests first, security review, full check). The workflow is the leanflow plugin.
- The project's non-negotiable rules are in `docs/rules.md`.
- Decisions that outlive one feature get an ADR in `docs/adr/` (see its `README.md` for the format).
- Secrets never go into git. A pre-commit hook and `scripts/verify` both fail on a secret-shaped value or a secret file.
- `CLAUDE.md` holds the working instructions for AI coding agents in this repo.

## More reading

- `docs/beginnings.md`: the original product notes.
- `docs/research/2026-11/`: competitors, domain rules, compliance and architecture research.
- `docs/staging.md`: the hosted staging stack and the TestFlight beta.
- `docs/release-blockers.md`: what must be done before real users.
