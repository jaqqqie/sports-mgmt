# 008b: phone checks (release blocker 24)

| Flow | Covers | Result |
|---|---|---|
| `admin-008b-us1-league-admin` | Operator `league:invite-admin`, accept, second-step setup, the league page as Admin root, See all member organizations, Back to that row | pass, iPhone 15 and SE (2026-12-08) |
| `admin-008b-us2-dual-role` | The sectioned Admin root with League and Organizations; open each, Back to its row | pass, iPhone 15 and SE (2026-12-08) |

## First run (2026-12-08)

Run with `scripts/verify --flows admin-008-,admin-008b-` (iPhone 15) and `pnpm --filter @sm/e2e e2e:ios --only
admin-008-,admin-008b- --pass light-se --all --no-retry` (SE), with 008a's flow (blocker 23); failing flows re-run
alone. Both flows pass on both phones. No a11y tour covers 008b. Load (1-min average, logged each minute): 4–15 on a
settled simulator, 50–205 after each boot (short runs, much of them in the boot spike); no other project was running.
Timings not taken (demo basics first).

Flow fixes, no app change:
- Rows read as one label ("Carla Mendez, You", "Hill Country Youth Football and Cheer, League admin · 4 member
  organizations"), so name checks are contains-matches, and the admin rows are matched whole ("You" alone would match
  "Youth").
- League activity shows the viewer's own entry as "You joined as a league admin", as the org activity does.
- See all sits above League activity: the flow scrolls back up to it; on the SE the activity entries are below the fold
  and are scrolled to newest first.

## Still open (by hand)

- [ ] Screen-reader pass of the sectioned Admin root, the league page and its three cards, Member organizations, League
  activity, the league invitation and its already-an-admin screen: card titles read as headings, name rows as text, not
  buttons (blocker 24 (b), Principle XI).
- [ ] SC-001's step count on screen (timings later).
