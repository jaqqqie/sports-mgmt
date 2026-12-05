-- 63 registration: helpers, commands, reads (data-model 009 §3). Re-created functions are copied from their live bodies
-- (migration 62 state), changing only what the data model names: each changed line is marked "-- 009".
--
-- Lock order, everywhere (research R9): org row (admin commands, through require_permission) -> season (for share, or the
-- UPDATE itself) -> window (for share by register_child, for update by window commands and archive_season) -> child
-- (for update) -> registration (for update) -> division (for share by register and place; for update by remove_division).

------------------------------------------------------------------------------------------------------------
-- 3.1 helpers (internal: granted to no app role)
------------------------------------------------------------------------------------------------------------
-- Checked in this order: archived, ended, not_opened, closed, closed_date, open (America/Chicago through org_today).
create function app.registration_state(p_season app.season, p_window app.registration_window, p_at timestamptz default now())
returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := app.org_today(p_season.organization_id, p_at);
begin
  if p_season.archived_at is not null then
    return 'archived';
  end if;
  if v_today > p_season.end_date then
    return 'ended';
  end if;
  if p_window is null or p_window.season_id is null then
    return 'not_opened';
  end if;
  if p_window.status = 'closed' then
    return 'closed';
  end if;
  if p_window.close_date is not null and v_today > p_window.close_date then
    return 'closed_date';
  end if;
  return 'open';
end $$;

create function app.write_registration_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid,
  p_child uuid, p_before jsonb, p_after jsonb)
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
                           child_id, organization_ids, season_id, division_id, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action,
          p_child, array[p_org], p_season, p_division, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function app.registration_state(app.season, app.registration_window, timestamptz),
  app.write_registration_audit(text, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb)
  from public, anon, authenticated, service_role, api_service;

------------------------------------------------------------------------------------------------------------
-- 3.2 window commands (lock order: org -> season for share -> window for update)
------------------------------------------------------------------------------------------------------------
create function app.open_registration(p_org uuid, p_season uuid, p_expected_version int, p_close_date date, p_code text)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; w app.registration_window; v_state text; v_today date; v_version int;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();

  select * into s from app.season x where x.id = p_season and x.organization_id = p_org for share;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  select * into w from app.registration_window x where x.season_id = s.id for update;
  if (found and p_expected_version is distinct from w.version) or (not found and p_expected_version is not null) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;

  v_state := app.registration_state(s, w);
  if v_state = 'open' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'already_open';
  end if;
  if v_state = 'ended' then
    raise exception 'season_ended' using errcode = 'SM044';
  end if;
  if not exists (select 1 from app.division d where d.season_id = s.id) then
    raise exception 'no_divisions' using errcode = 'SM043';
  end if;
  v_today := app.org_today(p_org);
  if p_close_date is not null and (p_close_date < v_today or p_close_date > s.end_date) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'closeDate';
  end if;

  if w.season_id is null then
    if p_code is null or p_code !~ '^[A-Za-z0-9_-]{22}$' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'code';
    end if;
    begin
      insert into app.registration_window (season_id, organization_id, code, status, close_date, opened_by_adult_id, opened_at,
                                           updated_by_adult_id)
      values (s.id, p_org, p_code, 'open', p_close_date, v_actor, now(), v_actor)
      returning version into v_version;
    exception when unique_violation then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'code';
    end;
    perform app.write_registration_audit('registration_window.opened', v_actor, p_org, s.id, null, null, null,
      jsonb_build_object('status', 'open', 'closeDate', p_close_date, 'seasonName', s.name));
  else
    update app.registration_window set status = 'open', close_date = p_close_date, opened_by_adult_id = v_actor, opened_at = now(),
           closed_by_adult_id = null, closed_at = null, closed_reason = null, updated_by_adult_id = v_actor
     where season_id = s.id
    returning version into v_version;
    perform app.write_registration_audit('registration_window.opened', v_actor, p_org, s.id, null, null,
      jsonb_build_object('status', w.status, 'closeDate', w.close_date),
      jsonb_build_object('status', 'open', 'closeDate', p_close_date, 'seasonName', s.name));
  end if;
  return v_version;
end $$;

create function app.close_registration(p_org uuid, p_season uuid, p_expected_version int) returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; w app.registration_window; v_version int;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();

  select * into s from app.season x where x.id = p_season and x.organization_id = p_org for share;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  select * into w from app.registration_window x where x.season_id = s.id for update;
  if (found and p_expected_version is distinct from w.version) or (not found and p_expected_version is not null) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if w.season_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if app.registration_state(s, w) <> 'open' then
    return w.version;
  end if;

  update app.registration_window set status = 'closed', closed_reason = 'admin', closed_by_adult_id = v_actor, closed_at = now(),
         updated_by_adult_id = v_actor
   where season_id = s.id
  returning version into v_version;
  perform app.write_registration_audit('registration_window.closed', v_actor, p_org, s.id, null, null,
    jsonb_build_object('status', 'open', 'closeDate', w.close_date),
    jsonb_build_object('status', 'closed', 'seasonName', s.name));
  return v_version;
end $$;

create function app.set_registration_close_date(p_org uuid, p_season uuid, p_expected_version int, p_close_date date)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; w app.registration_window; v_version int;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();

  select * into s from app.season x where x.id = p_season and x.organization_id = p_org for share;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  select * into w from app.registration_window x where x.season_id = s.id for update;
  if (found and p_expected_version is distinct from w.version) or (not found and p_expected_version is not null) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if app.registration_state(s, w) <> 'open' then
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;
  if p_close_date is not null and (p_close_date < app.org_today(p_org) or p_close_date > s.end_date) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'closeDate';
  end if;
  if p_close_date is not distinct from w.close_date then
    return w.version;
  end if;

  update app.registration_window set close_date = p_close_date, updated_by_adult_id = v_actor
   where season_id = s.id
  returning version into v_version;
  perform app.write_registration_audit('registration_window.close_date_changed', v_actor, p_org, s.id, null, null,
    jsonb_build_object('closeDate', w.close_date),
    jsonb_build_object('closeDate', p_close_date, 'seasonName', s.name));
  return v_version;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.3 guardian commands (lock order: season for share -> window for share -> child for update -> division for share)
------------------------------------------------------------------------------------------------------------
create function app.register_child(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid,
  p_wording_version text)
returns table (registration_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season; r app.season_registration; v_div app.division;
        v_org app.organization; v_child app.child; v_entry bigint; v_constraint text;
begin
  perform app.require_actor();
  v_actor := authz.current_adult_id();
  if p_id is null or p_grade is null or p_wording_version is null or p_wording_version !~ '^registration\.sharing\.v[0-9]+$' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;

  select * into r from app.season_registration x where x.id = p_id;
  if found then
    if r.child_id = p_child and r.season_id = w.season_id and r.registered_by_adult_id = v_actor then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  select * into s from app.season x where x.id = w.season_id for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into w from app.registration_window x where x.season_id = s.id for share;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if app.registration_state(s, w) <> 'open' then
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;

  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into v_child from app.child c where c.id = p_child for update;
  -- a retry of the same request that finished while this one waited for the child lock is a replay
  select * into r from app.season_registration x where x.id = p_id;
  if found then
    if r.child_id = p_child and r.season_id = s.id and r.registered_by_adult_id = v_actor then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from app.season_registration x where x.child_id = p_child and x.season_id = s.id and x.status = 'active') then
    raise exception 'already_registered' using errcode = 'SM041';
  end if;

  if p_division is not null then
    select * into v_div from app.division d where d.id = p_division and d.season_id = s.id for share;
    if not found then
      raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
    end if;
  end if;

  begin
    insert into app.season_registration (id, organization_id, season_id, division_id, child_id, grade, registered_by_adult_id,
                                         sharing_wording_version, updated_by_adult_id)
    values (p_id, s.organization_id, s.id, p_division, p_child, p_grade, v_actor, p_wording_version, v_actor);
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'season_registration_one_active' then
      raise exception 'already_registered' using errcode = 'SM041';
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end;

  select * into v_org from app.organization o where o.id = s.organization_id;
  v_entry := app.write_registration_audit('registration.created', v_actor, s.organization_id, s.id, p_division, p_child, null,
    jsonb_build_object('status', 'active', 'grade', p_grade, 'divisionId', p_division, 'divisionName', v_div.name,
                       'seasonName', s.name, 'orgName', v_org.name, 'childFirstName', v_child.first_name,
                       'childLastName', v_child.last_name, 'sharingWordingVersion', p_wording_version));
  perform app.notify_guardians(p_child, 'registration_made', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                       'seasonName', s.name, 'orgName', v_org.name));
  return query select p_id, false;
end $$;

-- Lock order: registration for update only (the season is read, not locked: nothing else is taken after it).
create function app.withdraw_registration(p_registration uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; v_org app.organization; v_child app.child;
        v_division_name text; v_entry bigint;
begin
  perform app.require_actor();
  v_actor := authz.current_adult_id();

  select * into r from app.season_registration x where x.id = p_registration for update;
  if not found or r.child_id not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = r.season_id;
  if app.org_today(s.organization_id) >= s.start_date then
    raise exception 'season_started' using errcode = 'SM042';
  end if;

  select d.name into v_division_name from app.division d where d.id = r.division_id;
  select * into v_org from app.organization o where o.id = s.organization_id;
  select * into v_child from app.child c where c.id = r.child_id;
  update app.season_registration set status = 'withdrawn', ended_by_adult_id = v_actor, ended_at = now(),
         updated_by_adult_id = v_actor
   where id = r.id;
  v_entry := app.write_registration_audit('registration.withdrawn', v_actor, s.organization_id, s.id, r.division_id, r.child_id,
    jsonb_build_object('status', 'active', 'divisionId', r.division_id, 'divisionName', v_division_name),
    jsonb_build_object('status', 'withdrawn', 'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  perform app.notify_guardians(r.child_id, 'registration_withdrawn', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                       'seasonName', s.name, 'orgName', v_org.name));
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.4 admin registration commands (lock order: org -> season for share -> registration for update -> division for share)
------------------------------------------------------------------------------------------------------------
create function app.place_registration(p_org uuid, p_registration uuid, p_expected_version int, p_division uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; d app.division; v_org app.organization; v_child app.child;
        v_from_name text; v_season uuid; v_version int; v_entry bigint; v_kind app.notice_kind;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();

  select x.season_id into v_season from app.season_registration x where x.id = p_registration and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = v_season for share;
  select * into r from app.season_registration x where x.id = p_registration and x.organization_id = p_org for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> r.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if p_division is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into d from app.division x where x.id = p_division and x.season_id = r.season_id for share;
  if not found then
    raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
  end if;
  if r.division_id is not distinct from d.id then
    return r.version;
  end if;

  select x.name into v_from_name from app.division x where x.id = r.division_id;
  select * into v_org from app.organization o where o.id = p_org;
  select * into v_child from app.child c where c.id = r.child_id;
  update app.season_registration set division_id = d.id, updated_by_adult_id = v_actor where id = r.id
  returning version into v_version;
  v_kind := case when r.division_id is null then 'registration_placed'::app.notice_kind else 'registration_moved'::app.notice_kind end;
  v_entry := app.write_registration_audit(case when r.division_id is null then 'registration.placed' else 'registration.moved' end,
    v_actor, p_org, s.id, d.id, r.child_id,
    jsonb_build_object('divisionId', r.division_id, 'divisionName', v_from_name),
    jsonb_build_object('divisionId', d.id, 'divisionName', d.name, 'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  perform app.notify_guardians(r.child_id, v_kind, 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('childFirstName', v_child.first_name, 'seasonName', s.name, 'orgName', v_org.name,
                       'divisionName', d.name));
  return v_version;
end $$;

create function app.remove_registration(p_org uuid, p_registration uuid, p_expected_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; v_org app.organization; v_child app.child;
        v_division_name text; v_season uuid; v_entry bigint;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();

  select x.season_id into v_season from app.season_registration x where x.id = p_registration and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = v_season for share;
  select * into r from app.season_registration x where x.id = p_registration and x.organization_id = p_org for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> r.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;

  select d.name into v_division_name from app.division d where d.id = r.division_id;
  select * into v_org from app.organization o where o.id = p_org;
  select * into v_child from app.child c where c.id = r.child_id;
  update app.season_registration set status = 'removed', ended_by_adult_id = v_actor, ended_at = now(),
         updated_by_adult_id = v_actor
   where id = r.id;
  v_entry := app.write_registration_audit('registration.removed', v_actor, p_org, s.id, r.division_id, r.child_id,
    jsonb_build_object('status', 'active', 'divisionId', r.division_id, 'divisionName', v_division_name),
    jsonb_build_object('status', 'removed', 'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  perform app.notify_guardians(r.child_id, 'registration_removed', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('childFirstName', v_child.first_name, 'seasonName', s.name, 'orgName', v_org.name));
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.5 reads (each states its exact columns)
------------------------------------------------------------------------------------------------------------
create function app.season_registration_rows(p_org uuid, p_season uuid)
returns table (registration_id uuid, child_first_name text, child_last_name text, date_of_birth date, grade app.school_grade,
               division_id uuid, registered_at timestamptz, guardian_names text[])
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not authz.has_permission(p_org, 'registrations.read') then
    return;
  end if;
  return query
    select r.id, c.first_name, c.last_name, cs.date_of_birth, r.grade, r.division_id, r.registered_at,
           array(select a.first_name || ' ' || a.last_name
                   from app.guardianship g join app.adult a on a.id = g.adult_id
                  where g.child_id = r.child_id and g.status = 'active'
                  order by g.started_at, g.id)
      from app.season_registration r
      join app.child c on c.id = r.child_id
      join app.child_sensitive cs on cs.child_id = r.child_id
     where r.organization_id = p_org and r.season_id = p_season and r.status = 'active'
     order by r.registered_at desc, r.id desc;
end $$;

create function app.registration_for_org(p_org uuid, p_registration uuid)
returns table (registration_id uuid, season_id uuid, child_first_name text, child_last_name text, date_of_birth date,
               grade app.school_grade, division_id uuid, registered_by_name text, registered_by_is_me boolean,
               registered_at timestamptz, version int, updated_at timestamptz, updated_by_name text, updated_by_is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id();
begin
  if not authz.has_permission(p_org, 'registrations.read') then
    return;
  end if;
  return query
    select r.id, r.season_id, c.first_name, c.last_name, cs.date_of_birth, r.grade, r.division_id,
           app.display_name(r.registered_by_adult_id), r.registered_by_adult_id = v_me,
           r.registered_at, r.version, r.updated_at, app.display_name(r.updated_by_adult_id), r.updated_by_adult_id = v_me
      from app.season_registration r
      join app.child c on c.id = r.child_id
      join app.child_sensitive cs on cs.child_id = r.child_id
     where r.id = p_registration and r.organization_id = p_org and r.status = 'active';
end $$;

create function app.registration_guardians_for_org(p_org uuid, p_registration uuid)
returns table (first_name text, last_name text, phone_e164 text, email text, is_registrant boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not authz.has_permission(p_org, 'registrations.read') then
    return;
  end if;
  return query
    select a.first_name, a.last_name, ap.phone_e164, (select u.email::text from auth.users u where u.id = a.id),
           a.id = r.registered_by_adult_id
      from app.season_registration r
      join app.guardianship g on g.child_id = r.child_id and g.status = 'active'
      join app.adult a on a.id = g.adult_id
      join app.adult_private ap on ap.adult_id = a.id
     where r.id = p_registration and r.organization_id = p_org and r.status = 'active'
     order by g.started_at, g.id;
end $$;

create function app.registration_link(p_code text)
returns table (state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date,
               age_as_of date, close_date date, divisions jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare w app.registration_window; s app.season; v_state text; v_org text;
begin
  -- 009: STABLE actor check, as migration 47 does (app.require_actor() is VOLATILE; same refusals SM001/SM008).
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    return query select 'invalid'::text, null::uuid, null::text, null::text, null::app.sport, null::date, null::date,
                        null::date, null::date, null::jsonb;
    return;
  end if;
  select * into s from app.season x where x.id = w.season_id;
  select o.name into v_org from app.organization o where o.id = s.organization_id;
  v_state := app.registration_state(s, w);
  if v_state = 'open' then
    return query
      select 'open'::text, s.id, v_org, s.name, s.sport, s.start_date, s.end_date, s.age_as_of, w.close_date,
             coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'basis', d.basis,
                                                           'rangeFrom', d.range_from, 'rangeTo', d.range_to,
                                                           'weightLimitLb', d.weight_limit_lb)
                                        order by d.basis, d.range_from, d.range_to, lower(d.name), d.id)
                         from app.division d where d.season_id = s.id), '[]'::jsonb);
  else
    return query
      select case when v_state in ('closed', 'closed_date') then 'closed' else 'not_open' end,
             null::uuid, v_org, s.name, null::app.sport, null::date, null::date, null::date, null::date, null::jsonb;
  end if;
end $$;

create function app.registration_link_children(p_code text)
returns table (child_id uuid, first_name text, last_name text, preferred_name text, date_of_birth date,
               registration_id uuid, division_name text, guardians jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid; w app.registration_window; s app.season;
begin
  -- 009: STABLE actor check, as migration 47 does (app.require_actor() is VOLATILE; same refusals SM001/SM008).
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  v_me := authz.current_adult_id();
  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    return;
  end if;
  select * into s from app.season x where x.id = w.season_id;
  if app.registration_state(s, w) <> 'open' then
    return;
  end if;
  return query
    select c.id, c.first_name, c.last_name, c.preferred_name, cs.date_of_birth, r.id, d.name,
           coalesce((select jsonb_agg(jsonb_build_object('firstName', a.first_name, 'lastName', a.last_name, 'isMe', a.id = v_me)
                                      order by g.started_at, g.id)
                       from app.guardianship g join app.adult a on a.id = g.adult_id
                      where g.child_id = c.id and g.status = 'active'), '[]'::jsonb)
      from app.child c
      join app.child_sensitive cs on cs.child_id = c.id
      left join app.season_registration r on r.child_id = c.id and r.season_id = s.id and r.status = 'active'
      left join app.division d on d.id = r.division_id
     where c.id in (select authz.my_active_child_ids())
     order by c.first_name, c.last_name, c.id;
end $$;

create function app.my_child_registrations(p_child uuid)
returns table (registration_id uuid, season_name text, season_start_date date, org_name text, division_name text,
               registered_by_name text, registered_by_is_me boolean, registered_at timestamptz, org_today date)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid;
begin
  -- 009: STABLE actor check, as migration 47 does (app.require_actor() is VOLATILE; same refusals SM001/SM008).
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  v_me := authz.current_adult_id();
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    return;
  end if;
  return query
    select r.id, s.name, s.start_date, o.name, d.name, app.display_name(r.registered_by_adult_id),
           r.registered_by_adult_id = v_me, r.registered_at, app.org_today(s.organization_id)
      from app.season_registration r
      join app.season s on s.id = r.season_id
      join app.organization o on o.id = s.organization_id
      left join app.division d on d.id = r.division_id
     where r.child_id = p_child and r.status = 'active'
     order by s.start_date desc, r.registered_at desc, r.id;
end $$;

revoke all on function app.open_registration(uuid, uuid, int, date, text), app.close_registration(uuid, uuid, int),
  app.set_registration_close_date(uuid, uuid, int, date),
  app.register_child(uuid, text, uuid, app.school_grade, uuid, text), app.withdraw_registration(uuid),
  app.place_registration(uuid, uuid, int, uuid), app.remove_registration(uuid, uuid, int),
  app.season_registration_rows(uuid, uuid), app.registration_for_org(uuid, uuid), app.registration_guardians_for_org(uuid, uuid),
  app.registration_link(text), app.registration_link_children(text), app.my_child_registrations(uuid)
  from public, anon, authenticated, service_role, api_service;
grant execute on function app.open_registration(uuid, uuid, int, date, text), app.close_registration(uuid, uuid, int),
  app.set_registration_close_date(uuid, uuid, int, date),
  app.register_child(uuid, text, uuid, app.school_grade, uuid, text), app.withdraw_registration(uuid),
  app.place_registration(uuid, uuid, int, uuid), app.remove_registration(uuid, uuid, int),
  app.season_registration_rows(uuid, uuid), app.registration_for_org(uuid, uuid), app.registration_guardians_for_org(uuid, uuid),
  app.registration_link(text), app.registration_link_children(text), app.my_child_registrations(uuid)
  to authenticated;

------------------------------------------------------------------------------------------------------------
-- 3.6 re-created functions (bodies as live, migration 62 state)
------------------------------------------------------------------------------------------------------------
-- Body as live (migration 40s), whitelist + orgName, seasonName, divisionName; each must be a JSON string.
create or replace function app.notify(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_child uuid,
  p_invite uuid, p_audit_entry bigint, p_params jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'childFirstName', 'subjectName', 'relationship', 'changedFields',
                              'orgName', 'seasonName', 'divisionName'])) then   -- 009
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from jsonb_each(p_params) e
              where e.key in ('orgName', 'seasonName', 'divisionName') and jsonb_typeof(e.value) <> 'string') then   -- 009
    raise exception 'validation_failed' using errcode = 'SM009';   -- 009
  end if;   -- 009
  insert into app.notice (recipient_adult_id, kind, audience, child_id, invite_id, audit_entry_id, params)
  values (p_recipient, p_kind, p_audience, p_child, p_invite, p_audit_entry, p_params)
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $$;

-- Lock order: org -> season (division_in_org) -> division for update -> counts.
create or replace function app.remove_division(p_org uuid, p_division uuid, p_expected_version integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; d app.division; s app.season; v_count bigint;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
  v_actor := authz.current_adult_id();

  d := app.division_in_org(p_org, p_division);
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> d.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select * into s from app.season x where x.id = d.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  perform 1 from app.division x where x.id = d.id for update;   -- 009
  select count(*) into v_count from app.team t where t.division_id = d.id;
  if v_count > 0 then
    raise exception 'division_not_empty' using errcode = 'SM029', detail = v_count::text;
  end if;
  select count(*) into v_count from app.season_registration r where r.division_id = d.id and r.status = 'active';   -- 009
  if v_count > 0 then   -- 009
    raise exception 'division_has_registrations' using errcode = 'SM039', detail = v_count::text;   -- 009
  end if;   -- 009

  delete from app.division where id = d.id;
  perform app.write_season_audit('division.removed', v_actor, p_org, d.season_id, d.id,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d), null);
end $$;

create or replace function app.delete_season(p_org uuid, p_season uuid, p_expected_version integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
  v_actor := authz.current_adult_id();

  s := app.season_in_org(p_org, p_season);
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> s.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if exists (select 1 from app.division d where d.season_id = s.id) then
    raise exception 'season_not_empty' using errcode = 'SM027';
  end if;
  if exists (select 1 from app.season_registration r where r.season_id = s.id) then   -- 009
    raise exception 'season_has_registrations' using errcode = 'SM045';   -- 009
  end if;   -- 009

  delete from app.season where id = s.id;
  perform app.write_season_audit('season.deleted', v_actor, p_org, s.id, null, app.season_fields_json(s), null);
end $$;

-- Lock order: org -> season (the UPDATE) -> window for update.
create or replace function app.archive_season(p_org uuid, p_season uuid, p_expected_version integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; v_version int; v_closed boolean := false;   -- 009
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
  v_actor := authz.current_adult_id();

  s := app.season_in_org(p_org, p_season);
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> s.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;

  update app.season set archived_at = now(), archived_by_adult_id = v_actor, updated_by_adult_id = v_actor
   where id = s.id
  returning version into v_version;

  perform 1 from app.registration_window w where w.season_id = s.id and w.status = 'open' for update;   -- 009
  if found then   -- 009
    update app.registration_window set status = 'closed', closed_reason = 'season_archived', closed_by_adult_id = v_actor,   -- 009
           closed_at = now(), updated_by_adult_id = v_actor where season_id = s.id;   -- 009
    v_closed := true;   -- 009
  end if;   -- 009

  perform app.write_season_audit('season.archived', v_actor, p_org, s.id, null,
    jsonb_build_object('archived', false),
    jsonb_build_object('archived', true, 'seasonName', s.name) || case when v_closed then jsonb_build_object('registrationClosed', true) else '{}'::jsonb end);   -- 009
  return v_version;
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- audit_entry_select (as migration 42) with one more condition on the org branch: registration* entries (their
-- `after` holds children's names) also need registrations.read. The guardian branch (child_id) is unchanged.
-- ---------------------------------------------------------------------------------------------------------
drop policy audit_entry_select on audit.entry;
create policy audit_entry_select on audit.entry for select to authenticated
  using (child_id in (select authz.my_active_child_ids())
         or (organization_ids && array(select authz.my_org_ids_with('activity.read'))
             and (action not like 'registration%'
                  or organization_ids && array(select authz.my_org_ids_with('registrations.read')))));
