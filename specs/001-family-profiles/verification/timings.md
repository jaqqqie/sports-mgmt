# Timings (measured)

Machine: the dev Mac used for the spikes (Xcode 26.6, iOS 26.5 simulators, Maestro 2.13.0, Docker 24.0.6). Measured on
2026-11-29 and 2026-11-30. Only measured numbers are listed.

## e2e on iOS (T035, T047, T056, T068, T069)

One clean run of `pnpm --filter @sm/e2e run e2e:ios` (what Turbo's `e2e:ios` task runs): database reset, API start, cold
build, then the five passes one after another on one simulator each. **67 flow runs, all passed** (one flow needed its
retry: `us2-01` on the iPhone SE, since fixed in the flow and run again green on both phones).

| Step | Seconds | Notes |
|---|---|---|
| `supabase db reset` | 13 | stack already running |
| App build, cold | 346 | `expo prebuild` + pods + `xcodebuild` Release, derived-data and `ios/` deleted first. The first build of all (with Metro failing at the end, see the app fixes) took 393 s to the failure |
| App build, warm, nothing changed | 33 | `build-ios.sh` again |
| App build, warm, one JS file changed | 18 | measured four times during the work (17 to 19) |
| Pass `light-iphone15`: 32 flow runs | 3,526 | flows 3,388 s; the rest is boot, install and the warm-up flow. Slowest flow `us2-09-coedit` 281 s |
| Pass `light-se`: 32 flow runs | 3,161 | flows 3,095 s. Slowest `us2-01-invite-share` 287 s (two attempts) |
| Pass `dark-iphone15`: `a11y-01-tour` | 140 | the flow itself 75 s |
| Pass `xxxl-se` (largest content size): `a11y-01-tour` | 162 | the flow itself 97 s |
| Pass `ipad` (iPad (A16)): `ipad-01-smoke` | 139 | the flow itself 68 s |
| **Total** | **7,504** | about 2 h 5 min, build included |

The 32 light flow runs per phone are 29 flow files (4 `edge-*`, 3 `nav-*`, 7 `us1-*`, 10 `us2-*`, 5 `us3-*`) with `us2-06` run
for 4 invite states. A flow takes 17 to 290 s: each `# RUNNER:` comment splits it into segments and every segment is its own
`maestro test` process (about 20 s of start-up each; us1-04 has 9 segments).

`--parallel` runs the passes on separate simulators at the same time. Maestro 2.13 handled two at once (iPhone 15 and SE).
One parallel run of the two light passes took 74 minutes (it also retried ten failing flows) against 111 minutes
sequentially, but each flow ran about 30% slower and flaked more, so the full run is sequential.

Two-simulator US2 run (`--two-device`): 239 s (see `us2-two-device.md`).

## First green full `scripts/verify` (2026-11-30)

4,540 s (75 min 40 s), exit 0, on this Mac with no other tests running; e2e core set (user decision 2026-11-29).
`turbo e2e:ios` was a cache miss and took 1 h 14 min 40 s (iOS build included); everything before it (static checks,
typecheck, lint, unit tests (cached), DB reset, lint, advisors, pgTAP 1,104 tests, API integration 39 s) took about 1 min.
`scripts/verify --e2e-all` (every flow on both phones), 2026-11-30, after the review fixes: 6,917 s (1 h 55 min), exit 0; `turbo e2e:ios` a cache miss at 1 h 54 min 13 s.

## Full `scripts/verify` after the stage-7 review fixes (2026-11-30)

4,705 s (78 min 25 s), exit 0, no other tests running; e2e core set (SE smoke set now 8 flows). `turbo e2e:ios` was a cache
miss and took 1 h 17 min 24 s, iOS build included; pgTAP 1,106 tests; API integration 41 s.

## SC-001 and SC-002 stopwatch runs (T071, 2026-11-30)

The user, on the simulators (iPhone 15 as Alice, iPhone 15 Pro as Bob), e2e Release build, local stack. This was a second
run after a practice run, starting from a reset database and erased simulators, with sign-in codes read from Mailpit. The
invite link was opened on Bob's simulator and the push sent with `simctl push` by a helper script, so no waiting on a person.

| Criterion | Target | Measured | Notes |
|---|---|---|---|
| SC-001 sign in, profile, add a child | < 3 min | **1:21** | includes correcting a typo in the DOB and the phone |
| SC-002 create and send an invite | < 1 min | **0:08** | Kids list → copied link |
| SC-002 accept, including sign-up | < 2 min | **0:52** | includes correcting a typo in the phone |
| SC-002 confirm from the push | < 30 s | **0:05** | banner → confirmed |

All four meet their targets. Push on the simulator: the app's own registration needs an Expo `projectId` (quickstart §2),
so the "Notifications on this phone" switch reports it couldn't turn notifications on; with the iOS permission allowed,
`simctl push` banners still arrive and open the notice.

## Final `scripts/verify --e2e-all` before the PR (2026-11-30)

After the reinstall sign-in fix and the pgTAP test-domain change: 7,571 s (2 h 6 min), exit 0, no other tests running.
`turbo e2e:ios` was a cache miss and took 2 h 4 min 0 s, iOS build included: 69 flow runs, all passed on the first
attempt (no retries). pgTAP 1,106 tests; API integration 1 min 31 s.
