-- 71 team chat: types, permissions, schema, policies, grants (data-model 012 §2). Re-created functions are copied from their live bodies
-- (migration 69 state, pg_get_functiondef after a reset), changing only what the data model names: each changed line is marked "-- 012".
-- Deviation from data-model §3.1: app.chat_normalize_text is created here, not in migration 72, because chat_post's CHECK calls it.

------------------------------------------------------------------------------------------------------------
-- 2.1 new types and sequences
------------------------------------------------------------------------------------------------------------
create type app.chat_place as enum ('team_staff', 'org_moderator', 'family');   -- the sender's place in the room (research R15)
create type app.chat_emoji as enum ('thumbs_up', 'heart', 'laugh', 'wow', 'sad', 'pray');   -- in this order
create type app.chat_history_kind as enum ('edited', 'removed');
create sequence app.chat_post_seq as bigint;   -- post order (research R11)
create sequence app.chat_rev_seq as bigint;    -- change order (research R11)
revoke all on sequence app.chat_post_seq, app.chat_rev_seq from public, anon, authenticated, service_role, api_service;

-- Text rule (FR-006, research R22): leading and trailing empty or whitespace-only lines go; whitespace-only text is null.
create function app.chat_normalize_text(p text) returns text
language sql immutable set search_path = '' as $$
  select case when btrim(n, E' \t\r\n\f\v') = '' then null else n end
    from (select regexp_replace(regexp_replace(p, '^([ \t\r\f\v]*\n)+', ''), '(\n[ \t\r\f\v]*)+$', '') as n) x
$$;

------------------------------------------------------------------------------------------------------------
-- 2.2 permissions
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, needs_mfa, area) values
  ('team_chats.read', 'Open and read the team chat of any team in the org.', true, 'admin'),   -- 012
  ('team_chats.moderate', 'Post in any team chat of the org and remove any message.', true, 'admin'),   -- 012
  ('chat_reports.manage', 'Get reported team chat messages, read them with their earlier and removed text, and close the report.', true, 'admin'),   -- 012
  ('own_team_chat.participate', 'Read and post in the team chat of the teams I''m assigned to.', false, 'teams'),   -- 012
  ('own_team_chat.moderate', 'Remove any message in the team chat of the teams I''m assigned to.', false, 'teams');   -- 012

------------------------------------------------------------------------------------------------------------
-- 2.3 assert_role_definitions re-created (body as migration 69, plus rules 1-5 of 012)
------------------------------------------------------------------------------------------------------------
create or replace function app.assert_role_definitions() returns trigger
language plpgsql security definer set search_path = '' as $function$
begin
  if exists (select 1
               from app.role r
               join app.role_permission rp on rp.role_key = r.key
               join app.permission p on p.key = rp.permission_key
              where (not r.needs_mfa and p.needs_mfa)
                 or (r.scope = 'team' and p.area = 'admin')
                 or (r.scope <> 'league' and p.area = 'league')
                 or (r.scope = 'league' and p.area <> 'league')) then
    raise exception 'role_definition_invalid' using errcode = 'SM031';
  end if;
  if exists (select 1
               from app.role r
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.manage')   -- 009
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.read'))   -- 009
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.read')   -- 009
                      or exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.manage'))   -- 009
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))) then   -- 009
    raise exception 'role_definition_invalid' using errcode = 'SM031';
  end if;
  if exists (select 1
               from app.role r
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'rosters.manage')   -- 010
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.read'))   -- 010
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_rosters.read')   -- 010
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_teams.read'))) then   -- 010
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 010
  end if;
  -- 011 rules 1-3 and 8: a position row sits on a team role with a head label, holds a teams-area permission that is not own_teams.read,
  -- needs no second step unless the role does, and is never own_team_schedules.read (every coach on a team reads its schedule)
  if exists (select 1   -- 011
               from app.role_position_permission pp   -- 011
               join app.role r on r.key = pp.role_key   -- 011
               join app.permission p on p.key = pp.permission_key   -- 011
              where r.scope <> 'team' or r.head_label is null   -- 011
                 or p.area <> 'teams' or pp.permission_key = 'own_teams.read'   -- 011
                 or (p.needs_mfa and not r.needs_mfa)   -- 011
                 or pp.permission_key = 'own_team_schedules.read') then   -- 011
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 011
  end if;   -- 011
  -- 011 rules 4-7: schedules.manage needs schedules.read, which needs season_setup.read; own_team_schedules.read needs own_teams.read;
  -- own_team_practices.manage (role-wide or in any position) needs own_team_schedules.read role-wide
  if exists (select 1   -- 011
               from app.role r   -- 011
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'schedules.manage')   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'schedules.read'))   -- 011
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'schedules.read')   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))   -- 011
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_schedules.read')   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_teams.read'))   -- 011
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_practices.manage')   -- 011
                      or exists (select 1 from app.role_position_permission x where x.role_key = r.key and x.permission_key = 'own_team_practices.manage'))   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_schedules.read'))) then   -- 011
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 011
  end if;   -- 011
  -- 012 rules 1-5 (research R10): team_chats.read needs season_setup.read; team_chats.moderate and chat_reports.manage need team_chats.read;
  -- own_team_chat.participate needs own_teams.read; own_team_chat.moderate (role-wide or in any position) needs own_team_chat.participate role-wide
  if exists (select 1   -- 012
               from app.role r   -- 012
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'team_chats.read')   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))   -- 012
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'team_chats.moderate')   -- 012
                      or exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'chat_reports.manage'))   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'team_chats.read'))   -- 012
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.participate')   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_teams.read'))   -- 012
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.moderate')   -- 012
                      or exists (select 1 from app.role_position_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.moderate'))   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.participate'))) then   -- 012
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 012
  end if;   -- 012
  -- 012 rule 5: own_team_chat.participate is never granted by position (app.chat_member_rooms reads role_permission only)
  if exists (select 1 from app.role_position_permission x where x.permission_key = 'own_team_chat.participate') then   -- 012
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 012
  end if;   -- 012
  return null;
end $function$;

------------------------------------------------------------------------------------------------------------
-- 2.5 tables (writes only through migration 72's commands; no INSERT, UPDATE or DELETE grant to any app role)
------------------------------------------------------------------------------------------------------------
-- The room's lock and anchor (research R9): created by the first write, deleted only by the cascade from its team (FR-022).
create table app.chat_room (
  team_id         uuid primary key,
  organization_id uuid not null,
  season_id       uuid not null,
  created_at      timestamptz not null default now(),
  foreign key (team_id, season_id, organization_id) references app.team (id, season_id, organization_id) on delete cascade,
  unique (team_id, organization_id)
);

create table app.chat_post (
  id                  uuid primary key,
  team_id             uuid not null,
  organization_id     uuid not null,
  seq                 bigint not null unique default nextval('app.chat_post_seq'),
  rev                 bigint not null default nextval('app.chat_rev_seq'),
  sender_adult_id     uuid not null references app.adult (id) on delete cascade,
  sender_place        app.chat_place not null,
  sender_tag          text,
  body                text,
  quote_post_id       uuid,
  created_at          timestamptz not null default now(),
  edited_at           timestamptz,
  version             int not null default 1,
  removed_at          timestamptz,
  removed_by_adult_id uuid references app.adult (id) on delete set null,
  foreign key (team_id, organization_id) references app.chat_room (team_id, organization_id) on delete cascade,
  unique (id, team_id),
  foreign key (quote_post_id, team_id) references app.chat_post (id, team_id),
  constraint chat_post_tag_follows_place check ((sender_place = 'family') = (sender_tag is null)),
  constraint chat_post_tag_text check (sender_tag is null or (sender_tag = btrim(sender_tag) and char_length(sender_tag) between 1 and 60)),
  constraint chat_post_body_follows_removal check ((removed_at is null) = (body is not null)),
  constraint chat_post_body_length check (body is null or char_length(body) between 1 and 1000),
  constraint chat_post_body_normalized check (app.chat_normalize_text(body) is not distinct from body),
  constraint chat_post_quote_not_self check (quote_post_id is null or quote_post_id <> id),
  constraint chat_post_version_min check (version >= 1),
  constraint chat_post_remover_needs_removal check (removed_by_adult_id is null or removed_at is not null)
);
create index chat_post_by_room on app.chat_post (team_id, seq);
create index chat_post_by_rev on app.chat_post (team_id, rev);
create index chat_post_by_room_time on app.chat_post (team_id, created_at);   -- the join cut-off (gate Q6)
create index chat_post_by_sender on app.chat_post (sender_adult_id);

-- Append-only (FR-011). The only reader is app.chat_report_detail.
create table app.chat_post_history (
  id              bigint generated always as identity primary key,
  post_id         uuid not null references app.chat_post (id) on delete cascade,
  team_id         uuid not null,
  organization_id uuid not null,
  kind            app.chat_history_kind not null,
  body            text not null check (char_length(body) between 1 and 1000),
  recorded_at     timestamptz not null default now(),
  by_adult_id     uuid references app.adult (id) on delete set null
);
create index chat_post_history_by_post on app.chat_post_history (post_id, id);

create table app.chat_mention (
  post_id         uuid not null references app.chat_post (id) on delete cascade,
  adult_id        uuid not null references app.adult (id) on delete cascade,
  team_id         uuid not null,
  organization_id uuid not null,
  snapshot        text not null check (char_length(snapshot) between 1 and 200),
  primary key (post_id, adult_id)
);
create index chat_mention_by_adult on app.chat_mention (adult_id, team_id);

create table app.chat_reaction (
  post_id         uuid not null references app.chat_post (id) on delete cascade,
  adult_id        uuid not null references app.adult (id) on delete cascade,
  emoji           app.chat_emoji not null,
  team_id         uuid not null,
  organization_id uuid not null,
  created_at      timestamptz not null default now(),
  primary key (post_id, adult_id, emoji)
);

-- A read point or a Mute can exist before the first post, so the FK goes to team, not chat_room.
create table app.chat_room_state (
  team_id         uuid not null,
  adult_id        uuid not null references app.adult (id) on delete cascade,
  organization_id uuid not null,
  read_seq        bigint not null default 0,
  muted           boolean not null default false,
  admin_posted_at timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (team_id, adult_id),
  foreign key (team_id, organization_id) references app.team (id, organization_id) on delete cascade
);

create table app.chat_report (
  id                 uuid primary key,
  post_id            uuid not null references app.chat_post (id) on delete cascade,
  team_id            uuid not null,
  organization_id    uuid not null,
  reporter_adult_id  uuid not null references app.adult (id) on delete cascade,
  reporter_place     app.chat_place not null,
  note               text,
  created_at         timestamptz not null default now(),
  closed_at          timestamptz,
  closed_by_adult_id uuid references app.adult (id) on delete set null,
  version            int not null default 1,
  unique (post_id, reporter_adult_id),
  constraint chat_report_note_text check (note is null or (note = btrim(note) and char_length(note) between 1 and 500)),
  constraint chat_report_closer_needs_close check (closed_by_adult_id is null or closed_at is not null),
  constraint chat_report_version_min check (version >= 1)
);
create index chat_report_by_org on app.chat_report (organization_id, created_at desc);

-- Presence for push suppression (research R5): written only by app.chat_watch.
create table app.chat_viewer (
  id         uuid primary key,
  adult_id   uuid not null references app.adult (id) on delete cascade,
  team_id    uuid not null references app.team (id) on delete cascade,
  expires_at timestamptz not null
);
create index chat_viewer_by_team on app.chat_viewer (team_id, adult_id, expires_at);

alter table app.chat_room enable row level security;
alter table app.chat_post enable row level security;
alter table app.chat_post_history enable row level security;
alter table app.chat_mention enable row level security;
alter table app.chat_reaction enable row level security;
alter table app.chat_room_state enable row level security;
alter table app.chat_report enable row level security;
alter table app.chat_viewer enable row level security;

-- Triggers
create function app.chat_post_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.removed_at is not null then
    -- a removed post changes in no column; the one exception is the cascade of a deleted adult (removed_by_adult_id set null)
    if new.removed_by_adult_id is null and old.removed_by_adult_id is not null
       and (to_jsonb(new) - 'removed_by_adult_id') = (to_jsonb(old) - 'removed_by_adult_id') then
      return new;
    end if;
    raise exception 'chat_post_removed' using errcode = 'SM051';
  end if;
  if new.id is distinct from old.id or new.team_id is distinct from old.team_id or new.organization_id is distinct from old.organization_id
     or new.seq is distinct from old.seq or new.sender_adult_id is distinct from old.sender_adult_id
     or new.sender_place is distinct from old.sender_place or new.sender_tag is distinct from old.sender_tag
     or new.quote_post_id is distinct from old.quote_post_id or new.created_at is distinct from old.created_at then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return new;
end $$;
create trigger chat_post_guard before update on app.chat_post
  for each row execute function app.chat_post_guard();
-- A reaction's rev bump writes no entry; an edit or a removal does (FR-010). Inserts are not covered.
create constraint trigger chat_post_require_audit after update on app.chat_post
  deferrable initially deferred for each row
  when (old.body is distinct from new.body or old.removed_at is distinct from new.removed_at or old.edited_at is distinct from new.edited_at)
  execute function audit.require_entry();

create function app.chat_post_history_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'validation_failed' using errcode = 'SM009';
end $$;
create trigger chat_post_history_no_update before update on app.chat_post_history
  for each row execute function app.chat_post_history_guard();

revoke all on function app.chat_post_guard(), app.chat_post_history_guard()
  from public, anon, authenticated, service_role, api_service;
revoke all on function app.chat_normalize_text(text) from public, anon, authenticated, service_role, api_service;

-- Changed tables
alter table app.push_outbox alter column notice_id drop not null,
  add column chat_post_id uuid references app.chat_post (id) on delete cascade,
  add constraint push_outbox_one_subject check (num_nonnulls(notice_id, chat_post_id) = 1);
create index push_outbox_by_chat_post on app.push_outbox (chat_post_id) where chat_post_id is not null;
alter table app.notice add column chat_report_id uuid references app.chat_report (id) on delete set null;

------------------------------------------------------------------------------------------------------------
-- 2.6 policies and grants (select only; every non-admin reader goes through migration 72's definer reads, ADR 0015)
------------------------------------------------------------------------------------------------------------
create policy chat_room_select       on app.chat_room       for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_post_select       on app.chat_post       for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_mention_select    on app.chat_mention    for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_reaction_select   on app.chat_reaction   for select to authenticated using (organization_id in (select authz.my_org_ids_with('team_chats.read')));
create policy chat_room_state_select on app.chat_room_state for select to authenticated using (adult_id = (select authz.current_adult_id()));
create policy chat_report_select     on app.chat_report     for select to authenticated using (organization_id in (select authz.my_org_ids_with('chat_reports.manage')));
grant select on app.chat_room, app.chat_post, app.chat_mention, app.chat_reaction, app.chat_room_state, app.chat_report to authenticated;
-- chat_post_history, chat_viewer: RLS on, no policy, no grant

------------------------------------------------------------------------------------------------------------
-- 2.7 audit: migration 69's list plus the four chat actions
------------------------------------------------------------------------------------------------------------
alter table audit.entry drop constraint entry_action_check;
alter table audit.entry add constraint entry_action_check check (action in (
  'adult.profile_created', 'adult.profile_updated', 'child.created', 'child.updated', 'invite.created',
  'invite.link_reissued', 'invite.revoked', 'invite.accepted', 'invite.declined', 'invite.closed_already_guardian',
  'invite.confirmed', 'invite.rejected', 'guardian.removed', 'guardian.left', 'guardian.managing_handed_off',
  'account.age_declined', 'account.abandoned_signups_deleted', 'league.created', 'league.renamed', 'org.created',
  'org.renamed', 'admin_invite.created', 'admin_invite.link_reissued', 'admin_invite.revoked',
  'admin_invite.declined', 'admin_invite.accepted', 'admin_invite.accepted_direct',
  'admin_invite.closed_already_admin', 'admin_invite.confirmed', 'admin_invite.rejected', 'admin.removed',
  'admin.left', 'admin.restored', 'admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out', 'season.created',
  'season.updated', 'season.archived', 'season.restored', 'season.deleted', 'division.added', 'division.updated',
  'division.removed', 'team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted',
  'admin_invite.closed_already_on_team', 'staff.assigned', 'staff.position_changed', 'staff.unassigned',
  'staff.stepped_down', 'staff.removed', 'role.defined', 'role.changed', 'role.retired', 'staff.role_removed',
  'org.league_changed', 'league_invite.created', 'league_invite.accepted', 'league_invite.declined',
  'league_invite.revoked', 'league_invite.closed_already_admin', 'registration_window.opened',
  'registration_window.closed', 'registration_window.close_date_changed', 'registration.created',
  'registration.withdrawn', 'registration.placed', 'registration.moved', 'registration.removed',
  'registration.team_put_on', 'registration.team_moved', 'registration.team_taken_off', 'team_event.added',
  'team_event.changed', 'team_event.cancelled', 'team_event.deleted', 'chat_post.edited', 'chat_post.removed',
  'chat_report.made', 'chat_report.closed'   -- 012 adds the last four
));

------------------------------------------------------------------------------------------------------------
-- 2.4 the role grants (last; three role.changed entries in this one transaction, so the deferred
-- assert_role_definitions sees the final state: rules 1-5 hold)
------------------------------------------------------------------------------------------------------------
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
