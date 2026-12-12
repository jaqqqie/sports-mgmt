# Research: 017 Schedule Month view, child filter, add to phone calendar

Facts read from `main` at 707df58 (2026-12-12) unless marked otherwise. The working tree was on `016-needs-you` (another session); nothing below depends on 016.

## R1. Month data: reuse the family read (no new date-range read)

**Decided overnight:** Month reads `GET /v1/family/events` through today's `useFamilyEvents` (`apps/mobile/src/features/home/useFamilyEvents.ts`, `queryKeys.familyEvents`, page size `FAMILY_PAGE_SIZE = 50`), asking for next pages until the loaded events pass the shown month's last day. No migration, no new endpoint.

Numbers:
- 015 R4 measured `app.my_family_events` on a realistic family (pgTAP world `seed_all_011` + a season of practices, 3 a week, on alice's three teams): **101 events visible** to the family for the whole season; **first page (50) 3.8 ms, a deep keyset page 2.0 ms** (idle machine, local Postgres).
- That family has about 101 / 14 weeks ≈ 7 events a week, ≈ 31 a month. Showing month k (k = 0 this month) needs every event from now to its end: about 31·(k+1) events, so `ceil(31·(k+1) / 50)` requests: **1 for this month, 2 for next month, 2 for k = 2, 3 for k = 3**; the whole season (101) is **3 requests**, then `nextCursor` is null and paging stops. A bigger family (four teams, ~10 a week) reaches the season's end in 3–4 requests.
- Each request is one definer-function call (2–4 ms DB) plus the API round trip; the pages land in the shared cache, so List, Home and Month never fetch the same page twice.

A new `app.my_family_events_between(p_from date, p_to date)` read would answer any month in one request and could show past days, but costs a migration, a pgTAP file, a catalog-guard pin (`010_catalog_guards.sql`'s two granted-function lists), a contract, a route, an integration test, and a second cache that must be kept in step with List's. With ≤3 requests per season on the shared cache, it isn't worth it now. Past days stay off the tab (015 "Out of scope": "Past events on the Schedule tab"), so ‹ is disabled on today's month.

Stop rule (in `useFamilyEvents({ fillThrough })`): while `hasNextPage && !isFetchingNextPage && !isFetchNextPageError` and the last loaded event's `date` ≤ `fillThrough`, fetch the next page. Events are ordered by `starts_at`; every org is America/Chicago today (ADR 0013), so `date` order equals `starts_at` order. *Corrected in review (2026-12-12):* when per-org zones arrive, an event later in time in a western zone can carry an EARLIER date than the last loaded event of an eastern org (Dec 31, 11 PM Pacific after Jan 1, 1 AM Eastern), so the rule can then under-fetch by such events. Today every org is America/Chicago, so it can't happen; when per-org zones land, `fillThrough` must compare against the month's last day plus one day (release-blockers row 32).

## R2. Add to phone calendar: `expo-calendar`, not an `.ics` share

Options checked against `apps/mobile/package.json` (no calendar or sharing module today; present: `expo-file-system`, `expo-linking`, React Native's `Share`):

| Option | New native module? | Works? | Gives up |
|---|---|---|---|
| Write an `.ics` to `Paths.cache` (`expo-file-system`) and `Share.share({ url })` | No | **Unreliable on iOS**: users report "Add to Calendar" appears for `.ics` opened from Safari or Mail but not from third-party apps' share sheets, and iOS 18 changed `.ics` handling (Apple Community threads, 2024–2025; no Apple doc). Can't be proven in jest; would need a device spike, and could silently do nothing. | Rejected: a button that may do nothing. |
| `Linking.openURL("webcal://…/calendar.ics?token=…")` (subscription) | No | Works in Calendar; stays up to date | A long-lived capability URL carrying children's names, polled by Apple's servers; needs an ADR, token rotation, a new public route and a security review. Out of scope (spec). |
| **`expo-calendar` ~58.0.8, write-only access** | **Yes** (new dev build for every phone test) | Writes events to the default calendar after one system prompt; iOS 17+ write-only access via the config plugin's `writeOnlyAccess: true` and `NSCalendarsWriteOnlyAccessUsageDescription` (Expo SDK 58 docs). | Needs a new dev and e2e build (`scripts/verify` phone tests) and an ADR. |

**Decided overnight:** `expo-calendar`, isolated in its own last two phases (server instants, then the native module) so US1 ships without it. The ADR is drafted in `adr-draft-phone-calendar.md` (copy it to `docs/adr/` with the next free number when Phase 7 starts).

API notes (Expo SDK 58 `calendar` page, read 2026-12-12): `createEventAsync` is deprecated in favour of the "Calendar Next" objects (`ExpoCalendar` … `calendar.createEvent(details)`) or `expo-calendar/legacy`; `getDefaultCalendarAsync()` exists on iOS and Android; `requestCalendarPermissions(writeOnly)` takes a write-only flag on iOS; reading calendars needs full access (we never read). The implementer confirms the exact names against `node_modules/expo-calendar/build/*.d.ts` after install and keeps every call inside `apps/mobile/src/features/home/phoneCalendar.ts`, so jest mocks one module.

Times: `FamilyEvent` has `date` and wall times only. ADR 0013: "Anything that needs an instant … converts with the same zone function, server-side." The family query already selects `starts_at` (`at_key`); `app.team_event` has `ends_at`, but `app.team_event_rows` does not return it. **Decided overnight:** the API query adds `endsAt` as `f.starts_at + (f.end_time - f.start_time)` (end is after start for every saved event: table constraint `team_event_times check (end_time > start_time …)`, migration 68 line 252, verified 2026-12-12), so no function signature changes and no migration. Across a DST change inside one event (2 AM) the sum differs from `ends_at` by an hour; youth events don't run at 2 AM, and the integration test pins the normal case.

## R3. Grid layout at the largest text

iPhone SE width 375 pt minus `t.space.lg` padding ×2 (32 pt) = 343 pt → 49 pt per column. Day numbers use `variant="body"` (17 pt) capped at 2× = 34 pt; two digits ≈ 38 pt wide in the system font, so they fit; the cell's height grows (min 44 pt, `t.size.minTapTarget`). The weekday letters use `caption` capped at 2×. The dot sits under the number (6 pt filled or hollow circle drawn with a border: shape, not colour).

## R4. What this slice changes in existing tests and flows (grep on `main`, 2026-12-12)

- `apps/mobile/test/screens/schedule-list.test.tsx` lines 307–314 `[US2 AS-7]`: asserts no "List|Month|Filter|Calendar|Add to" text, no `tab` or `switch` role. **Replace** with a test that the switch and chips exist (this slice's FR-001/FR-002). The rest of the file stays (List mode is the default).
- `apps/mobile/test/screens/schedule-stack-015.test.tsx`: add the Month cases (event from a Month day; removed and lost access stay in the Schedule stack).
- `apps/mobile/test/screens/loading-states.test.tsx` and `landing-015.test.tsx` render Schedule: re-run; they should pass unchanged (List default).
- `apps/mobile/test/schedules-support.ts` `famEvent(...)` fixture builder and `apps/mobile/test/fake-api/family-events.ts`: gain `startsAt`/`endsAt` in Phase 6 (US2) only. `FamilyEvent` is built from `ScheduleEvent.extend(...)` with `z.strictObject` inner objects; the outer object is `z.object`, so extra keys are stripped, not refused; still add them so tests see real shapes.
- `apps/api/test/integration/family-events.test.ts` (`// areas: schedules, home`): Phase 6 adds an assertion that `startsAt`/`endsAt` are the instants of the seeded wall times; grep it for exact-object `toEqual({` on items before editing.
- Flows: `e2e/flows/home-015-02-full-schedule.yaml` and `sched-011-us5-guardian.yaml` wait for `schedule-title` and tap `schedule-row-*` in List: unchanged ids, List default; re-run them. `a11y-01-tour.yaml` (lines 43–52, 95) visits Schedule: add the Month view.
- New names (`schedule-mode-`, `schedule-chip-`, `schedule-month-`, `schedule-add-calendar`, `calendarAdded`, `phoneCalendar`, `expo-calendar`): no hits on `main`.
