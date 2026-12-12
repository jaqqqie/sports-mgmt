# Implementation Plan: Team chat room redo and the 2× text cap (UI redo, slice d)

**Branch**: `019-chat-redo` (stacked on `018-child-page`) | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md) | **Plan auto-approved (owner's overnight rule)**

## Summary

Mobile only, inside `apps/mobile/src/features/chat`. The room header gains "Team chat · N people" and a mute bell; each post shows Reply and React; the divider counts new posts; every text in the room stops at 2× (release blocker 28). **No server change, no new dependency, no `ui/` change.**

## Technical Context

TypeScript ~6.0; Expo SDK 58, React Native 0.88, TanStack Query. Testing: jest-expo component tests; two flows updated. Constraints: theme roles; `features/chat/**` maps to the `chat` area only (`e2e/selection/areas.ts`), so the PR check's selection stays the chat flows.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| VI Safe communication | Same rooms, same members; the header shows a count of adults, not names (012 FR-026 keeps families as a count). |
| VII Consent | Mute is today's per-room setting (not a consent record); the bell calls today's `PUT /v1/chat/rooms/{teamId}/mute`. |
| XI Accessibility | Release blocker 28's xxxl item addressed by the 2× cap; Reply/React visible to everyone, accessibility actions kept; bell spoken with its state; `expectAccessible` light/dark/iPad/largest. |
| I, II, III, IV, V, VIII, IX, X, XII, XIII | Not touched / phone only. |

No violations.

## Reconciled with 016–018 (2026-12-12, on `018-child-page` 45ae77c)

The drafts were written against `main` 707df58. On the base branch:

- **016/017 already have the cap pattern.** `ui/Text.tsx` exports `MaxFontScaleContext` (a cap that `Text` below it takes the lower of), and `ui/Row.tsx` exports `ROW_MAX_FONT_SCALE = 2`; 016's `features/home/NeedsYou.tsx` and 018's `features/children/ChildSignUps.tsx` import both by path and wrap their rows in the provider. *Decided overnight:* the room does the same: one `MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}` around the header, banners, list, error, typing line, read-only bar and composer, so no `features/chat/scale.ts` and no per-`Text` prop (D1 replaced). Nothing under `ui/` changes. `ReadOnlyBar.tsx`, `AdminBanner.tsx`, `QuoteBlock.tsx`, `ReactionChips.tsx` and `TypingLine.tsx` need no edit. `MessageField` passes its own `maxFontSizeMultiplier={MAX_FONT_SCALE}` (3) to the `TextInput`, so the field keeps 3×; the composer's bars and Send button take the 2× cap (more room above the composer on the SE). The sheets render after the provider, so they keep today's caps.
- **018 added the Family context.** `lostAccess.ts` has `RoomContext = … | "family"` and the child page's Team chat route renders `RoomScreen` with it. 019 doesn't touch `lostAccess.ts` or any route file; the room's header, posts and divider are the same in every context, so the Family stack gets the redo too.
- **016–018 touched no chat file** (`git diff origin/main...origin/018-child-page -- apps/mobile/src/features/chat` is the `family` context and its route only), so the draft's line pins (`chat-room.test.tsx` "New messages", flow `chat-012-us1` line 74) still held.

## R1. The 2× cap: numbers (iPhone SE, largest text)

- Type (packages/theme): body 17/24, label 15/20, caption 13/18, heading 20/26. At 2×: body 34 pt on 48 pt lines (RN scales line height with the font), label 30/40, caption 26/36, heading 40/52.
- Screen 667 pt: status bar 20, native header ~44 (its title is empty in the room), room header at 2× (name 52 + subtitle 36 + padding 8) ≈ 96, composer ≈ 70 (one line; the field is capped at `minTapTarget * 3` = 132 pt), tab bar at the largest text ≈ 90. **Post list ≈ 340 pt** (today's run measured ~290 pt with the 3× header and composer).
- Text column: 375 − 32 (padding) − 40 (avatar) − 12 (gap) ≈ 291 pt ≈ 17 body characters a line at 34 pt.
- The seed's tallest post (Luis's reply: name line, quote of 41 characters, 19 characters of text, one chip) at 2×: name 40 + quote (40 + 2×36) 112 + text 48 + chip 40 + Reply/React 40 + gaps 24 ≈ **304 pt ≤ 340 pt**. At 3× the same post measured ~420 pt.
- A plain post of 80 characters: name 40 + text 5 lines 240 + Reply/React 40 + gaps 16 ≈ 336 pt: fits. 100 characters (6 lines) ≈ 384 pt: doesn't. A 100-character post with a quote and reactions ≈ 480 pt. The spec's US2 AS-3 covers longer posts (they scroll).

**Measured 2026-12-12 (xxxl-se pass, `chat-012-a11y`, Maestro hierarchy):** the estimate above was optimistic. Room header 74–172 (98 pt), **post list 172–463 = 291 pt**, composer 463–579, tab bar below. Luis's reply at 2×: name 41 pt, tag and time on their own line 36 (the tag wraps under the name), quote 121, text 49, chip 44, Reply/React 44, gaps: **367 pt, 76 pt more than the list**. Rob's and Carlos's posts fit (the fit check passes for both). So the 2× cap brings the tallest seeded post from ~420 to 367 pt but not under 291; SC-003 stays open (blocker 28, row 34). What would close it is a design call for the owner, e.g. the quote at one line (−36), Reply/React beside the chips (−48), and the tag on the name line, or a lower cap for the quote, which still leaves ~10–40 pt over; not decided overnight.

**Resolved 2026-12-12 (022, owner: "tighten the post"):** the quote is one line (name and the start of its first line); the chips, Reply/React, the time and "Edited" share one wrapping row under the text, so the name line holds only name and tag. Rob's post had been 289 of 291 pt and fit by luck; moving the time off the name area saves a line on every post. `chat-012-a11y` passes on the xxxl-se pass, the reply-bar step included.

**Decided overnight:** cap at 2× per text (`maxFontSizeMultiplier={CHAT_MAX_FONT_SCALE}`), not a smaller cap: 2× is the floor the lint and 014's row rule use (`ROW_MAX_FONT_SCALE`, "the lint floor is 2").

## Decisions

| # | Decision | Why (one line) |
|---|---|---|
| D1 | *Decided overnight (replaced on reconciling):* the room wraps its content in `MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}` (016/018's pattern) | no `ui/` change (shared area); one place instead of a prop on every `Text` |
| D2 | *Decided overnight:* the bell toggles mute directly (no sheet) | one tap (SC-002); Room info keeps the switch and its explanation |
| D3 | *Decided overnight:* "N people" = `coaches.length + admins.length + families.length` from `usePeople(teamId, ready)` | the read the room already makes; no count read |
| D4 | *Decided overnight:* "N new" counts loaded posts from the divider cursor to the end, excluding `sender.adultId === adultId`, captured once when the first page lands (the divider stays for the visit) | testable from the page alone; matches the posts the user will scroll through |
| D5 | *Decided overnight:* Reply/React as two small `Tappable`s (muted label text, 44 pt targets) in a row under the chips; Reply = the menu's Reply (`onAction("reply")`), React = the long press (`onMenu`) | Send stays the only filled button (one per area); no new props on `PostRow` |
| D7 | *Decided overnight:* the bell's `toggleMute` is today's (Room info's switch calls the same function); only the bell announces "Muted" / "Unmuted" (the switch announces its own state) | one code path; no double announcement from the switch |
| D9 | *Decided overnight (review):* "N new" leaves out removed posts; a tap on the bell while a mute call is in flight is ignored; the title sits in a shrinking view so a long name stops before the bell | matches the server's unread count; no flicker or double announcement; no overlap at 2x |
| D8 | *Decided overnight:* the fit check in `chat-012-a11y` scrolls down until a post's Reply button shows and then asserts its sender's name is visible below `chat-room-subtitle` (no `centerElement`); four posts walked (all but the removed one) | the Reply row appears at the list's bottom edge first; the sender is still in the list only if the whole post fits (`below`, since Maestro counts an element behind the header as visible) |
| D6 | *Decided overnight:* keep tags, avatars and the list layout as today | owner's restraint rule; 012's tag words come from role data |

## Files

```text
apps/mobile/src/features/chat/RoomHeader.tsx    # NEW: title (Tappable, today's ids), subtitle, bell (IconButton bell / bell-off)
apps/mobile/src/features/chat/RoomScreen.tsx    # header -> RoomHeader; divider count (D4); the 2x provider (D1); bell announces
apps/mobile/src/features/chat/PostRow.tsx       # Reply/React row
apps/mobile/src/features/chat/PostList.tsx      # divider text + spoken label
apps/mobile/src/features/chat/wording.ts        # ROOM.teamChat, people(n), newCount(n), newCountSpoken(n), notificationsOn/Muted, muted/unmutedAnnounce, replyTo, reactTo
e2e/runner/plans-012.ts                         # chat-012-a11y seed: EDITED_POST, REPLY_POST for the fit check
```

## Wording (new strings)

| Where | Text |
|---|---|
| Subtitle | `"Team chat"`, `"Team chat · 1 person"`, `"Team chat · 14 people"` |
| Bell (spoken) | `"Notifications on"` / `"Notifications muted"` (no hint: `IconButton` has none); announced `"Muted"` / `"Unmuted"` |
| Reply / React | visible `"Reply"` / `"React"` (today's `MENU.reply`, `MENU.react`); spoken `"Reply to <name>"`, `"React to <name>'s message"` |
| Divider | `"3 new"`, `"99+ new"`; spoken `"3 new messages"`, `"1 new message"`; fallback today's `"New messages"` |

## Test ids (new)

`chat-room-subtitle`, `chat-room-mute`, `chat-reply-<postId>`, `chat-react-<postId>`. Kept: `chat-room-title` (text = team name only), `chat-new-divider`, every `chat-*` post id.

## Test plan

- **Component, new** `apps/mobile/test/screens/chat-room-019.test.tsx`: US1 AS-1…5 (subtitle counts incl. "1 person" and loading; bell shown/hidden by `can.mute`, toggles and announces, Room info switch agrees; Reply/React shown per `allowedActions`, absent for pending/removed/read-only; Reply focuses the composer with "Replying to …"; React opens `chat-menu`; divider "3 new", "99+ new", own posts excluded, "New messages" when opened around an older post), US2 AS-1 (walk every `Text` under `chat-room` and assert `maxFontSizeMultiplier === 2`, the `MessageField` stays 3), FR-008 `expectAccessible` light/dark/iPad/largest.
- **Update** `apps/mobile/test/screens/chat-room.test.tsx` line 292: `"New messages"` → `"<n> new"` for its seed (and its header comment); keep a case for the fallback.
- **Re-run unchanged** (ids kept): `chat-info.test.tsx`, `chat-mfa.test.tsx` (`textOf(chat-room-title)` stays the team name), `chat-stack.test.tsx`, `chat-menu.test.tsx`, `chat-reactions.test.tsx`, `chat-composer.test.tsx`, `chat-keyboard.test.tsx`, `chat-typing.test.tsx`. If one counts buttons or accessible elements inside a post, update it for Reply/React and list the change.
- **Flows**: `e2e/flows/chat-012-us1-post-and-reply.yaml` line 74 (`text: "New messages"` → `text: "[0-9]+ new"`); `chat-012-a11y.yaml` (tap `chat-room-mute` twice, tap `chat-reply-${OTHERS_POST}` and stop replying, and for US2 AS-2 on the xxxl SE pass: `scrollUntilVisible` each seeded post with `centerElement: true`, then `assertVisible` its `chat-sender-<id>` and `chat-reply-<id>`). Re-run unchanged: `chat-012-us2`, `us3` (it uses Room info's switch: kept), `us4`, `us5`, `us6`, `nav-01`.
- `--flows` before commit (check `uptime`): `chat-012-us1,chat-012-us2,chat-012-us3,chat-012-us4,chat-012-us5,chat-012-us6,chat-012-nav-01` (7 flows, ~12 min on the iPhone 15 per 012's run). `chat-012-a11y` needs the dark and xxxl passes (`pnpm --filter @sm/e2e e2e:ios --only chat-012-a11y --pass xxxl-se`, the pass blocker 28 names); run it only on a quiet machine, else record it open in the release-blockers row.

## Cross-slice file overlaps

- `apps/mobile/src/features/chat/RoomScreen.tsx`: 018 and 020 only add route files that render it with a new `context`; they don't edit it. 019 edits it. `features/chat/lostAccess.ts` is edited by 018 and 020, not 019.
- `e2e/flows/TESTIDS.md`, `docs/release-blockers.md`: one line each.

## Risks

- **xxxl SE run not possible overnight** (load or time): the cap is proven by jest; SC-003 stays open in blocker 28 until the pass runs.
- **Reply/React add height to every post** at normal size (~28 pt each). Accepted (canvas); at 2× it's 40 pt, counted in R1.

## Complexity Tracking

None.
