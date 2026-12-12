# Tasks: Team chat room redo and the 2× text cap (UI redo, slice d)

**Input**: `specs/019-chat-redo/` (spec.md, plan.md). **Tests**: requested (stage 4).
Paths from the repo root; `CH` = `apps/mobile/src/features/chat`, `MT` = `apps/mobile/test`.
**One implementer**; `[P]` = different files, no open dependency.

## Stage-3 pins found (grep on `main` 707df58, 2026-12-12)

| Pin | Where | Owner |
|---|---|---|
| Divider text `"New messages"` | `MT/screens/chat-room.test.tsx` line 292 (and header comment line 5); flow `e2e/flows/chat-012-us1-post-and-reply.yaml` line 74 | T004, T012 |
| `textOf(chat-room-title)` = team name | `MT/screens/chat-room.test.tsx` line 312, `chat-mfa.test.tsx` line 140 | kept by design (subtitle is a separate text); re-run in T011 |
| `chat-room-title` focus target after Room info closes | `MT/screens/chat-info.test.tsx` line 138; flows `chat-012-a11y`, `us1`, `us3`, `nav-01` | kept; re-run |
| Room info Mute switch `chat-info-mute` | `chat-info.test.tsx`; flows `chat-012-us3-mention-muted`, `chat-012-a11y` | kept; T005 checks the bell and switch agree |
| Release blocker 28 open item (xxxl SE) | `docs/release-blockers.md` row 28; `specs/012-team-chat/verification/e2e-unrun.md` | T013 |
| New names (`chat-room-subtitle`, `chat-room-mute`, `chat-reply-`, `chat-react-`, `CHAT_MAX_FONT_SCALE`) | no hits | — |

## Built (2026-12-12)

Reconciled on `018-child-page` (plan "Reconciled with 016–018"): T006 became one provider in `RoomScreen.tsx` (no `scale.ts`, no edits to `QuoteBlock`, `ReactionChips`, `TypingLine`, `ReadOnlyBar`, `AdminBanner`). T002–T005 are in `MT/screens/chat-room-019.test.tsx` (30 tests, 12 of them the expectAccessible variants); they were written right after the code in the same session, not seen red first, except the 2x checks, which were seen red with the provider set to 3. No re-run chat test needed a change apart from `chat-room.test.tsx`'s divider text.

T013 result (2026-12-12): `chat-012-a11y` passes on dark-iphone15; on xxxl-se it fails at the fit check for Luis's reply (367 pt post, 291 pt list), so SC-003 is recorded open (release blocker 34). T014: FR-001…FR-009 each have code and a jest test in `chat-room-019.test.tsx` (FR-009's flows updated and run).

## Phase 1: Setup

- [x] T001 Copy this spec dir into the repo as `specs/019-chat-redo/`; set `.specify/feature.json`; branch `019-chat-redo` off `018-child-page`.

## Phase 2: Tests first

- [x] T002 [US1] `MT/screens/chat-room-019.test.tsx`: header subtitle (counts from the fake people read: 14 people, 1 person, "Team chat" while pending), bell (shown only with `can.mute`; spoken state; tap calls `PUT /v1/chat/rooms/{teamId}/mute`, announces, flips; Room info switch shows the same; a failed call restores the state and shows the room error).
- [x] T003 [US1] Same file: Reply/React per `allowedActions` (shown on a coach's post for a parent; absent on pending, removed, read-only); Reply → composer "Replying to <name>" and focus on the composer; React → `chat-menu` opens; long press, swipe and accessibility actions unchanged (one case each).
- [x] T004 [US1] Same file + `MT/screens/chat-room.test.tsx` line 292: divider "3 new" (own posts excluded), "99+ new", "New messages" when opened around an older post (`?at=`), spoken "3 new messages".
- [x] T005 [US2] Same file: every `Text` under `chat-room` has `maxFontSizeMultiplier === 2`; the composer's `MessageField` keeps 3; `expectAccessible` light/dark/iPad/largest.

## Phase 3: Implementation

- [x] T006 [P] [US2] `CH/scale.ts` (`CHAT_MAX_FONT_SCALE = 2`) and caps in `CH/PostRow.tsx`, `CH/QuoteBlock.tsx`, `CH/ReactionChips.tsx`, `CH/PostList.tsx` (day separators, divider, empty text), `CH/TypingLine.tsx`, `CH/ReadOnlyBar.tsx`, `CH/AdminBanner.tsx` (where they render `Text`). Green T005.
- [x] T007 [P] [US1] `CH/wording.ts`: the new `ROOM` strings of plan "Wording".
- [x] T008 [US1] `CH/RoomHeader.tsx` (title `Tappable` with today's ids and Room info press, subtitle from `usePeople`, bell `IconButton` with `bell`/`bell-off` and the state in its `label` (IconButton has no `selected` prop; no `ui/` change), calling the room's `toggleMute`); `CH/RoomScreen.tsx` renders it in place of the title row. Green T002.
- [x] T009 [US1] `CH/PostRow.tsx`: Reply/React row under the chips (plan D5; `Tappable` link look, spoken labels), wired to `onAction("reply")` and, for React, the same `setMenuId(p.id)` the long press uses (`RoomScreen.tsx` line ~570); `CH/RoomScreen.tsx` passes the handlers. Green T003.
- [x] T010 [US1] `CH/RoomScreen.tsx` + `CH/PostList.tsx`: divider count captured once when the first page lands (plan D4); `ListRow` divider gains `count: number | null`. Green T004.
- [x] T011 `scripts/verify --quick` green; re-run the chat jest files of plan "Re-run unchanged" by path; list any test changed for counting post elements.

## Phase 4: Flows and wrap-up

- [x] T012 [US1] `e2e/flows/chat-012-us1-post-and-reply.yaml` line 74 → `text: "[0-9]+ new"`; `e2e/flows/chat-012-a11y.yaml` per plan "Flows"; new ids in `e2e/flows/TESTIDS.md`; `pnpm --filter @sm/e2e e2e:validate`. Check `uptime`; under ~30 run `scripts/verify --flows chat-012-us1,chat-012-us2,chat-012-us3,chat-012-us4,chat-012-us5,chat-012-us6,chat-012-nav-01`.
- [x] T013 [US2] If the machine is quiet: `pnpm --filter @sm/e2e e2e:ios --only chat-012-a11y --pass xxxl-se` (and `--pass dark-iphone15`); record the result in release blocker 28 (close its xxxl item if it passes) and in `specs/012-team-chat/verification/e2e-unrun.md`. Else add "019: xxxl SE pass not run" to the new 019 row of `docs/release-blockers.md`.
- [x] T014 Self-review: FR-001…FR-009 each have code and a test.
