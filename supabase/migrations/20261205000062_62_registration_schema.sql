-- 62 registration: types, permissions, tables, policies (data-model 009 §2). Re-created functions are copied from their
-- live bodies (migration 60 state), changing only what the data model names: each changed line is marked "-- 009".

------------------------------------------------------------------------------------------------------------
-- 2.1 types
------------------------------------------------------------------------------------------------------------
create type app.school_grade as enum ('pre_k', 'k', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'not_in_school');
create type app.registration_status as enum ('active', 'withdrawn', 'removed');
create type app.registration_window_status as enum ('open', 'closed');

------------------------------------------------------------------------------------------------------------
-- 2.2 permissions and the org admin role
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, needs_mfa, area) values
  ('registrations.read',   'See a season''s registration status, link and counts, and its registrations: each child''s name, birth date and grade, and each guardian''s name, phone and email.', true, 'admin'),   -- 009
  ('registrations.manage', 'Open and close registration, set its close date, and place, move or remove registrations.', true, 'admin');   -- 009

-- Body as migration 59 (live), with the two registration conditions added.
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
  return null;
end $$;

------------------------------------------------------------------------------------------------------------
-- 2.3 app.registration_window (one row per season, created by the first open)
------------------------------------------------------------------------------------------------------------
create table app.registration_window (
  season_id            uuid primary key,
  organization_id      uuid not null,
  code                 text not null unique check (code ~ '^[A-Za-z0-9_-]{22}$'),
  status               app.registration_window_status not null,
  close_date           date check (close_date between date '2000-01-01' and date '2099-12-31'),
  opened_by_adult_id   uuid not null references app.adult (id),
  opened_at            timestamptz not null,
  closed_by_adult_id   uuid references app.adult (id),
  closed_at            timestamptz,
  closed_reason        text,
  created_at           timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  version              integer not null default 1 check (version >= 1),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete cascade,
  check ((status = 'closed') = (closed_at is not null)),
  check ((status = 'closed') = (closed_reason is not null) and (closed_reason is null or closed_reason in ('admin', 'season_archived')))
);
create index registration_window_by_org on app.registration_window (organization_id);

------------------------------------------------------------------------------------------------------------
-- 2.4 app.season_registration
------------------------------------------------------------------------------------------------------------
create table app.season_registration (
  id                       uuid primary key,
  organization_id          uuid not null,
  season_id                uuid not null,
  division_id              uuid,
  child_id                 uuid not null references app.child (id) on delete restrict,
  grade                    app.school_grade not null,
  status                   app.registration_status not null default 'active',
  registered_by_adult_id   uuid not null references app.adult (id),
  registered_at            timestamptz not null default now(),
  sharing_wording_version  text not null check (sharing_wording_version ~ '^registration\.sharing\.v[0-9]+$'),
  ended_by_adult_id        uuid references app.adult (id),
  ended_at                 timestamptz,
  updated_by_adult_id      uuid not null references app.adult (id),
  updated_at               timestamptz not null default now(),
  version                  integer not null default 1 check (version >= 1),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete restrict,
  foreign key (division_id, season_id, organization_id) references app.division (id, season_id, organization_id)
    on delete set null (division_id),
  check ((status = 'active') = (ended_by_adult_id is null)),
  check ((status = 'active') = (ended_at is null))
);
create unique index season_registration_one_active on app.season_registration (child_id, season_id) where status = 'active';
create index season_registration_active_by_season on app.season_registration (season_id, division_id) where status = 'active';
create index season_registration_active_by_child on app.season_registration (child_id) where status = 'active';
create index season_registration_by_org on app.season_registration (organization_id);

alter table app.registration_window enable row level security;
alter table app.season_registration enable row level security;

------------------------------------------------------------------------------------------------------------
-- 2.5 triggers
------------------------------------------------------------------------------------------------------------
-- Body as migration 43 (live), with the two registration tables' branches before the else.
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
    v_changed := (new.division_id, new.status) is distinct from (old.division_id, old.status);   -- 009
  else
    v_changed := (new.name, new.division_id, new.archived_at) is distinct from (old.name, old.division_id, old.archived_at);
  end if;
  if v_changed then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger registration_window_bump_version before update on app.registration_window
  for each row execute function app.bump_version();
create trigger season_registration_bump_version before update on app.season_registration
  for each row execute function app.bump_version();

-- Identity columns never change; an ended row never changes (except its division going to null when the division is
-- removed: the FK's set-null action); status moves only from active to withdrawn or removed.
create function app.enforce_registration_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.organization_id, new.season_id, new.child_id, new.grade, new.registered_by_adult_id, new.registered_at,
      new.sharing_wording_version)
     is distinct from
     (old.organization_id, old.season_id, old.child_id, old.grade, old.registered_by_adult_id, old.registered_at,
      old.sharing_wording_version) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if old.status <> 'active' then
    if new.division_id is null
       and (to_jsonb(new) - 'division_id' - 'version' - 'updated_at') = (to_jsonb(old) - 'division_id' - 'version' - 'updated_at') then
      return new;
    end if;
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if new.status not in ('active', 'withdrawn', 'removed') then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return new;
end $$;
revoke all on function app.enforce_registration_transition() from public;

create trigger season_registration_enforce_transition before update on app.season_registration
  for each row execute function app.enforce_registration_transition();

create constraint trigger registration_window_require_audit after insert or update or delete on app.registration_window
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger season_registration_require_audit after insert or update or delete on app.season_registration
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- 2.6 grants and row-level security (writes only through the command functions)
------------------------------------------------------------------------------------------------------------
grant select on app.registration_window to authenticated;
grant select on app.season_registration to authenticated;

create policy registration_window_select on app.registration_window for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('registrations.read')));
create policy season_registration_select on app.season_registration for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('registrations.read'))
         or child_id in (select authz.my_active_child_ids()));

------------------------------------------------------------------------------------------------------------
-- 2.7 audit actions: migration 59's list plus the eight registration actions (a superset: every row passes)
------------------------------------------------------------------------------------------------------------
alter table audit.entry drop constraint entry_action_check;
alter table audit.entry add constraint entry_action_check check (action in (
  'adult.profile_created', 'adult.profile_updated', 'child.created', 'child.updated',
  'invite.created', 'invite.link_reissued', 'invite.revoked', 'invite.accepted', 'invite.declined',
  'invite.closed_already_guardian', 'invite.confirmed', 'invite.rejected',
  'guardian.removed', 'guardian.left', 'guardian.managing_handed_off',
  'account.age_declined', 'account.abandoned_signups_deleted',
  'league.created', 'league.renamed', 'org.created', 'org.renamed',
  'admin_invite.created', 'admin_invite.link_reissued', 'admin_invite.revoked', 'admin_invite.declined',
  'admin_invite.accepted', 'admin_invite.accepted_direct', 'admin_invite.closed_already_admin',
  'admin_invite.confirmed', 'admin_invite.rejected',
  'admin.removed', 'admin.left', 'admin.restored',
  'admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out',
  'season.created', 'season.updated', 'season.archived', 'season.restored', 'season.deleted',
  'division.added', 'division.updated', 'division.removed',
  'team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted',
  'admin_invite.closed_already_on_team',
  'staff.assigned', 'staff.position_changed', 'staff.unassigned', 'staff.stepped_down', 'staff.removed',
  'role.defined', 'role.changed', 'role.retired',
  'staff.role_removed',
  'org.league_changed',
  'league_invite.created', 'league_invite.accepted', 'league_invite.declined', 'league_invite.revoked',
  'league_invite.closed_already_admin',
  'registration_window.opened', 'registration_window.closed', 'registration_window.close_date_changed',   -- 009
  'registration.created', 'registration.withdrawn', 'registration.placed', 'registration.moved', 'registration.removed'));   -- 009

------------------------------------------------------------------------------------------------------------
-- 2.2 the org admin role gains both permissions (one role.changed entry, operator actor, no org)
------------------------------------------------------------------------------------------------------------
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['registrations.read', 'registrations.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
