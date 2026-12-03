# 006: phone checks not yet run

The user paused simulator and Maestro runs on 2026-12-01. 006 merges on `VERIFY_E2E=0 scripts/verify` plus `e2e:validate` (user decision Q1, plan gate 2026-12-02). When runs resume, do everything below after release blockers 16 (004) and 17 (005). Finishing it closes release blocker 18.

## 0. Before anything

- [ ] Release blockers 16 and 17 first. 006 adds no native module.
- [ ] `pnpm --filter @sm/e2e e2e:validate` passes.

## 1. Flows (both phones; `scripts/verify --flows admin-staff,coach-,a11y-05,admin-teams`)

| Flow | Covers | Result |
|---|---|---|
| `admin-staff-us1-01-invite-coach` | US1-1..7: invite from the team page, accept, confirm; SC-001 (timed) | |
| `admin-staff-us1-02-head-taken` | US1-4 head slot held; FR-014 confirm as assistant | |
| `admin-staff-us2-01-assign` | US2-1, US2-2 assign existing staff; SC-002 (timed) | |
| `admin-staff-us2-02-swap-remove` | US2-3, US2-4 swap head and assistant; remove from a team | |
| `admin-staff-us2-03-remove-from-staff` | US2-5, US2-6 remove from staff; access ends on a signed-in phone | |
| `admin-staff-us4-01-staff-page` | US4-1..4 Staff row, By role / By team, Teams without a coach | |
| `admin-staff-edge-delete-refused` | Deleting a team with coaches is refused | |
| `admin-staff-nav-01-gone` | Team removed while open; coach's last team ends | |
| `coach-us3-01-teams-tab` | US3-1..3 Teams tab, read-only team page; SC-003 (timed) | |
| `coach-us3-02-step-down` | US3-4 step down; "not on a team right now" | |
| `coach-notices-01` | FR-025 staff notices; consent asked right after Accept (D19) | |
| `a11y-05-staff-tour` | SC-008 automated part (dark, largest text) | |
| `admin-teams-us2-01-edit-move` (changed) | 005 flow through the new team page; the "Moved …" notice on the team page (D-I1) | |
| `admin-teams-us2-02-archive-restore-delete` (changed) | Archive returns to the team page; Delete returns to the division page | |
| `admin-teams-us2-03-conflict` (changed) | New tap path | |
| `admin-teams-us4-01-copy` (changed) | New tap path | |
| `admin-teams-edge-limit` (changed) | New tap path | |
| `admin-teams-nav-01-removed-while-open` (changed) | New tap path | |
| `a11y-04-teams-tour` (changed) | Team page included | |

Things the flows check that jest can't prove:
- the real expo-router stack after `dismissTo` (the review round added a POP_TO simulation in `test/stack-sim.ts`, but only a device run confirms it);
- the scroll offset restored on Back (jest pins the same node, no `scrollTo`, and focus on the opener);
- the first re-tap of Teams popping to its root (react-navigation's default behaviour).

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
