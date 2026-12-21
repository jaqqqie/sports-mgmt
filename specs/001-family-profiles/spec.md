# Feature Specification: Sign-in and family profiles

**Feature Branch**: `001-family-profiles`

**Created**: 2026-11-28

**Status**: Draft

**Input**: Slice 1 of the foundation (orgs, seasons, people, guardians, roles, phone login). This slice: sign-in on the phone with email code or magic link plus biometric unlock; adult and child person records, with the child record above any one org; the managing guardian invites other guardians (invite sent from the guardian's own phone via the share sheet); all guardians have equal access; the managing guardian removes guardians and hands off the managing role; every change audited and the other guardians notified. Later slices: 002 leagues/orgs/seasons with admin MFA, 003 staff roles and cross-org grants, 004 guardian review and custody restrictions.

**Sources**: constitution v1.0.0 (Principles I, II, IV, V, VI, XI, XIII; Additional Constraints); `docs/research/2026-11/06-founder-decisions.md` §1, §4; `05-synthesis.md` §7 items 9–10; `04-architecture.md` §2.2; `02-domain-rules.md` §2.5; `03-compliance.md` §3.1–3.2; founder pain in `docs/beginnings.md` ("only one parent can update the information").

## User Scenarios & Testing *(mandatory)*

The stories make up one journey: a parent signs in, adds their child, and brings in the child's other parent so they share the record equally. Story 1 alone already lets one parent keep a child's record on the phone. Stories 2–3 deliver the founders' main ask.

### User Story 1 - Sign in on the phone and add my child (Priority: P1)

A parent installs the app, signs in with their email (a 6-digit code or a magic link, no password), enters their name and phone number, optionally turns on Face ID / fingerprint unlock, and adds their child. Because they created the child's profile, they become the child's **managing guardian**.

**Why this priority**: every other story needs a signed-in adult and a child record.

**Independent Test**: on a phone-sized screen, a new user signs in, completes their profile, adds a child, closes the app, reopens it and unlocks with biometrics, and sees the child.

**Acceptance Scenarios**:

1. **Given** a new user on the sign-in screen, **When** they enter their email and then the 6-digit code they received, **Then** they are signed in and asked for their name and phone number.
2. **Given** a user who requested a code, **When** they tap the magic link in the email on the same phone instead, **Then** they are signed in the same way.
3. **Given** a signed-in user on first sign-in, **When** the app offers biometric unlock and they accept, **Then** the next time the app is reopened after the lock interval it asks for biometrics before showing any data.
4. **Given** biometric unlock fails or is cancelled 3 times, **When** the user chooses "sign in with email instead", **Then** they can sign in again by email code, and their data is not shown until they do.
5. **Given** a signed-in adult with no children, **When** they add a child with first name, last name and date of birth (preferred name optional), **Then** the child appears on their home list and they are shown as the child's managing guardian.
6. **Given** a user who enters a date of birth that makes the child 19 or older, or a future date, **When** they save, **Then** the save is refused with a message saying why.
7. **Given** any user who signs in, **When** they complete their profile, **Then** they confirm they are 18 or older; a user who says they are not cannot continue, no profile is created, and the sign-in account just made for their email is deleted at once.

---

### User Story 2 - Invite the child's other guardian (Priority: P1)

The managing guardian opens the child's profile, taps "Invite a guardian", enters the person's name and relationship (and the phone number or email the invite is for), and sends the invite link from their own phone through the share sheet (Messages, WhatsApp, email). The invitee opens the link, signs in with their own email, sees who invited them and for which child, and accepts. From then on they have the same access to the child as the managing guardian.

**Why this priority**: this is the founders' sharpest pain with their current platform.

**Independent Test**: guardian A invites guardian B for child C. B accepts on a second device, with the email address A invited, and has access at once. (Changed by 025 (2026-12-20): no confirm step.) B sees and edits C's record; A sees B's edit; both see each other in C's guardian list.

**Acceptance Scenarios**:

1. **Given** a managing guardian on their child's profile, **When** they create an invite, **Then** the phone's share sheet opens with a message containing the invite link, and the child's guardian list shows the invitee as "Invited, pending".
2. **Given** an invite link, **When** the recipient opens it on a phone without being signed in, **Then** they sign in (or sign up) and land on the accept screen for that invite.
3. **Given** the accept screen, **When** the invitee accepts, **Then** the invitee becomes a guardian at once, with the same access as every other guardian (view and edit the record, see the guardian list and the child's activity), and the managing guardian is notified. This works only when the invitee is signed in with the email address the invite is for; anyone else is told the invite is for another address and gets no access. *(Changed by 025 (2026-12-20): this replaces "Waiting for confirmation" and the managing guardian's confirm.)*
4. *(Removed by 025, 2026-12-20: no acceptance waits, so there is nothing to reject. Undo a mistaken invite by removing the guardian, user story 3.)*
5. **Given** the accept screen, **When** the invitee declines, **Then** the invite is closed, the managing guardian is notified, and the invitee gets no access.
6. **Given** an invite that was accepted, declined, revoked or is more than 7 days old, **When** anyone opens its link, **Then** they see that the invite is no longer valid and get no access. *(Changed by 025 (2026-12-20): the sentence about an acceptance expiring after 7 days is removed: no acceptance waits.)*
7. **Given** a pending invite, **When** the managing guardian revokes it, **Then** its link stops working immediately and the other guardians are notified.
8. **Given** a pending invite whose message was lost or never sent, **When** the managing guardian taps "Share again", **Then** a new link is made, the old link stops working, the 7 days start again, and the share sheet opens.
9. **Given** two guardians of the same child, **When** either edits the child's basic details, **Then** the other sees the change the next time the profile loads, and the change appears in the child's activity with who made it and when.
10. **Given** a guardian who is not the managing guardian, **When** they view the child's profile, **Then** they see the same details and guardian list as the managing guardian, but no controls to invite, remove or hand off.

---

### User Story 3 - Remove a guardian or hand off the managing role (Priority: P2)

The managing guardian can remove another guardian, and can hand the managing role to another guardian. A guardian who isn't managing can leave on their own. Everyone affected is told.

**Why this priority**: needed for the guardian model to be safe, but less frequent than adding.

**Independent Test**: A (managing) and B are guardians of C. A removes B: B loses access at once and sees a notice; any other guardian sees the change. Separately, A hands the managing role to B: B gets the controls, A keeps guardian access without them.

**Acceptance Scenarios**:

1. **Given** a managing guardian and another guardian, **When** the managing guardian removes them and confirms, **Then** the removed guardian can no longer see the child's record, is told they were removed (who removed them is shown), and every remaining guardian is notified.
2. **Given** a removed guardian, **When** they open the app, **Then** the child no longer appears in their list, and the notice explains they were removed and that review by an organization comes in a later release (slice 004).
3. **Given** a managing guardian, **When** they hand off the managing role to another active guardian and confirm, **Then** that guardian becomes managing at once, the previous one remains a guardian with equal access but without management controls, and all guardians are notified.
4. **Given** a guardian who isn't managing, **When** they choose "Leave", **Then** they lose access and the other guardians are notified.
5. **Given** a managing guardian with other guardians on the child, **When** they try to leave, **Then** they are asked to hand off the managing role first.
6. **Given** a managing guardian who is the child's only guardian, **When** they try to remove themselves, **Then** it is refused (deleting a child's profile is a later feature).
7. **Given** a guardian who isn't managing, **When** they try to remove another guardian or hand off the role by any means (including calling the service directly), **Then** it is refused.

### Navigation and focus contract (all views)

Tabs: **Kids**, **Activity**, **Account**. Lock and sign-in screens cover the tabs.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Sign in (email) | Focus on email field, keyboard up | n/a (root of signed-out flow) | Same as tap |
| Enter code | Focus on first code digit; one-time-code autofill offered | Returns to email screen with the email kept | Magic link signs in directly and opens the destination (or Kids) |
| Biometric lock | Biometric prompt starts at once; focus on "Unlock" | n/a | Lock shows first, then the link's destination |
| Profile setup | Focus on first name | n/a (must finish or sign out) | n/a |
| Kids (home) | Top of list; focus on screen title | Restores the scroll position it had | Top of list |
| Add a child | Focus on first name | Discard confirmation if fields were typed; returns to Kids at its prior scroll | n/a (not linkable) |
| Child profile | Top; focus on child's name heading | Restores its prior scroll position | Top; Back goes to Kids |
| Invite a guardian | Focus on name field | Returns to child profile at the guardian section | n/a (not linkable) |
| Accept invite | Top; focus on the invitation sentence | n/a | After sign-in if needed; Back/close goes to Kids |
| Edit child | Focus on first field | Discard confirmation if anything was typed; returns to child profile at its prior scroll | n/a (not linkable) |
| Child activity (See all) | Newest first, top; focus on title | Returns to child profile at the activity section | n/a |
| Notice detail | Focus on the notice sentence | Returns to Activity at its prior scroll | From a push notice: lock first if set, then this screen; Back goes to Activity |
| Biometric offer / notifications pre-prompt | Focus on the explanation heading | No Back; "Not now" / "Skip" continue the flow | n/a |
| Activity | Newest first, top; focus on title | Restores prior scroll | Top |
| Account | Top | n/a | n/a |
| Edit my profile | Focus on first field | Discard confirmation if anything was typed; returns to Account | n/a |

Leaving controls, from every page reachable inside a tab:
- Tapping the **current** tab from any page in its stack (child profile, add child, invite) returns to that tab's root at the top. Tapping it again on the root scrolls to the top.
- Tapping **another** tab switches to it; the left tab's stack and scroll are kept for when the user comes back.
- An accept-invite screen opened from a link, when closed or accepted, goes to Kids (with the child shown if accepted). Declining also goes to Kids.
- A notice in Activity about a child the user can still see opens that child's profile in the Kids tab; Back returns to Activity at its prior scroll. A notice about a child they can no longer see opens nothing beyond the notice.

### Visual design (provisional)

- Starting look: direction **A, "Calm utility"** from the mockup board (https://claude.ai/artifact/CPwoZ19ML1givQzNR4Njhg): neutral grey background, white cards, one accent colour, a plain sans-serif typeface, rounded corners, circle avatars. Layouts and flows follow board A.
- Light and dark themes both ship. The app follows the phone's appearance setting.
- **The look is provisional and must be cheap to change.** Screens MUST NOT hard-code colours, type sizes, spacing, corner radii or fonts. They use named design tokens by role (e.g. background, surface, text, muted text, accent, danger, border; spacing and type scales), defined in one place per theme. A theme change, or a later per-organization accent colour, changes token values only, with no screen edits.
- Refining the look is a later feature. This slice doesn't block on visual polish beyond the accessibility bar (FR-030).

### Edge Cases

- **Same child created twice:** both parents created the child separately before inviting. The app doesn't merge records in this slice. After a new guardian accepts (025: was "is confirmed"), if they already had a child with the same first name, last name and date of birth, they get a notice that they may have a duplicate (never before they accept, so nothing about the child leaks early). Merging is a follow-up.
- **Invitee is already a guardian of that child:** the accept screen says so, and the invite is closed without changes.
- **The inviter is removed or hands off before the invite is accepted:** pending invites stay valid; acceptance still adds a guardian; the current managing guardian is notified.
- **Many invites:** at most 8 guardians plus pending invites per child; beyond that the invite button explains the limit.
- **Lost phone (guardian, not admin):** signing in again by email on a new phone works. Old sessions can be signed out from Account → "Sign out everywhere".
- **Email account change:** out of scope; a guardian's sign-in email can't be changed in this slice.
- **No connection:** screens that need the service show an offline message and a retry; nothing is saved on the phone for later sending in this slice. Data stays hidden behind the biometric lock when one is set.
- **Two guardians editing at once:** the later save wins for each field; both edits appear in activity, so nothing is lost silently from the record of changes.
- **Link opened on a computer:** no account actions happen in a browser. The "open this on your phone" page arrives with the real links domain (deferred, plan D1); until then the 6-digit code still works on the phone.

## Clarifications

### Session 2026-11-28

- Q: First slice of the foundation? → A: Family profiles (this spec); orgs/MFA in 002, staff roles in 003, review and custody in 004.
- Q: How does an invite reach the invitee? → A: The inviter's own phone, via the share sheet; the platform sends no texts.
- Q: What confirms the right person accepted an invite? → A: The managing guardian confirms each acceptance (FR-018).
- Q: Which channels carry guardian notices? → A: In-app Activity plus push; email later with messaging (FR-024).
- Q: Which visual direction? → A: A "Calm utility", light and dark, kept provisional behind theme tokens so it can be refined later (FR-032).

### Session 2026-11-29 (plan gate, spec issues SI-1–SI-9 from plan.md, accepted by the user)

- SI-1 push consent screen and record → FR-034. SI-2 creator's relationship → FR-033. SI-3 "Share again" → US2-8. SI-4 revoke notifies → FR-024. SI-5 duplicate notice after confirmation → Edge Cases. SI-6 missing navigation rows → contract table. SI-7 child activity on the child profile → FR-027. SI-8 per-address code limits → FR-002. SI-9 under-18 deletes the sign-in account → FR-006, US1-7.

## Requirements *(mandatory)*

### Functional Requirements

**Sign-in and session**
- **FR-001**: Users MUST sign in with their email by either a 6-digit one-time code or a magic link. There are no passwords.
- **FR-002**: Codes and magic links MUST expire after 10 minutes and work once. Repeated wrong codes MUST be rate-limited (per network address in this slice; per-account lockout is a follow-up, and the residual risk is recorded in the plan).
- **FR-003**: After first sign-in the app MUST offer biometric unlock (Face ID, Touch ID, fingerprint). When it is on, the app MUST ask for biometrics before showing any personal data whenever it is opened after more than 5 minutes in the background or after a restart.
- **FR-004**: If biometrics are unavailable or fail 3 times, the user MUST be able to fall back to an email code. Biometric unlock MUST NOT replace sign-in: it only unlocks a session that already exists on that phone.
- **FR-005**: A session MUST end after 30 days without use. Users MUST be able to sign out on this phone and sign out everywhere.
- **FR-006**: On first sign-in, users MUST give their first name, last name and phone number, and confirm they are 18 or older. Users who don't confirm can't create a profile, and the sign-in account created for their email MUST be deleted at once (no accounts for minors, Principle VI; data minimization, Principle II).

**People**
- **FR-007**: The system MUST keep one record per adult (name, phone, sign-in email) and one record per child (first name, last name, optional preferred name, date of birth).
- **FR-008**: A child record MUST NOT belong to any organization. Later org records (registrations, roster spots) will point to it (06 §4).
- **FR-009**: The child's date of birth MUST be stored apart from the child's basic record, as sensitive data (Principle II). Only the child's guardians can read it in this slice.
- **FR-010**: The date of birth MUST be a past date making the child under 19.
- **FR-033**: When adding a child, the creator MAY pick their own relationship to the child (same list as FR-015). If left blank, the guardian list shows "Guardian".
- **FR-011**: Any guardian of a child MUST be able to edit the child's first name, last name, preferred name and date of birth.
- **FR-012**: A user MUST be able to edit their own name and phone number.

**Guardians**
- **FR-013**: The adult who creates a child record MUST become its managing guardian. Each child MUST have exactly one managing guardian at all times.
- **FR-014**: Only the managing guardian MUST be able to invite guardians, revoke pending invites, remove guardians and hand off the managing role. Other guardians can't remove each other.
- **FR-015**: An invite MUST record the invitee's name, relationship (mother, father, parent, step-parent, grandparent, legal guardian, other) and the email address it is meant for. *(Changed by 025 (2026-12-20): the phone number option is removed; the address is also the one the invitee must sign in with to accept.)* The invite link MUST be sent from the inviter's phone via the share sheet. The platform MUST NOT send texts in this slice.
- **FR-016**: Invite links MUST be unguessable, single-use and expire after 7 days. Revoked, used or expired links MUST give no access and reveal nothing about the child beyond "this invite is no longer valid".
- **FR-017**: Before accepting, the invitee MUST see the inviter's name, the child's first name and the relationship, and nothing more about the child.
- **FR-018**: Accepting an invite MUST grant the invitee guardian access at once, with the same access as every other guardian, and MUST notify the other guardians. Only a person signed in with the email address the invite is for MAY open, accept or decline it; the database checks this and any other person gets no access. *(Changed by 025 (2026-12-20): replaces: accepting did not grant access; the managing guardian confirmed or rejected, and an unconfirmed acceptance expired after 7 days. Undo is removal, FR-019.)*
- **FR-019**: Every active guardian of a child MUST have the same access to that child's record: view and edit it, see the guardian list, see the child's activity. No guardian's access goes through another guardian's account (Principle V).
- **FR-020**: Guardians of the same child MUST see each other's name, relationship and role (managing or not), but not each other's phone number or email in this slice. *(Changed by 025 (2026-12-20): the one exception is removed: no one sees another adult's sign-in email.)*
- **FR-021**: Removing a guardian, or a guardian leaving, MUST end their access to the child at once, including on phones where they are already signed in.
- **FR-022**: The managing guardian MUST be able to hand off the managing role to another active guardian, effective at once. They can't leave while other guardians remain until they hand it off.
- **FR-023**: A child MUST have at most 8 guardians and pending invites combined.

**Notifications and audit**
- **FR-024**: Each of these events MUST notify every other current guardian of the child, and the person it concerns: invite sent, invite revoked, invite accepted or declined, guardian removed, guardian left, managing role handed off, acceptance waiting for confirmation, acceptance confirmed or rejected, child's details edited. Each notice MUST appear in the recipient's Activity list and MUST also be sent as a push notification to each phone where they are signed in and allow notifications. Push text MUST NOT contain names, dates of birth or other personal details; it says that there is an update and opens the notice (Additional Constraints: outbound requests). Users MUST be able to turn push off on the phone; the Activity list still shows every notice.
- **FR-034**: Before asking the phone's permission for notifications, the app MUST show a short explanation screen (what will be sent, that it carries no names). The user's yes or no, the wording version, phone and time MUST be stored as a consent record (Principle VII); push is sent only while the latest record for that phone is a yes. Turning "Notifications on this phone" off in Account records a no and takes effect before the next send.
- **FR-025**: A removed guardian MUST be told they were removed, by whom and when. The notice stays readable after they lose access to the child.
- **FR-026**: Each event in FR-024, plus profile creation, MUST write an append-only audit entry: who, when, what, and the before and after values (Principle IV). No application role can change or delete audit entries.
- **FR-027**: Guardians MUST see the child's activity as a section on the child's profile (latest 5, then "See all"): the audit entries for that child, in plain language, newest first. The Activity tab holds the user's own notices. Values of the date of birth MUST NOT be shown in activity text, only that it changed.

**Isolation, privacy, platform**
- **FR-028**: A signed-in adult MUST NOT be able to read or change any child, guardian list, invite or activity for a child they aren't a guardian of, through the app or by calling the service directly.
- **FR-029**: Personal data (names, emails, phone numbers, dates of birth, invite links) MUST NOT appear in logs, error reports or analytics events.
- **FR-030**: Every screen in this slice MUST work on a phone-sized screen and meet WCAG 2.1 AA, including Dynamic Type, VoiceOver and TalkBack labels, contrast in light and dark themes, and tap targets of at least 44 points (Principles XI, XIII).
- **FR-031**: Focus and scroll MUST follow the navigation and focus contract above.
- **FR-032**: Screens MUST take every colour, font, type size, spacing and radius from the shared theme tokens (Visual design above), with a light and a dark set. A check MUST fail when a screen uses a literal colour or size.

### Key Entities

Purpose and sensitivity per field are listed so the data model can carry them (Principle II).

- **Adult (person with a login)**: first and last name (shown to co-guardians; purpose: identify who did what), phone number (purpose: contact by orgs in later slices; not shown to co-guardians yet), sign-in email (purpose: sign-in and notices), 18+ confirmation with date. Not sensitive-tier.
- **Child (person, no login)**: first name, last name, preferred name (purpose: identify the child to guardians, and to orgs later). Belongs to no org.
- **Child sensitive details**: date of birth (purpose: age-group placement at registration in slice 2+; shown to guardians). Sensitive tier: separate from the child record.
- **Guardianship**: links an adult to a child; relationship, managing yes/no, status (active, removed, left), dates and who changed it.
- **Guardian invite**: child, inviter, invitee name, relationship, intended phone or email (purpose: shown to the managing guardian when confirming, to check the right person accepted), status (pending, awaiting confirmation, confirmed, rejected, declined, revoked, expired), expiry, who accepted, who confirmed or rejected.
- **Notice**: a message to one adult about a guardian or child event; readable by that adult only.
- **Push registration**: a phone's push address for a signed-in adult (purpose: deliver notices). Removed when they sign out on that phone.
- **Consent record**: append-only yes/no per adult, phone, channel (push) and purpose (guardian notices), with wording version and time (purpose: prove consent, Principle VII).
- **Guardianship** also carries the creator's optional relationship (FR-033).
- **Audit entry**: append-only record of who, when, what, before and after.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new user can sign in, complete their profile and add a child in under 3 minutes on a phone.
- **SC-002**: A managing guardian can create and send an invite in under 1 minute; the invitee can accept it (including signing up) in under 2 minutes; and has access at once. *(Changed by 025 (2026-12-20): removed: "the managing guardian can confirm from the push notice in under 30 seconds".)*
- **SC-003**: After a removal, the removed guardian sees none of the child's data on any of their phones the next time any screen loads.
- **SC-004**: Isolation tests across at least two households (including a split household where one adult is a guardian of one child but not the sibling) show zero reads or writes outside a guardian's own children.
- **SC-005**: Every event listed in FR-024 produces exactly one audit entry and a notice to every intended recipient, in 100% of the acceptance runs.
- **SC-006**: Every screen in this slice passes automated accessibility checks and a recorded VoiceOver and TalkBack pass.

## Assumptions

- Sign-in is by email only. SMS sign-in codes would need an SMS provider, registration and consent work that are out of this slice.
- Account holders must be 18 or older. A teen parent case is not handled in this slice.
- No orgs, seasons, teams, staff roles or admin screens exist in this slice, so there's no admin MFA yet (it lands with the admin roles in slice 002, per the Admin authentication constraint).
- No admin can review a removal in this slice (slice 004). Until then, a removed guardian can be re-invited by the managing guardian.
- Push notices carry no names (FR-024); the notifications ADR may allow the child's first name later if the push providers' terms are checked.
- Sessions, timings and limits (10-minute codes, 5-minute lock, 30-day session, 7-day invites, 8 guardians) are proposed defaults the plan may adjust with a reason.
- These screens need a connection. Offline work is required only for sideline features.
- The plan stage of this feature chooses the stack and writes the ADRs (see the feature request); this spec doesn't depend on that choice.

## Out of Scope / Follow-ups

- Leagues, orgs, seasons, divisions, teams; staff roles; admin MFA; cross-org grants (slices 002–003).
- Admin review of a removal, admin restore, custody restrictions (slice 004).
- Deleting a child profile or an adult account. **Must ship before the first app-store release**: the stores require in-app account deletion.
- **Texas SB 2420 app-store age signals**: must ship before the first app-store release to Texas users (03 §3.2). Not in this slice because nothing is distributed through the stores yet.
- Merging duplicate child records.
- Changing a sign-in email; SMS sign-in; passkeys.
- Email notices (they come with the messaging feature).
- Sharing a guardian's phone or email with co-guardians.
- A real links domain, universal links and the "open this on your phone" page for links opened on a computer (plan D1: custom scheme with placeholders in this slice; switching is config).
- **Sign-in links must stop using the custom scheme before the first release to real users** (security review 2026-11-30). Another app can register `sportsmgmt://` and catch a magic link, which is a full session. Fix: https universal links for `/auth/confirm` (needs the Apple Developer Program) with the email template generated from config, or a PKCE sign-in flow. The API already refuses `LINKS_FORM=scheme` in production.
- e2e coverage for "a sign-in never survives deleting and reinstalling the app" (fixed 2026-11-30 after the T071 run: the first-launch marker moved from the Keychain, which outlives an uninstall, to a file in the app sandbox). Jest covers it and it was checked by hand on the simulator; the Maestro runner has no reinstall step yet.
- **Manual screen-reader pass (T070), deferred by the user 2026-11-30**: VoiceOver on a physical iPhone (personal build, quickstart §6), TalkBack on an Android emulator, and an Accessibility Inspector audit per screen, recorded in `verification/a11y-pass.md`. **Must be done before the first release to real users** (Principle XI). Automated coverage in this slice: jest a11y checks on every screen (labels, roles, tap targets, both themes), and Maestro passes in dark mode, at the largest text size and on iPad. Also check in that pass that Back with VoiceOver on leaves focus where it was (focus is moved only when a screen opens).
- Push consent from the server: `PUT /v1/push-registrations` or `GET /v1/me` returns the installation's current consent (replacing the phone-side `pushConsentAdult` mirror), and a new adult's registration drops other adults' registrations for that installation (an offline sign-out can't remove them today). See ADR 0009.
- Registration, payments, messaging, documents, rule sets, tackle module, background checks, browser portal.

## Changed after approval

Changes to the approved spec (2026-11-28) or plan (2026-11-29) made later. Each can be undone until the date given.

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-11-29 | Plan: Supabase config is `supabase/config.jsonc`, not `config.toml` | Supabase CLI 3.4.0 `init` writes JSONC; all planned keys validated | n/a (follows the CLI) |
| 2026-11-29 | Plan: `supabase/` is not a workspace package (`@sm/db` dropped); Turbo hashes it through `e2e:ios` inputs | A workspace dir named `supabase` makes pnpm skip installing the hoisted `supabase` CLI (measured) | before T035 (e2e runner), by renaming the dir instead |
| 2026-11-29 | FR-010 "a past date" is checked as in data-model §5.6: today and today+1 are accepted (time-zone tolerance: a parent near midnight in another zone may see a different date); today+2 or later is refused | A strict "past" check rejects a real birth date entered on the day of birth in a zone ahead of the server | any time before T024 |
| 2026-11-29 | Plan/ADR 0001: PostgREST and postgres-meta are not started locally; hosted projects must turn the Data API off | Spike S1: `api.schemas = []` still exposes `public` | n/a (strengthens D3) |
| 2026-11-29 | Plan risk R1 closed; 5-minute token fallback dropped | Spike S1: sign-out deletes session rows, the DB check refuses the old token at once | n/a |
| 2026-11-29 | Invite screen gets an in-app "Copy link" control beside Share (US2-1 still opens the share sheet) | Spike S2: automated tests can't drive the iOS share sheet's Copy; also helps parents who want to paste the link themselves | before T055 |
| 2026-11-29 | Plan/quickstart: Node 22.23.5 (`.nvmrc`), corepack 0.36.0, JDK 21 | Node 22.15's corepack can't start pnpm 12; corepack 0.36 needs Node ≥22.22.2; JDK 21 LTS for Maestro and Android | any time |
| 2026-11-29 | Plan D2 (user): full `scripts/verify` runs the e2e core set (all flows on iPhone 15, an 8-flow SE smoke set (nav-04 added 2026-11-30), dark/largest-text/iPad); `scripts/verify --e2e-all` runs every flow on both phones, before a PR | Measured: the full two-phone suite takes ~2 h 05 min uncached | any time (flip the default in `e2e/runner/run.ts`) |
| 2026-11-29 | API production build is an esbuild bundle (`apps/api/build.mjs`), not `tsc` | Workspace packages export TS source; `tsc` output could not load them (T075) | any time |
| 2026-11-30 | Signed out, a sign-in link asks "Sign in with the link from your email?" (Continue / Cancel) before it is used | Security review: blocks a link someone else requested from signing this phone into their account (user decision) | any time |
| 2026-11-30 | API refuses `LINKS_FORM=scheme` when `NODE_ENV=production`; new `TRUST_PROXY_HOPS` (default 0: the per-IP limit uses the socket address, not `X-Forwarded-For`) | Security review | any time |
| 2026-11-30 | Invite waiting and confirm texts name the role ("Waiting for Sam's managing guardian to confirm"; "X accepted an invite to be Sam's grandparent. Confirm that it's the person who was invited."), not the inviter | After a hand-off the managing guardian, not the inviter, confirms (FR-018) | any time |
| 2026-11-30 | First-sign-in prompts and the biometric setting are per adult, not per phone | FR-003: a second adult on the same phone was never offered biometrics and was locked by the first adult's setting | any time |
| 2026-11-30 | Back to Activity also applies to iOS swipe-back and Android Back; focus moves only when a screen opens, not when returned to by Back | FR-031 contract; the focus contract was silent on return | any time |
| 2026-11-30 | One discard dialog ("Discard changes?"), one offline message ("You're offline. Check your connection."), rate-limit text "Too many tries. Wait a few minutes." | Review: duplicated helpers showed different wording | any time |
| 2026-11-30 | Declining the age check deletes the account first and records the audit entry only after | Review: a failed delete left an entry saying the account was gone | any time |
| 2026-11-30 | T070 (manual VoiceOver/TalkBack pass) deferred to before the first release; see Out of Scope / Follow-ups | User decision: validate later | any time (do the pass) |
| 2026-12-20 | 025: accepting an invite grants access at once; invites are for an email address and only that address can accept (FR-015, FR-018, FR-020, US2, SC-002 amended; the Confirm acceptance screen and its row removed) | Owner decision (TestFlight feedback): the confirm step confused testers and blocked invitees; the address check replaces the human look | ADR 0025 supersedes the confirm parts |
