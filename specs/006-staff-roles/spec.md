# Feature Specification: Staff roles, starting with coaches

**Feature Branch**: `006-staff-roles`, branched from `main` at 53fcbb5 (after 005 and its retro merged).

**Created**: 2026-12-02

**Status**: Approved 2026-12-02

**Input**: Slice 006 of the foundation (slice plan in `specs/004-seasons-divisions/spec.md`), split in two by the user on 2026-12-02:
- **006a (this spec):** roles as data, and the coach role. Admins invite coaches to teams; coaches see their own teams.
- **006b (next feature):** registrar and treasurer, which become two role rows plus their read-only views.

Also decided by the user on 2026-12-02:
- The role access proposal is agreed (who can read and write what; treasurer needs MFA; one adult can hold several roles; a coach can be on several teams and seasons; coaches see their team on the phone; reuse 002's invite).
- **Roles stay abstract.** Which roles exist is still being negotiated, so roles must be addable, changeable and retirable later without rewriting access rules or shipping an app release.
- Layouts from canvas https://claude.ai/artifact/SCpcVdBYXQhimJaVXojsRJ: **C** (a Staff page), **I2** (two-step invite), **K1** (a team page with a Coaches card) and **V1** (a coach's Teams tab).
- Background checks wait for a later compliance slice.
- Slicing was left to the agent: coaches first, because they build on 005's teams and exercise the team-level scope.

**Sources**:
- Constitution v1.0.0: Principles I, II, IV, VI, XI, XII and XIII, and Additional Constraints (org admins and treasurers use MFA).
- `docs/beginnings.md` (coach tracking); `docs/research/2026-11/02-domain-rules.md` and `03-compliance.md` (roles, background checks).
- ADR 0010 (scopes and admin memberships; amended and accepted by this feature), 0011 (admin MFA), 0014 (edit conflicts and idempotent creates).
- `specs/002-org-admin-mfa` (invites, memberships, the MFA check, org activity), `specs/004-seasons-divisions` plan R7, and `specs/005-teams`.

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The org is the Boerne Youth Chargers (HCYFL) with 005's Fall 2027 teams:
- K–2nd Navy and Gold
- 3rd–4th Navy, Gold and White
- 5th Navy and Gold
- 6th Navy

"Admin" means an active org admin who has passed the MFA check (002 FR-006 and FR-007). In the examples that is Dana Whitfield.

Example staff:
- **Luis Ortega:** head coach of 3rd–4th Navy.
- **Kendra Price:** assistant on 3rd–4th Navy.
- **Ray Dawson:** head coach of 3rd–4th Gold and 5th Navy.
- **Marcus Reyes:** an admin who is also head coach of 6th Navy.
- **Ashley Moore:** has a pending invite to coach 3rd–4th White.
- **Uncoached:** K–2nd Navy, K–2nd Gold and 5th Gold.

### User Story 1 - Invite a coach to a team (Priority: P1)

Dana opens 3rd–4th White from its division and taps **Add a coach**, then **Invite a new coach**. She enters Ashley Moore and her email address, chooses Head coach, and shares the link by text. Ashley signs in with that email address and accepts. Ashley is now head coach of 3rd–4th White. *(Changed by 025 (2026-12-20): was: her phone number, and Dana confirmed that the person who accepted is Ashley.)*

**Why this priority**: coaches are the first staff a club needs each season. Rosters, play counts, weigh-ins and messaging all hang off "who coaches this team".

**Independent Test**: Use Fall 2027 with no coaches, one admin, and a second adult who has signed in.
1. Invite that adult to coach 3rd–4th White as head coach.
2. Accept as that adult.
3. Confirm as the admin.

Then check:
- The team page lists them as head coach.
- The Staff page lists them under Coaches.
- The org activity shows the invite, the acceptance and the confirmation.
- The new coach has a Teams tab with 3rd–4th White in it, and no Admin tab.

**Acceptance Scenarios**:

1. **Given** the Staff page, **When** the admin taps **Invite staff**, **Then** step 1 asks "What will they do?" and lists each role an admin may invite, with its label and its plain-language description from the role's definition. In this slice that is Admin and Coach. Choosing Admin continues to 002's admin invite details unchanged.
2. **Given** step 1 with Coach chosen, **When** the admin taps **Next**, **Then** step 2 shows:
   - the person's name;
   - their email address *(Changed by 025 (2026-12-20): the phone number option is removed)*;
   - a team, grouped by division, defaulting to the Staff page's season, with each team's current coaches or "No coach";
   - **As**: Head coach or Assistant;
   - **Create invite link**.
3. **Given** a team page, **When** the admin taps **Add a coach** and then **Invite a new coach**, **Then** step 2 opens with that team already chosen and step 1 is skipped.
4. **Given** a team that already has a head coach, or a pending invite for one, **When** step 2 shows that team, **Then** Head coach can't be chosen there, and the form says who holds it ("Luis Ortega is head coach").
5. **Given** a valid step 2, **When** the admin taps **Create invite link**, **Then** the share sheet opens with the link, as in 002. The team page and Staff page show the person as "invite pending".
6. **Given** a coach invite link, **When** the invitee opens it while signed in, **Then** they see:
   - who invited them;
   - the org and its league;
   - "Coach: head coach of 3rd–4th White (Fall 2027)";
   - that no second sign-in step is needed.

   They can accept or decline. Accepting works only when they are signed in with the email address the invite is for, and it takes effect at once (see 7). *(Changed by 025 (2026-12-20): replaces: once accepted, it waits for an admin to confirm.)*
7. **Given** a coach invite, **When** the invitee accepts it with the invited email address, **Then** *(Changed by 025 (2026-12-20): was: an acceptance awaiting confirmation that an admin confirms)*:
   - the person becomes an active coach of that org, assigned to the team in the invited position;
   - their phone gets the Teams tab on its next load;
   - one activity line reads "Ashley Moore joined as head coach of 3rd–4th White (Fall 2027)".
8. **Given** the invite lifecycle (pending, revoke, Share again, decline, expiry after 7 days; Changed by 025 (2026-12-20): no reject: nothing waits), **Then** it behaves exactly as 002's admin invite does, with the same notices to admins.

---

### User Story 2 - Put staff on teams and change their place (Priority: P1)

Ray Dawson already coaches 3rd–4th Gold, and 5th Navy needs a head coach. Dana opens 5th Navy, taps **Add a coach**, picks Ray from the club's staff and chooses Head coach. Later Kendra takes over 3rd–4th Navy, so Dana makes Kendra head coach and Luis an assistant. When Ray leaves the club, Dana opens his staff page and removes him from staff.

**Why this priority**: most coaches return each season or cover a second team. Inviting them again would be busywork and would lose their history.

**Independent Test**: Use Fall 2027 with Luis (head) and Kendra (assistant) on 3rd–4th Navy, and Ray on 3rd–4th Gold.
1. Add Ray to 5th Navy as head coach.
2. Swap Luis and Kendra.
3. Remove Ray from staff.

Then check:
- each team page and the Staff page after every step;
- one activity line per change;
- Ray's Teams tab is gone after the last step, on a phone where he's already signed in.

**Acceptance Scenarios**:

1. **Given** a team page, **When** the admin taps **Add a coach**, **Then** a picker lists the org's active staff by name, admins included, each with what they coach this season, and offers **Invite a new coach** at the top. People already on this team are shown but can't be picked.
2. **Given** the picker, **When** the admin picks Ray and chooses Head coach, **Then**:
   - Ray is assigned to 5th Navy;
   - the team page lists him;
   - focus returns to the Coaches card;
   - the activity reads "Dana Whitfield added Ray Dawson as head coach of 5th Navy (Fall 2027)".

   No invite or acceptance is needed, because Ray is already on staff.
3. **Given** a coach row on a team page, **When** the admin taps it, **Then** a coach-on-team sheet offers:
   - **Make head coach** (or **Make assistant**);
   - **Remove from this team**;
   - **See all of Ray's teams**, which opens his staff page.
4. **Given** a team whose head is Luis, **When** the admin makes Kendra head coach, **Then** the sheet asks "Luis Ortega is head coach. Make Kendra Price head coach and Luis an assistant?". Confirming swaps both in one change, with one activity line: "Dana Whitfield made Kendra Price head coach of 3rd–4th Navy (Fall 2027); Luis Ortega is now an assistant".
5. **Given** a staff member's page, **When** it loads, **Then** it shows:
   - their name;
   - their roles in this org ("Coach", or "Admin · Coach");
   - their teams grouped by season (non-archived seasons only), each with head or assistant;
   - **Remove from staff**, unless that would remove an admin (002's own Remove admin governs admins).
6. **Given** a coach's staff page, **When** the admin taps **Remove from staff** and confirms "Remove Ray Dawson from staff? Ray Dawson comes off 3rd–4th Gold and 5th Navy.", **Then**:
   - the coach membership ends;
   - all of his team assignments end in the same change;
   - his access ends at once, including on phones where he's signed in;
   - the activity reads "Dana Whitfield removed Ray Dawson from staff (was coach of 3rd–4th Gold and 5th Navy)".

---

### User Story 3 - A coach sees their teams (Priority: P1)

Luis signs in and finds a Teams tab instead of Admin. It lists 3rd–4th Navy under Fall 2027, with Kendra as his assistant. The team page shows the division, its weight limit, the season dates, his co-coach and the club's admins by name. If he can't coach this season, he can step down.

**Why this priority**: assigning coaches has little value if the coach can't see the assignment. The read-only page is also where rosters and play counts will appear later.

**Independent Test**: Sign in as Luis, a coach of 3rd–4th Navy only.
1. The tab bar shows Kids, Teams, Activity and Account, with no Admin tab.
2. Teams lists only 3rd–4th Navy.
3. Its page shows the team details, co-coaches and admin names, and nothing editable apart from **Step down from this team**.
4. Calls to the service for any other team, division, season, staff list, invite or activity of the org are refused.

**Acceptance Scenarios**:

1. **Given** an adult assigned to at least one team in a non-archived season of any org, **When** they open the app, **Then** a **Teams** tab appears after Kids. It is grouped by org (the org name is shown only when there are several), then by season with its status ("Upcoming", "In season"). Each team row shows the team, the coach's position and the other coaches ("Head coach · with Kendra Price").
2. **Given** an adult who is both an admin and a coach (Marcus), **Then** they see both the Admin tab and the Teams tab. Teams lists only the teams they coach.
3. **Given** a team row in Teams, **When** the coach taps it, **Then** a read-only team page shows:
   - the team name, its division, the range and weight limit, and the season name and dates;
   - a Coaches card with each coach's name and position, the caller marked "(you)";
   - an Org contacts card with the admins' names only;
   - a dashed Roster placeholder ("Players appear here once registration is built.");
   - **Step down from this team**.
4. **Given** the team page, **When** the coach taps **Step down from this team** and confirms, **Then**:
   - their assignment ends;
   - they return to Teams with "You stepped down from 3rd–4th Navy.";
   - the org activity reads "Luis Ortega stepped down from 3rd–4th Navy (Fall 2027)".

   A coach with no teams left stays on staff. Teams then says "You're not on a team right now. An admin of Boerne Youth Chargers can add you to one."
5. **Given** a coach, **Then** they cannot see, by the app or by calling the service directly:
   - other teams, other divisions or seasons beyond what their own team pages show;
   - the staff list or invites;
   - invitees' phone numbers or emails;
   - anyone's MFA status;
   - the org activity;
   - any child or family data.

---

### User Story 4 - See the club's staff and the gaps (Priority: P2)

Before the season Dana wants to know who's coaching what and which teams still need someone. She opens Staff from the org page.

**Why this priority**: finding the gaps is the job admins do most in August. The data exists once US1–US2 land; this is the view over it.

**Independent Test**: With the example staff, the org page row reads "Staff · 5 coaches, 3 teams without a coach". The Staff page lists the coaches and those three teams, and By team shows each team with its coaches.

**Acceptance Scenarios**:

1. **Given** the org page, **When** it loads, **Then** below the Admins card a **Staff** row summarises the Staff page's season. Examples: "Staff · 5 coaches, 3 teams without a coach", "Staff · 5 coaches, every team has one", "Staff · No coaches yet". The 5 counts Ashley's pending invite. Tapping it opens the Staff page.
2. **Given** the Staff page, **When** it loads, **Then** it shows:
   - a season choice (defaulting as in FR-015);
   - a **By role** / **By team** switch, starting on By role;
   - **Invite staff**.

   **By role** lists the Coaches section: each person once, with their positions and teams ("Head coach, 3rd–4th Gold and 5th Navy"), "also an admin" where true, and pending invites marked "invite pending". Then a **Teams without a coach** card lists the season's active teams that have no coach and no pending coach invite.
3. **Given** By team, **Then** each division lists its active teams, each with its coaches, or "No coach" with **Add a coach**.
4. **Given** a person row, **When** tapped, **Then** their staff page (US2-5) opens. A pending invite row offers 002's pending-invite actions (Share again, Revoke), and its row also shows the team and position.

---

### User Story 5 - Roles can change without rebuilding access (Priority: P2)

The partners decide that "team manager" should be a role too, with the same view as a coach. The operator adds a role definition with the coach's permissions and a label and description. Admins can invite team managers straight away, and the new role sees exactly what coaches see. No access rule is rewritten and no app update is needed.

**Why this priority**: the user is still negotiating the role list. This story makes that negotiation cheap.

**Independent Test**: In a test database, add a role "team manager", scoped to a team, with the same permissions as coach.
1. Invite and confirm a team manager on 3rd–4th White. They see that team exactly as a coach would, and the role picker, Staff page and activity show the label "Team manager".
2. Retire the role. It is no longer offered in step 1, and existing holders keep their access until removed.
3. Give a test role an admin-only permission without needing MFA. The change is refused.

**Acceptance Scenarios**:

1. **Given** a role definition added by the operator, **Then** it appears in step 1 of Invite staff with its own label and description. Its holders get exactly its permissions, and every screen shows its label.
2. **Given** a role whose permissions are changed, **Then** its holders' access changes on their next request, with no app release.
3. **Given** a retired role, **Then** it can't be granted or invited any more. Its pending invites can still be revoked but not accepted or confirmed. Existing holders keep it until an admin removes them, and history keeps showing its label.
4. **Given** a role definition that holds any permission marked as needing MFA, **Then** the role must need MFA. A definition that doesn't is refused when it is saved. Org admin and treasurer must always need MFA (constitution), pinned by a test even before treasurer exists.

---

### Navigation and focus contract (new and changed views)

Admin views live in the Admin tab's stack. Coach views live in the new Teams tab's stack.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Org page (changed: Staff row) | As 002 | As 002; the Staff row shows current counts | n/a |
| Staff page (new) | Top; focus on the "Staff" heading | Restores its scroll; focus returns to the row or button that opened the view above | n/a (not linkable in this slice) |
| Staff member page (new) | Focus on the person's name heading | Returns to the opener (Staff page, team page or coach sheet) at the row that opened it | n/a |
| Invite staff, step 1 (new) | Focus on "What will they do?" | Cancel closes the flow without asking (nothing typed yet) and returns to the opener | n/a |
| Invite staff, step 2 coach (new) | Focus on the name field, keyboard up | Back to step 1 keeps what was typed. Cancel asks "Discard this invite?" if anything was typed | n/a |
| Invite staff, step 2 admin | 002's invite form, unchanged | Back to step 1, as above | n/a |
| Team page, admin (new, between division page and Edit team) | Focus on the team name heading | Restores scroll; focus returns to the Coaches card, or to **Edit team** if that opened the view above | n/a |
| Add a coach picker (new) | Focus on the title; **Invite a new coach** is first | Returns to the team page at the Coaches card | n/a |
| Coach-on-team sheet (new) | Focus on the sheet title ("Kendra Price, 3rd–4th Navy") | Dismiss returns focus to that coach's row | n/a |
| Edit team (005, moved) | As 005 | Returns to the team page, not the division page | n/a |
| Teams tab root (new) | Top; focus on the "My teams" heading | Restores scroll; focus returns to the team row that was opened | n/a |
| Coach team page (new) | Focus on the team name heading | Returns to Teams at that team's row | n/a |
| Invite acceptance (changed) | As 002, showing role and team | As 002 | As 002 (from the invite link) |

After a write:
- **Add a coach**, a position change and **Remove from this team** close the picker or sheet with `back()`. The team page shows and announces the change, for example "Added Ray Dawson as head coach."
- **Create invite link** closes the invite flow with `dismissTo` the opener: the Staff page, or the team page.
- **Remove from staff** returns to the Staff page with `dismissTo`, announcing "Removed Ray Dawson from staff."
- **Step down** returns to the Teams root with `dismissTo`, with the notice in US3-4.
- A team removed or archived by someone else while open: the admin sees 005's "This team was removed." The coach sees "You're no longer on this team." and returns to Teams.

Controls that leave a view:
- **Admin and every other tab:** as in 002, 004 and 005, from every view above.
- **Teams:** tapping it returns to its root at the top, and tapping it again scrolls to the top. Another tab keeps the Teams stack.
- **A coach whose last assignment in an org ends while they're in it** (removed from staff, or removed from the team they have open) sees "You're no longer a coach of 3rd–4th Navy." and returns to the Teams root. If they have no teams anywhere, the Teams tab disappears on its next load and they land on Kids.
- An unsaved form left this way doesn't ask first.

### Visual design

The 001 theme tokens and the cards, list rows and buttons from 004 and 005 apply. Boards on canvas https://claude.ai/artifact/SCpcVdBYXQhimJaVXojsRJ:
- **C · Staff page**: the Staff page, with the Office section left out until 006b.
- **I2 · Invite step 1** and **I2 · Invite step 2 (coach)**: the invite flow. In step 1, only Admin and Coach are offered in this slice; the role labels and descriptions come from role definitions, not from the app.
- **K1 · Team page**: the admin team page.
- **V1 · Coach home** and **V1 · Coach team**: the Teams tab. The board's "My teams" back label stays; the tab itself is labelled **Teams**.

Layouts A and B (People card), I1, K2's assign-from-person screen, V2 (registrar view, which is 006b) and the background-check board were not chosen.

Changes from the boards:
- **Coach team page's org contacts** show admins' names only, as drawn. No phone numbers or emails (Principle II).
- **A staff member page** exists even with K1. Rows on C have chevrons, and removing a coach from staff needs a home. It is K2-Person without the assign-from-person button; assigning is done from the team page (K1).
- **The Staff row on the org page** replaces C's caption. It sits below the Admins card.

### Edge Cases

- **Coach without a team.** A coach whose last assignment ends stays on staff with no team. The Staff page shows them as "Coach · no team this season", and they can be added to a team again.
- **Assignments across seasons.** Assignments belong to a team, so a coach of Fall 2027 is not automatically on Spring 2028. Copying a season (004/005) copies no coaches.
- **Archived team.** Its coaches stay recorded, read-only. The team leaves coaches' Teams tabs and the Staff page's counts. Restoring the team brings them back.
- **Archived season.** Its teams leave Teams. Admins still see coaches on the season's read-only team pages.
- **Deleting a team** (005) is refused while it has any coach or pending coach invite: "Remove 3rd–4th Navy's coaches first, or archive it." This settles 005 FR-013's "delete rules will tighten".
- **Team moved to another division** (005): its coaches move with it.
- **Team archived or deleted while a coach invite to it is pending.** Deleting is refused (above). Archiving is allowed. Accepting that invite adds the person as a coach with no team, and the accept screen says "3rd–4th White was archived. Ashley Moore will join with no team."
- **Two admins race for one head coach slot.** One wins. The other gets 409 `edit_conflict` with who and when, and the sheet refreshes.
- **Inviting someone already on staff.** As in 002, Changed by 025 (2026-12-20): the invite is for an email address, and only a person signed in with that address can accept it. If an existing coach accepts, accepting adds the assignment to their existing coach membership instead of creating a second one. If they already coach that team, the invite closes as 002's does for an existing admin ("already on this team"), with an activity line.
- **An admin coaches.** Marcus has both roles. Removing him from staff ends only his coach role; his admin role is untouched. 002's Remove admin ends only the admin role.
- **Retry after a lost connection.** Invites, assignments and position changes can be retried without duplicates (ADR 0014). A replay returns what was saved.
- **Coach of two orgs.** Teams groups by org. Nothing crosses orgs.
- **Guardian who coaches.** Their Kids tab is unchanged. Coaching gives no access to other families, and guardianship gives no staff access.

## Requirements *(mandatory)*

### Functional Requirements

**Roles as data**
- **FR-001**: The system MUST keep roles as definitions, not as a fixed list. Each definition has:
  - a stable key;
  - a label and a one-line description shown to people;
  - whether it needs MFA;
  - its scope: the whole org, or a team;
  - whether admins may invite to it from the phone;
  - whether it is retired;
  - its set of permissions.

  This slice defines **Org admin** (org scope, needs MFA, every permission) and **Coach** (team scope, no MFA, the "see my own teams" permission).
- **FR-002**: Permissions MUST be a fixed list defined by the product, each naming one capability. This slice's list:
  - see season setup (seasons, divisions, teams);
  - change season setup;
  - see staff (people, roles, invites and their contact details);
  - manage staff (invite, confirm, assign, remove);
  - see org activity;
  - manage admins' MFA;
  - see my own teams.

  Each permission says whether holding it needs MFA. All of them except "see my own teams" do in this slice.
- **FR-003**: Every access check MUST ask about a permission, never a role key. This covers rules in the database, checks in the service, and which tabs, cards and buttons the app shows. A new role with existing permissions MUST therefore need no change to any access rule or any app release.
- **FR-004**: A role definition that holds a permission needing MFA MUST itself need MFA. A definition that breaks this is refused when saved. The roles with keys org admin and treasurer MUST need MFA whenever they exist (constitution). Both rules are pinned by automated tests.
- **FR-005**: Only the operator MUST be able to add, change or retire role definitions. This is platform-wide, the same for every org, and audited with the operator as actor. Org admins can't define roles in this slice.
- **FR-006**: Retiring a role MUST stop new grants and invites, keep existing holders' access until an admin removes them, keep its label in history, and let its pending invites be revoked but not accepted. A role definition MUST NOT be deleted while anything refers to it.

**Access narrowed to permissions (fixes 004 plan R7)**
- **FR-007**: Every existing org-data read and write MUST require the specific permission it needs. A membership in some role MUST NOT by itself give any access to:
  - leagues, the organization, memberships, invites and invite contacts;
  - seasons, divisions and teams;
  - the audit log and org activity;
  - co-admins' names and MFA status.

  Admins' access MUST be exactly what it is today.
- **FR-008**: The MFA check (002 FR-006 and FR-007) MUST apply to a request whenever the permission it uses needs MFA, whatever role grants it. A permission that doesn't need MFA works without the check.
- **FR-009**: A coach MUST be able to read only:
  - the teams they're assigned to, in non-archived seasons;
  - those teams' divisions (name, range, weight limit) and seasons (name, dates, status, as-of date);
  - the names and positions of those teams' coaches;
  - the names of the org's admins;
  - the org's and league's names.

  Nothing else in the org is readable to them, including other teams, invites, contact details, MFA status, activity and any child or family data (Principles I, II and VI). Coaches write nothing except stepping down (FR-018).

**Holding roles**
- **FR-010**: One adult MUST be able to hold several roles in one org (Admin and Coach), each recorded and ended separately.
- **FR-011**: A team-scoped role MUST be held through assignments: adult, team, role, and position (head coach or assistant for Coach), each with who made it and when. A coach MAY be assigned to any number of teams, in any seasons of the org. A team MUST have at most one head coach and at most 6 coaches, pending invites included.
- **FR-012**: An org MUST have at most 100 staff memberships plus pending staff invites, admins excluded. 002's limit of 10 admins plus pending admin invites is unchanged.

**Invites**
- **FR-013**: Admins MUST invite staff through 002's invite flow, extended with a role and, for a team-scoped role, a team and position. The two-step layout (I2) offers only roles that are not retired and are invitable by admins. Link rules (unguessable, single use, 7 days), share sheet, revoke, Share again, decline, acceptance screen, notices and audit are 002's, as amended by 025 (no admin confirmation; the invite is for an email address). The acceptance screen shows the role's label, the team and position, and whether the role needs a second sign-in step.
- **FR-014**: Accepting a coach invite MUST, in one change, create or reuse the person's coach membership in the org and assign them to the invited team in the invited position. If the position is no longer free (a head was added meanwhile), they join as an assistant and the accept screen and notices say so, with no override. If the team was archived, they join with no team and are told. If the role was retired, accepting is refused. *(Changed by 025 (2026-12-20): decided at accept; was: the admin's confirmation offered to confirm as an assistant or reject.)*

**Staff pages and the team page**
- **FR-015**: The Staff page and the org page's Staff row MUST use one season, chosen in this order:
  1. the season whose dates include today;
  2. otherwise, the soonest upcoming season;
  3. otherwise, the most recently ended season that isn't archived.

  The Staff page lets the admin pick any non-archived season. With no season, the row reads "Staff · No seasons yet" and the page has no Teams sections.
- **FR-016**: Tapping a team on 005's division page MUST open the team page (K1), not the Edit team form. The team page shows the team's details, a Coaches card (head first, then assistants by name, then pending invites), **Add a coach** (FR-011's limits apply), the dashed roster placeholder and **Edit team**. Edit team keeps 005's rename, move, archive and delete.
- **FR-017**: An admin MUST be able to:
  - assign an existing staff member to a team as head or assistant;
  - change a coach's position, swapping with the current head in one change when making someone head;
  - remove a coach from a team;
  - remove a person from staff, which ends that staff membership and all its assignments at once and doesn't touch an admin role they also hold.

  Access ends at once, including on phones where the person is signed in.

**Coaches**
- **FR-018**: A coach MUST be able to step down from a team they're assigned to, with a confirmation. Their staff membership stays.
- **FR-019**: The Teams tab MUST appear for any adult with at least one assignment to a team in a non-archived season of any org, and only for them. It is placed after Kids. The Admin tab keeps 002's rule (an active admin membership).

**Audit, activity and concurrency**
- **FR-020**: Each of these MUST write one append-only audit entry with who, when, what, and before and after (Principle IV):
  - staff invite events (as 002, with role, team and position);
  - assigned to a team;
  - position changed (one entry for a swap);
  - removed from a team;
  - stepped down;
  - removed from staff;
  - the operator adding, changing or retiring a role definition.
- **FR-021**: These MUST appear in the org's activity (admins only) in plain language, with the season in parentheses:
  - "Dana Whitfield invited Ashley Moore to be head coach of 3rd–4th White (Fall 2027)"
  - "Ashley Moore joined as head coach of 3rd–4th White (Fall 2027)"
  - "Dana Whitfield added Ray Dawson as head coach of 5th Navy (Fall 2027)"
  - "Dana Whitfield made Kendra Price head coach of 3rd–4th Navy (Fall 2027); Luis Ortega is now an assistant"
  - "Dana Whitfield removed Kendra Price from 3rd–4th Navy (Fall 2027)"
  - "Luis Ortega stepped down from 3rd–4th Navy (Fall 2027)"
  - "Dana Whitfield removed Ray Dawson from staff (was coach of 3rd–4th Gold and 5th Navy)"

  Invite events notify admins as in 002 FR-019. Assignment changes notify only the coach concerned (FR-025), not admins. Role-definition changes appear in no org's activity.
- **FR-025**: The coach concerned MUST get a notice in their Activity tab when:
  - they are confirmed as a coach;
  - an admin adds them to a team;
  - their position changes, including both people in a swap;
  - they are removed from a team or from staff;
  - their coach invite is rejected.

  Example: "Dana Whitfield added you as head coach of 5th Navy (Fall 2027)". Stepping down sends nothing to the coach who stepped down.

  The same notices are pushed under a separate "staff notices" consent (Principle VII, ADR 0009). It is asked once, with the 001 explanation-screen pattern: right after a coach invitee taps Accept, or else the first time the Teams tab opens (for staff who never accepted an invite). Push text carries no names, org or team (001 FR-024), for example "You've been added to a team. Open the app to see it."
- **FR-022**: Position changes and removals based on stale data MUST be refused with who changed it and when (ADR 0014, 409 `edit_conflict`). Invites and assignments MUST be safe to retry, with client-chosen ids.

**Quality**
- **FR-023**: Every new screen MUST meet the 001 bar: phone-sized, WCAG 2.1 AA, Dynamic Type, VoiceOver and TalkBack labels, both themes, 44-point targets, and theme tokens only (Principles XI and XIII). Focus and scroll follow the navigation and focus contract above.

**Later slices**
- **FR-024**: The structure MUST let later slices do the following without changing what this slice's screens do:
  - add registrar and treasurer as role definitions with existing or new permissions (006b);
  - add league-scoped roles (007);
  - add background-check status per staff member (later compliance slice, Principle XII);
  - add new permissions for registrations, payments and rosters.

### Key Entities

Purpose and sensitivity per field (Principle II).

- **Role definition** (new). Platform-wide, not personal data.
  - Fields: key, label, description, needs MFA, scope (org or team), invitable by admins, retired flag, created and changed by the operator and when.
- **Permission** (new). A fixed, product-defined list. Each has a key, a plain description and "needs MFA".
- **Role permission** (new). Which permissions a role definition holds.
- **Membership** (changed). Now refers to a role definition instead of the fixed admin role. One active membership per adult, org and role, as today.
- **Team assignment** (new). Organization, team, membership (adult and role), position, created by and when, ended by and when and why (removed, stepped down, left staff), and a version for edit conflicts.
  - Purpose: who coaches what.
  - Readable by admins, and by the coaches of that team for its own rows.
- **Staff invite** (002's admin invite, extended). Gains role, team and position. The invitee's phone or email stays readable only with "see staff" (002 FR-024).
- **Audit entry**: as in 002 and 005, with staff event kinds.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can invite a new coach to a team in under 45 seconds on a phone, from the team page to the share sheet.
- **SC-002**: An admin can put an existing staff member on a team in under 15 seconds from the team page.
- **SC-003**: A coach reaches their team's page in two taps from opening the app (Teams tab, team row).
- **SC-004**: Isolation tests over at least three orgs in two leagues show zero reads by a coach of anything outside FR-009. This holds for every existing org-data read, called directly against the service and the database, and includes other teams in the coach's own org. Admins' reads and writes from 002, 004 and 005 pass unchanged.
- **SC-005**: Adding a test role definition with existing permissions gives its holders the matching access, with zero changes to access rules or app code. A test proves this.
- **SC-006**: Every change in FR-020 produces exactly one audit entry and, where FR-021 says so, one activity line, in 100% of the acceptance runs.
- **SC-007**: A team never has two head coaches, including under concurrent changes and direct service calls with stale data.
- **SC-008**: Every new screen passes the automated accessibility checks in light and dark themes at the largest text size, and a screen-reader pass is recorded in the feature's verification (Principle XI). While device runs are paused, the recorded pass becomes a release blocker.

## Assumptions

- **Unchanged from 002, 004 and 005:** admins' equal powers, the MFA check, invite link rules, org activity, seasons, divisions and teams. Admin access must not regress.
- **Coach access to child data:** none in this slice. Rosters, players and any coach view of minors come with registration, under Principles II and VI.
- **Role definitions are changed by a migration** in this slice (audited as the operator). Operator CLI commands for roles are a small follow-up if the partners want to change roles without a deploy.
- **Limits are proposed defaults** the plan may adjust with a reason: 6 coaches per team, 100 staff per org, 7-day invites.
- **Coach notices:** coaches are told about changes to their own place (FR-025), in the app and by push under their own consent. Admins aren't pushed about assignment changes.
- **ADR 0010 is amended:** team-level roles are held through assignments, not a team column on membership, because one membership per adult, org and role must cover several teams. 0010 is then accepted. 0011 is accepted as is. A new ADR records roles and permissions as data.
- **Tests:** iOS simulator and Maestro runs are paused (since 2026-12-01). This slice's phone flows are written and checked statically but not run, and the wrap-up lists them. 005's flows that open Edit team from the division page are updated to go through the team page. Service, database and component tests run as usual.

## Out of Scope / Follow-ups

- **006b:** registrar and treasurer roles, their views and the Office section of the Staff page.
- **Background checks:** status per staff member (Principle XII), certifications, and blocking unchecked coaches. Later compliance slice.
- **Roles:** per-league or per-club custom roles; operator CLI commands for roles.
- **Coach views and actions:** seeing past seasons; coaches inviting their own assistants.
- **Rosters**, players, messaging and any coach access to children or families.
- **Release blockers:** 16 (004) and 17 (005), whose phone flows are unrun, stay open.

## Changed after approval

Made at the plan gate on 2026-12-02. Each can be undone until implementation starts.

| What | Change | Why |
|---|---|---|
| Coach notices (FR-021, new FR-025, Assumptions) | Coaches get an in-app notice, and a push under a new "staff notices" consent, when they're confirmed, added, moved between head and assistant, removed, or their invite is rejected | User's answer at the plan gate ("it would be a little confusing if they didn't"). Consent is asked right after Accept, with the first Teams-tab open as the fallback (plan D19, approved with the plan) |
| Remove-from-staff text (US2-6) | Uses the person's name, not "He" | The product stores no gender (plan SI-20) |
| Role descriptions (US1-1) | Board I2's wording: "Everything: seasons, teams, people and settings. Needs the Face ID step." and "Sees only the teams they coach. Rosters and play counts come later." | Plan Q4 |
| Merge rule | 006 may merge on `VERIFY_E2E=0 scripts/verify` plus validated phone flows; the unrun flows become release blocker 18 | User's answer Q1 (simulator runs paused) |
| Plan defaults SI-1 to SI-20 | Taken as written in plan.md, except SI-5 (replaced by the coach-notice row above) | Approved with the plan |

### After review (2026-12-02)

These were made in the review-fix round. Each can be undone until the PR merges.

| What | Change | Why |
|---|---|---|
| Remove-from-staff activity line (US2-6, FR-021) | "(was coach of 3rd–4th Gold and 5th Navy)" replaces "(coached …)". Lines are built from the role's own label, so a team manager reads "(was team manager of …)". | FR-003: there's no role-specific verb (principal-engineer review) |
| Org-scoped non-admin roles in activity | "invited Pat to be registrar", "Pat joined as registrar", "(was registrar)": no "of a team" | Ready for 006b without a code change (FR-024) |
| Missing invite role | When no role is given, the server picks the invitable, live, org-scoped role that can manage staff. It returns 422 if there is none. Before, it fell back to a hard-coded admin key. | FR-003, FR-006 (retiring or replacing the admin role) |
| Activity history | Audit entries freeze a role's scope, admin flag and positions as they were at the time of the event | FR-006: history keeps its meaning after a role is changed |
| Coaches' raw rows | A coach can read only their own assignment row; team rows come through the read functions only | FR-009 (security review) |
| Self-confirm | An admin can't confirm their own acceptance of any staff invite | 002 FR-016 (security review) |
| 002 invite, accept and confirm screens | Wording comes from the role (label, needs MFA, admin or not). Admin wording is unchanged. | FR-003; before, coaches were told they'd become admins (principal-engineer review) |
| Invite acceptance (025, 2026-12-20) | Accepting grants the role at once; invites are for an email address and only that address can accept; FR-006, FR-013, FR-014, US1 and two edge cases amended; self-confirm no longer exists | Owner decision (TestFlight feedback), ADR 0025 |
