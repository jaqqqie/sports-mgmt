# apps/mobile

Expo Router app. Rules for working here; each has cost a review round at least twice.

## Navigation

- **Leaving a screen after a write** (save, archive, delete): `router.back()`, or `router.dismissTo(...)` to a page already in the stack. Never `navigate`/`push` to a page that may sit underneath: Expo Router pushes a second copy. The jest router mock only records calls, so reason about the real stack (one org and several; opened by a tap, by Back, from a link).
- **Opening a page in another tab** (from a notice, a Home card, a link): `router.push(href, { withAnchor: true })`, so that tab's root sits under the page and the edge swipe works.
- A screen that closes or replaces itself gets a navigation-stack test with `test/stack-sim.ts`, covering each way it can be reached.
- The Back bar's label is "Back" everywhere (`headerBackTitle` in `src/ui/navigation.ts`).

## Look and wording

- **The target look is direction G, "Connected feel"**: `docs/design/2026-12-connected-feel/HANDOFF.md` (screens to open in a browser, tokens, the functional brief). Build new and reworked screens towards it. Where a screen and its brief disagree, the brief wins; say so.
- Every colour and size comes from `packages/theme` tokens (lint-enforced). A new token is a design decision to flag.
- Keep words users see exactly as they are, capitals included, unless the brief changes them.
- Text must scale to at least 2× (`test/a11y.ts`), and status colours must differ in lightness; the theme tests check both, so run them before proposing a look.

## Shared code

- When you change a shared hook, component or layout (a tab listener, a dialog, a form guard), list its other users in your report and test one of them.

## Tests

- Logic and states (what shows when: loading, empty, error, refused) go in jest-expo component tests, which run in seconds.
- Don't assert exact sentences or decorative glyphs; find elements by test id or role.
- A phone flow (Maestro, `e2e/`) is only for a journey across screens or for what needs a real device: push, deep links, the keyboard.
