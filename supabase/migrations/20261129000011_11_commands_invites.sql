-- 11 commands, invites (data-model §3.13, §5.2, §5.5, §6.2, §7b). Only the SHA-256 of a token is ever stored
-- or passed in; the raw token never reaches the database. Reuses the helpers from migration 10.
-- Writes follow §5.5: callers set accepted_by / closed_by / decided_by, the transition trigger stamps times.

-- Managing guardian only. The limit trigger (§5.4) applies: SM003.
create function app.create_invite(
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
  v_contact := btrim(p_contact_value);
  if p_relationship is null or p_contact_kind is null or p_token_hash is null or v_contact is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_contact_kind = 'email' then
    v_contact := lower(v_contact);
    if v_contact !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  elsif v_contact !~ '^\+[1-9][0-9]{7,14}$' then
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

-- Managing guardian, effectively pending only. Replaces the hash and restarts the 7 days; the old link dies.
create function app.reshare_invite(p_invite uuid, p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype; v_expires timestamptz := now() + interval '7 days';
begin
  select * into v from app.guardian_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v.child_id);
  select * into v from app.guardian_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  update app.guardian_invite set token_hash = p_token_hash, expires_at = v_expires, updated_at = now() where id = p_invite;
  perform app.write_audit('invite.link_reissued', p_child => v.child_id, p_invite => v.id,
    p_after => jsonb_build_object('expiresAt', v_expires), p_actor => v_actor);
end $$;

-- Managing guardian, effectively pending only.
create function app.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
begin
  select * into v from app.guardian_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v.child_id);
  select * into v from app.guardian_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.guardian_invite set status = 'revoked', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_guardians(v.child_id, 'invite_revoked', 'guardian', array[v_actor], v.id,
    app.write_audit('invite.revoked', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'revoked'),
      p_actor => v_actor),
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name,
      'childFirstName', (select c.first_name from app.child c where c.id = v.child_id)));
end $$;

-- Any signed-in adult with a profile. Anything but 'valid' reveals nothing else (FR-016).
create function app.lookup_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_first_name text, child_first_name text, relationship app.relationship)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
begin
  select * into v from app.guardian_invite i where i.token_hash = p_token_hash;
  if not found or app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    return query select 'invalid'::text, null::uuid, null::text, null::text, null::app.relationship;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::text, null::text, null::app.relationship;
  elsif exists (select 1 from app.guardianship g
                 where g.child_id = v.child_id and g.adult_id = v_actor and g.status = 'active') then
    return query select 'already_guardian'::text, null::uuid, null::text, null::text, null::app.relationship;
  else
    return query
      select 'valid'::text, v.id, a.first_name, c.first_name, v.relationship
        from app.adult a, app.child c where a.id = v.invited_by_adult_id and c.id = v.child_id;
  end if;
end $$;

-- 'awaiting_confirmation', or 'already_guardian' (the invite closes). SM007 unknown/used/expired, SM010 own invite.
create function app.accept_invite(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
  v_audit bigint; v_child_name text; v_params jsonb;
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

  if exists (select 1 from app.guardianship g
              where g.child_id = v.child_id and g.adult_id = v_actor and g.status = 'active') then
    update app.guardian_invite set status = 'revoked', close_reason = 'already_guardian', closed_by_adult_id = v_actor
     where id = v.id;
    perform app.write_audit('invite.closed_already_guardian', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked', 'closeReason', 'already_guardian'), p_actor => v_actor);
    return 'already_guardian';
  end if;

  update app.guardian_invite set status = 'awaiting_confirmation', accepted_by_adult_id = v_actor where id = v.id;
  select c.first_name into v_child_name from app.child c where c.id = v.child_id;
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name,
                                 'relationship', v.relationship, 'childFirstName', v_child_name);
  v_audit := app.write_audit('invite.accepted', p_child => v.child_id, p_invite => v.id, p_subject => v_actor,
    p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'awaiting_confirmation'),
    p_actor => v_actor);
  -- the CURRENT managing guardian confirms (a hand-off may have happened since the invite was made)
  perform app.notify(g.adult_id, 'acceptance_awaiting_confirmation', 'managing', v.child_id, v.id, v_audit, v_params)
    from app.guardianship g where g.child_id = v.child_id and g.status = 'active' and g.is_managing;
  perform app.notify(v_actor, 'acceptance_awaiting_confirmation', 'subject', v.child_id, v.id, v_audit, v_params);
  perform app.notify(g.adult_id, 'invite_accepted', 'guardian', v.child_id, v.id, v_audit, v_params)
    from app.guardianship g
   where g.child_id = v.child_id and g.status = 'active' and not g.is_managing and g.adult_id <> v_actor;
  return 'awaiting_confirmation';
end $$;

-- The invitee declines: every active guardian is told.
create function app.decline_invite(p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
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
  update app.guardian_invite set status = 'declined', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_guardians(v.child_id, 'invite_declined', 'guardian', array[v_actor], v.id,
    app.write_audit('invite.declined', p_child => v.child_id, p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'declined'),
      p_actor => v_actor),
    jsonb_build_object('subjectName', v.invitee_name, 'relationship', v.relationship,
      'childFirstName', (select c.first_name from app.child c where c.id = v.child_id)));
end $$;

-- Current managing guardian only, invite effectively awaiting confirmation. The one place an adult's sign-in
-- email is shown to someone else (FR-020 exception).
create function app.get_acceptance(p_invite uuid)
returns table (invite_id uuid, invitee_name text, relationship app.relationship, contact_kind app.contact_kind,
               contact_value text, accepter_first_name text, accepter_last_name text, accepter_email text,
               accepted_at timestamptz, acceptance_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v app.guardian_invite%rowtype;
begin
  perform app.require_actor();   -- refuses a caller with no profile (SM008) before any lookup
  select * into v from app.guardian_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v.child_id);
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  return query
    select v.id, v.invitee_name, v.relationship, k.contact_kind, k.contact_value,
           a.first_name, a.last_name, u.email::text, v.accepted_at, v.acceptance_expires_at
      from app.guardian_invite_contact k, app.adult a, auth.users u
     where k.invite_id = v.id and a.id = v.accepted_by_adult_id and u.id = v.accepted_by_adult_id;
end $$;

-- Current managing guardian. Moves one unit from invite to guardianship (net zero for the limit): the invite is
-- updated first. Then SI-5: a possible duplicate child is reported to the new guardian only.
create function app.confirm_acceptance(p_invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype;
  v_gship uuid; v_audit bigint; v_params jsonb; v_child app.child%rowtype; v_dob date;
begin
  select * into v from app.guardian_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v.child_id);
  select * into v from app.guardian_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.guardian_invite set status = 'confirmed', decided_by_adult_id = v_actor where id = v.id;
  insert into app.guardianship (child_id, adult_id, relationship, source_invite_id, started_at)
  values (v.child_id, v.accepted_by_adult_id, v.relationship, v.id, clock_timestamp())
  returning id into v_gship;
  select * into v_child from app.child c where c.id = v.child_id;
  v_audit := app.write_audit('invite.confirmed', p_child => v.child_id, p_invite => v.id, p_guardianship => v_gship,
    p_subject => v.accepted_by_adult_id,
    p_before => jsonb_build_object('status', 'awaiting_confirmation'),
    p_after => jsonb_build_object('status', 'confirmed', 'relationship', v.relationship, 'role', 'guardian'),
    p_actor => v_actor);
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', app.display_name(v.accepted_by_adult_id),
                                 'relationship', v.relationship, 'childFirstName', v_child.first_name);
  perform app.notify(v.accepted_by_adult_id, 'acceptance_confirmed', 'subject', v.child_id, v.id, v_audit, v_params);
  perform app.notify_guardians(v.child_id, 'acceptance_confirmed', 'guardian',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);

  select s.date_of_birth into v_dob from app.child_sensitive s where s.child_id = v.child_id;
  if exists (select 1
               from app.guardianship g
               join app.child c on c.id = g.child_id
               join app.child_sensitive s on s.child_id = c.id
              where g.adult_id = v.accepted_by_adult_id and g.status = 'active' and c.id <> v.child_id
                and lower(btrim(c.first_name)) = lower(btrim(v_child.first_name))
                and lower(btrim(c.last_name)) = lower(btrim(v_child.last_name))
                and s.date_of_birth = v_dob) then
    perform app.notify(v.accepted_by_adult_id, 'possible_duplicate_child', 'guardian', v.child_id, v.id, v_audit,
      jsonb_build_object('childFirstName', v_child.first_name));
  end if;
  return v_gship;
end $$;

-- Current managing guardian: "That's not who I invited".
create function app.reject_acceptance(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.guardian_invite%rowtype; v_audit bigint; v_params jsonb;
begin
  select * into v from app.guardian_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_managing(v.child_id);
  select * into v from app.guardian_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.guardian_invite set status = 'rejected', decided_by_adult_id = v_actor where id = v.id;
  v_audit := app.write_audit('invite.rejected', p_child => v.child_id, p_invite => v.id,
    p_subject => v.accepted_by_adult_id,
    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected'),
    p_actor => v_actor);
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name,
    'childFirstName', (select c.first_name from app.child c where c.id = v.child_id));
  perform app.notify(v.accepted_by_adult_id, 'acceptance_rejected', 'subject', v.child_id, v.id, v_audit, v_params);
  perform app.notify_guardians(v.child_id, 'acceptance_rejected', 'guardian',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
end $$;

revoke all on all functions in schema app from public, anon, service_role;
grant execute on function
  app.create_invite(uuid, text, app.relationship, app.contact_kind, text, bytea),
  app.reshare_invite(uuid, bytea),
  app.revoke_invite(uuid),
  app.lookup_invite(bytea),
  app.accept_invite(bytea),
  app.decline_invite(bytea),
  app.get_acceptance(uuid),
  app.confirm_acceptance(uuid),
  app.reject_acceptance(uuid)
  to authenticated;
