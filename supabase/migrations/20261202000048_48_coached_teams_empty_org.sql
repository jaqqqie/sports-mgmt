-- 006 migration 48: app.my_coached_teams keeps an org's row (with seasons: []) when none of my assignments there is visible,
-- not only when I have no active assignment there. An assignment on an archived team, or a team of an archived season, is
-- still active but drops out of `mine`; contracts/api.md "GET /v1/teams" keeps the org with `seasons: []` in that case
-- (spec Edge Cases: archived team / archived season). Body = migration 47's with only the empty-org `not exists` changed.
create or replace function app.my_coached_teams()
returns table (organization_id uuid, org_name text, league_name text, season_id uuid, season_name text, season_start date,
               season_end date, season_age_as_of date, division_id uuid, division_name text, division_basis app.division_basis,
               division_range_from int, division_range_to int, division_weight_limit_lb int, team_id uuid, team_name text,
               assignment_id uuid, assignment_version int, role_key text, "position" app.team_position)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := authz.current_adult_id();
begin
  if v_actor is null then
    if authz.current_auth_user_id() is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    raise exception 'profile_required' using errcode = 'SM008';
  end if;
  return query
  with mine as (
    select a.id as assignment_id, a.version as assignment_version, a.role_key, a.position, a.team_id, a.organization_id
      from app.team_assignment a
      join app.membership m on m.id = a.membership_id and m.status = 'active'
     where a.adult_id = v_actor and a.status = 'active'
       and a.team_id in (select authz.my_team_ids_with('own_teams.read'))
       and app.role_holds_permission(m.role, 'own_teams.read')
  ), rows_ as (
    select o.id as organization_id, o.name as org_name, l.name as league_name, s.id as season_id, s.name as season_name,
           s.start_date as season_start, s.end_date as season_end, s.age_as_of as season_age_as_of,
           d.id as division_id, d.name as division_name, d.basis as division_basis, d.range_from as division_range_from,
           d.range_to as division_range_to, d.weight_limit_lb as division_weight_limit_lb,
           t.id as team_id, t.name as team_name, mine.assignment_id, mine.assignment_version, mine.role_key, mine.position
      from mine
      join app.team t on t.id = mine.team_id
      join app.season s on s.id = t.season_id
      join app.division d on d.id = t.division_id
      join app.organization o on o.id = t.organization_id
      join app.league l on l.id = o.league_id
    union all
    select o.id, o.name, l.name, null::uuid, null::text, null::date, null::date, null::date,
           null::uuid, null::text, null::app.division_basis, null::int, null::int, null::int,
           null::uuid, null::text, null::uuid, null::int, null::text, null::app.team_position
      from app.organization o join app.league l on l.id = o.league_id
     where exists (select 1 from app.membership m join app.role r on r.key = m.role
                    where m.organization_id = o.id and m.adult_id = v_actor and m.status = 'active'
                      and r.scope = 'team' and app.role_holds_permission(m.role, 'own_teams.read'))
       and not exists (select 1 from mine where mine.organization_id = o.id)
  )
  select * from rows_ x order by x.org_name, x.season_start, x.team_name, x.team_id;
end $$;
