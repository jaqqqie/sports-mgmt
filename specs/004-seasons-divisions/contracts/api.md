# API contract additions: `apps/api` v1 (004)

Extends [001](../../001-family-profiles/contracts/api.md) and [002 contracts/api.md](../../002-org-admin-mfa/contracts/api.md); every convention there holds (auth, profile gate, request id, camelCase, error body, no personal data in URLs, log allowlist, the order of refusals on admin routes). Source of truth in code: **new** `packages/contracts/src/api/seasons.ts`, plus the edits to `admin.ts`, `errors.ts` and `index.ts` listed here. zod schema names below are **binding** for the contracts, API and mobile lanes. Shared limits and labels come from **new** `packages/domain/src/season.ts` (one owner, as `RELATIONSHIPS`).

## Errors (additions)

| HTTP | code | When | SM |
|---|---|---|---|
| 409 | `edit_conflict` | the save carried a `expectedVersion` that is no longer current (FR-014, US3-6). Body carries `error.conflict` (below). | SM022 |
| 410 | `gone` | the season or division id is not (or no longer) in this org: deleted or removed by another admin, or an id from another org. Never used when the caller isn't an admin of the org (that stays `404`). | SM023 |
| 409 | `name_taken` | season name used in the org (archived included), or division name used in the season; `fields: { "name": "taken" }` | SM024 |
| 409 | `division_limit` | the season already has 30 divisions (FR-009) | SM025 |
| 409 | `season_archived` | any change to an archived season or its divisions, archiving an archived season, deleting an archived season (restore first) | SM026 |
| 409 | `season_not_empty` | deleting a season that has divisions (FR-005) | SM027 |
| 422 | `validation_failed` | as 001: zod field issues; also `SM009` from a command (e.g. restore of a season that isn't archived) | SM009 |

`packages/contracts/src/errors.ts`:
- `SM_CODES` gains `SM022`…`SM027` (length **27**) with `SM_MAPPING` rows per the table.
- `API_ERROR_CODES` gains `edit_conflict`, `gone`, `name_taken`, `division_limit`, `season_archived`, `season_not_empty` (length **29**), each in `HTTP_STATUS_BY_ERROR_CODE`.
- `ApiErrorSchema.error` gains `conflict: EditConflict.optional()` (imported from `./api/seasons.js`; `seasons.ts` must not import `errors.ts`).

`apps/api/src/db/errors.ts`: `ERROR_MESSAGES` gets fixed developer strings for the six codes; `mapDbError` maps `SM024` to `problem("name_taken", 409, { name: "taken" })`. `apps/api/src/middleware/errors.ts`: `ApiProblem` gains an optional `conflict` carried into the body by `errorHandler`. The mobile `ApiError` (`apps/mobile/src/api/client.ts`) gains `readonly conflict: EditConflict | undefined`, filled from the parsed body.

### The conflict body (FR-014)

```json
{ "error": { "code": "edit_conflict", "message": "Someone else changed this first.",
  "conflict": { "changedBy": { "name": "Marcus Lee", "isMe": false } | null,
                "changedAt": "2027-08-01T15:04:05.000Z",
                "current": { …SeasonDetail… } } } }
```

`EditConflict = { changedBy: { name, isMe } | null, changedAt: IsoDateTime, current: SeasonDetail }`. For a season edit, `changedBy`/`changedAt` are the season's `updatedBy`/`updatedAt`; for a division edit or removal, the division's. `current` is always the whole season page payload (the app finds the division in `current.divisions` by id). How the API builds it: the command raises `SM022`, the transaction aborts, the route reads `SeasonDetail` in a **second** `asCaller` transaction and throws `ApiProblem(409, "edit_conflict", { conflict })`. If that read finds nothing, the answer is `410 gone`. `changedBy.name` per data-model §6.4. Nothing is written.

## Rate limits and logging

No new rate-limit rules (the default 120/min per adult covers setup). Season and division names are not personal data, but request bodies are still not logged (001 allowlist unchanged); the log line carries the route pattern (`/v1/admin/orgs/:orgId/seasons/:seasonId`), status, duration, adult id, error code. `log-redaction.test.ts` drives every new route.

## Order of refusals on season routes

Every route below starts, in one `asCaller` transaction, with 002's `requireOrgAdminMfa(tx, orgId)`: not an active admin of `orgId` → `404 not_found`; admin without a fresh check → `403 mfa_required`. Then: season/division id not in this org → `410 gone`; then the action's own errors. The commands repeat the first two checks in the database (`SM001`/`SM016`), which is what makes direct calls safe (FR-011, SC-003).

The app treats `404` on any of these routes as "no longer an admin" (002's `handleOrgGone`) and `410 gone` as "this was deleted / removed by another admin" (no access change).

## Shared shapes (`packages/contracts/src/api/seasons.ts`)

```ts
import { SPORTS, DIVISION_BASES, SEASON_LIMITS } from "@sm/domain";
// SEASON_LIMITS = { seasonNameMax: 60, divisionNameMax: 40, maxDivisions: 30, gradeMin: 0, gradeMax: 12,
//                   ageMin: 3, ageMax: 19, weightMinLb: 40, weightMaxLb: 300, dateMin: "2000-01-01", dateMax: "2099-12-31" }

export const Sport = z.enum(SPORTS);                         // "tackle_football" | "flag_football" | "cheer"
export const DivisionBasis = z.enum(DIVISION_BASES);         // "grade" | "age"
export const SeasonStatus = z.enum(["upcoming", "current", "ended"]);
export const SeasonParams = z.object({ orgId: Uuid, seasonId: Uuid });
export const DivisionParams = z.object({ orgId: Uuid, seasonId: Uuid, divisionId: Uuid });
export const ChangedBy = z.object({ name: z.string(), isMe: z.boolean() });

export const SeasonCard = z.object({
  id: Uuid, name: z.string(), sport: Sport,
  startDate: IsoDate, endDate: IsoDate,
  status: SeasonStatus,                                       // computed by the API from the org's today (ADR 0013)
  divisionCount: z.number().int().min(0),
});
export const SeasonsSummary = z.object({
  today: IsoDate,                                             // the org's today, America/Chicago
  items: z.array(SeasonCard),                                 // not archived; current, then upcoming, then ended; start desc within each
  archivedCount: z.number().int().min(0),
});

export const Division = z.object({
  id: Uuid, name: z.string(), basis: DivisionBasis,
  rangeFrom: z.number().int(), rangeTo: z.number().int(),     // grades: K = 0 … 12; ages: 3 … 19
  weightLimitLb: z.number().int().nullable(),
  version: z.number().int().min(1),
  updatedAt: IsoDateTime, updatedBy: ChangedBy.nullable(),
});

export const SeasonDetail = z.object({
  id: Uuid, organizationId: Uuid, name: z.string(), sport: Sport,
  startDate: IsoDate, endDate: IsoDate, ageAsOf: IsoDate,
  status: SeasonStatus, today: IsoDate,
  archived: z.object({ at: IsoDateTime, by: ChangedBy.nullable() }).nullable(),
  copiedFrom: z.object({ id: Uuid, name: z.string() }).nullable(),   // null when not copied or the source was deleted
  version: z.number().int().min(1),
  createdAt: IsoDateTime, updatedAt: IsoDateTime, updatedBy: ChangedBy.nullable(),
  divisions: z.array(Division),                               // FR-008 order: grade by rangeFrom, then age by rangeFrom, then name (case-insensitive), then id
  limits: z.object({ maxDivisions: z.number().int() }),
  can: z.object({
    edit: z.boolean(),          // !archived
    addDivision: z.boolean(),   // !archived && divisions.length < 30
    archive: z.boolean(),       // !archived
    restore: z.boolean(),       // archived
    delete: z.boolean(),        // !archived && divisions.length === 0
  }),
});

export const EditConflict = z.object({
  changedBy: ChangedBy.nullable(), changedAt: IsoDateTime, current: SeasonDetail,
});
```

Request bodies (zod; `name` is trimmed by the schema; field issues come back in `error.fields` as 001):

```ts
const SeasonFields = z.object({
  name: z.string().trim().min(1).max(60), sport: Sport,
  startDate: IsoDate, endDate: IsoDate, ageAsOf: IsoDate,     // IsoDate plus a real-calendar-date and 2000–2099 refinement
});
export const SeasonCreateRequest = SeasonFields.extend({
  id: Uuid,                                                   // made by the app when the wizard opens; the same id on every retry
  copyFromSeasonId: Uuid.nullable(),
}).superRefine(endNotBeforeStart);                            // issue on path "endDate", message "end_before_start"
export const SeasonUpdateRequest = SeasonFields.partial().extend({
  expectedVersion: z.number().int().min(1),
});                                                           // at least one field (refine); merged end ≥ start is checked by the DB (SM009)
export const VersionRequest = z.object({ expectedVersion: z.number().int().min(1) });

const DivisionFields = z.object({
  name: z.string().trim().min(1).max(40), basis: DivisionBasis,
  rangeFrom: z.number().int(), rangeTo: z.number().int(),
  weightLimitLb: z.number().int().min(40).max(300).nullable(),
});                                                           // superRefine: range within the basis bounds, from ≤ to
export const DivisionCreateRequest = DivisionFields.extend({ id: Uuid });
export const DivisionUpdateRequest = DivisionFields.partial().extend({ expectedVersion: z.number().int().min(1) });
// basis, rangeFrom and rangeTo are sent together when any of them changes (refine).
```

## Org page (edit `OrgDetail` in `admin.ts`)

### `GET /v1/admin/orgs/{orgId}` → `200 OrgDetail` (changed)

`OrgDetail` gains **`seasons: SeasonsSummary`** (required). Computed in `getOrgDetail` from one `select app.org_today($orgId)` and one SELECT over `app.season` with a division count, then `status` and order from `@sm/domain` (`seasonStatus`, `compareSeasonsForCard`). One payload keeps the org page one load, one error state and one 404 path (research R6).

### Org activity (edit `ORG_AUDIT_ACTIONS` and `OrgActivityItem` in `admin.ts`)

`ORG_AUDIT_ACTIONS` gains, in this order, `season.created`, `season.updated`, `season.archived`, `season.restored`, `season.deleted`, `division.added`, `division.updated`, `division.removed` (length **27**). The API's `KNOWN_ACTIONS` filter derives from it, so these entries reach the org page's Activity card and `GET …/activity` without further change there.

`OrgActivityItem` changes:

```ts
export const ActivityChangeField = z.enum(["name", "sport", "startDate", "endDate", "ageAsOf", "range", "weightLimitLb"]);
export const ActivityRange = z.object({ basis: DivisionBasis, from: z.number().int(), to: z.number().int() });
export const ActivityChangeValue = z.union([z.string(), z.number().int(), ActivityRange]);
// OrgActivityItem:
changes: z.array(z.object({ field: ActivityChangeField,
                            before: ActivityChangeValue.nullable().optional(),
                            after: ActivityChangeValue.nullable().optional() })),   // was field: z.literal("name")
season: z.object({ name: z.string() }).nullable(),       // new, required-nullable; season and division actions only
division: z.object({ name: z.string() }).nullable(),     // new; division actions only
copied: z.object({ fromName: z.string(), divisionCount: z.number().int() }).nullable(),   // new; season.created by copy only
```

The API builds them from the audit payloads (data-model §3.4): `season.name` = `after.seasonName ?? before.seasonName ?? after.name ?? before.name` (division actions carry `seasonName`, `division.removed` only in `before`; season actions fall back to the season's own `name`); `division.name` = `after.divisionName ?? after.name ?? before.name`; `copied` from `after.copiedFrom`; `changes` from `changedFields`, with `basis/rangeFrom/rangeTo` folded into one `range` change carrying `{basis, from, to}`. 002 actions get `season: null, division: null, copied: null`.

Wording (`packages/domain/src/orgActivity.ts`, `orgActivitySentence`; actor as 002: full name, "You" for the caller). Dates read "Nov 14, 2027" (`formatShortDate`, no `Intl`):

| Action | Sentence |
|---|---|
| `season.created` | "Dana Whitfield created Fall 2027" · copied: "Dana Whitfield created Fall 2028 (copied 4 divisions from Fall 2027)" ("1 division") |
| `season.updated`, one change | rename: "Dana Whitfield renamed Fall 2027 to Fall 2027 Tackle"; else "Dana Whitfield changed Fall 2027's end date from Nov 14, 2027 to Nov 21, 2027" (fields: "sport", "start date", "end date", "“as of” date"; sport values by label) |
| `season.updated`, several | "Dana Whitfield changed Fall 2027's start date and end date" / "…'s name, sport and end date" (season named by its new name) |
| `season.archived` / `restored` / `deleted` | "Dana Whitfield archived Fall 2026" / "restored Fall 2026" / "deleted Spring 2027 Flag" |
| `division.added` | "Dana Whitfield added 3rd–4th to Fall 2027" |
| `division.updated`, one change | "Marcus Lee changed 5th's weight limit from 120 to 125 lb (Fall 2028)" · "from no limit to 125 lb" · "from 120 lb to no limit" · range: "Marcus Lee changed 3rd–4th's grades from Grades 3–4 to Grades 3–5 (Fall 2028)" · rename: "Marcus Lee renamed 5th to 5th Grade (Fall 2028)" |
| `division.updated`, several | "Marcus Lee changed 5th's name and weight limit (Fall 2028)". A rename uses the division's new name, as season sentences do: "…changed 5th Grade's name and weight limit (Fall 2028)" |
| `division.removed` | "Dana Whitfield removed 5th from Fall 2027" |

The FR-013 example "Marcus changed 5th's weight limit from 120 to 125 lb" is kept word for word with the season appended in parentheses (spec issue SI-4).

## Seasons (`apps/api/src/routes/seasons.ts`, new; mounted in `app.ts` after `adminRoutes`)

All under `/v1/admin/orgs/{orgId}/seasons`. Every response with a season body returns the full `SeasonDetail`, so the season page has one cache entry.

| Method and path | Body | Success | Errors beyond the gate |
|---|---|---|---|
| `GET /v1/admin/orgs/{orgId}/seasons/archived` | none | `200 ArchivedSeasonsResponse { items: SeasonCard[] }` (archived; start desc, then name) | none |
| `GET /v1/admin/orgs/{orgId}/seasons/copy-sources` | none | `200 CopySourcesResponse` (below) | none |
| `POST /v1/admin/orgs/{orgId}/seasons` | `SeasonCreateRequest` | `201 SeasonDetail`; a replay (same `id`) is `200 SeasonDetail` of the season as it is now | `422`, `409 name_taken`, `410 gone` (copy source not in this org; nothing created) |
| `GET /v1/admin/orgs/{orgId}/seasons/{seasonId}` | none | `200 SeasonDetail` | `410 gone` |
| `PATCH /v1/admin/orgs/{orgId}/seasons/{seasonId}` | `SeasonUpdateRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `409 season_archived`, `409 name_taken`, `422` |
| `POST …/seasons/{seasonId}/archive` | `VersionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `409 season_archived` |
| `POST …/seasons/{seasonId}/restore` | `VersionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `422` (not archived) |
| `POST …/seasons/{seasonId}/delete` | `VersionRequest` | `204` | `410`, `409 edit_conflict`, `409 season_archived`, `409 season_not_empty` |
| `POST …/seasons/{seasonId}/divisions` | `DivisionCreateRequest` | `201 SeasonDetail`; replay `200` | `410`, `409 season_archived`, `409 division_limit`, `409 name_taken`, `422` |
| `PATCH …/seasons/{seasonId}/divisions/{divisionId}` | `DivisionUpdateRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `409 season_archived`, `409 name_taken`, `422` |
| `POST …/seasons/{seasonId}/divisions/{divisionId}/remove` | `VersionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict`, `409 season_archived` |

Route rules:
- `seasonId`/`divisionId` in the path must match: a division of a different season of the same org is `410 gone` (the route checks `division.season_id = seasonId` under RLS before calling the command, which itself checks the org).
- Create: `copyFromSeasonId` must be a season of `orgId` with at least one division to be offered by the app; the API accepts any season of the org (an empty source copies nothing).
- `GET …/seasons/{seasonId}` of an archived season works (the archived list opens it; `can` shows only Restore).
- The org page cache key covers counts; the app invalidates it after every season mutation.

### `CopySourcesResponse` (wizard step 2, US2-1)

```ts
export const CopySource = z.object({
  id: Uuid, name: z.string(), startDate: IsoDate, archived: z.boolean(),
  divisions: z.array(Division.pick({ name: true, basis: true, rangeFrom: true, rangeTo: true, weightLimitLb: true })),  // FR-008 order
});
export const CopySourcesResponse = z.object({
  items: z.array(CopySource),          // every season of the org (archived included) with ≥ 1 division; start desc, then name
  preselectedId: Uuid.nullable(),      // the most recently started: latest startDate ≤ today; if none has started, the latest startDate; ties by createdAt desc
});
```

`null` / empty `items` → step 2 offers Start empty only.

## Mobile client (`apps/mobile/src/features/seasons/seasonsApi.ts`, beside `adminApi`)

`seasonsApi.{archived, copySources, create, season, update, archive, restore, delete, addDivision, updateDivision, removeDivision}` call `request` with the response schemas above. Query keys (add to `apps/mobile/src/api/keys.ts`):

```ts
season: (orgId: string, seasonId: string) => ["admin", "orgs", orgId, "seasons", seasonId] as const,
archivedSeasons: (orgId: string) => ["admin", "orgs", orgId, "seasons", "archived"] as const,
copySources: (orgId: string) => ["admin", "orgs", orgId, "seasons", "copy-sources"] as const,
```

They sit under `org(orgId)`, so 002's `removeQueries({ queryKey: org(orgId) })` on "no longer an admin" drops them too. After a season mutation: `setQueryData(season(…), response)`, `invalidateQueries({ queryKey: org(orgId), exact: true })`, and `archivedSeasons`/`copySources` invalidated.

## Not changed

`GET /v1/admin/orgs` (the org list), `/v1/me`, notices, push, consent, MFA routes. No new notice kind or push.
