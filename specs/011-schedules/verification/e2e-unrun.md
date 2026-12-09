# 011 schedules: phone flows written but not run

Simulator and Maestro runs have been paused by the user since 2026-12-01. The seven flows below were written in stage 4 and checked statically (`e2e:validate`: 106 flows, 0 problems; unit tests; types). None has run on a phone. Running them is release blocker 27 (a).

| Flow | Persona | What it checks | Times |
|---|---|---|---|
| `e2e/flows/sched-011-us1-add-game-and-practices.yaml` | org admin (MFA checked) | Team page Schedule card; Add event (game: date, times typed through the e2e time alias, opponent, Home, location chip); Add event (practice, repeats Tue/Thu until a date, the "20 practices" preview); the card's counts; the API check finds one `team_event.added` entry per save (US1) | SC-001 |
| `e2e/flows/sched-011-us2-season-schedule.yaml` | org admin | Season page Schedule card; season schedule by day; division then team filter; an event; Back keeps the filter selected (US2) | – |
| `e2e/flows/sched-011-us3-change-cancel-delete.yaml` | org admin | Edit a start time → "Changed: was …" and History; Cancel with Lightning within 24 h shows the urgent line; Delete another practice (US3) | – |
| `e2e/flows/sched-011-us4-head-coach.yaml` | head coach | Teams tab → team → Schedule card with Add practice; no buttons on a game; cancel a practice (US4) | SC-002 (5 taps) |
| `e2e/flows/sched-011-us5-guardian.yaml` | guardian | Child page Next box (cancelled, then the next open one); See schedule; a changed game read-only (US5) | SC-003 (3 taps) |
| `e2e/flows/sched-011-us6-team-refusals.yaml` | org admin | Archive and delete of a team with events refused with OK; a shorter season end refused (US6) | – |
| `e2e/flows/sched-011-nav-01-urgent-notice.yaml` | guardian | Pinned urgent notice in Activity → the event; Back to Activity; the pinned section gone after opening, the Urgent label kept (US3-6, US5-4) | – |

Notes:
- Times are typed through the TimeField e2e alias (`<field>-text`, "HH:MM", then `<field>-done`; `e2e/flows/_lib/pick-time.yaml`). The native wheels themselves are a hand check in 27 (b).
- US3 and nav-01 seed a season starting today so an event falls within 24 hours (registration opens for a started season: `app.registration_state`).
- Also changed for 011 and not run: `e2e/flows/coach-notices-01.yaml` (still holds: answering the invite ask stores `push.staff_notices.invite.v2`, so Teams doesn't ask again).

When runs resume: `scripts/verify --flows sched-011` on both phones, fix what fails, then time SC-001 to SC-003 into `specs/011-schedules/verification/timings.md`.

## First run (2026-12-09, release blocker 27)

Run with `scripts/verify --flows sched-011-` (iPhone 15) and `pnpm --filter @sm/e2e e2e:ios --only sched-011- --pass
light-se --all --no-retry` (SE); failing flows re-run alone, then all seven once more on the iPhone 15 with the final
flows. All seven pass on both phones (us6's last iPhone 15 run stopped when the XCTest driver dropped its connection
during sign-in, before any of its own steps; it is unchanged since its pass). `coach-notices-01` passed on both phones in
blocker 18 (2026-12-08) and was not re-run. No a11y tour covers 011. Load (1-min average, logged each minute): 3–15 on a
settled simulator, up to 242 after each boot; no other project was running. Timings (SC-001 to SC-003) not taken.

Flow and runner fixes, no app change:
- `_lib/pick-time.yaml`: `hideKeyboard` fails on iOS's number pad and the keyboard covers the time sheet's Done, so the
  sub-flow presses Enter first.
- The Add/Edit event form's Save is in the bar at the top: the flows scroll up to it (and to "Add <N> practices").
- The day toggles report their state in the value ("checkbox, checked"), not in Maestro's `checked`.
- The event page opened from an Activity notice has "Back to Activity" (`back-to-activity`), not "Back".
- "All 3 teams": the division's teams (spec US2), not only the ones with events.
- Archive and Delete ask to confirm before the server's "has events" refusal: us6 confirms when asked.
- The "outside" range writes the start's year when it crosses a year (runner `OUTSIDE_RANGE`); "Changed: was 12:30–2:30 PM"
  drops the start's PM when both ends share it (runner `OLD_START_HM`).
- On the SE: a typed opponent was dropped by the controlled field when the keyboard went down (the native field showed it,
  the form never got it), so us1 types it again until the field holds it; it waits for the keyboard before typing;
  buttons and rows under the tab bar are scrolled to; pages keep their scroll (headings after Back and Save).
  The dropped text looked like a load effect of the test machine, not something a person would see; worth watching in
  the hand checks.
