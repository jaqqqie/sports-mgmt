# 004: phone checks not yet run

Simulator and Maestro runs were paused by the user on 2026-12-01. 004 merged on `VERIFY_E2E=0 scripts/verify` plus
`e2e:validate` (user decision Q1). Everything below runs **first** when runs resume; it closes release blocker 16.

## 0. Before anything

- [ ] Rebuild the iOS and Android dev clients (2026-12-06: the iOS **e2e** client was rebuilt with a fresh prebuild and the module is in; the dev clients were not rebuilt yet): 004 adds the native module `@react-native-community/datetimepicker` 9.2.1 (Expo SDK 58's pin; no config plugin).
- [ ] Confirm T070's flows exist and `pnpm --filter @sm/e2e e2e:validate` is green (they are written after PR #4 / 003 merges).

## 1. Flows (both phones; `scripts/verify --flows admin-seasons,a11y-03`)

| Flow | Covers | Result |
|---|---|---|
| `admin-seasons-us1-01-create-empty` | US1-1..5, SC-002 | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-us1-02-validation` | US1-6 | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-us1-03-status-order` | US1-7, two seasons at once | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-us2-01-copy` | US2-1..4, SC-001 | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-us3-01-edit-remove` | US3-1..3 | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-us3-02-archive-restore-delete` | US3-4, US3-5; Archive/Delete return to the org page (one org **and** two orgs) | pass, one org and two orgs, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-us3-03-conflict` | US3-6, FR-014 | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-nav-01-wizard` | step-2 Back keeps entries; Cancel discard; **Admin tab leaves without the discard dialog** | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-nav-02-removed-while-open` | removed while open → message → Kids; season deleted by a co-admin → back to the org page without a second copy of it | pass, iPhone 15 and SE (2026-12-06) |
| `admin-seasons-edge-limit` | 30 divisions | pass, iPhone 15 and SE (2026-12-06) |
| `a11y-03-seasons-tour` | SC-005, dark + largest text | dark iPhone 15: pass, screenshots reviewed (2026-12-06). Largest text on the SE: **open**, see notes |

### First run notes (2026-12-06, iPhone 15 only)

The flows were written blind; most failures were flow mistakes, fixed in the flows:
- The season page keeps its scroll position when returned to, so waits for its heading now scroll up to it; rows and
  buttons below the fold (Restore since 005/011 added cards above it) are scrolled to.
- The org Activity card lists the latest 5 entries: checks scroll the whole card into view, and older entries are read
  under See all.
- Dialogs read their title and message as one element (ConfirmDialog), so titles are matched as a prefix.
- The division form focuses its name field when the push ends; a fast tap on another field lost the typing to it.
- iOS calendar labels, "Next Month", the steppers' `-inc`/`-dec` buttons and the step-2 Back all worked as written.

App fixes: the copy preview's rows are one accessible element each (VoiceOver read name and summary as two stops, and the
row's testID carried no text), and a dialog whose title ends in `?`/`.`/`!` no longer gets a stray period in its spoken
label ("Archive Fall 2026?. It leaves…").

`us3-02` with two orgs: after Restore, Back to the org page shrinks it and XCUITest reports the season rows about half
a screen too high, so a tap aimed from them lands above the screen (the page itself is right). The flow scrolls for real
before the tap, which refreshes the frames. Both variants pass.

SE pass (2026-12-06): the same kinds of flow fixes for the smaller screen (scroll to rows, errors and buttons below the
fold; settle the division form before tapping its steppers), and the shared `_lib/mfa-after-setup.yaml` now knows the
admin notifications prompt by its heading (its "Not now" is below the fold at the largest text).

App fix from the largest-text pass: a `ListItem` trailing label (the season row's "Current", "Ended …") squeezed the
row's text into a column two letters wide; from font scale 1.3 it goes under the text (jest-covered).

Open, largest text on the SE (`a11y-03`, xxxl-se pass):
- **The iOS inline calendar is clipped on the right** (Saturday's column and the next-month arrow are cut off): §3(c)
  fails. Needs a design call (a full-width sheet at large text, or the spinner style) and a device check.
- The tour itself still stops after the calendar sheet: the wizard's late name-field focus and stale XCUITest frames move
  the form under it. Its screenshots up to the calendar were taken and reviewed.

Dark-pass screenshots (iPhone 15) reviewed by eye 2026-12-06: no clipping or contrast problems. Noted for §3(d): with no
start date chosen, the calendar opens on the phone's **UTC** day (`todayIso`), so on a US evening it preselects tomorrow.

Still open from this checklist: Android, §2 timings, §3 (a)–(d) and §4 by hand, and the two largest-text items above.

## 2. Timings (recorded pass, second run only)

- [ ] SC-001 (copy a season) and SC-002 (reach a season in two taps) into `verification/timings.md`.

## 3. Native date picker, by hand

- [ ] (a) iOS inline calendar in its sheet and the Android dialog: open, select, cancel.
- [ ] (b) VoiceOver and TalkBack read the label, the value, the "Opens a calendar" hint and the days, and can pick a day.
- [ ] (c) Largest Dynamic Type / font scale: sheet and calendar not clipped (the sheet scrolls), light and dark.
- [ ] (d) Phone set to UTC+13 and to UTC−10: the chosen calendar day is stored unchanged.
- [x] (e) `_lib/pick-date.yaml` drives the calendar (2026-12-06: it does, on iPhone 15; no text-entry alias needed); if not, switch on the e2e text-entry alias (plan R6).

## 4. Also unproven without a device

- The iOS swipe-back on wizard step 2 (plan R5; fallback `gestureEnabled: false`).
- Scroll position kept on Back to the season page (jest checks focus only).
- The division form's range steppers: the `-inc`/`-dec` buttons sit inside an `accessible` adjustable view, which XCUITest may merge into one element. If Maestro can't tap them, that's an app fix (expose the buttons, or drive the adjustable with swipe up/down), not a flow fix.
- Flow assumptions written blind (T070): iOS calendar day labels ("Tuesday, September 14") and the "Next Month" button in `_lib/pick-date.yaml`; step-2 header Back intercepted to step 1 (`nav-01`); the org list row tappable by name (`us3-02`, `ORGS=two`). `a11y-03` takes screenshots only, so review them by eye.

