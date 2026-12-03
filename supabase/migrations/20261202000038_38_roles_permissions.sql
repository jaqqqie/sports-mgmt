-- 38 permissions, roles and their link table, the role-definition invariants, the operator's role functions and the seed
-- (data-model 006 §3.1-§3.3, §6.1, §7.4). Roles are rows, not code (ADR 0015). No policy, grant or DML path for any
-- application role: RLS and the select grants come in migration 42; ops.define_role / ops.retire_role are granted to no role.

create table app.permission (
  key         app.permission_key primary key,
  description text not null check (char_length(description) between 1 and 200),
  needs_mfa   boolean not null,
  area        text not null check (area in ('admin', 'teams'))
);

create table app.role (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label           text not null check (label = btrim(label) and char_length(label) between 1 and 40),
  plural_label    text not null check (plural_label = btrim(plural_label) and char_length(plural_label) between 1 and 40),
  description     text not null check (description = btrim(description) and char_length(description) between 1 and 200),
  needs_mfa       boolean not null,
  scope           app.role_scope not null,
  invitable       boolean not null default true,
  head_label      text check (head_label = btrim(head_label) and char_length(head_label) between 1 and 40),
  assistant_label text check (assistant_label = btrim(assistant_label) and char_length(assistant_label) between 1 and 40),
  sort_order      smallint not null default 100,
  retired_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((head_label is null) = (assistant_label is null)),
  check (scope = 'team' or head_label is null),
  constraint role_mfa_named_pin check (key not in ('org_admin', 'treasurer') or needs_mfa)   -- FR-004, constitution
);

create table app.role_permission (
  role_key       text not null references app.role (key) on delete cascade,
  permission_key app.permission_key not null references app.permission (key) on delete restrict,
  primary key (role_key, permission_key)
);
create index role_permission_by_permission on app.role_permission (permission_key, role_key);

-- §6.1 a role holding a permission that needs MFA needs MFA; a team-scoped role holds no admin-area permission. Checked at
-- commit over every role, so any order of inserts inside one transaction is fine.
create function app.assert_role_definitions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1
               from app.role r
               join app.role_permission rp on rp.role_key = r.key
               join app.permission p on p.key = rp.permission_key
              where (not r.needs_mfa and p.needs_mfa) or (r.scope = 'team' and p.area = 'admin')) then
    raise exception 'role_definition_invalid' using errcode = 'SM031';
  end if;
  return null;
end $$;
revoke all on function app.assert_role_definitions() from public;

create constraint trigger role_assert_definitions after insert or update on app.role
  deferrable initially deferred for each row execute function app.assert_role_definitions();
create constraint trigger role_permission_assert_definitions after insert or update on app.role_permission
  deferrable initially deferred for each row execute function app.assert_role_definitions();
create constraint trigger permission_assert_definitions after update of needs_mfa, area on app.permission
  deferrable initially deferred for each row execute function app.assert_role_definitions();

-- A role key never changes: memberships, invites, assignments and audit payloads refer to it.
create function app.enforce_role_key() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.key <> old.key then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return new;
end $$;
revoke all on function app.enforce_role_key() from public;
create trigger role_enforce_key before update on app.role
  for each row execute function app.enforce_role_key();

-- §6.8 no unaudited change (audit.require_entry from migration 09). Not on app.permission: product data seeded by a migration.
create constraint trigger role_require_audit after insert or update or delete on app.role
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger role_permission_require_audit after insert or update or delete on app.role_permission
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- Operator functions (§7.4). Granted to no role: only the migration owner runs them (research R6).
------------------------------------------------------------------------------------------------------------

-- The definition as the audit payload carries it.
create function ops.role_definition_json(p_role text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'key', r.key, 'label', r.label, 'pluralLabel', r.plural_label, 'description', r.description,
           'needsMfa', r.needs_mfa, 'scope', r.scope, 'invitable', r.invitable,
           'headLabel', r.head_label, 'assistantLabel', r.assistant_label, 'sortOrder', r.sort_order,
           'retired', r.retired_at is not null,
           'permissions', coalesce((select jsonb_agg(rp.permission_key order by rp.permission_key)
                                      from app.role_permission rp where rp.role_key = r.key), '[]'::jsonb))
    from app.role r where r.key = p_role
$$;

-- Inserts or updates the row and replaces its permission set. Scope cannot change once a membership or an invite uses the
-- role (SM009). One role.defined (insert) or role.changed (update, only when something differs) entry; a no-op writes nothing.
create function ops.define_role(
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
                               or exists (select 1 from app.admin_invite i where i.role = p_key)) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    v_new := jsonb_build_object(
      'key', p_key, 'label', p_label, 'pluralLabel', p_plural_label, 'description', p_description,
      'needsMfa', p_needs_mfa, 'scope', p_scope, 'invitable', p_invitable,
      'headLabel', p_head_label, 'assistantLabel', p_assistant_label, 'sortOrder', p_sort_order,
      'retired', v_retired, 'permissions', v_perms);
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

-- Retiring: no new membership, invite or assignment in the role; existing holders keep their rows (FR-006).
create function ops.retire_role(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform 1 from app.role r where r.key = p_key for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if exists (select 1 from app.role r where r.key = p_key and r.retired_at is not null) then
    return;
  end if;
  v_before := ops.role_definition_json(p_key);
  update app.role set retired_at = now(), updated_at = now() where key = p_key;
  perform app.write_org_audit('role.retired', 'operator', null, null,
    p_before => v_before, p_after => ops.role_definition_json(p_key));
end $$;

revoke all on function ops.role_definition_json(text),
  ops.define_role(text, text, text, text, boolean, app.role_scope, boolean, text, text, smallint, app.permission_key[]),
  ops.retire_role(text)
  from public, anon, authenticated, service_role, api_service, sm_operator;

------------------------------------------------------------------------------------------------------------
-- Seed: product data, so the permission rows carry no audit trigger; the two roles go through define_role (two role.defined).
------------------------------------------------------------------------------------------------------------

insert into app.permission (key, description, needs_mfa, area) values
  ('season_setup.read',   'See season setup: seasons, divisions and teams', true, 'admin'),
  ('season_setup.manage', 'Change season setup', true, 'admin'),
  ('staff.read',          'See staff: people, roles, invites and their contact details', true, 'admin'),
  ('staff.manage',        'Manage staff: invite, confirm, assign and remove', true, 'admin'),
  ('activity.read',       'See the org''s activity', true, 'admin'),
  ('admin_mfa.manage',    'Reset an admin''s second sign-in step', true, 'admin'),
  ('own_teams.read',      'See the teams I''m assigned to', false, 'teams');

select ops.define_role('org_admin', 'Admin', 'Admins',
  'Everything: seasons, teams, people and settings. Needs the Face ID step.',
  true, 'org', true, null, null, 10::smallint,
  array['season_setup.read', 'season_setup.manage', 'staff.read', 'staff.manage', 'activity.read', 'admin_mfa.manage', 'own_teams.read']::app.permission_key[]);
select ops.define_role('coach', 'Coach', 'Coaches',
  'Sees only the teams they coach. Rosters and play counts come later.',
  false, 'team', true, 'Head coach', 'Assistant', 20::smallint,
  array['own_teams.read']::app.permission_key[]);
