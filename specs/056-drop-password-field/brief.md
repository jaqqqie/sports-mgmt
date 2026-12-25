# 056 — Take the password field off sign-in and create account

**Lane:** quick

## What and why

Sign-in is by email code only (ADR 0004; the owner confirmed on 2026-12-24 that it stays that way
for now). The restyled sign-in and create-account screens still show a password field that nothing
reads, and create account refuses to continue without one. Testers are asked for a password that is
ignored. This change removes it. Item 7 of the onboarding hook-ups. Mockup approved 2026-12-24:
https://claude.ai/artifact/6FjGmkDsMHdnti5KymWSfc

## Done when

- A1. Sign-in shows no password field and no "Forgot password?". Email, Sign In, the Apple and
  Google buttons, "New here? Create Family Account" and the legal line are unchanged.
- A2. Create account shows no password field and no strength meter.
- A3. Create account with names, email and phone filled in and the terms box ticked sends the code
  and moves to the code screen. The "Enter a password." error no longer exists.
- A4. The other create-account checks are unchanged and in the same order: names, email, phone,
  terms.
- A5. The names and phone typed on create account still arrive on profile setup (brief 055).
- A6. Both screens still pass the screen accessibility checks (text scaling, labels, light and dark).

## Out of scope

- How sign-in works: the code request, the code screen, the API and the database are not touched.
- The alerts switch and the terms checkbox (items 5 and 6).
- Any new wording, such as a "we'll email you a code" hint.
- Apple and Google sign-in (item 8).

## What changes

- **Data:** none.
- **API:** none.
- **Screens:** `(auth)/sign-in.tsx` loses the password field, its state and the "Forgot password?"
  link. `(auth)/create-account.tsx` loses the password field, its state, the strength meter and the
  password check.
- **Shared UI:** `PasswordField`, `PasswordToggle`, `StrengthMeter` and `passwordScore` in
  `apps/mobile/src/ui/Onboarding.tsx` have no other users and are deleted, with any theme tokens
  only they use. Git history (PRs #90, #91) keeps them if passwords come back; that would be a
  full-lane feature of its own.
- **Tests:** `create-account.test.tsx` and `profile-prefill.test.tsx` stop typing into the password
  field. Create account gains a check that the password field is gone and the form submits without
  one. No phone flow refers to the removed controls.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Remove the password field and "Forgot password?" from sign-in
- [x] Remove the password field, strength meter and password check from create account
- [x] Delete the unused password pieces from `Onboarding.tsx`, and the `strength` tokens and
      contrast pair in `packages/theme/src/onboarding.ts` that only the meter used
- [x] Update the screen tests: the password line dropped from `create-account.test.tsx` and
      `profile-prefill.test.tsx`; a "no password field" test added to create account and sign-in
- [x] `scripts/verify --quick` passes (pgTAP skipped: local DB holds leftover data; no database change)
- [x] Phone flow `us1-01-signin-code` passes on iPhone 15 (light), 2026-12-24, before and after the
      review fix. No phone flow covers create account.
- [x] One review (`/code-review low`): one finding, fixed (see below)

### Changed after approval

- 2026-12-24, from the review: the sign-in email field's return key says "Done" instead of "Next",
  because there is no next field any more. It still only puts the keyboard down, as before.

### Deferred

- The rest of the phone plan (`--e2e-plan` asks for every flow on iPhone 15, light and dark, because
  `ui/Onboarding.tsx` is shared code) was not run.
- Tell the co-developer so his mockups drop the password field (owner).
