-- 091_commands_schedule.sql  (011 T006, tests-first; FR-001, FR-003, FR-005, FR-006, FR-007, FR-008, FR-011, SC-004, US1-AS3..AS6, US3-AS2..AS5, US3-AS7, US3-AS8, US4-AS3, US4-AS4; data-model §3.2, research R7, R20, R21)
-- add_team_events, change_team_event, cancel_team_event, delete_team_event, practice_dates and preview_practices as the personas that matter: each command's refusals in research R20's
-- order, replay on addId (same org returns the rows replayed and writes nothing; another org SM009), the repeat (20 dates for SC-004's pattern relative to the seed, 120 accepted, 121
-- refused with the count in the detail), past dates, coach on a game / an assistant / another team (SM001, US4-4), a coach with a stale version on a game (SM001: the game refusal comes in
-- step 1, before the version), version first (a stale unchanged save is SM022), an unchanged save writes nothing, and preview_practices' issue order and counts with an issue.
-- Order of refusals, change/cancel/delete (R20): event exists in the org (SM023) -> gate and locks (SM001, SM016) -> a coach on a game (SM001) -> version (SM009 null / SM022, detail = event id)
-- -> season archived (SM026) -> team archived (SM030) -> ended (SM049) -> cancelled (SM050; delete allowed) -> field validation (SM009 field:reason) -> unchanged (change only: no write).
-- Notices and entries' payloads are 092's job; this file counts entries only where a command must write exactly one or none.
-- World: seed_all_011 (helpers-011.sql header): Navy = P1, P2 (cancelled), game, P3, P4; Gold = its game (changed); Wim and Reg8U one practice each. White is the empty sandbox (no players, no coach,
-- no events). M = tests.sch_monday(), the first Monday on or after Reg Fall's start (today + 60); the season runs start .. start + 90.
begin;
select plan(109);

select tests.seed_all_011();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
create function tests.today091() returns date language sql stable as $f$ select (now() at time zone 'America/Chicago')::date $f$;
create function tests.sstart091() returns date language sql stable as $f$ select tests.today091() + 60 $f$;
-- a practice (or game) 20 days after M, valid for the add command, with p_over's keys overriding
create function tests.body091(p_kind text default 'practice', p_over jsonb default '{}') returns jsonb language sql stable as $f$
  select (case when p_kind = 'game' then tests.ev('game', tests.sch_monday() + 20, '09:00', '10:30', '08:15', 'Champion HS Stadium', 'Helotes Hawks', 'home')
               else tests.ev('practice', tests.sch_monday() + 20, '18:00', '19:30', null, 'Boerne City Park, Field 3') end) || p_over $f$;
-- the add command's SQL for Chargers, as p_as, with a label for the addId
create function tests.add091(p_team text, p_as text, p_label text, p_event jsonb, p_repeat jsonb default null) returns text language sql as $f$
  select tests.sql_add('Chargers', p_team, p_as, tests.uid('t091:' || p_label), p_event, p_repeat) $f$;
-- 'SQLSTATE:detail' of an add on the empty sandbox team White as hal ('none' when it would succeed; rolled back, so no add id is ever "used")
create function tests.bad091(p_over jsonb, p_kind text default 'practice') returns text language sql as $f$
  select tests.rb('', format('tests.err_detail_as(%L, %L)', 'hal', tests.add091('White', 'org', 'bad', tests.body091(p_kind, p_over)))) $f$;
-- 'SQLSTATE:detail' of a repeat add on White as hal
create function tests.badrep091(p_first date, p_until date, p_weekdays int[], p_kind text default 'practice') returns text language sql as $f$
  select tests.rb('', format('tests.err_detail_as(%L, %L)', 'hal', tests.add091('White', 'org', 'badrep', tests.ev(p_kind, null, '18:00', '19:30', null, 'Boerne City Park, Field 3', 'Opp', 'home'),
                                                  tests.rep(p_first, p_until, p_weekdays)))) $f$;
-- as an owner-side setup: act as p_who, then run p_sql
create function tests.as091(p_who text, p_sql text) returns text language sql as $f$ select format('select tests.authenticate_as_adult(%L); %s', p_who, p_sql) $f$;
-- preview as p_who: 'n/first/last/issue' ('-' for null), or the error
create function tests.pv091(p_who text, p_team text, p_first date, p_until date, p_wd int[]) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select n::text || '/' || coalesce(first_date::text, '-') || '/' || coalesce(last_date::text, '-') || '/' || coalesce(issue, '-')
                                     from app.preview_practices(tests.org_id('Chargers'), tests.tm(%L), %L::date, %L::date, %L::int[])$q$, p_team, p_first, p_until, p_wd::text)) $f$;
-- a replay: 'replayed/audit delta/notices since mark' for an add that repeats a finished one
create function tests.replay091(p_who text, p_sql text) returns text language plpgsql as $f$
declare r text; a text;
begin
  perform tests.mark();
  r := tests.q_as(p_who, format('select replayed::text from (%s) t', p_sql));
  a := tests.audit_delta_as(p_who, p_sql);
  return r || '/' || a || '/' || tests.new_sched();
end $f$;
-- an unchanged save: 'version returned/version stored/audit delta/notices'
create function tests.unch091(p_who text, p_sql text, p_event uuid) returns text language plpgsql as $f$
declare r text; a text;
begin
  perform tests.mark();
  r := tests.q_as(p_who, p_sql);
  a := tests.audit_delta_as(p_who, p_sql);
  return r || '/' || tests.event_version(p_event)::text || '/' || a || '/' || tests.new_sched();
end $f$;
-- season dates moved by the owner (inside tests.rb): longer than 120 days, or already started
create function tests.long091() returns text language sql as $f$
  select $$update app.season set end_date = start_date + 200 where id = tests.season_id('Chargers', 'Reg Fall')$$ $f$;
create function tests.started091() returns text language sql as $f$
  select $$update app.season set start_date = (now() at time zone 'America/Chicago')::date - 10 where id = tests.season_id('Chargers', 'Reg Fall')$$ $f$;
-- SQL texts with a raw version (null allowed: the helpers in 00001 replace null by the current one)
create function tests.nullver091(p_kind text, p_event uuid) returns text language sql as $f$
  select case p_kind
    when 'change' then format($q$select app.change_team_event(tests.org_id('Chargers'), %L::uuid, 'org'::app.schedule_actor, null, '{"location":"x"}'::jsonb)$q$, p_event)
    when 'cancel' then format($q$select app.cancel_team_event(tests.org_id('Chargers'), %L::uuid, 'org'::app.schedule_actor, null, 'heat'::app.event_cancel_reason, null)$q$, p_event)
    else format($q$select app.delete_team_event(tests.org_id('Chargers'), %L::uuid, 'org'::app.schedule_actor, null)$q$, p_event) end $f$;
-- 'SQLSTATE' of the three change commands as p_who on p_event with the given version (current when null), joined with '/'
create function tests.three091(p_who text, p_as text, p_event uuid, p_ver int default null) returns text language sql as $f$
  select tests.err_as(p_who, tests.sql_change('Chargers', p_event, p_as, '{"location":"Elsewhere"}', p_ver)) || '/'
      || tests.err_as(p_who, tests.sql_cancel('Chargers', p_event, p_as, 'weather', null, p_ver)) || '/'
      || tests.err_as(p_who, tests.sql_delete('Chargers', p_event, p_as, p_ver)) $f$;

select is(tests.q($$select count(*) from app.team_event$$) || '/' || tests.q($$select count(*) from app.team_event where team_id = tests.tm('White')$$), '8/0',
  'premise: the 011 world exists (8 events) and White is the empty sandbox, so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. add_team_events: what it does (FR-001, FR-003, FR-006, FR-013; step 7-9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.q_as(%L, %L)', 'hal', tests.add091('White', 'org', 'g1', tests.body091('game')))), tests.uid('t091:g1')::text,
  '[R7, §3.2 step 7] a single add uses the app''s addId as the event id');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'hal', tests.add091('White', 'org', 'g1', tests.body091('game')))), '1/0/team_event.added',
  '[FR-006, FR-013] one single add is one save: one entry, team_event.added');
select is(tests.rb(tests.as091('hal', tests.add091('White', 'org', 'g1', tests.body091('game'))),
                   $$tests.q('select e.kind::text || ''/'' || e.event_date::text || ''/'' || e.start_time::text || ''/'' || e.end_time::text || ''/'' || coalesce(e.arrive_time::text, ''-'') || ''/'' || e.location || ''/'' || e.opponent || ''/'' || e.home_away::text || ''/'' || coalesce(e.notes, ''-'') || ''/'' || (e.created_by_adult_id = tests.uid(''hal'') and e.updated_by_adult_id = tests.uid(''hal''))::text || ''/'' || e.version::text from app.team_event e where e.team_id = tests.tm(''White'')')$$),
  'game/' || (tests.sch_monday() + 20)::text || '/09:00:00/10:30:00/08:15:00/Champion HS Stadium/Helotes Hawks/home/-/true/1',
  '[FR-001, US1-AS3] the game is stored as sent (local date and times, Arrive by, location, opponent, Home), authored by hal, version 1');
select is(tests.pv091('hal', 'White', tests.sch_monday() + 1, tests.sch_monday() + 66, array[2, 4]), '20/' || (tests.sch_monday() + 1)::text || '/' || (tests.sch_monday() + 66)::text || '/-',
  '[SC-004, FR-003] Tuesdays and Thursdays from the first Tuesday to a Thursday nine weeks and two days later: 20 practices, the server''s first and last dates, no issue');
select is(tests.rb(tests.as091('hal', tests.add091('White', 'org', 'r20', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 66, array[2, 4]))),
                   $$tests.q('select count(*) || ''/'' || count(distinct id) || ''/'' || count(distinct add_id) || ''/'' || min(event_date)::text || ''/'' || max(event_date)::text from app.team_event where team_id = tests.tm(''White'')')$$),
  '20/20/1/' || (tests.sch_monday() + 1)::text || '/' || (tests.sch_monday() + 66)::text,
  '[SC-004, FR-003] the same pattern saved: 20 separate events (20 ids), one addId, first Tuesday to last Thursday');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'hal', tests.add091('White', 'org', 'r20', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 66, array[2, 4])))),
  '1/0/team_event.added', '[FR-003, FR-013, US1-AS4] a repeating add of 20 is ONE save: one entry');
select is(tests.rb(tests.as091('hal', tests.add091('White', 'org', 'r20', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 66, array[2, 4]))),
                   $$tests.q('select count(*) from app.team_event e where e.team_id = tests.tm(''White'') and extract(isodow from e.event_date) not in (2, 4)')$$), '0',
  '[FR-003] every generated event falls on a picked weekday (Tuesday or Thursday)');
select is(tests.rb(tests.as091('hal', tests.add091('White', 'org', 'r20', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3', null, null, 'Bring water'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 66, array[2, 4]))),
                   $$tests.q('select count(distinct (e.start_time, e.end_time, e.location, e.notes)) from app.team_event e where e.team_id = tests.tm(''White'')')$$), '1',
  '[FR-003] all twenty share the same times, location and notes');
select is(tests.qrows_as('hal', format('select replayed::text from (%s) t',
                  tests.sql_add('Chargers', 'Navy', 'org', tests.uid('seed011:navy-practices'), tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4])))),
  tests.srt('true', 'true', 'true', 'true'), '[R7, ADR 0014] a replay of the seed''s repeating add returns its four events, each replayed = true');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Replay (R7): the same addId in the same org returns the rows and writes nothing; in another org it is SM009
-- ---------------------------------------------------------------------------------------------------------
select is(tests.replay091('hal', tests.sql_add('Chargers', 'Navy', 'org', tests.uid('seed011:navy-game'), tests.ev('game', tests.sch_monday() + 5, '09:00', '10:30', '08:15', 'Champion HS Stadium', 'Helotes Hawks', 'home'))),
  'true/0/0/-/<none>', '[ADR 0014, R7] replaying the seed''s game add: replayed = true, no audit entry, no notice');
select is(tests.q_as('hal', format('select event_id::text from (%s) t', tests.sql_add('Chargers', 'Navy', 'org', tests.uid('seed011:navy-game'), tests.ev('game', tests.sch_monday() + 5, '09:00', '10:30', '08:15', 'Champion HS Stadium', 'Helotes Hawks', 'home')))),
  tests.game_id('Navy')::text, '[R7] the replay returns the event the first save made');
select is(tests.err_as('pia', tests.sql_add('Wimberley', 'Wim', 'org', tests.uid('seed011:navy-game'), tests.ev('practice', tests.sch_monday() + 20, '18:00', '19:30', null, 'Wimberley Park'))), 'SM009',
  '[R7, §3.2 step 2] the same addId in ANOTHER org (pia, Wimberley, with the id of hal''s Navy game) is SM009, and reveals nothing');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'pia', tests.sql_add('Wimberley', 'Wim', 'org', tests.uid('seed011:wim-practice'), tests.ev('practice', tests.sch_monday() + 1, '18:00', '19:30', null, 'Wimberley Park')))),
  'none', 'control: pia''s own addId is a replay in her org, accepted');
select is(tests.err_as('hal', tests.sql_add('Chargers', 'White', 'org', null, tests.body091())), 'SM009', '[§3.2 step 1] a null addId is SM009');

select is(tests.rb(tests.as091('hal', tests.add091('White', 'org', 'gone', tests.body091())) || '; ' || tests.as091('hal', tests.sql_delete('Chargers', tests.uid('t091:gone'), 'org')),
                   format('tests.err_as(%L, %L)', 'hal', tests.add091('White', 'org', 'gone', tests.body091()))),
  'SM009', '[T094, ADR 0014] an add whose addId is a DELETED event''s id is SM009 (its delete entry still names the id): a deleted event can not come back under its old id');

-- ---------------------------------------------------------------------------------------------------------
-- 3. add_team_events: refusals (field:reason in the detail; §3.2 "Field object")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.bad091('{}'), 'none', 'control: the body every refusal below changes by one field is valid on White');
select is(tests.bad091('{"endTime":"18:00"}') || '/' || tests.bad091('{"endTime":"17:00"}'), 'SM009:endTime:before_start/SM009:endTime:before_start',
  '[US1-AS6] an end that is not after the start (equal or before): endTime:before_start');
select is(tests.bad091('{"arriveTime":"18:30"}') || '/' || tests.bad091('{"arriveTime":"18:00"}'), 'SM009:arriveTime:after_start/none',
  '[US1-AS6] Arrive by after the start: arriveTime:after_start (at the start is valid)');
select is(tests.bad091('{"startTime":"25:00"}') || '/' || tests.bad091('{"startTime":"6 PM"}'), 'SM009:startTime:invalid/SM009:startTime:invalid', '[§3.2] a start that is not HH:MM: startTime:invalid');
select is(tests.bad091(jsonb_build_object('date', (tests.sstart091() - 1)::text)) || '/' || tests.bad091(jsonb_build_object('date', (tests.sstart091() + 91)::text)),
  'SM009:date:outside_season/SM009:date:outside_season', '[FR-002, US1-AS6] the day before the season starts and the day after it ends: date:outside_season');
select is(tests.bad091('{"date":"not-a-date"}') || '/' || tests.bad091(jsonb_build_object('date', (tests.sstart091() + 90)::text)), 'SM009:date:invalid/none',
  '[§3.2] a date that is not a date: date:invalid; the season''s last day is valid');
select is(tests.bad091('{"location":""}') || '/' || tests.bad091('{"location":"   "}') || '/' || tests.bad091(jsonb_build_object('location', repeat('x', 121))) || '/' || tests.bad091(jsonb_build_object('location', repeat('x', 120))),
  'SM009:location:required/SM009:location:required/SM009:location:too_long/none', '[FR-001, US1-AS2] the location is required (empty or blank) and at most 120 characters');
select is(tests.bad091(jsonb_build_object('notes', repeat('x', 501))) || '/' || tests.bad091(jsonb_build_object('notes', repeat('x', 500))) || '/' || tests.bad091('{"notes":null}'),
  'SM009:notes:too_long/none/none', '[Edge Cases] notes at most 500 characters, or null');
select is(tests.bad091('{"kind":"meeting"}') || '/' || tests.bad091('{"opponent":"Hawks"}') || '/' || tests.bad091('{"homeAway":"home"}'),
  'SM009:kind:invalid/SM009:opponent:not_allowed/SM009:homeAway:not_allowed', '[FR-001] an unknown kind; a practice with an opponent or Home or Away: not_allowed');
select is(tests.bad091('{"opponent":null}', 'game') || '/' || tests.bad091('{"homeAway":null}', 'game') || '/' || tests.bad091(jsonb_build_object('opponent', repeat('x', 61)), 'game') || '/' || tests.bad091('{}', 'game'),
  'SM009:opponent:required/SM009:homeAway:required/SM009:opponent:too_long/none', '[FR-001, US1-AS2] a game needs its opponent (at most 60 characters) and Home or Away');
select is(tests.err_as('hal', tests.add091('White', 'org', 'bad', tests.body091('practice', '{"bogus":"x"}'))), 'SM009', '[§3.2] a key outside the field object is SM009');
select is(tests.badrep091(tests.sch_monday() + 1, tests.sch_monday() + 6, array[1]), 'SM009:weekdays:no_dates',
  '[US1-AS5] a repeat with no date on a picked weekday (Tuesday to the next Sunday, Mondays only): weekdays:no_dates');
select is(tests.badrep091(tests.sch_monday() + 10, tests.sch_monday() + 5, array[2, 4]), 'SM009:untilDate:before_first', '[FR-003] an until date before the first date: untilDate:before_first');
select is(tests.badrep091(tests.sstart091() - 1, tests.sch_monday() + 10, array[2, 4]) || '/' || tests.badrep091(tests.sch_monday() + 1, tests.sstart091() + 91, array[2, 4]),
  'SM009:firstDate:before_season_start/SM009:untilDate:after_season_end', '[US1-AS5] a first date before the season starts, an until date after it ends');
select is(tests.badrep091(tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4], 'game'), 'SM009:kind:repeat_practice_only', '[FR-003] repeats are for practices only (a game with a repeat)');
select is(tests.err_as('hal', tests.add091('White', 'org', 'badrep', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 2]))) || '/'
          || tests.err_as('hal', tests.add091('White', 'org', 'badrep', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 10, array[0, 8]))) || '/'
          || tests.err_as('hal', tests.add091('White', 'org', 'badrep', tests.body091('practice'), tests.rep(tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]))),
  'SM009/SM009/SM009', '[FR-003] duplicate weekdays, weekdays outside 1..7, and a date together with a repeat are SM009');
select is(tests.badrep091(tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]), 'none', 'control: the repeat every repeat refusal changes by one field is valid');

-- 120 per save: a season longer than 120 days is needed (Reg Fall is 91 days; the owner stretches it inside a rolled-back block)
select is(tests.rb(tests.long091(), format('tests.q_as(%L, %L)', 'hal', format('select count(*) from (%s) t', tests.add091('White', 'org', 'r120',
                   tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sstart091(), tests.sstart091() + 119, array[1, 2, 3, 4, 5, 6, 7]))))),
  '120', '[FR-003, SC-004 Edge Cases] 120 practices in one save are accepted (seven days a week for 120 days)');
select is(tests.rb(tests.long091(), format('tests.err_detail_as(%L, %L)', 'hal', tests.add091('White', 'org', 'r121',
                   tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sstart091(), tests.sstart091() + 120, array[1, 2, 3, 4, 5, 6, 7])))),
  'SM009:untilDate:too_many:121', '[FR-003, Edge Cases: large repeats] 121 is refused with the count in the detail (untilDate:too_many:121), and nothing is written');
select is(tests.rb(tests.long091(), format('tests.pv091(%L, %L, %L::date, %L::date, %L::int[])', 'hal', 'White', tests.sstart091(), tests.sstart091() + 135, '{1,2,3,4,5,6,7}')),
  '136/' || tests.sstart091()::text || '/' || (tests.sstart091() + 135)::text || '/too_many',
  '[FR-017, Edge Cases] the preview names the count of a too-large repeat ("That makes 136 practices."), with the server''s first and last dates');
select is(tests.rb(format('%s; select tests.err_as(%L, %L)', tests.long091(), 'hal', tests.add091('White', 'org', 'r121',
                   tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(tests.sstart091(), tests.sstart091() + 120, array[1, 2, 3, 4, 5, 6, 7]))),
                   $$tests.q('select count(*) from app.team_event where team_id = tests.tm(''White'')')$$), '0',
  '[FR-003] all or nothing: the refused 121-practice save leaves White with no event at all');

-- past dates (R21)
select is(tests.rb(tests.started091(), format('tests.err_detail_as(%L, %L)', 'hal', tests.add091('White', 'org', 'past', tests.body091('practice', jsonb_build_object('date', (tests.today091() - 5)::text))))),
  'SM009:date:past', '[R21, plan gate Q3] an event that has already ended can not be added: date:past (the season is made to cover the date inside a rolled-back block)');
select is(tests.rb(tests.started091(), format('tests.err_detail_as(%L, %L)', 'hal', tests.add091('White', 'org', 'past', tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'),
                   tests.rep(tests.today091() - 5, tests.today091() + 5, array[1, 2, 3, 4, 5, 6, 7])))),
  'SM009:firstDate:past', '[R21] a repeat whose first event has ended: firstDate:past');
select is(tests.rb(tests.started091(), format('tests.err_detail_as(%L, %L)', 'hal', tests.add091('White', 'org', 'past', tests.body091('practice', jsonb_build_object('date', (tests.today091() + 1)::text))))),
  'none', 'control: tomorrow is accepted in the same moved season');

-- ---------------------------------------------------------------------------------------------------------
-- 4. preview_practices: the issue order and the counts with an issue (§3.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.pv091('hal', 'White', tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]), '4/' || (tests.sch_monday() + 1)::text || '/' || (tests.sch_monday() + 10)::text || '/-',
  '[FR-017] a clean preview: 4 practices, first and last, no issue (the add command uses the same app.practice_dates)');
select is(tests.pv091('hal', 'White', tests.sstart091() - 3, tests.sstart091() + 4, array[1, 2, 3, 4, 5, 6, 7]), '8/' || (tests.sstart091() - 3)::text || '/' || (tests.sstart091() + 4)::text || '/before_season_start',
  '[§3.2] a range starting before the season: the issue before_season_start, and the count of the range as asked (8 days)');
select is(tests.pv091('hal', 'White', tests.sstart091() + 87, tests.sstart091() + 92, array[1, 2, 3, 4, 5, 6, 7]), '6/' || (tests.sstart091() + 87)::text || '/' || (tests.sstart091() + 92)::text || '/after_season_end',
  '[§3.2] a range ending after the season: after_season_end (6 days)');
select is(tests.pv091('hal', 'White', tests.sstart091() - 5, tests.sstart091() + 95, array[1, 2, 3, 4, 5, 6, 7]), '101/' || (tests.sstart091() - 5)::text || '/' || (tests.sstart091() + 95)::text || '/before_season_start',
  '[§3.2] with several issues the FIRST in the order before_season_start, after_season_end, before_first, no_dates, too_many, past is named');
select is(tests.pv091('hal', 'White', tests.sch_monday() + 10, tests.sch_monday() + 5, array[2, 4]), '0/-/-/before_first', '[§3.2] an until date before the first: 0 practices, before_first');
select is(tests.pv091('hal', 'White', tests.sch_monday() + 1, tests.sch_monday() + 2, array[1]), '0/-/-/no_dates', '[§3.2] no date on a picked weekday: 0 practices, no_dates');
select is(tests.rb(tests.started091(), format('tests.pv091(%L, %L, %L::date, %L::date, %L::int[])', 'hal', 'White', tests.today091() - 3, tests.today091() + 3, '{1,2,3,4,5,6,7}')),
  '7/' || (tests.today091() - 3)::text || '/' || (tests.today091() + 3)::text || '/past', '[R21, §3.2] a range whose first day has ended: past');
select is(tests.pv091('luis', 'Navy', tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]), '4/' || (tests.sch_monday() + 1)::text || '/' || (tests.sch_monday() + 10)::text || '/-',
  '[US4-AS3] the head coach previews on his own team (the same read, through own_team_practices.manage)');
select is(tests.pv091('luis', 'Gold', tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]) || '/' || tests.pv091('kendra', 'Navy', tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4])
          || '/' || tests.pv091('alice', 'Navy', tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]) || '/' || tests.pv091('priya', 'Navy', tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4]),
  'ERROR:SM001/ERROR:SM001/ERROR:SM001/ERROR:SM001', '[FR-011, US4-AS4] another team''s head coach, the assistant, a guardian and a registrar are refused the preview (SM001)');
select is(tests.q_as('hal', $$select count(*) from app.practice_dates(date '2027-09-07', date '2027-11-11', array[2, 4])$$) || '/'
          || tests.q_as('hal', $$select min(d)::text || '/' || max(d)::text from app.practice_dates(date '2027-09-07', date '2027-11-11', array[2, 4]) d$$),
  '20/2027-09-07/2027-11-11', '[SC-004, §3.2] practice_dates itself: the spec''s pattern gives 20 dates, both ends included (Tue Sep 7 and Thu Nov 11, 2027)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Who may add (FR-008, FR-011, US4-AS3, US4-AS4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.add091('Navy', 'coach', 'c1', tests.body091('practice')))), 'none', 'control: the head coach adds a practice to his own team');
select is(tests.err_as('luis', tests.add091('Navy', 'coach', 'c2', tests.body091('game'))), 'SM001', '[US4-AS4, FR-008] the head coach adding a GAME: SM001 (games stay with the org)');
select is(tests.err_as('kendra', tests.add091('Navy', 'coach', 'c3', tests.body091('practice'))), 'SM001', '[US4-AS4] the assistant adding a practice: SM001');
select is(tests.err_as('luis', tests.add091('Gold', 'coach', 'c4', tests.body091('practice'))) || '/' || tests.err_as('luis', tests.add091('White', 'coach', 'c5', tests.body091('practice'))), 'SM001/SM001',
  '[FR-011, US4-AS5] the head coach adding to another team of his org (Gold, White): SM001');
select is(tests.err_as('ray', tests.add091('Navy', 'coach', 'c6', tests.body091('practice'))) || '/' || tests.err_as('ray', tests.add091('Navy', 'org', 'c7', tests.body091('practice'))), 'SM001/SM001',
  '[FR-011] ray (head of Gold) on Navy, through either path: SM001');
select is(tests.err_as('hal', tests.add091('Navy', 'coach', 'c8', tests.body091('practice'))), 'SM001',
  '[FR-008] an org admin (hal, not assigned to Navy) on the coach path: SM001 (the coach path needs the assignment)');
select is(tests.err_as('priya', tests.add091('Navy', 'org', 'a1', tests.body091('practice'))) || '/' || tests.err_as('tom', tests.add091('Navy', 'org', 'a2', tests.body091('practice')))
          || '/' || tests.err_as('carla', tests.add091('Navy', 'org', 'a3', tests.body091('practice'))) || '/' || tests.err_as('alice', tests.add091('Navy', 'org', 'a4', tests.body091('practice')))
          || '/' || tests.err_as('olga', tests.add091('Navy', 'org', 'a5', tests.body091('practice'))), 'SM001/SM001/SM001/SM001/SM001',
  '[FR-008, FR-011] a registrar, a treasurer, a league admin, a guardian and an outsider are refused on the admin path (SM001)');
select is(tests.err_as('hal_stale', tests.add091('White', 'org', 'm1', tests.body091('practice'))) || '/' || tests.err_as('hal_nocheck', tests.add091('White', 'org', 'm2', tests.body091('practice'))),
  'SM016/SM016', '[FR-008, Principle I] schedules.manage needs the second step: an admin session without a fresh check is SM016');
select is(tests.err_detail_as('dana', tests.sql_add('Mustangs', 'Navy', 'org', tests.uid('t091:o1'), tests.body091('practice'))) || '/' || tests.err_detail_as('hal', tests.sql_add('Chargers', 'Wim', 'org', tests.uid('t091:o2'), tests.body091('practice'))),
  'SM023:teamId/SM023:teamId', '[FR-011, SC-005] an admin naming a team of another org under HER OWN org id (dana: Navy under Mustangs; hal: Wim under Chargers): SM023 teamId, the team is not in that org');
select is(tests.err_as('hal', tests.sql_add('Mustangs', 'Reg8U', 'org', tests.uid('t091:o3'), tests.body091('practice'))), 'SM001',
  '[FR-011] hal naming another org (Mustangs): SM001 (he holds nothing there)');
select is(tests.err_as('luis', tests.sql_add('Mustangs', 'Navy', 'coach', tests.uid('t091:o4'), tests.body091('practice'))), 'SM001',
  '[FR-011, §3.2] the coach path with an org that is not the team''s org: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 6. change_team_event: order of checks (R20) and what it does (§3.2)
--    P1 = tests.event_id('Navy', 1), the cancelled one = tests.event_id('Navy', 2), the game = tests.game_id('Navy')
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.q_as(%L, %L)', 'hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"Elsewhere"}'))), (tests.event_version(tests.event_id('Navy', 1)) + 1)::text,
  '[§3.2 step 9] a change returns the new version (old + 1)');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"Elsewhere"}'))), '1/0/team_event.changed',
  '[FR-006, FR-013] one change is one save: one entry, team_event.changed');
select is(tests.rb(tests.as091('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"startTime":"17:30","location":"Elsewhere"}')),
                   $$tests.q('select e.start_time::text || ''/'' || e.end_time::text || ''/'' || e.location || ''/'' || (e.updated_by_adult_id = tests.uid(''hal''))::text || ''/'' || (e.created_by_adult_id = tests.uid(''hal''))::text from app.team_event e where e.id = tests.event_id(''Navy'', 1)')$$),
  '17:30:00/19:30:00/Elsewhere/true/true', '[§3.2 step 6] only the patched fields change (the end stays), and the actor is recorded as the last updater');
select is(tests.rb(tests.as091('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"startTime":"17:30"}')),
                   $$tests.q('select coalesce(e.last_change_was::text, ''-'') from app.team_event e where e.id = tests.event_id(''Navy'', 1)')$$), '{"startTime": "18:00"}',
  '[R9, §3.2 step 6] the Changed mark keeps the OLD value of exactly the changed time field (18:00)');
select is(tests.rb(tests.as091('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"notes":"Bring water"}')),
                   $$tests.q('select (e.last_change_was is null)::text || ''/'' || (e.last_change_at is null)::text || ''/'' || e.version::text from app.team_event e where e.id = tests.event_id(''Navy'', 1)')$$), 'true/true/2',
  '[R9, FR-014] a notes-only change sets no Changed mark (the version still moves)');
select is(tests.rb(tests.as091('hal', tests.sql_change('Chargers', tests.game_id('Gold'), 'org', '{"location":"Kerrville Stadium","startTime":"11:15"}')),
                   $$tests.q('select e.last_change_was::text from app.team_event e where e.id = tests.game_id(''Gold'')')$$), '{"location": "Tivy HS, Field 2", "startTime": "11:00"}',
  '[R9] the mark is the values before the MOST RECENT change (the seed moved Gold''s game from 10:00 to 11:00; this change to 11:15 and Kerrville Stadium leaves 11:00 and Tivy HS, Field 2, and forgets the 10:00)');
select is(tests.unch091('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"Boerne City Park, Field 3","startTime":"18:00"}'), tests.event_id('Navy', 1)),
  tests.event_version(tests.event_id('Navy', 1))::text || '/' || tests.event_version(tests.event_id('Navy', 1))::text || '/0/0/-/<none>',
  '[§3.2 step 5] an unchanged save (the patch repeats the stored values) returns the current version, writes no entry and sends no notice');
select is(tests.err_detail_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"Boerne City Park, Field 3"}', 99)), 'SM022:' || tests.event_id('Navy', 1)::text,
  '[R20, ADR 0014] a stale version: SM022 with the event id as the detail, even when the patch changes nothing (a stale unchanged save is a conflict)');
select is(tests.err_as('hal', tests.nullver091('change', tests.event_id('Navy', 1))) || '/' || tests.err_as('hal', tests.nullver091('cancel', tests.event_id('Navy', 1))) || '/' || tests.err_as('hal', tests.nullver091('delete', tests.event_id('Navy', 1))),
  'SM009/SM009/SM009', '[R20] a null version is SM009 (all three versioned commands)');
select is(tests.err_as('hal', tests.sql_change('Chargers', gen_random_uuid(), 'org', '{"location":"x"}')) || '/' || tests.err_as('hal', tests.sql_cancel('Chargers', gen_random_uuid(), 'org', 'heat'))
          || '/' || tests.err_as('hal', tests.sql_delete('Chargers', gen_random_uuid(), 'org')), 'SM023/SM023/SM023', '[R20 step 1] an event that does not exist: SM023 (410 gone), before the version is looked at');
select is(tests.err_as('hal', tests.sql_change('Chargers', tests.event_id('Wim', 1), 'org', '{"location":"x"}')) || '/' || tests.err_as('dana', tests.sql_change('Mustangs', tests.event_id('Navy', 1), 'org', '{"location":"x"}')),
  'SM023/SM023', '[FR-011, SC-005] an event of another org named under the caller''s own org id: SM023 (the event is not in that org)');
select is(tests.err_as('priya', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"x"}')) || '/' || tests.err_as('alice', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"x"}')),
  'SM001/SM001', '[FR-008] a registrar and a guardian: SM001');
select is(tests.err_detail_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"kind":"game"}')) || '/' || tests.err_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{}'))
          || '/' || tests.err_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"bogus":"x"}')), 'SM009:kind:not_changeable/SM009/SM009',
  '[US3-AS2, §3.2 step 4] kind is not changeable (detail kind:not_changeable); an empty patch and an unknown key are SM009');
select is(tests.err_detail_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"startTime":"20:00"}')) || '/' || tests.err_detail_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"arriveTime":"18:30"}'))
          || '/' || tests.err_detail_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', jsonb_build_object('date', (tests.sstart091() - 1)::text))),
  'SM009:endTime:before_start/SM009:arriveTime:after_start/SM009:date:outside_season',
  '[US1-AS6, §3.2 step 4] merged values are checked as on add: a start after the stored end names endTime, an Arrive by after the start, a date outside the season');
select is(tests.rb(tests.started091(), format('tests.err_detail_as(%L, %L)', 'hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', jsonb_build_object('date', (tests.today091() - 5)::text)))), 'SM009:date:past',
  '[§3.2 step 4] the new date must also be to come: date:past');
select is(tests.err_detail_as('hal', tests.sql_change('Chargers', tests.game_id('Navy'), 'org', '{"opponent":""}')) || '/' || tests.err_detail_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"opponent":"Hawks"}')),
  'SM009:opponent:required/SM009:opponent:not_allowed', '[FR-001] a game''s opponent can not be emptied; a practice can not get one');

-- ---------------------------------------------------------------------------------------------------------
-- 7. Version first, then archived, ended, cancelled (R20): the order among the states
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 2), 'org', '{"location":"x"}')) || '/' || tests.err_as('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 2), 'org', 'heat')),
  'SM050/SM050', '[US3-AS4, FR-005] a cancelled event (Navy''s second, cancelled by luis) can be neither changed nor cancelled again (SM050)');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'hal', tests.sql_delete('Chargers', tests.event_id('Navy', 2), 'org'))), '1/0/team_event.deleted',
  '[FR-005, US3-AS5] ... but it can be deleted: one team_event.deleted entry');
select is(tests.err_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 2), 'org', '{"location":"x"}', 99)), 'SM022',
  '[R20] version first: a stale version on a cancelled event is SM022, not SM050');
select is(tests.rb(tests.as091('hal', 'select tests.past_event(''Navy'')'), format('tests.three091(%L, %L, tests.event_id(%L, 1))', 'hal', 'org', 'Navy')), 'SM049/SM049/SM049',
  '[US3-AS7, FR-005] an event that has ended (tests.past_event: two days ago): change, cancel and delete are all SM049');
select is(tests.rb('select tests.past_event(''Navy'')', format('tests.three091(%L, %L, tests.event_id(%L, 1), 99)', 'hal', 'org', 'Navy')), 'SM022/SM022/SM022',
  '[R20] version first: a stale version on an ended event is SM022, not SM049');
select is(tests.rb('select tests.past_event(''Navy'', true)', format('tests.three091(%L, %L, tests.event_id(%L, 1))', 'hal', 'org', 'Navy')), 'SM049/SM049/SM049',
  '[R20] an event that is cancelled AND ended: ended is named first (SM049), and even delete is refused');
select is(tests.rb(tests.as091('hal', 'select app.archive_season(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), tests.season_version(''Chargers'', ''Reg Fall''))'),
                   format('tests.three091(%L, %L, tests.event_id(%L, 1))', 'hal', 'org', 'Navy')), 'SM026/SM026/SM026',
  '[US1-AS7, US6-AS4] every write on an event of an archived season: SM026');
select is(tests.rb(tests.as091('hal', tests.add091('White', 'org', 'w1', tests.body091()) || '; ' || tests.sql_cancel('Chargers', tests.uid('t091:w1'), 'org', 'heat')
                                       || '; select app.archive_team(tests.org_id(''Chargers''), tests.tm(''White''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th White''))'),
                   format('tests.three091(%L, %L, tests.event_id(%L, 1))', 'hal', 'org', 'White')), 'SM030/SM030/SM030',
  '[US1-AS7, R20] every write on an event of an archived team (White: its one event was cancelled, then the team archived, which is allowed): SM030, even on a cancelled event (archived is checked before cancelled)');
select is(tests.rb(tests.as091('hal', 'select app.archive_season(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), tests.season_version(''Chargers'', ''Reg Fall''))'),
                   format('tests.three091(%L, %L, tests.event_id(%L, 1), 99)', 'hal', 'org', 'Navy')), 'SM022/SM022/SM022',
  '[R20] version first again: a stale version on an event of an archived season is SM022, not SM026');

-- ---------------------------------------------------------------------------------------------------------
-- 8. cancel_team_event and delete_team_event (§3.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.q_as(%L, %L)', 'hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'lightning'))), (tests.event_version(tests.event_id('Navy', 1)) + 1)::text,
  '[§3.2] a cancel returns the new version (old + 1)');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'lightning'))), '1/0/team_event.cancelled',
  '[FR-013] one cancellation: one entry, team_event.cancelled');
select is(tests.rb(tests.as091('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'other', 'Field flooded')),
                   $$tests.q('select e.cancel_reason::text || ''/'' || e.cancel_reason_text || ''/'' || (e.cancelled_by_adult_id = tests.uid(''hal''))::text || ''/'' || (e.cancelled_at = now())::text || ''/'' || e.location from app.team_event e where e.id = tests.event_id(''Navy'', 1)')$$),
  'other/Field flooded/true/true/Boerne City Park, Field 3', '[FR-005, FR-007, US3-AS4] the reason and its text, who and when are stored on the event, which stays (its other fields untouched)');
select is(tests.rb(tests.as091('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'weather')), $$tests.q('select count(*) from app.team_event where team_id = tests.tm(''Navy'')')$$), '5',
  '[FR-007] a cancelled event stays on the schedule: Navy still has its five events');
select is(tests.err_detail_as('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'heat', 'too hot')) || '/' || tests.err_detail_as('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'other'))
          || '/' || tests.err_detail_as('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'other', repeat('x', 61))) || '/' || tests.err_detail_as('hal', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'other', '   ')),
  'SM009:reasonText:not_allowed/SM009:reasonText:required/SM009:reasonText:too_long/SM009:reasonText:required',
  '[US3-AS3, §3.2] a typed text belongs to Other only; Other needs a trimmed text of 1 to 60 characters');
select is(tests.err_detail_as('hal', format('select app.cancel_team_event(tests.org_id(''Chargers''), %L::uuid, ''org''::app.schedule_actor, tests.event_version(%L::uuid), null, null)', tests.event_id('Navy', 1), tests.event_id('Navy', 1))),
  'SM009:reason:required', '[§3.2] a missing reason: reason:required');
select is(tests.rb(tests.as091('hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org')), $$tests.q('select count(*) from app.team_event where team_id = tests.tm(''Navy'')')$$), '4',
  '[FR-007, US3-AS5] a deleted event is gone from the table (Navy: 5 events, 4)');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org'))), '1/0/team_event.deleted',
  '[FR-013] one deletion: one entry, team_event.deleted');
select is(tests.rb(tests.as091('hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org')),
                   $$tests.q('select string_agg(k, '','' order by k) from audit.entry e, jsonb_object_keys(e.before) k where e.id = (select max(id) from audit.entry)')$$),
  'arriveTime,cancelled,date,endTime,homeAway,id,kind,location,notes,opponent,startTime',
  '[FR-007, data-model §3.3, §4] the deletion entry''s before holds every field of the event (the audit entry keeps what it was)');
select is(tests.rb(tests.as091('hal', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org')), $$tests.q('select count(*) from audit.entry e where e.action = ''team_event.deleted'' and e.team_event_ids = array[(e.before ->> ''id'')::uuid]')$$), '1',
  '[R10] the deletion entry lists the deleted event''s id in team_event_ids (History is found from it)');

-- ---------------------------------------------------------------------------------------------------------
-- 9. Head coach, step 1: a game is SM001 before anything else (US4-AS4, research R20, contracts "Coach")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.three091('luis', 'coach', tests.game_id('Navy')), 'SM001/SM001/SM001', '[US4-AS4, FR-008] the head coach on a GAME: change, cancel and delete are all SM001');
select is(tests.three091('luis', 'coach', tests.game_id('Navy'), 99), 'SM001/SM001/SM001',
  '[R20 step 1, US4-AS4] ... with a stale version too: SM001, not SM022 (the game refusal comes before the version, so a game''s version is not probed)');
select is(tests.rb(tests.as091('hal', tests.sql_cancel('Chargers', tests.game_id('Navy'), 'org', 'heat')), format('tests.three091(%L, %L, tests.game_id(%L))', 'luis', 'coach', 'Navy')), 'SM001/SM001/SM001',
  '[R20 step 1] ... and on a game that is cancelled: still SM001, not SM050 (a coach learns nothing about a game''s state)');
select is(tests.rb('select tests.past_event(''Navy'')', format('tests.three091(%L, %L, tests.event_id(%L, 1), 99)', 'luis', 'coach', 'Navy')), 'SM022/SM022/SM022',
  '[R20] control: on a PRACTICE the order is the usual one: a stale version is SM022, not SM049');
select is(tests.three091('kendra', 'coach', tests.event_id('Navy', 1)), 'SM001/SM001/SM001', '[US4-AS4] the assistant on a practice: SM001 for all three');
select is(tests.three091('luis', 'coach', tests.event_id('Gold', 1)), 'SM001/SM001/SM001', '[FR-011, US4-AS5] the head of Navy on Gold''s event: SM001 for all three (another team of his org)');
select is(tests.three091('ray', 'coach', tests.event_id('Navy', 1)), 'SM001/SM001/SM001', '[FR-011] the head of Gold on Navy''s practice: SM001 for all three');
select is(tests.three091('alice', 'coach', tests.event_id('Navy', 1)) || '/' || tests.three091('rex', 'coach', tests.event_id('Navy', 1)) || '/' || tests.three091('cody', 'coach', tests.event_id('Navy', 1)),
  'SM001/SM001/SM001/SM001/SM001/SM001/SM001/SM001/SM001', '[US4-AS6, FR-011] a guardian, an ex-coach and an ended assignment: SM001 for all three commands each');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'coach', '{"location":"Elsewhere"}'))), 'none', 'control: the head coach changes a practice (including one the org added)');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'luis', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'coach', 'weather'))), '1/0/team_event.cancelled',
  '[US4-AS3] the head coach cancels a practice: one entry (his name is in it, 092)');
select is(tests.rb('', format('tests.audit_delta_as(%L, %L)', 'luis', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'coach'))), '1/0/team_event.deleted', '[US4-AS3] ... and deletes one: one entry');
select is(tests.rb(tests.as091('luis', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'coach', 'weather')), format('tests.three091(%L, %L, tests.event_id(%L, 1))', 'luis', 'coach', 'Navy')), 'SM050/SM050/none',
  '[US3-AS4, US4-AS3] the head coach on a practice he cancelled: change and cancel SM050, delete accepted (the order below the game check is the admin''s order)');

-- ---------------------------------------------------------------------------------------------------------
-- 10. The team commands (data-model 011 §3.5): players are refused first (SM046) before the events (SM047), on Navy, which has both
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', format('select app.archive_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))')) || '/'
          || tests.err_as('hal', format('select app.update_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''), %L::jsonb)',
                                        jsonb_build_object('divisionId', tests.division_id('Chargers', 'Reg Fall', '5th'))))
          || '/' || tests.err_as('hal', format('select app.delete_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))')),
  'SM046/SM046/SM046', '[011 §3.5] Navy has a player and events: archive, move and delete each name the players first (SM046), then the events (SM047, checked in 067)');

select * from finish();
rollback;
