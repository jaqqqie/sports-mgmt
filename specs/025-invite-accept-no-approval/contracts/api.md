# Contracts: Accepting an invite takes effect at once (025)

This file is the shared interface between the lanes (plan "Lanes"). Names here are exact: lanes build against them in parallel. Where a section says "verbatim", copy it as written.

Contents:

1. Database functions
2. Error codes
3. HTTP routes
4. Contract schemas (`packages/contracts`)
5. Where each changed field travels (rule 5)
6. Tables each changed route reads under RLS (rule 5d)
7. Notices: kinds, audiences, params, targets
8. Wording: notices, activity, push bodies, consent
9. Mobile: screens, navigation, wording
10. Operator CLI
11. Test impact map

---

## 1. Database functions (verbatim signatures)

All invitee functions: `security definer`, `set search_path = ''`, `revoke all ... from public, anon, service_role, api_service, sm_operator`, `grant execute ... to authenticated`. `app.require_actor()` comes first (SM008 without a profile).

```sql
-- Guardian invites
app.lookup_invite(p_token_hash bytea)
  returns table (state text, invite_id uuid, inviter_first_name text, child_first_name text,
                 relationship app.relationship, masked_email text)
app.accept_invite(p_token_hash bytea) returns table (state text, child_id uuid)
app.decline_invite(p_token_hash bytea) returns void
app.create_invite(p_child uuid, p_name text, p_relationship app.relationship,
                  p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea) returns uuid   -- unchanged signature

-- Org invites (admin, office and team roles; operator first admin)
app.lookup_admin_invite(p_token_hash bytea)
  returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text,
                 org_name text, league_name text, role_key text, role_label text, role_needs_mfa boolean,
                 role_is_admin boolean, team_name text, season_name text, position_label text, masked_email text)
app.accept_admin_invite(p_token_hash bytea)
  returns table (state text, team_id uuid, "position" app.team_position, position_label text,
                 head_taken boolean, no_team boolean)
app.decline_admin_invite(p_token_hash bytea) returns void
app.create_admin_invite(p_org uuid, p_id uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text,
                        p_token_hash bytea, p_role text default null, p_team uuid default null,
                        p_position app.team_position default null)
  returns table (invite_id uuid, replayed boolean)                                                     -- unchanged signature

-- League invites
app.lookup_league_invite(p_token_hash bytea)
  returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text,
                 league_name text, role_label text, role_description text, role_needs_mfa boolean, masked_email text)
app.accept_league_invite(p_token_hash bytea) returns text                                               -- unchanged
app.decline_league_invite(p_token_hash bytea) returns void                                              -- unchanged

-- Operator (granted to sm_operator only, unchanged signatures)
ops.create_admin_invite(p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea) returns uuid
ops.create_league_admin_invite(p_league uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea) returns uuid

-- Internal (no grant to any client role)
app.invite_address_state(p_kind app.contact_kind, p_value text, p_adult uuid) returns text   -- 'match' | 'wrong_address' | 'no_email'
app.mask_email(p_email text) returns text
app.close_waiting_acceptances() returns int
```

### Lookup states, in the order they are tested

Only the first matching state is returned. Columns not named are null.

| # | Guardian `lookup_invite` | Org `lookup_admin_invite` | League `lookup_league_invite` |
|---|---|---|---|
| 1 | `invalid`: unknown token, not effectively pending | `invalid`: unknown, not pending, or role retired | `invalid`: unknown, not pending, or role retired |
| 2 | `own_invite`: caller is the inviter | `own_invite` | (no own invites: operator only) |
| 3 | `no_email`: contact is not an email | `no_email` | `no_email` |
| 4 | `wrong_address` + `masked_email` | `wrong_address` + `masked_email` | `wrong_address` + `masked_email` |
| 5 | `already_guardian` | `already_on_team` / `already_admin` (+ `role_key`, `role_label`, `role_needs_mfa`, `role_is_admin`, as today) | `already_admin` (+ `role_label`) |
| 6 | `valid` + `invite_id`, `inviter_first_name`, `child_first_name`, `relationship` | `valid` + the 007 columns, minus `needs_confirmation` | `valid` + as today |

States 1 to 4 return **no** name of a child, inviter, org, league, role or team (FR-004, SC-002).

### Accept results

| Function | `state` | Other columns |
|---|---|---|
| `accept_invite` | `guardian` | `child_id` = the child |
| | `already_guardian` | `child_id` null (invite closed, as today) |
| `accept_admin_invite` | `admin`: an admin role (operator or adult inviter) | all null / false |
| | `staff`: any other role | `team_id`, `position`, `position_label`: the place given, null when no team; `head_taken`: true when head became assistant; `no_team`: true when a team role's team or season was archived or deleted |
| | `already_admin`, `already_on_team` | null / false (invite closed, as today) |
| `accept_league_invite` | `admin`, `already_admin` | as today |

### Raise order in every accept and decline

1. Unknown token or not effectively pending: SM007.
2. Own invite: SM010 (guardian and org).
3. No email: SM059.
4. Wrong address: SM058.
5. Role retired: SM007 (org and league).
6. Then the function's own closures and grants.

Nothing is written before step 6. A raise rolls the whole call back.

## 2. Error codes

Register in `packages/contracts/src/errors.ts`: `SM_CODES`, `SM_MAPPING`, `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE`. Add the messages in `apps/api/src/db/errors.ts` `ERROR_MESSAGES`. The next free numbers are SM058 and SM059 (SM057 is the last used, `20261213000078_78_fees_commands.sql`). Three tests pin "SM058 is not ours" and must move to SM060: `apps/api/test/unit/chat-errors.test.ts:34`, `packages/contracts/test/errors.test.ts:122`, `packages/contracts/test/chat.test.ts:372`.

| SQLSTATE | `name` | Public `code` | HTTP | `ERROR_MESSAGES` (developer text) |
|---|---|---|---|---|
| SM058 | `invite_wrong_address` | `invite_wrong_address` | 403 | "This invite is for a different email address." |
| SM059 | `invite_no_email` | `invite_no_email` | 410 | "This invite was made for a phone number. Ask for a new invite." |

SM009 with `detail = 'contact'` maps to `422 validation_failed` with `fields: { contact: "email_only" }`. Add the branch in `mapDbError` next to the other SM009 details. The API's zod check normally answers first (§4).

## 3. HTTP routes

### Changed

| Route | Request | Response (200 unless noted) | Change |
|---|---|---|---|
| `POST /v1/invites/lookup` | `LookupRequest` | `LookupResponse` | new states `no_email`, `wrong_address` |
| `POST /v1/invites/accept` | `AcceptRequest` | `AcceptResponse` | new shape (§4); errors SM058 403, SM059 410, plus today's |
| `POST /v1/invites/decline` | `DeclineRequest` | 204 | errors SM058, SM059 |
| `POST /v1/children/:childId/invites` | `CreateInviteRequest` | 201 `CreateInviteResponse` | contact must be email (422 otherwise); share message reworded (§9.6) |
| `POST /v1/admin-invites/lookup` | `AdminInviteLookupRequest` | `AdminInviteLookupResponse` | new states; `needsConfirmation` gone |
| `POST /v1/admin-invites/accept` | `AdminInviteAcceptRequest` | `AdminInviteAcceptResponse` | new shape (§4) |
| `POST /v1/admin-invites/decline` | `AdminInviteDeclineRequest` | 204 | errors SM058, SM059 |
| `POST /v1/admin/orgs/:orgId/invites` | `AdminInviteCreateRequest` | 201/200 `AdminInviteCreateResponse` | contact must be email; share message reworded |
| `GET /v1/family/needs-you` | none | `NeedsYouResponse` | items are sign-ups only |
| `GET /v1/notices`, `GET /v1/notices/:id` | as today | `NoticesResponse` / `NoticeItem` | targets `confirm_acceptance`, `confirm_admin_acceptance` never sent |
| `GET /v1/children/:childId`, `GET /v1/admin/orgs/:orgId`, staff and season reads | as today | as today | open invites are only ever `pending` |

`POST /v1/admin-invites/accept`, in one `asCaller` transaction:

1. Call `app.accept_admin_invite`, or `app.accept_league_invite` for a league token (`app.invite_target`, as today).
2. For `state = 'staff'` with a non-null `team_id`, run `select ${teamId}::uuid in (select authz.my_team_ids_with('own_teams.read'::app.permission_key)) as openable`. When it is false, send `teamId: null` (the place exists but this person's role can't open the team page now).
3. Map to `AdminInviteAcceptResponse`.

### Removed (they answer 404 `not_found` through the app's `notFound` handler)

- `GET /v1/invites/:inviteId/acceptance`
- `POST /v1/invites/:inviteId/confirm`
- `POST /v1/invites/:inviteId/reject`
- `GET /v1/admin/invites/:inviteId/acceptance`
- `POST /v1/admin/invites/:inviteId/confirm`
- `POST /v1/admin/invites/:inviteId/reject`

API code removed with them: `getAcceptance`, `inviteChildId`, `confirmAcceptance`, `rejectAcceptance` (`apps/api/src/db/queries/invites.ts`); `getAdminAcceptance`, `confirmAdminAcceptance`, `rejectAdminAcceptance`, and `membershipOrgId` if nothing else uses it (`apps/api/src/db/queries/admin.ts`, check with `rg`); the `confirmable` and `admin_confirmable` columns and branches (`notices.ts`); the confirmations half of `needsYou` (`family.ts`).

## 4. Contract schemas (verbatim, `packages/contracts/src/api/*`)

```ts
// invites.ts
export const InviteContact = z.object({ kind: z.literal("email"), value: z.email() });
export type InviteContact = z.infer<typeof InviteContact>;

export const LookupResponse = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("valid"),
    inviteId: Uuid,
    inviterFirstName: z.string(),
    childFirstName: z.string(),
    relationship: Relationship,
  }),
  z.object({ state: z.literal("invalid") }),
  z.object({ state: z.literal("already_guardian") }),
  z.object({ state: z.literal("own_invite") }),
  /** 025: made for a phone number; can't be accepted (FR-006). */
  z.object({ state: z.literal("no_email") }),
  /** 025: signed in with another address; `maskedEmail` is the database's mask ("g•••@example.com"). */
  z.object({ state: z.literal("wrong_address"), maskedEmail: z.string().min(1) }),
]);

export const AcceptResponse = z.discriminatedUnion("state", [
  z.object({ state: z.literal("guardian"), childId: Uuid }),
  z.object({ state: z.literal("already_guardian") }),
]);
export type AcceptResponse = z.infer<typeof AcceptResponse>;
// Removed: AcceptanceResponse, ConfirmResponse (and the ChildDetail import if unused).

// admin.ts
export const AdminInviteLookupResponse = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("valid"),
    inviteId: Uuid,
    inviter: AdminInviter,
    orgName: z.string(),
    leagueName: z.string().nullable(),
    // needsConfirmation removed
    role: z.object({ key: z.string(), label: z.string(), description: z.string(), needsMfa: z.boolean(),
                     isAdmin: z.boolean(), scope: z.enum(["org", "team"]) }),
    team: z.object({ name: z.string(), seasonName: z.string(), positionLabel: z.string().nullable() }).nullable(),
  }),
  z.object({ state: z.literal("invalid") }),
  z.object({ state: z.literal("already_admin"),
             role: z.object({ key: z.string(), label: z.string(), isAdmin: z.boolean() }).optional() }),
  z.object({ state: z.literal("own_invite") }),
  z.object({ state: z.literal("already_on_team") }),
  z.object({ state: z.literal("valid_league"), inviteId: Uuid, inviter: AdminInviter, leagueName: z.string(),
             role: z.object({ label: z.string(), description: z.string(), needsMfa: z.boolean() }) }),
  z.object({ state: z.literal("already_league_admin"), role: z.object({ label: z.string() }).optional() }),
  /** 025, org and league invites alike. */
  z.object({ state: z.literal("no_email") }),
  z.object({ state: z.literal("wrong_address"), maskedEmail: z.string().min(1) }),
]);

export const AdminInviteAcceptResponse = z.discriminatedUnion("state", [
  /** An admin role (org or league): the app opens Manage, whose gate sets up the second step. */
  z.object({ state: z.literal("admin") }),
  /** Any other role. `teamId` is set only when the person can open that team now. */
  z.object({
    state: z.literal("staff"),
    teamId: Uuid.nullable(),
    position: TeamPosition.nullable(),
    positionLabel: z.string().nullable(),
    /** The invite was for head; the head place was taken, so they joined as assistant (FR-010). */
    headTaken: z.boolean(),
    /** A team role whose team or season was archived: on staff with no team (FR-010). */
    noTeam: z.boolean(),
  }),
  z.object({ state: z.literal("already_admin") }),
  z.object({ state: z.literal("already_on_team") }),
  z.object({ state: z.literal("already_league_admin") }),
]);
// Removed: AdminAcceptance, AdminConfirmRequest.

// common.ts
export const OpenInviteStatus = z.enum(["pending"]);
// AdminInviteRow.status: z.enum(["pending"])   (was ["pending", "awaiting_confirmation"])
// INVITE_STATUSES unchanged (history).

// staff.ts — TeamStaffEntry invite variant: status: z.enum(["pending"])

// family.ts
export const NeedsYouItem = NeedsYouSignUp;          // NeedsYouConfirm removed
export type NeedsYouItem = z.infer<typeof NeedsYouItem>;

// notices.ts
// NoticeTarget: the variants { type: "confirm_acceptance" } and { type: "confirm_admin_acceptance" } are removed.
// NoticeParams gains:
  /** 025: on staff_confirmed and admin_acceptance_confirmed, the head place was taken so the person joined as assistant. */
  headTaken: z.boolean().optional(),
// NOTICE_KINDS unchanged.

// push-registrations.ts
export const STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite_org.v2";
// STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION stays exported (history); the app no longer sends it.
```

The narrowed `status` enums make the compiler find every `=== "awaiting_confirmation"` left in the app and API (it no longer type-checks).

## 5. Where each changed field travels (rule 5)

Every schema on the way to the screen. A lane that changes one link changes all of them.

| Field | DB | API query | API route | Contract schema | Mobile reader | Screen |
|---|---|---|---|---|---|---|
| `maskedEmail` (guardian) | `lookup_invite.masked_email` | `invites.ts` `LookupRow` + `lookupInvite` | `routes/invites.ts` lookup | `LookupResponse` | `api/client.ts` `lookupInvite` (parses with `LookupResponse`) | `app/invite/accept.tsx` |
| `maskedEmail` (org) | `lookup_admin_invite.masked_email` | `admin.ts` `LookupRow` + `lookupAdminInvite` | `routes/admin-invites.ts` lookup | `AdminInviteLookupResponse` | `features/admin/adminApi.ts` `lookupInvite` | `app/admin-invite/accept.tsx` |
| `maskedEmail` (league) | `lookup_league_invite.masked_email` | `leagues.ts` `LeagueLookupRow` + `lookupLeagueInvite` | same route | same schema | same | same |
| `childId` (accept) | `accept_invite.child_id` | `invites.ts` `acceptInvite` | `routes/invites.ts` accept | `AcceptResponse` | `api/client.ts` `acceptInvite` | guardian accept screen |
| `teamId`, `position`, `positionLabel`, `headTaken`, `noTeam` | `accept_admin_invite` columns | `admin.ts` `acceptAdminInvite` | `routes/admin-invites.ts` accept (+ openable check) | `AdminInviteAcceptResponse` | `adminApi.acceptInvite` | admin accept screen |
| notice param `headTaken` | `notify_admin` allow-list (`notify_staff` and `notify_org_admins` call it) → `app.notice.params` | `notices.ts` `Row.params` (passed through) | `GET /v1/notices`, `/v1/notices/:id` | `NoticeParams` (**strict**: an unknown key fails the whole `NoticesResponse` parse) | `api/client.ts` notices calls | `noticeText.ts` |
| error `invite_wrong_address`, `invite_no_email` | SM058, SM059 | `db/errors.ts` `mapDbError` via `SM_MAPPING` | error envelope `ApiErrorSchema` (`code` is `ApiErrorCodeSchema`) | `errors.ts` lists | `isApiError(error, code)` | both accept screens |
| removed `needsConfirmation` | `lookup_admin_invite` column dropped | `admin.ts` `LookupRow` | lookup route | `AdminInviteLookupResponse` | admin accept screen (`invite.needsConfirmation`) | removed |
| removed notice targets | none | `notices.ts` `toItem` | notices routes | `NoticeTarget` | `openNotice.ts`, `home/activity/[noticeId].tsx`, `push/handlers.ts` | removed |
| removed `confirm_guardian` | `my_guardian_confirmations` dropped | `family.ts` `needsYou` | needs-you route | `NeedsYouItem` | `features/home/familyApi.ts`, `NeedsYou.tsx`, `HomeScreen.tsx` | removed |

Every name the new outputs print is readable by the caller: the masked address comes from the definer lookup; the team name in the JoinedView comes from the lookup the screen already holds; the notice names are snapshots in params.

## 6. Tables each changed route reads under RLS (rule 5d)

| Route | Under RLS | Through granted definer functions |
|---|---|---|
| `POST /v1/invites/lookup`, `/accept`, `/decline` | none | `app.lookup_invite`, `app.accept_invite`, `app.decline_invite` |
| `POST /v1/admin-invites/lookup`, `/accept`, `/decline` | `app.role` (the `left join app.role` in `lookupAdminInvite`, readable by `authenticated` as today) | `app.invite_target`, `app.lookup_*`, `app.accept_*`, `app.decline_*`, `authz.my_team_ids_with` (already called by `notices.ts` as `authenticated`) |
| `POST /v1/children/:childId/invites` | `app.guardian_invite_v`, `app.adult` (as today) | `app.create_invite` |
| `POST /v1/admin/orgs/:orgId/invites` | `app.admin_invite_v`, `app.role`, `app.team`, `app.adult`, `audit.entry` (as today, `invite-rows.ts`) | `app.create_admin_invite` |
| `GET /v1/family/needs-you` | none | `app.my_open_sign_ups` |
| `GET /v1/notices` | `app.notice` (own rows, as today) | as today, minus `app.admin_invite_awaiting_for_me` and the `guardian_invite_v` probe |

No new table is read by a new reader.

## 7. Notices: kinds, audiences, params, targets

No new kind. What each path sends is in research R5 and R6.

| Kind | Audience | Sent by (after 025) | Params |
|---|---|---|---|
| `acceptance_confirmed` | `subject` | `accept_invite` | `actorName`, `subjectName` (both the accepter), `relationship`, `childFirstName` |
| `acceptance_confirmed` | `guardian` | `accept_invite` (every active guardian except the accepter) | same |
| `possible_duplicate_child` | `guardian` | `accept_invite` (to the accepter) | `childFirstName` |
| `admin_acceptance_confirmed` | `subject` | `accept_admin_invite`, admin role | `actorName`, `subjectName` |
| `staff_confirmed` | `subject` | `accept_admin_invite`, other roles | org role: `actorName`, `orgName`, `roleLabel`, `needsMfa`, `scope: "org"`, `position: null`, `isAdminRole: false`; team role: `actorName`, `orgName` + `app.team_notice_params(...)` (+ `headTaken: true`) |
| `admin_acceptance_confirmed` | `admin` | `accept_admin_invite` (every active admin except the accepter) | `actorName`, `subjectName` + `invite_notice_params(v)` (org role) or `team_notice_params(place given)` (team role) (+ `headTaken: true`) |
| `acceptance_rejected` | `subject`, `guardian` | `close_waiting_acceptances` only | `subjectName` (invitee name), `childFirstName` |
| `admin_acceptance_rejected` | `subject` (admin role), `admin` | `close_waiting_acceptances` only | `subjectName`, `actorKind: "operator"` + `invite_notice_params(v)` |
| `staff_invite_rejected` | `subject` | `close_waiting_acceptances` only | `orgName`, `roleLabel`, `position`, `isAdminRole` |
| `invite_accepted`, `acceptance_awaiting_confirmation`, `admin_acceptance_awaiting_confirmation` | as before | **no longer sent**; history only | n/a |

**Targets** (`apps/api/src/db/queries/notices.ts` `toItem`). The `confirm_acceptance` and `confirm_admin_acceptance` branches and their two computed columns are removed. Old notices of those kinds then get the next matching target: `admin_org` for an admin of the org, `child` when the reader can still see the child, else `none`. `staff_confirmed` keeps `my_team` / `my_teams`.

## 8. Wording: notices, activity, push bodies, consent

Typographic apostrophes as in the files today. `{x}` marks a param. None of these says confirm, waiting or approve (SC-003). Each new sentence also reads true for the old rows of its kind.

### 8.1 Notices (`apps/mobile/src/features/notices/noticeText.ts`)

| Kind (audience) | Sentence |
|---|---|
| `invite_accepted` | `{actorName} accepted the invite to be a guardian of {child}.` |
| `acceptance_awaiting_confirmation` (subject) | `You accepted the invite for {child}.` |
| `acceptance_awaiting_confirmation` (others) | `{actorName} accepted an invite to be {child}’s {relationship}.` (relationship part as today) |
| `acceptance_confirmed` (subject) | `You’re now a guardian of {child}.` |
| `acceptance_confirmed` (others) | `{subjectName} is now a guardian of {child}.` (unchanged) |
| `acceptance_rejected` (subject) | `Your invite to be a guardian of {child} was closed. Ask for a new invite if you still need access.` |
| `acceptance_rejected` (others) | `{subjectName}’s invite to be a guardian of {child} was closed. Send a new invite if they still need access.` |
| `managing_handed_off` (subject) | `{actorName} made you the managing guardian of {child}. You can now invite and remove guardians.` |
| `admin_acceptance_awaiting_confirmation` (subject) | `You accepted the admin invite for {org}.` |
| `admin_acceptance_awaiting_confirmation` (admin) | `{actor} accepted the admin invite for {org}.` |
| `admin_acceptance_confirmed` (subject) | `You’re now an admin of {org}. You’ll set up your second sign-in step next time you open Admin.` |
| `admin_acceptance_confirmed` (admin) | `{subjectName} is now an admin of {org}.` (unchanged) |
| `admin_acceptance_rejected` (subject) | `Your admin invite for {org} was closed. Ask for a new invite if you still need access.` |
| `admin_acceptance_rejected` (admin) | `{subjectName}’s admin invite for {org} was closed.` |
| `staffRoleAdminSentence`: `admin_acceptance_awaiting_confirmation` | `{actor} accepted the {role} invite for {org}.` |
| `staffRoleAdminSentence`: `admin_acceptance_confirmed` | `{subject} is now {place}{season}.` (as today) + when `headTaken`: ` The head place was already taken, so they joined as an assistant.` |
| `staffRoleAdminSentence`: `admin_acceptance_rejected` | `{subject}’s {role} invite for {org} was closed.` |
| `staff_confirmed`, team | `You’re now {placeOn}{season}.` + when `headTaken`: ` The head place was already taken, so you joined as an assistant.` |
| `staff_confirmed`, org scope | `You’re now {role} of {org}.` + `needsMfa` line as today |
| `staff_confirmed`, team role, no team | `You’re now {a role} of {org}. You’re not on a team yet.` |
| `staff_invite_rejected` | `Your {role} invite for {org} was closed. Ask an admin for a new invite.` |

### 8.2 Activity (`packages/domain`)

| File | Action | Sentence |
|---|---|---|
| `activity.ts` | `invite.accepted` | `{who} accepted an invite` |
| `activity.ts` | `invite.confirmed` | subject ? `{subject} joined as a guardian` : `A new guardian joined` |
| `activity.ts` | `invite.revoked` | unchanged (`The app cancelled the invite for {subject}` for the closure: actor `system`) |
| `orgActivity.ts` `staffSentence` | `admin_invite.accepted` | `{actor} accepted the invite to be {placeIn}` |
| `orgActivity.ts` `staffSentence` | `admin_invite.confirmed` | unchanged ("{name} joined as …") |
| `orgActivity.ts` | `admin_invite.accepted` | `{actor} accepted an admin invite` |
| `orgActivity.ts` | `admin_invite.confirmed` | subject ? `{subject} joined as an admin` : `A new admin joined` |

### 8.3 Push bodies (`packages/contracts/src/push.ts`)

`STAFF_PUSH_BODIES.staff_invite_rejected` = `"An invite you accepted was closed. Open the app to see it."`. The others are unchanged (`staff_confirmed`: "You've joined a club's staff. Open the app to see it."). Bodies are chosen at dispatch from the kind, so queued rows pick the new text up.

### 8.4 Consent wording after a staff Accept (research R11)

| Accepted role | Prompt shown | Version recorded |
|---|---|---|
| Team role | `TEAMS_PROMPT` unchanged ("Get alerts about your teams?" …) | `push.staff_notices.v3` |
| Org-wide non-admin role | title `Want alerts about your staff role?`, body `We'll tell you on this phone when an admin changes your role or removes you. Alerts never include names. You can turn them off in Account.` | `push.staff_notices.invite_org.v2` |

`INVITE_ALERTS_PROMPT` is deleted. `INVITE_ORG_ALERTS_PROMPT` gets the new words.

## 9. Mobile: screens, navigation, wording

### 9.1 Deleted

- `apps/mobile/src/app/(tabs)/kids/[childId]/confirm/[inviteId].tsx`, and the folder.
- `apps/mobile/src/app/(tabs)/admin/[orgId]/confirm/[inviteId].tsx`, and the folder.
- Their openers:
  - `(tabs)/kids/[childId]/index.tsx:173`;
  - `features/admin/OrgPage.tsx:148`;
  - `features/staff/StaffPage.tsx:113`;
  - `features/admin/AdminsCard.tsx` (`isAwaiting`, "Accepted, tap to confirm");
  - `features/guardians/GuardianList.tsx` (`isAwaiting` and both "Accepted, …" subtitles);
  - `features/manage/todoRows.ts` (the `confirm` row kind), `features/manage/nav.ts` (`case "confirm"`), `features/manage/wording.ts` (`TODO.confirm`);
  - `features/home/NeedsYou.tsx` and `HomeScreen.tsx` (`confirm_guardian`), `features/home/wording.ts` (`NEEDS.confirm`, `review`, `reviewSpoken` if unused);
  - `features/notices/openNotice.ts` (two branches);
  - `app/(tabs)/home/activity/[noticeId].tsx` (confirm buttons, the push-replace for confirm targets);
  - `push/handlers.ts` (confirm target special case);
  - `api/client.ts` and `features/admin/adminApi.ts` (acceptance, confirm and reject calls);
  - `api/keys.ts` (`acceptance`, `adminAcceptance`);
  - `features/staff/wording.ts` (`CONFIRM`, `ACCEPT.waitingTitle`, `ACCEPT.waitingBody`).

### 9.2 Guardian accept screen (`app/invite/accept.tsx`)

| View | When | Focus on open | Content (testIDs) |
|---|---|---|---|
| Invitation | lookup `valid` | the sentence (as today) | heading `accept-sentence` "{Inviter} invited you to be {child}’s {relationship}." (as today); line `accept-effect`: `When you accept, you’ll see {child}’s profile and updates straight away.`; Accept `accept-submit`, Decline `accept-decline` |
| Wrong address | lookup `wrong_address`, or accept/decline answers `invite_wrong_address` (the screen refetches the lookup and shows this view) | heading `accept-wrong-address` | heading `This invite is for a different email address`; body `It was sent to {maskedEmail}. Sign in with that address to accept it, or ask the person who invited you to send a new invite to the address you use.`; primary `Sign out and use another email` (`accept-switch-account`); secondary `Close` (`accept-close`) |
| No email | lookup `no_email`, or answer `invite_no_email` | heading `accept-no-email` | heading `This invite can’t be used`; body `It was made for a phone number. Invites now go to an email address. Ask the person who invited you to send a new one.`; `Close` |
| Closed (`invalid`, `already`, `own`) | as today | as today | as today |

The waiting view is deleted.

**Sign out and use another email.** It calls `signOut("local", () => savePendingInvite(token, Date.now(), "guardian"))` (use `"admin"` on the admin screen). The `before` hook must run before local storage is cleared; the implementer checks `auth/session.tsx` `signOut` and moves the save after the sign-out if the clear would wipe it. The sign-in screen shows. After sign-in and the profile step, the accept screen opens again for that token (the existing pending-invite path, `us2-02-link-signed-out`).

**After Accept (`state: "guardian"`):**

1. `queryClient.invalidateQueries` for `queryKeys.children`, `queryKeys.me` and `queryKeys.notices`.
2. `router.dismissTo({ pathname: "/(tabs)/kids/[childId]", params: { childId } })`.

The Family (kids) tab's stack ends `[kids index, kids/[childId]]` and the accept modal is gone. Back from the child page goes to the Family list. Focus lands where the child page puts it today (its heading).

**`already_guardian`:** as today (the screen closes the invite and shows "already").

**Navigation contract (rule 0c).**

- **Opened by a tap**, meaning a tap on the link in Messages or Mail, or the pending-invite open after sign-in: the modal opens over whatever was showing, focus on the view's heading, scroll at top.
- **Returned to by Back:** never. Every outcome either replaces the modal (`dismissTo`) or closes it (Close → `router.replace("/(tabs)/kids")` as today), so no page leaves the accept modal under it.
- **Loaded fresh from a link** (cold start): the same as opened by a tap, once the lock and sign-in screens have passed.
- **Leaving controls:** Close goes to the Family root; the modal's swipe-down does the same as Close.

### 9.3 Org and league accept screen (`app/admin-invite/accept.tsx`)

| View | When | Focus | Content (testIDs) |
|---|---|---|---|
| Invitation (org) | `valid` | sentence (as today) | as today, minus `needsConfirmation`. Second-step line `admin-accept-mfa-line`: admin role needing MFA `You set up a second sign-in step next, with Face ID or an authenticator app, before you see anything.`; org-wide role needing MFA (`ACCEPT.orgWideSecondStep`) `This role needs a second sign-in step. You’ll set it up on this phone right after you accept.`; otherwise `No second sign-in step is needed.` |
| Invitation (league) | `valid_league` | as today | as today |
| Wrong address | `wrong_address` / `invite_wrong_address` | heading `admin-accept-wrong-address` | same words as §9.2; buttons `admin-accept-switch-account`, `admin-accept-close` |
| No email | `no_email` / `invite_no_email` | heading `admin-accept-no-email` | same words as §9.2 |
| Joined (new) | `state: "staff"` with `headTaken` or `noTeam` | heading `admin-accept-joined` | headTaken: heading `You’ve joined {team name from the lookup} as {an assistant label: withArticle(lower(positionLabel))}`, body `{Head label from the lookup's team.positionLabel} was already taken, so you joined as {an assistant label}. Your admins have been told.`; noTeam: heading `You’ve joined {orgName}`, body `The team you were invited to was archived, so you’re on staff with no team for now. An admin can add you to a team.`; button `Continue` (`admin-accept-continue`) → landing below |
| Alerts prompt | non-admin role, `asksForAlerts` true | as today | variant `teams` for a team role, `invite_org` for an org-wide role (§8.4) |
| Closed | as today | as today | as today |

The waiting view is deleted.

**Order after Accept:** the alerts prompt (when asked) → the Joined view (when `headTaken` or `noTeam`) → landing.

**Landing:**

- `admin`: today's `openAdmin` (fetch `me`, wait a tick, `router.dismissTo("/(tabs)/admin")`). Manage's gate starts the second-step setup when the role needs it.
- `staff` with `teamId`: `openAdmin`, then `router.push({ pathname: "/(tabs)/admin/teams/[teamId]", params: { teamId } })`. Manage's stack is `[admin index, admin/teams/[teamId]]`; Back goes to the Manage root. Focus on the team page's heading (its own rule).
- `staff` without `teamId`: `openAdmin` (Manage root), unless the fresh `me` hides the Manage tab (no admin role and no team: `me.admin.orgCount + leagueCount + teams.count` is 0, the rule of `(tabs)/_layout.tsx`), when it is `router.dismissTo("/(tabs)/home")` so Manage never flashes and bounces (2026-12-20). Both read the `me` fetched after the accept, never the cache.
- `already_*`: as today.

Invalidate `queryKeys.me`, `queryKeys.notices` and `queryKeys.myTeams` before landing.

**Navigation contract (rule 0c):** as §9.2. The Joined view is inside the same modal: no Back target, swipe-down equals Continue.

**Stack tests (stage 4, `apps/mobile/test/stack-sim.ts`):**

- guardian accept from a cold link;
- guardian accept while another child's page is open in Family;
- staff accept with a team;
- staff accept without a team (Manage shown, and Manage hidden: lands Home);
- admin accept;
- league admin accept.

Each asserts the final stack named above and that the modal is gone.

### 9.4 Invite forms: email only (FR-005, FR-013)

Files:

- `app/(tabs)/kids/[childId]/invite.tsx`;
- `app/(tabs)/admin/[orgId]/invite.tsx`;
- `features/staff/StaffInviteForm.tsx`;
- `features/staff/inviteContact.ts`: `parseContact(raw: string)` takes no `kind`; `CONTACT_KIND_CHOICES` and `ContactKind` are deleted;
- `features/staff/wording.ts`: `contactFor` is deleted; `contactLabel` becomes a string.

| Element | Text / property |
|---|---|
| Kind choice (`invite-contact-email`, `invite-contact-phone`, `admin-invite-kind-email`, `admin-invite-kind-phone`) | removed |
| Field label (`invite-contact`, `admin-invite-contact`) | `Their email address` |
| Field hint | `Only someone who signs in with this email address can accept the invite.` |
| Field props | `keyboardType="email-address"`, `autoCapitalize="none"`, `autoCorrect={false}`, `autoComplete="email"`, `textContentType="emailAddress"` |
| Field error | `Enter a valid email address.` (as today) |
| Form intro (kids and co-admin forms) | `Send the invite link yourself, from your own phone.` (the "you confirm" / "an admin confirms" half is removed) |
| Sent line (kids, `invite-sent`) | `{name} ({relationship}) has been invited. The link works until {date}. Only someone who signs in with {typed email} can accept it.` |
| Sent line (org, `ORG_INVITE.sent`) | `{name} has been invited. The link works until {until}. Only someone who signs in with that email address can accept it.` + needsMfa ? ` They’ll set up a second sign-in step after they accept.` : ` No second sign-in step is needed.` |
| Saved drafts with `kind: "phone"` | the `kind` field is ignored; the value fills the email field and fails validation if it is a phone number |

Hand-off page (`(tabs)/kids/[childId]/hand-off.tsx:61`): `… right away: they can invite and remove guardians. …` (drop "and confirm").

### 9.5 Rows that change

- Guardian list, Admins card, Staff page, child profile: invites are only ever pending, so they keep today's pending row and action sheet.
- Manage To do: no confirm rows.
- Home Needs you: sign-up rows only.

### 9.6 Share messages (API)

- Guardian (`routes/invites.ts`): `{first} invited you to be a guardian on {app}. Open this link on your phone and sign in with the email address the invite is for: {url}`
- Org (`routes/admin.ts`): `{first} invited you to {what} on {app}. Open this link on your phone and sign in with the email address the invite is for: {url}`

## 10. Operator CLI (`apps/api/src/operator/commands.ts`)

- `admin:invite --org <id> --name "<name>" --email <address>`. The `--phone` option is removed; a missing `--email` prints `Give --email: invites are for an email address.`
- `league:invite-admin --league <id> --name "<name>" --email <address>`, the same way.
- Both always pass `'email'` as the contact kind.
- Update `specs/002-org-admin-mfa/quickstart.md:54` and the CLI's help test (`apps/api/test/integration/operator-cli.test.ts`).

## 11. Test impact map (for the tasks stage)

**pgTAP, `supabase/tests/database/`:**

- **Fixtures, `00001_helpers.sql`:**
  - `tests.make_invite`, `tests.make_admin_invite`, `tests.op_invite` and `tests.make_staff_invite` gain `p_email text default null`. When null, the email is `p_label || '@pgtap.example.test'` (the address `tests.make_user(p_label)` uses), so the default accepter matches.
  - `tests.add_guardian`, `tests.add_admin`, `tests.add_first_admin` and `tests.add_staff` pass `p_who || '@pgtap.example.test'`, and drop the confirm calls.
  - `p_kind = 'phone'` callers (C3 `evan`, `lee`, Ashley Moore, Jordan Ellis) switch to email, or to a new `tests.plant_phone_invite(...)` that inserts a legacy phone invite as owner with an audit row (for the FR-006 tests).
  - The seeds' waiting acceptances (`fay` on C3, `mia` on Chargers) stay **pending**: drop their accept lines, so those personas keep "no access" in the isolation matrices.
- **Change:** 010 (function lists), 020, 021, 024, 030, 031, 032, 037, 038, 039, 040, 041, 044, 051, 053 (notice param checks if any), 056, 059, 060/061 (consent versions), 069, 071, 072, 074, 075, 077, 102.
- **Delete:** 062.
- **New:**
  - `109_invite_accept_direct.sql`: FR-001 to FR-006, FR-009, FR-010, SC-002, SC-004 for guardian, org, operator and league invites. It covers case and spaces, the unconfirmed-email user, decline by a wrong address, the limit net zero at 8/10/100/6, the head taken, the archived team and the retired role.
  - `110_close_waiting_acceptances.sql`: plants waiting rows with the transition trigger off, as `tests.plant69` does, then checks FR-011's status, audit and notices, and that an expired acceptance is left alone.

**API integration, `apps/api/test/integration/`:**

- **Helpers:** `_util.ts` (`inviteCoAdmin`/`addCoAdmin`, `acceptAs`, the new-coach helper), `_office.ts`, `_league-util.ts`, `_roster-util.ts`. Accept now returns the new shapes; delete the confirm calls.
- **Change:** `invites.test.ts`, `admin-invites.test.ts`, `admins.test.ts`, `staff-invite.test.ts`, `staff-notices.test.ts`, `office-staff-invite.test.ts`, `office-staff-lifecycle.test.ts`, `office-staff-access.test.ts`, `family-needs-you.test.ts`, `league-admin.test.ts`, `operator-cli.test.ts`, `standalone-org.test.ts`, `review-fixes.test.ts`, `sc005-admin-gate.test.ts`.
- **Re-run, through helpers:** the other files listed by `rg -l "confirm|/accept" apps/api/test/integration`.
- **New:** `invite-accept-direct.test.ts`, first line `// areas: guardian-invites, admin, staff`.

**API unit:** `chat-errors.test.ts` (SM060), `push-message.test.ts` and the other push tests (`PUSH_BODIES`), and a `mapDbError` test for SM058, SM059 and SM009 `contact`.

**Contracts tests:** `api.test.ts`, `errors.test.ts`, `chat.test.ts`, `push.test.ts`, `staff.test.ts`, `leagues.test.ts`, `league-optional.test.ts`, `schedules.test.ts` (wording versions).

**Domain tests:** `activity.test.ts`, `orgActivity.test.ts`, `orgActivity007.test.ts`.

**Mobile tests, `apps/mobile/test/`:**

- **Delete:** `screens/confirm-acceptance.test.tsx`, `screens/admin-confirm.test.tsx`.
- **Change:** `screens/{activity,admin-accept-invite,admin-accept-league,admin-invite,admin-notices,admin-org-page,child-profile,home-needs-you,invite,landing-015,manage-stack-020,manage-todo,notice-detail,office-invite-accept,office-invite-form,office-notice-text,origin-back,staff-invite-step2,staff-stack,standalone-org,teams-notifications-prompt}.test.tsx`, `unit/manage-todo.test.ts`, and the fakes `fake-api/{admin,children,invites,needs-you,leagues-fixtures}.ts`, `fixtures.ts`, `admin-fixtures.ts`.
- **New:**
  - the accept-screen views (wrong address, no email, joined) with `expectAccessible` in light and dark;
  - the stack tests in §9.3;
  - an SC-003 guard: every `noticeSentence` for the invite kinds × audiences, plus `ACCEPT`, `ORG_INVITE`, `INVITE_STEP2` and the accept screens' strings, match none of `/confirm|waiting|approv/i`.

**e2e (code only, flows not run):**

- `e2e/runner/harness.ts`: `addGuardian`, `addCoAdmin` and `addCoach` drop the confirm step. `acceptAdminInvite` returns the new body. `confirmStaffInvite` is deleted, and its callers accept with the right persona instead; a head-taken setup plants the head before the accept.
- `e2e/runner/plans-001.ts`, `plans-002.ts`, `plans-006.ts`, `plans-007.ts`: the asserts on `awaiting_confirmation` and the confirm calls.
- `e2e/runner/seed-demo.ts`, and the wording in `docs/demo-data.md`.
- `e2e/selection/areas.ts`: research R14.

**Phone flows that will break, not run now (to `docs/release-blockers.md`):**

- (a) They walk the waiting or confirm step: `us2-03-accept-confirm`, `us2-04-reject`, `admin-us2-02-accept-confirm`, `admin-nav-01-notice-to-confirm`, `admin-edge-already-admin`, `admin-staff-us1-01-invite-coach` (and `_lib/accept-coach.yaml`), `admin-staff-us1-02-head-taken`, `admin-staff-007-us1-invite-registrar`, `coach-notices-01`.
- (b) They tap the removed contact-kind choice: `_lib/create-invite.yaml` (used by `us2-01-invite-share`, `us2-07-revoke`, `us2-08-share-again`), `_lib/create-admin-invite.yaml` (used by `a11y-02-admin-tour`, `admin-nav-01-notice-to-confirm`, `admin-us2-01-invite-coadmin`, `admin-us2-02-accept-confirm`, `admin-us2-03-revoke-reshare`), `_lib/invite-coach.yaml` (used by `admin-staff-us1-01-invite-coach`, `admin-staff-us1-02-head-taken`), `admin-staff-007-us1-invite-registrar`.
- (c) The accepting persona's address must equal the invited one; check each when repairing: `us2-02-link-signed-out`, `edge-already-guardian`, `us2-06-invalid-link`, `admin-us2-04-invalid-link`, `admin-us1-01-first-admin-passkey`, `admin-008-standalone-org`, `admin-008b-us1-league-admin`, and every flow whose plan calls `h.invite(...)` with a default address.
- CORE flows (`e2e/selection/areas.ts`): `us2-03-accept-confirm` and `admin-us2-02-accept-confirm` are in the core set. They are renamed in the repair pass (suggested `us2-03-accept-joins`, `admin-us2-02-accept-joins`).
