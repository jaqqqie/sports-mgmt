-- 29 internal helpers and the commands for seasons and divisions (data-model 004 §6). Every command runs, in this order:
-- actor and admin + fresh MFA check (SM001 / SM016) -> target located in the org (SM023) -> version (SM022) -> archived
-- (SM026) -> field validation (SM009) -> SM025 / SM024 / SM027 -> write, one audit entry, return. A null expected version
-- is refused with SM009. Internal helpers are granted to no role.

------------------------------------------------------------------------------------------------------------
-- Internal helpers
------------------------------------------------------------------------------------------------------------

-- The one place a per-org time zone will plug in (spec Assumptions, ADR 0013).
create function app.org_time_zone(p_org uuid) returns text
language sql stable set search_path = '' as $$
  select 'America/Chicago'::text
$$;

-- A trimmed value of 1..p_max characters, or SM009. Trims first, then checks the length.
create function app.valid_label(p_value text, p_max int) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or char_length(btrim(p_value)) not between 1 and p_max then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return btrim(p_value);
end $$;

-- The season of p_org, locked for update when p_lock. SM023 when no season with that id belongs to p_org.
create function app.season_in_org(p_org uuid, p_season uuid, p_lock boolean default true) returns app.season
language plpgsql security definer set search_path = '' as $$
declare v app.season;
begin
  if p_lock then
    select * into v from app.season s where s.id = p_season and s.organization_id = p_org for update;
  else
    select * into v from app.season s where s.id = p_season and s.organization_id = p_org;
  end if;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return v;
end $$;

-- The division of p_org and its season, both locked for update (season first). SM023 when missing or in another org.
create function app.division_in_org(p_org uuid, p_division uuid) returns app.division
language plpgsql security definer set search_path = '' as $$
declare v app.division; v_season uuid;
begin
  select d.season_id into v_season from app.division d where d.id = p_division and d.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  perform 1 from app.season s where s.id = v_season for update;
  select * into v from app.division d where d.id = p_division and d.organization_id = p_org for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return v;
end $$;

-- Exactly one audit.entry for the event; no notices (FR-013).
create function app.write_season_audit(
  p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_before jsonb, p_after jsonb)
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
                           organization_ids, season_id, division_id, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action,
          array[p_org], p_season, p_division, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

create function app.season_fields_json(s app.season) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('seasonId', s.id, 'name', s.name, 'sport', s.sport, 'startDate', s.start_date,
                            'endDate', s.end_date, 'ageAsOf', s.age_as_of)
$$;

create function app.division_fields_json(d app.division) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('divisionId', d.id, 'name', d.name, 'basis', d.basis, 'rangeFrom', d.range_from,
                            'rangeTo', d.range_to, 'weightLimitLb', d.weight_limit_lb)
$$;

-- Season dates: end >= start and everything inside 2000..2099 (SM009 otherwise).
create function app.assert_season_dates(p_start date, p_end date, p_as_of date) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_start is null or p_end is null or p_as_of is null or p_end < p_start
     or p_start < date '2000-01-01' or p_end > date '2099-12-31'
     or p_as_of not between date '2000-01-01' and date '2099-12-31' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
end $$;

-- Division range: basis, whole numbers in the basis' bounds, from <= to, weight null or 40..300 (SM009 otherwise).
create function app.assert_division_fields(p_basis app.division_basis, p_from int, p_to int, p_weight int) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_basis is null or p_from is null or p_to is null or p_from > p_to
     or (p_basis = 'grade' and not (p_from between 0 and 12 and p_to between 0 and 12))
     or (p_basis = 'age' and not (p_from between 3 and 19 and p_to between 3 and 19))
     or (p_weight is not null and p_weight not between 40 and 300) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
end $$;

-- The org's calendar date for an instant (FR-003, ADR 0013). Reveals nothing, so no admin check.
create function app.org_today(p_org uuid, p_at timestamptz default now()) returns date
language sql stable security definer set search_path = '' as $$
  select (p_at at time zone app.org_time_zone(p_org))::date
$$;

------------------------------------------------------------------------------------------------------------
-- Seasons
------------------------------------------------------------------------------------------------------------

create function app.create_season(
  p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid)
returns table (season_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; v_org uuid; v_name text; v_src app.season; v_copied jsonb := null;
  v_season app.season;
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
  if p_sport is null then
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
    insert into app.division (season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                              created_by_adult_id, updated_by_adult_id)
    select p_id, p_org, d.name, d.basis, d.range_from, d.range_to, d.weight_limit_lb, v_actor, v_actor
      from app.division d where d.season_id = p_copy_from;
  end if;

  perform app.write_season_audit('season.created', v_actor, p_org, p_id, null, null,
    app.season_fields_json(v_season) || jsonb_build_object('copiedFrom', v_copied));
  return query select p_id, false;
end $$;

create function app.update_season(p_org uuid, p_season uuid, p_expected_version int, p_patch jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; s app.season; k text;
  v_name text; v_sport app.sport; v_start date; v_end date; v_as_of date;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k <> all (array['name', 'sport', 'startDate', 'endDate', 'ageAsOf'])
       or jsonb_typeof(p_patch -> k) <> 'string' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;
  begin
    v_name  := case when p_patch ? 'name' then app.valid_label(p_patch ->> 'name', 60) else s.name end;
    v_sport := case when p_patch ? 'sport' then (p_patch ->> 'sport')::app.sport else s.sport end;
    v_start := case when p_patch ? 'startDate' then (p_patch ->> 'startDate')::date else s.start_date end;
    v_end   := case when p_patch ? 'endDate' then (p_patch ->> 'endDate')::date else s.end_date end;
    v_as_of := case when p_patch ? 'ageAsOf' then (p_patch ->> 'ageAsOf')::date else s.age_as_of end;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
                 or invalid_parameter_value then
    raise exception 'validation_failed' using errcode = 'SM009';
  end;
  perform app.assert_season_dates(v_start, v_end, v_as_of);

  if v_name is distinct from s.name then
    if exists (select 1 from app.season o where o.organization_id = p_org and o.id <> s.id and lower(o.name) = lower(v_name)) then
      raise exception 'name_taken' using errcode = 'SM024';
    end if;
    v_fields := v_fields || 'name'::text;
    v_before := v_before || jsonb_build_object('name', s.name);
    v_after := v_after || jsonb_build_object('name', v_name);
  end if;
  if v_sport is distinct from s.sport then
    v_fields := v_fields || 'sport'::text;
    v_before := v_before || jsonb_build_object('sport', s.sport);
    v_after := v_after || jsonb_build_object('sport', v_sport);
  end if;
  if v_start is distinct from s.start_date then
    v_fields := v_fields || 'startDate'::text;
    v_before := v_before || jsonb_build_object('startDate', s.start_date);
    v_after := v_after || jsonb_build_object('startDate', v_start);
  end if;
  if v_end is distinct from s.end_date then
    v_fields := v_fields || 'endDate'::text;
    v_before := v_before || jsonb_build_object('endDate', s.end_date);
    v_after := v_after || jsonb_build_object('endDate', v_end);
  end if;
  if v_as_of is distinct from s.age_as_of then
    v_fields := v_fields || 'ageAsOf'::text;
    v_before := v_before || jsonb_build_object('ageAsOf', s.age_as_of);
    v_after := v_after || jsonb_build_object('ageAsOf', v_as_of);
  end if;

  if cardinality(v_fields) = 0 then
    return s.version;
  end if;

  update app.season set name = v_name, sport = v_sport, start_date = v_start, end_date = v_end, age_as_of = v_as_of,
                        updated_by_adult_id = v_actor
   where id = s.id
  returning version into v_version;

  perform app.write_season_audit('season.updated', v_actor, p_org, s.id, null, v_before,
    v_after || jsonb_build_object('seasonName', v_name, 'changedFields', to_jsonb(v_fields)));
  return v_version;
end $$;

create function app.archive_season(p_org uuid, p_season uuid, p_expected_version int)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; v_version int;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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

  perform app.write_season_audit('season.archived', v_actor, p_org, s.id, null,
    jsonb_build_object('archived', false), jsonb_build_object('archived', true, 'seasonName', s.name));
  return v_version;
end $$;

create function app.restore_season(p_org uuid, p_season uuid, p_expected_version int)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; v_version int;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
  v_actor := authz.current_adult_id();

  s := app.season_in_org(p_org, p_season);
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> s.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if s.archived_at is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  update app.season set archived_at = null, archived_by_adult_id = null, updated_by_adult_id = v_actor
   where id = s.id
  returning version into v_version;

  perform app.write_season_audit('season.restored', v_actor, p_org, s.id, null,
    jsonb_build_object('archived', true), jsonb_build_object('archived', false, 'seasonName', s.name));
  return v_version;
end $$;

create function app.delete_season(p_org uuid, p_season uuid, p_expected_version int)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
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

  delete from app.season where id = s.id;
  perform app.write_season_audit('season.deleted', v_actor, p_org, s.id, null, app.season_fields_json(s), null);
end $$;

------------------------------------------------------------------------------------------------------------
-- Divisions
------------------------------------------------------------------------------------------------------------

create function app.add_division(
  p_org uuid, p_season uuid, p_id uuid, p_name text, p_basis app.division_basis, p_from int, p_to int, p_weight int)
returns table (division_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; v_org uuid; s app.season; v_name text; d app.division;
begin
  perform app.require_actor();
  perform app.require_org_admin_mfa(p_org);
  v_actor := authz.current_adult_id();

  if p_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select x.organization_id into v_org from app.division x where x.id = p_id;
  if found then
    if v_org = p_org then
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  s := app.season_in_org(p_org, p_season);
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  v_name := app.valid_label(p_name, 40);
  perform app.assert_division_fields(p_basis, p_from, p_to, p_weight);

  if (select count(*) from app.division x where x.season_id = s.id) >= 30 then
    raise exception 'division_limit' using errcode = 'SM025';
  end if;
  if exists (select 1 from app.division x where x.season_id = s.id and lower(x.name) = lower(v_name)) then
    raise exception 'name_taken' using errcode = 'SM024';
  end if;

  insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                            created_by_adult_id, updated_by_adult_id)
  values (p_id, s.id, p_org, v_name, p_basis, p_from, p_to, p_weight, v_actor, v_actor)
  returning * into d;

  perform app.write_season_audit('division.added', v_actor, p_org, s.id, p_id, null,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d));
  return query select p_id, false;
end $$;

create function app.update_division(p_org uuid, p_division uuid, p_expected_version int, p_patch jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; d app.division; s app.season; k text;
  v_name text; v_basis app.division_basis; v_from int; v_to int; v_weight int;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int; v_range boolean;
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

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k <> all (array['name', 'basis', 'rangeFrom', 'rangeTo', 'weightLimitLb'])
       or (k in ('name', 'basis') and jsonb_typeof(p_patch -> k) <> 'string')
       or (k in ('rangeFrom', 'rangeTo') and jsonb_typeof(p_patch -> k) <> 'number')
       or (k = 'weightLimitLb' and jsonb_typeof(p_patch -> k) not in ('number', 'null')) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;
  begin
    v_name   := case when p_patch ? 'name' then app.valid_label(p_patch ->> 'name', 40) else d.name end;
    v_basis  := case when p_patch ? 'basis' then (p_patch ->> 'basis')::app.division_basis else d.basis end;
    v_from   := case when p_patch ? 'rangeFrom' then (p_patch ->> 'rangeFrom')::int else d.range_from end;
    v_to     := case when p_patch ? 'rangeTo' then (p_patch ->> 'rangeTo')::int else d.range_to end;
    v_weight := case when p_patch ? 'weightLimitLb' then (p_patch ->> 'weightLimitLb')::int else d.weight_limit_lb end;
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'validation_failed' using errcode = 'SM009';
  end;
  perform app.assert_division_fields(v_basis, v_from, v_to, v_weight);

  if v_name is distinct from d.name then
    if exists (select 1 from app.division x where x.season_id = d.season_id and x.id <> d.id and lower(x.name) = lower(v_name)) then
      raise exception 'name_taken' using errcode = 'SM024';
    end if;
    v_fields := v_fields || 'name'::text;
    v_before := v_before || jsonb_build_object('name', d.name);
    v_after := v_after || jsonb_build_object('name', v_name);
  end if;
  v_range := (v_basis, v_from, v_to) is distinct from (d.basis, d.range_from::int, d.range_to::int);
  if v_range then
    v_fields := v_fields || 'range'::text;
    v_before := v_before || jsonb_build_object('basis', d.basis, 'rangeFrom', d.range_from, 'rangeTo', d.range_to);
    v_after := v_after || jsonb_build_object('basis', v_basis, 'rangeFrom', v_from, 'rangeTo', v_to);
  end if;
  if v_weight is distinct from d.weight_limit_lb::int then
    v_fields := v_fields || 'weightLimitLb'::text;
    v_before := v_before || jsonb_build_object('weightLimitLb', d.weight_limit_lb);
    v_after := v_after || jsonb_build_object('weightLimitLb', v_weight);
  end if;

  if cardinality(v_fields) = 0 then
    return d.version;
  end if;

  update app.division set name = v_name, basis = v_basis, range_from = v_from, range_to = v_to,
                          weight_limit_lb = v_weight, updated_by_adult_id = v_actor
   where id = d.id
  returning version into v_version;

  perform app.write_season_audit('division.updated', v_actor, p_org, d.season_id, d.id, v_before,
    v_after || jsonb_build_object('seasonName', s.name, 'divisionName', v_name, 'changedFields', to_jsonb(v_fields)));
  return v_version;
end $$;

create function app.remove_division(p_org uuid, p_division uuid, p_expected_version int)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; d app.division; s app.season;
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

  delete from app.division where id = d.id;
  perform app.write_season_audit('division.removed', v_actor, p_org, d.season_id, d.id,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d), null);
end $$;

------------------------------------------------------------------------------------------------------------
-- Grants (§6.3): helpers and trigger functions go to no role; the commands and org_today to authenticated.
------------------------------------------------------------------------------------------------------------

revoke all on function
  app.org_time_zone(uuid), app.valid_label(text, int), app.season_in_org(uuid, uuid, boolean), app.division_in_org(uuid, uuid),
  app.write_season_audit(text, uuid, uuid, uuid, uuid, jsonb, jsonb), app.season_fields_json(app.season),
  app.division_fields_json(app.division), app.assert_season_dates(date, date, date),
  app.assert_division_fields(app.division_basis, int, int, int),
  app.org_today(uuid, timestamptz),
  app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid),
  app.update_season(uuid, uuid, int, jsonb), app.archive_season(uuid, uuid, int), app.restore_season(uuid, uuid, int),
  app.delete_season(uuid, uuid, int),
  app.add_division(uuid, uuid, uuid, text, app.division_basis, int, int, int),
  app.update_division(uuid, uuid, int, jsonb), app.remove_division(uuid, uuid, int)
  from public, anon, service_role, api_service, sm_operator;
grant execute on function
  app.org_today(uuid, timestamptz),
  app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid),
  app.update_season(uuid, uuid, int, jsonb), app.archive_season(uuid, uuid, int), app.restore_season(uuid, uuid, int),
  app.delete_season(uuid, uuid, int),
  app.add_division(uuid, uuid, uuid, text, app.division_basis, int, int, int),
  app.update_division(uuid, uuid, int, jsonb), app.remove_division(uuid, uuid, int)
  to authenticated;
