-- 60 league admin: commands and reads (data-model 008b §3). Re-created functions are copied from their live bodies
-- (migration 59 state), changing only what the data model names: each change is marked "008b".

------------------------------------------------------------------------------------------------------------
-- 3.1 audit writer: one more trailing parameter, p_league_ids (the leagues whose activity shows the entry)
------------------------------------------------------------------------------------------------------------
drop function app.write_org_audit(text, text, uuid, uuid[], uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb);
create function app.write_org_audit(p_action text, p_actor_kind text, p_actor uuid, p_org_ids uuid[],
  p_league uuid default null, p_subject uuid default null, p_membership uuid default null, p_invite uuid default null,
  p_before jsonb default null, p_after jsonb default null, p_sens_before jsonb default null, p_sens_after jsonb default null,
  p_league_ids uuid[] default null)   -- 008b
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_id bigint; v_team uuid; v_season uuid; v_division uuid;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  if p_invite is not null then
    select t.id, t.season_id, t.division_id into v_team, v_season, v_division
      from app.admin_invite i join app.team t on t.id = i.team_id where i.id = p_invite;
  end if;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           subject_adult_id, membership_id, invite_id, league_id, organization_ids, team_id, season_id, division_id,
                           before, after, league_ids)
  values (v_request, p_actor_kind,
          case when p_actor_kind = 'operator' then null else p_actor end,
          case when p_actor_kind = 'operator' then 'Sports app team' else app.display_name(p_actor) end,
          p_action, p_subject, p_membership, p_invite, p_league, p_org_ids, v_team, v_season, v_division, p_before, p_after,
          nullif(p_league_ids, '{}'))   -- 008b
  returning id into v_id;
  if p_sens_before is not null or p_sens_after is not null then
    insert into audit.entry_sensitive (entry_id, before, after) values (v_id, p_sens_before, p_sens_after);
  end if;
  return v_id;
end $$;
revoke all on function app.write_org_audit(text, text, uuid, uuid[], uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb, uuid[])
  from public, anon, authenticated, service_role, api_service;

-- The leagues where the adult holds an active league role that needs the second step (null when none).
create function app.subject_league_ids(p_adult uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array_agg(l.id order by l.name, l.id)
    from app.league l
   where exists (select 1 from app.league_membership m
                  where m.league_id = l.id and m.adult_id = p_adult
                    and m.status = 'active' and app.role_requires_mfa(m.role))
$$;
revoke all on function app.subject_league_ids(uuid) from public, anon, authenticated, service_role, api_service;

------------------------------------------------------------------------------------------------------------
-- 3.2 MFA
------------------------------------------------------------------------------------------------------------
drop function app.my_mfa_status();
create function app.my_mfa_status()
returns table (admin_org_count integer, factor_kind app.mfa_kind, check_fresh boolean, check_expires_at timestamptz,
               locked_until timestamptz, admin_league_count integer)   -- 008b: last column
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v_fresh boolean := authz.mfa_fresh();
begin
  return query
    select (select count(distinct m.organization_id)::int from app.membership m
             where m.adult_id = v_actor and m.status = 'active' and app.role_requires_mfa(m.role)),
           (select f.kind from app.mfa_factor f where f.adult_id = v_actor and f.status = 'active'),
           v_fresh,
           case when v_fresh then (select c.passed_at + interval '7 days' from app.mfa_check c
                                    where c.session_id = authz.current_session_id()) end,
           app.mfa_locked_until(v_actor),
           (select count(distinct m.league_id)::int from app.league_membership m   -- 008b
             where m.adult_id = v_actor and m.status = 'active' and app.role_requires_mfa(m.role));
end $$;
revoke all on function app.my_mfa_status() from public, anon, authenticated, service_role, api_service;
grant execute on function app.my_mfa_status() to authenticated;

create or replace function app.mfa_record_enrollment(p_adult uuid, p_session uuid, p_auth_factor uuid, p_kind app.mfa_kind) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_factor uuid; v_audit bigint;
begin
  perform 1 from app.adult a where a.id = p_adult for update;
  if p_adult is null or not (exists (select 1 from app.membership m
                                      where m.adult_id = p_adult and m.status = 'active' and app.role_requires_mfa(m.role))
                             or exists (select 1 from app.league_membership m   -- 008b
                                         where m.adult_id = p_adult and m.status = 'active' and app.role_requires_mfa(m.role))) then
    raise exception 'not_admin' using errcode = 'SM019';
  end if;
  if exists (select 1 from app.mfa_factor f where f.adult_id = p_adult and f.status = 'active') then
    raise exception 'mfa_already_enrolled' using errcode = 'SM020';
  end if;
  if p_session is null or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_adult) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_kind is null or p_auth_factor is null or not app.mfa_enrollable_factor(p_adult, p_auth_factor, p_kind, true) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.mfa_factor (adult_id, auth_factor_id, kind) values (p_adult, p_auth_factor, p_kind)
  returning id into v_factor;
  insert into app.mfa_check (session_id, adult_id, factor_id, passed_at) values (p_session, p_adult, v_factor, now())
  on conflict (session_id) do update set adult_id = excluded.adult_id, factor_id = excluded.factor_id, passed_at = excluded.passed_at;
  v_audit := app.write_org_audit('admin.mfa_enrolled', 'adult', p_adult, app.subject_org_ids(p_adult),
    p_subject => p_adult, p_after => jsonb_build_object('kind', p_kind),
    p_league_ids => app.subject_league_ids(p_adult));   -- 008b
  perform app.notify_subject_orgs_admins(p_adult, 'admin_mfa_enrolled', '{}', v_audit,
    jsonb_build_object('subjectName', app.display_name(p_adult), 'method', p_kind));
  return v_factor;
end $$;

create or replace function app.mfa_after_failure(p_adult uuid, p_id bigint) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_audit bigint; v_until timestamptz;
begin
  if (select count(*) from app.mfa_failure f
       where f.adult_id = p_adult and not f.pending and f.failed_at > now() - interval '15 minutes') >= 5
     and not exists (select 1 from app.mfa_failure f
                      where f.adult_id = p_adult and f.caused_lockout and f.failed_at > now() - interval '15 minutes') then
    update app.mfa_failure set caused_lockout = true where id = p_id;
    v_until := now() + interval '15 minutes';
    v_audit := app.write_org_audit('admin.mfa_locked_out', 'adult', p_adult, app.subject_org_ids(p_adult),
      p_subject => p_adult, p_after => jsonb_build_object('lockedUntil', v_until),
      p_league_ids => app.subject_league_ids(p_adult));   -- 008b
    perform app.notify_subject_orgs_admins(p_adult, 'admin_mfa_locked_out', '{}', v_audit,
      jsonb_build_object('subjectName', app.display_name(p_adult)));
  end if;
  select max(f.failed_at) + interval '15 minutes' into v_until
    from app.mfa_failure f where f.adult_id = p_adult and f.caused_lockout;
  return case when v_until > now() then v_until end;
end $$;

create or replace function ops.reset_mfa(p_adult uuid) returns setof uuid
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
    p_after => jsonb_build_object('factorStatus', 'removed', 'method', 'operator'),
    p_league_ids => app.subject_league_ids(p_adult));   -- 008b
  perform app.notify_subject_orgs_admins(p_adult, 'admin_mfa_reset', null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator',
                       'subjectName', app.display_name(p_adult), 'method', 'operator'));
  return next f.auth_factor_id;
end $$;

create or replace function app.reset_admin_mfa(p_membership uuid)
returns table (adult_id uuid, auth_factor_id uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; f app.mfa_factor%rowtype; v_audit bigint; v_params jsonb;
begin
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(m.organization_id, 'admin_mfa.manage');
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if m.adult_id = v_actor or not app.role_requires_mfa(m.role) then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  select * into f from app.mfa_factor x where x.adult_id = m.adult_id and x.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  update app.mfa_factor set status = 'removed', removed_at = now(), removed_reason = 'co_admin_reset',
         removed_by_kind = 'adult', removed_by_adult_id = v_actor where id = f.id;
  perform app.end_adult_sessions(m.adult_id);
  v_audit := app.write_org_audit('admin.mfa_reset', 'adult', v_actor, app.subject_org_ids(m.adult_id),
    p_subject => m.adult_id, p_before => jsonb_build_object('factorStatus', 'active'),
    p_after => jsonb_build_object('factorStatus', 'removed', 'method', 'co_admin'),
    p_league_ids => app.subject_league_ids(m.adult_id));   -- 008b
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', app.display_name(m.adult_id),
                                 'method', 'co_admin');
  perform app.notify_subject_orgs_admins(m.adult_id, 'admin_mfa_reset', array[v_actor], v_audit, v_params);
  return query select m.adult_id, f.auth_factor_id;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.3 operator functions
------------------------------------------------------------------------------------------------------------
create or replace function ops.create_league(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_id uuid;
begin
  perform ops.require_operator();
  v_name := app.valid_name(p_name);
  insert into app.league (name) values (v_name) returning id into v_id;
  perform app.write_org_audit('league.created', 'operator', null, null, p_league => v_id,
    p_after => jsonb_build_object('name', v_name),
    p_league_ids => array[v_id]);   -- 008b
  return v_id;
end $$;

create or replace function ops.rename_league(p_league uuid, p_name text) returns void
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
    p_before => jsonb_build_object('name', v_old), p_after => jsonb_build_object('name', v_name),
    p_league_ids => array[p_league]);   -- 008b
  -- every active admin of every org in the league, once, pointing at the first of their orgs in the league by name
  for r in
    select a.adult_id,
           (select u.id from unnest(v_orgs) with ordinality u(id, ord)
             where exists (select 1 from app.membership m2
                            where m2.organization_id = u.id and m2.adult_id = a.adult_id
                              and m2.status = 'active' and app.role_is_admin(m2.role))
             order by u.ord limit 1) as org_id
      from (select distinct m.adult_id from app.membership m
             where m.organization_id = any (v_orgs) and m.status = 'active' and app.role_is_admin(m.role)) a
     order by a.adult_id
  loop
    perform app.notify_admin(r.adult_id, 'league_renamed', 'admin', r.org_id, null, v_audit,
      jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator',
                         'oldName', v_old, 'newName', v_name, 'leagueName', v_name));
  end loop;
end $$;

create or replace function ops.create_org(p_league uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_id uuid;
begin
  perform ops.require_operator();
  if p_league is not null then
    perform 1 from app.league l where l.id = p_league for share;
    if not found then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
  end if;
  v_name := app.valid_name(p_name);
  insert into app.organization (league_id, name) values (p_league, v_name) returning id into v_id;
  perform app.write_org_audit('org.created', 'operator', null, array[v_id], p_league => p_league,
    p_after => jsonb_build_object('name', v_name, 'leagueId', p_league),
    p_league_ids => case when p_league is not null then array[p_league] end);   -- 008b
  return v_id;
end $$;

create or replace function ops.set_org_league(p_org uuid, p_from uuid, p_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cur uuid; v_org_name text; v_from_name text; v_to_name text; v_audit bigint; v_params jsonb;
begin
  perform ops.require_operator();
  select o.league_id, o.name into v_cur, v_org_name from app.organization o where o.id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_from is not distinct from p_to then
    raise exception 'not_found' using errcode = 'SM001', detail = 'unchanged';
  end if;
  if v_cur is distinct from p_from then
    raise exception 'not_found' using errcode = 'SM001', detail = 'league_mismatch';
  end if;
  if p_to is not null then
    select l.name into v_to_name from app.league l where l.id = p_to for share;
    if not found then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
  end if;
  if p_from is not null then
    select l.name into v_from_name from app.league l where l.id = p_from;
  end if;
  update app.organization set league_id = p_to, updated_at = now() where id = p_org;
  v_audit := app.write_org_audit('org.league_changed', 'operator', null, array[p_org],
    p_league => coalesce(p_to, p_from),
    p_before => jsonb_build_object('leagueId', p_from, 'leagueName', v_from_name),
    p_after => jsonb_build_object('leagueId', p_to, 'leagueName', v_to_name, 'orgName', v_org_name),
    p_league_ids => array_remove(array[p_from, p_to], null::uuid));   -- 008b
  v_params := jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'orgName', v_org_name);
  if v_from_name is not null then v_params := v_params || jsonb_build_object('oldName', v_from_name); end if;
  if v_to_name is not null then v_params := v_params || jsonb_build_object('newName', v_to_name); end if;
  perform app.notify_org_admins(p_org, 'org_league_changed', 'admin', null, null, v_audit, v_params);
end $$;

create or replace function ops.define_role(p_key text, p_label text, p_plural_label text, p_description text, p_needs_mfa boolean,
  p_scope app.role_scope, p_invitable boolean, p_head_label text, p_assistant_label text, p_sort_order smallint,
  p_permissions app.permission_key[]) returns void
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

-- The role an operator's league invite carries: the first live, invitable league role holding league_admins.read.
create function app.default_league_invite_role() returns text
language sql stable security definer set search_path = '' as $$
  select r.key
    from app.role r
   where r.invitable and r.retired_at is null and r.scope = 'league'
     and exists (select 1 from app.role_permission rp where rp.role_key = r.key and rp.permission_key = 'league_admins.read')
   order by r.sort_order, r.key
   limit 1
$$;
revoke all on function app.default_league_invite_role() from public, anon, authenticated, service_role, api_service;

create function ops.create_league_admin_invite(p_league uuid, p_name text, p_contact_kind app.contact_kind,
  p_contact_value text, p_token_hash bytea) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_contact text; v_role text; v_id uuid;
begin
  perform ops.require_operator();
  perform 1 from app.league l where l.id = p_league for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  v_contact := app.valid_contact(p_contact_kind, p_contact_value);
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  v_role := app.default_league_invite_role();
  if v_role is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
  end if;
  insert into app.league_invite (league_id, role, inviter_kind, invitee_name, token_hash)
  values (p_league, v_role, 'operator', v_name, p_token_hash)
  returning id into v_id;
  insert into app.league_invite_contact (invite_id, league_id, contact_kind, contact_value)
  values (v_id, p_league, p_contact_kind, v_contact);
  perform app.write_org_audit('league_invite.created', 'operator', null, null, p_league => p_league, p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'operator',
                                  'role', app.role_snapshot(v_role)),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact),
    p_league_ids => array[p_league]);
  return v_id;
end $$;

create function ops.revoke_league_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v app.league_invite%rowtype;
begin
  perform ops.require_operator();
  select * into v from app.league_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.league l where l.id = v.league_id for update;
  select * into v from app.league_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, null, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.league_invite set status = 'revoked', closed_by_kind = 'operator' where id = v.id;
  perform app.write_org_audit('league_invite.revoked', 'operator', null, null, p_league => v.league_id, p_invite => v.id,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'revoked', 'role', app.role_snapshot(v.role)),
    p_league_ids => array[v.league_id]);
end $$;

-- The operator's view of one league: admins (with their factor), open invites, member organizations. No contact.
create function ops.league_overview(p_league uuid)
returns table (kind text, id uuid, name text, at timestamptz, mfa text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select t.kind, t.id, t.name, t.at, t.mfa
      from (
        select 'admin'::text as kind, m.id, app.display_name(m.adult_id) as name, m.started_at as at,
               coalesce((select f.kind::text from app.mfa_factor f where f.adult_id = m.adult_id and f.status = 'active'), 'none') as mfa
          from app.league_membership m where m.league_id = p_league and m.status = 'active'
        union all
        select 'invite'::text, i.id, i.invitee_name, i.expires_at, null::text
          from app.league_invite i
         where i.league_id = p_league and app.invite_effective_status(i.status, i.expires_at, null, now()) = 'pending'
        union all
        select 'member'::text, o.id, o.name, null::timestamptz, null::text
          from app.organization o where o.league_id = p_league
      ) t
     order by t.kind, t.name, t.id;
end $$;

revoke all on function ops.create_league_admin_invite(uuid, text, app.contact_kind, text, bytea),
  ops.revoke_league_invite(uuid), ops.league_overview(uuid) from public, anon, authenticated, service_role, api_service;
grant execute on function ops.create_league_admin_invite(uuid, text, app.contact_kind, text, bytea),
  ops.revoke_league_invite(uuid), ops.league_overview(uuid) to sm_operator;

------------------------------------------------------------------------------------------------------------
-- 3.4 invitee functions and definer reads (executable by authenticated)
------------------------------------------------------------------------------------------------------------
create function app.invite_target(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_actor();
  if exists (select 1 from app.admin_invite i where i.token_hash = p_token_hash) then
    return 'org';
  elsif exists (select 1 from app.league_invite i where i.token_hash = p_token_hash) then
    return 'league';
  end if;
  return null;
end $$;

create function app.lookup_league_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text,
               league_name text, role_label text, role_description text, role_needs_mfa boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.league_invite%rowtype; r app.role%rowtype;
begin
  select * into v from app.league_invite i where i.token_hash = p_token_hash;
  if found then
    select * into r from app.role x where x.key = v.role;
  end if;
  if not found or app.invite_effective_status(v.status, v.expires_at, null, now()) <> 'pending' or r.retired_at is not null then
    return query select 'invalid'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::text, null::boolean;
  elsif exists (select 1 from app.league_membership m
                 where m.league_id = v.league_id and m.adult_id = v_actor and m.role = v.role and m.status = 'active') then
    return query select 'already_admin'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, r.label, null::text, null::boolean;
  else
    return query
      select 'valid'::text, v.id, v.inviter_kind,
             (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
             l.name, r.label, r.description, r.needs_mfa
        from app.league l where l.id = v.league_id;
  end if;
end $$;

create function app.accept_league_invite(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.league_invite%rowtype; v_mship uuid; v_retired boolean;
begin
  select * into v from app.league_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.league l where l.id = v.league_id for update;
  select * into v from app.league_invite i where i.id = v.id for update;
  select r.retired_at is not null into v_retired from app.role r where r.key = v.role;
  if app.invite_effective_status(v.status, v.expires_at, null, now()) <> 'pending' or v_retired then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;

  if exists (select 1 from app.league_membership m
              where m.league_id = v.league_id and m.adult_id = v_actor and m.role = v.role and m.status = 'active') then
    update app.league_invite set status = 'revoked', close_reason = 'already_admin',
           closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
    perform app.write_org_audit('league_invite.closed_already_admin', 'adult', v_actor, null, p_league => v.league_id,
      p_subject => v_actor, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_admin'),
      p_league_ids => array[v.league_id]);
    return 'already_admin';
  end if;

  update app.league_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;
  insert into app.league_membership (league_id, adult_id, role, source_invite_id, started_at)
  values (v.league_id, v_actor, v.role, v.id, clock_timestamp())
  returning id into v_mship;
  perform app.write_org_audit('league_invite.accepted', 'adult', v_actor, null, p_league => v.league_id,
    p_subject => v_actor, p_membership => v_mship, p_invite => v.id,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'confirmed', 'role', app.role_snapshot(v.role)),
    p_league_ids => array[v.league_id]);
  return 'admin';
end $$;

create function app.decline_league_invite(p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.league_invite%rowtype;
begin
  select * into v from app.league_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.league l where l.id = v.league_id for update;
  select * into v from app.league_invite i where i.id = v.id for update;
  if app.invite_effective_status(v.status, v.expires_at, null, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.league_invite set status = 'declined', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
  perform app.write_org_audit('league_invite.declined', 'adult', v_actor, null, p_league => v.league_id,
    p_subject => v_actor, p_invite => v.id,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'declined', 'inviteeName', v.invitee_name, 'role', app.role_snapshot(v.role)),
    p_league_ids => array[v.league_id]);
end $$;

-- Member organizations by name only (never an org row): FR-011, FR-015.
create function app.league_member_orgs(p_league uuid) returns table (org_id uuid, org_name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not authz.has_league_permission(p_league, 'league.read') then
    return;
  end if;
  return query select o.id, o.name from app.organization o where o.league_id = p_league order by o.name, o.id;
end $$;

create function app.league_admins(p_league uuid)
returns table (membership_id uuid, adult_id uuid, first_name text, last_name text, role_label text, started_at timestamptz, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id();
begin
  if not authz.has_league_permission(p_league, 'league_admins.read') then
    return;
  end if;
  return query
    select m.id, m.adult_id, a.first_name, a.last_name, r.label, m.started_at, m.adult_id = v_me
      from app.league_membership m
      join app.adult a on a.id = m.adult_id
      join app.role r on r.key = m.role
     where m.league_id = p_league and m.status = 'active'
     order by a.first_name, a.last_name, m.id;
end $$;

-- The league's activity: the only path to it (audit_entry_select has no league branch, research R4a). Projected
-- fields only: never organization ids, adult ids, the invite id or a raw payload. The 11 actions of FR-012.
create function app.league_activity(p_league uuid, p_before_at timestamptz default null, p_before_id bigint default null,
  p_limit int default 20)
returns table (entry_id bigint, occurred_at timestamptz, at_iso text, action text, actor_kind text, actor_name text,
               actor_is_me boolean, actor_elsewhere boolean, subject_name text, role_label text, org_name text,
               name_before text, name_after text, league_before text, league_after text, mfa_kind text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id(); v_league_name text;
begin
  if not authz.has_league_permission(p_league, 'league_activity.read') then
    return;
  end if;
  select l.name into v_league_name from app.league l where l.id = p_league;
  return query
    select e.id, e.occurred_at,
           to_char(e.occurred_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
           e.action, e.actor_kind,
           case when e.actor_kind = 'adult' and not x.elsewhere then e.actor_display_name end,
           coalesce(e.actor_adult_id = v_me, false),
           x.elsewhere,
           coalesce(
             (select app.display_name(e.subject_adult_id)
               where exists (select 1 from app.league_membership m
                              where m.adult_id = e.subject_adult_id and m.league_id = p_league)),
             (select s.actor_display_name from audit.entry s
               where e.subject_adult_id is not null and s.actor_adult_id = e.subject_adult_id
                 and s.league_ids @> array[p_league]
               order by s.id desc limit 1),
             (select i.invitee_name from app.league_invite i where i.id = e.invite_id),
             e.after ->> 'inviteeName'),
           coalesce(e.after #>> '{role,label}', e.before #>> '{role,label}'),
           case e.action when 'org.league_changed' then e.after ->> 'orgName'
                         when 'org.created' then e.after ->> 'name' end,
           case when e.action = 'league.renamed' then e.before ->> 'name' end,
           case when e.action = 'league.renamed' then e.after ->> 'name' end,
           case when e.action = 'org.league_changed' then e.before ->> 'leagueName' end,
           case e.action when 'org.league_changed' then e.after ->> 'leagueName'
                         when 'org.created' then v_league_name end,
           case when e.action = 'admin.mfa_enrolled' then e.after ->> 'kind' end
      from audit.entry e
     cross join lateral (select e.actor_kind = 'adult' and e.action like 'admin.mfa\_%'
                                and not exists (select 1 from app.league_membership m
                                                 where m.adult_id = e.actor_adult_id and m.league_id = p_league) as elsewhere) x
     where e.league_ids @> array[p_league]
       and e.action in ('league_invite.created', 'league_invite.accepted', 'league_invite.declined', 'league_invite.revoked',
                        'admin.mfa_enrolled', 'admin.mfa_locked_out', 'admin.mfa_reset',
                        'league.created', 'league.renamed', 'org.created', 'org.league_changed')
       and (p_before_at is null or (e.occurred_at, e.id) < (p_before_at, coalesce(p_before_id, 9223372036854775807)))
     order by e.occurred_at desc, e.id desc
     limit least(greatest(coalesce(p_limit, 20), 0), 100);
end $$;

revoke all on function app.invite_target(bytea), app.lookup_league_invite(bytea), app.accept_league_invite(bytea),
  app.decline_league_invite(bytea), app.league_member_orgs(uuid), app.league_admins(uuid),
  app.league_activity(uuid, timestamptz, bigint, int) from public, anon, authenticated, service_role, api_service;
grant execute on function app.invite_target(bytea), app.lookup_league_invite(bytea), app.accept_league_invite(bytea),
  app.decline_league_invite(bytea), app.league_member_orgs(uuid), app.league_admins(uuid),
  app.league_activity(uuid, timestamptz, bigint, int) to authenticated;
