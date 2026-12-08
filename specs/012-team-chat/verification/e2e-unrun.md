# 012 team chat: phone flows

**Run 2026-12-07 (T086)**: `scripts/verify --flows chat-012-` on the iPhone 15, light pass: all seven passed on the first attempt (nav-01 86 s, us1 216 s, us2 84 s, us3 86 s, us4 80 s, us5 61 s, us6 129 s); `chat-012-a11y` in the dark-iphone15 pass passed on the first attempt (149 s). Load rose from 3.8 to 130 as each simulator booted and settled to about 5 before the flows ended, so the durations are not comparable. Fixed before this run: four app bugs found by the first phone runs (composer and report sheet under the keyboard, swipe-right popping the room on iOS 26, a stale "New messages" divider) and the flows' own mistakes.

**Not run yet (release blocker 28 (a))**: the iPhone SE passes, and `chat-012-a11y` at the largest text (`xxxl-se`).


| Flow | Persona | What it checks | Covers |
|---|---|---|---|
| `e2e/flows/chat-012-us1-post-and-reply.yaml` | head coach, then guardian | Chat tab lists the room; empty-room text; Send; the guardian's tab badge "Chat, 1 unread" and row count; the "New messages" divider; swipe-right reply with quote; the coach's open room shows the reply and the next post live | US1-AS1..AS6, US2-AS2, SC-002 |
| `e2e/flows/chat-012-us2-react-edit-remove.yaml` | assistant coach | Long-press menu (six reactions, Reply, Copy, Report); 👍 chip; Edit own post; Remove own post; no Edit or Remove on the head coach's post; one audit entry each | US2-AS1, AS3..AS7, SC-005 |
| `e2e/flows/chat-012-us3-mention-muted.yaml` | head coach | Room info (coaches, "Families: 2", Mute); muted mark on the row; a muted coach still gets the push for a mention only (outbox rows via the API); the @ picker inserts a mention | US1-AS9, AS10, US3-AS1, AS2, SC-001 |
| `e2e/flows/chat-012-us4-admin-room.yaml` | org admin (MFA checked) | Team chat row on the admin team page; non-member banner; first post tagged "Admin"; the room then in the Chat tab; Back to the team page | US4-AS1..AS3 |
| `e2e/flows/chat-012-us5-archived-readonly.yaml` | guardian | Archived section below the active room; history reads; read-only bar instead of the composer; a post to the archived room refused 409 | US5-AS5 |
| `e2e/flows/chat-012-us6-report.yaml` | guardian, then admin | Report with a note; sheet closes and "Reported." is announced; the admin's notice in Activity (none for sender or reporter); the report page with earlier text; Remove message; Close report; Back to Activity; one audit entry each | US6-AS1..AS6, SC-005 |
| `e2e/flows/chat-012-nav-01-push-opens-room.yaml` | guardian | A chat push `{ v: 1, chatPostId }` opens the room at that post; Back returns to the Chat root. The banner tap is unconfirmed (fallback: the jest test of `pushTargetFromResponse`) | US1-AS8, SC-004 |
| `e2e/flows/chat-012-a11y.yaml` | guardian | The list, room (reply, edited, removed, mention, reaction), composer at 940 characters ("60 left"), the menu and room info render and stay reachable in dark mode (iPhone 15) and at the largest text (iPhone SE); screenshots kept for a manual look | SC-006, Principle XI |

When runs resume (check `uptime` first; use full prefixes, `a11y` needs the dark and xxxl passes):
`scripts/verify --flows chat-012-us1,chat-012-us2,chat-012-us3,chat-012-us4,chat-012-us5,chat-012-us6,chat-012-nav-01` on iPhone 15, then `chat-012-a11y`. To confirm on the first run: the nav-01 banner tap, swipe-to-reply, `longPressOn`, the tab badge label, and whether the report page reuses the remove dialog (us6).
