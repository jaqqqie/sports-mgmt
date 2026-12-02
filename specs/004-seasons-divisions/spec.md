# Feature Specification: Seasons and divisions

**Feature Branch**: `004-seasons-divisions`. It was branched from `main` at 16b0fc7, after 002 merged. 003's PR #4 is open; only the e2e lane (T070) and the final merge check (T072) wait for it.

**Created**: 2026-12-01

**Status**: Approved 2026-12-01

**Input**: Slice 004 of the foundation. An org admin sets up seasons and their divisions on the phone. The hierarchy is league → organizations → seasons → divisions → teams, and teams come in 005. The layout comes from the mockups the user chose on 2026-12-01: layout A plus wizard C, on canvas https://claude.ai/artifact/RNzXGaJQyngSMPkAXRfmhB. Each division says who can play by grade or by age, chosen per division (user decision, 2026-12-01).

**Sources**:
- Constitution v1.0.0, Principles I, II, IV, X, XI and XIII.
- `docs/research/2026-11/02-domain-rules.md`: §2.1 on the hierarchy, the "Core entities" paragraph, and the entry for Division (grade or age range, age cutoff date, weight limit).
- HCYFL grade divisions and weight limits: K–2 75 lb, 3rd–4th 100 lb, 5th 120 lb, 6th 130 lb (Appendix B 2.3, unverified).
- `05-synthesis.md` §7, which asks for season setup as "step-by-step wizards and sport templates".
- `specs/002-org-admin-mfa/spec.md` for admins, the MFA check, org activity and audit.

## Slice plan (renumbered 2026-12-01)

003 became precise testing, so every later slice moved up by one.

| Slice | Story |
|---|---|
| **004 (this)** | Seasons and divisions inside an org |
| 005 | Teams in a division |
| 006 | Staff roles: registrar, treasurer (MFA), coach (assigned to a team) |
| 007 | League layer: league admin (MFA), member orgs, league-defined seasons and divisions that orgs adopt |
| 008 | Guardian review and custody restrictions |

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The actor is an active org admin who has passed the MFA check (002 FR-006 and FR-007). In the examples that is Dana Whitfield, admin of the Boerne Youth Chargers in Hill Country Youth Football and Cheer (HCYFL).

### User Story 1 - Set up a season and its divisions (Priority: P1)

Dana opens the Chargers' org page, taps **New season**, enters Fall 2027 for tackle football with its dates and the date grades and ages count from, then adds the four HCYFL grade divisions with their weight limits. The season appears on the org page with a **Current** or **Upcoming** label and "4 divisions".

**Why this priority**: Every later slice (teams, registration, rosters, weigh-ins) hangs off a season's divisions. Nothing else in the plan can start without them.

**Independent Test**: The test is an org with no seasons and one MFA-checked admin, starting at the org page.
1. Create Fall 2027 (tackle football, Aug 3 – Nov 14, 2027, grades and ages as of Sep 1, 2027) with **Start empty**.
2. Add K–2nd (grades K–2, max 75 lb), 3rd–4th (grades 3–4, max 100 lb), 5th (grade 5, max 120 lb) and 6th (grade 6, max 130 lb).
3. The org page lists Fall 2027 with its dates and "4 divisions".
4. The season page lists the four divisions in grade order.
5. The org activity shows one entry per change.

**Acceptance Scenarios**:

1. **Given** an org with no seasons, **When** the admin opens the org page, **Then** a Seasons card says "No seasons yet" and offers **New season**.
2. **Given** step 1 of the wizard, **When** the admin enters a name, sport, start and end dates and the "grades and ages as of" date and taps **Next: divisions**, **Then** step 2 offers **Start empty** and, if the org has a season with divisions, copying one (US2).
3. **Given** step 2 with **Start empty**, **When** the admin taps **Create season**, **Then** the season page opens with no divisions and **Add a division**.
4. **Given** the season page, **When** the admin adds a division by grade (name 3rd–4th, from grade 3 to grade 4, weight limit 100 lb), **Then** it appears in the season's list as "Grades 3–4 · Max 100 lb".
5. **Given** the season page, **When** the admin adds a division by age (name 8U, ages 7 to 8), **Then** it appears as "Ages 7–8 · as of Sep 1, 2027", with no weight shown if none was given.
6. **Given** an end date before the start date, a grade "to" below the "from", an age "to" below the "from", or a division name already used in that season, **When** the admin saves, **Then** the form says what to fix next to the field and saves nothing.
7. **Given** a season whose dates include today in the org's time zone, **When** any admin of the org opens the org page, **Then** it shows **Current**. A season that starts later shows **Upcoming**; one that has ended shows "Ended <date>".

---

### User Story 2 - Start next season from last season's divisions (Priority: P1)

A year later Dana creates Fall 2028 and, in step 2, picks **Copy Fall 2027's divisions**. The new season starts with the same four divisions. She changes one weight limit, and Fall 2027 is unchanged.

**Why this priority**: Orgs repeat the same divisions every season. Re-entering them each year is the setup work the synthesis says admins abandon. With a copy, setting up a season is a minute's work.

**Independent Test**: Use an org whose Fall 2027 has the four divisions.
1. Create Fall 2028 with **Copy Fall 2027's divisions**.
2. Check that Fall 2028 has four divisions with identical fields.
3. Edit the 5th division's weight limit in Fall 2028 to 125 lb.
4. Check that Fall 2027's 5th division still says 120 lb.

**Acceptance Scenarios**:

1. **Given** an org with earlier seasons, **When** the admin reaches step 2, **Then** the copy option preselects the most recently started season that has divisions and lets them pick any other season of the org that has divisions, archived ones included. Step 2 previews the divisions that will be created ("You'll get").
2. **Given** the copy option, **When** the admin creates the season, **Then** each division is copied with its name, grade or age basis, range and weight limit. The new season's own "as of" date applies to the copies.
3. **Given** a copied season, **When** a division in either season is edited or removed, **Then** the other season is unaffected.
4. **Given** the copy option, **When** the season is created, **Then** the org activity records one season-created entry naming the source season. It doesn't add one entry per copied division.

---

### User Story 3 - Correct, archive or remove (Priority: P2)

Dana fixes a typo in a season's name, moves its end date, changes a division's grade range, and removes a division the league dropped. Once a season is over she archives it, so the org page shows only the seasons that matter. She can restore it later.

**Why this priority**: Mistakes and league changes happen every year. Without edits an admin is stuck with a wrong season. Archiving keeps the org page short over the years.

**Independent Test**: Use an org with Fall 2026 (ended) and Fall 2027.
1. Edit Fall 2027's end date, and edit a division's range.
2. Remove one division.
3. Archive Fall 2026. It leaves the Seasons card and appears under "Archived seasons".
4. Restore Fall 2026.
5. Check that each step wrote one activity entry.

**Acceptance Scenarios**:

1. **Given** a season, **When** the admin taps **Edit season** and changes any step-1 field, **Then** the season page shows the change, and the activity entry records the old and new values.
2. **Given** a division, **When** the admin opens it and changes any field, **Then** the season's list shows the change.
3. **Given** a division, **When** the admin taps **Remove division** and confirms ("Remove 5th from Fall 2027?"), **Then** it leaves the list. Nothing else depends on a division in this slice; 005 decides what removal means once teams exist.
4. **Given** a season, **When** the admin taps **Archive season** and confirms, **Then** the season leaves the Seasons card. An "Archived seasons (N)" row appears and lists it, and the season page there offers **Restore season** and is read-only. An archived season can't be edited until it's restored.
5. **Given** a season with no divisions that isn't archived, **Then** it offers **Archive season** and **Delete season**; **When** the admin deletes and confirms, **Then** it's gone. A season with divisions offers **Archive season** only, and an archived season must be restored before it can be deleted.
6. **Given** two admins editing the same season or division, **When** the second one saves after the first, **Then** the save is refused with "Marcus changed this a moment ago" ("…changed this at <time>" when it was more than 5 minutes ago) and the current values, and nothing is overwritten.

---

### Navigation and focus contract (new views)

Every view lives in the Admin tab's stack, under the org page from 002.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Org page (changed) | As 002. The Seasons card comes first (after the backup-admin prompt when that shows), above Admins | As 002 | As 002 |
| Season page | Top; focus on the season name heading | Restores its prior scroll | n/a (not linkable in this slice) |
| New season, step 1 | Focus on the season name field | "Cancel" asks "Discard this season?" if anything was typed; returns to the org page at the Seasons card | n/a |
| New season, step 2 | Focus on the step heading | Back returns to step 1 with the entries kept | n/a |
| Edit season | Focus on the season name field | Discard confirmation if changed; returns to the season page at its prior scroll | n/a |
| Add or edit division | Focus on the name field | Discard confirmation if changed; returns to the season page at the divisions list | n/a |
| Archived seasons | Top; focus on the title | Returns to the org page at the Seasons card | n/a |

Controls that leave a view behave as in 002, from every view above:
- Tapping **Admin** returns to the Admin root at the top.
- Another tab keeps the Admin stack and its scroll.
- Losing admin access shows "You're no longer an admin of <org>." and returns to Kids.
- An unsaved form discarded this way doesn't ask first: the Admin tab tap counts as leaving.

### Visual design

The 001 theme tokens and 002's patterns apply: cards, list rows, and a primary button at the bottom. The boards for this slice are on the canvas above:
- **Board A, Main:** the org page with the Seasons card.
- **Board A-Season:** the season page.
- **Board A-AddDivision:** adding a division.
- **Boards C-NewSeason1 and C-NewSeason2:** the two wizard steps.

Board B (an org page split into sections) was not chosen.

On screen:
- A division's basis reads "By grade" / "By age".
- Grades read "K", "1st" … "12th".
- Ranges read "Grades K–2", "Grade 5" or "Ages 7–8".

### Edge Cases

- **Two seasons at once** (fall tackle and fall cheer): both can be **Current**. The card lists current seasons first, then upcoming, then ended, newest start first within each group.
- **Same name twice**: season names are unique per org (case-insensitive, archived ones included). Division names are unique per season.
- **Overlapping divisions** (a 3rd–4th and a 4th–5th): allowed and not flagged, because playing up and boundary cases are real. Eligibility checks come with registration.
- **Season dates that span a new year** (a winter season, Nov–Feb): fine; only end ≥ start (within 2000–2099) is required.
- **"As of" date outside the season**: allowed; leagues often count from Sep 1 or Aug 1.
- **Age by birth year** (Little League-style "age as of Aug 31"): covered by the "as of" date. A per-division cutoff is not in this slice.
- **Many divisions**: at most 30 per season. Beyond that, **Add a division** explains the limit.
- **Admin of two orgs**: each org's seasons are separate. Copying offers only the same org's seasons.
- **Removed while editing**: the save is refused, as in 002 (FR-017 there).
- **No connection**: as in 002, the 001 offline message with retry. Nothing is saved half-way. A wizard that fails on **Create season** keeps the entries and can retry without creating the season twice. If the first attempt was in fact saved, the retry opens the season as saved.

## Requirements *(mandatory)*

### Functional Requirements

**Seasons**
- **FR-001**: An org admin MUST be able to create a season for their org. A season has:
  - a name (1–60 characters);
  - a sport, from a fixed list: tackle football, flag football or cheer;
  - a start date and an end date (end ≥ start; all dates between 2000 and 2099), each chosen from a calendar;
  - a "grades and ages as of" date.

  A season belongs to exactly one organization.
- **FR-002**: Creating a season MUST be a two-step flow on the phone.
  - **Step 1:** the FR-001 fields.
  - **Step 2:** either **Start empty**, or copy the divisions of one other season of the same org that has divisions. When such a season exists, copying is selected by default, with the most recently started one preselected.
  - The season and its copied divisions are created together, or not at all.
- **FR-003**: Each season MUST show a status derived from today's date in the org's time zone: **Upcoming** (before the start), **Current** (start to end inclusive), or "Ended <end date>". The org's time zone is America/Chicago for every org in this slice (Assumptions).
- **FR-004**: An admin MUST be able to edit any FR-001 field of a season that isn't archived.
- **FR-005**: An admin MUST be able to archive a season, which hides it from the Seasons card and refuses edits, and to restore it. A season with no divisions that isn't archived can also be deleted.
- **FR-006**: The org page MUST show a Seasons card above the Admins card. It lists every season that isn't archived, each with its name, sport, dates, status and division count; the order is in Edge Cases. It also offers **New season**, and an "Archived seasons (N)" row when there are any.

**Divisions**
- **FR-007**: An admin MUST be able to add a division to a season that isn't archived. A division has:
  - a name (1–40 characters, unique in its season, case-insensitive);
  - a basis, **by grade** or **by age**;
  - a range: grades from K to 12 (from ≤ to), or ages from 3 to 19 in whole years (from ≤ to);
  - an optional weight limit in whole pounds, from 40 to 300.

  Grades and ages are judged as of the season's "as of" date.
- **FR-008**: The season page MUST list its divisions in order: by grade divisions by lowest grade, then by age divisions by lowest age, then by name. Each row shows the name, the range in words ("Grades 3–4", "Ages 7–8") and the weight limit if set ("Max 100 lb").
- **FR-009**: An admin MUST be able to edit any FR-007 field of a division, and remove a division after a confirmation. A season holds at most 30 divisions.
- **FR-010**: A division's weight limit and range MUST be stored as part of the org's setup for that season only. Nothing in this slice judges a child against them. When rule sets arrive (Principle X, slice 007), this data becomes the org's own layer, and the season dates mark when it is in force.

**Access, audit and concurrency**
- **FR-011**: Every read and write of seasons and divisions MUST be refused, by the service and not only by the app, unless the caller is an active admin of that org whose session has passed the MFA check (002 FR-006). No other adult (guardians included) and no other org's admin can read them in this slice.
- **FR-012**: Each of these MUST write one append-only audit entry: who, when, what, and before and after (Principle IV).
  - Season created, with the source season if copied, edited, archived, restored or deleted.
  - Division added, edited or removed.

  Copying divisions at season creation writes the single season-created entry, not one per division.
- **FR-013**: These entries MUST appear in the org's activity (002 FR-022) in plain language, e.g. "Dana created Fall 2027 (copied 4 divisions from Fall 2026)" or "Marcus changed 5th's weight limit from 120 to 125 lb (Fall 2028)". They are **not** pushed or sent to the Activity tab as notices, because setup edits are frequent and low risk.
- **FR-014**: A save based on stale data MUST be refused, never applied over another admin's change. The refusal names who changed it and shows the current values.

**Later slices**
- **FR-015**: The structure MUST let later slices add three things without changing what this slice's screens do:
  - teams that belong to exactly one division (005);
  - a season's link to a league-defined season that the org adopted (007);
  - per-division rules with effective dates (007, Principle X).

### Key Entities

Purpose and sensitivity per field (Principle II). None of these hold personal data apart from who made a change.

- **Season**: the season record.
  - Fields: organization, name, sport, start date, end date, "as of" date, archived flag and when it was archived, created and changed by and when, and the source season it was copied from (if any).
  - Purpose: the org's yearly frame that teams, registration and rules hang off.
- **Division**: the division record.
  - Fields: season, name, basis (grade or age), range from and to, optional weight limit in pounds, created and changed by and when.
  - Purpose: grouping players by grade or age for teams and rules later.
- **Audit entry**: as in 001 and 002, with season and division event kinds.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can create a season by copying last season's four divisions in under 1 minute on a phone. Creating a season from scratch with four divisions takes under 4 minutes.
- **SC-002**: An admin can find any season's divisions from the org page in two taps.
- **SC-003**: Isolation tests over at least three organizations in two leagues show zero reads or writes of another org's seasons or divisions. They also show zero reads by guardians, or by admins without a passed MFA check. This includes direct calls to the service.
- **SC-004**: Every change in FR-012 produces exactly one audit entry and one activity line in 100% of the acceptance runs. A copy of N divisions produces one entry, not N + 1.
- **SC-005**: Every new screen passes the automated accessibility checks in light and dark themes at the largest text size. A screen-reader pass is recorded in the feature's verification (Principle XI).

## Assumptions

- **Unchanged from 002:** admins, the MFA check and org activity. Any active, MFA-checked admin of an org can do everything here; this slice adds no new role.
- **Time zone:** America/Chicago for every org, matching the Texas pilot. A per-org setting comes with the first org outside that zone, or with the league layer.
- **Sports:** the list is fixed: tackle football, flag football, cheer. Adding a sport is a product change, not an admin setting.
- **Grade scale:** K–12 with no pre-K. A pre-K or flag "4U" division uses the age basis.
- **Limits:** 30 divisions per season, the name lengths and the weight range (40–300 lb) are proposed defaults that the plan may adjust with a reason.
- **Copying:** copies from the same org only. Copying from another org, or from a league template, is 007.
- **Tests:** the user paused iOS simulator / Maestro runs on 2026-12-01. This slice's phone flows are written and checked statically but not run, and the wrap-up lists them for a later bulk run. Service, database and component tests run as usual.

## Out of Scope / Follow-ups

- Teams (005); registration, eligibility checks, fees, schedules and rule sets (later slices).
- League-defined seasons and divisions, and adopting them (007).
- Guardians seeing seasons or divisions (with registration).
- Weigh-ins (the weight limit is stored only).
- A per-org time zone setting; more sports; pre-K grades; per-division age cutoff dates.
- Push notices for setup changes (they show in org activity only, FR-013).
- **For 006 (staff roles), from plan R7:** `authz.my_admin_org_ids_mfa()` is what every org-data policy, seasons included, reads. Roles that don't need MFA must not be added to it; 006 has to narrow org-data policies per role.
- Accepted after review (2026-12-02): creating with an id that already exists in another org answers 400 where a fresh id answers 201. It needs another org's random id and reveals no data.
- Time-zone coverage of the date field is in UTC only in jest (jest can't switch zones inside a test file); the far-zone check is in release blocker 16 (c).

## Changed after approval

All of these were made at the plan gate on 2026-12-01, from the user's answers and the plan's defaults (plan.md SI-1 to SI-11). Each can be undone until implementation starts.

| What | Change | Why |
|---|---|---|
| Date entry (FR-001) | Dates are chosen from a calendar, within 2000–2099 | User's answer Q2; the range keeps dates sane |
| Step 2 default (FR-002, US1-2, US2-1) | Copying is selected by default; only seasons with divisions are offered | User's answer Q3; copying an empty season does nothing |
| Org page order (navigation table) | The backup-admin prompt stays above the Seasons card | That prompt protects against lockout (002 FR-011) |
| Archive and delete (FR-005, US3-4, US3-5) | An archived season is read-only and must be restored before it can be deleted | One rule for every archived state |
| Edit conflict wording (US3-6) | The message names the time when the change was more than 5 minutes ago | "A moment ago" would be wrong then |
| Activity wording (FR-013) | A division edit line ends with its season in parentheses; added and removed lines name the season inline ("added 3rd–4th to Fall 2027") | Division names repeat across seasons |
| Retry (Edge Cases) | A retry after a save that did go through opens the saved season | No duplicate, and no false error |
| Merge rule | 004 may merge on the full check without phone tests, plus validated phone tests; the unrun phone tests become a release blocker | User's answer Q1 (simulator runs paused) |

### After review (2026-12-02)

Made in the review-fix round, unattended. Each can be undone until the PR merges.

| What | Change | Why |
|---|---|---|
| Edit conflict wording (US3-6) | When the earlier change was the same admin's (another phone), the banner says "You changed this a moment ago." instead of their own name | Matches 002's "You for the caller"; `isMe` was sent but unused (consistency review) |
| Wizard step 2 when last season's divisions can't load (FR-002) | Shows only the error with Retry, and **Create season** stays off until they load | Before, it offered "Start empty" and said there was nothing to copy, which was false (convergence CF-2) |
| Edit forms (FR-014) | What the admin typed is kept when the app refreshes in the background; only a real clash shows the banner and the saved values | A background refresh used to reset the form silently (consistency review) |

