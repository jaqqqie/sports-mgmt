# 005: phone checks not yet run

Simulator and Maestro runs have been paused by the user since 2026-12-01. 005 merges on `VERIFY_E2E=0 scripts/verify` plus `e2e:validate` (user decision Q1, plan gate 2026-12-02). Everything below runs right after 004's list (release blocker 16) when runs resume; it closes release blocker 17.

## 0. Before anything

- [ ] Release blocker 16 (004) first: its client rebuild and flows. 005 adds no native module.
- [ ] `pnpm --filter @sm/e2e e2e:validate` is green.

## 1. Flows (both phones; `scripts/verify --flows admin-teams,a11y-04,admin-seasons-us2-01,admin-seasons-us3-01,admin-seasons-us3-03`)

| Flow | Covers | Result |
|---|---|---|
| `admin-teams-us1-01-add` | US1-1..3, US1 independent test, SC-001 (timed), SC-003 | |
| `admin-teams-us1-02-validation` | US1-4 | |
| `admin-teams-us2-01-edit-move` | US2-1..3 | |
| `admin-teams-us2-02-archive-restore-delete` | US2-4..6, SI-3 notices | |
| `admin-teams-us2-03-conflict` | US2-7, FR-012 | |
| `admin-teams-us3-01-remove-division` | US3-1..3; Remove division returns to the season page | |
| `admin-teams-us4-01-copy` | US4-1..4, SC-002 (timed) | |
| `admin-teams-nav-01-removed-while-open` | team removed while Edit is open; move into a removed division; division removed while its page is open; Back restores scroll | |
| `admin-teams-edge-limit` | US1-5 (20 teams); archived season read-only | |
| `a11y-04-teams-tour` | SC-007 automated part (dark, largest text) | |
| `admin-seasons-us2-01-copy` (changed) | 004 flow on the new tap path (division row → division page → Edit division) | |
| `admin-seasons-us3-01-edit-remove` (changed) | Remove division now on the division page | |
| `admin-seasons-us3-03-conflict` (changed) | new tap path | |

Assertions the flows make that jest could not prove: the `below:` ordering check in `us1-01`, the Division option taps, the "Back" header label on the new screens, and that `dismissTo` after Remove division lands on the existing season page with one org and with two.

## 2. Timings (recorded pass, second run only)

- [ ] SC-001 (add a team from the division page, < 20 s), SC-002 (copy a season with teams, < 1 min), SC-003 (two taps to any team) into `verification/timings.md`.

## 3. By hand

- [ ] Screen-reader pass (SC-007, Principle XI), VoiceOver and TalkBack: division page, Add team, Edit team, Archived teams, team view, the "still has N teams" refusal, wizard step 2's copy-teams checkbox.
- [ ] Focus returns to the opener (team row, Add a team, Edit division, Archived teams row) and to the "Moved …" line after a move.
- [ ] "This division was removed." is announced once when several screens of the stack are open.
