# 034 — Chat opens without a blank wait (7d-1)

**Lane:** quick

## What and why

First slice of roadmap 7d, from the owner's note that chat is slow to appear. Measured on an Android release build with staging's delays added, the slow part is waiting for the server on an empty screen: about 1.5 s when a room opens, and about 0.6 s on the first tap on Chat in builds with push. This slice removes the empty screens and the waits the app adds itself. The G-3 redesign follows as 035.

## Done when

- A1. Opening a room from the Chat list shows the team's name and a loading placeholder at once, never an empty page. From elsewhere it shows the name if the app already has it, else the placeholder.
- A2. The room's header and messages are requested together, not one after the other. With staging's delays the messages show in under 1 s (now 1.5 s).
- A3. The "New messages" divider, its count, where the room opens, read marks and lost access behave as today, whichever answer comes first, including when reopening a room with new messages.
- A4. The first tap on Chat shows the room list at once while the notifications question is checked. If the question is due it then replaces the list, as today; answers are recorded as today.
- A5. Tests cover both answer orders, a reopened room, lost access from either answer, and the list showing while the check is pending, due or failed.
- A6. The same measurement is run again and recorded below.

## Out of scope

- The G-3 look (035). Where staging is hosted (owner's decision, below). Server code. How soon the Chat tab appears after a cold start. Android release shrinking.

## What changes

- **Data / API:** none.
- **Screens (`apps/mobile/src/features/chat`):** `RoomScreen`, `useRoomPosts`, `ChatConsentGate`.

## Open questions

- Q1 (answered yes by default, owner approved 2026-12-21). In A4 the list can show for about half a second before the notifications question replaces it. This only happens when the question is due. OK? (Default: yes.)

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Measurements before (2026-12-21)

Android emulator (x86_64), release bundle of `main` at 3821bd4 with timing marks, local API and demo data (parent Priya). "Staging-like": 46 ms added per API–database round trip (live `/healthz` 118 ms median against 72 ms for a route with no query) and 72 ms phone–API. Medians of 3 to 8 runs, in ms. Not iPhone timings; blur isn't drawn on Android.

| | No delay | Staging-like | API beside database (2 ms) |
|---|---|---|---|
| First tap on Chat, no push (TestFlight) | 31 | 31 | not run |
| First tap on Chat, push build | not run | 639 | 156 |
| Chat again | 21 | 21 | 21 |
| Room: header shows | 66 | 734 | 238 |
| Room: messages show | 146 | 1546 | 336 |

Cold start, staging-like: Chat tab appears 1.8 s after the app's first API call.
Each API call makes about 10 or more database round trips in sequence: 7–23 ms with no delay, 470–720 ms with 46 ms.

## Measurements after (2026-12-21, same setup, staging-like)

| | Before | After |
|---|---|---|
| First tap on Chat, push build | 639 | 30 |
| First tap on Chat, no push (TestFlight) | 31 | 30 |
| Room: header shows (name from the list and placeholder at once) | 734 | 742 |
| Room: messages show | 1546 | 842 |

## Work log

- [x] `useRoomPosts`: load with the header; divider and read mark once both are in; tests.
- [x] `RoomScreen`: name and placeholder at once; tests.
- [x] `ChatConsentGate`: list while the check runs; tests.
- [x] `--quick`, chat component tests; measured again on the final code; one review (8 findings, all fixed).

### Changed after approval

- 2026-12-21, from the review: the message box shows once the messages are in (before, it could show earlier on a reopened room, and a message sent then had no list to appear in). A room reads what changed when it opens and when its live connection starts, so nothing sent while it loads is missed. A failure of both reads shows one error, not two.
- `e2e/flows/_lib/open-chat.yaml` and `chat-012-nav-01` wait up to 4 s for a due question. Not run (no iPhone simulator on Linux).
- Two tests in `chat-room.test.tsx` that pinned "no changes read at all" now check that no further read is made.

### Deferred

- An Android release build with R8 fails: `@stripe/stripe-react-native` refers to missing `com.stripe.android.pushProvisioning` classes and needs keep rules. Measured with R8 off.
- Phone flows not run (no iPhone simulator here). `--e2e-plan` picks the chat and home flows.
- Moving the staging API next to its database (owner wants it; separate change).
