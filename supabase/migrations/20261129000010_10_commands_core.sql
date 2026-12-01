-- 10 commands, core: internal helpers, app.notify, profile, child, push-registration and consent commands,
-- dispatcher functions (data-model §3.13, §6.2, §7b). Invite commands are migration 11, guardian commands 12.
--
-- Every function is SECURITY DEFINER with search_path = '' and schema-qualified names. Commands:
--   1. resolve the actor (SM001 no live session, SM008 no profile: §7b.3)
--   2. authorise (SM001 not a guardian, SM002 not managing), locking the child row
--   3. validate (SM009), write, write exactly one audit entry, notify
-- Internal helpers (require_*, write_audit, notify, notify_guardians, display_name) are not granted to any role.

------------------------------------------------------------------------------------------------------------
-- Internal helpers
------------------------------------------------------------------------------------------------------------

-- The adult behind this call. SM001: no live session (signed out, revoked, wrong role). SM008: live session, no profile.
create function app.require_actor() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := authz.current_adult_id();
begin
  if v_actor is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  return v_actor;
end $$;

-- The caller must be an active guardian of the child; locks the child row. SM001 otherwise (existence not revealed).
-- Checked before and after the lock, so a concurrent removal is seen, and an outsider never takes the lock.
create function app.require_guardian(p_child uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_child is null or not authz.is_active_guardian(p_child) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.child c where c.id = p_child for update;
  if not authz.is_active_guardian(p_child) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
end $$;

-- As require_guardian, plus managing: SM002 for a guardian who is not managing (§5.2).
create function app.require_managing(p_child uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_guardian(p_child);
  if not authz.is_managing_guardian(p_child) then
    raise exception 'not_managing' using errcode = 'SM002';
  end if;
end $$;

create function app.display_name(p_adult uuid) returns text
language sql stable security definer set search_path = '' as $$
  select a.first_name || ' ' || a.last_name from app.adult a where a.id = p_adult
$$;

-- A trimmed name of 1..100 characters, or SM009.
create function app.valid_name(p_value text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or char_length(btrim(p_value)) not between 1 and 100 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return btrim(p_value);
end $$;

-- Exactly one audit.entry for the event (plus entry_sensitive when the sensitive values changed).
-- before/after hold guardian-visible fields only; sensitive values go in p_sens_*.
create function app.write_audit(
  p_action text,
  p_child uuid default null,
  p_subject uuid default null,
  p_guardianship uuid default null,
  p_invite uuid default null,
  p_before jsonb default null,
  p_after jsonb default null,
  p_sens_before jsonb default null,
  p_sens_after jsonb default null,
  p_actor uuid default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := coalesce(p_actor, authz.current_adult_id());
  v_request uuid;
  v_id bigint;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           child_id, subject_adult_id, guardianship_id, invite_id, before, after)
  values (v_request, 'adult', v_actor, app.display_name(v_actor), p_action,
          p_child, p_subject, p_guardianship, p_invite, p_before, p_after)
  returning id into v_id;
  if p_sens_before is not null or p_sens_after is not null then
    insert into audit.entry_sensitive (entry_id, before, after) values (v_id, p_sens_before, p_sens_after);
  end if;
  return v_id;
end $$;

-- One notice for one recipient, plus one pending push_outbox row per registration of theirs, in the caller's
-- transaction. Consent is checked at dispatch, not here (Principle VII). params may hold only the allowed keys.
create function app.notify(
  p_recipient uuid,
  p_kind app.notice_kind,
  p_audience app.notice_audience,
  p_child uuid,
  p_invite uuid,
  p_audit_entry bigint,
  p_params jsonb default '{}')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'childFirstName', 'subjectName', 'relationship', 'changedFields'])) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.notice (recipient_adult_id, kind, audience, child_id, invite_id, audit_entry_id, params)
  values (p_recipient, p_kind, p_audience, p_child, p_invite, p_audit_entry, p_params)
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $$;

-- notify() for each ACTIVE guardian of the child at call time, except those in p_exclude (usually the actor).
create function app.notify_guardians(
  p_child uuid,
  p_kind app.notice_kind,
  p_audience app.notice_audience,
  p_exclude uuid[],
  p_invite uuid,
  p_audit_entry bigint,
  p_params jsonb default '{}')
returns int
language plpgsql security definer set search_path = '' as $$
declare v_adult uuid; v_n int := 0;
begin
  for v_adult in
    select g.adult_id from app.guardianship g
     where g.child_id = p_child and g.status = 'active' and g.adult_id <> all (coalesce(p_exclude, '{}'))
     order by g.started_at, g.id
  loop
    perform app.notify(v_adult, p_kind, p_audience, p_child, p_invite, p_audit_entry, p_params);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

------------------------------------------------------------------------------------------------------------
-- Profile (FR-006, FR-012)
------------------------------------------------------------------------------------------------------------

-- The caller's own profile, or has_profile = false (still with the sign-in email). Self only.
create function app.me()
returns table (adult_id uuid, first_name text, last_name text, phone_e164 text, email text, has_profile boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_uid uuid := authz.current_auth_user_id();
begin
  if v_uid is null then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select a.id, a.first_name, a.last_name, p.phone_e164, u.email::text, a.id is not null
      from auth.users u
      left join app.adult a on a.id = u.id
      left join app.adult_private p on p.adult_id = a.id
     where u.id = v_uid;
end $$;

create function app.create_adult_profile(p_first text, p_last text, p_phone text, p_age_version text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := authz.current_auth_user_id(); v_first text; v_last text;
begin
  if v_uid is null then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if exists (select 1 from app.adult a where a.id = v_uid) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'profile_exists';
  end if;
  v_first := app.valid_name(p_first);
  v_last := app.valid_name(p_last);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$'
     or p_age_version is null or char_length(btrim(p_age_version)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.adult (id, first_name, last_name) values (v_uid, v_first, v_last);
  insert into app.adult_private (adult_id, phone_e164, age_confirmed_at, age_attestation_version)
  values (v_uid, p_phone, now(), btrim(p_age_version));
  perform app.write_audit('adult.profile_created', p_subject => v_uid,
    p_after => jsonb_build_object('firstName', v_first, 'lastName', v_last),
    p_sens_after => jsonb_build_object('phone_e164', p_phone), p_actor => v_uid);
  return v_uid;
end $$;

-- Keys: firstName, lastName, phone. Only given keys change; a patch that changes nothing writes nothing.
create function app.update_adult_profile(p_patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_old_first text; v_old_last text; v_old_phone text;
  v_first text; v_last text; v_phone text;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_changed text[] := '{}'::text[];
  v_phone_changed boolean := false;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_patch) k where k <> all (array['firstName', 'lastName', 'phone'])) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select a.first_name, a.last_name, p.phone_e164 into v_old_first, v_old_last, v_old_phone
    from app.adult a join app.adult_private p on p.adult_id = a.id where a.id = v_actor for update of a;
  v_first := v_old_first; v_last := v_old_last; v_phone := v_old_phone;

  if p_patch ? 'firstName' then
    if jsonb_typeof(p_patch -> 'firstName') <> 'string' then raise exception 'validation_failed' using errcode = 'SM009'; end if;
    v_first := app.valid_name(p_patch ->> 'firstName');
  end if;
  if p_patch ? 'lastName' then
    if jsonb_typeof(p_patch -> 'lastName') <> 'string' then raise exception 'validation_failed' using errcode = 'SM009'; end if;
    v_last := app.valid_name(p_patch ->> 'lastName');
  end if;
  if p_patch ? 'phone' then
    if jsonb_typeof(p_patch -> 'phone') <> 'string' or (p_patch ->> 'phone') !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    v_phone := p_patch ->> 'phone';
  end if;

  if v_first <> v_old_first then
    v_before := v_before || jsonb_build_object('firstName', v_old_first);
    v_after := v_after || jsonb_build_object('firstName', v_first);
    v_changed := array_append(v_changed, 'firstName');
  end if;
  if v_last <> v_old_last then
    v_before := v_before || jsonb_build_object('lastName', v_old_last);
    v_after := v_after || jsonb_build_object('lastName', v_last);
    v_changed := array_append(v_changed, 'lastName');
  end if;
  v_phone_changed := v_phone <> v_old_phone;
  if v_phone_changed then
    v_changed := array_append(v_changed, 'phone');
  end if;
  if cardinality(v_changed) = 0 then
    return;
  end if;

  if v_first <> v_old_first or v_last <> v_old_last then
    update app.adult set first_name = v_first, last_name = v_last, updated_at = now() where id = v_actor;
  end if;
  if v_phone_changed then
    update app.adult_private set phone_e164 = v_phone, updated_at = now() where adult_id = v_actor;
  end if;
  perform app.write_audit('adult.profile_updated', p_subject => v_actor,
    p_before => v_before, p_after => v_after || jsonb_build_object('changedFields', to_jsonb(v_changed)),
    p_sens_before => case when v_phone_changed then jsonb_build_object('phone_e164', v_old_phone) end,
    p_sens_after => case when v_phone_changed then jsonb_build_object('phone_e164', v_phone) end,
    p_actor => v_actor);
end $$;

------------------------------------------------------------------------------------------------------------
-- Children (FR-007..FR-013, FR-033)
------------------------------------------------------------------------------------------------------------

create function app.create_child(
  p_first text, p_last text, p_preferred text, p_dob date, p_relationship app.relationship default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_first text := app.valid_name(p_first);
  v_last text := app.valid_name(p_last);
  v_pref text := nullif(btrim(p_preferred), '');
  v_child uuid; v_gship uuid;
begin
  if p_dob is null or (v_pref is not null and char_length(v_pref) > 100) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  -- clock_timestamp(): several rows created in one transaction keep a stable creation order
  insert into app.child (first_name, last_name, preferred_name, created_at, updated_at)
  values (v_first, v_last, v_pref, clock_timestamp(), clock_timestamp())
  returning id into v_child;
  insert into app.child_sensitive (child_id, date_of_birth) values (v_child, p_dob);   -- SM006 when invalid
  insert into app.guardianship (child_id, adult_id, relationship, is_managing, managing_since, started_at)
  values (v_child, v_actor, p_relationship, true, now(), clock_timestamp())
  returning id into v_gship;
  perform app.write_audit('child.created', p_child => v_child, p_guardianship => v_gship,
    p_after => jsonb_build_object('firstName', v_first, 'lastName', v_last, 'preferredName', v_pref,
                                  'relationship', p_relationship, 'role', 'managing'),
    p_sens_after => jsonb_build_object('date_of_birth', p_dob), p_actor => v_actor);
  return v_child;
end $$;

-- Any active guardian. Keys: firstName, lastName, preferredName (null or blank clears), dateOfBirth.
-- Only given keys change, so the last save wins per field. A no-op patch writes no audit entry.
-- audit.entry.before/after hold the changed non-DOB values; after.changedFields lists every changed field
-- name (dateOfBirth included, never its value). The DOB values go to entry_sensitive.
create function app.update_child(p_child uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_c app.child%rowtype;
  v_old_dob date; v_dob date;
  v_first text; v_last text; v_pref text;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_changed text[] := '{}'::text[];
  v_dob_changed boolean := false;
begin
  perform app.require_guardian(p_child);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_patch) k
        where k <> all (array['firstName', 'lastName', 'preferredName', 'dateOfBirth'])) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into v_c from app.child where id = p_child;
  select s.date_of_birth into v_old_dob from app.child_sensitive s where s.child_id = p_child;
  v_first := v_c.first_name; v_last := v_c.last_name; v_pref := v_c.preferred_name; v_dob := v_old_dob;

  if p_patch ? 'firstName' then
    if jsonb_typeof(p_patch -> 'firstName') <> 'string' then raise exception 'validation_failed' using errcode = 'SM009'; end if;
    v_first := app.valid_name(p_patch ->> 'firstName');
  end if;
  if p_patch ? 'lastName' then
    if jsonb_typeof(p_patch -> 'lastName') <> 'string' then raise exception 'validation_failed' using errcode = 'SM009'; end if;
    v_last := app.valid_name(p_patch ->> 'lastName');
  end if;
  if p_patch ? 'preferredName' then
    case jsonb_typeof(p_patch -> 'preferredName')
      when 'null' then v_pref := null;
      when 'string' then
        v_pref := nullif(btrim(p_patch ->> 'preferredName'), '');
        if v_pref is not null and char_length(v_pref) > 100 then
          raise exception 'validation_failed' using errcode = 'SM009';
        end if;
      else raise exception 'validation_failed' using errcode = 'SM009';
    end case;
  end if;
  if p_patch ? 'dateOfBirth' then
    if jsonb_typeof(p_patch -> 'dateOfBirth') <> 'string' or (p_patch ->> 'dateOfBirth') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    begin
      v_dob := (p_patch ->> 'dateOfBirth')::date;
    exception when others then
      raise exception 'validation_failed' using errcode = 'SM009';
    end;
  end if;

  if v_first <> v_c.first_name then
    v_before := v_before || jsonb_build_object('firstName', v_c.first_name);
    v_after := v_after || jsonb_build_object('firstName', v_first);
    v_changed := array_append(v_changed, 'firstName');
  end if;
  if v_last <> v_c.last_name then
    v_before := v_before || jsonb_build_object('lastName', v_c.last_name);
    v_after := v_after || jsonb_build_object('lastName', v_last);
    v_changed := array_append(v_changed, 'lastName');
  end if;
  if v_pref is distinct from v_c.preferred_name then
    v_before := v_before || jsonb_build_object('preferredName', v_c.preferred_name);
    v_after := v_after || jsonb_build_object('preferredName', v_pref);
    v_changed := array_append(v_changed, 'preferredName');
  end if;
  v_dob_changed := v_dob <> v_old_dob;
  if v_dob_changed then
    v_changed := array_append(v_changed, 'dateOfBirth');
  end if;
  if cardinality(v_changed) = 0 then
    return;
  end if;

  update app.child set first_name = v_first, last_name = v_last, preferred_name = v_pref, updated_at = now()
   where id = p_child;
  if v_dob_changed then
    update app.child_sensitive set date_of_birth = v_dob, updated_at = now() where child_id = p_child;   -- SM006
  end if;
  v_after := v_after || jsonb_build_object('changedFields', to_jsonb(v_changed));
  perform app.notify_guardians(p_child, 'child_updated', 'guardian', array[v_actor], null,
    app.write_audit('child.updated', p_child => p_child, p_before => v_before, p_after => v_after,
      p_sens_before => case when v_dob_changed then jsonb_build_object('date_of_birth', v_old_dob) end,
      p_sens_after => case when v_dob_changed then jsonb_build_object('date_of_birth', v_dob) end,
      p_actor => v_actor),
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_first,
                       'changedFields', to_jsonb(v_changed)));
end $$;

------------------------------------------------------------------------------------------------------------
-- Push registration and consent (FR-024, FR-034, Principle VII). Neither is an audited event (§3.13).
------------------------------------------------------------------------------------------------------------

create function app.register_push(
  p_installation uuid, p_token text, p_platform app.push_platform, p_consent_wording text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_platform is null
     or p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$'
     or (p_consent_wording is not null and char_length(btrim(p_consent_wording)) = 0) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  -- A token that belongs to another phone record (a phone handed over and signed in again) moves here.
  delete from app.push_registration r
   where r.expo_push_token = p_token and not (r.adult_id = v_actor and r.installation_id = p_installation);
  insert into app.push_registration (adult_id, installation_id, expo_push_token, platform)
  values (v_actor, p_installation, p_token, p_platform)
  on conflict (adult_id, installation_id)
  do update set expo_push_token = excluded.expo_push_token, platform = excluded.platform, last_seen_at = now();
  if p_consent_wording is not null then
    insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
    values (v_actor, 'push', 'guardian_notices', p_installation, true, btrim(p_consent_wording));
  end if;
end $$;

-- Sign out on this phone (p_record_opt_out = false) or turn notifications off (true: records a "no").
create function app.unregister_push(p_installation uuid, p_record_opt_out boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  delete from app.push_registration r where r.adult_id = v_actor and r.installation_id = p_installation;
  if coalesce(p_record_opt_out, false) then
    insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
    values (v_actor, 'push', 'guardian_notices', p_installation, false, 'push.guardian_notices.v1');
  end if;
end $$;

-- Sign out everywhere: removes the registrations only; consent records are unchanged.
create function app.unregister_all_push() returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  delete from app.push_registration r where r.adult_id = v_actor;
end $$;

-- Recipient only; the read flag is not audited. Someone else's notice: SM001.
create function app.mark_notice_read(p_notice uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  update app.notice n set read_at = coalesce(n.read_at, now())
   where n.id = p_notice and n.recipient_adult_id = v_actor;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
end $$;

------------------------------------------------------------------------------------------------------------
-- api_service only: system audit events and the push dispatcher
------------------------------------------------------------------------------------------------------------

-- No ids, no email: p_after is null for account.age_declined and exactly {"count": n} for the sweep.
create function app.record_system_event(p_action text, p_after jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'account.age_declined' then
    if p_after is not null then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  elsif p_action = 'account.abandoned_signups_deleted' then
    if p_after is null or jsonb_typeof(p_after) <> 'object'
       or (select array_agg(k) from jsonb_object_keys(p_after) k) is distinct from array['count']
       or jsonb_typeof(p_after -> 'count') <> 'number'
       or (p_after ->> 'count') !~ '^[0-9]+$' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  else
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into audit.entry (actor_kind, action, after) values ('system', p_action, p_after);
end $$;

-- Claims due pending rows (for update skip locked). A phone whose latest consent is not a "yes" is marked
-- skipped_no_consent and never returned (Principle VII). Rows with consent are leased for 5 minutes (next_attempt_at)
-- so a second claim does not return them again; dispatch_mark settles them. Returns only sendable rows.
-- Pending rows whose registration is gone (push_registration_id set null on delete) can never be sent: they become
-- undeliverable here so the 24 h cleanup removes them (data-model §3.11, §7b.10).
create function app.dispatch_claim(p_limit int)
returns table (outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  update app.push_outbox o set status = 'undeliverable', receipt_checked_at = now()
   where o.status = 'pending' and o.push_registration_id is null;
  return query
  with due as (
    select o.id, o.notice_id, o.push_registration_id
      from app.push_outbox o
     where o.status = 'pending' and o.next_attempt_at <= now()
     order by o.next_attempt_at, o.id
     limit greatest(coalesce(p_limit, 0), 0)
       for update of o skip locked
  ), info as (
    select d.id, d.notice_id, r.expo_push_token as token,
           coalesce((select c.granted from app.consent_event c
                      where c.adult_id = r.adult_id and c.channel = 'push' and c.purpose = 'guardian_notices'
                        and c.installation_id = r.installation_id
                      order by c.recorded_at desc, c.id desc limit 1), false) as granted
      from due d join app.push_registration r on r.id = d.push_registration_id
  ), skipped as (
    update app.push_outbox o set status = 'skipped_no_consent'
      from info i where o.id = i.id and not i.granted
    returning o.id
  ), leased as (
    update app.push_outbox o set next_attempt_at = now() + interval '5 minutes'
      from info i where o.id = i.id and i.granted
    returning o.id
  )
  select i.id, i.token, i.notice_id, i.granted
    from info i where i.id in (select l.id from leased l);
end $$;

-- Settles a claimed row. 'pending' schedules a retry (attempts + 1, next attempt in p_retry_in);
-- 'sent' stamps sent_at; 'delivered' and 'undeliverable' stamp receipt_checked_at (when it was sent).
-- skipped_no_consent is set only by dispatch_claim.
create function app.dispatch_mark(
  p_outbox_id bigint, p_status app.push_status, p_ticket_id text default null,
  p_error_code text default null, p_retry_in interval default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status is null or p_status = 'skipped_no_consent' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  update app.push_outbox o
     set status = p_status,
         ticket_id = coalesce(p_ticket_id, o.ticket_id),
         last_error_code = coalesce(p_error_code, o.last_error_code),
         attempts = case when p_status = 'pending' then least(o.attempts + 1, 10) else o.attempts end,
         next_attempt_at = case when p_status = 'pending' then now() + coalesce(p_retry_in, interval '0')
                                else o.next_attempt_at end,
         sent_at = case when p_status = 'sent' then now() else o.sent_at end,
         receipt_checked_at = case when p_status in ('delivered', 'undeliverable') and o.sent_at is not null
                                   then now() else o.receipt_checked_at end
   where o.id = p_outbox_id;
end $$;

------------------------------------------------------------------------------------------------------------
-- Grants: every function is closed to everyone first, then opened explicitly.
------------------------------------------------------------------------------------------------------------
revoke all on all functions in schema app from public, anon, service_role;

grant execute on function
  app.me(),
  app.create_adult_profile(text, text, text, text),
  app.update_adult_profile(jsonb),
  app.create_child(text, text, text, date, app.relationship),
  app.update_child(uuid, jsonb),
  app.register_push(uuid, text, app.push_platform, text),
  app.unregister_push(uuid, boolean),
  app.unregister_all_push(),
  app.mark_notice_read(uuid)
  to authenticated;

revoke all on function
  app.require_actor(), app.require_guardian(uuid), app.require_managing(uuid), app.display_name(uuid),
  app.valid_name(text), app.write_audit(text, uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb, uuid),
  app.notify(uuid, app.notice_kind, app.notice_audience, uuid, uuid, bigint, jsonb),
  app.notify_guardians(uuid, app.notice_kind, app.notice_audience, uuid[], uuid, bigint, jsonb),
  app.record_system_event(text, jsonb), app.dispatch_claim(int),
  app.dispatch_mark(bigint, app.push_status, text, text, interval)
  from authenticated;

grant execute on function
  app.record_system_event(text, jsonb),
  app.dispatch_claim(int),
  app.dispatch_mark(bigint, app.push_status, text, text, interval)
  to api_service;
