-- 015 Home and Schedule list (FR-007, research R4): the upcoming events of every team a guardian's children are on, one row
-- per event, with the team name, the event's org's today and the caller's own children on the team. Keyset on (starts_at, id);
-- returns p_limit + 1 rows so the caller can tell there is another page. Same team rule as app.my_child_schedules (migration 69).
create function app.my_family_events(p_after_at timestamptz, p_after_id uuid, p_limit int, p_at timestamptz default now())
returns table (id uuid, version int, team_id uuid, kind app.team_event_kind, event_date date, start_time time, end_time time,
               arrive_time time, location text, opponent text, home_away app.home_away, notes text,
               cancel_reason app.event_cancel_reason, cancel_reason_text text, changed_was jsonb, ended boolean,
               within_day boolean, starts_at timestamptz, cancelled boolean,
               team_name text, org_today date, children jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id, r.version, r.team_id, r.kind, r.event_date, r.start_time, r.end_time, r.arrive_time, r.location, r.opponent,
         r.home_away, r.notes, r.cancel_reason, r.cancel_reason_text, r.changed_was, r.ended, r.within_day, r.starts_at, r.cancelled,
         t.name, app.org_today(t.organization_id, p_at),
         (select jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(c.preferred_name, c.first_name))
                           order by coalesce(c.preferred_name, c.first_name), c.id)
            from app.season_registration sr
            join app.child c on c.id = sr.child_id
           where sr.team_id = r.team_id and sr.status = 'active'
             and sr.child_id in (select authz.my_active_child_ids()))
    from app.team_event_rows(array(select distinct sr.team_id
                                     from app.season_registration sr
                                    where sr.child_id in (select authz.my_active_child_ids())
                                      and sr.status = 'active' and sr.team_id is not null), p_at) r
    join app.team t on t.id = r.team_id
   where not r.ended
     and (p_after_at is null or (r.starts_at, r.id) > (p_after_at, p_after_id))
   order by r.starts_at, r.id
   limit greatest(least(coalesce(p_limit, 50), 100), 0) + 1
$$;

revoke all on function app.my_family_events(timestamptz, uuid, int, timestamptz) from public, anon, authenticated, service_role, api_service;
grant execute on function app.my_family_events(timestamptz, uuid, int, timestamptz) to authenticated;
