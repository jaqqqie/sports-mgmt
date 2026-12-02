# API contract additions: `apps/api` v1 (005)

Extends [004 contracts/api.md](../../004-seasons-divisions/contracts/api.md) (and through it 001/002). Every convention there holds: auth, profile gate, request id, camelCase, error body, no personal data in URLs, log allowlist, the order of refusals on admin routes, `410 gone` inside an org vs `404` outside it, every season-area response is the whole `SeasonDetail`. Source of truth in code: edits to `packages/contracts/src/api/seasons.ts`, `admin.ts` and `errors.ts`; **new** `packages/domain/src/team.ts` for limits, order and labels. zod names below are **binding** for the contracts, API and mobile lanes.

## Errors (additions and one variant)

| HTTP | code | When | SM |
|---|---|---|---|
| 409 | `team_limit` | the division already holds 20 teams, archived included (FR-002): on add, and on a move into it | SM028 |
| 409 | `division_not_empty` | removing a division that has any team, archived included (FR-007). Body carries `error.teamCount` (integer ≥ 1) | SM029 |
| 409 | `team_archived` | editing, moving, archiving or deleting an archived team (restore first, FR-004) | SM030 |
| 410 | `gone` | **as 004**, for a season, division or team id in the path that isn't (or is no longer) in this org; **plus**: on a team move, the target `divisionId` is gone → `fields: { "divisionId": "gone" }` | SM023 (`detail = 'divisionId'` for the move target) |
| 409 | `name_taken` | as 004, also: a team name used by another team of the season (any division, archived included, ignoring case); `fields: { "name": "taken" }` | SM024 |
| 409 | `season_archived` | as 004, also: any team write in an archived season | SM026 |
| 422 | `validation_failed` | as 004; also: restore of a team that isn't archived; a move target in another season; `copyTeams: true` without `copyFromSeasonId` | SM009 |

`packages/contracts/src/errors.ts`:
- `SM_CODES` gains `SM028`, `SM029`, `SM030` (length **30**), `SM_MAPPING` rows per the table.
- `API_ERROR_CODES` gains `team_limit`, `division_not_empty`, `team_archived` (length **32**), each in `HTTP_STATUS_BY_ERROR_CODE` (409).
- `ApiErrorSchema.error` gains `teamCount: z.number().int().min(1).optional()`.

`apps/api/src/db/errors.ts`:
- `ERROR_MESSAGES`: `team_limit: "A division can have at most 20 teams."`, `division_not_empty: "Move or delete this division's teams before removing it."`, `team_archived: "Restore this team before changing it."`.
- `MappedError.error` gains `teamCount?: number`.
- `mapDbError`: `SM023` with `detail === "divisionId"` → `problem("gone", 410, { divisionId: "gone" })`; `SM029` → `{ status: 409, error: { code: "division_not_empty", message, teamCount: Number(detail) } }` (omitted when `detail` isn't a positive integer string). Every other `SM023` stays plain `gone`.

`apps/api/src/middleware/errors.ts`: the `errorHandler` body type gains `teamCount?: number` (the mapped branch passes it through). `ApiProblem` is unchanged. Mobile `ApiError` (`apps/mobile/src/api/client.ts`) gains `readonly teamCount: number | undefined` (a sixth constructor parameter), filled from the parsed body.

The 409 `edit_conflict` body is 004's, unchanged in shape: `{ changedBy, changedAt, current: SeasonDetail }`. For a team save, `changedBy`/`changedAt` are the **team's** `updatedBy`/`updatedAt`, and the app finds the team by id anywhere in `current.divisions[].teams`. If the team is no longer in `current`, the answer is `410 gone`.

## Order of refusals on team routes

In one `asCaller` transaction: 002's `requireOrgAdminMfa` (not an admin → `404`; no fresh check → `403 mfa_required`) → `requireSeasonInOrg` (`410`) → `requireDivisionInSeason` (add) or `requireTeamInSeason` (`410`) → the command, which repeats the gate (`SM001`/`SM016`) and applies data-model §6.2's order: `edit_conflict` → `season_archived` → `team_archived` → `validation_failed` / move target `gone` → `name_taken` → `team_limit` (on **add**, `team_limit` comes before `name_taken`, as `app.add_team` and pgTAP 067 pin; amended in review 2026-12-02). `division_not_empty` comes after `edit_conflict` and `season_archived` on remove.

## Shared shapes (edits to `packages/contracts/src/api/seasons.ts`)

```ts
import { TEAM_LIMITS } from "@sm/domain";   // { nameMax: 40, maxPerDivision: 20 }

export const TeamParams = z.object({ orgId: Uuid, seasonId: Uuid, teamId: Uuid });

export const Team = z.object({
  id: Uuid,
  name: z.string(),
  divisionId: Uuid,
  archived: z.object({ at: IsoDateTime, by: ChangedBy.nullable() }).nullable(),
  version: z.number().int().min(1),
  updatedAt: IsoDateTime,
  updatedBy: ChangedBy.nullable(),
  can: z.object({
    edit: z.boolean(),      // !seasonArchived && !archived   (rename and move)
    archive: z.boolean(),   // !seasonArchived && !archived
    delete: z.boolean(),    // !seasonArchived && !archived   (FR-004: restore first)
    restore: z.boolean(),   // !seasonArchived && archived
  }),
});

// Division gains (all required):
  teams: z.array(Team),                          // active and archived, natural name order (compareTeamNames), then id
  teamCount: z.number().int().min(0),            // active teams (FR-005 count)
  archivedTeamCount: z.number().int().min(0),    // "Archived teams (N)"
  can: z.object({
    addTeam: z.boolean(),   // !seasonArchived && teams.length < 20 (archived included, FR-002)
    edit: z.boolean(),      // !seasonArchived
    remove: z.boolean(),    // !seasonArchived (the app refuses with the count when teams.length > 0; so does the service)
  }),

// SeasonDetail gains:
  teamCount: z.number().int().min(0),            // active teams in the season ("8 teams in 4 divisions")
  limits: z.object({ maxDivisions: z.number().int(), maxTeamsPerDivision: z.number().int() }),   // was { maxDivisions }

// CopySource gains (wizard step 2, US4-1):
  teamCount: z.number().int().min(0),            // active teams of the source (archived aren't copied)
  divisions: z.array(Division.pick({ name: true, basis: true, rangeFrom: true, rangeTo: true, weightLimitLb: true })
                       .extend({ teamCount: z.number().int().min(0) })),   // active teams per division
```

Requests:

```ts
export const TeamCreateRequest = z.object({
  id: Uuid,                                                   // made when the Add team form opens; the same id on every retry
  name: z.string().trim().min(1).max(TEAM_LIMITS.nameMax),
});
export const TeamUpdateRequest = z.object({
  expectedVersion: z.number().int().min(1),
  name: z.string().trim().min(1).max(TEAM_LIMITS.nameMax).optional(),
  divisionId: Uuid.optional(),
}).refine((v) => v.name !== undefined || v.divisionId !== undefined, { message: "at_least_one_field" });

// SeasonCreateRequest (changed):
  copyTeams: z.boolean().default(false),
// superRefine adds: copyTeams && copyFromSeasonId === null → issue on path "copyTeams", message "needs_copy_source".
```

`VersionRequest` (004) is reused for archive, restore and delete.

**Why teams ride inside `SeasonDetail`** (research R4): the division page, Edit team (whose Division choice lists the season's divisions), the archived list and the season page's counts all read one cache entry; a move changes two divisions at once and the one response carries both; the 409 body's `current` already is a `SeasonDetail`. Size bound: 30 divisions × 20 teams = 600 small objects at the limit (unmeasured; HCYFL-size orgs have tens).

## Teams (`apps/api/src/routes/teams.ts`, new; mounted in `app.ts` after `seasonsRoutes`)

| Method and path | Body | Success | Errors beyond the gate |
|---|---|---|---|
| `POST /v1/admin/orgs/{orgId}/seasons/{seasonId}/divisions/{divisionId}/teams` | `TeamCreateRequest` | `201 SeasonDetail`; replay (same `id` in this org) `200 SeasonDetail` | `410` (season or division), `409 season_archived`, `409 team_limit`, `409 name_taken`, `422` |
| `PATCH /v1/admin/orgs/{orgId}/seasons/{seasonId}/teams/{teamId}` | `TeamUpdateRequest` | `200 SeasonDetail` | `410` (team), `410` + `fields.divisionId` (move target), `409 edit_conflict`, `409 season_archived`, `409 team_archived`, `409 name_taken`, `409 team_limit`, `422` |
| `POST …/seasons/{seasonId}/teams/{teamId}/archive` | `VersionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `409 season_archived`, `409 team_archived` |
| `POST …/seasons/{seasonId}/teams/{teamId}/restore` | `VersionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `409 season_archived`, `422` (not archived) |
| `POST …/seasons/{seasonId}/teams/{teamId}/delete` | `VersionRequest` | `200 SeasonDetail` (the season still exists) | `410`, `409 edit_conflict`, `409 season_archived`, `409 team_archived` |

Route rules:
- Teams are addressed under the **season**, not the division, because a move changes the division; only create names the division (its parent).
- `requireTeamInSeason(tx, orgId, seasonId, teamId)`: `select 1 from app.team where id = $team and season_id = $season and organization_id = $org` under RLS, else `410 gone`.
- The move target is **not** pre-checked by the route; the command decides under the org lock and the mapping adds `fields.divisionId` (one source of truth, no window between check and lock).
- `withConflict` (moved from `routes/seasons.ts` to `apps/api/src/routes/withConflict.ts`, generalised): on `SM022` reads `conflictFor(tx, orgId, seasonId, target)` in a second transaction, `target: { kind: "season" } | { kind: "division"; id } | { kind: "team"; id }`; `null` → `410 gone`.

## Changed 004 routes (`apps/api/src/routes/seasons.ts`)

| Route | Change |
|---|---|
| `POST …/seasons` | body gains `copyTeams` (default `false`); `createSeason` passes it as `p_copy_teams`. Replay still `200` with the season as it is now. |
| `GET …/seasons/{seasonId}` and every season-area response | `SeasonDetail` with teams (shapes above). |
| `GET …/seasons/copy-sources` | `CopySource.teamCount` and per-division `teamCount` (active teams only). Which seasons are listed and the preselection rule are unchanged (004). |
| `POST …/seasons/{seasonId}/divisions/{divisionId}/remove` | new refusal `409 division_not_empty` with `error.teamCount`. |

`getSeasonDetail` (`apps/api/src/db/queries/seasons.ts`) adds one SELECT: `app.team where season_id = $season and organization_id = $org` with the changed-by and archived-by names (data-model §6.4), groups by `division_id`, sorts each group with `compareTeamNames`, and computes the counts and `can`s above. `copySources` adds the active-team counts (one correlated `count(*) filter (where archived_at is null)` per division).

## Org activity (edits to `admin.ts`)

`ORG_AUDIT_ACTIONS` gains, in this order, `team.added`, `team.updated`, `team.archived`, `team.restored`, `team.deleted` (length **32**). `KNOWN_ACTIONS` derives from it.

```ts
export const ActivityChangeField = z.enum(["name", "sport", "startDate", "endDate", "ageAsOf", "range", "weightLimitLb", "division"]);
// OrgActivityItem:
team: z.object({ name: z.string() }).nullable(),                      // new, required-nullable; team actions only
copied: z.object({ fromName: z.string(), divisionCount: z.number().int(),
                   teamCount: z.number().int().min(0) }).nullable(),  // teamCount new: 0 when divisions only
```

The API (`toActivityItem` in `apps/api/src/db/queries/admin.ts`, a new `teamParts(r)` beside `seasonParts`) builds, from data-model §3.4's payloads:
- `season.name` = `after.seasonName ?? before.seasonName`;
- `division.name` = `after.divisionName ?? before.divisionName` (the team's division after the event; before it for `team.deleted`);
- `team.name` = `after.teamName ?? after.name ?? before.name`;
- `changes` (only `team.updated`, from `after.changedFields`): `{ field: "name", before: before.name, after: after.name }`, `{ field: "division", before: before.divisionName, after: after.divisionName }`;
- `copied.teamCount` = `after.copiedFrom.teamCount ?? 0`.

002 and 004 actions get `team: null`. Season and division actions keep 004's members.

Wording (`packages/domain/src/orgActivity.ts`, `orgActivitySentence`; actor as 002/004: the full name, "You" for the caller; the season in parentheses on every team sentence, FR-011):

| Action | Sentence |
|---|---|
| `team.added` | "Dana Whitfield added 3rd–4th Silver to 3rd–4th (Fall 2027)" |
| `team.updated`, name only | "Dana Whitfield renamed 3rd–4th White to 5th White (Fall 2027)" |
| `team.updated`, division only | "Dana Whitfield moved 3rd–4th White from 3rd–4th to 5th (Fall 2027)" |
| `team.updated`, both | "Dana Whitfield renamed 3rd–4th White to 5th White and moved it from 3rd–4th to 5th (Fall 2027)" |
| `team.archived` / `restored` / `deleted` | "Dana Whitfield archived 5th Gold (Fall 2027)" / "…restored 5th Gold (Fall 2027)" / "…deleted 5th White (Fall 2027)" |
| `season.created`, copied with teams | "Dana Whitfield created Fall 2028 (copied 4 divisions and 8 teams from Fall 2027)" ("1 division", "1 team"); `teamCount` 0 → 004's "(copied 4 divisions from Fall 2027)" |

Fallbacks when a name is missing from an old or malformed entry: team "a team", division "a division"; the parenthesis is dropped when the season name is missing.

## Mobile client

New `apps/mobile/src/features/teams/teamsApi.ts`:

```ts
teamsApi.add(orgId, seasonId, divisionId, body: TeamCreateRequest)         // POST …/divisions/{divisionId}/teams   → SeasonDetail
teamsApi.update(orgId, seasonId, teamId, body: TeamUpdateRequest)          // PATCH …/teams/{teamId}               → SeasonDetail
teamsApi.archive | restore | delete(orgId, seasonId, teamId, expectedVersion) // POST …/teams/{teamId}/<action>    → SeasonDetail
```

**No new query key.** Every team answer is the season: `useSeasonCache(orgId).changed(response)` sets `queryKeys.season(orgId, seasonId)` and invalidates the org page (exact), the archived seasons and the copy sources (004's `refreshLists`, which now also refreshes copy-source team counts). `409 edit_conflict` → `cache.conflicted(conflict)`. `seasonsApi.create` sends `copyTeams`.

## Not changed

`GET /v1/admin/orgs/{orgId}` (`OrgDetail.seasons` and `SeasonCard` carry no team count: spec Out of Scope), the archived seasons list, MFA, notices, push. No new notice kind or push.
