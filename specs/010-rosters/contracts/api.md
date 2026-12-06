# Contracts: 010, rosters

Every schema below is in `packages/contracts/src` unless a `@sm/domain` file is named. The Contracts+API lane writes them; the mobile lane consumes them verbatim. Existing error codes keep their meaning: 404 `not_found` (existence hidden, or permission not held), 403 `mfa_required`, 409 `edit_conflict`, 410 `gone`, 422 `validation_failed`.

## Endpoints

### Admin (under `/v1/admin/orgs/{orgId}/seasons/{seasonId}`)

Gate: `requirePermission(tx, orgId, 'registrations.read')` for GETs, `'rosters.manage'` for writes (404 not held, 403 `mfa_required`); then `requireSeasonInOrg` (410) and the division or team in the path (`requireDivisionInSeason` / `requireTeamInSeason`, 410). Writes are version-checked on the registration (ADR 0014): 409 `edit_conflict` with `{changedBy, changedAt}` and no `current` (009's registration shape); the app refetches.

| Method and path | Body | Answers |
|---|---|---|
| `GET …/divisions/{divisionId}/roster` (new) | | `DivisionRoster` |
| `POST …/teams/{teamId}/players` (new) | `AddPlayersRequest` | 200 `AddPlayersResponse` (the team's division after the save, plus what the save did); 409 `edit_conflict` (`withRosterConflict`, below), `season_archived`, `team_archived`; 410 `gone` (a registration, or `fields.teamId`); 422 |
| `POST …/registrations/{registrationId}/team` (new) | `SetTeamRequest` | 200 `SetTeamResponse`; 409 `edit_conflict` (`withRosterConflict`: the version is checked first, so a stale save on an ended registration is 409), `season_archived`, `team_archived`; 410 `gone` (registration, or `fields.teamId`); 422 `fields.divisionId: "required"` (Needs a division) |
| `GET …/seasons/{seasonId}` (changed) | | `SeasonDetail`: `Team.playerCount`, `Division.noTeamCount` |
| `GET …/registrations` (changed) | | `SeasonRegistrationsResponse`: `RegistrationRow.team`, `noTeamTotal`, per-division `noTeamCount` |
| `GET …/registrations/{registrationId}` (changed) | | `RegistrationDetail`: `team`, `teamChoices`, `can.setTeam` |
| `PATCH …/teams/{teamId}` (move), `POST …/teams/{teamId}/archive`, `POST …/teams/{teamId}/delete` (changed) | | + 409 `team_has_players` with `error.playerCount` |

`withRosterConflict(deps, c, {orgId}, fn)` (new, `apps/api/src/routes/withConflict.ts`): on `SM022` it reads the conflicting registration id from the error's `detail` (the command puts it there) and, in a second transaction gated on `registrations.read`, answers `edit_conflict` with `lastChangeToRegistration` (009). When that registration has ended meanwhile (`lastChangeToRegistration` returns null), it answers `edit_conflict` with `{changedBy: null, changedAt: <the row's updated_at, read under RLS>}`: the picker refreshes either way (US1-6).

`POST …/registrations/{registrationId}/team` sits in `routes/registrations.ts` beside 009's `…/division`. `GET …/divisions/{divisionId}/roster` and `POST …/teams/{teamId}/players` go in a new `routes/rosters.ts`, mounted in `app.ts`.

### Coach

| Method and path | Answers |
|---|---|
| `GET /v1/teams/{teamId}` (changed) | `CoachTeamDetail` + `roster` (null when the caller holds no `own_team_rosters.read` on this team: `teamId in (select authz.my_team_ids_with('own_team_rosters.read'))` is false; else `app.my_team_roster(teamId)`). 404 rules unchanged (006) |

### Guardian

| Method and path | Answers |
|---|---|
| `GET /v1/children/{childId}/registrations` (changed) | `ChildRegistrationsResponse`: `ChildRegistration.team` |

## New file `packages/contracts/src/api/rosters.ts` (exported from `api/index.ts`)

```ts
import { IsoDate, IsoDateTime, Uuid } from "./common.js";
import { SchoolGrade } from "./registrations.js";

export const ROSTER_ADD_MAX = 500; // configured per save, not a roster size limit (research R10); not measured

export const RosterPlayer = z.object({
  registrationId: Uuid,
  /** The registration's version: send it back as expectedVersion. */
  version: z.number().int().min(1),
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  grade: SchoolGrade,
  /** Whole years on the season's as-of date (app.age_on); the birth date is not sent. */
  ageOnAsOf: z.number().int().min(0),
  registeredAt: IsoDateTime,
  /** isOutsideRange(division, grade, ageOnAsOf) (009). */
  outsideRange: z.boolean(),
  /** null = no team. */
  teamId: Uuid.nullable(),
});
export const RosterTeam = z.object({
  id: Uuid,
  name: z.string(),
  archived: z.boolean(),
  playerCount: z.number().int().min(0),
});
export const DivisionRoster = z.object({
  season: z.object({ id: Uuid, name: z.string(), ageAsOf: IsoDate, archived: z.boolean() }),
  orgName: z.string(),
  division: z.object({ id: Uuid, name: z.string() }),
  /** Every team of the division, archived included, compareTeamNames order (005). */
  teams: z.array(RosterTeam),
  /** Every active registration placed in the division, by last name, first name (case-insensitive), then id. */
  players: z.array(RosterPlayer),
  /** Active registrations placed in this division with no team (app.season_roster_counts). */
  noTeamCount: z.number().int().min(0),
  /** Active registrations of the season with no division (the picker's footer line; app.season_roster_counts). */
  needsDivisionCount: z.number().int().min(0),
  /** manage: rosters.manage held && season not archived (per-team archived is on RosterTeam). */
  can: z.object({ manage: z.boolean() }),
});
export const DivisionRosterParams = z.object({ orgId: Uuid, seasonId: Uuid, divisionId: Uuid });

export const AddPlayersRequest = z.object({
  items: z
    .array(z.object({ registrationId: Uuid, expectedVersion: z.number().int().min(1) }))
    .min(1)
    .max(ROSTER_ADD_MAX)
    .refine((xs) => new Set(xs.map((x) => x.registrationId)).size === xs.length, "duplicate registrationId"),
});

/** The save's per-row outcome from app.add_registrations_to_team; the announcement is built from it, not from the ticks. */
export const AddPlayersResponse = DivisionRoster.extend({
  result: z.object({
    added: z.number().int().min(0),
    moved: z.number().int().min(0),
    unchanged: z.number().int().min(0),
  }),
});

export const SetTeamRequest = z.object({
  expectedVersion: z.number().int().min(1),
  /** null = No team (take off). */
  teamId: Uuid.nullable(),
});
export const SetTeamResponse = z.object({
  version: z.number().int().min(1),
  team: z.object({ id: Uuid, name: z.string() }).nullable(),
});

/** Coach roster row (FR-012): exactly these four fields. strictObject so a fifth key fails the API's own test parse. */
export const CoachRosterPlayer = z.strictObject({
  firstName: z.string(),
  lastName: z.string(),
  grade: SchoolGrade,
  ageOnAsOf: z.number().int().min(0),
});
export const CoachRoster = z.object({ players: z.array(CoachRosterPlayer) });

/** Guardian view of the child's team (FR-013). */
export const ChildTeamStaffGroup = z.object({
  /** From role data (never a role key): "Coach" / "Coaches". */
  label: z.string(),
  pluralLabel: z.string(),
  /** Head first, then by first and last name. */
  people: z.array(z.object({ firstName: z.string(), lastName: z.string(), isHead: z.boolean() })),
});
export const ChildTeam = z.object({
  name: z.string(),
  /** By role sort order; [] when the team has no staff. */
  staffGroups: z.array(ChildTeamStaffGroup),
});
```

## Changed schemas

| Schema (file) | Change |
|---|---|
| `PERMISSION_KEYS` / `PermissionKey` (`api/staff.ts`) | append `rosters.manage`, `own_team_rosters.read` (pinned to `app.permission_key` order) |
| `Team` (`api/seasons.ts`) | + `playerCount: z.number().int().min(0).nullable()` (active registrations on the team; null without `registrations.read`) |
| `Division` (`api/seasons.ts`) | + `noTeamCount: z.number().int().min(0).nullable()` (active registrations placed in the division with no team; null without `registrations.read`) |
| `RegistrationRow` (`api/registrations.ts`) | + `team: z.object({ id: Uuid, name: z.string() }).nullable()` |
| `SeasonRegistrationsResponse` (`api/registrations.ts`) | + `noTeamTotal: z.number().int().min(0)` (needsDivision.length + every placed row with no team); `divisions[]` items + `noTeamCount: z.number().int().min(0)` |
| `RegistrationDetail` (`api/registrations.ts`) | + `team: z.object({ id: Uuid, name: z.string() }).nullable()`; + `teamChoices: z.array(z.object({ id: Uuid, name: z.string(), playerCount: z.number().int().min(0) }))` (active teams of the current division, compareTeamNames order; `[]` in Needs a division); `can` + `setTeam: z.boolean()` (rosters.manage && !season.archived && division !== null) |
| `ChildRegistration` (`api/registrations.ts`) | + `team: ChildTeam.nullable()` |
| `CoachTeamDetail` (`api/staff.ts`) | + `roster: CoachRoster.nullable()` |
| `NOTICE_KINDS` (`api/notices.ts`) | append `registration_team_put_on`, `registration_team_moved`, `registration_team_taken_off` (pinned to `app.notice_kind` order) |
| `NoticeParams` (`api/notices.ts`) | + `fromTeamName: z.string().optional()` (`teamName` already exists, 006) |
| `ActivityItem.registration` (`api/children.ts`) | + `teamName: z.string().nullable()`, `fromTeamName: z.string().nullable()` (the API sends both, null on 009 actions) |
| `ORG_AUDIT_ACTIONS` (`api/admin.ts`) | append `registration.team_put_on`, `registration.team_moved`, `registration.team_taken_off` |
| `OrgActivityItem.registration` (`api/admin.ts`) | + `teamName: z.string().nullable()`, `fromTeamName: z.string().nullable()` |
| `SM_CODES`, `SM_MAPPING` (`errors.ts`) | + `SM046: { name: "team_has_players", code: "team_has_players", status: 409 }` |
| `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE` (`errors.ts`) | + `team_has_players` (409) |
| `ApiErrorSchema.error` (`errors.ts`) | + `playerCount: z.number().int().min(1).optional()` |
| `ERROR_MESSAGES`, `MappedError`, `mapDbError` (`apps/api/src/db/errors.ts`) | `team_has_players: "Take this team's players off it first."`; `MappedError.error.playerCount`; `SM046` detail → `playerCount` (as `SM032`); `SM009` with `detail = 'needsDivision'` → 422 `fields: { divisionId: "required" }`. `SM023` `detail = 'teamId'` already maps to 410 `fields.teamId` |

### Errors

| SQLSTATE | API code | HTTP | Message | Raised by |
|---|---|---|---|---|
| `SM046` | `team_has_players` | 409 | "Take this team's players off it first." `detail` → `error.playerCount` | `update_team` (division move), `archive_team`, `delete_team` |
| `SM009` `needsDivision` | `validation_failed` | 422 | `fields.divisionId: "required"` | `set_registration_team` |
| `SM023` `teamId` | `gone` | 410 | `fields.teamId: "gone"` (existing) | both roster commands |
| `SM022` (detail = registration id) | `edit_conflict` | 409 | existing | both roster commands |
| `SM026`, `SM030` | `season_archived`, `team_archived` | 409 | existing | both roster commands |

## Age (`@sm/domain`)

- **Removed**: `ageOn` from `packages/domain/src/registration.ts` and `index.ts`, and its cases from `packages/domain/test/registration.test.ts` (they move to pgTAP `088`). The one rule is `app.age_on` (data-model §2.9).
- The three 009 call sites in `apps/api/src/db/queries/registrations.ts` select the age from SQL instead:
  - `listSeasonRegistrations`: `app.age_on(date_of_birth, ${season.age_as_of}::date) as age_on_as_of` in the select over `app.season_registration_rows`, and **`date_of_birth` is no longer selected** (the birth date stays in the database on the list path);
  - `getRegistrationDetail`: keeps selecting `date_of_birth` (the detail shows it, 009 FR-012) and adds `app.age_on(...)`;
  - `lookupRegistrationLink`: `app.age_on(date_of_birth, ${ageAsOf}::date)` over `app.registration_link_children`, and `date_of_birth` no longer selected.
- `isOutsideRange`, `recommendDivisions` keep taking `ageOnAsOf: number` (unchanged).

## The path of each new key to the screen (feature skill stage 2 step 5)

- **`DivisionRoster.*`**: `app.season_registration_rows(org, season)` (definer, `registrations.read`) `join app.season_registration sr` (RLS: `team_id`, `version`) `join app.season s` (RLS) with `app.age_on(date_of_birth, s.age_as_of)` in the same SQL, filtered to `division_id = $division`; teams from `app.team` (RLS, `season_setup.read`); `teams[].playerCount`, `noTeamCount` and `needsDivisionCount` from `app.season_roster_counts` (one source, data-model §3.4) → new `apps/api/src/db/queries/rosters.ts` `getDivisionRoster` (`isOutsideRange` with the division from `seasonDivisions`; `can.manage` from `permissionsIn`) → `DivisionRoster` → `apps/mobile/src/features/rosters/useDivisionRoster.ts` (query key `["org", orgId, "season", seasonId, "division", divisionId, "roster"]` in `src/api/keys.ts`) → `RosterCard.tsx` on `features/staff/TeamPage.tsx`, `AddPlayersPage.tsx`, and the team-row counts, `NoTeamCard.tsx` and `AssignSheet.tsx` on `features/teams/DivisionPage.tsx`. **One source per view**: the team page, the picker and the division page read every count from `DivisionRoster` (the picker's "No team · N" is `noTeamCount`; "On another team · N" is the sum of the other teams' `playerCount`); only `TeamForm.tsx` reads `SeasonDetail.Team.playerCount` (its pre-check). Fakes: `apps/mobile/test/fake-api/rosters.ts` (created by the tester in stage 4, owned by the mobile lane from T015).
- **`AddPlayersRequest` / response**: `AddPlayersPage` → `rosterApi.addPlayers` → route → `app.add_registrations_to_team(org, team, items::jsonb)` (its `change` per row → `result.added|moved|unchanged`) + `getDivisionRoster` → `AddPlayersResponse`; the announcement is built from `result` (wording table) → response replaces the roster query's data; the app also invalidates `SeasonDetail` (counts), the Registrations list and each touched registration detail. Conflict: `withRosterConflict` → `ApiErrorSchema.error.conflict` (`changedBy`, `changedAt`) → `features/seasons/ConflictBanner.tsx` on the picker; the picker refetches and keeps ticks on rows still offered.
- **`SetTeamRequest` / `SetTeamResponse`**: Team card (`TeamChoiceCard.tsx` in `RegistrationView.tsx`), `AssignSheet`, Remove on `RosterCard` → `rosterApi.setTeam` → `app.set_registration_team` → `{version, team}` (the route reads `team` name under RLS after the command) → each caller invalidates the registration detail, the division roster, `SeasonDetail` and the Registrations list. Conflict: `withRosterConflict` (version first, so stale beats ended) → `ConflictBanner`.
- **`Team.playerCount`, `Division.noTeamCount`**: `apps/api/src/db/queries/seasons.ts` `getSeasonDetail`: `app.season_roster_counts` (one call per season; zero rows without `registrations.read`, so the fields are null) → `SeasonDetail` → `features/teams/TeamForm.tsx` (pre-check refusal dialog). The division page and team page take their counts from `DivisionRoster` instead (one source per view). Fakes: `apps/mobile/test/fake-api/seasons.ts`, `test/seasons-support.ts`. Whole-`SeasonDetail` assertions: stage 3 grep (plan Risks R5).
- **`error.playerCount`**: `SM046` detail → `mapDbError` → `MappedError.error.playerCount` → `ApiErrorSchema` → `apps/mobile/src/api/client.ts` (`ApiError.playerCount`, read in the error parse beside `staffCount` and `registrationCount`) → `features/rosters/TeamHasPlayersDialog.tsx` used by `TeamForm.tsx` (move, archive, delete) and wherever 006's `DeleteRefused` is shown. Unit: `apps/api/test/unit/db-errors.test.ts`.
- **`RegistrationRow.team`, `noTeamTotal`, `noTeamCount`**: `listSeasonRegistrations` (same statement joins `app.season_registration` for `team_id` and `app.team` for the name, both RLS; `noTeamTotal` = `season_no_team`, per-division `noTeamCount` = `division_no_team` from `app.season_roster_counts`) → `SeasonRegistrationsResponse` → `features/registration/RegistrationsList.tsx` (filters, rows, headings). Fake: `fake-api/registrations.ts`.
- **`RegistrationDetail.team`, `teamChoices`, `can.setTeam`**: `getRegistrationDetail` (`registration_for_org` + RLS `team_id` + teams from `app.team` and `teamChoices[].playerCount` from `app.season_roster_counts` + `permissionsIn` `rosters.manage`) → `RegistrationDetail` → `RegistrationView.tsx` → `TeamChoiceCard.tsx`. Fake: `fake-api/registrations.ts`.
- **`CoachTeamDetail.roster`**: `authz.my_team_ids_with('own_team_rosters.read')` (membership test) + `app.my_team_roster(team)` → `apps/api/src/db/queries/coach.ts` `myTeam` → `CoachTeamDetail` → `features/coach/CoachTeamPage.tsx` → `features/rosters/CoachRosterCard.tsx`. Fake: `apps/mobile/test/fake-api/coach.ts`.
- **`ChildRegistration.team`**: `app.my_child_registrations(child)` (`team_name`, `team_staff` jsonb) → `listChildRegistrations` (groups `team_staff` by `roleLabel` into `staffGroups`, keeping SQL order) → `ChildRegistrationsResponse` → `features/registration/SeasonsCard.tsx`. Fake: `fake-api/registrations.ts`.
- **Notice params `teamName`, `fromTeamName`** (+ `childFirstName`, `orgName`, `seasonName`): `app.apply_team_change` / `app.place_registration` → `app.notify_guardians` → `app.notify` (whitelist + 2, string-typed) → `app.notice.params` (CHECK unchanged) → `apps/api/src/db/queries/notices.ts` `toItem` (target `child`: `organization_id` null) → `NoticeItem.params` (`NoticeParams` + `fromTeamName`) → `features/notices/noticeText.ts` `noticeSentence` (three new cases; `registration_moved` appends the "no longer on" sentence when `fromTeamName` is set) → Activity list and `activity/[noticeId].tsx`. Push: `pushBodyFor` → `PUSH_BODY`. Fakes: `fake-api/notices.ts`, `test/fixtures.ts`.
- **Activity fixtures that build these objects** (must add both nullable fields): mobile `test/fake-api/admin.ts`, `test/admin-fixtures.ts`, `test/fake-api/notices.ts` and the activity route of `test/fake-api/children.ts`, `test/screens/{child-activity,admin-activity}.test.tsx`; API `test/integration/registrations-notices.test.ts`.
- **Child activity `registration.teamName` / `fromTeamName`**: `audit.entry` (child branch of `audit_entry_select`) → `apps/api/src/db/queries/activity.ts` (`ORG_ACTED` + 3: actor `{kind: "org", name: after.orgName}`; `registrationOf`: `teamName` = `after.teamName` for put-on and moved, `before.teamName` for taken-off; `fromTeamName` = `before.teamName` for moved; `fromTeamName` = `before.teamName` also for 009's `registration.moved` when present, so the line ends "… is no longer on <team>" (US5-2); org activity leaves it null there; both null for the other 009 actions) → `ActivityItem` → `@sm/domain` `activityLines` (three new cases) → `features/children/ActivityList.tsx`.
- **Org activity `registration.teamName` / `fromTeamName`**: `audit.entry` under `activity.read` + `registrations.read` → `apps/api/src/db/queries/admin.ts` `registrationParts` (same mapping) → `OrgActivityItem.registration` → `orgActivitySentence` (three new cases) → `features/admin/ActivityCard.tsx`, `admin/[orgId]/activity.tsx`. Fakes: `fake-api/admin.ts`, `test/admin-fixtures.ts`.
- **Permission keys**: `app.permission_key` → `PERMISSION_KEYS` → `OrgDetail.permissions`; screens read the `can` flags (`DivisionRoster.can.manage`, `RegistrationDetail.can.setTeam`), never a role key. `apps/mobile/test/no-role-keys.test.ts` unchanged.

## Exact-object assertions to update (stage 3 greps them; listed so lanes can claim them)

`SeasonDetail` (whole-object `toEqual`): API `seasons.test.ts`, `seasons-edit.test.ts`, `seasons-copy.test.ts`, `seasons-idempotency.test.ts`, `teams*.test.ts`, `staff-page.test.ts`, `registrations-window.test.ts`, `office-staff-access.test.ts`; mobile `fake-api/seasons.ts`, `seasons-support.ts`. `RegistrationRow`/`SeasonRegistrationsResponse`/`RegistrationDetail`: `registrations-org.test.ts`, `registrations-isolation.test.ts`, mobile `registrations-list`, `registration-view`. `ChildRegistration`: `registrations-register.test.ts`, `registrations-withdraw-remove.test.ts`, mobile `seasons-card`, `child-seasons`. `CoachTeamDetail`: `coach-teams.test.ts`, `coach-isolation.test.ts`, mobile `coach-team.test.tsx`. Activity items: `registrations-notices.test.ts`, mobile `child-activity`, `admin-activity`, `registration-notice-text.test.ts`.

## Wording (app)

`<org>` is the org's full name; `<child>` the first name; `<First Last>` the full name; `<gradeLine>` 009's `gradeLine` ("Grade 4", "Kindergarten"). Counts use singular forms at 1 ("1 player", "1 has no team").

| Where | Text |
|---|---|
| Team page Roster card (admin) | heading `Roster · <n>`; line `<n> in <division> have no team` (omitted at 0); button `Add players`; row `<First Last>`, second line `<gradeLine> · Age <n>` + ` · Outside range` when marked; `Remove` (label `Remove <First Last>`); empty `No players yet`. Read-only (archived season or team): no Add players, no Remove |
| Remove confirm | `Take <First Last> off <team>?` body `The guardians are told.` buttons `Remove` / `Cancel` |
| Add players (full screen) | title `Add players to <team>` (focus); `Cancel` top left; filters `No team · <n>` (selected first), `On another team · <n>`; row checkbox + `<First Last>`, `<gradeLine> · Age <n> · Registered <May 21>`, on the second filter also `on <other team>`; footer `<n> registrations in <season> need a division. Place them in a division first.` (omitted at 0); empty filter `Everyone in <division> is on a team.` / `No one is on another team.`; button `Add players` (disabled, nothing ticked), `Add <n> player(s)`, `Move <n> player(s)` (only moves), `Add <a>, move <m>` |
| After Add (announced, then Back) | from the response's `result` (not the ticks): `Added <added> player(s) to <team>.`; only moves `Moved <moved> player(s) to <team>.`; both `Added <added> player(s) and moved <moved> to <team>.` (plan gate answer 3); `unchanged` rows are not mentioned |
| Registrations view | heading line `<total> registered · <n> have no team` (`· …` omitted at 0); filters `All · <total>` (selected first), `No team · <n>`; All: placed row first line `<First Last> · <gradeLine> · <team or "No team">` [+ ` · Outside range`], second line as 009 (guardians · date); No team: 009's `Needs a division · <n>` group, then `<division> · <n> of <m> have no team` per division with any, others hidden; 009's order, "Outside range" and `Show all <n>` kept |
| Registration view Team card | heading `Team`; options `<team> · <n> players` / `1 player` / `No players`, current marked `now`; `No team`; button `Save team`; Needs a division `Place <child> in a division first.`; archived season: `<team>` or `No team` as text. Announce after save: `<First Last> is on <team>.` / `<First Last> has no team.` |
| Division page | team row adds `<n> players` / `1 player` / `No players`; card `No team yet · <n>` after the Teams card, rows `<First Last>`, `<gradeLine> · Age <n>`, `Assign` (label `Assign <First Last>`) |
| Assign sheet | title `Put <First Last> on`; one row per active team `<team> · <n> players`; `Cancel`. Announce: `<First Last> is on <team>.` |
| Team has players (move, archive, delete) | `<team> has <n> players. Take them off the team first, then try again.` (1: `has 1 player`) with `OK` |
| Coach team page | heading `Roster · <n>`; row `<First Last>`, `<gradeLine> · Age <n>`; rows open nothing; empty `No players yet. <org> adds them.` |
| Seasons card (child page) | `Team: <team>`; `<label>: <First Last> (head)` for one person in a group, `<pluralLabel>: <First Last> (head), <First Last>` for several (e.g. `Coach: Ray Dawson (head)`, `Coaches: Luis Ortega (head), Kendra Price`); nothing when no staff; `Team not assigned yet` when on no team |
| Notices | `<org> put <child> on <team> for <season>.`; `<org> moved <child> from <from team> to <team> for <season>.`; `<org> took <child> off <team> for <season>.`; `registration_moved` with `fromTeamName`: 009's sentence + ` <child> is no longer on <from team>.` |
| Child activity | the notice sentences without the final period |
| Org activity | `<actor> put <First Last> on <team>`; `<actor> moved <First Last> from <from team> to <team>`; `<actor> took <First Last> off <team>` |
| Conflict | 009's `ConflictBanner`: `<Who> changed this <when>. Here's what's saved now.` |
| Lost access | 009's `You no longer have access to registrations for <org>.` (Add players, then `back()` to the team page) |

Wording lives in: `apps/mobile/src/features/rosters/wording.ts` (new: roster card, picker, assign sheet, team-has-players, announcements), `features/registration/wording.ts` (Registrations filters and row, Team card, Seasons card lines), `features/coach/wording.ts` (coach roster; `COACH_TEAM.roster` placeholder removed), `features/staff/wording.ts` (`TEAM_PAGE.roster` placeholder removed), `features/notices/noticeText.ts`, `@sm/domain` `activity.ts` and `orgActivity.ts`.
