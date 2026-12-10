# Implementation Plan: Precise testing (fast PR check, full suite overnight)

**Branch**: `003-precise-testing` (created from `main` after 002 merges) | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md) (approved 2026-12-01) | **Plan**: approved by the user 2026-12-01 with recommendations 1–3

**Input**: `specs/003-precise-testing/spec.md`

**Artifacts**:
- [research.md](research.md): facts R1–R22 and spikes S1–S6.
- [contracts/tooling.md](contracts/tooling.md): interfaces C1–C7, to copy into implementer briefs verbatim.
- ADR [0012](../../docs/adr/0012-tiered-verification.md): Proposed; it supersedes ADR 0006's PR rule.

## Summary

- **PR A (Story 1).** Most phone tests stop signing in through the screens.
  - Before the flow, the runner mints a real session from the local auth server: a password grant with a throwaway per-persona password.
  - It hands the app the session's refresh token in a link that only the test build handles (`sportsmgmt://e2e/session?…`).
  - The handler marks that adult as onboarded and redeems the token with `refreshSession`.
  - A Metro alias swaps in a no-op module in every other variant, and a release-bundle grep proves it's absent.
  - Side effects: the 60 s same-address waits and one Maestro restart per sign-in go away.
- **PR B (Stories 2 and 3).**
  - One map file assigns every tracked path to areas, `shared` or `none`. Flow `tags:` become area names.
  - `scripts/verify` diffs the branch against its merge base with `origin/main`, uncommitted and untracked files included.
    - It runs all non-phone checks, then only the chosen flows plus a short core set, and prints why each was chosen.
    - `scripts/verify --all` runs everything on every phone setup.
  - A LaunchAgent ticks every 15 min. When a run is due (01:00 or later, on AC power, `main` changed since the last green run, not postponed), it runs `--all` in a detached worktree of `origin/main`.
    - It waits on a verify lock that now lives in the shared git dir.
    - It writes a `latest.json` that the SessionStart hook prints.

## Re-check against main (2026-12-09, before PR B)

PR A shipped. This plan dates from 2026-12-01, before features 004–012. The facts are research R23–R29 and S6. What changed in PR B:

1. **Areas: 9 → 18** (D5, C2). Added `seasons`, `teams`, `staff` (006 and 007 office), `coach`, `league` (008/008b), `registration`, `rosters`, `schedules`, `chat`. The admin route tree now nests other areas' screens, so C2 lists sub-path rules first.
2. **Tag rule** (C2): tag what the flow asserts, not what it passes through. Otherwise every 004–012 flow is `admin`, and an admin PR runs about 60 flows.
3. **Flows: 51 → 114** (B2 re-tags all 114). Today's tags are feature words plus story ids; none are area names.
4. **Migrations: 23 → 73.** Each existing one is mapped by number (C2). A new migration stays unmapped until its feature claims it in `RULES`, which is one line per feature.
5. **Code location** (C3/C4): `selectRuns`, `firstPassOf` and `ALL_PASSES` go into the pure `e2e/runner/select.ts`, which exists since blocker 29. Tests use node:test via the existing `tsx --test`, not Vitest. **No new devDependency.**
6. **`PENDING`** (C4): a flow named in `E2E_FLOWS` runs even if it's pending, like `--only`. A branch's new flows must pass in its own PR check.
7. **Lock** (C5): the shared lock replaces `FULL_LOCK` only. `INTEG_LOCK` stays.
8. **S6 done:** plain `node` runs the CLIs (60 ms).
9. **Budget re-measured** (R28–R29): flows average about 95–105 s here, not the 80 s estimated. Per area, with about 7.5 min fixed cost (unmeasured since 002, probably more) and about 5 min for the 3 core journeys:

| Area size (iPhone 15 runs) | Areas | Estimated PR check |
|---|---|---|
| 3–4 | league, registration, rosters | about 18–20 min |
| 5–7 | kids, coach, guardians, admin-mfa, schedules, chat | about 21–26 min |
| 8–10 | auth, guardian-invites, notices, seasons, teams | about 27–31 min |
| 12–13 (+ a dark tour) | staff, admin, navigation | about 33–36 min |
| shared | every main flow on iPhone 15 (107) | **about 3 h** |
| `--all` (overnight, release) | about 227 runs on 5 passes | **about 6 h** |

   - SC-001's "≤ 12 min for ≤ 3 flows" band can't be met with 3 core journeys at these flow times. The user's 2026-12-09 brief asks for "about 15–30 min for a one-area change", which matches the table except for the three largest areas. **The user decides how to restate SC-001** (spec "Changed after approval").
   - Shared mode is about as long as today's full check, minus the SE and largest-text passes. It isn't a speed-up. Only the rebalance (fewer flows) shortens it.
10. **Decided 2026-12-09:** SC-001 restated as proposed in item 9 (≤ 20 / ≤ 30 / about 35 min); 18 areas and the C2 tag rule accepted; **Story 3 (the overnight run) deferred** until the features and the phone-test rebalance are done. PR B is Story 2 only. Lane B5, T032's status line and the shared-git-dir lock move to that later work. The `verify: == <step>` lines, `--all` and the `summary.json` fields stay in PR B, because they're useful on their own. Until the overnight run exists, the unselected flows run only in a manual `--all`. That's the release check (release-blockers item 6), and the user can run it at a quiet moment. A mis-tagged flow or a largest-text regression is then caught at that run, not within a day (Constitution XI trade, below).
11. **The overnight run is about 6 h**, not 3–4 (Risk 5). With a 01:00 start it ends about 07:00, later under the other project's load. **The user decides the start hour** (recommended: 00:00).

### Review round (2026-12-09, stage 7)

- **Import expansion** (principal finding 2): folders don't bound areas. 73 modules are imported by other areas' code (for example `db/queries/seasons.ts` is used by the schedules, rosters and registration routes). With the overnight run deferred, nothing else catches that before `--all`.
  - So `select` also adds the areas of every file that imports a changed file, transitively, stopping at `shared` importers (root layouts, `app.ts`, the contracts index).
  - Area sets grow; the counts are in `verification/` after the fix.
- **Other fixes:**
  - `kids/*/invite.tsx` → guardian-invites; `kids/*/{hand-off,remove}.tsx` → guardians.
  - `_lib/*.js` refs are followed, and `e2e/flows/**` is no longer a blanket `none`.
  - `validate.ts` → shared (the runner imports it).
  - `check` fails a flow no pass runs (`unrunnable:`).
  - The base never silently falls back to `HEAD`.
  - The wiring test uses a temp repo.
  - `scripts/verify`: `--fast` passes repo-relative paths, `--all` clears an inherited selection, and `--e2e-plan` is always dry.
  - ADR 0012 gains the deferral amendment.

### Found here that matters for the next feature (UI redo + test rebalance); not done here

- **Every UI-redo slice is a shared-mode PR.** Tokens, fonts, the row component, the tab bar and loading/error states live in `packages/theme`, `apps/mobile/src/ui/**`, `features/common/**` and `(tabs)/_layout.tsx`, all `shared`. Each slice's PR check then runs all 107 iPhone 15 flows (about 3 h) until the rebalance cuts the flow count. **Do the rebalance first, or in slice (a).** At about 25 journey flows, shared mode costs about 50 min.
- **Flows that assert copy or layout will break in bulk.** About 20 `admin-seasons`/`admin-teams` flows already needed scroll and centering fixes at largest text (blocker 17). The redo should expect to rewrite, not patch, those.
- **Area tags are per flow.** When the rebalance merges flows into journeys, each journey's tags become the union of what it asserts. A journey spanning 4–5 areas joins all of their PR sets. Keep journeys to one or two areas, or accept larger sets.
- **`SE_SMOKE`, `A11Y` and `MAIN` in `select.ts` name flows by prefix.** The rebalance must update them together with `CORE` and the C2 tag table, or `cli.ts check` reports `missing core`.
- **Component tests are `none` in the area map** (`apps/*/test/**`), so moving screen details into jest-expo makes those checks cheap on every PR: they always run in the non-phone part.

## Technical Context

**Language/Version**: unchanged: TypeScript ~6.0.3, Node 22.23.5, bash 3.2 for `scripts/`. New tooling modules are **erasable-syntax TypeScript run by plain `node`** (built-in type stripping, S6), so launchd and the hooks need no `tsx`.

**Primary Dependencies**: no new runtime packages and, after the re-check, no new devDependency: `@sm/e2e` already has a `test:unit` script (`tsx --test`, node:test), which the new tests join. Also used: supabase-js (`auth.admin.updateUserById`, `signInWithPassword`, `refreshSession`), Maestro, `xcrun simctl`, `launchctl`, `pmset`, `git worktree`.

**Storage**: no database change. Files: the lock and nightly state in `<git-common-dir>/sm-verify/`, the nightly worktree at `../sports-mgmt-nightly`, the plist in `~/Library/LaunchAgents/`.

**Testing**: node:test (via `tsx --test`) in `e2e/test/**` (selection, map, tags, nightly due-logic, results, plist, status text, a temp-git-repo diff fixture). jest-expo for the link handler and the alias. A bash test for the lock. `e2e/runner/validate.ts` extended and wired into `--quick`.

**Target Platform**: the user's MacBook (macOS 26.6, one simulator at a time, FR-011), iOS 26.5 simulators. **Project Type**: dev tooling in the monorepo; the only app-code change is in the test build.

**Performance Goals**: SC-001 as restated 2026-12-09: one-area PR ≤ 20 min for an area of ≤ 4 flows, ≤ 30 min up to about 10, about 35 min for staff, admin and navigation until they're split; SC-002 phone-test average −20 %; SC-005 `--all` no slower.

**Constraints**: one simulator and one Supabase stack (FR-011). No secrets or personal data in logs or URLs, apart from local throwaway test tokens (D2). Loading a launchd job is a user step.

**Scale/Scope**: 51 flows at planning (71 runs in the default set, R13), 9 areas, about 45 files in PR A (38 flows). **PR B after the re-check:** 114 flows (135 runs in the core set, R23), 18 areas, about 30 tooling files plus the `tags:` line of all 114 flows.

## Constitution Check

| Principle / constraint | Effect | Status |
|---|---|---|
| I Tenant isolation | The pgTAP persona × table matrix and the integration tests still run in **every** PR check. Non-phone checks are never selected away. | Pass |
| II–VIII, X, XII | No data, messaging, payment, document or rule change. Personas stay `@example.test`. | N/A |
| IX Third parties | No new outbound call. The nightly runs `git fetch origin` only. | Pass |
| XI Accessibility | Every PR still runs the ESLint a11y rules and the jest a11y tests. The dark-mode tours run on PRs touching the areas they visit. The largest-text SE pass moves to overnight and release. A red overnight result is fixed before new work (FR-009). **Trade:** a largest-text regression in a non-shared change is caught within a day, not before merge. The user approves it at this gate. | Pass (trade stated) |
| XI, after the 2026-12-09 deferral | With no overnight run, the largest-text SE pass and the unselected flows run only in `--all` (before each release, release-blockers item 6). Release still requires that pass, so XI holds at release. **Trade:** a regression is found at the next `--all`, not the next morning. The user chose this 2026-12-09. | Pass (trade stated) |
| XIII Mobile-first | Unchanged. | N/A |
| Secrets | The link carries a local, single-use refresh token for a throwaway user on the local stack. The module holds no keys. The release bundle is grep-checked (D3). | Pass |
| Workflow: "`scripts/verify` is the single definition of green" | Plain `scripts/verify` stays the PR green. `--all` is the overnight and release check (ADR 0012). **No amendment needed.** | Pass |
| Workflow: tests first | Per lane, below. | Pass |

## Project Structure

```text
specs/003-precise-testing/  plan.md · research.md · contracts/tooling.md · quickstart.md (B5) · tasks.md · verification/
docs/adr/0012-tiered-verification.md (new) · docs/adr/0006-… (status line only, B6)
apps/mobile/  metro.config.js · metro.e2e-alias.js (new, replaces metro.passkey-alias.js)
              src/e2e/session-link.ts · src/e2e/session-link.e2e.ts (new) · src/app/+native-intent.tsx
              test/e2e/session-link.test.ts (new) · test/mfa/passkey-alias.test.ts · test/auth/native-intent.test.ts
packages/test-authenticator/src/  (marker constant)
scripts/  verify · checks/no-e2e-in-release.sh (A) · lib/lock.sh · tests/verify-lock.test.sh · nightly (B)
e2e/runner/  harness.ts · run.ts · validate.ts · plans.ts → plans.ts + plans-001.ts + plans-002.ts
e2e/flows/  _lib/start-signed-in.yaml · _lib/switch-user.yaml (new) · 38 flows converted (A) · 114 re-tagged (B; 51 at planning) · TESTIDS.md
e2e/selection/{areas,glob,flows,git,select,cli}.ts · e2e/nightly/{due,result,status,plist,compare,cli}.ts · e2e/test/**   (B)
e2e/package.json · e2e/tsconfig.json · turbo.json · apps/mobile/package.json
.claude/hooks/session-context.sh · CLAUDE.md · .claude/skills/feature/SKILL.md · .claude/agents/tester.md · docs/release-blockers.md   (B6)
```

## Decisions (each with the options considered and what it gives up)

**D1. How the phone gets a real session: a password grant** (C1, `Harness.phoneSession`).
- **How:** set a random password once per persona with `admin.updateUserById`, then call `signInWithPassword` on a fresh anon client.
  - The phone gets its own `auth.sessions` row, apart from the persona's API session.
  - So the per-`session_id` MFA check (R6) and gotrue's revocations behave as after a real sign-in.
- **Rejected:**
  - generateLink + verifyOtp (today's persona path): the 60 s per-address limit (R10) would make person switches slower than today. Kept only if S1(a) finds no 429.
  - The runner reading the OTP from Mailpit: breaks scenario 1-1's "no mail fetched".
  - Self-signed JWTs: not issued by the auth server (fails 1-4).
- **Gives up:** the phone's `amr` is `password`. Nothing reads `amr` (R6). Local test users get a password hash.
- **If S1(c) shows the 30-per-5-min sign-in limit binding:** set local `auth.rate_limit.sign_in_sign_ups: 300`.

**D2. How the session reaches the app: an e2e-only link** (C1).
- **The link:** `sportsmgmt://e2e/session?rt=…&uid=…[&lock=1]`.
- **The handler**, called first in `redirectSystemPath`:
  1. waits for the first-launch wipe (R2);
  2. writes `onboarded.<uid>`, clears `pushPromptDue` and optionally sets `biometricEnabled.<uid>`;
  3. **then** calls `refreshSession`, so `Index` → `nextOnboardingRoute()` already sees the flags (R3, R4).
- **If S2 shows the app stuck on sign-in:** add `E2eSessionNudge` to `_layout.tsx`, aliased the same way, with a default that renders `null`. It calls `router.replace("/")` on the first `signedIn`.
- **Rejected:**
  - The runner writing the Keychain: `simctl` has no generic-password API, and it would have to copy supabase-js's storage format and chunking.
  - Launch arguments: need a native module.
  - A hidden route: routes are files, so it would ship in every build.
- **A token in a URL is acceptable only here.** The build talks to a local stack with throwaway users, and the link carries only a refresh token, which is single-use (rotation, 10 s reuse window, R11).
  - Maestro prints commands unresolved (`${SESSION_LINK}`), and the runner never logs values.
  - So a leaked line is dead within seconds.
  - Real sign-in links stay governed by release-blockers item 1.

**D3. Proving absence** (FR-001, scenario 1-3).
- **(a) Alias.** `metro.e2e-alias.js` resolves `@/e2e/session-link` and `@/mfa/passkey/impl` to their e2e files for `APP_VARIANT=e2e` only. A jest test covers `undefined`, `dev`, `personal` and `prod`.
- **(b) Bundle grep.** `scripts/checks/no-e2e-in-release.sh` runs `expo export --platform ios` with no variant and fails on the markers `E2E_SESSION_LINK_v1`, `e2e/session` and `SOFT_AUTHENTICATOR_v1`. That also closes the same unchecked gap for 002's software passkey (R8).
- **(c) Wiring.** Turbo task `@sm/mobile#check:release-bundle`, cached on the mobile and package sources. It runs in full and `--all`, not `--quick`.
- **Gives up:** about 60–90 s when a PR touches the mobile app (S3 measures).
- **Rejected:** the alias alone (the passkey's status today): it proves the mapping, not the shipped bundle.

**D4. Which flows keep the real sign-in** (FR-002).
- **Keep real:**
  - the spec's 9: `us1-01` to `us1-07`, `edge-code-back`, `edge-signout-everywhere`;
  - **4 more, by FR-002's "sign-up" rule. The user confirms these:**
    - `us2-02-link-signed-out`: signs in with an invite pending;
    - `admin-us1-01-first-admin-passkey`: the first admin signs up from the operator link;
    - `a11y-01-tour` and `ipad-01-smoke`: they screenshot the sign-in and code screens at a11y sizes and on iPad.
- **The other 38** start with `_lib/start-signed-in.yaml`.
- **Mid-flow switches.** The 11 person switches inside a flow become `sign-out.yaml` + `switch-user.yaml`. There's no `clearState`, so the e2e passkey survives (R15).
  - 7 of the 8 "wait until 60 s" markers go (`us1-04` keeps real sign-in and its wait).
  - `admin-nav-01` uses `lock=1` with `enroll: true` in place of the biometric offer.
- **Seeds** that let the phone sign a new person up (`us2-03…06`, `admin-us2-04`):
  - now create that person with `h.adult()` and keep the `Persona` in `c.s`;
  - their checks stop calling `h.existing()`, which would hit the 60 s limit.
- **Old sub-flows.** `_lib/enter-email`, `enter-code`, `skip-onboarding` and `profile` remain, used only by the 13.
- **Enforcement.** `validate.ts` checks the `REAL_SIGN_IN` list (C1) and is wired into `--quick`.

**D5. The area model** (FR-003, FR-004; C2).
- **Nine areas:** `auth`, `kids`, `guardian-invites`, `guardians`, `admin`, `admin-mfa`, `notices`, `navigation`, `a11y`.
  - **Re-check 2026-12-09: 18.** Plus `seasons`, `teams`, `staff`, `coach`, `league`, `registration`, `rosters`, `schedules`, `chat`, one per feature 004–012 (007 office joins `staff`; 008 and 008b are `league`). Rules and sizes are in C2.
  - `guardians` (remove, hand off, leave) is split from `guardian-invites` so that neither is 15 flows.
- **One map file:** `e2e/selection/areas.ts`, typed data with comments.
  - First-match rules map **every** tracked and untracked path to areas, `shared`, `none` or `plans`.
  - There's no catch-all, so a new file is unmapped until someone claims it.
- **`plans`:** `e2e/runner/plans*.ts` select the flows whose quoted key appears in a changed hunk. A hunk with no key, such as a shared seed helper, counts as shared.
  - This matters because every feature that adds flows edits a plans file.
- **Flow tags:** each flow's `tags:` hold only area names; story ids stay in `name:`. The table is in C2.
- **Flow runs per area:** auth 9, kids 5, guardian-invites 14 runs (11 files), guardians 7, admin 15, admin-mfa 7, notices 6, navigation 6, a11y 3. (At planning; for all 18 areas after the re-check, see C2 "Area sizes".)
- **Rejected:**
  - Deriving areas from `_lib` use: every admin flow runs `mfa-passkey-setup`, so admin-mfa would always mean 17 flows.
  - A JSON or YAML map: no types, no comments, and YAML needs a parser.
  - A new Maestro header key: unknown keys risk Maestro's parser.

**D6. Core journeys: the user's call. The spec's "~6" doesn't fit SC-001.**

Budget, from measured figures plus estimates marked "est.":
- non-phone checks: about 6 min (002, measured);
- e2e setup: about 1.5 min (DB reset 13 s; warm build 19–90 s est.; boot + install + warm-up about 40 s est.);
- a converted flow: about 80 s est. (106 s average minus about 25 s; S2 measures).

That is **about 7.5 min before the first flow**.

| Option | Core set | One-area PR, kids (5 flows) | Admin PR (15 flows) | Gives up |
|---|---|---|---|---|
| **1 (recommended)** | 3: `us1-01-signin-code`, `us2-03-accept-confirm`, `admin-us2-02-accept-confirm` (about 4.5 min) | about 19 min | about 31 min | SC-001's 12 min, except for docs-only and tiny areas |
| 2 (spec) | 6: option 1 plus `us3-03-handoff`, `admin-us1-01-first-admin-passkey`, `admin-us3-02-coadmin-reset` | about 23 min | about 34 min | the same, plus about 4 min on every PR |
| 3 | none: shared changes already run everything, and overnight catches mis-tags | about 14 min | about 27 min | a break in another area shows up the next morning, not at the PR |

- SC-001's 12 min needs option 3 **and** an area of about 3 flows, or fewer flows overall. Pruning duplicate phone tests is the spec's out-of-scope follow-up.
- `CORE` is one array, so any option is a one-line change.
- **Recommendation:** option 1, with SC-001 restated as "≤ 20 min for a one-area PR, ≤ 12 min when the area has ≤ 3 flows".
- **Decided 2026-12-01:** option 1. After the consistency check found the admin case (about 31 min), the user accepted three bands: ≤ 12 min for ≤ 3 flows, ≤ 20 min up to about 8, about 30 min for admin until the area is split.

**D7. The changed files, the unmapped-file check, and the report** (C3).
- **Changed files:**
  - the base is the merge base with `origin/main` (else `main`);
  - changed files are `git diff --name-only --no-renames <base>` plus untracked files, so committed, staged, unstaged and deleted changes all count;
  - there's no fetch inside verify, so a stale `origin/main` only widens the diff.
- **Selection:**
  - any `shared` file selects every flow on iPhone 15: `light-iphone15` and `dark-iphone15`, per spec 2-2;
  - otherwise, the union of:
    - the flows tagged with a touched area;
    - changed flow files;
    - flows that `runFlow` a changed `_lib` file, transitively;
    - `plans` hits;
    - `CORE`, when any area was touched;
  - only `none` files: no phone tests.
  - Each chosen flow runs on its **first** pass only.
- **`cli.ts check` runs in `static_checks`** (both `--quick` and full). It names each unmapped file, untagged flow, unknown tag and missing core flow.
- **Per edit:** `--fast` runs `check-files` on the edited paths (about 100 ms).
- **Example report**, on stderr:

```text
verify: phone tests: base origin/main@1a2b3c4, 9 changed files
  admin      <- apps/api/src/routes/admin.ts, apps/mobile/src/features/admin/OrgPage.tsx (+2)
  changed    admin-us2-03-revoke-reshare.yaml
  core       us1-01-signin-code, us2-03-accept-confirm, admin-us2-02-accept-confirm
  running    17 runs on light-iphone15, 1 on dark-iphone15; 37 flows left to the overnight run
  build      warm (a cold build adds about 6 min; not counted against the PR target)
```

- **The other two cases print:** "only docs/specs/tooling/tests changed: no phone tests" and "shared code changed (apps/mobile/src/ui/Button.tsx): every phone test on iPhone 15".
- **Rejected:**
  - Diffing against `main` without the merge base: that counts main's newer commits as the branch's.
  - Committed changes only: an agent's uncommitted work would escape selection.

**D8. Runner and Turbo** (C4).
- **Env:** the runner takes `E2E_FLOWS` (exact names) and `E2E_PASSES`. `turbo.json` declares both in `e2e:ios.env`.
  - Turbo's strict mode passes only declared variables (R18), and declaring them puts them in the cache key.
  - So a cache hit means the same selection on the same inputs, which is a valid replay.
- **`summary.json` gains:**
  - `commit`;
  - `selection`;
  - a `flaky` field on each result.
- **Cache inputs:** the `e2e:ios` inputs exclude `e2e/{selection,nightly,test}/**`, so tooling edits don't invalidate the phone-test cache.
- **Flags:** `--e2e-all` stays as a deprecated alias of `--all`.

**D9. The overnight runner** (FR-007; C6).
- **The agent:** a LaunchAgent with `StartInterval 900` and `RunAtLoad`.
  - launchd folds ticks missed during sleep into one tick on wake.
  - `RunAtLoad` covers the laptop having been off.
- **The tick** decides `due()`, a pure function in `e2e/nightly/due.ts`. A run is due when all hold:
  - not already running;
  - not postponed;
  - on AC power (`pmset -g batt`), unless forced;
  - forced, **or** the newest 01:00 is after the last attempt **and** `origin/main` isn't the last green commit.
- **A missed run** that starts between 07:00 and midnight posts a macOS notification first, then waits 5 min so the user can postpone it.
- **The tick then:**
  1. runs `git fetch origin main`;
  2. detaches the worktree at `origin/main`;
  3. runs `pnpm install --frozen-lockfile` if the lockfile changed;
  4. **re-execs the worktree's own `scripts/nightly run`**, so `main`'s code always runs `main`.
- **`run`:**
  1. Prechecks, each of which records a didn't-run with its reason:
     - disk ≥ 15 GiB;
     - Docker (`open -ga Docker`, wait up to 180 s);
     - ports 8787/8788 free;
     - `simctl` and `maestro` present;
     - the Node version.
  2. `supabase stop`: the stack may hold another checkout's config and template mount (R19).
  3. `caffeinate -i -s scripts/verify --all` with `VERIFY_LOCK_WAIT=14400` (scenario 3-4).
  4. `supabase stop` again, so the user's next check starts the stack from their own checkout.
- **Results:** exit 0 is green. Anything else is red, with `failedStep` taken from verify's new `verify: == <step>` lines and the failing and flaky flows from `summary.json`.
- **Rejected:**
  - `StartCalendarInterval` alone: no run after a power-off, and it can't wait for AC.
  - cron: skips runs during sleep.
  - A self-hosted GitHub runner: a service and tokens, and the spec defers cloud runs.
- **Gives up:** up to 15 min of latency, and a missed run starts at the next wake on power (spec 3-3).

**D10. One lock for every checkout** (C5).
- **Where:** a `mkdir` lock in `<git-common-dir>/sm-verify/lock/`, shared by the main checkout and the nightly worktree. Today's lock is per checkout (R17).
  - `full`, `--all` and `--flows` fail at once naming the holder, or wait up to `VERIFY_LOCK_WAIT` seconds.
  - `--quick` skips pgTAP while it's held, as today.
- **Rejected:** `flock` (not on macOS by default); a lock under `$HOME` (it wouldn't follow the clone).

**D11. Where results live** (FR-008; schema in C6).
- `<git-common-dir>/sm-verify/nightly/` holds `latest.json`, `history.jsonl` (for SC-003), the control files, and the last 14 logs.
- It's outside every work tree, needs no ignore rule and is visible from any worktree.
- **Rejected:** `~/Library/Application Support` (doesn't follow the clone); the repo's `.e2e` (per checkout).

**D12. What a session sees at start** (FR-008, FR-009).
- `session-context.sh` appends `node e2e/nightly/cli.ts status --brief`. If that fails, it prints "status unavailable".
- **The possible lines:**
  - "Last full run on main: green (date, sha, duration; flaky: …)".
  - "**RED** … Failing: <pass> <flow> (<note>) … Log: <path>. **Fix this first: make it task 1, before any feature work.**"
  - "DID NOT RUN: <reason>. Last green: <date>".
  - "running now".
  - "not installed".
- **Staleness:** any result older than 48 h gets "(N h old …)". Only a green result under 48 h old reads as green.

**D13. Commands.** `scripts/nightly install | uninstall | tick | run-now [--ref] | postpone [hours] | resume | cancel | status`.
- `install` and `uninstall` are **user steps** (`! scripts/nightly install`): agents don't load launchd jobs.
- `run-now` works through `launchctl kickstart`, so it runs in the job's own environment.
- `--ref` exists only for the SC-004 trial.

**D14. Rule text** (FR-010; applied word for word by lane B6).
- **Re-check 2026-12-09, Story 3 deferred: these replace the overnight sentences below until it ships.**
  - CLAUDE.md, `--all`: "`scripts/verify --all` (every check, every phone test on every phone setup, about 6 h: the release check; run it at a quiet moment, never beside another project's simulator work)".
  - CLAUDE.md, Verification contract, second sentence: "Phone tests the PR check doesn't choose run only in `scripts/verify --all`: before a release, or when the user asks."
  - Not added: the `scripts/nightly …` commands line, SKILL.md's stage 0 bullet and its stage 8 sentence.
  - SKILL.md line 12: "the PR check (`scripts/verify`); `scripts/verify --all` covers every other phone test before a release".
  - release-blockers item 6: "`scripts/verify --all` green on the release commit: every phone test on every phone setup, about 6 h."
  - The rest of D14 stands as written.
- **`CLAUDE.md`, key commands.**
  - "`scripts/verify` (the PR check: all non-phone checks plus the phone tests chosen from the branch's changes against `origin/main` and the core journeys; prints what it chose and why)".
  - "`scripts/verify --all` (every check, every phone test on every phone setup, about 6 h: the overnight run on `main` and the release check)".
  - Re-check 2026-12-09: CLAUDE.md's current line for plain `scripts/verify` says "e2e core set, about 1 h uncached". It goes, replaced by the sentence above, and so does the `--e2e-all` line ("about 2 h"). `--flows` stays as it is.
  - "`scripts/nightly status | run-now | postpone | cancel`".
  - Drop `--e2e-all`.
- **`CLAUDE.md`, Verification contract.**
  - "`scripts/verify` is the PR check and the only green for a PR. Run it at the start of `/feature` stage 6, after review fixes and before committing a code change."
  - "Every phone test runs overnight on `main` (`--all`). The session's first context shows that result; when it's red or didn't run, fixing that comes first."
- **`/feature` SKILL.md.**
  - Line 12: "the full `scripts/verify`" becomes "the PR check (`scripts/verify`); the overnight run covers every other phone test".
  - Stage 0: a new first bullet, "If the session context says the last full run on main is red or didn't run, fix that first."
  - Stage 6.1: "full run" becomes "PR check".
  - Stage 8: "After merge, the next overnight run checks `main`."
- **`.claude/agents/tester.md:30`:** "full `scripts/verify`" becomes "`scripts/verify` (the PR check)".
- **`docs/release-blockers.md` item 6:** "`scripts/verify --all` green on the release commit (an overnight result for that exact commit counts)".
- **ADR 0006 status line:** "Accepted (2026-11-29). Its 2026-11-30 'Before a PR' rule is superseded by 0012."
- **Stop hook:** unchanged. `--quick` now includes the map and tag check, so an agent that adds an unmapped file is stopped at turn end.

## Risks

1. **SC-001 as written** (D6): the user's call at this gate.
2. **SC-002 may land near 20 %.** Estimate: 38 flows × ~20 s, 7 × 60 s waits removed, ~11 switches × 25 s, ~38 fewer Maestro restarts = 1,500–1,900 s of ~7,900 s (19–24 %). S2 replaces the guess.
3. **A locked screen or closed lid at 01:00 may break the simulators** (S4). Fallback, the user's call: "don't lock on power, leave the lid open", or the run happens at the next unlock.
4. **The overnight run takes the stack, port 8787 and the simulators.** `bootOnly(exclusive)` shuts other simulators down; a dev server or simulator left running at night is stopped or makes the run a didn't-run. Stated in the quickstart and the 5-min notice.
5. **`--all` is about 6 h now** (re-check R29: about 227 runs at about 95 s). A 1 am start ends about 7 am, later under the other project's load. The user picks the start hour (recommended 00:00); SC-005 measures it.
6. **A mis-tagged flow passes the PR and fails overnight.** Fixing the tag is part of the fix (spec edge case); the `_lib` and `plans` rules narrow the gap.
7. **Test-only paths differ from real ones:** `amr` (unread, R6) and skipped onboarding screens (covered by the 13 real flows).
8. **Disk:** worktree, ~5 GB derived data, logs. The 15 GiB precheck makes a full disk a didn't-run, not a red.

## Testing strategy (tests first; each fails before its code exists)

- **A1.** `test/e2e/session-link.test.ts` imports `session-link.e2e` with SecureStore and auth mocked: flags written before `refreshSession`; uid mismatch signs out; other paths return false; malformed `rt` ignored. The alias test covers four variants. `native-intent.test.ts`: with the default module an `e2e/session` link routes `"/"` with no auth call.
- **A2.** A planted fault (alias → e2e for prod, `TRIAL-FAULT`, scratch worktree) makes `no-e2e-in-release.sh` exit 1.
- **A3.** `validate.ts` cases: a non-listed flow using `enter-code` fails; a seed-position session marker is accepted. Then the pilots with `scripts/verify --flows nav-03,admin-us2-01`.
- **B1.** Glob semantics; each rule's example paths; `select()` cases (one-area, shared, docs-only, tests-only, changed flow, changed `_lib` with a transitive user, `plans` hunk with and without a key). `git.test.ts` builds a **temp git repo** (`main`, branch commit, unstaged edit, untracked file, delete, rename) and asserts the changed set. `check` passes on the real tree and fails naming a temp untracked `apps/mobile/src/zzz.ts`.
- **B3.** `selectRuns()` and `firstPassOf()` table tests. **B4.** `verify-lock.test.sh`: acquire, contention, stale pid, wait timeout.
- **B5.** `due` across midnight, missed window, battery, postpone, force, last-green-same-sha; `result` from fixture `summary.json` files and log tails; `plist` keys; every `status` sentence incl. the 48 h flag. **B6.** Text only; the review reads it.

## Lanes (after 002 merges; branch `003-precise-testing` off `main`)

**T000 (orchestrator, first):** save the 002 run's `.e2e/results/summary.json` as `verification/baseline-002-core.json` before any run overwrites it. Save `.e2e/results/final-summary.json` (001 `--all`) as `verification/baseline-001-all.json`.

**PR A.** First, spikes S1–S3: one agent, the stack up, about 1 h. Then:

| Lane | Owns (one owner per file) | After |
|---|---|---|
| A1 app | `apps/mobile/{metro.config.js,metro.e2e-alias.js,metro.passkey-alias.js}`, `src/e2e/**`, `src/app/+native-intent.tsx`, `test/e2e/**`, `test/mfa/passkey-alias.test.ts`, `test/auth/native-intent.test.ts`, `packages/test-authenticator/src/**` | — |
| A2 bundle check | `scripts/checks/no-e2e-in-release.sh`, `apps/mobile/package.json`, `turbo.json`, `scripts/verify` | A1's markers (C1) |
| A3a runner | `e2e/runner/{harness,run,validate,plans,plans-001,plans-002}.ts` (splits plans first), `_lib/{start-signed-in,switch-user}.yaml`, the pilots `nav-03` and `admin-us2-01`, `TESTIDS.md` | A1 in the branch |
| A3b 001 flows | the converted 001 flows, `plans-001.ts` | A3a |
| A3c 002 flows | the converted 002 flows, `a11y-02`, `plans-002.ts` | A3a |

- A1 and A2 run in parallel. A3b and A3c run in parallel.
- Then the full `scripts/verify` (today's rules), the SC-002 run, review, and the PR.

**PR B.** First, the spikes: S4 (the user present for the launchd and lock-screen parts), S5, S6. Then:

| Lane | Owns | Needs (verbatim in the brief) |
|---|---|---|
| B1 selection | `e2e/selection/**`, `e2e/test/selection/**`, `e2e/package.json`, `e2e/tsconfig.json` | C2, C3; imports `firstPassOf` from B3's `select.ts` (B3 lands it first, or B1 builds against the C3 signature) |
| B2 tags | the `tags:` lines of all 114 flows, the tag section of `TESTIDS.md` | C2's table and tag rule |
| B3 runner | `e2e/runner/run.ts`, `e2e/runner/select.ts`, `e2e/test/select.test.ts` (re-check: the pure helpers live in `select.ts`) | C3's `firstPassOf`, C4 |
| B4 verify/lock | `scripts/verify`, `scripts/lib/lock.sh`, `scripts/tests/verify-lock.test.sh`, `turbo.json` | C3, C4, C5 |
| B5 nightly | `scripts/nightly`, `e2e/nightly/**`, `e2e/test/nightly/**`, `specs/003-precise-testing/quickstart.md` | C4 summary fields, C5, C6 |
| B6 rules + hook | `.claude/hooks/session-context.sh`, `CLAUDE.md`, `.claude/skills/feature/SKILL.md`, `.claude/agents/tester.md`, `docs/release-blockers.md`, the ADR 0006 status line | D14, C6 sentences |

- All six run in parallel.
- B1 and B2 land in the branch first: B4's new `--quick` check is red until both exist.
- Then the full check, then the **user step** `! scripts/nightly install`, then a dry run in the job's own environment: `scripts/nightly status`, then `run-now --ref <scratch>`.
- ADR 0012 goes to Accepted with the user's PR B approval.

## Measurement plan

| SC | Baseline | How it's measured | Pass |
|---|---|---|---|
| SC-001 | 2 h 18 min, 002's PR check (spec) | First real one-area feature branch after PR B: wall clock of `scripts/verify`, warm build (`E2E_COLD=0`), nothing else running. Recorded in that feature's `verification/timings.md` and copied here. | the restated SC-001 bands |
| SC-002 | `baseline-002-core.json` (iPhone 15 and SE runs) | After PR A, one `scripts/verify --all`. `node e2e/nightly/cli.ts compare <before> <after>` averages over the **same (pass, flow) pairs**, variants included and retried runs excluded on both sides. | mean down 20 % or more |
| SC-003 | — | `history.jsonl` after 7 days, against the days in `git log origin/main --since=7.days`. Each day with a commit has a green, red or reasoned didn't-run. | 7 results, no unexplained gap |
| SC-004 | — | `scripts/nightly run-now --ref scratch/red-trial` on a commit with one flow broken (`TRIAL-FAULT`), then a new Claude session: its first context names the flow and the log path. Delete the scratch branch afterwards. | named in the first context |
| SC-005 | Per pair: `baseline-001-all.json` for 001's flows, the 002 core run for 002's flows (no `--all` with 002's flows exists) | The SC-002 `--all` run, per pair, with the total reported too | the matched pairs no slower in total |

## Complexity Tracking

None: no constitution violations.
