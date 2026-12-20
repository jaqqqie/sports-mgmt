# Feature Specification: First sign-in email works the first time

**Feature Branch**: `024-first-sign-in-email`

**Created**: 2026-12-19

**Status**: Draft

**Input**: Roadmap item 6a (owner's TestFlight note 7): "sign-in links and codes sometimes fail the first time". On staging the co-developer's first sign-in email did not work; he asked again and the second one did.

## What happened (cause, confirmed 2026-12-19)

A person who has never signed in gets a different email from a person who has. The sign-in service calls the first one "Confirm signup" and every later one "Magic Link". Each has its own template. On staging only the later one was ours.

- The first email was the service's stock "confirm your address" message: **no 6-digit code**, and a web link. Tapping it opened a browser, confirmed the address there and then tried to open `localhost:3000`, a page that does not exist on a phone. The app never heard about it.
- Asking again sent the normal email with the code, and that worked.

How it was confirmed:

1. **Staging's own sign-in log** (read-only, last 24 hours). Both new addresses that signed in on 2026-12-19 show the same four steps: a first-time email requested; 11 and 23 seconds later a *browser-style* confirmation from the same network address as the phone, answered with a redirect; about a minute later a second request, this time of the returning-person kind; then a code accepted from the app. The owner's account, created by the demo seed and so never "new", shows only the last two steps and never failed.
2. **Settings comparison** (read-only): staging has "Confirm email" on; the local setup every automated test runs against has it off, so no test ever saw a first-time email. The repo declares our template for the returning-person email only.
3. **Reproduced the fix locally**: with "Confirm email" on and our template used for the first-time email too, two brand-new addresses each got one email with the code and the app link; one signed in with the code and one with the link, first try.

Ruled out by the same log: a mail scanner (the confirmation came from the phone's own network address, and our link is an app link a scanner cannot follow); the staging API being asleep (the phone asks the sign-in service directly for codes, and both requests were answered in under 4 seconds); code expiry (no code was ever refused); a rate limit (none was hit).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A new person signs in on the first try (Priority: P1)

Someone who has never used the app types their email on the sign-in screen. The email that arrives looks and works exactly like the one a returning person gets: the 6-digit code, the "Sign in on this phone" button, good for 10 minutes. They type the code (or tap the button) and are in.

**Why this priority**: Every tester, parent and coach meets this email first. Failing here looks like the app is broken.

**Independent Test**: With the app's sign-in settings as they are on a hosted project, ask for a code for an address that has never signed in, and sign in with what that one email contains.

**Acceptance Scenarios**:

1. **Given** an address that has never signed in, **When** a code is requested, **Then** exactly one email arrives, titled "Your sign-in code", holding a 6-digit code and the app's sign-in button, and no web link.
2. **Given** that email, **When** the person enters the code in the app, **Then** they are signed in and go on to profile setup.
3. **Given** that email, **When** the person taps the button instead, **Then** the app opens, asks them to continue, and signs them in.
4. **Given** an address that has signed in before, **When** a code is requested, **Then** the email and the result are the same as today.
5. **Given** a new person who did not use their first email, **When** they ask for a new code, **Then** the new email also holds a code and signs them in, and the older code no longer works.

---

### User Story 2 - A wrong sign-in setting is caught before a tester finds it (Priority: P2)

After setting up or changing a hosted project in its dashboard, the owner (or an agent) runs one check. It reads the hosted sign-in email settings, compares them with the repo and says plainly which one is wrong. It changes nothing.

**Why this priority**: The cause was a dashboard step done by hand that nothing verified. The same slip would repeat on the real environment.

**Independent Test**: Run the check against staging as it is today: it fails and names the first-time email. Fix the dashboard, run it again: it passes.

**Acceptance Scenarios**:

1. **Given** a hosted project whose first-time email is not ours, **When** the check runs, **Then** it fails and names that setting and what it should be.
2. **Given** a hosted project whose sign-in email settings match the repo, **When** the check runs, **Then** it passes.
3. **Given** any hosted project, **When** the check runs, **Then** nothing on that project is changed and no secret is printed.
4. **Given** the person running it is not logged in to the hosting service, **When** the check runs, **Then** it says so and how to log in, and does not report a pass.

### Edge Cases

- A new person taps the button in the first email on a phone where someone else is signed in: same "different account" choice as today.
- A new person requests a code twice within a minute: same "wait before asking again" behaviour as today.
- The hosted project has "Confirm email" turned off: a first-time person then gets the returning-person email, which already works; the check still reports the difference from the repo.
- People whose address was confirmed in a browser by the stock email (the two staging accounts): they are ordinary returning people now; nothing to repair.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The first email sent to a never-seen address MUST be the same as the returning-person sign-in email: same title, 6-digit code, app sign-in button, 10-minute life, single use.
- **FR-002**: The first-time email MUST NOT contain a link that confirms or signs in through a web browser.
- **FR-003**: The code in a first-time email MUST sign the person in from the app's code screen, and its button MUST sign them in through the app's existing link screen, with no change to either screen.
- **FR-004**: The repo MUST state the first-time email alongside the returning one, from one shared source, so the two cannot drift apart.
- **FR-005**: The local and automated-test setup MUST use the same "Confirm email" setting as hosted projects, so that automated tests exercise a first-time sign-in by code and by link, and a returning sign-in.
- **FR-006**: A read-only check MUST compare a hosted project's sign-in email settings with the repo (Confirm email on, both email titles and bodies, code length 6, code life 10 minutes) and fail naming each difference. It MUST never write to the project or print secrets, and MUST not pass when it could not read the settings.
- **FR-007**: The staging guide MUST make that check a required step after the dashboard settings, and the release list MUST require it for the real environment.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A brand-new tester signs in with the first email they receive, without asking for a second one (owner confirms in TestFlight with a fresh address).
- **SC-002**: Automated tests fail if the first-time email loses its code, gains a web link, or stops signing in.
- **SC-003**: Run against staging before the dashboard fix, the check fails and names the first-time email; after the fix it passes, in under a minute.

## Assumptions

- "Confirm email" stays **on** for hosted projects (the hosting service's default and what the staging guide says). Local changes to match it, not the other way round.
- The staging fix itself is a dashboard step only the owner can do (paste the sign-in email into "Confirm signup"); it needs no new app build. This feature makes the repo, the tests and a check guard it.
- Simulators are off (owner, 2026-12-19): no phone flows are run. The phone flows that sign in a new person are listed in the wrap-up to run when simulators return.

## Out of Scope / Follow-ups

- Any screen change; the sign-in screens are redone in roadmap item 7g.
- Invite acceptance (6b) and the admin second sign-in (6c).
- A real email sender and https sign-in links (release blockers 1 and the mailer).
- Seen in the same log, not part of this cause, recorded for later: (a) three "session not found" refusals from the owner's phone between 19:37 and 19:44 UTC, after the authenticator step; (b) the app asking staging to set up a passkey, which staging has turned off (goes away with 6c).

## Changed after approval

| Date | Change | Why | Can be undone until |
|---|---|---|---|
| 2026-12-19 | The resend test (scenario 5) makes a real second request after the 60-second spacing instead of using the test shortcut the plan named. It adds about a minute to runs that include the sign-in tests. | On the real sign-in service the shortcut leaves a never-confirmed address's first code valid, so it is not a stand-in for the phone's resend. | any time |
| 2026-12-19 | The hosted check treats a template or subject the project never edited (reported as empty) as "different: still Supabase's own email", not as "could not check". | Review: staging's Confirm signup may be reported that way, and the check must name it (SC-003). Not confirmed against staging until the owner's first run. | any time |
| 2026-12-19 | The list of phone flows to run later has 14 flows, adding `us1-02-magic-link`. | Review: it is the only phone test of the button in a first-time email. | any time |
