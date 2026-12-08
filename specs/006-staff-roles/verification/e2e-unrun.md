# 006: phone checks not yet run

The user paused simulator and Maestro runs on 2026-12-01. 006 merges on `VERIFY_E2E=0 scripts/verify` plus `e2e:validate` (user decision Q1, plan gate 2026-12-02). When runs resume, do everything below after release blockers 16 (004) and 17 (005). Finishing it closes release blocker 18.

## 0. Before anything

- [x] Release blockers 16 and 17 first. 006 adds no native module.
- [x] `pnpm --filter @sm/e2e e2e:validate` passes.

## 1. Flows (both phones; `scripts/verify --flows admin-staff,coach-,a11y-05,admin-teams`)

| Flow | Covers | Result |
|---|---|---|
| `admin-staff-us1-01-invite-coach` | US1-1..7: invite from the team page, accept, confirm; SC-001 (timed) | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-us1-02-head-taken` | US1-4 head slot held; FR-014 confirm as assistant | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-us2-01-assign` | US2-1, US2-2 assign existing staff; SC-002 (timed) | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-us2-02-swap-remove` | US2-3, US2-4 swap head and assistant; remove from a team | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-us2-03-remove-from-staff` | US2-5, US2-6 remove from staff; access ends on a signed-in phone | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-us4-01-staff-page` | US4-1..4 Staff row, By role / By team, Teams without a coach | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-edge-delete-refused` | Deleting a team with coaches is refused | pass, iPhone 15 and SE (2026-12-08) |
| `admin-staff-nav-01-gone` | Team removed while open; coach's last team ends | pass, iPhone 15 and SE (2026-12-08) |
| `coach-us3-01-teams-tab` | US3-1..3 Teams tab, read-only team page; SC-003 (timed) | pass, iPhone 15 and SE (2026-12-08) |
| `coach-us3-02-step-down` | US3-4 step down; "not on a team right now" | pass, iPhone 15 and SE (2026-12-08) |
| `coach-notices-01` | FR-025 staff notices; consent asked right after Accept (D19) | pass, iPhone 15 and SE (2026-12-08) |
| `a11y-05-staff-tour` | SC-008 automated part (dark, largest text) | pass dark; largest text on SE open (2026-12-08) |
| `admin-teams-us2-01-edit-move` (changed) | 005 flow through the new team page; the "Moved …" notice on the team page (D-I1) | pass, both phones (blocker 17, 2026-12-08) |
| `admin-teams-us2-02-archive-restore-delete` (changed) | Archive returns to the team page; Delete returns to the division page | pass, both phones (blocker 17, 2026-12-08) |
| `admin-teams-us2-03-conflict` (changed) | New tap path | pass, both phones (blocker 17, 2026-12-08) |
| `admin-teams-us4-01-copy` (changed) | New tap path | pass, both phones (blocker 17, 2026-12-08) |
| `admin-teams-edge-limit` (changed) | New tap path | pass, both phones (blocker 17, 2026-12-08) |
| `admin-teams-nav-01-removed-while-open` (changed) | New tap path | pass, both phones (blocker 17, 2026-12-08) |
| `a11y-04-teams-tour` (changed) | Team page included | pass dark; largest text open (blocker 17) |

Things the flows check that jest can't prove:
- the real expo-router stack after `dismissTo` (the review round added a POP_TO simulation in `test/stack-sim.ts`, but only a device run confirms it);
- the scroll offset restored on Back (jest pins the same node, no `scrollTo`, and focus on the opener);
- the first re-tap of Teams popping to its root (react-navigation's default behaviour).

### First run notes (2026-12-08, release blocker 18)

Run with `scripts/verify --flows admin-staff-us,admin-staff-edge,admin-staff-nav,coach-us3,coach-notices` (iPhone 15),
`pnpm --filter @sm/e2e e2e:ios --only <same> --pass light-se --all --no-retry` (SE) and `--only a11y-05 --pass
dark-iphone15` / `xxxl-se`, one pass per call; failing flows re-run alone. All 11 flows pass on both phones;
`a11y-05-staff-tour` passes on the dark pass (screenshots reviewed). The seven changed `admin-teams-*`/`a11y-04` flows
were not re-run: they passed on both phones in blocker 17 (2026-12-08) and no fix here touched them. Load (1-min average,
logged each minute): 3–15 while flows ran on a settled simulator, 50–236 for 3–6 minutes after each simulator boot; no
other project was running. Timings not taken (demo basics first).

Flow and runner fixes (most are the same drift 005's flows had, from 007–012 changing the screens):
- `_lib/open-team.yaml` matches the team row with `(, .*)?` (010 added ", N players").
- Pages keep their scroll: waits for a heading after Back scroll up to it; so do the Staff page's notice and the invite
  sub-flow's name field (step 2 is scrolled down to the team options first).
- 007 put the Registrars and Treasurers cards above Coaches: the flows scroll to staff rows, the By team headings, the
  invite row and the org Activity entries (newest first, so scrolled to in that order); and to Edit team under the
  Coaches, Schedule, Chat and Roster cards.
- The invite row reads "Ashley Moore · invite pending, 3rd–4th White · Head coach": matched with `.*` around the team.
- The sheet's conflict sentence is text inside `staff-sheet-conflict`, not the box's label: matched as text.
- After Accept the coach sits on the waiting screen, which covers the tabs: `us1-01` taps Done before signing out.
- `a11y-05`: Back from invite step 2 goes to step 1 with no discard dialog (the draft is kept), so one Back, not two.
- Runner: `us1-01`'s seed made Ashley the phone's coach before creating her. `us1-02` made Ray head of 3rd–4th White
  through the API while Ashley's accepted invite held the slot, which the API refuses (409 `position_taken`, by design:
  an open head invite holds the slot, US1-4); the harness now plants him directly (`plantHead`), as pgTAP 069 does, to
  reach FR-014's confirm-as-assistant.

App fixes (jest tests in `test/screens/notice-detail.test.tsx` and `test/screens/staff-page.test.tsx`):
- **Open team / Open my teams on a coach's notice did nothing.** They called `router.dismissTo` into the Teams tab from
  Activity; the tab navigator has no `POP_TO`, so the action went unhandled. They now `navigate` (with `withAnchor`, so
  the Teams root sits under a team page when Teams was never opened) and, for Open my teams, `dismissAll` after it.
  `test/stack-sim.ts`'s `crossTab` model had assumed the push; it now leaves the other tab's stack alone until a
  `navigate`/`push` switches to it. Other cross-tab `dismissTo` calls remain (chat `lostAccess` to Activity, schedules
  `lostAccess` to Kids): check them in blockers 27 and 28.
- **Invite staff from the Staff page listed no teams** until the admin tapped the season: the Staff page now passes
  the season it shows, as step 1 already forwards to step 2.

**Open: `a11y-05-staff-tour` at the largest text on the SE** (user decision 2026-12-08: record it open, as 004's a11y-03
and 005's a11y-04). Rows and buttons grow so tall that a fast scroll passes Add a coach and a tap on By team lands at
the tab bar's edge with its sections below the fold; the best run reached the team page, the last stopped at By team.

## 2. Timings (recorded pass, second run only)

- [ ] Record these in `verification/timings.md`:
  - SC-001: invite a new coach from the team page to the share sheet in under 45 s.
  - SC-002: put existing staff on a team in under 15 s.
  - SC-003: two taps to a coach's team.

## 3. By hand

- [ ] Five tabs (Kids, Teams, Activity, Account, Admin) on an iPhone SE at the largest text size (SI-15, risk R4).
- [ ] Screen-reader pass (SC-008, Principle XI), VoiceOver and TalkBack, on these screens:
  - the Staff page and the staff member page;
  - Invite steps 1 and 2;
  - the acceptance and confirm screens for a coach;
  - the team page, picker and coach sheet;
  - the Teams tab, the coach team page, and the alerts prompt.
- [ ] Focus returns:
  - to the coach row after the sheet;
  - to the Coaches card after the picker;
  - to the team row on Teams;
  - to the opener after an invite (from the Staff page and from the team page).
- [ ] After the last step-down, the Teams tab disappears on the next app focus and the coach lands on Kids.
- [ ] On a real device with push, each of the six staff pushes arrives with only its fixed text and opens its notice. Simulators can't receive remote push.
- [ ] Invite step 2: Back to step 1 keeps what was typed, and Cancel asks "Discard this invite?".
