# 00NN. Adding events to the phone's calendar with expo-calendar (write-only)

<!-- Draft from specs/017-schedule-month (2026-12-12). Copy to docs/adr/ with the next free number when Phase 7 starts. -->

- Status: Accepted (owner's overnight rule, 2026-12-12)
- Date: 2026-12-12
- Feature: specs/017-schedule-month

## Context
Parents want a family's games and practices in the phone's own calendar (UI redo slice b3). The app has no calendar or sharing module. An `.ics` file shared through the share sheet does not reliably offer "Add to Calendar" from a third-party app on iOS. A `webcal://` subscription would keep copies current but needs a long-lived capability URL carrying children's names, polled from outside the app. Event times are org wall times; ADR 0013 says instants are computed server-side.

## Decision
- Use `expo-calendar` (~58, the Expo SDK 58 module) with **write-only** access on iOS 17+ (config plugin `writeOnlyAccess: true`, usage text "Allow Sports app to add games and practices to your calendar."). The app never reads the phone's calendars.
- Only `apps/mobile/src/features/home/phoneCalendar.ts` imports it.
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
- Android uses the same module; not run yet (Android checks are a release blocker).
- Later: a "keep my calendar up to date" option would supersede this with a feed, under a new ADR.
