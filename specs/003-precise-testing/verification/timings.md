# T033: first full PR check on the PR B branch (2026-12-09)

`scripts/verify` on `003-precise-testing` (uncommitted tree, base `origin/main@49872d4`, 153 changed files).
Started 15:17:31 CST, ended 18:49. Load at start 4.57 / 3.81 / 3.66, at end 7.35 / 12.33 / 18.18 (another project
was using the machine during the phone tests). No other checkout's verify was running.

## Selection

`shared` mode: `e2e/package.json` changed, so every main flow ran on iPhone 15 plus the dark-iPhone-15 tours
(`E2E_PASSES=light-iphone15,dark-iphone15`). 120 runs: 114 light, 6 dark. Warm build.

## Steps

The step lines of this run had no clock times (added afterwards: `verify: == <step> (HH:MM:SS)`), so the split
comes from the tools' own summaries and the e2e runner's timestamps.

| Step | Time | Source |
|---|---|---|
| static, turbo (unit tests; all cached) | under 1 min | turbo `65ms >>> FULL TURBO` |
| release-bundle | 22 s | turbo `Time: 21.827s` |
| stack, db-reset, db-lint, advisors | about 1 min | remainder |
| pgtap | 64 s | `Files=75, Tests=11221, 64 wallclock secs` |
| integration (API, not cached) | **22 min 24 s** | turbo `Time: 22m24.021s` |
| **non-phone total** | **24 min 26 s** | 15:17:31 → e2e start 15:41:57 |
| e2e: DB reset + warm build | 47 s | runner `dbResetSecs 13`, `buildWarmSecs 33` |
| e2e: light-iphone15 (114 runs) | 2 h 52 min | runner `pass:light-iphone15: 10319` |
| e2e: dark-iphone15 (6 tours) | 14.5 min | runner `pass:dark-iphone15: 868` |
| **total** | **3 h 32 min** | |

## Against the plan

The SC-001 bands assume about 7.5 min before the first flow (plan D6: about 6 min of non-phone checks, measured in
002). This run took 24.4 min before the first flow, almost all of it in the API integration tests (22.4 min), which
grew with features 004–012 and run whole on every PR check. The load at the start was low (about 4), so most of the
gap is probably real, not load. One run, so not yet comparable: T038 re-measures on a quiet machine with the step clock
times.

If it holds, every SC-001 band moves up by about 17 min (a one-area PR: about 35–50 min, not 20–30). Selecting
integration tests by area like the phone tests is out of PR B's scope.

## Result

119 of 120 runs passed. `admin-us2-03-revoke-reshare` failed at segment 2 on both attempts, then again alone, with
no load to blame: after Back the org page stays scrolled to the bottom (it grew in 010 with the Staff card) and the
invite row sits under the status bar, so the tap misses. Not caused by this branch (it only re-tagged the flow).
Fixed in the flow (a short swipe down before each row tap); passed alone at load 114 (132 s).
