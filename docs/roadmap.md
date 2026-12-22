# Roadmap

What is next, in order, and what is waiting. Updated when an item starts, finishes or changes; finished items are removed (git has the history). Last updated 2026-12-21.

## Standing decisions

- **Simulators and phone flows are paused** (owner, 2026-12-19) until the UI rework is done. The owner tests in TestFlight. Use `scripts/verify --quick` and `VERIFY_E2E=0 scripts/verify`; neither is a pass. Each piece of work lists the phone flows it did not run; they are repaired in one pass when simulators return.
- **Decisions made before TestFlight can be amended or dropped** (owner, 2026-12-19). Name the conflict once, then change the rule or ADR properly.
- **Who wins in the rework:** the owner's notes, then the functional brief in the design folder, then the mockups.

## Now

### 6. TestFlight fixes (behaviour, before the rework)

- **6a First sign-in email** — merged (`specs/024-first-sign-in-email`). Owner steps open: paste `supabase/templates/magic_link.html` (subject "Your sign-in code") into "Confirm signup" on staging; run `node scripts/staging/check-auth-email.mjs`; sign in with a new address in TestFlight.
- **6b Accepting an invite takes effect at once** — merged (`specs/025-invite-accept-no-approval`). Owner steps open: deploy the staging API and a new TestFlight build together; confirm migration 81 on the hosted database; TestFlight pass.
- **6c No second sign-in for admins** — in progress (`specs/026-no-second-sign-in`). Owner steps after merge: deploy the staging API and a new TestFlight build **together** (builds made before 026 read `GET /v1/mfa`, which is gone, so their admin pages show an error against the new API; a new native build is needed anyway, the passkey library left). An admin goes straight to the admin screens. Full lane (sign-in is a risky area). First step: amend `docs/rules.md` "Admin authentication", which still requires multi-factor sign-in for org admins and treasurers; the owner approved dropping it. Then `specs/002-org-admin-mfa`, ADRs 0004 and 0010 and release blockers 7, 9 and 14 change. The app's passkey prompt on staging goes away with this.

## Next

### 7. UI rework: direction G, "Connected feel"

Rebuild the app to `docs/design/2026-12-connected-feel/` (read `HANDOFF.md` first; the I-1 to I-10 screens arrived 2026-12-21 and cover the screens the first hand-off lacked). Known conflicts with the owner's notes, all gone since 6b/6c:

- "Confirm" after an invite: G-1, H-5, I-3 Family ("Confirm Elena Ortega", "1 to confirm"), I-4 Child (the guardians card), I-8 Season ("Confirm Ashley Moore").
- The admin second sign-in step: `HANDOFF.md` ("How the screens connect") still says it comes before admin mode opens.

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

Phone runs are still off. They come back soon, once a different project has finished its runs (owner, 2026-12-21).

Repair the phone flows in one pass (about 132 assert on the old screens; see the unrun lists in `docs/release-blockers.md` rows 38 and 39). Then the leftovers of `specs/013-registration-fees`: T123 (in-app Stripe smoke test), the `fees-013-us1-connect-and-fee` flow, and a full check.

## Later, not scheduled

- Dark mode (not designed for direction G; owner, 2026-12-21).
- A coach's own team events on Home: Home reads children's teams only (`app.my_family_events`), so a coach with no child sees "Nothing scheduled" there and finds their team under Teams (owner, 2026-12-22; a database access change, full lane).
- Cut the phone flows to a small core set and prune tests that pin wording or layout (discussed 2026-12-20).
- Phone tests in the cloud, in parallel (EAS Workflows or Maestro Cloud); costs money (ADR 0012).
- People choose their own app colours.
- Keep phone-calendar copies in sync when events move or are cancelled (release blocker 32e).
- Payments principle to keep: charge organisations, not families; never put schedule, RSVP or chat behind a family paywall.
