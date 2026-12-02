-- create_season: copy the teams in ONE statement (one snapshot), not per division in a loop. Under READ COMMITTED a
-- concurrent rename in the source season between per-division reads could make two copied teams share a name and
-- raise a unique violation (a 500). Same signature, behaviour and audit payload as migration 34; grants are kept by
-- create or replace (verified in 068/010).
create or replace function app.create_season(
  p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid,
  p_copy_teams boolean default false)
returns table (season_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; v_org uuid; v_name text; v_src app.season; v_copied jsonb := null;
  v_season app.season; sd app.division; v_new uuid;
  v_old_ids uuid[] := array[]::uuid[]; v_new_ids uuid[] := array[]::uuid[];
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
