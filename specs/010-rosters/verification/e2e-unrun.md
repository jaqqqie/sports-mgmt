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

## First run (2026-12-09, release blocker 26)

Run with `scripts/verify --flows roster-010-` (iPhone 15) and `pnpm --filter @sm/e2e e2e:ios --only roster-010- --pass
light-se --all --no-retry` (SE); failing flows re-run alone. All four pass on both phones (the SE run passed first time,
after the iPhone 15 fixes). `coach-us3-01-teams-tab` passed on both phones in blocker 18 (2026-12-08) and was not re-run.
No a11y tour covers 010. Load (1-min average, logged each minute): 5–15 on a settled simulator, up to 167 for a few
minutes after each boot (once still ~115 three minutes after a run ended, then 10 within three more minutes); no other
project was running. Timings (SC-001 to SC-003) not taken (demo basics first).

Flow fixes only, no app change:
- "Added 2 players to 3rd–4th Navy." and "Zoe Martinez is on 3rd–4th Navy." are announced (spec US1-AS3, US2-AS5), not
  shown as a line: the flows check the Roster card's rows and the team's player count instead of a notice.
- "3rd–4th · 1 of 4 has no team" (singular, as the app says it); White has one player after Lily, not two.
- The No team yet row's name and grade are two texts (the row has no label of its own; worth a look in the
  screen-reader pass, blocker 26 (b), since roster rows read as one label).
- Scrolling: Edit team and the Roster card are below the Coaches, Schedule and Chat cards; Ava's row is above where the
  flow scrolled; pages keep their scroll.
