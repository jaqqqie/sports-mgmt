# 012 team chat: coverage matrix (T088 audit, 2026-12-07)

Run results (this tree): contracts chat 50/50, domain chat 40/40, API unit chat-*+push-chat 80/80, mobile jest (23 suites, 395 tests) all pass, API integration chat-*.test.ts (9 files, 139 tests) each run alone, all pass. pgTAP 095-100 and edited older files: read, not run (UNRUN). e2e chat-012-* (8 flows): UNRUN. Full scripts/verify: not run by this audit. No `TEMPORARY (stage 4` markers remain outside scripts/verify's own text.

Legend: PASS = test exists and was run green; PGTAP = mapped by reading, not run; E2E = flow only, unrun.
Short names: API-rooms/posts/... = apps/api/test/integration/chat-*.test.ts; M-* = apps/mobile/test/screens/chat-*.test.tsx.

## Functional requirements
| Req | Tests | Status |
|---|---|---|
| FR-001 one room per team | 095 (premise, FR-025 by construction), API-rooms ("deleting the team"), 100 §1 | PASS (API) / PGTAP |
| FR-002 membership set | 100 §1-5 (seed, child off/moved/withdrawn/removed, two ways in), API-membership (16) | PASS / PGTAP |
| FR-003 admin read/post/remove, "posted" state | 096 §5-6, API-rooms (US4-2 header), API-push (admin who posted), M-mfa banner tests, chat-info (no Mute until posted) | PASS / PGTAP |
| FR-004 head coach removes, by permission data | API-posts (head coach removes; assistant 404), 097 §9, 094 (own_team_chat.moderate row), M-menu | PASS / PGTAP |
| FR-005 isolation, 3 orgs, every table | 096 (Chargers/Mustangs/Wimberley, 8 tables x 4 ops, sm_operator/api_service/anon), API-isolation (29) | PASS / PGTAP |
| FR-006 post fields, 1-1000, no move | 095 §3 CHECKs, API-posts (1,000 code points, 1,001 = 422), contracts, domain, M-composer | PASS / PGTAP |
| FR-007 idempotent send | API-posts (replay 200), API-concurrency (10 parallel), 097 §2, M-composer (lost reply retry) | PASS / PGTAP |
| FR-008 edit 15 min, conflict | API-posts (window, stale version 409), 097 §3, M-remove (edit tests) | PASS / PGTAP |
| FR-009 remove, placeholder, no text, reactions dropped | API-posts, API-reactions-in-posts, 097 §4, M-remove, M-room | PASS / PGTAP |
| FR-010 audit per edit/removal, none on send | API-posts (audit counts), 098 §2, 095 §5 | PASS / PGTAP |
| FR-011 removed/replaced text only in report | 095 §6, 096 §9, 099 §2/§8, API-reports (page shows earlier/removed text), API-posts (text null) | PASS / PGTAP |
| FR-012 six reactions, one each, who gave | API-posts (PUT/DELETE, reactors), 097 §5, M-reactions, M-menu | PASS / PGTAP |
| FR-013 mention as reference, current name | API-posts (mentions via quote/mention 422), M-mentions, M-room (highlight) | PASS |
| FR-014 typing, not stored/pushed, 5 s | API-live (relay, rate limit, ignored when denied), M-typing (13), chat-live-protocol | PASS |
| FR-015 unread rules, join point (Q6) | API-membership (Q6 moved and back), API-rooms (101 unread = 100), 099 §3-4, domain | PASS / PGTAP |
| FR-016 push recipients, constant body, mute, open | API-push (10), push-chat unit, 098 §4-5, API-live (open viewer skips) | PASS / PGTAP |
| FR-017 consent wording versions | API-consent (9), M-consent-gate, M-consent-wording, account-chat-hints, 099 §9, 098 | PASS / PGTAP |
| FR-018 mute per adult per room | API-rooms (mute), M-info, 097 §6 | PASS / PGTAP |
| FR-019 no notices from posts | API-push ("makes no notice"), 098 §3 | PASS / PGTAP |
| FR-020 archived season/team read-only | API-membership (409 season_archived, team_archived), 100 §3, M-lifecycle | PASS / PGTAP |
| FR-021 leaving loses room at once, queued push skipped | API-membership (skipped_chat_rule), API-push, 100 §2, 098 §5 | PASS / PGTAP |
| FR-022 team delete cascades | API-membership ("deleting the team"), 095 §7, API-reports (410 after delete) | PASS / PGTAP |
| FR-023 tags, avatar, org-zone time, no child name | API-posts (head tag), API-membership (name/tag kept), M-room, M-list ("no child's name"), M-report-page | PASS |
| FR-024 info: coaches/admins named, families count | API-rooms (people), M-info ("Families: 9" with named parents in read) | PASS |
| FR-025 no 1:1, no minors | 095 §2 (by construction) | PGTAP |
| FR-026 deliberate exposure, count only | M-info, API-rooms (people read), 096 | PASS / PGTAP |
| FR-027 nothing to outside services | No dedicated test. Indirect: constant push body (push-chat unit, API-push) and live-socket-only transport | PARTIAL (see gaps) |
| FR-028 no personal data in logs | chat-log-redaction unit, chat-live-protocol [logs], API-live log test | PASS |
| FR-029 data-model states purpose/sensitivity | No test (doc requirement; checked by the review gate only) | UNCOVERED |
| FR-030 report: once per post, note 500, notices, audit, sender never told | API-reports (13), 097 §7-8, 098 §2-3, 099 §8, M-report, M-report-page | PASS / PGTAP |
| FR-031 a11y labels, polite typing, badge, big text, non-long-press actions | M-room (label), M-reactions (names), M-typing (polite), tabs-chat (badge label), M-menu (a11y actions), M-composer, e2e chat-012-a11y (largest size, SE + 15), VoiceOver pass = release blocker 28(b) | PASS (jest) / E2E UNRUN |

## Success criteria
| SC | Tests | Status |
|---|---|---|
| SC-001 exact push set | API-push, push-chat, 098 §4-5, API-membership | PASS / PGTAP |
| SC-002 live while open | API-live, M-room (changed -> /changes, 5 s fallback), e2e us1 | PASS / E2E UNRUN |
| SC-003 outsiders read 0 | API-isolation, 096, API-live (denied) | PASS / PGTAP |
| SC-004 closed-app guardian push, no names | API-push + push-chat (constant body); real device delivery: e2e nav-01 (banner tap UNCONFIRMED by its own note) | PASS (server) / E2E UNRUN |
| SC-005 one audit per removal/edit, text unreadable | API-posts, 098 §2, 096 §9 | PASS / PGTAP |
| SC-006 a11y at largest text, SE + 15 | e2e chat-012-a11y only | E2E UNRUN |

## User stories
| Scenario | Tests | Status |
|---|---|---|
| US1-1 tab + badge, 99+, hidden if no room | tabs-chat, API-rooms | PASS |
| US1-2 list rows, time labels, mute, "@" | M-list, API-rooms | PASS |
| US1-3 empty room text | M-room | PASS |
| US1-4 oldest top, separators, grouping, New messages divider, links | M-room | PASS |
| US1-5 composer, counter, Sending, trim | M-composer, API-posts | PASS |
| US1-6 others see it live; list/badge on refresh | API-live, M-room, M-list, tabs-chat | PASS |
| US1-7 offline retry, no duplicate | M-composer, API-posts replay | PASS |
| US1-8 push opens room at post (behind biometric lock) | chat-push-target, M-push-open, e2e nav-01. Biometric-lock part: no test (existing 001 lock covers cold open; not asserted for chat) | PASS / E2E UNRUN; lock part UNCOVERED |
| US1-9 room info | M-info | PASS |
| US1-10 mute, mention exception | API-rooms (muted badge), API-push, M-info | PASS |
| US2-1 menu, swipe right | M-menu (menu); swipe gesture e2e us1 only | PASS / swipe E2E UNRUN |
| US2-2 reply and quote behaviour | M-menu (quote, removed, edited, scroll/around) | PASS |
| US2-3 chips, who reacted, no push/unread | M-reactions, API-push (reactions push nothing) | PASS |
| US2-4 edit window, refusal text, no push except new mentions | M-remove, API-posts, API-push | PASS |
| US2-5 remove sheet and result | M-remove, API-posts | PASS |
| US2-6 assistant/guardian cannot, direct calls too | API-posts (404 with control), M-menu | PASS |
| US2-7 audit; text kept | API-posts, 098 | PASS / PGTAP |
| US3-1 mention list order, no outsiders | M-mentions, API-isolation (422 outside room) | PASS |
| US3-2 mention push once, even muted | API-push, M-room | PASS |
| US3-3 typing lines, expiry, never stored | M-typing, API-live | PASS |
| US4-1 Team chat row, archived read-only | team-page-chat | PASS |
| US4-2 banner, reading marks nothing | M-mfa banner tests, API-rooms | PASS |
| US4-3 first post adds room, pushes after, "Admin" tag | API-push, API-rooms, M-info | PASS |
| US4-4 admin who is also member: member tag, keeps remove | 096 / API-isolation ("Chargers admin ... as moderator"), API-rooms (admin member of other team) | PARTIAL: no mobile or API test of an admin who is a guardian/coach of THIS room keeping the removal right |
| US4-5 other org/registrar/treasurer/league admin refused | API-isolation, 096 | PASS / PGTAP |
| US5-1 one room per team | 095/100, API-rooms | PASS |
| US5-2 guardian joins, history readable | API-membership | PASS |
| US5-3 guardian leaves, posts stay | API-membership, 100 | PASS |
| US5-4 coach leaves | API-membership | PASS |
| US5-5 archived read-only, "Archived" group | API-membership, M-lifecycle, M-list, team-page-chat | PASS |
| US5-6 rename | API-membership | PASS |
| US5-7 delete team | API-membership, 095 | PASS |
| US6-1 report sheet, sender not told | M-report, API-reports | PASS |
| US6-2 "already reported" | M-report, API-reports | PASS |
| US6-3 notices to admins except sender; MFA gates open, not notice | API-reports, API-isolation (mfa_required), 098 §3, M-notice-text | PASS / PGTAP |
| US6-4 report page, close, reporter notice | M-report-page, API-reports | PASS |
| US6-5 audit per report/remove/close | API-reports, 098 §2 | PASS / PGTAP |
| US6-6 removed post still shows text | M-report-page, API-reports | PASS |
| US6-7 removed post cannot be reported | M-report, API-reports | PASS |
| Changed after approval (5 rows: Q6 join-point unread, Q3 "Not now" = no, Q4 invite.v3 only, MFA gates opening, "Coach" tag) | API-membership, M-consent-gate/wording (Not now, invite.v3, 007 unchanged), API-consent, API-reports/isolation, API-posts/M-room | PASS |

## Edge cases
Guardian with two kids / guardian+coach / two orgs / no players / no coach: 100 §4-5, API-rooms, API-membership (two-room alice in API-isolation). Sender leaves: API-membership. No push to sender: API-push. Burst: API-push (one per post only partly: "burst" not asserted). Two concurrent edits: API-concurrency + M-remove. Removed post cannot be edited/reacted/quoted: API-posts. Push consent absent still unread: API-consent / API-push.

## Navigation and focus contract
| Row | Tests | Status |
|---|---|---|
| Chat root (focus heading; Back to row; scroll restore) | M-list (focus, row focus on Back); scroll-position restore not asserted | PASS (scroll: UNCOVERED) |
| Room (focus first unread/newest, no keyboard; push -> Back to Chat root; no-longer-in-chat sentence) | M-room, M-push-open, M-stack, M-lifecycle | PASS |
| Room info sheet | M-info | PASS |
| Menu and who-reacted sheet | M-menu, M-reactions | PASS |
| Remove confirmation (focus, Cancel, placeholder focus, "Message removed.") | M-remove | PASS |
| Admin team page Team chat row, Back focus | team-page-chat, M-stack | PASS |
| Admin room (banner focus, Back to team page) | M-mfa banner tests, M-stack | PASS |
| Report sheet | M-report | PASS |
| Report page (heading focus, Open in chat, Report closed. announced, 404/410 not-available, Back to Activity) | M-report-page, M-stack | PASS |
| Leaving controls (Chat tab keeps draft; Activity/Admin roots) | M-stack, session-drafts, M-composer, M-lifecycle | PASS |
Stack simulation: chat-stack.test.tsx covers push-resolver replace, dismissTo, Admin and Activity openers.

## UNCOVERED / FAILING
FAILING: none.

UNCOVERED or weak:
1. FR-029 (purpose and sensitivity stated in data-model for each new table/field): add a doc-lint or pgTAP check that every chat_* column has a `comment on column` (or a script grepping data-model.md for every chat table column).
2. FR-027 (nothing sent to outside services): add an API test that sends, edits, reacts and mentions with `fetch`/the push provider stubbed and asserts the provider payload equals the constant body and nothing else was called (extend chat-push.test.ts).
3. US1-8 biometric-lock clause: a jest test that a chat push cold start with the lock on shows the lock first, then opens the room (mirror the notice test).
4. US4-4: a test that an admin who is a member of the room (coach or guardian of the team) gets the member tag and keeps remove-any-post (API-posts or 097).
5. Nav contract "Chat root restores scroll position": no assertion in chat-list.
6. US2-1 swipe-right reply: only e2e (unrun).
7. "Burst of posts gives one push per post" edge case: add a three-post burst assertion in chat-push.
8. SC-006 and the a11y half of FR-031 at the largest text size: e2e only (unrun); VoiceOver pass is release blocker 28(b).
9. All 8 chat-012 e2e flows and all pgTAP files (095-100 and edited 030, 032, 037-039, 044, 053, 061, 071, 072, 092, 094) are UNRUN here; the full scripts/verify must run them.
