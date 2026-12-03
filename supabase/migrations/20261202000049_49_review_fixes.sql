-- 49 review fixes (006 review round).
-- S1  a coach reads only their own active assignment row of a team they coach; the team's other rows (other adults, ended rows,
--     ended_reason) come through app.my_team_people (FR-009). Staff managers keep staff.read.
-- S2  nobody confirms or rejects their own acceptance (002 FR-016), also when they hold staff.manage: SM001, the code 002 gives it.
-- P5d the implicit invite role is no longer a literal: app.default_invite_role() is the invitable, live, org-scoped role holding
--     staff.manage (lowest sort order, then key). The column defaults and the function default no longer name a role (the column default calls the function: older tests and
--     direct inserts still get "the admin role"); ops.create_admin_invite and
--     app.create_admin_invite (no role sent) resolve it. 

drop policy team_assignment_select on app.team_assignment;
create policy team_assignment_select on app.team_assignment for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('staff.read'))
         or (adult_id = (select authz.current_adult_id())
             and team_id in (select authz.my_team_ids_with('own_teams.read'))));

create function app.default_invite_role() returns text
language sql stable security definer set search_path = '' as $$
  select r.key
    from app.role r
   where r.invitable and r.retired_at is null and r.scope = 'org'
     and exists (select 1 from app.role_permission rp where rp.role_key = r.key and rp.permission_key = 'staff.manage')
   order by r.sort_order, r.key
   limit 1
$$;
revoke all on function app.default_invite_role() from public;

alter table app.membership alter column role set default app.default_invite_role();
alter table app.admin_invite alter column role set default app.default_invite_role();

CREATE OR REPLACE FUNCTION app.enforce_admin_invite_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_eff app.invite_status; v_scope app.role_scope; v_retired boolean; v_holds boolean; v_already boolean;
begin
  if new.status = old.status then
    return new;
  end if;
  v_eff := app.invite_effective_status(old.status, old.expires_at, old.acceptance_expires_at, now());
  select r.scope, r.retired_at is not null into v_scope, v_retired from app.role r where r.key = old.role;
  -- the accepter already holds what the invite grants (a plpgsql IF cannot hold a CASE with its own THENs)
  if new.accepted_by_adult_id is not null and old.status = 'pending' then
    if v_scope = 'team' then
      select exists (select 1 from app.team_assignment a
                      where a.team_id = old.team_id and a.adult_id = new.accepted_by_adult_id
                        and a.role_key = old.role and a.status = 'active') into v_already;
    else
      select exists (select 1 from app.membership m
                      where m.organization_id = old.organization_id and m.adult_id = new.accepted_by_adult_id
                        and m.role = old.role and m.status = 'active') into v_already;
    end if;
  end if;

  if old.status = 'pending' and new.status = 'awaiting_confirmation' then
    if v_eff <> 'pending' or old.inviter_kind <> 'adult' or new.accepted_by_adult_id is null or v_retired then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.accepted_by_adult_id = old.invited_by_adult_id then
      raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
    end if;
    if v_already then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := now();
    new.acceptance_expires_at := new.accepted_at + interval '7 days';

  elsif old.status = 'pending' and new.status = 'confirmed' then
    -- an operator's first-admin invite: no in-app confirmation step (US1-2)
    if v_eff <> 'pending' or old.inviter_kind <> 'operator' or new.accepted_by_adult_id is null or v_retired
       or v_already then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := coalesce(new.accepted_at, now());
    new.decided_at := coalesce(new.decided_at, now());
    new.decided_by_adult_id := null;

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
         select 1 from app.membership m
          where m.organization_id = old.organization_id and m.adult_id = new.closed_by_adult_id
            and m.role = old.role and m.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.close_reason = 'already_on_team' and not exists (
         select 1 from app.team_assignment a
          where a.team_id = old.team_id and a.adult_id = new.closed_by_adult_id
            and a.role_key = old.role and a.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'awaiting_confirmation' and new.status in ('confirmed', 'rejected') then
    select exists (select 1 from app.membership m
                    where m.organization_id = old.organization_id and m.adult_id = new.decided_by_adult_id
                      and m.status = 'active' and app.role_is_admin(m.role))
      into v_holds;
    if v_eff <> 'awaiting_confirmation' or not v_holds then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.decided_by_adult_id is not distinct from old.accepted_by_adult_id then
      raise exception 'not_found' using errcode = 'SM001';   -- nobody confirms or rejects their own acceptance (002 FR-016)
    end if;
    if new.status = 'confirmed' and v_retired then
      raise exception 'role_retired' using errcode = 'SM036';
    end if;
    new.decided_at := coalesce(new.decided_at, now());

  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $function$;

CREATE OR REPLACE FUNCTION app.create_admin_invite(p_org uuid, p_id uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea, p_role text DEFAULT NULL::text, p_team uuid DEFAULT NULL::uuid, p_position app.team_position DEFAULT NULL::app.team_position)
 RETURNS TABLE(invite_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor();
  r app.role; t app.team; v app.admin_invite; v_org uuid; v_name text; v_contact text; v_audit bigint;
begin
  perform app.require_permission(p_org, 'staff.manage');
  if p_id is not null then
    select i.organization_id into v_org from app.admin_invite i where i.id = p_id;
    if found then
      if v_org <> p_org then
        raise exception 'validation_failed' using errcode = 'SM009';
      end if;
      return query select p_id, true;
      return;
    end if;
  end if;

  if p_team is not null then
    select * into t from app.team x where x.id = p_team and x.organization_id = p_org for update;
    if not found then
      raise exception 'gone' using errcode = 'SM023', detail = 'teamId';
    end if;
    if exists (select 1 from app.season s where s.id = t.season_id and s.archived_at is not null) then
      raise exception 'season_archived' using errcode = 'SM026';
    end if;
    if t.archived_at is not null then
      raise exception 'team_archived' using errcode = 'SM030';
    end if;
  end if;

  if p_role is null then
    p_role := app.default_invite_role();   -- no key sent: the org-scoped role that manages staff, from role data
    if p_role is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
    end if;
  end if;
  select * into r from app.role x where x.key = p_role;
  if r.key is null or not r.invitable then
    raise exception 'validation_failed' using errcode = 'SM009';   -- unknown, or not offered from the phone
  end if;
  if r.retired_at is not null then
    raise exception 'role_retired' using errcode = 'SM036';
  end if;
  if (r.scope = 'team') <> (p_team is not null) then
    raise exception 'validation_failed' using errcode = 'SM009';   -- a team for an org role, or none for a team role
  end if;

  v_name := app.valid_name(p_name);
  v_contact := app.valid_contact(p_contact_kind, p_contact_value);
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if (p_position is not null) is distinct from (r.head_label is not null) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  if p_position = 'head' and app.head_slot_taken(p_team, p_role) then
    raise exception 'position_taken' using errcode = 'SM035';
  end if;

  insert into app.admin_invite (id, organization_id, role, team_id, position, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
  values (coalesce(p_id, gen_random_uuid()), p_org, p_role, p_team, p_position, 'adult', v_actor, v_name, p_token_hash)
  returning * into v;
  insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
  values (v.id, p_org, p_contact_kind, v_contact);
  v_audit := app.write_org_audit('admin_invite.created', 'adult', v_actor, array[p_org], p_invite => v.id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'adult') || app.invite_snapshot(v),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact));
  perform app.notify_org_admins(p_org, 'admin_invite_sent', 'admin', array[v_actor], v.id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v_name) || app.invite_notice_params(v));
  return query select v.id, false;
end $function$;

CREATE OR REPLACE FUNCTION ops.create_admin_invite(p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text; v_contact text; v_id uuid; v_role text;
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
              where m.organization_id = p_org and app.role_is_admin(m.role) and m.status = 'active') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'org_has_admins';
  end if;
  v_role := app.default_invite_role();
  if v_role is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
  end if;
  insert into app.admin_invite (organization_id, role, inviter_kind, invitee_name, token_hash)
  values (p_org, v_role, 'operator', v_name, p_token_hash)
  returning id into v_id;
  insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
  values (v_id, p_org, p_contact_kind, v_contact);
  perform app.write_org_audit('admin_invite.created', 'operator', null, array[p_org], p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'operator'),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact));
  return v_id;
end $function$;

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
    perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_confirmed', 'subject', v.organization_id, v.id, v_audit, v_params);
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
end $function$
;

-- P6: the role part of every staff and invite audit snapshot also carries what the activity sentence needs (scope, isAdmin,
-- hasPositions), so an old line keeps its wording when the role is edited later (FR-006). Older entries fall back to the role's
-- current definition. Every writer goes through this one function.
create or replace function app.role_snapshot(p_role text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('key', r.key, 'label', r.label, 'scope', r.scope, 'isAdmin', app.role_is_admin(r.key),
                            'hasPositions', r.head_label is not null)
    from app.role r where r.key = p_role
$$;

create or replace function app.invite_snapshot(p_invite app.admin_invite) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'role', app.role_snapshot(r.key),
           'team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.name) end,
           'seasonName', s.name,
           'position', case when p_invite.position is null then null
                            else jsonb_build_object('key', p_invite.position,
                                   'label', case p_invite.position when 'head' then r.head_label else r.assistant_label end) end)
    from app.role r
    left join app.team t on t.id = p_invite.team_id
    left join app.season s on s.id = t.season_id
   where r.key = p_invite.role
$$;
