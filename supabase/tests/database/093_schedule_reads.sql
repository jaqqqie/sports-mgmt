-- 093_schedule_reads.sql  (011 T008, tests-first; FR-004, FR-009, FR-010, FR-017, SC-004, US2-AS2, US2-AS3, US5-AS1, US5-AS2, Principle II; data-model §3.4, §3.6, research R5, R8, R9, R23)
-- The reads: the column sets of every read (columns E hold no adult id and no audit timestamp), the attributes and grants, the counts (to_come, games_to_come, cancelled_to_come, past) incl. an
-- in-progress event counted as to come (R5) and SC-004's 28 / 9, the Next box with a cancelled first event (next_open), changed_was hidden once the event has ended, the location suggestions
-- (top 5 by count, org-scoped), the History (oldest first, only this event's changes, [] for added and cancelled, on_date org-local), the season schedule's order
-- (starts_at, lower(team name), raw team name, id), keyset paging, p_past (ended and to come in one list, oldest first), the detail's my_name / my_role_label, and the last-change read that hides the
-- name from a coach unless it was them. The clock is fixed through p_at (a read's last argument), never by waiting.
-- World: seed_all_011 (helpers-011.sql header). Navy = P1 (M+1), P2 (M+3, cancelled), game (M+5, 09:00), P3 (M+8), P4 (M+10); Gold = its game (M+5, 11:00, was 10:00).
begin;
select plan(92);

select tests.seed_all_011();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
create function tests.cols093(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select string_agg(n, ',' order by n) from (select unnest(p.proargnames) n, unnest(p.proargmodes) m from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L) x where m in ('t', 'o')$q$, p_fn)) $f$;
create function tests.res093(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.attr093(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select p.prosecdef::text || '/' || p.provolatile::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.as093(p_who text, p_sql text) returns text language sql as $f$ select format('select tests.authenticate_as_adult(%L); %s; select tests.become_owner()', p_who, p_sql) $f$;
-- the event columns E (data-model §3.4), sorted
create function tests.e093() returns text[] language sql as $f$
  select array['id', 'version', 'team_id', 'kind', 'event_date', 'start_time', 'end_time', 'arrive_time', 'location', 'opponent', 'home_away', 'notes', 'cancel_reason', 'cancel_reason_text', 'changed_was', 'ended'] $f$;
-- 'id1,id2,...' (as the first letters of the event, in the read's own order) of team_schedule as p_who. Labels: tests.event_id / game_id; compare through tests.lab093.
create function tests.order093(p_who text, p_team text, p_past boolean default false, p_at text default 'now()') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce(string_agg(s.id::text, ',' order by s.ordinality), '-') from app.team_schedule(tests.tm(%L), %L::boolean, %s) with ordinality s$q$, p_team, p_past, p_at)) $f$;
-- navy's five events in date order, as ids
create function tests.navy093() returns text language sql as $f$
  select concat_ws(',', tests.event_id('Navy', 1), tests.event_id('Navy', 2), tests.event_id('Navy', 3), tests.event_id('Navy', 4), tests.event_id('Navy', 5)) $f$;
-- an instant relative to an event: its start or end plus an interval, as a timestamptz literal for p_at. Evaluated here, as the owner: a guardian's own
-- query could not read the event (RLS) and would get a null clock.
create function tests.at093(p_event uuid, p_col text, p_delta text) returns text language plpgsql security definer set search_path = '' as $f$
declare v timestamptz;
begin
  execute format('select e.%I + interval %L from app.team_event e where e.id = %L', p_col, p_delta, p_event) into v;
  return quote_literal(v::text) || '::timestamptz';
end $f$;
-- 'to_come/games_to_come/cancelled_to_come/past' of a team's counts
create function tests.cnt093(p_who text, p_team text, p_at text default 'now()') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select to_come::text || '/' || games_to_come::text || '/' || cancelled_to_come::text || '/' || past::text from app.team_schedule_counts(tests.tm(%L), %s)$q$, p_team, p_at)) $f$;
-- the same event as a one-line summary of the columns a card shows
create function tests.line093(p_who text, p_event uuid) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select e.kind::text || '/' || e.event_date::text || '/' || e.start_time::text || '/' || e.end_time::text || '/' || coalesce(e.arrive_time::text, '-') || '/' || e.location || '/' || coalesce(e.opponent, '-')
                                          || '/' || coalesce(e.home_away::text, '-') || '/' || coalesce(e.notes, '-') || '/' || coalesce(e.cancel_reason::text, '-') || '/' || coalesce(e.cancel_reason_text, '-') || '/' || e.ended::text || '/' || e.version::text
                                     from app.team_schedule(tests.tm('Navy'), true) e where e.id = %L$q$, p_event)) $f$;
-- the owner makes the SC-004 world on White: 20 practices (Tue/Thu from M+1 to M+66), 9 Saturday games from M+5, then the first Thursday practice cancelled for lightning
create function tests.sc004093() returns void language plpgsql as $f$
declare v_m date := tests.sch_monday(); i int; v_first uuid;
begin
  perform tests.authenticate_as_adult('hal');
  perform app.add_team_events(tests.org_id('Chargers'), tests.tm('White'), 'org', tests.uid('t093:p20'),
    tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 4'), tests.rep(v_m + 1, v_m + 66, array[2, 4]));
  for i in 0..8 loop
    perform app.add_team_events(tests.org_id('Chargers'), tests.tm('White'), 'org', tests.uid('t093:g' || i),
      tests.ev('game', v_m + 5 + 7 * i, '09:00', '10:30', null, 'Champion HS Stadium', 'Opp ' || i, case when i % 2 = 0 then 'home' else 'away' end), null);
  end loop;
  v_first := tests.practice_id('White', 2);
  perform app.cancel_team_event(tests.org_id('Chargers'), v_first, 'org', tests.event_version(v_first), 'lightning', null);
  perform tests.become_owner();
end $f$;
-- four events at the same date and time on four teams, two of them with names whose case matters ('apple', 'Zebra'): the spec's order vs the obvious one
create function tests.same093() returns void language plpgsql as $f$
declare v_org uuid := tests.org_id('Chargers'); v_div uuid := tests.division_id('Chargers', 'Reg Fall', '3rd–4th'); v_d date := tests.sch_monday() + 30; t text;
begin
  perform tests.authenticate_as_adult('hal');
  perform app.add_team(v_org, v_div, tests.uid('t093:apple'), 'apple');
  perform app.add_team(v_org, v_div, tests.uid('t093:zebra'), 'Zebra');
  foreach t in array array['apple', 'Zebra'] loop
    perform app.add_team_events(v_org, tests.team_id('Chargers', 'Reg Fall', t), 'org', tests.uid('t093:s:' || t), tests.ev('practice', v_d, '18:00', '19:00', null, 'Same Field'), null);
  end loop;
  perform app.add_team_events(v_org, tests.tm('Navy'), 'org', tests.uid('t093:s:Navy'), tests.ev('practice', v_d, '18:00', '19:00', null, 'Same Field'), null);
  perform app.add_team_events(v_org, tests.tm('Gold'), 'org', tests.uid('t093:s:Gold'), tests.ev('practice', v_d, '18:00', '19:00', null, 'Same Field'), null);
  perform tests.become_owner();
end $f$;
-- the season schedule of Chargers 'Reg Fall' as hal: team names on one date, in the read's order
create function tests.names093(p_date date) returns text language sql as $f$
  select tests.q_as('hal', format($q$select string_agg(s.team_name, '|' order by s.ordinality) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null, false, null, null, null, 200) with ordinality s where s.event_date = %L::date$q$, p_date)) $f$;
-- keyset paging: 'true/<pages>' when the pages of 3, chained by the last row's key until one is empty, give exactly the one list of 200
create function tests.paging093() returns text language plpgsql as $f$
declare v_org uuid := tests.org_id('Chargers'); v_s uuid := tests.season_id('Chargers', 'Reg Fall'); v_all text; ids text; acc text := ''; n int; pages int := 0;
        a timestamptz; t text; i uuid;
begin
  perform tests.authenticate_as_adult('hal');
  select string_agg(x.id::text, ',' order by x.ordinality) into v_all from app.season_schedule(v_org, v_s, null, null, false, null, null, null, 200) with ordinality x;
  loop
    select string_agg(x.id::text, ',' order by x.ordinality), count(*) into ids, n from app.season_schedule(v_org, v_s, null, null, false, a, t, i, 3) with ordinality x;
    exit when n = 0 or pages > 10;
    acc := acc || case when acc = '' then '' else ',' end || ids;
    pages := pages + 1;
    select x.starts_at, x.team_name, x.id into a, t, i from app.season_schedule(v_org, v_s, null, null, false, a, t, i, 3) x
     order by x.starts_at desc, lower(x.team_name) desc, x.team_name desc, x.id desc limit 1;
  end loop;
  perform tests.become_owner();
  return (acc = v_all)::text || '/' || pages::text;
end $f$;

-- the columns, across every read a coach or guardian can reach, that would be an adult id, an audit timestamp or an instant
create function tests.forbid093() returns text language sql as $f$
  select tests.q($q$select coalesce(string_agg(p.proname || '.' || x.n, ',' order by p.proname, x.n), 'none') from pg_proc p,
                      lateral (select unnest(p.proargnames) n, unnest(p.proargmodes) m) x
                     where p.pronamespace = 'app'::regnamespace
                       and p.proname in ('team_schedule', 'team_schedule_counts', 'team_event_detail', 'team_schedule_header', 'season_schedule', 'season_schedule_counts', 'my_child_schedules', 'team_event_audience', 'schedule_notice_target')
                       and x.m in ('t', 'o') and x.n in ('created_by_adult_id', 'updated_by_adult_id', 'cancelled_by_adult_id', 'add_id', 'created_at', 'updated_at', 'cancelled_at', 'last_change_at', 'starts_at', 'ends_at')$q$) $f$;

select is(tests.q($$select count(*) from app.team_event$$) || '/' || tests.q($$select count(*) from app.team_event where cancelled_at is not null$$), '8/1',
  'premise: the 011 world exists (8 events, one cancelled), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Result types, attributes, grants (data-model §3.4, §3.6; Principle II)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.cols093('team_schedule'), tests.srt(variadic tests.e093()),
  '[FR-009, FR-010, §3.4] team_schedule returns exactly the 16 columns E: no adult id, no audit or instant timestamp, no add_id');
select is(tests.cols093('team_event_detail'), tests.srt(variadic tests.e093() || array['within_day', 'team_name', 'team_archived', 'division_id', 'division_name', 'season_id', 'season_name', 'season_start', 'season_end',
                                                                                     'season_archived', 'org_id', 'org_name', 'my_name', 'my_role_label']),
  '[§3.4] team_event_detail returns E plus within_day, the names and archived flags, the season''s dates, and my_name / my_role_label');
select is(tests.cols093('season_schedule'), tests.srt(variadic tests.e093() || array['team_name', 'division_id', 'division_name', 'starts_at']),
  '[§3.4, R23] season_schedule returns E plus the team, the division and starts_at (an opaque cursor key only)');
select is(tests.cols093('team_schedule_header'), tests.srt('team_name', 'team_archived', 'division_id', 'division_name', 'season_id', 'season_name', 'season_start', 'season_end', 'season_archived', 'org_id', 'org_name'),
  '[§3.4] team_schedule_header: names and flags only (guardians read no team rows under RLS)');
select is(tests.cols093('team_schedule_counts') || '|' || tests.cols093('season_schedule_counts'),
  tests.srt('to_come', 'games_to_come', 'cancelled_to_come', 'past') || '|' || tests.srt('to_come', 'cancelled_to_come', 'past'), '[FR-017, §3.4] the counts');
select is(tests.cols093('team_event_last_change') || '|' || tests.cols093('team_event_audience') || '|' || tests.cols093('schedule_notice_target'),
  tests.srt('changed_at', 'is_me', 'changed_by_name') || '|' || tests.srt('player_count', 'coach_count') || '|' || tests.srt('coach_team', 'child_id', 'event_exists'), '[§3.4] the three small reads');
select is(tests.cols093('team_event_history'), tests.srt('at', 'on_date', 'actor_display_name', 'action', 'changes', 'reason', 'reason_text', 'is_me'), '[§3.4, R10] the History read');
select is(tests.cols093('my_child_schedules'), tests.srt('registration_id', 'team_id', 'team_name', 'next', 'next_open', 'has_past'), '[§3.4, US5-AS1] the Next box read: the registration, the team, next, next_open, has_past');
select is(tests.forbid093(), 'season_schedule.starts_at',
  '[FR-009, FR-010, Principle II] across every read a guardian or coach can reach, no column is an adult id (created_by, updated_by, cancelled_by), add_id, created_at, updated_at, cancelled_at, last_change_at or ends_at; starts_at only on season_schedule, as the cursor key');
select is(tests.res093('team_schedule') ~ 'event_date date' and tests.res093('team_schedule') ~ 'start_time time without time zone' and tests.res093('team_schedule') ~ 'ended boolean'
          and tests.res093('team_schedule') ~ 'changed_was jsonb' and tests.res093('team_schedule') ~ 'version integer' and tests.res093('team_schedule') ~ 'kind app.team_event_kind', true,
  '[§3.4] the types of the columns the cards read: a date, local times, a boolean, jsonb, an integer, the kind enum');
select is(tests.attr093('team_schedule') || '|' || tests.attr093('team_schedule_counts') || '|' || tests.attr093('team_event_detail') || '|' || tests.attr093('season_schedule') || '|' || tests.attr093('my_child_schedules')
          || '|' || tests.attr093('team_event_history') || '|' || tests.attr093('schedule_locations') || '|' || tests.attr093('schedule_notice_target'),
  'true/s/true|true/s/true|true/s/true|true/s/true|true/s/true|true/s/true|true/s/true|true/s/true', '[§3.4] the reads are security definer, stable, with an empty search_path');
select is(tests.attr093('add_team_events') || '|' || tests.attr093('change_team_event') || '|' || tests.attr093('cancel_team_event') || '|' || tests.attr093('delete_team_event'),
  'true/v/true|true/v/true|true/v/true|true/v/true', '[§3.2] the four commands are security definer, volatile, with an empty search_path');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('team_schedule', 'team_schedule_counts', 'team_event_detail', 'team_event_audience', 'team_event_history',
                          'team_schedule_header', 'team_event_last_change', 'season_schedule', 'season_schedule_counts', 'my_child_schedules', 'schedule_locations', 'schedule_notice_target', 'practice_dates', 'preview_practices',
                          'add_team_events', 'change_team_event', 'cancel_team_event', 'delete_team_event') and has_function_privilege('authenticated', p.oid, 'EXECUTE')$$),
  tests.srt('team_schedule', 'team_schedule_counts', 'team_event_detail', 'team_event_audience', 'team_event_history', 'team_schedule_header', 'team_event_last_change', 'season_schedule', 'season_schedule_counts',
            'my_child_schedules', 'schedule_locations', 'schedule_notice_target', 'practice_dates', 'preview_practices', 'add_team_events', 'change_team_event', 'cancel_team_event', 'delete_team_event'),
  '[§3.6, CLAUDE.md] authenticated can execute all 18 (api_service is NOINHERIT: it runs each request as authenticated)');
select is(tests.q($$select count(*) filter (where has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                                               or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('sm_operator', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('team_schedule', 'team_schedule_counts', 'team_event_detail', 'team_event_audience', 'team_event_history',
                          'team_schedule_header', 'team_event_last_change', 'season_schedule', 'season_schedule_counts', 'my_child_schedules', 'schedule_locations', 'schedule_notice_target', 'practice_dates', 'preview_practices',
                          'add_team_events', 'change_team_event', 'cancel_team_event', 'delete_team_event')$$), '0/18',
  '[Principle I, §3.6] anon, public, service_role, api_service and sm_operator can not execute any of the 18, which exist');
select is(tests.q($$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
                                               or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE')) || '/' || count(*)
                      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('org_local_instant', 'team_event_derive', 'bump_team_event_version', 'write_schedule_audit', 'event_fields_json', 'notify_schedule',
                          'team_event_rows', 'notice_wordings', 'require_team_permission')$$), '0/9', '[§3.3, §3.6] the nine internal helpers exist and are granted to no app role');

-- ---------------------------------------------------------------------------------------------------------
-- 2. team_schedule: rows, order, in-progress events (R5), the clock through p_at
-- ---------------------------------------------------------------------------------------------------------
select is(tests.order093('hal', 'Navy'), tests.navy093(), '[US1-AS1, §3.4] Navy''s schedule: all five events (the cancelled one stays), oldest first by start');
select is(tests.order093('luis', 'Navy') || '|' || tests.order093('kendra', 'Navy') || '|' || tests.order093('alice', 'Navy') || '|' || tests.order093('bob', 'Navy'), tests.navy093() || '|' || tests.navy093() || '|' || tests.navy093() || '|' || tests.navy093(),
  '[FR-009, FR-010] the same list for the head coach, the assistant and both guardians of a player on the team');
select is(tests.line093('hal', tests.event_id('Navy', 1)), 'practice/' || (tests.sch_monday() + 1)::text || '/18:00:00/19:30:00/-/Boerne City Park, Field 3/-/-/-/-/-/false/1',
  '[FR-001, FR-009] a practice as the card reads it: the local date and times, location, no opponent, Home or Away, notes, cancellation; not ended; version 1');
select is(tests.line093('hal', tests.game_id('Navy')), 'game/' || (tests.sch_monday() + 5)::text || '/09:00:00/10:30:00/08:15:00/Champion HS Stadium/Helotes Hawks/home/-/-/-/false/1',
  '[FR-001, FR-009] a game: Arrive by, opponent, Home');
select is(tests.line093('luis', tests.event_id('Navy', 2)), 'practice/' || (tests.sch_monday() + 3)::text || '/18:00:00/19:30:00/-/Boerne City Park, Field 3/-/-/-/lightning/-/false/2',
  '[FR-007, US3-AS4] the cancelled practice stays with its reason (lightning, no typed text) and its version after the cancel (2)');
select is(tests.q_as('luis', $$select coalesce(string_agg(distinct k, ',' order by k), 'none') from app.team_schedule(tests.tm('Navy')) t, jsonb_object_keys(to_jsonb(t)) k$$), tests.srt(variadic tests.e093()),
  '[FR-010, Principle II] a coach''s rows hold exactly the 16 columns E (checked on the row itself, not only on the declared type)');
select is(tests.q_as('alice', $$select coalesce(string_agg(distinct k, ',' order by k), 'none') from app.team_schedule(tests.tm('Navy')) t, jsonb_object_keys(to_jsonb(t)) k$$), tests.srt(variadic tests.e093()),
  '[FR-009, Principle II] ... and a guardian''s');
select is(tests.order093('hal', 'Navy', false, tests.at093(tests.event_id('Navy', 1), 'starts_at', '10 minutes')), tests.navy093(),
  '[R5, US3-AS1] an event IN PROGRESS (ten minutes after its start) is still to come: Navy''s five events are all listed');
select is(tests.order093('hal', 'Navy', false, tests.at093(tests.event_id('Navy', 1), 'ends_at', '0 minutes')),
  concat_ws(',', tests.event_id('Navy', 2), tests.event_id('Navy', 3), tests.event_id('Navy', 4), tests.event_id('Navy', 5)),
  '[R5] at the very instant an event ends it has ended (ends_at <= p_at): it leaves the to-come list');
select is(tests.order093('hal', 'Navy', true, tests.at093(tests.event_id('Navy', 1), 'ends_at', '1 minute')), tests.navy093(),
  '[US2-AS3, US5-AS2] with p_past the ended event and the to-come ones are ONE list, oldest first');
select is(tests.q_as('hal', format($q$select e.ended::text from app.team_schedule(tests.tm('Navy'), true, %s) e where e.id = %L$q$, tests.at093(tests.event_id('Navy', 1), 'ends_at', '1 minute'), tests.event_id('Navy', 1)))
          || '/' || tests.q_as('hal', format($q$select e.ended::text from app.team_schedule(tests.tm('Navy'), true, %s) e where e.id = %L$q$, tests.at093(tests.event_id('Navy', 1), 'ends_at', '1 minute'), tests.event_id('Navy', 3))),
  'true/false', '[R5, R8] the ended flag is the server''s clock: the first practice ended, the game did not');
select is(tests.order093('hal', 'White') || '|' || tests.order093('hal', 'Gold'), '-|' || tests.game_id('Gold')::text, 'an empty team lists nothing; Gold lists its one game');
select is(tests.q_as('hal', format($q$select e.changed_was::text from app.team_schedule(tests.tm('Gold')) e where e.id = %L$q$, tests.game_id('Gold'))), '{"startTime": "10:00"}',
  '[R9, US5-AS2, SC-004] Gold''s game reads "Changed: was 10:00": the Changed mark is the old start');
select is(tests.q_as('hal', format($q$select coalesce(e.changed_was::text, '-') from app.team_schedule(tests.tm('Gold'), true, %s) e where e.id = %L$q$, tests.at093(tests.game_id('Gold'), 'ends_at', '1 minute'), tests.game_id('Gold'))), '-',
  '[R9, US5-AS2] "until it ends": once the game has ended the Changed mark is hidden');
select is(tests.q_as('hal', format($q$select coalesce(e.changed_was::text, '-') from app.team_schedule(tests.tm('Gold'), true, %s) e where e.id = %L$q$, tests.at093(tests.game_id('Gold'), 'ends_at', '-1 minute'), tests.game_id('Gold'))), '{"startTime": "10:00"}',
  'control: one minute before it ends the mark is still shown');
select is(tests.q_as('hal', format($q$select coalesce(e.changed_was::text, '-') from app.team_schedule(tests.tm('Navy')) e where e.id = %L$q$, tests.event_id('Navy', 1))), '-', '[R9] an event that was never changed has no Changed mark');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The counts (FR-017, SC-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.cnt093('hal', 'Navy'), '4/1/1/0', '[FR-017, US1-AS1] Navy: 4 to come (not cancelled), 1 of them a game, 1 cancelled to come, 0 past');
select is(tests.cnt093('hal', 'Gold') || '|' || tests.cnt093('hal', 'White') || '|' || tests.cnt093('pia', 'Wim'), '1/1/0/0|0/0/0/0|1/0/0/0', 'Gold 1 game, White nothing (zeros, not an error), Wimberley''s practice');
select is(tests.cnt093('luis', 'Navy') || '|' || tests.cnt093('alice', 'Navy') || '|' || tests.cnt093('kendra', 'Navy'), '4/1/1/0|4/1/1/0|4/1/1/0',
  '[FR-017] the same numbers for a head coach, a guardian and an assistant: one source (the phone never recounts)');
select is(tests.cnt093('hal', 'Navy', tests.at093(tests.event_id('Navy', 1), 'starts_at', '10 minutes')), '4/1/1/0', '[R5] with the first practice in progress it is still counted as to come');
select is(tests.cnt093('hal', 'Navy', tests.at093(tests.event_id('Navy', 1), 'ends_at', '0 minutes')), '3/1/1/1', '[R5] the instant it ends it counts as past: 3 to come, 1 past');
select is(tests.cnt093('hal', 'Navy', tests.at093(tests.event_id('Navy', 2), 'ends_at', '1 minute')), '3/1/0/2',
  '[R8, §3.4] past counts every ended event, cancelled included (P1 and the cancelled P2: 2), and the cancelled one is no longer "cancelled to come"');
select is(tests.rb('select tests.sc004093()', $$tests.cnt093('hal', 'White')$$), '28/9/1/0',
  '[SC-004, FR-017] the spec''s example: 20 practices and 9 games, one practice cancelled: "28 to come · 9 games", 1 cancelled to come');
select is(tests.rb('select tests.sc004093()', $$tests.cnt093('luis', 'Navy')$$), '4/1/1/0', 'control: the same save left Navy''s card alone');
select is(tests.rb('select tests.past_event(''Navy''); select tests.past_event(''Navy'', true)', $$tests.cnt093('hal', 'Navy')$$), '4/1/1/2',
  '[§3.4] two ended events (one cancelled) are 2 past; the to-come numbers do not move');
select is(tests.cnt093('dana', 'Navy') || '|' || tests.cnt093('priya', 'Navy') || '|' || tests.cnt093('olga', 'Navy'), 'ERROR:SM001|ERROR:SM001|ERROR:SM001',
  '[FR-011] another org''s admin (a guardian of C3 only), a registrar and an outsider are refused the counts');
select is(tests.q_as('hal', $$select to_come::text || '/' || cancelled_to_come::text || '/' || past::text from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null)$$), '5/1/0',
  '[US2-AS1, FR-017] the season card: 5 events to come (Navy 4 + Gold 1), 1 cancelled, 0 past');
select is(tests.q_as('hal', $$select to_come::text || '/' || cancelled_to_come::text from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), null)$$)
          || '|' || tests.q_as('hal', $$select to_come::text || '/' || cancelled_to_come::text from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, tests.tm('Gold'))$$)
          || '|' || tests.q_as('hal', $$select to_come::text || '/' || cancelled_to_come::text from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.division_id('Chargers', 'Reg Fall', '5th'), null)$$),
  '5/1|1/0|0/0', '[US2-AS3] the counts follow the filters: the whole division, one team, a division with no events');
select is(tests.rb('select tests.past_event(''Navy'')', $$tests.q_as('hal', 'select to_come::text || ''/'' || cancelled_to_come::text || ''/'' || past::text from app.season_schedule_counts(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), null, null)')$$), '5/1/1',
  '[US2-AS3, §3.4] an ended event adds to past; to_come stays a to-come count (the page''s Show past does not change the heading)');
select is(tests.q_as('priya', $$select count(*) from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null)$$) || '/'
          || tests.q_as('luis', $$select count(*) from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null)$$), 'ERROR:SM001/ERROR:SM001',
  '[Edge Cases, US2] a registrar and a coach are refused the season''s numbers (the card is hidden)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. The Next box (US5-AS1): next, next_open, has_past, per active registration with a team
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('alice', $$select count(*) from app.my_child_schedules(tests.child_id('C1'))$$), '2',
  '[US5-AS1, Edge Cases] a child in two orgs'' seasons (C1: Chargers Navy and Wimberley Wim) has two items');
select is(tests.qrows_as('alice', $$select team_name from app.my_child_schedules(tests.child_id('C1'))$$), tests.srt('3rd–4th Navy', '3rd–4th Wim'), '[US5-AS1] one per team, by the live team name');
select is(tests.q_as('alice', $$select (next ->> 'id') || '/' || coalesce(next_open::text, 'null') || '/' || has_past::text from app.my_child_schedules(tests.child_id('C1')) where team_id = tests.tm('Navy')$$),
  tests.event_id('Navy', 1)::text || '/null/false', '[US5-AS1, SC-004] Navy''s Next box: the first practice; it is not cancelled, so next_open is empty; nothing has ended');
select is(tests.rb(tests.as093('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'heat')),
                   $$tests.q_as('alice', 'select (next ->> ''id'') || ''/'' || (next -> ''cancel_reason'' #>> ''{}'') || ''/'' || (next_open ->> ''id'') from app.my_child_schedules(tests.child_id(''C1'')) where team_id = tests.tm(''Navy'')')$$),
  tests.event_id('Navy', 1)::text || '/heat/' || tests.game_id('Navy')::text,
  '[US5-AS1] a cancelled first event: next is it (struck through, with its reason) and next_open is the first one after it that is NOT cancelled: P2 is also cancelled, so it is the game, not P2');
select is(tests.q_as('alice', format($q$select (next ->> 'id') || '/' || (next_open ->> 'id') from app.my_child_schedules(tests.child_id('C1'), %s) where team_id = tests.tm('Navy')$q$, tests.at093(tests.event_id('Navy', 1), 'ends_at', '1 minute'))),
  tests.event_id('Navy', 2)::text || '/' || tests.game_id('Navy')::text, '[US5-AS1, R5] after the first practice ended: next is the cancelled second one and next_open the game');
select is(tests.rb('select tests.past_event(''Navy'')', $$tests.q_as('alice', 'select has_past::text from app.my_child_schedules(tests.child_id(''C1'')) where team_id = tests.tm(''Navy'')')$$), 'true',
  '[US5-AS1] with an ended event on the team, has_past is true (See schedule stays offered with nothing to come)');
select is(tests.q_as('alice', $$select (next ->> 'id') || '/' || (next -> 'changed_was')::text from app.my_child_schedules(tests.child_id('C4')) where team_id = tests.tm('Gold')$$),
  tests.game_id('Gold')::text || '/{"startTime": "10:00"}', '[US5-AS1, US5-AS2] alice''s other child (C4, on Gold) has Gold''s game as next, with its Changed mark');
select is(tests.q_as('alice', $$select count(*) from app.my_child_schedules(tests.child_id('C2'))$$) || '/' || tests.q_as('dana', $$select count(*) from app.my_child_schedules(tests.child_id('C3'))$$)
          || '/' || tests.q_as('dana', $$select team_name from app.my_child_schedules(tests.child_id('C3'))$$), '0/1/8U Reg',
  '[US5-AS1] a row whose child has no team gives nothing (C2 has no division, so no team); dana''s C3 has one item, the 8U Reg team (C3''s other Chargers registration has no team)');
select is(tests.q_as('bob', $$select count(*) from app.my_child_schedules(tests.child_id('C2'))$$) || '/' || tests.q_as('gus', $$select count(*) from app.my_child_schedules(tests.child_id('C1'))$$)
          || '/' || tests.q_as('olga', $$select count(*) from app.my_child_schedules(tests.child_id('C1'))$$) || '/' || tests.q_as('hal', $$select count(*) from app.my_child_schedules(tests.child_id('C1'))$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.my_child_schedules(tests.child_id('C1'))$$), '0/0/0/0/0',
  '[US5-AS5, FR-011] not my child (bob and C2), a removed guardian (gus), an outsider, an admin and a coach: zero rows, not an error (only the guardian of an active child sees any)');
select is(tests.rb(tests.as093('hal', 'select app.set_registration_team(tests.org_id(''Chargers''), tests.rid(''C1''), tests.reg_version(tests.rid(''C1'')), null)'),
                   $$tests.q_as('alice', 'select count(*) from app.my_child_schedules(tests.child_id(''C1''))') || '/' || tests.q_as('alice', 'select count(*) from app.team_schedule(tests.tm(''Navy''))')$$), '1/ERROR:SM001',
  '[US5-AS5] when hal takes C1 off Navy the Navy item is gone from the Next box and the team''s schedule is closed to alice on the next read (she keeps the Wimberley item)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Location suggestions (FR-004)
-- ---------------------------------------------------------------------------------------------------------
create function tests.locs093(p_who text, p_org text, p_team text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce(string_agg(v, '|' order by n), '-') from app.schedule_locations(tests.org_id(%L), tests.tm(%L)) with ordinality as l(v, n)$q$, p_org, p_team)) $f$;
select is(tests.locs093('hal', 'Chargers', 'Navy'), 'Boerne City Park, Field 3|Champion HS Stadium|Tivy HS, Field 2',
  '[FR-004, FR-017] this org''s places, most used first (the practice field four times, then the two game venues once each, by name)');
select is(tests.locs093('pia', 'Wimberley', 'Wim'), 'Wimberley Park', '[FR-004, Principle I] Wimberley''s admin gets Wimberley''s place only: the Chargers'' places never leak across orgs');
select is(tests.locs093('luis', 'Chargers', 'Navy'), 'Boerne City Park, Field 3|Champion HS Stadium|Tivy HS, Field 2', '[FR-004, US4-AS3] the head coach of a team in the org gets the same list');
select is(tests.rb(tests.as093('hal', tests.sql_add('Chargers', 'White', 'org', tests.uid('t093:l1'), tests.ev('practice', tests.sch_monday() + 40, '18:00', '19:00', null, 'L1'))
                                  || '; ' || tests.sql_add('Chargers', 'White', 'org', tests.uid('t093:l2'), tests.ev('practice', tests.sch_monday() + 41, '18:00', '19:00', null, 'L2'))
                                  || '; ' || tests.sql_add('Chargers', 'White', 'org', tests.uid('t093:l3'), tests.ev('practice', tests.sch_monday() + 42, '18:00', '19:00', null, 'L3'))),
                   $$tests.locs093('hal', 'Chargers', 'Navy')$$), 'Boerne City Park, Field 3|Champion HS Stadium|L1|L2|L3',
  '[FR-004] at most five: with six places in use the sixth (the last by name among the ties at one use each) is left out');
select is(tests.locs093('kendra', 'Chargers', 'Navy') || '|' || tests.locs093('alice', 'Chargers', 'Navy') || '|' || tests.locs093('ray', 'Chargers', 'Navy') || '|' || tests.locs093('hal', 'Chargers', 'Wim'),
  'ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001', '[FR-011] the assistant, a guardian, another team''s head coach, and an admin naming a team of another org: refused');

-- ---------------------------------------------------------------------------------------------------------
-- 6. The History: oldest first, this event's changes only (R10)
-- ---------------------------------------------------------------------------------------------------------
create function tests.hist093(p_who text, p_event uuid, p_cols text default 'action') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce(string_agg(%s, '|' order by h.ordinality), '-') from app.team_event_history(tests.org_id('Chargers'), %L) with ordinality h$q$, p_cols, p_event)) $f$;
select is(tests.hist093('hal', tests.game_id('Gold'), 'h.action || '':'' || h.actor_display_name'), 'added:Hal Hill|changed:Hal Hill',
  '[US3-AS1, R10] Gold''s game: added by hal, then changed by hal, oldest first, with the actor''s display name');
select is(tests.hist093('hal', tests.game_id('Gold'), '(h.changes = ''[{"field":"startTime","from":"10:00","to":"11:00"}]''::jsonb)::text || '':'' || (h.changes = ''[]''::jsonb)::text'), 'false:true|true:false',
  '[R10, §3.4] the added row has changes [] and the changed row names its field with from and to (the stored strings 10:00 and 11:00)');
select is(tests.hist093('hal', tests.event_id('Navy', 2), 'h.action || '':'' || h.actor_display_name || '':'' || coalesce(h.reason::text, ''-'') || '':'' || (h.changes = ''[]''::jsonb)::text'),
  'added:Hal Hill:-:true|cancelled:Luis Ortega:lightning:true', '[US3-AS1, US4-AS3] the cancelled practice: added (with the whole repeat), then cancelled by luis with the reason, changes [] for both');
select is(tests.hist093('hal', tests.event_id('Navy', 1)), 'added', '[R10] the first practice has only its add: the other practices'' cancellation (the same repeat''s entry holds all four ids) is not its History');
select is(tests.hist093('hal', tests.event_id('Navy', 4)) || '/' || tests.hist093('hal', tests.event_id('Navy', 5)), 'added/added', '[R10] the later practices likewise');
select is(tests.hist093('hal', tests.event_id('Navy', 1), 'h.on_date::text || '':'' || (h.on_date = (h.at at time zone ''America/Chicago'')::date)::text'), tests.q($$select (now() at time zone 'America/Chicago')::date::text || ':true'$$),
  '[ADR 0013, §3.4] on_date is the org-local date of the entry''s time (today, where the entry was made), computed in SQL');
select is(tests.rb(tests.as093('hal', 'select app.add_team_events(tests.org_id(''Chargers''), tests.tm(''White''), ''org'', tests.uid(''t093:w''), tests.ev(''practice'', tests.sch_monday() + 20, ''18:00'', ''19:00'', null, ''Same Field''), null)')
                   || '; ' || tests.as093('hal', 'select app.change_team_event(tests.org_id(''Chargers''), tests.uid(''t093:w''), ''org'', 1, ''{"location":"Else","notes":"Bring water"}''::jsonb)'),
                   $$tests.hist093('hal', tests.uid('t093:w'), 'h.action || '':'' || jsonb_array_length(h.changes)::text || '':'' || coalesce((select string_agg(c ->> ''field'', '','' order by c ->> ''field'') from jsonb_array_elements(h.changes) c), ''-'')')$$),
  'added:0:-|changed:2:location,notes', '[R10, FR-013] a change of two fields is ONE row naming both (the notes included in the History though it tells no one)');
select is(tests.rb(tests.as093('hal', 'select app.add_team_events(tests.org_id(''Chargers''), tests.tm(''White''), ''org'', tests.uid(''t093:d''), tests.ev(''practice'', tests.sch_monday() + 20, ''18:00'', ''19:00'', null, ''Same Field''), null)')
                   || '; ' || tests.as093('hal', tests.sql_delete('Chargers', tests.uid('t093:d'), 'org')),
                   $$tests.hist093('hal', tests.uid('t093:d'))$$),
  'added', '[T094, R10] a deleted event''s History still reads only added, changed and cancelled rows: the delete entry is not one');
select is(tests.hist093('luis', tests.event_id('Navy', 1)) || '/' || tests.hist093('kendra', tests.event_id('Navy', 1)) || '/' || tests.hist093('alice', tests.event_id('Navy', 1)) || '/' || tests.hist093('ray', tests.event_id('Navy', 1))
          || '/' || tests.hist093('priya', tests.event_id('Navy', 1)), 'ERROR:SM001/ERROR:SM001/ERROR:SM001/ERROR:SM001/ERROR:SM001',
  '[FR-009, FR-010, SC-005] no coach, no guardian and no registrar reads the History: SM001 (the app gets null)');
select is(tests.q_as('hal', format($q$select count(*) from app.team_event_history(tests.org_id('Mustangs'), %L)$q$, tests.event_id('Navy', 1))), 'ERROR:SM001', '[FR-011] an admin naming another org: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 7. The season schedule (US2): order, filters, paging, p_past (R23)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select coalesce(string_agg(s.id::text, ',' order by s.ordinality), '-') from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null, false, null, null, null, 200) with ordinality s$$),
  concat_ws(',', tests.event_id('Navy', 1), tests.event_id('Navy', 2), tests.game_id('Navy'), tests.game_id('Gold'), tests.event_id('Navy', 4), tests.event_id('Navy', 5)),
  '[US2-AS2] the season by start time: Navy''s practices and games, Gold''s game at 11:00 after Navy''s at 09:00 on the same Saturday; the cancelled practice stays');
select is(tests.q_as('hal', $$select count(*) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), null, false, null, null, null, 200)$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.division_id('Chargers', 'Reg Fall', '5th'), null, false, null, null, null, 200)$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, tests.tm('Gold'), false, null, null, null, 200)$$), '6/0/1',
  '[US2-AS3] the division filter (all six, none in 5th) and the team filter (Gold: one)');
select is(tests.q_as('hal', $$select s.team_name || '/' || s.division_name || '/' || (s.division_id = tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))::text from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, tests.tm('Gold'), false, null, null, null, 200) s$$),
  '3rd–4th Gold/3rd–4th/true', '[US2-AS2] each row names its team and division (the live names)');
select is(tests.rb('select tests.same093()', 'tests.names093(tests.sch_monday() + 30)'), '3rd–4th Gold|3rd–4th Navy|apple|Zebra',
  '[US2-AS2, R23] at the same start, by lower(team name): "3rd–4th Gold", "3rd–4th Navy", "apple", "Zebra" (the obvious raw-name order would put "Zebra" before "apple")');
select is(tests.paging093(), 'true/2', '[R23] keyset paging by (starts_at, team name, id) in pages of three on the seed: the pages chained by the last row''s key are exactly the one list of six (two pages, then an empty one), no gap, no duplicate');
select is(tests.rb('select tests.same093()', $$tests.paging093()$$), 'true/4',
  '[R23] ... and with four events at the SAME start time added (ten rows: pages of 3, 3, 3, 1): the tie-break by team name and id keeps the pages exact');
select is(tests.rb('select tests.past_event(''Navy''); select tests.past_event(''Gold'')',
                   $$tests.q_as('hal', 'select count(*)::text || ''/'' || min(s.event_date)::text || ''/'' || (array_agg(s.ended order by s.ordinality))[1]::text || (array_agg(s.ended order by s.ordinality))[3]::text from app.season_schedule(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), null, null, true, null, null, null, 200) with ordinality s')$$),
  '8/' || ((now() at time zone 'America/Chicago')::date - 2)::text || '/truefalse',
  '[US2-AS3] with p_past the ended events and the to-come ones are ONE list, oldest first: 6 + 2 = 8 rows, the earliest two days ago; the first rows are the ended ones, the third (a to-come one) is not');
select is(tests.q_as('priya', $$select count(*) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null, false, null, null, null, 10)$$) || '/'
          || tests.q_as('luis', $$select count(*) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null, false, null, null, null, 10)$$) || '/'
          || tests.q_as('dana', $$select count(*) from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null, false, null, null, null, 10)$$),
  'ERROR:SM001/ERROR:SM001/ERROR:SM001', '[FR-011, Edge Cases] a registrar, a coach and another org''s admin are refused the season schedule');

-- ---------------------------------------------------------------------------------------------------------
-- 8. The detail, the header, the audience, the last change, the notice target
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', format($q$select d.team_name || '/' || d.team_archived::text || '/' || d.division_name || '/' || d.season_name || '/' || (d.season_start = (select start_date from app.season where id = d.season_id))::text || '/' || (d.season_end = (select end_date from app.season where id = d.season_id))::text
                                       || '/' || d.season_archived::text || '/' || d.org_name || '/' || d.within_day::text || '/' || coalesce(d.my_name, '-') || '/' || coalesce(d.my_role_label, '-') from app.team_event_detail(%L) d$q$, tests.game_id('Gold'))),
  '3rd–4th Gold/false/3rd–4th/Reg Fall/true/true/false/Chargers/false/-/-', '[US3-AS1, §3.4] the detail: the live names, the season''s dates, not within a day, and for hal (assigned to nothing on Gold) no my_name and no my_role_label');
select is(tests.q_as('ray', format($q$select coalesce(d.my_name, '-') || '/' || coalesce(d.my_role_label, '-') from app.team_event_detail(%L) d$q$, tests.game_id('Gold'))) || '|'
          || tests.q_as('ida', format($q$select coalesce(d.my_name, '-') || '/' || coalesce(d.my_role_label, '-') from app.team_event_detail(%L) d$q$, tests.game_id('Gold'))) || '|'
          || tests.q_as('alice', format($q$select coalesce(d.my_name, '-') || '/' || coalesce(d.my_role_label, '-') from app.team_event_detail(%L) d$q$, tests.game_id('Gold'))),
  'Ray Dawson/Coach|Ida Ito/Coach|-/-', '[US4-AS3, §3.4] my_name and my_role_label: the caller''s display name and the label of the role through which they hold an assignment on THIS team (ray, head; ida, an admin who coaches Gold); a guardian holds none');
select is(tests.q_as('hal', format($q$select d.within_day::text from app.team_event_detail(%L, %s) d$q$, tests.event_id('Navy', 1), tests.at093(tests.event_id('Navy', 1), 'starts_at', '-3 hours')))
          || '/' || tests.q_as('hal', format($q$select d.within_day::text from app.team_event_detail(%L, %s) d$q$, tests.event_id('Navy', 1), tests.at093(tests.event_id('Navy', 1), 'starts_at', '-25 hours')))
          || '/' || tests.q_as('hal', format($q$select d.within_day::text from app.team_event_detail(%L, %s) d$q$, tests.event_id('Navy', 1), tests.at093(tests.event_id('Navy', 1), 'starts_at', '-24 hours')))
          || '/' || tests.q_as('hal', format($q$select d.within_day::text from app.team_event_detail(%L, %s) d$q$, tests.event_id('Navy', 1), tests.at093(tests.event_id('Navy', 1), 'ends_at', '1 minute'))),
  'true/false/true/false', '[FR-015, §3.4] within_day: three hours before the start, 24 hours before it exactly (inclusive) and not 25; and never once the event has ended');
select is(tests.q_as('alice', format($q$select d.team_name || '/' || coalesce(d.changed_was::text, '-') from app.team_event_detail(%L) d$q$, tests.game_id('Gold'))), '3rd–4th Gold/{"startTime": "10:00"}',
  '[FR-009] a guardian reads the detail of her child''s team (alice, C4 on Gold) with the Changed mark');
select is(tests.q_as('bob', format($q$select count(*) from app.team_event_detail(%L)$q$, tests.game_id('Gold'))) || '/' || tests.q_as('dana', format($q$select count(*) from app.team_event_detail(%L)$q$, tests.event_id('Navy', 1)))
          || '/' || tests.q_as('priya', format($q$select count(*) from app.team_event_detail(%L)$q$, tests.event_id('Navy', 1))) || '/' || tests.q_as('hal', $$select count(*) from app.team_event_detail(gen_random_uuid())$$),
  'ERROR:SM001/ERROR:SM001/ERROR:SM001/ERROR:SM001', '[FR-011, US5-AS5] bob (C1 is on Navy, not Gold), dana, a registrar, and an event that does not exist: all SM001 (existence is not revealed)');
select is(tests.q_as('alice', $$select h.team_name || '/' || h.org_name || '/' || h.season_name || '/' || h.team_archived::text from app.team_schedule_header(tests.tm('Navy')) h$$), '3rd–4th Navy/Chargers/Reg Fall/false',
  '[§3.4] a guardian reads the header (guardians read no team rows under RLS)');
select is(tests.q_as('hal', format($q$select a.player_count::text || '/' || a.coach_count::text from app.team_event_audience(%L) a$q$, tests.event_id('Navy', 1))) || '|'
          || tests.q_as('luis', format($q$select a.player_count::text || '/' || a.coach_count::text from app.team_event_audience(%L) a$q$, tests.event_id('Navy', 1))) || '|'
          || tests.q_as('hal', format($q$select a.player_count::text || '/' || a.coach_count::text from app.team_event_audience(%L) a$q$, tests.game_id('Gold'))) || '|'
          || tests.q_as('ida', format($q$select a.player_count::text || '/' || a.coach_count::text from app.team_event_audience(%L) a$q$, tests.game_id('Gold'))),
  '1/2|1/1|1/2|1/1', '[US3-AS3, R25] the cancel sheet''s audience: Navy has 1 player and 2 coaches for hal; luis (a coach) is counted out (1 coach); Gold 1 player and 2 coaches; for ida (the admin who coaches Gold) 1 coach');
select is(tests.q_as('kendra', format($q$select count(*) from app.team_event_audience(%L)$q$, tests.event_id('Navy', 1))) || '/' || tests.q_as('alice', format($q$select count(*) from app.team_event_audience(%L)$q$, tests.event_id('Navy', 1)))
          || '/' || tests.q_as('ray', format($q$select count(*) from app.team_event_audience(%L)$q$, tests.event_id('Navy', 1))), 'ERROR:SM001/ERROR:SM001/ERROR:SM001',
  '[FR-008, FR-011] the assistant, a guardian and another team''s head are refused the audience (it needs schedules.manage, or the practice permission on this team)');
select is(tests.rb(tests.as093('luis', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'coach', '{"location":"Elsewhere"}')),
                   $$tests.q_as('luis', format('select l.is_me::text || ''/'' || coalesce(l.changed_by_name, ''-'') || ''/'' || (l.changed_at = now())::text from app.team_event_last_change(%L) l', tests.event_id('Navy', 1)))
                     || '|' || tests.q_as('kendra', format('select l.is_me::text || ''/'' || coalesce(l.changed_by_name, ''-'') from app.team_event_last_change(%L) l', tests.event_id('Navy', 1)))
                     || '|' || tests.q_as('hal', format('select l.is_me::text || ''/'' || coalesce(l.changed_by_name, ''-'') from app.team_event_last_change(%L) l', tests.event_id('Navy', 1)))
                     || '|' || tests.q_as('alice', format('select l.is_me::text || ''/'' || coalesce(l.changed_by_name, ''-'') from app.team_event_last_change(%L) l', tests.event_id('Navy', 1)))$$),
  'true/Luis Ortega/true|false/-|false/Luis Ortega|false/-',
  '[FR-010, R24, §3.4] the last-change read behind a 409: luis (it was him) sees his own name and is_me; the assistant and a guardian get the time but no name; hal (schedules.read) sees "Luis Ortega"');
select is(tests.q_as('ray', format($q$select l.is_me::text || '/' || coalesce(l.changed_by_name, '-') from app.team_event_last_change(%L) l$q$, tests.game_id('Gold'))) || '|'
          || tests.q_as('hal', format($q$select l.is_me::text || '/' || coalesce(l.changed_by_name, '-') from app.team_event_last_change(%L) l$q$, tests.game_id('Gold'))) || '|'
          || tests.q_as('dana', format($q$select count(*) from app.team_event_last_change(%L) l$q$, tests.game_id('Gold'))),
  'false/-|true/Hal Hill|0', '[FR-010, §3.4] Gold''s game was last changed by hal: its head coach ray gets no name; hal gets himself; another org''s admin gets ZERO rows (not an error)');
select is(tests.q_as('alice', format($q$select t.coach_team::text || '/' || coalesce(t.child_id = tests.child_id('C1'), false)::text || '/' || t.event_exists::text from app.schedule_notice_target(tests.tm('Navy'), %L) t$q$, tests.event_id('Navy', 1)))
          || '|' || tests.q_as('luis', format($q$select t.coach_team::text || '/' || coalesce(t.child_id::text, '-') || '/' || t.event_exists::text from app.schedule_notice_target(tests.tm('Navy'), %L) t$q$, tests.event_id('Navy', 1)))
          || '|' || tests.q_as('hal', format($q$select t.coach_team::text || '/' || coalesce(t.child_id::text, '-') || '/' || t.event_exists::text from app.schedule_notice_target(tests.tm('Navy'), %L) t$q$, tests.event_id('Navy', 1)))
          || '|' || tests.q_as('dana', format($q$select t.coach_team::text || '/' || coalesce(t.child_id::text, '-') || '/' || t.event_exists::text from app.schedule_notice_target(tests.tm('Navy'), %L) t$q$, tests.event_id('Navy', 1))),
  'false/true/true|true/-/true|false/-/false|false/-/false',
  '[R17, US5-AS4] where a notice opens: alice (a guardian of a player: child C1, the event exists), luis (a coach of the team), hal (an admin who is neither: no target, the event is not "visible" to this helper), dana (nothing)');
select is(tests.q_as('alice', format($q$select t.event_exists::text from app.schedule_notice_target(tests.tm('Navy'), %L::uuid) t$q$, gen_random_uuid())) || '/'
          || tests.q_as('alice', $$select (t.child_id = tests.child_id('C4'))::text || '/' || t.event_exists::text from app.schedule_notice_target(tests.tm('Gold'), tests.game_id('Gold')) t$$), 'false/true/true',
  '[R17, US5-AS4] an event that is gone: event_exists false (the notice opens the team schedule); alice''s child on Gold is C4');

select is(tests.rb('select tests.reg_kid(''K1'', ''Chargers'', ''3rd–4th'', ''3''); ' || tests.as093('hal', 'select app.set_registration_team(tests.org_id(''Chargers''), tests.rid(''K1''), tests.reg_version(tests.rid(''K1'')), tests.tm(''Navy''))'),
                   $$tests.q_as('alice', 'select (t.child_id = tests.child_id(''C1''))::text from app.schedule_notice_target(tests.tm(''Navy''), tests.event_id(''Navy'', 1)) t')$$), 'true',
  '[R17] with two of alice''s children on Navy (C1 and K1) the target child is the first by first name (C1 before K1)');

select * from finish();
rollback;
