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
export const AREAS = ["auth","kids","guardian-invites","guardians","admin","admin-mfa","notices","navigation","a11y"] as const;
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

**Flow tags**: each flow's `tags:` line lists only area names, for example `tags: [admin, navigation]`. The story id stays in `name:`.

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
- A flow's pass for selection is the first pass in `ALL_PASSES` order whose `match` includes it. Exported from `run.ts` as `firstPassOf(flow: string): string`.

## C4. Runner (D8)

- Env:
  - `E2E_FLOWS` (exact base names). When set, only these run, each pass filtered by both its `match` and the list.
  - `E2E_PASSES`: the same as `--pass`; `--pass` wins.
  - With `E2E_FLOWS` set, empty passes are skipped without error, but zero runs overall exits 1.
- Exported pure helper: `selectRuns(allFlows: string[], passes: Pass[], env: { flows?: string[]; passes?: string[]; only?: string[] }): { pass: string; flows: string[] }[]`.
- `summary.json` adds `commit` (from `git rev-parse HEAD`), `selection` (`{mode, flows, passes}` or `null`) and `results[].flaky` (`ok && attempts > 1`).
- `turbo.json` `e2e:ios`: `env: ["E2E_ALL","E2E_FLOWS","E2E_PASSES"]`, and inputs add `"!$TURBO_ROOT$/e2e/selection/**"`, `"!$TURBO_ROOT$/e2e/nightly/**"`, `"!$TURBO_ROOT$/e2e/test/**"`.

## C5. Verify lock and steps (D10)

- `scripts/lib/lock.sh` defines `lock_dir`, `lock_acquire <what>`, `lock_release`, `lock_holder` and `lock_held`. The directory is `$(git rev-parse --path-format=absolute --git-common-dir)/sm-verify/lock/`, holding `pid`, `started` (epoch) and `what` (`full`, `all`, `flows`, `nightly`).
- Acquire is an atomic `mkdir`. A dead pid is treated as stale and removed. While held, it polls every 30 s until `VERIFY_LOCK_WAIT` seconds have passed (default 0), then fails: `verify: <what> run started <time> (pid N) holds the check lock; …`.
- verify prints `verify: == <step>` before each step: `static`, `turbo`, `release-bundle`, `stack`, `db-reset`, `db-lint`, `advisors`, `pgtap`, `integration`, `e2e`.
- Modes:
  - `--all` = full with `E2E_ALL=1` and no selection;
  - `--e2e-all` = `--all`, with "deprecated: use --all" on stderr.

## C6. Nightly (D9–D13)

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
