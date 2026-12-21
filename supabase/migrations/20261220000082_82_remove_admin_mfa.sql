-- 82: remove the admin second sign-in step (026-no-second-sign-in).
-- Freshness leaves every gate; the factor, check and failure tables and every function that served them are dropped.
-- Audit rows and notices are append-only and stay as they are: the permission_key label 'admin_mfa.manage', the notice_kind labels
-- 'admin_mfa_*' and the audit actions 'admin.mfa_*' remain, and app.league_activity still renders them. Nothing under auth.* is touched.
-- Changed lines in re-created function bodies end with -- 026.


CREATE OR REPLACE FUNCTION authz.my_org_ids_with(p_permission app.permission_key)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct m.organization_id
    from app.membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   where m.adult_id = authz.current_adult_id() and m.status = 'active'   -- 026
$function$;

CREATE OR REPLACE FUNCTION authz.my_league_ids_with(p_permission app.permission_key)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct m.league_id
    from app.league_membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   where m.adult_id = authz.current_adult_id() and m.status = 'active'   -- 026
$function$;

CREATE OR REPLACE FUNCTION authz.my_team_ids_with(p_permission app.permission_key)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct a.team_id   -- 026
    from app.team_assignment a
    join app.membership m on m.id = a.membership_id and m.status = 'active'
    join app.team t on t.id = a.team_id and t.archived_at is null
    join app.season s on s.id = t.season_id and s.archived_at is null
   where a.adult_id = authz.current_adult_id() and a.status = 'active'
     and (exists (select 1 from app.role_permission rp where rp.role_key = m.role and rp.permission_key = p_permission)   -- 011
          or exists (select 1 from app.role_position_permission pp   -- 011
                      where pp.role_key = m.role and pp.position = a.position and pp.permission_key = p_permission))   -- 011
$function$;

CREATE OR REPLACE FUNCTION app.require_permission(p_org uuid, p_permission app.permission_key)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.require_actor();
  if p_org is null or not authz.holds_permission(p_org, p_permission) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = p_org for update;
  if not authz.holds_permission(p_org, p_permission) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  -- 026: the freshness check that stood here is gone
end $function$;

CREATE OR REPLACE FUNCTION app.require_team_permission(p_team uuid, p_permission app.permission_key)
 RETURNS app.team
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t app.team;
begin
  perform app.require_actor();
  if p_team is null or p_team not in (select authz.my_team_ids_with(p_permission)) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into t from app.team x where x.id = p_team for update;
  if not found or p_team not in (select authz.my_team_ids_with(p_permission)) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  -- 026: the freshness check that stood here is gone
  return t;
end $function$;

create function authz.my_admin_area_league_ids() returns setof uuid
  language sql stable security definer set search_path = ''
as $f$
  select distinct o.league_id from app.organization o
   where o.id in (select authz.my_admin_area_org_ids())
  union
  select authz.my_league_ids_with('league.read')
$f$;
revoke all on function authz.my_admin_area_league_ids() from public;
grant execute on function authz.my_admin_area_league_ids() to authenticated, api_service;

alter policy organization_select on app.organization using (id in (select authz.my_admin_area_org_ids()));   -- 026
alter policy league_select on app.league using (id in (select authz.my_admin_area_league_ids()));   -- 026

CREATE OR REPLACE FUNCTION app.accept_admin_invite(p_token_hash bytea)
 RETURNS TABLE(state text, team_id uuid, "position" app.team_position, position_label text, head_taken boolean, no_team boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; r app.role; t app.team; s app.season;
  v_kind app.contact_kind; v_val text; v_addr text;
  v_audit bigint; v_mship uuid; v_name text := app.display_name(app.require_actor()); v_already boolean; v_params jsonb;
  v_usable boolean := false; v_reused boolean := false; v_assign uuid; v_position app.team_position;
  v_after jsonb; v_head_taken boolean := false; v_extra jsonb; v_org_name text;
begin
  select * into v from app.admin_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  -- Lock order: team, then organization, then invite. create_admin_invite and the staff-assignment commands lock the
  -- team first, and their inserts then reach the limit trigger, which takes the organization FOR UPDATE. Taking the
  -- organization first here would be the opposite order (deadlock 40P01). A weaker organization lock would not help,
  -- because that trigger asks for FOR UPDATE anyway; so the lock stays FOR UPDATE (it serialises the limit counts)
  -- and the team goes first.
  if v.team_id is not null then
    perform 1 from app.team x where x.id = v.team_id for update;
  end if;
  perform 1 from app.organization o where o.id = v.organization_id for update;
  select * into v from app.admin_invite i where i.id = v.id for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if v.invited_by_adult_id = v_actor then
    raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.admin_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;
  select * into r from app.role x where x.key = v.role;
  if r.retired_at is not null then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  v_params := jsonb_build_object('actorName', v_name, 'subjectName', v_name);
  select o.name into v_org_name from app.organization o where o.id = v.organization_id;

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
  if v_already and r.scope = 'team' then
    update app.admin_invite set status = 'revoked', close_reason = 'already_on_team',
           closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
    perform app.write_org_audit('admin_invite.closed_already_on_team', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_on_team') || app.invite_snapshot(v));
    return query select 'already_on_team'::text, null::uuid, null::app.team_position, null::text, false, false;
    return;
  elsif v_already then
    update app.admin_invite set status = 'revoked', close_reason = 'already_admin',
           closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
    perform app.write_org_audit('admin_invite.closed_already_admin', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_admin'));
    return query select 'already_admin'::text, null::uuid, null::app.team_position, null::text, false, false;
    return;
  end if;

  -- operator's first-admin invite: unchanged path
  if v.inviter_kind = 'operator' then
    update app.admin_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;
    insert into app.membership (organization_id, adult_id, role, source_invite_id, started_at)
    values (v.organization_id, v_actor, v.role, v.id, clock_timestamp())
    returning id into v_mship;
    v_audit := app.write_org_audit('admin_invite.accepted_direct', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_membership => v_mship, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'confirmed'));
    perform app.notify_admin(v_actor, 'admin_joined', 'subject', v.organization_id, v.id, v_audit,
      jsonb_build_object('actorName', v_name, 'subjectName', v_name));
    perform app.notify_org_admins(v.organization_id, 'admin_joined', 'admin', array[v_actor], v.id, v_audit,
      jsonb_build_object('actorName', v_name, 'subjectName', v_name));
    return query select 'admin'::text, null::uuid, null::app.team_position, null::text, false, false;
    return;
  end if;

  -- adult invite, org-wide role. The invite leaves 'open' before the membership arrives (limits net zero).
  if r.scope <> 'team' then
    update app.admin_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;
    insert into app.membership (organization_id, adult_id, role, source_invite_id, started_at)
    values (v.organization_id, v_actor, v.role, v.id, clock_timestamp())
    returning id into v_mship;
    v_audit := app.write_org_audit('admin_invite.confirmed', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_membership => v_mship, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'confirmed') || app.invite_snapshot(v)
                 || jsonb_build_object('teamArchived', false, 'membershipReused', false, 'assignmentId', null));
    if app.role_is_admin(v.role) then
      perform app.notify_admin(v_actor, 'admin_acceptance_confirmed', 'subject', v.organization_id, v.id, v_audit, v_params);
    else
      -- an org-wide non-admin role (registrar, treasurer): the same staff notice a coach gets, with no team
      perform app.notify_staff(v_actor, 'staff_confirmed', v.organization_id, null, v_audit,
        jsonb_build_object('actorName', v_name, 'orgName', v_org_name,
                           'roleLabel', r.label, 'scope', 'org', 'position', null, 'isAdminRole', false));   -- 026
    end if;
    perform app.notify_org_admins(v.organization_id, 'admin_acceptance_confirmed', 'admin', array[v_actor], v.id, v_audit,
      v_params || app.invite_notice_params(v));
    return query select case when app.role_is_admin(v.role) then 'admin' else 'staff' end,
                        null::uuid, null::app.team_position, null::text, false, false;
    return;
  end if;

  -- adult invite, team role
  select * into t from app.team x where x.id = v.team_id for update;
  if found then
    select * into s from app.season x where x.id = t.season_id;
    v_usable := t.archived_at is null and s.archived_at is null;
  end if;
  update app.admin_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;
  select m.id into v_mship from app.membership m
   where m.organization_id = v.organization_id and m.adult_id = v_actor and m.role = v.role and m.status = 'active';
  if found then
    v_reused := true;
  else
    insert into app.membership (organization_id, adult_id, role, source_invite_id, started_at)
    values (v.organization_id, v_actor, v.role, v.id, clock_timestamp())
    returning id into v_mship;
  end if;
  if v_usable then
    if exists (select 1 from app.team_assignment a
                where a.team_id = t.id and a.adult_id = v_actor and a.role_key = v.role and a.status = 'active') then
      raise exception 'already_on_team' using errcode = 'SM037';
    end if;
    v_position := v.position;
    -- the invite no longer counts as pending, so it does not block its own head place
    if v.position = 'head' and app.head_slot_taken(t.id, v.role) then
      v_position := 'assistant';
      v_head_taken := true;
    end if;
    insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, source_invite_id,
                                     created_by_adult_id, updated_by_adult_id)
    values (v.organization_id, t.id, v_mship, v_actor, v.role, v_position, v.id, v_actor, v_actor)
    returning id into v_assign;
  end if;

  v_after := jsonb_build_object('status', 'confirmed', 'role', app.role_snapshot(v.role),
    'team', case when v_usable then jsonb_build_object('id', t.id, 'name', t.name) end,
    'seasonName', case when v_usable then s.name end,
    'position', case when v_usable then app.position_snapshot(v.role, v_position) end);
  if v_usable and v_position is distinct from v.position then
    v_after := v_after || jsonb_build_object('requestedPosition', app.position_snapshot(v.role, v.position));
  end if;
  v_after := v_after || jsonb_build_object('teamArchived', not v_usable, 'membershipReused', v_reused, 'assignmentId', v_assign);
  v_audit := app.write_org_audit('admin_invite.confirmed', 'adult', v_actor, array[v.organization_id],
    p_subject => v_actor, p_membership => v_mship, p_invite => v.id,
    p_before => jsonb_build_object('status', 'pending'), p_after => v_after);
  v_extra := case when v_head_taken then jsonb_build_object('headTaken', true) else '{}'::jsonb end;
  perform app.notify_staff(v_actor, 'staff_confirmed', v.organization_id, case when v_usable then t.id end, v_audit,
    jsonb_build_object('actorName', v_name, 'orgName', v_org_name)
    || case when v_usable then app.team_notice_params(v.role, t.id, v_position, true)
            else app.team_notice_params(v.role, null, null, false) end
    || v_extra);
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_confirmed', 'admin', array[v_actor], v.id, v_audit,
    v_params
    || case when v_usable then app.team_notice_params(v.role, t.id, v_position, true)
            else app.team_notice_params(v.role, null, null, false) end
    || v_extra);
  return query select 'staff'::text,
                      case when v_usable then t.id end,
                      case when v_usable then v_position end,
                      case when v_usable then app.position_label(v.role, v_position) end,
                      v_head_taken, not v_usable;
end $function$;

drop function app.lookup_admin_invite(bytea);
CREATE OR REPLACE FUNCTION app.lookup_admin_invite(p_token_hash bytea)
 RETURNS TABLE(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, role_key text, role_label text, role_is_admin boolean, team_name text, season_name text, position_label text, masked_email text)   -- 026
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; r app.role; v_already boolean;
        v_kind app.contact_kind; v_val text; v_addr text;
begin
  select * into v from app.admin_invite i where i.token_hash = p_token_hash;
  if found then
    select * into r from app.role x where x.key = v.role;
  end if;
  if not found or app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending'
     or r.retired_at is not null then
    return query select 'invalid'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::text, null::boolean, null::text, null::text, null::text, null::text;   -- 026
    return;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::text, null::boolean, null::text, null::text, null::text, null::text;   -- 026
    return;
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.admin_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr <> 'match' then
    return query select v_addr, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::text, null::boolean, null::text, null::text, null::text,   -- 026
                        case when v_addr = 'wrong_address' then app.mask_email(v_val) end;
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
                        null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        r.key, r.label, app.role_is_admin(r.key), null::text, null::text, null::text, null::text;   -- 026
    return;
  end if;
  return query
    select 'valid'::text, v.id, v.inviter_kind,
           (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
           o.name, l.name,
           r.key, r.label, app.role_is_admin(r.key),   -- 026
           (select t.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           (select s.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           app.position_label(v.role, v.position), null::text
      from app.organization o left join app.league l on l.id = o.league_id
     where o.id = v.organization_id;
end $function$;
grant execute on function app.lookup_admin_invite(bytea) to authenticated;

drop function app.lookup_league_invite(bytea);
CREATE OR REPLACE FUNCTION app.lookup_league_invite(p_token_hash bytea)
 RETURNS TABLE(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, league_name text, role_label text, role_description text, masked_email text)   -- 026
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.league_invite%rowtype; r app.role%rowtype;
        v_kind app.contact_kind; v_val text; v_addr text;
begin
  select * into v from app.league_invite i where i.token_hash = p_token_hash;
  if found then
    select * into r from app.role x where x.key = v.role;
  end if;
  if not found or app.invite_effective_status(v.status, v.expires_at, null, now()) <> 'pending' or r.retired_at is not null then
    return query select 'invalid'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::text;   -- 026
    return;
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.league_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr <> 'match' then
    return query select v_addr, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, case when v_addr = 'wrong_address' then app.mask_email(v_val) end;   -- 026
  elsif exists (select 1 from app.league_membership m
                 where m.league_id = v.league_id and m.adult_id = v_actor and m.role = v.role and m.status = 'active') then
    return query select 'already_admin'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, r.label,
                        null::text, null::text;   -- 026
  else
    return query
      select 'valid'::text, v.id, v.inviter_kind,
             (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
             l.name, r.label, r.description, null::text   -- 026
        from app.league l where l.id = v.league_id;
  end if;
end $function$;
grant execute on function app.lookup_league_invite(bytea) to authenticated;

CREATE OR REPLACE FUNCTION app.assert_role_definitions()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1
               from app.role r
               join app.role_permission rp on rp.role_key = r.key
               join app.permission p on p.key = rp.permission_key
              where (r.scope = 'team' and p.area = 'admin')   -- 026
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
  -- and is never own_team_schedules.read (every coach on a team reads its schedule)
  if exists (select 1   -- 011
               from app.role_position_permission pp   -- 011
               join app.role r on r.key = pp.role_key   -- 011
               join app.permission p on p.key = pp.permission_key   -- 011
              where r.scope <> 'team' or r.head_label is null   -- 011
                 or p.area <> 'teams' or pp.permission_key = 'own_teams.read'   -- 011
                 or pp.permission_key = 'own_team_schedules.read') then   -- 011, 026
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
  -- 013: fees.manage needs fees.read; fees.read needs season_setup.read (the fee routes check the season under RLS)
  if exists (select 1   -- 013
               from app.role r   -- 013
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.manage')   -- 013
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.read'))   -- 013
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.read')   -- 013
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))) then   -- 013
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 013
  end if;   -- 013
  -- 013: no position grants a fee permission (role_position_permission already refuses admin-area keys: rule 011-1)
  return null;
end $function$;

drop function ops.define_role(text, text, text, text, boolean, app.role_scope, boolean, text, text, smallint, app.permission_key[]);
CREATE OR REPLACE FUNCTION ops.define_role(p_key text, p_label text, p_plural_label text, p_description text, p_scope app.role_scope, p_invitable boolean, p_head_label text, p_assistant_label text, p_sort_order smallint, p_permissions app.permission_key[])   -- 026
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'scope', p_scope, 'invitable', p_invitable,
      'headLabel', p_head_label, 'assistantLabel', p_assistant_label, 'sortOrder', p_sort_order,
      'retired', v_retired, 'permissions', v_perms)
      || case when v_old ? 'positionPermissions' then jsonb_build_object('positionPermissions', v_old -> 'positionPermissions') else '{}'::jsonb end;   -- 011
    if v_new = v_old then
      return;
    end if;
    update app.role set label = p_label, plural_label = p_plural_label, description = p_description,   -- 026
           scope = p_scope, invitable = p_invitable, head_label = p_head_label, assistant_label = p_assistant_label,
           sort_order = p_sort_order, updated_at = now()
     where key = p_key;
  else
    insert into app.role (key, label, plural_label, description, scope, invitable, head_label, assistant_label, sort_order)   -- 026
    values (p_key, p_label, p_plural_label, p_description, p_scope, p_invitable, p_head_label, p_assistant_label, p_sort_order);   -- 026
  end if;
  delete from app.role_permission rp where rp.role_key = p_key and rp.permission_key <> all (coalesce(p_permissions, '{}'));
  insert into app.role_permission (role_key, permission_key)
  select p_key, d.p from (select distinct p from unnest(p_permissions) p) d
  on conflict do nothing;
  perform app.write_org_audit(case when v_exists then 'role.changed' else 'role.defined' end, 'operator', null, null,
    p_before => v_old, p_after => ops.role_definition_json(p_key));
end $function$;

CREATE OR REPLACE FUNCTION ops.role_definition_json(p_role text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
           'key', r.key, 'label', r.label, 'pluralLabel', r.plural_label, 'description', r.description,
           'scope', r.scope, 'invitable', r.invitable,   -- 026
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
$function$;

drop function ops.org_overview(uuid);
CREATE OR REPLACE FUNCTION ops.org_overview(p_org uuid)
 RETURNS TABLE(kind text, id uuid, name text, status text, since timestamp with time zone)   -- 026
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select 'admin'::text, m.id, app.display_name(m.adult_id), m.status::text, m.started_at   -- 026
      from app.membership m
     where m.organization_id = p_org and m.status = 'active' and app.role_is_admin(m.role)
    union all
    select 'invite'::text, i.id, i.invitee_name,
           app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())::text, i.created_at   -- 026
      from app.admin_invite i
     where i.organization_id = p_org and app.role_is_admin(i.role)
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
           in ('pending', 'awaiting_confirmation')
     order by 1, 5, 2;
end $function$;
grant execute on function ops.org_overview(uuid) to sm_operator;

drop function ops.league_overview(uuid);
CREATE OR REPLACE FUNCTION ops.league_overview(p_league uuid)
 RETURNS TABLE(kind text, id uuid, name text, at timestamp with time zone)   -- 026
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select t.kind, t.id, t.name, t.at   -- 026
      from (
        select 'admin'::text as kind, m.id, app.display_name(m.adult_id) as name, m.started_at as at   -- 026
          from app.league_membership m where m.league_id = p_league and m.status = 'active'
        union all
        select 'invite'::text, i.id, i.invitee_name, i.expires_at   -- 026
          from app.league_invite i
         where i.league_id = p_league and app.invite_effective_status(i.status, i.expires_at, null, now()) = 'pending'
        union all
        select 'member'::text, o.id, o.name, null::timestamptz   -- 026
          from app.organization o where o.league_id = p_league
      ) t
     order by t.kind, t.name, t.id;
end $function$;
grant execute on function ops.league_overview(uuid) to sm_operator;

-- the three tables go first, with their policy, indexes and trigger; then the functions that served them
drop table app.mfa_check;
drop table app.mfa_failure;
drop table app.mfa_factor;

-- drops: the machinery that served the second step
drop function app.end_adult_sessions(uuid);
drop function app.mfa_active_auth_factor(uuid);
drop function app.mfa_after_failure(uuid, bigint);
drop function app.mfa_cleanup();
drop function app.mfa_enrollable_factor(uuid, uuid, app.mfa_kind, boolean);
drop function app.mfa_fresh_for(uuid, uuid);
drop function app.mfa_lock_adult(uuid);
drop function app.mfa_lock_state(uuid);
drop function app.mfa_locked_until(uuid);
drop function app.mfa_record_check(uuid, uuid, uuid);
drop function app.mfa_record_enrollment(uuid, uuid, uuid, app.mfa_kind);
drop function app.mfa_record_failure(uuid, text);
drop function app.mfa_release_attempt(uuid, bigint);
drop function app.mfa_reserve_attempt(uuid, text);
drop function app.mfa_settle_attempt(uuid, bigint);
drop function app.mfa_trusted_auth_factor_ids(uuid);
drop function app.my_mfa_status();
drop function app.notify_subject_orgs_admins(uuid, app.notice_kind, uuid[], bigint, jsonb);
drop function app.reset_admin_mfa(uuid);
drop function app.role_requires_mfa(text);
drop function app.subject_league_ids(uuid);
drop function app.subject_org_ids(uuid);
drop function authz.mfa_fresh();
drop function authz.my_admin_area_league_ids_mfa();
drop function authz.my_admin_area_org_ids_mfa();
drop function authz.my_mfa_managed_adult_ids();
drop function ops.reset_mfa(uuid);

-- the types the tables used
drop type app.mfa_kind;
drop type app.mfa_factor_status;
drop type app.mfa_removal_reason;

-- the permission nobody holds anymore: its rows go (the permission_key enum label stays for old audit rows)
do $do$
declare r record; v_before jsonb;
begin
  -- a role that loses a permission is a role change: one operator audit entry each, as ops.define_role writes (also satisfies
  -- the no-unaudited-change rule on app.role_permission)
  for r in select distinct role_key from app.role_permission where permission_key = 'admin_mfa.manage' loop
    v_before := ops.role_definition_json(r.role_key);
    delete from app.role_permission where role_key = r.role_key and permission_key = 'admin_mfa.manage';
    perform app.write_org_audit('role.changed', 'operator', null, null, p_before => v_before, p_after => ops.role_definition_json(r.role_key));
  end loop;
end $do$;
delete from app.permission where key = 'admin_mfa.manage';
alter table app.permission drop constraint permission_admin_area_needs_mfa;
alter table app.role drop constraint role_mfa_named_pin;
drop trigger permission_assert_definitions on app.permission;   -- 026: it watched needs_mfa too
alter table app.permission drop column needs_mfa;
create constraint trigger permission_assert_definitions after update of area on app.permission   -- 026
  deferrable initially deferred for each row execute function app.assert_role_definitions();
alter table app.role drop column needs_mfa;
