# Feature Specification: League layer, slice 008a: an org can stand alone

**Feature Branch**: `008-league-layer`, branched from `main` at aa5c5b3 (after 007 and its retro merged).

**Created**: 2026-12-04

**Status**: Approved 2026-12-04

**Input**: the league layer from the foundation slice plan (`specs/004-seasons-divisions/spec.md`, "Slice plan": "League layer: league admin (MFA), member orgs, league-defined seasons and divisions that orgs adopt"). It was numbered 007 there and became 008 when 007 went to office staff (`specs/007-office-staff/spec.md` line 9). The customer asked for it. This spec records the whole layer's slice plan and the decisions settled for it, and specifies only the first slice, **008a**.

Decided with the user on 2026-12-04 from canvas https://claude.ai/artifact/SGvpU4uSZVR7ohJzN3ysx1:

- **Leagues and orgs exist separately.** One league has many orgs, but an org need not be in a league. A standalone org runs its own divisions and teams, with nothing above it. A league may have no orgs.
- **Only the operator ("Sports app team") puts an org in a league, takes it out, or moves it.** No self-service joining in this layer.
- **The first slice is 008a, "an org can stand alone"**, because every later slice builds on an org's league being optional.
- The decisions for later slices are recorded under "League layer: slice plan and settled decisions" below, so each later spec starts from them.

**Sources**:
- Constitution v1.0.0: Principles I (cross-org access only through explicit, scoped, expiring grants; shared league membership is not enough), II, IV, XI, XIII; Additional Constraints.
- ADR 0010 (typed tables; "an org belongs to one league", which this feature amends to "at most one"), ADR 0013 (time zone), ADR 0015 with its 007 amendment.
- `specs/002-org-admin-mfa` (operator CLI, org page, invites, notices), `specs/004`, `specs/006`, `specs/007`.
- `docs/beginnings.md` ("manage at leagues, organizations, teams"); `docs/research/2026-11/02-domain-rules.md` §2.1 (HCYFL is a league of local associations; leagues layer rules on top of national ones).

## League layer: slice plan and settled decisions

| Slice | Story | Layout |
|---|---|---|
| **008a (this spec)** | An org can stand alone; the operator puts an org in a league, takes it out, or moves it. | No new view. |
| 008b | League admin: the operator invites the first one (as in 002), they pass the second sign-in step, and get a league page in the Admin tab with the member orgs' names. Someone who is a league admin and an org admin sees both. | H1 league home, M1 member list (names only), H3 Admin root with League and Organizations sections. |
| 008c | The league admin sets up league seasons and divisions. | H1's League seasons card. |
| 008d | An org in a league adopts a league season. | A6: the offer opens the league season like a season page, with "Add to <org>" at the bottom; after adding, the page is replaced by the org's copy. May change later. |
| 008e | League co-admins: invite, remove, leave, MFA reset. | Following 002. |
| 008f | Grants: an org shares part of its data with its league until a set date. | M3's lower card. |

**Paused 2026-12-05** after 008b (merged, PR #16): the user chose to build the family path first (registration, rosters, schedules, messaging, payments; `specs/009-registration/spec.md`). 008c–008f and the decisions below stand and resume after it, or sooner if a customer needs them.

Settled for the later slices (2026-12-04):
- **League roles are role rows** with a new scope `league`, held in a separate league membership (ADR 0010). League permissions get a new area `league`, and every permission in it needs MFA (the 007 CHECK widens to cover it). The database refuses an org- or team-scoped role holding a league permission. Roles stay abstract: no role keys in policies or the app.
- **No grant, no org data.** A league admin sees only each member org's name, and how many members adopted a league season (on the league season card, not per org). No counts, people, contacts or seasons. Isolation tests span at least three orgs in two leagues plus a standalone org.
- **Grants (008f):** issued by an org admin; each covers one named permission; each ends on a date at most one year ahead (default: the end of the season it concerns); revocable at any time, taking effect on the next request; each grant and revocation is one audit entry seen by both the org and the league.
- **Being a league admin gives nothing extra in one's own org**, and the reverse.
- **Adopted seasons are copies** marked "From <league> <season>", with no live link: later league edits don't reach them, and the org may edit its copy. One adoption per org per league season; a name clash asks for another name.
- **Time zone stays America/Chicago** for every org and league (ADR 0013); a per-league zone waits for the first league outside it.

## User Scenarios & Testing *(mandatory)*

Every scenario on a phone runs on a phone-sized screen (Principle XIII). The operator works through the operator command line, as in 002.

Example data:
- **Hill Country Youth Football and Cheer (HCYFL)**, a league with Boerne Youth Chargers (admins Dana Whitfield and Marcus Reyes), Comfort Youth Bobcats, Fredericksburg Youth Football and Kerrville Youth Football.
- **Central Texas Youth Football League (CTYFL)**, a second league with Round Rock Youth Football.
- **Wimberley Youth Football**, a standalone org (admin Ana Salazar), with its own Fall 2027 season, divisions and teams.

### User Story 1 - Run an org that isn't in a league (Priority: P1)

The operator creates Wimberley Youth Football with no league and invites Ana Salazar as its first admin. Ana accepts, sets up the second sign-in step, creates Fall 2027 with its divisions and teams, and invites a coach and a registrar. Everything works as it does for an org in a league; no screen shows a league or an empty league line.

**Why this priority**: some clubs play independently or haven't joined a league. They can't be onboarded at all today, and the rest of the league layer assumes an org's league is optional.

**Independent Test**: a fresh org created with no league, and one adult who has signed in.
1. Create Wimberley Youth Football with no league; invite Ana as first admin.
2. As Ana: accept, pass the second sign-in step, create Fall 2027 with two divisions and one team, invite a coach.
3. Every screen Ana and the coach see is the same as for an org in a league, without a league line.

**Acceptance Scenarios**:

1. **Given** the operator runs org creation with a name and no league, **When** it succeeds, **Then** the org exists with no league, and one audit entry records its creation with no league.
2. **Given** Ana opens the first-admin invite for Wimberley, **When** the accept screen shows, **Then** it reads "…invited you to be an admin of Wimberley Youth Football." with no league in brackets. An invite to an org in a league keeps today's wording with the league in brackets.
3. **Given** Ana is an admin of Wimberley only, **When** she opens Admin, **Then** the org page is the root as today, its heading is the org name, and there is no league line under it.
4. **Given** an adult who is an admin of both the Chargers and Wimberley, **When** they open Admin, **Then** the list shows both orgs; the Chargers row has "Hill Country Youth Football and Cheer" under its name and the Wimberley row has no second line.
5. **Given** Wimberley, **When** Ana sets up seasons, divisions, teams and staff, invites, confirms, removes staff, resets a co-admin's second sign-in step or reads activity, **Then** each works and reads exactly as for an org in a league.
6. **Given** a coach of a Wimberley team, **When** they open the Teams tab, **Then** their team shows as today, with no league line or empty space where one would be.
7. **Given** the operator lists orgs, **When** Wimberley has no league, **Then** it is listed (under "No league"), with its admin and open-invite counts as for any org.

---

### User Story 2 - The operator puts an org in a league, takes it out, or moves it (Priority: P1)

Wimberley joins CTYFL: the operator adds it. Later Kerrville Youth Football leaves HCYFL to play independently, and Round Rock moves from CTYFL to HCYFL. Each change is one step, is recorded once, shows as one line in the org's activity, and tells the org's admins.

**Why this priority**: clubs change leagues between seasons, and a club that joins the app before its league does needs to be added later. Without this, a standalone org could never join a league.

**Independent Test**: two leagues and a standalone org with one admin who has passed the second sign-in step.
1. Add the standalone org to a league; its admin sees the league line, a notice and an activity line.
2. Move it to the other league; one notice and one activity line.
3. Take it out; the league line disappears; one notice and one activity line.

**Acceptance Scenarios**:

1. **Given** Wimberley with no league, **When** the operator adds it to CTYFL, **Then** Wimberley's org page shows "Central Texas Youth Football League" under its name, its activity shows "The Sports app team added Wimberley Youth Football to Central Texas Youth Football League", and each of its admins gets a notice with the same sentence.
2. **Given** Kerrville in HCYFL, **When** the operator takes it out of its league, **Then** its org page shows no league line, its activity shows "The Sports app team took Kerrville Youth Football out of Hill Country Youth Football and Cheer", and each of its admins gets a notice with that sentence.
3. **Given** Round Rock in CTYFL, **When** the operator moves it to HCYFL, **Then** it is one change: one audit entry, one activity line and one notice per admin, reading "The Sports app team moved Round Rock Youth Football from Central Texas Youth Football League to Hill Country Youth Football and Cheer".
4. **Given** an org already in HCYFL, **When** the operator asks to put it in HCYFL, **Then** nothing changes and the command says it is already there; no audit entry, activity line or notice.
5. **Given** an org with no league, **When** the operator asks to take it out of its league, **Then** nothing changes and the command says it has no league.
6. **Given** an unknown org or league id, **When** the operator runs any of these, **Then** the command fails with "not found" and changes nothing.
7. **Given** Kerrville has been taken out of HCYFL, **When** the operator renames HCYFL, **Then** Kerrville's admins are not told, and Kerrville's activity doesn't show the rename. Activity lines and notices from before it left stay as they were.
8. **Given** an org changes league, **When** its notices and activity from before the change are read, **Then** they still show the league names they were written with (history is not rewritten, Principle IV).
9. **Given** an org changes league, **When** its non-admin staff (coaches, registrars, treasurers) use the app, **Then** they get no notice; a registrar or treasurer sees the new league line on the org page.

---

### Navigation and focus contract (changed views)

No view is added. Changed views keep their 002–007 navigation, focus and scroll exactly; only text changes:

| View | Change | Opened by a tap / returned to by Back / loaded from a link |
|---|---|---|
| Org page (Admin tab) | The league line under the heading is absent when the org has no league; nothing takes its space. | Unchanged: focus the org name heading; Back restores focus as today; a link opens it with focus on the heading. |
| Admin org list | A row's second line is absent for an org with no league. | Unchanged. |
| Admin invite accept | No bracketed league for an org with no league. | Unchanged. |
| Activity tab notice list and notice detail; org activity | New sentences for added, taken out of and moved between leagues. | Unchanged; the notice's target is the org page, as for an org rename. |

No screen closes or replaces itself in this slice, so no new navigation-stack test is needed; the existing ones keep passing.

### Visual design

No new layout. The canvas's boards for later slices are recorded above. The league line's absence must leave no gap, placeholder dash or "No league" text on any phone screen; "No league" appears only in the operator's list.

### Edge Cases

- **An org with no league and a league with no orgs** are both valid; nothing anywhere assumes either has the other.
- **Renaming a league with no orgs** notifies nobody and writes one audit entry, as today.
- **Moving an org while one of its admins has the org page open**: the next refresh (on focus, as today) shows the new line; nothing breaks mid-session.
- **An org admin who was also the only reader of a league row** (they could read HCYFL's name because their org was in it): after the org leaves, they can no longer read that league; screens that showed the name from a stored notice still show it.
- **The same org changed twice quickly**: each change is checked against the org's league at that moment; a stale "take out" after a move fails with "no league" or "not in that league", not a wrong change.
- **Orgs in a league keep everything they had**: no existing org loses its league by this feature.
- **Invites and notices already sent** that mention a league keep their wording.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: An organization MUST be able to exist with no league. An organization belongs to at most one league at a time. A league MAY have no organizations.
- **FR-002**: The operator MUST be able to create an organization with a league or with none.
- **FR-003**: The operator MUST be able to change an organization's league in one step: add it to a league (from none), take it out (to none), or move it (from one league to another).
- **FR-004**: A change of league that would leave it as it is MUST change nothing, write nothing and say why; an unknown org or league MUST fail with "not found".
- **FR-005**: Each change of league MUST write exactly one audit entry with the org, the league before and the league after (names and ids), and the operator as actor (Principle IV).
- **FR-006**: Each change of league MUST show as one line in the org's activity and send one notice to each of the org's active admins (holders of an admin role, as for an org rename), using the sentences in US2. Non-admin staff get no notice.
- **FR-007**: Every view, list, invite, notice and query that shows or returns an organization MUST include organizations with no league and work the same for them. No league means the league line or bracket is absent, never blank, "null" or a placeholder.
- **FR-008**: The operator's org list and org overview MUST include organizations with no league, grouped under "No league".
- **FR-009**: League renames MUST notify only the admins of orgs in the league at the time of the rename (as today), so an org that left gets nothing.
- **FR-010**: Read access to a league's row (its name) MUST follow the org's current league: admins of an org that left a league can no longer read it, and admins of an org that joined can, from the next request.
- **FR-011**: Notices, activity lines and audit entries written before a league change MUST keep their original wording and league names.
- **FR-012**: Isolation MUST be unchanged: a standalone org's data is readable only by its own members per their permissions, and the persona matrix MUST add a standalone org alongside the existing three orgs in two leagues.
- **FR-013**: Existing organizations MUST keep their league.
- **FR-014**: ADR 0010 MUST be amended: "an org belongs to one league" becomes "an org belongs to at most one league, and only the operator changes it".

### Key Entities

- **League**: a named body above organizations (HCYFL). Unchanged in this slice; may have zero organizations.
- **Organization**: gains an optional league. Its current league is the only one stored on it; earlier leagues are known from the audit trail.
- **League change**: an operator action recorded as one audit entry (org, league before, league after), one org activity line and one notice per admin.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The operator can onboard a club with no league and its first admin can set up a season with divisions and a team, with no step that differs from a club in a league.
- **SC-002**: Adding, removing or moving an org's league takes one operator command and produces exactly one audit entry, one activity line and one notice per admin (counted in tests).
- **SC-003**: No phone screen shows an empty, blank or placeholder league line for a standalone org (checked by component tests on every view that shows a league).
- **SC-004**: Every existing org-facing test passes unchanged with the existing leagues, and again with a standalone org added to the persona matrix (isolation tests prove a standalone org's data is unreadable to every other org's admins and to league co-members).
- **SC-005**: Every org listed or shown anywhere before this feature is still listed or shown after it.

## Assumptions

- **Operator only**: there is no self-service join, leave or league invite in this layer (user decision 2026-12-04).
- **The org stores only its current league**; history of league changes comes from the audit trail. If a later slice needs league history in the app (for example "Member since"), it adds it then.
- **Notices go to admins only**, matching org and league renames (002, 007).
- **No grants or adopted seasons exist yet**, so "leaving ends grants" and "adopted seasons keep their marker" are rules for 008d and 008f to implement, recorded here.
- **Tests:** iOS simulator and Maestro runs are paused (since 2026-12-01). Any phone flow this slice changes is checked statically, not run, and the wrap-up lists unrun flows. Release blockers 16–22 stay open.
- **The share text of invites** already names no club (007 R10), so it doesn't change.

## Out of Scope / Follow-ups

- Everything in 008b–008f (league admins, league seasons and divisions, adoption, league co-admins, grants).
- Org self-service joining or leaving a league, and a league inviting an org.
- Showing league history ("Member of HCYFL since 2027") in the app.
- A per-org or per-league time zone (ADR 0013).
- Demo seed data and a persona switcher (a separate later piece).

## Changed after approval

- **2026-12-04 (stage 4):** the activity and notice sentences start "The Sports app team …", not "Sports app team …", matching how the app already names the operator in every other notice and activity line (`OPERATOR_NAME`, `noticeText.ts`). Wording only. Can be undone until the mobile lane lands (stage 5).
- **2026-12-04 (stage 4):** the operator's refusal messages name the org by its name (e.g. "Kerrville Youth Football is already in Hill Country Youth Football and Cheer."), and an unknown org or league prints "Not found." (contracts/api.md). Clarification only.
- **2026-12-04 (stage 5, plan):** two database functions beyond the approved plan. `ops.list_leagues()` (operator only) lets the CLI name leagues with no orgs and tell "Not found." from an empty league. `app.notice_purpose` gains `org_league_changed` under admin notices, so the new notice follows admins' consent, not guardians'. Both are in data-model.md. Can be undone until merge.
- **2026-12-04 (stage 7, review):** refusal precedence in the CLI: "already in" only names the league the org is really in; a no-op move of an org with no league says "has no league."; a stale move says "is in <current>, not <from>." (contracts/api.md). Can be undone until merge.
