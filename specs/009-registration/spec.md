# Feature Specification: Registration (a parent signs a child up for an org's season)

**Feature Branch**: `009-registration`

**Created**: 2026-12-05

**Status**: Approved 2026-12-05

**Input**: The first slice of the family path. On 2026-12-05 the user chose to build what a family uses (registration, then rosters, schedules, messaging and payments) before finishing the league layer, which pauses after 008b. This spec records the family-path slice plan and specifies only 009.

Layouts chosen by the user on 2026-12-05 from canvas https://claude.ai/artifact/BBjVZ6ZxSTCj3dPeDhHyBt:
- O1: the season page's Registration card.
- O2: registrations by division.
- O3: one registration.
- F1: the shared link page.
- G1: the register form.
- G2: the child page's Seasons card.
- G3: the no-fit and two-fit cases.

F2 (search for an org) was rejected.

**Sources**:
- Constitution v1.0.0: Principles I, II, IV, V, VII, XI, XIII.
- ADRs 0002, 0010, 0013 and 0015 (with its 007 amendment: `registrations.*` permissions come with their table).
- `docs/beginnings.md` ("handle registrations").
- `docs/research/2026-11/`:
  - 02 §2.2 (grade and age placement);
  - 03 (consent to share, data minimization);
  - 05 §4 item 3 (release order);
  - 06 §3 (registration first) and §4 (the child record sits above any one org).
- Earlier specs:
  - `specs/001-family-profiles` (children, guardians, notices, links after sign-in);
  - `specs/002-org-admin-mfa` (Admin tab, MFA check, org activity, share-sheet links);
  - `specs/004-seasons-divisions` (seasons, divisions, the "as of" date);
  - `specs/006-staff-roles` and `specs/007-office-staff` (registrar role, permissions as data).

## Family path: slice plan (2026-12-05)

| Slice | Story |
|---|---|
| **009 (this spec)** | An org opens registration for a season; a parent registers a child through the org's link; the org sees who registered, by division. |
| 010 | Rosters: the org puts registered children on teams; the coach sees their roster; parents see their child's team. |
| 011 | Schedules: games and practices for each team, seen by coaches and parents. |
| 012 | Messaging, with a way to report a concern (Principle VI). |
| 013 | Payments: registration fees through Stripe (Principle VIII); needs the founder and counsel decisions in 05 §4 and §5. |

Paused: the league layer after 008b. 008c–008f stay planned in `specs/008-league-layer/spec.md` and resume after the family path, or sooner if a customer needs them.

## User Scenarios & Testing *(mandatory)*

Every scenario on a phone runs on a phone-sized screen (Principle XIII).

Example data:
- **Boerne Youth Chargers**, admins Dana Whitfield and Marcus Reyes.
- **Fall 2027**, tackle, Aug 3 – Nov 14, 2027, grades and ages as of Sep 1, 2027, with four divisions:
  - K–2nd: grades K–2, max 75 lb;
  - 3rd–4th: grades 3–4, max 100 lb;
  - 5th: grade 5, max 120 lb;
  - 6th: grade 6, max 130 lb.
- **Priya and Sam Ortega**, guardians of Leo (3rd grade in 2027–28, born Mar 14, 2018) and Sofia (5th grade).
- **Rosa and Daniel Castillo**, guardians of Mia (7th grade, born Feb 9, 2015), for whom no division fits.

### User Story 1 - An org opens registration and a parent registers a child (Priority: P1)

Dana opens registration for Fall 2027, closing Jul 15, 2027. She taps **Share registration link** and sends it to the Chargers' parents by text.

Priya opens the link. She sees the Chargers' Fall 2027 page: sport, dates, divisions, the close date and "Fees are paid to the Chargers outside the app". She picks Leo and enters 3rd grade. The app shows Leo's division, 3rd–4th, and lists what the Chargers will see. She taps **Register Leo**.

Leo's page in the Kids tab now shows Fall 2027 with the Chargers. Sam sees the same and gets a notice.

**Why this priority**: an org can't run a season in the app until families can sign up. Every later slice (rosters, schedules, messages, fees) starts from a registration.

**Independent Test**: an org with one season and its divisions, one MFA-checked admin, and one guardian with one child.
1. The admin opens registration and shares the link.
2. The guardian opens the link, registers the child with a grade, and sees the registration on the child's page.

**Acceptance Scenarios**:

1. **Given** the Fall 2027 season page with registration closed, **When** Dana taps **Open registration**, optionally sets a close date and confirms, **Then** the Registration card reads "Open" with "closes Jul 15, 2027", and **Share registration link** opens the phone's share sheet with the link.
2. **Given** a signed-in guardian with the link, **When** they open it, **Then** they see:
   - the org's name and the season's name, sport and dates;
   - the season's divisions, each with its range in words (004 FR-008);
   - "Grades and ages as of Sep 1, 2027";
   - the close date and "Fees are paid to the Chargers outside the app";
   - a list of their children, each with **Register**, or "Already registered · <division>" for a child already registered.
3. **Given** a guardian who isn't signed in, **When** they open the link, **Then** they sign in first (001) and then land on the season page from the link.
4. **Given** the register form for Leo, **When** Priya picks "3rd" as Leo's grade for the 2027–28 school year, **Then**:
   - the form lists every division of the season with its range and weight limit;
   - 3rd–4th is marked "Recommended" and selected;
   - the list ends with "Not sure: let the Chargers choose";
   - the form says "The Chargers can move Leo if needed".
4a. **Given** the same form, **When** Priya selects 5th instead (Leo plays up), **Then**:
   - the form says "5th is for grade 5. The Chargers may move Leo." and still lets her register;
   - the registration is saved in 5th, and the org sees it marked "Outside range" (US2-2).
5. **Given** the register form, **Then** before the **Register** button it lists exactly what the org will see:
   - Leo's name, birth date and grade;
   - each guardian's name, phone and email, naming them ("You (Priya Ortega), Sam Ortega").
   It also says that nothing else on Leo's profile is shared.
6. **Given** the form, **When** Priya taps **Register Leo**, **Then**:
   - the registration is saved, with the grade, the division, who registered, when, and the version of the sharing wording shown;
   - the app shows Leo's page with "Leo is registered for Fall 2027 with the Chargers."
7. **Given** a saved registration, **Then**:
   - every guardian of Leo sees it on Leo's page in a Seasons card: season, org, division, who registered and when, and "Team not assigned yet";
   - each guardian other than Priya gets a notice: "Priya Ortega registered Leo for Fall 2027 with Boerne Youth Chargers."
8. **Given** a registration, **Then** one audit entry is written. The org's activity shows "Priya Ortega registered Leo Ortega in 3rd–4th", and Leo's activity shows "You registered Leo for Fall 2027 with Boerne Youth Chargers" for Priya, or "Priya Ortega registered…" for the others.
9. **Given** Leo is already registered for Fall 2027, **When** Sam opens the link, **Then** Leo's row reads "Already registered · 3rd–4th" with no **Register** button. A second registration for the same child and season is refused even if two guardians tap at the same moment.

---

### User Story 2 - The org sees who registered, and places or moves children (Priority: P1)

Dana opens **See registrations** on Fall 2027 and sees each division with its registrations, newest first, and a "Needs a division" group at the top. Mia Castillo is in it: she is in 7th grade, and no Fall 2027 division takes grade 7. Dana opens Mia's registration, sees her birth date, grade and both guardians' contacts, and places her in 6th. Rosa and Daniel are told.

**Why this priority**: the registration list is the reason the org opened registration. Without it, registrations would be invisible to the people who run the season.

**Independent Test**: a season with registrations in two divisions and one that fits none. An admin opens the list, opens the unplaced one, and places it.

**Acceptance Scenarios**:

1. **Given** Fall 2027 with registrations, **When** an admin opens the season page, **Then**:
   - the Registration card shows the status, the count registered and the count needing a division;
   - each division row on the season page adds "N registered".
2. **Given** **See registrations**, **Then**:
   - "Needs a division" comes first, when it has any registrations;
   - then each division in the season page's order (004 FR-008), each headed "<division> · N";
   - each row shows the child's name, grade, guardians' names and the date registered, newest first;
   - a row whose division doesn't cover the child's grade (grade divisions) or age on the "as of" date (age divisions) is marked "Outside range", for example "Leo Ortega · Grade 3 · Outside range" in 5th. The mark is worked out from the division's current range, so editing a range updates it;
   - each group shows its first 5 rows and a "Show all N" link.
3. **Given** a registration, **When** an admin opens it, **Then** they see:
   - the child's name, birth date, age on the season's "as of" date, and grade "(from the guardian)";
   - the division, with "Outside range · recommended: 3rd–4th" when it is outside range; or, with no division, "The guardian asked the Chargers to choose." plus "Recommended: …", or "No division takes grade 7." when none fits;
   - each guardian's name, phone and email;
   - who registered and when.
4. **Given** Mia's registration, **When** Dana chooses 6th and taps **Place in division**, **Then**:
   - Mia moves to 6th;
   - one audit entry is written, with the org activity line "Dana Whitfield placed Mia Castillo in 6th";
   - each of Mia's guardians gets a notice: "Boerne Youth Chargers placed Mia in 6th for Fall 2027."
5. **Given** a placed registration, **When** an admin moves it to another division of the same season, **Then** it moves, with the same audit, activity and notice as a placement ("…moved Leo to 5th…").
6. **Given** two admins edit the same registration at once, **When** the second saves, **Then** they are told it changed and see the current state (409 edit conflict), and nothing is overwritten.
7. **Given** an admin of another org, or a coach, registrar or treasurer of this org or another, **Then** none of them can see these registrations in any view or request.

---

### User Story 3 - Withdraw, remove and close (Priority: P2)

Before the season starts, Sam withdraws Sofia. After the season starts, the Withdraw button is gone and the card says to ask the Chargers. Dana removes a duplicate registration. Registration closes on Jul 15 by itself, or Dana closes it early.

**Why this priority**: plans change, and an org needs a clean list. It isn't needed for the first registrations, so it is P2.

**Independent Test**: one registration before its season's start date and one after; one guardian, one admin.

**Acceptance Scenarios**:

1. **Given** a registration and a date before the season's start date (America/Chicago), **When** either guardian taps **Withdraw** and confirms "Withdraw Sofia from Fall 2027?", **Then**:
   - the registration ends;
   - it leaves the org's list and the child's Seasons card;
   - one audit entry is written, with activity lines for the org and the child;
   - the other guardians get a notice.
2. **Given** the season's start date has come, **Then** the child's Seasons card shows "To withdraw, ask Boerne Youth Chargers." in place of **Withdraw**, and a withdrawal request from the app is refused.
3. **Given** any registration, **When** an admin taps **Remove registration** and confirms, **Then**:
   - it ends;
   - each guardian gets a notice: "Boerne Youth Chargers removed Sofia's registration for Fall 2027.";
   - one audit entry is written, with activity lines for the org and the child.
4. **Given** a withdrawn or removed registration, **When** a guardian registers the child again while registration is open, **Then** a new registration is made. The old one stays in the audit trail.
5. **Given** open registration, **When** an admin taps **Close**, or the close date passes (end of that day, America/Chicago), **Then**:
   - the card reads "Closed";
   - the link page says "Registration for Fall 2027 is closed." with no **Register** buttons;
   - existing registrations stay.
   An admin can open it again, with the same link.
6. **Given** open registration, **When** an admin changes the close date, **Then** the change is saved (version-checked), audited and shown on the card and the link page.

---

### Edge Cases

- **Playing up or down:** the guardian may pick any division of the season, not only a recommended one (user decision, 2026-12-05: some children play up a grade, and some birthdays allow playing down). The form names the division's range, says the org may move the child, and the org sees "Outside range".
- **No division fits:** for example, Mia in 7th grade, or a pre-K child in a grade-only season. The form says "Grade 7 isn't in any Fall 2027 division." and selects nothing as recommended. "Not sure: let the Chargers choose" is selected, which saves the registration as "Needs a division" (US2). The guardian may still pick a division.
- **Two divisions fit:** for example, an age division and a grade division that both cover the child. Both are marked "Recommended", and none is preselected, so the guardian chooses. The org can still move the child.
- **Age divisions** use the child's age in whole years on the season's "as of" date, from the birth date on the child's record. Grade divisions use the grade the guardian enters.
- **A season with no divisions:** registration can't be opened ("Add a division first").
- **A child's details change after registering:** the org sees the child's current name and birth date, and the current guardians while the registration is active: a guardian added later appears, and a removed one disappears. The grade stays as entered. Changing it means withdrawing and registering again (before the season starts), or the org moving the division.
- **A division is edited after registrations:** its range or name changes, but registrations already placed stay in it. A division with registrations can't be removed until they are moved or removed ("Move or remove its 14 registrations first").
- **An archived season, or one past its end date:** registration closes, and the link page says the season isn't open for registration.
- **The link is opened by someone with no children:** the page lists no children and offers **Add a child** (001), then returns to the page.
- **The link is shared beyond the org's families:** anyone signed in can see the season page (org name, season, divisions, dates). They can register only their own children, and the org sees every registration and can remove it. The page shows no registrations and no names.
- **The same child under two records** (both parents created one before inviting; 001's duplicate case): two rows may appear. The org removes one. Merging records stays out of scope.
- **A guardian who loses access to the child** (removed in 001) no longer sees the registration. The registration itself stays.
- **An admin who is also a guardian** registers their own child through the link like any parent. Admin rights give no shortcut and no extra view of other children outside the Admin tab.
- **The org leaves or changes league (008a):** registrations belong to the org's season and are unaffected.

### Navigation and focus contract (new and changed views)

The Back bar's label is "Back" everywhere (`headerBackTitle`). Lock and sign-in screens cover the tabs, as in 001.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Season page (changed: Registration card, counts on division rows) | As today (004) | As today; after closing the open-registration sheet, focus returns to the Registration card's status | n/a |
| Open registration (sheet: close date) | Focus on the sheet's title | Cancel asks "Discard changes?" only if something was changed; returns to the season page at the Registration card | n/a |
| Registrations (by division) | Top; focus on the season name heading | Restores its prior scroll | n/a |
| Registration (one) | Focus on the child's name heading | Returns to Registrations at its prior scroll. After **Remove**, it is replaced by Registrations (the removed row gone) with focus on the group it was in | From a guardian-related admin notice: n/a in 009 (admins get no registration notices) |
| Season sign-up (link page) | Top; focus on the season heading | When reached by tapping **Add a child** and back: restores its prior scroll | After sign-in if needed; top. Opens over the Kids tab; Back returns to the Kids list |
| Register (form) | Focus on the grade field | Discard confirmation if a grade was picked; returns to the link page at the child's row | n/a (opened only from the link page) |
| After **Register Leo** | The form and link page are replaced by Leo's child page, top, with the confirmation line focused | Back from Leo's page goes to the Kids list, not to the form or link page | n/a |
| Child page (changed: Seasons card) | As today (001) | As today | As today |
| Withdraw confirmation | Focus on the question | Cancel returns to the child page at the Seasons card | n/a |

Leaving controls:
- Tapping **Kids** from the link page or the register form returns to the Kids list at the top; a half-filled form is discarded without asking (nothing has been saved).
- Tapping **Admin** from Registrations or a registration returns to the Admin root (as 002).
- A registration notice in Activity opens the child's page in the Kids tab; Back returns to Activity at its prior scroll. A notice about a child the user can no longer see opens nothing beyond the notice (001).
- Losing registrations access while on the Registrations view (role removed elsewhere) shows "You no longer have access to registrations for <org>." on the next load and returns to the org page, or the Admin root when that is gone too.

## Requirements *(mandatory)*

### Functional Requirements

**Opening and closing registration**
- **FR-001**: An org admin MUST be able to open registration for a season with at least one division, with an optional close date on or before the season's end date. Opening registration MUST give the season one registration link. Closing and reopening keep the same link.
- **FR-002**: Registration MUST be closed when an admin closes it, at the end of its close date (America/Chicago, ADR 0013), when the season ends, or when the season is archived. Registrations made before closing stay.
- **FR-003**: **Share registration link** MUST open the phone's share sheet with the link and a short line ("Register for Boerne Youth Chargers Fall 2027"), as 002's invite links do. The link MUST carry an unguessable code, not the season's id.

**The link page and registering**
- **FR-004**: Opening the link MUST require sign-in (001) and then show the season page described in US1 scenario 2. If registration is closed, or the season is archived or ended, the page MUST say so and offer no **Register**. A code that matches nothing MUST show "This link doesn't work. Ask the organization for a new one." without saying whether a season exists.
- **FR-005**: The page MUST list only the signed-in adult's own children (those they are a guardian of), each with **Register** or "Already registered · <division or Needs a division>".
- **FR-006**: The register form MUST ask for the child's grade for the school year the season's "as of" date falls in, from K to 12th, plus "Pre-K" and "Not in school". It MUST:
  - list every division of the season, plus "Not sure: let <org> choose";
  - mark as "Recommended" each grade division covering that grade and each age division covering the child's age in whole years on the "as of" date;
  - preselect the recommended division when exactly one is recommended; preselect "let <org> choose" when none is; preselect nothing when two or more are;
  - let the guardian register in any division, including one not recommended, naming its range and saying the org may move the child;
  - save "let <org> choose" as "Needs a division".
- **FR-007**: Before **Register**, the form MUST show exactly what the org will see (FR-012) in plain words, naming the child and each guardian. The registration MUST record the version of that wording.
- **FR-008**: Registering MUST save one registration with:
  - season, org, child, grade, division (or none), and the guardian who registered;
  - when it was made, and the wording version.
  At most one active registration per child and season, enforced against simultaneous taps.
- **FR-009**: Either guardian of a child MUST be able to register them (Principle V). Being an admin or staff of the org MUST NOT be needed or give any shortcut.

**What the org sees**
- **FR-010**: New permissions MUST control the org side, named and held as data (ADR 0015):
  - one to read registrations;
  - one to manage them: open, close, set the close date, place, move, remove.
  Both live in the admin area and need MFA. Only the org admin role holds them in 009 (user decision, 2026-12-05: no role beyond admins gets registration access until the foundations are in users' hands). Because they are permissions, giving them to another role later is a data change, not a rewrite.
- **FR-011**: The season page MUST show the Registration card (status, close date, counts, **Share registration link**, **See registrations**, **Open**/**Close**) and "N registered" on each division row, to holders of the read permission. The buttons that change things are shown only to holders of the manage permission.
- **FR-012**: The org MUST see only:
  - the child's first and last name, birth date, and the grade entered;
  - each current guardian's name, phone and email;
  - who registered and when.
  Nothing else from the child's record or the guardians' accounts.
- **FR-013**: The Registrations view MUST group registrations as in US2-2, and the registration view MUST show what US2-3 lists.
- **FR-014**: Placing or moving a registration MUST be version-checked (409 edit conflict), MUST allow only divisions of the same season, and MUST notify each of the child's guardians.
- **FR-015**: A division with active registrations MUST NOT be removable; the refusal says how many registrations to move or remove first.

**Guardian side after registering**
- **FR-016**: The child's page MUST show a Seasons card to every guardian. It lists each active registration (season, org, division or "Needs a division", who registered and when, "Team not assigned yet"), newest season first. It shows **Withdraw** until the season's start date (America/Chicago), and "To withdraw, ask <org>." from then on.
- **FR-017**: Withdrawing MUST be refused on or after the season's start date. An admin MUST be able to remove a registration at any time.
- **FR-018**: A guardian MUST be able to register a child again after a withdrawal or removal while registration is open. Ended registrations stay in the audit trail and aren't shown on the child's page.

**Notices, audit and activity**
- **FR-019**: Guardians MUST get a notice (in-app Activity plus push, as 001) when:
  - another guardian registers or withdraws their child;
  - the org places, moves or removes the child's registration.
  The guardian who acted gets none. Admins get no per-registration notices in 009; the org activity and the list serve them.
- **FR-020**: Each of these MUST write exactly one audit entry (who, when, what, before and after; Principle IV) and the matching activity lines:
  - opening and closing registration;
  - changing the close date;
  - registering, withdrawing, placing, moving and removing.
  Org activity uses the org's existing wording style ("You …" for the reader's own action; names otherwise). The child's activity uses 001's wording style.

**Isolation**
- **FR-021**: An org MUST see only registrations for its own seasons. A guardian MUST see only registrations of children they are a guardian of. A coach, treasurer, league admin, or admin of another org MUST see none. The persona × table isolation matrix MUST cover every new table (Principle I).
- **FR-022**: The link page MUST reveal nothing beyond the org's name and the season's public details (name, sport, dates, divisions, close date). In particular, no registrations, names or counts.

### Key Entities

- **Registration window** (per season): open or closed, optional close date, the link code, and who opened or closed it and when. Purpose: let families reach the season, and stop them when the org is done.
- **Registration**: season, org, child, grade entered, division (or none: "Needs a division"), status (active, withdrawn, removed), who registered and when, who ended it and when, the sharing-wording version, and a version for edits.
  - Purpose: the org's list of who is playing this season, and the start of rosters (010) and fees (013).
  - Sensitivity: the grade and the guardians' contacts are personal data, shown only to the org's registration readers and the child's guardians. The birth date already lives in the child's sensitive record and is read from there, never copied.
- **Sharing wording**: a versioned text that says what the org will see. Purpose: proof of what the guardian agreed to share (Principle VII).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A guardian with the link and a child already added can register the child in under 1 minute on a phone, in at most 4 taps after the page opens (pick child, grade, register, plus one when choosing a division other than the preselected one).
- **SC-002**: An org admin can open registration and share the link in under 30 seconds from the season page.
- **SC-003**: In the example data, the form recommends and preselects as the spec says:
  - Leo (3rd): 3rd–4th recommended and preselected;
  - Sofia (5th): 5th;
  - Mia (7th): nothing recommended, "let the Chargers choose" preselected (saved as Needs a division);
  - a pre-K child: the same as Mia.
  Leo registered in 5th instead is saved in 5th and marked "Outside range" for the org.
- **SC-004**: Isolation tests across at least 3 orgs (two in a league, one standalone), with guardians of children registered in two orgs, show:
  - 0 registrations visible to anyone outside the rules in FR-021;
  - 0 fields beyond FR-012 visible to the org.
- **SC-005**: Every change in FR-020 produces exactly one audit entry, and every notice in FR-019 reaches every other guardian and no one else.
- **SC-006**: All new and changed screens meet WCAG 2.1 AA, including the largest Dynamic Type size (Principle XI).

## Assumptions

- **Fees are outside the app** until 013. The link page and form say so, with no amounts.
- **Only org admins handle registrations in 009.** The registrar and treasurer roles (007) gain nothing in this slice; which roles get registration access is decided once the foundations are with users.
- **Grade scale:** K–12 as in 004, plus "Pre-K" and "Not in school", which never match a grade division.
- **The school year** the grade refers to is the one the season's "as of" date falls in, shown in words: "2027–28 school year" for an "as of" date between Aug 1, 2027 and Jul 31, 2028.
- **Age** is whole years on the "as of" date, computed from the child record's birth date.
- **Link format** follows 001 and 002's app links. Opening it signed out goes through sign-in and back, as invite links do.
- **One link per season.** Replacing a link (to stop an old one) is out of scope. A leaked link lets strangers see the season's public details and register only their own children, which the org can remove.
- **Notices** use the guardian notices consent purpose (001). Push follows existing push consent.

## Out of Scope / Follow-ups

- Payments, fees, discounts and refunds (013).
- Eligibility documents and their review (a later slice, Principle III).
- Team assignment and rosters (010).
- Custom registration questions (medical, sizes, emergency contacts) and waivers.
- Waitlists and capacity limits per division.
- Search or a directory of orgs (board F2, rejected).
- Replacing a season's link; QR codes (a phone can share the link to any QR app).
- A guardian editing the grade after registering.
- Registration notices to admins.
- Registration access for registrars or other roles (user decision, 2026-12-05).
- League seasons (008c–008d, paused).
- Phone flows run on simulators: paused (release blockers stay open); flows are written and validated statically.

## Changed after approval

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-12-05 | Wording uses the org's full name ("Not sure: let Boerne Youth Chargers choose", "Fees are paid to Boerne Youth Chargers outside the app"); the examples' "the Chargers" is shorthand | Plan gate Q1: the app has no short org name | before T018 lands |
| 2026-12-05 | Restoring an archived season leaves registration closed until an admin opens it | Plan gate Q4 | before T005b lands |
| 2026-12-05 | A season with any registration (active or ended) can't be deleted, only archived ("Archive it instead") | Plan gate Q5: records later slices hang from never cascade away | before T005b lands |
| 2026-12-05 | Android opens `/r` links, and also `/a` (admin invite) links, which it was missing | Plan gate Q3; the `/a` gap predates 009 | before T018 lands |
| 2026-12-05 | The org keeps reading a past season's families while their registrations are active; retention decided before real families (release blocker 25) | Plan gate Q2 | at wrap-up |
| 2026-12-05 | Guardians can read the acting admin's name in the audit row at the database level; the app shows them only the org name | Plan gate Q6 (accepted residual) | – |
| 2026-12-05 | The link page's leaving control is the Back bar ("Back"), not "Close" | Stage-3 analyze: the app's Back bar label is "Back" everywhere | – |

| 2026-12-05 | A season archived and then restored shows registration as plain "Closed" (with Open), not "The season is archived" | Review: the card described a live season as archived | before merge |
| 2026-12-05 | Registration history entries are readable only by holders of the registration read permission (and the child's guardians), enforced by the database rule, not only by the API | Security review (Principle I): a future role with activity access but no registration access would otherwise read children's names | before merge |
| 2026-12-05 | One conflict sentence on every registration screen: "<Who> changed this <when>. Here's what's saved now." | Review: the season page showed two different conflict sentences | before merge |
| 2026-12-05 | Tapping Kids skips "Discard changes?" only on the register form; Add child, Edit child and Invite keep 001's prompt | Review: the first build skipped it on every Kids form, breaking 001's contract | – |
