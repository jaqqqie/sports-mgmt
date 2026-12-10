# Feature Specification: Precise testing (fast PR check, full suite overnight)

**Feature Branch**: `003-precise-testing` (to be created after 002 is committed)

**Created**: 2026-12-01

**Status**: Approved by the user 2026-12-01; plan approved 2026-12-01 (targets changed, see "Changed after approval")

**Input**: User description: "we need to be more precise about our testing. we don't need a user to open the app and login/signup for every single test if that code has not been touched." … "if we merge them to main can we have a hook or something … that starts the scans and while that's running start working on our next features and only have a few tests for the next feature, say under 10 mins) and then once that's merged again have the full suite run? … my computer is not very good so we can't just spin up 10 emulators."

## Who this is for

The people who build the app: the user (the product owner, who reviews and merges) and the Claude agents that write and check the code. Nothing here changes what parents or admins see in the app.

## Why (measured, not estimated)

- **Last full check (002, 2026-12-01):** 2 h 18 min. The non-phone checks took about 6 minutes: lint, types, unit tests, phone-screen tests, database tests and server tests. The end-to-end phone tests were the other 2 h 12 min: 71 test runs, one at a time, on one simulator.
- **The same check after 001 (2026-11-30):** 1 h 15 min. One feature added about an hour, and every future feature will add more.
- **Per test:** a phone test run averages 111 s. On average 29 s of that is launching the app and signing in through the email-code screen. All 51 phone test files sign in that way, but only about 9 are about sign-in or first-time setup.
- **What the PR rule requires today:** the full check before every PR (ADR 0006). So every PR waits over 2 hours, and the wait grows with each feature.
- **The machine:** the user's laptop can't run many simulators at once. One phone test at a time stays the norm.
- **Re-check 2026-12-09 (before PR B):** features 004–012 took the phone tests from 51 to 114, at about 95–105 s each on this machine. The core set (every main flow on iPhone 15 plus the SE smoke set and the dark and largest-text tours) is now 135 runs, about 3½ h by that arithmetic. A one-area PR check is estimated at 18–36 min depending on the area (plan, "Re-check against main").

## Delivery

Two PRs, each usable on its own:

- **PR A, the sign-in shortcut (Story 1).** It speeds up every phone test, under the current rules.
- **PR B, choosing tests by change, plus the overnight full run (Stories 2 and 3).** These ship together. Once a PR stops running every test, the overnight run is what keeps every test running at least once a day.
- **Changed 2026-12-09 (the user):** PR B ships **Story 2 only**. Story 3 (the overnight run) is **deferred** until the features and the phone-test rebalance are finished. Until then, the tests a PR check doesn't choose run only when someone runs `scripts/verify --all` (before a release, release-blockers item 6). A break outside a PR's areas can therefore go unnoticed until that run.

## User Scenarios & Testing *(mandatory)*

### User Story 1: Phone tests start where they're needed (Priority: P1)

A phone test about, say, confirming a co-admin starts already signed in as the right person, on the right screen. It doesn't type an email, fetch a code from the test mail server or click through onboarding. Only the tests that are about sign-in, sign-up, onboarding, biometric lock and sign-out go through those screens.

**Why this priority**: it's the cheapest large saving (about a quarter of every phone test). It needs no change to the rules, and it also removes the test mail server as a source of flaky failures from most tests.

**Independent Test**: run the phone test set before and after. The sign-in tests still type the email and code. Every other test starts signed in. The total phone-test time drops by about the measured sign-in share.

**Acceptance Scenarios**:

1. **Given** a phone test that isn't about sign-in or onboarding, **When** it starts, **Then** the app opens signed in as that test's person, past onboarding, with no email typed and no mail fetched.
2. **Given** the sign-in, magic-link, biometric lock, biometric fallback, sign-out-everywhere, code-entry Back, date-of-birth, age-gate and add-first-child tests, **When** they run, **Then** they still go through the real screens exactly as today.
3. **Given** the app built for the App Store or for a real device (any build that isn't the test build), **When** someone opens the shortcut link, **Then** nothing happens: the shortcut isn't in that build at all, and an automated check proves it.
4. **Given** a test that started signed in, **When** it uses any feature that needs a real session (server calls, the admin Face ID check, sign-out), **Then** it behaves exactly as after a real sign-in. The session is a real one issued by the auth server for that test person, not a fake.

---

### User Story 2: The PR check runs only what the change can affect (Priority: P1)

When a branch is ready, `scripts/verify` runs every fast check (everything except phone tests) and then only the phone tests linked to the code the branch changed, plus three core journeys. A PR that touches a small area (4 or fewer phone tests) finishes in about 20 minutes, an area of up to about 10 in about 30, and the largest areas (staff, admin, navigation) in about 35 until they're split (re-check 2026-12-09), and that result is what lets a PR merge.

**Why this priority**: it's the change that takes the PR wait from hours to minutes, and it keeps the wait flat as features are added.

**Independent Test**: on a branch that changes only the admin screens, the check runs the admin phone tests and the core journeys, and none of the guardian-invite tests. On a branch that changes the navigation shell, it runs every phone test. On a docs-only branch, it runs no phone tests.

**Acceptance Scenarios**:

1. **Given** a branch whose changes are all inside one area (for example the admin screens and admin server routes), **When** `scripts/verify` runs, **Then** it runs all fast checks, the phone tests tagged for that area, and the core journeys, and reports which phone tests it chose and why.
2. **Given** a branch that touches shared code (the app's navigation shell, theme, shared UI parts, API client, auth/session code, database permission rules, migrations that change shared tables, the test runner itself, or the build/dependency files), **When** the check runs, **Then** it runs every phone test on iPhone 15, as today, and says why.
3. **Given** a branch that changes only docs, specs or agent tooling, **When** the check runs, **Then** it runs no phone tests and says so.
4. **Given** a new source file or folder that no area claims, **When** the fast check runs, **Then** it fails and names the file, so an unmapped file can't go untested.
5. **Given** a branch where a phone test file itself changed, **When** the check runs, **Then** that test runs, whatever its area.
6. **Given** someone wants the old behaviour, **When** they run `scripts/verify --all`, **Then** every phone test on every phone setup runs, as the full check does today.

---

### User Story 3: The full suite runs overnight on main, and its result is waiting next session (Priority: P1)

After work merges to `main`, the full suite runs in a separate copy of `main` at night, or whenever it's asked for. That's every phone test on every phone setup, plus everything else. It never touches the branch being worked on. The result is shown at the start of the next Claude session; if it's red, fixing it is the first thing done.

**Why this priority**: without it, a phone test that the PR check didn't choose could stay broken unnoticed. With it, every test still runs at least once a day, and no one waits for it.

**Independent Test**: merge a change, leave the laptop plugged in overnight, and open a session the next morning. It shows "Last full run on main: green (date, commit, duration)", or "red" with the failing tests and a log path. Breaking a test on purpose on a scratch commit of `main` shows red the next morning.

**Acceptance Scenarios**:

1. **Given** `main` has new commits since the last full run, **When** the scheduled time comes (default 1:00 am) and the laptop is plugged in, **Then** the full suite runs on a separate copy of `main` at its newest commit, and stores the result with the commit and timings.
2. **Given** `main` hasn't changed since the last green full run, **When** the scheduled time comes, **Then** nothing runs.
3. **Given** the laptop was asleep or off at the scheduled time, **When** it next wakes on power, **Then** the missed run starts. If it's on battery, the run waits for power.
4. **Given** a check is already running (the user's own, or an agent's), **When** the overnight run is due, **Then** it waits for that check to finish rather than running against the same database and simulator.
5. **Given** the user wants it now (for example over lunch), **When** they run one command, **Then** the same full run starts at once in the background.
6. **Given** a finished run, **When** a Claude session starts, **Then** its first context says the result: green, or red with the failing tests and the log path. A result older than 48 hours, or a run that couldn't start (Docker off, disk full), is said too, never shown as green.
7. **Given** a red overnight result, **When** the next session starts work, **Then** the failure is listed as the first task, before new feature work.

---

### Edge Cases

- **Docker or the simulator isn't available at night:** the run records "didn't run: <reason>". It never counts as green.
- **A test fails once and passes on retry:** that's reported as flaky, by name (one retry, as today). It counts as green, but the name is listed so repeat offenders show up.
- **`main` moves during a run:** the result is for the commit it started on, and is reported as that commit.
- **First build of the day, or a native change** (a new library, an app config change): the test-app build takes about 6 minutes instead of about 20 seconds. The PR check says so, and it isn't counted against the SC-001 target.
- **The user is working at 1:00 am:** the overnight run waits for any running check (scenario 3-4), and otherwise runs beside the user's work. The user can postpone it with one command.
- **The separate copy of `main` needs its own installed packages:** that costs disk space, and it's installed once and then updated.
- **Disk nearly full:** the run doesn't start, and it says so (scenario 3-6).
- **A phone test's area tag is wrong** (a change breaks a test the PR check didn't choose): the overnight run catches it. Fixing the area map is part of fixing the failure.
- **Server or database changes that affect screens:** server routes and migrations are mapped to areas just like screens. Shared tables and permission rules are "shared code" (scenario 2-2).
- **Test build vs real build:** the shortcut, like the software Face ID today, exists only in the test build (scenario 1-3).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The test build of the app MUST accept a test-only instruction that starts it signed in as a given test person, with a real session from the local auth server, already past onboarding. It MUST be absent from every non-test build, and a check MUST prove it's absent from the store/device build.
- **FR-002**: Phone tests that aren't about sign-in, sign-up, onboarding, biometric lock or sign-out MUST start through that shortcut. The tests that are about them (the nine in Story 1, scenario 2, and any later ones) MUST keep using the real screens. So MUST four more whose subject is the signed-out or first-launch path: accepting a guardian invite while signed out (`us2-02`), the first admin signing up from an invite link (`admin-us1-01`), and the first-launch smoke tours `a11y-01` and `ipad-01`. That makes 13 on the real screens.
- **FR-003**: Every phone test MUST declare one or more **areas** (for example `auth`, `kids`, `guardian-invites`, `admin`, `admin-mfa`, `notices`, `navigation`, `a11y`). A test without an area MUST fail the fast check.
- **FR-004**: One map file MUST assign every source path in the app, server, shared packages and database to an area or to **shared**. A source file no rule matches MUST fail the fast check, naming the file.
- **FR-005**: `scripts/verify` (the PR check) MUST run every non-phone check, then the phone tests chosen from the branch's changes against `main`:
  - Tests whose areas match the changed files' areas.
  - Tests whose own files changed.
  - The core journeys: three (sign-in, guardian invite, first admin setup).
  - Shared code changed means every phone test on iPhone 15 only; the SE, largest-text and iPad setups wait for the overnight run. Only docs, specs or agent tooling changed means none.

  It MUST print what it chose and why. Its result is the green that lets a PR merge.
- **FR-006**: `scripts/verify --all` MUST run everything on every phone setup: today's full check plus the SE on every test (today's `--e2e-all`). It's what the overnight run uses, and what runs before a release.
- **FR-007**: A scheduled job on the user's Mac MUST run `scripts/verify --all` on a separate copy of `main` at its newest commit when `main` has changed since the last run. The default is 1:00 am, on power only, and a missed run starts at the next wake on power. It MUST wait for any running check. A one-line command MUST start the same run on demand, and another MUST postpone or cancel it.
- **FR-008**: Each overnight run MUST store its result: commit, start, duration, green/red/didn't-run with the reason, the failing and flaky tests, and the log path. The session-start context MUST show the latest result, flagged when it's older than 48 hours.
- **FR-009**: When the latest overnight result is red, the session-start context MUST say that fixing it comes first.
- **FR-010**: The verification rules MUST be updated together:
  - CLAUDE.md "Verification contract".
  - The `/feature` skill's stage 6/7 wording.
  - ADR 0006's PR rule, superseded by a new ADR.
  - `docs/release-blockers.md` (release = a green `--all` on the release commit).

  The constitution's "`scripts/verify` is the single definition of green" stays true: plain `scripts/verify` is that check.
- **FR-011**: Nothing in this feature MAY need more than one simulator running at a time, or a second database stack beside the one already used.

### Key Entities

- **Area**: a named part of the product (for example `admin-mfa`), with the source paths and phone tests that belong to it.
- **Area map**: the single file that assigns source paths to areas or to "shared".
- **Core journeys**: the short list of phone tests that run on every PR whatever changed.
- **Overnight result**: one record per full run (commit, times, outcome, failing/flaky tests, log path).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A PR that changes one area (no native change, test app already built that day) passes `scripts/verify` on the user's laptop in **20 minutes or less** when that area has 4 or fewer phone tests, **30 minutes or less** when it has up to about 10, and about 35 minutes for the largest areas (staff, admin, navigation) until they're split, measured on a real branch after this ships. (About 7½ minutes of each run was fixed after 002: the non-phone checks, the database reset, the app build check and the simulator boot. T033 re-measures it.) *Restated 2026-12-09.*
- **SC-002**: Average phone-test run time drops by at least 20% after Story 1, measured on the same set of tests before and after.
- **SC-003**: Every phone test runs at least once per day on which `main` changed. After the first week, 7 overnight results exist with no unexplained gaps.
- **SC-004**: The next session after a red overnight run names the failing tests in its first context, and the user doesn't have to find the log.
- **SC-005**: The full `--all` run takes no longer than today's for the same tests, measured once after Story 1. Compared test by test on matching runs, since no run of every test on every phone exists from before.

## Assumptions

- The laptop is usually plugged in overnight. Runs that can't happen are reported, not hidden (FR-008).
- The overnight run uses the same Docker database and simulators as the day's work (FR-011), so it relies on not overlapping with them. FR-007 makes it wait for any running check, rather than adding a second database copy.
- The sign-in shortcut uses the test person's real session from the local auth server, which the test runner can already create. The plan settles how the session reaches the app.
- The areas start coarse (about 8). They can split later as features grow. *Re-check 2026-12-09: features 004–012 bring it to 18, one per feature (plan, "Re-check against main").*
- Moving the full run to the cloud is a later decision. GitHub's Mac machines can't run Docker, so it needs a different database setup. Android phone tests are also later.

## Out of Scope / Follow-ups

- Running phone tests on several simulators at once (the machine can't).
- Cloud runs of the suite, and Android phone tests: before launch.
- Pruning phone tests that duplicate the faster tests: worth doing, but a separate review, test by test.
- Making the database and server tests faster: they take about 3 minutes today, which is fine for now.
- Coverage that moved with the sign-in shortcut (PR A review, 2026-12-01), for the user to decide on.
  - **Invalid, declined and already-admin invite links opened while signed out, then kept through sign-up:** no phone test covers this path any more. `us2-05`, `us2-06`, `admin-us2-04` and `admin-edge-already-admin` now open those links already signed in. Only valid links still go through the signed-out path, in `us2-02`, `admin-us1-01` and the two-device run.
  - **The notifications pre-prompt:** never asserted before, only skipped. No phone test now reaches it; the component test `apps/mobile/test/push/relogin.test.tsx` covers it.
  - **Option:** add one real-sign-in variant of `us2-06` or `admin-us2-04`, about 1 min per run.

## Changed after approval

Agreed by the user at the plan gate, 2026-12-01. Each can be undone until PR B is implemented.

| What | Before | After | Why |
|---|---|---|---|
| SC-001 target | ≤ 12 min, aim 10 | ≤ 12 min for areas of ≤ 3 phone tests, ≤ 20 min up to about 8, about 30 min for larger areas (admin) until they're split | The plan measured about 7½ min of fixed cost before any phone test runs; the admin-area case was found by the consistency check and accepted by the user the same day |
| Core journeys (FR-005) | about 6 | 3: sign-in, guardian invite, first admin setup | Keeps the PR check inside SC-001 |
| Real sign-in tests (FR-002) | 9 | 13 (+ us2-02, admin-us1-01, a11y-01, ipad-01) | Their subject is the signed-out or first-launch path |
| Shared-code PRs (FR-005) | every phone test | every phone test on iPhone 15 only | Bounds the PR check; other setups run overnight |
| SC-005 | against today's full run | test by test on matching runs | No earlier run of every test on every phone exists |
| SC-001 (re-check, **decided by the user 2026-12-09**) | ≤ 12 min for ≤ 3 flows, ≤ 20 min up to about 8, about 30 min for admin | ≤ 20 min for areas of ≤ 4 phone tests, ≤ 30 min up to about 10, about 35 min for the three largest (staff, admin, navigation) until they're split | Flows average about 100 s, not the 80 s estimated, and 004–012 added 9 areas of 3–12 flows. The user's 2026-12-09 brief asks for about 15–30 min for a one-area change |
| Story 3, the overnight run (FR-007–FR-009, SC-003, SC-004; **decided by the user 2026-12-09**) | ships with PR B | **deferred**: not in PR B; picked up after the features and the phone-test rebalance are finished | Another project uses the simulators at night, and the flows are about to be rebalanced, so a 6 h nightly would bottleneck both and test flows that are about to change |
| Areas (FR-003/FR-004; **decided by the user 2026-12-09**) | 9 | 18, with the tag rule in C2 (tag what a flow asserts, not what it passes through) | Features 004–012 |
