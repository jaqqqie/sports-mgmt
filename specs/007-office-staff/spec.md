# Feature Specification: Office staff: registrar and treasurer

**Feature Branch**: `007-office-staff`, branched from `main` at aa47dda (after 006a and its retro merged).

**Created**: 2026-12-03

**Status**: Approved 2026-12-03

**Input**: Slice 006b, the second half of `specs/006-staff-roles` ("Slicing", "Out of scope", FR-024). Spec Kit numbers it 007, so the league-scoped roles that the 006 docs call "007" become 008.

Decided with the user on 2026-12-03 from canvas https://claude.ai/artifact/4Pav4MvpGoSwi3nS9i5t3b:
- **Registrar and treasurer are two role definitions**, with no new access rules:
  - org-wide;
  - invitable by admins;
  - both need MFA;
  - each holds only "see season setup".
- **No new permissions.** Registrations and payments get theirs with their own data. Each role's description says what comes later.
- **MFA (006 plan risk R6):** every permission used in the Admin tab needs MFA, and the database enforces that. The Admin tab's MFA gate keeps its rule and is correct by construction.
- **Their view is V2a:** today's org page in the Admin tab, with cards shown by permission and season setup read-only. No new screen.
- **The Staff page uses layout O2:** one card per staff role, titled with the role's plural label.
- **Removing someone with several staff roles follows board P:** "Remove as <role>" for each role, and "Remove from staff" for all of them.
- **The invite share text stays as it is (R10).** It is built from the role label and names no club.
- **The org page's Staff row is unchanged.**

**Sources**:
- Constitution v1.0.0:
  - Principles I, II, IV, VII and XI;
  - Additional Constraints: org admins and treasurers use MFA.
- `specs/006-staff-roles`: spec (incl. "Changed after approval" and "After review"), plan, data-model §9, contracts.
- ADRs 0010, 0011, 0014 and 0015, the last amended by this feature.
- `docs/beginnings.md`, and `docs/research/2026-11/02-domain-rules.md` §2.1 and §2.7: an association has a president, a registrar and a treasurer. Registrars check eligibility documents, and treasurers report on money.

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The org is Boerne Youth Chargers (HCYFL), with 005's Fall 2027 season (Aug 3 – Nov 14, 2027): 4 divisions and 8 teams.

"Admin" means an active org admin who has passed the MFA check: Dana Whitfield or Marcus Reyes.

Example staff (006's, plus office staff):
- **Coaches:**
  - Luis Ortega: head coach of 3rd–4th Navy.
  - Kendra Price: assistant on 3rd–4th Navy.
  - Ray Dawson: head coach of 3rd–4th Gold and 5th Navy.
  - Marcus Reyes: an admin and head coach of 6th Navy.
  - Ashley Moore: pending invite as head coach of 3rd–4th White.
- **Priya Natarajan:** registrar, and also assistant on K–2nd Navy.
- **Tom Becker:** treasurer.
- **Jordan Ellis:** a pending registrar invite.
- **Teams without a coach:** K–2nd Gold and 5th Gold.

### User Story 1 - Invite a registrar or treasurer (Priority: P1)

Dana opens Staff, taps **Invite staff**, chooses Registrar, enters Jordan Ellis and an email address, and shares the link by text. Jordan opens it signed in with that address, sees what a registrar does and that it needs a second sign-in step, and accepts. Jordan is a registrar at once. Jordan opens Admin, *(%swas: a phone number, and Dana confirmed.)*  sets up the second sign-in step, and sees the club's seasons read-only.

**Why this priority**: clubs need their registrar on the app before registration opens. Setting up the treasurer and their second sign-in step early means payments can start on day one.

**Independent Test**: Use Fall 2027 with an admin and a second adult who has signed in.
1. Invite that adult as registrar.
2. Accept as them.
3. Confirm as the admin.
4. As the new registrar, open Admin and set up the second sign-in step.

Then check:
- the Staff page lists them under Registrars;
- the activity shows the invite, the acceptance and the confirmation;
- the registrar sees the org page with the Seasons card only, and nothing editable.

**Acceptance Scenarios**:

1. **Given** the Staff page, **When** the admin taps **Invite staff**, **Then** step 1 lists Admin, Registrar, Treasurer and Coach, in the roles' order. Each shows the label and description from its role definition:
   - Registrar: "Sees seasons, divisions and teams. Registrations and eligibility documents come later. Needs the Face ID step."
   - Treasurer: "Sees seasons, divisions and teams. Payments and reports come later. Needs the Face ID step."
2. **Given** step 1 with Registrar or Treasurer chosen, **When** the admin taps **Next**, **Then** step 2 asks for the name and an email address *(%sthe phone number option is removed)*, with no team or position, and offers **Create invite link**. It is 002's invite form, titled "Invite a registrar" (or "Invite a treasurer").
3. **Given** a valid step 2, **When** the admin taps **Create invite link**, **Then**:
   - the share sheet opens with "Dana invited you to be a registrar on [App name]. Open this link on your phone: …";
   - the Staff page shows Jordan Ellis under Registrars as "Invite pending".
4. **Given** the invite link, **When** the invitee opens it while signed in, **Then** they see:
   - who invited them, and the org with its league;
   - the role's label and description;
   - "This role needs a second sign-in step. After you accept, you'll set it up on this phone. *(Changed by 025 (2026-12-20): was: "After an admin confirms you".)*";
   - Accept and Decline.
5. **Given** a registrar or treasurer invite, **When** the invitee accepts it with the invited email address, **Then** *(Changed by 025 (2026-12-20): was: an acceptance awaiting an admin's confirmation)*:
   - the person gets an active registrar membership;
   - the activity reads "Jordan Ellis joined as registrar";
   - Jordan gets the notice "You’re now registrar of Boerne Youth Chargers. You'll set up your second sign-in step next time you open Admin." (Changed by 025, 2026-12-20: it read "Dana Whitfield confirmed you as registrar…".)
   - Jordan's phone shows the Admin tab on its next load.
6. **Given** a newly confirmed registrar or treasurer opens Admin, **Then** 002's MFA gate asks them to set up and pass the second sign-in step before any Admin screen. It doesn't ask them about admin updates (FR-009).
7. **Given** the invite lifecycle (revoke, Share again, decline, reject, expiry after 7 days, already holding the role), **Then** it behaves as 006's staff invites do. Admin notices and activity lines use the role's label: "Dana Whitfield invited Jordan Ellis to be registrar", "Dana Whitfield cancelled the registrar invite for Jordan Ellis". An existing registrar who accepts a registrar invite closes it as "already a registrar".

---

### User Story 2 - A registrar or treasurer sees the club's setup (Priority: P1)

Priya signs in. Her tab bar shows Kids, Teams (she coaches K–2nd Navy), Activity, Account and Admin. In Admin she passes the Face ID step and sees Boerne Youth Chargers with its Seasons card. She opens Fall 2027 and its divisions and teams, all read-only. Tom sees the same, without a Teams tab.

**Why this priority**: assigning a role does nothing unless the person can use it. Season setup is the one thing that exists today that both jobs need: which divisions and teams there are, and their limits.

**Independent Test**: Sign in as a registrar with no other role.
1. Admin shows the gate, then the org list and the org page.
2. The org page shows only the Seasons card.
3. Season, division and team pages have no edit, add, copy, archive, delete or coach actions, and no coach names.
4. Calls to the service for anything beyond season setup are refused: staff, invites, contacts, activity, MFA status, writes.

**Acceptance Scenarios**:

1. **Given** a registrar or treasurer who has passed the check, **When** they open the org page, **Then** they see:
   - the org's name and league;
   - the Seasons card, with each non-archived season's status, division count and team count;
   - no Admins card, Staff row, Activity card or backup-admin card;
   - no add-season or copy-season actions.
2. **Given** a season, division or team page, **Then** it is read-only:
   - names, dates, the "as of" date, grade or age ranges, weight limits and team names are shown;
   - no edit, add, copy, move, archive, restore or delete control is shown;
   - no coach names or "No coach" markers are shown (they need "see staff");
   - archived seasons and teams follow 004 and 005's read-only rules.
3. **Given** a registrar who is also a coach (Priya), **Then**:
   - the Admin tab shows only what the registrar role allows;
   - the Teams tab shows K–2nd Navy as in 006;
   - holding both roles gives nothing beyond the two put together.
4. **Given** a registrar or treasurer, **Then** they can't read or change anything outside FR-004, by the app or by calling the service directly. That covers:
   - staff, invites and invitees' phone numbers or emails;
   - anyone's MFA status;
   - org activity and the audit log;
   - child or family data;
   - any write to the org.
5. **Given** a registrar or treasurer who hasn't passed the check (or whose check is more than 7 days old), **Then** the gate asks for it, and service calls for season setup are refused with "MFA required" until they pass. This is 002's rule, unchanged.

---

### User Story 3 - See office staff on the Staff page (Priority: P2)

Dana opens Staff to see who's on the club's staff. Registrars and Treasurers each have their own card above Coaches, with Jordan's pending invite marked.

**Why this priority**: admins need to see who holds each job, and which invites are still open. The page exists; this story fills the cards 006 left empty.

**Independent Test**: With the example staff, By role shows four cards in order: Registrars (Priya Natarajan "Also a coach", Jordan Ellis "Invite pending"), Treasurers (Tom Becker), Coaches (006's rows, plus Priya "Assistant, K–2nd Navy · also registrar"), and Teams without a coach (K–2nd Gold · 5th Gold).

**Acceptance Scenarios**:

1. **Given** By role, **Then** there is one card per non-admin role, in the roles' order, titled with the role's plural label, as in 006: every invitable, non-retired role, even with nobody in it ("No registrars yet"), plus retired roles that someone still holds or is invited to.
2. **Given** a card for an org-wide role, **Then** each person shows once. The subtitle is:
   - "Also a coach" (their other non-admin roles' labels);
   - "also an admin" where true;
   - the role label if there's nothing else to say ("Treasurer").

   Pending invites show the person's name and "Invite pending", with 002's pending-invite actions.
3. **Given** a person who holds a team role and an org-wide role, **Then** their row in the team role's card ends with "also <role>", for example "Assistant, K–2nd Navy · also registrar".
4. **Given** the season choice, **Then** org-wide role cards don't change with the season. Only team-role cards and Teams without a coach do.
5. **Given** By team, the org page's Staff row ("Staff · 6 coaches, 2 teams without a coach"), and the team pages, **Then** they are unchanged from 006. Org-wide roles don't appear there.

---

### User Story 4 - Remove one staff role, or all of them (Priority: P2)

Priya stops being registrar but keeps coaching. Dana opens Priya's staff page, which has a Registrar card and a Coach card, and taps **Remove as registrar**. Later Priya leaves the club, and Dana taps **Remove from staff**, which ends her coach role and takes her off K–2nd Navy in one step.

**Why this priority**: a person who holds two staff jobs often gives up one. Before this slice, Remove from staff ended only the first role, which is wrong as soon as anyone holds two.

**Independent Test**: Use Priya as registrar and assistant on K–2nd Navy.
1. Remove as registrar: the Coach card and the K–2nd Navy assignment remain, and the Admin tab goes on her next load.
2. Make her registrar again (invite and accept), then Remove from staff: both roles end and K–2nd Navy shows no coach.
3. Check one activity line and one audit entry per step.

**Acceptance Scenarios**:

1. **Given** a staff member page, **When** it loads, **Then** it shows:
   - their name;
   - their roles line ("Registrar · Coach");
   - one card per non-admin role, in the roles' order;
   - for an org-wide role, the role's description, and for a role that needs MFA, "Second sign-in step set up" or "Second sign-in step not set up yet";
   - for a team role, their teams by season as in 006;
   - **Remove from staff**.

   A person with one non-admin role sees 006's page, with that role's card.
2. **Given** a person with two or more non-admin roles, **Then** each role card has **Remove as <role>** ("Remove as registrar").
3. **When** the admin taps **Remove as registrar** and confirms "Remove Priya Natarajan as registrar? Priya Natarajan stays a coach.", **Then**:
   - that membership ends;
   - its access ends at once;
   - the page shows "Removed Priya Natarajan as registrar." and focuses the remaining card's heading;
   - the activity reads "Dana Whitfield removed Priya Natarajan as registrar";
   - Priya gets "Dana Whitfield removed you as registrar of Boerne Youth Chargers."

   Removing a team role this way also ends that role's assignments, and the confirmation names them: "Remove Priya Natarajan as coach? Priya Natarajan comes off K–2nd Navy and stays a registrar."
4. **When** the admin taps **Remove from staff** on a person with several non-admin roles and confirms "Remove Priya Natarajan from staff? Priya Natarajan comes off K–2nd Navy and stops being a registrar.", **Then**:
   - every non-admin membership and all their assignments end in one change, with one audit entry;
   - the activity reads "Dana Whitfield removed Priya Natarajan from staff (was registrar, and coach of K–2nd Navy)";
   - Priya gets one notice, "Dana Whitfield removed you from the staff of Boerne Youth Chargers.";
   - the app returns to the Staff page with "Removed Priya Natarajan from staff."

   With one non-admin role, wording and behaviour are 006's.
5. **Given** a person who is also an admin, **Then** neither Remove as nor Remove from staff touches the admin role. 002's Remove admin governs it.
6. **Given** another admin changed this person's roles or teams since the page loaded, **When** either removal is confirmed, **Then** it is refused with who changed it and when (409 `edit_conflict`), and the dialog reopens with what is current.

---

### Navigation and focus contract (new and changed views)

All views are in the Admin tab's stack except where noted. Views not listed are unchanged from 002, 004, 005 and 006.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Staff page (changed: org-wide role cards) | As 006 | As 006; focus returns to the row that opened the view above, in whichever card it is | n/a |
| Invite staff, step 1 (more roles) | As 006 | As 006 | n/a |
| Invite staff, step 2 for an org-wide role (002's form, retitled) | Focus on the name field, keyboard up | Back to step 1 keeps what was typed. Cancel asks "Discard this invite?" if anything was typed | n/a |
| Invite acceptance (org-wide role) | As 002, with the role's description and the second-sign-in line | As 002 | As 002 (from the invite link) |
| Staff member page (changed: role cards, Remove as) | Focus on the name heading | Returns to the opener at the row that opened it, as 006 | n/a |
| Remove-as confirmation (new) | Focus on the dialog title | Cancel returns focus to that card's **Remove as** button | n/a |
| Admin gate, a person whose roles get no admin updates (changed) | Setup or check as 002; no admin-updates prompt after it | As 002 | As 002 |
| Org page, season, division and team pages, for office staff | As 002, 004 and 005, read-only | As 002, 004 and 005 | As 002, 004 and 005 |

After a write:
- **Remove as <role>** stays on the staff member page. It announces the change and moves focus to the first remaining role card's heading.
- **Remove from staff** goes back to the Staff page with `dismissTo`, as 006.
- **Create invite link** closes the flow with `dismissTo` the Staff page, as 006.

Controls that leave a view:
- **Admin and every other tab:** as 002 to 006, from every view above, including the confirmation dialogs (which close).
- **An office staff member whose last admin-area role ends while they're in Admin** gets 002's lost-access handling: "You no longer have access to Boerne Youth Chargers." On the next load of their roles, the Admin tab disappears and they land on Kids.
- **A view open on someone else's phone** when its person's roles change: 006's refetch-on-focus applies. A removal refused as stale reopens with what is current.

### Visual design

The 001 theme tokens, and the cards, rows and buttons from 004 to 006, apply. Boards on canvas https://claude.ai/artifact/4Pav4MvpGoSwi3nS9i5t3b:
- **O2 · Staff page: one card per role.** Chosen over O1's single "Office" card.
- **P · Staff member with two roles.**
- **I2 · Invite step 1: four roles**, **I2 · Invite step 2 for an org-wide role**, and **Invite acceptance: treasurer**.
- **V2a · Registrar: today's org page.** Chosen over V2b's role card and "Org" tab name. **V2 · Registrar opens Fall 2027** shows the read-only season page.

Changes from the boards:
- **The share-text card on board I2 step 2 is a note, not UI.** The share text stays 006's (Input).
- **The confirmation lines on board P are dialogs**, as in 006.
- **Board P shows no MFA line.** US4-1 adds it to the role card, from the person's MFA status, which admins already see for co-admins.

### Edge Cases

- **Registrar and admin.** An admin may also be a registrar. The roles line reads "Admin · Registrar". The admin role already grants everything the registrar role does, so nothing changes in what they see. Remove as registrar ends only the registrar role.
- **Two registrars.** An org may have any number of holders of a role, within 006's 100 staff limit (FR-006).
- **Office staff with no phone factor yet.** Until they set up the second sign-in step, the Admin gate shows setup. Admins see "Second sign-in step not set up yet" on their staff page.
- **Lost phone.** 002's operator MFA reset applies to anyone whose role needs MFA, office staff included.
- **Retired role.** As 006 FR-006: no new invites, existing holders keep their access until removed, and history keeps the label.
- **A registrar invite is accepted by an existing registrar.** It closes as "already a registrar", with an activity line, as 006 does for coaches on the same team.
- **The last admin-area role ends while the person is on an Admin screen.** 002's lost-access path runs (Navigation).
- **Concurrent removals.** Two admins remove the same role at once. One wins; the other gets 409 `edit_conflict` or "Priya Natarajan is no longer a registrar." (410), and the dialog closes.
- **Retry after a lost connection.** Invites are retried as in 006 (client ids). A replayed removal finds nothing left to end. It answers "no longer …" (410), with no second audit entry, and the app ends where success would have taken it (changed at the plan gate).

## Requirements *(mandatory)*

### Functional Requirements

**Roles**
- **FR-001**: The system MUST define two more roles, Registrar and Treasurer, as role definitions (006 FR-001). Each:
  - is org-wide;
  - is invitable by admins;
  - needs MFA;
  - holds only the "see season setup" permission;
  - has the label, plural label and description in US1-1, and sits between Admin and Coach in the roles' order.

  No access rule, service check or screen may name either role (006 FR-003). Adding them is a role-definition change only.
- **FR-002**: No new permission MUST be added in this slice. Permissions for registrations, eligibility documents, payments and reports are added with their data, in later slices (006 FR-024).
- **FR-003**: The system MUST refuse any permission used in the Admin tab that doesn't need MFA. Because of 006 FR-004, any role holding such a permission must then need MFA. The Admin tab's MFA gate therefore stays as in 002 and is correct for every role that can reach it. A test pins this rule.

**Access**
- **FR-004**: A registrar or treasurer MUST be able to read only:
  - the org's name and league;
  - its seasons, divisions and teams (names, dates, "as of" date, ranges, weight limits, status, archived state).

  They MUST NOT read staff, invites, invitees' contact details, MFA status, org activity, the audit log or any child or family data. They write nothing. This holds by the app and by calling the service or the database directly (Principles I and II).
- **FR-005**: Season, division and team views MUST show no edit, add, copy, move, archive, restore or delete control, and no coach information, to a person without the permissions those need. Hidden controls are not enough: the service refuses each such call.

**Invites and confirmation**
- **FR-006**: Admins MUST invite registrars and treasurers through 006's two-step invite: step 1 lists every invitable, non-retired role, and step 2 for an org-wide role is 002's form. Everything else is 002's and 006's, unchanged:
  - link rules and share text;
  - revoke, Share again, decline, reject and expiry;
  - acceptance (025: no separate confirmation);
  - audit and limits. Office staff count toward 006's 100 staff-plus-invites limit, not the 10-admin limit.
- **FR-007**: The acceptance screen for an org-wide non-admin role MUST show the role's label and description, and say that a second sign-in step is needed when the role needs MFA.
- **FR-008**: Accepting (025; was "Confirmation") MUST give the person an active membership in the role. The notice to them MUST name the role and, when it needs MFA, say they'll set up the second sign-in step next time they open Admin.

**The Admin gate**
- **FR-009**: The Admin gate's one-time admin-updates prompt (002 FR-020) MUST appear only to people who receive admin updates, meaning they hold an admin role (one that can manage staff, ADR 0015). A registrar or treasurer passes the second sign-in step and goes straight to Admin.

**Staff page and staff member page**
- **FR-010**: The Staff page's By role view MUST show one card per non-admin role, as in US3. Org-wide role cards list people and pending invites regardless of the chosen season.
- **FR-011**: The staff member page MUST show one card per non-admin role the person holds (US4-1). For a role that needs MFA, the card shows whether the person has set up their second sign-in step. This is shown only to admins who can manage MFA.
- **FR-012**: An admin MUST be able to end one non-admin role of a person who holds several ("Remove as <role>"). This ends that membership and its team assignments, if any, in one change, with one audit entry, one activity line and one notice to the person.
- **FR-013**: "Remove from staff" MUST end every non-admin membership of the person, and all their team assignments, in one change, with one audit entry, one activity line and one notice to the person. It never ends an admin role. It replaces 006's behaviour of ending only the first role.
- **FR-014**: Both removals MUST be refused, with who changed it and when (409 `edit_conflict`, ADR 0014), when the memberships or assignments they would end differ from what the admin saw. A replay of a completed removal MUST NOT write a second audit entry.

**Audit, activity and notices**
- **FR-015**: These MUST appear in org activity (admins only), built from the role's label (006 After review):
  - "Dana Whitfield invited Jordan Ellis to be registrar"
  - "Jordan Ellis joined as registrar"
  - "Dana Whitfield removed Priya Natarajan as registrar"
  - "Dana Whitfield removed Priya Natarajan as coach (was coach of K–2nd Navy)"
  - "Dana Whitfield removed Priya Natarajan from staff (was registrar, and coach of K–2nd Navy)"
  - "Dana Whitfield removed Tom Becker from staff (was treasurer)"
- **FR-016**: The person concerned MUST get an in-app notice, and a push under their "staff notices" consent (006 FR-025), when they join an org-wide role (025; was "are confirmed") and when a role or all their staff roles are removed. Push text carries no names, org or role (001 FR-024). The alerts prompt after Accept MUST describe only what applies to the invited role: an org-wide role is told about confirmation and removal, not teams.

**Quality**
- **FR-017**: Every new or changed screen MUST meet the 001 bar: phone-sized, WCAG 2.1 AA, Dynamic Type, VoiceOver and TalkBack labels, both themes, 44-point targets, and theme tokens only (Principles XI and XIII). Focus and scroll follow the navigation and focus contract above.

### Key Entities

Nothing new is stored. Purpose and sensitivity are as in 006.

- **Role definition**: two new rows, Registrar and Treasurer. Platform-wide, not personal data.
- **Permission** (changed rule only): a permission used in the Admin tab must need MFA.
- **Membership**: office staff hold org-wide memberships, with no team assignments.
- **Audit entry**: staff removal entries can now name several roles. A "removed as <role>" entry ends one role of a person who keeps others.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can invite a registrar in under 30 seconds on a phone, from the Staff page to the share sheet.
- **SC-002**: A registrar who accepted (025; was "A confirmed registrar") reaches the Fall 2027 season page in three taps after passing the second sign-in step (Admin, the org, the season).
- **SC-003**: Isolation tests show zero reads by a registrar or treasurer of anything outside FR-004, and zero successful writes. They run over at least three orgs in two leagues, call the service and the database directly, and cover every existing org-data read and write. Admins' and coaches' tests from 002 to 006 pass unchanged.
- **SC-004**: The two roles are added with zero changes to access rules, service permission checks or app code that names a role. A test that scans for role names proves it.
- **SC-005**: Every removal and invite event produces exactly one audit entry and, where FR-015 says so, one activity line, in 100% of acceptance runs.
- **SC-006**: Every changed screen passes the automated accessibility checks in light and dark themes at the largest text size. A screen-reader pass is recorded in the feature's verification. While device runs are paused, the recorded pass becomes a release blocker.

## Assumptions

- **Unchanged from 002 to 006:**
  - admins' powers;
  - the MFA check and its 7-day freshness;
  - invite rules;
  - the Teams tab;
  - coach access;
  - the org page Staff row;
  - By team;
  - team pages.

  No admin or coach access may regress.
- **What exists to see:** registrations, documents and payments don't exist yet, so both roles see only season setup. Each role's description says what comes later. That text is data, so the operator can change it without an app release.
- **A registrar without MFA** would need a permission that doesn't need MFA, plus an Admin gate that asks for MFA only when a held permission needs it. Neither is in this slice. It is recorded in ADR 0015 as the path if the partners choose it.
- **Admin-updates prompt (FR-009):** only admin roles get admin updates (002 FR-019 recipients), so asking anyone else would promise notices that never come.
- **Share text (R10):** kept as 006 builds it ("invited you to be a registrar on [App name]"). It names no club, so a forwarded or overheard text reveals nothing.
- **Tests:** iOS simulator and Maestro runs are paused (since 2026-12-01). This slice's phone flows are written and checked statically, not run. The wrap-up lists them, and they join release blocker 18's set. Service, database and component tests run as usual. Release blockers 16 to 20 stay open.

## Out of Scope / Follow-ups

- **Registrations, eligibility documents, payments, reports**, and the permissions and views for them (later slices). That is where registrars and treasurers get real work.
- **A registrar without MFA** (see Assumptions).
- **Office staff editing season setup.** Some clubs let the registrar set up divisions. It would be a role-definition change once wanted.
- **Coach names for registrars** on season pages. That needs a narrower "see staff names" permission, because "see staff" also shows invitees' contact details.
- **A role card or a renamed "Org" tab** for non-admins (board V2b, not chosen).
- **League-scoped roles:** 008, formerly called 007.
- **Background checks:** a later compliance slice.
- **Operator CLI commands for roles:** still a follow-up from 006.

## Changed after approval

Made at the plan gate on 2026-12-03. Each can be undone until implementation starts.

| What | Change | Why |
|---|---|---|
| Reset second sign-in step (US4-1, FR-011) | An admin who can manage MFA can reset a registrar's or treasurer's second sign-in step from their role card on the staff member page, with 002's reset dialog. Shown when the step is set up and the person isn't the admin themself | Plan Q1. The service already allowed it (research F13), and without it a treasurer with a lost phone waits for the operator |
| Retried removal (Edge Cases, FR-014) | A repeated removal after a lost response gets "no longer …" (410), with no second audit entry, and the app ends where success would have taken it. This replaces "answers as already done" | Plan Q2, as 006 does |
| Staff-member page wording | A registrar's role card shows the role's description. A team role card shows its teams, as 006 | Plan R9 |
| Empty role cards (US3-1) | By role keeps 006's rule: every invitable role gets a card, empty ones reading "No registrars yet". The approved text showed only held or invited roles | User ruling at stage 4 (keeps 006 unchanged and shows unfilled jobs) |
| Notice at Accept (FR-016) | A registrar or treasurer who accepts gets no "awaiting confirmation" notice, as a coach gets none. 002 sent the admin-worded one ("you'll become an admin") under the admin consent | Found by the tester at stage 4 (same leak as research F3) |
| Already holding the role (US1-7) | The accept screen reads "You're already a registrar of this organization", from the invite's role label. The activity line reads "… opened a registrar invite and was already a registrar" | Found by the tester at stage 4 (it read "already an admin") |

### After review (2026-12-03)

Made in the review-fix round. Each can be undone until the PR merges.

| What | Change | Why |
|---|---|---|
| MFA events across clubs (FR-016, Edge Cases "Lost phone") | A person's second sign-in step serves every club where they hold a role that needs it, so any of those clubs' admins may reset it (002's model). The other clubs' notices and activity now read "An admin of another organization reset the second sign-in step for Tom Becker": the acting admin's name stays in the acting club | User ruling on the security review (registrar and treasurer link clubs through one person's factor) |
| Removal with frozen assignments (FR-012, FR-013) | Remove as and Remove from staff compare only the assignments the admin can see (non-archived seasons and teams). Frozen ones still end in the same change | Principal-engineer review: they were refused forever (409) for anyone with an assignment in an archived season, a 006 defect the new command inherited |
| Conflict on removal (US4-6, FR-014) | The removal dialogs show who changed the person's roles or teams and when (004's line), and "who" comes only from staff changes, never from MFA events | Principal-engineer and security reviews: the app dropped the API's "who and when", and the API could name an MFA event's actor |
| Remove as notice (US4-3) | The page shows "Removed Priya Natarajan as registrar." as visible status text as well as announcing it | Converge and principal-engineer review: it was announced only |
| Other admins' invite notices (FR-016) | Notices to the other admins about a registrar or treasurer invite name the role ("accepted the registrar invite"), not "admin" | Security review |
| Invite acceptance (025, 2026-12-20) | Accepting grants the role at once; invites are for an email address and only that address can accept; US1, FR-006, FR-008, FR-016, SC-002 amended. The notice Jordan gets now says "joined", not "confirmed you" | Owner decision (TestFlight feedback), ADR 0025 | 
