-- 68 schedules: types, permissions, position permissions, the event table, audit and notice columns (data-model 011 §2).
-- Re-created functions are copied from their live bodies (migration 66 state, pg_get_functiondef after a reset), changing only
-- what the data model names: each changed line is marked "-- 011".

------------------------------------------------------------------------------------------------------------
-- 2.1 new types
------------------------------------------------------------------------------------------------------------
create type app.team_event_kind as enum ('game', 'practice');
create type app.home_away as enum ('home', 'away');
create type app.event_cancel_reason as enum ('weather', 'lightning', 'heat', 'field_closed', 'other');
create type app.schedule_actor as enum ('org', 'coach');   -- which permission a save uses (data-model 011 §3.2)

------------------------------------------------------------------------------------------------------------
-- 2.2 permissions
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, needs_mfa, area) values
  ('schedules.read', 'See every team''s schedule in the org''s seasons, and who added or changed each event.', true, 'admin'),   -- 011
  ('schedules.manage', 'Add, change, cancel and delete games and practices on any team''s schedule.', true, 'admin'),   -- 011
  ('own_team_schedules.read', 'See the schedule of the teams I''m assigned to.', false, 'teams'),   -- 011
  ('own_team_practices.manage', 'Add, change, cancel and delete practices on the teams I''m assigned to.', false, 'teams');   -- 011

------------------------------------------------------------------------------------------------------------
-- 2.3 permissions held by team position (ADR 0017)
------------------------------------------------------------------------------------------------------------
create table app.role_position_permission (
  role_key       text not null references app.role (key) on delete cascade,
  position       app.team_position not null,
  permission_key app.permission_key not null references app.permission (key) on delete restrict,
  primary key (role_key, position, permission_key)
);
create index role_position_permission_by_permission on app.role_position_permission (permission_key, role_key, position);

alter table app.role_position_permission enable row level security;
create policy role_position_permission_select on app.role_position_permission for select to authenticated using (true);
grant select on app.role_position_permission to authenticated;

-- Body as migration 65 (live), with the position rules (1-3, 8) and the schedule rules (4-7) added.
create or replace function app.assert_role_definitions() returns trigger
language plpgsql security definer set search_path = '' as $$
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
  return null;
end $$;

-- As on role_permission (migration 38): checked at commit over every role, and no unaudited change.
create constraint trigger role_position_permission_assert_definitions after insert or update on app.role_position_permission
  deferrable initially deferred for each row execute function app.assert_role_definitions();
create constraint trigger role_position_permission_require_audit after insert or update or delete on app.role_position_permission
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- 2.4 operator functions
------------------------------------------------------------------------------------------------------------
-- Body as migration 38 (live); 'positionPermissions' follows 'permissions', only when the role has a position row, so every role
-- without one keeps a byte-identical payload.
create or replace function ops.role_definition_json(p_role text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'key', r.key, 'label', r.label, 'pluralLabel', r.plural_label, 'description', r.description,
           'needsMfa', r.needs_mfa, 'scope', r.scope, 'invitable', r.invitable,
           'headLabel', r.head_label, 'assistantLabel', r.assistant_label, 'sortOrder', r.sort_order,
           'retired', r.retired_at is not null,
           'permissions', coalesce((select jsonb_agg(rp.permission_key order by rp.permission_key)
                                      from app.role_permission rp where rp.role_key = r.key), '[]'::jsonb))
         || case when exists (select 1 from app.role_position_permission pp where pp.role_key = r.key)   -- 011
                 then jsonb_build_object('positionPermissions', jsonb_build_object(   -- 011
                        'head', coalesce((select jsonb_agg(pp.permission_key order by pp.permission_key)   -- 011
                                            from app.role_position_permission pp where pp.role_key = r.key and pp.position = 'head'), '[]'::jsonb),   -- 011
                        'assistant', coalesce((select jsonb_agg(pp.permission_key order by pp.permission_key)   -- 011
                                                 from app.role_position_permission pp where pp.role_key = r.key and pp.position = 'assistant'), '[]'::jsonb)))   -- 011
                 else '{}'::jsonb end   -- 011
    from app.role r where r.key = p_role
$$;

-- Body as migration 60 (live); v_new carries the role's current 'positionPermissions' (when it has any), so an unchanged call still writes nothing.
create or replace function ops.define_role(
  p_key text, p_label text, p_plural_label text, p_description text, p_needs_mfa boolean, p_scope app.role_scope,
  p_invitable boolean, p_head_label text, p_assistant_label text, p_sort_order smallint, p_permissions app.permission_key[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb; v_new jsonb; v_exists boolean; v_perms jsonb; v_scope app.role_scope; v_retired boolean;
begin
  v_perms := coalesce((select jsonb_agg(d.p order by d.p) from (select distinct p from unnest(p_permissions) p) d), '[]'::jsonb);
  select r.scope, r.retired_at is not null into v_scope, v_retired from app.role r where r.key = p_key for update;
  v_exists := found;
  if v_exists then
    v_old := ops.role_definition_json(p_key);
    if v_scope <> p_scope and (exists (select 1 from app.membership m where m.role = p_key)
                               or exists (select 1 from app.admin_invite i where i.role = p_key)
                               or exists (select 1 from app.league_membership m where m.role = p_key)   -- 008b
                               or exists (select 1 from app.league_invite i where i.role = p_key)) then   -- 008b
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    v_new := jsonb_build_object(
      'key', p_key, 'label', p_label, 'pluralLabel', p_plural_label, 'description', p_description,
      'needsMfa', p_needs_mfa, 'scope', p_scope, 'invitable', p_invitable,
      'headLabel', p_head_label, 'assistantLabel', p_assistant_label, 'sortOrder', p_sort_order,
      'retired', v_retired, 'permissions', v_perms)
      || case when v_old ? 'positionPermissions' then jsonb_build_object('positionPermissions', v_old -> 'positionPermissions') else '{}'::jsonb end;   -- 011
    if v_new = v_old then
      return;
    end if;
    update app.role set label = p_label, plural_label = p_plural_label, description = p_description, needs_mfa = p_needs_mfa,
           scope = p_scope, invitable = p_invitable, head_label = p_head_label, assistant_label = p_assistant_label,
           sort_order = p_sort_order, updated_at = now()
     where key = p_key;
  else
    insert into app.role (key, label, plural_label, description, needs_mfa, scope, invitable, head_label, assistant_label, sort_order)
    values (p_key, p_label, p_plural_label, p_description, p_needs_mfa, p_scope, p_invitable, p_head_label, p_assistant_label, p_sort_order);
  end if;
  delete from app.role_permission rp where rp.role_key = p_key and rp.permission_key <> all (coalesce(p_permissions, '{}'));
  insert into app.role_permission (role_key, permission_key)
  select p_key, d.p from (select distinct p from unnest(p_permissions) p) d
  on conflict do nothing;
  perform app.write_org_audit(case when v_exists then 'role.changed' else 'role.defined' end, 'operator', null, null,
    p_before => v_old, p_after => ops.role_definition_json(p_key));
end $$;

-- New: replaces a role's position rows with the two sets (null means empty). One role.changed entry when the definition differs, else nothing.
create function ops.define_role_positions(p_key text, p_head app.permission_key[], p_assistant app.permission_key[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb; v_new jsonb;
begin
  perform 1 from app.role r where r.key = p_key for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_old := ops.role_definition_json(p_key);
  delete from app.role_position_permission pp
   where pp.role_key = p_key
     and not ((pp.position = 'head' and pp.permission_key = any (coalesce(p_head, '{}')))
              or (pp.position = 'assistant' and pp.permission_key = any (coalesce(p_assistant, '{}'))));
  insert into app.role_position_permission (role_key, position, permission_key)
  select p_key, 'head'::app.team_position, d.p from (select distinct p from unnest(coalesce(p_head, '{}')) p) d
  on conflict do nothing;
  insert into app.role_position_permission (role_key, position, permission_key)
  select p_key, 'assistant'::app.team_position, d.p from (select distinct p from unnest(coalesce(p_assistant, '{}')) p) d
  on conflict do nothing;
  v_new := ops.role_definition_json(p_key);
  if v_new is distinct from v_old then
    perform app.write_org_audit('role.changed', 'operator', null, null, p_before => v_old, p_after => v_new);
  end if;
end $$;

revoke all on function ops.role_definition_json(text),
  ops.define_role(text, text, text, text, boolean, app.role_scope, boolean, text, text, smallint, app.permission_key[]),
  ops.define_role_positions(text, app.permission_key[], app.permission_key[])
  from public, anon, authenticated, service_role, api_service, sm_operator;

------------------------------------------------------------------------------------------------------------
-- 2.7 helper: an org-local wall time as an instant (research R4; granted to no role)
------------------------------------------------------------------------------------------------------------
-- Postgres reads a gap time as standard time and a repeated time as the second reading (research F4). Returns null in the
-- spring gap, and the first (daylight) reading in the autumn repeat.
create function app.org_local_instant(p_org uuid, p_date date, p_time time) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare tz text := app.org_time_zone(p_org); l timestamp := p_date + p_time; v timestamptz := l at time zone tz;
begin
  if (v at time zone tz) <> l then return null; end if;
  if ((v - interval '1 hour') at time zone tz) = l then return v - interval '1 hour'; end if;
  return v;
end $$;

------------------------------------------------------------------------------------------------------------
-- 2.6 app.team_event (Key Entity "Event")
------------------------------------------------------------------------------------------------------------
create table app.team_event (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null,
  season_id             uuid not null,
  team_id               uuid not null,
  add_id                uuid not null,
  kind                  app.team_event_kind not null,
  event_date            date not null,
  start_time            time(0) not null,
  end_time              time(0) not null,
  arrive_time           time(0),
  location              text not null,
  opponent              text,
  home_away             app.home_away,
  notes                 text,
  starts_at             timestamptz not null,
  ends_at               timestamptz not null,
  cancelled_at          timestamptz,
  cancelled_by_adult_id uuid references app.adult (id),
  cancel_reason         app.event_cancel_reason,
  cancel_reason_text    text,
  last_change_at        timestamptz,
  last_change_was       jsonb,
  created_by_adult_id   uuid not null references app.adult (id),
  created_at            timestamptz not null default now(),
  updated_by_adult_id   uuid not null references app.adult (id),
  updated_at            timestamptz not null default now(),
  version               int not null default 1,
  foreign key (team_id, season_id, organization_id) references app.team (id, season_id, organization_id) on delete restrict,
  constraint team_event_times check (end_time > start_time and (arrive_time is null or arrive_time <= start_time)),
  constraint team_event_whole_minutes check (extract(second from start_time) = 0 and extract(second from end_time) = 0
                                             and (arrive_time is null or extract(second from arrive_time) = 0)),
  constraint team_event_game_fields check ((kind = 'game') = (opponent is not null) and (kind = 'game') = (home_away is not null)),
  constraint team_event_cancel_together check ((cancelled_at is null) = (cancelled_by_adult_id is null)
                                               and (cancelled_at is null) = (cancel_reason is null)),
  constraint team_event_cancel_text check (coalesce(cancel_reason = 'other', false) = (cancel_reason_text is not null)
                                           and (cancel_reason_text is null
                                                or (cancel_reason_text = btrim(cancel_reason_text) and char_length(cancel_reason_text) between 1 and 60))),
  constraint team_event_last_change_together check ((last_change_at is null) = (last_change_was is null)),
  constraint team_event_last_change_shape check (last_change_was is null
                                                 or (jsonb_typeof(last_change_was) = 'object' and last_change_was <> '{}'::jsonb
                                                     and (last_change_was - array['date', 'startTime', 'endTime', 'arriveTime', 'location']) = '{}'::jsonb)),
  constraint team_event_location_text check (location = btrim(location) and char_length(location) between 1 and 120),
  constraint team_event_opponent_text check (opponent is null or (opponent = btrim(opponent) and char_length(opponent) between 1 and 60)),
  constraint team_event_notes_text check (notes is null or (notes = btrim(notes) and char_length(notes) between 1 and 500)),
  constraint team_event_version_min check (version >= 1)
);
create index team_event_by_team on app.team_event (team_id, starts_at, id);
create index team_event_by_season on app.team_event (organization_id, season_id, starts_at, id);
create index team_event_by_add on app.team_event (add_id);
create index team_event_locations on app.team_event (organization_id, lower(location));

------------------------------------------------------------------------------------------------------------
-- 2.7 triggers on app.team_event
------------------------------------------------------------------------------------------------------------
create function app.team_event_derive() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s app.season; t app.team;
begin
  if tg_op = 'UPDATE' then
    if (new.id, new.organization_id, new.season_id, new.team_id, new.add_id, new.kind, new.created_by_adult_id, new.created_at)
       is distinct from
       (old.id, old.organization_id, old.season_id, old.team_id, old.add_id, old.kind, old.created_by_adult_id, old.created_at) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    if old.ends_at <= now() then
      raise exception 'event_ended' using errcode = 'SM049';
    end if;
    if old.cancelled_at is not null then
      raise exception 'event_cancelled' using errcode = 'SM050';
    end if;
  end if;
  select * into s from app.season x where x.id = new.season_id;
  select * into t from app.team x where x.id = new.team_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  if new.event_date < s.start_date or new.event_date > s.end_date then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:outside_season';
  end if;
  new.starts_at := app.org_local_instant(new.organization_id, new.event_date, new.start_time);
  if new.starts_at is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'startTime:nonexistent';
  end if;
  new.ends_at := app.org_local_instant(new.organization_id, new.event_date, new.end_time);
  if new.ends_at is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'endTime:nonexistent';
  end if;
  if new.arrive_time is not null and app.org_local_instant(new.organization_id, new.event_date, new.arrive_time) is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'arriveTime:nonexistent';
  end if;
  return new;
end $$;

-- Its own function, so the shared app.bump_version is not re-created.
create function app.bump_team_event_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.event_date, new.start_time, new.end_time, new.arrive_time, new.location, new.opponent, new.home_away, new.notes, new.cancelled_at)
     is distinct from
     (old.event_date, old.start_time, old.end_time, old.arrive_time, old.location, old.opponent, old.home_away, old.notes, old.cancelled_at) then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;

revoke all on function app.org_local_instant(uuid, date, time), app.team_event_derive(), app.bump_team_event_version()
  from public, anon, authenticated, service_role, api_service;

create trigger team_event_derive before insert or update on app.team_event
  for each row execute function app.team_event_derive();
create trigger team_event_bump_version before update on app.team_event
  for each row execute function app.bump_team_event_version();
create constraint trigger team_event_require_audit after insert or update or delete on app.team_event
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- 2.8 grants and row-level security (coaches and guardians read through the definer reads of migration 69)
------------------------------------------------------------------------------------------------------------
alter table app.team_event enable row level security;
grant select on app.team_event to authenticated;
create policy team_event_select on app.team_event for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('schedules.read')));

------------------------------------------------------------------------------------------------------------
-- 2.9 audit
------------------------------------------------------------------------------------------------------------
alter table audit.entry add column team_event_ids uuid[];
create index audit_entry_by_team_events on audit.entry using gin (team_event_ids);

-- migration 65's list plus the four schedule actions (a superset: every row passes)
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
  'registration.team_put_on', 'registration.team_moved', 'registration.team_taken_off',
  'team_event.added', 'team_event.changed', 'team_event.cancelled', 'team_event.deleted'   -- 011
));

------------------------------------------------------------------------------------------------------------
-- 2.10 notices
------------------------------------------------------------------------------------------------------------
alter table app.notice
  add column urgent boolean not null default false,
  add column team_event_id uuid references app.team_event (id) on delete set null;
create index notice_unread_urgent on app.notice (recipient_adult_id, created_at desc, id) where urgent and read_at is null;

------------------------------------------------------------------------------------------------------------
-- 2.5 the role grants (last; three role.changed entries in this one transaction, so the deferred
-- assert_role_definitions sees the final state: rules 7 and 8 hold)
------------------------------------------------------------------------------------------------------------
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['schedules.read', 'schedules.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
-- FR-018: the coach description now says the coach sees the schedule, and head coaches also set practices
select ops.define_role(r.key, r.label, r.plural_label,
                       'Sees only the teams they coach, each player''s name, grade and age, and the team''s schedule. Head coaches also set practices. Play counts come later.',
                       r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['own_team_schedules.read']::app.permission_key[])
  from app.role r where r.key = 'coach';
select ops.define_role_positions('coach', array['own_team_practices.manage']::app.permission_key[], null);
