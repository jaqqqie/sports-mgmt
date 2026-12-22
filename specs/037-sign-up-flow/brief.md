# 037 — Sign-up flow (7e)

**Lane:** full: new wording for what a club sees of a family (consent, children's data; rules II, VII), and the API must accept a second wording version.

## What and why

Signing a child up for a season becomes direction G's three steps (H-1, H-2): pick the child; grade and division; check and sign up. The text saying what the club will see gets H-2's clearer words, as version 2.

## Done when

- A1. Step 1 shows the season, fee, my children and the divisions. "Register" beside a child opens step 2.
- A2. Step 2 asks "Leo's grade in the 2027–28 school year": three grades near the child's age, none picked, and "Other grade…" with all 15. Matching divisions come first, marked "Recommended". One match is preselected; with several the parent must pick; with none, "Not sure: let <club> choose" is preselected and a line says so.
- A3. Step 3 shows the child, grade and division with "Change", then the v2 words, then the fee note (paid in the app, paid directly, or no fee set), then "Sign Leo up". The button always comes after the words and never floats over them.
- A4. v2 reads: "What <club> will see" / "Leo's name, birth date and grade" / each guardian's name, "(you)" on mine, with "Name, phone and email" / "Nothing else on Leo's profile is shared." Each sign-up records the version its parent saw. Installed apps that show v1 can still sign up.
- A5. Back between steps keeps each child's answers. Leaving after a grade is picked asks "Discard changes?", then returns to where sign-up was opened from.
- A6. After signing up: the child's page, then the pay step when the club takes cards; no second copy of any page, from a link, Home or Family. An unpaid fee never blocks.
- A7. A retry never signs a child up twice. If answers change after a failed try that did go through, the app says the child is already registered, not that the change was saved.
- A8. Today's other states still work: closed, not open, bad link, no children, already registered, closing meanwhile, offline.
- A9. At 2x text on an iPhone SE every choice and button is usable; a picked grade also has a tick.

## Out of scope

- The payment screen (7g), the admin side (7f), adding a second child from step 1.

## What changes

- **Data:** none. **API:** `POST /v1/registrations` accepts wording v1 and v2.
- **Screens:** sign-up; the separate register form goes.

## Where the brief beat the screens

"Recommended", not "Fits Leo"; "Not sure: let <club> choose" in full; "Register" on step 1; the school-year question, not "What grade is Leo in?".

## Plan

**Approach.** One route, `kids/sign-up`, holds all three steps and each child's answers, so Back can keep them; `kids/sign-up/[childId]` is deleted (only the sign-up page opens it). Not built: a route per step, a saved draft, a database list of versions (the column already takes any `registration.sharing.vN`).

**Exact changes**
- `@sm/domain`: `SHARING_WORDING_VERSION = "registration.sharing.v2"`; `ACCEPTED_SHARING_VERSIONS = ["registration.sharing.v1", "registration.sharing.v2"] as const`; `sharingWording({childFirstName, orgName, guardians}): { heading: string; child: string; guardians: { name: string; detail: string }[]; closing: string }`. Today's `sharingLines` stays as `sharingLinesV1`, the record of what v1 said. `likelyGrades(ageOnAsOf: number): SchoolGrade[]`: three in a row centred on age − 5, kept within Pre-K to 12th.
- `@sm/contracts`: `SharingWordingVersion = z.enum(ACCEPTED_SHARING_VERSIONS)`. No route, query or SQL change.
- App: `SignUpFlow` (state: step, child, answers per child `{ id, grade, division }`) with one component per step. The request id is made per child and kept on every retry; changing an answer after a failed try makes a new one. One hook owns leaving: Back a step, the discard question, then the return to Home when opened there. The tab bar hides on steps 2 and 3.

**Rules kept.** II: no new field; the words list exactly what the club's existing reads return. VII: text and version change together and stay pinned by test; v1 is accepted only because older builds still show v1. VIII: the fee note is display only; the pay step is untouched. I, IV: no policy or audit change; the audit entry already carries the version. XI: words and icons beside colour; the button moves to the end of the page at large text.

**Tests first** (separate agent)
- Domain: v1 and v2 texts pinned; one, two and three guardians, "(you)" once; `likelyGrades` at both ends.
- Contract and API integration: v1 and v2 are stored as sent, in the row and the audit entry; v0, v3 and none get 422; another family's child is still 404 with v2; the same id twice makes one row.
- App: step 3 sends v2, and the words come before the button; the same id on a retry, a new one after a change; answers survive Back, per child; the discard question; `stack-sim` from a link, Home and Family, with and without the pay step.

**Release order.** The API ships before the app build: an old API refuses v2. ADR 0009 gets an amendment (accept every version an installed build still shows). Release blocker 25(e), sign-off of the wording, moves to v2; a new one drops v1 once no build shows it.

**Unmeasured.** The iPhone SE fit, the swipe back between steps and the phone flows: this machine has no simulator, so the full check runs without phone flows and is not a full pass. The flows that walk sign-up are updated but unrun.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- Mockups: https://claude.ai/artifact/2KPapoqoRaua59UfNKQGG4 (owner, 2026-12-21: wording option B, Register goes straight to step 2).
- Test ids shared by the tests and the build. Kept: every `signup-*` id of step 1, `register-grade-<g>`, `register-division-<id|none>`, `register-recommended-<id>`, `register-fit-note`, `register-offrange-note`, `register-move-note`, `register-submit`, `register-error`, `banner-retry`, `discard-*`. New: `signup-step-2` and `signup-step-3` (each step's root), `signup-back`, `signup-close` (step 2), `register-other-grade` (opens the sheet; the sheet's options are `register-sheet-grade-<g>`), `register-pick-note` (several match), `register-continue`, `register-summary` (step 3, goes to step 2), `register-sharing-heading`, `register-sharing-child`, `register-sharing-guardian` (one per guardian), `register-sharing-closing`, `register-fee-note`.
- Route: `/(tabs)/kids/sign-up?c=<code>` (`src/app/(tabs)/kids/sign-up/index.tsx`). `register-grade-<g>` exists only for the three shown and a grade picked from the sheet.
- [x] Tests first (separate agent)
- [x] Domain and contract
- [x] App: flow, steps, leaving; delete the register form
- [x] Phone flows updated; ADR 0009, release blockers
- [x] Reviews, then the full check without phone flows

### Changed after approval

- Step 3's button ignores presses for 0.7 s after it appears: it sits about where Continue was, so a double tap could agree to words not yet read (security review).
- Sending gives up after 20 s with the offline banner (Back waits for the answer meanwhile); the retry keeps its id (both reviews).
- After any refusal the season is read again, so step 1 shows "Already registered" or closed (both reviews).
- Close sends only the Back and returns to Home once it has gone through; sent together, the page stayed open on the Family tab (code review).
- Another season's link opened over a sign-up with a grade picked asks "Discard changes?" first (code review; A5 did not name this case).
- `chat-next-strip.test.tsx` (035) now waits for the child's name: it failed twice in the full mobile run, never alone; not caused by this change.

### Deferred
