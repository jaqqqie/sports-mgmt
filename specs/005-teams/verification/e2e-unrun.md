# 005: phone checks not yet run

Simulator and Maestro runs have been paused by the user since 2026-12-01. 005 merges on `VERIFY_E2E=0 scripts/verify` plus `e2e:validate` (user decision Q1, plan gate 2026-12-02). Everything below runs right after 004's list (release blocker 16) when runs resume; it closes release blocker 17.

## 0. Before anything

- [x] Release blocker 16 (004) first: its client rebuild and flows. 005 adds no native module.
- [x] `pnpm --filter @sm/e2e e2e:validate` is green.

## 1. Flows (both phones; `scripts/verify --flows admin-teams,a11y-04,admin-seasons-us2-01,admin-seasons-us3-01,admin-seasons-us3-03`)

| Flow | Covers | Result |
|---|---|---|
| `admin-teams-us1-01-add` | US1-1..3, US1 independent test, SC-001 (timed), SC-003 | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-us1-02-validation` | US1-4 | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-us2-01-edit-move` | US2-1..3 | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-us2-02-archive-restore-delete` | US2-4..6, SI-3 notices | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-us2-03-conflict` | US2-7, FR-012 | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-us3-01-remove-division` | US3-1..3; Remove division returns to the season page | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-us4-01-copy` | US4-1..4, SC-002 (timed) | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-nav-01-removed-while-open` | team removed while Edit is open; move into a removed division; division removed while its page is open; Back restores scroll | pass, iPhone 15 and SE (2026-12-08) |
| `admin-teams-edge-limit` | US1-5 (20 teams); archived season read-only | pass, iPhone 15 and SE (2026-12-08) |
| `a11y-04-teams-tour` | SC-007 automated part (dark, largest text) | dark iPhone 15: pass, screenshots reviewed (2026-12-08). Largest text on the SE: **open**, see notes |
| `admin-seasons-us2-01-copy` (changed) | 004 flow on the new tap path (division row → division page → Edit division) | pass, iPhone 15 and SE (2026-12-08) |
| `admin-seasons-us3-01-edit-remove` (changed) | Remove division now on the division page | pass, iPhone 15 and SE (2026-12-08) |
| `admin-seasons-us3-03-conflict` (changed) | new tap path | pass, iPhone 15 and SE (2026-12-08) |

### First run notes (2026-12-08, release blocker 17)

Run with `scripts/verify --flows admin-teams-,admin-seasons-us2-01-copy,admin-seasons-us3-01-edit-remove,admin-seasons-us3-03-conflict`
(iPhone 15), `pnpm --filter @sm/e2e e2e:ios --only <same> --pass light-se --all --no-retry` (SE) and
`--only a11y-04-teams-tour --pass dark-iphone15` / `xxxl-se`; failing flows re-run alone. Load (1-min average, logged
each minute): 5–12 while flows ran on a settled simulator, but each simulator boot drives it to 50–165 for 3–5 minutes and
short runs (one or two flows) fall wholly inside that spike; no other project was running. Timings not taken (demo basics first).

The flows were written blind in 005 and later features changed the screens under them; almost every failure was a flow fix:
- 010 added the player count to the division page's team rows ("3rd–4th Gold, No players"): team-row texts now allow
  an optional `(, .*)?` (also in 006's `admin-staff-*` and 007's `office-007` flows, which match the same rows).
- The season, division and team pages keep their scroll position when returned to: waits for their headings scroll up.
- 006–012 added Coaches, Schedule, Chat and Roster cards above Edit team: the flows scroll to `team-page-*` buttons, to
  division rows on the season page and to org Activity entries.
- Dialogs read title and message as one element: titles are matched as a prefix (`\?.*`), second sentences with `.*`.
- The division page's "grades as of" date follows the seeded season (60 days before the run), not a fixed Sep 1.
- Maestro matches text without case, so "5th navy is not listed" became "the division has one team row".
- Since 006 a team of an archived season has no Edit team at all (SI-14): `edge-limit` checks it is absent.
- On the SE the keyboard (the forms focus their name field) covers Save and the steppers: the flows put it down first.
- A division removed while its page is open: the tap on Add team may already return to the season page (as the spec
  wants); the flow types only if the form appears, after waiting for it to finish sliding in.

App fix: an archived team's page lost Edit team (and so Restore) in 006/007, because the button was shown only for the
edit/archive/delete rights and an archived team has only `restore`. `TeamPage` now counts `restore`; jest test in
`apps/mobile/test/screens/team-page.test.tsx`; `admin-teams-us2-02-archive-restore-delete` confirms it on both phones.

Harness: `simctl bootstatus -b` hung 8 h 40 min on a booted iPhone 15; the runner now waits at most 5 min and goes on if
launchd answers. Each flow gets `LARGEST_TEXT` ("true" on `xxxl-se`) so a tour can take another tap path there.

**Open: `a11y-04-teams-tour` at the largest text on the SE** (user decision 2026-12-08: record it open, as 004's a11y-03).
Rows grow to ~320 pt: the shared open-division sub-flow can't centre them, a half-visible row's centre sits under the tab
bar (the flow now taps near the top edge there), and the last run stopped on the team page, unable to scroll Edit team
fully into view. Every run of it so far fell inside a simulator-boot load spike (90–114).

Assertions the flows make that jest could not prove: the `below:` ordering check in `us1-01`, the Division option taps, the "Back" header label on the new screens, and that `dismissTo` after Remove division lands on the existing season page with one org and with two.

## 2. Timings (recorded pass, second run only)

- [ ] SC-001 (add a team from the division page, < 20 s), SC-002 (copy a season with teams, < 1 min), SC-003 (two taps to any team) into `verification/timings.md`.

## 3. By hand

- [ ] Screen-reader pass (SC-007, Principle XI), VoiceOver and TalkBack: division page, Add team, Edit team, Archived teams, team view, the "still has N teams" refusal, wizard step 2's copy-teams checkbox.
- [ ] Focus returns to the opener (team row, Add a team, Edit division, Archived teams row) and to the "Moved …" line after a move.
- [ ] "This division was removed." is announced once when several screens of the stack are open.
