-- 47 (part 1): the two coach reads of migration 45 are STABLE but initialised v_actor from app.require_actor(), which is VOLATILE
-- (plpgsql, no marker), so `supabase db lint --fail-on warning` flags them. Migrations 36-46 are left as they are.
--
-- Choice: keep both functions STABLE and read the actor the way the 002-005 stable helpers do, through the STABLE
-- authz.current_adult_id() (authz.current_auth_user_id() for the refusal), then raise the same errors require_actor
-- raises: SM001 with no live session, SM008 with a session and no profile. Marking them VOLATILE instead would stop the
-- planner treating them as one-evaluation-per-statement reads, which could change how they plan when used from a policy
-- or a join, so that was not chosen. Results and refusals are unchanged. Signatures and grants are unchanged (create or
-- replace keeps the grants).

create or replace function app.my_coached_teams()
returns table (organization_id uuid, org_name text, league_name text, season_id uuid, season_name text, season_start date,
               season_end date, season_age_as_of date, division_id uuid, division_name text, division_basis app.division_basis,
               division_range_from int, division_range_to int, division_weight_limit_lb int, team_id uuid, team_name text,
               assignment_id uuid, assignment_version int, role_key text, "position" app.team_position)
language plpgsql stable security definer set search_path = '' as $$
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
      join app.league l on l.id = o.league_id
    union all
    select o.id, o.name, l.name, null::uuid, null::text, null::date, null::date, null::date,
           null::uuid, null::text, null::app.division_basis, null::int, null::int, null::int,
           null::uuid, null::text, null::uuid, null::int, null::text, null::app.team_position
      from app.organization o join app.league l on l.id = o.league_id
     where exists (select 1 from app.membership m join app.role r on r.key = m.role
                    where m.organization_id = o.id and m.adult_id = v_actor and m.status = 'active'
                      and r.scope = 'team' and app.role_holds_permission(m.role, 'own_teams.read'))
       and not exists (select 1 from app.team_assignment a
                        where a.organization_id = o.id and a.adult_id = v_actor and a.status = 'active')
  )
  select * from rows_ x order by x.org_name, x.season_start, x.team_name, x.team_id;
end $$;

-- The people on a team I coach: staff names and roles, and the org's admins by name only. No ids of other adults, no contact,
-- no second-step state (FR-009).
create or replace function app.my_team_people(p_team uuid)
returns table (kind text, first_name text, last_name text, role_key text, "position" app.team_position, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := authz.current_adult_id(); v_org uuid;
begin
  if v_actor is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  if p_team is null or p_team not in (select authz.my_team_ids_with('own_teams.read')) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select t.organization_id into v_org from app.team t where t.id = p_team;
  return query
    select x.kind, x.first_name, x.last_name, x.role_key, x.position, x.is_me
      from (
        select 'staff'::text as kind, ad.first_name, ad.last_name, a.role_key, a.position, a.adult_id = v_actor as is_me,
               0 as grp, r.sort_order::int as sort_order, case a.position when 'head' then 0 else 1 end as pos_order
          from app.team_assignment a
          join app.adult ad on ad.id = a.adult_id
          join app.role r on r.key = a.role_key
         where a.team_id = p_team and a.status = 'active'
        union all
        select 'admin'::text, ad.first_name, ad.last_name, null::text, null::app.team_position, m.adult_id = v_actor,
               1, 0, 0
          from app.membership m join app.adult ad on ad.id = m.adult_id
         where m.organization_id = v_org and m.status = 'active' and app.role_is_admin(m.role)
      ) x
     order by x.grp, x.sort_order, x.pos_order, x.first_name, x.last_name;
end $$;


-- 47 (part 2): notice params carry what the app used to read from label text (FR-003: no role or position decision from a label).
-- Everywhere a notice's params carry roleLabel or positionLabel they now also carry `position` ('head' | 'assistant' | null,
-- from the invite or assignment) and `isAdminRole` (true when the role holds staff.manage: research R4's test for "admin").
-- Bodies below are pg_get_functiondef of migrations 44/45 with only those lines changed (R3 discipline): notify_admin's key and
-- type check, invite_notice_params, reject_admin_acceptance, team_notice_params, remove_staff.

CREATE OR REPLACE FUNCTION app.notify_admin(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_org uuid, p_admin_invite uuid, p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_params jsonb := p_params;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind',
                         'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole']))
     or (p_params ? 'method' and (p_params ->> 'method') <> all (array['passkey', 'totp', 'co_admin', 'operator']))
     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator']))
     or exists (select 1 from jsonb_each(p_params) e
                 where e.key in ('roleLabel', 'teamName', 'seasonName', 'positionLabel') and jsonb_typeof(e.value) <> 'string')
     or (p_params ? 'position' and jsonb_typeof(p_params -> 'position') not in ('string', 'null'))
     or (p_params ? 'position' and (p_params ->> 'position') <> all (array['head', 'assistant']))
     or (p_params ? 'isAdminRole' and jsonb_typeof(p_params -> 'isAdminRole') <> 'boolean') then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_org is not null and not (v_params ? 'orgName') then
    v_params := v_params || jsonb_build_object('orgName', (select o.name from app.organization o where o.id = p_org));
  end if;
  -- clock_timestamp(): several notices of one transaction keep their order in the list
  insert into app.notice (recipient_adult_id, kind, audience, organization_id, admin_invite_id, audit_entry_id, params, created_at)
  values (p_recipient, p_kind, p_audience, p_org, p_admin_invite, p_audit_entry, v_params, clock_timestamp())
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION app.invite_notice_params(p_invite app.admin_invite)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select jsonb_strip_nulls(jsonb_build_object(
             'roleLabel', r.label, 'teamName', t.name, 'seasonName', s.name,
             'positionLabel', case p_invite.position when 'head' then r.head_label when 'assistant' then r.assistant_label end))
             || jsonb_build_object('position', p_invite.position::text,
                                   'isAdminRole', app.role_holds_permission(p_invite.role, 'staff.manage'))
      from app.role r
      left join app.team t on t.id = p_invite.team_id
      left join app.season s on s.id = t.season_id
     where r.key = p_invite.role and r.scope = 'team'), '{}'::jsonb)
$function$
;

CREATE OR REPLACE FUNCTION app.reject_admin_acceptance(p_invite uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; v_audit bigint; v_params jsonb;
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(v.organization_id, 'staff.manage');
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.admin_invite set status = 'rejected', decided_by_adult_id = v_actor where id = v.id;
  v_audit := app.write_org_audit('admin_invite.rejected', 'adult', v_actor, array[v.organization_id],
    p_subject => v.accepted_by_adult_id, p_invite => v.id,
    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected') || app.invite_snapshot(v));
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name) || app.invite_notice_params(v);
  if exists (select 1 from app.role r where r.key = v.role and r.scope = 'team') then
    perform app.notify_staff(v.accepted_by_adult_id, 'staff_invite_rejected', v.organization_id, null, v_audit,
      jsonb_build_object('orgName', (select o.name from app.organization o where o.id = v.organization_id),
                         'roleLabel', (select r.label from app.role r where r.key = v.role),
                         'position', v.position::text,
                         'isAdminRole', app.role_holds_permission(v.role, 'staff.manage')));
  else
    perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', v.organization_id, v.id, v_audit, v_params);
  end if;
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_rejected', 'admin',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
end $function$
;

CREATE OR REPLACE FUNCTION app.team_notice_params(p_role text, p_team uuid, p_position app.team_position, p_with_position boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_strip_nulls(jsonb_build_object(
           'roleLabel', (select r.label from app.role r where r.key = p_role),
           'teamName', t.name,
           'seasonName', s.name,
           'positionLabel', case when p_with_position then app.position_label(p_role, p_position) end))
           || jsonb_build_object('position', case when p_with_position then p_position::text end,
                                 'isAdminRole', app.role_holds_permission(p_role, 'staff.manage'))
    from (select 1) one
    left join app.team t on t.id = p_team
    left join app.season s on s.id = t.season_id
$function$
;

CREATE OR REPLACE FUNCTION app.remove_staff(p_org uuid, p_membership uuid, p_expected_assignment_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := app.require_actor(); m app.membership%rowtype; v_ids uuid[]; v_teams jsonb; v_audit bigint;
begin
  perform app.require_permission(p_org, 'staff.manage');
  select * into m from app.membership x where x.id = p_membership and x.organization_id = p_org and x.status = 'active' for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if app.role_is_admin(m.role) then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  if p_expected_assignment_ids is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select coalesce(array_agg(a.id order by a.id), '{}'::uuid[]) into v_ids
    from (select x.id from app.team_assignment x where x.membership_id = m.id and x.status = 'active' for update) a;
  if v_ids is distinct from coalesce((select array_agg(distinct e order by e) from unnest(p_expected_assignment_ids) e), '{}'::uuid[]) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'seasonName', s.name,
                                               'position', app.position_snapshot(a.role_key, a.position))
                            order by s.start_date, t.name, t.id), '[]'::jsonb)
    into v_teams
    from app.team_assignment a join app.team t on t.id = a.team_id join app.season s on s.id = t.season_id
   where a.membership_id = m.id and a.status = 'active';
  update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = v_actor, ended_reason = 'left_staff',
         updated_by_adult_id = v_actor
   where membership_id = m.id and status = 'active';
  update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = v_actor
   where id = m.id;
  v_audit := app.write_staff_audit('staff.removed', v_actor, p_org, m.adult_id, m.id, null,
    jsonb_build_object('status', 'active', 'role', app.role_snapshot(m.role)),
    jsonb_build_object('status', 'removed', 'role', app.role_snapshot(m.role), 'teams', v_teams));
  perform app.notify_staff(m.adult_id, 'staff_removed', p_org, null, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor),
                       'orgName', (select o.name from app.organization o where o.id = p_org),
                       'roleLabel', (select r.label from app.role r where r.key = m.role),
                       'position', null,
                       'isAdminRole', app.role_holds_permission(m.role, 'staff.manage')));
end $function$;
