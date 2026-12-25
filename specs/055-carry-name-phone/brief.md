# 055 — Create account carries name and phone into profile setup

**Lane:** quick

## What and why

Create account asks for first name, last name and mobile phone, then drops them; profile setup
("About you") asks for the same three again. Testers type everything twice. After this change the
three values typed on create account are already filled in on profile setup, where they can still be
edited. Item 4 of the onboarding hook-ups; PR #93 (the create-account look) is merged and on `main`.

## Done when

- A1. A new person who fills in create account and enters the code lands on profile setup with first
  name, last name and phone already filled in, exactly as typed. All three stay editable.
- A2. The 18+ question is unchanged: on profile setup, nothing preselected, required.
- A3. Nothing is saved earlier than today. The values are held in the app's memory only (not on disk,
  not in the address of a screen, not in logs) and reach the server only when profile setup saves,
  through the same request as today. Closing the app before then loses them: the fields are empty.
- A4. The values are only used for the address they were typed with. If the person then signs in
  with a different address, profile setup starts empty.
- A5. The values are forgotten once the profile is saved, on "I am under 18", and on sign out.
- A6. Someone who reaches profile setup from the sign-in screen (no create account) sees empty
  fields, as today.
- A7. `specs/054-pr-checks/brief.md` says the ruleset change was applied on 2026-12-24.

## Out of scope

- The password field, the alerts switch, the terms checkbox (items 7, 5, 6).
- Checking the phone number on create account: it is still checked on profile setup, as today. A
  mistyped number is carried over and the error shows there.
- Any change to the look or wording of either screen.
- Skipping profile setup when everything is filled in: the 18+ answer is still needed.

## What changes

- **Data:** none. No new field, no migration.
- **API:** none. `POST /v1/me/profile` is sent as today.
- **Screens:** `(auth)/create-account.tsx` keeps the three values when the code is requested;
  `(onboarding)/profile.tsx` starts its fields from them. New file, not a shared UI block:
  `apps/mobile/src/onboarding/accountDraft.ts`, an in-memory holder modelled on the chat drafts
  (`features/chat/drafts.ts`), cleared from `signOut` in `auth/session.tsx`. Nothing new in
  `apps/mobile/src/ui` or `packages/theme`.
- **Rules checked (`docs/rules.md`):** no new personal field (II), no personal data in logs or
  screen addresses (II), sign-in untouched (I). Fast lane holds.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] `accountDraft.ts` with its unit test (match by address, clear)
- [x] create account stores the draft; profile setup reads and clears it; sign out clears it
- [x] screen tests (`profile-prefill.test.tsx`): prefilled and editable, empty from sign-in, cleared after save / sign out / under 18
- [x] 054 brief line corrected
- [x] `scripts/verify --quick` passes (pgTAP skipped itself: the local database holds demo data)
- [x] `scripts/verify --e2e-plan`: no integration tests; every phone flow on iPhone 15, because `auth/session.tsx` is shared code
- [x] one review: 2 findings, both real, both fixed with tests
- [x] phone flows `us1-01-signin-code`, `us1-02-magic-link`, `us1-07-age-gate`: all three pass on iPhone 15 (light), 2026-12-24; the rest of the plan not run (see Deferred)

### Changed after approval

- 2026-12-24, from the review: the values are matched to the address that is signed in (not the last address a code was
  asked for), because a sign-in link can sign in a different account. Keeps A4.
- 2026-12-24, from the review: asking for a code from the sign-in screen also forgets the values, and so does a session that
  ends without the Sign out button. Keeps A6. `(auth)/sign-in.tsx` gained one line for this; its fields are untouched.

### Deferred

- The other phone flows the plan asks for (every flow on iPhone 15, because `auth/session.tsx` is shared code) were not
  run; only the three that reach profile setup were. No flow goes through create account: the prefill is covered by
  `profile-prefill.test.tsx`.
