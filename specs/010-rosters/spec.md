# Feature Specification: Rosters (the org puts registered children on teams)

**Feature Branch**: `010-rosters`

**Created**: 2026-12-05

**Status**: Approved 2026-12-05

**Input**: The second slice of the family path (slice plan in `specs/009-registration/spec.md`): 009 registration → **010 rosters** → 011 schedules → 012 messaging → 013 payments. The league layer stays paused after 008b. An org admin puts each active registration on one team in its division. The team's coaches see the roster in the Teams tab. Each guardian sees their child's team, and its coaches' names, on the child page's Seasons card.

Layouts chosen by the user on 2026-12-05 from canvas https://claude.ai/artifact/79LNCWBU97ReqVRbL3gvZp:
- A1 + A2: the team page's Roster card, and **Add players** (tick several children, one tap).
- A3: the Registrations view shows each child's team, with a **No team** filter and counts per division.
- A4: the division page's "No team yet" card; tap a child, pick a team in a sheet.
- A5: a Team choice on one registration.
- C2: the coach's roster shows each child's name, grade and age. No birth date, no guardians.
- P2: the guardian sees the team's name and its coaches' names. No contact details.

Also decided by the user on 2026-12-05 (the canvas's rules note, accepted as drawn):
1. A registration in "Needs a division" can't go on a team.
2. A registration marked "Outside range" can; the mark stays.
3. Withdrawing or removing a registration takes the child off their team.
4. Moving a registration to another division takes the child off their team.
5. A team with players can't move to another division.
6. A team with players can't be archived or deleted.
7. Guardians get a notice when their child is put on, moved between or taken off a team.

Rejected on the canvas: C1 (names only), C3 (guardians' phones for coaches), P1 (team name only), P3 (a team page with teammates).

**Sources**:
- Constitution v1.0.0: Principles I, II, IV, V, VI, XI, XIII.
- ADRs 0010, 0015 (and its 009 amendment), 0016 (a registration is the grant; org reads of family data go through column-limited reads).
- `docs/beginnings.md` ("team assignments, roster management").
- `docs/research/2026-11/`: 02 §2.1 and §2.5 and "Tricky cases"; 03 (data minimization, least privilege); 05 §7 item 3 ("Rosters and team assignment: drag or tap to assign, with filters").
- Earlier specs: `specs/005-teams` (teams, division page, archive and delete), `specs/006-staff-roles` (team page K1, coaches, the Teams tab), `specs/009-registration` (registrations, divisions, "Outside range", the Seasons card).

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The example org is Boerne Youth Chargers (HCYFL). Its admins are Dana Whitfield and Marcus Reyes, who have passed the MFA check (002). Fall 2027 (tackle, Aug 3 – Nov 14, 2027, ages as of Sep 1, 2027) has 009's grade divisions K–2nd, 3rd–4th, 5th and 6th, and 005's teams. In 3rd–4th:
- 14 active registrations;
- 3rd–4th Navy (head coach Luis Ortega, assistant Kendra Price), 3rd–4th Gold (head coach Ray Dawson) and 3rd–4th White (no coach);
- Leo Ortega (grade 3, born Mar 14, 2018; guardians Priya and Sam Ortega) and Ella Brooks (grade 2, placed in 3rd–4th, so "Outside range").

### User Story 1 - An admin builds a team from the team page (Priority: P1)

Dana opens 3rd–4th Navy, taps **Add players**, ticks Isaiah Brown and Zoe Martinez from the children in 3rd–4th with no team, and taps **Add 2 players**. The Roster card lists them. Their guardians are told. Later she takes one off.

**Why this priority**: putting children on teams is the point of the slice. Coaches and parents see nothing until it's done, and every later slice (schedules, messaging, play counts) hangs off the roster.

**Independent Test**: a division with three teams and registrations with no team. An admin opens a team, adds two children, and removes one.

**Acceptance Scenarios**:

1. **Given** an admin opens a team page (006 K1), **Then** in place of 006's dashed roster placeholder, a **Roster** card shows:
   - the heading "Roster · N" and, when the team's division has registrations with no team, "N in <division> have no team";
   - **Add players**;
   - one row per player, sorted by last name then first name: the child's name, then "Grade 4 · Age 9" (age on the season's "as of" date), with "Outside range" added when 009 would mark it;
   - **Remove** on each row;
   - "No players yet" when it is empty.
   Tapping a player's name opens their registration (US2's A5).
2. **Given** **Add players**, **Then** a full-screen picker titled "Add players to 3rd–4th Navy" opens. It lists the active registrations placed in the team's division, under two filters:
   - **No team · N** (selected first): those on no team;
   - **On another team · N**: those on another team of the division, each row naming that team ("on 3rd–4th Gold").
   Each row has a checkbox, the child's name, grade, age and the date registered. A line under the list says how many registrations in the season need a division and that they must be placed in a division first.
3. **Given** two ticked rows with no team, **When** the admin taps **Add 2 players**, **Then**:
   - both children are on 3rd–4th Navy;
   - the picker closes back to the team page, which lists them and announces "Added 2 players to 3rd–4th Navy.";
   - for each child, one audit entry and one org activity line ("Dana Whitfield put Zoe Martinez on 3rd–4th Navy");
   - each of each child's guardians gets a notice: "Boerne Youth Chargers put Zoe on 3rd–4th Navy for Fall 2027."
4. **Given** a ticked row from **On another team**, **Then** the button reads "Add 2, move 1". Saving moves that child from their old team, with the activity line "Dana Whitfield moved Leo Ortega from 3rd–4th Gold to 3rd–4th Navy" and the notice "Boerne Youth Chargers moved Leo from 3rd–4th Gold to 3rd–4th Navy for Fall 2027."
5. **Given** **Remove** on a row, **When** the admin confirms "Take Ava Nguyen off 3rd–4th Navy?", **Then** the child has no team, the row is gone, one audit entry and activity line are written ("Dana Whitfield took Ava Nguyen off 3rd–4th Navy"), and the guardians get "Boerne Youth Chargers took Ava off 3rd–4th Navy for Fall 2027." The registration itself stays.
6. **Given** another admin changed one of the ticked children's team or division since the picker opened, **When** the admin saves, **Then** nothing is saved, the picker says "<Who> changed this <when>. Here's what's saved now." (009's conflict sentence), and the list refreshes with the ticks kept on rows that are still offered.
7. **Given** a team of an archived season, or an archived team, **Then** the Roster card is read-only: no **Add players** and no **Remove**.

---

### User Story 2 - An admin sees who has no team and assigns from the lists (Priority: P1)

Before practice starts, Marcus opens **See registrations**, taps **No team**, and sees 9 children: 2 still need a division, 3 in 3rd–4th and 4 in K–2nd. He opens Lily Tran's registration and picks 3rd–4th White under Team. Then he opens the 3rd–4th division page and assigns the last child from the "No team yet" card in two taps.

**Why this priority**: an admin needs to know who is left, and to fix one child without going team by team.

**Independent Test**: a season with registrations on teams, with no team, and needing a division. An admin filters the list, assigns one child from its registration and one from the division page.

**Acceptance Scenarios**:

1. **Given** the Registrations view (009 US2), **Then**:
   - the heading line adds the count with no team: "38 registered · 9 have no team" (registrations needing a division count as having no team);
   - two filters sit under it: **All · 38** (selected first) and **No team · 9**;
   - with **All**, each placed row adds its team or "No team": "Leo Ortega · Grade 3 · 3rd–4th Gold · May 21";
   - with **No team**, "Needs a division" shows as in 009, and each division with any child on no team is headed "<division> · N of M have no team", listing only those; divisions where every child has a team are hidden.
   009's grouping, order, "Outside range" mark and "Show all N" stay.
2. **Given** one registration (009 US2-3), **Then** a **Team** card follows the Division card:
   - placed in a division: a choice of the division's active teams, each with its player count ("3rd–4th Navy · 5 players"), the current one marked "now", plus **No team**, and **Save team**;
   - in "Needs a division": "Place Leo in a division first." and no choice;
   - season archived: the team as text, read-only.
3. **Given** the Team card, **When** the admin picks 3rd–4th White and taps **Save team**, **Then** the registration shows the new team and announces "Lily Tran is on 3rd–4th White.", with the same audit, activity and notice as US1 (put on, moved, or taken off when **No team** is saved).
4. **Given** a division page (005), **Then**:
   - each team row adds its player count ("5 players", "No players");
   - when any registration placed in the division has no team, a **No team yet · N** card follows the Teams card, listing each child's name, grade and age with **Assign**;
   - with no such registrations, the card isn't shown.
5. **Given** **Assign** on Zoe Martinez, **Then** a sheet titled "Put Zoe Martinez on" lists the division's active teams with their counts, and **Cancel**. Tapping a team saves at once: the sheet closes, the row leaves the card, the team's count goes up, and "Zoe Martinez is on 3rd–4th Navy." is announced. Audit, activity and notice are as US1.
6. **Given** two admins change the same registration's team at once, **When** the second saves, **Then** they see 009's conflict sentence and the current state (409 edit conflict). Nothing is overwritten.

---

### User Story 3 - The coach sees the roster (Priority: P1)

Luis opens Teams, taps 3rd–4th Navy, and sees its five players with their grades and ages. He sees nothing of 3rd–4th Gold's roster, or of any child's birth date or family.

**Why this priority**: the coach runs the team; 006 promised the roster would appear on this page.

**Independent Test**: sign in as a coach of one team in an org with several teams. Their team page lists exactly their players; every other roster is refused.

**Acceptance Scenarios**:

1. **Given** a coach opens their team page (006 US3), **Then** in place of the dashed placeholder a **Roster · N** card lists each player: the child's first and last name, then "Grade 3 · Age 8", sorted by last name then first name. Rows don't open anything. An empty roster says "No players yet. Boerne Youth Chargers adds them."
2. **Given** a coach, **Then** they cannot see, in the app or by calling the service directly:
   - the roster of any team they don't coach, in their org or any other;
   - a child's birth date, the "Outside range" mark, the registration date, who registered, or any guardian's name, phone or email;
   - which children have no team.
3. **Given** an adult who is both an admin and a coach (Marcus, head coach of 6th Navy), **Then** the Teams tab shows 6th Navy's roster as any coach sees it, and the Admin tab shows the admin view.
4. **Given** a coach whose assignment to the team ends, or whose team or season is archived, **Then** the roster is no longer readable by them (006's rules for the team page apply).

---

### User Story 4 - The guardian sees the child's team (Priority: P2)

Priya opens Leo's page. His Fall 2027 row now says "Team: 3rd–4th Gold" and "Coach: Ray Dawson (head)". She was told when Marcus put him on the team.

**Why this priority**: parents need to know the team; they can learn it from the org in the meantime, so it follows the admin and coach stories.

**Independent Test**: a child on a team in one org and on no team in another. Each guardian sees both rows correctly; another family sees neither.

**Acceptance Scenarios**:

1. **Given** a child's page (009 FR-016), **Then** each Seasons row shows, in place of "Team not assigned yet":
   - "Team: 3rd–4th Gold" when the child is on a team;
   - then the team's coaches by name, head coaches first: "Coach: Ray Dawson (head)", or "Coaches: Luis Ortega (head), Kendra Price"; nothing when the team has no coach;
   - "Team not assigned yet" when on no team.
   No coach's phone or email, and no other child on the team, is shown.
2. **Given** the child is put on, moved between or taken off a team, **Then** every guardian gets the notice in US1 (in-app Activity plus push, as 001), and the child's activity shows the line ("Boerne Youth Chargers put Leo on 3rd–4th Gold for Fall 2027"). The notice opens the child's page.
3. **Given** a team is renamed, or its coaches change, **Then** the row shows the current name and coaches on its next load. No notice is sent for these.
4. **Given** a guardian of another child, a coach, or anyone without guardianship of Leo, **Then** they can't read Leo's team through any guardian view.

---

### User Story 5 - Rosters stay consistent when registrations and teams change (Priority: P2)

Sam withdraws Sofia before the season; she leaves 5th Navy's roster. Dana moves Ella Brooks from 3rd–4th to K–2nd; Ella leaves 3rd–4th Navy and shows under "No team yet" in K–2nd. Dana tries to archive 3rd–4th White while it has two players and is told to take them off first.

**Why this priority**: without these rules a roster would show children who left, or teams in the wrong division. They matter from the first change, but the first rosters work without them.

**Independent Test**: a team with players; withdraw one registration, move another's division, try to archive, move and delete the team.

**Acceptance Scenarios**:

1. **Given** a child on a team, **When** a guardian withdraws or an admin removes the registration (009 US3), **Then** the child leaves the roster in the same change. 009's single audit entry records the team they left, 009's notice is the only notice sent, and no roster notice is added.
2. **Given** a child on a team, **When** an admin moves the registration to another division (009 US2-5), **Then** the child leaves the team in the same change and appears with no team in the new division. One audit entry records both. The guardians get one notice: "Boerne Youth Chargers moved Ella to K–2nd for Fall 2027. Ella is no longer on 3rd–4th Navy."
3. **Given** a team with any players, **When** an admin tries to move it to another division, archive it or delete it (005 US2), **Then** it is refused with "3rd–4th White has 2 players. Take them off the team first, then try again." and an **OK** button. The service refuses too, even when the app's view is stale.
4. **Given** a team with no players, **Then** 005's move, archive and delete work as today (006's rules on coaches still apply).
5. **Given** an archived season, **Then** no roster change is accepted, and its rosters stay readable to admins on the read-only team pages.
6. **Given** a registration made again after a withdrawal (009 FR-018), **Then** it starts on no team.

---

### Edge Cases

- **Needs a division**: such a registration is never offered in **Add players**, the division page or the Team card, and the service refuses to put it on a team. Once placed in a division it has no team.
- **Outside range**: offered like any other; the admin's views show the mark; the coach's don't.
- **A child registered in two orgs' seasons**: each registration has its own team; the Seasons card shows each row's own.
- **A child's name changes after joining a team**: rosters show the current name (009's rule).
- **A division's range is edited**: teams and rosters stay; only the "Outside range" mark can change (009).
- **A team is renamed**: rosters stay; the guardian's row and the coach's page show the new name.
- **A coach is also a guardian of a player**: the coach page shows the same columns for their own child as for the others; the child page shows the family view.
- **A coach steps down or is removed** (006): the roster leaves their view at once; the guardian's row drops the name on its next load.
- **The team has no coach**: the guardian's row shows only "Team: 3rd–4th White".
- **Two admins add the same child to two teams at once**: the second save is refused as an edit conflict; the child is on one team.
- **Large divisions**: no limit on roster size; the picker shows every eligible row (009 caps a division at its registrations, which are not limited either). Big bulk edits wait for the browser portal (05 §7).
- **The org leaves or changes league** (008a): rosters belong to the org's season and are unaffected.
- **A registrar or treasurer** (007) who can open team pages sees no Roster card and no "No team" counts.

### Navigation and focus contract (new and changed views)

The Back bar's label is "Back" everywhere (`headerBackTitle`). Admin views live in the Admin tab's stack; coach views in the Teams tab's; the child page in the Kids tab's.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Team page, admin (changed: Roster card) | As 006 (focus on the team name heading) | As 006. From Add players: focus on the Roster heading, after the "Added…" announcement. From a player's registration: focus on that player's row, or the Roster heading if the row is gone | n/a |
| Remove confirmation (team page) | Focus on the question | Cancel returns focus to the row's **Remove**; after removing, focus moves to the Roster heading | n/a |
| Add players (new, full-screen) | Focus on the title; the **No team** filter is selected | Cancel (top left) discards ticks without asking, closes with `back()` to the team page at the Roster card. **Add** closes with `back()` | n/a |
| Registrations (changed: filters, team on rows) | As 009 (focus on the season name heading); **All** selected | Restores its prior scroll and the filter that was selected | n/a |
| Registration (changed: Team card) | As 009 | As 009. After **Save team**, focus stays on the Team card's heading with the announcement | From a team page's player row: Back returns to the team page at that row |
| Division page (changed: counts, No team yet card) | As 005 | As 005; after the Assign sheet closes, focus moves to the No team yet card's heading (or the Teams card when the card is gone) | n/a |
| Assign sheet (new) | Focus on the sheet's title | Cancel returns focus to the row's **Assign** | n/a |
| Coach team page (changed: Roster card) | As 006 | As 006 | n/a |
| Child page (changed: team and coaches on Seasons rows) | As 009 | As 009 | From a roster notice in Activity: the child page at the top; Back returns to Activity at its prior scroll |

Leaving controls:
- Tapping **Admin** from Add players, the Assign sheet or a registration opened from a team page returns to the Admin root (002); Add players' ticks are discarded without asking (nothing is saved until **Add**).
- Tapping **Teams** from the coach team page returns to the Teams root (006).
- A roster notice about a child the user can no longer see opens nothing beyond the notice (001).
- Losing registrations access while on a team page (role removed elsewhere) hides the Roster card on the next load; on Add players it shows "You no longer have access to registrations for Boerne Youth Chargers." and returns to the team page. Losing the coach assignment while on the coach team page follows 006 ("You're no longer a coach of 3rd–4th Navy.").

## Requirements *(mandatory)*

### Functional Requirements

**Putting children on teams**
- **FR-001**: An org admin MUST be able to put an active registration on one team, move it to another team, or take it off its team. A registration MUST be on at most one team at a time.
- **FR-002**: The team MUST be an active (not archived) team in the registration's current division, in a season that isn't archived. A registration with no division MUST NOT be put on a team. The service MUST refuse anything else, whatever the app shows.
- **FR-003**: Each put-on, move and take-off MUST be version-checked against the registration (409 edit conflict, 009's conflict sentence). **Add players** with several rows MUST save all of them or none.
- **FR-004**: The admin MUST be able to do this from four places: the team page (Roster card and **Add players**, US1), one registration (Team card, US2-2/3), the division page (**No team yet** card and Assign sheet, US2-4/5). The Registrations view MUST show each child's team and the **No team** filter and counts (US2-1).
- **FR-005**: No roster size limit, jersey numbers, positions, waitlists or automatic balancing.

**Keeping rosters consistent**
- **FR-006**: Withdrawing or removing a registration MUST end its team spot in the same change (US5-1).
- **FR-007**: Moving a registration to another division MUST end its team spot in the same change, with the single notice in US5-2.
- **FR-008**: A team with any players MUST NOT be moved to another division, archived or deleted; the refusal names the player count (US5-3).
- **FR-009**: Changes MUST be refused in an archived season (005 and 009's rule).

**Who sees what**
- **FR-010**: Roster access MUST be controlled by permissions held as data (ADR 0015). In this slice:
  - org admins read rosters and every team assignment in their org's seasons, and make every change in FR-001;
  - coaches read only the rosters of teams they are actively assigned to (006's own-team rule: team and season not archived);
  - registrar, treasurer and league admin get nothing new. Giving another role roster access later MUST need no code or policy change.
- **FR-011**: The admin views MUST show only what 009 already shows the org (FR-012 of 009) plus the team.
- **FR-012**: The coach MUST see per player only: first and last name, grade (as entered at registration), and age in whole years on the season's "as of" date. Not the birth date, the "Outside range" mark, registration details or anything about guardians (Principle II; the guardians' sharing wording v1 is unchanged).
- **FR-013**: The guardian MUST see, per active registration of their own child, the team's name and its current coaches' first and last names with "(head)" for head coaches. No other children on the team, and no contact details.
- **FR-014**: Nobody else MUST see a roster or a child's team: admins of other orgs, coaches of other teams, registrar, treasurer, league admin, or guardians of other children. The persona × table isolation matrix MUST cover every new table, with at least three orgs (two in a league, one standalone) (Principle I).

**Notices, audit and activity**
- **FR-015**: Each put-on, move and take-off MUST write exactly one audit entry (who, when, which registration, team before and after; Principle IV), one org activity line ("Dana Whitfield put Zoe Martinez on 3rd–4th Navy"; "You …" for the reader's own action, as 009) and one line in the child's activity.
- **FR-016**: Each of the child's guardians MUST get a notice for a put-on, move or take-off (in-app plus push, under 001's guardian notices consent): "Boerne Youth Chargers put Zoe on 3rd–4th Navy for Fall 2027.", "…moved Leo from 3rd–4th Gold to 3rd–4th Navy…", "…took Ava off 3rd–4th Navy…". Push text follows 001 (no names). Coaches and admins get no roster notices in this slice.
- **FR-017**: Ending a team spot through FR-006 or FR-007 MUST NOT write a second audit entry or send a second notice: the registration's entry records the team left, and FR-007's notice names it.

### Key Entities

- **Team spot** (a registration's place on a team): the registration, the team, the org, who put the child on and when, who ended it and when, and why it ended (taken off, moved to another team, the registration ended, the division changed). At most one current spot per registration. Ended spots stay as history.
  - Purpose: the roster of each team, and the team each guardian sees.
  - Sensitivity: the roster ties children to teams; readable by the org's roster readers, the team's coaches (FR-012's columns only) and the child's guardians (FR-013). It holds no personal data of its own; names, grade and age are read from the registration and the child record, never copied.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can put 5 children on a team from its page in at most 7 taps (Add players, 5 ticks, Add) and under 30 seconds on a phone.
- **SC-002**: An admin can assign one child from the division page in 2 taps (Assign, team).
- **SC-003**: A coach reaches their roster in 2 taps from opening the app (Teams, team row), as 006 SC-003.
- **SC-004**: In the example data, the counts read as the canvas shows: Registrations "38 registered · 9 have no team" (2 need a division, 3 in 3rd–4th, 4 in K–2nd); Navy's picker "No team · 3" and "On another team · 6"; Navy's roster "Roster · 5" with Ella Brooks marked "Outside range" for the admin and not for Luis.
- **SC-005**: Isolation tests across at least three orgs (two in a league, one standalone) show 0 rosters or team spots visible outside FR-010–FR-014, and 0 fields beyond FR-012 visible to coaches.
- **SC-006**: Every change in FR-015 produces exactly one audit entry, and each notice in FR-016 reaches every guardian of the child and no one else; FR-006 and FR-007 produce no extra entry or notice.
- **SC-007**: All new and changed screens meet WCAG 2.1 AA, including the largest Dynamic Type size (Principle XI).

## Assumptions

- **Only org admins assign and read rosters on the org side**, as with registrations in 009. Registrar, treasurer and league admin access waits until the foundations are with users.
- **Coaches' own-team rule is 006's**: an active assignment to a team whose team and season aren't archived.
- **Age** is whole years on the season's "as of" date, from the child record's birth date, as 009 computes it. The coach sees the number, never the date.
- **Grade** is the one entered at registration (009).
- **Notices** use 001's guardian notices consent; push follows existing push consent.
- **Simulator and Maestro runs are paused** (since 2026-12-01): the phone flows are written and checked statically, and the wrap-up lists them unrun. Release blockers 16–25 stay open.

## Out of Scope / Follow-ups

- Guardian contacts for coaches (C3) and teammates for families (P3): both need new sharing wording; contact goes through messaging (012).
- Roster notices to coaches or admins.
- Jersey numbers, positions, roster size limits, waitlists, auto-balancing, drag and drop, bulk moves between teams beyond **Add players**.
- A child on two teams in one season (for example, tackle and flag in one season's divisions).
- Roster access for registrar, treasurer or league admin.
- Offline roster views (05 §7 item 7): a later slice.
- Exports and printing of rosters.
- Archiving a team that has players (rule 6): a team that folds mid-season is emptied first.
- League seasons (008c–008d, paused).
- Phone flows run on simulators: paused.

## Changed after approval

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-12-05 | A save that adds and moves players announces "Added 2 players and moved 1 to 3rd–4th Navy." | Plan gate Q3: the spec named only the all-added sentence | before the team page lane lands |
| 2026-12-05 | One Add players save takes at most 500 children; a bigger roster takes two saves (not a roster size limit) | Plan gate Q4 | before the DB lane lands |
| 2026-12-05 | Offline rosters (constitution, Additional Constraints) are deferred to a release blocker | Plan gate Q2 | at wrap-up |
| 2026-12-05 | FR-016's "each of the child's guardians" excludes the guardian who made the change (an admin who is also the child's guardian gets no notice for their own action), as 009's rule | Stage-3 analyze F14: wording only | – |
| 2026-12-05 | The guardian's coach names list team staff whose role makes them a coach (the Teams-tab rule), not every team role | Stage-3 analyze F8: a future team role would otherwise reach families with no permission controlling it | before the DB lane lands |
| 2026-12-05 | The coach role's description reads "Sees only the teams they coach and each player's name, grade and age. Play counts come later." (was 006's "…Rosters and play counts come later.") | Review: the old text understated what coaches see; wording chosen by the user | before merge |
| 2026-12-05 | Add players closes when its team or season was archived meanwhile, and the team page shows "Nothing was saved. <team> or its season was archived."; a deleted team falls to the team page's existing "removed" handling | Review (principal engineer): the save failed silently | before merge |
| 2026-12-05 | Removing a registration opened from a team page's player row returns to that team page (focus on the Roster heading), not to the Registrations list | Review: the list wasn't in the stack | before merge |
| 2026-12-05 | "Outside range" also shows on the Add players rows and the division page's No team yet rows | Converge: spec Edge Cases say admin views show the mark; the contract had left it out | – |

