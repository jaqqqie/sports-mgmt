-- 97 places and waitlist (050, ADR 0032): commands and reads. Re-created functions are copied from their live bodies; changed
-- lines are marked "-- 050". Refusals name a field, never a value.
--
-- Words. Live = waiting or offered. Running = offered, its last day not past, the season neither archived nor ended.
-- In line = live and not running. Held = active sign-ups of the division + running offers. Open to families = nobody in
-- line and held under the limit.
--
-- Lock order: season (share), window (share), child (update), sign-up or entry (update, by id), division (for no key
-- update), then count in a new statement. A command that sends a notice locks the child before the entry: the notice
-- refers to the child, and a sign-up holds the child while it waits for the entry.

------------------------------------------------------------------------------------------------------------
-- internal
------------------------------------------------------------------------------------------------------------
create function app.season_over(p_season uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.archived_at is not null or app.org_today(s.organization_id) > s.end_date
                     from app.season s where s.id = p_season), true)
$$;

create function app.offer_running(e app.waitlist_entry) returns boolean
language sql stable security definer set search_path = '' as $$
  select e.status = 'offered' and e.offer_last_day >= app.org_today(e.organization_id) and not app.season_over(e.season_id)
$$;

create function app.in_line(e app.waitlist_entry) returns boolean
language sql stable security definer set search_path = '' as $$
  select e.status in ('waiting', 'offered') and not app.offer_running(e)
$$;

create function app.places_offered(p_division uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.waitlist_entry e where e.division_id = p_division and app.offer_running(e)
$$;

create function app.places_held(p_division uuid) returns int
language sql stable security definer set search_path = '' as $$
  select (select count(*) from app.season_registration r where r.division_id = p_division and r.status = 'active')::int
         + app.places_offered(p_division)
$$;

create function app.line_length(p_division uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.waitlist_entry e where e.division_id = p_division and app.in_line(e)
$$;

create function app.open_to_families(p_division uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.line_length(p_division) = 0
         and coalesce((select d.place_limit is null or app.places_held(d.id) < d.place_limit
                         from app.division d where d.id = p_division), false)
$$;

-- 1 + those in line in the division before this entry.
create function app.line_position(p_entry uuid) returns int
language sql stable security definer set search_path = '' as $$
  select 1 + count(x.id)::int
    from app.waitlist_entry e
    join app.waitlist_entry x on x.division_id = e.division_id and (x.joined_at, x.id) < (e.joined_at, e.id) and app.in_line(x)
   where e.id = p_entry
$$;

-- The season's switches, with the defaults when nothing was set.
create function app.waitlist_setting_of(p_season uuid)
returns table (is_on boolean, after_close boolean, offer_days int, version int)
language sql stable security definer set search_path = '' as $$
  select coalesce(w.is_on, true), coalesce(w.after_close, false), coalesce(w.offer_days, 3)::int, coalesce(w.version, 0)
    from (select 1) one
    left join app.season_waitlist w on w.season_id = p_season
$$;

-- One of my children holds a running offer in the season.
create function app.has_running_offer(p_season uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.waitlist_entry e
                  where e.season_id = p_season and e.child_id in (select authz.my_active_child_ids()) and app.offer_running(e))
$$;

-- What a waitlist audit entry names, as registration.created does.
create function app.waitlist_audit_json(e app.waitlist_entry) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('entryId', e.id, 'seasonName', s.name, 'orgName', o.name,
                            'divisionName', (select d.name from app.division d where d.id = e.division_id),
                            'childFirstName', c.first_name, 'childLastName', c.last_name)
    from app.season s
    join app.organization o on o.id = s.organization_id
    join app.child c on c.id = e.child_id
   where s.id = e.season_id
$$;

-- What a waitlist notice carries: the audit names without the ids and the last name.
create function app.waitlist_notice_params(e app.waitlist_entry) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.waitlist_audit_json(e) - 'entryId' - 'childLastName'
$$;

-- registration.waitlist_left by a guardian. The club reads audit.entry, and only the joiner's name was agreed to be shown to it
-- (waitlist.sharing.v1): anyone else is "A guardian" there, with the name in entry_sensitive. actor_adult_id still says who.
create function app.write_waitlist_left(p_actor uuid, e app.waitlist_entry) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_id bigint;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           child_id, organization_ids, season_id, division_id, after)
  values (v_request, 'adult', p_actor,
          case when p_actor = e.joined_by_adult_id then app.display_name(p_actor) else 'A guardian' end,
          'registration.waitlist_left', e.child_id, array[e.organization_id], e.season_id, e.division_id,
          app.waitlist_audit_json(e))
  returning id into v_id;
  if p_actor <> e.joined_by_adult_id then
    insert into audit.entry_sensitive (entry_id, after) values (v_id, jsonb_build_object('actorName', app.display_name(p_actor)));
  end if;
  return v_id;
end $$;

-- Ends a live entry, or moves it between waiting and offered, under the club's locks.
create function app.waitlist_entry_for_org(p_org uuid, p_entry uuid, p_expected_version int) returns app.waitlist_entry
language plpgsql security definer set search_path = '' as $$
declare e app.waitlist_entry; s app.season;
begin
  select * into e from app.waitlist_entry x where x.id = p_entry and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  select * into s from app.season x where x.id = e.season_id for share;
  perform 1 from app.child c where c.id = e.child_id for no key update;
  select * into e from app.waitlist_entry x where x.id = p_entry for update;
  if e.status not in ('waiting', 'offered') then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_version is distinct from e.version then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  return e;
end $$;

------------------------------------------------------------------------------------------------------------
-- the family
------------------------------------------------------------------------------------------------------------
create function app.join_waitlist(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid,
  p_wording_version text) returns table (entry_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season; e app.waitlist_entry; v_state text; q record;
        v_entry bigint; v_constraint text;
begin
  perform app.require_actor();
  v_actor := authz.current_adult_id();
  if p_id is null or p_grade is null or p_wording_version is null or p_wording_version !~ '^waitlist\.sharing\.v[0-9]+$' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into e from app.waitlist_entry x where x.id = p_id;
  if found then
    if e.child_id = p_child and e.season_id = w.season_id and e.joined_by_adult_id = v_actor then
      if e.status not in ('waiting', 'offered') then
        raise exception 'gone' using errcode = 'SM023';
      end if;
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
  v_state := app.registration_state(s, w);
  select * into q from app.waitlist_setting_of(s.id);
  if not (v_state = 'open' or (v_state in ('closed', 'closed_date') and q.is_on and q.after_close)) then
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;

  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.child c where c.id = p_child for update;
  -- the guardian may have been removed while this one waited for the child lock
  if p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  -- a retry of the same request that finished while this one waited for the child lock is a replay
  select * into e from app.waitlist_entry x where x.id = p_id;
  if found then
    if e.child_id = p_child and e.season_id = s.id and e.joined_by_adult_id = v_actor then
      if e.status not in ('waiting', 'offered') then
        raise exception 'gone' using errcode = 'SM023';
      end if;
      return query select p_id, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from app.season_registration x where x.child_id = p_child and x.season_id = s.id and x.status = 'active') then
    raise exception 'already_registered' using errcode = 'SM041';
  end if;
  if exists (select 1 from app.waitlist_entry x
              where x.child_id = p_child and x.season_id = s.id and x.status in ('waiting', 'offered')) then
    raise exception 'already_waiting' using errcode = 'SM066';
  end if;
  perform 1 from app.division d where d.id = p_division and d.season_id = s.id for no key update;
  if not found then
    raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
  end if;
  if not q.is_on then
    raise exception 'waitlist_off' using errcode = 'SM065';
  end if;
  if v_state = 'open' and app.open_to_families(p_division) then
    raise exception 'division_open' using errcode = 'SM067';
  end if;

  -- the clock, not the transaction's start: the line's order is the order of the division lock
  begin
    insert into app.waitlist_entry (id, organization_id, season_id, division_id, child_id, grade, joined_by_adult_id, joined_at,
                                    sharing_wording_version)
    values (p_id, s.organization_id, s.id, p_division, p_child, p_grade, v_actor, clock_timestamp(), p_wording_version)
    returning * into e;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'waitlist_entry_one_live' then
      raise exception 'already_waiting' using errcode = 'SM066';
    end if;
    raise exception 'validation_failed' using errcode = 'SM009';
  end;
  v_entry := app.write_registration_audit('registration.waitlist_joined', v_actor, s.organization_id, s.id, p_division, p_child,
    null, app.waitlist_audit_json(e) || jsonb_build_object('sharingWordingVersion', p_wording_version));
  perform app.notify_guardians(p_child, 'waitlist_joined', 'guardian', array[v_actor], null, v_entry,
    app.waitlist_notice_params(e) || jsonb_build_object('actorName', app.display_name(v_actor)));
  return query select p_id, false;
end $$;

create function app.leave_waitlist(p_entry uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; e app.waitlist_entry; v_entry bigint;
begin
  v_actor := app.require_actor();
  select * into e from app.waitlist_entry x where x.id = p_entry;
  if not found or e.child_id not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.season x where x.id = e.season_id for share;
  perform 1 from app.child c where c.id = e.child_id for no key update;
  -- the guardian may have been removed while this one waited for the child lock
  if e.child_id not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into e from app.waitlist_entry x where x.id = p_entry for update;
  if e.status not in ('waiting', 'offered') then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  update app.waitlist_entry set status = 'left', ended_by_adult_id = v_actor, ended_at = now() where id = e.id;
  v_entry := app.write_waitlist_left(v_actor, e);
  perform app.notify_guardians(e.child_id, 'waitlist_left', 'guardian', array[v_actor], null, v_entry,
    app.waitlist_notice_params(e) || jsonb_build_object('actorName', app.display_name(v_actor)));
end $$;

create function app.my_waitlist(p_child uuid)
returns table (entry_id uuid, season_id uuid, season_name text, org_name text, division_id uuid, division_name text,
  joined_at timestamptz, joined_by_name text, joined_by_is_me boolean, "position" int, offer_last_day date, code text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid;
begin
  perform app.require_reader();
  v_me := authz.current_adult_id();
  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  return query
    select e.id, s.id, s.name, o.name, d.id, d.name, e.joined_at, app.display_name(e.joined_by_adult_id),
           e.joined_by_adult_id = v_me,
           case when app.offer_running(e) then null else app.line_position(e.id) end,
           case when app.offer_running(e) then e.offer_last_day end,
           w.code
      from app.waitlist_entry e
      join app.season s on s.id = e.season_id
      join app.organization o on o.id = e.organization_id
      join app.division d on d.id = e.division_id
      join app.registration_window w on w.season_id = s.id
     where e.child_id = p_child and e.status in ('waiting', 'offered') and not app.season_over(s.id)
     order by s.start_date desc, e.joined_at, e.id;
end $$;

create function app.my_place_offers()
returns table (entry_id uuid, child_id uuid, child_name text, season_id uuid, season_name text, org_name text,
  division_name text, offer_last_day date, code text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_reader();
  return query
    select e.id, c.id, coalesce(c.preferred_name, c.first_name), s.id, s.name, o.name, d.name, e.offer_last_day, w.code
      from app.waitlist_entry e
      join app.child c on c.id = e.child_id
      join app.season s on s.id = e.season_id
      join app.organization o on o.id = e.organization_id
      join app.division d on d.id = e.division_id
      join app.registration_window w on w.season_id = s.id
     where e.child_id in (select authz.my_active_child_ids()) and app.offer_running(e)
     order by e.offer_last_day, e.offered_at, e.id;
end $$;

------------------------------------------------------------------------------------------------------------
-- the club
------------------------------------------------------------------------------------------------------------
create function app.season_waitlist_setting(p_org uuid, p_season uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_reader();
  if p_org is null or not authz.has_permission(p_org, 'season_setup.read') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.season s where s.id = p_season and s.organization_id = p_org) then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  return (select jsonb_build_object('on', q.is_on, 'afterClose', q.after_close, 'offerDays', q.offer_days, 'version', q.version)
            from app.waitlist_setting_of(p_season) q);
end $$;

create function app.set_season_waitlist(p_org uuid, p_season uuid, p_expected_version int, p_on boolean, p_after_close boolean,
  p_offer_days int) returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; q record; v_version int;
begin
  perform app.require_permission(p_org, 'season_setup.manage');
  v_actor := authz.current_adult_id();
  s := app.season_in_org(p_org, p_season);
  select * into q from app.waitlist_setting_of(s.id);
  if p_expected_version is distinct from q.version then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waitlist';
  end if;
  if s.archived_at is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if p_on is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'on';
  end if;
  if p_after_close is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'afterClose';
  end if;
  if p_offer_days is null or p_offer_days not between 1 and 14 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'offerDays';
  end if;
  if (q.is_on, q.after_close, q.offer_days) = (p_on, p_after_close, p_offer_days) then
    return q.version;
  end if;
  insert into app.season_waitlist as t (season_id, organization_id, is_on, after_close, offer_days, updated_by_adult_id)
  values (s.id, p_org, p_on, p_after_close, p_offer_days, v_actor)
  on conflict (season_id) do update
    set is_on = excluded.is_on, after_close = excluded.after_close, offer_days = excluded.offer_days,
        version = t.version + 1, updated_by_adult_id = excluded.updated_by_adult_id, updated_at = now()
  returning t.version into v_version;
  perform app.write_season_audit('season.waitlist_changed', v_actor, p_org, s.id, null,
    jsonb_build_object('name', s.name, 'on', q.is_on, 'afterClose', q.after_close, 'offerDays', q.offer_days),
    jsonb_build_object('name', s.name, 'on', p_on, 'afterClose', p_after_close, 'offerDays', p_offer_days));
  return v_version;
end $$;

create function app.season_places(p_org uuid, p_season uuid)
returns table (division_id uuid, place_limit int, held int, offered int, waiting int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or p_season is null or not authz.has_permission(p_org, 'registrations.read') then
    return;
  end if;
  return query
    select d.id, d.place_limit::int, app.places_held(d.id), app.places_offered(d.id), app.line_length(d.id)
      from app.division d
     where d.season_id = p_season and d.organization_id = p_org;
end $$;

-- What a club sees of a waiting child (waitlist.sharing.v1): name, grade, age, the date and who joined. Nothing more.
create function app.season_waitlist_rows(p_org uuid, p_season uuid)
returns table (entry_id uuid, version int, division_id uuid, child_first_name text, child_last_name text, grade app.school_grade,
  age_on_as_of int, joined_at timestamptz, joined_by_name text, status text, offer_last_day date, offer_ran_out boolean,
  "position" int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_org is null or p_season is null or not authz.has_permission(p_org, 'registrations.read') then
    return;
  end if;
  return query
    select e.id, e.version, e.division_id, c.first_name, c.last_name, e.grade, app.age_on(cs.date_of_birth, s.age_as_of)::int,
           e.joined_at, app.display_name(e.joined_by_adult_id),
           case when app.offer_running(e) then 'offered' else 'waiting' end,
           e.offer_last_day,
           e.status = 'offered' and not app.offer_running(e),
           case when app.offer_running(e) then null else app.line_position(e.id) end
      from app.waitlist_entry e
      join app.season s on s.id = e.season_id
      join app.child c on c.id = e.child_id
      join app.child_sensitive cs on cs.child_id = c.id
     where e.season_id = p_season and e.organization_id = p_org and e.status in ('waiting', 'offered')
       and not app.season_over(s.id)
     order by e.division_id, e.joined_at, e.id;
end $$;

create function app.offer_places(p_org uuid, p_season uuid, p_entries jsonb, p_over_limit boolean) returns date
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; s app.season; e app.waitlist_entry; d app.division; v_ids uuid[]; v_item jsonb; v_version int;
        v_count int; v_held int; v_over boolean; v_last date; v_divisions uuid[] := array[]::uuid[]; v_entry bigint;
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
  if app.org_today(p_org) > s.end_date then
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;

  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) not between 1 and 50
     or exists (select 1 from jsonb_array_elements(p_entries) x
                 where jsonb_typeof(x) <> 'object'
                    or coalesce(x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    or coalesce(x ->> 'version', '') !~ '^[0-9]{1,9}$') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'entries';
  end if;
  select array_agg(distinct (x ->> 'id')::uuid) into v_ids from jsonb_array_elements(p_entries) x;
  v_count := jsonb_array_length(p_entries);
  if cardinality(v_ids) <> v_count then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'entries';
  end if;

  perform 1 from app.child c
   where c.id in (select x.child_id from app.waitlist_entry x
                   where x.id = any (v_ids) and x.season_id = s.id and x.organization_id = p_org)
   order by c.id for no key update;
  perform 1 from app.waitlist_entry x where x.id = any (v_ids) and x.season_id = s.id order by x.id for update;

  for v_item in select x from jsonb_array_elements(p_entries) x order by (x ->> 'id')::uuid loop
    select * into e from app.waitlist_entry x
     where x.id = (v_item ->> 'id')::uuid and x.season_id = s.id and x.organization_id = p_org;
    if not found or e.status not in ('waiting', 'offered') then
      raise exception 'gone' using errcode = 'SM023';
    end if;
    v_version := (v_item ->> 'version')::int;
    if v_version <> e.version then
      raise exception 'edit_conflict' using errcode = 'SM022';
    end if;
    if app.offer_running(e) then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'entries';
    end if;
    if e.division_id <> all (v_divisions) then
      v_divisions := v_divisions || e.division_id;
    end if;
  end loop;
  if cardinality(v_divisions) <> 1 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'entries';
  end if;

  select * into d from app.division x where x.id = v_divisions[1] for no key update;
  v_held := app.places_held(d.id);
  v_over := coalesce(v_held + v_count > d.place_limit, false);
  if v_over and not coalesce(p_over_limit, false) then
    raise exception 'division_full' using errcode = 'SM064';
  end if;
  v_last := least(app.org_today(p_org) + (select q.offer_days from app.waitlist_setting_of(s.id) q), s.end_date);

  for e in select * from app.waitlist_entry x where x.id = any (v_ids) order by x.joined_at, x.id loop
    update app.waitlist_entry set status = 'offered', offered_by_adult_id = v_actor, offered_at = now(), offer_last_day = v_last
     where id = e.id;
    v_entry := app.write_registration_audit('registration.waitlist_offered', v_actor, p_org, s.id, d.id, e.child_id, null,
      app.waitlist_audit_json(e) || jsonb_build_object('offerLastDay', v_last, 'overLimit', v_over));
    perform app.notify_guardians(e.child_id, 'place_offered', 'guardian', '{}', null, v_entry,
      app.waitlist_notice_params(e) || jsonb_build_object('offerUntil', v_last));
  end loop;
  return v_last;
end $$;

create function app.take_back_offer(p_org uuid, p_entry uuid, p_expected_version int) returns int
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; e app.waitlist_entry; v_running boolean; v_version int; v_entry bigint;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();
  e := app.waitlist_entry_for_org(p_org, p_entry, p_expected_version);
  if e.status <> 'offered' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'status';
  end if;
  v_running := app.offer_running(e);
  update app.waitlist_entry set status = 'waiting', offered_by_adult_id = null, offered_at = null, offer_last_day = null
   where id = e.id returning version into v_version;
  v_entry := app.write_registration_audit('registration.waitlist_offer_taken_back', v_actor, p_org, e.season_id, e.division_id,
    e.child_id, null, app.waitlist_audit_json(e));
  if v_running then
    perform app.notify_guardians(e.child_id, 'place_offer_taken_back', 'guardian', '{}', null, v_entry,
      app.waitlist_notice_params(e));
  end if;
  return v_version;
end $$;

create function app.remove_from_waitlist(p_org uuid, p_entry uuid, p_expected_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; e app.waitlist_entry; v_entry bigint;
begin
  perform app.require_permission(p_org, 'registrations.manage');
  v_actor := authz.current_adult_id();
  e := app.waitlist_entry_for_org(p_org, p_entry, p_expected_version);
  update app.waitlist_entry set status = 'removed', ended_by_adult_id = v_actor, ended_at = now() where id = e.id;
  v_entry := app.write_registration_audit('registration.waitlist_removed', v_actor, p_org, e.season_id, e.division_id,
    e.child_id, null, app.waitlist_audit_json(e));
  perform app.notify_guardians(e.child_id, 'waitlist_removed', 'guardian', '{}', null, v_entry, app.waitlist_notice_params(e));
end $$;

------------------------------------------------------------------------------------------------------------
-- re-created functions
------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.notify(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_child uuid, p_invite uuid, p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'childFirstName', 'subjectName', 'relationship', 'changedFields',
                              'orgName', 'seasonName', 'divisionName', 'teamName', 'fromTeamName', 'offerUntil'])) then   -- 050
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if exists (select 1 from jsonb_each(p_params) e
              where e.key in ('orgName', 'seasonName', 'divisionName', 'teamName', 'fromTeamName', 'offerUntil') and jsonb_typeof(e.value) <> 'string') then   -- 010, 050
    raise exception 'validation_failed' using errcode = 'SM009';   -- 009
  end if;   -- 009
  insert into app.notice (recipient_adult_id, kind, audience, child_id, invite_id, audit_entry_id, params)
  values (p_recipient, p_kind, p_audience, p_child, p_invite, p_audit_entry, p_params)
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $function$
;
drop function app.add_division(uuid, uuid, uuid, text, app.division_basis, integer, integer, integer);
CREATE FUNCTION app.add_division(p_org uuid, p_season uuid, p_id uuid, p_name text, p_basis app.division_basis, p_from integer, p_to integer, p_weight integer, p_place_limit integer DEFAULT NULL)   -- 050
 RETURNS TABLE(division_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  if p_place_limit not between 1 and 999 then   -- 050
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'placeLimit';   -- 050
  end if;   -- 050

  if (select count(*) from app.division x where x.season_id = s.id) >= 30 then
    raise exception 'division_limit' using errcode = 'SM025';
  end if;
  if exists (select 1 from app.division x where x.season_id = s.id and lower(x.name) = lower(v_name)) then
    raise exception 'name_taken' using errcode = 'SM024';
  end if;

  insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                            created_by_adult_id, updated_by_adult_id, place_limit)   -- 050
  values (p_id, s.id, p_org, v_name, p_basis, p_from, p_to, p_weight, v_actor, v_actor, p_place_limit)   -- 050
  returning * into d;

  perform app.write_season_audit('division.added', v_actor, p_org, s.id, p_id, null,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d));
  return query select p_id, false;
end $function$
;
CREATE OR REPLACE FUNCTION app.update_division(p_org uuid, p_division uuid, p_expected_version integer, p_patch jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid; d app.division; s app.season; k text;
  v_name text; v_basis app.division_basis; v_from int; v_to int; v_weight int; v_places int;   -- 050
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
    if k <> all (array['name', 'basis', 'rangeFrom', 'rangeTo', 'weightLimitLb', 'placeLimit'])   -- 050
       or (k in ('name', 'basis') and jsonb_typeof(p_patch -> k) <> 'string')
       or (k in ('rangeFrom', 'rangeTo') and jsonb_typeof(p_patch -> k) <> 'number')
       or (k in ('weightLimitLb', 'placeLimit') and jsonb_typeof(p_patch -> k) not in ('number', 'null')) then   -- 050
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
  end loop;
  begin
    v_name   := case when p_patch ? 'name' then app.valid_label(p_patch ->> 'name', 40) else d.name end;
    v_basis  := case when p_patch ? 'basis' then (p_patch ->> 'basis')::app.division_basis else d.basis end;
    v_from   := case when p_patch ? 'rangeFrom' then (p_patch ->> 'rangeFrom')::int else d.range_from end;
    v_to     := case when p_patch ? 'rangeTo' then (p_patch ->> 'rangeTo')::int else d.range_to end;
    v_weight := case when p_patch ? 'weightLimitLb' then (p_patch ->> 'weightLimitLb')::int else d.weight_limit_lb end;
    v_places := case when p_patch ? 'placeLimit' then (p_patch ->> 'placeLimit')::int else d.place_limit end;   -- 050
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'validation_failed' using errcode = 'SM009';
  end;
  perform app.assert_division_fields(v_basis, v_from, v_to, v_weight);
  if v_places not between 1 and 999 then   -- 050
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'placeLimit';   -- 050
  end if;   -- 050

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

  if v_places is distinct from d.place_limit::int then   -- 050
    v_fields := v_fields || 'placeLimit'::text;   -- 050
    v_before := v_before || jsonb_build_object('placeLimit', d.place_limit);   -- 050
    v_after := v_after || jsonb_build_object('placeLimit', v_places);   -- 050
  end if;   -- 050

  if cardinality(v_fields) = 0 then
    return d.version;
  end if;

  update app.division set name = v_name, basis = v_basis, range_from = v_from, range_to = v_to,
                          weight_limit_lb = v_weight, place_limit = v_places, updated_by_adult_id = v_actor   -- 050
   where id = d.id
  returning version into v_version;

  perform app.write_season_audit('division.updated', v_actor, p_org, d.season_id, d.id, v_before,
    v_after || jsonb_build_object('seasonName', s.name, 'divisionName', v_name, 'changedFields', to_jsonb(v_fields)));
  return v_version;
end $function$
;
CREATE OR REPLACE FUNCTION app.remove_division(p_org uuid, p_division uuid, p_expected_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid; d app.division; s app.season; v_count bigint; v_line app.waitlist_entry;   -- 050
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
  -- 050: after the season nobody can offer or join, so the line ends with the division (entries before the division lock)
  if app.season_over(s.id) then   -- 050
    perform 1 from app.child c   -- 050
     where c.id in (select x.child_id from app.waitlist_entry x where x.division_id = d.id and x.status in ('waiting', 'offered'))   -- 050
     order by c.id for no key update;   -- 050
    for v_line in select * from app.waitlist_entry x where x.division_id = d.id and x.status in ('waiting', 'offered')   -- 050
              order by x.id for update loop   -- 050
      update app.waitlist_entry set status = 'removed', ended_by_adult_id = v_actor, ended_at = now() where id = v_line.id;   -- 050
      perform app.write_registration_audit('registration.waitlist_removed', v_actor, p_org, v_line.season_id, v_line.division_id,   -- 050
        v_line.child_id, null, app.waitlist_audit_json(v_line));   -- 050
    end loop;   -- 050
  end if;   -- 050
  perform 1 from app.division x where x.id = d.id for update;   -- 009
  select count(*) into v_count from app.team t where t.division_id = d.id;
  if v_count > 0 then
    raise exception 'division_not_empty' using errcode = 'SM029', detail = v_count::text;
  end if;
  select count(*) into v_count from app.season_registration r where r.division_id = d.id and r.status = 'active';   -- 009
  if v_count > 0 then   -- 009
    raise exception 'division_has_registrations' using errcode = 'SM039', detail = v_count::text;   -- 009
  end if;   -- 009
  select count(*) into v_count from app.waitlist_entry e where e.division_id = d.id and e.status in ('waiting', 'offered');   -- 050
  if v_count > 0 then   -- 050
    raise exception 'division_has_waitlist' using errcode = 'SM068', detail = v_count::text;   -- 050
  end if;   -- 050

  delete from app.division where id = d.id;
  perform app.write_season_audit('division.removed', v_actor, p_org, d.season_id, d.id,
    jsonb_build_object('seasonName', s.name) || app.division_fields_json(d), null);
end $function$
;
CREATE OR REPLACE FUNCTION app.delete_season(p_org uuid, p_season uuid, p_expected_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if exists (select 1 from app.season_registration r where r.season_id = s.id)   -- 009
     or exists (select 1 from app.waitlist_entry e where e.season_id = s.id) then   -- 050
    raise exception 'season_has_registrations' using errcode = 'SM045';   -- 009
  end if;   -- 009

  delete from app.season where id = s.id;
  perform app.write_season_audit('season.deleted', v_actor, p_org, s.id, null, app.season_fields_json(s), null);
end $function$
;
CREATE OR REPLACE FUNCTION app.create_season(p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid, p_copy_teams boolean DEFAULT false)
 RETURNS TABLE(season_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
                              'rangeTo', d.range_to, 'weightLimitLb', d.weight_limit_lb,
                              'placeLimit', d.place_limit)   -- 050
                            order by d.basis, d.range_from, d.range_to, lower(d.name), d.id), '[]'::jsonb))
      into v_copied
      from app.division d where d.season_id = v_src.id;
  end if;

  insert into app.season (id, organization_id, name, sport, start_date, end_date, age_as_of, copied_from_season_id,
                          created_by_adult_id, updated_by_adult_id)
  values (p_id, p_org, v_name, p_sport, p_start, p_end, p_age_as_of, p_copy_from, v_actor, v_actor)
  returning * into v_season;

  if p_copy_from is not null then
    insert into app.season_questions (season_id, organization_id, items, updated_by_adult_id)   -- 047
    values (p_id, p_org, (app.season_items(p_copy_from))[4:], v_actor);   -- 047
    insert into app.season_waiver (season_id, kind, organization_id, file_id, child_signs, amount_cents, updated_by_adult_id)   -- 049
    select p_id, w.kind, p_org, w.file_id, w.child_signs, w.amount_cents, v_actor   -- 049
      from app.season_waiver w where w.season_id = p_copy_from order by w.kind;   -- 049
    insert into app.season_waitlist (season_id, organization_id, is_on, after_close, offer_days, updated_by_adult_id)   -- 050
    select p_id, p_org, w.is_on, w.after_close, w.offer_days, v_actor   -- 050
      from app.season_waitlist w where w.season_id = p_copy_from;   -- 050
    for sd in select * from app.division d where d.season_id = p_copy_from
               order by d.basis, d.range_from, d.range_to, lower(d.name), d.id loop
      v_new := gen_random_uuid();
      insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                                created_by_adult_id, updated_by_adult_id, place_limit)   -- 050
      values (v_new, p_id, p_org, sd.name, sd.basis, sd.range_from, sd.range_to, sd.weight_limit_lb, v_actor, v_actor, sd.place_limit);   -- 050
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
end $function$
;
drop function app.place_registration(uuid, uuid, integer, uuid);
CREATE FUNCTION app.place_registration(p_org uuid, p_registration uuid, p_expected_version integer, p_division uuid, p_over_limit boolean DEFAULT false)   -- 050
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform 1 from app.child c   -- 050
   where c.id = (select x.child_id from app.season_registration x where x.id = p_registration) for key share;   -- 050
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
  select * into d from app.division x where x.id = p_division and x.season_id = r.season_id for no key update;   -- 050
  if not found then
    raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
  end if;
  if r.division_id is not distinct from d.id then
    return r.version;
  end if;
  if not coalesce(p_over_limit, false) and app.places_held(d.id) >= d.place_limit then   -- 050
    raise exception 'division_full' using errcode = 'SM064';   -- 050
  end if;   -- 050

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
end $function$
;
CREATE OR REPLACE FUNCTION app.register_child(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid, p_wording_version text, p_details jsonb DEFAULT NULL::jsonb, p_signatures jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(registration_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season; r app.season_registration; v_div app.division;
        v_org app.organization; v_child app.child; v_entry bigint; v_constraint text; v_papers jsonb;   -- 049
        v_state text; v_line app.waitlist_entry; v_offer boolean;   -- 050
begin
  perform app.require_actor();
  v_actor := authz.current_adult_id();
  -- 047: versions 1 and 2 said nothing else is shared; from version 3 the answers come with the sign-up
  if (p_wording_version in ('registration.sharing.v1', 'registration.sharing.v2')) = (coalesce(jsonb_typeof(p_details), 'null') <> 'null') then   -- 047
    raise exception 'validation_failed' using errcode = 'SM009';   -- 047
  end if;   -- 047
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
  v_state := app.registration_state(s, w);   -- 050
  -- 050: after closing only a running offer for this child and division gets further
  if v_state <> 'open' and not (v_state in ('closed', 'closed_date') and exists (   -- 050
       select 1 from app.waitlist_entry e where e.child_id = p_child and e.season_id = s.id and e.division_id = p_division   -- 050
          and e.child_id in (select authz.my_active_child_ids()) and app.offer_running(e))) then   -- 050
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;

  if p_child is null or p_child not in (select authz.my_active_child_ids()) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into v_child from app.child c where c.id = p_child for update;
  -- 050: the guardian may have been removed while this one waited for the child lock
  if p_child not in (select authz.my_active_child_ids()) then   -- 050
    raise exception 'not_found' using errcode = 'SM001';   -- 050
  end if;   -- 050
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

  select * into v_line from app.waitlist_entry e   -- 050
   where e.child_id = p_child and e.season_id = s.id and e.status in ('waiting', 'offered') for update;   -- 050

  if p_division is not null then
    select * into v_div from app.division d where d.id = p_division and d.season_id = s.id for no key update;   -- 050
    if not found then
      raise exception 'gone' using errcode = 'SM023', detail = 'divisionId';
    end if;
  end if;

  -- 050: an offer is the pass; without one the sign-ups must be open and the division open to families
  v_offer := v_line.id is not null and v_line.division_id is not distinct from p_division and app.offer_running(v_line);   -- 050
  if not v_offer then   -- 050
    if v_state <> 'open' then   -- 050
      raise exception 'registration_closed' using errcode = 'SM040';   -- 050
    end if;   -- 050
    if (p_division is not null and not app.open_to_families(p_division))   -- 050
       or (p_division is null and exists (select 1 from app.division d where d.season_id = s.id)   -- 050
           and not exists (select 1 from app.division d where d.season_id = s.id and app.open_to_families(d.id))) then   -- 050
      raise exception 'division_full' using errcode = 'SM064';   -- 050
    end if;   -- 050
  end if;   -- 050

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

  if coalesce(jsonb_typeof(p_details), 'null') <> 'null' then   -- 047
    perform app.save_registration_answers(p_id, p_child, s.id, p_details);   -- 047
  end if;   -- 047
  v_papers := app.save_waiver_signatures(p_id, p_signatures);   -- 049

  select * into v_org from app.organization o where o.id = s.organization_id;
  v_entry := app.write_registration_audit('registration.created', v_actor, s.organization_id, s.id, p_division, p_child, null,
    jsonb_build_object('status', 'active', 'grade', p_grade, 'divisionId', p_division, 'divisionName', v_div.name,
                       'seasonName', s.name, 'orgName', v_org.name, 'childFirstName', v_child.first_name,
                       'childLastName', v_child.last_name, 'sharingWordingVersion', p_wording_version)
      || case when v_offer then jsonb_build_object('fromWaitlist', true) else '{}'::jsonb end);   -- 050
  if v_offer then   -- 050
    update app.waitlist_entry set status = 'signed_up', registration_id = p_id, ended_by_adult_id = v_actor, ended_at = now()   -- 050
     where id = v_line.id;   -- 050
  elsif v_line.id is not null then   -- 050: signing up elsewhere in the season takes the child off the line
    update app.waitlist_entry set status = 'left', ended_by_adult_id = v_actor, ended_at = now() where id = v_line.id;   -- 050
    perform app.write_registration_audit('registration.waitlist_left', v_actor, s.organization_id, s.id, v_line.division_id,   -- 050
      p_child, null, app.waitlist_audit_json(v_line));   -- 050
  end if;   -- 050
  if v_papers is not null then   -- 049
    insert into audit.entry_sensitive (entry_id, before, after)   -- 049
    values (app.write_registration_audit('registration.waivers_signed', v_actor, s.organization_id, s.id, p_division, p_child, null,   -- 049
              jsonb_build_object('seasonName', s.name, 'orgName', v_org.name, 'childFirstName', v_child.first_name,   -- 049
                                 'childLastName', v_child.last_name, 'count', jsonb_array_length(v_papers))),   -- 049
            null, jsonb_build_object('waivers', v_papers));   -- 049
  end if;   -- 049
  perform app.notify_guardians(p_child, 'registration_made', 'guardian', array[v_actor], null, v_entry,
    jsonb_build_object('actorName', app.display_name(v_actor), 'childFirstName', v_child.first_name,
                       'seasonName', s.name, 'orgName', v_org.name));
  return query select p_id, false;
end $function$
;
CREATE OR REPLACE FUNCTION app.open_waiver(p_code text, p_file uuid)
 RETURNS TABLE(name text, bytes bytea)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_actor uuid; w app.registration_window; s app.season;
begin
  perform app.require_reader();
  v_actor := authz.current_adult_id();
  select * into w from app.registration_window x where x.code = p_code;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into s from app.season x where x.id = w.season_id;
  if app.registration_state(s, w) <> 'open'
     and not (app.registration_state(s, w) in ('closed', 'closed_date') and app.has_running_offer(s.id)) then   -- 050
    raise exception 'registration_closed' using errcode = 'SM040';
  end if;
  if not exists (select 1 from app.season_waiver x where x.season_id = s.id and x.file_id = p_file) then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = 'waivers';
  end if;
  insert into app.waiver_opening (adult_id, season_id, file_id) values (v_actor, s.id, p_file);
  return query select f.name, f.bytes from app.waiver_file f where f.id = p_file;
end $function$
;
drop function app.registration_link(text);
CREATE FUNCTION app.registration_link(p_code text)
 RETURNS TABLE(state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date, age_as_of date, close_date date, divisions jsonb, fee_cents integer, card_payments boolean, questions_version integer, items app.signup_item[], waivers jsonb, sign_ups_closed boolean, waitlist_open boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare w app.registration_window; s app.season; v_state text; v_org text; q record; v_closed boolean;   -- 050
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
                        null::date, null::date, null::jsonb, null::integer, null::boolean,   -- 013
                        null::integer, null::app.signup_item[], null::jsonb,   -- 047, 049
                        null::boolean, null::boolean;   -- 050
    return;
  end if;
  select * into s from app.season x where x.id = w.season_id;
  select o.name into v_org from app.organization o where o.id = s.organization_id;
  v_state := app.registration_state(s, w);
  select * into q from app.waitlist_setting_of(s.id);   -- 050
  -- 050: still open after closing to someone who can join the line, or who holds an offer
  v_closed := v_state in ('closed', 'closed_date') and ((q.is_on and q.after_close) or app.has_running_offer(s.id));   -- 050
  if v_state = 'open' or v_closed then   -- 050
    return query
      select 'open'::text, s.id, v_org, s.name, s.sport, s.start_date, s.end_date, s.age_as_of, w.close_date,
             coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'basis', d.basis,
                                                           'rangeFrom', d.range_from, 'rangeTo', d.range_to,
                                                           'weightLimitLb', d.weight_limit_lb,
                                                           'places', jsonb_build_object(   -- 050
                                                             'left', case when not p.full_ and d.place_limit - p.held between 1 and 5   -- 050
                                                                          then d.place_limit - p.held end,   -- 050
                                                             'full', p.full_,   -- 050
                                                             'waiting', case when p.full_ then app.line_length(d.id) end))   -- 050
                                        order by d.basis, d.range_from, d.range_to, lower(d.name), d.id)
                         from app.division d
                         cross join lateral (select app.places_held(d.id) as held,   -- 050
                                                    v_closed or not app.open_to_families(d.id) as full_) p   -- 050
                        where d.season_id = s.id), '[]'::jsonb),
             (select f.amount_cents from app.season_fee f where f.season_id = s.id),   -- 013
             app.org_card_payments_ready(s.organization_id),   -- 013
             coalesce((select q.version from app.season_questions q where q.season_id = s.id), 0), app.season_items(s.id),   -- 047
             app.season_waivers_json(s.id, false),   -- 049
             v_closed, q.is_on and (v_state = 'open' or q.after_close);   -- 050
  else
    return query
      select case when v_state in ('closed', 'closed_date') then 'closed' else 'not_open' end,
             null::uuid, v_org, s.name, null::app.sport, null::date, null::date, null::date, null::date, null::jsonb,
             null::integer, null::boolean,   -- 013
             null::integer, null::app.signup_item[], null::jsonb,   -- 047, 049
             null::boolean, null::boolean;   -- 050
  end if;
end $function$
;
drop function app.registration_link_children(text);
CREATE FUNCTION app.registration_link_children(p_code text)
 RETURNS TABLE(child_id uuid, first_name text, last_name text, preferred_name text, date_of_birth date, registration_id uuid, division_name text, guardians jsonb, waitlist jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_me uuid; w app.registration_window; s app.season; v_state text; q record;   -- 050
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
  v_state := app.registration_state(s, w);   -- 050
  select * into q from app.waitlist_setting_of(s.id);   -- 050
  if v_state <> 'open' and not (v_state in ('closed', 'closed_date')   -- 050
                                and ((q.is_on and q.after_close) or app.has_running_offer(s.id))) then   -- 050
    return;
  end if;
  return query
    select c.id, c.first_name, c.last_name, c.preferred_name, cs.date_of_birth, r.id, d.name,
           coalesce((select jsonb_agg(jsonb_build_object('firstName', a.first_name, 'lastName', a.last_name, 'isMe', a.id = v_me)
                                      order by g.started_at, g.id)
                       from app.guardianship g join app.adult a on a.id = g.adult_id
                      where g.child_id = c.id and g.status = 'active'), '[]'::jsonb),
           case when e.id is null then null else jsonb_build_object(   -- 050
             'entryId', e.id, 'divisionId', ed.id, 'divisionName', ed.name,   -- 050
             'position', case when app.offer_running(e) then null else app.line_position(e.id) end,   -- 050
             'offerUntil', case when app.offer_running(e) then e.offer_last_day end) end   -- 050
      from app.child c
      join app.child_sensitive cs on cs.child_id = c.id
      left join app.season_registration r on r.child_id = c.id and r.season_id = s.id and r.status = 'active'
      left join app.division d on d.id = r.division_id
      left join app.waitlist_entry e on e.child_id = c.id and e.season_id = s.id and e.status in ('waiting', 'offered')   -- 050
      left join app.division ed on ed.id = e.division_id   -- 050
     where c.id in (select authz.my_active_child_ids())
     order by c.first_name, c.last_name, c.id;
end $function$
;
CREATE OR REPLACE FUNCTION app.my_open_sign_ups(p_at timestamp with time zone DEFAULT now())
 RETURNS TABLE(season_id uuid, season_name text, org_name text, close_date date, code text, children jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with mine as (
    select r.child_id, r.organization_id, r.season_id
      from app.season_registration r
     where r.child_id in (select authz.my_active_child_ids()) and r.status = 'active'
  ), cand as (
    select distinct s.id as season_id, m.child_id
      from mine m
      join app.registration_window w on w.organization_id = m.organization_id
      join app.season s on s.id = w.season_id
     where s.id <> m.season_id
       and app.registration_state(s, w, p_at) = 'open'
       and not exists (select 1 from app.season_registration x where x.child_id = m.child_id and x.season_id = s.id)
       and not exists (select 1 from app.waitlist_entry e   -- 050
                        where e.child_id = m.child_id and e.season_id = s.id and e.status in ('waiting', 'offered'))   -- 050
  )
  select s.id, s.name, o.name, w.close_date, w.code,
         jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(c.preferred_name, c.first_name))
                   order by coalesce(c.preferred_name, c.first_name), c.id)
    from cand k
    join app.season s on s.id = k.season_id
    join app.registration_window w on w.season_id = s.id
    join app.organization o on o.id = s.organization_id
    join app.child c on c.id = k.child_id
   group by s.id, s.name, o.name, w.close_date, w.code
   order by w.close_date nulls last, s.name, s.id
$function$
;
drop function app.my_child_registrations(uuid);
CREATE FUNCTION app.my_child_registrations(p_child uuid)
 RETURNS TABLE(registration_id uuid, season_name text, season_start_date date, org_name text, division_name text, registered_by_name text, registered_by_is_me boolean, registered_at timestamp with time zone, org_today date, team_name text, team_staff jsonb, fee_status text, fee_cents integer, paid_via text, card_paid_cents integer, paid_on date, refunded_cents integer, refunded_on date, can_pay boolean, first_card_paid_cents integer, pay_by date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
                 and app.role_holds_permission(a.role_key, 'own_teams.read')) end,   -- 010
           fs.status, fs.fee_cents,   -- 013
           case when fs.paid_via = 'card' then 'card' when fs.paid_via is not null then 'org' end,   -- 013
           case when fs.card_paid_cents = 0 then null else fs.card_paid_cents end,   -- 013
           case when fs.paid_at is null then null else app.org_today(s.organization_id, fs.paid_at) end,   -- 013
           case when fs.refunded_cents = 0 then null else fs.refunded_cents end,   -- 013
           case when fs.last_refund_at is null then null else app.org_today(s.organization_id, fs.last_refund_at) end,   -- 013
           fs.status = 'unpaid' and s.archived_at is null and app.org_card_payments_ready(s.organization_id),   -- 013
           fs.first_card_paid_cents,   -- 013
           case when fs.status = 'unpaid' then   -- 050
             (select e.offer_last_day from app.waitlist_entry e where e.registration_id = r.id) end   -- 050
      from app.season_registration r
      join app.season s on s.id = r.season_id
      join app.organization o on o.id = s.organization_id
      left join app.division d on d.id = r.division_id
      left join app.team t on t.id = r.team_id   -- 010
      cross join lateral app.fee_state_rows(r.season_id, r.id) fs   -- 013
     where r.child_id = p_child and r.status = 'active'
     order by s.start_date desc, r.registered_at desc, r.id;
end $function$
;
drop function app.season_payment_rows(uuid, uuid);
CREATE FUNCTION app.season_payment_rows(p_org uuid, p_season uuid)
 RETURNS TABLE(registration_id uuid, child_first_name text, child_last_name text, division_name text, registration_status app.registration_status, registered_on date, fee_status text, paid_via text, paid_on date, net_paid_cents integer, refunded_cents integer, refunded_on date, pay_by date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if p_org is null or p_season is null or not authz.has_permission(p_org, 'fees.read') then
    return;
  end if;
  if not exists (select 1 from app.season x where x.id = p_season and x.organization_id = p_org) then
    return;
  end if;
  return query
    select st.registration_id, c.first_name, c.last_name, d.name, r.status, app.org_today(p_org, r.registered_at), st.status,
           st.paid_via, case when st.paid_at is null then null else app.org_today(p_org, st.paid_at) end,
           st.net_paid_cents, st.refunded_cents,
           case when st.last_refund_at is null then null else app.org_today(p_org, st.last_refund_at) end,
           case when st.status = 'unpaid' and r.status = 'active' then   -- 050
             (select e.offer_last_day from app.waitlist_entry e where e.registration_id = r.id) end   -- 050
      from app.fee_state_rows(p_season, null) st
      join app.season_registration r on r.id = st.registration_id
      join app.child c on c.id = r.child_id
      left join app.division d on d.id = r.division_id
     where st.status <> 'none'
     order by lower(c.last_name), lower(c.first_name), st.registration_id;
end $function$
;

------------------------------------------------------------------------------------------------------------
-- grants (functions replaced in place keep theirs)
------------------------------------------------------------------------------------------------------------
revoke all on function
  app.season_over(uuid),
  app.offer_running(app.waitlist_entry),
  app.in_line(app.waitlist_entry),
  app.places_offered(uuid),
  app.places_held(uuid),
  app.line_length(uuid),
  app.open_to_families(uuid),
  app.line_position(uuid),
  app.waitlist_setting_of(uuid),
  app.has_running_offer(uuid),
  app.waitlist_audit_json(app.waitlist_entry),
  app.waitlist_notice_params(app.waitlist_entry),
  app.waitlist_entry_for_org(uuid, uuid, int),
  app.write_waitlist_left(uuid, app.waitlist_entry),
  app.join_waitlist(uuid, text, uuid, app.school_grade, uuid, text),
  app.leave_waitlist(uuid),
  app.my_waitlist(uuid),
  app.my_place_offers(),
  app.season_waitlist_setting(uuid, uuid),
  app.set_season_waitlist(uuid, uuid, int, boolean, boolean, int),
  app.season_places(uuid, uuid),
  app.season_waitlist_rows(uuid, uuid),
  app.offer_places(uuid, uuid, jsonb, boolean),
  app.take_back_offer(uuid, uuid, int),
  app.remove_from_waitlist(uuid, uuid, int),
  app.add_division(uuid, uuid, uuid, text, app.division_basis, int, int, int, int),
  app.place_registration(uuid, uuid, int, uuid, boolean),
  app.registration_link(text),
  app.registration_link_children(text),
  app.my_child_registrations(uuid),
  app.season_payment_rows(uuid, uuid)
  from public, anon, authenticated, service_role, api_service;
grant execute on function
  app.join_waitlist(uuid, text, uuid, app.school_grade, uuid, text),
  app.leave_waitlist(uuid),
  app.my_waitlist(uuid),
  app.my_place_offers(),
  app.season_waitlist_setting(uuid, uuid),
  app.set_season_waitlist(uuid, uuid, int, boolean, boolean, int),
  app.season_places(uuid, uuid),
  app.season_waitlist_rows(uuid, uuid),
  app.offer_places(uuid, uuid, jsonb, boolean),
  app.take_back_offer(uuid, uuid, int),
  app.remove_from_waitlist(uuid, uuid, int),
  app.add_division(uuid, uuid, uuid, text, app.division_basis, int, int, int, int),
  app.place_registration(uuid, uuid, int, uuid, boolean),
  app.registration_link(text),
  app.registration_link_children(text),
  app.my_child_registrations(uuid),
  app.season_payment_rows(uuid, uuid)
  to authenticated;
