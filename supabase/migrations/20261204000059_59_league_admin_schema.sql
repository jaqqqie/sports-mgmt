-- 59 league admin: schema, policies, authorization (data-model 008b §2). Re-created functions are copied from their
-- live bodies (migration 57), changing only what the data model names.

------------------------------------------------------------------------------------------------------------
-- 2.1 permissions and roles
------------------------------------------------------------------------------------------------------------
alter table app.permission drop constraint permission_area_check;
alter table app.permission add constraint permission_area_check check (area in ('admin', 'teams', 'league'));
alter table app.permission drop constraint permission_admin_area_needs_mfa;
alter table app.permission add constraint permission_admin_area_needs_mfa check (area not in ('admin', 'league') or needs_mfa);

insert into app.permission (key, description, needs_mfa, area) values
  ('league.read',          'See the league''s page: its name and its member organizations'' names.', true, 'league'),
  ('league_admins.read',   'See the league''s admins and open league admin invites, by name.', true, 'league'),
  ('league_activity.read', 'See the league''s activity.', true, 'league');

alter table app.role drop constraint role_mfa_named_pin;
alter table app.role add constraint role_mfa_named_pin check (key not in ('org_admin', 'treasurer', 'league_admin') or needs_mfa);

-- Body as migration 51 (live), with the two scope conditions added.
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
  return null;
end $$;

------------------------------------------------------------------------------------------------------------
-- 2.2 tables
------------------------------------------------------------------------------------------------------------
create table app.league_invite (
  id                    uuid primary key default gen_random_uuid(),
  league_id             uuid not null references app.league (id) on delete restrict,
  role                  text not null references app.role (key) on delete restrict,
  inviter_kind          app.admin_inviter_kind not null,
  invited_by_adult_id   uuid references app.adult (id),
  invitee_name          text not null check (char_length(btrim(invitee_name)) between 1 and 100),
  status                app.invite_status not null default 'pending',
  token_hash            bytea not null unique check (octet_length(token_hash) = 32),
  created_at            timestamptz not null default now(),
  expires_at            timestamptz not null default now() + interval '7 days',
  accepted_by_adult_id  uuid references app.adult (id),
  accepted_at           timestamptz,
  closed_by_kind        app.admin_inviter_kind,
  closed_by_adult_id    uuid references app.adult (id),
  closed_at             timestamptz,
  close_reason          text check (close_reason in ('already_admin')),
  updated_at            timestamptz not null default now(),
  check ((inviter_kind = 'adult') = (invited_by_adult_id is not null))
);
create index league_invite_open_by_league on app.league_invite (league_id) where status = 'pending';

create table app.league_invite_contact (
  invite_id     uuid primary key references app.league_invite (id) on delete cascade,
  league_id     uuid not null references app.league (id),
  contact_kind  app.contact_kind not null,
  contact_value text not null,
  check (
    (contact_kind = 'email' and contact_value = lower(btrim(contact_value))
       and contact_value ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    or (contact_kind = 'phone' and contact_value ~ '^\+[1-9][0-9]{7,14}$')
  )
);

create table app.league_membership (
  id                 uuid primary key default gen_random_uuid(),
  league_id          uuid not null references app.league (id) on delete restrict,
  adult_id           uuid not null references app.adult (id) on delete restrict,
  role               text not null references app.role (key) on delete restrict,
  status             app.membership_status not null default 'active',
  started_at         timestamptz not null default now(),
  ended_at           timestamptz,
  ended_by_kind      app.admin_inviter_kind,
  ended_by_adult_id  uuid references app.adult (id),
  source_invite_id   uuid references app.league_invite (id),
  check ((status = 'active') = (ended_at is null)),
  check ((status = 'active') = (ended_by_kind is null))
);
create unique index league_membership_one_active on app.league_membership (league_id, adult_id, role) where status = 'active';
create index league_membership_active_by_adult on app.league_membership (adult_id, league_id) where status = 'active';
create index league_membership_active_by_league on app.league_membership (league_id) where status = 'active';

alter table app.league_invite enable row level security;
alter table app.league_invite_contact enable row level security;
alter table app.league_membership enable row level security;

------------------------------------------------------------------------------------------------------------
-- 2.3 triggers
------------------------------------------------------------------------------------------------------------
-- Body as migration 07/43 (live): the retired check first, then a role's scope decides where it may be held
-- (a league-scoped role only in the league tables, any other scope only in the org-side tables).
create or replace function app.enforce_role_open() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_scope app.role_scope; v_league_table boolean := tg_table_name in ('league_membership', 'league_invite');
begin
  if tg_table_name = 'team_assignment' then
    v_role := new.role_key;
  else
    v_role := new.role;
  end if;
  if exists (select 1 from app.role r where r.key = v_role and r.retired_at is not null) then
    raise exception 'role_retired' using errcode = 'SM036';
  end if;
  select r.scope into v_scope from app.role r where r.key = v_role;
  if v_scope is not null and (v_scope = 'league') is distinct from v_league_table then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'role_scope';
  end if;
  return new;
end $$;

create trigger league_membership_check_role_open
  before insert on app.league_membership for each row execute function app.enforce_role_open();
create trigger league_invite_check_role_open
  before insert on app.league_invite for each row execute function app.enforce_role_open();

-- At most 10 league role holders plus open invites per league (post-change state, effective status for invites).
-- Locks the league row, so concurrent changes to one league are counted one after the other.
create function app.enforce_league_admin_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_count int; v_counts_new boolean;
begin
  perform 1 from app.league l where l.id = new.league_id for update;

  if tg_table_name = 'league_membership' then
    v_counts_new := new.status = 'active';
    select (select count(*) from app.league_membership m
             where m.league_id = new.league_id and m.status = 'active' and m.id <> new.id)
         + (select count(*) from app.league_invite i
             where i.league_id = new.league_id
               and app.invite_effective_status(i.status, i.expires_at, null, now()) = 'pending')
      into v_count;
  else
    v_counts_new := app.invite_effective_status(new.status, new.expires_at, null, now()) = 'pending';
    select (select count(*) from app.league_membership m
             where m.league_id = new.league_id and m.status = 'active')
         + (select count(*) from app.league_invite i
             where i.league_id = new.league_id and i.id <> new.id
               and app.invite_effective_status(i.status, i.expires_at, null, now()) = 'pending')
      into v_count;
  end if;

  if v_counts_new and v_count + 1 > 10 then
    raise exception 'admin_limit' using errcode = 'SM017';
  end if;
  return new;
end $$;
revoke all on function app.enforce_league_admin_limit() from public;

create trigger league_invite_enforce_limit
  before insert or update of status on app.league_invite for each row execute function app.enforce_league_admin_limit();
create trigger league_membership_enforce_limit
  before insert or update of status on app.league_membership for each row execute function app.enforce_league_admin_limit();

-- Only from effective pending to confirmed, declined or revoked.
create function app.enforce_league_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status; v_retired boolean;
begin
  if new.status = old.status then
    return new;
  end if;
  v_eff := app.invite_effective_status(old.status, old.expires_at, null, now());
  select r.retired_at is not null into v_retired from app.role r where r.key = old.role;

  if old.status = 'pending' and new.status = 'confirmed' then
    if v_eff <> 'pending' or new.accepted_by_adult_id is null or v_retired then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := coalesce(new.accepted_at, now());
  elsif old.status = 'pending' and new.status = 'declined' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_by_kind := coalesce(new.closed_by_kind, 'adult');
    new.closed_at := coalesce(new.closed_at, now());
  elsif old.status = 'pending' and new.status = 'revoked' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.close_reason = 'already_admin' and not exists (
         select 1 from app.league_membership m
          where m.league_id = old.league_id and m.adult_id = new.closed_by_adult_id
            and m.role = old.role and m.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());
  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function app.enforce_league_invite_transition() from public;

create trigger league_invite_enforce_transition
  before update of status on app.league_invite for each row execute function app.enforce_league_invite_transition();

create constraint trigger league_invite_require_audit after insert or update or delete on app.league_invite
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger league_invite_contact_require_audit after insert or update or delete on app.league_invite_contact
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger league_membership_require_audit after insert or update or delete on app.league_membership
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- 2.5 audit column and actions
------------------------------------------------------------------------------------------------------------
alter table audit.entry add column league_ids uuid[];
alter table audit.entry add constraint entry_league_ids_check check (league_ids is null or cardinality(league_ids) >= 1);
create index audit_entry_by_leagues on audit.entry using gin (league_ids);

-- Hardening (FR-016): the app's role cannot read league_ids; only the definer app.league_activity does. Table-level SELECT
-- (migration 08) is swapped for column grants on every other column; a later column is not readable until granted.
revoke select on audit.entry from authenticated;
do $$ begin
  execute (select format('grant select (%s) on audit.entry to authenticated', string_agg(quote_ident(a.attname), ', ' order by a.attnum))
             from pg_attribute a
            where a.attrelid = 'audit.entry'::regclass and a.attnum > 0 and not a.attisdropped and a.attname <> 'league_ids');
end $$;

-- Migration 56's list plus the five league invite actions (a superset: every row passes).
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
  'league_invite.closed_already_admin'));

------------------------------------------------------------------------------------------------------------
-- 2.6 authorization functions (read app.league_membership only; none of today's org functions reads it)
------------------------------------------------------------------------------------------------------------
create function authz.my_league_ids_with(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh),
       p as (select x.needs_mfa from app.permission x where x.key = p_permission)
  select distinct m.league_id
    from app.league_membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   cross join p cross join f
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
     and (not p.needs_mfa or f.fresh)
$$;

create function authz.my_league_ids_holding(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.league_id
    from app.league_membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
$$;

create function authz.has_league_permission(p_league uuid, p_permission app.permission_key) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_league in (select authz.my_league_ids_with(p_permission)), false)
$$;

create function authz.holds_league_permission(p_league uuid, p_permission app.permission_key) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_league in (select authz.my_league_ids_holding(p_permission)), false)
$$;

-- The Admin tab's leagues: any permission of the league area, no second-step check needed to see the tab.
create function authz.my_league_area_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.league_id
    from app.league_membership m
    join app.role_permission rp on rp.role_key = m.role
    join app.permission p on p.key = rp.permission_key and p.area = 'league'
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
$$;

-- Body as live (migration 38), unioned with the leagues where I hold league.read under a fresh check.
create or replace function authz.my_admin_area_league_ids_mfa() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct o.league_id from app.organization o
   where o.id in (select authz.my_admin_area_org_ids_mfa())
  union
  select authz.my_league_ids_with('league.read')
$$;

revoke all on function authz.my_league_ids_with(app.permission_key), authz.my_league_ids_holding(app.permission_key),
  authz.has_league_permission(uuid, app.permission_key), authz.holds_league_permission(uuid, app.permission_key),
  authz.my_league_area_ids() from public, anon, authenticated, service_role, api_service;
grant execute on function authz.my_league_ids_with(app.permission_key), authz.my_league_ids_holding(app.permission_key),
  authz.has_league_permission(uuid, app.permission_key), authz.holds_league_permission(uuid, app.permission_key),
  authz.my_league_area_ids() to authenticated, api_service;

------------------------------------------------------------------------------------------------------------
-- 2.4 grants and row-level security (writes only through the command functions)
------------------------------------------------------------------------------------------------------------
grant select on app.league_membership to authenticated;
grant select (id, league_id, role, inviter_kind, invited_by_adult_id, invitee_name, status, created_at, expires_at,
              accepted_by_adult_id, accepted_at, closed_by_kind, closed_by_adult_id, closed_at, close_reason, updated_at)
  on app.league_invite to authenticated;
-- nothing on app.league_invite_contact

create policy league_membership_select on app.league_membership for select to authenticated
  using (league_id in (select authz.my_league_ids_with('league_admins.read'))
         or adult_id = (select authz.current_adult_id()));
create policy league_invite_select on app.league_invite for select to authenticated
  using (league_id in (select authz.my_league_ids_with('league_admins.read')));

------------------------------------------------------------------------------------------------------------
-- 2.1 the league_admin role (one role.defined entry)
------------------------------------------------------------------------------------------------------------
select ops.define_role('league_admin', 'League admin', 'League admins',
  'Runs the league''s page: its member organizations, league admins and activity.',
  true, 'league', true, null, null, 30::smallint, array['league.read', 'league_admins.read', 'league_activity.read']::app.permission_key[]);
