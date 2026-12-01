-- 21 internal helpers and the commands and reads for admins (data-model 002 §6.1, §6.2). Same six steps as 001:
-- resolve the actor (SM001 no live session, SM008 no profile), authorise (SM001 not an admin of the org, existence not
-- revealed; then SM016 no fresh MFA check), validate (SM009), write, write exactly one audit entry, notify.
-- Internal helpers are granted to no role.

------------------------------------------------------------------------------------------------------------
-- Internal helpers
------------------------------------------------------------------------------------------------------------

-- The caller must be an active admin of the org (SM001 otherwise: existence not revealed). Locks the organization row,
-- so admin commands on one organization run one after the other and the limit trigger counts a settled state. The
-- check is repeated after the lock, so a concurrent removal is seen.
create function app.require_org_admin(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_actor();
  if p_org is null or not authz.is_org_admin(p_org) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = p_org for update;
  if not authz.is_org_admin(p_org) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
end $$;

-- As require_org_admin, then SM016 unless this session holds a fresh second-step check.
create function app.require_org_admin_mfa(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_org_admin(p_org);
  if not authz.mfa_fresh() then
    raise exception 'mfa_required' using errcode = 'SM016';
  end if;
end $$;

-- The adult's active organizations, sorted by name then id.
create function app.subject_org_ids(p_adult uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(o.id order by o.name, o.id), '{}'::uuid[])
    from app.organization o
   where exists (select 1 from app.membership m
                  where m.organization_id = o.id and m.adult_id = p_adult
                    and m.status = 'active' and m.role = 'org_admin')
$$;

-- Admin and organization notices are operational (FR-020); everything else is a guardian notice.
create function app.notice_purpose(p_kind app.notice_kind) returns app.consent_purpose
language sql immutable set search_path = '' as $$
  select case when p_kind::text like 'admin\_%' or p_kind::text in ('org_renamed', 'league_renamed')
              then 'admin_notices'::app.consent_purpose
              else 'guardian_notices'::app.consent_purpose end
$$;

-- Exactly one audit.entry for the event (plus entry_sensitive when sensitive values changed). The operator is
-- "Sports app team" and has no adult id (FR-015).
create function app.write_org_audit(
  p_action text,
  p_actor_kind text,
  p_actor uuid,
  p_org_ids uuid[],
  p_league uuid default null,
  p_subject uuid default null,
  p_membership uuid default null,
  p_invite uuid default null,
  p_before jsonb default null,
  p_after jsonb default null,
  p_sens_before jsonb default null,
  p_sens_after jsonb default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_id bigint;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           subject_adult_id, membership_id, invite_id, league_id, organization_ids, before, after)
  values (v_request, p_actor_kind,
          case when p_actor_kind = 'operator' then null else p_actor end,
          case when p_actor_kind = 'operator' then 'Sports app team' else app.display_name(p_actor) end,
          p_action, p_subject, p_membership, p_invite, p_league, p_org_ids, p_before, p_after)
  returning id into v_id;
  if p_sens_before is not null or p_sens_after is not null then
    insert into audit.entry_sensitive (entry_id, before, after) values (v_id, p_sens_before, p_sens_after);
  end if;
  return v_id;
end $$;

-- One notice for one recipient, plus one pending push_outbox row per registration of theirs, in the caller's
-- transaction. Consent is checked at dispatch (Principle VII). params may hold only the allowed keys; the org name is
-- added when the notice is about an organization.
create function app.notify_admin(
  p_recipient uuid,
  p_kind app.notice_kind,
  p_audience app.notice_audience,
  p_org uuid,
  p_admin_invite uuid,
  p_audit_entry bigint,
  p_params jsonb default '{}')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_params jsonb := p_params;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind']))
     or (p_params ? 'method' and (p_params ->> 'method') <> all (array['passkey', 'totp', 'co_admin', 'operator']))
     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator'])) then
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

-- notify_admin() for each ACTIVE admin of the org at call time, except those in p_exclude (usually the actor).
create function app.notify_org_admins(
  p_org uuid,
  p_kind app.notice_kind,
  p_audience app.notice_audience,
  p_exclude uuid[],
  p_admin_invite uuid,
  p_audit_entry bigint,
  p_params jsonb default '{}')
returns int
language plpgsql security definer set search_path = '' as $$
declare v_adult uuid; v_n int := 0;
begin
  for v_adult in
    select m.adult_id from app.membership m
     where m.organization_id = p_org and m.status = 'active' and m.role = 'org_admin'
       and m.adult_id <> all (coalesce(p_exclude, '{}'))
     order by m.started_at, m.id
  loop
    perform app.notify_admin(v_adult, p_kind, p_audience, p_org, p_admin_invite, p_audit_entry, p_params);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- The recipient rule for events that concern an adult across organizations (MFA): the subject (audience 'subject') and
-- the active admins of every organization the subject administers, once each (audience 'admin'), minus p_exclude. A
-- notice's organization is the first of the recipient's own organizations among the subject's, by name. A subject
-- with no active role has no organization to point at and gets nothing.
create function app.notify_subject_orgs_admins(
  p_subject uuid,
  p_kind app.notice_kind,
  p_exclude uuid[],
  p_audit_entry bigint,
  p_params jsonb default '{}')
returns int
language plpgsql security definer set search_path = '' as $$
declare v_orgs uuid[] := app.subject_org_ids(p_subject); r record; v_n int := 0;
begin
  if cardinality(v_orgs) = 0 then
    return 0;
  end if;
  for r in
    select a.adult_id,
           (select u.id from unnest(v_orgs) with ordinality u(id, ord)
             where exists (select 1 from app.membership m2
                            where m2.organization_id = u.id and m2.adult_id = a.adult_id
                              and m2.status = 'active' and m2.role = 'org_admin')
             order by u.ord limit 1) as org_id
      from (select distinct m.adult_id from app.membership m
             where m.organization_id = any (v_orgs) and m.status = 'active' and m.role = 'org_admin') a
     where a.adult_id <> all (coalesce(p_exclude, '{}'))
     order by a.adult_id
  loop
    perform app.notify_admin(r.adult_id, p_kind,
      case when r.adult_id = p_subject then 'subject'::app.notice_audience else 'admin'::app.notice_audience end,
      r.org_id, null, p_audit_entry, p_params);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- A trimmed contact in the form the table accepts, or SM009.
create function app.valid_contact(p_kind app.contact_kind, p_value text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(p_value);
begin
  if p_kind is null or v is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_kind = 'email' then
    v := lower(v);
    if v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  elsif v !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return v;
end $$;

-- The lock (FR-008): once the 5th failure within 15 minutes has been settled (caused_lockout), the adult is locked until
-- 15 minutes after THAT failure, however old the first four are (the count window alone would lift the lock early, when
-- the first failure ages out). Attempts in flight (pending, reserved before calling gotrue) count as failures for the
-- check, so parallel tries cannot overshoot; null when not locked.
create function app.mfa_locked_until(p_adult uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select l.t from (select max(f.failed_at) + interval '15 minutes' as t
                        from app.mfa_failure f where f.adult_id = p_adult and f.caused_lockout) l
      where l.t > now()),
    (select case when count(*) >= 5 then max(f.failed_at) + interval '15 minutes' end
       from app.mfa_failure f where f.adult_id = p_adult and f.failed_at > now() - interval '15 minutes'))
$$;

-- Serializes the MFA attempt bookkeeping of one adult for the rest of the transaction.
create function app.mfa_lock_adult(p_adult uuid) returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('sm:mfa:' || p_adult::text, 0))
$$;

-- Ends all of the adult's gotrue sessions. Deleting the session rows makes gotrue refuse the refresh
-- token and the aal2 gate (app.mfa_fresh_for requires the session row) refuse the access token. Used by every reset.
create function app.end_adult_sessions(p_adult uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from app.mfa_check c where c.adult_id = p_adult;
  delete from auth.sessions s where s.user_id = p_adult;
end $$;

revoke all on function
  app.require_org_admin(uuid), app.require_org_admin_mfa(uuid), app.subject_org_ids(uuid), app.notice_purpose(app.notice_kind),
  app.write_org_audit(text, text, uuid, uuid[], uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb),
  app.notify_admin(uuid, app.notice_kind, app.notice_audience, uuid, uuid, bigint, jsonb),
  app.notify_org_admins(uuid, app.notice_kind, app.notice_audience, uuid[], uuid, bigint, jsonb),
  app.notify_subject_orgs_admins(uuid, app.notice_kind, uuid[], bigint, jsonb),
  app.valid_contact(app.contact_kind, text), app.mfa_locked_until(uuid), app.mfa_lock_adult(uuid),
  app.end_adult_sessions(uuid)
  from public;

------------------------------------------------------------------------------------------------------------
-- Admin invites (FR-013..FR-016, FR-018)
------------------------------------------------------------------------------------------------------------

-- Any admin of the org with a fresh check. The limit trigger (§5.4) applies: SM017.
create function app.create_admin_invite(
  p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_name text; v_contact text; v_id uuid; v_audit bigint;
begin
  perform app.require_org_admin_mfa(p_org);
  v_name := app.valid_name(p_name);
  v_contact := app.valid_contact(p_contact_kind, p_contact_value);
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
  values (p_org, 'adult', v_actor, v_name, p_token_hash)
  returning id into v_id;
  insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
  values (v_id, p_org, p_contact_kind, v_contact);
  v_audit := app.write_org_audit('admin_invite.created', 'adult', v_actor, array[p_org], p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'adult'),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact));
  perform app.notify_org_admins(p_org, 'admin_invite_sent', 'admin', array[v_actor], v_id, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v_name));
  return v_id;
end $$;

-- Any admin with a fresh check, effectively pending only. Replaces the hash and restarts the 7 days; the old link dies.
create function app.reshare_admin_invite(p_invite uuid, p_token_hash bytea) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; v_expires timestamptz := now() + interval '7 days';
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(v.organization_id);
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  update app.admin_invite set token_hash = p_token_hash, expires_at = v_expires, updated_at = now() where id = v.id;
  perform app.write_org_audit('admin_invite.link_reissued', 'adult', v_actor, array[v.organization_id], p_invite => v.id,
    p_after => jsonb_build_object('expiresAt', v_expires));
end $$;

-- Any admin with a fresh check, effectively pending only.
create function app.revoke_admin_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(v.organization_id);
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_org_admins(v.organization_id, 'admin_invite_revoked', 'admin', array[v_actor], v.id,
    app.write_org_audit('admin_invite.revoked', 'adult', v_actor, array[v.organization_id], p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'revoked')),
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name));
end $$;

-- Any adult with a profile. Anything but 'valid' reveals nothing else (FR-014). The inviter opening their own link is
-- 'own_invite' (before 'already_admin').
create function app.lookup_admin_invite(p_token_hash bytea)
returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text,
               org_name text, league_name text, needs_confirmation boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
begin
  select * into v from app.admin_invite i where i.token_hash = p_token_hash;
  if not found or app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    return query select 'invalid'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean;
  elsif v.invited_by_adult_id = v_actor then
    return query select 'own_invite'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean;
  elsif exists (select 1 from app.membership m
                 where m.organization_id = v.organization_id and m.adult_id = v_actor
                   and m.role = v.role and m.status = 'active') then
    return query select 'already_admin'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean;
  else
    return query
      select 'valid'::text, v.id, v.inviter_kind,
             (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
             o.name, l.name, v.inviter_kind = 'adult'
        from app.organization o join app.league l on l.id = o.league_id
       where o.id = v.organization_id;
  end if;
end $$;

-- 'admin' (an operator's invite: admin at once), 'awaiting_confirmation' (a co-admin's invite), or 'already_admin'
-- (the invite closes). SM007 unknown/used/expired, SM010 own invite.
create function app.accept_admin_invite(p_token_hash bytea) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
  v_audit bigint; v_mship uuid; v_name text := app.display_name(app.require_actor());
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

  if exists (select 1 from app.membership m
              where m.organization_id = v.organization_id and m.adult_id = v_actor
                and m.role = v.role and m.status = 'active') then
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
    p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'awaiting_confirmation'));
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_awaiting_confirmation', 'admin', null, v.id, v_audit,
    jsonb_build_object('actorName', v_name, 'subjectName', v.invitee_name));
  perform app.notify_admin(v_actor, 'admin_acceptance_awaiting_confirmation', 'subject', v.organization_id, v.id, v_audit,
    jsonb_build_object('actorName', v_name, 'subjectName', v.invitee_name));
  return 'awaiting_confirmation';
end $$;

-- The invitee declines: every admin is told.
create function app.decline_admin_invite(p_token_hash bytea) returns void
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
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'declined')),
    jsonb_build_object('subjectName', v.invitee_name));
end $$;

-- Any admin with a fresh check, invite effectively awaiting confirmation. The one place an adult's sign-in email is
-- shown to someone else (FR-016, FR-024).
create function app.get_admin_acceptance(p_invite uuid)
returns table (invite_id uuid, organization_id uuid, org_name text, invitee_name text, contact_kind app.contact_kind,
               contact_value text, accepter_first_name text, accepter_last_name text, accepter_email text,
               accepted_at timestamptz, acceptance_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v app.admin_invite%rowtype;
begin
  perform app.require_actor();
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(v.organization_id);
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  return query
    select v.id, v.organization_id, o.name, v.invitee_name, k.contact_kind, k.contact_value,
           a.first_name, a.last_name, u.email::text, v.accepted_at, v.acceptance_expires_at
      from app.admin_invite_contact k, app.organization o, app.adult a, auth.users u
     where k.invite_id = v.id and o.id = v.organization_id
       and a.id = v.accepted_by_adult_id and u.id = v.accepted_by_adult_id;
end $$;

-- Any admin with a fresh check. Moves one unit from invite to membership (net zero for the limit): the invite is
-- updated first.
create function app.confirm_admin_acceptance(p_invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
  v_mship uuid; v_audit bigint; v_params jsonb;
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(v.organization_id);
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation'
     or exists (select 1 from app.membership m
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
    p_after => jsonb_build_object('status', 'confirmed'));
  v_params := jsonb_build_object('actorName', app.display_name(v_actor),
                                 'subjectName', app.display_name(v.accepted_by_adult_id));
  perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_confirmed', 'subject', v.organization_id, v.id, v_audit, v_params);
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_confirmed', 'admin',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
  return v_mship;
end $$;

-- Any admin with a fresh check: "That's not who I invited".
create function app.reject_admin_acceptance(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; v_audit bigint; v_params jsonb;
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(v.organization_id);
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'awaiting_confirmation' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.admin_invite set status = 'rejected', decided_by_adult_id = v_actor where id = v.id;
  v_audit := app.write_org_audit('admin_invite.rejected', 'adult', v_actor, array[v.organization_id],
    p_subject => v.accepted_by_adult_id, p_invite => v.id,
    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected'));
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name);
  perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', v.organization_id, v.id, v_audit, v_params);
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_rejected', 'admin',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
end $$;

------------------------------------------------------------------------------------------------------------
-- Admins: remove, leave, reset the second step (FR-010, FR-012, FR-017)
------------------------------------------------------------------------------------------------------------

-- Any admin with a fresh check. Target: an active membership of the same org, not the actor (SM015: use leave). SM018 when
-- the target is the org's only active admin (cannot happen with the actor excluded; kept for the race).
create function app.remove_admin(p_membership uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; v_audit bigint; v_actor_name text;
begin
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(m.organization_id);
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if m.adult_id = v_actor then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  if not exists (select 1 from app.membership x
                  where x.organization_id = m.organization_id and x.role = 'org_admin' and x.status = 'active'
                    and x.id <> m.id) then
    raise exception 'last_admin' using errcode = 'SM018';
  end if;
  update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = v_actor
   where id = m.id;
  v_audit := app.write_org_audit('admin.removed', 'adult', v_actor, array[m.organization_id],
    p_subject => m.adult_id, p_membership => m.id,
    p_before => jsonb_build_object('status', 'active'),
    p_after => jsonb_build_object('status', 'removed', 'endedBy', 'adult'));
  v_actor_name := app.display_name(v_actor);
  perform app.notify_admin(m.adult_id, 'admin_removed', 'subject', m.organization_id, null, v_audit,
    jsonb_build_object('actorName', v_actor_name));
  perform app.notify_org_admins(m.organization_id, 'admin_removed', 'admin', array[v_actor], null, v_audit,
    jsonb_build_object('actorName', v_actor_name, 'subjectName', app.display_name(m.adult_id)));
end $$;

-- An admin with a fresh check leaves. SM018 when they are the only active admin.
create function app.leave_org(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; v_audit bigint; v_name text := app.display_name(app.require_actor());
begin
  perform app.require_org_admin_mfa(p_org);
  select * into m from app.membership x
   where x.organization_id = p_org and x.adult_id = v_actor and x.role = 'org_admin' and x.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.membership x
                  where x.organization_id = p_org and x.role = 'org_admin' and x.status = 'active' and x.id <> m.id) then
    raise exception 'last_admin' using errcode = 'SM018';
  end if;
  update app.membership set status = 'left', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = v_actor
   where id = m.id;
  v_audit := app.write_org_audit('admin.left', 'adult', v_actor, array[p_org],
    p_subject => v_actor, p_membership => m.id,
    p_before => jsonb_build_object('status', 'active'), p_after => jsonb_build_object('status', 'left'));
  perform app.notify_org_admins(p_org, 'admin_left', 'admin', array[v_actor], null, v_audit,
    jsonb_build_object('actorName', v_name, 'subjectName', v_name));
end $$;

-- Any admin with a fresh check resets a co-admin's second step: marks their factor removed and returns the gotrue factor
-- id for the API to delete, and ends all of the target's sessions (a stolen session must not outlive the reset). Gives the
-- resetter no access to the other account (US3-3).
create function app.reset_admin_mfa(p_membership uuid)
returns table (adult_id uuid, auth_factor_id uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; f app.mfa_factor%rowtype; v_audit bigint; v_params jsonb;
begin
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_org_admin_mfa(m.organization_id);
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if m.adult_id = v_actor then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  select * into f from app.mfa_factor x where x.adult_id = m.adult_id and x.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  update app.mfa_factor set status = 'removed', removed_at = now(), removed_reason = 'co_admin_reset',
         removed_by_kind = 'adult', removed_by_adult_id = v_actor where id = f.id;
  perform app.end_adult_sessions(m.adult_id);
  v_audit := app.write_org_audit('admin.mfa_reset', 'adult', v_actor, app.subject_org_ids(m.adult_id),
    p_subject => m.adult_id, p_before => jsonb_build_object('factorStatus', 'active'),
    p_after => jsonb_build_object('factorStatus', 'removed', 'method', 'co_admin'));
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', app.display_name(m.adult_id),
                                 'method', 'co_admin');
  perform app.notify_subject_orgs_admins(m.adult_id, 'admin_mfa_reset', array[v_actor], v_audit, v_params);
  return query select m.adult_id, f.auth_factor_id;
end $$;

------------------------------------------------------------------------------------------------------------
-- Reads
------------------------------------------------------------------------------------------------------------

-- Self; needs no MFA check. factor_kind is null without an active factor; 
create function app.my_mfa_status()
returns table (admin_org_count int, factor_kind app.mfa_kind, check_fresh boolean, check_expires_at timestamptz,
               locked_until timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v_fresh boolean := authz.mfa_fresh();
begin
  return query
    select (select count(*)::int from authz.my_admin_org_ids()),
           (select f.kind from app.mfa_factor f where f.adult_id = v_actor and f.status = 'active'),
           v_fresh,
           case when v_fresh then (select c.passed_at + interval '7 days' from app.mfa_check c
                                    where c.session_id = authz.current_session_id()) end,
           app.mfa_locked_until(v_actor);
end $$;

-- True when the caller is an active admin of the invite's org and the invite awaits confirmation. No MFA check
-- needed: the notices API uses it to decide whether a notice can offer the confirm screen (the invite rows
-- themselves are readable only under a fresh check).
create function app.admin_invite_awaiting_for_me(p_invite uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (
    select 1 from app.admin_invite i
     where i.id = p_invite
       and i.organization_id in (select authz.my_admin_org_ids())
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) = 'awaiting_confirmation'),
    false)
$$;

revoke all on all functions in schema app from public, anon, service_role;
grant execute on function
  app.create_admin_invite(uuid, text, app.contact_kind, text, bytea),
  app.reshare_admin_invite(uuid, bytea),
  app.revoke_admin_invite(uuid),
  app.lookup_admin_invite(bytea),
  app.accept_admin_invite(bytea),
  app.decline_admin_invite(bytea),
  app.get_admin_acceptance(uuid),
  app.confirm_admin_acceptance(uuid),
  app.reject_admin_acceptance(uuid),
  app.remove_admin(uuid),
  app.leave_org(uuid),
  app.reset_admin_mfa(uuid),
  app.my_mfa_status(),
  app.admin_invite_awaiting_for_me(uuid)
  to authenticated;
