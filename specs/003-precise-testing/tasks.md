# Tasks: Precise testing (fast PR check, full suite overnight)

**Input**: [spec.md](spec.md) and [plan.md](plan.md) (both approved 2026-12-01), [research.md](research.md), [contracts/tooling.md](contracts/tooling.md) (C1–C7), ADR [0012](../../docs/adr/0012-tiered-verification.md).

**Stories**: US1 = spec Story 1 (sign-in shortcut, PR A). US2 = Story 2 (affected-test selection, PR B). US3 = Story 3 (overnight full run, PR B). All P1, delivered in that order.

**Tests**: tests first (constitution). Each lane writes its tests before its code, and they fail first for the right reason (plan "Testing strategy").

**Rules for every lane**:
- Copy the named contract sections into the brief verbatim.
- One owner per file (plan "Lanes").
- Run `scripts/verify --quick` before reporting. If it's red only in files outside your boundary, report the error instead of editing them.
- Only the orchestrator edits this file.

**Before anything**: 002 (PR #3) is merged. Then `git switch main && git pull && git switch -c 003-precise-testing`, and set `.specify/feature.json` to `specs/003-precise-testing`.

## Phase 1: Setup

- [x] T000 Save the baselines before any run overwrites them: `.e2e/results/summary.json` (002's passing run, 2026-12-01 13:32) → `specs/003-precise-testing/verification/baseline-002-core.json`; `.e2e/results/final-summary.json` (001 `--all`) → `verification/baseline-001-all.json`. Done 2026-12-01.
- [x] T001 Create branch `003-precise-testing` from the updated `main`, set `.specify/feature.json`, and commit nothing yet. Check that `specs/003-precise-testing/` and `docs/adr/0012-tiered-verification.md` came across untouched.

## Phase 2: Foundational (spikes for PR A; blocks US1)

One agent with the stack up, about 1 h. It records results in `specs/003-precise-testing/research.md` under a new "Spike results" heading, with measured numbers only.

- [x] T002 Spike S1 (research.md S1). A scratch Node script in the session scratchpad runs against the local stack and checks three things:
  - (a) `newSession` twice in 5 s (429 or not);
  - (b) `admin.updateUserById` password + anon `signInWithPassword` → `GET /v1/me` 200, then `refreshSession` from a second client;
  - (c) 40 password sign-ins in 5 min.

  Record which D1 branch holds. If (c) hits 429 before 40, note that T011 must raise `auth.rate_limit.sign_in_sign_ups` to 300 in `supabase/config.jsonc`.
- [x] T003 Spike S2 (research.md S2). Hand-mint a session link with the S1 script; e2e build on iPhone 15; `launchApp clearState` then `xcrun simctl openurl`. Record the seconds to `kids-title`, and whether the sign-in screen sticks. If it sticks, T005 adds `E2eSessionNudge` (plan D2).

  This needs a throwaway handler. Do it in a scratch worktree (`git worktree add ../sm-spike-s2 HEAD`) and remove the worktree afterwards.
- [x] T004 Spike S3 (research.md S3). With `APP_VARIANT` unset, run `expo export --platform ios` to a scratch dir. Time it (try `--no-bytecode`) and grep for the markers. Then plant a fault (alias always → e2e) in a scratch worktree and confirm the grep catches it. Record the time and which export flags A2 uses.

**Checkpoint**: S1–S3 recorded 2026-12-01 (research.md "Spike results"). D1 password grant, D2 handler only (no `E2eSessionNudge`), D3 grep on Hermes bytecode with no `--no-bytecode`. Follow-ons:
- No rate-limit change: 240 password grants passed.
- The `Open` dialog never appears on iOS 26.5, so `start-signed-in.yaml` drops that step; T012 re-checks on the SE.
- A refresh token stays reusable until its child is used (S1b). The link token is therefore live until the app's first refresh, not "seconds" as D2 says. T017 reviews that.

## Phase 3: User Story 1: sign-in shortcut (PR A)

**Goal**: 38 phone tests start signed in through a test-only link; the 13 about sign-in keep the real screens; no other build contains the shortcut.

**Independent test**: `scripts/verify --flows nav-03,admin-us2-01` starts both signed in with no email typed. `us1-01` still types the email and code. `scripts/checks/no-e2e-in-release.sh` passes on the real tree and fails on a planted fault.

### Lane A1: app (owns `apps/mobile/{metro.config.js,metro.e2e-alias.js,metro.passkey-alias.js}`, `apps/mobile/src/e2e/**`, `apps/mobile/src/app/+native-intent.tsx`, `apps/mobile/test/e2e/**`, `apps/mobile/test/mfa/passkey-alias.test.ts`, `apps/mobile/test/auth/native-intent.test.ts`, `packages/test-authenticator/src/**`; brief: C1)

- [x] T005 [P] [US1] Tests first.
  - `apps/mobile/test/e2e/session-link.test.ts`, which imports `src/e2e/session-link.e2e.ts` with SecureStore and auth mocked. It covers:
    - flags written before `refreshSession`;
    - `lock=1` sets `biometricEnabled`;
    - a uid mismatch calls `signOut("local")`;
    - non-matching paths return false;
    - a malformed `rt` or `uid` is ignored with no auth call.
  - Extend `apps/mobile/test/mfa/passkey-alias.test.ts` into a `resolveE2eAlias` table over `undefined`, `dev`, `personal`, `prod` and `e2e` for both modules.
  - In `apps/mobile/test/auth/native-intent.test.ts`, the default module routes an `e2e/session` link to `"/"` with no auth call.
- [x] T006 [US1] Implement C1, app side:
  - `apps/mobile/src/e2e/session-link.ts` (no-op) and `apps/mobile/src/e2e/session-link.e2e.ts`, with `E2E_SESSION_LINK_MARKER`;
  - `apps/mobile/metro.e2e-alias.js` with `resolveE2eAlias`; delete `metro.passkey-alias.js` and point `metro.config.js` at the new file;
  - the first line of `redirectSystemPath` in `apps/mobile/src/app/+native-intent.tsx`;
  - `SOFT_AUTHENTICATOR_MARKER` in `packages/test-authenticator/src/`, used once in `createSoftAuthenticator`;
  - `E2eSessionNudge` in `_layout.tsx` only if T003 showed the sign-in screen sticking. That file then also belongs to this lane.

### Lane A2: bundle check (owns `scripts/checks/no-e2e-in-release.sh`, `apps/mobile/package.json`, `turbo.json`, `scripts/verify`; brief: C1 markers, plan D3, T004 result)

- [x] T007 [P] [US1] Write `scripts/checks/no-e2e-in-release.sh`: export with no variant (flags from T004), fail naming any of `E2E_SESSION_LINK_v1`, `e2e/session`, `SOFT_AUTHENTICATOR_v1`, `webauthn.create` or `SoftAuthenticator` it finds (T004: these survive Hermes bytecode; don't use `e2eSoftPasskey` or `e2ePasskeyMode`, which are in every bundle), and clean up its temp dir.

  Proof first: in a scratch worktree with the alias forced to e2e (`TRIAL-FAULT`), it exits 1. Record that in `verification/trials.md`.
- [x] T008 [US1] Wire the check:
  - add the `check:release-bundle` script to `apps/mobile/package.json`;
  - add `@sm/mobile#check:release-bundle` to `turbo.json`, cached on mobile + `packages/*/src` inputs;
  - call it from `scripts/verify` full only, not `--quick` or `--fast`;
  - also add the `e2e/runner/validate.ts` call to `scripts/verify --quick` for lane A3a (T011), since this lane owns `scripts/verify`.

  On the real tree, the check passes and the release-bundle step's time is noted.

### Lane A3a: runner (owns `e2e/runner/{harness,run,validate,plans,plans-001,plans-002}.ts`, `e2e/flows/_lib/{start-signed-in,switch-user}.yaml`, `e2e/flows/nav-03-*.yaml`, `e2e/flows/admin-us2-01-*.yaml`, `e2e/flows/TESTIDS.md`; after A1 is in the branch; brief: C1)

- [x] T009 [US1] Split `e2e/runner/plans.ts` into `plans.ts` (shared helpers and the registry), `plans-001.ts` and `plans-002.ts` with no behaviour change. `validate.ts` and `--flows us1-01` still pass.
- [x] T010 [US1] Tests first in `e2e/runner/validate.ts` cases:
  - a non-listed flow using `enter-code` fails;
  - a listed flow without `enter-email` fails;
  - a seed-position `# RUNNER: session link` marker is accepted.
- [x] T011 [US1] Implement C1, runner side:
  - `Harness.phoneSession` and `Harness.sessionLink`, one password per persona; no rate-limit change (T002c);
  - the `session` marker in `classify()`, which runs in seed position after `plan.seed`;
  - `_lib/start-signed-in.yaml` and `_lib/switch-user.yaml`, without C1's `tapOn "Open"` step (T003: no dialog on iOS 26.5; it costs about 7 s);
  - `REAL_SIGN_IN` in `validate.ts`, with `validate.ts` wired into `scripts/verify --quick`. Coordinate with A2: A2 owns `scripts/verify` and adds the call.

  Nothing logs a token value.
- [x] T012 [US1] Pilot: convert `nav-03` and `admin-us2-01`, update `TESTIDS.md`, and run `scripts/verify --flows nav-03,admin-us2-01` until it's green. Also run one converted flow on the SE (`--pass light-se`) to confirm no `Open` dialog appears there. Record per-flow seconds against the baseline JSON.

### Lanes A3b and A3c: convert the flows (parallel, after T012)

- [x] T013 [P] [US1] A3b: convert the 001 flows not in `REAL_SIGN_IN`.
  - Replace the sign-in with `_lib/start-signed-in.yaml`.
  - Mid-flow person switches become `sign-out.yaml` + `switch-user.yaml`; no `clearState`.
  - Remove the "wait until 60 s" markers except `us1-04`'s. S1a found the 429 comes only from the phone's own code send after a harness `generateLink`; converted flows don't send, so the waits go.
  - In `e2e/runner/plans-001.ts`, the `us2-03…06` seeds create the person with `h.adult()` and keep the `Persona` in `c.s`; checks stop calling `h.existing()`.

  Owns those flow files and `plans-001.ts`. Run each converted flow with `--flows` before reporting.
- [x] T014 [P] [US1] A3c: convert the 002 flows not in `REAL_SIGN_IN`, plus `a11y-02`, the same way.
  - `admin-nav-01` uses `lock=1` with `enroll: true` in place of the biometric offer.
  - The `admin-us2-04` seed changes the same way as in T013.

  Owns those flow files and `plans-002.ts`. Run each converted flow with `--flows` before reporting.

### PR A close-out

- [x] T015 [US1] Full `scripts/verify` (today's rules, nothing else running). It must be green.
- [ ] T016 [US1] **Re-check 2026-12-09:** the first green `--all` run on a quiet machine is this run (with US3 deferred, a manual or pre-release `--all`), so there's no separate timing run. Compare with the scratch script until `compare` exists. DEFERRED by the user 2026-12-01: the machine was shared with another project's simulator work, so timing waits for a quiet machine (bulk validation later). The T015 run gives a first reading (`verification/sc-002.md`). SC-002 and SC-005: one `scripts/verify --e2e-all`, then compare against `verification/baseline-002-core.json` and `baseline-001-all.json` on matching (pass, flow) pairs with retried runs excluded. Until US3's `compare` exists, use a scratch script and keep its output in `verification/sc-002.md`. Pass: mean −20 % or more, and matched pairs no slower in total.
- [x] T017 [US1] Reviews: security-reviewer (the token in the link, incl. S1b: a parent token stays reusable until its child is used; the absence check) and principal-engineer, in parallel. The principal also confirms FR-011 (nothing needs a second simulator or database stack); fix, re-run T015. Then offer the user commit + PR A.

**Checkpoint**: PR A merged. US2 and US3 start on a fresh branch off `main` (or on the same branch after a rebase, whichever the user prefers).

## Phase 4: Foundational for PR B (spikes; blocks US2 and US3)

- [x] T039 Re-check spec, plan, contracts and tasks against `main` at `49872d4` (2026-12-09): features 004–012, 114 flows, 73 migrations. Branch `003-precise-testing` was re-created off `main` the same day, and `.specify/feature.json` points here. Results: research R23–R29, plan "Re-check against main", C2 (18 areas, sub-path rules, tag rule, the 004–012 tag table), C3/C4 (`select.ts`), C5 (`FULL_LOCK`), and spec "Changed after approval" (two proposals).
- [x] T040 **USER DECISION** at the re-check gate. Decided 2026-12-09: (a) SC-001 ≤ 20 / ≤ 30 / about 35 min, as proposed; (b) **Story 3 deferred** (not in PR B) until the features and the phone-test rebalance are finished, because another project uses the simulators and the flows are about to change; (c) 18 areas and the C2 tag rule accepted. The questions were:
  - (a) SC-001's restated bands (spec "Changed after approval");
  - (b) the overnight start hour (00:00 recommended);
  - (c) the 18 areas and the tag rule (C2).

  Record the answers in spec "Changed after approval", then strike "proposed".

- [x] T018 Spike S6 (research.md S6). Done 2026-12-09: plain `node`, 0.05–0.07 s; research "S6: plain `node`…". Run `node` on a tiny erasable-syntax `.ts` CLI under Node 22.23.5 and time its start-up. If it's under 300 ms, plain `node` it is; otherwise `--experimental-strip-types`, or tsx. Record the choice for lanes B1, B3, B5 and B6.
- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T019 Spike S5 (research.md S5). `git worktree add --detach ../sports-mgmt-nightly origin/main` + `pnpm install --frozen-lockfile`; record the time and the `du`. Then `supabase stop` / `start -x …` from the worktree and check which checkout the templates mount comes from. Leave the worktree in place for T031.
- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T020 Spike S4, **USER PRESENT**. The user loads a trial LaunchAgent (`! launchctl bootstrap …` and `kickstart`; agents don't load launchd jobs). The trial runs `scripts/verify --flows nav-03` in the nightly worktree with:
  - (a) the screen locked;
  - (b) the display asleep;
  - (c) the lid closed on AC.

  Also test `git fetch origin` from the agent. Record the results. If the run fails when locked or with the lid closed, the user chooses the fallback (plan Risk 3), and it goes into the quickstart. The user then unloads the trial agent.

## Phase 5: User Story 2: affected-test selection (PR B)

**Goal**: plain `scripts/verify` runs every non-phone check, then only the phone tests linked to the branch's changes plus 3 core journeys, and says why.

**Independent test**: on a temp branch that touches only `apps/mobile/src/features/admin/OrgPage.tsx`, `node e2e/selection/cli.ts select` prints `E2E_MODE=selected` with the admin flows and the 3 core flows. A branch touching `apps/mobile/src/ui/Button.tsx` prints `E2E_MODE=shared`. A docs-only branch prints `E2E_MODE=none`.

### Lane B1: selection (owns `e2e/selection/**`, `e2e/test/selection/**`, `e2e/package.json`, `e2e/tsconfig.json`; brief: C2, C3, T018 result)

- [x] T021 [P] [US2] (Done 2026-12-09: 5 files, 97 cases, red on missing modules.) Tests first in `e2e/test/selection/`:
  - glob semantics (`*` one segment, `**` any) and each rule's example paths;
  - `select()` cases: one-area, shared, docs-only, tests-only, a changed flow, a changed `_lib` file with a transitive user, and a `plans` hunk with and without a quoted key;
  - `git.test.ts` on a **temp git repo** (`main`, a branch commit, an unstaged edit, an untracked file, a delete, a rename) asserting the changed set;
  - `check` passes on the real tree and fails naming a temp untracked `apps/mobile/src/zzz.ts`.

  Add the new files to the existing `test:unit` script in `e2e/package.json` (`tsx --test`, node:test; no Vitest, re-check R24). `cli.ts` and its modules import with `.ts` specifiers so plain `node` runs them (S6).
- [x] T022 [US2] (Done 2026-12-09: 122 unit tests; `cli.ts check` clean over 1,407 paths; migration 10 → shared; a plans hunk selects its enclosing plan; trials in a scratch worktree: one-area seasons → 16 runs, docs-only → none, plan-body edit → that flow only.) Implement C2 and C3:
  - `e2e/selection/{areas,glob,flows,git,select,cli}.ts`;
  - `RULES` finished until `cli.ts check` passes on the whole tree (1,401 tracked files at the re-check): the 18 areas of C2, the 004–012 sub-path rules ordered before `seasons`, `kids`, `notices` and `admin`, and each of the 73 migrations mapped by number;
  - a `select()` test per new area: one changed file from each of 004–012's areas selects that area's flows and no `admin` flows unless they're tagged so;
  - `CORE = ["us1-01-signin-code","us2-03-accept-confirm","admin-us2-02-accept-confirm"]`;
  - the stderr report in plan D7's format;
  - the exact stdout lines from C3.

### Lane B2: tags (owns the `tags:` line of all 51 flows and the tag section of `e2e/flows/TESTIDS.md`; brief: C2's table)

- [x] T023 [P] [US2] (Done 2026-12-09: 114 flows, 3 deviations recorded in C2; `validate.ts` 0 problems.) Replace each of the **114** flows' `tags:` with its area names from C2's table (re-check rows included), and keep story ids in `name:`. For each 004–012 row, read the flow and apply C2's tag rule: add an area only for screens it asserts. Report any row you changed against the table. Update the tag section of `TESTIDS.md`. `cli.ts check` reports no `untagged` or `unknown tag` lines once B1 lands.

### Lane B3: runner (owns `e2e/runner/run.ts`, `e2e/test/runner/**`; brief: C4)

- [x] T024 [P] [US2] (Done 2026-12-09: `e2e/test/select-runs.test.ts`, 9 cases; a separate file keeps the existing `select.test.ts` compiling.) Tests first: `selectRuns()` and `firstPassOf()` table tests in `e2e/test/select.test.ts` (re-check: the pure helpers live in `e2e/runner/select.ts`). They cover:
  - `E2E_FLOWS` exact names;
  - empty passes skipped;
  - zero runs overall → exit 1;
  - `--pass` beating `E2E_PASSES`;
  - a `PENDING` flow named in `E2E_FLOWS` runs;
  - `firstPassOf` for a main flow, an a11y tour (`dark-iphone15`) and `ipad-01`.
- [x] T025 [US2] (Done 2026-12-09; one test fixed by the orchestrator: its "not an SE smoke flow" example was in SE_SMOKE.) Implement C4 in `e2e/runner/select.ts` and `e2e/runner/run.ts`:
  - `E2E_FLOWS` and `E2E_PASSES`;
  - move the pass ids and kinds of `ALL_PASSES` into `select.ts` (`run.ts` keeps the device details); export `selectRuns` and `firstPassOf` from there. Land this first: B1's `cli.ts` imports it;
  - `summary.json` gains `commit`, `selection` and `results[].flaky`.

### Lane B4: verify and lock (owns `scripts/verify`, `scripts/lib/lock.sh`, `scripts/tests/verify-lock.test.sh`, `turbo.json`; brief: C3, C4, C5)

- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T026 [P] [US2] Tests first: `scripts/tests/verify-lock.test.sh` covers acquire, contention, a stale pid, and a wait timeout. It uses a temp git repo so the shared-git-dir path is real.
- [x] T027 [US2] (Done 2026-12-09; lock.sh deferred with Story 3; dry-run helper `VERIFY_DRY_E2E=1 scripts/verify --e2e-plan`.) Implement C5 and wire C3 and C4:
  - ~~`scripts/lib/lock.sh` (shared-git-dir lock)~~: deferred with Story 3 (it exists for the nightly worktree). `FULL_LOCK` stays; `--all` takes it like full;
  - `verify: == <step>` lines;
  - plain `scripts/verify` calls `cli.ts select` and passes `E2E_FLOWS`, `E2E_PASSES` and `E2E_COLD` to Turbo;
  - `--all`, with `--e2e-all` as a deprecated alias;
  - `cli.ts check` in `static_checks` (`--quick` and full) and `check-files` in `--fast`;
  - `turbo.json` `e2e:ios`: `env` and input exclusions per C4.

  B1 and B2 land first: the new `--quick` check is red until both exist.

### Lane B6: rules and hook (owns `.claude/hooks/session-context.sh`, `CLAUDE.md`, `.claude/skills/feature/SKILL.md`, `.claude/agents/tester.md`, `docs/release-blockers.md`, the ADR 0006 status line; brief: D14 and C6's sentences)

- [x] T028 [P] [US2] (Done 2026-12-09, "Story 3 deferred" variant: CLAUDE.md key commands + Verification contract, SKILL.md line 12 and stage 6.1, tester.md, release-blockers item 6, ADR 0006 status; the user reviews the wording at PR B.) Apply plan D14 word for word, using its 2026-12-09 "Story 3 deferred" replacements in place of the overnight sentences, and the re-check notes (CLAUDE.md's "about 1 h" and `--e2e-all` lines go; `--all` is "about 6 h") to `CLAUDE.md`, `SKILL.md`, `tester.md`, release-blockers item 6 and the ADR 0006 status line. The user approves the wording at the PR B review.

## Phase 6: User Story 3: overnight full run (DEFERRED 2026-12-09)

**Deferred by the user** until the features and the phone-test rebalance are finished (T040b). The tasks stay here as the design for that later work; PR B doesn't include them.

**Goal**: every phone test runs on `main` at least once a day when it changed, without blocking the day's work, and the next session names any failure.

**Independent test**:
1. With the agent installed, `scripts/nightly run-now --ref scratch/red-trial` (one flow broken with `TRIAL-FAULT`) writes a red `latest.json`.
2. A new session's first context names that flow and the log path.

### Lane B5: nightly (owns `scripts/nightly`, `e2e/nightly/**`, `e2e/test/nightly/**`, `specs/003-precise-testing/quickstart.md`; brief: C4 summary fields, C5, C6, T019 and T020 results)

- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T029 [P] [US3] Tests first in `e2e/test/nightly/`. They cover:
  - `due()` across midnight, a missed window, on battery, postponed, forced, and last green = `main`;
  - `result` from fixture `summary.json` files and log tails (`failedStep` from the last `verify: == <step>`);
  - `plist` keys per C6;
  - every `status --brief` sentence with C6's leading words, including the 48 h suffix;
  - `compare` on matching (pass, flow) pairs, with retried runs excluded.
- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T030 [US3] Implement `e2e/nightly/{due,result,status,plist,compare,cli}.ts` and `scripts/nightly` (`install | uninstall | tick | run-now [--ref] | postpone [hours] | resume | cancel | status`), per plan D9–D13:
  - prechecks, each recording a didn't-run with its reason;
  - `supabase stop` before and after the run;
  - `caffeinate -i -s scripts/verify --all` with `VERIFY_LOCK_WAIT=14400`;
  - the due hour from T040(b) (`due(…, hour)`; default 1 until the user decides);
  - the tick re-execs the worktree's own `scripts/nightly run`;
  - keep the last 14 logs;
  - the missed-run notice with its 5-min wait.
- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T031 [US3] Write `specs/003-precise-testing/quickstart.md`:
  - install, status, postpone, cancel and uninstall;
  - what the run takes over (stack, port 8787, simulators);
  - the S4 outcome (lock screen and lid);
  - disk use from T019.

### Lane B6 (continued)

- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T032 [US3] In `.claude/hooks/session-context.sh`, append `node e2e/nightly/cli.ts status --brief`, printing "status unavailable" if it fails. The hook still exits 0 and stays fast (under 1 s).

## Phase 7: Polish and close-out (PR B)

- [x] T033 (Done 2026-12-09: shared mode, 119/120 passed; `admin-us2-03-revoke-reshare` was a flow bug from 010's taller org page, fixed and passed alone. Non-phone checks took 24.4 min, not 7.5: `verification/timings.md`.) Full `scripts/verify` on the PR B branch (nothing else running; **ask the user for a slot**: it holds the simulator about 3 h, and another project uses it), using the new rules. The report must show `shared` mode (the branch touches `scripts/verify` and `e2e/runner/**`), so this run is also the first iPhone-15-only shared check. That's about 107 flows, about 3 h (R29). Check the load first. If it fails only on timing or timeouts, re-run only the failing flows (`--flows <full prefixes>`), never the whole suite. From its `verify: == <step>` lines, record the non-phone fixed cost in `verification/timings.md`: the SC-001 estimates assume about 7.5 min.
- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T034 **USER STEP**: `! scripts/nightly install`. Then a dry run in the job's own environment: `scripts/nightly status`, then `scripts/nightly run-now --ref <scratch>`.
- [ ] ~~DEFERRED 2026-12-09 with Story 3~~ T035 SC-004 trial:
  1. Push `scratch/red-trial` (one flow broken, `TRIAL-FAULT`).
  2. Run `scripts/nightly run-now --ref scratch/red-trial`, then start a new session and confirm its first context names the flow and log path.
  3. Delete the scratch branch, locally and on origin.

  Record the result in `verification/trials.md`.
- [x] T041 (Done 2026-12-09: 146 unit tests; `--quick` green; import expansion leaves route and screen files unchanged, and widens cross-area helpers to 50–74 flows, see `verification/selection-counts.md`.) Review fixes (2026-12-09): principal findings 1–11 and the security low finding, per plan "Review round". Owners: selection lane (e2e/selection, e2e/test/selection) and the orchestrator (scripts/verify, ADR 0012 amendment, SKILL wording).
- [x] T036 (Done 2026-12-09: security found no exploitable issue, 1 low; principal 3 high, 3 medium, 5 low; all taken in T041.) Reviews: security-reviewer and principal-engineer, in parallel, on PR B as Story 2 only (re-check 2026-12-09: the launchd, worktree and fetch parts are deferred). The principal confirms FR-011, and that the deferral leaves no dangling nightly references in the rule text. Fix, then re-run the failing parts of T033 only.
- [x] T037 (Done 2026-12-09: the user approved PR B; ADR 0012 Accepted. The user added the integration-test time (24 min before the first phone test, `verification/timings.md`) to the roadmap as its own item.) ADR 0012 → Accepted when the user approves PR B, with an amendment line: "Overnight tier deferred 2026-12-09 until the features and the phone-test rebalance are done; until then unselected flows run in `--all` before a release." The ADR's decision text stays as the target design. Offer commit + PR B, then `/retro`.
- [ ] T038 After merge (tracked here, measured later):
  - SC-001 on the first real one-area feature branch, warm build, nothing else running: ≤ 12 min for an area of ≤ 3 flows, ≤ 20 min up to about 8, about 30 min for admin until it's split. Record it in that feature's `verification/timings.md` and copy it here.
  - ~~SC-003~~: deferred with Story 3.

## Dependencies

- T000 is done. T001 waits for 002's merge.
- Phase 2 (T002–T004) blocks US1.
- In US1: A1 (T005–T006) ∥ A2 (T007–T008; T008 needs T006's markers) → A3a (T009–T012) → A3b ∥ A3c (T013 ∥ T014) → T015 → T016 → T017.
- T039 (re-check) is done; T040 (user decision) blocks T022's final `RULES`, T023 and T030's due hour. Phase 4 (T018–T020) blocks PR B. T020 needs the user present.
- Within PR B, T025's `select.ts` exports land before B1's `cli.ts select` can run (B1 tests can build against the C3 signature meanwhile).
- In PR B, B1, B2, B3, B4, B5 and B6 run in parallel. B1 and B2 must be in the branch before B4's `--quick` wiring turns on.
- T016 waits for the first green `--all` on a quiet machine.
- US3's status line (T032) needs T030. T033 waits for every lane; T034 waits for T033; T035 waits for T034.

## Parallel examples

- **PR A:** one message dispatching A1 (T005–T006) and A2 (T007, then T008 once A1's markers exist). Later, one message dispatching A3b (T013) and A3c (T014).
- **PR B:** one message dispatching B1 (T021–T022), B2 (T023), B3 (T024–T025), B4 (T026–T027), B5 (T029–T031) and B6 (T028, T032).

## Implementation strategy

- **MVP = PR A (US1).** It alone saves about a fifth of every phone run and adds the release-bundle check for 002's software passkey.
- **PR B** delivers US2 and US3 together: the PR check only becomes safe to shrink once the overnight run covers the rest (ADR 0012).
