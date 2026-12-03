# Research: Office staff (registrar and treasurer)

Facts were read in the code on `main` at aa47dda. Decisions follow the facts.

## Facts found in the code (F)

| # | Fact | Where | Consequence |
|---|---|---|---|
| F1 | Invite step 1 already sends an org-wide role to 002's invite form, passing `roleKey` | `apps/mobile/src/features/staff/InviteStep1.tsx:33` | US1-2 needs only the form's title from the role label |
| F2 | By role already makes one card per non-admin role, titled with `pluralLabel`, in role order | `StaffPage.tsx:117`, `RoleSection` `:283` | O2 is mostly built. The person subtitle uses `personTeamsLine`, which for an org-wide role with no teams reads "Registrar · no team this season" |
| F3 | Confirming an org-wide role creates the membership. The **subject's** notice is `admin_acceptance_confirmed` via `notify_admin` | migration 49 `app.confirm_admin_invite`, the `r.scope <> 'team'` branch | A registrar gets "confirmed you as an admin of …", pushed under `admin_notices`, which they are never asked about (`notice_purpose`: `admin_%` → `admin_notices`). Wrong for FR-008 and FR-016 |
| F4 | Rejection splits subject notices on `scope = 'team'`, not on admin or non-admin | migration 47 `app.reject_admin_acceptance` | A rejected registrar gets the admin wording too. Same fix as F3 |
| F5 | `app.remove_staff(org, membership, expectedAssignmentIds)` ends **one** membership and writes `staff.removed` with `role` and `teams` | migration 45 `:668` | Remove as <role> can reuse it. Remove from staff needs a new command over every non-admin membership |
| F6 | The staff member page removes the first non-admin membership by role order | `StaffMemberPage.tsx:33` | FR-013 changes this |
| F7 | The Admin gate always ends with the admin-updates prompt (`promptAnswered`) | `features/admin/gateState.ts` | FR-009 needs a flag saying whether the person receives admin updates |
| F8 | Account shows the "Admin updates" toggle when `me.admin.orgCount > 0`, and the "Staff notices" toggle when `me.teams.memberOrgCount > 0`. `memberOrgCount` counts orgs where I hold a **team**-scoped role | `account/index.tsx:53-54`, `apps/api/src/db/queries/me.ts:28-29` | A registrar would see Admin updates (never sent) and not see Staff notices (which FR-016 sends). Both conditions move to role facts |
| F9 | The accept screen asks for staff alerts whenever the role isn't an admin role, with the coach wording ("adds you to a team …") | `app/admin-invite/accept.tsx:94`, `features/coach/wording.ts` `INVITE_ALERTS_PROMPT` | FR-016: an org-wide role needs wording without teams. `AdminInvitePreview.role` needs `scope` |
| F10 | The org page's Seasons card always shows **New season** | `features/seasons/SeasonsCard.tsx:62` | FR-005: hide it without `season_setup.manage` (`OrgDetail.permissions`) |
| F11 | The admin team page shows **Edit team** whenever the season isn't archived | `features/staff/TeamPage.tsx:194` | FR-005: show it only when the team's `can.edit`, `can.archive` or `can.delete` is true |
| F12 | Season, division and team pages gate their other write controls on `can.*`. The API computes `can.*` from `season_setup.manage`, and team staff from `staff.read` | `seasons.ts:296-298`, `SeasonActions.tsx`, `DivisionPage.tsx`, `TeamView.tsx` | V2a otherwise works as is. The tester confirms it with a registrar fixture |
| F13 | Admins can already reset the second step of **any** membership whose role needs MFA (`app.reset_admin_mfa` checks `role_requires_mfa`). The API route checks only "membership in org". RLS on `app.mfa_factor` lets `admin_mfa.manage` holders read factors of adults with MFA roles | migration 44 `:896`, `routes/admin.ts:206`, migration 42 `:33` | The staff member page can show "Second sign-in step set up" (FR-011) from data admins already read, and could offer reset (Q1) |
| F14 | Notice recipients already use role facts: `notify_org_admins` uses `role_is_admin`, and `subject_org_ids` uses `role_requires_mfa`. One live function still names a role key: `ops.rename_league` (`m.role = 'org_admin'`) | migration 44 `:950-975`, migration 23 `:59-64` | Treasurers' MFA events already reach their org's admins. Fix `ops.rename_league` here (FR-001, no role names) |
| F15 | `GET /v1/roles` is open to any signed-in adult | `routes/staff.ts:44` | A registrar's team page can load role labels |
| F16 | Org-wide activity already reads "invited Pat Lee to be registrar", "Pat Lee joined as registrar", "removed Pat Lee from staff (was registrar)" | `packages/domain/src/orgActivity.ts:252-302`, test `:615-631` | FR-015's org-wide lines exist. New: "removed … as registrar" and multi-role "from staff (was registrar, and coach of …)" |
| F17 | Tests that pin role counts or insert `treasurer`: `024_role_invariants.sql:76` ("exactly two roles"), `:122-126`, and `apps/api/test/integration/role-as-data.test.ts:366-389` | | Updated by the lane that adds the roles (tasks) |
| F18 | Every current permission with `area = 'admin'` has `needs_mfa = true` | migration 38 `:167-174` | The FR-003 CHECK passes on existing rows |

## Decisions (R)

### R1. Two role rows in a migration
- **Decision:** `ops.define_role('registrar', …)` and `ops.define_role('treasurer', …)` in migration 51, with `sort_order` 12 and 14 (Admin is 10, Coach 20), `needs_mfa = true`, `scope = 'org'`, `invitable = true`, and permissions `{season_setup.read}`. Each call writes one `role.defined` audit entry as the operator (006 FR-005).
- **Rationale:** 006 FR-024 and ADR 0015 ("Adding a role is one `ops.define_role` call").
- **Alternatives:** an operator CLI command (006 follow-up, not needed for two fixed rows).

### R2. FR-003 as a CHECK on `app.permission`
- **Decision:** `alter table app.permission add constraint permission_admin_area_needs_mfa check (area <> 'admin' or needs_mfa)`. 006's deferred trigger already makes any role holding an MFA permission need MFA, so every role that reaches the Admin tab needs MFA, and the gate's "always MFA" stays correct. ADR 0015 is amended: its consequence "the gate must depend on permissions held" becomes "the gate may assume MFA, because admin-area permissions need it", with the path for a non-MFA admin-area permission.
- **Alternatives:**
  - a gate that checks the permissions held (`me.admin.needsMfa`): no current permission would use it, so it is untested in practice;
  - splitting `season_setup.read` into an MFA and a non-MFA permission: not chosen (spec).

### R3. Subject notices for non-admin roles use staff kinds
- **Decision:** in `confirm_admin_invite` and `reject_admin_acceptance`, the subject's notice is chosen by `app.role_is_admin(v.role)`, not by scope:
  - admin role → 002's `admin_acceptance_confirmed` and `admin_acceptance_rejected` (subject audience), unchanged;
  - non-admin role → `staff_confirmed` and `staff_invite_rejected` through `app.notify_staff`, with `orgName`, `roleLabel` and `needsMfa`, and no team for an org-wide role.

  Admins' own notices are unchanged.
- **Rationale:** F3 and F4. `staff_*` kinds push under `staff_notices` (FR-016) and carry the role label (FR-008).
- **Wording** (contracts): "Dana Whitfield confirmed you as registrar of Boerne Youth Chargers. You'll set up your second sign-in step next time you open Admin." Without the second sentence when the role doesn't need MFA.

### R4. Remove as <role>: 006's `remove_staff`, which now picks its audit action
- **Decision:** `app.remove_staff(org, membership, expectedAssignmentIds)` keeps its signature and checks. After ending the membership:
  - if the person still holds another active non-admin membership in the org, it writes `staff.role_removed` and notifies `staff_role_removed`;
  - otherwise it writes `staff.removed` and notifies `staff_removed`, as today.

  The choice is made under the lock, so two concurrent removals can't both write "from staff".
- **Route:** `POST …/memberships/{membershipId}/remove-from-staff` keeps its path for compatibility. The app now uses it only for **Remove as**.
- **Rationale:** FR-012. One command per membership keeps 006's 409 and 410 rules.

### R5. Remove from staff: a new command over every non-admin membership
- **Decision:** `app.remove_person_from_staff(org, adult, expected_membership_ids uuid[], expected_assignment_ids uuid[]) returns void`:
  1. `require_permission(org, 'staff.manage')`.
  2. Lock the adult's active non-admin memberships in the org, then their active assignments, in id order.
  3. None left → `SM023` (410). Sets differ from what was expected → `SM022` (409 `edit_conflict`).
  4. End the assignments (`ended_reason = 'left_staff'`), then the memberships.
  5. Write one `staff.removed` entry with `after.roles` (each role's snapshot, in role order) and `after.teams` (each with its role).
  6. Send one `staff_removed` notice.
- **Route:** `POST /v1/admin/orgs/{orgId}/people/{adultId}/remove-from-staff { expectedMembershipIds, expectedAssignmentIds }`. The app uses it for Remove from staff whether the person has one non-admin role or several.
- **Activity:** `staff.removed` with `roles` lists each role. An org-wide role is its lower-case label; a team role is "<label> of <teams>". Two items are joined with ", and ", for example "(was registrar, and coach of K–2nd Navy)". Entries with 006's single `role` read as before.
- **Alternatives:**
  - calling `remove_staff` once per membership from the API: several audit entries and a partial-failure window. Refused by FR-013.

### R6. Replays of removals
- **Decision:** a repeated removal after a lost response finds nothing active and gets 410 (`SM023`), with no audit entry. The app treats 410 on either removal as "Priya Natarajan is no longer <role>", or "… no longer on staff", and goes where it would have gone on success.
- **Rationale:** 006's remove-from-staff already behaves so. A removal isn't a create (ADR 0014's client ids are for creates). The person sees the same end state either way.
- **Spec impact:** the spec's edge case "answers as already done" means "no duplicate entry, same screen". Recorded in the spec's "Changed after approval".

### R7. `me` carries role facts for the gate and Account
- **Decision:** `MeResponse.admin` gains `receivesUpdates: boolean`: I hold an active membership in an admin role (`role_is_admin`) in any org. `MeResponse.teams.memberOrgCount` becomes "orgs where I hold any active non-admin role" and stays under the same name; its consumers are Account's Staff notices toggle and the D19 fallback.
- **Uses:**
  - The gate skips the admin-updates prompt when `receivesUpdates` is false (FR-009).
  - Account shows Admin updates only when `receivesUpdates` is true.
  - The Teams tab still uses `teams.count`, so its behaviour doesn't change.
- **Rationale:** F7 and F8. Server-computed booleans, no role keys in the app.

### R8. The alerts prompt after Accept depends on scope
- **Decision:** `AdminInvitePreview.role` gains `scope`. For an org-wide non-admin role, the prompt body is "We'll tell you on this phone when an admin confirms you or removes you. Alerts never include names. You can turn them off in Account." Wording version `push.staff_notices.invite_org.v1`, recorded with the consent as 006 does. Team roles keep `push.staff_notices.invite.v1`.
- **Rationale:** F9 and FR-016 ("describe only what applies").

### R9. The staff member page carries role cards and second-step status
- **Decision:**
  - `StaffMember.memberships[]` gains `secondStep: "set_up" | "not_set_up" | null`. It is null when the role doesn't need MFA or the caller lacks `admin_mfa.manage`. It is read like 002's `AdminRow.secondStep`, through the existing `mfa_factor` RLS (F13).
  - `StaffMember.can` becomes `{ removeFromStaff, removeRole }`. `removeRole` is true when the caller can manage staff and the person holds two or more non-admin memberships.
- **App:**
  - `StaffMemberPage` renders one card per non-admin membership, in role order. An org-wide role card shows the role's description and the second-step line. A team role card shows its seasons and teams as in 006, and **Remove as <label>** when `can.removeRole`.
  - With one non-admin role, the page is 006's plus that role's card heading.

### R10. Hiding the last write controls (FR-005)
- **Decision:**
  - `SeasonsCard` shows **New season** only with `season_setup.manage` in `OrgDetail.permissions`.
  - `TeamPage` shows **Edit team** only when `team.can.edit || can.archive || can.delete`.
  - The tester adds a registrar fixture to the season, division and team screen tests, asserting no write control and no coach rows.
- **Rationale:** F10 to F12. The service already refuses those calls, and SC-003 proves it.

### R11. Staff page subtitles for org-wide roles
- **Decision:** a new domain function `officeRowText(person, role, roles)`:
  - "Also <other non-admin labels, lower case, joined with 'and'>" when they hold other non-admin roles;
  - "· also an admin" when true;
  - else the role's label.

  Team-role rows append "· also <org-wide non-admin labels>" (US3-3). Pending invite rows keep 006's text ("Invite pending").
- **Rationale:** F2. `personTeamsLine` would say "no team this season" for a registrar.

### R12. `ops.rename_league` stops naming a role
- **Decision:** re-create it with `app.role_is_admin(m.role)` in place of `m.role = 'org_admin'` (F14). Same recipients today.
- **Rationale:** FR-001 and SC-004 (no role names). The pgTAP scan in `037` widens from `authz` to `app` and `ops` functions, excluding `ops.define_role` seed calls and `role_mfa_named_pin`.

### R13. Isolation tests reuse 006's world unchanged
- **Decision:** keep `tests.seed_world()` as it is: 006's tests assert its staff counts. A new helper, `tests.seed_office()` in `00001_helpers.sql`, runs on top of it inside the new tests' transactions only. It adds Priya (registrar, also an assistant on Chargers K–2nd Navy) and Tom (treasurer, with an MFA factor) to Chargers, Rams and Mustangs. The API's `office-staff.test.ts` does the same in its own `beforeAll` through `_util.ts` helpers. No new world is built.
- **Tests:**
  - the registrar and treasurer rows run in 006's permission-gate matrix (`037`) and coach-isolation style tests;
  - expected: season setup readable after MFA, everything else hidden, every write refused.
- **Timing:** measure the full check before and after at stage 6.

## Open questions for the plan gate

- **Q1. Reset a registrar's or treasurer's second sign-in step from their staff page?** The service already allows it (F13), so the app would reuse 002's reset dialog on the role card. Without it, a treasurer with a lost phone waits for the operator. Recommended: yes. It is a small addition to the approved spec, so it would be recorded under "Changed after approval".
- **Q2. Replay answers 410 (R6),** not "already done". Recommended: yes, as 006.
