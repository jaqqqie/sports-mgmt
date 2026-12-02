# Feature Specification: Teams in a division

**Feature Branch**: `005-teams`, branched from `main` at bdb27d5 (after 004 and its retro merged).

**Created**: 2026-12-02

**Status**: Approved 2026-12-02 (including the three changes from the boards: no Division choice on Add team, names unique per season, Remove division on the division page)

**Input**: Slice 005 of the foundation (slice plan in `specs/004-seasons-divisions/spec.md`). An org admin who has passed the MFA check (002) manages teams inside a season's divisions (004) on the phone. The layout is board B on canvas https://claude.ai/artifact/8yhNw8j75KAWS9QXvAag5x, chosen 2026-12-02. Also decided by the user on 2026-12-02:
- A team can move to another division of the same season.
- Removing a division that still has teams is refused until they are moved or deleted.
- When a new season copies a season's divisions, it can also copy team names. This is a checkbox that starts on.

**Sources**:
- Constitution v1.0.0, Principles I, II, IV, XI and XIII.
- `docs/beginnings.md` ("leagues, organizations, teams, players"; team assignments and rosters come later).
- `specs/004-seasons-divisions/spec.md` and `data-model.md` §7, where FR-015 leaves room for teams in exactly one division, and "005 decides" what removing a division means.
- ADR 0014 (edit conflicts and idempotent creates).

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The actor is an active org admin of the Boerne Youth Chargers (HCYFL) who has passed the MFA check (002 FR-006 and FR-007). In the examples that is Dana Whitfield. Fall 2027 has 004's four grade divisions: K–2nd, 3rd–4th, 5th and 6th.

### User Story 1 - Add the season's teams to its divisions (Priority: P1)

Dana opens Fall 2027 and sees each division with its team count. She taps 3rd–4th and the division page opens. She adds 3rd–4th Navy, 3rd–4th Gold and 3rd–4th White, then does the same for the other divisions. Back on the season page, 3rd–4th says "3 teams".

**Why this priority**: Teams are what coaches (006), rosters and schedules hang off. Without them nothing after 005 can start.

**Independent Test**: Use an org whose Fall 2027 has the four divisions and no teams, with one MFA-checked admin.
1. From the season page, open 3rd–4th.
2. Add three teams.
3. Go back. The 3rd–4th row says "3 teams", the others "No teams", and the card's heading line says "3 teams in 4 divisions".
4. The org activity shows three "added" lines.

**Acceptance Scenarios**:

1. **Given** the season page, **When** it loads, **Then** each division row shows its name, its range and weight as in 004, and a count of its active teams ("No teams", "1 team", "3 teams"). Tapping a row opens that division's page, not 004's edit form.
2. **Given** a division page, **When** it loads, **Then** it shows:
   - the division name as its heading;
   - its range and weight limit ("Grades 3–4 · Max 100 lb");
   - the season and "as of" date ("Fall 2027 · grades as of Sep 1, 2027");
   - a Teams card listing its active teams by name, with **Add a team**;
   - **Edit division** and **Remove division**.

   A division with no teams says "No teams yet" in the card.
3. **Given** a division page, **When** the admin taps **Add a team**, enters "3rd–4th Silver" and taps **Add team**, **Then** the division page lists it, in name order, and focus returns to the Teams card.
4. **Given** the add form, **When** the name is empty, longer than 40 characters, or already used by another team in the same season (any division, archived included, ignoring case), **Then** the form says what to fix next to the field and saves nothing.
5. **Given** a division with 20 teams (archived included), **Then** **Add a team** is replaced by text that explains the limit.

---

### User Story 2 - Rename, move, archive or delete a team (Priority: P1)

The 3rd–4th group grew older than expected, so Dana moves 3rd–4th White to 5th and renames it 5th White. Later a team folds mid-season, so she archives it. A team she added by mistake she deletes.

**Why this priority**: Team lists change every preseason as sign-ups land. Without edits a mistake means asking someone to fix the database.

**Independent Test**: Use Fall 2027 with 3rd–4th holding Navy, Gold and White, and 5th holding Navy and Gold.
1. Edit 3rd–4th White: rename it 5th White and move it to 5th. 3rd–4th now lists two teams and 5th lists three.
2. Archive 5th Gold. It leaves 5th's list and appears under "Archived teams (1)". Restore it.
3. Delete 5th White.
4. Check that each step wrote one activity line.

**Acceptance Scenarios**:

1. **Given** a division page, **When** the admin taps a team, **Then** the Edit team form opens with the name and a Division choice listing the season's divisions, the current one selected.
2. **Given** the Edit team form, **When** the admin picks another division and saves, **Then** the form closes back to the division page they came from. The team is gone from that list, and "Moved 3rd–4th White to 5th." is announced and shown on the page. Opening 5th lists it.
3. **Given** a rename and a move saved together, **Then** one change is recorded and one activity line names both ("Dana renamed 3rd–4th White to 5th White and moved it from 3rd–4th to 5th (Fall 2027)").
4. **Given** the Edit team form, **When** the admin taps **Archive team** and confirms ("Archive 5th Gold?"), **Then** it leaves the Teams card, "Archived teams (N)" appears in the card, and the count on the season page drops by one.
5. **Given** "Archived teams (N)", **When** the admin opens it, **Then** it lists the division's archived teams. Tapping one opens it read-only, with **Restore team**. Restoring returns it to the Teams card.
6. **Given** a team that isn't archived, **When** the admin taps **Delete team** and confirms ("Delete 5th White? This can't be undone."), **Then** it is gone. An archived team must be restored before it can be deleted (004's rule for every archived thing).
7. **Given** two admins editing the same team, **When** the second saves after the first, **Then** the save is refused with 004's wording ("Marcus changed this a moment ago", "…at <time>" after 5 minutes, "You changed this…" when it was the same admin) and the current values, and nothing is overwritten.

---

### User Story 3 - Divisions once they have teams (Priority: P2)

Dana tries to remove 3rd–4th, which still has three teams. The app refuses and tells her to move or delete them first. Once it is empty, removing works as in 004.

**Why this priority**: Without this rule, removing a division would silently lose teams (and, in later slices, rosters).

**Independent Test**: Use Fall 2027 where 3rd–4th has teams and 6th has none.
1. Remove 3rd–4th: refused, and the message names the count.
2. Remove 6th: confirmed and removed.
3. Edit 3rd–4th's grade range from the division page: the change shows on the division page and the season page.

**Acceptance Scenarios**:

1. **Given** a division with any teams (archived included), **When** the admin taps **Remove division**, **Then** a message says "3rd–4th still has 3 teams" and "Move them to another division or delete them, then remove 3rd–4th." The only button is OK, and nothing changes. The service refuses the removal too, even when the app's view is stale.
2. **Given** a division with no teams, **When** the admin taps **Remove division** and confirms (004's "Remove 6th from Fall 2027?"), **Then** it is removed and the app returns to the season page, which no longer lists it.
3. **Given** the division page, **When** the admin taps **Edit division**, **Then** 004's division form opens (without **Remove division**, which now lives on the division page). Saving returns to the division page showing the change.

---

### User Story 4 - Carry teams into next season (Priority: P2)

Creating Fall 2028, Dana keeps **Copy Fall 2027's divisions** and leaves **Also copy team names** ticked. Fall 2028 starts with the four divisions and the same eight team names, and nothing in Fall 2027 changes.

**Why this priority**: Most orgs field the same team names every year. Copying them makes setting up a season a minute's work, as 004's copy did for divisions.

**Independent Test**: Use Fall 2027 with eight active teams and one archived team.
1. Create Fall 2028 copying Fall 2027 with **Also copy team names** ticked.
2. Fall 2028 has four divisions and eight teams, each in the division matching its source, and no archived team.
3. Rename a Fall 2028 team. The Fall 2027 team is unchanged.
4. The org activity shows one line: "Dana created Fall 2028 (copied 4 divisions and 8 teams from Fall 2027)".

**Acceptance Scenarios**:

1. **Given** wizard step 2 with a copy source that has active teams, **Then** **Also copy team names (8 teams)** shows, ticked, with "Names only. Archived teams aren't copied." The "You'll get" list shows each division's team count while it is ticked.
2. **Given** a copy source with no active teams, or **Start empty**, **Then** the checkbox doesn't show.
3. **Given** the box unticked, **When** the season is created, **Then** only divisions are copied, as in 004.
4. **Given** the box ticked, **When** the season is created, **Then** the season, its divisions and its teams are created together or not at all, and one season-created entry records both counts.

---

### Navigation and focus contract (new and changed views)

Every view lives in the Admin tab's stack, under 004's season page.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Season page (changed) | As 004 | As 004; division rows show current team counts | n/a |
| Division page (new) | Top; focus on the division name heading | Restores its prior scroll; focus returns to the row or button that opened the view above it | n/a (not linkable in this slice) |
| Add a team | Focus on the team name field, keyboard up | "Cancel" asks "Discard this team?" if anything was typed; returns to the division page at the Teams card | n/a |
| Edit team | Focus on the team name field | Discard confirmation if changed; returns to the division page at the Teams card | n/a |
| Archived teams | Top; focus on the title | Returns to the division page at the Teams card | n/a |
| Archived team (read-only) | Focus on the team name heading | Returns to Archived teams | n/a |
| Edit division (moved) | As 004's division form | Returns to the division page, not the season page | n/a |

After a write:
- Add team, edit team and restore team return with `back()` to the page that opened them.
- Delete team and archive team return to the division page.
- Remove division returns to the season page, with `dismissTo` past the division page.
- A team or division that was removed by someone else while open shows "This team was removed." or "This division was removed." and returns to the nearest page that still exists.

Controls that leave a view behave as in 002 and 004, from every view above:
- Tapping **Admin** returns to the Admin root at the top.
- Another tab keeps the Admin stack and its scroll.
- Losing admin access shows "You're no longer an admin of <org>." and returns to Kids.
- An unsaved form left this way doesn't ask first.

### Visual design

The 001 theme tokens and 004's cards, list rows and buttons apply. Boards on the canvas:
- **B · Season page (team counts)** and **B · Division page (new)**: the layout.
- **Edit team**, **Remove a division that has teams** and **New season step 2: copy teams too**: the shared screens.
- **Add team**: drawn with a Division choice, which this spec drops (see below).

Layouts A and C were not chosen.

Two changes from the boards:
- **Add team has no Division choice.** In layout B a team is always added from its division's page, so the choice would only invite mistakes. Moving is done in Edit team.
- **Team names are unique in the season, not just in the division.** A unique-per-division rule would block moves ("Navy" moving into a division that has a "Navy") and make activity lines ambiguous. The board's hint text changes to "Each team in the season needs its own name."

### Edge Cases

- **Team counts** on the season page count active teams only. The heading line reads "8 teams in 4 divisions"; with no teams it reads "No teams yet".
- **Archived season**: everything is read-only, as in 004. Division rows still open the division page, which then has no **Add a team**, **Edit division** or **Remove division**, and its team rows open read-only. **Archived teams** is still listed.
- **Moving into an archived season, or into another season**: not offered. The Division choice lists only the same season's divisions, and the service refuses anything else.
- **Move into a division that was removed meanwhile**: refused with "That division was removed. Choose again." The form stays open with the refreshed list.
- **Remove a division while another admin adds a team to it**: one of the two wins. If the team was added first, the removal is refused (US3-1). If the removal was first, the add is refused with "This division was removed."
- **Copy with names that would clash**: can't happen, because names are unique within the source season and the new season starts empty.
- **Copying from an archived season**: allowed, as in 004. Its active teams are copied.
- **Retry after a lost connection**: adding a team or creating a season with teams can be retried without making duplicates. If the first attempt was saved, the retry shows the saved team or season (ADR 0014).
- **Admin of two orgs**: teams are per org, and nothing crosses orgs.
- **Deleting the last season with divisions**: unchanged. A season with divisions can only be archived (004), so teams are never orphaned.

## Requirements *(mandatory)*

### Functional Requirements

**Teams**
- **FR-001**: An org admin MUST be able to add a team to a division of a season that isn't archived. A team has:
  - a name, 1–40 characters after trimming, unique in its season (case-insensitive, archived included);
  - exactly one division.

  A team belongs to the division's season and organization.
- **FR-002**: A division MUST hold at most 20 teams, archived included.
- **FR-003**: An admin MUST be able to rename a team and move it to another division of the same season, in one save, while neither the team nor its season is archived.
- **FR-004**: An admin MUST be able to archive a team and restore it. An archived team is read-only, leaves the division's Teams card and its count, and is listed under "Archived teams (N)". A team that isn't archived can be deleted after a confirmation; an archived team must be restored first.
- **FR-005**: The division page MUST list the division's active teams in name order (natural order, so "Team 2" comes before "Team 10"), and the season page MUST show each division's active-team count and the season's total.

**Divisions (changes to 004)**
- **FR-006**: Tapping a division on the season page MUST open the division page (FR-005). The division edit form opens from **Edit division** there. **Remove division** moves from the form to the division page.
- **FR-007**: Removing a division MUST be refused while it has any team, archived included, both in the app and by the service. The refusal names the team count.

**Copying (changes to 004 FR-002)**
- **FR-008**: When step 2 copies a season's divisions, and that season has active teams, step 2 MUST offer **Also copy team names**, ticked by default. When ticked, each active team of the source is created in the copy of its division, with the same name. The season, divisions and teams are created together or not at all.

**Access, audit and concurrency**
- **FR-009**: Every read and write of teams MUST be refused, by the service and not only by the app, unless the caller is an active admin of that org whose session has passed the MFA check (as 004 FR-011). No other adult (guardians included) and no other org's admin can read them in this slice.
- **FR-010**: Each of these MUST write one append-only audit entry with who, when, what, and before and after (Principle IV):
  - team added;
  - team changed (rename, move, or both);
  - team archived, restored or deleted.

  Copying teams at season creation adds the team count to the single season-created entry. It writes no per-team entries.
- **FR-011**: These entries MUST appear in the org's activity in plain language, with the season in parentheses where a division or team name alone is ambiguous:
  - "Dana added 3rd–4th Silver to 3rd–4th (Fall 2027)"
  - "Dana renamed 3rd–4th White to 5th White (Fall 2027)"
  - "Dana moved 3rd–4th White from 3rd–4th to 5th (Fall 2027)"
  - both: "Dana renamed 3rd–4th White to 5th White and moved it from 3rd–4th to 5th (Fall 2027)"
  - "Dana archived 5th Gold (Fall 2027)", "…restored…", "…deleted…"
  - "Dana created Fall 2028 (copied 4 divisions and 8 teams from Fall 2027)"

  Like 004's, they are not pushed or sent as notices.
- **FR-012**: A team save based on stale data MUST be refused with who changed it and the current values (as 004 FR-014). Adding a team MUST be safe to retry (ADR 0014).

**Later slices**
- **FR-013**: The structure MUST let later slices add these without changing what this slice's screens do:
  - coaches assigned to a team (006);
  - rosters and players on a team (later);
  - a team's link to a league (007).

  Delete rules will tighten once those exist: a team with a roster or coach is archived, not deleted. That is their decision, not this slice's.

### Key Entities

Purpose and sensitivity per field (Principle II). A team holds no personal data apart from who made a change.

- **Team**: a team record.
  - Fields: organization, season, division, name, archived flag and when and by whom it was archived, created and changed by and when, and a version for edit conflicts.
  - Purpose: the unit that coaches, rosters, schedules and play counts will attach to.
- **Season-created audit entry (changed)**: gains the number of teams copied.
- **Audit entry**: as in 004, with team event kinds.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can add a team to a division in under 20 seconds on a phone, starting from the division page.
- **SC-002**: An admin can create next season with its divisions and teams copied in under 1 minute (as 004 SC-001, with teams).
- **SC-003**: Any team is two taps from the season page (division row, team row).
- **SC-004**: Isolation tests over at least three organizations in two leagues show zero reads or writes of another org's teams. They also show zero reads by guardians, or by admins without a passed MFA check. This includes direct calls to the service.
- **SC-005**: Every change in FR-010 produces exactly one audit entry and one activity line in 100% of the acceptance runs. A copy of N divisions and M teams produces one entry.
- **SC-006**: Removing a division with teams is refused in 100% of attempts, including a direct call to the service with a stale view.
- **SC-007**: Every new screen passes the automated accessibility checks in light and dark themes at the largest text size, and a screen-reader pass is recorded in the feature's verification (Principle XI). While device runs are paused, the recorded pass is release blocker 17 (c).

## Assumptions

- **Unchanged from 002 and 004:** admins, the MFA check, org activity, seasons and divisions. Any active, MFA-checked admin can do everything here; this slice adds no role.
- **Name only:** a team has no colour, short name, age override or coach in this slice. Those come with the slices that use them.
- **Limit:** 20 teams per division is a proposed default that the plan may adjust with a reason. HCYFL-size orgs field 1–4 per division.
- **Moves:** within one season only. A team never moves between seasons; next season gets a copy.
- **Tests:** iOS simulator / Maestro runs are paused (since 2026-12-01). This slice's phone flows are written and checked statically but not run, and the wrap-up lists them. 004's flows that open a division's edit form from the season page, or remove a division from the form, are updated to the new path in the same way. Service, database and component tests run as usual.

## Out of Scope / Follow-ups

- Rosters, players and assigning children to teams; coaches and staff on teams (006); registration; schedules; play counts.
- Guardians or coaches seeing teams (with the slices that give them a reason).
- Team colours, logos and short names.
- Moving or copying a team across seasons other than through the new-season copy.
- Teams on the org page's Seasons card (it still shows the division count only).
- Release blocker 16 (004's unrun phone flows) stays open.

## Changed after approval

Made at the plan gate on 2026-12-02, from the plan's defaults (plan.md SI-1 to SI-10), which the user approved with the plan. Each can be undone until implementation starts.

| What | Change | Why |
|---|---|---|
| Activity wording (FR-011) | Lines use the actor's full name ("Dana Whitfield added …"), and "You" for the caller | Matches every 002/004 activity line (SI-1) |
| Moved notice (US2-2) | After a rename plus a move, the notice uses the new name ("Moved 5th White to 5th.") | The old name no longer exists (SI-2) |
| Archive and delete notices (US2-4, US2-6) | The division page also shows and announces "Archived 5th Gold." / "Deleted 5th White." | Otherwise the row vanishes silently for screen-reader users (SI-3, user's answer Q2) |
| Full target division (FR-002, FR-003) | Moving into a division that already has 20 teams is refused: "5th already has 20 teams. Choose another division." | The limit would otherwise only cap adds (SI-4) |
| Copy checkbox (FR-008) | One choice kept when the admin picks another source; shown only when that source has active teams | Not specified (SI-6) |
| Team total line (US1, Edge Cases) | "8 teams in 4 divisions" is the first line in the season page's Divisions card; hidden when the season has no divisions | Not specified (SI-7) |
| Archived season (Edge Cases) | Its active teams open the same read-only team view as archived teams | Not specified (SI-8) |
| Screen-reader pass (SC-007) | Restored the recorded screen-reader pass that Principle XI requires; done with blocker 17 (c) once device runs resume | speckit-analyze finding C1 (constitution) |
| Merge rule | 005 may merge on `VERIFY_E2E=0 scripts/verify` plus validated phone flows; the unrun flows become release blocker 17 | User's answer Q1 (simulator runs paused) |

### After review (2026-12-02)

Made in the review-fix round, unattended. No user-visible behaviour in this spec changed; these bring the plan, contract and data model in line with what was built or fix a defect. Each can be undone until the PR merges.

| What | Change | Why |
|---|---|---|
| Add team's Cancel (plan "Flow: add a team") | A button in the form (`team-new-cancel`), not the header-left Cancel | Same as 004's new-season wizard; behaviour ("Discard this team?" only after typing) unchanged |
| Copy-teams hint test id (plan Appendix A) | `season-new-copy-teams-hint` retired; the hint is the checkbox's accessibility hint | The app can't expose it as its own element on iOS; a phone flow would have failed on it |
| Order of refusals on add (contracts/api.md) | On add, `team_limit` is checked before `name_taken` | What the command and its database test already do |
| Copied-teams order in the audit entry (data-model §3.4) | Division order, then team name ignoring case, then id (not natural order) | Audit payload only; the app sorts naturally for display |
| Migration 35 (data-model §8) | `create_season` copies all teams in one statement | A rename in the source during a copy could have produced a duplicate name and a server error (security review) |
| "Admin access lost" handling (002 code, `handleOrgGone`) | Handles the lost org once; later calls do nothing | It looped (removing queries, refetching, getting 404 again) while a screen stayed open; found through a flaky test |
