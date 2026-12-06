-- 69 schedules: helpers, commands, reads (data-model 011 §3). Re-created functions are copied from their live bodies
-- (migration 66 state, pg_get_functiondef after a reset), changing only what the data model names: each changed line is
-- marked "-- 011".
--
-- Lock order (research R19, extends 010's): org row (require_permission) -> team (for update) -> events (for update). A head
-- coach's command takes the team first (app.require_team_permission) and never the org row, so no path takes the org row
-- after a team row. All writes to one team's schedule serialise on its team row.

------------------------------------------------------------------------------------------------------------
-- 3.1 authorization helpers
------------------------------------------------------------------------------------------------------------
-- Body as migration 41 (live): a position permission (app.role_position_permission) also counts, while the adult is assigned
-- to the team in that position. has_permission, holds_permission and my_org_ids_* read role_permission only, so a position
-- permission never grants anything org-wide.
create or replace function authz.my_team_ids_with(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh),
       p as (select x.needs_mfa from app.permission x where x.key = p_permission)
  select distinct a.team_id
    from app.team_assignment a
    join app.membership m on m.id = a.membership_id and m.status = 'active'
    join app.team t on t.id = a.team_id and t.archived_at is null
    join app.season s on s.id = t.season_id and s.archived_at is null
   cross join p cross join f
   where a.adult_id = authz.current_adult_id() and a.status = 'active'
     and (exists (select 1 from app.role_permission rp where rp.role_key = m.role and rp.permission_key = p_permission)   -- 011
          or exists (select 1 from app.role_position_permission pp   -- 011
                      where pp.role_key = m.role and pp.position = a.position and pp.permission_key = p_permission))   -- 011
     and (not p.needs_mfa or f.fresh)
$$;

-- The teams of the caller's active children (active registrations that have a team).
create function authz.my_child_team_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct r.team_id from app.season_registration r
   where r.status = 'active' and r.team_id is not null and r.child_id in (select authz.my_active_child_ids())
$$;

-- Who may read a team's schedule: an org admin with schedules.read, a coach of the team, a guardian of a player on it.
create function authz.can_read_team_schedule(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from app.team t where t.id = p_team and authz.has_permission(t.organization_id, 'schedules.read'))
                  or p_team in (select authz.my_team_ids_with('own_team_schedules.read'))
                  or p_team in (select authz.my_child_team_ids()), false)
$$;

-- A head coach's gate: the team is among the caller's teams for the permission (SM001 otherwise), locked for update, re-checked after the lock.
create function app.require_team_permission(p_team uuid, p_permission app.permission_key) returns app.team
language plpgsql security definer set search_path = '' as $$
declare t app.team;
begin
  perform app.require_actor();
  if p_team is null or p_team not in (select authz.my_team_ids_with(p_permission)) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into t from app.team x where x.id = p_team for update;
  if not found or p_team not in (select authz.my_team_ids_with(p_permission)) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if (select x.needs_mfa from app.permission x where x.key = p_permission) and not authz.mfa_fresh() then
    raise exception 'mfa_required' using errcode = 'SM016';
  end if;
  return t;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.3 internal helpers (granted to no app role)
------------------------------------------------------------------------------------------------------------
create function app.write_schedule_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_team uuid,
  p_event_ids uuid[], p_before jsonb, p_after jsonb)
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
                           organization_ids, season_id, division_id, team_id, team_event_ids, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action,
          array[p_org], p_season, p_division, p_team, p_event_ids, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

-- An event as the audit entries carry it (times HH:MM).
create function app.event_fields_json(e app.team_event) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'id', e.id, 'kind', e.kind, 'date', e.event_date,
           'startTime', to_char(e.start_time, 'HH24:MI'), 'endTime', to_char(e.end_time, 'HH24:MI'),
           'arriveTime', to_char(e.arrive_time, 'HH24:MI'),
           'location', e.location, 'opponent', e.opponent, 'homeAway', e.home_away, 'notes', e.notes,
           'cancelled', case when e.cancelled_at is null then null
                             else jsonb_build_object('reason', e.cancel_reason, 'reasonText', e.cancel_reason_text) end)
$$;

-- The one place derived values are computed (research R8): FR-009's columns plus ended, within_day and the Changed mark
-- (shown only until the event ends). Internal: the reads below pick their columns from it.
create function app.team_event_rows(p_team_ids uuid[], p_at timestamptz default now())
returns table (id uuid, version int, team_id uuid, kind app.team_event_kind, event_date date, start_time time, end_time time,
               arrive_time time, location text, opponent text, home_away app.home_away, notes text,
               cancel_reason app.event_cancel_reason, cancel_reason_text text, changed_was jsonb, ended boolean,
               within_day boolean, starts_at timestamptz, cancelled boolean)
language sql stable security definer set search_path = '' as $$
  select e.id, e.version, e.team_id, e.kind, e.event_date, e.start_time, e.end_time, e.arrive_time, e.location, e.opponent,
         e.home_away, e.notes, e.cancel_reason, e.cancel_reason_text,
         case when e.ends_at > p_at then e.last_change_was end,
         e.ends_at <= p_at,
         e.starts_at <= p_at + interval '24 hours' and e.ends_at > p_at,
         e.starts_at, e.cancelled_at is not null
    from app.team_event e
   where e.team_id = any (p_team_ids)
$$;

-- The wording versions that cover a notice kind (null: any version does). Only the four staff schedule kinds name any (research R13).
create function app.notice_wordings(p_kind app.notice_kind) returns text[]
language sql immutable set search_path = '' as $$
  select case when p_kind::text like 'staff\_schedule\_%' then array['push.staff_notices.v2', 'push.staff_notices.invite.v2'] end
$$;

-- The notices of one save (research R12): each active guardian of a child with an active registration on the team (one notice
-- per adult, all of their children's first names), then each adult actively assigned to the team in a role that holds
-- own_team_schedules.read role-wide who has not had a guardian notice. The actor gets none. Base params are built here.
create function app.notify_schedule(p_actor uuid, p_as app.schedule_actor, p_team uuid, p_event uuid, p_entry bigint,
  p_change text, p_urgent boolean, p_params jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  t app.team; v_params jsonb; v_adult uuid; v_child uuid; v_names jsonb; v_id uuid; v_n int := 0; v_seen uuid[] := array[p_actor];
  v_g app.notice_kind; v_s app.notice_kind; e record;
begin
  if p_change is null or p_change <> all (array['added', 'changed', 'cancelled', 'removed']) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into t from app.team x where x.id = p_team;
  v_g := ('schedule_event_' || p_change)::app.notice_kind;
  v_s := ('staff_schedule_event_' || p_change)::app.notice_kind;
  v_params := coalesce(p_params, '{}'::jsonb)
              || jsonb_build_object('orgName', (select o.name from app.organization o where o.id = t.organization_id), 'teamName', t.name);
  if p_as <> 'org' then   -- the coach path (the only other label of app.schedule_actor; a role key is never named in a function body, 037)
    v_params := v_params || jsonb_build_object(
      'actorName', app.display_name(p_actor),
      'actorRoleLabel', (select ro.label from app.team_assignment a
                           join app.membership m on m.id = a.membership_id and m.status = 'active'
                           join app.role ro on ro.key = a.role_key
                          where a.team_id = p_team and a.adult_id = p_actor and a.status = 'active'
                          order by a.created_at, a.id limit 1));
  end if;
  -- the whitelist: exactly these keys, with these shapes
  for e in select x.key, x.value from jsonb_each(v_params) x loop
    if e.key <> all (array['orgName', 'teamName', 'actorName', 'actorRoleLabel', 'eventKind', 'eventCount', 'eventDate', 'startTime',
                           'opponent', 'changes', 'cancelReason', 'cancelReasonText'])
       or (e.key = 'eventCount' and (jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}') !~ '^[1-9][0-9]*$'))
       or (e.key = 'changes' and (jsonb_typeof(e.value) <> 'object'
                                  or exists (select 1 from jsonb_object_keys(e.value) c where c <> all (array['fields', 'was', 'now']))
                                  or not (e.value ?& array['fields', 'was', 'now'])))
       or (e.key not in ('eventCount', 'changes') and jsonb_typeof(e.value) <> 'string') then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;

  for v_adult, v_child, v_names in
    select g.adult_id, (array_agg(c.id order by c.first_name, c.id))[1], jsonb_agg(c.first_name order by c.first_name, c.id)
      from app.season_registration r
      join app.guardianship g on g.child_id = r.child_id and g.status = 'active'
      join app.child c on c.id = r.child_id
     where r.team_id = p_team and r.status = 'active' and g.adult_id <> p_actor
     group by g.adult_id
     order by min(c.first_name), g.adult_id
  loop
    insert into app.notice (recipient_adult_id, kind, audience, child_id, team_id, team_event_id, audit_entry_id, urgent, params, created_at)
    values (v_adult, v_g, 'guardian', v_child, p_team, p_event, p_entry, p_urgent,
            v_params || jsonb_build_object('childFirstNames', v_names), clock_timestamp())
    returning id into v_id;
    insert into app.push_outbox (notice_id, push_registration_id)
    select v_id, r.id from app.push_registration r where r.adult_id = v_adult;
    v_seen := v_seen || v_adult;
    v_n := v_n + 1;
  end loop;

  for v_adult in
    select distinct a.adult_id
      from app.team_assignment a
      join app.membership m on m.id = a.membership_id and m.status = 'active'
      join app.role_permission rp on rp.role_key = m.role and rp.permission_key = 'own_team_schedules.read'
     where a.team_id = p_team and a.status = 'active' and a.adult_id <> all (v_seen)
     order by a.adult_id
  loop
    insert into app.notice (recipient_adult_id, kind, audience, organization_id, team_id, team_event_id, audit_entry_id, urgent, params, created_at)
    values (v_adult, v_s, 'subject', t.organization_id, p_team, p_event, p_entry, p_urgent, v_params, clock_timestamp())
    returning id into v_id;
    insert into app.push_outbox (notice_id, push_registration_id)
    select v_id, r.id from app.push_registration r where r.adult_id = v_adult;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Validates the field object of an add (p_cur null) or a change (p_cur = the stored event) and returns the merged values, normalised:
-- {date, startTime, endTime, arriveTime, location, opponent, homeAway, notes} (strings or JSON null; times HH:MM). `kind` is the
-- caller's. Every refusal is SM009 with detail field:reason (contracts "Errors"). p_with_date false: a repeating add, no date here.
create function app.schedule_fields(p_obj jsonb, p_cur app.team_event, p_kind app.team_event_kind, p_org uuid,
  p_season_start date, p_season_end date, p_with_date boolean)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  k text; v jsonb; v_date text; v_start text; v_end text; v_arrive text; v_loc text; v_opp text; v_home text; v_notes text; v_d date;
  c_time constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if p_obj is null or jsonb_typeof(p_obj) <> 'object' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  for k in select jsonb_object_keys(p_obj) loop
    if k <> all (array['date', 'startTime', 'endTime', 'arriveTime', 'location', 'opponent', 'homeAway', 'notes']) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;
  if p_cur.id is not null then   -- a composite is `is not null` only when every field is
    v_date := p_cur.event_date::text; v_start := to_char(p_cur.start_time, 'HH24:MI'); v_end := to_char(p_cur.end_time, 'HH24:MI');
    v_arrive := to_char(p_cur.arrive_time, 'HH24:MI'); v_loc := p_cur.location; v_opp := p_cur.opponent;
    v_home := p_cur.home_away::text; v_notes := p_cur.notes;
  end if;

  if p_obj ? 'date' then
    if not p_with_date then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:not_allowed';
    end if;
    if jsonb_typeof(p_obj -> 'date') <> 'string' or (p_obj ->> 'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:invalid';
    end if;
    v_date := p_obj ->> 'date';
  end if;
  if p_with_date then
    begin
      v_d := v_date::date;
    exception when others then
      v_d := null;
    end;
    if v_d is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:invalid';
    end if;
  end if;

  if p_obj ? 'startTime' then
    if jsonb_typeof(p_obj -> 'startTime') <> 'string' or (p_obj ->> 'startTime') !~ c_time then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'startTime:invalid';
    end if;
    v_start := p_obj ->> 'startTime';
  end if;
  if v_start is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'startTime:invalid';
  end if;
  if p_obj ? 'endTime' then
    if jsonb_typeof(p_obj -> 'endTime') <> 'string' or (p_obj ->> 'endTime') !~ c_time then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'endTime:invalid';
    end if;
    v_end := p_obj ->> 'endTime';
  end if;
  if v_end is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'endTime:invalid';
  end if;
  if p_obj ? 'arriveTime' then
    v := p_obj -> 'arriveTime';
    if jsonb_typeof(v) = 'null' then
      v_arrive := null;
    elsif jsonb_typeof(v) <> 'string' or (p_obj ->> 'arriveTime') !~ c_time then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'arriveTime:invalid';
    else
      v_arrive := p_obj ->> 'arriveTime';
    end if;
  end if;

  if p_obj ? 'location' then
    if jsonb_typeof(p_obj -> 'location') <> 'string' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'location:required';
    end if;
    v_loc := btrim(p_obj ->> 'location');
  end if;
  if v_loc is null or v_loc = '' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'location:required';
  end if;
  if char_length(v_loc) > 120 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'location:too_long';
  end if;

  if p_obj ? 'opponent' then
    v := p_obj -> 'opponent';
    if jsonb_typeof(v) = 'null' then
      v_opp := null;
    elsif jsonb_typeof(v) <> 'string' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'opponent:invalid';
    elsif p_kind = 'practice' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'opponent:not_allowed';
    else
      v_opp := btrim(p_obj ->> 'opponent');
    end if;
  end if;
  if p_obj ? 'homeAway' then
    v := p_obj -> 'homeAway';
    if jsonb_typeof(v) = 'null' then
      v_home := null;
    elsif jsonb_typeof(v) <> 'string' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'homeAway:invalid';
    elsif p_kind = 'practice' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'homeAway:not_allowed';
    elsif (p_obj ->> 'homeAway') <> all (array['home', 'away']) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'homeAway:invalid';
    else
      v_home := p_obj ->> 'homeAway';
    end if;
  end if;
  if p_kind = 'game' then
    if v_opp is null or v_opp = '' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'opponent:required';
    end if;
    if char_length(v_opp) > 60 then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'opponent:too_long';
    end if;
    if v_home is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'homeAway:required';
    end if;
  else
    v_opp := null; v_home := null;
  end if;

  if p_obj ? 'notes' then
    v := p_obj -> 'notes';
    if jsonb_typeof(v) = 'null' then
      v_notes := null;
    elsif jsonb_typeof(v) <> 'string' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'notes:invalid';
    else
      v_notes := nullif(btrim(p_obj ->> 'notes'), '');
    end if;
  end if;
  if char_length(v_notes) > 500 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'notes:too_long';
  end if;

  if v_end <= v_start then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'endTime:before_start';
  end if;
  if v_arrive is not null and v_arrive > v_start then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'arriveTime:after_start';
  end if;
  if p_with_date then
    if v_d < p_season_start or v_d > p_season_end then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:outside_season';
    end if;
    if app.org_local_instant(p_org, v_d, v_start::time) is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'startTime:nonexistent';
    end if;
    if app.org_local_instant(p_org, v_d, v_end::time) is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'endTime:nonexistent';
    end if;
    if v_arrive is not null and app.org_local_instant(p_org, v_d, v_arrive::time) is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'arriveTime:nonexistent';
    end if;
  end if;
  return jsonb_build_object('date', v_date, 'startTime', v_start, 'endTime', v_end, 'arriveTime', v_arrive,
                            'location', v_loc, 'opponent', v_opp, 'homeAway', v_home, 'notes', v_notes);
end $$;

-- The gate, locks and state checks shared by change, cancel and delete (research R20): the event exists in the org (SM023) -> the
-- permission gate and the team lock (SM001, SM016) -> the event lock -> a head coach on a game (SM001) -> the version (SM009 when null,
-- SM022 with the event id) -> season archived (SM026) -> team archived (SM030) -> ended (SM049) -> cancelled (SM050, unless allowed).
-- Returns the locked event.
create function app.schedule_event_open(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int, p_allow_cancelled boolean)
returns app.team_event
language plpgsql security definer set search_path = '' as $$
declare e app.team_event; t app.team; v_team uuid;
begin
  if p_as is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select x.team_id into v_team from app.team_event x where x.id = p_event and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_as = 'org' then
    perform app.require_permission(p_org, 'schedules.manage');
    select * into t from app.team x where x.id = v_team for update;
  else
    t := app.require_team_permission(v_team, 'own_team_practices.manage');
    if t.organization_id is distinct from p_org then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
  end if;
  select * into e from app.team_event x where x.id = p_event for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_as <> 'org' and e.kind = 'game' then   -- a head coach on a game (the coach path is the only other label; no role key in a function body, 037)
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> e.version then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = p_event::text;
  end if;
  if (select s.archived_at from app.season s where s.id = e.season_id) is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  if e.ends_at <= now() then
    raise exception 'event_ended' using errcode = 'SM049';
  end if;
  if e.cancelled_at is not null and not p_allow_cancelled then
    raise exception 'event_cancelled' using errcode = 'SM050';
  end if;
  return e;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.2 commands (granted to authenticated)
------------------------------------------------------------------------------------------------------------
-- The ISO days of week a repeat picks, both ends included.
create function app.practice_dates(p_first date, p_until date, p_weekdays int[]) returns setof date
language sql immutable set search_path = '' as $$
  select d::date from generate_series(p_first::timestamp, p_until::timestamp, interval '1 day') d
   where extract(isodow from d)::int = any (p_weekdays) order by 1
$$;

create function app.add_team_events(p_org uuid, p_team uuid, p_as app.schedule_actor, p_add_id uuid, p_event jsonb, p_repeat jsonb)
returns table (event_id uuid, event_date date, replayed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_actor uuid; t app.team; s app.season; v_kind app.team_event_kind; v_f jsonb; k text; v_first date; v_until date; v_wd int[];
  v_dates date[]; v_n int; v_ids uuid[] := '{}'::uuid[]; v_id uuid; d date; v_entry bigint; v_end_at timestamptz; w jsonb; v_params jsonb;
  v_org_name text;
begin
  perform app.require_actor();
  v_actor := authz.current_adult_id();
  if p_as is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_as = 'org' then
    perform app.require_permission(p_org, 'schedules.manage');
    select * into t from app.team x where x.id = p_team and x.organization_id = p_org for update;
    if not found then
      raise exception 'gone' using errcode = 'SM023', detail = 'teamId';
    end if;
  else
    t := app.require_team_permission(p_team, 'own_team_practices.manage');
    if t.organization_id is distinct from p_org then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    if jsonb_typeof(p_event) = 'object' and p_event ->> 'kind' = 'game' then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
  end if;
  if p_add_id is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  -- replay: the same save again returns what it made and writes nothing. An add_id that names anything but this team's own events
  -- (another org's or team's, or on the coach path a game) is refused, so a known id never returns another team's event date.
  if exists (select 1 from app.team_event x where x.add_id = p_add_id) then   -- 011
    if exists (select 1 from app.team_event x
                where x.add_id = p_add_id
                  and (x.organization_id <> p_org or x.team_id <> p_team or (p_as <> 'org' and x.kind <> 'practice'))) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    return query select x.id, x.event_date, true from app.team_event x
                  where x.add_id = p_add_id and x.organization_id = p_org order by x.event_date, x.start_time, x.id;
    return;
  end if;
  -- a deleted event's id can't come back: the delete's audit entry still names it
  if exists (select 1 from audit.entry en where en.action = 'team_event.deleted' and en.team_event_ids @> array[p_add_id]) then   -- 011
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;

  select * into s from app.season x where x.id = t.season_id;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;

  if p_event is null or jsonb_typeof(p_event) <> 'object' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  for k in select jsonb_object_keys(p_event) loop
    if k <> all (array['kind', 'date', 'startTime', 'endTime', 'arriveTime', 'location', 'opponent', 'homeAway', 'notes']) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;
  if jsonb_typeof(p_event -> 'kind') is distinct from 'string' or (p_event ->> 'kind') <> all (array['game', 'practice']) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'kind:invalid';
  end if;
  v_kind := (p_event ->> 'kind')::app.team_event_kind;

  if p_repeat is not null then
    if jsonb_typeof(p_repeat) <> 'object' then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    if v_kind <> 'practice' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'kind:repeat_practice_only';
    end if;
  end if;
  v_f := app.schedule_fields(p_event - 'kind', null, v_kind, p_org, s.start_date, s.end_date, p_repeat is null);

  if p_repeat is not null then
    for k in select jsonb_object_keys(p_repeat) loop
      if k <> all (array['firstDate', 'untilDate', 'weekdays']) then
        raise exception 'validation_failed' using errcode = 'SM009';
      end if;
    end loop;
    if not (p_repeat ?& array['firstDate', 'untilDate', 'weekdays']) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    if jsonb_typeof(p_repeat -> 'firstDate') <> 'string' or (p_repeat ->> 'firstDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'firstDate:invalid';
    end if;
    if jsonb_typeof(p_repeat -> 'untilDate') <> 'string' or (p_repeat ->> 'untilDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'untilDate:invalid';
    end if;
    begin
      v_first := (p_repeat ->> 'firstDate')::date;
    exception when others then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'firstDate:invalid';
    end;
    begin
      v_until := (p_repeat ->> 'untilDate')::date;
    exception when others then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'untilDate:invalid';
    end;
    if jsonb_typeof(p_repeat -> 'weekdays') <> 'array' or jsonb_array_length(p_repeat -> 'weekdays') = 0 then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'weekdays:invalid';
    end if;
    v_wd := '{}'::int[];
    for w in select x from jsonb_array_elements(p_repeat -> 'weekdays') x loop
      if jsonb_typeof(w) <> 'number' or (w #>> '{}') !~ '^[1-7]$' or (w #>> '{}')::int = any (v_wd) then
        raise exception 'validation_failed' using errcode = 'SM009', detail = 'weekdays:invalid';
      end if;
      v_wd := v_wd || (w #>> '{}')::int;
    end loop;
    if v_first < s.start_date then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'firstDate:before_season_start';
    end if;
    if v_until > s.end_date then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'untilDate:after_season_end';
    end if;
    if v_until < v_first then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'untilDate:before_first';
    end if;
    v_dates := array(select app.practice_dates(v_first, v_until, v_wd));
    v_n := cardinality(v_dates);
    if v_n = 0 then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'weekdays:no_dates';
    end if;
    if v_n > 120 then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'untilDate:too_many:' || v_n;
    end if;
    v_end_at := app.org_local_instant(p_org, v_dates[1], (v_f ->> 'endTime')::time);
    if v_end_at is not null and v_end_at <= now() then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'firstDate:past';
    end if;
  else
    v_dates := array[(v_f ->> 'date')::date];
    v_n := 1;
    v_end_at := app.org_local_instant(p_org, v_dates[1], (v_f ->> 'endTime')::time);
    if v_end_at <= now() then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:past';
    end if;
  end if;

  foreach d in array v_dates loop
    v_id := case when p_repeat is null then p_add_id else gen_random_uuid() end;
    insert into app.team_event (id, organization_id, season_id, team_id, add_id, kind, event_date, start_time, end_time, arrive_time,
                                location, opponent, home_away, notes, starts_at, ends_at, created_by_adult_id, updated_by_adult_id)
    values (v_id, p_org, t.season_id, t.id, p_add_id, v_kind, d, (v_f ->> 'startTime')::time, (v_f ->> 'endTime')::time,
            (v_f ->> 'arriveTime')::time, v_f ->> 'location', v_f ->> 'opponent', (v_f ->> 'homeAway')::app.home_away, v_f ->> 'notes',
            now(), now(), v_actor, v_actor);
    v_ids := v_ids || v_id;
  end loop;

  select o.name into v_org_name from app.organization o where o.id = p_org;
  v_entry := app.write_schedule_audit('team_event.added', v_actor, p_org, t.season_id, t.division_id, t.id, v_ids, null,
    jsonb_build_object(
      'as', p_as, 'kind', v_kind, 'count', v_n,
      'events', (select jsonb_agg(jsonb_build_object('id', x.id, 'date', x.event_date) order by x.event_date, x.start_time, x.id)
                   from app.team_event x where x.id = any (v_ids)),
      'startTime', v_f -> 'startTime', 'endTime', v_f -> 'endTime', 'arriveTime', v_f -> 'arriveTime', 'location', v_f -> 'location',
      'opponent', v_f -> 'opponent', 'homeAway', v_f -> 'homeAway', 'notes', v_f -> 'notes',
      'repeat', case when p_repeat is null then null
                     else jsonb_build_object('firstDate', v_first, 'untilDate', v_until, 'weekdays', to_jsonb(v_wd)) end,
      'teamName', t.name, 'seasonName', s.name, 'orgName', v_org_name));

  v_params := jsonb_build_object('eventKind', v_kind, 'eventCount', v_n);
  if v_n = 1 then
    v_params := v_params || jsonb_build_object('eventDate', v_dates[1], 'startTime', v_f -> 'startTime');
    if v_kind = 'game' then
      v_params := v_params || jsonb_build_object('opponent', v_f -> 'opponent');
    end if;
  end if;
  perform app.notify_schedule(v_actor, p_as, t.id, case when v_n = 1 then v_ids[1] end, v_entry, 'added', false, v_params);

  return query select x.id, x.event_date, false from app.team_event x where x.id = any (v_ids) order by x.event_date, x.start_time, x.id;
end $$;

create function app.change_team_event(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int, p_patch jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; e app.team_event; t app.team; s app.season; v_old jsonb; v_new jsonb; f text; v_changed text[] := '{}'::text[];
  v_before jsonb; v_after jsonb; v_mark jsonb := null; v_version int; v_entry bigint; v_end_at timestamptz; v_starts timestamptz;
  v_was jsonb := '{}'::jsonb; v_now jsonb := '{}'::jsonb; v_cf text[] := '{}'::text[]; v_org_name text;
begin
  v_actor := authz.current_adult_id();
  e := app.schedule_event_open(p_org, p_event, p_as, p_expected_version, false);
  select * into t from app.team x where x.id = e.team_id;
  select * into s from app.season x where x.id = e.season_id;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_patch ? 'kind' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'kind:not_changeable';
  end if;
  v_new := app.schedule_fields(p_patch, e, e.kind, p_org, s.start_date, s.end_date, true);
  v_old := app.event_fields_json(e);
  v_end_at := app.org_local_instant(p_org, (v_new ->> 'date')::date, (v_new ->> 'endTime')::time);
  if v_end_at <= now() then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'date:past';
  end if;

  foreach f in array array['date', 'startTime', 'endTime', 'arriveTime', 'location', 'opponent', 'homeAway', 'notes'] loop
    if (v_new -> f) is distinct from (v_old -> f) then
      v_changed := v_changed || f;
    end if;
  end loop;
  if cardinality(v_changed) = 0 then
    return e.version;
  end if;

  v_before := jsonb_build_object('id', e.id, 'kind', e.kind, 'date', v_old -> 'date');
  v_after := jsonb_build_object('id', e.id, 'kind', e.kind, 'date', v_new -> 'date');
  foreach f in array v_changed loop
    v_before := v_before || jsonb_build_object(f, v_old -> f);
    v_after := v_after || jsonb_build_object(f, v_new -> f);
    if f = any (array['date', 'startTime', 'endTime', 'arriveTime', 'location']) then
      v_mark := coalesce(v_mark, '{}'::jsonb) || jsonb_build_object(f, v_old -> f);
    end if;
    if f <> 'notes' then
      v_cf := v_cf || f;
      v_was := v_was || jsonb_build_object(f, v_old -> f);
      v_now := v_now || jsonb_build_object(f, v_new -> f);
    end if;
  end loop;

  update app.team_event set event_date = (v_new ->> 'date')::date, start_time = (v_new ->> 'startTime')::time,
         end_time = (v_new ->> 'endTime')::time, arrive_time = (v_new ->> 'arriveTime')::time, location = v_new ->> 'location',
         opponent = v_new ->> 'opponent', home_away = (v_new ->> 'homeAway')::app.home_away, notes = v_new ->> 'notes',
         last_change_at = case when v_mark is not null then now() else last_change_at end,
         last_change_was = coalesce(v_mark, last_change_was),
         updated_by_adult_id = v_actor
   where id = e.id
  returning version, starts_at into v_version, v_starts;

  select o.name into v_org_name from app.organization o where o.id = p_org;
  v_after := v_after || jsonb_build_object('changedFields', to_jsonb(v_changed), 'teamName', t.name, 'seasonName', s.name,
                                           'orgName', v_org_name, 'as', p_as);
  v_entry := app.write_schedule_audit('team_event.changed', v_actor, p_org, e.season_id, t.division_id, t.id, array[e.id], v_before, v_after);

  if cardinality(v_cf) > 0 then
    perform app.notify_schedule(v_actor, p_as, t.id, e.id, v_entry, 'changed',
      e.starts_at <= now() + interval '24 hours' or v_starts <= now() + interval '24 hours',
      jsonb_build_object('eventKind', e.kind, 'eventDate', v_old -> 'date',
                         'changes', jsonb_build_object('fields', to_jsonb(v_cf), 'was', v_was, 'now', v_now)));
  end if;
  return v_version;
end $$;

create function app.cancel_team_event(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int,
  p_reason app.event_cancel_reason, p_reason_text text)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; e app.team_event; t app.team; s app.season; v_text text; v_version int; v_entry bigint; v_params jsonb; v_org_name text;
begin
  v_actor := authz.current_adult_id();
  e := app.schedule_event_open(p_org, p_event, p_as, p_expected_version, false);
  if p_reason is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'reason:required';
  end if;
  if p_reason = 'other' then
    v_text := btrim(p_reason_text);
    if v_text is null or v_text = '' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'reasonText:required';
    end if;
    if char_length(v_text) > 60 then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'reasonText:too_long';
    end if;
  elsif p_reason_text is not null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'reasonText:not_allowed';
  end if;
  select * into t from app.team x where x.id = e.team_id;
  select * into s from app.season x where x.id = e.season_id;

  update app.team_event set cancelled_at = now(), cancelled_by_adult_id = v_actor, cancel_reason = p_reason,
         cancel_reason_text = v_text, updated_by_adult_id = v_actor
   where id = e.id
  returning version into v_version;

  select o.name into v_org_name from app.organization o where o.id = p_org;
  v_entry := app.write_schedule_audit('team_event.cancelled', v_actor, p_org, e.season_id, t.division_id, t.id, array[e.id],
    jsonb_build_object('id', e.id, 'kind', e.kind, 'date', e.event_date, 'startTime', to_char(e.start_time, 'HH24:MI'), 'cancelled', null),
    jsonb_build_object('id', e.id, 'kind', e.kind, 'date', e.event_date, 'startTime', to_char(e.start_time, 'HH24:MI'),
                       'reason', p_reason, 'reasonText', v_text, 'teamName', t.name, 'seasonName', s.name, 'orgName', v_org_name, 'as', p_as));

  v_params := jsonb_build_object('eventKind', e.kind, 'eventDate', e.event_date, 'startTime', to_char(e.start_time, 'HH24:MI'),
                                 'cancelReason', p_reason);
  if v_text is not null then
    v_params := v_params || jsonb_build_object('cancelReasonText', v_text);
  end if;
  perform app.notify_schedule(v_actor, p_as, t.id, e.id, v_entry, 'cancelled', e.starts_at <= now() + interval '24 hours', v_params);
  return v_version;
end $$;

create function app.delete_team_event(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; e app.team_event; t app.team; s app.season; v_entry bigint; v_org_name text;
begin
  v_actor := authz.current_adult_id();
  e := app.schedule_event_open(p_org, p_event, p_as, p_expected_version, true);
  select * into t from app.team x where x.id = e.team_id;
  select * into s from app.season x where x.id = e.season_id;
  select o.name into v_org_name from app.organization o where o.id = p_org;

  v_entry := app.write_schedule_audit('team_event.deleted', v_actor, p_org, e.season_id, t.division_id, t.id, array[e.id],
    app.event_fields_json(e),
    jsonb_build_object('teamName', t.name, 'seasonName', s.name, 'orgName', v_org_name, 'as', p_as));
  -- an event that was cancelled already told its families; deleting it tells no one (so it is never urgent)
  if e.cancelled_at is null then
    perform app.notify_schedule(v_actor, p_as, t.id, null, v_entry, 'removed', e.starts_at <= now() + interval '24 hours',
      jsonb_build_object('eventKind', e.kind, 'eventDate', e.event_date, 'startTime', to_char(e.start_time, 'HH24:MI')));
  end if;
  delete from app.team_event where id = e.id;
end $$;

-- The repeat preview: the add command's rules, read-only and without a lock. n, first_date and last_date come from
-- practice_dates even when there is an issue, so the form can say "That makes 136 practices."
create function app.preview_practices(p_org uuid, p_team uuid, p_first date, p_until date, p_weekdays int[])
returns table (n int, first_date date, last_date date, issue text)
language plpgsql stable security definer set search_path = '' as $$
declare t app.team; s app.season; v_dates date[]; v_n int; v_issue text;
begin
  select * into t from app.team x where x.id = p_team and x.organization_id = p_org;
  if not found or not (authz.has_permission(p_org, 'schedules.manage')
                       or p_team in (select authz.my_team_ids_with('own_team_practices.manage'))) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into s from app.season x where x.id = t.season_id;
  v_dates := array(select app.practice_dates(p_first, least(p_until, p_first + 1500), p_weekdays));
  v_n := cardinality(v_dates);
  v_issue := case when p_first < s.start_date then 'before_season_start'
                  when p_until > s.end_date then 'after_season_end'
                  when p_until < p_first then 'before_first'
                  when v_n = 0 then 'no_dates'
                  when v_n > 120 then 'too_many'
                  when p_first < app.org_today(p_org) then 'past' end;
  return query select coalesce(v_n, 0), v_dates[1], v_dates[v_n], v_issue;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.4 reads (granted to authenticated). Columns E (an event row, every reader) hold no adult id and no audit
-- timestamp (FR-009, FR-010). The gate of each is SM001, so existence is not revealed.
------------------------------------------------------------------------------------------------------------
create function app.team_schedule(p_team uuid, p_past boolean default false, p_at timestamptz default now())
returns table (id uuid, version int, team_id uuid, kind app.team_event_kind, event_date date, start_time time, end_time time,
               arrive_time time, location text, opponent text, home_away app.home_away, notes text,
               cancel_reason app.event_cancel_reason, cancel_reason_text text, changed_was jsonb, ended boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_team is null or not authz.can_read_team_schedule(p_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select r.id, r.version, r.team_id, r.kind, r.event_date, r.start_time, r.end_time, r.arrive_time, r.location, r.opponent,
           r.home_away, r.notes, r.cancel_reason, r.cancel_reason_text, r.changed_was, r.ended
      from app.team_event_rows(array[p_team], p_at) r
     where coalesce(p_past, false) or not r.ended
     order by r.starts_at, r.id;
end $$;

create function app.team_schedule_counts(p_team uuid, p_at timestamptz default now())
returns table (to_come int, games_to_come int, cancelled_to_come int, past int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_team is null or not authz.can_read_team_schedule(p_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select (count(*) filter (where not r.ended and not r.cancelled))::int,
           (count(*) filter (where not r.ended and not r.cancelled and r.kind = 'game'))::int,
           (count(*) filter (where not r.ended and r.cancelled))::int,
           (count(*) filter (where r.ended))::int
      from app.team_event_rows(array[p_team], p_at) r;
end $$;

create function app.team_event_detail(p_event uuid, p_at timestamptz default now())
returns table (id uuid, version int, team_id uuid, kind app.team_event_kind, event_date date, start_time time, end_time time,
               arrive_time time, location text, opponent text, home_away app.home_away, notes text,
               cancel_reason app.event_cancel_reason, cancel_reason_text text, changed_was jsonb, ended boolean,
               within_day boolean, team_name text, team_archived boolean, division_id uuid, division_name text, season_id uuid,
               season_name text, season_start date, season_end date, season_archived boolean, org_id uuid, org_name text,
               my_name text, my_role_label text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_team uuid;
begin
  select x.team_id into v_team from app.team_event x where x.id = p_event;
  if not found or not authz.can_read_team_schedule(v_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select r.id, r.version, r.team_id, r.kind, r.event_date, r.start_time, r.end_time, r.arrive_time, r.location, r.opponent,
           r.home_away, r.notes, r.cancel_reason, r.cancel_reason_text, r.changed_was, r.ended, r.within_day,
           t.name, t.archived_at is not null, t.division_id, d.name, s.id, s.name, s.start_date, s.end_date, s.archived_at is not null,
           o.id, o.name,
           case when m.label is not null then app.display_name(authz.current_adult_id()) end, m.label
      from app.team_event_rows(array[v_team], p_at) r
      join app.team t on t.id = r.team_id
      join app.division d on d.id = t.division_id
      join app.season s on s.id = t.season_id
      join app.organization o on o.id = t.organization_id
      left join lateral (select ro.label from app.team_assignment a
                           join app.membership mm on mm.id = a.membership_id and mm.status = 'active'
                           join app.role ro on ro.key = a.role_key
                          where a.team_id = r.team_id and a.adult_id = authz.current_adult_id() and a.status = 'active'
                          order by a.created_at, a.id limit 1) m on true
     where r.id = p_event;
end $$;

create function app.team_schedule_header(p_team uuid)
returns table (team_name text, team_archived boolean, division_id uuid, division_name text, season_id uuid, season_name text,
               season_start date, season_end date, season_archived boolean, org_id uuid, org_name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_team is null or not authz.can_read_team_schedule(p_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select t.name, t.archived_at is not null, t.division_id, d.name, s.id, s.name, s.start_date, s.end_date, s.archived_at is not null,
           o.id, o.name
      from app.team t
      join app.division d on d.id = t.division_id
      join app.season s on s.id = t.season_id
      join app.organization o on o.id = t.organization_id
     where t.id = p_team;
end $$;

-- Behind a 409: who changed the event last, only for the caller who may know (the one who did, or schedules.read). Zero rows otherwise.
create function app.team_event_last_change(p_event uuid)
returns table (changed_at timestamptz, is_me boolean, changed_by_name text)
language sql stable security definer set search_path = '' as $$
  select e.updated_at, e.updated_by_adult_id = authz.current_adult_id(),
         case when e.updated_by_adult_id = authz.current_adult_id() or authz.has_permission(e.organization_id, 'schedules.read')
              then app.display_name(e.updated_by_adult_id) end
    from app.team_event e
   where e.id = p_event and authz.can_read_team_schedule(e.team_id)
$$;

-- The cancel sheet's "the families of 5 players and 2 coaches": active registrations on the team, and active assignments in a
-- role that holds own_team_schedules.read, without the caller.
create function app.team_event_audience(p_event uuid)
returns table (player_count int, coach_count int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare e app.team_event;
begin
  select * into e from app.team_event x where x.id = p_event;
  if not found or not (authz.has_permission(e.organization_id, 'schedules.manage')
                       or e.team_id in (select authz.my_team_ids_with('own_team_practices.manage'))) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select (select count(*) from app.season_registration r where r.team_id = e.team_id and r.status = 'active')::int,
           (select count(distinct a.adult_id)
              from app.team_assignment a
              join app.membership m on m.id = a.membership_id and m.status = 'active'
              join app.role_permission rp on rp.role_key = m.role and rp.permission_key = 'own_team_schedules.read'
             where a.team_id = e.team_id and a.status = 'active' and a.adult_id <> authz.current_adult_id())::int;
end $$;

-- An event's History, oldest first, from the audit entries that name it: one row per save, with the changed fields (from, to)
-- for a change and [] for an add or a cancel.
create function app.team_event_history(p_org uuid, p_event uuid)
returns table (at timestamptz, on_date date, actor_display_name text, action text, changes jsonb, reason text, reason_text text, is_me boolean)   -- 011 (is_me: the entry is the caller's own; the API need not read audit.entry)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or not authz.has_permission(p_org, 'schedules.read') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select en.occurred_at, (en.occurred_at at time zone app.org_time_zone(p_org))::date, en.actor_display_name, substr(en.action, length('team_event.') + 1),   -- added, changed, cancelled (HistoryEntry.action)
           case when en.action = 'team_event.changed'
                then coalesce((select jsonb_agg(jsonb_build_object('field', cf.f, 'from', en.before -> cf.f, 'to', en.after -> cf.f) order by cf.n)
                                 from jsonb_array_elements_text(en.after -> 'changedFields') with ordinality cf(f, n)), '[]'::jsonb)
                else '[]'::jsonb end,
           case when en.action = 'team_event.cancelled' then en.after ->> 'reason' end,
           case when en.action = 'team_event.cancelled' then en.after ->> 'reasonText' end,
           coalesce(en.actor_adult_id = authz.current_adult_id(), false)
      from audit.entry en
     where en.team_event_ids @> array[p_event] and en.organization_ids @> array[p_org]
       and en.action in ('team_event.added', 'team_event.changed', 'team_event.cancelled')   -- 011
     order by en.occurred_at, en.id;
end $$;

-- The org's season schedule: events of the season's teams (archived included), filtered by division or team. Not ended, or with
-- p_past ended and to come in one list; ordered by start, then lower(team name), then the raw name, then id; keyset after
-- (p_after_at, p_after_team, p_after_id). starts_at is an opaque cursor key only.
create function app.season_schedule(p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_past boolean,
  p_after_at timestamptz, p_after_team text, p_after_id uuid, p_limit int, p_at timestamptz default now())
returns table (id uuid, version int, team_id uuid, kind app.team_event_kind, event_date date, start_time time, end_time time,
               arrive_time time, location text, opponent text, home_away app.home_away, notes text,
               cancel_reason app.event_cancel_reason, cancel_reason_text text, changed_was jsonb, ended boolean,
               team_name text, division_id uuid, division_name text, starts_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or not authz.has_permission(p_org, 'schedules.read')
     or not exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select r.id, r.version, r.team_id, r.kind, r.event_date, r.start_time, r.end_time, r.arrive_time, r.location, r.opponent,
           r.home_away, r.notes, r.cancel_reason, r.cancel_reason_text, r.changed_was, r.ended,
           t.name, t.division_id, d.name, r.starts_at
      from app.team_event_rows(array(select x.id from app.team x
                                      where x.season_id = p_season and x.organization_id = p_org
                                        and (p_division is null or x.division_id = p_division)
                                        and (p_team is null or x.id = p_team)), p_at) r
      join app.team t on t.id = r.team_id
      join app.division d on d.id = t.division_id
     where (coalesce(p_past, false) or not r.ended)
       and (p_after_at is null
            or (r.starts_at, lower(t.name), t.name collate "C", r.id) > (p_after_at, lower(p_after_team), p_after_team collate "C", p_after_id))
     order by r.starts_at, lower(t.name), t.name collate "C", r.id
     limit greatest(least(coalesce(p_limit, 200), 200), 0);
end $$;

create function app.season_schedule_counts(p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_at timestamptz default now())
returns table (to_come int, cancelled_to_come int, past int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or not authz.has_permission(p_org, 'schedules.read')
     or not exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select (count(*) filter (where not r.ended and not r.cancelled))::int,
           (count(*) filter (where not r.ended and r.cancelled))::int,
           (count(*) filter (where r.ended))::int
      from app.team_event_rows(array(select x.id from app.team x
                                      where x.season_id = p_season and x.organization_id = p_org
                                        and (p_division is null or x.division_id = p_division)
                                        and (p_team is null or x.id = p_team)), p_at) r;
end $$;

-- A guardian's Next box: per active registration of the child that has a team, the first event not ended (next), the first one
-- after it that is not cancelled when next is (next_open), and whether any event of the team has ended. next and next_open are
-- the columns E as jsonb (snake_case keys). Zero rows when the child is not the caller's.
create function app.my_child_schedules(p_child uuid, p_at timestamptz default now())
returns table (registration_id uuid, team_id uuid, team_name text, next jsonb, next_open jsonb, has_past boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
    select r.id, r.team_id, t.name, n.j, o.j,
           exists (select 1 from app.team_event e where e.team_id = t.id and e.ends_at <= p_at)
      from app.season_registration r
      join app.team t on t.id = r.team_id
      left join lateral (select to_jsonb(x) - 'sort_at' - 'cancelled' as j, x.sort_at, x.id, x.cancelled
                           from (select e.id, e.version, e.team_id, e.kind, e.event_date, e.start_time, e.end_time, e.arrive_time,
                                        e.location, e.opponent, e.home_away, e.notes, e.cancel_reason, e.cancel_reason_text,
                                        e.changed_was, e.ended, e.starts_at as sort_at, e.cancelled
                                   from app.team_event_rows(array[t.id], p_at) e
                                  where not e.ended order by e.starts_at, e.id limit 1) x) n on true
      left join lateral (select to_jsonb(x) - 'sort_at' - 'cancelled' as j
                           from (select e.id, e.version, e.team_id, e.kind, e.event_date, e.start_time, e.end_time, e.arrive_time,
                                        e.location, e.opponent, e.home_away, e.notes, e.cancel_reason, e.cancel_reason_text,
                                        e.changed_was, e.ended, e.starts_at as sort_at, e.cancelled
                                   from app.team_event_rows(array[t.id], p_at) e
                                  where not e.ended and not e.cancelled and n.cancelled
                                    and (e.starts_at, e.id) > (n.sort_at, n.id)
                                  order by e.starts_at, e.id limit 1) x) o on true
     where r.child_id = p_child and r.status = 'active' and r.team_id is not null
       and p_child in (select authz.my_active_child_ids())
     order by t.name, r.id;
end $$;

-- Up to five places this org has used, most used first, the most recently used spelling (FR-004).
create function app.schedule_locations(p_org uuid, p_team uuid)
returns table (location text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or p_team is null or not exists (select 1 from app.team t where t.id = p_team and t.organization_id = p_org)
     or not (authz.has_permission(p_org, 'schedules.manage')
             or p_team in (select authz.my_team_ids_with('own_team_practices.manage'))) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select x.loc
      from (select (array_agg(e.location order by e.created_at desc, e.id))[1] as loc, count(*) as n, max(e.created_at) as latest
              from app.team_event e where e.organization_id = p_org group by lower(btrim(e.location))) x
     order by x.n desc, x.latest desc, x.loc
     limit 5;
end $$;

-- Where a notice opens (research R17): answers only for the caller. event_exists is true only when the caller coaches the team
-- or has an active child on it.
create function app.schedule_notice_target(p_team uuid, p_event uuid)
returns table (coach_team boolean, child_id uuid, event_exists boolean)
language sql stable security definer set search_path = '' as $$
  select c.coach, k.child_id,
         (c.coach or k.child_id is not null) and exists (select 1 from app.team_event e where e.id = p_event and e.team_id = p_team)
    from (select coalesce(p_team in (select authz.my_team_ids_with('own_team_schedules.read')), false) as coach) c
    left join lateral (select ch.id as child_id
                         from app.season_registration r
                         join app.child ch on ch.id = r.child_id
                        where r.team_id = p_team and r.status = 'active' and r.child_id in (select authz.my_active_child_ids())
                        order by ch.first_name, ch.id limit 1) k on true
$$;

------------------------------------------------------------------------------------------------------------
-- 3.5 re-created commands (live bodies of migration 66 / 44 / 52; only the marked lines change)
------------------------------------------------------------------------------------------------------------
-- A team with events to come can't move division or archive (SM047, after the players check); delete refuses any event.
-- A season's dates can't move past an event (SM048).
create or replace function app.update_team(p_org uuid, p_team uuid, p_expected_version integer, p_patch jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; t app.team; s app.season; d app.division; k text;
  v_name text; v_div uuid;
  v_before jsonb := '{}'::jsonb; v_after jsonb := '{}'::jsonb; v_fields text[] := '{}'::text[]; v_version int;
  v_players bigint; v_events bigint;   -- 011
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
    select count(*) into v_events from app.team_event e where e.team_id = t.id and e.cancelled_at is null and e.ends_at > now();   -- 011
    if v_events > 0 then   -- 011
      raise exception 'team_has_events' using errcode = 'SM047', detail = v_events::text;   -- 011
    end if;   -- 011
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
declare v_actor uuid; t app.team; s app.season; d app.division; v_version int; v_players bigint; v_events bigint;   -- 010, 011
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
  select count(*) into v_events from app.team_event e where e.team_id = t.id and e.cancelled_at is null and e.ends_at > now();   -- 011
  if v_events > 0 then   -- 011
    raise exception 'team_has_events' using errcode = 'SM047', detail = v_events::text;   -- 011
  end if;   -- 011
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
declare v_actor uuid; t app.team; s app.season; d app.division; v_open bigint; v_ended bigint; v_players bigint; v_events bigint;   -- 010, 011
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
  select count(*) into v_events from app.team_event e where e.team_id = t.id;   -- 011
  if v_events > 0 then   -- 011
    raise exception 'team_has_events' using errcode = 'SM047', detail = v_events::text;   -- 011
  end if;   -- 011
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

create or replace function app.update_season(p_org uuid, p_season uuid, p_expected_version integer, p_patch jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid; s app.season; k text; v_events bigint;   -- 011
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
  if v_start is distinct from s.start_date or v_end is distinct from s.end_date then   -- 011
    select count(*) into v_events from app.team_event e where e.season_id = s.id and (e.event_date < v_start or e.event_date > v_end);   -- 011
    if v_events > 0 then   -- 011
      raise exception 'season_events_outside' using errcode = 'SM048', detail = v_events::text;   -- 011
    end if;   -- 011
  end if;   -- 011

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

create or replace function app.record_consent_for(p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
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
  if p_purpose = 'staff_notices'
     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1', 'push.staff_notices.invite_org.v1',
                                        'push.staff_notices.v2', 'push.staff_notices.invite.v2']) then   -- 011
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $$;

-- app.dispatch_claim: the result gains urgent (the push gets interruptionLevel time-sensitive only when true), and a consent counts
-- only when the notice kind's wording list (app.notice_wordings) names the consent's wording version. Dropped and created; the
-- grant (api_service only, as migration 44) is in this migration.
drop function app.dispatch_claim(integer);
create function app.dispatch_claim(p_limit integer)
returns table (outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind, urgent boolean)   -- 011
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
    select d.id, d.notice_id, n.kind as kind, r.expo_push_token as token, n.urgent as urgent,   -- 011
           coalesce((select c.granted and (app.notice_wordings(n.kind) is null or c.wording_version = any (app.notice_wordings(n.kind)))   -- 011
                       from app.consent_event c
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
  select i.id, i.token, i.notice_id, i.granted, i.kind, i.urgent   -- 011
    from info i where i.id in (select l.id from leased l);
end $$;
revoke all on function app.dispatch_claim(integer) from public, anon, authenticated, service_role, sm_operator;
grant execute on function app.dispatch_claim(integer) to api_service;

------------------------------------------------------------------------------------------------------------
-- 3.6 grants
------------------------------------------------------------------------------------------------------------
revoke all on function app.write_schedule_audit(text, uuid, uuid, uuid, uuid, uuid, uuid[], jsonb, jsonb), app.event_fields_json(app.team_event),
  app.notify_schedule(uuid, app.schedule_actor, uuid, uuid, bigint, text, boolean, jsonb),
  app.team_event_rows(uuid[], timestamptz), app.notice_wordings(app.notice_kind),
  app.require_team_permission(uuid, app.permission_key),
  app.schedule_fields(jsonb, app.team_event, app.team_event_kind, uuid, date, date, boolean),
  app.schedule_event_open(uuid, uuid, app.schedule_actor, int, boolean)
  from public, anon, authenticated, service_role, api_service;
revoke all on function app.add_team_events(uuid, uuid, app.schedule_actor, uuid, jsonb, jsonb),
  app.change_team_event(uuid, uuid, app.schedule_actor, int, jsonb),
  app.cancel_team_event(uuid, uuid, app.schedule_actor, int, app.event_cancel_reason, text),
  app.delete_team_event(uuid, uuid, app.schedule_actor, int),
  app.practice_dates(date, date, int[]), app.preview_practices(uuid, uuid, date, date, int[]),
  app.team_schedule(uuid, boolean, timestamptz), app.team_schedule_counts(uuid, timestamptz),
  app.team_event_detail(uuid, timestamptz), app.team_event_audience(uuid), app.team_event_history(uuid, uuid),
  app.team_schedule_header(uuid), app.team_event_last_change(uuid),
  app.season_schedule(uuid, uuid, uuid, uuid, boolean, timestamptz, text, uuid, int, timestamptz),
  app.season_schedule_counts(uuid, uuid, uuid, uuid, timestamptz),
  app.my_child_schedules(uuid, timestamptz), app.schedule_locations(uuid, uuid), app.schedule_notice_target(uuid, uuid),
  authz.can_read_team_schedule(uuid), authz.my_child_team_ids()
  from public, anon, authenticated, service_role, api_service;
grant execute on function
  app.add_team_events(uuid, uuid, app.schedule_actor, uuid, jsonb, jsonb),
  app.change_team_event(uuid, uuid, app.schedule_actor, int, jsonb),
  app.cancel_team_event(uuid, uuid, app.schedule_actor, int, app.event_cancel_reason, text),
  app.delete_team_event(uuid, uuid, app.schedule_actor, int),
  app.practice_dates(date, date, int[]), app.preview_practices(uuid, uuid, date, date, int[]),
  app.team_schedule(uuid, boolean, timestamptz), app.team_schedule_counts(uuid, timestamptz),
  app.team_event_detail(uuid, timestamptz), app.team_event_audience(uuid), app.team_event_history(uuid, uuid),
  app.team_schedule_header(uuid), app.team_event_last_change(uuid),
  app.season_schedule(uuid, uuid, uuid, uuid, boolean, timestamptz, text, uuid, int, timestamptz),
  app.season_schedule_counts(uuid, uuid, uuid, uuid, timestamptz),
  app.my_child_schedules(uuid, timestamptz), app.schedule_locations(uuid, uuid), app.schedule_notice_target(uuid, uuid),
  authz.can_read_team_schedule(uuid)
  to authenticated;
-- the orchestrator's decision (2026-12-06): every authz function is executable by api_service too (010_catalog_guards P20), which
-- runs each request as authenticated, so this widens nothing
grant execute on function authz.can_read_team_schedule(uuid), authz.my_child_team_ids() to api_service;
grant execute on function authz.my_child_team_ids() to authenticated;
