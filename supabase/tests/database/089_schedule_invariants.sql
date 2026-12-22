-- 089_schedule_invariants.sql  (011 T004, tests-first; FR-001, FR-002, FR-005, FR-007, SC-007, Principle I, IV; US1; data-model §2.6, §2.7, §2.8, §2.9, §2.10, research R3, R4, R5)
-- What the schema guarantees on its own, whoever writes: the shape of app.team_event, every CHECK of §2.6, the derive trigger (immutable columns SM009, in-season
-- date:outside_season, archived season SM026 / team SM030, frozen cancelled row SM050 and ended row SM049, the derived instants, nonexistent times), app.org_local_instant
-- at the two clock changes of 2027 and SC-007's two Thursdays, the version bump per column, and the audit and notice columns. Control writes are owner DML inside
-- tests.rb blocks (rolled back), so nothing leaks into a later check; each CHECK case is paired with a valid control row in the same file.
-- World: seed_all_011 (helpers-011.sql header): 8 events (Navy 5, Gold 1, Wim 1, Reg8U 1), P2 of Navy cancelled. The Chargers 'Reg Fall' season starts today + 60.
-- SQLSTATEs: 23514 = check_violation, 23503 = foreign_key_violation, SM009 / SM026 / SM030 / SM049 / SM050 = the trigger's refusals (contracts "Errors").
begin;
select plan(69);

select tests.seed_all_011();

-- 'SQLSTATE' of a control write (first part of tests.con)
create function tests.st089(p_sql text) returns text language sql as $f$ select split_part(tests.con(p_sql), ':', 1) $f$;
-- the SQLSTATE of the valid-by-default INSERT with p_over's columns overriding (a CHECK case), rolled back
create function tests.c089(p_over jsonb default '{}', p_team text default 'Navy') returns text language sql as $f$
  select tests.rb('', format('tests.st089(tests.raw_event(%L, %L::jsonb))', p_team, p_over::text)) $f$;
-- 'SQLSTATE:detail' of the same INSERT, after an optional rolled-back setup
create function tests.d089(p_over jsonb, p_setup text default '', p_team text default 'Navy') returns text language sql as $f$
  select tests.rb(p_setup, format('tests.err_detail(tests.raw_event(%L, %L::jsonb))', p_team, p_over::text)) $f$;
-- the SQLSTATE of an owner UPDATE of one event; p_event_sql is evaluated AFTER the setup (default: Navy's first event)
create function tests.u089(p_set text, p_setup text default '', p_event_sql text default $$tests.event_id('Navy', 1)$$) returns text language sql as $f$
  select tests.rb(p_setup, format('tests.st089(%L || quote_literal((%s)::text))', format('update app.team_event set %s where id = ', p_set), p_event_sql)) $f$;
create function tests.ud089(p_set text, p_setup text default '', p_event_sql text default $$tests.event_id('Navy', 1)$$) returns text language sql as $f$
  select tests.rb(p_setup, format('tests.err_detail(%L || quote_literal((%s)::text))', format('update app.team_event set %s where id = ', p_set), p_event_sql)) $f$;
-- one UPDATE of one event with updated_at first set far in the past (the transaction's now() never moves): 'version added/updated_at moved'
create function tests.bump089(p_event uuid, p_set text) returns text language plpgsql as $f$
declare v0 int; v1 int; u timestamptz;
begin
  update app.team_event set updated_at = timestamptz '2020-01-01 00:00+00' where id = p_event;
  select version into v0 from app.team_event where id = p_event;
  execute format('update app.team_event set %s where id = %L', p_set, p_event);
  select version, updated_at into v1, u from app.team_event where id = p_event;
  return (v1 - v0)::text || '/' || (u = now())::text;
end $f$;
create function tests.bp089(p_set text, p_game boolean default false) returns text language sql as $f$
  select tests.rb('', format('tests.bump089(%s, %L)', case when p_game then $$tests.game_id('Navy')$$ else $$tests.event_id('Navy', 1)$$ end, p_set)) $f$;
-- an instant as UTC text, for the clock-change cases ('<null>' when the time does not exist)
create function tests.utc089(p_date text, p_time text) returns text language sql as $f$
  select tests.q(format($q$select to_char(app.org_local_instant(tests.org_id('Chargers'), %L::date, %L::time) at time zone 'UTC', 'YYYY-MM-DD HH24:MI')$q$, p_date, p_time)) $f$;
-- the org-local wall clock of the instant, 'date time' (SC-007)
create function tests.wall089(p_date text, p_time text) returns text language sql as $f$
  select tests.q(format($q$select to_char(app.org_local_instant(tests.org_id('Chargers'), %L::date, %L::time) at time zone 'America/Chicago', 'YYYY-MM-DD HH24:MI')$q$, p_date, p_time)) $f$;

select is(tests.q($$select count(*) from app.team_event$$) || '/' || tests.q($$select count(*) from audit.entry where action like 'team_event.%'$$), '8/7',
  'premise: the 011 world exists (8 events, 7 team_event entries), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Shape (data-model §2.6, §2.8, §2.9, §2.10)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select attname from pg_attribute where attrelid = 'app.team_event'::regclass and attnum > 0 and not attisdropped$$),
  tests.srt('id', 'organization_id', 'season_id', 'team_id', 'add_id', 'kind', 'event_date', 'start_time', 'end_time', 'arrive_time', 'location', 'opponent',
            'home_away', 'notes', 'starts_at', 'ends_at', 'cancelled_at', 'cancelled_by_adult_id', 'cancel_reason', 'cancel_reason_text', 'last_change_at',
            'last_change_was', 'created_by_adult_id', 'created_at', 'updated_by_adult_id', 'updated_at', 'version'),
  '[Key Entity Event, §2.6] team_event holds exactly these 27 columns: no child, guardian or contact column (Principle II)');
select is(tests.qrows($$select attname || ':' || format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'app.team_event'::regclass and attname in
                        ('event_date', 'start_time', 'end_time', 'arrive_time', 'starts_at', 'ends_at', 'kind', 'home_away', 'cancel_reason', 'last_change_was', 'version')$$),
  tests.srt('event_date:date', 'start_time:time(0) without time zone', 'end_time:time(0) without time zone', 'arrive_time:time(0) without time zone',
            'starts_at:timestamp with time zone', 'ends_at:timestamp with time zone', 'kind:app.team_event_kind', 'home_away:app.home_away',
            'cancel_reason:app.event_cancel_reason', 'last_change_was:jsonb', 'version:integer'),
  '[§2.6, R3] the local date and times are the truth (date, time(0)); the instants are timestamptz; the kinds are the new enum types');
select is(tests.qrows($$select attname from pg_attribute where attrelid = 'app.team_event'::regclass and attnum > 0 and not attisdropped and not attnotnull$$),
  tests.srt('arrive_time', 'opponent', 'home_away', 'notes', 'cancelled_at', 'cancelled_by_adult_id', 'cancel_reason', 'cancel_reason_text', 'last_change_at', 'last_change_was'),
  '[§2.6] the nullable columns are exactly Arrive by, the game-only pair, the notes, the cancellation four and the last-change two');
select is(tests.qrows($$select indexname from pg_indexes where schemaname = 'app' and tablename = 'team_event'$$),
  tests.srt('team_event_pkey', 'team_event_by_team', 'team_event_by_season', 'team_event_by_add', 'team_event_locations', 'team_event_id_team_id_key'),
  '[§2.6] the primary key and the four named indexes');
select is(tests.qrows($$select tgname from pg_trigger where tgrelid = 'app.team_event'::regclass and not tgisinternal$$),
  tests.srt('team_event_derive', 'team_event_bump_version', 'team_event_require_audit', 'team_event_touch_posts', 'team_event_touch_posts_delete'),
  '[§2.7] team_event has the derive, version-bump, audit-required and (036) chat-touch triggers, and no others');
select is(tests.q($$select count(*) from pg_trigger where tgrelid = 'app.team_event'::regclass and tgname = 'team_event_require_audit' and tgdeferrable and tginitdeferred$$), '1',
  '[§2.7, Principle IV] the audit-required trigger is a deferrable constraint trigger, initially deferred');
select is(tests.q($$select relrowsecurity::text from pg_class where oid = 'app.team_event'::regclass$$) || '/'
          || tests.qrows($$select policyname from pg_policies where schemaname = 'app' and tablename = 'team_event'$$), 'true/team_event_select',
  '[§2.8, Principle I] row-level security is on, with one SELECT policy and nothing else (coaches and guardians read through definer functions)');
select is(tests.q($$select has_table_privilege('authenticated', 'app.team_event', 'SELECT')::text || has_table_privilege('authenticated', 'app.team_event', 'INSERT')::text
                           || has_table_privilege('authenticated', 'app.team_event', 'UPDATE')::text || has_table_privilege('authenticated', 'app.team_event', 'DELETE')::text
                           || has_table_privilege('api_service', 'app.team_event', 'SELECT')::text || has_table_privilege('anon', 'app.team_event', 'SELECT')::text$$),
  'truefalsefalsefalsefalsefalse', '[§2.8] authenticated may only SELECT; api_service and anon have nothing directly');
select is(tests.q($$select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'audit.entry'::regclass and attname = 'team_event_ids'$$) || '/'
          || tests.q($$select count(*) from pg_indexes where schemaname = 'audit' and indexname = 'audit_entry_by_team_events' and indexdef ~ 'USING gin'$$), 'uuid[]/1',
  '[§2.9, R10] audit.entry gains team_event_ids uuid[] with a GIN index');
select is(tests.q($$select count(*) from unnest(array['team_event.added', 'team_event.changed', 'team_event.cancelled', 'team_event.deleted']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.contype = 'c'
                                    and pg_get_constraintdef(c.oid) like '%''' || a || '''%')$$), '4',
  '[§2.9] the audit action check lists the four team_event actions (beside the roster, registration and older actions)');
select is(tests.q($$select a.attnotnull::text || '/' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                     where a.attrelid = 'app.notice'::regclass and a.attname = 'urgent'$$), 'true/false', '[§2.10, FR-015] notice.urgent is not null and defaults to false');
select is(tests.q($$select (a.attnotnull)::text from pg_attribute a where a.attrelid = 'app.notice'::regclass and a.attname = 'team_event_id'$$) || '/'
          || tests.q($$select count(*) from pg_constraint c where c.conrelid = 'app.notice'::regclass and c.contype = 'f' and c.confrelid = 'app.team_event'::regclass and c.confdeltype = 'n'$$)
          || '/' || tests.q($$select count(*) from pg_indexes where schemaname = 'app' and indexname = 'notice_unread_urgent'$$), 'false/1/1',
  '[§2.10] notice.team_event_id is nullable, references the event on delete set null, and notice_unread_urgent exists');
select is(tests.q($$select count(*) from pg_constraint c where c.conrelid = 'app.team_event'::regclass and c.contype = 'f' and c.confrelid = 'app.team'::regclass and c.confdeltype = 'r'$$), '1',
  '[§2.6] the composite FK to the team (team, season, org) is on delete restrict: a team with events can not be removed from under them');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Every CHECK of §2.6 (23514), each beside a valid control row
-- ---------------------------------------------------------------------------------------------------------
select is(tests.c089('{}'), 'none', 'control: the valid-by-default row inserts, so every 23514 below comes from its one changed column');
select is(tests.c089('{"start_time":"18:00","end_time":"18:00"}') || '/' || tests.c089('{"end_time":"17:00"}'), '23514/23514',
  '[FR-001, §2.6] an end time that is not after the start (equal, or before) is refused: an event never crosses midnight');
select is(tests.c089('{"arrive_time":"18:30"}') || '/' || tests.c089('{"arrive_time":"18:00"}') || '/' || tests.c089('{"arrive_time":"17:15"}'), '23514/none/none',
  '[FR-001] Arrive by after the start is refused; at the start or before is valid');
select is(tests.c089('{"kind":"game","home_away":"home"}') || '/' || tests.c089('{"kind":"game","opponent":"Hawks"}') || '/' || tests.c089('{"kind":"game","opponent":"Hawks","home_away":"away"}'),
  '23514/23514/none', '[FR-001, §2.6] a game needs both an opponent and Home or Away (either alone is refused; both is valid)');
select is(tests.c089('{"opponent":"Hawks"}') || '/' || tests.c089('{"home_away":"home"}'), '23514/23514', '[FR-001, §2.6] a practice has neither an opponent nor Home or Away');
select is(tests.c089(jsonb_build_object('cancelled_at', now())) || '/' || tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal')))
          || '/' || tests.c089(jsonb_build_object('cancelled_by_adult_id', tests.uid('hal'))) || '/' || tests.c089(jsonb_build_object('cancel_reason', 'heat')),
  '23514/23514/23514/23514', '[FR-007, §2.6] cancelled_at, cancelled_by and the reason come together: any one or two alone is refused');
select is(tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'heat')), 'none',
  'control: a cancelled row with all three is valid');
select is(tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'other')) || '/'
          || tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'heat', 'cancel_reason_text', 'Too hot'))
          || '/' || tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'other', 'cancel_reason_text', 'Field flooded')),
  '23514/23514/none', '[FR-005, §2.6] the typed reason belongs to Other and only to Other: Other without text and another reason with text are refused');
select is(tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'other', 'cancel_reason_text', repeat('x', 61))) || '/'
          || tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'other', 'cancel_reason_text', repeat('x', 60))) || '/'
          || tests.c089(jsonb_build_object('cancelled_at', now(), 'cancelled_by_adult_id', tests.uid('hal'), 'cancel_reason', 'other', 'cancel_reason_text', '')),
  '23514/none/23514', '[Edge Cases: free text] the typed reason is 1 to 60 characters');
select is(tests.c089(jsonb_build_object('last_change_at', now())) || '/' || tests.c089(jsonb_build_object('last_change_was', '{"startTime":"17:00"}'::jsonb)) || '/'
          || tests.c089(jsonb_build_object('last_change_at', now(), 'last_change_was', '{"startTime":"17:00"}'::jsonb)),
  '23514/23514/none', '[R9, §2.6] last_change_at and last_change_was come together (one alone is refused)');
select is(tests.c089(jsonb_build_object('last_change_at', now(), 'last_change_was', '{"opponent":"Hawks"}'::jsonb)) || '/'
          || tests.c089(jsonb_build_object('last_change_at', now(), 'last_change_was', '{"notes":"x"}'::jsonb)) || '/'
          || tests.c089(jsonb_build_object('last_change_at', now(), 'last_change_was', '{}'::jsonb)) || '/'
          || tests.c089(jsonb_build_object('last_change_at', now(), 'last_change_was', '[]'::jsonb)) || '/'
          || tests.c089(jsonb_build_object('last_change_at', now(), 'last_change_was', '{"date":"2027-09-11","arriveTime":null,"location":"Tivy HS"}'::jsonb)),
  '23514/23514/23514/23514/none', '[R9, §2.6] the Changed mark holds a non-empty object whose keys are only date, startTime, endTime, arriveTime and location (opponent and notes are not "was" values)');
select is(tests.c089('{"location":""}') || '/' || tests.c089('{"location":"   "}') || '/' || tests.c089('{"location":" Park"}') || '/' || tests.c089('{"location":"Park "}')
          || '/' || tests.c089(jsonb_build_object('location', repeat('x', 121))) || '/' || tests.c089(jsonb_build_object('location', repeat('x', 120))),
  '23514/23514/23514/23514/23514/none', '[FR-001, Edge Cases] the location is trimmed and 1 to 120 characters (empty, blank, untrimmed and 121 refused; 120 valid)');
select is(tests.c089(jsonb_build_object('kind', 'game', 'home_away', 'home', 'opponent', '')) || '/' || tests.c089(jsonb_build_object('kind', 'game', 'home_away', 'home', 'opponent', repeat('x', 61)))
          || '/' || tests.c089(jsonb_build_object('kind', 'game', 'home_away', 'home', 'opponent', ' Hawks')) || '/' || tests.c089(jsonb_build_object('kind', 'game', 'home_away', 'home', 'opponent', repeat('x', 60))),
  '23514/23514/23514/none', '[FR-001, Edge Cases] the opponent is trimmed and 1 to 60 characters');
select is(tests.c089('{"notes":""}') || '/' || tests.c089('{"notes":" n"}') || '/' || tests.c089(jsonb_build_object('notes', repeat('x', 501))) || '/' || tests.c089(jsonb_build_object('notes', repeat('x', 500))),
  '23514/23514/23514/none', '[Edge Cases] notes are null or trimmed and 1 to 500 characters (the empty string is refused; null is the empty note)');
select is(tests.c089('{"start_time":"18:00:30","end_time":"19:30:00"}') || '/' || tests.c089('{"arrive_time":"17:30:15"}') || '/' || tests.c089('{"start_time":"18:00:00","end_time":"19:30:45"}'),
  '23514/23514/23514', '[§2.6] start, end and Arrive by are whole minutes');
select is(tests.c089('{"version":0}') || '/' || tests.c089('{"version":2}'), '23514/none', '[ADR 0014, §2.6] version is at least 1');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The derive trigger: immutable columns (SM009), the season's dates, archived season and team
-- ---------------------------------------------------------------------------------------------------------
select is(tests.u089($$location = 'Elsewhere'$$), 'none', 'control: an ordinary update of a to-come event is accepted (every refusal below is about the changed column)');
select is(tests.u089($$id = gen_random_uuid()$$) || '/' || tests.u089($$organization_id = tests.org_id('Mustangs')$$) || '/' || tests.u089($$season_id = tests.season_id('Chargers', 'Fall 2027')$$)
          || '/' || tests.u089($$team_id = tests.tm('Gold')$$), 'SM009/SM009/SM009/SM009',
  '[§2.7 (1)] the keys never move: id, organization, season and team are immutable (SM009, whatever the FKs would say)');
select is(tests.u089($$add_id = gen_random_uuid()$$) || '/' || tests.u089($$created_by_adult_id = tests.uid('ida')$$) || '/' || tests.u089($$created_at = created_at - interval '1 day'$$),
  'SM009/SM009/SM009', '[§2.7 (1)] add_id, created_by and created_at are immutable too');
select is(tests.u089($$kind = 'game'$$, '', $$tests.event_id('Navy', 1)$$) || '/' || tests.u089($$kind = 'practice'$$, '', $$tests.game_id('Navy')$$), 'SM009/SM009',
  '[FR-001, US3-AS2] an event''s kind never changes, in either direction (SM009 before the CHECK on opponent could speak)');
select is(tests.ud089($$event_date = (select s.start_date - 1 from app.season s where s.id = tests.season_id('Chargers', 'Reg Fall'))$$) || '/'
          || tests.ud089($$event_date = (select s.end_date + 1 from app.season s where s.id = tests.season_id('Chargers', 'Reg Fall'))$$),
  'SM009:date:outside_season/SM009:date:outside_season', '[FR-002, US1-AS6] a date the day before the season starts or the day after it ends is refused with detail date:outside_season');
select is(tests.u089($$event_date = (select s.start_date from app.season s where s.id = tests.season_id('Chargers', 'Reg Fall'))$$) || '/'
          || tests.u089($$event_date = (select s.end_date from app.season s where s.id = tests.season_id('Chargers', 'Reg Fall'))$$), 'none/none',
  '[FR-002] the first and the last day of the season are inside it (both ends included)');
select is(tests.d089(jsonb_build_object('event_date', (select s.end_date + 1 from app.season s where s.id = tests.season_id('Chargers', 'Reg Fall')))), 'SM009:date:outside_season',
  '[FR-002] the same rule on INSERT');
select is(tests.u089($$location = 'Archived season'$$, $$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$) || '/'
          || tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                      $$tests.st089(tests.raw_event('Navy'))$$), 'SM026/SM026',
  '[US1-AS7, US6-AS4, §2.7 (2)] an event of an archived season can be neither changed nor added (SM026), though archiving the season with events to come is allowed');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_team(tests.org_id('Chargers'), tests.tm('White'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th White'))$$,
                   $$tests.st089(tests.raw_event('White'))$$) || '/' || tests.c089('{}', 'White'), 'SM030/none',
  '[US1-AS7, §2.7 (2)] an event can not be added to an archived team (SM030); the same row on the same team before it was archived is valid');
select is(tests.u089($$location = 'Cancelled row'$$, '', $$tests.event_id('Navy', 2)$$) || '/' || tests.u089($$notes = 'Cancelled row'$$, '', $$tests.event_id('Navy', 2)$$)
          || '/' || tests.u089($$location = 'Cancelled row'$$, '', $$tests.event_id('Navy', 1)$$), 'SM050/SM050/none',
  '[US3-AS4, §2.7 (1)] a cancelled event (Navy''s second event, cancelled by luis) is frozen: no change at all, not even its notes (SM050); the event before it is open');
select is(tests.u089($$location = 'Ended row'$$, $$select tests.past_event('Navy')$$) || '/' || tests.u089($$notes = 'Ended row'$$, $$select tests.past_event('Navy')$$),
  'SM049/SM049', '[US3-AS7, FR-005, §2.7 (1)] an event that has ended is frozen (SM049): tests.past_event is two days ago, 17:00-18:00');
-- ---------------------------------------------------------------------------------------------------------
-- 4. The derived instants and the clock (R3, R4; SC-007)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) filter (where (e.starts_at at time zone 'America/Chicago')::time <> e.start_time or (e.ends_at at time zone 'America/Chicago')::time <> e.end_time
                                                  or (e.starts_at at time zone 'America/Chicago')::date <> e.event_date or (e.ends_at at time zone 'America/Chicago')::date <> e.event_date)
                           || '/' || count(*) from app.team_event e$$), '0/8',
  '[R3, FR-002] every event''s starts_at and ends_at read as its own local date and times in America/Chicago (the wall time is the truth; the instants are derived)');
select is(tests.rb($$update app.team_event set start_time = '17:00' where id = tests.event_id('Navy', 1)$$,
                   $$tests.q('select to_char(starts_at at time zone ''America/Chicago'', ''HH24:MI'') from app.team_event where id = tests.event_id(''Navy'', 1)')$$), '17:00',
  '[R3, §2.7 (3)] the instants are recomputed on any update: moving the start to 17:00 moves starts_at');
select is(tests.d089('{"event_date":"2027-03-14","start_time":"02:30","end_time":"03:30"}', $$update app.season set start_date = date '2027-03-01', end_date = date '2027-12-31' where id = tests.season_id('Chargers', 'Reg Fall')$$),
  'SM009:startTime:nonexistent', '[FR-002, Edge Cases: the clock change, §2.7 (3)] a start in the hour the clocks skip (02:30 on Sun, Mar 14, 2027) is refused with detail startTime:nonexistent');
select is(tests.d089('{"event_date":"2027-03-14","start_time":"03:00","end_time":"04:00","arrive_time":"02:15"}', $$update app.season set start_date = date '2027-03-01', end_date = date '2027-12-31' where id = tests.season_id('Chargers', 'Reg Fall')$$) || '/'
          || tests.d089('{"event_date":"2027-03-14","start_time":"01:00","end_time":"02:30"}', $$update app.season set start_date = date '2027-03-01', end_date = date '2027-12-31' where id = tests.season_id('Chargers', 'Reg Fall')$$),
  'SM009:arriveTime:nonexistent/SM009:endTime:nonexistent', '[FR-002, §2.7 (3)] an Arrive by or an end in that hour is refused too, naming its own field');
select is(tests.d089('{"event_date":"2027-03-14","start_time":"03:00","end_time":"04:00"}', $$update app.season set start_date = date '2027-03-01', end_date = date '2027-12-31' where id = tests.season_id('Chargers', 'Reg Fall')$$) || '/'
          || tests.d089('{"event_date":"2027-11-07","start_time":"01:30","end_time":"01:45"}', $$update app.season set start_date = date '2027-03-01', end_date = date '2027-12-31' where id = tests.season_id('Chargers', 'Reg Fall')$$),
  'none/none', 'control: 03:00 on the same Sunday is valid, and 01:30 in the autumn repeated hour (Nov 7, 2027) is valid (it means the first one)');
select is(tests.utc089('2027-03-14', '01:59') || '/' || tests.utc089('2027-03-14', '03:00'), '2027-03-14 07:59/2027-03-14 08:00',
  '[R4, Edge Cases] spring 2027: 01:59 is CST (UTC-6, 07:59 UTC) and 03:00 is CDT (UTC-5, 08:00 UTC): the two sides of the gap are one minute apart');
select is(tests.utc089('2027-03-14', '02:00') || '/' || tests.utc089('2027-03-14', '02:30') || '/' || tests.utc089('2027-03-14', '02:59'), '<null>/<null>/<null>',
  '[R4, FR-002] 02:00, 02:30 and 02:59 on Mar 14, 2027 do not exist: org_local_instant returns null (the command raises SM009 <field>:nonexistent)');
select is(tests.utc089('2027-11-07', '00:59') || '/' || tests.utc089('2027-11-07', '01:00') || '/' || tests.utc089('2027-11-07', '01:59') || '/' || tests.utc089('2027-11-07', '02:00'),
  '2027-11-07 05:59/2027-11-07 06:00/2027-11-07 06:59/2027-11-07 08:00', '[R4] autumn 2027: 00:59 and the whole repeated hour 01:00-01:59 read as CDT (UTC-5: 05:59, 06:00, 06:59 UTC); 02:00 is CST (UTC-6: 08:00 UTC)');
select is(tests.utc089('2027-11-07', '01:30'), '2027-11-07 06:30',
  '[R4, Edge Cases] 01:30 on Nov 7, 2027 means the FIRST 01:30, the -05:00 reading (06:30 UTC), not the second (07:30 UTC)');
select is(tests.utc089('2027-11-04', '18:00') || '/' || tests.utc089('2027-11-11', '18:00'), '2027-11-04 23:00/2027-11-12 00:00',
  '[SC-007] 6:00 PM on Thu, Nov 4 is 23:00 UTC (CDT) and on Thu, Nov 11 is 00:00 UTC the next day (CST): one hour apart in UTC across the Nov 7 clock change');
select is(tests.wall089('2027-11-04', '18:00') || '/' || tests.wall089('2027-11-11', '18:00'), '2027-11-04 18:00/2027-11-11 18:00',
  '[SC-007] ... and both read 18:00 on the org''s wall clock: a 6:00 PM practice stays 6:00 PM');
select is(tests.utc089('2027-09-07', '18:00'), '2027-09-07 23:00', 'control: an ordinary September day: 18:00 CDT is 23:00 UTC');
select is(tests.q($$select count(*) filter (where has_function_privilege(r.rolname, 'app.org_local_instant(uuid, date, time)', 'EXECUTE')) from (values ('authenticated'), ('anon'), ('api_service'), ('service_role'), ('sm_operator')) r(rolname)$$), '0',
  '[§3.6] org_local_instant is granted to no role (the commands and the trigger call it as owner)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The version bump: a tracked column bumps the version and updated_at, nothing else does (§2.7)
--    '<versions added>/<updated_at moved to now()>'; updated_at is first set to 2020 because now() never moves inside one transaction.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.bp089($$event_date = event_date + 1$$), '1/true', '[ADR 0014, §2.7] event_date bumps the version and updated_at');
select is(tests.bp089($$start_time = '17:00'$$), '1/true', '[§2.7] start_time bumps');
select is(tests.bp089($$end_time = '20:00'$$), '1/true', '[§2.7] end_time bumps');
select is(tests.bp089($$arrive_time = '17:30'$$), '1/true', '[§2.7] arrive_time bumps');
select is(tests.bp089($$location = 'Somewhere else'$$), '1/true', '[§2.7] location bumps');
select is(tests.bp089($$notes = 'Bring water'$$), '1/true', '[FR-014, §2.7] notes bump the version too (a notes-only change still conflicts with a stale save), though it tells no one');
select is(tests.bp089($$opponent = 'Comfort Bobcats'$$, true), '1/true', '[§2.7] opponent bumps (Navy''s game)');
select is(tests.bp089($$home_away = 'away'$$, true), '1/true', '[§2.7] home_away bumps (Navy''s game)');
select is(tests.bp089($$cancelled_at = now(), cancelled_by_adult_id = tests.uid('hal'), cancel_reason = 'heat'$$), '1/true', '[§2.7] cancelled_at bumps');
select is(tests.bp089($$updated_by_adult_id = tests.uid('ida')$$), '0/false', '[§2.7] a new updated_by alone is not a change: no bump, updated_at stays');
select is(tests.bp089($$last_change_at = now(), last_change_was = '{"startTime":"17:00"}'::jsonb$$), '0/false',
  '[§2.7] last_change_at and last_change_was alone are not a change either (the command sets them with the field they describe)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. What the event leaves behind (R6, §2.6, §2.10)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.st089(%L)', format('delete from app.team where id = %L', tests.tm('Gold')))) || '/'
          || tests.rb('', format('tests.st089(%L)', format('delete from app.team where id = %L', tests.tm('White')))), '23503/none',
  '[§2.6] a team that has an event can not be deleted underneath it (23503, on delete restrict); the team with no events can (control)');
select is(tests.q($$select (count(*) >= 3)::text from app.notice where team_event_id = tests.game_id('Gold')$$), 'true',
  'premise: Gold''s game is referenced by its notices (the add and the change), so the delete check below is not vacuous');
select is(tests.rb($$delete from app.team_event where id = tests.game_id('Gold')$$,
                   $$tests.q('select count(*) || ''/'' || count(*) filter (where team_event_id is not null) from app.notice where team_id = tests.tm(''Gold'') and kind::text like ''%schedule\_event\_%''')$$),
  '6/0', '[R6, §2.10] deleting an event keeps its notices (they still read as sent) and sets their event to null: 6 notices, none pointing at it');
select is(tests.q($$select count(*) from audit.entry where action like 'team_event.%' and team_event_ids is null$$), '0',
  '[§2.9] every team_event entry carries the ids of the events it is about (History is found from them)');

select * from finish();
rollback;
