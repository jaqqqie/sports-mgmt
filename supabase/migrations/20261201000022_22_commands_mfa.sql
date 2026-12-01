-- 22 MFA attestation functions (api_service only), consent per purpose, and the dispatcher's purpose-aware claim
-- (data-model 002 §6.3, R12).
--
-- The attestation functions are called by the API as api_service WITHOUT user claims, after it verified the caller's
-- JWT and after gotrue accepted a factor or a verify. They take the caller's ids explicitly, and check that the session
-- belongs to the adult. They are granted to no user role, so no user-level SQL can attest its own check. A wrong code is
-- never an exception: the failure row has to commit.

-- Locked until, or null.
create function app.mfa_lock_state(p_adult uuid) returns timestamptz
language sql security definer set search_path = '' as $$
  select app.mfa_locked_until(p_adult)
$$;

-- An attempt reserved before gotrue is asked (pending) counts as a failure until it is settled (a failure) or released
-- (the answer was right, or the provider failed). A crashed request leaves a pending row that ages out like any failure.
alter table app.mfa_failure add column pending boolean not null default false;

-- After a settled failure: the 5th settled failure within 15 minutes marks its row caused_lockout, writes the lockout
-- audit entry and tells the adult and their co-admins, once per window (a lockout row already in the window means the
-- notice went out). The caller holds the adult's lock. Returns the lock that is in force, or null.
create function app.mfa_after_failure(p_adult uuid, p_id bigint) returns timestamptz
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
      p_subject => p_adult, p_after => jsonb_build_object('lockedUntil', v_until));
    perform app.notify_subject_orgs_admins(p_adult, 'admin_mfa_locked_out', '{}', v_audit,
      jsonb_build_object('subjectName', app.display_name(p_adult)));
  end if;
  select max(f.failed_at) + interval '15 minutes' into v_until
    from app.mfa_failure f where f.adult_id = p_adult and f.caused_lockout;
  return case when v_until > now() then v_until end;
end $$;

-- Records one failure in one step (a path that asks no provider). Same lock as reserve/settle.
create function app.mfa_record_failure(p_adult uuid, p_kind text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if p_adult is null or p_kind is null or p_kind <> all (array['mfa']) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  perform app.mfa_lock_adult(p_adult);
  insert into app.mfa_failure (adult_id, kind, failed_at) values (p_adult, p_kind, now()) returning id into v_id;
  return app.mfa_after_failure(p_adult, v_id);
end $$;

-- Before gotrue is asked: under the adult's lock, refuses when the adult is locked (returns the lock, no attempt id),
-- else reserves one attempt (a pending failure). Serializing here is what stops parallel tries passing the count check
-- before any of them is recorded.
create function app.mfa_reserve_attempt(p_adult uuid, p_kind text)
returns table (attempt_id bigint, locked_until timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_until timestamptz; v_id bigint;
begin
  if p_adult is null or p_kind is null or p_kind <> all (array['mfa']) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  perform app.mfa_lock_adult(p_adult);
  v_until := app.mfa_locked_until(p_adult);
  if v_until is not null then
    return query select null::bigint, v_until;
    return;
  end if;
  insert into app.mfa_failure (adult_id, kind, failed_at, pending) values (p_adult, p_kind, now(), true)
  returning id into v_id;
  return query select v_id, null::timestamptz;
end $$;

-- The reserved attempt was wrong: it becomes a settled failure (and may lock). SM001 when it is not a pending attempt.
create function app.mfa_settle_attempt(p_adult uuid, p_attempt bigint) returns timestamptz
language plpgsql security definer set search_path = '' as $$
begin
  perform app.mfa_lock_adult(p_adult);
  update app.mfa_failure set pending = false, failed_at = now()
   where id = p_attempt and adult_id = p_adult and pending;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return app.mfa_after_failure(p_adult, p_attempt);
end $$;

-- The reserved attempt was not a failure (right answer, or the provider failed): it is dropped.
create function app.mfa_release_attempt(p_adult uuid, p_attempt bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.mfa_lock_adult(p_adult);
  delete from app.mfa_failure where id = p_attempt and adult_id = p_adult and pending;
end $$;

-- A gotrue factor an enrolment may adopt: the adult's only one at gotrue, created after their last MFA removal or reset
-- (a leftover from before a reset is never adopted) and within the last hour (an enrolment is a few minutes).
create function app.mfa_enrollable_factor(p_adult uuid, p_auth_factor uuid, p_kind app.mfa_kind, p_verified boolean)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select true from auth.mfa_factors g
     where g.id = p_auth_factor and g.user_id = p_adult
       and g.factor_type::text = case p_kind when 'passkey' then 'webauthn' else 'totp' end
       and (not p_verified or g.status = 'verified')
       and g.created_at > now() - interval '1 hour'
       and g.created_at > coalesce((select max(f.removed_at) from app.mfa_factor f where f.adult_id = p_adult),
                                   '-infinity'::timestamptz)
       and not exists (select 1 from auth.mfa_factors o where o.user_id = p_adult and o.id <> g.id)), false)
$$;

-- The adult has an admin role (SM019) and no active factor (SM020); the session is theirs (SM001); the gotrue factor is
-- verified, theirs, of the matching type, and one this enrolment created (app.mfa_enrollable_factor) (SM009).
-- Records the factor and this session's check, writes the audit entry and tells the adult and their co-admins.
create function app.mfa_record_enrollment(
  p_adult uuid, p_session uuid, p_auth_factor uuid, p_kind app.mfa_kind)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_factor uuid; v_audit bigint;
begin
  perform 1 from app.adult a where a.id = p_adult for update;
  if p_adult is null or not exists (select 1 from app.membership m
                                     where m.adult_id = p_adult and m.status = 'active' and app.role_requires_mfa(m.role)) then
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
    p_subject => p_adult, p_after => jsonb_build_object('kind', p_kind));
  perform app.notify_subject_orgs_admins(p_adult, 'admin_mfa_enrolled', '{}', v_audit,
    jsonb_build_object('subjectName', app.display_name(p_adult), 'method', p_kind));
  return v_factor;
end $$;

-- A passed check for this session. The factor must be the adult's active one and the session theirs (SM001). Upserts.
-- Not audited: a check is a sign-in step, not a change of roles.
create function app.mfa_record_check(p_adult uuid, p_session uuid, p_auth_factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_factor uuid;
begin
  if p_session is null or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_adult) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select f.id into v_factor from app.mfa_factor f
   where f.adult_id = p_adult and f.status = 'active' and f.auth_factor_id = p_auth_factor;
  if v_factor is null then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  insert into app.mfa_check (session_id, adult_id, factor_id, passed_at) values (p_session, p_adult, v_factor, now())
  on conflict (session_id) do update set adult_id = excluded.adult_id, factor_id = excluded.factor_id, passed_at = excluded.passed_at;
end $$;

-- The active factor, if any (the API needs the gotrue id to challenge).
create function app.mfa_active_auth_factor(p_adult uuid) returns table (auth_factor_id uuid, kind app.mfa_kind)
language sql security definer set search_path = '' as $$
  select f.auth_factor_id, f.kind from app.mfa_factor f where f.adult_id = p_adult and f.status = 'active'
$$;

-- The gotrue ids the API must keep (0 or 1 rows); it deletes every other gotrue factor of the adult before a new
-- enrolment (stale cleanup, research R7).
create function app.mfa_trusted_auth_factor_ids(p_adult uuid) returns setof uuid
language sql security definer set search_path = '' as $$
  select f.auth_factor_id from app.mfa_factor f where f.adult_id = p_adult and f.status = 'active'
$$;

-- Daily maintenance: checks whose session is gone or older than 7 days, failures older than 24 hours.
create function app.mfa_cleanup() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from app.mfa_check c
   where c.passed_at < now() - interval '7 days'
      or not exists (select 1 from auth.sessions s where s.id = c.session_id);
  delete from app.mfa_failure f where f.failed_at < now() - interval '24 hours';
end $$;

------------------------------------------------------------------------------------------------------------
-- Consent per purpose (FR-020, Principle VII)
------------------------------------------------------------------------------------------------------------

-- Like app.record_consent, with an explicit purpose. admin_notices needs its own wording (push.admin_notices.v1);
-- a guardian_notices yes goes with the registration (001 rule), so only a "no" is recorded here.
create function app.record_consent_for(
  p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_purpose is null or p_granted is null
     or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'admin_notices' and btrim(p_wording) <> 'push.admin_notices.v1' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $$;

-- Replaces migration 10's: the consent join uses the purpose of the notice being sent (app.notice_purpose) instead of
-- the literal guardian_notices. Same signature and result, so grants and the API dispatcher are unchanged.
create or replace function app.dispatch_claim(p_limit int)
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
                      where c.adult_id = r.adult_id and c.channel = 'push'
                        and c.purpose = app.notice_purpose(n.kind)
                        and c.installation_id = r.installation_id
                      order by c.recorded_at desc, c.id desc limit 1), false) as granted
      from due d
      join app.push_registration r on r.id = d.push_registration_id
      join app.notice n on n.id = d.notice_id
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

revoke all on all functions in schema app from public, anon, service_role;
grant execute on function
  app.mfa_lock_state(uuid),
  app.mfa_record_failure(uuid, text),
  app.mfa_reserve_attempt(uuid, text),
  app.mfa_settle_attempt(uuid, bigint),
  app.mfa_release_attempt(uuid, bigint),
  app.mfa_enrollable_factor(uuid, uuid, app.mfa_kind, boolean),
  app.mfa_record_enrollment(uuid, uuid, uuid, app.mfa_kind),
  app.mfa_record_check(uuid, uuid, uuid),
  app.mfa_active_auth_factor(uuid),
  app.mfa_trusted_auth_factor_ids(uuid),
  app.mfa_cleanup()
  to api_service;
grant execute on function app.record_consent_for(uuid, app.consent_purpose, boolean, text) to authenticated;
