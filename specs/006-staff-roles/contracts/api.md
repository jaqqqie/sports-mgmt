# API contract additions: `apps/api` v1 (006)

Extends [005 contracts/api.md](../../005-teams/contracts/api.md) and through it 004, 002 and 001. Every convention there still holds:
- auth, the profile gate, the request id, camelCase, the error body;
- no personal data in URLs, the log allowlist;
- `410 gone` inside an org vs `404` outside it;
- every season-area response is the whole `SeasonDetail`.

Source of truth in code:
- **new** `packages/contracts/src/api/staff.ts` (roles, permissions, staff, coach views);
- edits to `admin.ts`, `seasons.ts`, `account.ts`, `notices.ts` and `errors.ts`;
- **new** `packages/domain/src/staff.ts` (season choice, labels, wording helpers).

The zod names below are **binding** for the contracts, API and mobile lanes.

## The gate: permissions instead of "admin" (replaces 002's "Order of refusals on admin routes")

`requireOrgAdminMfa(tx, orgId)` is replaced by `requirePermission(tx, orgId, permission)` in `apps/api/src/db/queries/authz.ts` (new):

```ts
// select authz.holds_permission($org, $p) as holds, authz.has_permission($org, $p) as usable
// !holds -> ApiProblem.of("not_found")  (404: existence never revealed)
// !usable -> ApiProblem.of("mfa_required")  (403)
export async function requirePermission(tx: Tx, orgId: string, p: PermissionKey): Promise<void>;
export async function requireAdminArea(tx: Tx, orgId: string): Promise<void>;   // any admin-area permission held / usable
export async function permissionsIn(tx: Tx, orgId: string): Promise<PermissionKey[]>; // usable now, in PERMISSION_KEYS order
```

Every existing route keeps its path and response, with its gate mapped:

| Route (file) | Gate before | Gate now |
|---|---|---|
| `GET /v1/admin/orgs` (`admin.ts`) | count of `my_admin_org_ids()`; not fresh → 403 | count of `authz.my_admin_area_org_ids()` (0 → `[]`); none usable → 403 |
| `GET /v1/admin/orgs/{orgId}` | `requireOrgAdminMfa` | `requireAdminArea` (sections by permission, below) |
| `GET …/activity` | same | `requirePermission(…, "activity.read")` |
| `POST …/invites`, `POST /v1/admin/invites/{id}/reshare\|revoke\|confirm\|reject`, `GET …/acceptance` | command / gate | command (`staff.manage`) |
| `GET …/admins/{membershipId}` | `requireOrgAdminMfa` + membership in org | `staff.read` + **admin-role** membership in org (`requireAdminMembershipInOrg`; a coach membership id → 404) |
| `POST …/admins/{membershipId}/remove`, `POST …/leave` | same | `staff.manage` (+ command) |
| `POST …/admins/{membershipId}/reset-mfa` | same | `admin_mfa.manage` (+ command) |
| every `GET …/seasons…` (004/005) | `requireOrgAdminMfa` | `season_setup.read` |
| every `POST\|PATCH …/seasons…`, `…/divisions…`, `…/teams…` (004/005) | `requireOrgAdminMfa` | `season_setup.manage` |

A coach calling any of these gets `404 not_found` (they hold none of these permissions). `sc005-admin-gate` and `org-isolation` gain a coach caller for every route (SC-004).

## Errors (additions)

| HTTP | code | When | SM |
|---|---|---|---|
| 409 | `team_has_staff` | deleting a team that has staff or open staff invites. Body `error.staffCount` (integer ≥ 1) | SM032 |
| 409 | `staff_limit` | 100 staff memberships plus open staff invites (FR-012) | SM033 |
| 409 | `team_staff_limit` | 6 for this role on this team, open invites included (FR-011) | SM034 |
| 409 | `position_taken` | head requested on create (invite, assign, confirm) while the head slot is held. Body `error.conflict` (`EditConflict`: `changedBy`, `changedAt`, `current: SeasonDetail`) on team routes, as `edit_conflict` | SM035 |
| 409 | `role_retired` | inviting, assigning or confirming in a retired role (FR-006) | SM036 |
| 409 | `already_on_team` | assigning or confirming someone already on this team in this role | SM037 |
| 409 | `edit_conflict` | as 005; also a stale position change, unassign, remove from staff or step down. Body as below | SM022 |
| 410 | `gone` | as 005; plus `fields: { adultId: "gone" }` when the person picked has left staff; `fields: { teamId: "gone" }` when an invite's team is gone | SM023 |
| 500 | `internal` | SM031, SM038 (backstops) | |

`packages/contracts/src/errors.ts`:
- `SM_CODES` gains SM031–SM038, length **38**.
- `API_ERROR_CODES` gains `team_has_staff`, `staff_limit`, `team_staff_limit`, `position_taken`, `role_retired`, `already_on_team`, length **38**, all 409 in `HTTP_STATUS_BY_ERROR_CODE`.
- `ApiErrorSchema.error` gains `staffCount: z.number().int().min(1).optional()`.

`apps/api/src/db/errors.ts`:
- `ERROR_MESSAGES`:
  - `team_has_staff`: "Remove this team's staff first, or archive it."
  - `staff_limit`: "An organization can have up to 100 staff and pending staff invites."
  - `team_staff_limit`: "A team can have up to 6 people in this role, pending invites included."
  - `position_taken`: "Someone already holds that position."
  - `role_retired`: "That role is no longer offered."
  - `already_on_team`: "They are already on this team."
- `mapDbError`:
  - `SM032` + numeric `detail` → `staffCount`;
  - `SM023` with `detail` `adultId` or `teamId` → `problem("gone", 410, { [detail]: "gone" })`.

Mobile `ApiError` gains `readonly staffCount: number | undefined`.

**409 `edit_conflict` on staff routes**: body `{ changedBy, changedAt, current: SeasonDetail }`, the same shape as 005.
- `changedBy`/`changedAt` are the `updatedBy`/`updatedAt` of the most recently updated assignment among the target and the team's current head (for `detail = 'head'`).
- On `remove-from-staff` (no season in the path), `current` is omitted and the app refetches the person.

## Shared shapes (`packages/contracts/src/api/staff.ts`, new)

```ts
export const PERMISSION_KEYS = [
  "season_setup.read", "season_setup.manage", "staff.read", "staff.manage",
  "activity.read", "admin_mfa.manage", "own_teams.read",
] as const;                                     // = app.permission_key, same order; pinned by test
export const PermissionKey = z.enum(PERMISSION_KEYS);
export const TeamPosition = z.enum(["head", "assistant"]);
export const RoleScope = z.enum(["org", "team"]);

export const RoleDefinition = z.object({
  key: z.string(),                              // opaque to the app (R13): never compared to a literal
  label: z.string(),                            // "Coach"
  pluralLabel: z.string(),                      // "Coaches"
  description: z.string(),
  needsMfa: z.boolean(),
  scope: RoleScope,
  invitable: z.boolean(),
  isAdmin: z.boolean(),                         // holds staff.manage (research R4)
  positions: z.object({ head: z.string(), assistant: z.string() }).nullable(),   // "Head coach" / "Assistant"
  sortOrder: z.number().int(),
  retired: z.boolean(),
  permissions: z.array(PermissionKey),
});
export const RolesResponse = z.object({ roles: z.array(RoleDefinition) });   // sortOrder, then key; retired included

export const TeamStaffEntry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("member"),
    assignmentId: Uuid,
    adultId: Uuid,
    firstName: z.string(), lastName: z.string(),
    roleKey: z.string(),
    position: TeamPosition.nullable(),
    version: z.number().int().min(1),
    updatedAt: IsoDateTime,
    updatedBy: ChangedBy.nullable(),
    isMe: z.boolean(),
  }),
  z.object({
    kind: z.literal("invite"),
    inviteId: Uuid,
    inviteeName: z.string(),
    roleKey: z.string(),
    position: TeamPosition.nullable(),
    status: z.enum(["pending", "awaiting_confirmation"]),
    expiresAt: IsoDateTime,
  }),
]);
```

### `SeasonDetail` (edits to `seasons.ts`)

```ts
// Team gains (required):
  staff: z.array(TeamStaffEntry).nullable(),   // null without staff.read; per role: head, then assistants by
                                               // first+last name, then invites by created order (FR-016)
// Team.can gains:
  addStaff: z.boolean(),                       // staff.manage && !seasonArchived && !archived
// Team.can.delete is unchanged in meaning; the service refuses with team_has_staff (the app checks staff first)
// SeasonDetail.limits gains:
  maxStaffPerTeam: z.number().int(),           // 6
// every Division.can / Team.can flag that writes is also false without season_setup.manage
```

### Staff page, person page and the org page row

```ts
export const StaffQuery = z.object({ seasonId: Uuid.optional() });          // absent -> FR-015's choice

export const StaffSeason = z.object({ id: Uuid, name: z.string(), status: SeasonStatus,
                                      startDate: IsoDate, endDate: IsoDate });
export const StaffAssignment = z.object({
  assignmentId: Uuid, teamId: Uuid, teamName: z.string(), divisionId: Uuid,
  roleKey: z.string(), position: TeamPosition.nullable(), version: z.number().int().min(1),
});
export const StaffPerson = z.object({
  adultId: Uuid, firstName: z.string(), lastName: z.string(), isMe: z.boolean(),
  memberships: z.array(z.object({ membershipId: Uuid, roleKey: z.string() })),   // active only; admin roles included
  assignments: z.array(StaffAssignment),        // this season's active, non-archived teams only
});
export const StaffInviteRow = AdminInviteRow.extend({
  roleKey: z.string(),
  team: z.object({ id: Uuid, name: z.string(), seasonId: Uuid }).nullable(),
  position: TeamPosition.nullable(),
});
export const StaffPage = z.object({
  seasons: z.array(StaffSeason),                // non-archived, start descending (the season choice)
  seasonId: Uuid.nullable(),                    // the chosen one (FR-015), or the query's; null = no seasons
  people: z.array(StaffPerson),                 // every adult with an active membership (admins included), by first then last name
  invites: z.array(StaffInviteRow),             // open invites of NON-admin roles, every season
  limits: z.object({ maxStaffAndInvites: z.number().int(), used: z.number().int(),
                     maxPerTeam: z.number().int() }),
  can: z.object({ invite: z.boolean() }),       // staff.manage && used < 100 (admin invites are limited separately)
});

export const StaffMember = z.object({
  adultId: Uuid, firstName: z.string(), lastName: z.string(), isMe: z.boolean(),
  memberships: z.array(z.object({ membershipId: Uuid, roleKey: z.string(), since: IsoDateTime })),
  seasons: z.array(z.object({                   // non-archived seasons where they have an active assignment
    season: StaffSeason,
    assignments: z.array(StaffAssignment),
  })),
  can: z.object({
    removeFromStaff: z.boolean(),               // staff.manage && has a non-admin membership
  }),
});

export const StaffSummary = z.object({          // OrgDetail.staff; null without staff.read + season_setup.read
  seasonId: Uuid.nullable(),
  seasonName: z.string().nullable(),
  roleKey: z.string().nullable(),               // the first non-retired team-scoped role by sortOrder
  count: z.number().int().min(0),               // active memberships in that role + its open invites (all seasons; SI-6)
  teamsWithout: z.number().int().min(0),        // active teams of the season with no active member and no open invite in that role
  teamCount: z.number().int().min(0),           // active teams of the season
});
```

`OrgDetail` gains `permissions: z.array(PermissionKey)` and `staff: StaffSummary.nullable()`. `OrgSummary` gains `permissions`.
- `OrgDetail.admins`, `openInvites` and `limits` now cover **admin roles only** (fact F4).
- The sections a caller lacks the permission for come back empty (`[]`, `{ today, items: [], archivedCount: 0 }`), not null, so 002 and 004 code keeps its types. The app hides those cards by `permissions`.

### Invites (edits to `admin.ts`)

```ts
export const AdminInviteCreateRequest = z.object({
  id: Uuid.optional(),                          // client id; the staff flow always sends it (FR-022, research R10)
  inviteeName: Name,
  contact: InviteContact,
  roleKey: z.string().optional(),               // absent -> the admin role (002's form and backup card send none)
  teamId: Uuid.optional(),                      // team-scoped roles
  position: TeamPosition.optional(),            // roles with positions
});
export const AdminInviteCreateResponse = z.object({
  invite: StaffInviteRow,                       // AdminInviteRow + roleKey, team, position
  inviteUrl: z.url().nullable(),                // null on a replay
  shareMessage: z.string().nullable(),          // null on a replay
  replayed: z.boolean(),
});
// AdminInviteLookupResponse "valid" gains:
  role: z.object({ key: z.string(), label: z.string(), needsMfa: z.boolean(), isAdmin: z.boolean() }),   // isAdmin: D19 prompt
  team: z.object({ name: z.string(), seasonName: z.string(), positionLabel: z.string().nullable() }).nullable(),
// plus a fifth state: z.object({ state: z.literal("already_on_team") })
// AdminInviteAcceptResponse.state gains "already_on_team".
// AdminAcceptance gains:
  role: z.object({ key: z.string(), label: z.string() }),
  team: z.object({ id: Uuid, name: z.string(), seasonName: z.string(), usable: z.boolean() }).nullable(),
  position: z.object({ key: TeamPosition, label: z.string(), available: z.boolean(),
                       currentHeadName: z.string().nullable() }).nullable(),
export const AdminConfirmRequest = z.object({ position: z.literal("assistant").optional() });   // FR-014 override
```

Create: `201` for a new invite, `200` for a replay (`replayed: true`, no link; the app then calls `…/reshare`). Errors beyond 002's: `422` (role/team/position shape), `410` + `fields.teamId`, `409 role_retired | position_taken | team_staff_limit | staff_limit | admin_limit`.

Share message (`share()` in `routes/admin.ts`), with no org name (as 002):
- admin role: 002's text;
- other roles: `${first} invited you to be ${withArticle(label.toLowerCase())} on ${app}. Open this link on your phone: ${url}` ("…to be a coach on …").

Confirm (`POST /v1/admin/invites/{inviteId}/confirm`): the body is now `AdminConfirmRequest` (an empty body is allowed). It returns 002's `OrgDetail`. New errors are `409 position_taken` (the app offers "Confirm as assistant"), `409 already_on_team` and `409 role_retired`.

## Staff routes (`apps/api/src/routes/staff.ts`, new; mounted after `teamsRoutes`)

| Method and path | Gate | Body | Success | Errors beyond the gate |
|---|---|---|---|---|
| `GET /v1/roles` | profile only | none | `200 RolesResponse` | none |
| `GET /v1/admin/orgs/{orgId}/staff?seasonId=` | `staff.read` | none | `200 StaffPage` | `410` (`seasonId` not a non-archived season of the org) |
| `GET /v1/admin/orgs/{orgId}/people/{adultId}` | `staff.read` | none | `200 StaffMember` | `410` (no active membership in the org) |
| `POST /v1/admin/orgs/{orgId}/seasons/{seasonId}/teams/{teamId}/staff` | `staff.manage` | `StaffAssignRequest` | `201 SeasonDetail`; replay `200` | `410` (team), `410` + `fields.adultId`, `409 season_archived \| team_archived \| role_retired \| already_on_team \| position_taken \| team_staff_limit \| staff_limit`, `422` |
| `POST …/teams/{teamId}/staff/{assignmentId}/position` | `staff.manage` | `StaffPositionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict \| season_archived \| team_archived`, `422` |
| `POST …/teams/{teamId}/staff/{assignmentId}/remove` | `staff.manage` | `VersionRequest` | `200 SeasonDetail` | `410`, `409 edit_conflict \| season_archived \| team_archived` |
| `POST /v1/admin/orgs/{orgId}/memberships/{membershipId}/remove-from-staff` | `staff.manage` | `RemoveFromStaffRequest` | `204` | `410`, `409 not_eligible_target` (admin role), `409 edit_conflict` (assignments changed) |

```ts
export const StaffAssignRequest = z.object({
  id: Uuid,                                     // made when the picker opens; reused on retry
  adultId: Uuid,
  roleKey: z.string(),
  position: TeamPosition.nullable(),            // null for roles without positions
});
export const StaffPositionRequest = z.object({
  expectedVersion: z.number().int().min(1),
  position: TeamPosition,
  expectedHeadAssignmentId: Uuid.nullable(),    // the head the sheet showed (null: none); only read for "head"
});
export const RemoveFromStaffRequest = z.object({
  expectedAssignmentIds: z.array(Uuid),         // the teams the confirmation named (may be empty)
});
export const StaffAssignmentParams = TeamParams.extend({ assignmentId: Uuid });
export const PersonParams = z.object({ orgId: Uuid, adultId: Uuid });
```

Route rules:
- Staff writes on a team are under the **season** path (as 005's team routes). `requireTeamInSeason` → `410`; the assignment must belong to that team (`requireAssignmentOnTeam`, else `410`). The command decides everything else under the org lock.
- `withConflict` (005) gains target `{ kind: "staff"; teamId; assignmentId }`. `conflictFor` reads the newest `updated_at` among the target and the team's current head.
- `GET …/staff` chooses the season with `pickStaffSeason(seasons, today)` from `@sm/domain` (FR-015: today within dates → soonest upcoming → most recently ended). `today` comes from `app.org_today`.
- `people` comes from one query under RLS: memberships, adults, active assignments of the season's non-archived teams, roles. `invites` comes from `app.admin_invite_v` joined to team and role, filtered to non-admin roles.
- The `GET` routes never return contact values. The invitee's phone or email stays on the 002 confirm screen only (FR-024 of 002).

## Coach routes (`apps/api/src/routes/coach.ts`, new)

| Method and path | Gate | Body | Success | Errors |
|---|---|---|---|---|
| `GET /v1/teams` | profile only (the function returns only the caller's rows) | none | `200 MyTeamsResponse` | none |
| `GET /v1/teams/{teamId}` | `app.my_team_people` refuses others (`SM001` → 404) | none | `200 CoachTeamDetail` | `404` (not one of mine now: ended, archived, other team) |
| `POST /v1/teams/{teamId}/step-down` | command | `StepDownRequest` | `200 MyTeamsResponse` | `404`, `409 edit_conflict` (no `current`; the app refetches) |

```ts
export const CoachSeason = z.object({ id: Uuid, name: z.string(), status: SeasonStatus,
                                      startDate: IsoDate, endDate: IsoDate });
export const MyTeamRow = z.object({
  teamId: Uuid, teamName: z.string(),
  role: z.object({ key: z.string(), label: z.string() }),
  position: z.object({ key: TeamPosition, label: z.string() }).nullable(),
  others: z.array(z.object({ name: z.string() })),   // the team's other active staff, by first then last name
});
export const MyTeamsResponse = z.object({
  orgs: z.array(z.object({
    org: z.object({ id: Uuid, name: z.string() }),
    seasons: z.array(z.object({ season: CoachSeason, teams: z.array(MyTeamRow) })),   // start ascending
  })),                                          // org name order; an org with no teams has seasons: []
});
export const CoachTeamDetail = z.object({
  org: z.object({ id: Uuid, name: z.string() }),
  leagueName: z.string(),
  team: z.object({ id: Uuid, name: z.string() }),
  division: z.object({ name: z.string(), basis: DivisionBasis, rangeFrom: z.number().int(),
                       rangeTo: z.number().int(), weightLimitLb: z.number().int().nullable() }),
  season: CoachSeason.extend({ ageAsOf: IsoDate }),
  staff: z.array(z.object({                     // head first, then by name; FR-009 names and positions only
    name: z.string(),
    role: z.object({ key: z.string(), label: z.string() }),
    position: z.object({ key: TeamPosition, label: z.string() }).nullable(),
    isMe: z.boolean(),
  })),
  admins: z.array(z.object({ name: z.string() })),   // org contacts: names only (spec Visual design)
  me: z.object({ assignmentId: Uuid, version: z.number().int().min(1) }),
});
export const StepDownRequest = z.object({ assignmentId: Uuid, expectedVersion: z.number().int().min(1) });
export const CoachTeamParams = z.object({ teamId: Uuid });
```

`GET /v1/teams/{teamId}` assembles its answer from `app.my_coached_teams()` (the row for that team) and `app.my_team_people(teamId)`. Season `status` comes from `app.org_today` and the season's own dates, as 004 does. No other table is read as the caller.

## `GET /v1/me` (edits to `account.ts`)

```ts
admin: z.object({ orgCount: z.number().int().min(0) }),   // meaning: orgs in my Admin area (research R4)
teams: z.object({
  count: z.number().int().min(0),          // new: (select count(*) from authz.my_team_ids_with('own_teams.read'))
  memberOrgCount: z.number().int().min(0), // new: orgs where I hold an active membership in a team-scoped role
}),                                        //   (Account shows "Team notifications on this phone" while > 0)
```

`MfaStatus.adminOrgCount` (GET `/v1/mfa`) means "orgs where I hold a role that needs the second step". A pure coach gets 0, so `/v1/mfa/enroll` answers `403 not_admin` as 002 does for non-admins.

## Org activity (edits to `admin.ts`, `queries/admin.ts`, `packages/domain/src/orgActivity.ts`)

`ORG_AUDIT_ACTIONS` gains, in this order: `admin_invite.closed_already_on_team`, `staff.assigned`, `staff.position_changed`, `staff.unassigned`, `staff.stepped_down`, `staff.removed`. Length **38**. `role.*` actions are never org activity.

```ts
// OrgActivityItem gains (required, nullable):
staff: z.object({
  role: z.object({ key: z.string(), label: z.string() }),
  position: z.object({ key: TeamPosition, label: z.string() }).nullable(),
  swappedWith: z.object({ name: z.string(), position: z.object({ key: TeamPosition, label: z.string() }) }).nullable(),
  teams: z.array(z.object({ name: z.string() })),        // staff.removed only; else []
  noTeam: z.boolean(),                                    // admin_invite.confirmed with teamArchived
  isAdminRole: z.boolean(),
  hasPositions: z.boolean(),                              // role.head_label is not null; never the role name (FR-003)
  scope: z.enum(["org", "team"]),                         // role.scope: an org-scoped role names no team in any sentence
}).nullable(),
```

`toActivityItem` adds `staffParts(r)`:
- `staff` is null for actions without a `role` in the payload. 002's invite entries have none, so they read as the admin role.
- `team.name` comes from `after.team.name`.
- `season.name` comes from `after.seasonName`.
- `subject` is 002's rule (the staff person).

Wording (`orgActivitySentence`). The actor is the full name, or "You" for the caller (002/004/005). The season is in parentheses. `P` is the position phrase: `positionLabel.toLowerCase()`, or `roleLabel.toLowerCase()` when the role has no positions. `R` is the role noun `roleLabel.toLowerCase()` ("coach"; "admin" when `staff` is null or `isAdminRole`).

| Action | Sentence |
|---|---|
| `admin_invite.created`, team role | "Dana Whitfield invited Ashley Moore to be head coach of 3rd–4th White (Fall 2027)" |
| `admin_invite.created` / `.accepted` / `.confirmed` / `.rejected`, org-scoped non-admin role (`staff.scope = "org"`) | no team: "Dana Whitfield invited Pat Lee to be registrar"; "Pat Lee joined as registrar" |
| `admin_invite.created`, admin role | 002's: "Dana Whitfield invited Mia Moore to be an admin" |
| `admin_invite.accepted`, team role | "Ashley Moore accepted the invite to be head coach of 3rd–4th White (Fall 2027) and is waiting for confirmation" |
| `admin_invite.confirmed`, team role | "Ashley Moore joined as head coach of 3rd–4th White (Fall 2027)" (subject first, spec FR-021; plan SI-9); no team: "Ashley Moore joined as a coach" |
| `admin_invite.rejected`, team role | "Dana Whitfield declined to add Ashley Moore as head coach of 3rd–4th White (Fall 2027)" |
| `admin_invite.revoked` / `.declined` / `.link_reissued`, any role | 002's sentences with `R` for "admin": "…cancelled the coach invite for Ashley Moore", "…declined a coach invite", "…shared a coach invite link again" |
| `admin_invite.closed_already_on_team` | "Ashley Moore opened a coach invite for 3rd–4th White and was already on the team" |
| `staff.assigned` | "Dana Whitfield added Ray Dawson as head coach of 5th Navy (Fall 2027)"; assistant: "…added Kendra Price as assistant of 3rd–4th Navy (Fall 2027)" (SI-8) |
| `staff.position_changed`, swap | "Dana Whitfield made Kendra Price head coach of 3rd–4th Navy (Fall 2027); Luis Ortega is now an assistant" |
| `staff.position_changed`, no swap | "Dana Whitfield made Luis Ortega assistant of 3rd–4th Navy (Fall 2027)" |
| `staff.unassigned` | "Dana Whitfield removed Kendra Price from 3rd–4th Navy (Fall 2027)" |
| `staff.stepped_down` | "Luis Ortega stepped down from 3rd–4th Navy (Fall 2027)" |
| `staff.removed`, with teams | "Dana Whitfield removed Ray Dawson from staff (was coach of 3rd–4th Gold and 5th Navy)" (the role's own label, lower-cased: "was team manager of …"); an org-scoped role (`staff.scope`) names no team: "…removed Pat Lee from staff (was registrar)" |
| `staff.removed`, no teams | "Dana Whitfield removed Ray Dawson from staff" |

Fallbacks: team "a team"; person "someone" (actor "Someone"); the parenthesis is dropped when the season name is missing. "an assistant" in the swap tail uses `withArticle(positionLabel.toLowerCase())`.

## Notices, push and consent (edits to `notices.ts`, `push.ts`, `noticeText.ts`, `routes/notices.ts`, `push/build-message.ts`)

### Admin-side notices (002 kinds)

`NoticeParams` gains `roleLabel`, `teamName`, `seasonName` and `positionLabel` (optional strings), `position` (`'head' | 'assistant' | null`, optional: the place's key, so the app never reads head or assistant from a label) and `isAdminRole` (optional boolean). Admin-side sentences use the role words when `isAdminRole` is `false` (and `roleLabel` is present). With `isAdminRole` absent or `true`, 002's sentence is unchanged. Staff sentences use `position` for the phrase rule ("of" for `head`, "an … on" otherwise):

| Kind (audience admin) | With a team role |
|---|---|
| `admin_invite_sent` | "Dana Whitfield invited Ashley Moore to be head coach of 3rd–4th White (Fall 2027)." |
| `admin_invite_revoked` | "Dana Whitfield cancelled the coach invite for Ashley Moore." |
| `admin_invite_declined` | "Ashley Moore declined the coach invite for Boerne Youth Chargers." |
| `admin_acceptance_awaiting_confirmation` | "Ashley Moore accepted the coach invite for Boerne Youth Chargers. Confirm that it's the person who was invited." |
| `admin_acceptance_confirmed` | "Ashley Moore is now head coach of 3rd–4th White (Fall 2027)." |
| `admin_acceptance_rejected` | "Ashley Moore's coach invite for Boerne Youth Chargers wasn't confirmed." |

### Staff notices (new; the user's answer to plan Q2, 2026-12-02)

`NOTICE_KINDS` gains `staff_confirmed`, `staff_assigned`, `staff_position_changed`, `staff_unassigned`, `staff_removed`, `staff_invite_rejected` (audience always `subject`; data-model §3.8 says who gets which). In-app sentences (`noticeSentence`; `P` = `positionLabel.toLowerCase()`, or the role label lowercased when the role has no positions; the season in parentheses):

| Kind | Sentence |
|---|---|
| `staff_confirmed`, with a team | "Dana Whitfield confirmed you as head coach of 3rd–4th White (Fall 2027)." |
| `staff_confirmed`, no team | "Dana Whitfield confirmed you as a coach of Boerne Youth Chargers. You're not on a team yet." |
| `staff_assigned` | "Dana Whitfield added you as head coach of 5th Navy (Fall 2027)." · assistant: "Dana Whitfield added you as an assistant on 3rd–4th Navy (Fall 2027)." |
| `staff_position_changed` | "You're now head coach of 3rd–4th Navy (Fall 2027)." · "You're now an assistant on 3rd–4th Navy (Fall 2027)." (the swapped-out head gets the second) |
| `staff_unassigned` | "Dana Whitfield removed you from 3rd–4th Navy (Fall 2027). You're still on staff at Boerne Youth Chargers." |
| `staff_removed` | "Dana Whitfield removed you from the staff of Boerne Youth Chargers." |
| `staff_invite_rejected` | "Your coach invite for Boerne Youth Chargers wasn't confirmed." |

Phrase rule: head positions read "<P> of <team>", assistant positions read "<withArticle(P)> on <team>" (the user's example), and roles without positions read "<withArticle(role)> on <team>". `noticeNote` for `staff_removed`: "If you think this is a mistake, ask an admin of the organization." Fallbacks as 002 ("Someone", "a team", the parenthesis dropped without a season).

`NoticeTarget` gains two members, computed by `GET /v1/notices` at read time:
- `{ type: "my_team", teamId }` for `staff_confirmed`, `staff_assigned` and `staff_position_changed`, when `notice.team_id` is in `authz.my_team_ids_with('own_teams.read')` now;
- `{ type: "my_teams" }` for those kinds otherwise, and for `staff_unassigned`, while `me.teams.count > 0`;
- no target (`null`) for `staff_removed`, `staff_invite_rejected`, and when the reader has no team.

The app opens `(tabs)/teams/[teamId]` or `(tabs)/teams` for them (001's notice detail "Open" action).

### Push (edits to `packages/contracts/src/push.ts`, `apps/api/src/push/*`)

Push bodies stay constant strings with **no** names, org, team or position (001 FR-024, ADR 0008), but are now chosen by notice kind:

```ts
export const PUSH_BODY = "You have a new update.";                       // every non-staff kind, unchanged
export const STAFF_PUSH_BODIES = {
  staff_confirmed: "You've joined a club's staff. Open the app to see it.",
  staff_assigned: "You've been added to a team. Open the app to see it.",
  staff_position_changed: "Your place on a team changed. Open the app to see it.",
  staff_unassigned: "You've been taken off a team. Open the app to see it.",
  staff_removed: "Your staff role changed. Open the app to see it.",
  staff_invite_rejected: "An invite you accepted wasn't confirmed. Open the app to see it.",
} as const;
export const PUSH_BODIES = [PUSH_BODY, ...Object.values(STAFF_PUSH_BODIES)] as const;
export function pushBodyFor(kind: NoticeKind): (typeof PUSH_BODIES)[number];   // a staff kind -> its body, else PUSH_BODY
// PushMessage.body: z.literal(PUSH_BODY) -> z.enum(PUSH_BODIES)
```

`buildPushMessage({ to, noticeId, title, kind })` takes the kind from `app.dispatch_claim`'s new `notice_kind` column and reads nothing else. `data` stays `{ v: 1, noticeId }`. A staff push is claimed only with this installation's latest `staff_notices` consent granted (data-model §3.8).

### Consent capture (`POST /v1/consent`, 002's `record_consent_for` route)

- `RecordConsentRequest` (`packages/contracts/src/api/push-registrations.ts`) gains a `staff_notices` member: `granted: boolean`, `consentWordingVersion: z.enum([STAFF_PUSH_CONSENT_WORDING_VERSION, STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION])` with `STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v1"` and `STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v1"` (anything else → 422).
- A yes goes with the phone's push registration exactly as 002's `admin_notices` yes does (`apps/mobile/src/push/registration.ts`: new `recordStaffNoticesConsent(granted)` / `getStaffNoticesConsent()`, a SecureStore mirror keyed by adult, `ADULT_KEYS.staffPushPromptAnswered`).
- **Where it is asked** (plan D19; the user's fix for risk R12):
  1. **First**, on the invite acceptance screen (`app/admin-invite/accept.tsx`), right after a coach invitee taps **Accept** and the answer is `awaiting_confirmation` for a role that isn't an admin role, when push is available and this adult hasn't answered on this phone. Wording `push.staff_notices.invite.v1`: heading "Want a heads-up when an admin confirms you?", body "We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you. Alerts never include names or team names. You can turn them off in Account." Buttons "Turn on alerts" / "Not now". Either answer then shows 002's waiting state.
  2. **Fallback**, the first time the Teams tab opens for an adult not yet asked on this phone (an admin picked as a coach, SI-19; someone who accepted on another phone). Wording `push.staff_notices.v1` (`StaffNotificationsPrompt variant="teams"`): heading "Get alerts about your teams?", body "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you. Alerts never include names or team names. You can turn them off in Account." Buttons "Turn on alerts" / "Not now".
- Both set the same SecureStore mark (`ADULT_KEYS.staffPushPromptAnswered` for the adult), so the person is asked once per phone.

## Mobile client

New `apps/mobile/src/features/staff/staffApi.ts`:

```ts
staffApi.roles()                                                  // GET /v1/roles -> RolesResponse
staffApi.page(orgId, seasonId?)                                   // GET …/staff -> StaffPage
staffApi.person(orgId, adultId)                                   // GET …/people/{adultId} -> StaffMember
staffApi.assign(orgId, seasonId, teamId, body: StaffAssignRequest)            // -> SeasonDetail
staffApi.position(orgId, seasonId, teamId, assignmentId, body)                // -> SeasonDetail
staffApi.unassign(orgId, seasonId, teamId, assignmentId, expectedVersion)     // -> SeasonDetail
staffApi.removeFromStaff(orgId, membershipId, expectedAssignmentIds)          // -> void
adminApi.createInvite(orgId, body: AdminInviteCreateRequest)                  // changed body/response
adminApi.confirm(inviteId, body?: AdminConfirmRequest)                        // changed body
```

New `apps/mobile/src/features/coach/coachApi.ts`: `coachApi.teams()`, `coachApi.team(teamId)`, `coachApi.stepDown(teamId, body)`.

Query keys (`apps/mobile/src/api/keys.ts`):
- `roles: ["roles"]`;
- `staff: (orgId, seasonId?) => ["admin", "orgs", orgId, "staff", seasonId ?? "default"]`;
- `person: (orgId, adultId) => ["admin", "orgs", orgId, "people", adultId]`;
- `myTeams: ["teams"]`;
- `myTeam: (teamId) => ["teams", teamId]`.

Staff and people sit under the org key, so 002's `removeQueries({ queryKey: org(orgId) })` drops them too.

Cache rules:
- Every team-staff write answers `SeasonDetail` → `useSeasonCache(orgId).changed(response)`, then `invalidateQueries(["admin","orgs",orgId,"staff"])` and the person key prefix.
- `removeFromStaff` invalidates the org prefix.
- Invite create, revoke and confirm invalidate `staff` and the season of the invite's team.
- Step down sets `myTeams` from the response and removes `myTeam(teamId)`. It does **not** refetch `me` (the Teams tab stays until the next `me` load; spec Navigation "Teams tab disappears on its next load").

## Not changed

- `GET /v1/admin/orgs/{orgId}/activity` paging, the archived seasons list, copy sources, MFA endpoints (apart from `adminOrgCount`'s meaning).
- 002's notice kinds and 001's push data shape (`{ v: 1, noticeId }`).
