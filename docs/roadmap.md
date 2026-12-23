# Roadmap

What is next, in order, and what is waiting. Updated when an item starts, finishes or changes; finished items are removed (git has the history). Last updated 2026-12-23.

## Standing decisions

- **Simulators and phone flows are paused** (owner, 2026-12-19) until the UI rework is done. The owner tests in TestFlight. Use `scripts/verify --quick` and `VERIFY_E2E=0 scripts/verify`; neither is a pass. Each piece of work lists the phone flows it did not run; they are repaired in one pass when simulators return.
- **Decisions made before TestFlight can be amended or dropped** (owner, 2026-12-19). Name the conflict once, then change the rule or ADR properly.
- **Who wins in the rework:** the owner's notes, then the functional brief in the design folder, then the mockups.

## Now

### 6. TestFlight fixes (behaviour, before the rework)

- **6a First sign-in email** — merged (`specs/024-first-sign-in-email`). The owner set the "Confirm signup" template on the hosted project on 2026-12-22. Open: `node scripts/staging/check-auth-email.mjs`, and a sign-in with a new address in TestFlight.
- **6b Accepting an invite takes effect at once** — merged (`specs/025-invite-accept-no-approval`). The hosted database has its migrations through 85 (owner, 2026-12-22). Open: a TestFlight pass.
- **6c No second sign-in for admins** — merged (`specs/026-no-second-sign-in`). Builds made before it show an error on admin pages against the new API; use a current TestFlight build.

## Next

### 7. UI rework: direction G, "Connected feel"

Rebuild the app to `docs/design/2026-12-connected-feel/` (read `HANDOFF.md` first; the I-1 to I-10 screens arrived 2026-12-21 and cover the screens the first hand-off lacked). The hand-off's "Confirm" after an invite and its admin second sign-in step are gone since 6b/6c.

I-6 Account's "Unlock with Face ID" is 001's app unlock, not the second step: it stays. Older look decisions (Scoreboard, five tabs, the Manage tab) are superseded. One brief per slice, in order; each ends with a TestFlight build.

Dark mode is not part of the rework (owner, 2026-12-21): it is a later feature.

- **7a Foundations:** tokens (Manrope, colours, radii, glass with a Reduce Transparency fallback), floating tab bar, sheet, per-child colour and letter, and one shared screen frame. The frame fixes two owner notes: blank space when over-scrolling, and screens opening scrolled up under the clock (every screen opens at the top).
- **7b Home and event sheet** (G-1, G-2), with schedule and chat linked.
- **7c Schedule** (I-1 list, I-2 month): the list covers a limited stretch ahead, then hands over to a full calendar (owner note).
- **7d Chat** (G-3). Owner note: screens, chat most of all, are slow to appear on a tab switch; measure first.
- **7f Admin mode**: 7f-1, the four tabs and I-8 Season, is merged (`specs/038-admin-mode`). 7f-2, H-3 Sign-ups with the H-4 place-a-child sheet, is merged (`specs/039-sign-ups-look`). 7f-3, the H-5 team page, is in progress (`specs/040-team-page-look`). Then the new looks: I-9 People; I-10 who has paid. The owner may still change the way in, the coach tab and the season list after using them.
- **7g The rest:** Family (I-3), child page (I-4), pay a fee (I-5), account (I-6), sign-in (I-7). Screens still not drawn reuse these parts (`HANDOFF.md` lists them).

H-6 (web) is later and not part of this.

### 8. Owner's UI polish notes

Held back by the owner until the rework is done.

### 9. Simulators back on

Done 2026-12-22 on the Mac (`docs/release-blockers.md` rows 43–46): the suite was pruned to 77 flows and all pass on the iPhone 15. Left: the largest-text and iPad passes, and `specs/013-registration-fees` T123 (in-app Stripe smoke test). Phone runs happen on the Mac only: work moved back to the Linux server on 2026-12-22, which has no simulator, so a change made there lists the flows it could not run in `docs/release-blockers.md`, to run on the Mac later.

### 10. Registration, end to end (owner, 2026-12-22)

Registration is the first big buy-in: league setup, the parent's sign-up and payment must all work without friction. **Read `docs/registration-plan.md` first**: the owner's 44-item checklist and what is decided.

The shared design is approved (`specs/045-registration-design`): the plan file's "The shared design" has the owner's decisions, where each item lives, who sees it, and the mockups.

Slices, in order, each on the full lane in its own session: 10a find a club; 10b the form; 10b-2 the coach's emergency page; 10c signed waivers; 10d places and waitlist; 10e extras, sibling discount and two payments; 10f documents and photo. 10a is merged (PR #80, `specs/046-find-a-club`). 10b (`specs/047-sign-up-questions`) and 10b-2 (`specs/048-coach-emergency-page`) are merged; iPhone checks: row 52. **In progress: 10c** (`specs/049-signed-waivers`). Legal questions don't block: build on researched assumptions; counsel reviews before go-live (row 51).

## Later, not scheduled

- Dark mode (not designed for direction G; owner, 2026-12-21).
- A coach's own team events on Home: Home reads children's teams only (`app.my_family_events`), so a coach with no child sees "Nothing scheduled" there and finds their team under Teams (owner, 2026-12-22; a database access change, full lane).
- Cut the phone flows to a small core set and prune tests that pin wording or layout (discussed 2026-12-20).
- Phone tests in the cloud, in parallel (EAS Workflows or Maestro Cloud); costs money (ADR 0012).
- People choose their own app colours.
- Keep phone-calendar copies in sync when events move or are cancelled (release blocker 32e).
- Payments principle to keep: charge organisations, not families; never put schedule, RSVP or chat behind a family paywall.
