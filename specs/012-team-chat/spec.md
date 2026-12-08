# Feature Specification: Team chat (one group chat per team)

**Feature Branch**: `012-team-chat`

**Created**: 2026-12-07

**Status**: Approved 2026-12-07

**Input**: The fourth slice of the family path (slice plan in `specs/009-registration/spec.md`): 009 registration → 010 rosters → 011 schedules → **012 messaging** → 013 payments. 012 is split: **012a team chat** (this spec) and 012b SMS (a second channel, guardian channel choices, STOP/HELP, the SMS provider ADR and what a text may say). The user's brief: get team and org updates to families who don't open the app (`docs/beginnings.md`: "comms … require parents/coaches to open an app … parents get the updates they need in case they have notifications on the app silenced").

On 2026-12-07 the user first asked for one-way messages from admins and head coaches (canvas https://claude.ai/artifact/3A6SWSHRCbNWi6yk1AX36H), then replaced that with a chat: "a chat functionality built into the app so that coaches, admins, parents are able to converse about their teams instead of just having a single functionality for sending out these updates."

Decided by the user on 2026-12-07, from canvas https://claude.ai/artifact/3aRhSYxqHjoHtJXJR5eisj:
- **First slice:** one group chat room per team. A season channel, direct messages and SMS come later.
- **Who posts:** everyone in the room. Anyone removes their own post; admins and the head coach remove any post.
- **Coaches in the room:** every coach actively assigned to the team (head and assistant), decided by a permission on the role (roles stay data, ADR 0015).
- **Alerts:** a push for each new post with constant text, and a Mute switch per room. Posts don't go to Activity; the room shows an unread count.
- **R1:** a **Chat** tab in the tab bar, with a badge for the number of unread posts.
- **A2:** org admins are not members of the rooms. They can open and moderate any room of their org, with a banner saying so, and get no pushes from a room until they post in it.
- **Posts look like a Microsoft Teams chat:** an avatar circle, the sender's full name, a tag, and a timestamp on each post. The avatar shows initials now; a profile picture replaces them in a later slice.
- **N1:** the tag is the sender's place in the room: "Head coach", "Coach", "Admin" or "Parent". It never names a child.
- **Quoted reply**, not threads.
- **Reactions:** a fixed set of six, 👍 ❤️ 😂 😮 😢 🙏, with counts and who reacted.
- **Edit own post** within 15 minutes; it then shows "Edited".
- **@mentions:** a mention pushes even when the room is muted.
- **Typing indicator.**
- **D3a:** a removed post shows "Message removed".
- **M2:** the room's info shows the staff by name and the families as a count.
- **L1:** the push text is the constant "You have a new update." (ADR 0008).
- **LG1:** a guardian whose child leaves the team loses the room.
- **AR:** a room of an archived season is read-only.

The chosen design is the canvas's **Chosen** section, frames CH1–CH15 (2026-12-07): CH1 the Chat tab (Kids, Teams, Chat, Activity, Account, Admin; badge = unread in unmuted rooms; "@" marker), CH2 the room, CH3 the long-press menu, CH4 reply, CH5 jump to a quoted post, CH6 edit, CH7 the @ picker (admins only once they have posted), CH8 who reacted, CH9 the admin banner, CH10 a removed post, CH11 room info, CH12 the push, CH13 child left, CH14 archived, CH15 iPhone SE at the largest text.

Also decided by the user on 2026-12-07, at the spec's clarify questions:
- **Report a concern ships in this slice** (Principle VI): US6, FR-030.
- **Push consent is asked again with wording that names team chat** (Principle VII): FR-017.

Rejected on the canvases: one-way messages only (the first canvas); R2 (no Chat tab, a row on each team page); R3 (Chat merged with Activity); A1 (admins as members of every room, muted); N2 (the tag names the child, "Leo's parent"); N3 (first name and last initial); D3b ("Removed by an admin"); D3c (removed posts disappear); M1 (every family listed by name); L2 ("New message in your team chat."); LG2 (read-only history after the child leaves); threads; any-emoji and like-only reactions.

Later slices, named by the user: a season channel; direct messages; SMS (012b); photos and attachments; profile pictures; "Seen by". (Reporting a post was named as later, then brought into this slice for Principle VI.)

**Sources**:
- Constitution v1.0.0: Principles I, II, IV, V, VI, VII, XI, XIII, and Additional Constraints (law follows the user; outbound requests).
- ADRs:
  - 0002 and 0010: tenancy and scopes;
  - 0007: audit;
  - 0008: push text and data in push payloads;
  - 0009: consent records;
  - 0013: org-local dates and times;
  - 0014: edit conflicts and idempotent creates;
  - 0015: roles and permissions as data;
  - 0017: permissions by team position.
- `docs/beginnings.md` ("We need to handle communications").
- `docs/research/2026-11/`:
  - 02 §2.6 (message types, urgency tiers; in-app-only fails because parents silence notifications);
  - 03 §3.4 (TCPA, which applies to 012b's texts, not to this slice) and the Safe Sport row of the compliance table.
- Earlier specs:
  - `specs/001-family-profiles`: guardians, push registration and the guardian notices consent;
  - `specs/006-staff-roles`: coaches, head and assistant positions, the Teams tab, staff notices consent;
  - `specs/009-registration` and `specs/010-rosters`: team spots, the child page;
  - `specs/011-schedules`: who counts as a team's families and coaches for a notice (FR-014), and the example world.

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII). The example world is 011's: Boerne Youth Chargers (HCYFL), admins Dana Whitfield and Marcus Reyes (Marcus is also head coach of 6th Navy, 006), Fall 2027 (tackle, Aug 3 – Nov 14, 2027). "Today" is Monday, Sep 6, 2027, in the org's time zone (America/Chicago).
- **3rd–4th Navy**: head coach Luis Ortega, assistant Kendra Price, 5 players. Their guardians are 9 adults, among them Tanya and Rob Brooks (Ella Brooks), Carlos Garza, and Jen Collins.
- **3rd–4th Gold**: head coach Ray Dawson. Leo Ortega (guardians Priya and Sam Ortega) is on it.

### User Story 1 - A team's families and coaches talk in one room (Priority: P1)

Luis opens the **Chat** tab, taps 3rd–4th Navy and writes "Thursday's practice moves to Field 4 — Field 3 is being reseeded." Tanya Brooks, whose phone is in her bag, gets a push. She opens it, lands in the room at Luis's post, and asks "Do they need cleats or are turf shoes ok?". Carlos offers a carpool from Fair Oaks.

**Why this priority**: the room is the feature. Everything else in this slice decorates it.

**Independent Test**: a team with players, guardians and two coaches. A coach posts; each other member gets one push and an unread count; a guardian opens the room, reads, and replies; the coach sees the reply without leaving and reopening the room.

**Acceptance Scenarios**:

1. **Given** an adult who is in at least one room, **Then** the tab bar shows **Chat**, with a badge counting their unread posts across rooms they haven't muted (none when 0; "99+" above 99). An adult in no room, and not an org admin, doesn't see the tab.
2. **Given** the Chat tab, **Then** it lists the adult's rooms, one per team, most recent post first. Each row shows the team's name, the season ("Fall 2027"), the newest post as "Luis Ortega: Thursday's practice moves to…" (or "Message removed"), its time ("4:12 PM", "Yesterday", "Sat", "Aug 28"), and the unread count. A muted room shows a muted mark and a grey count. A room with an unread mention of the adult shows "@".
3. **Given** a room with no posts, **Then** it says "No messages yet. Say hello to the team." above the composer.
4. **Given** the room, **Then** posts read oldest at the top, newest at the bottom, with day separators ("Today", "Yesterday", "Saturday, Sep 4"). Each post shows:
   - an avatar circle with the sender's initials;
   - the sender's full name and tag: "Head coach", "Coach", "Admin" or "Parent";
   - the time in the org's time zone ("4:12 PM");
   - the text, with links tappable.
   Posts by the same sender less than 5 minutes apart, with nothing between them, are grouped under one name line.
   The room opens at the first unread post, under a "New messages" divider, or at the bottom when nothing is unread.
5. **Given** the composer, **When** a member types up to 1,000 characters and taps **Send**, **Then** the post appears at the bottom at once as "Sending…", then with its time. A counter shows from 900 characters ("87 left"); **Send** is disabled for an empty post or over 1,000. Text is plain; leading and trailing blank lines are trimmed.
6. **Given** a post sent, **Then** each other member:
   - sees it in the room within a few seconds while the room is open, and in the Chat list and badge on its next refresh;
   - gets one push (FR-016), unless the room is muted for them or they have the room open.
7. **Given** no connection when sending, **Then** the post stays with "Not sent. Tap to retry." Retrying never posts it twice.
8. **Given** a push for a post, **When** the member taps it, **Then** the app opens the room at that post (behind the biometric lock if it's on, 001).
9. **Given** the room's header, **When** a member taps the team name, **Then** the room's info opens (M2): the team and season, then **Coaches** by name and position, **Admins** who have posted in the room by name, and "Families: 9" as a count with no names, and the **Mute** switch.
10. **Given** **Mute** on, **Then** the room's new posts don't push and don't count in the Chat tab's badge (the row still shows its grey count), except a post that mentions the member (US3). Mute is per adult per room and is kept across devices.

---

### User Story 2 - Reply, react, edit and remove (Priority: P1)

Tanya swipes Luis's post and replies "Thanks Coach!" with his post quoted. Jen reacts 👍. Carlos spots a typo in his carpool post and fixes it two minutes later. Luis removes a post that a parent sent to the wrong team.

**Why this priority**: the user named these as what a chat has to have ("reply, like, etc options that typically come with chat functionality").

**Independent Test**: in a room with posts, a member replies with a quote, reacts, edits their own post within 15 minutes and not after, removes their own post; the head coach removes another's post; an assistant coach and a guardian can't remove another's post.

**Acceptance Scenarios**:

1. **Given** a long-press on a post, **Then** a menu shows the six reactions in a row, then **Reply**, **Edit** (own post, within 15 minutes of sending), **Copy**, and **Remove** (own post; any post for the head coach and for admins). Swiping a post right also starts a reply.
2. **Given** **Reply**, **Then** the composer shows the quoted post (sender's name and its first line) with a × to drop it. The sent post shows the quote above its text. Tapping the quote scrolls to the original and highlights it briefly; when the original is older than what's loaded, it loads back to it. A quote of a post that was later removed shows "Message removed"; a quote of an edited post shows its current text.
3. **Given** a reaction tapped, **Then** a chip under the post shows the emoji and count, highlighted when it includes the adult. Tapping a chip adds or takes back the adult's reaction. Each adult gives each emoji once per post and may give several different ones. Long-pressing a chip lists who reacted, by name and tag. Reactions send no push and don't make a post unread.
4. **Given** **Edit** on the adult's own post within 15 minutes of sending (by the server's clock), **Then** the composer switches to edit mode with the text; saving replaces the text and shows "Edited" beside the time for everyone. After 15 minutes **Edit** isn't offered, and a save that arrives later is refused with "This message can't be edited any more." An edit sends no push, except to an adult newly mentioned by it (US3).
5. **Given** **Remove**, **Then** a sheet asks "Remove this message?" with **Remove** and **Cancel**. Once removed, everyone sees "Message removed" in its place, with the sender's name and time kept; its reactions go; quotes of it show "Message removed". The head coach and admins removing someone else's post see the same sheet, with "Everyone in the room will see 'Message removed'."
6. **Given** an assistant coach or a guardian, **Then** they can't remove or edit another adult's post, in the app or by calling the service directly.
7. **Given** a removal or an edit, **Then** one audit entry records who, which post, and when (Principle IV). The removed or replaced text is kept for a concern review (FR-030), shown only to the org's admins in a report (US6).

---

### User Story 3 - Mentions and typing (Priority: P2)

Dana posts in 3rd–4th Navy: "@Luis Ortega can you confirm the picture-day slot?". Luis has the room muted but still gets a push. While Luis types his answer, Dana sees "Luis Ortega is typing…".

**Why this priority**: the room works without them; they make it feel like a chat and keep muted rooms useful.

**Independent Test**: a member types "@", picks another member, and sends; the mentioned member gets a push although the room is muted, and their Chat row shows "@". Two members type at once and a third sees "2 people are typing…".

**Acceptance Scenarios**:

1. **Given** "@" typed in the composer, **Then** a list of the room's people opens, filtered as the adult types: coaches first, then admins who have posted in the room, then guardians, each with their tag. Choosing one inserts "@Luis Ortega" as a mention. An adult can't mention someone outside the room.
2. **Given** a sent post with mentions, **Then** each mention shows highlighted, and each mentioned adult other than the sender gets a push even when they muted the room. They get one push for the post, not two.
3. **Given** a member typing in the room's composer, **Then** the room's other open viewers see "Luis Ortega is typing…" (two typing: "Luis Ortega and Kendra Price are typing…"; more: "3 people are typing…") above the composer within a few seconds. It goes when they send, clear the composer, leave the room, or stop typing for about 5 seconds. Typing is never stored and never pushed.

---

### User Story 4 - Admins open and look after any room in their org (Priority: P2)

Dana opens 3rd–4th Navy from the Admin tab and taps **Team chat**. A banner says she isn't a member. She posts the picture-day reminder, then removes a post from a parent that held another family's phone number.

**Why this priority**: admins need to reach and moderate every team, but the rooms belong to the team's families and coaches.

**Independent Test**: an admin who is not a member of a team opens its room from the admin team page, reads it, posts, removes another's post; the admin gets no pushes before posting and does after; an admin of another org can't open it.

**Acceptance Scenarios**:

1. **Given** an admin team page (006 K1), **Then** a **Team chat** row shows the newest post's time and opens the room. A season's archived team pages show it read-only (US5).
2. **Given** an admin who isn't a member, **When** they open the room, **Then** a banner reads "You're not a member of this room. As an admin you can read it, post and remove messages." Reading it doesn't mark posts read for anyone else.
3. **Given** an admin's first post in a room, **Then** the room is added to the admin's Chat tab, and from then on they get its pushes and unread counts like a member, and can mute it. Admins who have posted appear under **Admins** in the room's info. Their posts are tagged "Admin".
4. **Given** an admin who is also a member of the room (a guardian of a player, or a coach of the team), **Then** they are a member, with the tag of their place in the room (Head coach, Coach or Parent), and keep the admin's right to remove any post.
5. **Given** an admin of another org, a registrar or treasurer (007), or a league admin (008b), **Then** they can't see or open the room, in the app or by calling the service directly.

---

### User Story 5 - Rooms follow the team and the season (Priority: P2)

Leo Ortega moves from 3rd–4th Gold to 3rd–4th Navy (010). Priya and Sam leave the Gold room and join the Navy room. When Fall 2027 is archived, its rooms stay readable but take no posts.

**Why this priority**: without it the rooms would hold the wrong people; it matters from the first move, but the first rooms work without it.

**Independent Test**: move a child between teams, take a child off a team, unassign a coach, archive a season and a team, and check each room's members and read-only state.

**Acceptance Scenarios**:

1. **Given** a team in a season that isn't archived, **Then** it has exactly one room, which exists from the team's creation; no one creates or deletes rooms.
2. **Given** a guardian whose child gets an active team spot (010), **Then** they are in that team's room on their next load, and can read its whole history.
3. **Given** a guardian whose last child on a team leaves it (taken off, moved, registration withdrawn or removed, or the guardian removed from the child, 001), **Then** the room is gone from their Chat tab on the next load (LG1), they get no more pushes from it, and they can't read it by calling the service directly. Their earlier posts stay, with their name and "Parent".
4. **Given** a coach whose assignment to the team ends, or whose staff role is removed (006/007), **Then** the same as 3; their posts keep the tag they had when posted.
5. **Given** an archived season (004) or an archived team (005), **Then** its rooms are read-only for everyone: the room shows "This season is archived. The chat is read-only." in place of the composer; no posts, edits, removals or reactions are accepted; the rooms stay in the Chat tab below the active ones, under "Archived".
6. **Given** a team that is renamed, **Then** the room shows the new name on its next load.
7. **Given** a team that is deleted (005: only a team added by mistake), **Then** its room and posts go with it.

---

### User Story 6 - Anyone in a room can report a post to the org (Priority: P1)

Rob Brooks sees a post in 3rd–4th Navy that he thinks is inappropriate. He long-presses it, taps **Report**, writes "Not OK to post about another kid's injury here", and sends. Dana and Marcus get a notice in Activity. Dana opens it, reads the post (and its earlier text, since it was edited), and removes it.

**Why this priority**: Principle VI says a way to report a concern MUST ship in the same release as messaging; without it, team chat can't reach real families.

**Independent Test**: a member reports another's post with a note; each org admin gets one Activity notice; an admin opens the report and sees the post, its sender, the reporter's note and any earlier or removed text; the admin removes the post and closes the report; the reporter is told.

**Acceptance Scenarios**:

1. **Given** a long-press on someone else's post, **Then** the menu also shows **Report**. It opens a sheet: "Report this message to Boerne Youth Chargers' admins?", an optional note (up to 500 characters), **Report** and **Cancel**. The sender isn't told who reported, or that a report was made.
2. **Given** a report sent, **Then** the reporter sees "Reported. The club's admins will look at it." and the post stays as it was for everyone. Reporting the same post again from the same adult says "You've already reported this message."
3. **Given** a report, **Then** each admin of the org who handles reports gets one Activity notice, except the reported message's sender (FR-030); opening the report needs the admin's second sign-in step (MFA), getting the notice doesn't: "A message in 3rd–4th Navy's team chat was reported." Its push follows the admins' notices consent and says only "You have a new update." (ADR 0008).
4. **Given** an admin opening the report, **Then** they see the team, the post as sent (sender, tag, time), its earlier text if it was edited and its text if it was removed, the reporter's name and note, and **Remove message** (when not yet removed), **Open in chat** and **Close report**. Closing records who closed it; the reporter gets a notice: "Boerne Youth Chargers' admins looked at the message you reported." No one but the org's admins can read a report, in the app or by calling the service directly.
5. **Given** a report, its remove and its close, **Then** each writes one audit entry (Principle IV).
6. **Given** a post already removed by the time the admin opens the report, **Then** the report still shows its text.
7. **Given** a removed post, **Then** it can't be reported.

---

### Edge Cases

- **A guardian with two children on the team** is in the room once, tagged "Parent".
- **A guardian who is also a coach of the team** is in the room once, tagged with the staff position ("Head coach" or "Coach").
- **A guardian with children on two teams** is in two rooms. An adult in two orgs sees both orgs' rooms in one Chat tab, each row naming the team.
- **A team with no players** has a room with its coaches only. **A team with no coach** has a room with its families only.
- **A sender who leaves**: their posts stay, with the name and tag they had when they posted. Their avatar and name come from their profile, so a later name change shows on old posts too.
- **Sender gets no push** for their own post, and their post isn't unread for them.
- **Read state** is per adult per room and kept across devices: the room counts as read up to the newest post the adult has seen in it.
- **Pushes in a burst**: each post pushes, but a member with the room open gets none. A burst of posts gives one push per post. (A digest is a later choice.)
- **Times** are shown in the org's time zone (ADR 0013), like 011's schedules; "Today" and "Yesterday" use that zone.
- **Free text**: posts hold whatever adults type. The app doesn't scan them. Posts are never sent to a push provider or any other outside service (ADR 0008).
- **Links** in posts open in the phone's browser.
- **Two edits of one post at once** (two phones): the later save is refused as an edit conflict (ADR 0014), "This message changed. Check it and try again."
- **A removed post** can't be edited, reacted to or quoted; a reply already sent keeps its quote as "Message removed".
- **A mention of someone who later leaves the room** stays as text.
- **The org leaves or changes league** (008a): rooms belong to the org's teams and are unaffected.
- **Push consent**: a member who hasn't agreed to push on that phone gets no push there; the post still counts as unread (FR-017).

### Navigation and focus contract (new and changed views)

The Back bar's label is "Back" everywhere (`headerBackTitle`). Chat views live in the new Chat tab's stack. The admin's room opened from a team page lives in the Admin tab's stack.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link or push |
|---|---|---|---|
| Chat tab root (new): the list of rooms | Focus on the "Chat" heading; the list at the top | Restores its scroll position; focus on the room row that was opened | n/a (it's a tab root) |
| Room (new) | Focus on the first unread post, or on the newest post when nothing is unread; the composer is not focused (no keyboard) | n/a (Back from the room returns to the opener) | From a push: the room at the post the push is about; Back returns to the Chat tab root. A room the adult can no longer see opens the Chat root with "You're no longer in this team's chat." |
| Room info sheet (new) | Focus on the team name heading | Close returns focus to the room's header | n/a |
| Long-press menu and reactions-who sheet (new) | Focus on the first reaction (menu) or the sheet's heading | Close returns focus to the post | n/a |
| Remove confirmation (new) | Focus on the question | **Cancel** returns focus to the post; after **Remove**, focus on the "Message removed" placeholder and the room announces "Message removed." | n/a |
| Admin team page (changed: Team chat row) | As 006 | From the room: focus on the Team chat row | n/a |
| Room opened by an admin from the team page | As Room, with the banner above the posts and focus on the banner | Back returns to the admin team page | n/a |
| Report sheet (new) | Focus on the sheet's question | **Cancel** returns focus to the post; after **Report**, focus returns to the post and the room announces "Reported." | n/a |
| Report page (new, admins only) | n/a (opened only from its notice) | n/a | From its Activity notice: focus on the heading "Reported message"; Back returns to Activity at its prior scroll. **Open in chat** pushes the room (Activity's stack) at the post; Back returns to the report. After **Close report**: the page announces "Report closed." and stays, read-only. A report the adult can no longer read (no longer an admin) shows 001's not-available sentence |

Leaving controls:
- Tapping **Chat** from a room or its sheets returns to the Chat tab root. What was typed in the composer is kept as a draft for that room on that phone, unsent.
- Tapping **Activity** from a report page, or a room opened from it, returns to the Activity root.
- Tapping **Admin** from a room opened from the admin team page returns to the Admin root (002); the draft is kept as above.
- Losing access while in a room (child taken off the team, coach unassigned, season archived): on its next load the room shows "You're no longer in this team's chat." and returns to the Chat root; for an archived season it turns read-only in place (US5-5).

## Requirements *(mandatory)*

### Functional Requirements

**Rooms and members**
- **FR-001**: Each team MUST have exactly one room, from the team's creation until the team is deleted.
- **FR-002**: A room's members MUST be exactly:
  - each adult with an active guardianship of a child holding an active team spot on the team (010);
  - each adult actively assigned to the team in a role that holds the team chat permission (head and assistant coach today), decided by role and permission data (ADR 0015, 0017), never by a role name in code.
  The set is computed at each read and each send, so membership changes take effect on the next load.
- **FR-003**: An org admin of the team's org (who has passed the MFA check, 002) MUST be able to read the room, post, and remove any post, without being a member. After their first post in a room, they receive its pushes and unread counts and appear under Admins, until they lose the admin role. This "admin who has posted" state is kept per admin per room.
- **FR-004**: The head coach of the team MUST be able to remove any post in its room. Which position may remove others' posts is decided by permission data, not a position name in code.
- **FR-005**: No one else MUST see or reach a room: other teams' families and coaches, admins of other orgs, registrars, treasurers, league admins, the operator's app roles. The persona × table isolation matrix MUST cover every new table, with at least three orgs (two in a league, one standalone) (Principle I).

**Posts**
- **FR-006**: A post MUST hold its room, sender, text (1–1,000 characters after trimming), optional quoted post in the same room, send time, edit time, and removal (who and when). A post can't move between rooms.
- **FR-007**: Sending MUST be idempotent per post (ADR 0014): a retried send never makes a second post.
- **FR-008**: A post's sender MUST be able to edit its text within 15 minutes of sending, by the server's clock, and not after; an edit marks it "Edited". Two edits racing: the second is refused as a conflict.
- **FR-009**: A post's sender MUST be able to remove it at any time; FR-003 and FR-004 name who else can. A removed post shows "Message removed" with the sender's name and time; its text is hidden from everyone in the app, its reactions are dropped, and it can't be edited, quoted or reacted to.
- **FR-010**: Each removal and each edit MUST write one audit entry (Principle IV). A send writes none (posts are their own record).
- **FR-011**: The removed or replaced text of a post MUST be kept for a concern review (FR-030) and MUST NOT be readable through the app by anyone except the org's admins, in a report.

**Reactions**
- **FR-012**: An adult who can post in a room MUST be able to add and take back reactions on its posts, from exactly 👍 ❤️ 😂 😮 😢 🙏, at most one of each per post. Anyone who can read the room MUST see each emoji's count and who gave it.

**Mentions and typing**
- **FR-013**: A post MAY mention people who can read the room and are members or admins who have posted in it. A mention MUST be stored as a reference to the adult, not only as text, and shown with their current name.
- **FR-014**: The typing indicator MUST reach the room's other open viewers within a few seconds, expire about 5 seconds after the last keystroke, and MUST NOT be stored or pushed.

**Unread, mute and push**
- **FR-015**: Each adult's read point per room MUST be kept across devices. A room's unread count is the number of posts by others, not removed, newer than the read point and sent after the adult became a member of the room (a new member's earlier history stays readable but isn't unread). The Chat tab's badge is the sum over unmuted rooms.
- **FR-016**: Each new post MUST queue one push to each member and each admin who has posted in the room, except the sender, anyone who muted the room (unless the post mentions them), and anyone with the room open at that moment. The push carries the constant body "You have a new update." and no names, team, text or time (ADR 0008); tapping it opens the room at the post.
- **FR-017**: A chat push MUST go only to a phone where the adult agreed to a wording version that names team chat (Principle VII; ADR 0009). Decided by the user: ask again with new versions of the existing purposes, on the adult's next Chat-tab open on that phone, before the phone's own permission prompt where it hasn't been given:
  - guardians, `push.guardian_notices.v2`: "We'll send a notification when something changes for one of your children, like a new guardian or an edit to their details, and when there's a new message in their team's chat. Notifications never include names or dates of birth. They only say there's an update, and you open the app to read it. You can turn them off any time in Account.";
  - coaches, `push.staff_notices.v3`: "We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.";
  - admins who have posted in a room, `push.admin_notices.v2`: today's admin wording plus "and when there's a new message in a team chat you've posted in".
  Until an adult agrees to a version that names chat, their chat posts count as unread and don't push; everything the earlier version covered keeps pushing as today. Saying no records a no for that purpose on that phone (as 001), which stops every push of that purpose there until it is turned on again from Account; the Chat tab doesn't ask again. 006's team invite wording gets a chat-naming version too; 007's org-wide invite wording (`push.staff_notices.invite_org.v1`) stays, since registrars and treasurers are never in a room.
- **FR-018**: Mute MUST be per adult per room, kept across devices, and toggled from the room's info.
- **FR-019**: Posts, edits, removals and reactions MUST NOT create Activity notices. Reports do (FR-030).

**Read-only and lifecycle**
- **FR-020**: A room of an archived season or an archived team MUST accept no post, edit, removal or reaction, from anyone, and MUST stay readable by its members and the org's admins.
- **FR-021**: An adult who stops being a member (FR-002) MUST lose the room at once: no reads, no pushes, no posts. Pushes already queued for them MUST NOT be sent (checked at send time, as ADR 0008).
- **FR-022**: Deleting a team (005) MUST delete its room and posts.

**Display**
- **FR-023**: Each post MUST show an avatar (initials now), the sender's full name, a tag, and a time in the org's time zone. The tag is the sender's place in the room when they posted: the staff label from role data ("Head coach" for the head position, the role's own label, "Coach", otherwise), "Admin" for an admin who isn't a member, or "Parent". A child's name MUST NOT appear in a tag or anywhere in the room's chrome.
- **FR-024**: The room's info MUST list coaches and admins who have posted, by name, and the families as a count only (M2).

**Safety and privacy**
- **FR-025**: There MUST be no one-to-one room, and no room with a minor (Principle VI; minors have no accounts).
- **FR-026**: A guardian's full name and the fact that they are a parent on the team become visible to the other members of the room when they post, or in mention lists and reaction lists. This is a deliberate exception to 010 FR-014 ("guardians of other children" never see a child's team), decided by the user (N1, M2): no child's name is shown, and the families list in the room's info is a count.
- **FR-027**: Posts, mentions and reactions MUST NOT be sent to any outside service (Principle IX; ADR 0008).
- **FR-028**: Personal data from posts MUST NOT appear in logs or error reports (Principle II).
- **FR-029**: Each new table's personal-data fields MUST state their purpose and sensitivity in the data model (Principle II).
- **FR-030**: Anyone who can read a room (members, and admins) MUST be able to report another adult's post that isn't removed, once per post, with an optional note up to 500 characters (US6). The report goes to the org's admins as one Activity notice each; only they can read reports. A report shows the post's current, earlier and removed text (FR-011). Sending, removing from a report and closing each write one audit entry. The sender is never told of a report.

**Accessibility**
- **FR-031**: Every new view MUST meet Principle XI: screen-reader labels for posts ("Luis Ortega, Head coach, 4:12 PM: Thursday's practice moves…"), reactions ("Thumbs up, 3, including you"), the typing line (announced politely, not on every change) and the unread badge; the room and composer work at the largest text size on the smallest supported phone; actions in the long-press menu are also reachable without a long press (screen-reader actions).

### Key Entities

- **Room**: one per team. Holds the team. Members are derived (FR-002), not stored.
- **Post**: a message in a room (FR-006), with its optional quote, edit and removal state, and its mentions.
- **Reaction**: one adult's one emoji on one post.
- **Room state per adult**: read point, mute, and (for admins) whether they've posted.
- **Post history**: the removed or replaced text of a post, kept for a concern review, shown only to the org's admins in a report.
- **Report**: one adult's report of one post, with a note, its state (open or closed) and who closed it.

## Success Criteria *(mandatory)*

- **SC-001**: Each post reaches every member and each admin who has posted, except the sender, exactly once as an unread post; pushes follow FR-016 exactly (0 to the sender, 0 to a muted member unless mentioned, 0 to anyone who has left).
- **SC-002**: A post sent while another member has the room open appears for them without leaving the room.
- **SC-003**: An adult outside a room (each persona of FR-005) can read 0 of its posts, reactions, members or typing, through the app or the service.
- **SC-004**: A guardian with the app closed and the room unmuted is alerted by push for a post in their child's team room (the brief's goal), with no name, team or text on the lock screen.
- **SC-005**: Every removal and edit writes exactly one audit entry; removed text is readable by no app user.
- **SC-006**: The room, composer, long-press menu and info sheet pass the accessibility checks at the largest text size on the iPhone SE and iPhone 15 (Principle XI).

No timing or load targets in this slice (demo basics first).

## Assumptions

- **Chat tab placement**: the tab bar becomes Kids, Teams, Chat, Activity, Account, Admin, shown per role as today (Teams for staff, Admin for admins). Placement follows the chosen canvas frame.
- **Admins see team rooms from the Admin tab**: an admin's Chat tab lists only rooms they are a member of or have posted in; every other room of their org is reached from the admin team page (A2).
- **The head coach's remove right** and **coaches' membership** come from new permissions on the existing roles, granted to the head coach position and both coach positions (ADR 0017).
- **Retention**: posts and reports are kept while the team exists, as other team records are; a retention rule is a follow-up.
- **Typing and new posts while a room is open** arrive within a few seconds; how (a live connection or frequent refresh) is a plan decision.
- **No rate limit** on posting in this slice beyond the 1,000-character cap; abuse controls come with reporting.
- **No translations, no rich text, no attachments, no link previews.**

## Out of Scope / Follow-ups

- 012b SMS: a second channel for guardians with no push or who choose texts; channel choices; STOP/HELP; the SMS provider ADR; what a text may say; SMS for 011's urgent notices. 10DLC registration has 1–4 weeks of lead time (03 §3.4) and is the user's action.
- A season channel (admins post to every family of a season).
- Direct messages between adults.
- Photos and attachments; profile pictures (the avatar slot is ready for them).
- "Seen by" read receipts.
- A retention rule for posts and reports; abuse controls beyond reporting (rate limits, blocking an adult).
- Reporting slice (user, 2026-12-07): revisit what an admin sees when another admin closed the report first (today: "Someone else closed this report. Here is its current state.").
- Timings (T087: chat list, room page, send-to-push) deferred under the demo-basics rule; release blocker 28 (a2).
- Audit (user, 2026-12-07): reports, and the post text they hold, may need to be kept for audit even when their team is deleted; today deleting a team deletes its room, posts and reports (FR-022), and only the audit entries (without text) remain.
- A digest for busy rooms; quiet hours.

## Changed after approval

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-12-07 | FR-015: a new member's unread count covers only posts sent after they became a member of the room (the later of their guardianship start and the child's placement on the team, or of the staff assignment and membership start, earliest such path still current; an admin who posted, from their first post). History stays readable | Plan gate Q6 (user, 2026-12-07) | before the DB lane lands |
| 2026-12-07 | FR-017: "Not now" on the Chat-tab ask records a no for that purpose on that phone and stops that purpose's pushes there until Account turns them on | Plan gate Q3 (user, 2026-12-07): the earlier text also said the old version keeps pushing | before the DB lane lands |
| 2026-12-07 | FR-017: only 006's team invite wording gets a chat-naming version (`push.staff_notices.invite.v3`); 007's `push.staff_notices.invite_org.v1` stays | Plan gate Q4 (user, 2026-12-07) | before the DB lane lands |
| 2026-12-07 | US6-3: the second-step check (MFA) gates opening a report, not receiving its notice; the notice goes to each admin who handles reports except the reported message's sender | Stage-3 analyze (2026-12-07): the earlier wording made the notice depend on MFA, which notices never do, and could have told a sender who is an admin | before the DB lane lands |
| 2026-12-07 | FR-023 (reading, no behaviour change): the assistant's tag is the role's label ("Coach"), since the role's assistant label is "Assistant"; the head's tag is the head label ("Head coach") | Plan research R9 | before the DB lane lands |
| 2026-12-07 | US6-3: an admin who reports a post doesn't get that report's notice themselves (they made it) | Stage-7 converge: data model and tests did this; the spec named only the sender | before the PR |
| 2026-12-07 | US6-4: the report page's **Remove message** asks "Remove this message?" first (as US2-5) and shows while the post isn't removed, whether or not the report is closed | Stage-7 review: the build removed with one tap and hid the button once closed | before the PR |
| 2026-12-07 | US3-3: when the composer is cleared or the typer leaves, their typing line goes at once (a stop message), not after the 5-second expiry | Stage-7 converge: the build only expired it | before the PR |
| 2026-12-07 | Composer: past 1,000 characters the counter says "Too many characters" (the spec gave only "<n> left") | User, stage 7 (T096) | before the PR |
