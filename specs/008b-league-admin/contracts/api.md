# Contracts: 008b, league admin

Every schema below is in `packages/contracts/src`. The Contracts+API lane produces it; the mobile lane consumes it verbatim. Error codes are the existing ones: 404 `not_found` (existence hidden), 403 `mfa_required`, 422 `validation_failed`, 410 `invite_invalid` (SM007), 403 `not_admin` (MFA endpoints).

## New and changed endpoints

| Method and path | Auth | Answers |
|---|---|---|
| `GET /v1/admin/leagues` (new) | signed in, profile | `LeaguesResponse`: `{leagues: []}` when I hold no league-area permission; 403 `mfa_required` when I hold one but the check isn't fresh; else my leagues by name |
| `GET /v1/admin/leagues/{leagueId}` (new) | `league.read` | `LeagueDetail`; 404 when not held (any other league, a standalone org's id, an unknown id); 403 `mfa_required` when held but not fresh |
| `GET /v1/admin/leagues/{leagueId}/activity?cursor&limit` (new) | `league_activity.read` | `LeagueActivityResponse`; same 404/403 order |
| `POST /v1/admin-invites/lookup` (changed) | signed in | `AdminInviteLookupResponse`, two new states |
| `POST /v1/admin-invites/accept` (changed) | signed in | `AdminInviteAcceptResponse`, one new state |
| `POST /v1/admin-invites/decline` (changed) | signed in | 204, unchanged |
| `GET /v1/admin/orgs` | unchanged | a league-only admin gets `{orgs: []}` |
| `GET /v1/roles` (changed) | unchanged | omits league-scoped roles (`RoleScope` stays `org \| team`) |

The three invitee routes call `app.invite_target(hash)` first: `'league'` → the league function; otherwise the org function (which answers `invalid` for an unknown hash). Same rate limit (`INVITE_LOOKUP_RULES`).

## New file `packages/contracts/src/api/leagues.ts` (exported from `api/index.ts`)

```ts
export const LeagueIdParams = z.object({ leagueId: Uuid });

export const LeagueSummary = z.object({
  id: Uuid,
  name: z.string(),
  /** Current member orgs; the league's own fact (spec "Counts"). */
  memberOrgCount: z.number().int().min(0),
  /** Labels of the league roles I hold here, in role sort order. Never keys. */
  roleLabels: z.array(z.string()).min(1),
});
export const LeaguesResponse = z.object({ leagues: z.array(LeagueSummary) });

export const LeagueMember = z.object({ id: Uuid, name: z.string() });

export const LeagueAdminRow = z.object({
  membershipId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  isMe: z.boolean(),
  since: IsoDateTime,
  roleLabel: z.string(),
});

export const LeagueInviteRow = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
});

/** Every audit action a league's activity shows (data-model §4). */
export const LEAGUE_AUDIT_ACTIONS = [
  "league.created",
  "league.renamed",
  "org.created",
  "org.league_changed",
  "league_invite.created",
  "league_invite.accepted",
  "league_invite.declined",
  "league_invite.revoked",
  "admin.mfa_enrolled",
  "admin.mfa_reset",
  "admin.mfa_locked_out",
] as const;
export const LeagueAuditAction = z.enum(LEAGUE_AUDIT_ACTIONS);

export const LeagueActivityItem = z.object({
  id: z.string(),
  at: IsoDateTime,
  actor: OrgActivityActor,            // operator | adult {name, isMe} | system | elsewhere
  action: LeagueAuditAction,
  subject: z.object({ name: z.string() }).nullable(),
  /** org.created / org.league_changed only: the org's name from the entry. */
  org: z.object({ name: z.string() }).nullable(),
  /** league.renamed: field "name"; org.league_changed and org.created: field "league" (league names or null). */
  changes: z.array(z.object({
    field: z.enum(["name", "league"]),
    before: z.string().nullable(),
    after: z.string().nullable(),
  })),
  method: MfaMethod.nullable(),
  /** league_invite.* only: the role snapshot's label. */
  role: z.object({ label: z.string() }).nullable(),
});

export const LeagueDetail = z.object({
  id: Uuid,
  name: z.string(),
  memberOrgCount: z.number().int().min(0),
  /** Every current member org, by name then id. */
  members: z.array(LeagueMember),
  /** [] without league_admins.read. */
  admins: z.array(LeagueAdminRow),
  /** [] without league_admins.read; effective-pending only, oldest first. */
  openInvites: z.array(LeagueInviteRow),
  /** The five newest; [] without league_activity.read. */
  activity: z.array(LeagueActivityItem),
  /** Usable now, league area only, in PERMISSION_KEYS order. Cards show by these. */
  permissions: z.array(PermissionKey),
});

export const LeagueActivityQuery = CursorQuery;
export const LeagueActivityResponse = z.object({
  items: z.array(LeagueActivityItem),
  nextCursor: z.string().nullable(),
});
```

## Changed schemas

| Schema (file) | Change |
|---|---|
| `PERMISSION_KEYS` / `PermissionKey` (`api/staff.ts`) | append `league.read`, `league_admins.read`, `league_activity.read` (pinned to `app.permission_key` order) |
| `MeResponse.admin` (`api/account.ts`) | + `leagueCount: z.number().int().min(0)` (leagues where I hold a league-area permission; no MFA) |
| `MfaStatus` (`api/mfa.ts`) | + `adminLeagueCount: z.number().int().min(0)` |
| `AdminInviteLookupResponse` (`api/admin.ts`) | + `z.object({ state: z.literal("valid_league"), inviteId: Uuid, inviter: AdminInviter, leagueName: z.string(), role: z.object({ label: z.string(), description: z.string(), needsMfa: z.boolean() }) })` and + `z.object({ state: z.literal("already_league_admin"), role: z.object({ label: z.string() }).optional() })` |
| `AdminInviteAcceptResponse` (`api/admin.ts`) | `state` enum + `"already_league_admin"`; a league accept that succeeds answers `"admin"` |
| `ORG_AUDIT_ACTIONS`, `OrgActivityItem`, `OrgDetail`, `OrgSummary`, `RoleScope`, `NOTICE_KINDS`, `NoticeParams` | unchanged |

## The path of each new key to the screen (feature skill stage 2 step 5)

- `me.admin.leagueCount`: `authz.my_league_area_ids()` → `apps/api/src/db/queries/me.ts` (`admin_league_count` column, 0 without a profile) → `MeResponse.admin` → `apps/mobile/src/app/(tabs)/_layout.tsx` (`showAdmin = orgCount + leagueCount > 0`). Fakes: `apps/mobile/test/fake-api/admin.ts` (the `me` route builds `admin`), `apps/mobile/test/fixtures.ts` (two `MeResponse`s), `apps/mobile/test/admin-fixtures.ts` (`adminMe`), `apps/mobile/test/office-support.ts`, and any API test that `toEqual`s a whole `me`.
- `MfaStatus.adminLeagueCount`: `app.my_mfa_status().admin_league_count` → `apps/api/src/db/queries/mfa.ts` `getMfaStatus` → `MfaStatus` → `apps/api/src/mfa/service.ts` `requireAdmin` (`not_admin` only when both counts are 0). The app doesn't read it; `apps/mobile/test/fake-api/mfa.ts` must send it (the client parses `MfaStatus`).
- League lookup: `app.lookup_league_invite` (`inviter_kind`, `inviter_first_name` → `valid_league.inviter`) → `apps/api/src/db/queries/leagues.ts` `lookupLeagueInvite` → `AdminInviteLookupResponse` (`valid_league` / `already_league_admin` / `invalid`) → `apps/mobile/src/app/admin-invite/accept.tsx`. Accept: `app.accept_league_invite` (`'admin'` / `'already_admin'`) → `acceptLeagueInvite` maps `'already_admin'` → `"already_league_admin"` → `AdminInviteAcceptResponse` → `accept.tsx`. Fake: `apps/mobile/test/fake-api/admin.ts` lookup/accept routes.
- League activity: `audit.entry` (`league_ids`, before/after, role snapshot) → `app.league_activity(...)` (projected row, data-model §3.4; no policy on `audit.entry` for leagues) → `leagues.ts` `toLeagueActivityItem` → `LeagueActivityItem` → `@sm/domain` `leagueActivitySentence(item, { leagueName })` → `LeagueActivityList` in `apps/mobile/src/features/admin/ActivityCard.tsx` → league page card and `league/[leagueId]/activity.tsx`.
- League summary and detail: `leagues.ts` → `LeaguesResponse` / `LeagueDetail` → `apps/mobile/src/features/admin/useLeagueQueries.ts` → root rows, `LeaguePage`, members page. Fake: new `apps/mobile/test/fake-api/leagues.ts`.
- No notice, push body or consent wording changes.

## Wording (app)

| Where | Text |
|---|---|
| Admin root title | `Admin` (testID `admin-orgs-title`, as today) |
| Root section headings | `League` (one league) / `Leagues` (two or more) (`admin-leagues-heading`); `Organizations` (`admin-orgs-heading`). The old line "Choose an organization." is removed |
| Root league row | title league name; second line `<roleLabels joined by ", "> · <count>` where count is `No member organizations`, `1 member organization` or `<n> member organizations` (`admin-league-row`) |
| Root org row | unchanged (title org name, second line its league name or none) |
| League page heading / line under it | league name (`league-name-heading`) / `League · <count>` (`league-subtitle`) |
| Member organizations card | heading `Member organizations`; up to 5 names (plain text, not buttons); row `See all member organizations` (`league-members-see-all`); empty: `No member organizations yet.` and no See all row; always last: `Organizations join or leave through the Sports app team.` |
| League admins card (with `league_admins.read`) | heading `League admins`; each admin `<first> <last>` with `You` beside me; each open invite `<name>` with `Invite pending`; rows open nothing |
| League activity card (with `league_activity.read`) | heading `League activity`; five lines; `See all activity` |
| Members page (M1) | title `Member organizations` (focus); `In <league>`; names; `You see each member's name. Seasons, teams, staff and families stay with each organization.`; `To add or remove a member, contact the Sports app team.` |
| League activity page | heading `<league> activity` (focus), nav title `Activity`; empty `Nothing has changed yet.`; `Show older activity` |
| Lost access to a league | `You no longer have access to <league>.` (fallback `this league`), then Kids, as 002 |
| Invitation (`valid_league`) | heading `The Sports app team invited you to be <a role label> of <league>.`; role line `<role label>` (`admin-accept-role-line`); second-step line `This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything.` (`admin-accept-mfa-line`); Accept / Decline |
| Already a league admin | title `You’re already an admin of this league`; body `Nothing changed. You can find it under Admin.` |
| Activity sentences | data-model §4 |

## Operator CLI (`apps/api/src/operator/commands.ts`, usage list in `cli.ts`)

| Command | SQL | Output (exact) |
|---|---|---|
| `league:invite-admin --league <id> --name "<name>" (--email <address> \| --phone <+number>)` | `ops.list_leagues()` (pre-check), `ops.create_league_admin_invite(league, name, kind, contact, hash)` | `invite <id>` / `expires <ISO time>` / `link <a#t= link>` / `Send the link yourself. It is shown only now.` |
| `league:show --league <id>` | `ops.list_leagues()`, `ops.league_overview(league)` | `league <id>  <name>`; then `admin  <membership id>  <name>  since <ISO>  second step: <passkey\|totp\|none>` per admin or `No league admins.`; `invite  <invite id>  <name>  expires <ISO>` per open invite or `No open invites.`; `member  <org id>  <org name>` per member or `No member organizations.` |
| `league:revoke-invite --invite <id>` | `ops.revoke_league_invite(invite)` | `invite <id> revoked` |

Refusals (exit 1, nothing written):
- unknown league id (not in `ops.list_leagues()`) → `Not found.`
- `SM017` → `<league name> already has 10 league admins and open invites.`
- `SM009` → `Refused: the input is not valid.`; detail `no_default_role` → `Refused: no league role can be invited.`
- `league:revoke-invite`: `SM001` → `Not found.`; `SM007` → `That invite is not valid.` (existing text)
- contact: exactly one of `--email`/`--phone`, else `Give exactly one contact: --email or --phone.` (as `admin:invite`).

`mfa:reset` is unchanged and works for a league-only admin.
