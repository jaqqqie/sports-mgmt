# Roadmap

What is next, in order, and what is waiting. Updated when an item starts, finishes or changes; finished items are removed (git has the history). Last updated 2026-12-20.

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

Rebuild the app to `docs/design/2026-12-connected-feel/` (read `HANDOFF.md` first). Known conflicts with the owner's notes: mockups G-1 and H-5 still show "Confirm" after an invite, and the hand-off still mentions the admin second sign-in step; both are gone. Older look decisions (Scoreboard, five tabs, the Manage tab) are superseded. One brief per slice, in order; each ends with a TestFlight build.

Before 7a: mock dark mode (not designed for G) and the screens the hand-off lacks (7c, 7g) for the owner.

- **7a Foundations:** tokens (Manrope, colours, radii, glass with a Reduce Transparency fallback), floating tab bar, sheet, per-child colour and letter, and one shared screen frame. The frame fixes two owner notes: blank space when over-scrolling, and screens opening scrolled up under the clock (every screen opens at the top).
- **7b Home and event sheet** (G-1, G-2), with schedule and chat linked.
- **7c Schedule:** the list covers a limited stretch ahead, then hands over to a full calendar (owner note). No mockup; mock first.
- **7d Chat** (G-3). Owner note: screens, chat most of all, are slow to appear on a tab switch; measure first.
- **7e Sign-up flow** (H-1, H-2).
- **7f Admin mode** (H-3, H-4, H-5): tabs Season, Sign-ups, Teams, People with an "Admin" label, replacing Manage.
- **7g The rest**, not in the hand-off, mock first: Family, child page, fees and payments, account, sign-in, the Season and People tabs.

H-6 (web) is later and not part of this.

### 8. Owner's UI polish notes

Held back by the owner until the rework is done.

### 9. Simulators back on

Repair the phone flows in one pass (about 132 assert on the old screens; see the unrun lists in `docs/release-blockers.md` rows 38 and 39). Then the leftovers of `specs/013-registration-fees`: T123 (in-app Stripe smoke test), the `fees-013-us1-connect-and-fee` flow, and a full check.

## Later, not scheduled

- Cut the phone flows to a small core set and prune tests that pin wording or layout (discussed 2026-12-20).
- Phone tests in the cloud, in parallel (EAS Workflows or Maestro Cloud); costs money (ADR 0012).
- People choose their own app colours.
- Keep phone-calendar copies in sync when events move or are cancelled (release blocker 32e).
- Payments principle to keep: charge organisations, not families; never put schedule, RSVP or chat behind a family paywall.
