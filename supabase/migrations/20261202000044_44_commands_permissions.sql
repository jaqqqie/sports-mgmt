-- 44 every existing command re-created with its permission (data-model 006 section 7.2, plan risk R3), plus the notice purpose,
-- the consent wording rule and the push dispatcher (section 3.8). Each body below was generated from pg_get_functiondef on a
-- database at migration 43; the only differences from the current body are the lines section 7.2 names (the gate line, the
-- admin-role tests, the staff notice and payload lines). specs/006-staff-roles/verification/migration-44-diff.md lists them.
-- create or replace keeps every ACL. app.dispatch_claim changes its result, so it is dropped and created.

------------------------------------------------------------------------------------------------------------
-- New helpers (granted to no role)
------------------------------------------------------------------------------------------------------------

-- True when the role holds the permission.
create function app.role_holds_permission(p_role text, p_permission app.permission_key) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.role_permission rp where rp.role_key = p_role and rp.permission_key = p_permission)
$$;

-- The audit snapshot of an invite (section 8): role {key, label}, team {id, name}, seasonName, position {key, label}.
-- Labels are snapshots, so history keeps a renamed or retired role's label. Null members are JSON null.
create function app.invite_snapshot(p_invite app.admin_invite) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'role', jsonb_build_object('key', r.key, 'label', r.label),
           'team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.name) end,
           'seasonName', s.name,
           'position', case when p_invite.position is null then null
                            else jsonb_build_object('key', p_invite.position,
                                   'label', case p_invite.position when 'head' then r.head_label else r.assistant_label end) end)
    from app.role r
    left join app.team t on t.id = p_invite.team_id
    left join app.season s on s.id = t.season_id
   where r.key = p_invite.role
$$;

-- The notice params an invite event adds for admins (section 3.8): strings only, and only for team-scoped roles, so an
-- admin invite's notices stay exactly 002's.
create function app.invite_notice_params(p_invite app.admin_invite) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_strip_nulls(jsonb_build_object(
             'roleLabel', r.label, 'teamName', t.name, 'seasonName', s.name,
             'positionLabel', case p_invite.position when 'head' then r.head_label when 'assistant' then r.assistant_label end))
      from app.role r
      left join app.team t on t.id = p_invite.team_id
      left join app.season s on s.id = t.season_id
     where r.key = p_invite.role and r.scope = 'team'), '{}'::jsonb)
$$;

revoke all on function app.role_holds_permission(text, app.permission_key), app.invite_snapshot(app.admin_invite),
  app.invite_notice_params(app.admin_invite) from public;

-- Section 3.8: one notice to the staff person, written in the command's transaction. Calls notify_admin with audience
-- 'subject' (same allowlist, one outbox row per push registration), then records the organization and the team the
-- notice points at. No organization name is added: each staff kind says which params it carries.
create function app.notify_staff(
  p_recipient uuid, p_kind app.notice_kind, p_org uuid, p_team uuid, p_audit_entry bigint, p_params jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  v_id := app.notify_admin(p_recipient, p_kind, 'subject', null, null, p_audit_entry, p_params);
  update app.notice set organization_id = p_org, team_id = p_team where id = v_id;
  return v_id;
end $$;
revoke all on function app.notify_staff(uuid, app.notice_kind, uuid, uuid, bigint, jsonb) from public;

------------------------------------------------------------------------------------------------------------
-- Re-created functions (generated)
------------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app.create_season(p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid, p_copy_teams boolean DEFAULT false)
 RETURNS TABLE(season_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor uuid; v_org uuid; v_name text; v_src app.season; v_copied jsonb := null;
  v_season app.season; sd app.division; v_new uuid;
  v_old_ids uuid[] := array[]::uuid[]; v_new_ids uuid[] := array[]::uuid[];
  v_teams jsonb := '[]'::jsonb; v_team_count int := 0;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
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
      v_old_ids := v_old_ids || sd.id;
      v_new_ids := v_new_ids || v_new;
    end loop;

    if p_copy_teams then
      -- one statement: one snapshot of the source's teams; the audit list is built from the rows inserted
      with m as (
        select o.old_id, n.new_id
          from unnest(v_old_ids) with ordinality o(old_id, i)
          join unnest(v_new_ids) with ordinality n(new_id, i) using (i)
      ), src as (
        select t.name, m.new_id, d.name as division_name, d.basis, d.range_from, d.range_to, t.id as old_team_id
          from app.team t
          join m on m.old_id = t.division_id
          join app.division d on d.id = t.division_id
         where t.archived_at is null
      ), ins as (
        insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
        select p_org, p_id, s.new_id, s.name, v_actor, v_actor from src s
        returning division_id, name
      )
      select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'divisionName', x.division_name)
                                order by x.basis, x.range_from, x.range_to, lower(x.division_name), x.division_id,
                                         lower(x.name), x.old_team_id), '[]'::jsonb),
             count(*)
        into v_teams, v_team_count
        from (select s.*, i.division_id from src s join ins i on i.division_id = s.new_id and i.name = s.name) x;

      v_copied := v_copied || jsonb_build_object('teamCount', v_team_count, 'teams', v_teams);
    end if;
  end if;

  perform app.write_season_audit('season.created', v_actor, p_org, p_id, null, null,
    app.season_fields_json(v_season) || jsonb_build_object('copiedFrom', v_copied));
  return query select p_id, false;
end $$;

CREATE OR REPLACE FUNCTION app.update_season(p_org uuid, p_season uuid, p_expected_version integer, p_patch jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor uuid; s app.season; k text;
  v_name text; v_sport app.sport; v_start date; v_end date; v_as_of date;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int;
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

CREATE OR REPLACE FUNCTION app.archive_season(p_org uuid, p_season uuid, p_expected_version integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; s app.season; v_version int;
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

  perform app.write_season_audit('season.archived', v_actor, p_org, s.id, null,
    jsonb_build_object('archived', false), jsonb_build_object('archived', true, 'seasonName', s.name));
  return v_version;
end $$;

CREATE OR REPLACE FUNCTION app.restore_season(p_org uuid, p_season uuid, p_expected_version integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; s app.season; v_version int;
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

CREATE OR REPLACE FUNCTION app.delete_season(p_org uuid, p_season uuid, p_expected_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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

  delete from app.season where id = s.id;
  perform app.write_season_audit('season.deleted', v_actor, p_org, s.id, null, app.season_fields_json(s), null);
end $$;

CREATE OR REPLACE FUNCTION app.add_division(p_org uuid, p_season uuid, p_id uuid, p_name text, p_basis app.division_basis, p_from integer, p_to integer, p_weight integer)
 RETURNS TABLE(division_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; v_org uuid; s app.season; v_name text; d app.division;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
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

CREATE OR REPLACE FUNCTION app.update_division(p_org uuid, p_division uuid, p_expected_version integer, p_patch jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor uuid; d app.division; s app.season; k text;
  v_name text; v_basis app.division_basis; v_from int; v_to int; v_weight int;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int; v_range boolean;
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

CREATE OR REPLACE FUNCTION app.remove_division(p_org uuid, p_division uuid, p_expected_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
  select count(*) into v_count from app.team t where t.division_id = d.id;
  if v_count > 0 then
    raise exception 'division_not_empty' using errcode = 'SM029', detail = v_count::text;
  end if;

  delete from app.division where id = d.id;
  perform app.write_season_audit('division.removed', v_actor, p_org, d.season_id, d.id,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d), null);
end $$;

CREATE OR REPLACE FUNCTION app.add_team(p_org uuid, p_division uuid, p_id uuid, p_name text)
 RETURNS TABLE(team_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; v_org uuid; d app.division; s app.season; v_name text;
begin
  perform app.require_actor();
  perform app.require_permission(p_org, 'season_setup.manage');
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

CREATE OR REPLACE FUNCTION app.update_team(p_org uuid, p_team uuid, p_expected_version integer, p_patch jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor uuid; t app.team; s app.season; d app.division; k text;
  v_name text; v_div uuid;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int;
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

CREATE OR REPLACE FUNCTION app.archive_team(p_org uuid, p_team uuid, p_expected_version integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_version int;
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

  update app.team set archived_at = now(), archived_by_adult_id = v_actor, updated_by_adult_id = v_actor
   where id = t.id
  returning version into v_version;

  perform app.write_team_audit('team.archived', v_actor, p_org, t.season_id, t.division_id, t.id,
    jsonb_build_object('archived', false),
    jsonb_build_object('archived', true, 'seasonName', s.name, 'divisionName', d.name, 'teamName', t.name));
  return v_version;
end $$;

CREATE OR REPLACE FUNCTION app.restore_team(p_org uuid, p_team uuid, p_expected_version integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid; t app.team; s app.season; d app.division; v_version int;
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

CREATE OR REPLACE FUNCTION app.reshare_admin_invite(p_invite uuid, p_token_hash bytea)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; v_expires timestamptz := now() + interval '7 days';
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(v.organization_id, 'staff.manage');
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  update app.admin_invite set token_hash = p_token_hash, expires_at = v_expires, updated_at = now() where id = v.id;
  perform app.write_org_audit('admin_invite.link_reissued', 'adult', v_actor, array[v.organization_id], p_invite => v.id,
    p_after => jsonb_build_object('expiresAt', v_expires) || app.invite_snapshot(v));
end $$;

CREATE OR REPLACE FUNCTION app.revoke_admin_invite(p_invite uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype;
begin
  select * into v from app.admin_invite i where i.id = p_invite;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(v.organization_id, 'staff.manage');
  select * into v from app.admin_invite i where i.id = p_invite for update;
  if app.invite_effective_status(v.status, v.expires_at, v.acceptance_expires_at, now()) <> 'pending' then
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
  perform app.notify_org_admins(v.organization_id, 'admin_invite_revoked', 'admin', array[v_actor], v.id,
    app.write_org_audit('admin_invite.revoked', 'adult', v_actor, array[v.organization_id], p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'revoked') || app.invite_snapshot(v)),
    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name) || app.invite_notice_params(v));
end $$;

CREATE OR REPLACE FUNCTION app.reject_admin_acceptance(p_invite uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; v_audit bigint; v_params jsonb;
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
  update app.admin_invite set status = 'rejected', decided_by_adult_id = v_actor where id = v.id;
  v_audit := app.write_org_audit('admin_invite.rejected', 'adult', v_actor, array[v.organization_id],
    p_subject => v.accepted_by_adult_id, p_invite => v.id,
    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected') || app.invite_snapshot(v));
  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name) || app.invite_notice_params(v);
  if exists (select 1 from app.role r where r.key = v.role and r.scope = 'team') then
    perform app.notify_staff(v.accepted_by_adult_id, 'staff_invite_rejected', v.organization_id, null, v_audit,
      jsonb_build_object('orgName', (select o.name from app.organization o where o.id = v.organization_id),
                         'roleLabel', (select r.label from app.role r where r.key = v.role)));
  else
    perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', v.organization_id, v.id, v_audit, v_params);
  end if;
  perform app.notify_org_admins(v.organization_id, 'admin_acceptance_rejected', 'admin',
    array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
end $$;

CREATE OR REPLACE FUNCTION app.remove_admin(p_membership uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; v_audit bigint; v_actor_name text;
begin
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(m.organization_id, 'staff.manage');
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if m.adult_id = v_actor or not app.role_is_admin(m.role) then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  if not exists (select 1 from app.membership x
                  where x.organization_id = m.organization_id and app.role_is_admin(x.role) and x.status = 'active'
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

CREATE OR REPLACE FUNCTION app.leave_org(p_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; v_audit bigint; v_name text := app.display_name(app.require_actor());
begin
  perform app.require_permission(p_org, 'staff.manage');
  select * into m from app.membership x
   where x.organization_id = p_org and x.adult_id = v_actor and app.role_is_admin(x.role) and x.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.membership x
                  where x.organization_id = p_org and app.role_is_admin(x.role) and x.status = 'active' and x.id <> m.id) then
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

CREATE OR REPLACE FUNCTION app.reset_admin_mfa(p_membership uuid)
 RETURNS TABLE(adult_id uuid, auth_factor_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); m app.membership%rowtype; f app.mfa_factor%rowtype; v_audit bigint; v_params jsonb;
begin
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.require_permission(m.organization_id, 'admin_mfa.manage');
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if m.adult_id = v_actor or not app.role_requires_mfa(m.role) then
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

CREATE OR REPLACE FUNCTION app.my_mfa_status()
 RETURNS TABLE(admin_org_count integer, factor_kind app.mfa_kind, check_fresh boolean, check_expires_at timestamp with time zone, locked_until timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor(); v_fresh boolean := authz.mfa_fresh();
begin
  return query
    select (select count(distinct m.organization_id)::int from app.membership m
             where m.adult_id = v_actor and m.status = 'active' and app.role_requires_mfa(m.role)),
           (select f.kind from app.mfa_factor f where f.adult_id = v_actor and f.status = 'active'),
           v_fresh,
           case when v_fresh then (select c.passed_at + interval '7 days' from app.mfa_check c
                                    where c.session_id = authz.current_session_id()) end,
           app.mfa_locked_until(v_actor);
end $$;

CREATE OR REPLACE FUNCTION app.admin_invite_awaiting_for_me(p_invite uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  select coalesce(exists (
    select 1 from app.admin_invite i
     where i.id = p_invite
       and i.organization_id in (select authz.my_org_ids_holding('staff.manage'))
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) = 'awaiting_confirmation'),
    false)
$$;

CREATE OR REPLACE FUNCTION app.subject_org_ids(p_adult uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  select coalesce(array_agg(o.id order by o.name, o.id), '{}'::uuid[])
    from app.organization o
   where exists (select 1 from app.membership m
                  where m.organization_id = o.id and m.adult_id = p_adult
                    and m.status = 'active' and app.role_requires_mfa(m.role))
$$;

CREATE OR REPLACE FUNCTION app.notify_org_admins(p_org uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_exclude uuid[], p_admin_invite uuid, p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_adult uuid; v_n int := 0;
begin
  for v_adult in
    select m.adult_id from app.membership m
     where m.organization_id = p_org and m.status = 'active' and app.role_is_admin(m.role)
       and m.adult_id <> all (coalesce(p_exclude, '{}'))
     order by m.started_at, m.id
  loop
    perform app.notify_admin(v_adult, p_kind, p_audience, p_org, p_admin_invite, p_audit_entry, p_params);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

CREATE OR REPLACE FUNCTION app.notify_subject_orgs_admins(p_subject uuid, p_kind app.notice_kind, p_exclude uuid[], p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
                              and m2.status = 'active' and app.role_holds_permission(m2.role, 'admin_mfa.manage'))
             order by u.ord limit 1) as org_id
      from (select distinct m.adult_id from app.membership m
             where m.organization_id = any (v_orgs) and m.status = 'active' and app.role_holds_permission(m.role, 'admin_mfa.manage')) a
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

CREATE OR REPLACE FUNCTION app.notify_admin(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_org uuid, p_admin_invite uuid, p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_id uuid; v_params jsonb := p_params;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind',
                         'roleLabel', 'teamName', 'seasonName', 'positionLabel']))
     or (p_params ? 'method' and (p_params ->> 'method') <> all (array['passkey', 'totp', 'co_admin', 'operator']))
     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator']))
     or exists (select 1 from jsonb_each(p_params) e
                 where e.key in ('roleLabel', 'teamName', 'seasonName', 'positionLabel') and jsonb_typeof(e.value) <> 'string') then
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

CREATE OR REPLACE FUNCTION app.notice_purpose(p_kind app.notice_kind)
 RETURNS app.consent_purpose
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $$
  select case when p_kind::text like 'staff\_%' then 'staff_notices'::app.consent_purpose
              when p_kind::text like 'admin\_%' or p_kind::text in ('org_renamed', 'league_renamed')
              then 'admin_notices'::app.consent_purpose
              else 'guardian_notices'::app.consent_purpose end
$$;

CREATE OR REPLACE FUNCTION app.record_consent_for(p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_purpose is null or p_granted is null
     or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'admin_notices' and btrim(p_wording) <> 'push.admin_notices.v1' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'staff_notices'
     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1']) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $$;

CREATE OR REPLACE FUNCTION ops.create_admin_invite(p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_name text; v_contact text; v_id uuid;
begin
  perform ops.require_operator();
  perform 1 from app.organization o where o.id = p_org for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_name := app.valid_name(p_name);
  v_contact := app.valid_contact(p_contact_kind, p_contact_value);
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from app.membership m
              where m.organization_id = p_org and app.role_is_admin(m.role) and m.status = 'active') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'org_has_admins';
  end if;
  insert into app.admin_invite (organization_id, inviter_kind, invitee_name, token_hash)
  values (p_org, 'operator', v_name, p_token_hash)
  returning id into v_id;
  insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
  values (v_id, p_org, p_contact_kind, v_contact);
  perform app.write_org_audit('admin_invite.created', 'operator', null, array[p_org], p_invite => v_id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'operator'),
    p_sens_after => jsonb_build_object('contact_kind', p_contact_kind, 'contact_value', v_contact));
  return v_id;
end $$;

CREATE OR REPLACE FUNCTION ops.remove_admin(p_membership uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare m app.membership%rowtype; v_audit bigint;
begin
  perform ops.require_operator();
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = m.organization_id for update;
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status <> 'active' then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not app.role_is_admin(m.role) then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  perform set_config('app.actor', 'operator', true);
  update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'operator', ended_by_adult_id = null
   where id = m.id;
  v_audit := app.write_org_audit('admin.removed', 'operator', null, array[m.organization_id],
    p_subject => m.adult_id, p_membership => m.id,
    p_before => jsonb_build_object('status', 'active'),
    p_after => jsonb_build_object('status', 'removed', 'endedBy', 'operator'));
  perform app.notify_admin(m.adult_id, 'admin_removed', 'subject', m.organization_id, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator'));
  perform app.notify_org_admins(m.organization_id, 'admin_removed', 'admin', null, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'subjectName', app.display_name(m.adult_id)));
end $$;

CREATE OR REPLACE FUNCTION ops.restore_admin(p_membership uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare m app.membership%rowtype; v_new uuid; v_audit bigint;
begin
  perform ops.require_operator();
  select * into m from app.membership x where x.id = p_membership;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = m.organization_id for update;
  select * into m from app.membership x where x.id = p_membership for update;
  if m.status = 'active' or not app.role_is_admin(m.role) or exists (select 1 from app.membership x
                                     where x.organization_id = m.organization_id and x.adult_id = m.adult_id
                                       and x.role = m.role and x.status = 'active') then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  insert into app.membership (organization_id, adult_id, role, restored_from_id, started_at)
  values (m.organization_id, m.adult_id, m.role, m.id, clock_timestamp())
  returning id into v_new;
  v_audit := app.write_org_audit('admin.restored', 'operator', null, array[m.organization_id],
    p_subject => m.adult_id, p_membership => v_new,
    p_before => jsonb_build_object('status', m.status), p_after => jsonb_build_object('status', 'active'));
  perform app.notify_admin(m.adult_id, 'admin_restored', 'subject', m.organization_id, null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator'));
  perform app.notify_org_admins(m.organization_id, 'admin_restored', 'admin', array[m.adult_id], null, v_audit,
    jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'subjectName', app.display_name(m.adult_id)));
  return v_new;
end $$;

CREATE OR REPLACE FUNCTION ops.list_orgs()
 RETURNS TABLE(league_id uuid, league_name text, org_id uuid, org_name text, active_admins integer, open_invites integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select l.id, l.name, o.id, o.name,
           (select count(*)::int from app.membership m
             where m.organization_id = o.id and m.status = 'active' and app.role_is_admin(m.role)),
           (select count(*)::int from app.admin_invite i
             where i.organization_id = o.id and app.role_is_admin(i.role)
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      from app.organization o join app.league l on l.id = o.league_id
     order by l.name, o.name, o.id;
end $$;

CREATE OR REPLACE FUNCTION ops.org_overview(p_org uuid)
 RETURNS TABLE(kind text, id uuid, name text, status text, since timestamp with time zone, mfa text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select 'admin'::text, m.id, app.display_name(m.adult_id), m.status::text, m.started_at,
           coalesce((select f.kind::text from app.mfa_factor f where f.adult_id = m.adult_id and f.status = 'active'), 'none')
      from app.membership m
     where m.organization_id = p_org and m.status = 'active' and app.role_is_admin(m.role)
    union all
    select 'invite'::text, i.id, i.invitee_name,
           app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())::text, i.created_at, null::text
      from app.admin_invite i
     where i.organization_id = p_org and app.role_is_admin(i.role)
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
           in ('pending', 'awaiting_confirmation')
     order by 1, 5, 2;
end $$;

CREATE OR REPLACE FUNCTION app.write_org_audit(p_action text, p_actor_kind text, p_actor uuid, p_org_ids uuid[], p_league uuid DEFAULT NULL::uuid, p_subject uuid DEFAULT NULL::uuid, p_membership uuid DEFAULT NULL::uuid, p_invite uuid DEFAULT NULL::uuid, p_before jsonb DEFAULT NULL::jsonb, p_after jsonb DEFAULT NULL::jsonb, p_sens_before jsonb DEFAULT NULL::jsonb, p_sens_after jsonb DEFAULT NULL::jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_request uuid; v_id bigint; v_team uuid; v_season uuid; v_division uuid;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  if p_invite is not null then
    select t.id, t.season_id, t.division_id into v_team, v_season, v_division
      from app.admin_invite i join app.team t on t.id = i.team_id where i.id = p_invite;
  end if;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           subject_adult_id, membership_id, invite_id, league_id, organization_ids, team_id, season_id, division_id,
                           before, after)
  values (v_request, p_actor_kind,
          case when p_actor_kind = 'operator' then null else p_actor end,
          case when p_actor_kind = 'operator' then 'Sports app team' else app.display_name(p_actor) end,
          p_action, p_subject, p_membership, p_invite, p_league, p_org_ids, v_team, v_season, v_division, p_before, p_after)
  returning id into v_id;
  if p_sens_before is not null or p_sens_after is not null then
    insert into audit.entry_sensitive (entry_id, before, after) values (v_id, p_sens_before, p_sens_after);
  end if;
  return v_id;
end $$;

-- app.dispatch_claim: the result gains notice_kind, so the API picks the push body (contracts Push). Dropped and created,
-- re-granted to api_service only.
drop function app.dispatch_claim(integer);
CREATE FUNCTION app.dispatch_claim(p_limit integer)
 RETURNS TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
    select d.id, d.notice_id, n.kind as kind, r.expo_push_token as token,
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
  select i.id, i.token, i.notice_id, i.granted, i.kind
    from info i where i.id in (select l.id from leased l);
end $$;
revoke all on function app.dispatch_claim(integer) from public, anon, authenticated, service_role, sm_operator;
grant execute on function app.dispatch_claim(integer) to api_service;
