# Implementation Plan: Staff roles, starting with coaches

**Branch**: `006-staff-roles` (from `main` at 53fcbb5) | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md) (approved 2026-12-02)

**Status**: Approved 2026-12-02. Q1–Q4 answered by the user (Q1 yes; Q2 changed: staff notices and a `staff_notices` push purpose, which replace SI-5; Q3 yes; Q4 board I2 wording). At approval the user added D19 (ask for staff-notice push on the invite acceptance screen; fixes risk R12). SI-1..SI-20 are taken, SI-5 excepted.

**Input**: `specs/006-staff-roles/spec.md`

**Artifacts**:
- [research.md](research.md): facts F1–F8 found in the code; decisions R1–R15.
- [data-model.md](data-model.md): binding DDL, the policy table, authz functions, commands with their permissions, error codes, audit payloads, migration order, pgTAP world.
- [contracts/api.md](contracts/api.md): the permission gate per route, endpoints, zod schemas, errors, activity and notice wording.
- [quickstart.md](quickstart.md): run and check locally.
- **ADRs**:
  - new [0015 Roles and permissions as data](../../docs/adr/0015-roles-and-permissions-as-data.md);
  - [0010](../../docs/adr/0010-scopes-and-admin-memberships.md) amended (team roles through `app.team_assignment`; access through permissions) and marked Accepted;
  - [0011](../../docs/adr/0011-admin-mfa.md) marked Accepted, unchanged.

## Summary

The slice does four things:
- **Roles become data.** Role definitions, a fixed list of seven permissions, and which role holds which.
- **Access asks about permissions.** Every database policy, command, API gate and app visibility rule names a permission instead of "admin".
- **Admins put coaches on teams.** They invite coaches through 002's invite flow, extended with role, team and position; assign existing staff from a picker on a new **team page**; swap head and assistant; remove a coach from a team; and remove someone from staff.
- **Coaches see their teams.** They get a **Teams** tab with a read-only team page and **Step down**.
- **Coaches are told** (user decision, Q2): an in-app notice in Activity when they are confirmed, added to a team, moved between head and assistant, removed from a team or from staff, or their acceptance is rejected; push for these under a new consent purpose `staff_notices`, asked once: on the invite acceptance screen right after Accept (D19), or, for anyone not yet asked on that phone, the first time the Teams tab opens.

How:
- **Data**:
  - `app.permission_key` (enum) + `app.permission` (metadata: needs MFA, area), `app.role` (rows, with display labels) and `app.role_permission`.
  - `membership.role` and `admin_invite.role` become text FKs to `app.role` (same column name, default `'org_admin'`).
  - `app.team_assignment` holds team roles, with composite FKs to team and membership, a partial unique head index and ended history.
  - `app.admin_invite` gains `team_id` and `position`.
  - Ten `authz` functions replace the six role-shaped ones.
  - All 13 org-data policies are rewritten to name a permission.
  - Every 002/004/005 command calls `app.require_permission(org, '<permission>')`.
  - FR-004 is held by a deferred trigger plus a named CHECK.
  - Migrations 36–46 (data-model §10).
- **API**:
  - `requirePermission` replaces `requireOrgAdminMfa` on every route.
  - New `routes/staff.ts` (roles, Staff page, person page, assign, position, unassign, remove from staff) and `routes/coach.ts` (`/v1/teams`, a team, step down).
  - `SeasonDetail` teams carry their staff, `OrgDetail` carries `permissions` and a Staff summary, and `me` carries `teams.count`.
  - Six error codes. Activity and notices learn role, team and position.
- **Phone**:
  - New `features/staff`: the Staff page, staff member page, Invite staff steps 1 and 2, the team page, the picker and the coach-on-team sheet.
  - New `features/coach`: the Teams tab, the coach team page and Step down.
  - 005's team route moves under `teams/[teamId]/edit`.
  - The org page gets a Staff row and permission-driven cards.
- **Tests**:
  - pgTAP: role invariants, staff invariants, the permission gate over every command, coach isolation over 3 orgs in 2 leagues (SC-004), role-as-data (SC-005), audit, commands.
  - API integration, including a concurrent head-coach race (SC-007).
  - Domain unit tests and jest screen tests.
  - Maestro flows are written and statically validated only (`e2e:validate`), **not run**: simulator runs have been paused since 2026-12-01.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0.3, Node 22.23.5, SQL/PL/pgSQL on Postgres 17).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres.
- 4 new tables: `app.permission`, `app.role`, `app.role_permission`, `app.team_assignment`.
- 2 changed tables: `membership.role` and `admin_invite.role` become text FKs; `admin_invite` gains `team_id` and `position`.
- 5 enums added and 1 dropped (`app.membership_role`).
- 10 authz functions added and 6 dropped.
- 13 policies rewritten and 4 added.
- About 35 command or helper bodies re-created with a permission gate.
- 9 new commands and reads; 4 re-signed.
- 9 new audit actions.
- 1 consent purpose (`staff_notices`), 6 notice kinds, `app.notice.team_id`; `dispatch_claim`, `notice_purpose` and `record_consent_for` replaced.
- Migrations 36–46.

Nothing is stored on the phone.

**Testing**: as 005: pgTAP, Vitest (unit, and integration against the local stack), jest-expo + RNTL with the fake API, Maestro (written and validated only).

**Target Platform**: unchanged (iOS 16.4+, Android 7+).

**Project Type**: mobile app + API + database, monorepo (unchanged).

**Performance Goals**:
- **Stopwatch targets**: SC-001 (invite a coach in under 45 s), SC-002 (assign in under 15 s) and SC-003 (two taps) are measured by stopwatch in the recorded pass once simulator runs resume. **Nothing is measured yet.**
- **RLS cost**: the per-statement cost of the permission functions (research R3) is **unmeasured**. T-VERIFY runs the probe in quickstart §4 on `main` and on this branch and records both. More than 2× on either probe is reported to the user before merge.
- **Payload size**: `SeasonDetail` grows by at most 6 staff entries per team (600 teams × 6 at the limits). That cost is also unmeasured.

**Constraints**:
- Admin screens are online-only (as 002/004/005); so are the coach screens.
- Every colour and size comes from `packages/theme` tokens (lint-enforced).
- No `Intl` in the app.
- **No role key in app code**: a jest test pins it (research R13).

**Scale/Scope**:
- Phone: 9 new routes, 1 moved, 6 changed screens (org page, invite form, acceptance, confirm, division page row, tab bar).
- API: 10 new endpoints and 6 changed.
- Limits are the spec's proposed defaults, kept: 6 per team (per role, SI-4), 100 staff plus invites per org, 7-day invites. HCYFL-size clubs field 1–3 coaches per team and 10–40 coaches in all, so both limits leave room without letting a list grow unbounded.

## Constitution Check

*GATE: checked before Phase 0 and re-checked after Phase 1. Result: **PASS** with the deviations in Complexity Tracking. No amendment is needed.*

| Principle / constraint | How this plan complies | Check evidence |
|---|---|---|
| **I. Tenant isolation** | Four new tables with RLS. Writes only through `app.*` commands gated by `app.require_permission`, which takes the org lock. Same-org by composite FKs (assignment → team and membership; invite → team). The coach reads go through two definer functions (R11). All four new tables join the persona × table matrix, and five coach personas join the persona list. | `010` (RLS count, grants, matrix coverage), `030` matrix (26 personas × 30 relations), `037_permission_gate`, `038_coach_isolation` (SC-004, 3 orgs in 2 leagues, other teams in the same org), API `coach-isolation.test.ts`, `org-isolation.test.ts` |
| **II. Data minimization** | New personal fields: who is on which team in which position, and who did it (data-model §3.6, with purpose). Coaches see names and positions only, never contact details, MFA state or ids of other adults (R11). Invitee contact stays behind `staff.read`. Team-scoped roles can't hold admin-area permissions (SI-3). No new logs (001 allowlist). | `010` `columns_are`; `038` asserts the read functions' column lists; `log-redaction.test.ts` new routes |
| **III. Documents** | N/A. | none |
| **IV. Append-only audit** | "Roles" is on IV's mandatory list. Every staff event, every invite event and every role-definition change writes exactly one entry in the same transaction. `audit.require_entry` on `role`, `role_permission` and `team_assignment`. Role entries have no org, so they appear in no org's activity. | `044_audit_006.sql`, `024` (role entries), API `staff-events.test.ts` (SC-006) |
| **V. Guardians** | Unchanged. Guardianship gives no staff access and staff roles give no family access (spec Edge "Guardian who coaches"). | `038`: dana-as-guardian and luis read no family rows beyond 001's; matrix |
| **VI. Adult-to-minor communication** | No messaging; coaches get no child data (spec Assumptions). | `038`: coach personas read 0 `child`, `child_sensitive`, `guardianship` rows |
| **VII. Consent** | New operational purpose `staff_notices` (enum value, wording `push.staff_notices.v1`, per installation, checked at send by `app.dispatch_claim` through `app.notice_purpose`), separate from `admin_notices` and `guardian_notices`, so an admin who coaches has two independent choices. Asked once with the 001/002 explanation screen; Account has a switch to turn it off. In-app notices need no consent (as 001/002). | `071_staff_notices` (purpose mapping, wording rule, no claim without consent, admin consent doesn't cover staff kinds); API `staff-notices.test.ts` (opt-out before the next send); jest `teams-notifications-prompt`, `account` |
| **VIII. Card data / funds** | N/A. | none |
| **IX. Third parties** | No outbound call, no new dependency. Push bodies carry no content (ADR 0008). | none |
| **X. League rules versioned** | No rule data. | none |
| **XI. Accessibility** | Existing primitives (cards, list rows, `RadioGroup`, `ConfirmDialog`, the `InviteRowActions` sheet pattern, `useReturnFocus`, `useFocusWhenReady`). Focus follows the spec's table (implementation table below). Announcements after every write. `expectAccessible()` in light and dark, phone and iPad, largest text. The screen-reader pass is deferred with 001/002/004/005 (release blocker 2). | jest screen tests; Maestro `a11y-05-staff-tour.yaml` (written, not run) |
| **XII. Background checks** | Out of scope; no field. FR-024's later slice keys a separate sensitive table by membership (data-model §9). | none |
| **XIII. Mobile-first** | Every capability is a phone flow. | jest screens; Maestro on iPhone 15 and SE (written) |
| Admin authentication (MFA) | `org_admin` needs MFA; `treasurer` is pinned to need it before it exists (`role_mfa_named_pin`). FR-004's trigger makes any role holding an MFA permission need MFA. Every admin-area permission needs MFA, so admins are gated exactly as in 002. | `024` (pin, trigger), `032_mfa_gate` (unchanged expectations), `037` |
| Secrets | None added. | unchanged |
| Offline sideline work | N/A (setup and coach views are online-only; offline shows 001's banner with Retry; retries reuse ids). | `staff-picker` and `staff-invite-step2` retry tests |
| Law follows the user | Nothing touched (no SMS sent by us; invites go through the share sheet as in 002). | none |
| Outbound requests | None. | none |
| Workflow: tests first | Each lane writes its tests from this plan, tagged `[FR-…]`, `[USn-m]` and `[SC-…]`, failing for the right reason first. | lane tasks |
| Workflow: `scripts/verify` is the single definition of green | **Deviation (Q1)**: as 004/005, 006 would merge on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`. The unrun flows become release blocker 18. | Complexity Tracking |
| Multi-tenant fixtures ≥ 2 orgs | The world has 3 orgs in 2 leagues, coaches in all three, and a coach in two orgs (ray). | data-model §11 |

**Post-design re-check (after Phase 1)**: PASS.

## Spec issues (the plan uses the stated default; raise them with the user)

**User-visible** defaults are marked ●.

| # | Issue | Plan default | Alternative |
|---|---|---|---|
| SI-1 | FR-003 forbids role-key checks, but 002's rules say "admin" (Admin tab, Admins card, 10-admin limit, last admin, Remove admin, notice recipients). Today "admin" silently means "any membership" (research F1–F5). | **Admin area** = holds any permission whose area is `admin`. **Admin role** = the role holds `staff.manage`. Every 002 "admin" rule uses these (R4). Identical on today's data. | Keep `role = 'org_admin'` in structural rules (a later admin-like role falls outside the last-admin rule). |
| SI-2 | FR-001's field list has no plural, position names or order, yet the screens must show "Coaches", "Head coach" and "Teams without a coach" for any role (US5-1). | `plural_label`, `head_label`, `assistant_label` and `sort_order` on the role (R2). | Hard-code coach words in the app (fails SC-005 for a team manager). |
| SI-3 | Nothing stops a team-scoped role from holding org-wide permissions (a coach of one team reading all staff). | Refused at commit, like FR-004 (`SM031`, R5). | Allow it. |
| SI-4 | FR-011's "at most 6 coaches" with roles as data: per role or for all team roles together? | Per (team, role): 6 coaches, and separately up to 6 of any later team role (R8). | 6 people of any team role. |
| SI-5 | ~~Coach invitees get no notices.~~ **Replaced by the user's answer to Q2 (2026-12-02).** | Staff get in-app notices (`staff_*` kinds, audience `subject`) on confirm, added to a team, position change (both people in a swap), removed from a team, removed from staff, invite rejected; none on step down. Push under the new purpose `staff_notices`, asked right after Accept (D19), else on first Teams-tab open. Admin recipients are as in 002. See "Flow: staff notices and the alerts ask". | n/a |
| SI-6 ● | US4-1: does "5 coaches" count a pending invite to a team of **another** season? | Active coach memberships + **all** open coach invites, whatever season. The teams-without count is for the chosen season. | Count only invites to the chosen season's teams. |
| SI-7 | FR-006: "can't be granted or invited" — what about a new team assignment for an existing holder of a retired role? | Refused too (`role_retired`); existing assignments keep working until removed. | Allow new assignments for existing holders. |
| SI-8 ● | The spec gives head-coach examples only. Assistant wording? | "added Kendra Price as assistant of 3rd–4th Navy (Fall 2027)", "made Luis Ortega assistant of 3rd–4th Navy (Fall 2027)", notice "Added Kendra Price as assistant." | "as an assistant on …" (needs a per-role phrase field). |
| SI-9 | FR-021's confirm line names the new coach, not the admin who confirmed ("Ashley Moore joined as …"). | Kept as written; the confirming admin is in the audit entry and in 002's notice to the other admins. | "Dana Whitfield confirmed Ashley Moore as head coach …". |
| SI-10 ● | FR-022 asks for retry-safe invites, but only the link's hash is stored, so a replay can't return the link (research F7). | A replay answers 200 with no link; the app then calls Share again. After a lost response the activity shows one extra "shared a coach invite link again" line (R10). | Client-generated tokens (moves 002's token generation into the app). |
| SI-11 ● | FR-014 doesn't cover: the accepter was put on that team by an admin between accept and confirm. | Confirm is refused (`already_on_team`): "Ashley Moore is already on 3rd–4th White." Only **That's not who I invited** (reject) is offered. | Close the invite automatically on confirm. |
| SI-12 | "Refused while it has any coach": what about coaches who already stepped down (ended history rows)? | Only active assignments and open invites block deleting a team. Ended rows are deleted with the team; their history is in the audit trail (R12). | Any history blocks deleting forever. |
| SI-13 | FR-022 for Remove from staff: memberships have no version. | The request carries the assignment ids the confirmation listed. A different set gives 409, and the page refreshes with the current teams. | A version column on membership. |
| SI-14 ● | An archived team's page (spec Edge: coaches "stay recorded, read-only"), and where 005's Restore now lives. | Archived-team rows (005's list) open the team page: coaches read-only, no Add. **Edit team** still opens 005's read-only view with **Restore team**. Edit team's **Delete** goes back to the division page (`dismissTo`), because the team page is gone. **Archive** goes back to the team page. | Restore directly on the team page. |
| SI-15 ● | Tab order with the new tab; an admin who coaches has five tabs. | Kids, Teams, Activity, Account, Admin. Labels shrink to fit (as today, minimum 0.7). Five tabs on an SE at the largest text size is **unmeasured** (risk R4). | Fold Teams into Kids for admins. |
| SI-16 | FR-019 (Teams only for adults with a team) vs US3-4's empty state. | The empty state shows after the last step-down, until the next `me` load (app focus), then the tab goes and the app lands on Kids (spec Navigation). | Hide the tab at once (the empty state never shows). |
| SI-17 | With roles as data, which role does the org page's Staff row and the gaps card describe? | The first non-retired team-scoped role by `sort_order` (Coach). The Staff page shows one section per non-admin role held or invitable; By team lists every team role. | One row per team role. |
| SI-18 ● | US1-2: step 2 "defaulting to the Staff page's season" implies a season choice inside step 2. | A season `RadioGroup` above the team list (non-archived seasons), defaulting to the opener's season. Hidden when the team is preset from a team page. | No season choice (only the default season's teams). |
| SI-19 ● | US2-1: the picker includes admins. Picking an admin who isn't a coach yet? | They become a coach at once, with no invite (they are already confirmed staff). One `staff.assigned` entry records `membershipCreated: true`. | Admins are shown but must be invited as coaches first. |
| SI-20 ● | US2-6's confirm text uses "He"; the product stores no gender. | "Remove Ray Dawson from staff?" / "Ray Dawson comes off 3rd–4th Gold and 5th Navy." With no team: "Ray Dawson isn't on a team right now." **Q3.** | "They come off …". |

## Decisions

| # | Decision | Default taken | What it gives up |
|---|---|---|---|
| D1 | Permission storage | enum `app.permission_key` + metadata table `app.permission` (R1) | an enum label per new permission (a migration, as any product change) |
| D2 | Role storage | `app.role` rows keyed by text; `membership.role` / `admin_invite.role` → text FK, same name and default (R1) | one enum-to-text change; pinned enum test replaced |
| D3 | Access checks | `authz.my_org_ids_with(permission)` family, MFA per permission; `app.require_permission`; old role-shaped functions dropped (R3) | ~35 bodies re-created (risk R3) |
| D4 | "Admin" | admin area = any admin-area permission; admin role = holds `staff.manage` (R4, SI-1) | "admin" means "can manage staff" |
| D5 | FR-004 | named CHECK + deferred trigger over role/role_permission/permission; team roles can't hold admin-area permissions (R5) | none |
| D6 | Who edits roles | owner-only `ops.define_role` / `ops.retire_role`, called by migrations, audited as operator (R6) | the CLI is a follow-up |
| D7 | Team roles | `app.team_assignment` with composite FKs, partial unique head index, ended history (R7; ADR 0010 amended) | two redundant columns |
| D8 | Limits | triggers under the team or org lock; open invites count; per (team, role) (R8) | none |
| D9 | Invites | extend `app.admin_invite` in place; no rename (R9) | "admin" in identifiers of coach invites |
| D10 | Invite retry | client id; a replay returns no link, the app reshares (R10, SI-10) | one extra audited reshare after a lost response |
| D11 | Coach reads | two definer read functions; table policies closed to coaches except their team's assignment rows (R11) | two SQL functions to maintain |
| D12 | Team delete | refused with a count while staff are active or invited; ended rows deleted with the team (R12) | ended rows leave the table (kept in audit) |
| D13 | App permissions | `me.admin.orgCount` (area), `me.teams.count`, `OrgDetail.permissions`; `can` flags fold in permissions; no role keys in app code (R13) | none |
| D14 | Staff on teams in `SeasonDetail` | `Team.staff` (null without `staff.read`); every team-staff write returns the season (005 R4's rule) | bigger season payload |
| D15 | Routes | team page at `teams/[teamId]/index`, edit form moved to `…/edit`; staff under `admin/[orgId]/staff/…`; Teams tab `(tabs)/teams/…` (R14) | seven 005 flows and three 005 jest files change |
| D16 | e2e | written and validated only (R15) | late discovery of navigation bugs (risk R1) |
| D17 | Staff notices | six `staff_*` notice kinds to the staff person only; `app.notify_staff`; `app.notice.team_id` as the target; purpose `staff_notices` by kind prefix (data-model §3.8) | none |
| D19 | When staff-notice push is asked (user, at plan approval) | first on the invite acceptance screen, right after a coach invitee taps Accept (wording `push.staff_notices.invite.v1`); the first Teams-tab open stays as the fallback for anyone not yet asked on this phone (`push.staff_notices.v1`) | two wording versions for one purpose. **Spec FR-025 names only the Teams-tab ask: the coordinator updates it.** |
| D18 | Push body | still constant text with no names, but chosen per kind from a fixed list (`STAFF_PUSH_BODIES`; others keep "You have a new update."); `dispatch_claim` returns the kind | the lock screen now says what kind of staff event happened (risk R11; ADR 0008 amended) |

## Architecture

### Components and data flow (additions to 005's diagram)

```
Phone (apps/mobile)
  (tabs)/_layout ─ me.admin.orgCount > 0 → Admin tab;  me.teams.count > 0 → Teams tab (after Kids)
  admin/[orgId] (OrgPage) ─ cards by OrgDetail.permissions ─ Staff row ─▶ admin/[orgId]/staff (StaffPage: By role | By team)
        StaffPage ─ person row ─▶ staff/[adultId] (StaffMemberPage) ─ Remove from staff ─▶ dismissTo StaffPage
                  ─ Invite staff ─▶ staff/invite (step 1: roles from GET /v1/roles)
                                     ├─ org-scoped role ─▶ admin/[orgId]/invite?roleKey= (002 form) 
                                     └─ team-scoped role ─▶ staff/invite/[roleKey] (step 2) ─ Create ─▶ share sheet ─▶ dismissTo opener
  …/divisions/[divisionId] (DivisionPage) ─ team row ─▶ …/teams/[teamId] (TeamPage, K1)
        TeamPage ─ Add a coach ─▶ …/teams/[teamId]/add-staff?roleKey= (StaffPicker) ─ Invite a new coach ─▶ staff/invite/[roleKey]?teamId=
                 ─ coach row ─▶ CoachSheet (modal) ─ Make head / Remove from this team / See all ─▶ staff/[adultId]
                 ─ Edit team ─▶ …/teams/[teamId]/edit (005 TeamForm | TeamView, moved)
  (tabs)/teams (MyTeams) ─ team row ─▶ (tabs)/teams/[teamId] (CoachTeamPage) ─ Step down ─▶ dismissTo MyTeams
apps/api
  queries/authz.ts: requirePermission / requireAdminArea / permissionsIn  (used by every admin route)
  routes/staff.ts ─▶ queries/staff.ts ─▶ select app.assign_staff | set_staff_position | unassign_staff | remove_staff
  routes/coach.ts ─▶ queries/coach.ts ─▶ select * from app.my_coached_teams() / app.my_team_people($team) / app.step_down
  routes/admin.ts (invites: roleKey/teamId/position/id; confirm body) · queries/admin.ts (admin-role filters, permissions, staff summary, staffParts)
  queries/seasons.ts getSeasonDetail ─▶ + Team.staff (assignments + open invites), can flags with permissions
Postgres: app.permission/role/role_permission, app.team_assignment, admin_invite(+team_id, position), authz.* permission functions,
          app.require_permission, staff commands, coach reads, ops.define_role/retire_role
packages/domain/staff.ts: pickStaffSeason, withArticle, positionPhrase, staffRowText, personRolesLine, personTeamsLine,
                          teamsWithout, myTeamCaption, removeFromStaffMessage
```

### Flow: invite a coach (US1)

1. **Opening step 1.** Staff page **Invite staff** → `staff/invite` (step 1). Focus is on "What will they do?". The rows are `roles.filter(r => r.invitable && !r.retired)` in `sortOrder`, each a `RadioOption` with label and description from the role. **Next** is enabled once one is chosen. **Cancel** closes without asking: `router.back()`.
2. **Next.** An org-scoped role (`scope === "org"`) pushes `admin/[orgId]/invite` with `roleKey`. 002's form is unchanged except that it sends `roleKey`. A team-scoped role pushes `staff/invite/[roleKey]` with `seasonId` (the Staff page's season) and `origin = "staff"`.
3. **Step 2** (`StaffInviteForm`).
   - `inviteId = randomUUID()` on mount. Focus is on the name field, keyboard up.
   - **Fields**: name, the contact kind and contact (002's components), Season (SI-18, hidden when `teamId` is preset), Team (a `RadioGroup` per division in `compareDivisions` order; each option is the team name with a caption of its current staff in that role, or "No coach"), **As** (`RadioGroup` of `role.positions.head` / `.assistant`; hidden when the role has no positions).
   - **Head disabled**: Head is disabled when the chosen team's `staff` has an active head or an open head invite in this role. The reason shows beneath it: "Luis Ortega is head coach" / "Ashley Moore is invited as head coach".
   - **Team full**: a team at the limit (`staff` in role ≥ 6) is shown disabled with "Full (6 coaches)".
   - **Back** returns to step 1 with what was typed kept (the stack keeps the screen). **Cancel** uses `useDiscardGuard(dirty, { title: "Discard this invite?", message: "What you entered hasn't been saved." })`.
4. **Create invite link** → `POST …/invites { id: inviteId, inviteeName, contact, roleKey, teamId, position }`.
   - `201`: `await Share.share({ message })`, then invalidate `staff` and the team's season, set the `leaving` ref, and `router.dismissTo` the opener (Staff page, or the team page when `origin = "team"`). The opener announces "Invited Ashley Moore." and shows the pending row.
   - `200` replay: `adminApi.reshare(inviteId)`, then the same as `201` with the reshared message (SI-10).
   - `409 position_taken` or `team_staff_limit`: refetch the season; the form shows the reason under the team or As field; nothing typed is lost.
   - `409 role_retired`: `staff-invite-error` "Coach is no longer offered." and **Back** to step 1, which refetches roles.
   - `410` + `fields.teamId`: "That team was removed. Choose again."; the season refetches.
   - `staff_limit`: `staff-invite-error` "An organization can have up to 100 staff and pending staff invites."
   - Offline: 001's banner with Retry, which sends the same `id`.
5. **From a team page**: **Add a coach** → picker → **Invite a new coach** → `staff/invite/[roleKey]?teamId&seasonId&origin=team`. Step 1 is skipped and the team is preset (US1-3).
6. **Accepting** (`app/admin-invite/accept.tsx`, changed): the valid state shows:
   - "Dana invited you" (002);
   - org and league;
   - the role line: for team roles `"${role.label}: ${positionLabel.toLowerCase()} of ${team.name} (${team.seasonName})"`, otherwise 002's line;
   - the MFA line: "No second sign-in step is needed." when `!role.needsMfa`, otherwise 002's line.

   The new state `already_on_team` shows "You're already on 3rd–4th White" / "Nothing changed. You can find it under Teams."
7. **Confirming** (`admin/[orgId]/confirm/[inviteId].tsx`, changed): the sentence names role, team and position: "Ashley Moore will join as head coach of 3rd–4th White (Fall 2027)."
   - **Team not usable**: "3rd–4th White was archived. Ashley Moore will join with no team."
   - **Head taken**: `position.available === false` shows "Luis Ortega is now head coach of 3rd–4th White." with **Confirm as assistant** (`POST …/confirm { position: "assistant" }`) and **That's not who I invited**.
   - **Confirm returns `409 position_taken`** (taken between load and tap): refetch, which shows the head-taken state.
   - **`409 already_on_team`**: "Ashley Moore is already on 3rd–4th White." with reject only (SI-11).
   - **`409 role_retired`**: "Coach is no longer offered." with reject only.
   - After confirm: 002's behaviour (back to the org page), plus `staff` and season invalidation.

### Flow: the team page, picker and sheet (US2)

- **Team page** (`TeamPage`, `…/teams/[teamId]/index.tsx`) reads `useSeason(orgId, seasonId)` and finds the team by id.
  - **Heading and lines**: the heading (focus `team-page-heading`), `divisionLimitsLine` (005) and the season line.
  - **Staff cards**: one card per team-scoped role that is invitable-and-not-retired **or** has entries on this team (in `sortOrder`). The title is `role.pluralLabel` ("Coaches"); rows are `team.staff` for that role (head, assistants by name, invites). With none: "No coach yet" (`No ${label.toLowerCase()} yet`).
  - **Add a coach** shows when `team.can.addStaff` and the role isn't retired and fewer than `limits.maxStaffPerTeam` entries exist. At the limit: "A team can have up to 6 coaches, pending invites included."
  - **Roster placeholder** (dashed card): "Players appear here once registration is built."
  - **Edit team** when `season` isn't archived.
  - An archived team or archived season shows no Add, and rows open no sheet (SI-14).
- **Picker** (`…/add-staff?roleKey=`). `assignmentId = randomUUID()` on mount.
  - **Data**: `useStaffPage(orgId, seasonId)` (the team's season).
  - **Layout**: the title is `Add ${withArticle(label.toLowerCase())}` (focus); first row **Invite a new coach**; then `people` by first and last name. Each row's caption is `personTeamsLine(person, roles)` ("Head coach, 3rd–4th Gold"; "Admin"; "Coach · no team this season", per the Wording table).
  - **Rows not pickable**: people already on this team in this role, with the caption "Already on this team".
  - **Picking**:
    - Picking a person on a positional role opens the position step: a `RadioGroup` "As" (Head disabled when taken, with the reason) and **Add**.
    - On a role without positions, the pick goes straight to **Add**.
  - **Add** → `POST …/staff { id, adultId, roleKey, position }`:
    - `201`/`200`: `cache.changed(season)`, invalidate `staff`, `postTeamNotice(teamId, "Added Ray Dawson as head coach.")`, `announce`, `router.back()`. Focus returns to the role card's heading (`useReturnFocus` fallback).
    - `position_taken`: refetch; the position step shows the reason.
    - `already_on_team`: refetch; the row is disabled.
    - `410` + `fields.adultId`: "Ray Dawson is no longer on staff."; the list refreshes.
    - `team_staff_limit` / `staff_limit` / `role_retired`: `staff-picker-error` with the message.
    - Offline: Retry with the same `id`.
- **Coach-on-team sheet** (`CoachSheet`, modal, `accessibilityViewIsModal`; 002's `InviteRowActions` pattern).
  - The title is "Kendra Price, 3rd–4th Navy" (focus).
  - **Make head coach**, or **Make assistant** when the person is head (positional roles only).
  - **Remove from this team**, **See all of Kendra's teams** and **Close**.
  - **Make head coach** when another head exists asks the swap question in a `ConfirmDialog`. Then `POST …/position { expectedVersion, position: "head", expectedHeadAssignmentId: <the head shown or null> }`. Notice: "Kendra Price is now head coach."
  - **Remove from this team** confirms "Remove Kendra Price from 3rd–4th Navy?" / "Kendra Price stays on staff." / **Remove**. Notice: "Removed Kendra Price from this team."
  - Every write: `cache.changed`, invalidate `staff`, close the sheet, focus the role card heading (the row may be gone).
  - `409 edit_conflict`: the sheet shows `staff-sheet-conflict` (004's `conflictText`: "Marcus Lee changed this a moment ago. Here's what's saved now.") and re-renders from `current`.
  - `410`: "Kendra Price is no longer on this team." and the sheet closes.
- **Pending invite row** on the team page or Staff page: 002's `InviteRowActions` (Share again, Revoke). Its title line adds the team and position.

### Flow: remove from staff (US2-5, US2-6)

- **Staff member page** (`StaffMemberPage`, `staff/[adultId].tsx`), from `GET …/people/{adultId}`.
  - Name heading (focus).
  - `personRolesLine` ("Admin · Coach": role labels in `sortOrder`).
  - Seasons (non-archived), each with rows "3rd–4th Gold · Head coach". A row opens that team page.
  - **Remove from staff** when `can.removeFromStaff`.
- **Remove from staff**:
  - **Confirm** (SI-20): "Remove Ray Dawson from staff?" / `removeFromStaffMessage` / **Remove**.
  - **Request**: `POST …/memberships/{membershipId}/remove-from-staff { expectedAssignmentIds }`. The membership is the person's single non-admin membership; with several (006b) it is the first by `sortOrder`, and 006b revisits this.
  - **`204`**: set `leaving`, `router.dismissTo` the Staff page, invalidate the org prefix, and announce "Removed Ray Dawson from staff." through `postStaffNotice`.
  - **`409 edit_conflict`**: refetch the person; the dialog reopens with the new list.
  - **`410`**: "Ray Dawson is no longer on staff." and `dismissTo` the Staff page.

### Flow: Staff page (US4) and the org page row

- **Org page** (`OrgPage`, changed). Each card shows only with its permission:
  - SeasonsCard: `season_setup.read`;
  - AdminsCard: `staff.read`;
  - ActivityCard: `activity.read`;
  - backup-admin card: `staff.manage`.

  The new **Staff row** (`org-staff-row`, below the Admins card) shows when `org.staff !== null`, with the text from `staffRowText(org.staff, roles)` (Wording). Tapping it opens `admin/[orgId]/staff`.
- **Staff page** (`StaffPage`):
  - **Data**: `useStaffPage(orgId, seasonId)` and `useSeason(orgId, page.seasonId)`.
  - **Top**: the "Staff" heading (focus), a season choice (a `RadioGroup` in a collapsible "Season: Fall 2027" row; `staff-season-choice`), a `By role` / `By team` segmented `RadioGroup` (starts on By role), and **Invite staff** when `can.invite`.
  - **By role**: one section per non-admin role that is held or invitable (`pluralLabel`). Each person is listed once with `staffRowText`: "Head coach, 3rd–4th Gold and 5th Navy", "· also an admin" when they hold an admin role, "Coach · no team this season". Pending invites read "Ashley Moore · invite pending" with team and position.
  - **Gaps card** (SI-17): "Teams without a coach", listing `teamsWithout(season, roleKey)`, or "Every team has a coach."
  - **By team**: per division (`compareDivisions`), each active team with its staff, or "No coach" with **Add a coach**, which opens the picker.
  - **No season**: "No seasons yet" and no team sections (FR-015).
  - **Taps**: a person row opens `staff/[adultId]`; an invite row opens `InviteRowActions` (or the confirm screen when awaiting confirmation, as 002).

### Flow: coach's Teams tab (US3)

- **Tab bar** (`(tabs)/_layout.tsx`): `TABS` becomes kids, teams, activity, account, admin. `teams` gets `href: null` unless `me.teams.count > 0`. If `teams` is focused when it becomes hidden, `router.replace("/(tabs)/kids")` (spec Navigation). The `teams` tab's `tabPress` listener is the default (pop to root, `useScrollToTop`).
- **MyTeams** (`(tabs)/teams/index.tsx`), from `useMyTeams()`.
  - The "My teams" heading (focus).
  - Org headings only when `orgs.length > 1`.
  - Per season: "Fall 2027 · In season" ("Upcoming" or "Ended" from `SeasonStatus`).
  - Rows: team name, caption `myTeamCaption(row)` ("Head coach · with Kendra Price").
  - **Empty**, all orgs without teams (SI-16): "You're not on a team right now. An admin of Boerne Youth Chargers can add you to one." With several orgs: "An admin of your club can add you to one."
  - The `teamsNotice` store shows "You stepped down from 3rd–4th Navy." once, as a polite live region.
  - `useRefreshOnFocus`.
- **CoachTeamPage** (`(tabs)/teams/[teamId].tsx`), from `useMyTeam(teamId)`.
  - The heading (focus), the division line, and the season line `"Fall 2027 · Aug 1 – Nov 12, 2027 · In season"`.
  - **Coaches card**: one row per staff entry, `"Luis Ortega (you) · Head coach"`.
  - **Org contacts card** titled "Admins": names only.
  - The dashed roster placeholder.
  - **Step down from this team** → `ConfirmDialog` "Step down from 3rd–4th Navy?" / "You stay on staff at Boerne Youth Chargers. An admin can add you back." / **Step down** → `POST /v1/teams/{teamId}/step-down { assignmentId, expectedVersion }`.
    - `200`: `queryClient.setQueryData(myTeams, response)`, `postTeamsNotice(...)`, `announce`, `router.dismissTo("/(tabs)/teams")`. `me` is not refetched (SI-16).
    - `409`: refetch and the banner "Your place on this team changed. Here's what's current."
    - `404`: "Gone" below.
- **Gone** (`404` on load or refetch): refetch `myTeams`.
  - The org now has no teams for me → announce "You're no longer a coach of 3rd–4th Navy." (role label lowercased).
  - Otherwise → "You're no longer on this team."
  - Then `dismissTo` the Teams root. If `me.teams.count` becomes 0 on the next `me` load, the tab hides and the app lands on Kids.

### Flow: staff notices and the alerts ask (user decision Q2)

- **Writing**: each command in data-model §3.8's table calls `app.notify_staff` in its own transaction, so a notice exists exactly when the change committed. The API kicks the dispatcher after these routes, as after 002's invite routes (`deps.kickDispatcher()`).
- **Reading**: the coach's Activity tab lists them through 001's `GET /v1/notices` with the sentences in contracts "Staff notices". Tapping one opens 001's notice detail; its **Open** action follows the target (`my_team` → `(tabs)/teams/[teamId]`, `my_teams` → `(tabs)/teams`). Without a target, there is no Open button.
- **The ask on acceptance** (D19): in `app/admin-invite/accept.tsx`, when `accept` returns `awaiting_confirmation`, the invite's `role.isAdmin` is false (the lookup's `role` gains `isAdmin`, contracts), push is available and `ADULT_KEYS.staffPushPromptAnswered` isn't set for this adult, the screen shows `StaffNotificationsPrompt variant="invite"` (focus on its heading "Want a heads-up when an admin confirms you?") before 002's waiting state. **Turn on alerts** records `staff_notices` with `push.staff_notices.invite.v1` after the OS permission; **Not now** records `false`; either marks it answered and shows the waiting state. So the `staff_confirmed` push can go out.
- **The fallback ask**: `(tabs)/teams/_layout.tsx` wraps the Teams stack in `TeamsGate`. On first render it reads `ADULT_KEYS.staffPushPromptAnswered` for the signed-in adult. If unanswered and push is available, it shows `StaffNotificationsPrompt variant="teams"` in place of the stack: the 002 `AdminNotificationsPrompt` pattern, focus on its heading, **Turn on alerts** (OS permission, then `recordStaffNoticesConsent(true)`; an OS "no" is recorded as a no) and **Not now** (`recordStaffNoticesConsent(false)`). Either answer marks it answered and shows the stack (Teams root, focus on "My teams"). Asked once per adult per phone, here or on the acceptance screen, whichever comes first.
- **Admin and coach (Marcus)**: the Admin gate asks for `admin_notices`, the Teams gate for `staff_notices`; each is recorded and turned off separately.
- **Account**: a new switch "Team notifications on this phone" (`account-staff-notifications-switch`, hint "Alerts when an admin adds you to a team, changes your position or removes you. They never include names.") while `me.teams.memberOrgCount > 0`, wired like 002's admin switch.
- **Remaining gap** (risk R12, mitigated by D19): an admin picked as a coach (SI-19), or someone who accepted on another phone, hasn't been asked on this phone when the first event happens, so that one push is skipped (`skipped_no_consent`); the in-app notice is there, and the Teams-tab fallback asks before the next.

### Conflicts and gone (admin side)

- `409 edit_conflict` on a sheet write: above. On `remove-from-staff`: the person refetches.
- `410` on a team route: 005's handling. The team is missing → "This team was removed.", then `back()` to the division page, or `dismissTo` the season page when the division is gone too.
- The team page opened while the team is deleted: `useTeam` sees it missing and does as above (005 R11 pattern).
- `404` → 002's `handleOrgGone` (the caller lost the permission). `403 mfa_required` → 002's gate.

### Navigation and focus (the spec table is binding; implementation notes)

| View | Route file | Open focus | On return |
|---|---|---|---|
| Org page (changed) | `admin/[orgId]/index.tsx` (unchanged file) | 002 | 002; `useReturnFocus` remembers `org-staff-row` |
| Staff page | `admin/[orgId]/staff/index.tsx` | `staff-heading` | `useReturnFocus`: the opener (person row by adult id, invite row, `staff-invite`, a By team "Add a coach"), else `staff-heading` |
| Staff member page | `admin/[orgId]/staff/[adultId].tsx` | `staff-member-name` | `useReturnFocus`: the team row opened, else the name |
| Invite step 1 | `admin/[orgId]/staff/invite/index.tsx` | `staff-invite-step1-title` | keeps the selection when returning from step 2 |
| Invite step 2 (team role) | `admin/[orgId]/staff/invite/[roleKey].tsx` | `staff-invite-name`, keyboard | n/a |
| Invite step 2 (org role) | `admin/[orgId]/invite.tsx` (002) | 002 | n/a |
| Team page (admin) | `…/divisions/[divisionId]/teams/[teamId]/index.tsx` | `team-page-heading` | `useReturnFocus`: `team-page-edit` when Edit team opened the view above, else the role card heading `team-staff-heading` |
| Picker | `…/teams/[teamId]/add-staff.tsx` | `staff-picker-title` (Invite a new coach is the first control) | n/a |
| Coach-on-team sheet | modal in `TeamPage` | `staff-sheet-title` | dismiss → that row (`ref` through `ListItem`, 005 R7) |
| Edit team (moved) | `…/teams/[teamId]/edit.tsx` (`git mv` of 005's `[teamId].tsx`) | 005 | save and archive → `back()` to the team page; delete → `dismissTo` the division page with "Deleted …" (SI-14) |
| Teams root | `(tabs)/teams/index.tsx` | `my-teams-heading` | `useReturnFocus`: the team row opened; the notice when showing |
| Coach team page | `(tabs)/teams/[teamId].tsx` | `coach-team-heading` | n/a |
| Invite acceptance (changed) | `app/admin-invite/accept.tsx` | 002 | 002 |

**Writes**:
- picker Add, position change, Remove from this team → `back()` or close the sheet, with the notice and announcement on the team page;
- Create invite link → `dismissTo` the opener;
- Remove from staff → `dismissTo` the Staff page;
- Step down → `dismissTo` the Teams root.

**Teams tab, other tabs, losing access, unsaved forms**:
- `leaveViaTab` (002) is extended to the `teams` tab's `tabPress` for symmetry (no Teams forms exist, so it is a no-op today).
- Step 2's discard guard follows 004's `useDiscardGuard`: tab taps leave without asking.

### Wording

Single owners:
- `apps/mobile/src/features/staff/wording.ts` and `features/coach/wording.ts`;
- the domain helpers in `packages/domain/src/staff.ts`.

Role words come from `RoleDefinition`. Examples use Coach.

| Key | Text |
|---|---|
| `staffRowText(summary, roles)` (domain) | "Staff · 5 coaches, 3 teams without a coach" · "Staff · 5 coaches, every team has one" · "Staff · 1 coach, 1 team without a coach" · "Staff · No coaches yet" · "Staff · No seasons yet" |
| `withArticle(word)` (domain) | "a coach" · "an assistant" (first letter a/e/i/o/u → "an") |
| `positionPhrase(role, position)` (domain) | "head coach" · "assistant" · (no positions) "team manager" |
| `personRolesLine(memberships, roles)` (domain) | "Coach" · "Admin · Coach" |
| `personTeamsLine(person, roles)` (domain) | "Head coach, 3rd–4th Gold and 5th Navy" · "Head coach, 3rd–4th Gold · Assistant, 5th Navy" · "Coach · no team this season" · "Admin" (admins without a team role) |
| `myTeamCaption(row)` (domain) | "Head coach · with Kendra Price" · "Assistant · with Luis Ortega and Ray Dawson" · "Head coach" |
| `removeFromStaffMessage(name, teams)` (domain) | "Ray Dawson comes off 3rd–4th Gold and 5th Navy." · "Ray Dawson isn't on a team right now." |
| `STAFF.title` / `.invite` / `.byRole` / `.byTeam` / `.season(name)` | "Staff" / "Invite staff" / "By role" / "By team" / "Season: Fall 2027" |
| `STAFF.alsoAdmin` / `.invitePending` / `.noTeam(label)` | "also an admin" / "invite pending" / "Coach · no team this season" |
| `STAFF.gapsTitle(label)` / `.gapsNone(label)` / `.noStaff(label)` | "Teams without a coach" / "Every team has a coach." / "No coach" |
| `STAFF.noSeasons` | "No seasons yet" |
| `INVITE_STEP1.title` / `.next` / `.cancel` | "What will they do?" / "Next" / "Cancel" |
| `INVITE_STEP2.title(label)` | "Invite a coach" |
| `INVITE_STEP2.name` / `.season` / `.team` / `.as` / `.create` | "Their name" / "Season" / "Team" / "As" / "Create invite link" (contact fields are 002's) |
| `INVITE_STEP2.headTaken(name, label)` / `.headInvited(name, label)` / `.teamFull(n, plural)` | "Luis Ortega is head coach" / "Ashley Moore is invited as head coach" / "Full (6 coaches)" |
| `INVITE_STEP2.teamGone` / `.retired(label)` / `.staffLimit` | "That team was removed. Choose again." / "Coach is no longer offered." / "An organization can have up to 100 staff and pending staff invites." |
| `DISCARD_INVITE` | "Discard this invite?" / "What you entered hasn't been saved." |
| `NOTICE.invited(name)` | "Invited Ashley Moore." |
| `TEAM_PAGE.addStaff(label)` / `.inviteNew(label)` / `.noStaff(label)` / `.limit(n, plural)` | "Add a coach" / "Invite a new coach" / "No coach yet" / "A team can have up to 6 coaches, pending invites included." |
| `TEAM_PAGE.roster` / `.edit` | "Players appear here once registration is built." / "Edit team" |
| `TEAM_PAGE.row(name, position)` / `.pendingRow(name, position)` | "Luis Ortega · Head coach" / "Ashley Moore · Head coach · invite pending" |
| `PICKER.title(label)` / `.already` / `.as` / `.add` / `.gone(name)` | "Add a coach" / "Already on this team" / "As" / "Add" / "Ray Dawson is no longer on staff." |
| `SHEET.title(name, team)` / `.makeHead(head)` / `.makeAssistant(assistant)` / `.remove` / `.seeAll(first)` / `.close` | "Kendra Price, 3rd–4th Navy" / "Make head coach" / "Make assistant" / "Remove from this team" / "See all of Kendra's teams" / "Close" |
| `SHEET.swapTitle(head, name, team)` | "Luis Ortega is head coach. Make Kendra Price head coach and Luis an assistant?" (spec US2-4: the head's first name in the second clause) / button "Make head coach" |
| `SHEET.removeTitle(name, team)` / `.removeMessage(name)` | "Remove Kendra Price from 3rd–4th Navy?" / "Kendra Price stays on staff." / button "Remove" |
| `NOTICE.added(name, phrase)` / `.madeHead(name, phrase)` / `.removedFromTeam(name)` | "Added Ray Dawson as head coach." / "Kendra Price is now head coach." / "Removed Kendra Price from this team." |
| `NOTICE.removedFromStaff(name)` | "Removed Ray Dawson from staff." |
| `MEMBER.remove` / `.removeTitle(name)` / `.removeConfirm` | "Remove from staff" / "Remove Ray Dawson from staff?" / "Remove" |
| `DELETE_REFUSED.title(team, plural)` / `.message(team, plural)` / `.ok` | "3rd–4th Navy still has coaches" / "Remove 3rd–4th Navy's coaches first, or archive it." / "OK" |
| `MY_TEAMS.title` / `.empty(org)` / `.emptyMany` | "My teams" / "You're not on a team right now. An admin of Boerne Youth Chargers can add you to one." / "You're not on a team right now. An admin of your club can add you to one." |
| `MY_TEAMS.seasonLine(name, status)` | "Fall 2027 · In season" · "· Upcoming" · "· Ended" |
| `COACH_TEAM.you` / `.coaches(plural)` / `.admins` / `.roster` | "(you)" / "Coaches" / "Admins" / "Players appear here once registration is built." |
| `COACH_TEAM.stepDown` / `.stepDownTitle(team)` / `.stepDownMessage(org)` / `.stepDownConfirm` | "Step down from this team" / "Step down from 3rd–4th Navy?" / "You stay on staff at Boerne Youth Chargers. An admin can add you back." / "Step down" |
| `COACH_TEAM.steppedDown(team)` / `.gone` / `.goneLast(label, team)` / `.changed` | "You stepped down from 3rd–4th Navy." / "You're no longer on this team." / "You're no longer a coach of 3rd–4th Navy." / "Your place on this team changed. Here's what's current." |
| `ACCEPT.roleLine(label, phrase, team, season)` / `.noSecondStep` | "Coach: head coach of 3rd–4th White (Fall 2027)" / "No second sign-in step is needed." |
| `INVITE_ALERTS_PROMPT.title` / `.body` | "Want a heads-up when an admin confirms you?" / "We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you. Alerts never include names or team names. You can turn them off in Account." (buttons as below; wording version `push.staff_notices.invite.v1`) |
| `TEAMS_PROMPT.title` / `.body` / `.allow` / `.notNow` | "Get alerts about your teams?" / "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you. Alerts never include names or team names. You can turn them off in Account." / "Turn on alerts" / "Not now" (wording version `push.staff_notices.v1`) |
| `ACCOUNT.staffNotices` / hint | "Team notifications on this phone" / "Alerts when an admin adds you to a team, changes your position or removes you. They never include names." |
| staff notice sentences (`noticeText.ts`) | contracts "Staff notices" (e.g. "Dana Whitfield added you as head coach of 5th Navy (Fall 2027).", "You're now an assistant on 3rd–4th Navy (Fall 2027).") |
| `ACCEPT.alreadyOnTeam(team)` / body | "You're already on 3rd–4th White" / "Nothing changed. You can find it under Teams." |
| `CONFIRM.willJoin(name, phrase, team, season)` / `.noTeam(team, name)` | "Ashley Moore will join as head coach of 3rd–4th White (Fall 2027)." / "3rd–4th White was archived. Ashley Moore will join with no team." |
| `CONFIRM.headTaken(head, team)` / `.asAssistant` / `.alreadyOnTeam(name, team)` | "Luis Ortega is now head coach of 3rd–4th White." / "Confirm as assistant" / "Ashley Moore is already on 3rd–4th White." |

## Project Structure

### Documentation (this feature)

```text
specs/006-staff-roles/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/api.md
├── checklists/requirements.md
├── verification/            # stage 6: rls-cost.md, timings.md (once runs resume), a11y notes, e2e-unrun.md
└── tasks.md                 # /speckit-tasks
docs/adr/0015-roles-and-permissions-as-data.md (new) · 0010 (amended, Accepted) · 0011 (Accepted)
```

### Source code: files per lane (a lane edits only its files)

**Lane C (contracts + domain)**:
```text
packages/contracts/src/api/staff.ts (new)          # PERMISSION_KEYS, PermissionKey, TeamPosition, RoleScope, RoleDefinition, RolesResponse,
                                                    #   TeamStaffEntry, StaffQuery/Season/Assignment/Person/InviteRow/Page, StaffMember,
                                                    #   StaffSummary, StaffAssignRequest, StaffPositionRequest, RemoveFromStaffRequest,
                                                    #   StaffAssignmentParams, PersonParams, MyTeamRow, MyTeamsResponse, CoachTeamDetail,
                                                    #   CoachSeason, StepDownRequest, CoachTeamParams
packages/contracts/src/api/{admin,seasons,account,notices,index}.ts   # contracts/api.md edits
packages/contracts/src/errors.ts                   # SM031–SM038, six API codes, staffCount
packages/contracts/src/push.ts                     # STAFF_PUSH_BODIES, PUSH_BODIES, pushBodyFor; PushMessage.body enum
packages/contracts/src/api/notices.ts              # six staff kinds, params, NoticeTarget my_team / my_teams; consent purpose staff_notices
packages/contracts/test/{api,errors,staff}.test.ts # pinned lengths and fixtures
packages/domain/src/staff.ts (new) + test/staff.test.ts      # pickStaffSeason, withArticle, positionPhrase, staffRowText, personRolesLine,
                                                    #   personTeamsLine, teamsWithout, myTeamCaption, removeFromStaffMessage, STAFF_LIMITS
packages/domain/src/orgActivity.ts (+ test)        # staff sentences; R-noun for 002 invite sentences; OrgActivityItemInput.staff
packages/domain/src/index.ts
```

**Lane DB**:
```text
supabase/migrations/20261202000036_36_enums_006.sql … 20261202000046_46_drop_role_checks.sql    (data-model §10)
supabase/tests/database/00001_helpers.sql           # tests.seed_staff(), personas luis/kendra/ray/cody/rex, tests.make_admin_invite (new
                                                    #   signature), tests.assignment_id(), tests.make_coach_invite(), matrix rows 27–30
supabase/tests/database/010_catalog_guards.sql      # pinned lists (plan "Pinned lists")
supabase/tests/database/024_role_invariants.sql (new)    # FR-004 trigger + pin, SI-3, key immutable, delete restrict, seed exact, enum = rows
supabase/tests/database/025_staff_invariants.sql (new)   # one head (both tables), once per team, limit 6 incl. invites, team-scope only,
                                                         #   active membership only, freeze + left_staff exception, ended final, membership-end
                                                         #   backstop, version bump, retired role on insert, invite shape, audit required
supabase/tests/database/037_permission_gate.sql (new)    # every command x caller state (table-driven); catalog: each command's gate literal;
                                                         #   no policy/authz body contains a role key; dropped functions absent
supabase/tests/database/038_coach_isolation.sql (new)    # SC-004 named checks
supabase/tests/database/039_role_as_data.sql (new)       # SC-005, FR-006
supabase/tests/database/044_audit_006.sql (new)          # FR-020/021, SC-006
supabase/tests/database/069_commands_staff.sql (new)     # data-model §7.3 rules, order of refusals, replays, confirm edges, delete_team
supabase/tests/database/071_staff_notices.sql (new)      # notice fan-out per command, params, team_id, purpose mapping, consent wording, dispatch_claim
supabase/tests/database/{021,030,031,032,033,034,035,036,042,043,056,057,059,062}*.sql   # pinned names and counts
```

**Lane API**:
```text
apps/api/src/db/queries/authz.ts (new)              # requirePermission, requireAdminArea, permissionsIn
apps/api/src/db/queries/staff.ts (new)              # roles, staffPage, person, assign, position, unassign, removeFromStaff, staffSummary,
                                                    #   teamStaff (for getSeasonDetail), requireAssignmentOnTeam
apps/api/src/db/queries/coach.ts (new)              # myTeams, myTeam, stepDown
apps/api/src/routes/staff.ts (new) · routes/coach.ts (new) · app.ts (mount after teamsRoutes)
apps/api/src/routes/{admin,admin-invites,seasons,teams}.ts     # gates; invite body/response; confirm body; share text
apps/api/src/routes/withConflict.ts                 # target "staff"
apps/api/src/db/queries/admin.ts                    # requireOrgAdminMfa removed; admin-role filters; requireAdminMembershipInOrg; OrgDetail
                                                    #   permissions + staff; invite create/lookup/acceptance/confirm; staffParts
apps/api/src/db/queries/{seasons,teams,me,notices}.ts          # Team.staff + can; delete_team refusal; teams.count; admin-area fn
apps/api/src/db/errors.ts · src/middleware/errors.ts           # six codes, staffCount, SM023 details
apps/api/src/push/{build-message,dispatcher}.ts · db/queries/notices.ts · routes/{notices,consent route}.ts   # body by kind; targets; purpose
apps/api/test/unit/{db-errors,log-redaction}.test.ts
apps/api/test/integration/{staff-invite,staff-assign,staff-position,staff-race,staff-remove,staff-page,staff-events,
                           coach-teams,coach-isolation,role-as-data,me-teams}.test.ts (new)
apps/api/test/integration/{sc005-admin-gate,org-isolation,admin-*,teams-edit,teams-events}.test.ts · _util.ts   # changed
```

**Lane MOBILE**:
```text
apps/mobile/src/api/{keys,client}.ts                                   # keys; ApiError.staffCount
apps/mobile/src/features/staff/{staffApi,wording,useStaff,staffNotice,teamNotice,useRoles}.ts (new)
apps/mobile/src/features/staff/{StaffPage,StaffMemberPage,InviteStep1,StaffInviteForm,TeamPage,StaffCard,StaffPicker,CoachSheet,
                               DeleteRefused}.tsx (new)
apps/mobile/src/features/coach/{coachApi,wording,useMyTeams,teamsNotice}.ts · {MyTeams,CoachTeamPage}.tsx (new)
apps/mobile/src/features/admin/{OrgPage,AdminsCard,InviteRowActions,adminApi,useAdminQueries}.tsx|ts    # cards by permission, Staff row,
                                                                                                         #   invite row team line, createInvite
apps/mobile/src/features/teams/{TeamForm,DivisionPage,ArchivedTeams}.tsx                                 # delete refusal + dismissTo; row hrefs
apps/mobile/src/features/notices/noticeText.ts · notice detail target handling                           # role-aware admin notices; staff kinds; my_team targets
apps/mobile/src/features/coach/{TeamsGate,StaffNotificationsPrompt}.tsx (new; one prompt component, variants "invite" and "teams") · src/push/registration.ts · src/auth/secure-storage.ts (ADULT_KEYS) · app/(tabs)/account/index.tsx   # staff_notices
apps/mobile/src/app/(tabs)/_layout.tsx                                                                   # Teams tab
apps/mobile/src/app/(tabs)/teams/{_layout,index,[teamId]}.tsx (new)
apps/mobile/src/app/(tabs)/admin/[orgId]/staff/{index,[adultId]}.tsx · staff/invite/{index,[roleKey]}.tsx (new)
apps/mobile/src/app/(tabs)/admin/[orgId]/invite.tsx · confirm/[inviteId].tsx · app/admin-invite/accept.tsx   # changed
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId].tsx  → git mv → [teamId]/edit.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/{index,add-staff}.tsx (new)
apps/mobile/test/{staff-support.ts (new), admin-fixtures.ts, seasons-support.ts} · test/fake-api/{staff.ts (new), seasons.ts, admin.ts}
apps/mobile/test/screens/{staff-page,staff-member,staff-invite-step1,staff-invite-step2,team-page,staff-picker,coach-sheet,
                          my-teams,coach-team,tabs-teams,teams-notifications-prompt}.test.tsx (new) · test/no-role-keys.test.ts (new)
apps/mobile/test/screens/{admin-org-page,admin-confirm,confirm-acceptance,admin-accept-invite,admin-invite,admin-tabs,
                          team-form,archived-teams,division-page,admin-notices,account,notice-detail}.test.tsx   # changed
```

**Lane E2E**:
```text
e2e/flows/admin-staff-*.yaml, coach-*.yaml, a11y-05-staff-tour.yaml, _lib/{open-team,invite-coach,accept-coach,copy-reshared-link}.yaml (new)
e2e/flows/{a11y-04-teams-tour,admin-teams-edge-limit,admin-teams-nav-01-removed-while-open,admin-teams-us2-01-edit-move,
           admin-teams-us2-02-archive-restore-delete,admin-teams-us2-03-conflict,admin-teams-us4-01-copy}.yaml   # new tap path
e2e/flows/TESTIDS.md                                # "006 Staff and coaches" (Appendix A); 005 section note
e2e/runner/plans-006.ts (new) + plans.ts import · run.ts (MAIN regex gains coach-; SE_SMOKE)
e2e/runner/harness.ts                               # addCoachAs, inviteCoachAs (via API), assignStaffAs, setPositionAs, removeFromStaffAs, coachUser
```

**Structure Decision**: same monorepo, no new package.
- Staff screens get `features/staff`, coach screens `features/coach`, and the API `routes/staff.ts` and `routes/coach.ts`, rather than growing 002/005 files.
- 002 and 005 files change only where the spec moves behaviour: invite fields, acceptance, confirm, the org page, team row navigation, Edit team's delete, and the tab bar.

## Testing strategy

**Tests first** (constitution): each lane writes its tests from this plan, data-model and contracts, tagged `[FR-…]`, `[USn-m]` and `[SC-…]`, failing for the right reason before implementation.

### pgTAP (Docker; DB lane)

`024`, `025` and `069` build their own org (`ops.create_org` + `tests.add_first_admin`/`enroll_mfa`/`pass_mfa`), so they pass before and after T-DB-2 adds the seed.

- **`024_role_invariants`** (FR-001, FR-004, FR-005, FR-006, SC-005 setup):
  - The seed is exact: two roles with their fields, `org_admin` holding all seven permissions, `coach` holding only `own_teams.read`.
  - Every `app.permission_key` label has exactly one `app.permission` row, and `needs_mfa` is false only for `own_teams.read`.
  - `ops.define_role` of a non-MFA role holding `staff.read` → `SM031` at commit (`set constraints all immediate`).
  - A team-scoped role holding `season_setup.read` → `SM031`.
  - `insert` of `treasurer` or `org_admin` with `needs_mfa = false` → `23514` (named pin).
  - Flipping `app.permission.needs_mfa` of `own_teams.read` to true with `coach` still non-MFA → `SM031`.
  - Updating `role.key` → `SM009`; deleting `coach` while memberships exist → `23503`.
  - `role.defined`/`role.changed`/`role.retired` entries: `actor_kind = 'operator'`, `organization_ids` null, payload keys per data-model §7.4; `ops.define_role` with nothing changed writes nothing.
  - `ops.define_role` and `ops.retire_role` are executable by no role except the owner.
- **`025_staff_invariants`** (as owner, commands bypassed):
  - **Head and team limits**:
    - a second active head (same team and role) → `23505`;
    - a head invite while an active head exists → `SM035`, and the other way round;
    - the 7th of a role on a team, counting 2 open invites → `SM034`; a 7th of a *different* role is fine (SI-4).
  - **Assignment shape**:
    - an assignment on an org-scoped membership → `SM038`;
    - on a removed membership → `SM038`;
    - position null on coach → `SM038`;
    - changing `team_id` → `SM009`;
    - re-activating an ended row → `SM038`;
    - deleting an active row → `SM038`.
  - **Freezing**:
    - insert into an archived team → `SM030`; into a team of an archived season → `SM026`;
    - ending with `left_staff` in an archived team passes; ending with `removed` there → `SM030`.
  - **Membership end**: ending a membership with an active assignment → `SM038` at commit.
  - **Retired role**: inserting a membership, invite or assignment in a retired role → `SM036`; updating an existing one passes.
  - **Invite shape**: coach with no team → `SM009`; admin with a team → `SM009`.
  - **Bookkeeping**: version bumps only on `position` or `status`; an unaudited insert → `SM013`.
  - **Org limits**: 100 staff + invites → `SM033`. The 10-admin pool is unaffected by coach rows, and the reverse (F3 regression).
- **`037_permission_gate`** (FR-003, FR-007, FR-008):
  - **Table-driven**: every command in data-model §7.2 and §7.3, aimed at O1, for each caller state:
    - `hal` (control) → none;
    - `hal_stale`, `hal_nocheck` → `SM016` for MFA permissions;
    - `luis` (coach O1) → `SM001` for every admin command;
    - `dana` (O2 admin) → `SM001`;
    - `kim` (removed), `alice` → `SM001`.
  - **Step down**: luis on his own assignment → none, with no MFA check needed (FR-008); `luis` on kendra's assignment → `SM001`; `hal` on luis's → `SM001` (step down is self-service only).
  - **Catalog**:
    - every command's `prosrc` contains `require_permission(` with its permission literal from §7.2;
    - no `pg_policies.qual` in `app`/`audit` contains `org_admin`, `coach`, `treasurer` or `registrar`;
    - no `authz` function body contains a quoted role key;
    - the dropped functions don't exist;
    - `app.membership_role` doesn't exist.
- **`038_coach_isolation`** (SC-004, FR-009). Named checks over O1/O2/O3:
  - **Table reads**: luis reads 0 rows from `league`, `organization`, `admin_invite`, `admin_invite_contact`, `season`, `division`, `team`, `audit.entry` (org entries), `mfa_factor` (others) and `adult` (others). He reads his own `membership` row and 2 `team_assignment` rows; 3rd–4th Gold's rows → 0.
  - **Read functions**:
    - `app.my_coached_teams()` for luis = exactly one row with FR-009's columns, plus no empty-org row;
    - for ray, two orgs in two leagues → 2 rows, no crossing;
    - for cody → one org row with null team columns;
    - for rex (removed) → 0 rows;
    - for ida (admin + coach) → her K–2nd Navy row only.
  - **`app.my_team_people`**:
    - luis on 3rd–4th Navy → luis (is_me), kendra and the O1 admins' names, with no other columns;
    - on 3rd–4th Gold → `SM001`;
    - on an O2 team → `SM001`;
    - kim, a removed admin, isn't listed.
  - **Archived**: an archived team or season drops out of both functions and of `team_assignment` reads for the coach, but not for hal.
  - **Guardian who coaches**: dana-as-guardian reads her household only; luis reads no `child`, `child_sensitive`, `guardianship` or `guardian_invite` rows.
  - **Direct calls with foreign ids**: every staff command by luis → `SM001`; `app.step_down` on another adult's assignment → `SM001`.
- **`039_role_as_data`** (SC-005, US5, FR-006). Inside the test transaction:
  - `ops.define_role('team_manager', 'Team manager', 'Team managers', …, false, 'team', true, null, null, 30, array['own_teams.read'])`;
  - hal invites a persona as team manager of O1 3rd–4th White (no position), the persona accepts, hal confirms;
  - their `my_coached_teams()` and `my_team_people()` equal a coach's shape, with `role_key = 'team_manager'`;
  - the audit payloads carry the label "Team manager";
  - **zero policies or functions changed**: `pg_policies` and the `prosrc` of `app`/`authz` functions hashed before and after are equal;
  - `ops.retire_role('team_manager')`: create invite → `SM036`; lookup of a pending one → `invalid`; accept → `SM007`; confirm of an awaiting one → `SM036`; revoke works; the existing holder still reads their team; `assign_staff` in that role → `SM036`; the label stays in old entries.
- **`044_audit_006`** (FR-020/021, SC-006):
  - `tests.audit_delta` = `1/0/<action>` for each command;
  - a swap = 1 entry naming both people;
  - remove from staff with 2 teams = 1 entry with 2 teams;
  - replays and no-ops = 0;
  - payloads per data-model §8;
  - `staff.*` write no notice to admins; the coach concerned gets a `staff_*` notice per FR-025 (tested in `071`);
  - invite events notify admins as 002; the coach invitee gets no `admin_*` subject notice (staff kinds instead, `071`);
  - role entries have null `organization_ids`.
- **`069_commands_staff`**:
  - every rule and code in data-model §7.3, including the order of refusals (stale version on an archived team → `SM022`; retired role + bad position → `SM036`);
  - the confirm edges (head taken → `SM035`, override → assistant with `requestedPosition`; archived team → membership only; reuse of an existing coach membership; already on team → `SM037`);
  - `accept` by someone already on the team → `already_on_team` close;
  - `delete_team` with 1 active → `SM032` detail `'1'`, with 1 open invite → `SM032`, with only ended rows → deleted along with them;
  - `remove_admin` on a coach membership → `SM015`; `remove_staff` on an admin membership → `SM015`; Marcus-style ida: `remove_staff` of her coach membership leaves her admin membership active;
  - **SC-007 (sequential outcomes under the org lock)**: two `set_staff_position` calls with the same `p_expected_head` → the second `SM022`; `assign_staff` head after another head → `SM035`.
- **`071_staff_notices`** (user decision Q2; Principle VII):
  - fan-out, `tests.new_notices()` per command: confirm (team role) → exactly one `staff_confirmed` to the accepter, with `team_id` set (null when the team is archived) and the §3.8 params; `assign_staff` → one `staff_assigned` (also for ida, an admin becoming a coach); a swap → two `staff_position_changed` (target and demoted head) with each one's new `positionLabel`; demote without swap → one; `unassign_staff` → one `staff_unassigned`; `remove_staff` with 2 teams → one `staff_removed`; reject (team role) → one `staff_invite_rejected`; `step_down` → none; accept (team role) → no subject notice; admins get no `staff_*` notice;
  - each notice gets one `push_outbox` row per registration of the recipient (a registered persona);
  - params pass `app.notify_admin`'s allowlist (no ids, no contact);
  - `app.notice_purpose`: every `staff_*` kind → `staff_notices`; `admin_*` unchanged;
  - `app.record_consent_for(…, 'staff_notices', true, …)` records with `'push.staff_notices.v1'` and with `'push.staff_notices.invite.v1'`; any other wording → `SM009`;
  - `app.dispatch_claim`: a staff notice with no consent or only `admin_notices` consent → `skipped_no_consent`; with `staff_notices` granted → leased with `notice_kind`; a later `false` → skipped on the next claim; an admin notice with only `staff_notices` consent → skipped.
- **Updated files**: `00001`, `010`, `021`, `030`–`036`, `042`, `043`, `053` (dispatch_claim result), `055`, `056`, `057`, `059`, `060`, `061`, `062` (plan "Pinned lists").

### API (Vitest; API lane)

- **Unit**:
  - `db-errors`: SM031–SM038 mapping; `SM032` detail → `staffCount`; `SM023` with `adultId` / `teamId`.
  - `log-redaction`: the new routes, with no body values logged.
- **Integration** (local stack, each test its own org):
  - `staff-invite.test.ts` [US1, FR-013, FR-014, FR-022]: create (201) and replay (200, `inviteUrl` null, then reshare gives a link); lookup shows role, team and MFA line; accept; confirm; head-taken confirm → 409 then `{position: "assistant"}`; archived team → no team; `already_on_team` on accept; retired role; `team_staff_limit` at 6 with invites; `staff_limit` at 100 (seeded through SQL as owner).
  - `staff-assign.test.ts` [US2-1/2, FR-017, SI-19]: assign an existing coach; assign an admin (membership created); `already_on_team`; `position_taken`; `410 fields.adultId` after remove from staff; replay.
  - `staff-position.test.ts` [US2-3/4, FR-022]: swap in one call (one activity line); demote; stale version → 409 with `changedBy`; stale `expectedHeadAssignmentId` → 409.
  - `staff-race.test.ts` [SC-007]: 20 rounds. Each round: two admins `Promise.all` "make X head" and "make Y head" with the same expected head; then two "assign A head" / "assign B head" on a team with no head. Exactly one 200 per round; the other is 409 (`edit_conflict` or `position_taken`); `select count(*) … position = 'head' and status = 'active'` = 1 after every round.
  - `staff-remove.test.ts` [US2-5/6]: remove from staff ends all assignments; stale `expectedAssignmentIds` → 409; an admin membership → 409 `not_eligible_target`; the coach's next `GET /v1/teams/{id}` → 404 and `GET /v1/me` → `teams.count` 0 (access ends at once).
  - `staff-page.test.ts` [US4, FR-015]: season choice by the three rules (dates set relative to `org_today`); `people`, `invites` and `limits`; `OrgDetail.staff` row values for the spec's example world (5 coaches, 3 teams without); no season → `seasonId` null.
  - `coach-teams.test.ts` [US3, FR-009, FR-018, FR-019]: `/v1/teams` grouping, status, others; detail shape (no ids of others, admins' names only); step down → membership stays, teams count drops, activity line; archived team drops out.
  - `coach-isolation.test.ts` [SC-004]: every route in `ROUTES` (002/004/005/006 admin routes) as luis → 404; `/v1/teams/{other team}` → 404; `/v1/admin/orgs` → `[]`; `/v1/mfa/enroll` → 403 `not_admin`.
  - `role-as-data.test.ts` [SC-005]: owner connection runs `ops.define_role('team_manager', …)`; the API's roles list shows it; invite, accept and confirm through the API; the manager's `/v1/teams` equals a coach's in shape; the activity shows "Team manager" words; retire → 409 `role_retired` on invite.
  - `staff-events.test.ts` [SC-006]: table-driven, each FR-020 event → exactly one audit entry and the expected `orgActivitySentence`; invite events → admin notices only; staff events → zero notices and zero fake pushes.
  - `me-teams.test.ts` [FR-019, R13]: `teams.count`, `teams.memberOrgCount` and `admin.orgCount` for coach, admin, admin+coach and removed coach.
  - `staff-notices.test.ts` [Q2, Principle VII]: each event through the API → the coach's `GET /v1/notices` shows the sentence's params and target (`my_team` while on the team; `my_teams` after removal from one of two teams; none after removal from staff); the fake push sender gets the kind's constant body and `data` `{v:1, noticeId}` only, never a name; no send without `staff_notices` consent; `POST /v1/consent` false stops the next send; an admin+coach with only `admin_notices` consent gets no staff push; `POST /v1/consent` with a wrong wording → 422; both staff wording versions accepted.
  - `push-message.test.ts` (unit, changed): `PushMessage` accepts each `PUSH_BODIES` entry and nothing else; `pushBodyFor` for every `NOTICE_KINDS` member.
  - **Changed**: `sc005-admin-gate` and `org-isolation` (coach caller; the new routes in `ROUTES`), `admin-*` (`OrgDetail.permissions`/`staff`; Admins card excludes coaches: F4 regression), `teams-edit` (delete with staff → `team_has_staff`).

### Domain unit (Vitest; lane C)

- **`staff.test.ts`**:
  - `pickStaffSeason`: in-dates; between seasons → soonest upcoming; after all → most recent ended; archived excluded; none → null.
  - `withArticle`: "coach" / "assistant" / "umpire".
  - `staffRowText`: the five forms, 1 vs many.
  - `personTeamsLine`: one position, two positions, no team, admin only.
  - `myTeamCaption`: 0, 1 and 2 others.
  - `removeFromStaffMessage`: 0, 1 and 2 teams.
- **`orgActivity.test.ts`**: every sentence in contracts "Org activity"; "You" variants; 002 invite sentences unchanged when `staff` is null; the "R" noun for coach; fallbacks.

### Mobile (jest-expo + RNTL; MOBILE lane)

Each new screen runs with the fake API, in light and dark, at phone and iPad widths, with `expectAccessible()` and initial-focus assertions:
- **`staff-page`**:
  - heading focus; By role sections from role labels; "also an admin"; invite pending; "Coach · no team this season";
  - gaps card and "Every team has a coach.";
  - By team with "No coach" and Add; the season choice refetches;
  - no seasons; person row → member page; invite row → sheet;
  - `useReturnFocus` back to the row;
  - permissions: no Invite without `staff.manage`.
- **`staff-member`**: roles line; seasons; Remove confirm text (SI-20); `204` → `dismissTo` Staff page with notice; 409 → refreshed list; an admin-only person shows no Remove.
- **`staff-invite-step1`**: lists invitable non-retired roles from the fake roles (including a "Team manager" fixture: no app change needed, SC-005); Admin → 002 form with `roleKey`; Cancel without asking.
- **`staff-invite-step2`**:
  - focus with keyboard; season choice; team options with captions;
  - Head disabled with the reason (held and invited); full team;
  - validation; create → Share → `dismissTo` opener;
  - replay → reshare called; `position_taken` → reason shown;
  - retry sends the same `id`; discard guard.
- **`team-page`**:
  - heading focus; lines; Coaches card order (head, assistants, invites); Add hidden at 6;
  - roster placeholder; Edit team → edit route; archived team read-only;
  - notice after picker Add; focus return to the card heading or `team-page-edit`;
  - team deleted while open → "This team was removed."
- **`staff-picker`**: title focus; Invite a new coach first; captions; already-on-team disabled; position step; Add → POST with the `id` (retry same id) → `back()` + notice; errors (`410 adultId`, `position_taken`, limits).
- **`coach-sheet`**: title focus; actions per position; swap dialog wording; POST with `expectedHeadAssignmentId`; conflict banner; remove confirm; dismiss focus returns to the row.
- **`my-teams`**: tab content grouping (one org vs two); season status line; caption; empty state with the org name; notice after step down; row → coach page; return focus.
- **`coach-team`**: lines; "(you)"; admins card names only; step down confirm → POST → `dismissTo` Teams; 404 → the two gone messages by refetched teams; 409 banner.
- **`tabs-teams`**: the Teams tab appears with `teams.count > 0`; order Kids, Teams, Activity, Account (+ Admin); hidden at 0; hidden while focused → Kids.
- **`no-role-keys`**: no `"org_admin"` or `"coach"` string literal in `apps/mobile/src`.
- **`admin-accept-invite`** (D19 additions): Accept on a coach invite → the invite prompt (heading focus) → **Turn on alerts** records `staff_notices` with `push.staff_notices.invite.v1` → waiting state; **Not now** records `false` → waiting state; an admin invite, `already_on_team`, push unavailable, or already answered on this phone → no prompt; after answering here the Teams tab doesn't ask again.
- **`teams-notifications-prompt`**: first Teams open shows the prompt (heading focus) before the stack; **Turn on alerts** → OS permission (mocked) → consent `staff_notices` with `push.staff_notices.v1` → stack; **Not now** → `false` recorded → stack; answered once per adult (a second adult on the phone is asked); push unavailable → no prompt; an admin who answered the admin prompt is still asked here.
- **Changed**:
  - `admin-org-page`: Staff row texts; cards hidden without their permission.
  - `admin-accept-invite`: role line; "No second sign-in step is needed."; `already_on_team`.
  - `admin-confirm` / `confirm-acceptance`: will-join sentence; head taken → Confirm as assistant; no team; already on team.
  - `admin-invite`: sends `roleKey` when given.
  - `admin-tabs`: order.
  - `team-form`: import path `…/[teamId]/edit`; delete with staff → OK-only refusal, no request; delete → `dismissTo` division page.
  - `archived-teams`: row → team page.
  - `division-page`: row → team page; return focus to that row.
  - `admin-notices`: coach-invite sentences; `notice-detail` (or `activity`): each staff kind's sentence and its Open target (`my_team` → coach team page, `my_teams` → Teams root, none → no Open).
  - `account`: the "Team notifications on this phone" switch shows with `teams.memberOrgCount > 0`, records `staff_notices` on/off, and is independent of the admin switch.

### Maestro e2e (written and `e2e:validate`d; **not run**: simulator runs paused 2026-12-01)

| Flow | Covers |
|---|---|
| `admin-staff-us1-01-invite-coach.yaml` | US1-1..7 (step 1, step 2, share, pending row, Share again + Copy link, accept as the second user, confirm), independent test US1, SC-001 |
| `admin-staff-us1-02-head-taken.yaml` | US1-3, US1-4, FR-014 (the harness assigns a head between accept and confirm → Confirm as assistant) |
| `admin-staff-us2-01-assign.yaml` | US2-1, US2-2, SC-002 |
| `admin-staff-us2-02-swap-remove.yaml` | US2-3, US2-4, Remove from this team |
| `admin-staff-us2-03-remove-from-staff.yaml` | US2-5, US2-6; then the coach, signed in on the same phone, loses the team (the harness removes; the flow switches user) |
| `admin-staff-us4-01-staff-page.yaml` | US4-1..4 (org row text, By role, gaps, By team, person row, invite row sheet) |
| `coach-us3-01-teams-tab.yaml` | US3-1..3, SC-003, independent test US3 steps 1–3 |
| `coach-us3-02-step-down.yaml` | US3-4, the empty state (SI-16) |
| `coach-notices-01.yaml` | Q2/D19: a coach invitee who accepts sees "Want a heads-up when an admin confirms you?" (Not now) and Teams then doesn't ask again; the harness assigns the coach to a second team and swaps positions; the coach's Activity shows "Dana Whitfield added you as …" and "You're now …"; Open goes to the coach team page. Push delivery isn't asserted here; the body and consent rules are proven by `staff-notices.test.ts` with the fake sender |
| `admin-staff-edge-delete-refused.yaml` | Edge "Deleting a team" (OK-only refusal); archived team page read-only |
| `admin-staff-nav-01-gone.yaml` | the coach page when removed while open (both messages); the sheet conflict (harness swaps first) |
| `a11y-05-staff-tour.yaml` | SC-008 (dark, largest text): Staff page, member page, both invite steps, team page, picker, sheet, Teams, coach page |

FR-022 retries are covered by `staff-assign`/`staff-invite` integration tests and the jest retry tests (Maestro can't drop a response). SC-007 is covered by `staff-race.test.ts` and `069`.

### 005 tests that change (the new tap path)

| File | Change |
|---|---|
| `e2e/flows/a11y-04-teams-tour.yaml`, `admin-teams-us2-01-edit-move.yaml`, `admin-teams-us2-03-conflict.yaml`, `admin-teams-us4-01-copy.yaml`, `admin-teams-edge-limit.yaml` (×2), `admin-teams-nav-01-removed-while-open.yaml` (×2), `admin-teams-us2-02-archive-restore-delete.yaml` (×2) | After each `tapOn: division-team-row`: `extendedWaitUntil team-page-heading`, then `tapOn: team-page-edit`. After a save or archive the app is back on the **team page**: add `tapOn: "Back"` before division-page assertions. After a delete it is on the division page (unchanged). The archived-list row opens the team page: tap `team-page-edit` to reach `team-restore`. |
| `e2e/flows/TESTIDS.md` | 005 section: "a team row opens the team page (006); Edit team is `team-page-edit`". |
| `apps/mobile/test/screens/team-form.test.tsx` | import from `…/teams/[teamId]/edit`; the delete describe: `dismissTo` the division page; a new case for the `team_has_staff` refusal. |
| `apps/mobile/test/screens/division-page.test.tsx` | row href string unchanged (now the team page); the focus-return case after Edit uses the team page. |
| `apps/mobile/test/screens/archived-teams.test.tsx` | row → team page; Restore reached through `team-page-edit`. |
| `apps/api/test/integration/teams-edit.test.ts` | delete with an active coach → `409 team_has_staff`. |
| unchanged | `admin-teams-us1-01-add`, `us1-02-validation`, `us3-01-remove-division` (they never tap a team row) |

### Acceptance scenario → test location

| Scenario | pgTAP | API integration | Mobile / domain unit | Maestro (unrun) |
|---|---|---|---|---|
| US1-1/2/3 step 1 and 2 | 069 | staff-invite | staff-invite-step1/2 | admin-staff-us1-01 |
| US1-4 head taken | 025, 069 | staff-invite | staff-invite-step2 | admin-staff-us1-02 |
| US1-5/6/7 share, accept, confirm | 069, 044 | staff-invite, staff-events | admin-accept-invite, admin-confirm | admin-staff-us1-01 |
| US1-8 lifecycle as 002 | 056 (changed), 069 | staff-invite | (002 tests) | admin-staff-us1-01 |
| US2-1/2 picker, assign | 069 | staff-assign | staff-picker, team-page | admin-staff-us2-01 |
| US2-3/4 sheet, swap | 025, 069 | staff-position, staff-race | coach-sheet | admin-staff-us2-02 |
| US2-5/6 member page, remove from staff | 069 | staff-remove | staff-member | admin-staff-us2-03 |
| US3-1..4 Teams tab, coach page, step down | 038, 069 | coach-teams, me-teams | my-teams, coach-team, tabs-teams | coach-us3-01/02 |
| US3-5 / FR-009 / SC-004 | 030, 037, 038 | coach-isolation, org-isolation, sc005-admin-gate | none | none |
| US4-1..4 Staff page, org row | none | staff-page | staff-page, admin-org-page, staff.test | admin-staff-us4-01 |
| US5 / SC-005 / FR-006 | 024, 039 | role-as-data | staff-invite-step1 (fixture role), no-role-keys | none (local DB only) |
| FR-004 | 024 | none | none | none |
| FR-007 / FR-008 | 032 (unchanged expectations), 037 | sc005-admin-gate | none | none |
| FR-012 | 025 | staff-invite | none | none |
| FR-020/021 / SC-006 | 044 | staff-events | orgActivity.test | activity lines in us1-01, us2-* |
| SC-007 | 025, 069 | staff-race | none | none |
| SC-008 | none | none | every screen test | a11y-05 |
| Staff notices and `staff_notices` push (Q2, D19) | 071 | staff-notices, push-message | admin-accept-invite, teams-notifications-prompt, account, notice-detail | coach-notices-01, admin-staff-us1-01 |
| Edge cases | 025, 069 | staff-*, teams-edit | team-page, team-form | edge-delete-refused, nav-01 |

## Pinned lists the new names will hit (each owned by one lane)

| Pinned list | File | Lane | Change |
|---|---|---|---|
| `enum_has_labels('app','membership_role', …)` | `010` l.54 | DB | replaced by `has_enum` for `permission_key`, `role_scope`, `team_position`, `assignment_status`, `assignment_end_reason` with their labels, and `hasnt_type('app','membership_role')` |
| `tables_are('app', …)` (22, "twenty-two") | `010` | DB | + `permission`, `role`, `role_permission`, `team_assignment` (26, "twenty-six") |
| RLS-enabled count `'24'` | `010` | DB | `'28'` |
| DML `'0 of 312'` / `'0 of 156'` / service_role `'0 of 26'` / sm_operator `'0 of 130'` (26 relations) | `010` | DB | 30 relations: `'0 of 360'`, `'0 of 180'`, `'0 of 30'`, `'0 of 150'` |
| `pg_tables` `'24'`; matrix coverage `'0/24'` ×2, `'0/120'` | `010` | DB | `'28'`, `'0/28'` ×2, `'0/140'` |
| authz function list and count (15) | `010` | DB | 19: −`my_admin_org_ids`, −`my_admin_org_ids_mfa`, −`my_admin_league_ids_mfa`, −`my_co_admin_adult_ids`, −`is_org_admin`, −`is_org_admin_mfa`; + data-model §5's ten |
| helper lists (`role_requires_mfa`, `require_org_admin`, `require_org_admin_mfa`, …) | `010` ~l.212, ~l.301 | DB | − `require_org_admin`, − `require_org_admin_mfa`; + `require_permission`, `role_is_admin` (granted), trigger functions of §6, `ops.define_role`, `ops.retire_role` |
| "every command exists / authenticated can execute / nothing else" lists | `010` | DB | + `assign_staff`, `set_staff_position`, `unassign_staff`, `remove_staff`, `step_down`, `my_coached_teams`, `my_team_people`; re-signed `create_admin_invite`, `lookup_admin_invite`, `get_admin_acceptance`, `confirm_admin_acceptance` |
| audit action check | migration 37 | DB | migration 31's list + 9 |
| `consent_purpose` / `notice_kind` labels; `app.notice` columns; `dispatch_claim` result columns | `010`, `053`, `060`, `061` | DB | + `staff_notices`; + six `staff_*` kinds; + `notice.team_id`; + `notice_kind` |
| `NOTICE_KINDS` length; `NoticeTarget` members; consent purposes; `PushMessage.body` | `packages/contracts/test/{api,push}.test.ts` | C | + 6 kinds; + `my_team`, `my_teams`; + `staff_notices`; enum of `PUSH_BODIES` |
| `noticeSentence` switch (exhaustive over `NoticeKind`) | `apps/mobile/src/features/notices/noticeText.ts` | MOBILE (2b) | six cases (type error until added) |
| `select plan(N)` | `010` | DB | the lane counts its added/removed assertions and updates N here and in tasks |
| `tests.matrix_tables()` (26 rows); `ext` length 12; `array_fill(…, array[12])`; persona list (21) | `00001` | DB | 30 rows; 16; `array[16]`; 26 personas |
| header "21 personas x 26 relations" (2184 cells) | `030` l.4, l.12, l.86 | DB | 26 × 30 (3120 cells) |
| `authz.is_org_admin` / `is_org_admin_mfa` checks | `030` l.108–116 | DB | rewritten on `authz.holds_permission` / `has_permission` with `'staff.read'` (same truth table) |
| "each command starts with app.require_org_admin_mfa" | `032` ~l.145–156, `033` ~l.120, `035` ~l.104 | DB | `require_permission(` + the permission literal per data-model §7.2 |
| `audit_org_entries` and seed totals | `031`, `032`, `034`, `042`, `043` | DB | + the seed's 15/4/3 (data-model §11), recomputed by hand in T-DB-2 |
| `role = 'org_admin'` reads in assertions | `021` l.73, `056` l.21/147/246, `059` l.93 | DB | the column is text now: the expected strings are unchanged; only `::app.membership_role` casts (if any) go |
| `tests.make_admin_invite` | `00001` | DB | new `app.create_admin_invite` argument order (data-model §7.3) |
| `SM_CODES` length 30; `isSmCode("SM031")` false; `API_ERROR_CODES` length 32 | `packages/contracts/test/errors.test.ts` | C | 38; `SM038` true, `SM039` false; 38 |
| `ORG_AUDIT_ACTIONS` length 32; activity fixtures | `packages/contracts/test/api.test.ts` | C | 38; items gain `staff: null` |
| `MeResponse`, `OrgDetail`, `OrgSummary`, `SeasonDetail` (`Team.staff`, `can.addStaff`, `limits.maxStaffPerTeam`) fixtures | `packages/contracts/test/api.test.ts` | C | new members |
| `ERROR_MESSAGES: Record<ApiErrorCode, string>` | `apps/api/src/db/errors.ts` | API | six entries |
| route mounts | `apps/api/src/app.ts` | API | `staffRoutes`, `coachRoutes` after `teamsRoutes` |
| `ROUTES` | `log-redaction.test.ts`, `sc005-admin-gate.test.ts`, `org-isolation.test.ts` | API | + the new routes; a coach caller |
| fake API and fixtures (`fullWorld()`, `team()`, `OrgDetail`, `me`) | `apps/mobile/test/{seasons-support,admin-fixtures}.ts`, `test/fake-api/*` | MOBILE (T-MOB-1 only) | `Team.staff`, `can.addStaff`, `permissions`, `staff`, `teams.count`, roles, staff endpoints, coach endpoints |
| `TABS` | `apps/mobile/src/app/(tabs)/_layout.tsx` | MOBILE (2d) | + `teams` after `kids` |
| `PLANS` / `planFor`; `MAIN = /^(us\d\|edge\|nav\|admin-)/`; `SE_SMOKE` | `e2e/runner/*` | E2E | `plans-006.ts`; `MAIN` gains `coach-`; `SE_SMOKE` + `admin-staff-us1-01-invite-coach`, `coach-us3-01-teams-tab` |
| test ids | `e2e/flows/TESTIDS.md` | E2E (MOBILE uses them) | Appendix A |

## Lanes and sequencing

Each item is sized for one implementer agent. `→` is a hard dependency. Lanes never edit another lane's files. Shared names come from data-model.md, contracts/api.md and the Wording table verbatim.

**Phase 0 (first, small)**
- **C1 CONTRACTS + DOMAIN**: everything under Lane C, with its tests.

**Phase 1 (parallel)**
- **T-DB-1a** (schema, authz, RLS, invariants): migrations 36–43; `024`, `025`. No dependency on C1.
- **T-API-1**: `queries/authz.ts`, `staff.ts`, `coach.ts`, the routes, the gate swap in every existing route, `admin.ts`/`seasons.ts`/`teams.ts`/`me.ts`/`notices.ts` edits, errors, unit tests. → C1.
- **T-MOB-1** (foundations), → C1:
  - client: `keys`, `ApiError.staffCount`;
  - `features/staff/{staffApi, wording, useStaff, useRoles, staffNotice, teamNotice}`;
  - `features/coach/{coachApi, wording, useMyTeams, teamsNotice}`;
  - test kit: `staff-support.ts`, `fake-api/staff.ts`, and the `seasons-support`/`admin-fixtures`/fake-API edits;
  - `no-role-keys.test.ts`;
  - staff consent (shared by 2b's acceptance screen and 2d's Teams gate): `features/coach/StaffNotificationsPrompt.tsx` (variants "invite" and "teams"), `push/registration.ts` (`recordStaffNoticesConsent`, `getStaffNoticesConsent`), `auth/secure-storage.ts` (`ADULT_KEYS.staffPushPromptAnswered`).

**Phase 1b**
- **T-DB-1b** (commands): migrations 44–46; `069`. → T-DB-1a.
  - **Risk R3 control**: generate each `create or replace` in 44 from `pg_get_functiondef` on a database at migration 43. Check with a script that the only diff from the current body is the gate line (or the lines §7.2 names), and paste the diff summary into the PR.

**Phase 2 (parallel)**
- **T-DB-2**: the `00001` world (personas, `seed_staff`, matrix 30 × 26 with hand counts written into data-model §11 first), the pinned-list edits in `010`/`021`/`030`–`036`/`042`/`043`/`056`/`057`/`059`/`062`, and `037`, `038`, `039`, `044`. → T-DB-1b.
- **T-API-2**: integration tests written and green. → T-DB-1b, T-API-1.
- **T-MOB-2a** (Staff page, member page, org page), → T-MOB-1: `StaffPage`, `StaffMemberPage`, routes `staff/{index,[adultId]}`, `OrgPage`/`AdminsCard` changes; tests `staff-page`, `staff-member`, `admin-org-page`.
- **T-MOB-2b** (invites and notices), → T-MOB-1: `InviteStep1`, `StaffInviteForm`, routes `staff/invite/*`, 002 `invite.tsx`, `confirm/[inviteId].tsx`, `admin-invite/accept.tsx`, `InviteRowActions` team line, `noticeText.ts` (admin and staff kinds) and the notice detail's `my_team`/`my_teams` targets; tests `staff-invite-step1/2`, `admin-accept-invite`, `admin-confirm`, `confirm-acceptance`, `admin-invite`, `admin-notices`.
- **T-MOB-2c** (team page), → T-MOB-1: `TeamPage`, `StaffCard`, `StaffPicker`, `CoachSheet`, `DeleteRefused`, the `git mv` and the new `index`/`add-staff` routes, `TeamForm`/`DivisionPage`/`ArchivedTeams` edits; tests `team-page`, `staff-picker`, `coach-sheet`, and the changed `team-form`, `division-page`, `archived-teams`.
- **T-MOB-2d** (Teams tab), → T-MOB-1: `(tabs)/_layout.tsx`, `(tabs)/teams/*`, `MyTeams`, `CoachTeamPage`, `TeamsGate` (uses T-MOB-1's prompt), the Account switch; tests `my-teams`, `coach-team`, `tabs-teams`, `admin-tabs`, `teams-notifications-prompt`, `account`.
- **T-E2E-1**: the new flows and sub-flows, the seven changed 005 flows, `plans-006.ts`, harness helpers, `TESTIDS.md`; `pnpm --filter @sm/e2e e2e:validate` green. → C1 and Appendix A. Not run.

**Phase 3**
- **T-VERIFY**: `scripts/verify --quick`, then `VERIFY_E2E=0 scripts/verify` (not green by definition; Q1), `e2e:validate`, and the RLS cost probe (quickstart §4) into `verification/rls-cost.md`. → all.
- **T-DOC**: release blocker 18, `verification/e2e-unrun.md` (flows listed), the 005 TESTIDS note. → T-VERIFY.

**Parallel groups**: {C1, T-DB-1a} → {T-DB-1b, T-API-1, T-MOB-1, T-E2E-1} → {T-DB-2, T-API-2, T-MOB-2a, T-MOB-2b, T-MOB-2c, T-MOB-2d} → {T-VERIFY} → reviews → {T-DOC}.

**Strictly sequential**:
- C1 → T-API-1, T-MOB-1 → T-MOB-2a/2b/2c/2d;
- T-DB-1a → T-DB-1b → T-DB-2;
- T-DB-1b + T-API-1 → T-API-2.

**Shared files to watch**:
- `features/admin/OrgPage.tsx` and `AdminsCard.tsx`: only T-MOB-2a.
- `InviteRowActions.tsx`: only T-MOB-2b. 2a and 2c use it unchanged.
- `features/teams/*`: only T-MOB-2c.
- `(tabs)/_layout.tsx`, `account/index.tsx`: only T-MOB-2d. `push/registration.ts`, `auth/secure-storage.ts`, `StaffNotificationsPrompt.tsx`: only T-MOB-1.
- `noticeText.ts` and the notice detail: only T-MOB-2b.
- `fake-api/*`, `seasons-support.ts`, `admin-fixtures.ts` and `staff-support.ts`: only T-MOB-1. The 2x lanes add fixtures through helpers in their own test files, or ask T-MOB-1.
- `queries/admin.ts`: only T-API-1.

**Shared local DB** (as 004/005): one lane at a time runs `supabase db reset`, pgTAP or integration tests on the shared stack. The others run `scripts/verify --quick` without it.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Screens ship without an e2e run (simulator pause): navigation, focus return, `dismissTo` and the share-sheet + Share again + Copy link dance surface late | High / medium | jest covers focus targets, `dismissTo` vs `back`, notices, retries and conflicts; flows validated statically; release blocker 18, run right after blockers 16 and 17 |
| R2 | The permission functions make every RLS read slower | Medium / medium | set-form policies (once per statement), a materialized MFA CTE, new indexes; **unmeasured**, so T-VERIFY measures before merge and reports more than 2× |
| R3 | Re-creating ~35 command bodies in migration 44 changes behaviour by a copy error | Medium / high | generated from `pg_get_functiondef` plus a diff check limited to the gate line (T-DB-1b); every 002/004/005 pgTAP and integration test runs unchanged in expectation |
| R4 | Five tabs (admin + coach) on an iPhone SE at the largest text: labels shrink below legibility or wrap | Medium / medium | existing `adjustsFontSizeToFit` (min 0.7); **unmeasured**; the recorded pass checks it (blocker 18 (c)); fallback noted as SI-15's alternative |
| R5 | `ALTER COLUMN TYPE` on membership/invite fails on a dependency not found while planning (another view, trigger or rule) | Low / medium | F8 lists the two known; migration 39 fails loudly in `supabase db reset`; T-DB-1a runs it first |
| R6 | 006b's registrar (no MFA) meets an Admin gate that always asks for MFA | Certain when 006b lands / medium | recorded in data-model §9 and ADR 0015; 006b's plan decides the gate rule (MFA only when a held admin-area permission needs it) |
| R7 | Dropping the old authz functions (migration 46) breaks a caller not found by grep (a test helper, an API query) | Low / medium | the drop fails on SQL dependencies; API and pgTAP suites run after 46; `037` asserts their absence |
| R8 | "Admin role = holds `staff.manage`" is misconfigured later (an operator gives a team role `staff.manage`) | Low / high | SI-3's trigger refuses admin-area permissions on team roles; ADR 0015 states the rule; `024` pins that exactly `org_admin` is an admin role in the seed |
| R9 | Pinned pgTAP counts miscounted (seed invites notify admins; matrix grows to 3120 cells) | Medium / low | hand counts written into data-model §11 by T-DB-2 before tests; the 005 R4 practice |
| R11 | Kind-specific push bodies (D18) show on the lock screen what kind of staff event happened ("Your staff role changed") to anyone holding the phone; no names, org or team | Medium / low | constant texts chosen to be neutral; ADR 0008 amended; the user's example asked for event-specific text; reverting to the single body is a one-line contract change |
| R12 | The first staff event is pushed before the person was asked on that phone, so it is skipped for lack of consent | **Mitigated** (D19): invitees are asked on the acceptance screen, before confirmation; remains only for SI-19 admins-made-coaches and other-phone acceptances: Low / low | in-app notice always written; Teams-tab fallback ask |
| R10 | The coach-invite share message ("invited you to be a coach on …") reads oddly for later roles | Low / low | built from the role label with `withArticle`; reviewed in 006b |

## Release blockers this slice adds (wrap-up writes them into `docs/release-blockers.md`)

18. **006's phone flows were written but never run** (simulator runs paused 2026-12-01). When runs resume, after blockers 16 and 17:
    - (a) run every `admin-staff-*` and `coach-*` flow, `a11y-05-staff-tour`, and the seven changed `admin-teams-*` flows on both phones, and fix what fails;
    - (b) time SC-001, SC-002 and SC-003 into `specs/006-staff-roles/verification/timings.md`;
    - (c) check five tabs on an iPhone SE at the largest text size (SI-15, risk R4);
    - (d) check by hand that focus returns to the coach row after the sheet, to the Coaches card after the picker, and to the team row on Teams, with VoiceOver and TalkBack;
    - (e) check that the Teams tab disappears on the next app focus after the last step-down and lands on Kids;
    - (f) on a real device with push, check each staff push arrives with its constant body only and opens the notice (simulators can't receive remote push).

    Checklist: `specs/006-staff-roles/verification/e2e-unrun.md`.
19. Screen-reader pass of the new screens (folds into existing blocker 2).
20. Staff push wording `push.staff_notices.v1` and `push.staff_notices.invite.v1` and the six `STAFF_PUSH_BODIES` approved as product copy (as blocker 13 for admins).

## Open questions

All answered by the user on 2026-12-02:
- **Q1. Merging without e2e**: yes. Merge on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`, with release blocker 18.
- **Q2. Coach notices**: changed. Coaches get in-app notices and push under a new `staff_notices` purpose ("it would be a little confusing if they didn't"). SI-5 is replaced; see "Flow: staff notices and the alerts ask".
- **Q3. Remove-from-staff wording**: yes, the person's name (SI-20 as written).
- **Q4. Role descriptions**: board I2's wording, now in data-model §3.2.

## Appendix A: test ids (MOBILE and E2E; add to `e2e/flows/TESTIDS.md` "006 Staff and coaches")

Every id below is used by a jest test or a flow. Ids ending `-<id>` aren't used; rows are found by `id` + `text`, as in 005.

- **Org page (changed)**: `org-staff-row` (text = `staffRowText`), plus 002's `org-admins-card`, `org-activity-card` and 004's `org-season-row` (each absent without its permission).
- **Staff page**:
  - `staff-heading` (focus), `staff-season-choice`, `staff-season-option` (text = season name), `staff-view-by-role`, `staff-view-by-team`, `staff-invite`, `staff-notice`, `staff-error`;
  - By role: `staff-section` (one per role; heading text = plural label), `staff-person-row` (text "<name>, <line>"), `staff-invite-row` (text "<name> · invite pending · <team>"), `staff-gaps-card`, `staff-gap-row` (text = team name), `staff-gaps-none`;
  - By team: `staff-division-heading`, `staff-team-row` (text "<team>, <staff or No coach>"), `staff-team-add`;
  - `staff-no-seasons`.
- **Staff member page**: `staff-member-name` (focus), `staff-member-roles`, `staff-member-season` (heading per season), `staff-member-team-row`, `staff-member-remove`, `staff-member-remove-dialog` / `-confirm` / `-cancel`, `staff-member-error`.
- **Invite step 1**: `staff-invite-step1-title` (focus), `staff-invite-role-option` (text = label; accessibility hint = description), `staff-invite-next`, `staff-invite-cancel`.
- **Invite step 2**:
  - fields: `staff-invite-name`, 002's `admin-invite-kind-email` / `admin-invite-kind-phone` / `admin-invite-contact`;
  - choices: `staff-invite-season-option`, `staff-invite-team-choice`, `staff-invite-team-option` (text "<team>, <staff or No coach>"), `staff-invite-position-head`, `staff-invite-position-assistant`, `staff-invite-position-reason`;
  - `staff-invite-submit` ("Create invite link"), `staff-invite-error`;
  - discard: 001's `discard-dialog` / `discard-confirm` / `discard-cancel` ("Discard this invite?").
- **Team page (admin)**: `team-page-heading` (focus), `team-page-division`, `team-page-season`, `team-page-notice`, `team-staff-card`, `team-staff-heading`, `team-staff-row` (text "<name> · <position>[ · invite pending]"), `team-staff-empty`, `team-staff-add`, `team-staff-limit`, `team-roster-placeholder`, `team-page-edit`, `team-page-error`.
- **Picker**: `staff-picker-title` (focus), `staff-picker-invite-new`, `staff-picker-row` (text "<name>, <caption>"), `staff-picker-position-head`, `staff-picker-position-assistant`, `staff-picker-position-reason`, `staff-picker-add`, `staff-picker-error`.
- **Coach-on-team sheet**: `staff-sheet` (overlay), `staff-sheet-title` (focus), `staff-sheet-make-head`, `staff-sheet-make-assistant`, `staff-sheet-remove`, `staff-sheet-see-all`, `staff-sheet-close`, `staff-sheet-conflict`, `staff-sheet-error`; dialogs `staff-swap-dialog` / `-confirm` / `-cancel` and `staff-remove-dialog` / `-confirm` / `-cancel`.
- **Edit team (moved, changed)**: 005's ids; new `team-delete-refused-dialog` / `team-delete-refused-confirm` (OK).
- **Pending invite sheet**: 002's `org-invite-sheet`, `org-invite-share-again`, `admin-invite-copy-link`, `org-invite-revoke`, `org-invite-revoke-confirm`, `org-invite-sheet-close`; new `org-invite-team-line`.
- **Acceptance (changed)**: 002's ids plus `admin-accept-role-line`, `admin-accept-mfa-line`, `admin-accept-already-on-team`.
- **Confirm (changed)**: 002's `admin-confirm-sentence`, `admin-confirm-button`, `admin-reject-button`, plus `admin-confirm-no-team`, `admin-confirm-head-taken`, `admin-confirm-as-assistant`, `admin-confirm-blocked` (already on team or retired).
- **Teams tab**: `tab-teams`, `my-teams-heading` (focus), `my-teams-org-heading`, `my-teams-season-heading` (text "<season> · <status>"), `my-teams-row` (text "<team>, <caption>"), `my-teams-empty`, `my-teams-notice`.
- **Staff alerts prompt** (one component, two places): on the acceptance screen `invite-notifications-prompt` (screen), `invite-notifications-heading` (focus), `invite-notifications-allow`, `invite-notifications-not-now`, `invite-notifications-error`; on the Teams tab `teams-notifications-prompt`, `teams-notifications-heading` (focus), `teams-notifications-allow`, `teams-notifications-not-now`, `teams-notifications-error`.
- **Account (changed)**: `account-staff-notifications-switch`.
- **Notice detail (changed)**: 001's `notice-sentence`, `notice-note`; new `notice-open-team` (target `my_team`) and `notice-open-teams` (target `my_teams`).
- **Coach team page**: `coach-team-heading` (focus), `coach-team-division`, `coach-team-season`, `coach-team-staff-card`, `coach-team-staff-row` (text "<name>[ (you)] · <position>"), `coach-team-admins-card`, `coach-team-admin-row`, `coach-team-roster-placeholder`, `coach-team-step-down`, `coach-team-step-down-dialog` / `-confirm` / `-cancel`, `coach-team-banner`, `coach-team-error`.

## Complexity Tracking

| Deviation | Why | Approved by |
|---|---|---|
| Workflow: full `scripts/verify` (with e2e) can't be green; e2e flows are written and validated but not run | The user paused all simulator and Maestro runs on 2026-12-01 (spec Assumptions "Tests") | user, 2026-12-02 (Q1) |
| Principle XI: the recorded VoiceOver/TalkBack pass for 006's screens is deferred with 001/002/004/005's (release blocker 2); automated checks run in jest | Same reason | user, 2026-11-30 (001), extended per slice |
| One long migration (44) re-creating ~35 function bodies | FR-003/FR-007 require each command to name its permission, and Postgres has no way to patch a function body | mitigated by the generated-diff check (risk R3) |
