-- 79 invite accept direct (025). Accepting an invite grants access at once; only the invited email address can look up,
-- accept or decline it. Order: constraints, helpers, trigger bodies, functions, drops. Every create-or-replace starts from
-- the live body named in specs/025-invite-accept-no-approval/data-model.md; only the marked lines changed.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Constraints. Phone contacts stay readable on old rows; new rows must be email (FR-005).
-- ---------------------------------------------------------------------------------------------------------------
alter table app.guardian_invite drop constraint guardian_invite_close_reason_check;
alter table app.guardian_invite add constraint guardian_invite_close_reason_check
  check (close_reason in ('already_guardian', 'acceptance_closed'));
alter table app.admin_invite drop constraint admin_invite_close_reason_check;
alter table app.admin_invite add constraint admin_invite_close_reason_check
  check (close_reason in ('already_admin', 'already_on_team', 'acceptance_closed'));

alter table app.guardian_invite_contact
  add constraint guardian_invite_contact_email_only check (contact_kind = 'email') not valid;
alter table app.admin_invite_contact
  add constraint admin_invite_contact_email_only check (contact_kind = 'email') not valid;
alter table app.league_invite_contact
  add constraint league_invite_contact_email_only check (contact_kind = 'email') not valid;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Helpers (internal: no grant to any client role)
-- ---------------------------------------------------------------------------------------------------------------
-- 'match' | 'wrong_address' | 'no_email'. p_adult is app.adult.id (= auth.users.id).
create function app.invite_address_state(p_kind app.contact_kind, p_value text, p_adult uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_kind is distinct from 'email'::app.contact_kind or p_value is null then 'no_email'
    when exists (select 1 from auth.users u
                  where u.id = p_adult and u.email_confirmed_at is not null
                    and lower(btrim(u.email::text)) = lower(btrim(p_value))) then 'match'
    else 'wrong_address'
  end
$$;

-- First character of the local part, three U+2022 bullets, '@', the whole domain. Never stored.
create function app.mask_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select left(split_part(lower(btrim(p_email)), '@', 1), 1) || repeat(chr(8226), 3) || '@'
         || split_part(lower(btrim(p_email)), '@', 2)
$$;

revoke all on function app.invite_address_state(app.contact_kind, text, uuid) from public, anon, authenticated, service_role, api_service;
revoke all on function app.mask_email(text) from public, anon, authenticated, service_role, api_service;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Trigger bodies
-- ---------------------------------------------------------------------------------------------------------------
-- Guardian invites. Edges: pending -> confirmed | declined | revoked; awaiting_confirmation -> revoked (closure only).
create or replace function app.enforce_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status; v_kind app.contact_kind; v_val text; v_addr text;
begin
  if new.status = old.status then
    return new;
  end if;
  v_eff := app.invite_effective_status(old.status, old.expires_at, old.acceptance_expires_at, now());

  if old.status = 'pending' and new.status = 'confirmed' then
    if v_eff <> 'pending' or new.accepted_by_adult_id is null then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.accepted_by_adult_id = old.invited_by_adult_id then
      raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
    end if;
    select c.contact_kind, c.contact_value into v_kind, v_val
      from app.guardian_invite_contact c where c.invite_id = old.id;
    v_addr := app.invite_address_state(v_kind, v_val, new.accepted_by_adult_id);
    if v_addr = 'no_email' then
      raise exception 'invite_no_email' using errcode = 'SM059';
    elsif v_addr = 'wrong_address' then
      raise exception 'invite_wrong_address' using errcode = 'SM058';
    end if;
    if exists (select 1 from app.guardianship g
                where g.child_id = old.child_id and g.adult_id = new.accepted_by_adult_id and g.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := now();
    new.decided_at := now();
    new.decided_by_adult_id := null;
    new.acceptance_expires_at := null;

  elsif old.status = 'pending' and new.status = 'declined' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'pending' and new.status = 'revoked' then
    if v_eff <> 'pending' or new.close_reason is not distinct from 'acceptance_closed' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.close_reason = 'already_guardian' and not exists (
         select 1 from app.guardianship g
          where g.child_id = old.child_id and g.adult_id = new.closed_by_adult_id and g.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'awaiting_confirmation' and new.status = 'revoked' then
    -- the one-time closure of acceptances that were waiting when 025 shipped (app.close_waiting_acceptances)
    if v_eff <> 'awaiting_confirmation' or new.close_reason is distinct from 'acceptance_closed'
       or new.closed_by_adult_id is not null then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Org invites (operator and adult inviters alike).
create or replace function app.enforce_admin_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status; v_scope app.role_scope; v_retired boolean; v_already boolean := false;
        v_kind app.contact_kind; v_val text; v_addr text;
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

  if old.status = 'pending' and new.status = 'confirmed' then
    if v_eff <> 'pending' or new.accepted_by_adult_id is null or v_retired then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.accepted_by_adult_id = old.invited_by_adult_id then
      raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
    end if;
    select c.contact_kind, c.contact_value into v_kind, v_val
      from app.admin_invite_contact c where c.invite_id = old.id;
    v_addr := app.invite_address_state(v_kind, v_val, new.accepted_by_adult_id);
    if v_addr = 'no_email' then
      raise exception 'invite_no_email' using errcode = 'SM059';
    elsif v_addr = 'wrong_address' then
      raise exception 'invite_wrong_address' using errcode = 'SM058';
    end if;
    if v_already then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := now();
    new.decided_at := now();
    new.decided_by_adult_id := null;
    new.acceptance_expires_at := null;

  elsif old.status = 'pending' and new.status = 'declined' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_by_kind := coalesce(new.closed_by_kind, 'adult');
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'pending' and new.status = 'revoked' then
    if v_eff <> 'pending' or new.close_reason is not distinct from 'acceptance_closed' then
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

  elsif old.status = 'awaiting_confirmation' and new.status = 'revoked' then
    -- the one-time closure (app.close_waiting_acceptances)
    if v_eff <> 'awaiting_confirmation' or new.close_reason is distinct from 'acceptance_closed'
       or new.closed_by_adult_id is not null then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- League invites: the pending -> confirmed edge gains the address check.
create or replace function app.enforce_league_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status; v_retired boolean; v_kind app.contact_kind; v_val text; v_addr text;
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
    select c.contact_kind, c.contact_value into v_kind, v_val
      from app.league_invite_contact c where c.invite_id = old.id;
    v_addr := app.invite_address_state(v_kind, v_val, new.accepted_by_adult_id);
    if v_addr = 'no_email' then
      raise exception 'invite_no_email' using errcode = 'SM059';
    elsif v_addr = 'wrong_address' then
      raise exception 'invite_wrong_address' using errcode = 'SM058';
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

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Plumbing: notice params and consent wording
-- ---------------------------------------------------------------------------------------------------------------
-- Allow-list gains headTaken (a JSON boolean). Everything else as in 52.
create or replace function app.notify_admin(
  p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_org uuid, p_admin_invite uuid,
  p_audit_entry bigint, p_params jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_params jsonb := p_params;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind',
                         'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole', 'needsMfa', 'scope', 'actorElsewhere',
                         'headTaken']))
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
     or (p_params ? 'headTaken' and (jsonb_typeof(p_params -> 'headTaken') <> 'boolean' or (p_params -> 'headTaken') <> 'true'::jsonb))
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
end $$;

-- staff_notices gains push.staff_notices.invite_org.v2 (the wording shown after an org-wide staff Accept).
create or replace function app.record_consent_for(
  p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_purpose is null or p_granted is null
     or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'admin_notices' and btrim(p_wording) <> all (array['push.admin_notices.v1', 'push.admin_notices.v2']) then   -- 012
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'staff_notices'
     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1', 'push.staff_notices.invite_org.v1',
                                        'push.staff_notices.v2', 'push.staff_notices.invite.v2',
                                        'push.staff_notices.v3', 'push.staff_notices.invite.v3',
                                        'push.staff_notices.invite_org.v2']) then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Creators: email only (SM009, detail contact)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function app.create_invite(
  p_child uuid, p_name text, p_relationship app.relationship,
  p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_name text; v_contact text; v_id uuid; v_audit bigint;
begin
  perform app.require_managing(p_child);
  v_name := app.valid_name(p_name);
  if p_contact_kind is distinct from 'email'::app.contact_kind then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact';
  end if;
  v_contact := btrim(p_contact_value);
  if p_relationship is null or p_token_hash is null or v_contact is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  v_contact := lower(v_contact);
  if v_contact !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.guardian_invite (child_id, invited_by_adult_id, invitee_name, relationship, token_hash)
  values (p_child, v_actor, v_name, p_relationship, p_token_hash)
  returning id into v_id;
  insert into app.guardian_invite_contact (invite_id, child_id, contact_kind, contact_value)
  values (v_id, p_child, p_contact_kind, v_contact);
  v_audit := app.write_audit('invite.created', p_child => p_child, p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'relationship', p_relationship, 'status', 'pending'),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact),
    p_actor => v_actor);
  perform app.notify_guardians(p_child, 'invite_sent', 'guardian', array[v_actor], v_id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v_name,
      'relationship', p_relationship,
      'childFirstName', (select c.first_name from app.child c where c.id = p_child)));
  return v_id;
end $$;

create or replace function app.create_admin_invite(
  p_org uuid, p_id uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text,
  p_token_hash bytea, p_role text default null, p_team uuid default null, p_position app.team_position default null)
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

  if p_contact_kind is distinct from 'email'::app.contact_kind then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact';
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
end $$;

create or replace function ops.create_admin_invite(
  p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_contact text; v_id uuid; v_role text;
begin
  perform ops.require_operator();
  perform 1 from app.organization o where o.id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  if p_contact_kind is distinct from 'email'::app.contact_kind then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact';
  end if;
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
end $$;

create or replace function ops.create_league_admin_invite(
  p_league uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_contact text; v_role text; v_id uuid;
begin
  perform ops.require_operator();
  perform 1 from app.league l where l.id = p_league for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  if p_contact_kind is distinct from 'email'::app.contact_kind then   -- 025
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact';
  end if;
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

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Guardian invitee functions
-- ---------------------------------------------------------------------------------------------------------------
drop function app.lookup_invite(bytea);
create function app.lookup_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_first_name text, child_first_name text,
               relationship app.relationship, masked_email text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
        v_kind app.contact_kind; v_val text; v_addr text;
begin
  select * into v from app.guardian_invite i where i.token_hash = p_token_hash;
  if not found or app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    return query select 'invalid'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
    return;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
    return;
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.guardian_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    return query select 'no_email'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
  elsif v_addr = 'wrong_address' then
    return query select 'wrong_address'::text, null::uuid, null::text, null::text, null::app.relationship,
                        app.mask_email(v_val);
  elsif exists (select 1 from app.guardianship g
                 where g.child_id = v.child_id and g.adult_id = v_actor and g.status = 'active') then
    return query select 'already_guardian'::text, null::uuid, null::text, null::text, null::app.relationship, null::text;
  else
    return query
      select 'valid'::text, v.id, a.first_name, c.first_name, v.relationship, null::text
        from app.adult a, app.child c where a.id = v.invited_by_adult_id and c.id = v.child_id;
  end if;
end $$;

-- 'guardian' (access at once) or 'already_guardian' (the invite closes). SM007 unknown/used/expired, SM010 own invite,
-- SM059 no email, SM058 wrong address. Nothing is written before the address check passes (FR-004).
drop function app.accept_invite(bytea);
create function app.accept_invite(p_token_hash bytea) returns table (state text, child_id uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
  v_kind app.contact_kind; v_val text; v_addr text;
  v_gship uuid; v_audit bigint; v_params jsonb; v_child app.child%rowtype; v_dob date;
begin
  select * into v from app.guardian_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.child c where c.id = v.child_id for update;
  select * into v from app.guardian_invite i where i.id = v.id for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if v.invited_by_adult_id = v_actor then
    raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.guardian_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;

  if exists (select 1 from app.guardianship g
              where g.child_id = v.child_id and g.adult_id = v_actor and g.status = 'active') then
    update app.guardian_invite set status = 'revoked', close_reason = 'already_guardian', closed_by_adult_id = v_actor
     where id = v.id;
    perform app.write_audit('invite.closed_already_guardian', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_guardian'), p_actor => v_actor);
    return query select 'already_guardian'::text, null::uuid;
    return;
  end if;

  -- the invite leaves 'open' before the guardianship arrives, so the 8-guardian limit sees one unit move (net zero)
  update app.guardian_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;
  insert into app.guardianship (child_id, adult_id, relationship, source_invite_id, started_at)
  values (v.child_id, v_actor, v.relationship, v.id, clock_timestamp())
  returning id into v_gship;
  select * into v_child from app.child c where c.id = v.child_id;
  v_audit := app.write_audit('invite.confirmed', p_child => v.child_id, p_invite => v.id, p_guardianship => v_gship,
    p_subject => v_actor,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'confirmed', 'relationship', v.relationship, 'role', 'guardian'),
    p_actor => v_actor);
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', app.display_name(v_actor),
                                 'relationship', v.relationship, 'childFirstName', v_child.first_name);
  perform app.notify(v_actor, 'acceptance_confirmed', 'subject', v.child_id, v.id, v_audit, v_params);
  perform app.notify_guardians(v.child_id, 'acceptance_confirmed', 'guardian', array[v_actor], v.id, v_audit, v_params);

  select s.date_of_birth into v_dob from app.child_sensitive s where s.child_id = v.child_id;
  if exists (select 1
               from app.guardianship g
               join app.child c on c.id = g.child_id
               join app.child_sensitive s on s.child_id = c.id
              where g.adult_id = v_actor and g.status = 'active' and c.id <> v.child_id
                and lower(btrim(c.first_name)) = lower(btrim(v_child.first_name))
                and lower(btrim(c.last_name)) = lower(btrim(v_child.last_name))
                and s.date_of_birth = v_dob) then
    perform app.notify(v_actor, 'possible_duplicate_child', 'guardian', v.child_id, v.id, v_audit,
      jsonb_build_object('childFirstName', v_child.first_name));
  end if;
  return query select 'guardian'::text, v.child_id;
end $$;

-- The invitee declines: every active guardian is told. Only the invited address may decline.
create or replace function app.decline_invite(p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
        v_kind app.contact_kind; v_val text; v_addr text;
begin
  select * into v from app.guardian_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.child c where c.id = v.child_id for update;
  select * into v from app.guardian_invite i where i.id = v.id for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if v.invited_by_adult_id = v_actor then
    raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.guardian_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;
  update app.guardian_invite set status = 'declined', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_guardians(v.child_id, 'invite_declined', 'guardian', array[v_actor], v.id,
    app.write_audit('invite.declined', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'declined'),
      p_actor => v_actor),
    jsonb_build_object('subjectName', v.invitee_name, 'relationship', v.relationship,
      'childFirstName', (select c.first_name from app.child c where c.id = v.child_id)));
end $$;

revoke all on function app.lookup_invite(bytea), app.accept_invite(bytea), app.decline_invite(bytea)
  from public, anon, service_role, api_service, sm_operator;
grant execute on function app.lookup_invite(bytea), app.accept_invite(bytea), app.decline_invite(bytea) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Org invitee functions
-- ---------------------------------------------------------------------------------------------------------------
drop function app.lookup_admin_invite(bytea);
create function app.lookup_admin_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text,
               league_name text, role_key text, role_label text, role_needs_mfa boolean, role_is_admin boolean,
               team_name text, season_name text, position_label text, masked_email text)
language plpgsql security definer set search_path = '' as $$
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
                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text, null::text;
    return;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text, null::text;
    return;
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.admin_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr <> 'match' then
    return query select v_addr, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text,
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
                        r.key, r.label, r.needs_mfa, app.role_is_admin(r.key), null::text, null::text, null::text, null::text;
    return;
  end if;
  return query
    select 'valid'::text, v.id, v.inviter_kind,
           (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
           o.name, l.name,
           r.key, r.label, r.needs_mfa, app.role_is_admin(r.key),
           (select t.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           (select s.name from app.team t join app.season s on s.id = t.season_id
             where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
           app.position_label(v.role, v.position), null::text
      from app.organization o left join app.league l on l.id = o.league_id
     where o.id = v.organization_id;
end $$;

-- Accepting grants the role at once (operator and adult inviters alike). Raise order: SM007 unknown/used, SM010 own,
-- SM059 no email, SM058 wrong address, SM007 role retired; then the closures and the grant.
drop function app.accept_admin_invite(bytea);
create function app.accept_admin_invite(p_token_hash bytea)
returns table (state text, team_id uuid, "position" app.team_position, position_label text,
               head_taken boolean, no_team boolean)
language plpgsql security definer set search_path = '' as $$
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
                           'roleLabel', r.label, 'needsMfa', r.needs_mfa, 'scope', 'org', 'position', null, 'isAdminRole', false));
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
end $$;

create or replace function app.decline_admin_invite(p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
        v_kind app.contact_kind; v_val text; v_addr text;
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
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.admin_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;
  if exists (select 1 from app.role r where r.key = v.role and r.retired_at is not null) then
    raise exception 'invite_invalid' using errcode = 'SM007';   -- contracts §1 order step 5: a retired role reads as invalid
  end if;
  update app.admin_invite set status = 'declined', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_org_admins(v.organization_id, 'admin_invite_declined', 'admin', array[v_actor], v.id,
    app.write_org_audit('admin_invite.declined', 'adult', v_actor, array[v.organization_id],
      p_subject => v_actor, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'declined') || app.invite_snapshot(v)),
    jsonb_build_object('subjectName', v.invitee_name) || app.invite_notice_params(v));
end $$;

revoke all on function app.lookup_admin_invite(bytea), app.accept_admin_invite(bytea), app.decline_admin_invite(bytea)
  from public, anon, service_role, api_service, sm_operator;
grant execute on function app.lookup_admin_invite(bytea), app.accept_admin_invite(bytea), app.decline_admin_invite(bytea)
  to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. League invitee functions
-- ---------------------------------------------------------------------------------------------------------------
drop function app.lookup_league_invite(bytea);
create function app.lookup_league_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, league_name text,
               role_label text, role_description text, role_needs_mfa boolean, masked_email text)
language plpgsql security definer set search_path = '' as $$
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
                        null::text, null::boolean, null::text;
    return;
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.league_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr <> 'match' then
    return query select v_addr, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text,
                        null::text, null::boolean, case when v_addr = 'wrong_address' then app.mask_email(v_val) end;
  elsif exists (select 1 from app.league_membership m
                 where m.league_id = v.league_id and m.adult_id = v_actor and m.role = v.role and m.status = 'active') then
    return query select 'already_admin'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, r.label,
                        null::text, null::boolean, null::text;
  else
    return query
      select 'valid'::text, v.id, v.inviter_kind,
             (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
             l.name, r.label, r.description, r.needs_mfa, null::text
        from app.league l where l.id = v.league_id;
  end if;
end $$;

create or replace function app.accept_league_invite(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.league_invite%rowtype; v_mship uuid; v_retired boolean;
        v_kind app.contact_kind; v_val text; v_addr text;
begin
  select * into v from app.league_invite i where i.token_hash = p_token_hash;
  if not found then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  perform 1 from app.league l where l.id = v.league_id for update;
  select * into v from app.league_invite i where i.id = v.id for update;
  select r.retired_at is not null into v_retired from app.role r where r.key = v.role;
  if app.invite_effective_status(v.status, v.expires_at, null, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.league_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;
  if v_retired then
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

create or replace function app.decline_league_invite(p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.league_invite%rowtype;
        v_kind app.contact_kind; v_val text; v_addr text;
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
  select c.contact_kind, c.contact_value into v_kind, v_val
    from app.league_invite_contact c where c.invite_id = v.id;
  v_addr := app.invite_address_state(v_kind, v_val, v_actor);
  if v_addr = 'no_email' then
    raise exception 'invite_no_email' using errcode = 'SM059';
  elsif v_addr = 'wrong_address' then
    raise exception 'invite_wrong_address' using errcode = 'SM058';
  end if;
  if exists (select 1 from app.role r where r.key = v.role and r.retired_at is not null) then
    raise exception 'invite_invalid' using errcode = 'SM007';   -- contracts §1 order step 5
  end if;
  update app.league_invite set status = 'declined', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
  perform app.write_org_audit('league_invite.declined', 'adult', v_actor, null, p_league => v.league_id,
    p_subject => v_actor, p_invite => v.id,
    p_before => jsonb_build_object('status', 'pending'),
    p_after => jsonb_build_object('status', 'declined', 'inviteeName', v.invitee_name, 'role', app.role_snapshot(v.role)),
    p_league_ids => array[v.league_id]);
end $$;

revoke all on function app.lookup_league_invite(bytea) from public, anon, service_role, api_service, sm_operator;
grant execute on function app.lookup_league_invite(bytea) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 9. Drops: the confirmation commands and readers nothing calls any more (research R10)
-- ---------------------------------------------------------------------------------------------------------------
drop function app.get_acceptance(uuid);
drop function app.confirm_acceptance(uuid);
drop function app.reject_acceptance(uuid);
drop function app.get_admin_acceptance(uuid);
drop function app.confirm_admin_acceptance(uuid, app.team_position);
drop function app.reject_admin_acceptance(uuid);
drop function app.admin_invite_awaiting_for_me(uuid);
drop function app.my_guardian_confirmations(timestamptz);
