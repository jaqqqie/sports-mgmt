# 057 — Alerts switch on create account: push only, and it decides the notifications question

**Lane:** full — messages and consent (who is asked for push, and what is recorded; rules VII, ADR 0009)

**Approval:** the owner approved this brief in advance on 2026-12-25 for an unattended overnight run
("I approve every brief in advance on your recommendations"). Every question below was answered by
Claude, not the owner; each is listed so the owner can overrule it at the pull request.

## What and why

Create account shows a switch, "Receive team & registration alerts via SMS/Push", that nothing reads:
every new person gets the notifications question later whatever they chose. The owner decided on
2026-12-24: push only, no SMS (no text-message consent work), the switch starts off, and its answer
feeds the existing notifications question and consent record. Item 5 of the onboarding hook-ups.
Mockup: https://claude.ai/artifact/5pnsQEovQKs87VMwVn2T3a

## Done when

- A1. The switch reads "Receive team & registration alerts by push notification". "SMS" appears
  nowhere on create account. It starts off.
- A2. Switch left **off**: after profile setup (and the Face ID offer, if shown) the notifications
  question is not shown. The phone's own permission prompt is not raised, no consent row is written
  and no phone is registered. The person lands where first sign-in normally ends.
- A3. Switch turned **on**: the existing notifications question is shown exactly as today. A yes or a
  no is recorded there, as today, with the wording version of that screen.
- A4. Someone who did not come through create account in this app session (sign-in screen, a link,
  the app restarted in between) gets the notifications question as today.
- A5. The choice belongs to the address it was typed for: a sign-in with another address ignores it.
  It is forgotten on sign-out, when a code is asked for from the sign-in screen, and once used.
- A6. An adult already set up on this phone who signs in again is treated as today, whatever the
  switch said.
- A7. Create account still passes the screen accessibility checks.

## Out of scope

- SMS, email, any new channel, purpose or wording version. No database or API change.
- The notifications screen itself, the Chat tab's ask, the Account switches.
- The terms checkbox (item 6).

## What changes

- **Data:** none. **API:** none.
- **Screens:** `(auth)/create-account.tsx` (label; keeps the choice on submit),
  `(onboarding)/biometric-offer.tsx` (uses the new route helper).
- **App logic:** new `apps/mobile/src/onboarding/alertsChoice.ts`; `onboarding/next.ts`;
  `auth/session.tsx` and `(auth)/sign-in.tsx` (forget the choice).
- **Docs:** ADR 0009 gains a proposed amendment (owner reviews at merge).

## Questions, answered by Claude for the owner

1. **What is recorded when the switch is left off?** Nothing. Reasons: rule VII records consent
   against "the version of the wording shown", and the consent wording (the notifications screen) was
   not shown; and a recorded "no" stops the Chat tab from ever asking (ADR 0009, 012 amendment), which
   would silently opt out everyone who never touched a switch that starts off. With no record nothing
   is sent (the dispatcher needs a granted row), so "off" is honoured.
2. **Does "on" skip the notifications screen and go straight to the phone's prompt?** No. That screen
   is the wording on record; the yes must be given there.
3. **Is the switch's own text a new consent wording version?** No. It is a preference that decides
   whether to ask. No new version, enum value or migration.
4. **The line under the switch** ("Game-day changes, registration reminders, and club updates.")
   promises more than today's consent wording names. Left as the co-developer wrote it, because it is
   not the consent text. Flagged for the owner as product copy.
5. **Cost of "starts off":** most new families will no longer be asked at first sign-in. They are
   still asked by the Chat tab when their child has a team chat, at their next sign-in on the phone,
   and can turn it on in Account. Flagged for the owner; the fix, if wanted, is the default.
6. **App closed between create account and the notifications step:** the choice is in memory only
   (like brief 055's names), so it is lost and the question is shown. Asking is always safe.

## Plan

**Approach.** The choice travels in memory from create account to the point where first sign-in
would open the notifications question. "Off" ends first sign-in there; anything else behaves as
today. Not built: storing the choice on disk or on the server, a recorded "no", a new wording.

**Interfaces (exact).**

- `apps/mobile/src/onboarding/alertsChoice.ts`, in memory only, never on disk, in a route or a log:
  - `setAlertsChoice(email: string, wanted: boolean): void`
  - `alertsChoiceFor(email: string | null): boolean | null` — `null` when there is none or it was
    typed for another address (trimmed, case-insensitive, as `accountDraft.ts`)
  - `clearAlertsChoice(): void`
- `create-account.tsx`: on a sent code, `setAlertsChoice(address, alerts)` beside `setAccountDraft`.
- `onboarding/next.ts`:
  - `export async function firstPushPromptRoute(): Promise<"/(onboarding)/notifications" | Awaited<ReturnType<typeof finalRoute>>>`
    — when `alertsChoiceFor(<signed-in address>) === false`: `await markOnboarded()` and return
    `finalRoute()`; otherwise `"/(onboarding)/notifications"`.
  - `nextOnboardingRoute()` returns `firstPushPromptRoute()` in place of its last
    `"/(onboarding)/notifications"` (the not-yet-onboarded path only). `afterSignInPushRoute` is
    unchanged.
  - `markOnboarded()` also calls `clearAlertsChoice()`.
  - The signed-in address comes from the session (`auth/session.tsx`); add `currentEmail()` beside
    `currentAdultId()` if no such reader exists.
- `biometric-offer.tsx`: `next()` opens `await firstPushPromptRoute()`, with `anchored()` as
  `notifications.tsx` does for its final route.
- `clearAlertsChoice()` is called wherever `clearAccountDraft()` is called in `auth/session.tsx` and
  `(auth)/sign-in.tsx`, and **not** in `(onboarding)/profile.tsx`.

**Rules kept.**

- VII: no consent row is written for wording that was not shown; a yes is still only recorded by the
  notifications screen with its version; nothing is sent without a granted row (unchanged).
- II: the choice is not personal data beyond the address already held in memory by 055; not logged.
- XI: the label changes; the screen's accessibility test still runs.
- "Law follows the user": no SMS, so no TCPA consent is involved.

**Tests first** (jest-expo, written by a separate agent):

- T1 create account keeps the choice (on and off) for the address, and calls no consent or push API.
- T2 off → `nextOnboardingRoute()` skips the notifications question, marks the adult onboarded; no
  `POST /v1/consent`, no `PUT /v1/push-registrations`, the OS is not asked.
- T3 on, and no choice → the notifications route, as today.
- T4 a choice typed for another address is ignored.
- T5 the Face ID offer follows the same rule on both of its exits.
- T6 the choice is forgotten on sign-out, on a code request from sign-in, and after it is used.
- T7 an adult already onboarded on this phone is routed as today with the choice off.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Tests first (T1–T7) by a separate agent: `test/screens/alerts-choice.test.tsx`, `alerts-route.test.tsx`; failed before the build (missing module; notifications route instead of Home)
- [x] Build
- [x] `scripts/verify --quick`
- [x] Code review and security review; one fix round (below)
- [x] Full check, once (2026-12-25): database, lint and pgTAP passed; 72 phone test runs on iPhone 15 (light, plus the dark accessibility tours), 71 passed. `us1-04-biometric-fallback` failed twice at the lock screen (the email option did not show after the failed Face ID tries; code this change does not touch, machine under heavy load) and passed when rerun alone with `scripts/verify --flows us1-04-biometric-fallback`. No second full run.
- [x] ADR 0009 proposed amendment
- [x] Commit, push, pull request (#99)

Review round (2026-12-25). Security review: no must-fix. Code review: four findings. Fixed:

- Profile setup opened a waiting registration link without its tab under it when the question is skipped (no Back): now anchored, with a test. Both reviews found it.
- A double tap on the Face ID step, or two callers at once, could still reach the question: the route helper now answers the same when asked twice (test), and the step ignores a second tap.
- The Face ID step could hang if the phone's storage failed: it now falls back to the notifications question.

Not fixed, with reasons:

- The route helper marks first sign-in done before the caller has navigated. The notifications screen has always done the same; with the helper now repeatable, a retry lands in the same place.
- Older flaw (not from this change): a phone can stay registered after a session expires. Release blocker 57.

### Changed after approval

- 2026-12-25: A2 said "no phone is registered". True for this step; the older flaw in release blocker 57 can still register one on a later app start. Nothing is sent either way.
- 2026-12-25: `(onboarding)/profile.tsx` also changed (anchoring), found in review.

### Deferred

- Release blocker 57.
