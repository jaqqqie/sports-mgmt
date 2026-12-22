# 038 — Admin mode: four tabs and the Season screen (7f-1)

**Lane:** quick

## What and why

Club admins get their own mode with four tabs (Season, Sign-ups, Teams, People) in place of the Manage tab. Season (I-8) opens first and shows what needs sorting out, the fees and the set-up. Coaches get a Teams tab.

## Done when

- A1. Home has an "Admin" button for anyone with a club or league role. It swaps the bar for the admin tabs, each showing only if the role can read it: registrars and treasurers get Season and Teams. "Admin ✕" on each tab's first page returns to Home.
- A2. Season shows the season's dates and state, "To sort out", fee totals (Paid, Unpaid, Refunded, with amounts), Set-up, and club links (Admins, Activity log, All seasons). Everything Manage reaches today is still reachable.
- A3. "To sort out" lists teams with no coach, children with no team or division, divisions with no team, unanswered staff invites, and Stripe needing details. Each row opens the page that fixes it. With nothing waiting, it says so.
- A4. Fee totals show only to those who can read fees, and open Who has paid. With no fee set, a link to set one.
- A5. The season button lists every unarchived season by club, then leagues, then "New season" where allowed. The choice applies to all four tabs until the app closes. First shown: the current season, else the next, else the latest ended.
- A6. Sign-ups is today's list with Manage's search on top; Teams lists teams by division; People is today's Staff page. Sign-ups and Teams carry a count of what to sort out.
- A7. Coaches get a fifth family tab, Teams: today's My teams and team pages.
- A8. Notices, invites and links still open the right page, with working Back. A lost role leads Home.
- A9. A club with no season offers "New season". A league-only admin goes straight to the league page, with no admin tabs. Loading, failed and offline states work per section.

## Out of scope

- New looks for Sign-ups, Teams, People, Who has paid and team pages (later 7f slices). Any new permission.

## What changes

- **Data, API:** none.
- **Screens:** Manage goes. Admin pages keep their addresses; coach pages move to `/(tabs)/teams/…`. Tapping an admin tab always opens its first page.

## Where this differs from I-8

"Confirm Ashley Moore" is gone (025). Added: unanswered invites, Schedule, the club links, and the ✕.

## Not checked on a phone

About 48 phone flows touch Manage. They will be listed, not repaired (simulators are paused).

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- Mockups: https://claude.ai/artifact/Y77mHkjMHh1aJtFvnQHpNt (owner, 2026-12-21: way in A, a Teams tab for coaches, one season list; "for now, might change").
- [x] Coach pages to their own `teams` tab; notices, invites, chat links
- [x] Admin mode: bar, way in and out, chosen season
- [x] Season screen
- [x] Sign-ups, Teams, People first pages; remove Manage
- [x] Selection areas, ADR 0021 amendment, roadmap, list of unrun flows
- [x] Quick check (with pgTAP), review: seven findings, all fixed (the page and the season button could disagree; failed roles or a failed club read as "nothing to sort out" or "no season"; a long season name pushed ✕ off screen; a lost-schedule notice nobody saw)

- Tests removed with the screens they covered: `manage-root`, `manage-todo` (screen and unit), `admin-root`, `admin-league-root`; new ones: `admin-season`, `admin-mode-stack` (real router), `admin-teams-page`, `admin-sign-ups-search`, `unit/admin-mode`. Loosened: exact "under Manage" sentences (two invite screens, the chat list), the whole-tab-list checks. Coach tests now expect `/(tabs)/teams`.
- Shared parts changed and who else uses them: `TabBar` (both bars), `PageGate` (new; both stacks), `StaffPage` and `RegistrationsList` (also opened from the club and season pages; tested both ways), `LeaguePage`, `useMyTeams`, `useChatRooms`, `useRoles`, `Row` (`selected`).

### Changed after approval

- Search on Sign-ups covers the chosen season. Manage's covered every current and upcoming season of every club, and the coach's own teams.
- A second press of the current admin tab scrolls to the top on Season only.
- Set-up's Divisions and Sign-ups rows both open the season page, which holds both cards.

- The phone flows that open Manage were to be listed only. `--quick` refuses a flow that names an id the app no longer has, so their ids were moved by rule; none was run.

### Deferred

- Running and repairing those flows (release blocker 44).
