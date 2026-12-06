# 010 rosters: phone flows written but not run

Simulator and Maestro runs have been paused by the user since 2026-12-01. The four flows below were written in stage 4 and checked statically (`e2e:validate`, unit tests, types). None has run on a phone. Running them is release blocker 26 (a).

| Flow | Persona | What it checks |
|---|---|---|
| `e2e/flows/roster-010-us1-add-players.yaml` | org admin (MFA checked) | Team page Roster card; Add players with the No team filter; tick two and save; the "Added 2 players to 3rd–4th Navy." announcement and the new rows; Remove with its confirm (US1) |
| `e2e/flows/roster-010-us2-no-team-assign.yaml` | org admin | Registrations' No team filter and counts; the Team card on one registration (Save team); the division page's No team yet card and Assign sheet (US2) |
| `e2e/flows/roster-010-us3-coach-roster.yaml` | coach of one team | Teams tab → team → Roster card with name, grade and age only; no Outside range mark (US3) |
| `e2e/flows/roster-010-us5-team-refusals.yaml` | org admin | Archive and delete of a team with players refused with "… has N players. Take them off the team first, then try again." (US5) |

Also changed for 010 and not run: `e2e/flows/coach-us3-01-teams-tab.yaml` (the coach page's roster placeholder became the Roster card).

When runs resume: run each on both phones (`scripts/verify --flows roster-010`), fix what fails, then time SC-001 to SC-003 into `specs/010-rosters/verification/timings.md`.
