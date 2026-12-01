-- 23 the operator role and the ops schema (data-model 002 §1, §6.4; research R3). The founders act on the structure
-- (leagues, organizations, first admins, removals, resets) through these functions, as the login role sm_operator, from
-- the operator CLI. sm_operator holds nothing else: no usage on app, authz or audit, no table grants, not a member of
-- authenticated or api_service. The password is set out of band (supabase/seed-roles.sql locally; the dashboard hosted).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'sm_operator') then
    create role sm_operator login noinherit nobypassrls nocreatedb nocreaterole;
  end if;
end $$;

create schema if not exists ops;
revoke all on schema ops from public, anon, authenticated, service_role, api_service;
grant usage on schema ops to sm_operator;

-- The guard every operator function starts with. In production session_user is the login role (api_service or
-- sm_operator) and cannot be changed by SQL; in pgTAP it is always postgres, a member, so the `role` setting is what tells
-- `set role authenticated` apart. The execute grants are the primary guard; this is the second.
create function ops.require_operator() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (pg_has_role(session_user, 'sm_operator', 'MEMBER') and current_setting('role') in ('sm_operator', 'none')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end $$;

create function ops.create_league(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_id uuid;
begin
  perform ops.require_operator();
  v_name := app.valid_name(p_name);
  insert into app.league (name) values (v_name) returning id into v_id;
  perform app.write_org_audit('league.created', 'operator', null, null, p_league => v_id,
    p_after => jsonb_build_object('name', v_name));
  return v_id;
end $$;

create function ops.rename_league(p_league uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_name text; v_orgs uuid[]; v_audit bigint; r record;
begin
  perform ops.require_operator();
  select l.name into v_old from app.league l where l.id = p_league for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  select coalesce(array_agg(o.id order by o.name, o.id), '{}'::uuid[]) into v_orgs
    from app.organization o where o.league_id = p_league;
  update app.league set name = v_name, updated_at = now() where id = p_league;
  v_audit := app.write_org_audit('league.renamed', 'operator', null, v_orgs, p_league => p_league,
    p_before => jsonb_build_object('name', v_old), p_after => jsonb_build_object('name', v_name));
  -- every active admin of every org in the league, once, pointing at the first of their orgs in the league by name
  for r in
    select a.adult_id,
           (select u.id from unnest(v_orgs) with ordinality u(id, ord)
             where exists (select 1 from app.membership m2
                            where m2.organization_id = u.id and m2.adult_id = a.adult_id
                              and m2.status = 'active' and m2.role = 'org_admin')
             order by u.ord limit 1) as org_id
      from (select distinct m.adult_id from app.membership m
             where m.organization_id = any (v_orgs) and m.status = 'active' and m.role = 'org_admin') a
     order by a.adult_id
  loop
    perform app.notify_admin(r.adult_id, 'league_renamed', 'admin', r.org_id, null, v_audit,
      jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator',
                         'oldName', v_old, 'newName', v_name, 'leagueName', v_name));
  end loop;
end $$;

create function ops.create_org(p_league uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_id uuid;
begin
  perform ops.require_operator();
  perform 1 from app.league l where l.id = p_league for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  insert into app.organization (league_id, name) values (p_league, v_name) returning id into v_id;
  perform app.write_org_audit('org.created', 'operator', null, array[v_id], p_league => p_league,
    p_after => jsonb_build_object('name', v_name, 'leagueId', p_league));
  return v_id;
end $$;

create function ops.rename_org(p_org uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_league uuid; v_name text; v_audit bigint;
begin
  perform ops.require_operator();
  select o.name, o.league_id into v_old, v_league from app.organization o where o.id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  update app.organization set name = v_name, updated_at = now() where id = p_org;
  v_audit := app.write_org_audit('org.renamed', 'operator', null, array[p_org], p_league => v_league,
    p_before => jsonb_build_object('name', v_old), p_after => jsonb_build_object('name', v_name));
  perform app.notify_org_admins(p_org, 'org_renamed', 'admin', null, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'oldName', v_old, 'newName', v_name));
end $$;

-- The first admin of an organization with none (SI-5: admins invite co-admins themselves).
create function ops.create_admin_invite(
  p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_contact text; v_id uuid;
begin
  perform ops.require_operator();
  perform 1 from app.organization o where o.id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  v_contact := app.valid_contact(p_contact_kind, p_contact_value);
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from app.membership m
              where m.organization_id = p_org and m.role = 'org_admin' and m.status = 'active') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'org_has_admins';
  end if;
  insert into app.admin_invite (organization_id, inviter_kind, invitee_name, token_hash)
  values (p_org, 'operator', v_name, p_token_hash)
  returning id into v_id;
  insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
  values (v_id, p_org, p_contact_kind, v_contact);
  perform app.write_org_audit('admin_invite.created', 'operator', null, array[p_org], p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'operator'),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact));
  return v_id;
end $$;

create function ops.revoke_admin_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v app.admin_invite%rowtype;
begin
  perform ops.require_operator();
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = v.organization_id for update;
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.admin_invite set status = 'revoked', closed_by_kind = 'operator', closed_by_adult_id = null where id = v.id;
  perform app.notify_org_admins(v.organization_id, 'admin_invite_revoked', 'admin', null, v.id,
    app.write_org_audit('admin_invite.revoked', 'operator', null, array[v.organization_id], p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'revoked')),
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'subjectName', v.invitee_name));
end $$;

-- May remove the last admin (FR-017): the transaction carries the marker the commit-time backstop honours. The marker is
-- set only here, so it cannot colour other statements of a transaction that never removed an admin.
create function ops.remove_admin(p_membership uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m app.membership%rowtype; v_audit bigint;
begin
  perform ops.require_operator();
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = m.organization_id for update;
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform set_config('app.actor', 'operator', true);
  update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'operator', ended_by_adult_id = null
   where id = m.id;
  v_audit := app.write_org_audit('admin.removed', 'operator', null, array[m.organization_id],
    p_subject => m.adult_id, p_membership => m.id,
    p_before => jsonb_build_object('status', 'active'),
    p_after => jsonb_build_object('status', 'removed', 'endedBy', 'operator'));
  perform app.notify_admin(m.adult_id, 'admin_removed', 'subject', m.organization_id, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator'));
  perform app.notify_org_admins(m.organization_id, 'admin_removed', 'admin', null, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'subjectName', app.display_name(m.adult_id)));
end $$;

-- A new active row pointing at a removed or left one (history stays).
create function ops.restore_admin(p_membership uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare m app.membership%rowtype; v_new uuid; v_audit bigint;
begin
  perform ops.require_operator();
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = m.organization_id for update;
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status = 'active' or exists (select 1 from app.membership x
                                     where x.organization_id = m.organization_id and x.adult_id = m.adult_id
                                       and x.role = m.role and x.status = 'active') then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  insert into app.membership (organization_id, adult_id, role, restored_from_id, started_at)
  values (m.organization_id, m.adult_id, m.role, m.id, clock_timestamp())
  returning id into v_new;
  v_audit := app.write_org_audit('admin.restored', 'operator', null, array[m.organization_id],
    p_subject => m.adult_id, p_membership => v_new,
    p_before => jsonb_build_object('status', m.status), p_after => jsonb_build_object('status', 'active'));
  perform app.notify_admin(m.adult_id, 'admin_restored', 'subject', m.organization_id, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator'));
  perform app.notify_org_admins(m.organization_id, 'admin_restored', 'admin', array[m.adult_id], null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'subjectName', app.display_name(m.adult_id)));
  return v_new;
end $$;

-- Marks the adult's factor removed, ends all their sessions, and returns the gotrue factor id for the CLI to delete. SM001 when there is none.
create function ops.reset_mfa(p_adult uuid) returns setof uuid
language plpgsql security definer set search_path = '' as $$
declare f app.mfa_factor%rowtype; v_audit bigint;
begin
  perform ops.require_operator();
  select * into f from app.mfa_factor x where x.adult_id = p_adult and x.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  update app.mfa_factor set status = 'removed', removed_at = now(), removed_reason = 'operator_reset',
         removed_by_kind = 'operator', removed_by_adult_id = null where id = f.id;
  perform app.end_adult_sessions(p_adult);
  v_audit := app.write_org_audit('admin.mfa_reset', 'operator', null, app.subject_org_ids(p_adult),
    p_subject => p_adult, p_before => jsonb_build_object('factorStatus', 'active'),
    p_after => jsonb_build_object('factorStatus', 'removed', 'method', 'operator'));
  perform app.notify_subject_orgs_admins(p_adult, 'admin_mfa_reset', null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator',
                       'subjectName', app.display_name(p_adult), 'method', 'operator'));
  return next f.auth_factor_id;
end $$;

-- Exact, case-insensitive match on the sign-in email; returns an id and a name, never the address.
create function ops.find_adult(p_email text) returns table (adult_id uuid, first_name text, last_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select a.id, a.first_name, a.last_name
      from auth.users u join app.adult a on a.id = u.id
     where lower(u.email) = lower(btrim(p_email));
end $$;

create function ops.list_orgs()
returns table (league_id uuid, league_name text, org_id uuid, org_name text, active_admins int, open_invites int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select l.id, l.name, o.id, o.name,
           (select count(*)::int from app.membership m
             where m.organization_id = o.id and m.status = 'active' and m.role = 'org_admin'),
           (select count(*)::int from app.admin_invite i
             where i.organization_id = o.id
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      from app.organization o join app.league l on l.id = o.league_id
     order by l.name, o.name, o.id;
end $$;

-- Active admins (kind 'admin', with their second step: passkey, totp or none) and open invites (kind 'invite').
create function ops.org_overview(p_org uuid)
returns table (kind text, id uuid, name text, status text, since timestamptz, mfa text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select 'admin'::text, m.id, app.display_name(m.adult_id), m.status::text, m.started_at,
           coalesce((select f.kind::text from app.mfa_factor f where f.adult_id = m.adult_id and f.status = 'active'), 'none')
      from app.membership m
     where m.organization_id = p_org and m.status = 'active' and m.role = 'org_admin'
    union all
    select 'invite'::text, i.id, i.invitee_name,
           app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())::text, i.created_at, null::text
      from app.admin_invite i
     where i.organization_id = p_org
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
           in ('pending', 'awaiting_confirmation')
     order by 1, 5, 2;
end $$;

revoke all on all functions in schema ops from public, anon, authenticated, service_role, api_service;
grant execute on function
  ops.create_league(text), ops.rename_league(uuid, text), ops.create_org(uuid, text), ops.rename_org(uuid, text),
  ops.create_admin_invite(uuid, text, app.contact_kind, text, bytea), ops.revoke_admin_invite(uuid),
  ops.remove_admin(uuid), ops.restore_admin(uuid), ops.reset_mfa(uuid), ops.find_adult(text),
  ops.list_orgs(), ops.org_overview(uuid)
  to sm_operator;
