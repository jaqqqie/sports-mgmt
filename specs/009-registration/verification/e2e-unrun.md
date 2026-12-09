# 009: phone checks (release blocker 25)

| Flow | Covers | Result |
|---|---|---|
| `reg-009-us1-open-register` | Open registration with a close date, share, a parent registers from the link (grade, Recommended division, what the org sees) | pass, iPhone 15 and SE (2026-12-08) |
| `reg-009-us2-place-move` | Registrations by division; place Mia in 6th; move Leo to 5th (Outside range) | pass, iPhone 15 and SE (2026-12-08) |
| `reg-009-us3-withdraw-close` | A guardian withdraws; an admin removes a duplicate; close registration | pass, iPhone 15 and SE (2026-12-08) |
| `reg-009-nav-01-link-signed-out` | A link opened signed out: sign in, the link page, Add a child, Back to Kids | pass, iPhone 15 and SE (2026-12-08) |

## First run (2026-12-08)

Run with `scripts/verify --flows reg-009-` (iPhone 15) and `pnpm --filter @sm/e2e e2e:ios --only reg-009- --pass light-se
--all --no-retry` (SE); failing flows re-run alone. All four pass on both phones. No a11y tour covers 009. Load (1-min
average, logged each minute): 3–15 on a settled simulator, 50–238 for a few minutes after each boot; no other project
was running. Timings (SC-001, SC-002) not taken (demo basics first).

Plan assumption confirmed: a value a runner check puts in `c.env` (`REG_LINK`, in `us1`) reaches the segments after it.

App fixes (jest tests in `test/screens/registration-stack.test.tsx`):
- **After Register the parent landed on the Kids list, not the child's page with the confirmation.** The register form's
  discard guard (`usePreventRemove`, on while a grade is picked) caught the `dismissTo` Kids, and `markSaved` let it
  replay only after the `push` of the child's page had run, so the replayed pop took the child's page too. The form now
  records the registration and leaves on the next render, when the guard is off.
- **A registration link opened before sign-in left the link page with no Back.** First sign-in ended with
  `router.replace` to the Kids tab's sign-up page, which built the Kids stack without its root. Routes inside a tab are
  now opened `withAnchor` (the notifications screen's finish and the entry route's redirect), so Back reaches Kids.

Flow fixes:
- The close date's calendar opens on the season's end; the close date lies before it: new `_lib/pick-date-back.yaml`
  taps "Previous Month".
- Dialogs read title and message as one element; rows read as one label (since 010 with "· No team"; "Leo Mendes,
  Managing guardian"); the Registrations count line reads "3 registered · 3 have no team" since 010.
- Scrolling: Add a child and Withdraw sit under the tab bar until scrolled to; the division choices are below the
  grade list; See registrations and the division line are above where the flow scrolled; pages keep their scroll.

## Still open

- [ ] (a) Timings SC-001 and SC-002.
- [ ] (b) Screen-reader pass of the new and changed views (blocker 25 (b)); (f) the largest Dynamic Type.
- [ ] (c)–(e) Links in https form, the `/r` "get the app" page, the past-season read decision, `registration.sharing.v1`
  sign-off.
