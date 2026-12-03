-- 45 the new and re-signed commands and reads for staff (data-model 006 section 7.3, 7.5). Every org command runs in this
-- order: permission (SM001 / SM016) -> replay -> locate the targets in p_org (SM023) -> null or stale version (SM009 / SM022) ->
-- season or team archived (SM026 / SM030) -> role checks (SM009, SM036) -> field validation (SM009) -> SM037 / SM035 / SM034 /
-- SM033 / SM017 -> write, one audit entry, notices where section 8 says so. Helpers are granted to no role.

------------------------------------------------------------------------------------------------------------
-- Helpers
------------------------------------------------------------------------------------------------------------

-- Label of a position for a role (head_label or assistant_label), null when the role has no positions.
create function app.position_label(p_role text, p_position app.team_position) returns text
language sql stable security definer set search_path = '' as $$
  select case p_position when 'head' then r.head_label when 'assistant' then r.assistant_label end
    from app.role r where r.key = p_role
$$;

-- Audit snapshot {key, label} of a position, null when there is none.
create function app.position_snapshot(p_role text, p_position app.team_position) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_position is null then null
              else jsonb_build_object('key', p_position, 'label', app.position_label(p_role, p_position)) end
$$;

create function app.role_snapshot(p_role text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('key', r.key, 'label', r.label) from app.role r where r.key = p_role
$$;

-- The audit snapshot of an assignment (section 8): role, team {id, name}, seasonName, position.
create function app.assignment_snapshot(a app.team_assignment) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role', app.role_snapshot(a.role_key),
                            'team', jsonb_build_object('id', t.id, 'name', t.name),
                            'seasonName', s.name,
                            'position', app.position_snapshot(a.role_key, a.position))
    from app.team t join app.season s on s.id = t.season_id where t.id = a.team_id
$$;

-- Notice params of a staff event (section 3.8), strings only, null members left out.
create function app.team_notice_params(p_role text, p_team uuid, p_position app.team_position, p_with_position boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'roleLabel', (select r.label from app.role r where r.key = p_role),
           'teamName', t.name,
           'seasonName', s.name,
           'positionLabel', case when p_with_position then app.position_label(p_role, p_position) end))
    from (select 1) one
    left join app.team t on t.id = p_team
    left join app.season s on s.id = t.season_id
$$;

-- Exactly one audit.entry for a staff event, with the subject, membership, team, season and division on it (section 8).
create function app.write_staff_audit(
  p_action text, p_actor uuid, p_org uuid, p_subject uuid, p_membership uuid, p_team uuid, p_before jsonb, p_after jsonb)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_id bigint; v_season uuid; v_division uuid;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  if p_team is not null then
    select t.season_id, t.division_id into v_season, v_division from app.team t where t.id = p_team;
  end if;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action, subject_adult_id, membership_id,
                           organization_ids, season_id, division_id, team_id, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action, p_subject, p_membership,
          array[p_org], v_season, v_division, p_team, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

-- A head holds the slot of (team, role) while an active assignment or an open invite has it.
create function app.head_slot_taken(p_team uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.team_assignment a
                  where a.team_id = p_team and a.role_key = p_role and a.status = 'active' and a.position = 'head')
      or exists (select 1 from app.admin_invite i
                  where i.team_id = p_team and i.role = p_role and i.position = 'head'
                    and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                        in ('pending', 'awaiting_confirmation'))
$$;

revoke all on function app.position_label(text, app.team_position), app.position_snapshot(text, app.team_position),
  app.role_snapshot(text), app.assignment_snapshot(app.team_assignment),
  app.team_notice_params(text, uuid, app.team_position, boolean),
  app.write_staff_audit(text, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb), app.head_slot_taken(uuid, text)
  from public;

------------------------------------------------------------------------------------------------------------
-- Admin invites, re-signed (section 7.3). The old signatures are dropped; the invitee-side functions keep theirs.
------------------------------------------------------------------------------------------------------------

drop function app.create_admin_invite(uuid, text, app.contact_kind, text, bytea);
drop function app.lookup_admin_invite(bytea);
drop function app.get_admin_acceptance(uuid);
drop function app.confirm_admin_acceptance(uuid);

create function app.create_admin_invite(
  p_org uuid, p_id uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea,
  p_role text default 'org_admin', p_team uuid default null, p_position app.team_position default null)
returns table (invite_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- Any adult with a profile. Anything but 'valid' reveals nothing else (FR-014). A retired role looks up as invalid. The team
-- columns are null for org roles, and when the team (or its season) is archived: the acceptance screen then omits the team line.
create function app.lookup_admin_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text,
               org_name text, league_name text, needs_confirmation boolean,
               role_key text, role_label text, role_needs_mfa boolean, team_name text, season_name text, position_label text)
language plpgsql security definer set search_path = '' as $$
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
                        null::text, null::text, null::boolean, null::text, null::text, null::text;
    return;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
                        null::text, null::text, null::boolean, null::text, null::text, null::text;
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
                        null::text, null::text, null::boolean, null::text, null::text, null::text;
    return;
  end if;
  return query
    select 'valid'::text, v.id, v.inviter_kind,
           (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
           o.name, l.name, v.inviter_kind = 'adult',
           r.key, r.label, r.needs_mfa,
           (select t.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           (select s.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           app.position_label(v.role, v.position)
      from app.organization o join app.league l on l.id = o.league_id
     where o.id = v.organization_id;
end $$;

-- 'admin' (an operator's invite: admin at once), 'awaiting_confirmation' (an admin's invite), or 'already_admin' /
-- 'already_on_team' (the invite closes). SM007 unknown, used, expired or a retired role, SM010 own invite.
create or replace function app.accept_admin_invite(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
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
  if r.scope <> 'team' then
    perform app.notify_admin(v_actor, 'admin_acceptance_awaiting_confirmation', 'subject', v.organization_id, v.id, v_audit, v_params);
  end if;
  return 'awaiting_confirmation';
end $$;

-- The invitee declines: every admin is told.
create or replace function app.decline_admin_invite(p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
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
  update app.admin_invite set status = 'declined', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_org_admins(v.organization_id, 'admin_invite_declined', 'admin', array[v_actor], v.id,
    app.write_org_audit('admin_invite.declined', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'declined') || app.invite_snapshot(v)),
    jsonb_build_object('subjectName', v.invitee_name) || app.invite_notice_params(v));
end $$;

-- Staff managers, with a fresh check, invite effectively awaiting confirmation. The one place an adult's sign-in email is
-- shown to someone else (FR-016, FR-024). The new columns tell the screen what confirming would do.
create function app.get_admin_acceptance(p_invite uuid)
returns table (invite_id uuid, organization_id uuid, org_name text, invitee_name text, contact_kind app.contact_kind,
               contact_value text, accepter_first_name text, accepter_last_name text, accepter_email text,
               accepted_at timestamptz, acceptance_expires_at timestamptz,
               role_key text, role_label text, role_needs_mfa boolean, team_id uuid, team_name text, season_name text,
               team_usable boolean, "position" app.team_position, position_label text, position_available boolean,
               current_head_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v app.admin_invite%rowtype; r app.role; v_head uuid;
begin
  perform app.require_actor();
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(v.organization_id, 'staff.manage');
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  select * into r from app.role x where x.key = v.role;
  select a.adult_id into v_head from app.team_assignment a
   where a.team_id = v.team_id and a.role_key = v.role and a.status = 'active' and a.position = 'head';
  return query
    select v.id, v.organization_id, o.name, v.invitee_name, k.contact_kind, k.contact_value,
           a.first_name, a.last_name, u.email::text, v.accepted_at, v.acceptance_expires_at,
           r.key, r.label, r.needs_mfa, v.team_id, t.name, s.name,
           coalesce(t.id is not null and t.archived_at is null and s.archived_at is null, false),
           v.position, app.position_label(v.role, v.position),
           not (v.position = 'head' and v_head is not null),
           case when v.position = 'head' and v_head is not null then app.display_name(v_head) end
      from app.admin_invite_contact k
      join app.organization o on o.id = v.organization_id
      join app.adult a on a.id = v.accepted_by_adult_id
      join auth.users u on u.id = v.accepted_by_adult_id
      left join app.team t on t.id = v.team_id
      left join app.season s on s.id = t.season_id
     where k.invite_id = v.id;
end $$;

-- Staff managers, with a fresh check. Moves one unit from invite to membership (net zero for the limits): the invite is updated
-- first. Org role: 002's insert. Team role: the accepter's coach membership is reused or created, and when the team is still
-- usable an assignment is written (the invited position, or assistant when head was taken and p_position says so).
create function app.confirm_admin_acceptance(p_invite uuid, p_position app.team_position default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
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
end $$;

------------------------------------------------------------------------------------------------------------
-- Assignments
------------------------------------------------------------------------------------------------------------

create function app.assign_staff(p_org uuid, p_id uuid, p_team uuid, p_adult uuid, p_role text, p_position app.team_position)
returns table (assignment_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor(); t app.team; r app.role; a app.team_assignment; v_org uuid; v_mship uuid;
  v_created boolean := false; v_audit bigint;
begin
  perform app.require_permission(p_org, 'staff.manage');
  if p_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select x.organization_id into v_org from app.team_assignment x where x.id = p_id;
  if found then
    if v_org <> p_org then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    return query select p_id, true;
    return;
  end if;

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

  select * into r from app.role x where x.key = p_role;
  if r.key is null or r.scope <> 'team' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if r.retired_at is not null then
    raise exception 'role_retired' using errcode = 'SM036';
  end if;
  if (p_position is not null) is distinct from (r.head_label is not null) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  if p_adult is null or not exists (select 1 from app.membership m
                                     where m.organization_id = p_org and m.adult_id = p_adult and m.status = 'active') then
    raise exception 'gone' using errcode = 'SM023', detail = 'adultId';
  end if;
  if exists (select 1 from app.team_assignment x
              where x.team_id = t.id and x.adult_id = p_adult and x.role_key = p_role and x.status = 'active') then
    raise exception 'already_on_team' using errcode = 'SM037';
  end if;
  if p_position = 'head' and app.head_slot_taken(t.id, p_role) then
    raise exception 'position_taken' using errcode = 'SM035';
  end if;

  select m.id into v_mship from app.membership m
   where m.organization_id = p_org and m.adult_id = p_adult and m.role = p_role and m.status = 'active';
  if not found then
    insert into app.membership (organization_id, adult_id, role, started_at)
    values (p_org, p_adult, p_role, clock_timestamp())
    returning id into v_mship;
    v_created := true;
  end if;
  insert into app.team_assignment (id, organization_id, team_id, membership_id, adult_id, role_key, position,
                                   created_by_adult_id, updated_by_adult_id)
  values (p_id, p_org, t.id, v_mship, p_adult, p_role, p_position, v_actor, v_actor)
  returning * into a;
  v_audit := app.write_staff_audit('staff.assigned', v_actor, p_org, p_adult, v_mship, t.id, null,
    app.assignment_snapshot(a) || jsonb_build_object('assignmentId', a.id, 'membershipCreated', v_created));
  perform app.notify_staff(p_adult, 'staff_assigned', p_org, t.id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor)) || app.team_notice_params(p_role, t.id, p_position, true));
  return query select a.id, false;
end $$;

create function app.set_staff_position(
  p_org uuid, p_assignment uuid, p_expected_version int, p_position app.team_position, p_expected_head uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); a app.team_assignment; h app.team_assignment; r app.role; t app.team;
  v_old app.team_position; v_version int; v_swapped jsonb := null; v_audit bigint;
begin
  perform app.require_permission(p_org, 'staff.manage');
  select * into a from app.team_assignment x
   where x.id = p_assignment and x.organization_id = p_org and x.status = 'active' for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> a.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select * into t from app.team x where x.id = a.team_id;
  if exists (select 1 from app.season s where s.id = t.season_id and s.archived_at is not null) then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  select * into r from app.role x where x.key = a.role_key;
  if p_position is null or r.head_label is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_position = a.position then
    return a.version;
  end if;

  v_old := a.position;
  if p_position = 'head' then
    select * into h from app.team_assignment x
     where x.team_id = a.team_id and x.role_key = a.role_key and x.status = 'active' and x.position = 'head' and x.id <> a.id
       for update;
    if h.id is distinct from p_expected_head then
      raise exception 'edit_conflict' using errcode = 'SM022', detail = 'head';
    end if;
    if h.id is not null then
      update app.team_assignment set position = 'assistant', updated_by_adult_id = v_actor where id = h.id;
      v_swapped := jsonb_build_object('adultId', h.adult_id, 'name', app.display_name(h.adult_id),
                                      'position', app.position_snapshot(h.role_key, 'assistant'));
    end if;
  end if;
  update app.team_assignment set position = p_position, updated_by_adult_id = v_actor where id = a.id
  returning version into v_version;

  v_audit := app.write_staff_audit('staff.position_changed', v_actor, p_org, a.adult_id, a.membership_id, a.team_id,
    jsonb_build_object('position', app.position_snapshot(a.role_key, v_old)),
    app.assignment_snapshot((select x from app.team_assignment x where x.id = a.id))
      || jsonb_build_object('swappedWith', v_swapped));
  perform app.notify_staff(a.adult_id, 'staff_position_changed', p_org, a.team_id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor)) || app.team_notice_params(a.role_key, a.team_id, p_position, true));
  if h.id is not null then
    perform app.notify_staff(h.adult_id, 'staff_position_changed', p_org, a.team_id, v_audit,
      jsonb_build_object('actorName', app.display_name(v_actor)) || app.team_notice_params(h.role_key, a.team_id, 'assistant', true));
  end if;
  return v_version;
end $$;

create function app.unassign_staff(p_org uuid, p_assignment uuid, p_expected_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); a app.team_assignment; t app.team; v_audit bigint; v_snap jsonb;
begin
  perform app.require_permission(p_org, 'staff.manage');
  select * into a from app.team_assignment x
   where x.id = p_assignment and x.organization_id = p_org and x.status = 'active' for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> a.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select * into t from app.team x where x.id = a.team_id;
  if exists (select 1 from app.season s where s.id = t.season_id and s.archived_at is not null) then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  v_snap := app.assignment_snapshot(a);
  update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = v_actor, ended_reason = 'removed',
         updated_by_adult_id = v_actor where id = a.id;
  v_audit := app.write_staff_audit('staff.unassigned', v_actor, p_org, a.adult_id, a.membership_id, a.team_id,
    jsonb_build_object('position', app.position_snapshot(a.role_key, a.position), 'status', 'active'),
    (v_snap - 'position') || jsonb_build_object('status', 'ended', 'endedReason', 'removed'));
  perform app.notify_staff(a.adult_id, 'staff_unassigned', p_org, a.team_id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor),
                       'orgName', (select o.name from app.organization o where o.id = p_org))
    || app.team_notice_params(a.role_key, a.team_id, null, false));
end $$;

-- Removes a person from the org's staff in one role: every active assignment on that membership ends (left_staff, allowed even in
-- an archived team) and the membership ends. p_expected_assignment_ids is what the confirmation text named: compared as a set.
create function app.remove_staff(p_org uuid, p_membership uuid, p_expected_assignment_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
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
                       'roleLabel', (select r.label from app.role r where r.key = m.role)));
end $$;

-- A coach steps down from one team of their own. The membership stays (FR-018). No notice: the actor is the person.
create function app.step_down(p_assignment uuid, p_expected_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); a app.team_assignment; t app.team; v_snap jsonb;
begin
  select * into a from app.team_assignment x where x.id = p_assignment and x.adult_id = v_actor and x.status = 'active';
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(a.organization_id, 'own_teams.read');
  select * into a from app.team_assignment x where x.id = p_assignment and x.adult_id = v_actor and x.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> a.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select * into t from app.team x where x.id = a.team_id;
  if exists (select 1 from app.season s where s.id = t.season_id and s.archived_at is not null) then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  v_snap := app.assignment_snapshot(a);
  update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = v_actor, ended_reason = 'stepped_down',
         updated_by_adult_id = v_actor where id = a.id;
  perform app.write_staff_audit('staff.stepped_down', v_actor, a.organization_id, v_actor, a.membership_id, a.team_id,
    jsonb_build_object('position', app.position_snapshot(a.role_key, a.position), 'status', 'active'),
    (v_snap - 'position') || jsonb_build_object('status', 'ended', 'endedReason', 'stepped_down'));
end $$;

-- app.delete_team (005's body, generated from pg_get_functiondef): refuses a team with active staff or open invites (SM032, the count in
-- detail), deletes its ended assignment rows with it (research R12) and records endedStaffCount.
CREATE OR REPLACE FUNCTION app.delete_team(p_org uuid, p_team uuid, p_expected_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_open bigint; v_ended bigint;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
  v_actor := authz.current_adult_id();

  t := app.team_in_org(p_org, p_team);
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> t.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select * into s from app.season x where x.id = t.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  select * into d from app.division x where x.id = t.division_id;
  select (select count(*) from app.team_assignment a where a.team_id = t.id and a.status = 'active')
       + (select count(*) from app.admin_invite i
           where i.team_id = t.id
             and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) in ('pending', 'awaiting_confirmation'))
    into v_open;
  if v_open > 0 then
    raise exception 'team_has_staff' using errcode = 'SM032', detail = v_open::text;
  end if;
  select count(*) into v_ended from app.team_assignment a where a.team_id = t.id and a.status = 'ended';
  delete from app.team_assignment where team_id = t.id and status = 'ended';

  delete from app.team where id = t.id;
  perform app.write_team_audit('team.deleted', v_actor, p_org, t.season_id, t.division_id, t.id,
    jsonb_build_object('seasonName', s.name, 'divisionId', d.id, 'divisionName', d.name, 'teamId', t.id, 'name', t.name,
                       'endedStaffCount', v_ended), null);
end $$;


------------------------------------------------------------------------------------------------------------
-- Reads for the Teams tab (FR-009, FR-019). Nothing else about other people comes through them.
------------------------------------------------------------------------------------------------------------

-- One row per team I am actively assigned to (through a role that holds own_teams.read, team and season not archived), plus one
-- row with null team columns for each org where I hold such a team-scoped role but have no active assignment at all (the Teams
-- empty state). A coach whose only team is archived keeps the assignment, so gets no empty row: the team just leaves the list.
create function app.my_coached_teams()
returns table (organization_id uuid, org_name text, league_name text, season_id uuid, season_name text, season_start date,
               season_end date, season_age_as_of date, division_id uuid, division_name text, division_basis app.division_basis,
               division_range_from int, division_range_to int, division_weight_limit_lb int, team_id uuid, team_name text,
               assignment_id uuid, assignment_version int, role_key text, "position" app.team_position)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor();
begin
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
create function app.my_team_people(p_team uuid)
returns table (kind text, first_name text, last_name text, role_key text, "position" app.team_position, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v_org uuid;
begin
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

------------------------------------------------------------------------------------------------------------
-- Grants (section 7.5): the commands and reads to authenticated; helpers and trigger functions to no role.
-- app.require_permission, app.role_requires_mfa(text), app.notify_staff: no grant.
------------------------------------------------------------------------------------------------------------

revoke all on function
  app.create_admin_invite(uuid, uuid, text, app.contact_kind, text, bytea, text, uuid, app.team_position),
  app.lookup_admin_invite(bytea), app.get_admin_acceptance(uuid), app.confirm_admin_acceptance(uuid, app.team_position),
  app.assign_staff(uuid, uuid, uuid, uuid, text, app.team_position),
  app.set_staff_position(uuid, uuid, int, app.team_position, uuid), app.unassign_staff(uuid, uuid, int),
  app.remove_staff(uuid, uuid, uuid[]), app.step_down(uuid, int), app.my_coached_teams(), app.my_team_people(uuid)
  from public, anon, service_role, api_service, sm_operator;
grant execute on function
  app.create_admin_invite(uuid, uuid, text, app.contact_kind, text, bytea, text, uuid, app.team_position),
  app.lookup_admin_invite(bytea), app.get_admin_acceptance(uuid), app.confirm_admin_acceptance(uuid, app.team_position),
  app.assign_staff(uuid, uuid, uuid, uuid, text, app.team_position),
  app.set_staff_position(uuid, uuid, int, app.team_position, uuid), app.unassign_staff(uuid, uuid, int),
  app.remove_staff(uuid, uuid, uuid[]), app.step_down(uuid, int), app.my_coached_teams(), app.my_team_people(uuid)
  to authenticated;
