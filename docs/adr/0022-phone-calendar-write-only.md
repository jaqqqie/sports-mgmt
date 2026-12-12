# 0022. Adding events to the phone's calendar with expo-calendar (write-only)

- Status: Accepted (owner's overnight rule, 2026-12-12)
- Date: 2026-12-12
- Feature: specs/017-schedule-month

## Context
Parents want a family's games and practices in the phone's own calendar (UI redo slice b3). The app has no calendar or sharing module. An `.ics` file shared through the share sheet does not reliably offer "Add to Calendar" from a third-party app on iOS. A `webcal://` subscription would keep copies current but needs a long-lived capability URL carrying children's names, polled from outside the app. Event times are org wall times; ADR 0013 says instants are computed server-side.

## Decision
- Use `expo-calendar` (~58, the Expo SDK 58 module) with **write-only** access on iOS 17+ (config plugin `writeOnlyAccess: true`, usage text "Allow Sports app to add games and practices to your calendar."). The app never reads the phone's calendars.
- The button shows only on iOS 17 and later. Below 17 (the app still supports 16.4, ADR 0005) expo-calendar's write-only request falls back to a full read/write request, and with `NSCalendarsUsageDescription` left out on purpose iOS would end the app; asking for full access instead would break "never reads". On Android the button doesn't show either (below).
- Only `apps/mobile/src/features/home/phoneCalendar.ts` imports it. It writes through `getDefaultCalendarSync().createEvent(...)`: with write-only access iOS hands the app a virtual default calendar (EventKit), so no calendar list is read. The config plugin sets only `NSCalendarsWriteOnlyAccessUsageDescription` (`calendarPermission` and `remindersPermission` are off).
- What is written, per event, at the adult's request after a confirm: title `<team> · <event title>`, location, start and end instants from the server (`FamilyEvent.startsAt`/`endsAt`), notes `<the adult's children on the team> · from the Sports app`. Nothing else (no notes field of the event, no ids, no links).
- The phone keeps the ids of the last 500 events it added, per adult (Keychain, `ADULT_KEYS.calendarAdded`), so a second tap doesn't duplicate them. Copies are not updated or removed later.

## Principle IX (third parties)
The phone's calendar store is the adult's own. If the adult syncs that calendar to an account (iCloud, Google), the written fields above go to that provider under the adult's own agreement, as when they type an event by hand. The platform sends nothing to any provider.

## Alternatives considered
- `.ics` + `Share.share`: no native module, but may silently offer no Calendar target on iOS.
- `webcal://` subscription: stays current, but a capability URL with children's names outside the app; needs its own ADR, rotation and review.
- `createEventInCalendarAsync` (system editor per event): no permission, but one sheet per event; unusable for a season.

## Consequences
- A native dependency: every phone test needs a new dev and e2e build after it lands (`e2e/runner/build-ios.sh`); jest gets a module double.
- Android: the module's config plugin always adds `READ_CALENDAR` and `WRITE_CALENDAR` to the Android manifest, so the first Android build declares calendar read permission even though the app doesn't use it; the store listing will show it. `getDefaultCalendarSync` does not exist there (no system default calendar); before Android ships, `phoneCalendar.ts` must pick a writable calendar from `getCalendars()`, which needs read access. Not run yet (Android checks are a release blocker).
- Supply chain: `expo-calendar` ~58.0.8 is Expo's first-party module, versioned with the SDK like the other `expo-*` modules already used.
- Later: a "keep my calendar up to date" option would supersede this with a feed, under a new ADR.
