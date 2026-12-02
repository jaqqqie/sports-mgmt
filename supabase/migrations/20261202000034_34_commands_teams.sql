-- 34 internal helpers and the commands for teams (data-model 005 §6). Every command runs, in this order:
-- actor and admin + fresh MFA check (SM001 / SM016) -> replay (add) / target located in the org (SM023) -> version (SM009 when
-- null, SM022) -> season archived (SM026) -> team archived (SM030) -> field validation (SM009; a gone move target is SM023 with
-- detail 'divisionId') -> SM024 / SM028 / SM029 -> write, one audit entry, return. Internal helpers are granted to no role.

------------------------------------------------------------------------------------------------------------
-- Internal helpers
------------------------------------------------------------------------------------------------------------

-- The team of p_org, locked for update. SM023 when no team with that id belongs to p_org.
create function app.team_in_org(p_org uuid, p_team uuid) returns app.team
language plpgsql security definer set search_path = '' as $$
declare v app.team;
begin
  select * into v from app.team t where t.id = p_team and t.organization_id = p_org for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return v;
end $$;

-- Exactly one audit.entry for the event; no notices (FR-011).
create function app.write_team_audit(
  p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_before jsonb, p_after jsonb)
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
                           organization_ids, season_id, division_id, team_id, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action,
          array[p_org], p_season, p_division, p_team, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

------------------------------------------------------------------------------------------------------------
-- Teams
------------------------------------------------------------------------------------------------------------

create function app.add_team(p_org uuid, p_division uuid, p_id uuid, p_name text)
returns table (team_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; v_org uuid; d app.division; s app.season; v_name text;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
  v_actor := authz.current_adult_id();

  if p_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select x.organization_id into v_org from app.team x where x.id = p_id;
  if found then
    if v_org = p_org then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  d := app.division_in_org(p_org, p_division);
  select * into s from app.season x where x.id = d.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  v_name := app.valid_label(p_name, 40);

  if (select count(*) from app.team x where x.division_id = d.id) >= 20 then
    raise exception 'team_limit' using errcode = 'SM028';
  end if;
  if exists (select 1 from app.team x where x.season_id = d.season_id and lower(x.name) = lower(v_name)) then
    raise exception 'name_taken' using errcode = 'SM024';
  end if;

  insert into app.team (id, organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
  values (p_id, p_org, d.season_id, d.id, v_name, v_actor, v_actor);

  perform app.write_team_audit('team.added', v_actor, p_org, d.season_id, d.id, p_id, null,
    jsonb_build_object('seasonName', s.name, 'divisionId', d.id, 'divisionName', d.name, 'teamId', p_id, 'name', v_name));
  return query select p_id, false;
end $$;

create function app.update_team(p_org uuid, p_team uuid, p_expected_version int, p_patch jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; t app.team; s app.season; d app.division; k text;
  v_name text; v_div uuid;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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

create function app.archive_team(p_org uuid, p_team uuid, p_expected_version int)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_version int;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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

  update app.team set archived_at = now(), archived_by_adult_id = v_actor, updated_by_adult_id = v_actor
   where id = t.id
  returning version into v_version;

  perform app.write_team_audit('team.archived', v_actor, p_org, t.season_id, t.division_id, t.id,
    jsonb_build_object('archived', false),
    jsonb_build_object('archived', true, 'seasonName', s.name, 'divisionName', d.name, 'teamName', t.name));
  return v_version;
end $$;

create function app.restore_team(p_org uuid, p_team uuid, p_expected_version int)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_version int;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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
  if t.archived_at is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into d from app.division x where x.id = t.division_id;

  update app.team set archived_at = null, archived_by_adult_id = null, updated_by_adult_id = v_actor
   where id = t.id
  returning version into v_version;

  perform app.write_team_audit('team.restored', v_actor, p_org, t.season_id, t.division_id, t.id,
    jsonb_build_object('archived', true),
    jsonb_build_object('archived', false, 'seasonName', s.name, 'divisionName', d.name, 'teamName', t.name));
  return v_version;
end $$;

create function app.delete_team(p_org uuid, p_team uuid, p_expected_version int)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; t app.team; s app.season; d app.division;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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

  delete from app.team where id = t.id;
  perform app.write_team_audit('team.deleted', v_actor, p_org, t.season_id, t.division_id, t.id,
    jsonb_build_object('seasonName', s.name, 'divisionId', d.id, 'divisionName', d.name, 'teamId', t.id, 'name', t.name), null);
end $$;

------------------------------------------------------------------------------------------------------------
-- Changed 004 commands
------------------------------------------------------------------------------------------------------------

-- Same as migration 29 plus the SM029 refusal: a division with any team (archived included) is not removed (FR-007).
create or replace function app.remove_division(p_org uuid, p_division uuid, p_expected_version int)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; d app.division; s app.season; v_count bigint;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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
  select count(*) into v_count from app.team t where t.division_id = d.id;
  if v_count > 0 then
    raise exception 'division_not_empty' using errcode = 'SM029', detail = v_count::text;
  end if;

  delete from app.division where id = d.id;
  perform app.write_season_audit('division.removed', v_actor, p_org, d.season_id, d.id,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d), null);
end $$;

-- New signature (p_copy_teams): the old eight-argument function is dropped, because keeping both would make every
-- eight-argument call ambiguous. The default keeps those callers valid. Rules as migration 29, plus the team copy:
-- the whole call is one transaction, one season.created entry (FR-008, FR-010, SC-005).
drop function app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid);

create function app.create_season(
  p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid,
  p_copy_teams boolean default false)
returns table (season_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; v_org uuid; v_name text; v_src app.season; v_copied jsonb := null;
  v_season app.season; sd app.division; st record; v_new uuid;
  v_teams jsonb := '[]'::jsonb; v_team_count int := 0;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
  v_actor := authz.current_adult_id();

  if p_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select s.organization_id into v_org from app.season s where s.id = p_id;
  if found then
    if v_org = p_org then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  v_name := app.valid_label(p_name, 60);
  if p_sport is null or p_copy_teams is null or (p_copy_teams and p_copy_from is null) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  perform app.assert_season_dates(p_start, p_end, p_age_as_of);

  if exists (select 1 from app.season s where s.organization_id = p_org and lower(s.name) = lower(v_name)) then
    raise exception 'name_taken' using errcode = 'SM024';
  end if;
  if p_copy_from is not null then
    v_src := app.season_in_org(p_org, p_copy_from, false);
    select jsonb_build_object('seasonId', v_src.id, 'name', v_src.name,
             'divisionCount', count(*),
             'divisions', coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'basis', d.basis, 'rangeFrom', d.range_from,
                              'rangeTo', d.range_to, 'weightLimitLb', d.weight_limit_lb)
                            order by d.basis, d.range_from, d.range_to, lower(d.name), d.id), '[]'::jsonb))
      into v_copied
      from app.division d where d.season_id = v_src.id;
  end if;

  insert into app.season (id, organization_id, name, sport, start_date, end_date, age_as_of, copied_from_season_id,
                          created_by_adult_id, updated_by_adult_id)
  values (p_id, p_org, v_name, p_sport, p_start, p_end, p_age_as_of, p_copy_from, v_actor, v_actor)
  returning * into v_season;

  if p_copy_from is not null then
    for sd in select * from app.division d where d.season_id = p_copy_from
               order by d.basis, d.range_from, d.range_to, lower(d.name), d.id loop
      v_new := gen_random_uuid();
      insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                                created_by_adult_id, updated_by_adult_id)
      values (v_new, p_id, p_org, sd.name, sd.basis, sd.range_from, sd.range_to, sd.weight_limit_lb, v_actor, v_actor);
      if p_copy_teams then
        for st in select t.name from app.team t where t.division_id = sd.id and t.archived_at is null
                   order by lower(t.name), t.id loop
          insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
          values (p_org, p_id, v_new, st.name, v_actor, v_actor);
          v_teams := v_teams || jsonb_build_object('name', st.name, 'divisionName', sd.name);
          v_team_count := v_team_count + 1;
        end loop;
      end if;
    end loop;
    if p_copy_teams then
      v_copied := v_copied || jsonb_build_object('teamCount', v_team_count, 'teams', v_teams);
    end if;
  end if;

  perform app.write_season_audit('season.created', v_actor, p_org, p_id, null, null,
    app.season_fields_json(v_season) || jsonb_build_object('copiedFrom', v_copied));
  return query select p_id, false;
end $$;

------------------------------------------------------------------------------------------------------------
-- Grants (§6.3): helpers and trigger functions go to no role; the commands to authenticated.
-- remove_division keeps its grants (create or replace keeps the ACL).
------------------------------------------------------------------------------------------------------------

revoke all on function
  app.team_in_org(uuid, uuid), app.write_team_audit(text, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb),
  app.add_team(uuid, uuid, uuid, text), app.update_team(uuid, uuid, int, jsonb), app.archive_team(uuid, uuid, int),
  app.restore_team(uuid, uuid, int), app.delete_team(uuid, uuid, int),
  app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid, boolean)
  from public, anon, service_role, api_service, sm_operator;
grant execute on function
  app.add_team(uuid, uuid, uuid, text), app.update_team(uuid, uuid, int, jsonb),
  app.archive_team(uuid, uuid, int), app.restore_team(uuid, uuid, int), app.delete_team(uuid, uuid, int),
  app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid, boolean)
  to authenticated;
