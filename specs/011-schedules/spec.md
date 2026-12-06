# Feature Specification: Schedules (each team's games and practices)

**Feature Branch**: `011-schedules`

**Created**: 2026-12-06

**Status**: Approved 2026-12-06

**Input**: The third slice of the family path (slice plan in `specs/009-registration/spec.md`): 009 registration → 010 rosters → **011 schedules** → 012 messaging → 013 payments. The league layer stays paused after 008b. An org puts each team's games and practices on a schedule. The team's coaches see it on their team page in the Teams tab, and the head coach also sets practices. Each guardian sees their child's team schedule from the child page. Org admins see and edit every team's schedule in a season.

Layouts chosen by the user on 2026-12-06 from canvas https://claude.ai/artifact/TF8qxyboHrYbUXsBh5ADoh:
- A1: the admin team page's **Schedule** card.
- A2: **Add event**, a game or a practice.
- A3: weekly repeating practices, one event per day.
- A4: the season schedule, every team by day, with filters.
- A5: one event, with **Edit**, **Cancel event** and **Delete**.
- A6: **Cancel** with a reason and a preview of the notice.
- C2: the team's **head coach** also adds, changes, cancels and deletes **practices** for their own team. Games stay with the org.
- P1: the next event on the child page's Seasons row, and **See schedule**.
- P2: the team schedule as a list by week.
- P5: notices in Activity, with push text naming only the kind of change.

Also decided by the user on 2026-12-06 (the canvas's rules note, accepted as drawn):
1. Times are the org's local time, so a 6:00 PM practice stays 6:00 PM across a clock change.
2. An event's date falls inside its season's dates.
3. **Cancel** keeps the event on the schedule, struck through with its reason. **Delete** is for a mistake.
4. Past events can't be changed, cancelled or deleted.
5. A team with events to come can't be archived, deleted or moved to another division.
6. One notice per save: adding 20 practices sends one notice, not 20.
7. A change or cancellation for an event that starts within 24 hours is **urgent**.
8. Editing only an event's notes tells no one.
9. Calendar export (.ics or a calendar feed) comes later.

Rejected on the canvas:
- C1: org admins only.
- P3: the month calendar.
- P4: a family schedule across all of a guardian's children (later).
- A saved venues list.
- Calendar export in this slice.

**Sources**:
- Constitution v1.0.0: Principles I, II, IV, V, VI, X, XI, XIII, and Additional Constraints (offline sideline work).
- ADRs:
  - 0008: push text;
  - 0010: scopes;
  - 0013: org-local dates, extended here to times;
  - 0014: edit conflicts and idempotent creates;
  - 0015: roles and permissions as data;
  - 0016: column-limited reads of family data.
- `docs/beginnings.md` ("handle/manage schedules from a team/league perspective").
- `docs/research/2026-11/`:
  - 02 §2.3 (game day), §2.6 (weather, heat, lightning; urgency tiers) and §4 (sideline offline);
  - 05 §7 (mobile-first; push as the main channel).
- Earlier specs:
  - `specs/004-seasons-divisions`: seasons and their dates; the season page;
  - `specs/005-teams`: teams; archive, move and delete;
  - `specs/006-staff-roles`: coaches, head and assistant positions, the Teams tab, staff notices;
  - `specs/009-registration`: the child page;
  - `specs/010-rosters`: team spots, the Seasons row's team and coach lines, release blocker 26.

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The example org is Boerne Youth Chargers (HCYFL). Its admins are Dana Whitfield and Marcus Reyes, who have passed the MFA check (002). Fall 2027 (tackle, Aug 3 – Nov 14, 2027) has 009's divisions and 010's rosters. "Today" in the examples is Monday, Sep 6, 2027, in the org's time zone (America/Chicago).
- **3rd–4th Navy**: head coach Luis Ortega, assistant Kendra Price, 5 players.
  - Practices Tuesdays and Thursdays, 6:00–7:30 PM, at "Boerne City Park, Field 3", Sep 7 – Nov 11 (20 practices). Thu, Sep 9 is cancelled for lightning.
  - 9 Saturday games, Sep 11 – Nov 6. Sep 11 is vs Helotes Hawks, 9:00–10:30 AM, home, arrive by 8:15 AM, at "Champion HS Stadium".
- **3rd–4th Gold**: head coach Ray Dawson. Leo Ortega (guardians Priya and Sam Ortega) is on it. Its Sep 11 game at Kerrville Knights (away, "Tivy HS, Field 2") was moved from 10:00 to 11:00 AM on Sep 5. Practices Tuesdays and Thursdays, 6:00–7:30 PM, at "Boerne City Park, Field 4"; Thu, Sep 9 cancelled for lightning.

### User Story 1 - An admin puts a team's games and practices on the schedule (Priority: P1)

Dana opens 3rd–4th Navy and taps **Add event**. She adds the season's practices in one go: Tuesdays and Thursdays, 6:00–7:30 PM, until Nov 11. Then she adds the Sep 11 game against Helotes Hawks. The team's families and coaches are told once per save.

**Why this priority**: there is nothing for coaches or families to see until the org has put events on the schedule.

**Independent Test**: a team with players and coaches. An admin adds one game and a set of repeating practices. The schedule lists them, and each guardian and coach gets one notice per save.

**Acceptance Scenarios**:

1. **Given** an admin opens a team page (006 K1), **Then** a **Schedule** card sits above the Roster card (010). It shows:
   - the heading "Schedule" and the counts "28 to come · 9 games" (events still to come that aren't cancelled, and how many of them are games);
   - the next three events still to come, cancelled ones included, each as "Tue, Sep 7", then "Practice · 6:00–7:30 PM" or "Game vs Helotes Hawks · 9:00 AM", then its location; a cancelled one is struck through with "Cancelled · Lightning";
   - **Add event** and **See full schedule**;
   - "Nothing on the schedule yet" when the team has no events to come.
   Tapping an event opens it (US3).
2. **Given** **Add event**, **Then** a full-screen form titled "Add event", headed "3rd–4th Navy · Fall 2027", offers:
   - **Game** or **Practice** (Game first);
   - date, start and end;
   - an optional **Arrive by** time;
   - for a game: the opponent (typed in) and **Home** or **Away**;
   - the location, typed in, with up to five places this org has used before offered as chips under it, most used first;
   - optional notes.
   **Save** is in the top bar, with **Cancel** at top left.
3. **Given** the form for a game, **When** Dana fills it in and taps **Save**, **Then**:
   - the event is on the schedule;
   - the form closes to the team page, which lists it and announces "Added a game on Sat, Sep 11.";
   - one audit entry and one org activity line are written: "Dana Whitfield added a game to 3rd–4th Navy's schedule";
   - each guardian of each player on the team, and each of the team's coaches, gets one notice: "Boerne Youth Chargers added a game to 3rd–4th Navy's schedule: Sat, Sep 11, 9:00 AM vs Helotes Hawks."
4. **Given** **Practice** with **Repeats every week** on, Tuesday and Thursday picked, first date Tue, Sep 7, 2027 and until Thu, Nov 11, 2027, **Then**:
   - the form shows "20 practices" and "Tuesdays and Thursdays, Sep 7 – Nov 11, 6:00–7:30 PM";
   - the button reads **Add 20 practices**.
   Saving adds 20 separate practices, each changeable on its own later, with one audit entry, one activity line ("Dana Whitfield added 20 practices to 3rd–4th Navy's schedule") and one notice per person: "Boerne Youth Chargers added 20 practices to 3rd–4th Navy's schedule."
5. **Given** a repeat whose days include one outside the season's dates, or an until date after the season ends, **Then** the form says "Fall 2027 ends Nov 14, 2027. Pick an until date on or before it." and won't save.
6. **Given** an end time not after the start, an **Arrive by** time after the start, or a date outside the season, **Then** the form says what is wrong next to that field and won't save. The service refuses the same, whatever the app shows.
7. **Given** a team or season that is archived, **Then** the Schedule card is read-only: no **Add event**, and its events open read-only.

---

### User Story 2 - An admin sees every team's schedule for the season (Priority: P1)

Before the first weekend, Marcus opens Fall 2027 and taps **See schedule**. He filters to 3rd–4th and sees Navy, Gold and White day by day, including the two practices cancelled for lightning on Thursday.

**Why this priority**: the org runs the whole season. Checking one team at a time doesn't show what is happening on a given day.

**Independent Test**: a season with events on several teams in two divisions. An admin opens the season schedule, filters by division and by team, and opens an event.

**Acceptance Scenarios**:

1. **Given** the season page (004), **Then** a **Schedule** card shows "<N> events to come · <M> cancelled" (computed from the season's events; "· <M> cancelled" only when M > 0) and **See schedule**. A season with no events shows "Nothing on the schedule yet".
2. **Given** **See schedule**, **Then** a view titled "Fall 2027 schedule" lists events still to come, by day ("Tue, Sep 7"). Within a day, events are ordered by start time, then team name. Each row shows:
   - the team name;
   - "Practice · 6:00–7:30 PM" or "Game vs Helotes Hawks · 9:00 AM";
   - the location, "Home" or "Away" for games, and "Cancelled · <reason>" or "Changed" when it applies.
3. **Given** the filters, **Then**:
   - a division filter offers **All divisions** (selected first) and each division;
   - a team filter offers "All <N> teams" or one team of the chosen division;
   - **Show past** adds events that have ended, oldest first.
   The heading's counts follow the filters.
4. **Given** a row, **When** tapped, **Then** the event opens (US3). Back returns to the list at its scroll position, with the filters kept.

---

### User Story 3 - An admin changes, cancels or deletes an event (Priority: P1)

On Sep 5, Marcus moves Gold's game at Kerrville from 10:00 to 11:00 AM. On Thursday at 4:50 PM, lightning is forecast, and Dana cancels that evening's Navy practice; families are told at once, marked urgent.

**Why this priority**: changes and cancellations are the messages families most need, and the reason parents silence notifications in the app they use now (02 §2.6).

**Independent Test**: events to come on a team with guardians and coaches. An admin changes the time of one, cancels one within 24 hours of its start, and deletes one. Each sends one notice, and the urgent one is marked.

**Acceptance Scenarios**:

1. **Given** an event opened from any list, **Then** the event page shows:
   - the team and season, and a title ("Game vs Helotes Hawks" or "Practice");
   - the date and time ("Sat, Sep 11, 2027 · 9:00–10:30 AM");
   - Arrive by, Home or away, the location and the notes, each only when set;
   - for an admin only, a **History** card listing who added and changed it, newest last ("Marcus Reyes changed the start from 10:00 AM to 9:00 AM · Sep 2");
   - **Edit event**, **Cancel event** and **Delete**, when the event is still to come and its team and season aren't archived.
2. **Given** **Edit event**, **Then** A2's form opens filled in, without **Game**/**Practice** (an event's kind can't change) and without repeats. Saving:
   - writes one audit entry and one activity line ("Marcus Reyes changed 3rd–4th Gold's game on Sat, Sep 11");
   - when the date, start, end, Arrive by, location, opponent or Home/Away changed, sends one notice per person naming what changed: "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now 11:00 AM (was 10:00 AM).";
   - when only the notes changed, sends no notice.
3. **Given** **Cancel event**, **Then** a sheet asks "Cancel Thursday's practice?", with the event's line under it. It offers a reason: **Weather**, **Lightning**, **Heat**, **Field closed** or **Other** (typed, up to 60 characters). It shows the notice about to be sent and whom it goes to ("the families of 5 players and 2 coaches"). Then **Cancel practice and tell families**, and **Keep it**.
4. **Given** a cancellation saved, **Then**:
   - the event stays on every schedule, struck through, with "Cancelled · Lightning";
   - one audit entry and activity line are written ("Dana Whitfield cancelled 3rd–4th Navy's practice on Thu, Sep 9: lightning");
   - each person gets "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Thu, Sep 9 (6:00 PM): lightning."
   A cancelled event can't be changed or un-cancelled; to restore it, the admin adds it again.
5. **Given** **Delete**, **When** the admin confirms "Delete this practice? Use this for an event added by mistake. Families will be told it's off the schedule." (for an event already cancelled: "Delete this practice? It's already cancelled, so no one will be told."), **Then**:
   - the event is gone from every schedule;
   - one audit entry and activity line are written ("Dana Whitfield deleted 3rd–4th Navy's practice on Tue, Sep 14");
   - each person gets "Boerne Youth Chargers removed 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM) from the schedule."
   Deleting an event that is already cancelled sends no notice (families were told when it was cancelled) and is never urgent; the audit entry and activity line are still written.
6. **Given** a change, cancellation or deletion saved when the event (before the change, or after it) starts within the next 24 hours, **Then** the notice is **urgent**:
   - it shows "Urgent" in Activity, and stays above other notices until it is opened;
   - its push is sent as time-sensitive, so it can come through when the phone's notifications are silenced or a Focus is on, where the phone allows it.
   The cancel sheet says "Urgent: it's within 24 hours" before saving. Adding an event is never urgent.
7. **Given** an event that has ended, **Then** it can't be changed, cancelled or deleted, in the app or by calling the service.
8. **Given** another admin (or the head coach) changed the event since the page opened, **When** the admin saves, **Then** nothing is saved, and the form or sheet says "<Who> changed this <when>. Here's what's saved now." (009's conflict sentence), showing the current event (409 edit conflict).

---

### User Story 4 - The head coach runs practices; every coach sees the schedule (Priority: P1)

Luis, head coach of 3rd–4th Navy, opens Teams and sees the next practices and games above his roster. He adds an extra Saturday practice, and on a rainy Tuesday he cancels practice himself. Kendra, his assistant, sees the same schedule but can't change it. Neither can change a game.

**Why this priority**: coaches run the team day to day. The user chose to let the head coach set practices so the org isn't asked for every change.

**Independent Test**: a team with a head coach and an assistant, and games and practices on its schedule. The head coach adds, changes, cancels and deletes a practice, and is refused on a game. The assistant is refused on everything. Both are refused on another team.

**Acceptance Scenarios**:

1. **Given** a coach opens their team page (006 US3), **Then** a **Schedule** card sits above the Roster card, with:
   - the counts and next three events as in US1-1;
   - **See full schedule**;
   - for the head coach, **Add practice**, and the line "Games are set by Boerne Youth Chargers.";
   - for others, the line "Boerne Youth Chargers sets the schedule."
2. **Given** **See full schedule**, **Then** the team schedule (US5-2's layout) opens in the Teams tab. Each event opens the event page, read-only except as below.
3. **Given** the head coach, **Then** they can, for their own team's practices only:
   - add practices, one or repeating (A2 with **Practice** only, and A3);
   - change, cancel and delete them, including practices the org added.
   The same rules, audit, activity, notices and urgency apply as in US1 and US3. Activity lines name them ("Luis Ortega cancelled 3rd–4th Navy's practice on Tue, Sep 14: weather"). Guardians' notices name them as coach: "Coach Luis Ortega cancelled 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM): weather."
4. **Given** the head coach on a game, **Then** the event page shows no buttons. **Given** an assistant coach, **Then** no event shows buttons and the Schedule card has no **Add practice**. The service refuses both, whatever the app shows.
5. **Given** a coach, **Then** they cannot see, in the app or by calling the service directly:
   - the schedule of any team they don't coach, in their org or any other;
   - an event's History (who added or changed it).
   Who made the last change is shown only to admins, and in notices and activity lines.
6. **Given** a coach whose assignment ends, or whose team or season is archived, **Then** they can't read or change the schedule any longer (006's rules for the team page).
7. **Given** an adult who is both an org admin and the head coach (Marcus, head coach of 6th Navy), **Then** the Teams tab shows 6th Navy as a head coach sees it, and the Admin tab shows the admin view.

---

### User Story 5 - The guardian sees the child's team schedule (Priority: P1)

Priya opens Leo's page. His Fall 2027 row shows the next practice. She taps **See schedule** and sees this week and next, with Thursday's practice struck through and Saturday's game marked "Changed: was 10:00 AM". She was told about each.

**Why this priority**: knowing where to be and when is what families need most from the app each week.

**Independent Test**: a child on a team with events, and a second child of another family on another team. Each guardian sees their own child's schedule only.

**Acceptance Scenarios**:

1. **Given** a child's page (009 FR-016) with a Seasons row whose child is on a team (010), **Then** under the team and coach lines the row shows a **Next** box with:
   - the next event that hasn't ended ("Practice · Tue, Sep 7 · 6:00–7:30 PM", then its location);
   - when that event is cancelled: the event struck through with "Cancelled · <reason>", and the next one that isn't cancelled under it;
   - **See schedule**.
   With no events to come, the row says "Nothing on the schedule yet." and still offers **See schedule** when the team has past events. A row whose child has no team shows neither.
2. **Given** **See schedule**, **Then** a view titled with the team name, headed "Leo · Boerne Youth Chargers · Fall 2027", lists events still to come in weeks (Monday to Sunday): "This week · Sep 6 – 12", "Next week · Sep 13 – 19", then "Week of Sep 20". Each event shows its day, its line and its location, and:
   - a cancelled one is struck through with "Cancelled · <reason>";
   - one whose date, time or place changed after it was added shows "Changed: was <old value>" (the last change) until it ends;
   - "Show past (N)" at the end lists past events, newest first.
3. **Given** an event in the list, **When** tapped, **Then** a read-only event page opens: everything in US3-1 except History and buttons.
4. **Given** a notice about the child's team (P5), **Then**:
   - it shows the child's first name under it ("Leo · 4:52 PM");
   - it opens the event page, or the team schedule for an "added" notice. A deleted event's notice opens the team schedule.
   A guardian with two children on the same team gets one notice per save, not two.
5. **Given** a guardian, **Then** they cannot see, in the app or by calling the service directly:
   - the schedule of any team their child isn't on;
   - an event's History.
   When the child leaves the team (010) or the registration ends (009), the schedule is gone from their view on its next load.
6. **Given** a push to a guardian (P5), **Then** its text is 001's "You have a new update.", as the guardians' consent wording `push.guardian_notices.v1` promises ("They only say there's an update"). Nothing about the child, team, place or time is in it (ADR 0008). An urgent one is sent time-sensitive.

---

### User Story 6 - Schedules stay consistent when teams and seasons change (Priority: P2)

Dana tries to archive 3rd–4th White while it still has practices to come, and is told to cancel or delete them first. She tries to shorten Fall 2027 to end Nov 7 and is told which events fall after it.

**Why this priority**: without these rules a schedule would show events for a team that no longer exists, or outside its season. They matter from the first change, but the first schedules work without them.

**Independent Test**: a team with events to come. Try to archive, move and delete it, and change the season's dates around its events.

**Acceptance Scenarios**:

1. **Given** a team with any event to come that isn't cancelled, **When** an admin tries to archive it or move it to another division (005), **Then** it is refused with "3rd–4th White has <N> events to come. Cancel or delete them first, then try again." ("1 event" when N is 1) and an **OK** button. When the team also has players, 010's players sentence is shown first.
2. **Given** a team with any events at all, past or to come, **When** an admin tries to delete it (005), **Then** it is refused with "3rd–4th White has events on its schedule. Archive it instead." (Deleting a team is for a team added by mistake, which has no history.)
3. **Given** a season edit (004) that would leave any of its events outside the new dates, **Then** it is refused with "<N> events fall outside Aug 3 – Nov 7, 2027. Move or delete them first." (Navy alone has 2: its Nov 9 and Nov 11 practices.)
4. **Given** an archived season, **Then** its schedules stay readable on the read-only team pages and the season schedule, and no change is accepted.
5. **Given** a team that is renamed, **Then** every schedule shows the new name on its next load, and no notice is sent.

---

### Edge Cases

- **The clock change**: an event is stored as a date and a local time in the org's time zone. A 6:00 PM practice on Thu, Nov 11, 2027 (after the Nov 7 change) is 6:00 PM, like the one on Nov 4. A start, end or Arrive by time in the hour skipped by the spring change (2:00–2:59 AM on the second Sunday of March) is refused. A time in the repeated autumn hour means the first of the two.
- **Midnight**: an event starts and ends on the same day. An event that would cross midnight is refused.
- **"To come" and "ended"** are decided by the server's clock in the org's time zone (ADR 0013), never the phone's. An event "has ended" once its end time has passed. A screen left open shows the old state until it refreshes.
- **Urgent** uses the same clock: within 24 hours of the save, by the start time before or after the change.
- **A game between two of the org's teams** is entered on each team's schedule as two events, each naming the other team as its opponent. Changing one doesn't change the other.
- **A team with no players** still has a schedule; its notices go to its coaches only. **A team with no coach**: notices go to guardians only.
- **A child on two teams' schedules** can't happen (010: one team per season registration). A child in two orgs' seasons has a Next box and a schedule on each row.
- **The actor gets no notice** for their own save (009's and 010's rule), even when they are also a guardian or coach of the team.
- **A guardian who is also the team's coach** gets one notice per save, not two. It is the guardian's notice.
- **Free text**: location up to 120 characters, opponent up to 60, notes up to 500, Other reason up to 60. They hold no data about children. The location chips come from this org's own events only.
- **Large repeats**: one repeating save makes at most 120 events (seven days a week for a season of about 17 weeks). More is refused with "That makes <N> practices. Pick fewer days or an earlier until date."
- **Two admins, or an admin and the head coach, edit one event at once**: the second save is refused as an edit conflict (US3-8).
- **The org leaves or changes league** (008a): schedules belong to the org's season and are unaffected.
- **A registrar or treasurer** (007) who can open team or season pages sees no Schedule card.
- **Notices are kept as history**: a notice about an event later deleted still reads as sent. Opening it shows the team schedule.

### Navigation and focus contract (new and changed views)

The Back bar's label is "Back" everywhere (`headerBackTitle`). Admin views live in the Admin tab's stack, coach views in the Teams tab's stack, and guardian views in the Kids tab's stack.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link or notice |
|---|---|---|---|
| Team page, admin (changed: Schedule card) | As 006 (focus on the team name heading) | As 006. From Add event: focus on the Schedule heading, after the "Added…" announcement. From an event: focus on that event's row, or the Schedule heading if the row is gone | n/a |
| Add event (new, full-screen; admin and head coach) | Focus on the title; **Game** selected (admin) or the form without the choice (head coach) | **Cancel** discards what was typed without asking and closes with `back()`. **Save** closes with `back()` to the opener, which announces the result | n/a |
| Edit event (A2 filled in) | Focus on the title | **Cancel** closes with `back()` to the event page; **Save** closes with `back()` and the event page announces "Saved." with focus on its title | n/a |
| Season page (changed: Schedule card) | As 004 | As 004; from the season schedule, focus on the Schedule card's **See schedule** | n/a |
| Season schedule (new, admin) | Focus on the title; **All divisions** selected | Restores its scroll position and filters | n/a |
| Event page (new; admin, coach and guardian variants) | Focus on the event's title | To the opener at the event's row. After **Delete**: the event page closes with `back()`, and the opener announces "Deleted." with focus on its list heading | From a notice in Activity: the event page at the top; Back returns to Activity at its prior scroll. A deleted or no longer visible event opens the team schedule instead, or nothing beyond the notice when the team isn't visible (001) |
| Cancel sheet (new) | Focus on the sheet's question | **Keep it** returns focus to **Cancel event**. After cancelling: the sheet closes, the event page shows "Cancelled · <reason>" and announces "Cancelled. Families have been told.", with focus on the title | n/a |
| Delete confirmation | Focus on the question | Cancel returns focus to **Delete** | n/a |
| Coach team page (changed: Schedule card) | As 006 | As 006, and as the admin team page for Add practice and events | n/a |
| Team schedule (new; coach in Teams, guardian in Kids) | Focus on the title; the list starts at this week | Restores its scroll position | From an "added" notice: the team schedule at this week; Back returns to Activity |
| Child page (changed: Next box) | As 009 | As 009. From the team schedule: focus on **See schedule** | As 010 |

Leaving controls:
- Tapping **Admin** from Add event, Edit event, the cancel sheet, an event page or the season schedule returns to the Admin root (002). What was typed is discarded without asking (nothing is saved until **Save**).
- Tapping **Teams** from any coach view returns to the Teams root (006). Tapping **Kids** from any guardian view returns to the Kids root.
- Losing access while on a view (role removed, coach assignment ended, child taken off the team): the next load shows that view's existing lost-access sentence (006's "You're no longer a coach of 3rd–4th Navy.", 010's for registrations), or for a guardian "Leo is no longer on 3rd–4th Gold.", and returns to the stack's root.

## Requirements *(mandatory)*

### Functional Requirements

**Events**
- **FR-001**: An event MUST belong to one team in one season. It has:
  - a kind, game or practice, which can't change after it is added;
  - a date, a start and an end time (same day, end after start), and an optional Arrive by time (at or before the start);
  - a location (required, typed in);
  - for a game only: an opponent (required, typed in) and Home or Away;
  - optional notes.
- **FR-002**: An event's date MUST fall inside its season's dates. Times are local times in the org's time zone (ADR 0013, extended to times). They keep their wall-clock value across clock changes, and times that don't exist on that day are refused.
- **FR-003**: A repeating add MUST create one separate practice for each picked weekday from the first date to the until date, both included, all with the same times, location and notes. It is all or nothing, with at most 120 practices per save. Repeats are for practices only, and a later change to one practice doesn't change the others.
- **FR-004**: The location field MUST offer up to five locations this org has used before, most used first, computed by the service.

**Changing, cancelling and deleting**
- **FR-005**: An event still to come MAY be changed, cancelled (with a reason: weather, lightning, heat, field closed, or other with up to 60 characters typed) or deleted. An event that has ended, a cancelled event (except to delete it), and any event of an archived team or season MUST NOT be changed. The service MUST refuse whatever the app shows.
- **FR-006**: Each add (one event or a repeating set), change, cancellation and deletion MUST be one save. Change, cancel and delete are version-checked against the event (409 edit conflict, 009's conflict sentence). Adds are idempotent on app-supplied ids (ADR 0014).
- **FR-007**: A cancelled event MUST stay on every schedule with its reason. A deleted event MUST disappear from every schedule. Its audit entry keeps what it was.

**Who may do what**
- **FR-008**: Schedule access MUST be controlled by permissions held as data (ADR 0015). In this slice:
  - org admins read every schedule in their org's seasons and make every change in FR-001–FR-007;
  - a team's coaches read their own teams' schedules (006's own-team rule: an active assignment, and team and season not archived);
  - the team's **head coach** also adds, changes, cancels and deletes **practices** of that team;
  - registrar, treasurer and league admin get nothing new.
  Today a role's permissions don't depend on head or assistant position (006). The practice permission MUST be given to "a coach in the head position" as data, so that giving it to assistants later, or taking it away, needs no code or policy change.
- **FR-009**: Guardians MUST read, for each child of theirs with a current team spot (010), that team's schedule: every field in FR-001, plus cancelled with its reason and the "Changed: was …" mark. Not the History, and nothing about other teams.
- **FR-010**: Coaches MUST read FR-009's fields for their own teams. They do not see the History either.
- **FR-011**: Nobody else MUST see a schedule: admins of other orgs, coaches of other teams, assistant coaches' write access, registrar, treasurer, league admin, or guardians of other children. The persona × table isolation matrix MUST cover every new table with at least three orgs (two in a league, one standalone), and MUST prove:
  - a coach sees only their own team's schedule, nothing of another team in the same org, and nothing of another org;
  - a head coach can change only their own team's practices;
  - a guardian sees only their own child's team schedule;
  - registrar, treasurer and league admin see no schedules (Principle I).

**Consistency**
- **FR-012**: A team with any non-cancelled event to come MUST NOT be archived or moved to another division. A team with any events MUST NOT be deleted. A season's dates MUST NOT be changed so that any of its events fall outside them. Each refusal names the count (US6).

**Notices, audit and activity**
- **FR-013**: Each save MUST write one audit entry (who, when, the team, and each event's fields before and after; for a repeating add, the list of events added) and one org activity line ("You …" for the reader's own action, as 009).
- **FR-014**: Each save that adds, cancels or deletes an event to come, or changes its date, start, end, Arrive by, location, opponent or Home/Away, MUST send exactly one notice to each of these people, except the one who saved:
  - each guardian of each child with a current team spot on the team, under 001's guardian notices consent;
  - each coach actively assigned to the team, in Activity, and by push under FR-016.
  A change to notes only sends nothing, and neither does deleting an event that is already cancelled (US3-5). The sentences are those in US1, US3 and US4: "Boerne Youth Chargers …" for an admin's save, "Coach Luis Ortega …" for a head coach's.
- **FR-015**: A notice MUST be **urgent** when it changes, cancels or deletes an event whose start, before or after the change, is within 24 hours of the save. An urgent notice is marked in Activity and stays above other notices until opened. Its push is time-sensitive.
- **FR-016**: Push text MUST stay within the consent wording each person agreed to (Principle VII; ADR 0008):
  - guardians: "You have a new update." (`push.guardian_notices.v1`);
  - coaches: the staff wording `push.staff_notices.v1` covers only team assignments, so schedule pushes go to a coach only once they have agreed to a new version that names schedule changes. Confirmed at the spec gate: "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, and when your team's schedule changes. Alerts never include names or team names. You can turn them off in Account." It is asked again on the coach's next Teams-tab open. Until they agree, their schedule notices appear in Activity only. Their push bodies name the kind of change: "A team event was added.", "…changed.", "…cancelled.", "…removed.", each followed by "Open the app to see it."
- **FR-017**: All counts and derived values MUST come from one source in the service and never be recounted on the phone: "28 to come · 9 games", the season's "<N> events to come · <M> cancelled", the repeat preview's "20 practices", "Changed: was …", urgency, the Next box, and the location suggestions.

**Copy**
- **FR-018**: The coach role's description MUST say what a coach now sees and does. "Sees only the teams they coach, each player's name, grade and age, and the team's schedule. Head coaches also set practices. Play counts come later." (Wording confirmed by the user at the spec gate, 2026-12-06.)

### Key Entities

- **Event**: a team's game or practice. Holds:
  - the team, the season and the org;
  - kind, date, start, end, Arrive by, location, opponent, Home/Away, notes;
  - if cancelled: when, by whom and the reason;
  - who added it and when, who last changed it and when, and the last change's previous date, time or place (for "Changed: was …");
  - a version.
  Purpose: the schedule every reader sees. Sensitivity: no personal data about children. It names the adults who added or changed it (shown to admins only) and holds free text that an admin or head coach types in.
- **Event history**: kept in the audit log (who, when, before and after), shown to admins as the History card.
- **Practice permission by position**: the data that gives "manage practices" to a coach in the head position (FR-008).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin can put a season of Tuesday and Thursday practices on a team from the team page in under 60 seconds on a phone, in one save.
- **SC-002**: A head coach can cancel one of the next three practices in 5 taps from the Teams tab: the team, the practice, Cancel event, a reason, and the confirm button.
- **SC-003**: A guardian reaches the child's full schedule in 3 taps from opening the app (Kids, child, See schedule), and sees the next event in 2.
- **SC-004**: In the example data on Mon, Sep 6, 2027, the screens read as follows:
  - Navy's card: "28 to come · 9 games";
  - the repeat preview: "20 practices";
  - Leo's Next box: "Practice · Tue, Sep 7 · 6:00–7:30 PM";
  - Gold's Sep 11 game: "Changed: was 10:00 AM";
  - a cancellation saved at 4:50 PM on the day of a 6:00 PM practice: urgent.
- **SC-005**: Isolation tests across at least three orgs (two in a league, one standalone) show:
  - 0 events visible outside FR-008–FR-011;
  - 0 writes accepted from assistants, from coaches of other teams, or from a head coach on a game;
  - 0 History rows visible to coaches or guardians.
- **SC-006**: Every save in FR-013 writes exactly one audit entry. Each notice in FR-014 reaches every listed person once, and no one else. A notes-only change sends 0 notices.
- **SC-007**: A practice at 6:00 PM on each Tuesday and Thursday across the Nov 7, 2027 clock change reads 6:00 PM on every screen.
- **SC-008**: All new and changed screens meet WCAG 2.1 AA, including the largest Dynamic Type size (Principle XI).

## Assumptions

- **Only org admins and head coaches change schedules.** The head coach gets practices only, by the user's choice on the canvas (C2). This goes beyond "new access to org admins only" by that decision.
- **Times are wall-clock times in the org's zone**, America/Chicago for every org for now (ADR 0013). ADR 0013 is amended to cover times.
- **Weekly is the only repeat.** Every other week, monthly, and "change all future practices" come later.
- **Time-sensitive push** depends on the phone's platform and settings. On iPhone it needs the app's time-sensitive notifications entitlement, which means a rebuild of the dev and release clients. While simulator runs are paused, it is written and tested by unit tests only.
- **SMS for urgent notices** waits for 012 messaging (02 §2.6, tier T1).
- **Simulator and Maestro runs are paused** (since 2026-12-01). The phone flows are written and checked statically, and the wrap-up lists them unrun. Release blockers 16–26 stay open.
- **Archiving a season with events to come is allowed** (004's rule, no notice); its schedules become read-only. Coaches lose the archived season's team pages (006); guardians keep reading their child's team schedule while the team spot is current.
- **Offline**: schedules are sideline data, like the roster. This slice adds no offline reading. Release blocker 26(c) is widened to "the coach's roster and the team schedule open with no connection, and the guardian's child schedule too".

## Out of Scope / Follow-ups

- Attendance, RSVPs, play counts, weigh-ins, field booking, and conflict or clash detection.
- A family schedule across all of a guardian's children (P4), and a month calendar (P3).
- A saved venues list with addresses and map links.
- Calendar export: per-event "Add to calendar", .ics, or a calendar feed. A feed link is a secret that would share children's team times outside the app.
- Repeats other than weekly, and changing every future practice at once.
- Assistant coaches changing practices (possible later as permission data, FR-008).
- Games between org teams entered once for both teams; league-made schedules (008c–008f, paused).
- SMS and email delivery (012).
- Offline schedules (release blocker 26(c), widened).
- Phone flows run on simulators: paused.
- Follow-ups found while building 011 (not blockers for this slice):
  - `GET /v1/notices` first page is ~0.7–0.9 s for a reader with ~1,000 notices (was 2.6–3.5 s); `app.schedule_notice_target` costs ~7 ms per row on the page. Computing it once per distinct team would change that function's contract.
  - The shared pgTAP seed world and files 036/038/039 use fixed Fall 2027 dates; they start failing after Nov 14, 2027 (adds refused as past). Needs a relative-date world.
  - `apps/api/test/integration/setup.ts` `signIn` can collide (`profile_exists` 409) when integration files run in parallel (seen once in `rosters-isolation.test.ts`; passes alone).
  - `scripts/verify --stress` (random order, shifted clock) isn't wired yet.

## Changed after approval

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-12-06 | Gold's practices added to the example data; SC-004's urgent example reworded (wording only) | Stage-3 analyze M1 | – |
| 2026-12-06 | Assumption stated: archiving a season with events to come is allowed; its schedules become read-only | Stage-3 analyze L7 | before the DB lane lands |
| 2026-12-06 | Deleting an event that is already cancelled sends no notice and is never urgent; its delete confirm says "It's already cancelled, so no one will be told." (US3-5, FR-014) | Stage-3 analyze L9 | before the DB lane lands |
| 2026-12-06 | An admin who loses schedule access while on a schedule form or page sees "You no longer have access to schedules for <org>." and goes back (modelled on 010's registrations sentence; product sign-off in release blocker 27(e)) | Stage 5 (Mobile-A): the spec's Leaving controls named no admin sentence for schedules | before merge |
| 2026-12-06 | Turning coach alerts on or off in Account also records the v2 wording on the phone, so the Teams tab doesn't ask again | Stage 5: otherwise a coach who answered in Account was asked twice | before merge |
