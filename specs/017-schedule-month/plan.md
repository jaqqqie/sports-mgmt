# Implementation Plan: Schedule Month view, child filter, add to phone calendar (UI redo, slice b3)

**Branch**: `017-schedule-month` (stacked on `016-needs-you`) | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md) | **Plan auto-approved (owner's overnight rule)**

## Summary

The Schedule tab gains a List / Month switch and child chips that filter both modes. Month is a grid of the shown month with dots, ‹ ›, and the chosen day's events under it. Both modes read today's family read (`GET /v1/family/events`) through the shared cache; Month pages until the month's end (research R1). US1 is mobile only, no server change, no new dependency.

US2 ("Add these to my phone's calendar") sits in its own last two phases: Phase 6 adds `startsAt`/`endsAt` to `FamilyEvent` (API query only, no migration); Phase 7 adds `expo-calendar` (**needs a new dev build** for every phone test) and the ADR. Both can be skipped together; then the spec's US2 moves to "Out of scope" with the date.

## Technical Context

**Language/Version**: TypeScript ~6.0. **Primary Dependencies**: Expo SDK 58, Expo Router 58.0.33, React Native 0.88, TanStack Query, zod; Phase 7 only: `expo-calendar` ~58.0.8 (new).
**Storage**: no schema change. Phase 7: one per-adult Keychain entry (`ADULT_KEYS.calendarAdded`).
**Testing**: jest-expo component tests and stack simulation; Phase 6: the API integration test; one Maestro journey.
**Constraints**: theme roles only; 2× cap on grid and rows; no `Intl` (dates from `@sm/domain`); no phone-side time-zone math (ADR 0013).
**Scale/Scope**: 1 screen changed (Schedule), ~6 new files in `features/home`, 2 test files changed, 2 new test files, 1 new flow, 1 flow extended.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I Tenant isolation | No new read in US1. Phase 6 adds two derived columns to an existing definer-backed read; its isolation tests (pgTAP `101_family_events.sql`, integration `family-events.test.ts`) are unchanged and still prove family B sees none of A's events. |
| II Data minimization | No new server data. Phase 7 stores event ids only on the phone; the calendar copy holds team, event title, place, times and the adult's own children's display names, which the adult already sees (spec Key Entities). |
| IX No child data to third parties | Phase 7 writes to the phone's own calendar at the adult's request; the calendar may sync to the adult's calendar account. The ADR draft names exactly what is written and why (Principle IX check). No server sends anything new anywhere. |
| XI Accessibility | Switch buttons and chips expose `selected`; day cells are buttons with full spoken dates and counts; dots differ by shape; 2× cap; `expectAccessible` light/dark/iPad/largest; VoiceOver pass recorded at stage 6 (release-blocker line). |
| XIII Mobile-first | Phone only. |
| III, IV, V, VI, VII, VIII, X, XII | Not touched. |

No violations.

## Decisions

| # | Decision | Why (one line) |
|---|---|---|
| D1 | *Decided overnight:* reuse the family read for Month, paging to the month's end | ≤3 requests per season on the shared cache (research R1); a new read costs a migration, pins and a second cache |
| D2 | *Decided overnight:* ‹ disabled on today's month; › up to 12 months on | the read holds only events not ended (015 kept past events off this tab) |
| D3 | *Decided overnight:* switch and chips are today's `FilterButton` (`apps/mobile/src/ui/FilterButton.tsx`), no new `ui/` block | `ui/**` is a `shared` area (any change runs every flow); FilterButton already exposes `selected` and fills the chosen one |
| D4 | *Decided overnight:* mode, chip, month and day live in one `useScheduleView()` state hook in the Schedule root, not in the URL or storage | survives Back and tab switches (root stays mounted); a restart starts at List/All, which is fine |
| D5 | *Decided overnight:* a chosen chip opens the event page for that child (`eventTarget(e, "schedule", childId)`) | the page then names the child the parent picked |
| D6 | *Decided overnight:* chips from `GET /v1/children` (`queryKeys.children`), not from the events' `children` | a child with no events still gets a chip, in the Family list's order |
| D7 | *Decided overnight:* US2 via `expo-calendar` write-only, in Phases 6–7, skippable | `.ics` + share sheet isn't reliable on iOS (research R2); a subscription feed is a capability URL with children's names |
| D8 | *Decided overnight:* `endsAt` = `starts_at + (end_time - start_time)` in the API query | no function signature change; end > start is a table constraint (research R2). *Known limit (review 2026-12-12):* on a clock-change night an event spanning 2 AM ends an hour off the stored `ends_at` (e.g. Mar 14, 2027, 1:00-3:00 AM: stored 08:00Z, computed 09:00Z); returning `ends_at` from `app.my_family_events` needs a migration and is left for when it matters |
| D9 | *Decided overnight:* new journey named `home-017-01-month-day-event` (MAIN prefix `home-`), not added to `PENDING` | `e2e/test/select.test.ts` asserts `PENDING` is empty; the flow runs with `--flows` before commit; its SE run is a release-blocker line |

## Reconciled with 016 (b2, commit b987b88), 2026-12-12

The drafts were written on `main` (707df58). Read again on `origin/016-needs-you`:
- `features/home/wording.ts` gained `NEEDS`; this slice appends `SCHEDULE_VIEW` after it. `familyApi.ts` gained `needsYou()`; unchanged here.
- `apps/api/src/db/queries/family.ts` gained the needs-you reads (016); Phase 6 edits only `familyEvents` in that file.
- `test/fake-api/family-events.ts` `FamilyWorld` gained `needsYou`; Phase 6 adds `startsAt`/`endsAt` to the rows, appended.
- `ui/Row.tsx` exports `ROW_MAX_FONT_SCALE` (2) since 016: the grid's day numbers use it for their 2× cap.
- `e2e/runner/plans.ts` registers `PLANS_016`; `PLANS_017` is appended after it. `docs/release-blockers.md` row 31 is 016's; 017's is row 32.
- Next free ADR number on every branch: 0022 (Phase 7).
- Nothing in 016 reads or writes the Schedule tab, `useFamilyEvents` or `openEvent.ts`.

## Decided overnight while building (2026-12-12)

- **D10** One `SectionList` serves both modes: its header (heading, switch, chips and, in Month, the ‹ title › bar and the grid) stays mounted
  across a mode, chip, month or day change, so focus stays on the pressed control with no focus code (spec contract); in Month the
  list's one section is the chosen day. Consequence: switching back to List does not restore List's own scroll offset (the one list keeps
  whatever offset it has); spec US1 AS-8 is narrowed to "the chip choice stays". Keeping two lists mounted (one hidden) was rejected:
  hidden rows would stay in the screen reader's and the tests' tree.
- **D11** The children read (`queryKeys.children`) is now asked on every Schedule open (chips need it), not only when no event came back;
  "No children yet" is decided from it as before.
- **D12** The stack-simulation file needs no new case: an event opened from a Month day is the same route (`/(tabs)/schedule/kids/…/events/…`)
  as one opened from List, whose exits S1 and S2 already prove; `schedule-month.test.tsx` pins that href and that the root keeps Month,
  the month and the day on return (T006 changed accordingly).

- **D13** (Phase 7) The calendar control is an outline `Button` (variant `secondary`), not a text link: `ui/` has no link block, and adding
  one is a `shared` change that runs every phone flow. It is still the area's only non-filled control besides the chips.
- **D14** (Phase 7) A failed write shows "Couldn't add the events. Try again." (not in the spec); the ids written before the failure are
  already remembered, so a retry never duplicates. Writes use `getDefaultCalendarSync().createEvent` (Calendar "Next" API; iOS 17+ write-only
  hands out a virtual default calendar), so nothing is read from the phone's calendars.
- **D15** (Phase 7) US2 tests: `unit/phone-calendar.test.ts` (expo-calendar faked) and `screens/schedule-calendar.test.tsx` (`phoneCalendar`
  faked) were written right after the code, in the same sitting, not before it.

- **D16** (Phase 7 review) The button shows only on iOS 17+ (`calendarSupported()`), and in Month only once the month is whole; a page
  that fails while "Getting events…" ends with the failed line; reading every page and finding nothing says "Nothing to add: every event is
  cancelled or over."; the added ids are saved once per add (in `finally`), not after each event.

## Project Structure

### Documentation (this feature)

```text
specs/017-schedule-month/
├── spec.md  plan.md  research.md  tasks.md
(ADR: docs/adr/0022-phone-calendar-write-only.md, Phase 7)
```

### Source Code

```text
apps/mobile/src/features/home/
├── ScheduleList.tsx          # becomes the List body; the screen shell moves to ScheduleScreen
├── ScheduleScreen.tsx        # NEW: heading, ModeSwitch, ChildChips, List or Month, calendar link (Phase 7)
├── useScheduleView.ts        # NEW: { mode, childId, month, day } state + setters (D4)
├── ChildChips.tsx            # NEW: All + one FilterButton per child (FR-002)
├── MonthView.tsx             # NEW: header (‹ title ›), MonthGrid, day list (FR-003, FR-004)
├── MonthGrid.tsx             # NEW: 7-column grid, cells, dots (R3)
├── month.ts                  # NEW: pure helpers: monthTitle, monthDays, addMonths, firstEventDay, dayCellLabel
├── useFamilyEvents.ts        # + `fillThrough?: string` (R1 stop rule)
├── openEvent.ts              # + optional childId (D5)
├── wording.ts                # + SCHEDULE_VIEW strings (below)
├── phoneCalendar.ts          # Phase 7 NEW: the only importer of expo-calendar
└── AddToCalendar.tsx         # Phase 7 NEW: link, ConfirmDialog, result line
apps/mobile/src/app/(tabs)/schedule/index.tsx   # renders ScheduleScreen
apps/mobile/src/auth/secure-storage.ts           # Phase 7: ADULT_KEYS.calendarAdded
apps/mobile/app.config.ts, apps/mobile/package.json, pnpm-lock.yaml   # Phase 7: expo-calendar + plugin
apps/mobile/test/fake-api/mocks/                 # Phase 7: expo-calendar jest double (see T030)
packages/contracts/src/api/schedules.ts          # Phase 6: FamilyEvent + startsAt, endsAt
apps/api/src/db/queries/family.ts                # Phase 6: select starts_at, ends (D8)
```

No `areas.ts` change for US1: every new file is under `apps/mobile/src/features/home/**` (area `home`). Phase 7's `app.config.ts`, `package.json` and the lockfile are already mapped (`shared`), and `auth/**` is `auth`.

## Wording (new strings; everything else is today's)

| Where | Text |
|---|---|
| Switch | `"List"`, `"Month"` |
| Chips | `"All"`, then each child's display name (`preferredName ?? firstName`); on a clash `"<firstName> <lastName>"` |
| Month title | `"December 2026"` (full month name from a `MONTHS_LONG` table in `month.ts`; no `Intl`) |
| ‹ › spoken | `"Previous month"`, `"Next month"` |
| Weekday letters | `S M T W T F S` (hidden from accessibility; each cell says its own weekday) |
| Day cell spoken | `"Saturday, December 19, 2 events"`, `"…, 1 event"`, `"…, no events"`, `"…, 1 event, all cancelled"`, plus "today" for today: `"Saturday, December 12, today, 2 events"` |
| Day list empty | `"Nothing on this day"`; whole month: `"Nothing scheduled this month"` |
| Month announced | the month title |
| Calendar link (Phase 7) | `"Add these to my phone's calendar"`; while paging `"Getting events…"` |
| Question | title `"Add 14 events to your phone's calendar?"` / `"Add 1 event …"`; body `"Changes made later won't update your calendar."`; buttons `"Add"`, `"Cancel"` |
| Result | `"14 events added"`, `"1 event added"`, `"3 events added · 11 were already there"`, `"All 14 were already there"` |
| Denied | `"Calendar access is off. Turn it on in Settings to add events."`, button `"Open Settings"` |
| Event written | title `"<team> · <eventTitle(e)>"`; location `e.location`; notes `"<listAnd(children names)> · from the Sports app"` |

## Test ids (new)

`schedule-mode-list`, `schedule-mode-month`, `schedule-chip-all`, `schedule-chip-<childId>`, `schedule-month`, `schedule-month-title`, `schedule-month-prev`, `schedule-month-next`, `schedule-month-day-<yyyy-mm-dd>`, `schedule-month-dot-<yyyy-mm-dd>` (hidden from accessibility), `schedule-month-day-heading`, `schedule-month-row-<eventId>`, `schedule-month-empty`; Phase 7: `schedule-add-calendar`, `schedule-add-calendar-result`, `schedule-add-calendar-denied`. Kept: every 015 `schedule-*` id.

## Interfaces (verbatim for the implementer)

```ts
// features/home/useScheduleView.ts
export type ScheduleMode = "list" | "month";
export type ScheduleView = {
  mode: ScheduleMode; childId: string | null; month: string /* "2026-12" */; day: string | null /* "2026-12-19" */;
};
export function useScheduleView(today: string): ScheduleView & {
  setMode(m: ScheduleMode): void; setChild(id: string | null): void;
  setMonth(month: string, firstDay: string | null): void; setDay(day: string): void;
};

// features/home/useFamilyEvents.ts (added option; keepFillingToday unchanged)
export function useFamilyEvents(o?: { keepFillingToday?: boolean; fillThrough?: string | null }): { query; events };

// features/home/openEvent.ts
export const eventTarget = (e: FamilyEvent, stack: "home" | "schedule", childId?: string | null) => /* childId if on e.children, else firstChild(e).id */;

// features/home/month.ts (pure, unit-tested)
export function monthOf(iso: string): string;                 // "2026-12-19" -> "2026-12"
export function addMonths(month: string, n: number): string;  // "2026-12", 1 -> "2027-01"
export function monthTitle(month: string): string;            // "December 2026"
export function monthCells(month: string): (string | null)[]; // leading nulls to Sunday, then each ISO day
export function lastDay(month: string): string;               // "2026-12-31"
export function dayCellLabel(iso: string, today: string, n: number, allCancelled: boolean): string;

// Phase 6: packages/contracts/src/api/schedules.ts
export const FamilyEvent = ScheduleEvent.extend({ team, orgToday, children, startsAt: IsoDateTime, endsAt: IsoDateTime });

// Phase 7: features/home/phoneCalendar.ts
export type CalendarResult = { added: number; already: number } | { denied: true };
export async function addToPhoneCalendar(adultId: string, events: readonly FamilyEvent[]): Promise<CalendarResult>;
```

## Navigation contract

As spec "Navigation and focus contract". No new route. Stack-simulation cases (`apps/mobile/test/screens/schedule-stack-015.test.tsx`): an event opened from a Month day; `eventRemoved` (`dismissTo(where.schedule(scope))`) and lost access (`dismissTo("/(tabs)/schedule")`) leave the Schedule stack at `[schedule, …]`, and the root shows Month with the same month and day (state hook kept).

## Test plan

- **Unit** (`apps/mobile/test/unit/schedule-month.test.ts`, new): `month.ts` helpers: month lengths (Feb 2028 leap), Sunday offset, `addMonths` across years, labels.
- **Component** (`apps/mobile/test/screens/schedule-month.test.tsx`, new): US1 AS-1…10, FR-003/004/005/006/009/010; request count for SC-003 against the fake (`famMany` 101 events, `familyReads(api).length` from `schedules-support.ts`); `expectAccessible` light/dark/iPad/largest (`itIsAccessibleLargest`). Uses `freezeToday(FAM.today)` and the existing `famApi()` fixtures in `apps/mobile/test/schedules-support.ts`, extended with events next month and two months on (T003).
- **Component** (`schedule-list.test.tsx`): replace `[US2 AS-7]` (lines 307–314) with chips + switch present, and add AS-2 (filter in List, sibling row opens the chosen child).
- **Stack sim** (`schedule-stack-015.test.tsx`): the cases in "Navigation contract".
- **Phase 6** integration: `apps/api/test/integration/family-events.test.ts` asserts `startsAt` and `endsAt` for a seeded 18:00–19:30 practice equal the org-zone instants (`2027-…T23:00:00.000Z` / `T00:30Z` in CDT); contract parse in `packages/contracts` test if one pins `FamilyEvent` keys (grep `FamilyEvent` in `packages/contracts/test`).
- **Phase 7** component (`apps/mobile/test/screens/schedule-calendar.test.tsx`, new): US2 AS-1…6 with `phoneCalendar` mocked; SC-004.
- **Phone journey** (new, `e2e/flows/home-017-01-month-day-event.yaml`, `tags: [home, schedules, navigation]`): Schedule → Month → (› when the seeded event is next month) → tap the seeded day → event page → Back → Month still showing that day's row; then List → still List. Seed: `plans-017.ts` reuses 011's guardian seed (`sched-011-us5-guardian`: Priya Ortega, Leo on 3rd–4th Navy, events day+2…day+4) and adds `E2_DATE` and `MONTH_STEP` (`"1"` when day+3 is in the next month, else `"0"`).
- **Flows touched**: `a11y-01-tour.yaml` (Schedule: tap `schedule-mode-month`, assert `schedule-month-title`, back to List); re-run unchanged `home-015-02-full-schedule.yaml`, `sched-011-us5-guardian.yaml`, `home-015-01-event-back.yaml`.
- `--flows` run before commit (check `uptime`; under ~30 min): `home-017-01-month-day-event,home-015-02-full-schedule,sched-011-us5-guardian` (and `a11y-01-tour` only on the dark/xxxl pass when load allows).

## Cross-slice file overlaps (017 → 018 → 019 → 020 run one after another)

- `apps/mobile/src/features/home/wording.ts`, `useFamilyEvents.ts`, `openEvent.ts`: 016 (Home "Needs you") may also edit `wording.ts`; 017 branches from 016, so take 016's version and append.
- `apps/mobile/test/schedules-support.ts` and `apps/mobile/test/fake-api/family-events.ts`: 017 extends the family fixtures; 018 reads `childSchedules` fixtures in the same file. Append only; don't reorder exports.
- `e2e/runner/plans.ts` (registry: one import line per slice), `e2e/flows/TESTIDS.md`, `docs/release-blockers.md` (one new row per slice): append-only, one line each.
- `apps/mobile/src/auth/secure-storage.ts` (Phase 7 only).

## Risks

- **Grid at the largest text on the SE**: 7 columns of 49 pt with 34 pt digits (R3). Checked in the dark/xxxl pass (release-blocker line if not run).
- **Shared infinite query**: Month's `fillThrough` paging also fills List and Home; a slow page shows placeholders under the grid. No double fetch (one cache).
- **Phase 7 native module**: a new dev build and e2e build for every phone test after it lands (`e2e/runner/build-ios.sh`, and `pnpm --filter @sm/mobile ios` for the dev client); jest needs a module double. If the overnight run can't rebuild the clients, skip Phases 6 and 7 together and record US2 as deferred in spec.md and in the release-blockers row.

## Complexity Tracking

None.
