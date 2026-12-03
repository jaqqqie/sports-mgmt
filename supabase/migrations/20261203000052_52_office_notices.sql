-- 52 office notices for feature 007 (data-model 007 3.3, tasks T014). Four functions re-created from their live bodies; only the marked lines change.
-- create or replace keeps owner and grants. Subject notices now follow app.role_is_admin(role), not the role's scope:
--   confirm_admin_acceptance: an org-wide non-admin role gets staff_confirmed (params with needsMfa and scope 'org', no team) instead of admin_acceptance_confirmed;
--   reject_admin_acceptance:  a non-admin role gets staff_invite_rejected;
--   accept_admin_invite:      only an admin role gets the subject's admin_acceptance_awaiting_confirmation;
--   notify_admin (all notice params go through it): accepts the key needsMfa (boolean), and roleLabel may be JSON null (staff_removed after Remove from staff);
--   lookup_admin_invite:      the already_admin / already_on_team states also return role_key, role_label, role_needs_mfa and the new role_is_admin
--                             (the app words "You're already a registrar"); the column is new, so the function is dropped and re-created and its grant repeated.
--   invite_notice_params:     roleLabel and isAdminRole for every non-admin role, org-wide included (the other admins read "the registrar invite"); team fields stay team-only;
--   record_consent_for:       staff_notices also accepts the wording version push.staff_notices.invite_org.v1.

CREATE OR REPLACE FUNCTION app.confirm_admin_acceptance(p_invite uuid, p_position app.team_position DEFAULT NULL::app.team_position)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; r app.role; t app.team; s app.season;
  v_mship uuid; v_audit bigint; v_params jsonb; v_usable boolean := false; v_reused boolean := false; v_assign uuid;
  v_position app.team_position; v_after jsonb; v_taken boolean;
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(v.organization_id, 'staff.manage');
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if v.accepted_by_adult_id = v_actor then
    raise exception 'not_found' using errcode = 'SM001';   -- nobody confirms their own acceptance (002 FR-016)
  end if;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  select * into r from app.role x where x.key = v.role;
  if r.retired_at is not null then
    raise exception 'role_retired' using errcode = 'SM036';
  end if;
  v_params := jsonb_build_object('actorName', app.display_name(v_actor),
                                 'subjectName', app.display_name(v.accepted_by_adult_id)) || app.invite_notice_params(v);

  if r.scope <> 'team' then
    if exists (select 1 from app.membership m
                where m.organization_id = v.organization_id and m.adult_id = v.accepted_by_adult_id
                  and m.role = v.role and m.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    update app.admin_invite set status = 'confirmed', decided_by_adult_id = v_actor where id = v.id;
    insert into app.membership (organization_id, adult_id, role, source_invite_id, started_at)
    values (v.organization_id, v.accepted_by_adult_id, v.role, v.id, clock_timestamp())
    returning id into v_mship;
    v_audit := app.write_org_audit('admin_invite.confirmed', 'adult', v_actor, array[v.organization_id],
      p_subject => v.accepted_by_adult_id, p_membership => v_mship, p_invite => v.id,
      p_before => jsonb_build_object('status', 'awaiting_confirmation'),
      p_after => jsonb_build_object('status', 'confirmed') || app.invite_snapshot(v)
                 || jsonb_build_object('teamArchived', false, 'membershipReused', false, 'assignmentId', null));
    if app.role_is_admin(v.role) then
      perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_confirmed', 'subject', v.organization_id, v.id, v_audit, v_params);
    else
      -- an org-wide non-admin role (registrar, treasurer): the same staff notice a coach gets, with no team (007 data-model 3.3)
      perform app.notify_staff(v.accepted_by_adult_id, 'staff_confirmed', v.organization_id, null, v_audit,
        jsonb_build_object('actorName', app.display_name(v_actor),
                           'orgName', (select o.name from app.organization o where o.id = v.organization_id),
                           'roleLabel', r.label, 'needsMfa', r.needs_mfa, 'scope', 'org', 'position', null, 'isAdminRole', false));
    end if;
    perform app.notify_org_admins(v.organization_id, 'admin_acceptance_confirmed', 'admin',
      array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
    return v_mship;
  end if;

  -- team role
  if p_position is not null and (r.head_label is null) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into t from app.team x where x.id = v.team_id for update;
  if found then
    select * into s from app.season x where x.id = t.season_id;
    v_usable := t.archived_at is null and s.archived_at is null;
  end if;
  update app.admin_invite set status = 'confirmed', decided_by_adult_id = v_actor where id = v.id;
  select m.id into v_mship from app.membership m
   where m.organization_id = v.organization_id and m.adult_id = v.accepted_by_adult_id and m.role = v.role and m.status = 'active';
  if found then
    v_reused := true;
  else
    insert into app.membership (organization_id, adult_id, role, source_invite_id, started_at)
    values (v.organization_id, v.accepted_by_adult_id, v.role, v.id, clock_timestamp())
    returning id into v_mship;
  end if;
  if v_usable then
    if exists (select 1 from app.team_assignment a
                where a.team_id = t.id and a.adult_id = v.accepted_by_adult_id and a.role_key = v.role and a.status = 'active') then
      raise exception 'already_on_team' using errcode = 'SM037';
    end if;
    v_position := v.position;
    if p_position is not null and p_position is distinct from v.position
       and not (v.position = 'head' and p_position = 'assistant') then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    if v.position = 'head' then
      v_taken := app.head_slot_taken(t.id, v.role);
      if v_taken then
        if p_position = 'assistant' then
          v_position := 'assistant';
        else
          raise exception 'position_taken' using errcode = 'SM035';
        end if;
      end if;
    end if;
    insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, source_invite_id,
                                     created_by_adult_id, updated_by_adult_id)
    values (v.organization_id, t.id, v_mship, v.accepted_by_adult_id, v.role, v_position, v.id, v_actor, v_actor)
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
    p_subject => v.accepted_by_adult_id, p_membership => v_mship, p_invite => v.id,
    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => v_after);
  perform app.notify_staff(v.accepted_by_adult_id, 'staff_confirmed', v.organization_id, case when v_usable then t.id end, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor),
                       'orgName', (select o.name from app.organization o where o.id = v.organization_id))
    || case when v_usable then app.team_notice_params(v.role, t.id, v_position, true)
            else app.team_notice_params(v.role, null, null, false) end);
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_confirmed', 'admin',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
  return v_mship;
end $function$;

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
  if not app.role_is_admin(v.role) then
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
end $function$;

CREATE OR REPLACE FUNCTION app.accept_admin_invite(p_token_hash bytea)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; r app.role;
  v_audit bigint; v_mship uuid; v_name text := app.display_name(app.require_actor()); v_already boolean; v_params jsonb;
begin
  select * into v from app.admin_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.organization o where o.id = v.organization_id for update;
  select * into v from app.admin_invite i where i.id = v.id for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if v.invited_by_adult_id = v_actor then
    raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
  end if;
  select * into r from app.role x where x.key = v.role;
  if r.retired_at is not null then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  v_params := jsonb_build_object('actorName', v_name, 'subjectName', v.invitee_name) || app.invite_notice_params(v);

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
    return 'already_on_team';
  elsif v_already then
    update app.admin_invite set status = 'revoked', close_reason = 'already_admin',
           closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
    perform app.write_org_audit('admin_invite.closed_already_admin', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_admin'));
    return 'already_admin';
  end if;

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
    return 'admin';
  end if;

  update app.admin_invite set status = 'awaiting_confirmation', accepted_by_adult_id = v_actor where id = v.id;
  v_audit := app.write_org_audit('admin_invite.accepted', 'adult', v_actor, array[v.organization_id],
    p_subject => v_actor, p_invite => v.id,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'awaiting_confirmation') || app.invite_snapshot(v));
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_awaiting_confirmation', 'admin', null, v.id, v_audit, v_params);
  if app.role_is_admin(v.role) then
    perform app.notify_admin(v_actor, 'admin_acceptance_awaiting_confirmation', 'subject', v.organization_id, v.id, v_audit, v_params);
  end if;
  return 'awaiting_confirmation';
end $function$;

CREATE OR REPLACE FUNCTION app.record_consent_for(p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_purpose is null or p_granted is null
     or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'admin_notices' and btrim(p_wording) <> 'push.admin_notices.v1' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'staff_notices'
     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1', 'push.staff_notices.invite_org.v1']) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $function$;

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
                         'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole', 'needsMfa', 'scope', 'actorElsewhere']))
     or (p_params ? 'method' and (p_params ->> 'method') <> all (array['passkey', 'totp', 'co_admin', 'operator']))
     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator']))
     or exists (select 1 from jsonb_each(p_params) e
                 where (e.key in ('teamName', 'seasonName', 'positionLabel') and jsonb_typeof(e.value) <> 'string')
                    or (e.key = 'roleLabel' and jsonb_typeof(e.value) not in ('string', 'null')))
     or (p_params ? 'position' and jsonb_typeof(p_params -> 'position') not in ('string', 'null'))
     or (p_params ? 'position' and (p_params ->> 'position') <> all (array['head', 'assistant']))
     or (p_params ? 'isAdminRole' and jsonb_typeof(p_params -> 'isAdminRole') <> 'boolean')
     or (p_params ? 'needsMfa' and jsonb_typeof(p_params -> 'needsMfa') <> 'boolean')
     or (p_params ? 'actorElsewhere' and jsonb_typeof(p_params -> 'actorElsewhere') <> 'boolean')
     or (p_params ? 'scope' and (jsonb_typeof(p_params -> 'scope') <> 'string' or (p_params ->> 'scope') <> all (array['org', 'team']))) then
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
end $function$;

drop function app.lookup_admin_invite(bytea);
CREATE FUNCTION app.lookup_admin_invite(p_token_hash bytea)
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
      from app.organization o join app.league l on l.id = o.league_id
     where o.id = v.organization_id;
end $function$;
revoke all on function app.lookup_admin_invite(bytea) from public, anon, service_role, api_service, sm_operator;
grant execute on function app.lookup_admin_invite(bytea) to authenticated;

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
     where r.key = p_invite.role and not app.role_holds_permission(r.key, 'staff.manage')), '{}'::jsonb)
$function$;
