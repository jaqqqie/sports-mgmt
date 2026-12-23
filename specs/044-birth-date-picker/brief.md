# 044 — Pick a child's date of birth instead of typing it

**Lane:** quick

## What and why

Add a child and Edit child ask for the date of birth as typed text ("YYYY-MM-DD"). Every other date in the app is picked. The owner found typing it clunky (2026-12-22). A birth date is years in the past, so the month calendar the other dates use would mean many taps; the phone's own scrolling day, month and year wheels suit it better.

## Done when

- A1. On Add a child, "Date of birth" is a button showing "Not set" or the chosen date in words ("March 21, 2018"). Tapping it opens a sheet with day, month and year wheels, Done and Cancel.
- A2. The wheels allow only dates the app accepts today: not in the future, and a child under 19.
- A3. Edit child uses the same field, opening on the child's current date of birth.
- A4. Save without a date still says a date of birth is needed; the server's own refusals still show under the field.
- A5. With VoiceOver the field reads its label and date, and focus returns to it when the sheet closes, as the other date fields do.
- A6. `scripts/verify --quick` passes; the phone flows that add a child are updated and run on the iPhone 15.

## Out of scope

- The other date fields (seasons, events): unchanged.
- What the server accepts or stores: unchanged.

## What changes

- **Screens:** `DateField` gains a birthday mode (wheels, its own limits); `kids/add.tsx` and `kids/[childId]/edit.tsx` use it. The typed-format hint and its "Enter the date as YYYY-MM-DD" error go away.
- **Tests:** add-child and edit-child component tests set the date through the field, not by typing. Phone steps `_lib/add-child`, `us1-05-add-child` and `reg-009-nav-01-link-signed-out` pick the date.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] `DateField` birthday mode (wheels, limits from `MAX_CHILD_AGE_YEARS`, opens 8 years back when unset); Add a child and Edit child use it
- [x] Component tests updated; "an unreadable date is refused" deleted (a date can no longer be typed)
- [x] Phone-test stand-in for the wheels (`birthdayPickerBody.e2e.tsx`, as for time fields) and `_lib/pick-birthday`; three flow steps updated
- [x] `scripts/verify --quick`; `us1-05-add-child`, `us1-03-biometric-lock`, `reg-009-nav-01-link-signed-out` pass on the iPhone 15
- [x] One review: a stored date older than the limit (a child now 19) would have been clamped by Android's dialog; it now stays inside the limits, with a test

### Changed after approval

- 2026-12-22: Save with no date shows the existing "Enter a valid date of birth." (A4 said "needed"). Android opens the system dialog in wheel style. The real wheels were not seen on a simulator: phone-test builds swap them for a typed field.

### Deferred
