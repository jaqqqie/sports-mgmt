# 007 phone flows: written and validated, not run

Simulator and Maestro runs have been paused since 2026-12-01. These flows pass `pnpm --filter @sm/e2e e2e:validate` (88 flows, 0 problems on 2026-12-03) and have not been run on any device. Release blocker 21 tracks them.

| Flow | Story | What it checks |
|---|---|---|
| `e2e/flows/admin-staff-007-us1-invite-registrar.yaml` | US1 | Invite staff → Registrar → step 2 → share sheet; Staff page shows "Invite pending" |
| `e2e/flows/office-007-us2-readonly.yaml` | US2 | A seeded registrar passes MFA, sees Seasons only; season, division and team pages have no write controls or coach rows |
| `e2e/flows/admin-staff-007-us3-office-cards.yaml` | US3 | By role shows Registrars, Treasurers, Coaches with their subtitles |
| `e2e/flows/admin-staff-007-us4-remove-as.yaml` | US4 | Priya: Remove as registrar, then Remove from staff |
| `e2e/flows/admin-staff-us2-03-remove-from-staff.yaml` (006) | US4 | Unchanged steps, now served by the new endpoint; re-validated only |

Plans: `e2e/runner/plans-007.ts`, merged into `e2e/runner/plans.ts`.

## First run (2026-12-08, release blocker 21)

Run with `scripts/verify --flows admin-staff-007-,office-007-` (iPhone 15) and `pnpm --filter @sm/e2e e2e:ios --only
admin-staff-007-,office-007- --pass light-se --all --no-retry` (SE); failing flows re-run alone. All four flows pass on
both phones (the SE run passed first time, after the iPhone 15 fixes). `admin-staff-us2-03-remove-from-staff` passed on
both phones the same day in blocker 18 and was not re-run. 007 has no a11y tour of its own; `a11y-05-staff-tour` (dark
pass, blocker 18) covers the Staff page with the office cards. Load (1-min average, logged each minute): 4–15 on a
settled simulator, 50–142 after each boot; these runs were short, so much of them fell in the boot spike. No other
project was running. Timings not taken (demo basics first).

Fixes (flows and runner; no app change):
- Pages keep their scroll: waits for a heading after Back, and the Staff page's notice after Remove from staff, scroll
  up to it; staff and invite rows are scrolled to; org Activity entries are scrolled to newest first.
- After Accept the registrar sits on the waiting screen, which covers the tabs: `us1` taps Done before signing out.
- The seeded org is "Chargers (HCYFL)", not "Boerne Youth Chargers": `us1` matches "invited you to join Chargers".
- Runner: a session link now finds personas kept in `c.s.people` (007's Jordan and Priya), not only on `c.s`.
- Runner: setting up the first second-step factor on the phone makes gotrue end the adult's other sessions, the
  harness's included (401 in the checks). The harness signs the persona in again (`reSignIn`); since that session has
  not passed the second step, `office-007-us2` reads Priya's permissions from the database and keeps the API check
  that the Staff page is not hers (404 comes before the second-step check).
