-- 65 rosters: types, permissions, schema, triggers, policies (data-model 010 §2). Re-created functions are copied from their
-- live bodies (migration 63 state, pg_get_functiondef after a reset), changing only what the data model names: each changed
-- line is marked "-- 010".

------------------------------------------------------------------------------------------------------------
-- 2.1 new type
------------------------------------------------------------------------------------------------------------
create type app.team_spot_end_reason as enum ('taken_off', 'moved', 'registration_ended', 'division_changed');

------------------------------------------------------------------------------------------------------------
-- 2.2 permissions and the role check
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, needs_mfa, area) values
  ('rosters.manage', 'Put registered children on teams, move them between teams and take them off.', true, 'admin'),   -- 010
  ('own_team_rosters.read', 'See the roster of the teams I''m assigned to: each player''s name, grade and age.', false, 'teams');   -- 010

-- Body as migration 62 (live), with the two roster conditions added.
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
  return null;
end $$;

------------------------------------------------------------------------------------------------------------
-- 2.3 unique keys (targets of composite FKs; each includes the primary key, so it can't fail on existing rows)
------------------------------------------------------------------------------------------------------------
alter table app.team add constraint team_id_division_org_key unique (id, division_id, organization_id);
alter table app.team add constraint team_id_season_org_key unique (id, season_id, organization_id);
alter table app.season_registration add constraint season_registration_id_season_org_key unique (id, season_id, organization_id);

------------------------------------------------------------------------------------------------------------
-- 2.4 season_registration gains the current team
------------------------------------------------------------------------------------------------------------
alter table app.season_registration add column team_id uuid;
alter table app.season_registration add constraint season_registration_team_fk
  foreign key (team_id, division_id, organization_id) references app.team (id, division_id, organization_id);
alter table app.season_registration add constraint season_registration_team_needs_division
  check (team_id is null or division_id is not null);
alter table app.season_registration add constraint season_registration_team_only_active
  check (status = 'active' or team_id is null);
create index season_registration_by_team on app.season_registration (team_id) where team_id is not null;

------------------------------------------------------------------------------------------------------------
-- 2.5 app.team_spot (history of team places; written only by app.sync_team_spot from changes to team_id)
------------------------------------------------------------------------------------------------------------
create table app.team_spot (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null,
  season_id             uuid not null,
  registration_id       uuid not null,
  team_id               uuid,
  started_at            timestamptz not null default now(),
  started_by_adult_id   uuid not null references app.adult (id),
  ended_at              timestamptz,
  ended_by_adult_id     uuid references app.adult (id),
  end_reason            app.team_spot_end_reason,
  foreign key (registration_id, season_id, organization_id)
    references app.season_registration (id, season_id, organization_id) on delete restrict,
  foreign key (team_id, season_id, organization_id) references app.team (id, season_id, organization_id)
    on delete set null (team_id),
  check ((ended_at is null) = (ended_by_adult_id is null)),
  check ((ended_at is null) = (end_reason is null)),
  check (ended_at is not null or team_id is not null)
);
create unique index team_spot_one_current on app.team_spot (registration_id) where ended_at is null;
create index team_spot_current_by_team on app.team_spot (team_id) where ended_at is null;
create index team_spot_by_registration on app.team_spot (registration_id, started_at);
create index team_spot_by_org on app.team_spot (organization_id);
create index team_spot_by_team on app.team_spot (team_id);

alter table app.team_spot enable row level security;

------------------------------------------------------------------------------------------------------------
-- 2.6 triggers
------------------------------------------------------------------------------------------------------------
create function app.sync_team_spot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.team_id is not distinct from new.team_id then
    return null;
  end if;
  if old.team_id is not null then
    update app.team_spot
       set ended_at = now(), ended_by_adult_id = new.updated_by_adult_id,
           end_reason = case when new.status <> 'active' then 'registration_ended'::app.team_spot_end_reason
                             when new.division_id is distinct from old.division_id then 'division_changed'::app.team_spot_end_reason
                             when new.team_id is not null then 'moved'::app.team_spot_end_reason
                             else 'taken_off'::app.team_spot_end_reason end
     where registration_id = new.id and ended_at is null;
  end if;
  if new.team_id is not null then
    insert into app.team_spot (organization_id, season_id, registration_id, team_id, started_by_adult_id)
    values (new.organization_id, new.season_id, new.id, new.team_id, new.updated_by_adult_id);
  end if;
  return null;
end $$;

create function app.enforce_team_spot_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- a current spot ends: the three end columns set together, nothing else changes
  if old.ended_at is null and new.ended_at is not null and new.ended_by_adult_id is not null and new.end_reason is not null
     and (to_jsonb(new) - 'ended_at' - 'ended_by_adult_id' - 'end_reason') = (to_jsonb(old) - 'ended_at' - 'ended_by_adult_id' - 'end_reason') then
    return new;
  end if;
  -- an ended spot's team goes to null alone (the FK's set-null action when its team is deleted)
  if old.ended_at is not null and old.team_id is not null and new.team_id is null
     and (to_jsonb(new) - 'team_id') = (to_jsonb(old) - 'team_id') then
    return new;
  end if;
  raise exception 'validation_failed' using errcode = 'SM009';
end $$;

revoke all on function app.sync_team_spot(), app.enforce_team_spot_transition()
  from public, anon, authenticated, service_role, api_service;

create trigger season_registration_sync_team_spot after update on app.season_registration
  for each row execute function app.sync_team_spot();
create trigger team_spot_enforce_transition before update on app.team_spot
  for each row execute function app.enforce_team_spot_transition();
create constraint trigger team_spot_require_audit after insert or update or delete on app.team_spot
  deferrable initially deferred for each row execute function audit.require_entry();

-- Body as migration 62 (live), the season_registration branch also tracks team_id.
create or replace function app.bump_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_changed boolean;
begin
  if tg_table_name = 'season' then
    v_changed := (new.name, new.sport, new.start_date, new.end_date, new.age_as_of, new.archived_at)
                 is distinct from (old.name, old.sport, old.start_date, old.end_date, old.age_as_of, old.archived_at);
  elsif tg_table_name = 'division' then
    v_changed := (new.name, new.basis, new.range_from, new.range_to, new.weight_limit_lb)
                 is distinct from (old.name, old.basis, old.range_from, old.range_to, old.weight_limit_lb);
  elsif tg_table_name = 'team_assignment' then
    v_changed := (new.position, new.status) is distinct from (old.position, old.status);
  elsif tg_table_name = 'registration_window' then   -- 009
    v_changed := (new.status, new.close_date) is distinct from (old.status, old.close_date);   -- 009
  elsif tg_table_name = 'season_registration' then   -- 009
    v_changed := (new.division_id, new.status, new.team_id) is distinct from (old.division_id, old.status, old.team_id);   -- 010
  else
    v_changed := (new.name, new.division_id, new.archived_at) is distinct from (old.name, old.division_id, old.archived_at);
  end if;
  if v_changed then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;

------------------------------------------------------------------------------------------------------------
-- 2.7 grants and row-level security
------------------------------------------------------------------------------------------------------------
grant select on app.team_spot to authenticated;
create policy team_spot_select on app.team_spot for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('registrations.read')));

------------------------------------------------------------------------------------------------------------
-- 2.8 audit actions: migration 62's list plus the three roster actions (a superset: every row passes)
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
  'registration.team_put_on', 'registration.team_moved', 'registration.team_taken_off'
));

------------------------------------------------------------------------------------------------------------
-- 2.9 age, one implementation
------------------------------------------------------------------------------------------------------------
create function app.age_on(p_dob date, p_on date) returns int
language sql immutable parallel safe set search_path = '' as $$
  select greatest(0, extract(year from pg_catalog.age(p_on, p_dob))::int)
$$;
revoke all on function app.age_on(date, date) from public, anon, authenticated, service_role, api_service;
grant execute on function app.age_on(date, date) to authenticated;

------------------------------------------------------------------------------------------------------------
-- 2.2 (last) the roles: org admin manages rosters, coach reads its team's roster (two role.changed entries)
------------------------------------------------------------------------------------------------------------
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['rosters.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
-- 010: the description now says what a coach sees of each player (user decision 2026-12-05, review)
select ops.define_role(r.key, r.label, r.plural_label,
                       'Sees only the teams they coach and each player''s name, grade and age. Play counts come later.',
                       r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['own_team_rosters.read']::app.permission_key[])
  from app.role r where r.key = 'coach';
