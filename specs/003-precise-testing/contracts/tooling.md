# Tooling contracts (003)

These are the interfaces the lanes build against. Copy them verbatim into each implementer's brief. Decisions and their reasons are in [../plan.md](../plan.md) (D-numbers).

## C1. Session link (PR A, D2)

- URL: `sportsmgmt://e2e/session?rt=<refresh_token>&uid=<uuid>[&lock=1]`. Only the `e2e` variant handles it.
- Module `@/e2e/session-link` (Metro alias, `apps/mobile/metro.e2e-alias.js`):
  - `src/e2e/session-link.ts` (default; TypeScript, Jest and every non-e2e bundle):
    `export function handleE2eSessionLink(path: string): boolean { return false; }`
  - `src/e2e/session-link.e2e.ts` (test build): the same signature. It returns `true` when `path` matches `^(?:[a-z][a-z0-9+.-]*://)?/?e2e/session\?`, then runs in the background:
    1. `await ensureFreshInstall()`;
    2. `setAdultSecure(ADULT_KEYS.onboarded, uid, "true")`;
    3. `deleteSecure(SECURE_KEYS.pushPromptDue)`;
    4. if `lock=1`: `setAdultSecure(ADULT_KEYS.biometricEnabled, uid, "true")`;
    5. `getAuth().refreshSession({ refresh_token: rt })`;
    6. if `data.session?.user.id !== uid`: `signOut("local")`.
    It contains the constant `export const E2E_SESSION_LINK_MARKER = "E2E_SESSION_LINK_v1"`. Nothing is logged, and a bad `uid` or `rt` (not UUID / not `[A-Za-z0-9_-]{8,200}`) is ignored.
- `+native-intent.tsx`: first line of `redirectSystemPath`'s try block: `if (handleE2eSessionLink(path)) return "/";`.
- `metro.e2e-alias.js`:
  `resolveE2eAlias(moduleName: string, variant: string | undefined): string | null` (absolute path without extension). The table:
  - `"@/mfa/passkey/impl"` → `src/mfa/passkey/{software|native}`;
  - `"@/e2e/session-link"` → `src/e2e/{session-link.e2e|session-link}`.
  `e2e` is the only variant that gets the first file.
- `@sm/test-authenticator` exports `SOFT_AUTHENTICATOR_MARKER = "SOFT_AUTHENTICATOR_v1"`, used once in `createSoftAuthenticator` so it isn't tree-shaken.
- Runner side (`e2e/runner/harness.ts`):
  - `Harness.phoneSession(p: Persona): Promise<{ refreshToken: string }>`: password grant, one password per persona (`Map<userId, string>`);
  - `Harness.sessionLink(p: Persona, opts?: { lock?: boolean }): Promise<string>` returns the C1 URL.
- Flow marker: `# RUNNER: session link for $EMAIL -> SESSION_LINK` (or `$EMAIL2`; `-> SESSION_LINK` for both). `classify()` returns `{ t: "session", who: 1|2, lock: /lock on/i.test(text) }`. It runs even in seed position, after `plan.seed`. The persona is looked up by address in `c.s` (each plan stores its personas there).
- Sub-flows:
  - `_lib/start-signed-in.yaml` (env `LINK`): `launchApp {clearState: true, clearKeychain: true}`, then `openLink: ${LINK}`, then `runFlow when visible "Open": tapOn "Open"`, then `extendedWaitUntil` id `kids-title|kids-empty|accept-sentence|accept-submit|admin-accept-sentence` (20 s).
  - `_lib/switch-user.yaml` (env `LINK`): the same without `launchApp`. It starts on the sign-in screen after `_lib/sign-out.yaml`.
- `validate.ts`: `REAL_SIGN_IN = [us1-01-signin-code, us1-02-magic-link, us1-03-biometric-lock, us1-04-biometric-fallback, us1-05-add-child, us1-06-dob-invalid, us1-07-age-gate, edge-code-back, edge-signout-everywhere, us2-02-link-signed-out, admin-us1-01-first-admin-passkey, a11y-01-tour, ipad-01-smoke]`. A flow in the list must reference `enter-email`, and a flow outside it must not reference `enter-email` or `enter-code`.

## C2. Area map (PR B, D5): `e2e/selection/areas.ts`

```ts
export const AREAS = ["auth","kids","guardian-invites","guardians","admin","admin-mfa","notices","navigation","a11y",
  "seasons","teams","staff","coach","league","registration","rosters","schedules","chat"] as const;   // 004–012 added the second row (re-check 2026-12-09)
export type Area = (typeof AREAS)[number];
export type Target = { areas: Area[] } | "shared" | "none" | "plans";
export interface Rule { glob: string; to: Target; why?: string }   // first match wins; `*` = one segment, `**` = any
export const RULES: Rule[];   // every path from `git ls-files` + untracked must match; no catch-all
export const CORE: string[];  // flow base names (plan D6)
```

Starting rules, in order. The implementer finishes the list until `cli.ts check` passes on the tree.

- **none**:
  - `docs/**`, `specs/**`, `.specify/**`, `.claude/**`, `**/*.md`;
  - `apps/*/test/**`, `packages/*/test/**`, `supabase/tests/**`, `packages/eslint-plugin-local/**`;
  - `scripts/checks/**`, `scripts/nightly`, `scripts/lib/**`, `scripts/tests/**`;
  - `e2e/selection/**`, `e2e/nightly/**`, `e2e/test/**`, `e2e/runner/validate.ts`;
  - `biome.json`, `.gitignore`, `.github/**`, `apps/mobile/{eslint.config.mjs,jest.config.js}`, `apps/*/vitest.config.*`.
- **plans**: `e2e/runner/plans*.ts`.
- **shared**:
  - repo and e2e: `e2e/runner/**`, `e2e/package.json`, `e2e/tsconfig.json`, `e2e/payloads/**`, `scripts/verify`, `pnpm-lock.yaml`, `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.nvmrc`;
  - mobile: `apps/mobile/{app.config.ts,metro*.js,package.json,tsconfig.json,babel.config.js}`, `apps/mobile/assets/**`, `apps/mobile/src/app/{_layout,index,+native-intent}.tsx`, `apps/mobile/src/app/(tabs)/_layout.tsx`, `apps/mobile/src/{ui,api,a11y,forms,e2e}/**`, `apps/mobile/src/features/common/**`, `apps/mobile/src/auth/{session.tsx,supabase.ts,secure-storage.ts}`, `apps/mobile/src/lock/{LockGate,PrivacyCover}.tsx`, `apps/mobile/src/config.ts`;
  - packages: `packages/theme/**`, `packages/contracts/src/{index,errors,links}.ts`, `packages/contracts/src/api/{index,common}.ts`, `packages/*/package.json`, `packages/domain/src/index.ts`;
  - API: `apps/api/src/{app,index,config,context,deps}.ts`, `apps/api/src/{middleware,auth}/**`, `apps/api/src/db/*.ts`, `apps/api/src/db/queries/cursor.ts`, `apps/api/{package.json,build.mjs,tsconfig.json}`;
  - database: `supabase/{config.jsonc,seed.sql,seed-roles.sql}`, `supabase/migrations/*_{01,02,06,07,08,09,13,14,18,19,20}_*.sql`.
- **auth**: `apps/mobile/src/app/{(auth),(onboarding),auth}/**`, `apps/mobile/src/auth/**` (the rest), `apps/mobile/src/onboarding/**`, `apps/mobile/src/lock/**` (the rest), `apps/api/src/routes/{me,links,health}.ts`, `apps/api/src/db/queries/me.ts`, `apps/api/src/links/**`, `packages/contracts/src/api/{account,health}.ts`, `packages/domain/src/phone.ts`, `supabase/templates/**`.
- **kids**: `apps/mobile/src/app/(tabs)/kids/[childId]/confirm/**` → guardian-invites (listed first). Then `apps/mobile/src/app/(tabs)/kids/**` (except `_layout.tsx`, below), `apps/mobile/src/features/children/**`, `apps/api/src/routes/children.ts`, `apps/api/src/db/queries/children.ts`, `packages/contracts/src/api/children.ts`, `packages/domain/src/{dob,relationship}.ts`, `supabase/migrations/*_03_*.sql`.
- **guardian-invites**: `apps/mobile/src/app/invite/**`, `apps/mobile/src/features/invites/**`, `apps/api/src/routes/invites.ts`, `apps/api/src/db/queries/invites.ts`, `packages/contracts/src/api/invites.ts`, `supabase/migrations/*_{04,11}_*.sql`.
- **guardians**: `apps/mobile/src/features/guardians/**`, `apps/api/src/routes/guardians.ts`, `apps/api/src/db/queries/guardians.ts`, `packages/contracts/src/api/guardians.ts`, `supabase/migrations/*_12_*.sql`.
- **admin-mfa** (listed before admin): `apps/mobile/src/mfa/**`, `apps/mobile/src/features/admin/{MfaCheck,MfaSetup,TotpSetup,AdminGate,gateState}.*`, `apps/api/src/mfa/**`, `apps/api/src/routes/mfa.ts`, `apps/api/src/db/queries/mfa.ts`, `packages/contracts/src/api/mfa.ts`, `packages/test-authenticator/**`, `supabase/migrations/*_{16,22}_*.sql`.
- **admin**: `apps/mobile/src/app/(tabs)/admin/**` (except `_layout.tsx`), `apps/mobile/src/app/admin-invite/**`, `apps/mobile/src/features/admin/**`, `apps/api/src/routes/{admin,admin-invites}.ts`, `apps/api/src/db/queries/admin.ts`, `apps/api/src/{admin,operator}/**`, `packages/contracts/src/api/admin.ts`, `packages/domain/src/orgActivity.ts`, `supabase/migrations/*_{15,21,23}_*.sql`.
- **navigation** (listed before notices and kids): `apps/mobile/src/app/(tabs)/*/_layout.tsx`, `apps/mobile/src/features/notices/{origin.ts,useOriginBack.tsx}`.
- **notices**: `apps/mobile/src/app/(tabs)/{activity,account}/**`, `apps/mobile/src/features/notices/**`, `apps/mobile/src/push/**`, `apps/api/src/push/**`, `apps/api/src/routes/{notices,activity,push-registrations}.ts`, `apps/api/src/db/queries/{notices,activity}.ts`, `packages/contracts/src/{push.ts,api/notices.ts,api/push-registrations.ts}`, `packages/domain/src/activity.ts`, `supabase/migrations/*_{05,17}_*.sql`.

**Areas from 004–012** (re-check 2026-12-09, research R25–R26). First match wins, so the nested admin sub-paths come **before** `seasons`, and all of these come after `navigation`'s `_layout.tsx` rule but before the 001–002 `kids`, `notices` and `admin` rules (they claim `kids/*/teams/**`, `kids/sign-up/**`, `activity/chat-*/**` and the admin season tree):

- **shared** (added): `apps/api/src/routes/withConflict.ts`, `apps/api/src/db/queries/{authz,invite-rows}.ts`, `packages/domain/src/activityParts.ts`, migrations `*_{38,39,41,46,54}_*.sql` (roles, permissions and authz used by every staff-facing area).
- **admin-mfa** (added): migration `*_55_*.sql` (MFA elsewhere).
- **schedules**: `apps/mobile/src/app/(tabs)/admin/*/seasons/*/schedule.tsx`, `…/teams/*/{schedule,add-event}.tsx`, `…/teams/*/events/**`, `apps/mobile/src/app/(tabs)/teams/*/{schedule,add-practice}.tsx`, `apps/mobile/src/app/(tabs)/teams/*/events/**`, `apps/mobile/src/app/(tabs)/kids/*/teams/**`, `apps/mobile/src/features/schedules/**`, `apps/api/src/routes/{schedules,team-schedule,child-schedule}.ts`, `apps/api/src/db/queries/schedules.ts`, `packages/contracts/src/api/schedules.ts`, `packages/domain/src/schedule.ts`, migrations `*_{67,68,69}_*.sql`.
- **chat**: `apps/mobile/src/app/(tabs)/chat/**` (except `_layout.tsx`, navigation), `apps/mobile/src/app/(tabs)/admin/**/teams/*/chat.tsx`, `apps/mobile/src/app/(tabs)/activity/chat-{room,report}/**`, `apps/mobile/src/features/chat/**`, `apps/api/src/routes/{chat,chat-live,chat-reports}.ts`, `apps/api/src/live/**`, `apps/api/src/db/queries/{chat,chat-cursor}.ts`, `packages/contracts/src/api/chat.ts`, `packages/domain/src/chat.ts`, migrations `*_{70,71,72,73}_*.sql`.
- **rosters**: `…/teams/*/add-players.tsx`, `apps/mobile/src/features/rosters/**`, `apps/api/src/routes/rosters.ts`, `apps/api/src/db/queries/{rosters,rosterCounts}.ts`, `packages/contracts/src/api/rosters.ts`, migrations `*_{64,65,66}_*.sql`.
- **registration**: `apps/mobile/src/app/(tabs)/admin/*/seasons/*/registration{.tsx,s/**}`, `apps/mobile/src/app/(tabs)/kids/sign-up/**`, `apps/mobile/src/features/registration/**`, `apps/api/src/routes/registrations.ts`, `apps/api/src/db/queries/registrations.ts`, `packages/contracts/src/api/registrations.ts`, `packages/domain/src/registration.ts`, migrations `*_{61,62,63}_*.sql`.
- **staff** (006 staff and roles, 007 office): `…/teams/*/add-staff.tsx`, `apps/mobile/src/app/(tabs)/admin/*/staff/**`, `apps/mobile/src/features/staff/**`, `apps/api/src/routes/staff.ts`, `apps/api/src/db/queries/staff.ts`, `packages/contracts/src/api/staff.ts`, `packages/domain/src/staff.ts`, migrations `*_{36,37,40,42,43,44,45,47,48,49,50,51,52,53}_*.sql`.
- **teams**: `apps/mobile/src/app/(tabs)/admin/*/seasons/*/divisions/*/teams/**` (the rest), `apps/mobile/src/features/teams/**`, `apps/api/src/routes/teams.ts`, `apps/api/src/db/queries/teams.ts`, `packages/domain/src/team.ts`, migrations `*_{30,31,32,33,34,35}_*.sql`.
- **seasons**: `apps/mobile/src/app/(tabs)/admin/*/seasons/**` (the rest, divisions included), `apps/mobile/src/features/seasons/**`, `apps/api/src/routes/seasons.ts`, `apps/api/src/db/queries/seasons.ts`, `packages/contracts/src/api/seasons.ts`, `packages/domain/src/season.ts`, migrations `*_{24,25,26,27,28,29}_*.sql`.
- **coach**: `apps/mobile/src/app/(tabs)/teams/**` (the rest, except `_layout.tsx`), `apps/mobile/src/features/coach/**`, `apps/api/src/routes/coach.ts`, `apps/api/src/db/queries/coach.ts`.
- **league**: `apps/mobile/src/app/(tabs)/admin/league/**`, `apps/mobile/src/features/admin/{LeaguePage,useLeagueQueries}.*` (they sit in the admin folder; this rule must come before `admin`'s `features/admin/**`), `apps/api/src/routes/leagues.ts`, `apps/api/src/db/queries/leagues.ts`, `packages/contracts/src/api/leagues.ts`, `packages/domain/src/leagueActivity.ts`, migrations `*_{56,57,58,59,60}_*.sql`.
- **none** (added): `e2e/two-device/**` (run by hand with `--two-device`, never by verify).

`packages/contracts/src/api/teams.ts` doesn't exist: teams' contract lives in another file, and `cli.ts check` finds anything these rules miss. A **new migration is unmapped** until its feature claims it in `RULES` (no `*.sql` catch-all), so every feature with a migration adds one line here. That's deliberate: the author decides whether it's that feature's area or `shared`.

**Flow tags**: each flow's `tags:` line lists only area names, for example `tags: [admin, navigation]`. The story id stays in `name:`.

**Tag rule (re-check 2026-12-09):** tag the area the flow is about, plus an area only when the flow **asserts** that area's screens, not when it just passes through them. Every 004–012 flow opens from the admin tab, so tagging them `admin` would make the admin area about 60 flows. Passing through is covered by `shared` (tab layout, UI kit), the `_lib` transitive rule and the overnight run.

| Flow | tags |
|---|---|
| us1-01, us1-02, us1-03, us1-04, us1-07, edge-code-back, edge-signout-everywhere | [auth] |
| us1-05, us1-06 | [kids] |
| us2-01, us2-03, us2-04, us2-06, us2-07, us2-08, edge-already-guardian, edge-limit | [guardian-invites] |
| us2-02 | [guardian-invites, auth] |
| us2-05 | [guardian-invites, notices] |
| us2-09 | [kids, guardians] |
| us2-10, us3-01, us3-03, us3-04, us3-05 | [guardians] |
| us3-02 | [guardians, notices] |
| nav-01, nav-02 | [navigation, notices] |
| nav-03 | [navigation, kids] |
| nav-04 | [navigation] |
| admin-us1-01, admin-us2-02 | [admin, admin-mfa] |
| admin-us1-02, admin-us1-03, admin-us1-05, admin-us3-02, admin-us3-03 | [admin-mfa] |
| admin-us1-04, admin-us2-01, admin-us2-03, admin-us2-04, admin-us2-06, admin-us2-07, admin-edge-limit, admin-edge-already-admin | [admin] |
| admin-us2-05 | [admin, notices] |
| admin-nav-01 | [navigation, admin, notices] |
| admin-nav-02 | [navigation, admin] |
| a11y-01 | [a11y, auth, kids] |
| a11y-02 | [a11y, admin] |
| ipad-01 | [a11y] |
| *004–012 (re-check 2026-12-09; lane B2 confirms each against the tag rule by reading the flow)* | |
| a11y-03-seasons-tour | [a11y, seasons] |
| a11y-04-teams-tour | [a11y, teams] |
| a11y-05-staff-tour | [a11y, staff] |
| chat-012-a11y | [a11y, chat] |
| admin-seasons-* (8, not nav) | [seasons] |
| admin-seasons-nav-01, admin-seasons-nav-02 | [seasons, navigation] |
| admin-teams-* (8, not nav) | [teams] |
| admin-teams-nav-01 | [teams, navigation] |
| admin-staff-* (10, not nav, 007's three included), office-007-us2 | [staff] |
| admin-staff-nav-01 | [staff, coach, navigation] |
| coach-us3-01, coach-us3-02 | [coach] |
| coach-notices-01 | [coach, notices] |
| admin-008-standalone-org, admin-008b-us1, admin-008b-us2 | [league] |
| reg-009-us1, us2, us3 | [registration] |
| reg-009-nav-01 | [registration, navigation] |
| roster-010-us1, us2, us5 | [rosters] |
| roster-010-us3 | [rosters, coach] |
| sched-011-us1, us2, us3, us6 | [schedules] |
| sched-011-us4 | [schedules, coach] |
| sched-011-us5 | [schedules, kids] |
| sched-011-nav-01 | [schedules, navigation, notices] |
| chat-012-us1, us2, us3, us5 | [chat] |
| chat-012-us4 (admin room) | [chat, teams] |
| chat-012-us6 (report) | [chat, notices] |
| chat-012-nav-01 | [chat, navigation, notices] |

**B2 deviations (T023, 2026-12-09), each by the tag rule:** `admin-staff-edge-delete-refused` [staff, teams]; `admin-teams-us4-01-copy` [teams, seasons]; `sched-011-us6-team-refusals` [schedules, seasons]. **Sizes as tagged:** seasons 12 [+1], teams 11 [+1]; the rest as below.

**Area sizes** (iPhone 15 runs, before the 3 core journeys; dark-pass a11y tours in brackets): auth 8 [+1], kids 5, guardian-invites 10, guardians 7, admin 13 [+1], admin-mfa 7, notices 10, navigation 13, seasons 10 [+1], teams 10 [+1], staff 12 [+1], coach 6, league 3, registration 4, rosters 4, schedules 7, chat 7 [+1]. Numbers are approximate until B2 lands; `cli.ts select` prints the exact set.

## C3. Selection CLI (D7): `node e2e/selection/cli.ts <command>`

- `check`: exit 1, printing one `unmapped: <path>`, `untagged: <flow>`, `unknown tag <t>: <flow>` or `missing core: <name>` line per problem.
- `check-files <path>...`: the same, for the given paths only (used by `--fast`).
- `select [--base <ref>]`: the report goes to stderr (format in plan D7). stdout carries exactly these lines:

```text
E2E_MODE=none|selected|shared
E2E_FLOWS=<comma-separated exact flow base names, empty for none/shared>
E2E_PASSES=<comma-separated pass ids, empty for none>
E2E_COLD=0|1
```

- Base: `git merge-base HEAD origin/main`, else `main`. Changed files = `git diff --name-only --no-renames <base>` ∪ `git ls-files --others --exclude-standard`.
- A flow's pass for selection is the first pass in `ALL_PASSES` order whose `selectFlows(kind, …, {all: true})` includes it: `light-iphone15` for main flows, `dark-iphone15` for the a11y tours, `ipad` for `ipad-01`. Re-check 2026-12-09: pass kinds and `selectFlows` live in the pure module `e2e/runner/select.ts` (R24), so `ALL_PASSES` (ids and kinds; no device code) moves there too, and `firstPassOf(flow: string): string` is exported from `select.ts`, not `run.ts`. `cli.ts` imports `select.ts` and never imports `run.ts`, which starts a run on import.

## C4. Runner (D8)

- Env:
  - `E2E_FLOWS` (exact base names). When set, only these run, each pass filtered by both its `match` and the list.
  - `E2E_PASSES`: the same as `--pass`; `--pass` wins.
  - With `E2E_FLOWS` set, empty passes are skipped without error, but zero runs overall exits 1.
- Exported pure helper, in `e2e/runner/select.ts`: `selectRuns(allFlows: string[], passes: Pass[], env: { flows?: string[]; passes?: string[]; only?: string[]; all?: boolean }): { pass: string; flows: string[] }[]`. It wraps `selectFlows`. A flow named in `E2E_FLOWS` runs even when it matches `PENDING`, the same as `--only` does today: a branch's own new flows are "changed flow files" and must pass in its PR check.
- Tests: extend `e2e/test/select.test.ts` (node:test through the existing `tsx --test` script; no Vitest).
- `summary.json` adds `commit` (from `git rev-parse HEAD`), `selection` (`{mode, flows, passes}` or `null`) and `results[].flaky` (`ok && attempts > 1`).
- `turbo.json` `e2e:ios`: `env: ["E2E_ALL","E2E_FLOWS","E2E_PASSES"]`, and inputs add `"!$TURBO_ROOT$/e2e/selection/**"`, `"!$TURBO_ROOT$/e2e/nightly/**"`, `"!$TURBO_ROOT$/e2e/test/**"`.

## C5. Verify lock and steps (D10)

- `scripts/lib/lock.sh` defines `lock_dir`, `lock_acquire <what>`, `lock_release`, `lock_holder` and `lock_held`. The directory is `$(git rev-parse --path-format=absolute --git-common-dir)/sm-verify/lock/`, holding `pid`, `started` (epoch) and `what` (`full`, `all`, `flows`, `nightly`).
- Re-check 2026-12-09 (R27): it replaces today's per-checkout `FULL_LOCK` (`node_modules/.cache/verify-full.pid`, taken by full and `--flows`), and every `full_running` check becomes `lock_held`. `INTEG_LOCK` (written by the API integration tests) stays as it is: it guards one checkout's test data, not the simulator.
- Acquire is an atomic `mkdir`. A dead pid is treated as stale and removed. While held, it polls every 30 s until `VERIFY_LOCK_WAIT` seconds have passed (default 0), then fails: `verify: <what> run started <time> (pid N) holds the check lock; …`.
- verify prints `verify: == <step> (HH:MM:SS)` (local clock time) before each step: `static`, `turbo`, `release-bundle`, `stack`, `db-reset`, `db-lint`, `advisors`, `pgtap`, `integration`, `e2e`.
- Modes:
  - `--all` = full with `E2E_ALL=1` and no selection;
  - `--e2e-all` = `--all`, with "deprecated: use --all" on stderr.

## C6. Nightly (D9–D13)

**Deferred 2026-12-09** with Story 3, and C5's `lock.sh` with it. PR B keeps only C5's `verify: == <step>` lines and the `--all` / `--e2e-all` modes.

- State directory: `$(git rev-parse --path-format=absolute --git-common-dir)/sm-verify/nightly/`. It holds `latest.json`, `history.jsonl`, `postpone-until` (epoch), `force` (contains a ref or empty), `run.pid`, and `logs/`, which keeps the last 14 logs.
- Worktree: `$SM_NIGHTLY_WORKTREE`, default `<repo-parent>/<repo-name>-nightly`, detached at `origin/main`.
- Agent label `dev.sportsmgmt.nightly`, plist `~/Library/LaunchAgents/dev.sportsmgmt.nightly.plist`. Keys:
  - `Label`;
  - `ProgramArguments` `[/bin/bash, <worktree>/scripts/nightly, tick]`;
  - `StartInterval` 900;
  - `RunAtLoad` true;
  - `LimitLoadToSessionType` Aqua;
  - `EnvironmentVariables` {`PATH`, `HOME`, `JAVA_HOME`};
  - `StandardOutPath`/`StandardErrorPath` → `<state>/logs/agent.log`;
  - `ProcessType` Background.
- `latest.json`, and each `history.jsonl` line:

```ts
interface NightlyResult {
  schema: 1; commit: string; subject: string; ref: string;            // ref = "origin/main" unless run-now --ref
  trigger: "schedule" | "missed" | "run-now";
  startedAt: string; finishedAt: string | null; durationSecs: number | null;   // ISO 8601, local offset
  outcome: "running" | "green" | "red" | "didnt-run";
  reason: string | null;            // didnt-run: "on battery" is NOT recorded (it just waits); "Docker not running", "disk: 9 GiB free", "port 8787 busy", "fetch failed", "lock wait timed out", "cancelled"
  failedStep: string | null;        // from the last `verify: == <step>` line
  failing: { pass: string; flow: string; note?: string }[];
  flaky: { pass: string; flow: string }[];
  logPath: string; e2eSummaryPath: string | null;
}
```

- `due(now: Date, s: { lastAttemptStart?: Date; lastGreenCommit?: string; mainCommit: string; postponeUntil?: Date; force: boolean; onAC: boolean; running: boolean }, hour = 1): boolean`
- `status --brief` sentences: plan D12, with exactly these leading words: `Last full run on main: green`, `Last full run on main: RED`, `Last full run on main DID NOT RUN`, `A full run on main is running now`, `Overnight full run not installed`. The 48 h flag is the suffix `(N h old: …)`.
- Commands: `scripts/nightly install | uninstall | tick | run-now [--ref <ref>] | postpone [hours] | resume | cancel | status`. Exit 0 on success. `install` and `uninstall` are run by the user.

## C7. Rule text (D14)

The plan's D14 gives the replacement sentences for `CLAUDE.md`, `.claude/skills/feature/SKILL.md`, `.claude/agents/tester.md`, `docs/release-blockers.md` item 6 and ADR 0006's status line. Lane B6 applies them word for word, and the user approves them at the PR B review.
