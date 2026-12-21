# 028 — Floating tab bar, glass, shared sheet (7a-2)

**Lane:** quick
<!-- expo-blur is a new dependency (rules: "Data leaving the system"), but it is an on-device Expo view that sends nothing: quick lane if the owner agrees. -->

## What and why

Second half of roadmap 7a (direction G). The tab bar becomes G's floating glass bar, with content scrolling under it, and every bottom sheet in the app uses one shared sheet with G's shape. This finishes the foundations that 7b onwards build screens on.

## Done when

- A1. The tab bar floats 16 pt in from the sides and 26 pt up from the bottom (more if the home indicator needs it), radius 34. The current tab is a dark pill with white icon and label. Tabs, badge, accessibility labels and tab behaviour are as today (Home, Schedule, Chat, Family, Manage; Manage stays until 7f).
- A2. The bar is glass (HANDOFF "Glass": white 72%, blur, white border, shadow). With Reduce Transparency on, or on Android, it is a solid white surface with the same border and shadow.
- A3. Scrolling screens run under the bar, and their last item can scroll fully clear of it.
- A4. Every bottom sheet (chat's long-press, reactions, report and room info; set fee; mark paid; assign to team; coach; cancel event; invite actions; date and time pickers) uses one `Sheet`: slides up, radius 28 top corners, grabber, round Close button top right, dimmed background. Tapping the dim, Close, Android back or dragging down closes it. With Reduce Motion on it fades instead of sliding.
- A5. Labels stay readable at 2× text (they shrink to fit, as today).
- A6. Unit tests cover the bar's bottom offset and the space screens keep clear of it, the glass fallback rule, and the sheet's close paths.

## Out of scope

- Admin-mode tabs and "Admin" label (7f). The bar shrinking on scroll; the "Next up" card growing into a sheet (7b). Glass on floating buttons and the chat header (7b, 7d). The fade behind the bar. `ConfirmDialog` stays a centred dialog. Sheet contents and wording.

## What changes

- **Data / API:** none.
- **Dependency:** `expo-blur` (Expo SDK 58 version, via `expo install`).
- **Theme:** glass tokens (fill, border, shadow).
- **Screens (`apps/mobile`):** new `Glass` and `Sheet` in `src/ui` (`Sheet` moves from `features/chat`); a custom `tabBar` in `(tabs)/_layout.tsx`; `frameInsets`/`useFrameInsets` give the bar's height plus a gap as the bottom space instead of 0; the six sheets that draw their own overlay (assign, coach, cancel, invite actions, date, time) switch to `Sheet`; the six already on it follow the move.

## Decisions

- Quick lane, with `expo-blur` counted as a safe dependency (on-device, no network). Drag-down to close kept, with React Native's built-in gesture handling (owner approved the brief with these defaults, 2026-12-21).

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] `expo-blur` added (`expo install`), areas mapping if needed.
- [x] Theme: glass tokens.
- [x] `src/ui/Glass` with the Reduce Transparency / Android fallback (pure rule tested).
- [x] Floating tab bar (custom `tabBar`), dark pill, badge, labels shrink at 2×; frame bottom space above the bar (tested).
- [x] `src/ui/Sheet` (moved from chat): grabber, Close, dim tap, back, drag-down, Reduce Motion fade (close paths tested); chat and fees sheets follow the move.
- [x] Assign, Coach, Cancel, invite actions, Date, Time switch to `Sheet`.

### Changed after approval

- Tests loosened or deleted (they pinned the old bar): in `test/screens/tab-bar-015.test.tsx`, "the bar puts the label under the icon" is replaced by a check that the navigator gets the custom bar and no `tabBarStyle`; "the selected tab differs from the others by more than colour" is deleted (the underline is gone; the ink pill is the mark, and `test/ui/tab-bar.test.tsx` checks the selected state). `test/ui/frame.test.ts`: the "no bottom inset above the tab bar" case became the bar-clearance case. The Tabs double in `test/fake-api/mocks/expo-router-js-tabs.tsx` also records the `tabBar` prop.
- `frameInsets`' third argument is now the bar's clearance (height + offset) in pt, not a boolean. The bar reports it through `BottomTabBarHeightCallbackContext`; screens read it from `BottomTabBarHeightContext`.
- Sheet test ids: the header Close is `<testID>-header-close` and the dim is `<testID>-dim` (callers' own `-close` ids are kept). The Sheet takes `visible` (Coach hides it while a confirmation is asked) and `tone`.
- Assign, Coach and invite sheets lost their inner `Card` (the panel is the surface). Coach and invite sheets now slide (were fade).
- Glass blur is iOS only; Android is the solid surface. Theme gains `glass` (fill, border, blur, shadow).
- `Banner`'s private `useReduceMotion` (features/home) is left as is; the shared hook is in `src/ui/accessibilitySettings.ts`.

### Review fixes (028)

- Content now scrolls under the bar: `frameInsets` splits frame padding (`bottom`, 0 above the bar) from `contentBottom` (bar + offset + gap), applied inside the scroll content of `Screen` (new `fill` prop for a list that keeps its own), `SeasonSchedulePage` and `ScheduleScreen` (the latter is in `features/home`, outside the first list of files). `frame.test.ts` follows.
- Chat room: the composer / read-only bar get the clearance above the tab bar, none while the keyboard is up (`RoomScreen`, `useKeyboardShown`); the bar hides on Android while the keyboard is up.
- Reduce Motion / Transparency: module-level stores read at startup (`useSyncExternalStore`); `accessibility-settings.test.tsx` checks a known value is used on first render.

### Deferred

- Phone flows not run (simulators paused). `--e2e-plan`: every flow on iPhone 15 (package.json changed, cold build). Most likely to break: flows that wait on the old tab bar's layout, tap near the bottom of a screen, or close a sheet via the dim. No API integration files called for.
- Unverified on a device: blur look, 2× label fit in the floating bar, drag-to-close feel, Reduce Motion fade, content running under the bar, the chat room's iOS keyboard offset, and the Android keyboard hiding the bar.
