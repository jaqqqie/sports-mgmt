# Tasks: UI building blocks (UI redo, slice a)

**Input**: [spec.md](spec.md), [plan.md](plan.md) (D1–D8). One user story (US1). Component tests: jest-expo in
`apps/mobile/test`. Phone tests: unchanged except T024.

## Phase 1: Tests first (tester, write mode)

- [x] T001 [US1] `apps/mobile/test/ui/icon.test.tsx`: every name in the icon list renders; hidden from accessibility
  without `label`, labelled with it; size and colour from the theme. Proves `react-native-svg` under jest-expo (D1).
- [x] T002 [P] [US1] `test/ui/row.test.tsx`: Row parts (title, subtitle, eyebrow, leading, trailing, status, chevron,
  children); button role and 44pt target with `onPress`, no role without; default label "title, subtitle", caller label
  wins; status hidden from accessibility; trailing/status under the title at `fontScale` 1.3 and at LARGEST_TEXT; text
  `maxFontSizeMultiplier` 2; `expectAccessible` in all variants. FR-001, FR-002.
- [x] T003 [P] [US1] `test/ui/status-label.test.tsx`: five tones render the word; theme test (`packages/theme/test`):
  the ten roles exist in light and dark and each `onStatusX`/`statusX` pair is in `contrastPairs` and passes; tones
  differ in lightness (relative luminance of tints differs pairwise by ≥ 0.02, or text colours do). FR-003.
- [x] T004 [P] [US1] `test/ui/placeholder-empty-error.test.tsx`: Placeholder (rows n, card; one "Loading" label, live
  region, shapes hidden); EmptyState (title carries the test id, body, action); ErrorBox via `LoadError` (offline,
  generic, rate-limited messages; 404 renders nothing; ids `banner`/`banner-retry`; "Try again" refetches). FR-004–FR-006.
- [x] T005 [P] [US1] `test/screens/loading-states.test.tsx`: table over the screens of T013/T018 (each: route or
  component, its fake-API call, its list test id): first response held → "Loading" shown, no `*-empty`, no blank list;
  released → rows. Plus `test/ui/no-old-rows.test.ts`: no file under `src/` imports `ListItem` or `PressableRow`.
  SC-001, SC-002.
- [x] T006 [US1] Mark T001–T005 `TEMPORARY (stage 4 → 6)` out of jest's run and tsc (`jest.config.js`
  `testPathIgnorePatterns`, `tsconfig.json` exclude) and confirm each fails for the right reason (missing module or
  export, or a screen still blank / old import present).

## Phase 2: Implementation

Lane L1, blocks (`packages/theme`, `apps/mobile/src/ui/**`, `src/features/common/errors.tsx`, `apps/mobile/package.json`,
`jest.config.js`, their tests):
- [x] T007 [US1] `npx expo install react-native-svg`; `Icon.tsx` + `icons.ts` (D1, names in plan); un-exclude T001.
  Stop and report if jest-expo can't render it without more than a `transformIgnorePatterns` entry.
- [x] T008 [US1] Theme: ten status roles, light from plan D3, dark chosen to pass; `contrastPairs`; theme test.
- [x] T009 [US1] `Row.tsx` (D2), `StatusLabel.tsx` (D3), `Placeholder.tsx` (D4), `EmptyState.tsx` (D5),
  `ErrorBox.tsx` (D6); export from `src/ui/index.ts`; `IconButton` draws from `Icon`; un-exclude T002–T004.
- [x] T010 [US1] `LoadError` renders `ErrorBox`; update the component tests that pin "Retry" on a load error.
- [x] T011 [US1] ADR `docs/adr/0020-icon-source.md` (D1).
- [x] T012 [US1] Hand-off: create `specs/014-ui-building-blocks/.l1-done` as the last step (L2 and L3 wait for it).

Lane L2, admin side (`src/app/(tabs)/admin/**`, `src/features/{admin,seasons,teams,staff,registration,rosters}/**`,
their screen tests), after T012:
- [x] T013 [US1] Rows: every `ListItem`/`PressableRow` in the lane's folders → `Row`, labels and ids unchanged.
- [x] T014 [US1] Status labels: season status, registration status, invite pending (D3; row labels keep the strings
  the flows match, e.g. "Ashley Moore · Head coach · invite pending").
- [x] T015 [US1] Placeholders on the lane's blank-while-loading screens (admin index's `return null` included; Staff,
  SeasonPage, DivisionPage, ArchivedSeasons, ArchivedTeams, Registrations, org/league activity, Season schedule).
- [x] T016 [US1] EmptyState on the lane's empty states with the plan's wording table (rows marked "+ body").
- [x] T017 [US1] Update the lane's screen tests that pin the old look ("›", "Retry", eyebrow layout); list each.

Lane L3, family side (`src/app/(tabs)/{kids,activity,account,chat,teams}/**`, `src/app/index.tsx`,
`src/features/{children,guardians,coach,chat,schedules}/**`, their screen tests), after T012:
- [x] T018 [US1] Rows (incl. the three `PressableRow` users: EventRow, ChatRoomRowView, TeamChatRow); Urgent as a
  warning label (`notice-urgent-<id>` kept); Activity's dot → "New" (label keeps "Unread."); muted room 🔕 → "Muted"
  label (`chat-row-muted-<id>` kept).
- [x] T019 [US1] Placeholders on Kids, Activity, Chat list, My Teams, Team schedule, child activity, schedule cards
  (`ScheduleCard`/`SeasonScheduleCard`: show the placeholder while pending, `LoadError` only on error).
- [x] T020 [US1] EmptyState with the wording table; Kids' own error text → `LoadError`.
- [x] T021 [US1] Update the lane's screen tests; list each.
- [x] T022 [US1] After L2 reports: delete `ListItem.tsx` and `PressableRow.tsx`, drop their exports and tests
  (`avatar-list-dialog.test.tsx` ListItem cases move to `row.test.tsx`); un-exclude T005.

Orchestrator:
- [x] T023 `.claude/agents/tester.md`: phone tests only for multi-screen journeys or real-device needs; screen details
  in component tests (FR-009).
- [x] T024 (Done: no flow matches "Retry"; the one mention was `e2e/flows/TESTIDS.md`, updated.) The one flow that matches "Retry" → "Try again" (with L1).

## Phase 3: Verify and review

- [x] T025 `scripts/verify --quick` green; reviews in parallel (security-reviewer, principal-engineer), converge,
  tester audit; one fix round.
- [x] T026 Screenshots from this branch's build: Kids loading/empty/rows, an admin season list with status labels,
  chat list with Muted, at default and largest text on iPhone SE; look before the reviewers' results are acted on.
- [x] T027 One PR check (`scripts/verify`; shared code: about 3.5 h, holding the simulator). Load checked first; ask
  the owner for a slot. Timing failures: re-run only the failing flows.

## Dependencies

T001–T005 → T006 → L1 (T007 first, then T008–T011) → T012 → L2 ∥ L3 → T022 → T025 → T026 → T027. T023, T024 any time.

## Pins to give the lanes (stage 3 greps)

- `test/ui/avatar-list-dialog.test.tsx` pins ListItem (T022).
- About 27 component-test files mention "Retry"; no flow does (TESTIDS.md only) (T010, T017, T021, T024).
- Flows match row labels by regex (`org-season-row` + "Fall Cheer.*Current.*", `division-team-row`,
  "… · invite pending", "Urgent", "Urgent: it's within 24 hours"): labels must stay byte-identical.
- 6 `below:` matchers in `admin-seasons-us1-03-status-order.yaml` read row order: order unchanged.
- `Banner` keeps `banner`/`banner-retry` ids for the 8 flows that use them.
