# Feature Specification: League layer, slice 008b: league admin

**Feature Branch**: `008b-league-admin`, branched from `main` at e6fee52 (after 008a and its retro merged).

**Created**: 2026-12-04

**Status**: Approved 2026-12-04 (with the gate's four calls as written: no league notices in 008b, member count shown, M1 grant clause dropped, H1 lists up to 5 names)

**Input**: slice 008b of the league layer (`specs/008-league-layer/spec.md`, "League layer: slice plan and settled decisions"). The operator invites the first league admin of a league; the invitee accepts, sets up the second sign-in step, and the Admin tab shows the league's page. Someone who is a league admin and an org admin sees both. Layouts chosen on canvas https://claude.ai/artifact/SGvpU4uSZVR7ohJzN3ysx1, boards H1 (league home), M1 (member organizations, names only) and H3 (Admin root with League and Organizations sections).

**Settled before this spec (2026-12-04, not reopened here)**:
- League roles are role rows with a new scope, league, held in a league membership kept apart from org memberships (ADR 0010).
- League permissions are new permissions in a new area, league. Every permission in that area needs the second sign-in step (the 007 rule "admin-area permissions need MFA" widens to cover it). The database refuses an org- or team-scoped role holding a league permission, and a league-scoped role holding an org permission.
- One role, league admin, pinned to need the second sign-in step. Roles stay abstract: no role keys in access rules or the app.
- A league admin reads no org data without a grant (grants are 008f): only member org names. Being a league admin gives nothing extra in one's own org, and being an org admin gives nothing extra in the league.
- Standalone orgs never appear in any league view. An org that leaves a league disappears from its member list on the next request.
- Time zone stays America/Chicago.

**Sources**:
- Constitution v1.0.0: Principles I (cross-org access only through explicit grants; shared league membership is not enough), II, IV, XI, XIII.
- ADR 0010 with its 008a amendment (league roles in a separate league membership; 008b), ADR 0011 with its 007 amendment (one factor per person serves every scope), ADR 0014, ADR 0015 with its 007 amendment.
- `specs/002-org-admin-mfa` (operator first-admin invite, Admin gate, second sign-in step), `specs/006-staff-roles` and `specs/007-office-staff` (role rows, permission functions, admin-area rules), `specs/008-league-layer` (008a: standalone orgs, operator league moves).

## Stage-1 findings (live function bodies, 2026-12-04)

Read from the local database at e6fee52 with `pg_get_functiondef`, not from migrations.

**What decides "admin area", the Admin tab and the gate today. Each counts org memberships only, so a league-only admin would get no tab and no gate:**
- `me.admin.orgCount` = `count(authz.my_admin_area_org_ids())` (`apps/api/src/db/queries/me.ts`). The tab shows iff it is above zero (`apps/mobile/src/app/(tabs)/_layout.tsx:77`).
- `GET /v1/admin/orgs` uses `my_admin_area_org_ids()` and `my_admin_area_org_ids_mfa()` to answer `[]`, 403 `mfa_required`, or the list.
- The MFA endpoints refuse with `not_admin` when `app.my_mfa_status().admin_org_count` is 0 (`apps/api/src/mfa/service.ts:66`). That count is orgs where I hold a role that needs MFA. A league-only admin could not set up the second sign-in step.
- `authz.my_admin_area_league_ids_mfa()` returns the leagues of my admin-area orgs only. It is how org admins read their league's name; a league admin's own league must be added to it.
- The Admin root shows an org's page as root when exactly one org is listed (`apps/mobile/src/app/(tabs)/admin/index.tsx`), confirmed "as today". Org rows don't return focus to themselves on Back today; H3 makes that new.

**Live functions that branch on role scope or permission area** (the new scope and area fall into each one):
- `app.assert_role_definitions()`: refuses `not needs_mfa and permission needs_mfa`, and `scope = 'team' and area = 'admin'`. It must also refuse league-area permissions on org or team roles and org-side permissions on league roles.
- `app.permission` CHECKs: `area in ('admin','teams')` and `area <> 'admin' or needs_mfa`. Both must admit `league`, with `needs_mfa`.
- `authz.my_admin_area_org_ids(_mfa)`, `my_org_ids_with`, `my_org_ids_holding`, `has_permission`, `holds_permission`, `my_team_ids_with` read `app.membership` only, so league roles can never reach them, which is the wanted isolation. Tests pin it.
- `authz.my_mfa_managed_adult_ids()`, `app.subject_org_ids()`, `app.notify_subject_orgs_admins()`, `app.mfa_after_failure()`, `ops.reset_mfa()`: MFA reset and lockout are recorded against the subject's **orgs** only. A league-only admin's lockout or operator reset would write an audit entry with no org and no league, seen by nobody.
- Role-shape functions over `role.scope` (`enforce_admin_invite_shape`, `enforce_assignment_rules`, `create_admin_invite`, `confirm_admin_acceptance`, `assign_staff`, `remove_staff`, `remove_person_from_staff`, `lookup_admin_invite`, `default_invite_role`, `invite_snapshot`, `role_snapshot`, `assignment_snapshot`, `ops.define_role`, `ops.role_definition_json`, `ops.org_overview`, `app.my_team_people`, `app.my_coached_teams`, `app.create_season`, `app.notify_admin`) assume `org` or `team`. Each must refuse or ignore a league-scoped role. The plan lists them one by one (feature skill, stage 2 step 5b).
- `audit.entry.league_id` is a single league. 008a's `org.league_changed` entry records only the new league there; the old one is in the before-details. A move out of a league would not show in that league's activity unless the plan changes this.

## User Scenarios & Testing *(mandatory)*

Every scenario on a phone runs on a phone-sized screen (Principle XIII). The operator works through the operator command line, as in 002.

Example data (today is Dec 4, 2026):
- **Hill Country Youth Football and Cheer (HCYFL)**: members Boerne Youth Chargers, Comfort Youth Bobcats, Fredericksburg Youth Football and Kerrville Youth Football. League admin **Carla Mendez**; a second league admin invite for **Glenn Hartley** is open.
- **Dana Whitfield** is an admin of Boerne Youth Chargers and becomes a league admin of HCYFL too.
- **Central Texas Youth Football League (CTYFL)**: member Round Rock Youth Football. League admin **Luis Ortega**.
- **Wimberley Youth Football**: a standalone org (admin Ana Salazar).

### User Story 1 - The first league admin runs their league's page (Priority: P1)

The operator invites Carla Mendez as the first league admin of HCYFL and sends her the link. Carla opens it, signs in, accepts, sets up the second sign-in step, and the Admin tab opens on HCYFL's page: the league's name, its member organizations by name, its league admins, and its recent activity. She opens the full member list and sees the four names and nothing else about them.

**Why this priority**: a league needs someone on its side before it can set up league seasons (008c) or receive grants (008f). Today nobody can act for a league.

**Independent Test**: HCYFL with four member orgs, CTYFL with one, Wimberley standalone; one adult who has signed in.
1. Operator: invite Carla to HCYFL; the CLI prints a link once.
2. As Carla: open the link, accept, set up the second sign-in step; the Admin tab opens on HCYFL's page.
3. Open the member list: four names in alphabetical order; Round Rock and Wimberley are absent.
4. Through the API as Carla: no season, team, division, staff, invite, contact, activity or person of any member org is readable; nothing of CTYFL, Round Rock or Wimberley is readable.

**Acceptance Scenarios**:

1. **Given** HCYFL exists, **When** the operator runs the league invite command for Carla with her email, **Then** it prints a share link once, stores only the token's hash, writes one audit entry, and HCYFL's activity reads "The Sports app team invited Carla Mendez to be a league admin".
2. **Given** Carla opens the link and signs in, **When** the invitation shows, **Then** it reads "The Sports app team invited you to be a league admin of Hill Country Youth Football and Cheer.", with the role line "League admin" and the line "This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything.", and Accept and Decline.
3. **Given** Carla accepts, **Then** she becomes a league admin at once (an operator invite needs no confirmation, as 002), one audit entry is written, and HCYFL's activity reads "Carla Mendez joined as a league admin".
4. **Given** Carla is a league admin and an admin of nothing else, **When** her account loads, **Then** the Admin tab appears; opening it asks her to set up the second sign-in step (002's setup), and once set up the Admin tab's root is HCYFL's page (H1).
5. **Given** HCYFL's page, **Then** it shows, top to bottom: the heading "Hill Country Youth Football and Cheer" with "League · 4 member organizations" under it; a **Member organizations** card listing up to five member names alphabetically, a "See all member organizations" row, and the line "Organizations join or leave through the Sports app team."; a **League admins** card listing each league admin by name ("You" beside Carla) and each open invite by name with "Invite pending"; a **League activity** card with the five newest lines and "See all activity". There is no League seasons card.
6. **Given** HCYFL's page, **When** Carla taps "See all member organizations", **Then** the member list (M1) shows "Member organizations", "In Hill Country Youth Football and Cheer", the four names alphabetically as plain rows that open nothing, then "You see each member's name. Seasons, teams, staff and families stay with each organization." and "To add or remove a member, contact the Sports app team."
7. **Given** Carla declines instead of accepting, **Then** the invite closes, one audit entry is written, and HCYFL's activity reads "Carla Mendez declined a league admin invite"; she gets no Admin tab.
8. **Given** an open league admin invite, **When** the operator cancels it, **Then** the link stops working, one audit entry is written, and HCYFL's activity reads "The Sports app team cancelled the league admin invite for Glenn Hartley".

### User Story 2 - A league admin who is also an org admin sees both, and nothing crosses over (Priority: P1)

Dana Whitfield already runs Boerne Youth Chargers. The operator invites her as a league admin of HCYFL. After accepting, her Admin tab's root lists a League section (HCYFL) and an Organizations section (Boerne Youth Chargers). One second sign-in step covers both. HCYFL's page shows the Chargers by name only, like every other member, and the Chargers' page shows nothing of the league beyond its name, as today.

**Why this priority**: league boards are made of member club volunteers (`docs/research/2026-11/02-domain-rules.md` §2.1), so holding both roles will be common, and it is where an isolation mistake would show first.

**Independent Test**: Dana is an admin of the Chargers and a league admin of HCYFL; Comfort Youth Bobcats has a season with teams.
1. As Dana: the Admin root lists League (HCYFL) and Organizations (Boerne Youth Chargers).
2. Open HCYFL, go Back: focus is on the HCYFL row. Open the Chargers, go Back: focus is on the Chargers row.
3. Through the API as Dana: Comfort's season, teams and staff are refused; the Chargers' data is exactly what she read before she was a league admin; CTYFL is refused.
4. As Marcus Reyes (a Chargers admin, not a league admin): HCYFL's admins, invites and activity are refused.

**Acceptance Scenarios**:

1. **Given** Dana holds a league admin role in HCYFL and an admin role in the Chargers, **When** she opens the Admin tab with a fresh second sign-in step, **Then** the root shows the title "Admin", a **League** section with one row (title "Hill Country Youth Football and Cheer", second line "League admin · 4 member organizations") and an **Organizations** section with one row (title "Boerne Youth Chargers", second line "Hill Country Youth Football and Cheer", as today).
2. **Given** someone whose leagues and orgs in Admin total exactly one, **Then** that page is the Admin root (as today for one org); with two or more in total, the root is the sectioned list. A section with no rows is not shown. A person with two leagues and no orgs sees the heading **Leagues** (plural); one league reads **League**.
3. **Given** Dana has passed the second sign-in step once in this session, **Then** both pages open without asking again until it expires (7 days, 002).
4. **Given** Dana is a league admin of HCYFL, **Then** she reads nothing of Comfort, Fredericksburg or Kerrville beyond their names, exactly as Carla does; **and** what she can read and do in the Chargers is unchanged by her league role.
5. **Given** Marcus is an admin of the Chargers and not a league admin, **Then** he reads HCYFL's name (as today) and nothing else of the league: not its admins, open invites, member list or activity.
6. **Given** the operator takes the Chargers out of HCYFL, **Then** on Dana's next load the Chargers' row has no second line, HCYFL's member list no longer shows the Chargers, and HCYFL's row reads "League admin · 3 member organizations". Her two roles are unaffected.

### User Story 3 - The operator sees and manages league admin invites (Priority: P2)

The operator lists a league's admins, open invites and members from the command line, invites more than one league admin (co-admin invites by league admins come in 008e), and cancels an invite sent by mistake.

**Why this priority**: until 008e the operator is the only way to add a league admin, so they need to see who holds the role.

**Independent Test**: HCYFL with Carla as league admin and an open invite for Glenn.
1. `league:show` for HCYFL prints its league admins (name, since, whether the second step is set up), its open invites (name, expiry) and its member orgs.
2. Inviting an eleventh admin-or-invite is refused.

**Acceptance Scenarios**:

1. **Given** HCYFL, **When** the operator runs `league:show`, **Then** it prints the league's name, its league admins, its open league admin invites with their ids, and its member orgs; contacts are not printed.
2. **Given** HCYFL already has 10 league admins and open invites together, **When** the operator invites another, **Then** it is refused with "Hill Country Youth Football and Cheer already has 10 league admins and open invites." and nothing is written.
3. **Given** an unknown league id, **When** the operator runs any league command, **Then** it prints "Not found." (008a).
4. **Given** Carla is already a league admin of HCYFL and opens a second HCYFL invite, **Then** accepting closes it with "You’re already an admin of this league" and "Nothing changed. You can find it under Admin." (002's already-an-admin screen, with "league" for "organization"), and nothing else changes.

### Navigation and focus contract (new and changed views)

All views are in the Admin tab's stack. Views not listed are unchanged from 002 to 008a.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Admin root, sectioned list (changed, H3) | n/a (tab root). Focus on the title "Admin", scrolled to top | Focus returns to the row that opened the page being left (a league row or an org row), scrolled so the row is visible | n/a (no link opens the root; the Admin tab does) |
| Admin root when it is a league's page (new case, H1 as root) | Focus on the league name heading, scrolled to top | Focus returns to the row that opened the page being left ("See all member organizations" or "See all activity") | n/a |
| League page (new, H1) opened from the sectioned root | Focus on the league name heading, scrolled to top; Back bar reads "Admin" | As above | A link to a league page (`/admin/league/<id>`) opens it over the Admin root with focus on the heading; an id the person can't read shows the lost-access notice ("You no longer have access to this league."), as 002 does for an org link |
| Member organizations (new, M1) | Focus on the title "Member organizations", scrolled to top; Back bar reads the league name if it fits, else "Back" | n/a (opens nothing) | n/a |
| League activity, all (new, as the org's activity page) | As the org activity page: focus on its title | n/a | n/a |
| Admin invite acceptance for a league role (changed) | As 002, with the league sentence above | As 002 | As 002 (from the invite link) |
| Admin gate (changed: also shown to league-only admins) | As 002 | As 002 | As 002 |

After a write: accepting a league invite goes where 002's direct acceptance goes (the Admin tab, through the gate). Declining goes where 002's decline goes (Kids).

Controls that leave a view:
- **Admin and every other tab**: as 002 to 008a, from every view above. Tapping the Admin tab from the member list or league activity returns to the Admin root.
- **Back bar** from the member list and league activity returns to the league page; from the league page (opened from the sectioned root) it returns to the root.
- **Lost access**: if a league page or the member list is open when the person stops being able to read that league, the next load shows 002's "You no longer have access to Hill Country Youth Football and Cheer." and the tab behaves as 002 (no league role can end in 008b, but a league role ending in 008e must already land well).

Screens that close or replace themselves: none new. The Admin root switching between "one page as root" and the sectioned list when a second league or org appears is proved by a navigation-stack test (`apps/mobile/test/stack-sim.ts`), as is Back from each league view.

### Visual design

From canvas boards H1, M1 and H3, with these differences, all from the settled decisions:
- H1's **League seasons** card is left out (008c), and H1's league activity sample lines about seasons and weight limits are 008c lines; 008b's lines are listed in FR-012.
- The League admins card shows names and "Invite pending" only; it has no invite button and its rows open nothing (008e).
- M1's line "unless it shares them with the league" is dropped until grants exist (008f).
- **Counts**: the league page, the Admin root row and M1 show how many member organizations the league has (the league's own fact, drawn on H1, H3 and M1). No count of anything inside an org (players, teams, staff, seasons) appears anywhere.

Every colour and size comes from the theme tokens; every row is at least 44 points tall; screen-reader labels read each card title as a heading and each name row as text (rows that open nothing are not buttons).

### Edge Cases

- **A league with no members**: the Member organizations card reads "No member organizations yet." with the Sports app team line; no "See all" row; the root row reads "League admin · No member organizations".
- **A league admin of two leagues**: the root lists both under **Leagues**, alphabetically; each page shows only its own league.
- **A league admin who is also an admin of an org in a different league** (for example Luis, CTYFL league admin, also a Wimberley admin): no cross-over either way, as US2.
- **An org moved from HCYFL to CTYFL**: it disappears from HCYFL's member list and appears in CTYFL's on the next request; both leagues' activity show the move ("The Sports app team moved Kerrville Youth Football from Hill Country Youth Football and Cheer to Central Texas Youth Football League").
- **The operator renames HCYFL**: the next load shows the new name on every league view; the activity line reads as today's league rename line.
- **A league admin is locked out** after five wrong tries: as 0011, for 15 minutes; HCYFL's activity reads "Carla Mendez was locked out of Admin for a few minutes after too many wrong tries".
- **The operator resets a league admin's second sign-in step** (`mfa:reset`, as 002): their sessions end and the factor is removed, and HCYFL's activity reads "The Sports app team reset the second sign-in step for Carla Mendez".
- **An expired, cancelled or used invite link**: 002's "This invite is no longer valid" screen.
- **A league invite for someone with no account yet**: as 002 (sign up, then the invitation).
- **The second step is not fresh** when a league view loads: 002's gate asks for the check; the API answers `mfa_required` and reveals nothing.
- **A league admin opens a link to another league's page or an org page they don't administer**: the API answers "not found" (existence hidden), and the app shows the same lost-access notice it shows for an org link ("You no longer have access to this league."), as 002 does for orgs.
- **Standalone orgs** never appear in any league view, count or activity, and are refused through the API to every league admin.

## Requirements *(mandatory)*

### Functional Requirements

**Operator**
- **FR-001**: The operator MUST be able to invite a league admin to a league by name and email or phone, as 002's first-admin invite: a link printed once and shared by the operator, only the token's hash stored, a 7-day expiry, no confirmation step. The operator MAY invite more than one league admin.
- **FR-002**: A league MUST hold at most 10 league admins and open league admin invites together; the 11th is refused and nothing is written.
- **FR-003**: The operator MUST be able to cancel an open league admin invite.
- **FR-004**: The operator MUST be able to show a league: its league admins (name, since, whether the second step is set up), open invites (name, id, expiry) and member orgs. No contact is printed.

**Invitee**
- **FR-005**: The invitation MUST read "The Sports app team invited you to be a league admin of <league>.", show the role "League admin" and say "This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything.", and offer Accept and Decline.
- **FR-006**: Accepting MUST make the person a league admin of that league at once. An invite for someone who already holds that league role closes with 002's already-an-admin screen worded for a league ("You’re already an admin of this league") and changes nothing else.

**Admin tab and gate**
- **FR-007**: The Admin tab MUST appear for anyone who holds an admin-area permission in an org or a league permission in a league, and for no one else. It MUST pass through 002's gate: setup or check of the second sign-in step, and the admin-updates prompt only for people who receive admin updates (007; a league-only admin receives none in 008b, see FR-014).
- **FR-008**: One second sign-in step per person MUST serve every org and league where they hold a role that needs it (ADR 0011, 007 amendment). The MFA setup and check MUST accept a league-only admin.
- **FR-009**: The Admin root MUST follow H3: exactly one league or org in total opens that page as the root; two or more show a sectioned list, League(s) first, then Organizations, each alphabetical, empty sections hidden. Back from a page MUST return focus to the row that opened it.

**League views**
- **FR-010**: The league page MUST show the league name, "League · <n> member organizations", the Member organizations card, the League admins card and the League activity card (US1 scenario 5), and nothing else in 008b.
- **FR-011**: The member list MUST show only current member orgs' names, alphabetically, and the two explanation lines (US1 scenario 6). An org that leaves disappears on the next request; a standalone org never appears.
- **FR-012**: League activity MUST show, newest first, with dates in the same format as org activity, one line per event concerning the league: league admin invite made, accepted, declined or cancelled; a league admin's second sign-in step set up, locked out or reset; an org added to, taken out of or moved into or out of the league (both leagues of a move); the league created or renamed. Sentences follow the existing activity wording ("The Sports app team …"; "<name> joined as a league admin"), with the actor's name in the league. The full list opens from "See all activity".
- **FR-013**: Each league admin invite, acceptance, decline and cancellation MUST write exactly one audit entry naming the league (Principle IV). MFA set-up, lockout and reset entries for a person who holds a league role MUST also name each league where they hold one.

**Notices**
- **FR-014**: 008b sends no new notices to league admins. Events concerning a league are shown in League activity only. League admin notices (with the consent prompt they need) come with 008e, alongside co-admin MFA reset. Existing notices to org admins are unchanged.

**Isolation (Principle I)**
- **FR-015**: A league admin MUST be able to read, for their own league only: its name; its current member orgs' names and the number of them; its league admins' and open invites' names, statuses and dates (no contacts); and its league activity. Nothing else of any org (seasons, divisions, teams, staff, admins, invites, contacts, people, org activity) and nothing of any other league or of any standalone org.
- **FR-016**: Holding a league role MUST add nothing to what a person can read or do in any org, and holding an org role MUST add nothing to what they can read or do in any league beyond the league's name, which org admins of member orgs read today.
- **FR-017**: League permissions MUST be in their own area, every one needing the second sign-in step; the database MUST refuse an org- or team-scoped role holding a league permission, and a league-scoped role holding any other permission. The league admin role MUST be pinned to need the second sign-in step. No access rule, API check or app code names a role key.
- **FR-018**: Every new table MUST have row-level security with policies that call shared authorization functions naming a permission, and rows in the isolation matrix, which MUST span at least three orgs in two leagues plus a standalone org, with personas for a league-only admin in each league, a league admin who is also an org admin, and an org admin who is not a league admin.

### Key Entities

- **League membership**: a person holding a league-scoped role in one league, with status (active, and the removed and left states 008e will use), start, and the invite it came from. One active league membership per person, league and role. Personal data: none beyond the person's name, already held.
- **League admin invite**: as 002's admin invite (hashed token, separate contact, same status flow, 7-day expiry), for a league and a league-scoped role. The contact is used only to tell the operator who it was for and is not shown to league admins.
- **League permission**: a product-defined permission in area league, each needing the second sign-in step.
- **League admin role**: a role row with scope league, needing the second sign-in step, holding the league permissions.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From the operator's invite command to the league page takes one CLI command, one link, and on the phone: sign-in, Accept, the second-step setup; no other step. Counted in an API walk-through test now; the phone flow that counts it on screen is written but unrun until release blocker 24.
- **SC-002**: The isolation matrix proves, for every table that holds org or league data, that a league-only admin in each league reads only FR-015's items, that a league admin who is also an org admin reads in each org exactly what an org admin without a league role reads, and that an org admin who isn't a league admin reads no league admin, invite, member list or activity.
- **SC-003**: Each invite, acceptance, decline and cancellation writes exactly one audit entry and one league activity line (counted in tests).
- **SC-004**: No live function treats a league-scoped role or a league-area permission as an org or team one (each listed in the plan has a test).
- **SC-005**: Every existing test for org admins, office staff, coaches and standalone orgs passes unchanged.

## Assumptions

- **Only the operator adds league admins in 008b.** League admins can't invite, remove, reset or leave until 008e. A mistaken acceptance is fixed by the operator in 008e; until then the operator can't remove a league admin (decided: "keep it thin").
- **One league admin role.** More league roles are later role rows, with no change to access rules.
- **The member count** is the league's own fact (which orgs are in it), so it shows; no count of anything inside an org does.
- **Notices**: none to league admins in 008b (FR-014). This is the one decision in this spec that goes beyond the settled list; see the gate summary.
- **Tests**: iOS simulator and Maestro runs are paused (since 2026-12-01). New phone flows are written and validated statically, not run, and the wrap-up lists them. Release blockers 16–23 stay open.
- **The invite share text** names no club (007 R10), so it doesn't change.

## Out of Scope / Follow-ups

- League seasons and divisions (008c), adoption (008d), league co-admin invites, removal, leaving and MFA reset by co-admins, and league admin notices (008e), grants (008f).
- Removing a league admin through the operator (008e).
- Demo seed data and a persona switcher (a separate later piece).
- **A clean full `VERIFY_E2E=0 scripts/verify` run** (deferred by the user at the PR, 2026-12-04). Four full runs passed every 008b test; the last two failed only on load-driven timeouts in tests this feature didn't change (`mfa-verify` clock skew, since fixed with a 15 s limit; `office-staff-remove`, which passes alone and passed in 42 s in run 3). Other projects' test runs held the machine's load at 13–22. Re-run on a quiet machine or in CI before merge.
- A per-league time zone (ADR 0013).

## Changed after approval

- **2026-12-04 (plan gate):** FR-012's "dates in America/Chicago" becomes "dates in the same format as org activity" (the phone's local time, `formatWhen`), so league and org activity read alike. Can be undone until the mobile lane lands (stage 5).
- **2026-12-04 (plan gate):** the league invite's second-step line reads "This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything." (007's line mentions an admin confirming, which an operator invite doesn't have). Wording only; can be undone until the mobile lane lands.
- **2026-12-04 (plan gate):** when an org admin resets the second step of someone who is also a league admin, League activity names the actor "An admin of another organization" (007's wording), so a member org's admin isn't named to the league. Can be undone until merge.
- **2026-12-04 (stage 3, analyze):** clarifications only. A link to an unreadable league shows "You no longer have access to this league.", as for org links (the API still answers not found). The members page's Back bar shows the league name if it fits, else "Back" (leagues have no short name). SC-001 is counted by an API walk-through now and on screen once release blocker 24's flows run. League activity is read only through a narrow read function, never whole audit rows (FR-015; plan). Can be undone until merge.
- **2026-12-04 (stage 7, review):** every Back bar in the league views reads "Back", as on every other screen of the app (`headerBackTitle: "Back"`, which the phone flows tap by label), not "Admin" or the league name as the navigation table first said. Where Back goes and where focus lands are unchanged. Can be undone until merge.
- **2026-12-04 (stage 7, review):** `audit.entry.league_ids` is not readable by the app's database role; only the league activity read function uses it (hardening, FR-016). The fallback wording for a league invite line with no role snapshot names no role. Can be undone until merge.
