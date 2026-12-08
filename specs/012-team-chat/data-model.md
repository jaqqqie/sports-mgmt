# Data model: 012, team chat

Migrations 70–73:
- `20261207000070_70_enums_012.sql`
- `20261207000071_71_chat_schema.sql`
- `20261207000072_72_chat_commands.sql`
- `20261207000073_73_chat_review_fixes.sql` (stage 7 review fixes; see "Migration 73" below)

The timestamp is the implementation date and must sort after `20261206000069`.
- Re-created functions are copied from their live bodies (`pg_get_functiondef` after a fresh reset at 69). Only what is listed changes, and each changed line is marked `-- 012`.
- New functions are `security definer` with `set search_path = ''`, and `stable` where they only read.
- New error codes `SM051`–`SM053` are in contracts §Errors.

Live bodies this file was written against (research F13–F25, read from the running database at 69):
- `app.dispatch_claim`, `app.dispatch_mark`, `app.notice_purpose`, `app.notice_wordings`;
- `app.record_consent`, `app.record_consent_for`, `app.register_push`, `app.unregister_push`;
- `app.notify`, `app.notify_admin`, `app.notify_org_admins`;
- `authz.my_team_ids_with`, `authz.my_child_team_ids`, `authz.my_active_child_ids`, `authz.has_permission`;
- `app.role_holds_permission`, `app.display_name`, `app.write_schedule_audit`, `app.delete_team`, `app.archive_team`, `app.archive_season`;
- `entry_action_check`, `audit_entry_select`; the policies on `notice`, `push_outbox`, `team`, `team_assignment`, `season_registration`, `adult`.

## 1. Migration 70: enum labels (alone: a new label can't be used in the transaction that adds it)

```sql
alter type app.permission_key add value 'team_chats.read';
alter type app.permission_key add value 'team_chats.moderate';
alter type app.permission_key add value 'chat_reports.manage';
alter type app.permission_key add value 'own_team_chat.participate';
alter type app.permission_key add value 'own_team_chat.moderate';
alter type app.notice_kind add value 'admin_chat_post_reported';
alter type app.notice_kind add value 'chat_report_closed';
alter type app.notice_kind add value 'staff_chat_report_closed';
alter type app.notice_kind add value 'admin_chat_report_closed';
alter type app.push_status add value 'skipped_chat_rule';
```

None of these equals a role key (`org_admin`, `coach`, `registrar`, `treasurer`, `league_admin`). The kinds' prefixes decide their purpose in the unchanged `app.notice_purpose` (research R17).

## 2. Migration 71: types, permissions, grants, schema, policies

### 2.1 New types and sequences

```sql
create type app.chat_place as enum ('team_staff', 'org_moderator', 'family');   -- the sender's place in the room (research R15)
create type app.chat_emoji as enum ('thumbs_up', 'heart', 'laugh', 'wow', 'sad', 'pray');   -- 👍 ❤️ 😂 😮 😢 🙏, in this order
create type app.chat_history_kind as enum ('edited', 'removed');
create sequence app.chat_post_seq as bigint;   -- post order (research R11)
create sequence app.chat_rev_seq as bigint;    -- change order (research R11)
```

The sequences are owned by the migration owner. No app role gets USAGE; only definer functions call `nextval`.

### 2.2 Permissions

| key | description | needs_mfa | area |
|---|---|---|---|
| `team_chats.read` | Open and read the team chat of any team in the org. | true | admin |
| `team_chats.moderate` | Post in any team chat of the org and remove any message. | true | admin |
| `chat_reports.manage` | Get reported team chat messages, read them with their earlier and removed text, and close the report. | true | admin |
| `own_team_chat.participate` | Read and post in the team chat of the teams I'm assigned to. | false | teams |
| `own_team_chat.moderate` | Remove any message in the team chat of the teams I'm assigned to. | false | teams |

### 2.3 `app.assert_role_definitions()` re-created (M69 body; research R10)

These `SM031` blocks are added, each evaluated per role:
1. `team_chats.read` held without `season_setup.read`.
2. `team_chats.moderate` or `chat_reports.manage` held without `team_chats.read`.
3. `own_team_chat.participate` held without `own_teams.read`.
4. `own_team_chat.moderate` held role-wide **or in any position** without `own_team_chat.participate` held role-wide.
5. A `role_position_permission` row for `own_team_chat.participate`. It is never granted by position: `app.chat_member_rooms` reads `role_permission` only, as ADR 0017's rule 8 does for `own_team_schedules.read`.

### 2.4 Role grants (end of 71; three `role.changed` entries, M69 shape)

```sql
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['team_chats.read', 'team_chats.moderate', 'chat_reports.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['own_team_chat.participate']::app.permission_key[])
  from app.role r where r.key = 'coach';
select ops.define_role_positions('coach',
  array(select pp.permission_key from app.role_position_permission pp where pp.role_key = 'coach' and pp.position = 'head')
    || array['own_team_chat.moderate']::app.permission_key[],
  array(select pp.permission_key from app.role_position_permission pp where pp.role_key = 'coach' and pp.position = 'assistant'));
```

- All three run in one transaction, so the deferred assert sees the final state.
- The coach description is **unchanged** (no FR asks for it; this avoids 011's F14 pin churn).
- Registrar, treasurer and league admin are untouched.

### 2.5 Tables

All `organization_id` columns are `not null`. RLS is enabled on every table. No table gets an INSERT, UPDATE or DELETE grant for any app role; writes go only through §3's commands.

#### `app.chat_room`: the room's lock and anchor (research R9)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `team_id` | uuid pk | FK `(team_id, season_id, organization_id)` → `app.team (id, season_id, organization_id)` **on delete cascade** (FR-022) | the room = the team | none |
| `organization_id` | uuid | | policy key | none |
| `season_id` | uuid | | archive check | none |
| `created_at` | timestamptz default now() | | | none |

- Unique `(team_id, organization_id)`, for the child tables' composite FKs.
- Created by the first write to the room (`app.chat_room_lock`), never deleted except by cascade.

#### `app.chat_post` (Key Entity "Post", FR-006)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid pk | the app's `postId` (ADR 0014) | idempotent send | none |
| `team_id`, `organization_id` | uuid | FK `(team_id, organization_id)` → `chat_room` on delete cascade | which room; a post can't move (no command changes it; trigger refuses) | none |
| `seq` | bigint not null unique default `nextval('app.chat_post_seq')` | | order, history paging, read point | none |
| `rev` | bigint not null default `nextval('app.chat_rev_seq')` | re-assigned on every change | `GET …/changes` | none |
| `sender_adult_id` | uuid not null | FK `app.adult` on delete cascade | who sent it | personal (name via join) |
| `sender_place` | `app.chat_place` not null | | tag kind at send (FR-023) | none |
| `sender_tag` | text null | `(sender_place = 'family') = (sender_tag is null)`; 1..60 | "Head coach", "Coach", "Admin" from role data at send | none |
| `body` | text null | `(removed_at is null) = (body is not null)`; `char_length` 1..1000; `body is not distinct from app.chat_normalize_text(body)` (constraint `chat_post_body_normalized`; a removed post's null body passes) | the current text | **free text by adults; may hold anything** (spec Edge Cases) |
| `quote_post_id` | uuid null | FK `(quote_post_id, team_id)` → `chat_post (id, team_id)` (same room); `<> id` | quoted reply (US2-2) | none |
| `created_at` | timestamptz not null default now() | | send time; edit window | none |
| `edited_at` | timestamptz null | | "Edited" | none |
| `version` | int not null default 1 | `>= 1`; bumped by edit | edit conflicts (FR-008) | none |
| `removed_at` | timestamptz null | | "Message removed" | none |
| `removed_by_adult_id` | uuid null | FK `app.adult` on delete set null; null when `removed_at` is null | who removed it (audit and report only; never returned by room reads) | personal |

- Unique `(id, team_id)`.
- Indexes: `chat_post_by_room (team_id, seq)`, `chat_post_by_rev (team_id, rev)`, `chat_post_by_room_time (team_id, created_at)` (the join cut-off, gate Q6), `chat_post_by_sender (sender_adult_id)`.
- Trigger `chat_post_guard` (BEFORE UPDATE): refuses a change to `id, team_id, organization_id, seq, sender_adult_id, sender_place, sender_tag, quote_post_id, created_at` (`SM009`), and any change to a row whose `old.removed_at` is set except the cascade path (`SM051`). As built: the guard lets a removed post's `removed_by_adult_id` go null (the FK's `on delete set null` when the remover's account is erased).
- Trigger `chat_post_require_audit` (AFTER UPDATE, deferrable initially deferred): `audit.require_entry()` fires only when `body`, `removed_at` or `edited_at` changed (`WHEN` clause). A reaction's `rev` bump writes no entry. Inserts are not covered (FR-010).

#### `app.chat_post_history` (Key Entity "Post history", FR-011; append-only)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | bigint identity pk | | | none |
| `post_id` | uuid not null | FK `chat_post` on delete cascade | | none |
| `team_id`, `organization_id` | uuid not null | | | none |
| `kind` | `app.chat_history_kind` not null | | replaced by an edit, or removed | none |
| `body` | text not null | 1..1000 | the text as it was | **free text; the most sensitive column of the slice** (US4: may hold another family's phone number) |
| `recorded_at` | timestamptz not null default now() | | when | none |
| `by_adult_id` | uuid null | FK `app.adult` on delete set null | who edited or removed | personal |

- RLS enabled, **no policy, no grant** to any app role.
- BEFORE UPDATE trigger raises `SM009`; no DELETE except the cascade from `chat_post`.
- The only reader is `app.chat_report_detail` (§3.5).

#### `app.chat_mention` (FR-013)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `post_id` | uuid | FK `chat_post` on delete cascade | | none |
| `adult_id` | uuid | FK `app.adult` on delete cascade | who is mentioned | personal |
| `team_id`, `organization_id` | uuid | | | none |
| `snapshot` | text not null | 1..200; `= '@'`-less display name at insert | the text to find in `body` (research R14) | personal (a name) |

- Primary key `(post_id, adult_id)`; index `chat_mention_by_adult (adult_id, team_id)`.
- At most 20 per post (command).

#### `app.chat_reaction` (FR-012)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `post_id` | uuid | FK `chat_post` on delete cascade | | none |
| `adult_id` | uuid | FK `app.adult` on delete cascade | who reacted | personal |
| `emoji` | `app.chat_emoji` | | | none |
| `team_id`, `organization_id` | uuid | | | none |
| `created_at` | timestamptz default now() | | order of "who reacted" | none |

Primary key `(post_id, adult_id, emoji)`. Removing a post deletes its reactions (FR-009).

#### `app.chat_room_state` (Key Entity "Room state per adult")

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `team_id` | uuid | FK `app.team (id)` on delete cascade | | none |
| `adult_id` | uuid | FK `app.adult` on delete cascade | | none |
| `organization_id` | uuid not null | | | none |
| `read_seq` | bigint not null default 0 | only grows | read point across devices (FR-015) | none |
| `muted` | boolean not null default false | | Mute (FR-018) | none |
| `admin_posted_at` | timestamptz null | set once, by the first post of an adult who isn't a member | "admin who has posted" (FR-003) | none |
| `updated_at` | timestamptz not null default now() | | | none |

Primary key `(team_id, adult_id)`. The FK goes to `team`, not `chat_room`, because a read point or Mute can exist before the first post.

#### `app.chat_report` (Key Entity "Report", FR-030)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid pk | the app's `reportId` (ADR 0014) | | none |
| `post_id` | uuid not null | FK `chat_post` on delete cascade | the post | none |
| `team_id`, `organization_id` | uuid not null | | | none |
| `reporter_adult_id` | uuid not null | FK `app.adult` on delete cascade | who reported (admins only; never the sender) | personal |
| `reporter_place` | `app.chat_place` not null | | which "closed" kind to send (research R17) | none |
| `note` | text null | trimmed, 1..500 | the reporter's note | free text |
| `created_at` | timestamptz not null default now() | | | none |
| `closed_at` | timestamptz null | | | none |
| `closed_by_adult_id` | uuid null | FK `app.adult` on delete set null; null while open | "Closing records who closed it" | personal |
| `version` | int not null default 1 | | edit conflicts on close | none |

- Unique `(post_id, reporter_adult_id)`: "once per post" (`SM053`).
- Index `(organization_id, created_at desc)`.

#### `app.chat_viewer`: presence for push suppression (research R5)

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid pk | the app's `viewerId` (one per opened room screen) | | none |
| `adult_id` | uuid not null | FK `app.adult` on delete cascade | | low: which room an adult has open, at most 35 s |
| `team_id` | uuid not null | FK `app.team` on delete cascade | | none |
| `expires_at` | timestamptz not null | `now() + 35 s` at each refresh | | none |

- Indexes `(team_id, adult_id, expires_at)` and, from migration 73, `chat_viewer (expires_at)` (the sweep).
- RLS, no policy, no grant. Rows expire and are swept (`app.chat_viewer_sweep`, maintenance loop).

#### Changed tables

```sql
alter table app.push_outbox alter column notice_id drop not null,
  add column chat_post_id uuid references app.chat_post (id) on delete cascade,
  add constraint push_outbox_one_subject check (num_nonnulls(notice_id, chat_post_id) = 1);
create index push_outbox_by_chat_post on app.push_outbox (chat_post_id) where chat_post_id is not null;
alter table app.notice add column chat_report_id uuid references app.chat_report (id) on delete set null;
```

- Every existing outbox row has a `notice_id`, so the CHECK holds.
- No column is rewritten (a nullable column with no default).

### 2.6 Policies and grants

```sql
-- select only; every non-admin reader goes through §3.5's definer reads (ADR 0015)
create policy chat_room_select     on app.chat_room     for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_post_select     on app.chat_post     for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_mention_select  on app.chat_mention  for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_reaction_select on app.chat_reaction for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_room_state_select on app.chat_room_state for select to authenticated using (adult_id = (select authz.current_adult_id()));
create policy chat_report_select   on app.chat_report   for select to authenticated using (organization_id in (select authz.my_org_ids_with('chat_reports.manage')));  -- as amended by migration 73: also `and not app.chat_report_post_is_mine(post_id)`
grant select on app.chat_room, app.chat_post, app.chat_mention, app.chat_reaction, app.chat_room_state, app.chat_report to authenticated;
-- chat_post_history, chat_viewer: RLS on, no policy, no grant
```

- No existing policy changes. In particular, `team`, `team_assignment`, `season_registration`, `adult`, `notice`, `push_outbox` and `audit.entry` keep their text.
- `push_outbox`'s dispatcher policies already cover the new column.

### 2.7 Audit

`entry_action_check` is re-created as M69's list plus `chat_post.edited`, `chat_post.removed`, `chat_report.made`, `chat_report.closed`. No column is added (research R16).

## 3. Migration 72: functions

### 3.1 Membership core (internal, granted to no app role; research R9)

| Function | Body |
|---|---|
| `app.chat_normalize_text(p text) returns text` (immutable; **created in migration 71**, because the `chat_post` CHECK needs it before migration 72) | `regexp_replace(regexp_replace(p, '^([ \t\r\f\v]*\n)+', ''), '(\n[ \t\r\f\v]*)+$', '')`, then `null` if `btrim(result, E' \t\r\n\f\v') = ''`. Used by the CHECK and the commands (research R22) |
| `app.chat_member_rooms(p_adult uuid) returns table (team_id uuid, organization_id uuid, place app.chat_place, tag text, joined_at timestamptz)` (stable) | One row per team. **Staff** = `team_assignment a` (`a.adult_id = p_adult`, `a.status = 'active'`), `membership m` (`m.id = a.membership_id`, `m.status = 'active'`), `exists role_permission(m.role, 'own_team_chat.participate')`, `role r`: `place 'team_staff'`, `tag = case when a.position = 'head' then r.head_label else r.label end`, path start `greatest(a.created_at, m.started_at)`. **Family** = `guardianship g` (`g.adult_id = p_adult`, `status 'active'`) → `season_registration s` (`s.child_id = g.child_id`, `s.status = 'active'`, `s.team_id is not null`) → `team_spot sp` (`sp.registration_id = s.id`, `sp.ended_at is null`): `place 'family'`, `tag null`, path start `greatest(g.started_at, sp.started_at)`. Staff wins the place and tag when both (`order by place = 'family'`). **`joined_at` = `min` of the path starts over every current path of either kind** (gate Q6; research F27, R12). Archived teams and seasons **included**. Never reads `role_position_permission` (rule 5) |
| `app.chat_member_place(p_team uuid, p_adult uuid) returns table (place app.chat_place, tag text, joined_at timestamptz)` (stable) | `select place, tag, joined_at from app.chat_member_rooms(p_adult) where team_id = p_team` |
| `app.chat_unread_floor(p_team uuid, p_read_seq bigint, p_joined_at timestamptz) returns bigint` (stable) | the seq below which nothing counts as unread: `greatest(p_read_seq, coalesce((select min(seq) - 1 from app.chat_post where team_id = p_team and created_at > p_joined_at), (select coalesce(max(seq), 0) from app.chat_post where team_id = p_team)))`. A null `p_joined_at` (an admin reading without having posted, who has no unread) gives the room's current `coalesce(max(seq), 0)`, so nothing counts as unread |
| `app.adult_holds_permission(p_adult uuid, p_org uuid, p_permission app.permission_key) returns boolean` (stable) | `exists (select 1 from app.membership m where m.adult_id = p_adult and m.organization_id = p_org and m.status = 'active' and app.role_holds_permission(m.role, p_permission))`. Sessionless, so no MFA freshness. Used only for pushes, the admins-who-posted list and report recipients (research R18) |
| `app.chat_moderator_tag(p_org uuid, p_adult uuid) returns text` (stable) | `r.label` of the adult's active membership in `p_org` whose role holds `team_chats.moderate`, first by `r.sort_order, r.key`; null if none ("Admin" from data) |
| `app.chat_people(p_team uuid) returns table (adult_id uuid, place app.chat_place, tag text, grp int, position_rank int)` (stable) | Members of the team (staff and families, via the same joins as `chat_member_rooms` but keyed on the team: active assignments of roles holding `own_team_chat.participate`, active guardians of children with an active registration on the team), plus admins who have posted: `chat_room_state.admin_posted_at is not null` and `adult_holds_permission(adult, org, 'team_chats.read')` and not a member, `place 'org_moderator'`, `tag = chat_moderator_tag`. `grp`: 1 staff, 2 admins, 3 families (US3-1 order). `position_rank`: head 0, else 1. The one source for push recipients, mention validation and the people read |
| `app.chat_room_lock(p_team uuid) returns app.chat_room` | `insert into app.chat_room select t.id, t.organization_id, t.season_id from app.team t where t.id = p_team on conflict do nothing`; `select * … for update`; none → `SM023` |
| `app.chat_room_archived(p_team uuid) returns text` (stable) | `'season'` when the season is archived, `'team'` when the team is, else null (the season is checked first) |
| `app.chat_live(p_team uuid) returns void` | `perform pg_notify('sm_chat', json_build_object('k', 'changed', 'teamId', p_team)::text)` (research R1; under 100 bytes) |
| `app.chat_push_wordings(p_purpose app.consent_purpose) returns text[]` (immutable) | `guardian_notices` → `{push.guardian_notices.v2}`; `staff_notices` → `{push.staff_notices.v3, push.staff_notices.invite.v3}`; `admin_notices` → `{push.admin_notices.v2}` (FR-017) |
| `app.chat_push_purpose(p_post uuid, p_adult uuid) returns app.consent_purpose` (stable) | Null when the post is removed (a queued push for a post removed before the claim is `skipped_chat_rule`). The post's team must not be archived. Its place is `chat_member_place(team, adult)`, else `'org_moderator'` when `admin_posted_at` is set and `adult_holds_permission(…, 'team_chats.read')`, else null (FR-021). Null when `adult = sender`. Null when the state is `muted` and no `chat_mention (p_post, p_adult)` exists. Null when `exists chat_viewer (team, adult, expires_at > now())` (research R5). Otherwise `family` → `guardian_notices`, `team_staff` → `staff_notices`, `org_moderator` → `admin_notices` |
| `app.chat_queue_push(p_post uuid, p_only uuid[]) returns int` | Inserts `push_outbox (chat_post_id, push_registration_id)` for each `chat_people(team)` adult who isn't the sender and whose state isn't muted or who is mentioned in the post, restricted to `p_only` when not null (an edit's newly mentioned adults, US2-4), one row per `push_registration` of the adult. Returns the rows queued. Consent isn't checked here; the claim decides (ADR 0009: at send) |
| `app.write_chat_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_team uuid, p_before jsonb, p_after jsonb) returns bigint` | as `write_schedule_audit` with `team_event_ids` null |
| `app.notify_chat(p_kind app.notice_kind, p_recipient uuid, p_org uuid, p_team uuid, p_report uuid, p_entry bigint, p_params jsonb) returns uuid` | Whitelist: `p_kind` in the four chat kinds, `p_params` keys exactly `orgName`, `teamName` (strings), else `SM009`. Inserts the notice: `audience` `'admin'` for `admin_*`, `'subject'` otherwise; `organization_id` = `p_org` for `admin_chat_post_reported`, else **null** (so a closed notice to an admin never reads as `admin_org`, research F18); `team_id`, `chat_report_id`, `audit_entry_id`, `created_at clock_timestamp()`. Inserts its `push_outbox` rows, one per registration |

Two more internal functions were added at build (granted to no app role): `app.chat_check_mentions(...)` (validates a mention list for send and edit) and `app.chat_my_rooms_core(...)` (the shared body of `my_chat_rooms` and `my_chat_badge`). Internal function count: 18.

### 3.2 Session helpers (`authz`, stable security definer, granted to `authenticated, api_service`, 010 P20)

| Function | Body |
|---|---|
| `authz.can_read_chat(p_team uuid) returns boolean` | `exists (select 1 from app.chat_member_place(p_team, authz.current_adult_id()))` or `exists (select 1 from app.team t where t.id = p_team and authz.has_permission(t.organization_id, 'team_chats.read'))` |
| `authz.can_post_chat(p_team uuid) returns boolean` | the member part as above, or `has_permission(org, 'team_chats.moderate')`. It ignores archive state; commands check archive state separately |

`authz` grows from 26 to 28 functions (010's pins, research F25).

### 3.3 `app.chat_room_access(p_team uuid) returns text` (stable, granted `authenticated`)

- `'member'` when `chat_member_place` has a row.
- Else `'moderator'` when `has_permission(org, 'team_chats.read')`.
- Else `'needs_check'` when `holds_permission(org, 'team_chats.read')` (held, not fresh).
- Else null.

It reveals nothing to anyone who holds neither: they get null, which is the same as a team that doesn't exist. The API uses it to choose 200, 403 `mfa_required` or 404.

### 3.4 Commands (granted to `authenticated`)

Each starts with `app.require_actor()`. `v_actor := authz.current_adult_id()`. **Lock order**: the `chat_room` row, then the posts. Team and org commands never take a chat lock, so no cycle exists.

**`app.send_chat_post(p_team uuid, p_post uuid, p_text text, p_quote uuid, p_mentions uuid[]) returns table (post_id uuid, replayed boolean)`**
1. `p_post` null → `SM009 postId:required`. If a post with `id = p_post` exists, the result depends on its sender and room: the same sender in the same room returns `(p_post, true)` and writes nothing; anything else → `SM009 postId:taken` (research R20).
2. Place:
   - `chat_member_place(p_team, v_actor)` gives `team_staff` or `family` with its tag;
   - else, when the caller isn't a member: `app.require_permission(team org, 'team_chats.moderate')` (`SM001` when not held, `SM016` when not fresh), giving `org_moderator` with `chat_moderator_tag`;
   - else `SM001`.
3. `chat_room_lock(p_team)`.
4. `chat_room_archived`: `'season'` → `SM026`; `'team'` → `SM030` (FR-020).
5. `v_text := chat_normalize_text(p_text)`. Null → `SM009 text:required`; `char_length > 1000` → `SM009 text:too_long`.
6. `p_quote` not null: it must be a post with `team_id = p_team` (`SM009 quotePostId:invalid`) that isn't removed (`SM051`).
7. Mentions: `p_mentions` distinct. Count > 20 → `SM009 mentions:too_many`. Each must be in `chat_people(p_team)`, or be `v_actor` while posting as `org_moderator`; and `strpos(v_text, '@' || app.display_name(id)) > 0`. Any failure → `SM009 mentions:invalid`.
8. Insert the post (`sender_place`, `sender_tag` from step 2), then the mentions with `snapshot = app.display_name(id)`.
9. `chat_room_state` upsert for `v_actor`:
   - `read_seq = greatest(read_seq, new.seq)` (the sender's own post isn't unread);
   - when `org_moderator`, `admin_posted_at = coalesce(admin_posted_at, now())` (FR-003).
10. `chat_queue_push(p_post, null)`.
11. `chat_live(p_team)`.
12. Return `(p_post, false)`. No audit entry (FR-010), no notice (FR-019).

**`app.edit_chat_post(p_post uuid, p_expected_version int, p_text text, p_mentions uuid[]) returns int`**
1. The post exists and `authz.can_read_chat(team)`, else `SM001`. `chat_room_lock(team)`, then lock the post `for update`.
2. `sender_adult_id <> v_actor` → `SM001` (US2-6: another adult's post is not theirs to edit).
3. Removed → `SM051`.
4. `p_expected_version` null → `SM009`; `<> version` → `SM022`, `detail = p_post::text`.
5. Archived → `SM026` / `SM030`.
6. `now() > created_at + interval '15 minutes'` → `SM052` (FR-008, server clock).
7. Text and mentions as send steps 5 and 7. The sender keeps their stored `sender_place`. **As built (supersedes "needs no fresh MFA"):** an admin editing their own post needs the fresh check like every admin action, so step 1 (`app.require_permission` through the room access) wins and a non-fresh admin gets `SM016`.
8. Unchanged text and the same mention set: return `version`, with no write and no audit.
9. Insert `chat_post_history (kind 'edited', body = old body, by = v_actor)`. Update `body`, `edited_at = now()`, `version + 1`, `rev = nextval`. Replace the mentions.
10. `chat_queue_push(p_post, <mentioned now and not before>)` (US2-4).
11. Write one audit entry `chat_post.edited`, then `chat_live`. Return the new version.

**`app.remove_chat_post(p_post uuid, p_report uuid) returns void`**
1. The post exists and `authz.can_read_chat(team)`, else `SM001`. Room lock, then the post `for update`.
2. Already removed: return, with no write and no audit (research R20).
3. Archived → `SM026` / `SM030`. This comes before the rights check, so anyone who can read an archived room gets 409 for a removal there, never 404 (`my_team_ids_with` drops archived teams and would otherwise turn a head coach's attempt into `SM001`).
4. May remove, in this order:
   - (a) `sender_adult_id = v_actor`;
   - (b) `team in authz.my_team_ids_with('own_team_chat.moderate')` (head position, ADR 0017);
   - (c) `app.require_permission(org, 'team_chats.moderate')` (`SM016` when held but not fresh).
   - None of them → `SM001` (US2-6).
5. `p_report` not null: it must be a report of this post whose post the caller didn't send (`SM009 reportId:invalid`), and the caller must hold `chat_reports.manage` through `app.require_permission`.
6. Insert `chat_post_history (kind 'removed', body = old body, by = v_actor)`. Update `body = null`, `removed_at = now()`, `removed_by_adult_id = v_actor`, `rev = nextval`. Delete its reactions.
7. Write one audit entry `chat_post.removed` (`byModerator` = not (a); `reportId` when given), then `chat_live`. Removing writes no notice and queues no push.

**`app.set_chat_reaction(p_post uuid, p_emoji app.chat_emoji, p_on boolean) returns void`**
- Exists and `authz.can_read_chat(team)` (`SM001`); `authz.can_post_chat(team)` (`SM001`; FR-012: those who can post); room lock; removed → `SM051`; archived → `SM026`/`SM030`.
- `p_on`: insert on conflict do nothing; else delete. If a row changed: `rev = nextval` on the post, then `chat_live`.
- No audit, no push, no unread change (US2-3).

**`app.mark_chat_read(p_team uuid, p_seq bigint) returns void`**
- `authz.can_read_chat(p_team)` (`SM001`).
- `p_seq` must be a post of the room (`SM009 through:invalid`).
- Upsert state `read_seq = greatest(read_seq, p_seq)`. For a non-member admin the state row is theirs alone (US4-2).

**`app.set_chat_mute(p_team uuid, p_muted boolean) returns void`**
- Allowed for a member, or an admin with `admin_posted_at` set who still holds `team_chats.read`; else `SM001`.
- Upsert `muted`. Allowed in archived rooms.

**`app.report_chat_post(p_report uuid, p_post uuid, p_note text) returns table (report_id uuid, replayed boolean)`**
1. `p_report` null → `SM009`. An existing report with that id by the same reporter on the same post → `(id, true)`, nothing written. Anything else → `SM009 reportId:taken`.
2. The post exists and `authz.can_read_chat(team)` (`SM001`).
3. Own post → `SM009 postId:own`. Removed → `SM051` (US6-7).
4. An existing report by `v_actor` on this post → `SM053` (US6-2).
5. Note trimmed; empty → null; > 500 → `SM009 note:too_long`.
6. `reporter_place`: member place, else `'org_moderator'`.
7. Insert the report. Write one audit entry `chat_report.made`.
8. `notify_chat('admin_chat_post_reported', …)` for each adult with an active membership in the org whose role holds `chat_reports.manage`, except `v_actor` **and the post's sender** (FR-030: the sender is never told, even when they handle reports; US6-3). Params `{orgName, teamName}`.
9. Archived rooms accept reports (research R19). The sender is never told (no notice, no live hint).

**`app.close_chat_report(p_org uuid, p_report uuid, p_expected_version int) returns int`**
- `app.require_permission(p_org, 'chat_reports.manage')`. The report in `p_org` and **not about a post the caller sent**, `for update` (none, or the caller's own post → `SM023`, the same answer as a missing report).
- Version → `SM022`. Already closed → return `version`, no write.
- Set `closed_at`, `closed_by_adult_id`, `version + 1`. Write one audit entry `chat_report.closed`.
- Notify the reporter with the kind by `reporter_place` (`family` → `chat_report_closed`, `team_staff` → `staff_chat_report_closed`, `org_moderator` → `admin_chat_report_closed`), params `{orgName, teamName}`.

**`app.chat_typing(p_team uuid) returns boolean`**
- False (no notify) unless `authz.can_post_chat(p_team)` and `chat_room_archived(p_team)` is null.
- Else `pg_notify('sm_chat', json_build_object('k', 'typing', 'teamId', p_team, 'adultId', v_actor)::text)` and return true.
- Writes no row (FR-014).

**`app.chat_watch(p_team uuid, p_viewer uuid) returns table (can_read boolean, can_post boolean)`**
- `p_viewer` null → `SM009`.
- Deletes `chat_viewer` rows with `expires_at < now() - interval '1 minute'`.
- Not `can_read_chat`: delete the `p_viewer` row of `v_actor` and return `(false, false)`.
- Else upsert `chat_viewer (p_viewer, v_actor, p_team, now() + interval '35 seconds')`; a `p_viewer` owned by another adult → `SM009`. Return `(true, can_post_chat(p_team) and chat_room_archived(p_team) is null)`.

**`app.chat_unwatch(p_viewer uuid) returns void`**: deletes the row when it is `v_actor`'s.

**`app.chat_viewer_sweep() returns int`** (granted to `api_service` only; called by `admin/maintenance.ts`): deletes expired rows.

### 3.5 Reads (granted to `authenticated`; exact columns)

**Columns P** (a post as seen by the caller; one source, `app.chat_post_rows(p_team uuid, p_ids uuid[], p_at timestamptz)`, internal):

| Column | Value |
|---|---|
| `post_id`, `seq::text`, `rev::text`, `version` | |
| `sender_adult_id`, `sender_name` (`app.display_name`, live), `sender_place`, `sender_tag` | |
| `created_at`, `local_date` (`(created_at at time zone org_time_zone(org))::date`), `local_time` (`to_char(…, 'HH24:MI')`) | |
| `body` | null when removed |
| `removed`, `edited` | booleans |
| `quote_post_id`, `quote_seq::text`, `quote_sender_name`, `quote_body` (current; null when removed), `quote_removed` | |
| `mentions` jsonb | `[{adultId, name (live), snapshot, inRoom}]`. `inRoom` = still in `chat_people` |
| `reactions` jsonb | `[{emoji, count, mine}]` in enum order, only `count >= 1` |
| `editable_until` | `created_at + 15 min` when mine, not removed and `> p_at`; else null |
| `can_edit`, `can_remove`, `can_report`, `can_react` | computed once per call, not per row: archived (all false except report), own post, head-coach moderate (`my_team_ids_with`), admin moderate (`has_permission`); report = not mine and not removed and not reported by me |
| `reported_by_me` | boolean |

**Never** returned by these reads: `removed_by_adult_id`, any `chat_post_history` text, report notes or reporters, `chat_viewer` rows, other adults' `chat_room_state`.

| Function | Gate (else zero rows, or `SM001` for commands) | Returns |
|---|---|---|
| `app.chat_room_header(p_team uuid, p_at timestamptz default now())` | `authz.can_read_chat(p_team)` | one row: `team_name`, `team_archived`, `season_id`, `season_name`, `season_archived`, `org_id`, `org_name`, `today` (`org_today`), `access` (`member` or `moderator`), `my_place`, `my_tag` (the place and tag I would post with), `can_post`, `can_moderate`, `can_mute`, `muted`, `admin_posted`, `first_unread_seq::text` (first post by others, not removed, `seq > chat_unread_floor(team, read_seq, joined_at)`; `joined_at` from `chat_member_place`, or `admin_posted_at` for an admin who posted, else null; null when none), `last_at`, `last_local_date`, `last_local_time` (newest post, removed or not; null when no posts), `family_count` (distinct family adults in `chat_people`) |
| `app.chat_posts(p_team uuid, p_before bigint, p_after bigint, p_around uuid, p_anchor text, p_limit int, p_at …)` | same | Exactly one of `p_before`, `p_after`, `p_around`, `p_anchor` (`'unread'` or `'latest'`), else `SM009`. Before: the `p_limit` posts with `seq < p_before`. After: `seq > p_after`. Around: 25 before the post, the post, and 25 after (`SM009 around:invalid` when not in the room). Unread: 25 before `first_unread_seq` and up to `p_limit` from it, or `'latest'` when none. Latest: the newest `p_limit`. `p_limit` is `least(coalesce(p_limit, 50), 100)`. The ids are chosen first, then **P** for those ids only (011 T102). Oldest first, plus `more_before`, `more_after` (the same in every row) |
| `app.chat_changes(p_team uuid, p_since_rev bigint, p_limit int, p_at …)` | same | **P** for the room's posts with `rev > p_since_rev`, ordered by `rev`, at most `least(p_limit, 200)`, plus `max_rev::text` (the next `since`: the room's current max rev when `more` is false; **when `more` is true, the rev of the last returned row**, so a client following it skips nothing) and `more` |
| `app.my_chat_rooms(p_at …)` | the caller's member rooms, plus rooms where `admin_posted_at` is set and the caller `holds_permission(org, 'team_chats.read')` | per room: `team_id`, `team_name`, `season_name`, `org_name`, `archived` (team or season), `muted`, `needs_check` (admin-only room without a fresh check), `today`, `unread` (`count(*)` over `(select 1 … seq > chat_unread_floor(team, read_seq, joined_at) and sender <> me and removed_at is null limit 100)`; `joined_at` as in the header: posts from before the adult joined never count, gate Q6), `mention` (an unread such post mentions me), `last_at`, `last_local_date`, `last_local_time`, `last_sender_name`, `last_removed`, `last_preview` (the first 80 characters of the first line; null when removed). Ordered by archived, then `last_at desc nulls last`, then `team_name` |
| `app.my_chat_badge()` | the caller | one row: `show_tab` (any room in `my_chat_rooms`, or `holds_permission` of `team_chats.read` in any org, US1-1), `unread` (`least(100, …)` of: the unread of every unmuted, non-archived room, **plus**, in muted non-archived rooms, the unread posts that mention me (US1-10: a mention counts even when muted); the same floor), `mention` (any non-archived room, muted or not, has an unread post mentioning me). Archived rooms never count (a reading: they take no posts, and their rows still show their own count) |
| `app.chat_room_people(p_team uuid)` | `can_read_chat(p_team)` | `chat_people` with `name`: `adult_id`, `name`, `place`, `tag`, `grp`. Ordered by `grp`, `position_rank`, name. The app shows families only as a count in room info, and by name in the @ picker and the reactions list (FR-024, FR-026) |
| `app.chat_post_reactors(p_post uuid)` | `can_read_chat(post's team)` | `emoji`, `adult_id`, `name`, `place`, `tag` (`tag` from the reactor's place in the room now, or `null` with place `family`; an adult who has left shows with place `family` and tag null as "Parent"; reactions of people who left stay, FR-012), ordered by enum then `created_at` |
| `app.chat_post_room(p_post uuid) returns uuid` | `app.chat_room_access(post's team) is not null` (so `needs_check` too) | the post's team, else null. Only the team id: the resolver then opens the room, whose header answers 403 for an admin without a fresh check (`ChatMfaNeeded`) |
| `app.chat_post(p_post uuid, p_at timestamptz default now())` | `authz.can_read_chat(post's team)`; zero rows otherwise | **P** for that one post. The API builds `ChatPostResponse` with it after send, edit, remove and react, in the same transaction as the command |
| `app.my_chat_consent_asks(p_installation uuid) returns setof app.consent_purpose` | the caller | each purpose that applies (research R7) whose latest `consent_event (caller, 'push', purpose, p_installation)` is missing or has `wording_version <> all (chat_push_wordings(purpose))`. Order: guardian, staff, admin |
| `app.chat_report_detail(p_org uuid, p_report uuid, p_at …)` | `has_permission(p_org, 'chat_reports.manage')`, the report in `p_org`, and the caller **isn't the reported post's sender**; zero rows otherwise (the API answers 410 for zero rows, whatever the reason) | `report_id`, `version`, `created_at`, `local_date`, `local_time`, `note`, `reporter_name`, `reporter_place`, `reporter_tag` (as P's tag rules), `closed_at`, `closed_local_date`, `closed_local_time`, `closed_by_name`, `team_id`, `team_name`, `season_name`, `archived`, `post_id`, `post_seq::text`, `sender_name`, `sender_place`, `sender_tag`, `post_created_at`, `post_local_date`, `post_local_time`, `removed`, `current_text` (the body; null when removed), `removed_text` (history `removed`, null otherwise), `earlier_texts` jsonb (`[{text, localDate, localTime}]` from history `edited`, oldest first), `can_remove` (`has_permission(org, 'team_chats.moderate')`, not removed, not archived), `can_close` (not closed). **The only reader of `chat_post_history`** (FR-011) |

### 3.6 Re-created functions (step 5b; live bodies, only these changes)

| Function (live source) | Change |
|---|---|
| `app.assert_role_definitions()` (M69) | §2.3 |
| `app.dispatch_claim(int)` (M69) | **Drop and create.** The return type gains `chat_post_id uuid`, and `notice_id` may be null. `due` takes outbox rows of both kinds. `info` left-joins `notice n` and `chat_post p`. For a notice row, as today. For a chat row: `v_purpose := app.chat_push_purpose(p.id, r.adult_id)`; null → the row goes to a new `chat_skipped` CTE that sets `status = 'skipped_chat_rule'`; otherwise `granted` = the latest consent for `(r.adult_id, 'push', v_purpose, r.installation_id)` is granted **and** its `wording_version = any (app.chat_push_wordings(v_purpose))`. `notice_kind` is null for chat rows and `urgent` false. Re-grant `execute` to `api_service` only |
| `app.dispatch_mark(…)` (M05/M44) | refuses `'skipped_chat_rule'` as it refuses `'skipped_no_consent'` (only the claim sets them) |
| `app.notice_wordings(app.notice_kind)` (M69) | `staff\_schedule\_%` → `{push.staff_notices.v2, push.staff_notices.invite.v2, push.staff_notices.v3, push.staff_notices.invite.v3}` (research R6; v3 widens v2). The four chat kinds fall to null |
| `app.record_consent_for(uuid, app.consent_purpose, boolean, text)` (M69) | admin: `<> all (array['push.admin_notices.v1', 'push.admin_notices.v2'])`; staff list + `push.staff_notices.v3`, `push.staff_notices.invite.v3` |
| `app.unregister_push(uuid, boolean)` (M05) | the opt-out row's `wording_version` becomes `'push.guardian_notices.v2'` (research R6) |
| `entry_action_check` (M69) | §2.7 |

### 3.7 Grants

```sql
revoke all on function app.chat_normalize_text(text), app.chat_member_rooms(uuid), app.chat_member_place(uuid, uuid),
  app.adult_holds_permission(uuid, uuid, app.permission_key), app.chat_moderator_tag(uuid, uuid), app.chat_people(uuid),
  app.chat_room_lock(uuid), app.chat_room_archived(uuid), app.chat_live(uuid), app.chat_push_wordings(app.consent_purpose),
  app.chat_push_purpose(uuid, uuid), app.chat_queue_push(uuid, uuid[]), app.write_chat_audit(text, uuid, uuid, uuid, uuid, jsonb, jsonb),
  app.notify_chat(app.notice_kind, uuid, uuid, uuid, uuid, bigint, jsonb), app.chat_post_rows(uuid, uuid[], timestamptz),
  app.chat_unread_floor(uuid, bigint, timestamptz)
  from public, anon, authenticated, service_role, api_service;
grant execute on function
  app.send_chat_post(uuid, uuid, text, uuid, uuid[]), app.edit_chat_post(uuid, int, text, uuid[]),
  app.remove_chat_post(uuid, uuid), app.set_chat_reaction(uuid, app.chat_emoji, boolean),
  app.mark_chat_read(uuid, bigint), app.set_chat_mute(uuid, boolean),
  app.report_chat_post(uuid, uuid, text), app.close_chat_report(uuid, uuid, int),
  app.chat_typing(uuid), app.chat_watch(uuid, uuid), app.chat_unwatch(uuid),
  app.chat_room_access(uuid), app.chat_room_header(uuid, timestamptz),
  app.chat_posts(uuid, bigint, bigint, uuid, text, int, timestamptz), app.chat_changes(uuid, bigint, int, timestamptz),
  app.my_chat_rooms(timestamptz), app.my_chat_badge(), app.chat_room_people(uuid), app.chat_post_reactors(uuid),
  app.chat_post_room(uuid), app.chat_post(uuid, timestamptz), app.my_chat_consent_asks(uuid), app.chat_report_detail(uuid, uuid, timestamptz)
  to authenticated;
grant execute on function authz.can_read_chat(uuid), authz.can_post_chat(uuid) to authenticated, api_service;
revoke all on function app.chat_viewer_sweep() from public, anon, authenticated, service_role;
grant execute on function app.chat_viewer_sweep() to api_service;
```

Every function the API calls in 012 is in that grant, plus the existing `authz.has_permission`, `authz.holds_permission`, `authz.my_org_ids_holding`, `app.org_today` and `app.record_consent_for`. `dispatch_claim` stays `api_service` only. `api_service` is NOINHERIT and runs each request as `authenticated`, so `has_function_privilege('api_service', …)` is false for the `authenticated` grants by design.

## 3.8 Migration 73: stage 7 review fixes (`20261207000073_73_chat_review_fixes.sql`)

- **`needs_check` rows** (security review): `app.chat_my_rooms_core` returns a null preview and sender, and 0 unread and no mention, for a room whose access is `needs_check` (an admin without a fresh check), so the Chat list leaks no text.
- **Index** `chat_viewer (expires_at)` for the sweep.
- **Report policy:** `chat_report_select` excludes a report of the caller's own post, through the definer helper `app.chat_report_post_is_mine(post_id)` (so the reported post's sender can't read the report even when they are an admin).
- **`app.chat_room_max_rev(p_team uuid)`** (definer; gated by `authz.can_read_chat`; granted to `authenticated`) returns the room's current max rev. It replaces the API's loop over `chat_changes` pages.
- **Column comments** (FR-029): every column of every `chat_*` table has a `comment on column` stating purpose and sensitivity, asserted in `095_chat_invariants.sql`.

## 4. Audit (ADR 0007)

| Action | Entry columns | Before | After |
|---|---|---|---|
| `chat_post.edited` | `organization_ids [org]`, `season_id`, `team_id` | `{postId, version}` | `{postId, version, teamName, seasonName, mentionsAdded: n}` |
| `chat_post.removed` | same | `{postId}` | `{postId, teamName, seasonName, senderName, byModerator: bool, reportId: uuid \| null}` |
| `chat_report.made` | same | null | `{reportId, postId, teamName, seasonName, hasNote: bool}` |
| `chat_report.closed` | same | `{reportId, closed: false}` | `{reportId, postId, teamName, seasonName}` |

- No post text, no note text and no reporter name in any entry; the actor is the entry's own `actor_adult_id`. The replaced and removed text are in `chat_post_history` (FR-011).
- `chat_report.made`'s actor is the reporter. `audit_entry_select` lets org `activity.read` holders read the entry, and through it who reported, but not what they wrote. The org activity API doesn't list these actions (`ORG_AUDIT_ACTIONS` unchanged), so no screen shows it. Residual, recorded in ADR 0015's amendment.
- Entries are written by the commands in §3.4, one per edit, removal, report and close (FR-010, FR-030, SC-005).

## 5. Notices and push

| Kind | To | Purpose (unchanged `notice_purpose`) | Params | `organization_id` | Push body |
|---|---|---|---|---|---|
| `admin_chat_post_reported` | holders of `chat_reports.manage` in the org (except the reporter) | `admin_notices` | `orgName`, `teamName` | org | `PUSH_BODY` |
| `chat_report_closed` | the reporter, place `family` | `guardian_notices` | `orgName`, `teamName` | null | `PUSH_BODY` |
| `staff_chat_report_closed` | the reporter, place `team_staff` | `staff_notices` | same | null | `PUSH_BODY` (not in `STAFF_PUSH_BODIES`) |
| `admin_chat_report_closed` | the reporter, place `org_moderator` | `admin_notices` | same | null | `PUSH_BODY` |

- The `notice.chat_report_id` column is set on all four.
- `notice_wordings` is null for all four: any version of the purpose counts. This is plan gate Q5.
- Chat posts make no notice (FR-019). Their pushes are `push_outbox` rows with `chat_post_id` (§3.6 `dispatch_claim`, ADR 0008 amended).

## 6. Personal data (Principle II): who reads what

| Data | Stored | Org admin (`team_chats.read`) | Member (coach or family) | Adult who left the room | Anyone else |
|---|---|---|---|---|---|
| Post text, quote, edited mark | `chat_post` | every room of the org | own rooms (P) | nothing | nothing |
| Sender name and tag | `chat_post` + `adult` (live name) | yes | own rooms | nothing | nothing |
| Families in the room | derived | names in the @ picker and reactions, count in info | the same | nothing | nothing |
| Replaced and removed text | `chat_post_history` | only in a report (`chat_reports.manage`) | **never** | never | nothing |
| Who removed a post | `chat_post.removed_by_adult_id`, audit | audit only (no screen) | never | never | nothing |
| Reports: reporter, note | `chat_report` | `chat_reports.manage` (report page) | **never** (the sender is never told) | never | nothing |
| Read point, Mute | `chat_room_state` | own row | own row | own row | nothing |
| Room open (presence) | `chat_viewer` (≤ 35 s) | no reader (the claim only) | no | no | nothing |
| Typing | **not stored** (NOTIFY payload `{teamId, adultId}`) | live viewers of the room | live viewers | no | nothing |

- No child data anywhere in the slice: no child names, ids or ages in tags, chrome, notices or push (FR-023, FR-027).
- Logs: no new log fields beyond route patterns and the live module's `{event, code, count}` (FR-028).

## 7. Live functions that branch on what 012 adds (feature skill step 5b)

Matched in live bodies on `permission_key`/`role_permission`, `notice_kind`/`kind`, `push_status`/`push_outbox`, and `wording` (research F14–F23).

**Must change** (§3.6): `assert_role_definitions`, `dispatch_claim`, `dispatch_mark`, `notice_wordings`, `record_consent_for`, `unregister_push`, `entry_action_check`.

**Outside the DB, must change** (contracts/api.md):
- in contracts: `PERMISSION_KEYS`, `NOTICE_KINDS`, `NoticeTarget` (+ `chat_report`), `PushData` (a union), `buildPushMessage`'s input, `SM_CODES`, `SM_MAPPING`, `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE`, the consent constants, `RecordConsentRequest`, `PutPushRegistrationRequest` and `SCHEDULE_PUSH_WORDINGS`;
- in the API: the dispatcher's `Claimed` type and its terminal-status sweep list (+ `skipped_chat_rule`), `mapDbError`, and `notices.ts` `toItem` (the chat-report branch **first**);
- in the app: `noticeSentence` (an exhaustive switch: four cases), `push/handlers.ts` (the union), `openNotice.ts`, and `activity/[noticeId].tsx` (`from=push` replace for `chat_report`).

**Correct untouched, pinned by tests:**
- `app.notice_purpose`: the four kinds fall to admin, guardian, staff and admin by prefix (`098`).
- `authz.my_team_ids_with`: reads both permission tables, so `own_team_chat.moderate` by head position works (`097`); it drops archived rooms, which can't be moderated anyway.
- `authz.my_org_ids_with`, `my_org_ids_holding`, `has_permission`, `holds_permission`, `require_permission`: role-wide; a position permission grants nothing org-wide (ADR 0017).
- `authz.my_admin_area_org_ids(_mfa)`: the three admin-area labels are held only by the org admin role, which already reaches the Admin tab.
- `app.role_is_admin`, `default_invite_role`: `staff.manage` only.
- `app.notify`, `notify_admin`, `notify_guardians`, `notify_org_admins`, `notify_staff`, `notify_schedule`: not used by 012; they insert outbox rows with `notice_id`, valid under the new CHECK.
- `app.record_consent`, `app.register_push`: accept any wording (the API pins the literal).
- `app.delete_team`: its `delete from app.team` cascades to `chat_room` → posts, history, mentions, reactions, reports, outbox rows; to `chat_room_state` and `chat_viewer`; and sets `notice.chat_report_id` null (FR-022). No body change.
- `app.archive_team`, `archive_season`: unchanged; rooms turn read-only by `chat_room_archived`.
- `ops.org_overview`, `ops.league_overview`: they matched only on the word `kind`; they don't read notices.
- `apps/mobile/test/no-role-keys.test.ts`, `scripts/checks/no-role-literals.sh`: the role keys `org_admin` and `coach` appear only in migration 71's grant block.

## 8. pgTAP

The tester writes the new files and helper additions into `supabase/tests/pending-012/`. The DB lane moves them into `supabase/tests/database/` with the migrations.

| File | Content |
|---|---|
| `00001_helpers.sql` (changed) | `tests.matrix_tables()` + `(39, 'app.chat_room')`, `(40, 'app.chat_post')`, `(41, 'app.chat_post_history')`, `(42, 'app.chat_mention')`, `(43, 'app.chat_reaction')`, `(44, 'app.chat_room_state')`, `(45, 'app.chat_report')`, `(46, 'app.chat_viewer')`. Matrix expectations for `seed_world()` (no chat rows): 0 for every persona with a session on the six tables with a policy; `42501` for every persona on `chat_post_history` and `chat_viewer`; `42501` for anon, service_role, sm_operator and api_service on all eight; writes `42501` everywhere. `permission \| role_permission` move from `18 \| 20` to `23 \| 24`; `role_position_permission` from 1 to 2. New `tests.seed_chat()`, `seed_all_012()`, `tests.chat_post(team text, n int) returns uuid`, `tests.chat_send(persona text, team text, body text, quote uuid default null, mentions uuid[] default null) returns uuid`, `tests.set_viewer(persona text, team text)` |
| `010_catalog_guards.sql` | +5 permission, +4 notice kind, +1 push status labels; 3 new types, 2 sequences; the 8 tables' RLS and grants (no DML, no grant on history and viewer); authz count 26 → 28 and its grants; audit actions + 4; `dispatch_claim` signature (+ `chat_post_id`) and grant; `push_outbox.notice_id` nullable and `push_outbox_one_subject`; `notice.chat_report_id`; existing policy texts unchanged |
| `024_role_invariants.sql` | the five new `assert_role_definitions` refusals; grants: org admin holds the three admin chat permissions, coach holds `own_team_chat.participate`, head position holds `own_team_chat.moderate`, registrar, treasurer and league admin hold none |
| `030_isolation_matrix.sql` | 38 → 46 relations: 26 × 46 × 4 = **4784** cells. The chat cells are 0 by construction in `seed_world`; the non-vacuous proof is `096` |
| `032_mfa_gate.sql` | `team_chats.*` and `chat_reports.manage` need a fresh check (hal without one: `SM016` from send-as-admin, remove-any and close; `chat_room_access` = `needs_check`); `own_team_chat.*` don't |
| `037_permission_gate.sql` | policy count + 6; the role-key scan covers the new policies and functions |
| `039_role_as_data.sql` | giving `own_team_chat.moderate` to the **assistant** position by `ops.define_role_positions` lets kendra remove another's post with no code change; a test role with `season_setup.read` + `team_chats.read` reads rooms; taking `own_team_chat.participate` from the coach role empties the rooms of coaches (then restored) |
| `044_audit_006.sql` | the coach's `role.changed` entry carries `positionPermissions.head` with both labels; other roles' payloads unchanged |
| `053_commands_push.sql`, `055`, `060`, `061`, `071`, `092` | `dispatch_claim`'s new column; admin v2, staff v3 and invite.v3 accepted by `record_consent_for`; `071:147`'s "unknown version" example becomes `push.staff_notices.v4`; `notice_wordings('staff_schedule_event_added')` has four versions; a coach on v3 gets schedule pushes; `unregister_push` records v2 |
| `095_chat_invariants.sql` (new) | no one-to-one and no minor room by construction (FR-025): `chat_room`'s primary key is `team_id` → `app.team` and it has no other key; no chat table has a column referencing `app.child`; every person column (`sender_adult_id`, `adult_id`, `reporter_adult_id`) references `app.adult`; CHECKs (body ⇔ not removed, tag ⇔ place, normalized body, quote in the same room, not itself); `chat_post_guard` immutable columns; history append-only (no grant; UPDATE refused); `chat_room` cascade from a deleted team (posts, history, reactions, mentions, reports, outbox rows gone; `notice.chat_report_id` null); `chat_normalize_text` on 8 cases shared with the contracts test |
| `096_chat_isolation.sql` (new) | `seed_chat` personas × the 8 tables × 4 ops (non-zero expected counts) and × every read in §3.5 and every command in §3.4 (SC-003, FR-005) |
| `097_commands_chat.sql` (new) | each command's checks in §3.4's order; send replay and `postId:taken`; edit at 14:59 and 15:01 (fixed `created_at` set as owner), conflict; remove own, head coach, admin, assistant `SM001`, guardian `SM001`, already removed no-op; reactions set semantics, `rev` bump; archived season and team refuse post, edit, remove, react, accept report; mentions validation; report once (`SM053`), own post, removed post |
| `098_chat_audit_notices_push.sql` (new) | no notice from send, edit, remove or react (FR-019: `app.notice` count unchanged); the report notice skips the post's sender when they hold `chat_reports.manage` (and `chat_report_detail` gives them zero rows, `close_chat_report` `SM023`); Principle VII per purpose (guardian, staff, admin): queue a chat row, then the adult opts out (`unregister_push(…, true)` for the guardian, `record_consent_for(…, false, <chat wording>)` for staff and admin), then the claim marks it `skipped_no_consent`; a row for a post removed before the claim → `skipped_chat_rule`; one audit entry per edit, removal, report and close, with no text; none per send or reaction; report notices to `chat_reports.manage` holders except the reporter; closed notice kind by place; `notice_purpose` of the four kinds; outbox: one row per recipient registration, none for the sender, a muted member only when mentioned, an edit queues only newly mentioned; `dispatch_claim` for chat rows: left the room → `skipped_chat_rule`, muted (not mentioned) → `skipped_chat_rule`, viewer present → `skipped_chat_rule`, guardian on `push.guardian_notices.v1` → `skipped_no_consent`, on v2 → sent; coach on v2 → skipped, on v3 → sent; admin who posted on v1 → skipped, on v2 → sent; an adult who is parent and coach is judged as `staff_notices`; the 011 staff schedule kinds still send under v2 and now under v3 |
| `099_chat_reads.sql` (new) | `chat_unread_floor` with a null joined time = the room's max seq (a non-posting admin's header has `first_unread_seq` null); the badge counts a mention in a muted room, excludes archived rooms; `chat_post` one row for a reader, zero for an outsider; `chat_post_room` returns the team for an admin without a fresh check; unread from joining (gate Q6): a child put on Navy after 3 posts gives the guardian 0 unread and `first_unread` null, yet all 3 readable; moved to Gold and back to Navy → only posts after the return; a second guardian added later counts from their own start; a coach assigned later from the assignment; an admin from their first post; result types of P pinned (no `removed_by`, no history); `removed` hides body and reactions; quote of a removed post; mentions `inRoom`; `my_chat_rooms` order (active then archived, last post desc), unread cap 100, `mention`, muted excluded from the badge, `show_tab` for an admin with no rooms; `first_unread_seq`; paging before, after, around and unread anchor, with `more_*`; `chat_changes` returns edited, removed and reacted posts by `rev`; `chat_report_detail` with earlier and removed texts, zero rows for a coach and a guardian; `my_chat_consent_asks` per place and version |
| `100_chat_membership.sql` (new) | LG1: the child taken off, moved, registration withdrawn or removed, guardian removed → no access the same statement; a coach unassigned or role removed → none; archived season or team → read yes, post no; an admin who posted loses admin → out of `chat_people`; an admin who is also a coach is `team_staff` |

### The 012 world: `tests.seed_chat()` (on top of `seed_all_011()`, built only through the public commands)

- luis (head, Navy) posts "Thursday's practice moves to Field 4 — Field 3 is being reseeded."
- alice (guardian, C1 on Navy) replies quoting it.
- bob (guardian of C1) reacts 👍 and ❤️; kendra (assistant) reacts 👍.
- kendra posts "@Luis Ortega can you confirm…" mentioning luis; luis mutes Navy.
- alice posts and edits once (history `edited`).
- hal (Chargers admin, not a Navy member) posts, so `admin_posted_at` is set.
- bob reports kendra's post with a note; luis removes alice's second post (head coach).
- ray (head, Gold) posts in Gold.
- pia (Wimberley admin) posts in `3rd–4th Wim` as an admin; alice is a member there too (C1).
- dana (Mustangs admin, guardian of C3 on `8U Reg`) posts as a member (`family`).

| Spec persona | Test persona |
|---|---|
| Admins Dana Whitfield, Marcus Reyes | `hal`, `ida` (Chargers) |
| Head coach Luis Ortega / assistant Kendra Price (Navy) | `luis` / `kendra` |
| Head coach of another team (Ray Dawson, Gold) | `ray` |
| Admin who also coaches | `ida` (assistant on Gold) |
| Guardians Tanya and Rob Brooks | `alice`, `bob` (C1 on Navy) |
| A guardian of another team's child | `dana` (C3 on Mustangs' `8U Reg`) |
| Admins of other orgs | `dana` (Mustangs), `pia` (Wimberley, standalone) |
| Registrar, treasurer, league admin | `priya`, `tom`, `carla` |
| Ended assignment or membership; removed guardian; nobody | `rex`, `cody`; `gus`; `olga` |

Named checks in `096` (SC-003):
- hal and ida read every Chargers room (and no other org's);
- luis and kendra read Navy's room only; ray reads Gold only; ida reads Gold as a member and every room as an admin;
- alice and bob read Navy and `3rd–4th Wim`; dana reads `8U Reg` as a member and every Mustangs room as an admin;
- gus, olga, rex, cody, priya, tom and carla read 0 posts, reactions, people or reports, and get `SM001` from every command;
- `chat_typing` returns false for each of them;
- no read returns history text except `chat_report_detail` for hal and ida.
