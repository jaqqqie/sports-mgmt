# Feature Specification: Org admin with MFA

**Feature Branch**: `002-org-admin-mfa` (from `main` at 4f96d57, after 001 and its retro merged)

**Created**: 2026-11-30

**Status**: Approved 2026-11-30

**Input**: Slice 002 of the foundation: org admin with MFA. Hierarchy is league → organizations → teams (leagues are the top; each league has many member orgs; each org has teams). This slice: the platform operator creates a league record (no league admin or league screens yet) and an organization under it (by operator command, no platform-admin screens), and invites the org's first org admin. The org admin signs in on the phone (existing email sign-in from 001), must enroll MFA on the phone before any admin screen opens (Face ID passkey, authenticator app as fallback; recovery after a lost phone that works entirely on a phone), and can invite and remove co-admins of the org. Every change audited, affected admins notified. Later slices: 003 seasons/divisions/teams, 004 staff roles (registrar, treasurer with MFA, coach), 005 league layer (league admin with MFA, member orgs adopt league seasons/divisions), 006 guardian review and custody restrictions.

**Sources**: constitution v1.0.0 (Principles I, II, IV, VII, XI, XIII; Additional Constraints "Admin authentication", "Outbound requests"); `docs/research/2026-11/05-synthesis.md` §7 item 9; `04-architecture.md` §2.2 (scopes, memberships), the "Auth: MFA" row; `02-domain-rules.md` §2.1 (league → association → team; admin levels); `00-first-pass-review.md` (pilot: the Boerne Youth Chargers, then HCYFL as a whole league); `specs/001-family-profiles/spec.md` (sign-in, invites by share sheet, notices, push consent); ADR 0002 and ADR 0004.

## Slice plan (agreed 2026-11-30)

| Slice | Story |
|---|---|
| **002 (this)** | Operator creates a league and an org under it; org admins with MFA; co-admins |
| 003 | Seasons, divisions and teams inside an org |
| 004 | Staff roles: registrar, treasurer (MFA), coach (assigned to a team) |
| 005 | League layer: league admin (MFA), member orgs, league-defined seasons and divisions that orgs adopt |
| 006 | Guardian review and custody restrictions (001's spec calls this "slice 004") |

**Hierarchy (user decision 2026-11-30):** leagues are the top. A league has many member organizations; an organization belongs to exactly one league; an organization has many teams (teams arrive in 003). Leagues are real records from this slice on, not just a name on the org.

## User Scenarios & Testing *(mandatory)*

The stories make up one journey: the operator sets up the Chargers under HCYFL and invites their first admin; that admin secures their access with MFA and brings in a co-admin; when an admin loses their phone, they get back in from a new phone. Story 1 alone already gives the pilot org a secured admin, which every later admin feature sits behind.

### User Story 1 - Take charge of my organization, secured by MFA (Priority: P1)

The operator (the founders, outside the app) creates the league (e.g. HCYFL) and the organization under it (e.g. Boerne Youth Chargers), and creates an invite for the org's first admin. The operator sends the link to that person by their own means. The person opens it on their phone, signs in with their email (as in 001, creating their adult profile if they don't have one), and accepts. Before any admin screen opens, the app walks them through turning on a **second sign-in step** with Face ID or fingerprint (a passkey saved to their phone's password manager, so no extra app is needed). They then see their organization in a new **Admin** tab.

**Why this priority**: no admin role may exist without MFA (Additional Constraints), and every later admin feature (seasons, staff, registration, payments) needs a secured org admin.

**Independent Test**: the operator creates league L and org O and an invite for adult A. A opens the link on a phone-sized screen, signs in, accepts, turns on the second step with Face ID, and sees O (with league L) in the Admin tab. A different adult who is not an admin of O cannot see O by any means.

**Acceptance Scenarios**:

1. **Given** the operator has created league L, org O under L, and a first-admin invite for O, **When** the invitee opens the link on a phone without being signed in, **Then** they sign in (or sign up, completing the 001 profile setup) and land on the accept screen, which names the organization and its league and nothing more about the organization (the inviter and the MFA sentence are shown too, SI-11).
2. **Given** the accept screen of a first-admin invite, **When** the invitee accepts, **Then** they become an org admin of O at once (the operator created the invite, so no in-app confirmation is needed) and are taken to MFA setup.
3. **Given** an org admin who has not set up MFA, **When** they open the Admin tab or any admin screen, or call any admin action on the service directly, **Then** they are sent to MFA setup (in the app) or refused (on the service), and no organization data is shown.
4. **Given** MFA setup, **When** the admin taps "Use Face ID" (or fingerprint) and approves the phone's prompt, **Then** a passkey for the app is saved to the phone's password manager (iCloud Keychain or Google Password Manager), the factor is recorded, and they continue to the org page (after the one-time admin notifications prompt). No other app is installed or opened.
4b. **Given** MFA setup on a phone that can't save a passkey (no screen lock, password sync off, or an unsupported phone), **When** the admin chooses "Use an authenticator app instead", **Then** they add the account to an authenticator on the same phone (the built-in password manager where it holds codes, as on iPhone; otherwise an authenticator app, which on Android may need installing — SI-1), by one-tap link or copied setup key, no second device or QR scan, and confirm with a current 6-digit code; the rest of the flow is the same.
5. **Given** an org with one admin and no pending invite, **When** that admin opens the org page, **Then** a card says "Add a backup admin so you're never locked out" with "Invite an admin"; it goes away once the org has a second admin or a pending invite (FR-011).
6. **Given** an admin with MFA set up whose session has not passed the MFA check per FR-007, **When** they open the Admin tab, **Then** the phone's Face ID / fingerprint passkey prompt appears (or, for an authenticator-app factor, a 6-digit code field), with "I can't use Face ID here" for the recovery paths.
7. **Given** an admin who has passed the MFA check, **When** they open the Admin tab, **Then** they see their organization's name, its league, the list of admins (name, and "pending" invites) and the org's activity.
8. **Given** an adult who is an org admin and also a guardian, **When** they use Kids, Activity or Account, **Then** those work as in 001 without an MFA check. MFA guards only admin screens and admin actions.
9. **Given** an adult who is not an admin of any organization, **When** they use the app, **Then** no Admin tab is shown.

---

### User Story 2 - Bring in or remove a co-admin (Priority: P1)

An org admin invites another person to be a co-admin, sending the link from their own phone via the share sheet (as guardians do in 001). The invitee accepts on their own phone; an existing admin confirms it's the right person; the new admin sets up MFA. Admins can remove other admins, and an admin can leave. Everyone affected is told.

**Why this priority**: a volunteer org needs more than one admin, and a second admin is also the main way back in after a lost phone (Story 3).

**Independent Test**: admin A of org O invites B. B accepts on a second phone, signed in with the email address A invited, and is an admin at once (Changed by 025 (2026-12-20): no confirm step); B sets up MFA and sees O. A removes B: B loses admin access at once and is told. An admin of another org P sees none of this.

**Acceptance Scenarios**:

1. **Given** an MFA-checked admin on the org's admin list, **When** they create a co-admin invite (name, and the email address it is meant for; Changed by 025 (2026-12-20): the phone number option is removed), **Then** the share sheet opens with a message containing the link, and the admin list shows "Invited, pending".
2. **Given** a co-admin invite link, **When** the invitee opens it and accepts, **Then** the person becomes an admin at once, every current admin is notified, and they must then set up MFA before seeing anything. This works only when they are signed in with the email address the invite is for; anyone else gets no access. *(Changed by 025 (2026-12-20): replaces "Waiting for confirmation" and the admin confirm or reject.)*
3. **Given** a pending invite, **When** an admin revokes it or taps "Share again", **Then** the old link stops working at once (Share again makes a new link and opens the share sheet).
4. **Given** an invite that was accepted, declined, revoked, or is more than 7 days old, **When** anyone opens its link, **Then** they see that the invite is no longer valid and learn nothing about the organization. *(Changed by 025 (2026-12-20): the sentence about an acceptance expiring after 7 days is removed: no acceptance waits.)*
5. **Given** two or more admins, **When** an MFA-checked admin removes another admin and confirms, **Then** the removed admin loses admin access at once (including on phones where they're signed in), is told who removed them and when, and every remaining admin is notified.
6. **Given** two or more admins, **When** an admin chooses "Leave this organization", **Then** they lose admin access and the others are notified.
7. **Given** an org with one admin, **When** that admin tries to leave or remove themselves, **Then** it is refused with an explanation (an org can't be left without an admin; the operator can help).
8. **Given** an adult who is not an MFA-checked admin of O, **When** they try to invite, revoke or remove for O by any means (including calling the service directly), **Then** it is refused.

---

### User Story 3 - Get back in after losing my phone (Priority: P2)

An admin whose phone is lost or wiped signs in on a new phone with their email, and regains admin access without a computer. Usually the passkey has synced to the new phone through their Apple or Google account and nothing more is needed; this story covers the case where it hasn't (no sync, Apple to Android, authenticator-app factor).

**Why this priority**: required by the Admin authentication constraint ("including recovery after a lost phone"); less frequent than the daily flows.

**Independent Test**: admin A, with MFA set up, signs in on a second phone and recovers by each available path; A ends with a new second-step factor, the old factor no longer works, and every other admin of A's orgs is notified.

**Acceptance Scenarios**:

1. **Given** an admin signing in on a new phone, **When** they open the Admin tab and choose "I can't use Face ID here", **Then** they are told how to get back in (FR-010): ask another admin of their org to reset their second step, or, if they're the only admin, contact the Sports app team.
2. **Given** a sole admin whose passkey didn't sync to their new phone, **When** they contact the Sports app team, **Then** the team checks their identity outside the app and resets their second step (FR-004); they set up a new one at their next admin visit, and the reset is audited and notified like any other.
3. **Given** a lost-phone admin, **When** another MFA-checked admin of the same org resets their MFA and confirms, **Then** the lost-phone admin's factor is removed, they set up a new factor at their next admin visit, and all admins of that org are notified. A reset gives the resetting admin no access to the other admin's account: getting back in still needs that person's own email sign-in.
4. **Given** an admin who has lost their phone, **When** they use "Sign out everywhere" (001) from the new phone, **Then** every other session ends, including the lost phone's.
5. **Given** repeated wrong MFA tries, **When** the limit in FR-008 is reached, **Then** further tries are refused for a while with "Too many tries. Wait a few minutes.", and the admin's co-admins are notified.

### Navigation and focus contract (new views)

Tabs: **Kids**, **Activity**, **Account**, and **Admin**, which is shown only to an adult who is an admin (active or awaiting MFA setup) of at least one organization. Lock and sign-in screens cover the tabs, as in 001.

| View | Opened by tap | Returned to by Back | Loaded fresh from a link |
|---|---|---|---|
| Admin (root) | One org: that org's page, top; focus on the org name heading. More than one: list of orgs, top; focus on the title | Restores its prior scroll | Top |
| MFA check (enter code) | Focus on first code digit; one-time-code autofill offered | n/a (covers the Admin tab; "Cancel" returns to the tab the user came from) | Shown before the link's admin destination |
| MFA setup | Focus on the explanation heading | Cancel asks "Stop setting up?"; returns to the previous tab; nothing is saved | Shown before the link's admin destination |
| Can't use the second step (recovery) | Focus on the heading | Returns to the MFA check | n/a |
| Org page | Top; focus on org name heading | Restores its prior scroll | Top; Back goes to the Admin root (or to the tab the user came from when there is one org) |
| Invite a co-admin | Focus on the name field | Discard confirmation if typed; returns to the org page at the admin list | n/a (not linkable) |
| Accept admin invite | Top; focus on the invitation sentence | n/a | After sign-in if needed; Back/close goes to Kids, or to Admin once accepted |
| Admin detail (remove, reset MFA) | Focus on the admin's name heading | Returns to the org page at the admin list | n/a |
| Org activity (See all) | Newest first, top; focus on title | Returns to the org page at the activity section | n/a |

Leaving controls, from every page reachable inside the Admin tab:
- Tapping **Admin** from any page in its stack returns to the Admin root at the top; tapping it again scrolls to the top. The MFA check, once passed in this session per FR-007, isn't asked again.
- Tapping **another** tab switches to it; the Admin stack and scroll are kept.
- An admin notice in Activity opens the org page (after the MFA check) in the Admin tab; Back returns to Activity at its prior scroll. A notice about an org the user is no longer an admin of opens nothing beyond the notice.
- Losing admin access while on an admin page (removed elsewhere): the next screen load shows "You're no longer an admin of <org>." and returns to Kids; the Admin tab disappears if no admin role remains.

### Visual design

Direction A, "Calm utility", and the theme tokens from 001 (FR-032 there) apply unchanged. New screens follow board A's patterns (cards, list rows, primary button at the bottom). Mockup board: https://claude.ai/artifact/G6z2zjDYFX8muFLZfsUDpn (user's choices 2026-11-30): screen 2 Face ID setup (2b authenticator fallback), 4 Face ID admin check, **5A org page as one scroll** (Admins card, then Activity card), 6 confirm, 7 admin detail, 8 recovery. On-screen wording calls MFA the "second sign-in step".

### Edge Cases

- **Invitee is already an admin of that org:** the accept screen says so, and the invite closes without changes.
- **First-admin invite lost or expired:** the operator makes a new one; the old link stops working.
- **Every admin of an org is gone** (last admin's account deleted later, or an operator removal): the org stays; only the operator can invite a new first admin.
- **Admin of two orgs:** one MFA factor per adult, not per org; passing the check covers all their orgs. The Admin root lists the orgs.
- **Many admins:** at most 10 admins plus pending invites per org; beyond that the invite button explains the limit.
- **New phone, same Apple or Google account:** the synced passkey works on the new phone with no recovery. A passkey that didn't sync (sync off, or moving between iPhone and Android) needs Story 3.
- **Two phones (phone and iPad):** a synced passkey works on both; no second enrolment.
- **Authenticator-app fallback on the same phone as the app:** losing the phone loses both; Story 3 covers it.
- **Clock skew (fallback only):** an authenticator code is accepted within one 30-second step either side.
- **Removed while an MFA check or an admin action is in flight:** the action is refused; nothing half-applies.
- **Org or league name changes:** operator only in this slice; admins see the new name at the next load.
- **Biometric unlock vs the passkey:** both use Face ID, but they are different things. 001's biometric unlock only opens the app on this phone and proves nothing to the service; it never satisfies the MFA check. The MFA check is the passkey prompt, which the service verifies. The app words them differently ("Unlock" vs "Confirm it's you for Admin").
- **No connection:** admin screens need the service and show the 001 offline message with retry.

## Requirements *(mandatory)*

### Functional Requirements

**Structure and the operator**
- **FR-001**: The system MUST keep leagues and organizations as records. A league has a name. An organization has a name and belongs to exactly one league, fixed in this slice. A league can have many organizations. Names need not be unique across leagues.
- **FR-002**: The structure MUST let later slices add teams that belong to exactly one organization, and roles held at the league, organization or team level, without changing what an org admin can do in this slice.
- **FR-003**: Only the operator MUST be able to create or rename leagues and organizations and create first-admin invites. The operator does this by commands run outside the app, which are audited with the operator as actor. **Mobile-first exception (Principle XIII):** operator tooling has no phone screens in this slice, because the operator is the founders, not a user of the product; org admins do everything they do on the phone.
- **FR-004**: The operator MUST be able to reset an admin's MFA, restore an admin who was removed, and invite a first admin to an org that has none, as last-resort recovery, after checking the person's identity outside the app. Each use is audited, and all the org's admins are notified.

**Admins and MFA**
- **FR-005**: An org admin MUST hold the role through an admin membership (adult, organization, role, status active/removed/left, dates, who changed it). Being an org admin MUST NOT give any access to children, guardians or family data.
- **FR-006**: Every admin action and every read of admin data MUST be refused, by the service and not only by the app, unless the caller is an active admin of that org **and** their session has passed the MFA check (FR-007). This holds for every admin role added later that the constitution requires MFA for.
- **FR-007**: An admin MUST pass the MFA check with their passkey (Face ID / fingerprint), or with a current code if their factor is an authenticator app, once per sign-in session, and again once 7 days have passed since their last passed check. Biometric unlock never counts as a check.
- **FR-008**: Wrong MFA tries (passkey answers and authenticator codes) MUST be rate-limited per admin: after 5 wrong tries in 15 minutes, further tries are refused for 15 minutes and the admin's co-admins are notified.
- **FR-009**: MFA setup MUST work entirely on one phone and the default path MUST NOT require installing another app (the fallback may, on phones with no built-in code store, e.g. Android — SI-1). The default factor is a passkey created with the phone's Face ID, Touch ID or fingerprint and saved to the phone's built-in password manager. Only when the phone can't save a passkey is an authenticator app offered as a fallback (one-tap link or copied setup key, confirmed with a current code). SMS codes are not offered. One factor per adult in this slice (a passkey or an authenticator, not both).
- **FR-010**: An admin who can't use their second step (their passkey didn't sync to a new phone) MUST be able to regain access entirely on a phone when another MFA-checked admin of any org they administer resets their MFA. A sole admin contacts the Sports app team, and the operator reset (FR-004) applies. There are no recovery codes (user decision 2026-12-01: people lose them). Every recovery removes the old factor, requires a new one before any admin screen opens, and notifies every other admin of the adult's organizations.
- **FR-011**: While an org has exactly one admin and no pending admin invite, its org page MUST show a card prompting that admin to add a backup admin ("Add a backup admin so you're never locked out", with "Invite an admin"), so a co-admin reset (FR-010) is available if they lose their phone.

**Co-admin invites**
- **FR-012**: All active admins of an org MUST have the same powers: any MFA-checked admin can invite co-admins, revoke pending invites, remove another admin, and reset another admin's MFA. There is no primary admin. Any admin can leave unless they're the last one. Because every such change notifies all admins (FR-019), a wrongful removal is visible, and the operator can restore a removed admin (FR-004).
- **FR-013**: A co-admin invite MUST record the invitee's name and the email address it is meant for, and be sent from the inviter's phone via the share sheet. The platform MUST NOT send texts. *(Changed by 025 (2026-12-20): the phone number option is removed.)*
- **FR-014**: Invite links (first-admin and co-admin) MUST be unguessable, single-use and expire after 7 days. Invalid links MUST reveal nothing beyond "this invite is no longer valid".
- **FR-015**: Before accepting, the invitee MUST see who invited them (the operator shows as "Sports app team"), the organization's name and its league's name, and that the role needs MFA.
- **FR-016**: Accepting a co-admin invite MUST make the person an admin at once. Only a person signed in with the email address the invite is for MAY open, accept or decline it; the database checks this. *(Changed by 025 (2026-12-20): replaces: an admin confirmed or rejected the acceptance, and an unconfirmed acceptance expired after 7 days. Undo is removal, FR-012.)*
- **FR-017**: Removing an admin, or an admin leaving, MUST end their admin access at once, including on phones where they're already signed in. An org MUST always keep at least one active admin; only the operator can take away the last one.
- **FR-018**: An org MUST have at most 10 admins and pending invites combined.

**Notifications and audit**
- **FR-019**: Each of these events MUST notify every other current admin of the org and the person it concerns: first-admin invite accepted, co-admin invite sent, revoked, accepted, declined, confirmed or rejected; admin removed; admin left; MFA set up; MFA reset (by a co-admin or the operator); MFA lockout (FR-008); org or league renamed. Notices go to the Activity tab and by push, under the same rules as 001 FR-024 (no names or org names in push text).
- **FR-020**: Admin notices MUST be pushed only under a consent record for their own purpose ("admin notices"), separate from "guardian notices" (Principle VII). An adult who becomes an admin is asked once, with the 001 explanation-screen pattern, whether this phone may push admin notices.
- **FR-021**: Each event in FR-019, plus league and organization creation, MUST write an append-only audit entry: who (or the operator), when, what, before and after (Principle IV). Passkey material, codes and setup keys MUST NOT appear in audit entries.
- **FR-022**: MFA-checked admins MUST see the org's activity on the org page (latest 5, then "See all"): the audit entries for that org, in plain language, newest first.

**Isolation, privacy, platform**
- **FR-023**: An adult MUST NOT be able to read or change any organization, admin list, admin invite or org activity for an org they aren't an MFA-checked admin of, through the app or by calling the service directly. Being in the same league gives nothing in this slice.
- **FR-024**: Admins of the same org MUST see each other's name and role; sign-in emails are never shown. *(Changed by 025 (2026-12-20): the FR-016 exception is removed.)* Adults' phone numbers stay private to their owner.
- **FR-025**: Passkey material, setup keys, authenticator codes and invite links MUST NOT appear in logs, error reports or analytics (extends 001 FR-029).
- **FR-026**: Every new screen MUST meet the 001 bar: phone-sized, WCAG 2.1 AA, Dynamic Type, VoiceOver and TalkBack labels, both themes, 44-point targets, theme tokens only (001 FR-030, FR-032; Principles XI, XIII).
- **FR-027**: Focus and scroll MUST follow the navigation and focus contract above.

### Key Entities

Purpose and sensitivity per field (Principle II).

- **League**: name (purpose: show which league an org belongs to). Top of the hierarchy. No members or admins in this slice.
- **Organization**: name, league (purpose: the tenant everything org-scoped hangs off). Belongs to exactly one league.
- **Admin membership**: adult, organization, role (org admin), status (active, removed, left), dates, who changed it. Later slices add other roles and levels (league, team) on the same shape.
- **Admin invite**: organization, inviter (an adult or the operator), invitee name, intended phone or email (purpose: shown to admins confirming, to check the right person accepted), status (pending, awaiting confirmation, confirmed, rejected, declined, revoked, expired), expiry, who accepted, who confirmed or rejected.
- **MFA factor**: the adult's second-step factor (passkey, or authenticator app as fallback), its kind and state (purpose: the Admin authentication constraint). Secret material is never readable back.
- **Notice, consent record, audit entry**: as in 001, with an org reference, admin notice kinds and the "admin notices" consent purpose.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first admin can go from opening the operator's invite link (already signed up) to seeing their org page with MFA set up, in under 4 minutes on a phone.
- **SC-002**: An admin can invite a co-admin in under 1 minute; the co-admin can accept (including sign-up) in under 2 minutes; an admin can confirm from the push notice, including the MFA check, in under 1 minute.
- **SC-003**: An admin who has lost their phone, once a co-admin has reset their second step, gets back to their org page on a new phone, without a computer, in under 5 minutes.
- **SC-004**: Isolation tests over at least three organizations in two leagues (two orgs sharing a league), plus an adult who is both an admin and a guardian, show zero reads or writes of org data outside an adult's own MFA-checked admin orgs, and zero reads of family data through an admin role.
- **SC-005**: No admin action or admin read succeeds without a passed MFA check, in 100% of the attempts in the test suite, including direct calls to the service.
- **SC-006**: Every event in FR-019 produces exactly one audit entry and a notice to every intended recipient in 100% of the acceptance runs.
- **SC-007**: Every new screen passes the automated accessibility checks.

## Assumptions

- Sign-in is unchanged from 001 (email code or magic link, biometric unlock). An adult must have a 001 profile (18+) to be an admin.
- One MFA factor per adult, used for every org they administer: a passkey by default, an authenticator app (TOTP) as fallback (user decision 2026-11-30: no extra app to install). Whether Supabase Auth can hold a passkey as an MFA factor, or the API must verify passkeys itself, is unverified (04 §5 item 8); the plan settles it with a spike.
- **Passkeys need the Apple Developer Program and a real web domain** (the app's associated domain, on iOS and Android). That moves `docs/release-blockers.md` items 1 and 3 (universal links, Apple Developer Program) onto this slice's critical path, at least for development builds. The plan confirms whether a simulator and Maestro can exercise the passkey prompt or whether part of it is a manual device check.
- The operator is the founders using commands run outside the app; a platform-admin screen is a later feature.
- Leagues have no admins, settings or screens in this slice; members of a league learn nothing about each other's orgs (slice 005 adds the league layer).
- The admin role in this slice is "org admin" only. Registrar, treasurer and coach are slice 004; the MFA rule (FR-006) is written so treasurer and any other role the constitution names inherit it.
- Org admins get no access to children or families in this slice; access through registrations arrives with registration.
- Timings and limits (7-day invites, 10 admins, 5 tries / 15 minutes) are proposed defaults the plan may adjust with a reason.
- Admin screens need a connection; no offline admin work in this slice.

## Out of Scope / Follow-ups

- Seasons, divisions, teams (003); registrar, treasurer, coach (004); league admins and league screens (005); guardian review and custody restrictions (006).
- Cross-org grants: attached to the first feature that needs one (weigh-in verification in the tackle module).
- Platform-admin screens; self-serve creation of leagues or orgs; moving an org to another league.
- SMS codes; more than one factor per adult; passkeys for everyone's sign-in (not only admins).
- Admins editing the org's name or details on the phone (operator only in this slice).
- Everything in `docs/release-blockers.md` still applies; this slice's wrap-up adds its own items there.
- Deferred by the user 2026-12-01: T064, adding the new API setting names to `apps/api/.env.example`. It's a template with no real values, and agents can't edit it under this repo's permission settings. The user adds it in a small follow-up commit; until then a fresh API setup fails at startup naming the missing settings.
- Seasons, divisions, teams moved to 004: 003 is now precise testing (`specs/003-precise-testing`).

## Clarifications

### Session 2026-11-30

- Q: How should the slice plan split leagues/orgs/seasons/staff/MFA? → A: 002 org admin with MFA; 003 seasons, divisions, teams; 004 staff roles; 005 league layer; 006 guardian review and custody. Leagues are the top of the hierarchy (league → orgs → teams) and are real records from 002 on.
- Q: How does an admin who lost their phone get back in, phone only? → A: Recovery codes saved at setup, or a co-admin resets their MFA; operator as last resort (FR-010, FR-011, FR-004). **Changed 2026-12-01:** no recovery codes; co-admin reset, the operator for a sole admin, and a backup-admin prompt (FR-010, FR-011).
- Q: When is a signed-in admin asked for a code again? → A: Once per sign-in session and again 7 days after the last passed check (FR-007).
- Q: Must admins install an authenticator app? → A: No. Face ID / fingerprint (a passkey in the phone's password manager) is the default; authenticator app only as a fallback (FR-009).
- Q: Org page layout? → A: 5A, one scroll with Admins and Activity cards.
- Q: Equal admins or a primary admin? → A: All equal, any admin can invite, confirm, remove or reset MFA; every change notifies all admins; operator can restore (FR-012).

## Changed after approval

Changes to the approved spec (2026-11-30) made later. Each can be undone until the date given.

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-12-01 | Plan gate (approved by the orchestrator under the user's delegation): all plan defaults SI-1–SI-11 taken | User asleep; delegated decisions 2026-11-30 | any time before stage 5 ends |
| 2026-12-01 | SI-2: if recovery codes weren't confirmed as saved, the admin can get a new set after passing the check (old set never shown again) | Codes could be lost if the app dies before "I've saved them" (FR-011) | any time |
| 2026-12-01 | SI-8: admin list also shows "Second sign-in step not set up yet" for an admin without a factor | Lets a co-admin nudge or reset | any time |
| 2026-12-01 | SI-11: accept screen shows org, league, inviter and one sentence that the role needs a second sign-in step (US1-1 "nothing more" means nothing more about the org) | US1-1 and FR-015 disagreed | any time |
| 2026-12-01 | SI-5/SI-9/SI-1: operator invites refused once an org has an active admin; leaving needs the check; on Android the authenticator fallback may need an app (no built-in TOTP store) | FR-003/FR-004 wording; FR-006; platform limit | any time |
| 2026-12-01 | FR-008 known gap: the per-admin lockout is enforced on checks through our API; a direct authenticator-code verify against the auth server is limited only per IP (needs the victim's email session first; passkeys unaffected). Release blocker until a verification hook or our own verifier closes it | Plan risk R3; analyze M3 | before first release |
| 2026-12-01 | FR-026 / SC-007: the manual VoiceOver/TalkBack pass for 002's screens joins 001's deferred pass (release blocker 2) | User deferred T070 on 2026-11-30; same reason | before first release |
| 2026-12-01 | Mockup 8: "Ask another admin" names no co-admins (text only) | Showing names needs org data, which needs the check the admin can't pass; FR-010 doesn't require names | any time (needs a small `GET /v1/mfa` contract addition) |
| 2026-12-01 | Known behaviour (measured, gotrue): passing the admin check on one phone signs out that adult's other sessions that have not passed a check (aal1), so an admin who is also a guardian on a second phone is signed out there. Recorded for the user; not changed tonight | Found by the integration lane (T033) | decide at review: accept, or keep the check from ending other sessions (needs a gotrue setting or a different design) |
| 2026-12-01 | A passkey answer gotrue can't validate comes back as HTTP 500 locally; the API counts it as a wrong try (`mfa_invalid`). A real gotrue crash during a passkey check would also count as one | gotrue behaviour (T033) | any time |
| 2026-12-01 | Review fix (security F1): resetting an admin's second step (co-admin reset or operator) ends all of that adult's sessions on every phone; using a recovery code ends every session except the one that used it. Old sessions then get 401 (sign in again) instead of 403 | A stolen phone kept its session after a reset | any time (would reopen F1) |
| 2026-12-01 | Review fix (FR-008): the lock lasts 15 minutes from the 5th wrong try, exactly one lockout notice per lock, and simultaneous tries can't exceed 5 | Races and a rolling window found in review | any time |
| 2026-12-01 | Review fix (security F4): setting up the second step again only accepts a factor created by that setup, after the last reset | A leftover factor from before a reset could be adopted | any time |
| 2026-12-01 | Measured (F3): local gotrue has no MFA verify rate limit (6000 requests from one IP, none refused). Release blocker 14: check/set the hosted limit; FR-008 gap (row above) is therefore limited by nothing but our API path | Security review F3 | before first release |
| 2026-12-01 | **Open, your call:** FR-009 says the authenticator app is offered "only when the phone can't save a passkey", but mockup 2 (chosen) shows "Can't use Face ID? Use an authenticator app" under the Face ID button on every phone. Built as the mockup: the link is always there, as a secondary button. To follow FR-009 literally instead, show it only when passkeys are unsupported or saving one failed (about 10 lines in `MfaSetup.tsx` plus 2 tests; e2e flows already use the "unsupported" mode) | Convergence check found the two disagree | before the PR |
| 2026-12-01 | Authenticator setup on Android says to install an authenticator app if you have none (iPhone keeps "your phone's password manager or an authenticator app") per SI-1; "Too many tries. Wait a few minutes." now also shows on the Face ID and authenticator setup screens when wrong codes during setup hit the lock (they count toward FR-008) | Convergence check | before the PR |
| 2026-12-01 | "You're no longer an admin of <org>." keeps the org's name when several screens see the removal at once (it fell back to "this organization") | Full verify: e2e admin-nav-02 | — (bug fix) |
| 2026-12-01 | **Recovery codes dropped** (user, option A): no codes at setup, no "type a recovery code" path; a lost phone is fixed by the synced passkey, a co-admin reset, or the operator for a sole admin. New FR-011: a "Add a backup admin" card on the org page while an org has one admin. US1-4/5, US3-1/2/3/5, FR-007/8/10/11/19/21/25, SC-001/003 and the navigation table updated; SI-2 and the recovery-code half of the F1 row no longer apply | User: "people are gonna lose the codes regardless" | before the PR |
| 2026-12-01 | FR-009 followed as written: the authenticator-app button shows only when the phone can't save a passkey (unsupported, or saving one failed); this supersedes the "Open, your call" row above | User asked for the least setup friction; FR-009 is the approved text | any time (about 10 lines) |
| 2026-12-01 | Release blocker 12 accepted by the user: passing the admin check on one phone signs that adult out of their other unchecked phones, which go back to the sign-in page | User: "bring them back to the sign in page" | any time |
| 2026-12-20 | 025: accepting a co-admin invite makes the person an admin at once; invites are for an email address and only that address can accept (FR-011, 012, 013, 016, 024, US2 amended; the Confirm admin acceptance screen removed) | Owner decision (TestFlight feedback); the address check replaces the admin's look | ADR 0025 supersedes the confirm parts |
