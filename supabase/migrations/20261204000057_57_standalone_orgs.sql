-- 57 an org can stand alone (data-model 008 §2): league_id becomes optional, the operator can put an org
-- in, take it out of, or move it between leagues, and the live reads that inner-joined app.league become left joins.
alter table app.organization alter column league_id drop not null;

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
    p_after => jsonb_build_object('name', v_name, 'leagueId', p_league));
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
    p_after => jsonb_build_object('leagueId', p_to, 'leagueName', v_to_name, 'orgName', v_org_name));
  v_params := jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'orgName', v_org_name);
  if v_from_name is not null then v_params := v_params || jsonb_build_object('oldName', v_from_name); end if;
  if v_to_name is not null then v_params := v_params || jsonb_build_object('newName', v_to_name); end if;
  perform app.notify_org_admins(p_org, 'org_league_changed', 'admin', null, null, v_audit, v_params);
end $$;

revoke all on function ops.set_org_league(uuid, uuid, uuid) from public, anon, authenticated, service_role, api_service;
grant execute on function ops.set_org_league(uuid, uuid, uuid) to sm_operator;

create or replace function ops.list_leagues() returns table (league_id uuid, league_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query select l.id, l.name from app.league l order by l.name, l.id;
end $$;

revoke all on function ops.list_leagues() from public, anon, authenticated, service_role, api_service;
grant execute on function ops.list_leagues() to sm_operator;

-- The notice's purpose: an admin notice, like org_renamed (body as migration 44, one label added).
create or replace function app.notice_purpose(p_kind app.notice_kind) returns app.consent_purpose
language sql immutable set search_path = '' as $$
  select case when p_kind::text like 'staff\_%' then 'staff_notices'::app.consent_purpose
              when p_kind::text like 'admin\_%' or p_kind::text in ('org_renamed', 'league_renamed', 'org_league_changed')
              then 'admin_notices'::app.consent_purpose
              else 'guardian_notices'::app.consent_purpose end
$$;

-- ops.list_orgs(): only the league join changed.
CREATE OR REPLACE FUNCTION ops.list_orgs()
 RETURNS TABLE(league_id uuid, league_name text, org_id uuid, org_name text, active_admins integer, open_invites integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select l.id, l.name, o.id, o.name,
           (select count(*)::int from app.membership m
             where m.organization_id = o.id and m.status = 'active' and app.role_is_admin(m.role)),
           (select count(*)::int from app.admin_invite i
             where i.organization_id = o.id and app.role_is_admin(i.role)
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      from app.organization o left join app.league l on l.id = o.league_id
     order by l.name nulls last, o.name, o.id;
end $function$

;

-- app.lookup_admin_invite(bytea): only the league join changed.
CREATE OR REPLACE FUNCTION app.lookup_admin_invite(p_token_hash bytea)
 RETURNS TABLE(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, needs_confirmation boolean, role_key text, role_label text, role_needs_mfa boolean, role_is_admin boolean, team_name text, season_name text, position_label text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; r app.role; v_already boolean;
begin
  select * into v from app.admin_invite i where i.token_hash = p_token_hash;
  if found then
    select * into r from app.role x where x.key = v.role;
  end if;
  if not found or app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending'
     or r.retired_at is not null then
    return query select 'invalid'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text;
    return;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text;
    return;
  end if;
  if r.scope = 'team' then
    select exists (select 1 from app.team_assignment a
                    where a.team_id = v.team_id and a.adult_id = v_actor and a.role_key = v.role and a.status = 'active')
      into v_already;
  else
    select exists (select 1 from app.membership m
                    where m.organization_id = v.organization_id and m.adult_id = v_actor
                      and m.role = v.role and m.status = 'active')
      into v_already;
  end if;
  if v_already then
    return query select case when r.scope = 'team' then 'already_on_team' else 'already_admin' end,
                        null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
                        r.key, r.label, r.needs_mfa, app.role_is_admin(r.key), null::text, null::text, null::text;
    return;
  end if;
  return query
    select 'valid'::text, v.id, v.inviter_kind,
           (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
           o.name, l.name, v.inviter_kind = 'adult',
           r.key, r.label, r.needs_mfa, app.role_is_admin(r.key),
           (select t.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           (select s.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           app.position_label(v.role, v.position)
      from app.organization o left join app.league l on l.id = o.league_id
     where o.id = v.organization_id;
end $function$

;

-- app.my_coached_teams(): only the league join changed.
CREATE OR REPLACE FUNCTION app.my_coached_teams()
 RETURNS TABLE(organization_id uuid, org_name text, league_name text, season_id uuid, season_name text, season_start date, season_end date, season_age_as_of date, division_id uuid, division_name text, division_basis app.division_basis, division_range_from integer, division_range_to integer, division_weight_limit_lb integer, team_id uuid, team_name text, assignment_id uuid, assignment_version integer, role_key text, "position" app.team_position)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid := authz.current_adult_id();
begin
  if v_actor is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  return query
  with mine as (
    select a.id as assignment_id, a.version as assignment_version, a.role_key, a.position, a.team_id, a.organization_id
      from app.team_assignment a
      join app.membership m on m.id = a.membership_id and m.status = 'active'
     where a.adult_id = v_actor and a.status = 'active'
       and a.team_id in (select authz.my_team_ids_with('own_teams.read'))
       and app.role_holds_permission(m.role, 'own_teams.read')
  ), rows_ as (
    select o.id as organization_id, o.name as org_name, l.name as league_name, s.id as season_id, s.name as season_name,
           s.start_date as season_start, s.end_date as season_end, s.age_as_of as season_age_as_of,
           d.id as division_id, d.name as division_name, d.basis as division_basis, d.range_from as division_range_from,
           d.range_to as division_range_to, d.weight_limit_lb as division_weight_limit_lb,
           t.id as team_id, t.name as team_name, mine.assignment_id, mine.assignment_version, mine.role_key, mine.position
      from mine
      join app.team t on t.id = mine.team_id
      join app.season s on s.id = t.season_id
      join app.division d on d.id = t.division_id
      join app.organization o on o.id = t.organization_id
      left join app.league l on l.id = o.league_id
    union all
    select o.id, o.name, l.name, null::uuid, null::text, null::date, null::date, null::date,
           null::uuid, null::text, null::app.division_basis, null::int, null::int, null::int,
           null::uuid, null::text, null::uuid, null::int, null::text, null::app.team_position
      from app.organization o left join app.league l on l.id = o.league_id
     where exists (select 1 from app.membership m join app.role r on r.key = m.role
                    where m.organization_id = o.id and m.adult_id = v_actor and m.status = 'active'
                      and r.scope = 'team' and app.role_holds_permission(m.role, 'own_teams.read'))
       and not exists (select 1 from mine where mine.organization_id = o.id)
  )
  select * from rows_ x order by x.org_name, x.season_start, x.team_name, x.team_id;
end $function$

;

