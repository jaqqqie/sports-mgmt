# Quickstart: 012, team chat

1. `nvm use && pnpm install` (adds `ws` ^8 to `@sm/api`). Start the local stack as in `CLAUDE.md` (Docker running), then `pnpm exec supabase db reset` (migrations through 72). `DATABASE_LISTEN_URL` is optional locally: the API falls back to `DATABASE_URL`, a direct connection, which supports LISTEN.
2. Set up as 011's quickstart step 2:
   - an org with two admins who passed the second step;
   - "Fall 2027" with `3rd–4th Navy` (a head coach and an assistant, accepted);
   - two children registered by two guardians and put on Navy;
   - `3rd–4th Gold` with another child.

   Then `pnpm --filter @sm/api dev`.
3. As the head coach (`/v1/chat`):
   - `GET /badge` → `showTab: true`, `unread: 0`. `GET /rooms` → Navy under `active`, `lastPost: null`.
   - `POST /rooms/<navy>/posts` `{"postId":"<new uuid>","text":"\n\nThursday's practice moves to Field 4\n\n","quotePostId":null,"mentionAdultIds":[]}` → 201. The stored text has no blank lines at either end. The same body again → 200 `replayed: true`, and still one post.
   - `GET /rooms/<navy>/posts` → `posts[0]` has **exactly** `ChatPost`'s keys, `sender.tag: "Head coach"`, `can.edit: true` and `editableUntil` about 15 minutes ahead.
4. As a guardian of a Navy child:
   - `GET /badge` → `unread: 1`. `GET /rooms` → the row's `lastPost.preview` and `unread: 1`.
   - `GET /rooms/<navy>/posts?anchor=unread` → the post is first; `GET /rooms/<navy>` → `firstUnread` set.
   - `POST /rooms/<navy>/read` `{"through":"<post cursor>"}` → 204; then `GET /badge` → `unread: 0`.
   - Reply: `POST …/posts` with `quotePostId` → the reply's `quote.senderName` is the coach's.
   - `PUT /posts/<id>/reactions/thumbs_up` → `reactions: [{emoji:"thumbs_up",count:1,mine:true}]`. `PUT` again: unchanged. `DELETE` → `[]`.
   - `PATCH` another adult's post → 404. `POST /posts/<coach post>/remove` → 404.
   - `GET /rooms/<gold>` → 404 (not their child's team).
5. Mute and mentions: as the head coach, `PUT /rooms/<navy>/mute {"muted":true}`. As the assistant, post `"@<Coach Name> can you confirm?"` with `mentionAdultIds: [<coach id>]` → 201.
   - In the database: `select status, chat_post_id from app.push_outbox order by id desc limit 10`. There is a row for the coach despite Mute (mentioned) and none for the assistant.
   - A post without the mention gives no row for the coach.
6. Pushes and consent (`PUSH_SENDER=fake`):
   - a guardian whose latest consent on the installation is `push.guardian_notices.v1` → their chat rows end `skipped_no_consent`. After `PUT /v1/push-registrations/<inst>` with `consentWordingVersion: "push.guardian_notices.v2"`, the next post's row is `sent`;
   - the fake sender's message has `data: {"v":1,"chatPostId":"…"}` and `body: "You have a new update."`;
   - `GET /v1/chat/consent-asks?installationId=<inst>` → `["guardian_notices"]` before that, `[]` after.
7. Live (the integration test `chat-live.test.ts` is the check; by hand: `npx wscat -c ws://localhost:8787/v1/chat/live -H "Authorization: Bearer <jwt>"`):
   - after `ready`, send `{"t":"watch","teamId":"<navy>","viewerId":"<new uuid>"}` → `watching`;
   - post from another adult → `{"t":"changed","teamId":"<navy>"}` within moments, and no text in the message;
   - that adult's push row ends `skipped_chat_rule` while the socket watches (presence), and `sent` after an `unwatch` (once 35 s have passed, or after a clean close);
   - `{"t":"typing"}` from the other adult's socket → `{"t":"typing","teamId":…,"adultId":…}` on this one;
   - a bad token → HTTP 401, no upgrade.
8. Edits and removals:
   - edit within 15 minutes → `version: 2`, `edited: true`. Then, as the database owner (`postgres`, a superuser) in **one transaction**: `begin; set local session_replication_role = replica; update app.chat_post set created_at = now() - interval '16 minutes' where id = …; commit;`. The replica role skips user triggers for that transaction only, so `chat_post_guard` (which refuses `created_at` changes) and the audit-coverage trigger don't fire; the CHECKs still apply. Tests use the same snippet (pgTAP `097`, API `setPostCreatedAt`). The next edit → 409 `chat_edit_window_closed`;
   - the head coach removes the guardian's post → `removed: true`, `text: null`, reactions `[]`; `select kind, body from app.chat_post_history` has it; `select action, after from audit.entry order by id desc limit 3` has no text;
   - the assistant removing another's post → 404.
9. Reports: as a guardian, `POST /posts/<assistant post>/report {"reportId":"<uuid>","note":"Not OK"}` → 201; again with a new id → 409 `chat_already_reported`.
   - Each admin's `GET /v1/notices` has `admin_chat_post_reported` with `target: {type:"chat_report", …}`.
   - `GET /v1/admin/orgs/<org>/chat-reports/<id>` → the post with `earlierTexts` and `removedText`.
   - `POST /posts/<id>/remove {"reportId":…}` → removed; `POST …/close {"expectedVersion":1}` → `version: 2`.
   - The guardian's `GET /v1/notices` has `chat_report_closed`.
10. Lifecycle:
    - take the child off Navy (010) → that guardian's `GET /rooms/<navy>` → 404, and their queued push rows end `skipped_chat_rule`;
    - archive the season → `POST …/posts` → 409 `season_archived`, the reads still work, and `GET /rooms` lists the room under `archived`;
    - delete an empty team that had a post (as admin) → `select count(*) from app.chat_post where team_id = …` → 0.
11. On a phone: per the plan's "Phone flows", with `scripts/verify --flows chat-012-…` (check `uptime` first: see the user's note on load). Use `scripts/verify --quick` while working, and `scripts/verify` at stage 6.
