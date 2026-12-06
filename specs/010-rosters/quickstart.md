# Quickstart: 010, rosters

1. `nvm use && pnpm install`; start the local stack as in `CLAUDE.md` (Docker running); `pnpm exec supabase db reset` (migrations through 66).
2. Set up as 009's quickstart steps 2–4: an org with an admin who passed the second step, "Fall 2027" with grade divisions K–2nd, 3rd–4th, 5th, 6th, registration open, and a few children registered by a guardian (some placed in 3rd–4th, one with `divisionId: null`). Add teams through 005's routes: `POST …/divisions/<3rd–4th>/teams` for "3rd–4th Navy", "3rd–4th Gold", "3rd–4th White". Invite a coach to Navy (006 `admin-invites`, accept as the coach).
3. As the admin:
   - `GET …/seasons/<fall>/divisions/<3rd–4th>/roster` → `players` all with `teamId: null`, three `teams` with `playerCount: 0`, `needsDivisionCount: 1`, `can.manage: true`. Each player has `ageOnAsOf` and **no** birth date.
   - `POST …/teams/<navy>/players` `{"items": [{"registrationId": "<a>", "expectedVersion": <v>}, {"registrationId": "<b>", "expectedVersion": <v>}]}` → 200 `DivisionRoster`: both rows `teamId: <navy>`, Navy `playerCount: 2`. The same body again (now stale versions) → 409 `edit_conflict`, nothing changes (version first, research R6); with the current versions → 200, `result.unchanged: 2`, no new audit entry.
   - The same with one stale `expectedVersion` → 409 `edit_conflict` with `changedBy`, and **neither** row changed (all or nothing).
   - `POST …/registrations/<a>/team` `{"expectedVersion": <v+1>, "teamId": "<gold>"}` → `{version, team: {name: "3rd–4th Gold"}}`; with `"teamId": null` → `team: null`.
   - `POST …/registrations/<needs-division>/team` with a team → 422 `fields.divisionId: "required"`.
   - `GET …/seasons/<fall>` → each `Team.playerCount` and `Division.noTeamCount`; as a registrar (007) → both `null`.
   - `GET …/registrations` → rows carry `team`; `noTeamTotal`; per-division `noTeamCount`.
4. Consistency:
   - `POST …/teams/<navy>/archive` (or `/delete`, or `PATCH` with another `divisionId`) while Navy has players → 409 `team_has_players`, `error.playerCount`.
   - Move a registration on Navy to K–2nd (`POST …/registrations/<b>/division`) → it leaves Navy in the same change; the guardian's `registration_moved` notice params carry `fromTeamName`.
   - The guardian withdraws one on a team (before the start date) → it leaves the roster; only 009's `registration_withdrawn` notice is sent.
5. As the coach: `GET /v1/teams/<navy>` → `roster.players` with exactly `firstName, lastName, grade, ageOnAsOf`; `GET /v1/teams/<gold>` → 404.
6. As a guardian: `GET /v1/children/<child>/registrations` → `team: {name: "3rd–4th Navy", staffGroups: [{label: "Coach", pluralLabel: "Coaches", people: [{…, isHead: true}]}]}`; `GET /v1/notices` → `registration_team_put_on` with target `child`.
7. Database checks: `select * from app.team_spot order by started_at` shows one current spot per registration on a team and ended spots with their reasons; `select app.age_on('2016-02-29', '2027-02-28'), app.age_on('2016-02-29', '2027-03-01')` → `10`, `11`.
8. On the iOS simulator (paused: skip until runs resume, plan "Phone flows").
9. `scripts/verify --quick` while working; `VERIFY_E2E=0 scripts/verify` at stage 6 (not green: e2e skipped, simulator paused). Record the measurements in plan "Measurements".
