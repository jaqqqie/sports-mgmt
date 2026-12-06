-- 66 rosters: helpers, commands, reads (data-model 010 §3). Re-created functions are copied from their live bodies
-- (migration 63 state, pg_get_functiondef after a reset), changing only what the data model names: each changed line is
-- marked "-- 010".
--
-- Lock order, everywhere (extends 009's research R9): org row (require_permission) -> season (for share) -> team (for share)
-- -> registrations (for update, ascending id) -> team spots (the sync trigger) -> division. A guardian's withdraw takes only
-- its registration row, then its spot (the trigger), so there is no cycle.

------------------------------------------------------------------------------------------------------------
-- 3.1 internal helpers (granted to no app role)
------------------------------------------------------------------------------------------------------------
create function app.write_roster_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_team uuid,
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
                           child_id, organization_ids, season_id, division_id, team_id, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action,
          p_child, array[p_org], p_season, p_division, p_team, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

-- The caller holds the registration row lock and has checked every rule. One UPDATE (the sync trigger writes the spot,
-- bump_version bumps), one audit entry and one notice set per change.
create function app.apply_team_change(p_actor uuid, p_registration uuid, p_team uuid)
returns table (version int, change text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare r app.season_registration; s app.season; v_org app.organization; v_child app.child; d app.division;
        v_old_name text; v_new_name text; v_version int; v_change text; v_entry bigint; v_kind app.notice_kind;
        v_team_for_entry uuid; v_params jsonb;
begin
  select * into r from app.season_registration x where x.id = p_registration;
  select * into s from app.season x where x.id = r.season_id;
  select * into v_org from app.organization o where o.id = r.organization_id;
  select * into v_child from app.child c where c.id = r.child_id;
  select * into d from app.division x where x.id = r.division_id;
  select x.name into v_old_name from app.team x where x.id = r.team_id;
  select x.name into v_new_name from app.team x where x.id = p_team;
  v_change := case when r.team_id is null then 'added' when p_team is null then 'taken_off' else 'moved' end;

  update app.season_registration set team_id = p_team, updated_by_adult_id = p_actor where id = r.id
  returning season_registration.version into v_version;

  v_team_for_entry := coalesce(p_team, r.team_id);
  v_entry := app.write_roster_audit(
    case v_change when 'added' then 'registration.team_put_on' when 'moved' then 'registration.team_moved'
                  else 'registration.team_taken_off' end,
    p_actor, r.organization_id, s.id, r.division_id, v_team_for_entry, r.child_id,
    jsonb_build_object('teamId', r.team_id, 'teamName', v_old_name),
    jsonb_build_object('teamId', p_team, 'teamName', v_new_name, 'divisionId', d.id, 'divisionName', d.name,
                       'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  v_kind := case v_change when 'added' then 'registration_team_put_on'::app.notice_kind
                          when 'moved' then 'registration_team_moved'::app.notice_kind
                          else 'registration_team_taken_off'::app.notice_kind end;
  v_params := jsonb_build_object('childFirstName', v_child.first_name, 'orgName', v_org.name, 'seasonName', s.name,
                                 'teamName', coalesce(v_new_name, v_old_name));
  if v_change = 'moved' then
    v_params := v_params || jsonb_build_object('fromTeamName', v_old_name);
  end if;
  perform app.notify_guardians(r.child_id, v_kind, 'guardian', array[p_actor], null, v_entry, v_params);

  return query select v_version, v_change;
end $$;

revoke all on function app.write_roster_audit(text, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb),
  app.apply_team_change(uuid, uuid, uuid)
  from public, anon, authenticated, service_role, api_service;

------------------------------------------------------------------------------------------------------------
-- 3.2 admin commands (lock order: org -> season for share -> team for share -> registrations for update)
------------------------------------------------------------------------------------------------------------
-- Checked in this order: permission, registration exists (SM023), version given (SM009), version (SM022, detail = the
-- registration id; version FIRST), active (SM023), season archived (SM026), unchanged (return the version, write nothing),
-- needs a division (SM009 needsDivision), team in the registration's season and division (SM023 teamId), team archived (SM030).
create function app.set_registration_team(p_org uuid, p_registration uuid, p_expected_version int, p_team uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; t app.team; v_season uuid; v_version int;
begin
  perform app.require_permission(p_org, 'rosters.manage');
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
    raise exception 'edit_conflict' using errcode = 'SM022', detail = p_registration::text;
  end if;
  if r.status <> 'active' then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if r.team_id is not distinct from p_team then
    return r.version;
  end if;
  if p_team is not null then
    if r.division_id is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'needsDivision';
    end if;
    select * into t from app.team x where x.id = p_team and x.organization_id = p_org for share;
    if not found or t.season_id <> r.season_id or t.division_id <> r.division_id then
      raise exception 'gone' using errcode = 'SM023', detail = 'teamId';
    end if;
    if t.archived_at is not null then
      raise exception 'team_archived' using errcode = 'SM030';
    end if;
  end if;

  select a.version into v_version from app.apply_team_change(v_actor, r.id, p_team) a;
  return v_version;
end $$;

-- All or nothing: the first refusal aborts the call, and with it the API's transaction. Checked in this order: permission,
-- the list (SM009), team exists in the org (SM023 teamId), every listed registration exists in the org (SM023), every
-- version (SM022, detail = the stale registration id; any stale row saves nothing), season archived (SM026), team archived
-- (SM030), then per row in id order: active (SM023), unchanged, no division (SM009 needsDivision), same division as the
-- team (SM023 teamId), write.
create function app.add_registrations_to_team(p_org uuid, p_team uuid, p_items jsonb)
returns table (registration_id uuid, version int, change text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid; t app.team; s app.season; it jsonb; v_ids uuid[] := array[]::uuid[]; v_id uuid; v_versions jsonb := '{}'::jsonb;
        v_ev numeric; r app.season_registration; v_rows int; v_new int; v_change text;
begin
  perform app.require_permission(p_org, 'rosters.manage');
  v_actor := authz.current_adult_id();

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 500 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  begin
    for it in select e from jsonb_array_elements(p_items) e loop
      if jsonb_typeof(it) <> 'object'
         or (select count(*) from jsonb_object_keys(it) k) <> 2
         or not (it ? 'registrationId' and it ? 'expectedVersion')
         or jsonb_typeof(it -> 'registrationId') <> 'string'
         or jsonb_typeof(it -> 'expectedVersion') <> 'number' then
        raise exception 'validation_failed' using errcode = 'SM009';
      end if;
      v_id := (it ->> 'registrationId')::uuid;
      v_ev := (it ->> 'expectedVersion')::numeric;
      if v_ev <> trunc(v_ev) or v_ev < 1 or v_ev > 2147483647 or v_id = any (v_ids) then
        raise exception 'validation_failed' using errcode = 'SM009';
      end if;
      v_ids := v_ids || v_id;
      v_versions := v_versions || jsonb_build_object(v_id::text, v_ev::int);
    end loop;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'validation_failed' using errcode = 'SM009';
  end;

  select * into t from app.team x where x.id = p_team and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023', detail = 'teamId';
  end if;
  select * into s from app.season x where x.id = t.season_id for share;
  select * into t from app.team x where x.id = p_team and x.organization_id = p_org for share;

  select count(*) into v_rows from (
    select 1 from app.season_registration x where x.id = any (v_ids) and x.organization_id = p_org order by x.id for update) l;
  if v_rows <> cardinality(v_ids) then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  for r in select * from app.season_registration x where x.id = any (v_ids) order by x.id loop
    if (v_versions ->> r.id::text)::int <> r.version then
      raise exception 'edit_conflict' using errcode = 'SM022', detail = r.id::text;
    end if;
  end loop;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;

  for r in select * from app.season_registration x where x.id = any (v_ids) order by x.id loop
    if r.status <> 'active' then
      raise exception 'gone' using errcode = 'SM023';
    end if;
    if r.team_id is not distinct from p_team then
      return query select r.id, r.version, 'unchanged'::text;
      continue;
    end if;
    if r.division_id is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'needsDivision';
    end if;
    if r.division_id is distinct from t.division_id or r.season_id <> t.season_id then
      raise exception 'gone' using errcode = 'SM023', detail = 'teamId';
    end if;
    select a.version, a.change into v_new, v_change from app.apply_team_change(v_actor, r.id, p_team) a;
    return query select r.id, v_new, v_change;
  end loop;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.3 re-created commands (bodies as migration 63 / 44 / 45 / 62 live; changed lines marked "-- 010")
------------------------------------------------------------------------------------------------------------
create or replace function app.notify(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_child uuid,
  p_invite uuid, p_audit_entry bigint, p_params jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'childFirstName', 'subjectName', 'relationship', 'changedFields',
                              'orgName', 'seasonName', 'divisionName', 'teamName', 'fromTeamName'])) then   -- 010
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from jsonb_each(p_params) e
              where e.key in ('orgName', 'seasonName', 'divisionName', 'teamName', 'fromTeamName') and jsonb_typeof(e.value) <> 'string') then   -- 010
    raise exception 'validation_failed' using errcode = 'SM009';   -- 009
  end if;   -- 009
  insert into app.notice (recipient_adult_id, kind, audience, child_id, invite_id, audit_entry_id, params)
  values (p_recipient, p_kind, p_audience, p_child, p_invite, p_audit_entry, p_params)
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $$;

create or replace function app.withdraw_registration(p_registration uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; v_org app.organization; v_child app.child;
        v_division_name text; v_entry bigint; v_team_name text;   -- 010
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
  select t.name into v_team_name from app.team t where t.id = r.team_id;   -- 010
  select * into v_org from app.organization o where o.id = s.organization_id;
  select * into v_child from app.child c where c.id = r.child_id;
  update app.season_registration set status = 'withdrawn', ended_by_adult_id = v_actor, ended_at = now(),
         updated_by_adult_id = v_actor, team_id = null   -- 010
   where id = r.id;
  v_entry := app.write_registration_audit('registration.withdrawn', v_actor, s.organization_id, s.id, r.division_id, r.child_id,
    jsonb_build_object('status', 'active', 'divisionId', r.division_id, 'divisionName', v_division_name)
      || case when r.team_id is not null then jsonb_build_object('teamId', r.team_id, 'teamName', v_team_name) else '{}'::jsonb end,   -- 010
    jsonb_build_object('status', 'withdrawn', 'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  perform app.notify_guardians(r.child_id, 'registration_withdrawn', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                       'seasonName', s.name, 'orgName', v_org.name));
end $$;

create or replace function app.remove_registration(p_org uuid, p_registration uuid, p_expected_version integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; v_org app.organization; v_child app.child;
        v_division_name text; v_season uuid; v_entry bigint; v_team_name text;   -- 010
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
  select t.name into v_team_name from app.team t where t.id = r.team_id;   -- 010
  select * into v_org from app.organization o where o.id = p_org;
  select * into v_child from app.child c where c.id = r.child_id;
  update app.season_registration set status = 'removed', ended_by_adult_id = v_actor, ended_at = now(),
         updated_by_adult_id = v_actor, team_id = null   -- 010
   where id = r.id;
  v_entry := app.write_registration_audit('registration.removed', v_actor, p_org, s.id, r.division_id, r.child_id,
    jsonb_build_object('status', 'active', 'divisionId', r.division_id, 'divisionName', v_division_name)
      || case when r.team_id is not null then jsonb_build_object('teamId', r.team_id, 'teamName', v_team_name) else '{}'::jsonb end,   -- 010
    jsonb_build_object('status', 'removed', 'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  perform app.notify_guardians(r.child_id, 'registration_removed', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('childFirstName', v_child.first_name, 'seasonName', s.name, 'orgName', v_org.name));
end $$;

create or replace function app.place_registration(p_org uuid, p_registration uuid, p_expected_version integer, p_division uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; r app.season_registration; s app.season; d app.division; v_org app.organization; v_child app.child;
        v_from_name text; v_season uuid; v_version int; v_entry bigint; v_kind app.notice_kind; v_team_name text;   -- 010
        v_params jsonb;   -- 010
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
  select x.name into v_team_name from app.team x where x.id = r.team_id;   -- 010
  select * into v_org from app.organization o where o.id = p_org;
  select * into v_child from app.child c where c.id = r.child_id;
  update app.season_registration set division_id = d.id, updated_by_adult_id = v_actor, team_id = null where id = r.id   -- 010
  returning version into v_version;
  v_kind := case when r.division_id is null then 'registration_placed'::app.notice_kind else 'registration_moved'::app.notice_kind end;
  v_entry := app.write_registration_audit(case when r.division_id is null then 'registration.placed' else 'registration.moved' end,
    v_actor, p_org, s.id, d.id, r.child_id,
    jsonb_build_object('divisionId', r.division_id, 'divisionName', v_from_name)
      || case when r.team_id is not null then jsonb_build_object('teamId', r.team_id, 'teamName', v_team_name) else '{}'::jsonb end,   -- 010
    jsonb_build_object('divisionId', d.id, 'divisionName', d.name, 'seasonName', s.name, 'orgName', v_org.name,
                       'childFirstName', v_child.first_name, 'childLastName', v_child.last_name));
  v_params := jsonb_build_object('childFirstName', v_child.first_name, 'seasonName', s.name, 'orgName', v_org.name,   -- 010
                                 'divisionName', d.name)   -- 010
    || case when r.team_id is not null then jsonb_build_object('fromTeamName', v_team_name) else '{}'::jsonb end;   -- 010
  perform app.notify_guardians(r.child_id, v_kind, 'guardian', array[v_actor], null, v_entry, v_params);   -- 010
  return v_version;
end $$;

create or replace function app.update_team(p_org uuid, p_team uuid, p_expected_version integer, p_patch jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; t app.team; s app.season; d app.division; k text;
  v_name text; v_div uuid;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int;
  v_players bigint;   -- 010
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

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k <> all (array['name', 'divisionId']) or jsonb_typeof(p_patch -> k) <> 'string' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;
  begin
    v_name := case when p_patch ? 'name' then app.valid_label(p_patch ->> 'name', 40) else t.name end;
    v_div  := case when p_patch ? 'divisionId' then (p_patch ->> 'divisionId')::uuid else t.division_id end;
  exception when invalid_text_representation then
    raise exception 'validation_failed' using errcode = 'SM009';
  end;

  select * into d from app.division x where x.id = t.division_id;
  if v_div is distinct from t.division_id then
    select * into d from app.division x where x.id = v_div and x.organization_id = p_org;
    if not found then
      raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
    end if;
    if d.season_id <> t.season_id then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    perform 1 from app.division x where x.id = d.id for update;
    select count(*) into v_players from app.season_registration x where x.team_id = t.id;   -- 010
    if v_players > 0 then   -- 010
      raise exception 'team_has_players' using errcode = 'SM046', detail = v_players::text;   -- 010
    end if;   -- 010
  end if;

  if v_name is distinct from t.name then
    if exists (select 1 from app.team x where x.season_id = t.season_id and x.id <> t.id and lower(x.name) = lower(v_name)) then
      raise exception 'name_taken' using errcode = 'SM024';
    end if;
  end if;
  if v_div is distinct from t.division_id then
    if (select count(*) from app.team x where x.division_id = v_div) >= 20 then
      raise exception 'team_limit' using errcode = 'SM028';
    end if;
  end if;

  if v_name is distinct from t.name then
    v_fields := v_fields || 'name'::text;
    v_before := v_before || jsonb_build_object('name', t.name);
    v_after := v_after || jsonb_build_object('name', v_name);
  end if;
  if v_div is distinct from t.division_id then
    v_fields := v_fields || 'division'::text;
    v_before := v_before || jsonb_build_object('divisionId', t.division_id,
      'divisionName', (select x.name from app.division x where x.id = t.division_id));
    v_after := v_after || jsonb_build_object('divisionId', v_div);
  end if;

  if cardinality(v_fields) = 0 then
    return t.version;
  end if;

  update app.team set name = v_name, division_id = v_div, updated_by_adult_id = v_actor
   where id = t.id
  returning version into v_version;

  perform app.write_team_audit('team.updated', v_actor, p_org, t.season_id, v_div, t.id, v_before,
    v_after || jsonb_build_object('seasonName', s.name, 'divisionName', d.name, 'teamName', v_name,
                                  'changedFields', to_jsonb(v_fields)));
  return v_version;
end $$;

create or replace function app.archive_team(p_org uuid, p_team uuid, p_expected_version integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_version int; v_players bigint;   -- 010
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
  select count(*) into v_players from app.season_registration x where x.team_id = t.id;   -- 010
  if v_players > 0 then   -- 010
    raise exception 'team_has_players' using errcode = 'SM046', detail = v_players::text;   -- 010
  end if;   -- 010
  select * into d from app.division x where x.id = t.division_id;

  update app.team set archived_at = now(), archived_by_adult_id = v_actor, updated_by_adult_id = v_actor
   where id = t.id
  returning version into v_version;

  perform app.write_team_audit('team.archived', v_actor, p_org, t.season_id, t.division_id, t.id,
    jsonb_build_object('archived', false),
    jsonb_build_object('archived', true, 'seasonName', s.name, 'divisionName', d.name, 'teamName', t.name));
  return v_version;
end $$;

create or replace function app.delete_team(p_org uuid, p_team uuid, p_expected_version integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_open bigint; v_ended bigint; v_players bigint;   -- 010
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
  select count(*) into v_players from app.season_registration x where x.team_id = t.id;   -- 010
  if v_players > 0 then   -- 010
    raise exception 'team_has_players' using errcode = 'SM046', detail = v_players::text;   -- 010
  end if;   -- 010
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
-- 3.4 reads
------------------------------------------------------------------------------------------------------------
-- Coach: name, grade and age only (FR-012): no date, no id, no guardian. STABLE actor check as migration 47.
create function app.my_team_roster(p_team uuid)
returns table (first_name text, last_name text, grade app.school_grade, age_on_as_of int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if authz.current_adult_id() is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  if p_team is null or p_team not in (select authz.my_team_ids_with('own_team_rosters.read')) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select c.first_name, c.last_name, r.grade, app.age_on(cs.date_of_birth, s.age_as_of)
      from app.season_registration r
      join app.child c on c.id = r.child_id
      join app.child_sensitive cs on cs.child_id = r.child_id
      join app.season s on s.id = r.season_id
     where r.team_id = p_team and r.status = 'active'
     order by lower(c.last_name), lower(c.first_name), r.id;
end $$;

-- One count source for every player and no-team count the API returns (research R8a). Active registrations only.
create function app.season_roster_counts(p_org uuid, p_season uuid)
returns table (kind text, division_id uuid, team_id uuid, n int)
language sql stable security definer set search_path = '' as $$
  with ok as (
    select 1 as one where authz.has_permission(p_org, 'registrations.read')
                      and exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org)
  ), act as (
    select r.division_id, r.team_id from app.season_registration r
     where r.season_id = p_season and r.organization_id = p_org and r.status = 'active'
  ), team_n as (
    select 'team'::text as kind, t.division_id, t.id as team_id,
           (select count(*) from act a where a.team_id = t.id)::int as n
      from app.team t where t.season_id = p_season and t.organization_id = p_org
  ), div_n as (
    select 'division_no_team'::text as kind, d.id as division_id, null::uuid as team_id,
           (select count(*) from act a where a.division_id = d.id and a.team_id is null)::int as n
      from app.division d where d.season_id = p_season and d.organization_id = p_org
  ), nd as (
    select 'needs_division'::text as kind, null::uuid as division_id, null::uuid as team_id,
           (select count(*) from act a where a.division_id is null)::int as n
  ), rows_ as (
    select * from team_n
    union all select * from div_n
    union all select * from nd
    union all select 'season_no_team', null::uuid, null::uuid,
           (select coalesce(sum(x.n), 0)::int from (select n from div_n union all select n from nd) x)
    union all select 'season_total', null::uuid, null::uuid, (select count(*)::int from act)
  )
  select q.kind, q.division_id, q.team_id, q.n from rows_ q, ok
$$;

-- Guardian: 009's columns plus the team and its coaches (staff in a role that holds own_teams.read, by permission).
drop function app.my_child_registrations(uuid);   -- 010
create function app.my_child_registrations(p_child uuid)
returns table (registration_id uuid, season_name text, season_start_date date, org_name text, division_name text,
               registered_by_name text, registered_by_is_me boolean, registered_at timestamptz, org_today date,
               team_name text, team_staff jsonb)   -- 010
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
           r.registered_by_adult_id = v_me, r.registered_at, app.org_today(s.organization_id),
           t.name,   -- 010
           case when r.team_id is null then null else   -- 010
             (select coalesce(jsonb_agg(jsonb_build_object('firstName', ad.first_name, 'lastName', ad.last_name,
                                                           'roleLabel', r2.label, 'rolePluralLabel', r2.plural_label,
                                                           'isHead', coalesce(a.position = 'head', false))
                                        order by r2.sort_order, case a.position when 'head' then 0 else 1 end,
                                                 lower(ad.first_name), lower(ad.last_name), a.id), '[]'::jsonb)
                from app.team_assignment a
                join app.adult ad on ad.id = a.adult_id
                join app.role r2 on r2.key = a.role_key
               where a.team_id = r.team_id and a.status = 'active'
                 and app.role_holds_permission(a.role_key, 'own_teams.read')) end   -- 010
      from app.season_registration r
      join app.season s on s.id = r.season_id
      join app.organization o on o.id = s.organization_id
      left join app.division d on d.id = r.division_id
      left join app.team t on t.id = r.team_id   -- 010
     where r.child_id = p_child and r.status = 'active'
     order by s.start_date desc, r.registered_at desc, r.id;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.5 grants
------------------------------------------------------------------------------------------------------------
revoke all on function app.set_registration_team(uuid, uuid, int, uuid), app.add_registrations_to_team(uuid, uuid, jsonb),
  app.my_team_roster(uuid), app.my_child_registrations(uuid), app.season_roster_counts(uuid, uuid)
  from public, anon, authenticated, service_role, api_service;
grant execute on function app.set_registration_team(uuid, uuid, int, uuid), app.add_registrations_to_team(uuid, uuid, jsonb),
  app.my_team_roster(uuid), app.my_child_registrations(uuid), app.season_roster_counts(uuid, uuid)
  to authenticated;
