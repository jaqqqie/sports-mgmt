-- 081_commands_registration.sql  (009 T010, tests-first; FR-001, FR-002, FR-008, FR-009, FR-014, FR-015(see 065), FR-017, FR-018, US1-AS1/6/9, US2-AS4/5/6, US3-AS1..AS6)
-- Every command's rules and refusals (data-model §3.2-§3.4): window commands, register_child (with replay), withdraw_registration, place_registration,
-- remove_registration; and the state machine around the clock. Dates are moved with owner UPDATEs inside tests.rb blocks (rolled back), because the commands
-- read now() and org_today(org) and take no p_at: "today" is whatever the clock says, every date below is relative to it. app.registration_state is
-- internal (not granted): it is called as the owner with an explicit p_at, at fixed instants (section 1).
-- Order of refusals (data-model §3.2-§3.4):
--   window commands: SM001/SM016 (permission) -> SM023 (season not in org) -> SM026 (archived) -> SM022 (version) -> command rules
--   registration commands: SM001/SM016 -> SM023 (no such registration in the org) -> SM009 (null version) -> SM022 -> SM023 (not active) -> command rules
--   register_child: SM008 -> SM009 (null/invalid input) -> SM001 (code) -> replay -> SM040 (state) -> SM001 (not my child) -> SM041 -> SM023 divisionId
-- World: seed_world + seed_office + seed_leagues + seed_registrations (helpers-009.sql); rows as listed there.
begin;
select plan(132);

select tests.seed_all_009();

-- SQL builders (text) for the commands; every date is relative to org today (America/Chicago)
create function tests.td081(p_days int) returns text language sql as $f$ select format('((now() at time zone ''America/Chicago'')::date + %s)', p_days) $f$;
create function tests.open081(p_org text, p_ver text, p_close text default 'null', p_code text default 'fresh', p_season text default 'Reg Fall') returns text language sql as $f$
  select format('select app.open_registration(tests.org_id(%L), tests.season_id(%L, %L), %s, %s, %L)', p_org, p_org, p_season, p_ver, p_close, tests.code(p_code)) $f$;
create function tests.close081(p_org text, p_ver text) returns text language sql as $f$
  select format('select app.close_registration(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), %s)', p_org, p_org, p_ver) $f$;
create function tests.date081(p_org text, p_ver text, p_date text) returns text language sql as $f$
  select format('select app.set_registration_close_date(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), %s, %s)', p_org, p_org, p_ver, p_date) $f$;
create function tests.reg081(p_id text, p_org text, p_child text, p_grade text, p_div text default 'null', p_wording text default 'registration.sharing.v1', p_code text default null) returns text language sql as $f$
  select format('select registration_id::text || ''/'' || replayed::text from app.register_child(%s, %s, tests.child_id(%L), %s, %s, %s)',
    case when p_id = 'null' then 'null::uuid' else format('tests.uid(%L)', 'r081:' || p_id) end,
    coalesce(p_code, format('tests.code(%L)', p_org)), p_child, case when p_grade = 'null' then 'null::app.school_grade' else quote_literal(p_grade) || '::app.school_grade' end,
    p_div, case when p_wording = 'null' then 'null::text' else quote_literal(p_wording) end) $f$;
create function tests.wd081(p_child text, p_org text, p_status text default 'active') returns text language sql as $f$
  select format('select app.withdraw_registration(tests.registration_id(%L, %L, ''Reg Fall'', %L))', p_child, p_org, p_status) $f$;
create function tests.place081(p_child text, p_org text, p_ver text, p_div text, p_status text default 'active', p_divorg text default null) returns text language sql as $f$
  select format('select app.place_registration(tests.org_id(%L), tests.registration_id(%L, %L, ''Reg Fall'', %L), %s, %s)', p_org, p_child, p_org, p_status, p_ver,
    case when p_div = 'null' then 'null::uuid' else format('tests.division_id(%L, ''Reg Fall'', %L)', coalesce(p_divorg, p_org), p_div) end) $f$;
create function tests.rm081(p_child text, p_org text, p_ver text, p_status text default 'active') returns text language sql as $f$
  select format('select app.remove_registration(tests.org_id(%L), tests.registration_id(%L, %L, ''Reg Fall'', %L), %s)', p_org, p_child, p_org, p_status, p_ver) $f$;
-- the stored row of a child's registration, as text
create function tests.row081(p_child text, p_org text, p_cols text, p_status text default 'active') returns text language sql as $f$
  select format('select %s from app.season_registration where id = tests.registration_id(%L, %L, ''Reg Fall'', %L)', p_cols, p_child, p_org, p_status) $f$;
create function tests.win081(p_org text, p_cols text) returns text language sql as $f$
  select format('select %s from app.registration_window where season_id = tests.season_id(%L, ''Reg Fall'')', p_cols, p_org) $f$;
create function tests.season081(p_org text, p_set text) returns text language sql as $f$
  select format('update app.season set %s where id = tests.season_id(%L, ''Reg Fall'')', p_set, p_org) $f$;
create function tests.win_upd081(p_org text, p_set text) returns text language sql as $f$
  select format('update app.registration_window set %s where season_id = tests.season_id(%L, ''Reg Fall'')', p_set, p_org) $f$;

select is(tests.q($$select count(*) from app.registration_window$$) || '/' || tests.q($$select count(*) from app.season_registration where status = 'active'$$), '3/5',
  'premise: the 009 world exists (3 windows, 5 active registrations)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. The state machine at fixed instants (data-model §3.1, research R8): app.registration_state(season, window, at)
-- ---------------------------------------------------------------------------------------------------------
-- Chargers 'Reg Fall': start today+60, end today+150, close date today+30. America/Chicago: the close date's last moment is 23:59:59.999 local.
create function tests.st081(p_org text, p_at text) returns text language sql as $f$
  select tests.q(format($q$select app.registration_state(s, w, %L::timestamptz) from app.season s left join app.registration_window w on w.season_id = s.id
                           where s.id = tests.season_id(%L, 'Reg Fall')$q$, p_at, p_org)) $f$;
create function tests.chi081(p_days int, p_time text) returns text language sql as $f$   -- an instant: org today + p_days at a Chicago local time
  select (((now() at time zone 'America/Chicago')::date + p_days)::text || ' ' || p_time || ' America/Chicago') $f$;
select is(tests.st081('Rams', tests.chi081(0, '12:00')), 'not_opened', '[FR-002, data-model §3.1] no window row: not_opened');
select is(tests.st081('Chargers', tests.chi081(0, '12:00')), 'open', '[FR-001] an open window before its close date: open');
select is(tests.st081('Chargers', tests.chi081(30, '00:00')), 'open', '[FR-002] the close date''s first moment: still open');
select is(tests.st081('Chargers', tests.chi081(30, '23:59:59')), 'open', '[FR-002, ADR 0013] the close date''s last second (America/Chicago): still open ("end of that day")');
select is(tests.st081('Chargers', tests.chi081(31, '00:00:00')), 'closed_date', '[FR-002] the next local midnight: closed_date (the window row still says open)');
select is(tests.st081('Chargers', tests.chi081(100, '12:00')), 'closed_date', '[FR-002] long after: closed_date');
select is(tests.st081('Chargers', tests.chi081(150, '23:59:59')), 'closed_date', '[FR-002] the season''s end date: the close date passed first, so closed_date (ended needs org today > end date)');
select is(tests.st081('Chargers', tests.chi081(151, '00:00:00')), 'ended', '[FR-002] the day after the season ends: ended wins over closed_date');
select is(tests.st081('Mustangs', tests.chi081(150, '23:59:59')), 'open', '[FR-002] no close date: open through the season''s last day');
select is(tests.st081('Mustangs', tests.chi081(151, '00:00:00')), 'ended', '[FR-002] ... and ended the day after (the season ends)');
select is(tests.rb(tests.win_upd081('Mustangs', $$status = 'closed', closed_by_adult_id = tests.uid('dana'), closed_at = now(), closed_reason = 'admin'$$), 'tests.st081(''Mustangs'', ' || quote_literal(tests.chi081(0, '12:00')) || ')'),
  'closed', '[FR-002] an admin close: closed');
select is(tests.rb($$select tests.authenticate_as_adult('pia'); select app.archive_season(tests.org_id('Wimberley'), tests.season_id('Wimberley', 'Reg Fall'), tests.season_version('Wimberley', 'Reg Fall'))$$,
                   'tests.st081(''Wimberley'', ' || quote_literal(tests.chi081(0, '12:00')) || ')'), 'archived', '[FR-002] an archived season: archived (and the stored close is recorded, see 064)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. open_registration (data-model §3.2): rules, refusals, the version returned
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.q_as(''ida'', ' || quote_literal(tests.open081('Rams', 'null')) || ')'), '1', '[FR-001] the first open creates the window and returns its version 1');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); $$ || tests.open081('Rams', 'null', 'null', 'rams'),
  'tests.q($$select status::text || ''/'' || (close_date is null)::text || ''/'' || (code = tests.code(''rams''))::text || ''/'' || (closed_at is null)::text || ''/'' || version::text from app.registration_window where season_id = tests.season_id(''Rams'', ''Reg Fall'')$$)'),
  'open/true/true/true/1', '[FR-001] opened: status open, no close date, the code given, version 1');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); $$ || tests.open081('Rams', 'null', tests.td081(40)), 'tests.q($$select (close_date = ' || tests.td081(40) || ')::text from app.registration_window where season_id = tests.season_id(''Rams'', ''Reg Fall'')$$)'),
  'true', '[US1-AS1] opened with a close date');
select is(tests.err_detail_as('hal', tests.open081('Chargers', '1')), 'SM009:already_open', '[data-model §3.2] opening an open registration: SM009, detail already_open (the app maps it to 422 state)');
select is(tests.rb('', 'tests.err_detail_as(''hal'', ' || quote_literal(tests.open081('Chargers', '1', tests.td081(40))) || ')'), 'SM009:already_open', '[data-model §3.2] ... even with a new close date (use set_registration_close_date)');
select is(tests.err_as('hal', tests.open081('Chargers', '5')), 'SM022', '[ADR 0014] a stale version: SM022');
select is(tests.err_as('hal', tests.open081('Chargers', 'null')), 'SM022', '[ADR 0014] "I saw no window" while one exists: SM022');
select is(tests.err_as('ida', tests.open081('Rams', '1')), 'SM022', '[ADR 0014] a version while no window exists: SM022');
select is(tests.err_detail_as('ida', tests.open081('Rams', 'null', tests.td081(-1))), 'SM009:closeDate', '[data-model §3.2] a close date before org today: SM009, detail closeDate (422 fields.closeDate)');
select is(tests.err_detail_as('ida', tests.open081('Rams', 'null', tests.td081(151))), 'SM009:closeDate', '[FR-001] a close date after the season''s end date: SM009 closeDate');
select is(tests.rb('', 'tests.err_as(''ida'', ' || quote_literal(tests.open081('Rams', 'null', tests.td081(150))) || ')'), 'none', '[FR-001] a close date ON the season''s end date: allowed (on or before)');
select is(tests.rb('', 'tests.err_as(''ida'', ' || quote_literal(tests.open081('Rams', 'null', tests.td081(0))) || ')'), 'none', '[FR-001] a close date of today: allowed (not before org today)');
select is(tests.err_as('ida', $$select app.open_registration(tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), null, null, 'short')$$), 'SM009', '[data-model §3.2] the first open needs a code in the 22-character form: SM009');
select is(tests.err_as('ida', $$select app.open_registration(tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), null, null, null)$$), 'SM009', '[data-model §3.2] ... and not a null code');
select is(tests.err_as('ida', $$select app.open_registration(tests.org_id('Rams'), tests.season_id('Chargers', 'Reg Fall'), null, null, 'x')$$), 'SM023', '[FR-021] a season of another org: SM023');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.create_season(tests.org_id('Rams'), tests.uid('s081e'), 'Empty 081', 'cheer', $$ || tests.td081(60) || $$, $$ || tests.td081(100) || $$, $$ || tests.td081(90) || $$, null)$$,
  'split_part(tests.err_detail_as(''ida'', $$select app.open_registration(tests.org_id(''Rams''), tests.uid(''s081e''), null, null, tests.code(''e''))$$), '':'', 1)'), 'SM043',
  '[spec: A season with no divisions] opening registration for a season with no division: SM043 no_divisions');
select is(tests.rb(tests.season081('Rams', 'start_date = ' || tests.td081(-20) || ', end_date = ' || tests.td081(-1)), 'tests.err_as(''ida'', ' || quote_literal(tests.open081('Rams', 'null')) || ')'), 'SM044',
  '[FR-002] a season that has ended cannot be opened: SM044 season_ended');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.archive_season(tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), tests.season_version('Rams', 'Reg Fall'))$$,
                   'tests.err_as(''ida'', ' || quote_literal(tests.open081('Rams', 'null')) || ')'), 'SM026', '[FR-002] an archived season: SM026 season_archived');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   'tests.err_as(''hal'', ' || quote_literal(tests.open081('Chargers', '9')) || ')'), 'SM026', '[data-model §3.2] archived beats a stale version: SM026 first (the order of refusals)');
-- reopen
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.err_as(''hal'', ' || quote_literal(tests.open081('Chargers', '2')) || ')'), 'none',
  '[US3-AS5] "An admin can open it again": an admin-closed window reopens');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1') || $$; $$ || tests.open081('Chargers', '2', tests.td081(45), 'other'),
  'tests.q(' || quote_literal(tests.win081('Chargers', $$status::text || '/' || (closed_by_adult_id is null)::text || '/' || (closed_at is null)::text || '/' || (closed_reason is null)::text || '/' || (close_date = $$ || tests.td081(45) || $$)::text || '/' || (code = tests.code('Chargers'))::text || '/' || version::text$$)) || ')'),
  'open/true/true/true/true/true/3', '[FR-001, US3-AS5] reopened: open, the closed columns cleared, the new close date, THE SAME LINK (the later code is ignored), version 3 (close +1, open +1)');
select is(tests.rb($$update app.registration_window set close_date = $$ || tests.td081(-1) || $$ where season_id = tests.season_id('Chargers', 'Reg Fall')$$,
                   'tests.q_as(''hal'', ' || quote_literal(tests.open081('Chargers', '2', 'null')) || ')'), '3',
  '[data-model §3.2] a window whose close date has passed (status still open) may be opened again with a new date: the command writes (version 2 -> 3: the date moved from the past to none)');
select is(tests.rb($$update app.registration_window set close_date = $$ || tests.td081(-1) || $$ where season_id = tests.season_id('Chargers', 'Reg Fall')$$,
                   'tests.q_as(''hal'', ' || quote_literal(tests.open081('Chargers', '2', tests.td081(20))) || ')'), '3', '[FR-001] ... likewise with a future date');

-- ---------------------------------------------------------------------------------------------------------
-- 3. close_registration and set_registration_close_date (data-model §3.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.close081('Chargers', '1')) || ')'), '2', '[US3-AS5] closing returns the new version (2)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.q(' || quote_literal(tests.win081('Chargers', $$status::text || '/' || closed_reason || '/' || (closed_by_adult_id = tests.uid('hal'))::text || '/' || (closed_at is not null)::text || '/' || (close_date is not null)::text$$)) || ')'),
  'closed/admin/true/true/true', '[US3-AS5] closed by hal, reason admin, at a time; the close date is kept');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.q_as(''hal'', ' || quote_literal(tests.close081('Chargers', '2')) || ')'), '2',
  '[data-model §3.2] closing a closed window is a no-op: it returns the version and writes nothing');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.q(' || quote_literal(tests.win081('Chargers', 'version::text')) || ')'), '2', '[data-model §3.2] ... the version did not move on the no-op');
select is(tests.rb(tests.win_upd081('Chargers', 'close_date = ' || tests.td081(-1)), 'tests.q_as(''hal'', ' || quote_literal(tests.close081('Chargers', '2')) || ')'), '2',
  '[data-model §3.2] state closed_date (the date passed, status still open; the update above made it version 2) is "not open": closing is a no-op, the version is returned unchanged');
select is(tests.err_as('ida', tests.close081('Rams', 'null')), 'SM009', '[data-model §3.2] closing when no window exists: SM009 (and the app only shows Close when open)');
select is(tests.err_as('hal', tests.close081('Chargers', '4')), 'SM022', '[ADR 0014] a stale version: SM022');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   'tests.err_as(''hal'', ' || quote_literal(tests.close081('Chargers', '1')) || ')'), 'SM026', '[FR-002] an archived season: SM026');

select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.date081('Chargers', '1', tests.td081(40))) || ')'), '2', '[US3-AS6] changing the close date returns the new version');
select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.date081('Chargers', '1', 'null')) || ')'), '2', '[US3-AS6] removing the close date (null) is a change too');
select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.date081('Chargers', '1', tests.td081(30))) || ')'), '1', '[data-model §3.2] the same date: no-op, the version is returned unchanged');
select is(tests.err_detail_as('hal', tests.date081('Chargers', '1', tests.td081(-1))), 'SM009:closeDate', '[US3-AS6] a date before org today: SM009 closeDate');
select is(tests.err_detail_as('hal', tests.date081('Chargers', '1', tests.td081(151))), 'SM009:closeDate', '[FR-001] a date after the season''s end date: SM009 closeDate');
select is(tests.rb('', 'tests.err_as(''hal'', ' || quote_literal(tests.date081('Chargers', '1', tests.td081(150))) || ')'), 'none', '[FR-001] on the end date: allowed');
select is(tests.err_as('hal', tests.date081('Chargers', '2', tests.td081(40))), 'SM022', '[ADR 0014] a stale version: SM022');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.err_as(''hal'', ' || quote_literal(tests.date081('Chargers', '2', tests.td081(40))) || ')'), 'SM040',
  '[data-model §3.2] changing the date of a closed registration: SM040 registration_closed');
select is(tests.rb(tests.win_upd081('Chargers', 'close_date = ' || tests.td081(-1)), 'tests.err_as(''hal'', ' || quote_literal(tests.date081('Chargers', '2', tests.td081(40))) || ')'), 'SM040',
  '[data-model §3.2] ... and of one whose date has passed (closed_date): SM040 (open it again with a new date instead)');
select is(tests.err_as('ida', tests.date081('Rams', '1', 'null')), 'SM022', '[ADR 0014] a window that does not exist: the version check refuses first');

-- ---------------------------------------------------------------------------------------------------------
-- 4. register_child (data-model §3.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.q_as(''alice'', ' || quote_literal(tests.reg081('a', 'Mustangs', 'C2', '1', 'tests.division_id(''Mustangs'', ''Reg Fall'', ''8U'')')) || ')'), (select tests.uid('r081:a')::text || '/false'),
  '[US1-AS6] registering returns the client-made id and replayed = false');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'tests.division_id(''Mustangs'', ''Reg Fall'', ''8U'')'),
                   'tests.q(' || quote_literal(tests.row081('C2', 'Mustangs', $$status::text || '/' || grade::text || '/' || (registered_by_adult_id = tests.uid('alice'))::text || '/' || sharing_wording_version || '/' || version::text || '/' || (division_id = tests.division_id('Mustangs', 'Reg Fall', '8U'))::text || '/' || (organization_id = tests.org_id('Mustangs'))::text || '/' || (ended_at is null)::text$$)) || ')'),
  'active/1/true/registration.sharing.v1/1/true/true/true', '[FR-008] saved: active, the grade, who registered, the wording version, version 1, the division, the org');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.q(' || quote_literal(tests.row081('C2', 'Mustangs', '(division_id is null)::text')) || ')'), 'true',
  '[FR-006] "Not sure: let the org choose" saves no division: Needs a division');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.q_as(''alice'', ' || quote_literal(tests.reg081('a', 'Mustangs', 'C2', '1', 'null')) || ')'), (select tests.uid('r081:a')::text || '/true'),
  '[ADR 0014] the same id, child, season and adult again: a replay, replayed = true');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'),
                   'tests.q(' || quote_literal($$select count(*) from app.season_registration where child_id = tests.child_id('C2')$$) || ')'), '2', '[ADR 0014] ... and a replay writes nothing (C2 keeps Chargers'' row and this one)');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.audit_delta_as(''alice'', ' || quote_literal(tests.reg081('a', 'Mustangs', 'C2', '1', 'null')) || ')'), '0/0/-',
  '[ADR 0014] ... no audit entry and no notice on a replay');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('a', 'Mustangs', 'C1', '1', 'null')) || ')'), 'SM009',
  '[ADR 0014] the same id for another child: SM009');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('a', 'Wimberley', 'C2', '1', 'null')) || ')'), 'SM009',
  '[ADR 0014] the same id for another season: SM009');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.err_as(''bob'', ' || quote_literal(tests.reg081('a', 'Mustangs', 'C2', '1', 'null')) || ')'), 'SM009',
  '[data-model §3.3 step 3] bob (no guardian of C2) with that id: SM009, never a replay of someone else''s registration');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); $$ || tests.reg081('a', 'Mustangs', 'C2', '1', 'null'), 'tests.err_as(''olga'', ' || quote_literal(tests.reg081('a', 'Mustangs', 'C2', '1', 'null')) || ')'), 'SM009',
  '[ADR 0014] another adult with the same id: SM009 (an id is bound to who registered)');
select is(tests.err_as('alice', tests.reg081('b', 'Chargers', 'C1', '3', 'null')), 'SM041', '[FR-008, US1-AS9] C1 is already registered for the season: SM041 already_registered');
select is(tests.err_as('bob', tests.reg081('b', 'Chargers', 'C1', '3', 'null')), 'SM041', '[US1-AS9, FR-009] ... for the other guardian too (Sam sees "Already registered")');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); $$ || tests.wd081('C1', 'Chargers'), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('b', 'Chargers', 'C1', '3', 'null')) || ')'), 'none',
  '[US3-AS4, FR-018] after a withdrawal a new registration is made');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); $$ || tests.wd081('C1', 'Chargers') || $$; select tests.authenticate_as_adult('alice'); $$ || tests.reg081('b', 'Chargers', 'C1', '3', 'null'),
                   'tests.q(''select count(*) from app.season_registration where child_id = tests.child_id(''''C1'''') and season_id = tests.season_id(''''Chargers'''', ''''Reg Fall'''')'')'), '3',
  '[US3-AS4] ... the old one stays (R1 withdrawn, the first re-registration withdrawn here, and the new one active: 3 rows for one child and season)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.rm081('C2', 'Chargers', '1'), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('c', 'Chargers', 'C2', 'k', 'null')) || ')'), 'none',
  '[US3-AS4] after a removal by the org too (the grade can differ: a new row)');
select is(tests.err_detail_as('alice', tests.reg081('d', 'Mustangs', 'C2', '1', 'tests.division_id(''Wimberley'', ''Reg Fall'', ''3rd–4th'')')), 'SM023:divisionId',
  '[FR-006] a division of another season: SM023 with detail divisionId (410 gone, fields.divisionId)');
select is(tests.err_detail_as('alice', tests.reg081('d', 'Mustangs', 'C2', '1', 'gen_random_uuid()')), 'SM023:divisionId', '[FR-006] a division that does not exist: the same');
select is(tests.err_as('alice', tests.reg081('e', 'Mustangs', 'C2', '1', 'null', p_code => $$'nonexistentcode0000000'$$)), 'SM001', '[FR-004] a code that matches nothing: SM001, saying nothing about whether a season exists');
select is(tests.err_as('alice', tests.reg081('e', 'Mustangs', 'C2', '1', 'null', p_code => $$'short'$$)), 'SM001', '[FR-004] a malformed code: SM001 too');
select is(tests.err_as('alice', tests.reg081('null', 'Mustangs', 'C2', '1')), 'SM009', '[data-model §3.3] a null id: SM009');
select is(tests.err_as('alice', tests.reg081('e', 'Mustangs', 'C2', 'null')), 'SM009', '[data-model §3.3] a null grade: SM009');
select is(tests.err_as('alice', tests.reg081('e', 'Mustangs', 'C2', '1', 'null', 'null')), 'SM009', '[FR-007] a null wording version: SM009');
select is(tests.err_as('alice', tests.reg081('e', 'Mustangs', 'C2', '1', 'null', 'v1')), 'SM009', '[FR-007] a wording version that is not registration.sharing.vN: SM009');
select is(tests.rb('', 'tests.q_as(''alice'', ' || quote_literal(tests.reg081('f', 'Mustangs', 'C2', '1', 'null', 'registration.sharing.v7')) || ')'), (select tests.uid('r081:f')::text || '/false'),
  '[Principle VII] the database records whatever well-formed version it is given (the contract pins the current one; the row says which wording was shown)');
-- The state around the clock
select is(tests.rb($$select tests.authenticate_as_adult('dana'); $$ || tests.close081('Mustangs', '1'), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('g', 'Mustangs', 'C2', '1', 'null')) || ')'), 'SM040',
  '[FR-002, US3-AS5] an admin-closed window: SM040 registration_closed');
select is(tests.rb(tests.win_upd081('Mustangs', 'close_date = ' || tests.td081(-1)), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('g', 'Mustangs', 'C2', '1', 'null')) || ')'), 'SM040',
  '[FR-002] the day after the close date: SM040 (computed, nothing stored)');
select is(tests.rb(tests.win_upd081('Mustangs', 'close_date = ' || tests.td081(0)), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('g', 'Mustangs', 'C2', '1', 'null')) || ')'), 'none',
  '[FR-002] ON the close date: still open until the end of that day');
select is(tests.rb(tests.season081('Mustangs', 'start_date = ' || tests.td081(-20) || ', end_date = ' || tests.td081(-1)), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('g', 'Mustangs', 'C2', '1', 'null')) || ')'), 'SM040',
  '[FR-002] a season that has ended: SM040');
select is(tests.rb($$select tests.authenticate_as_adult('dana'); select app.archive_season(tests.org_id('Mustangs'), tests.season_id('Mustangs', 'Reg Fall'), tests.season_version('Mustangs', 'Reg Fall'))$$,
                   'tests.err_as(''alice'', ' || quote_literal(tests.reg081('g', 'Mustangs', 'C2', '1', 'null')) || ')'), 'SM040', '[FR-002] an archived season: SM040 (registration closed with it)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.err_as(''alice'', ' || quote_literal(tests.reg081('g', 'Chargers', 'C1', '1', 'null')) || ')'), 'SM040',
  '[data-model §3.3] the window state is checked before the child rule: C1 is already registered in the Chargers, and with the window closed the answer is SM040, not SM041');

-- ---------------------------------------------------------------------------------------------------------
-- 5. withdraw_registration (data-model §3.3, FR-017)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.err_as(''bob'', ' || quote_literal(tests.wd081('C1', 'Chargers')) || ')'), 'none', '[US3-AS1, FR-009] either guardian can withdraw (bob, who did not register)');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); $$ || tests.wd081('C1', 'Chargers'), 'tests.q(' || quote_literal($$select status::text || '/' || (ended_by_adult_id = tests.uid('bob'))::text || '/' || (ended_at is not null)::text || '/' || (updated_by_adult_id = tests.uid('bob'))::text || '/' || version::text from app.season_registration where id = tests.uid('reg:C1:Chargers:2')$$) || ')'),
  'withdrawn/true/true/true/2', '[US3-AS1] withdrawn by bob, at a time, version 2 (the row R2, by its seed id: the seed row R1 is withdrawn too)');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); $$ || tests.wd081('C1', 'Chargers'), 'tests.err_as(''bob'', ' || quote_literal(tests.wd081('C1', 'Chargers', 'withdrawn')) || ')'), 'SM023',
  '[data-model §3.3] withdrawing an ended registration: SM023 (410 gone)');
select is(tests.err_as('bob', tests.wd081('C1', 'Chargers', 'withdrawn')), 'SM023', '[data-model §3.3] the already-withdrawn seed row: SM023');
select is(tests.err_as('alice', tests.wd081('C3', 'Chargers', 'removed')), 'SM001', '[data-model §3.3] a registration of a child that is not mine: SM001, even an ended one');
select is(tests.err_as('alice', $$select app.withdraw_registration(gen_random_uuid())$$), 'SM001', '[data-model §3.3] an id that does not exist: SM001');
select is(tests.rb(tests.season081('Chargers', 'start_date = ' || tests.td081(1)), 'tests.err_as(''alice'', ' || quote_literal(tests.wd081('C1', 'Chargers')) || ')'), 'none',
  '[FR-017] the day before the start date: allowed (org today < start date)');
select is(tests.rb(tests.season081('Chargers', 'start_date = ' || tests.td081(0)), 'tests.err_as(''alice'', ' || quote_literal(tests.wd081('C1', 'Chargers')) || ')'), 'SM042',
  '[FR-017, US3-AS2] ON the start date: SM042 season_started (America/Chicago)');
select is(tests.rb(tests.season081('Chargers', 'start_date = ' || tests.td081(-3)), 'tests.err_as(''alice'', ' || quote_literal(tests.wd081('C1', 'Chargers')) || ')'), 'SM042', '[FR-017] after the start date: SM042');
select is(tests.rb(tests.season081('Chargers', 'start_date = ' || tests.td081(-3)), 'tests.q(' || quote_literal(tests.row081('C1', 'Chargers', 'status::text')) || ')'), 'active',
  '[FR-017] ... and the registration is unchanged');
select is(tests.rb('', 'tests.err_as(''alice'', ' || quote_literal($$select app.withdraw_registration(tests.registration_id('C2', 'Chargers', 'Reg Fall'))$$) || ')'), 'none', '[FR-009] alice withdraws C2''s registration');

-- ---------------------------------------------------------------------------------------------------------
-- 6. place_registration and remove_registration (data-model §3.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.place081('C2', 'Chargers', '1', '6th')) || ')'), '2', '[US2-AS4] placing a "Needs a division" registration returns the new version');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.place081('C2', 'Chargers', '1', '6th'), 'tests.q(' || quote_literal(tests.row081('C2', 'Chargers', $$(division_id = tests.division_id('Chargers', 'Reg Fall', '6th'))::text || '/' || (updated_by_adult_id = tests.uid('hal'))::text || '/' || version::text$$)) || ')'),
  'true/true/2', '[US2-AS4] Mia moves to 6th, updated by the admin');
select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '5th')) || ')'), '2', '[US2-AS5] moving a placed registration to another division of the season');
select is(tests.rb('', 'tests.q_as(''ida'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '5th')) || ')'), '2', '[US2-AS5] ... by the other admin too');
select is(tests.rb('', 'tests.q_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '3rd–4th')) || ')'), '1',
  '[data-model §3.4] the same division: no-op, the version is returned unchanged');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '3rd–4th')) || ')'), '0/0/-', '[data-model §4] ... and no audit entry');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.place081('C1', 'Chargers', '1', '5th'), 'tests.err_as(''ida'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '6th')) || ')'), 'SM022',
  '[US2-AS6, FR-014] the second admin saves with the old version: SM022 (409 edit conflict), nothing is overwritten');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.place081('C1', 'Chargers', '1', '5th'), 'tests.q(' || quote_literal(tests.row081('C1', 'Chargers', '(division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th''))::text')) || ')'), 'true',
  '[US2-AS6] ... the first save stands');
select is(tests.err_as('hal', tests.place081('C1', 'Chargers', 'null', '5th')), 'SM009', '[data-model §3.4] a null expected version: SM009');
select is(tests.err_as('hal', tests.place081('C1', 'Chargers', '1', 'null')), 'SM009', '[data-model §3.4] a null division: SM009');
select is(tests.err_detail_as('hal', tests.place081('C1', 'Chargers', '1', '3rd–4th', p_divorg => 'Wimberley')), 'SM023:divisionId', '[FR-014] a division of another season (and org): SM023 detail divisionId, "none" here');
select is(tests.err_detail_as('hal', $$select app.place_registration(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall'), 1, gen_random_uuid())$$), 'SM023:divisionId', '[FR-014] a division that does not exist: the same');
select is(tests.err_as('hal', tests.place081('C1', 'Chargers', '2', '5th', 'withdrawn')), 'SM023', '[data-model §3.4] a withdrawn registration: SM023 (410 gone)');
select is(tests.err_as('hal', tests.place081('C3', 'Chargers', '2', '5th', 'removed')), 'SM023', '[data-model §3.4] a removed registration: SM023');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   'tests.err_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '5th')) || ')'), 'SM026', '[data-model §3.4] an archived season: SM026 season_archived');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   'tests.err_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '9', '5th')) || ')'), 'SM022', '[data-model §3.4] a stale version beats archived (version check comes first for registrations)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.err_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '5th')) || ')'), 'none',
  '[US3-AS5] "existing registrations stay": the admin can still place and move after registration closes');
select is(tests.rb(tests.season081('Chargers', 'start_date = ' || tests.td081(-3)), 'tests.err_as(''hal'', ' || quote_literal(tests.place081('C1', 'Chargers', '1', '5th')) || ')'), 'none',
  '[FR-017] ... and after the season starts');

select is(tests.rb('', 'tests.err_as(''hal'', ' || quote_literal(tests.rm081('C1', 'Chargers', '1')) || ')'), 'none', '[US3-AS3] an admin removes a registration');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.rm081('C1', 'Chargers', '1'), 'tests.q(' || quote_literal(tests.row081('C1', 'Chargers', $$status::text || '/' || (ended_by_adult_id = tests.uid('hal'))::text || '/' || (ended_at is not null)::text || '/' || version::text$$, 'removed')) || ')'),
  'removed/true/true/2', '[US3-AS3] removed by hal, at a time, version 2');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.rm081('C1', 'Chargers', '1'), 'tests.err_as(''ida'', ' || quote_literal(tests.rm081('C1', 'Chargers', '2', 'removed')) || ')'), 'SM023',
  '[data-model §3.4] removing an ended registration: SM023');
select is(tests.err_as('hal', tests.rm081('C1', 'Chargers', '5')), 'SM022', '[US3-AS3] a stale version: SM022');
select is(tests.err_as('hal', tests.rm081('C1', 'Chargers', 'null')), 'SM009', '[data-model §3.4] a null version: SM009');
select is(tests.rb(tests.season081('Chargers', 'start_date = ' || tests.td081(-3)), 'tests.err_as(''hal'', ' || quote_literal(tests.rm081('C1', 'Chargers', '1')) || ')'), 'none', '[FR-017] an admin can remove at any date, after the season starts too');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   'tests.err_as(''hal'', ' || quote_literal(tests.rm081('C1', 'Chargers', '1')) || ')'), 'none', '[FR-017, data-model §3.4] ... and in an archived season');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.close081('Chargers', '1'), 'tests.err_as(''hal'', ' || quote_literal(tests.rm081('C1', 'Chargers', '1')) || ')'), 'none', '[US3-AS5] ... and while registration is closed');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.rm081('C1', 'Chargers', '1') || $$; select tests.authenticate_as_adult('alice'); $$ || tests.reg081('again', 'Chargers', 'C1', '3', 'tests.division_id(''Chargers'', ''Reg Fall'', ''3rd–4th'')'),
                   'tests.q(''select count(*) from app.season_registration where child_id = tests.child_id(''''C1'''') and status = ''''active'''' and organization_id = tests.org_id(''''Chargers'''')'')'), '1',
  '[US3-AS4, FR-018] removed, then registered again while open: one active registration');
select is(tests.rb('', 'tests.err_as(''ida'', ' || quote_literal(tests.rm081('C1', 'Chargers', '1')) || ')'), 'none', '[FR-010] either admin of the org can remove');

select is(tests.q($$select count(*) from app.season_registration$$) || '/' || tests.q($$select count(*) from app.registration_window$$) || '/' || tests.q($$select count(*) from app.season where name = 'Empty 081'$$), '7/3/0',
  'control: every refusal and every rolled-back control left the seed as it was (7 registrations, 3 windows, no stray season)');

-- ---------------------------------------------------------------------------------------------------------
-- 7. The re-created season and division commands (data-model §3.6; patch notes 064 and 065, placed here for the 009 world)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.err_as(''hal'', ''select app.delete_season(tests.org_id(''''Chargers''''), tests.season_id(''''Chargers'''', ''''Reg Fall''''), tests.season_version(''''Chargers'''', ''''Reg Fall''''))'')'), 'SM027',
  '[data-model §3.6] delete_season with divisions and registrations: SM027 first (the division check comes before the registration check)');
select is(tests.rb($$delete from app.division where season_id = tests.season_id('Chargers', 'Reg Fall')$$,
  'tests.err_as(''hal'', ''select app.delete_season(tests.org_id(''''Chargers''''), tests.season_id(''''Chargers'''', ''''Reg Fall''''), tests.season_version(''''Chargers'''', ''''Reg Fall''''))'')'), 'SM045',
  '[data-model §3.6, R11] delete_season of a season with registration rows (no division left): SM045 season_has_registrations');
select is(tests.rb($$update app.season_registration set status = status where false$$,
  'tests.err_as(''ida'', ''select app.delete_season(tests.org_id(''''Rams''''), tests.season_id(''''Rams'''', ''''Reg Fall''''), tests.season_version(''''Rams'''', ''''Reg Fall''''))'')'), 'SM027',
  '[data-model §3.6] a season with no registration is judged as before (Rams: its division blocks first)');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.remove_division(tests.org_id('Rams'), tests.division_id('Rams', 'Reg Fall', 'Mini'), tests.division_version('Rams', 'Reg Fall', 'Mini'));
                     select app.delete_season(tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), tests.season_version('Rams', 'Reg Fall'))$$,
  $c$tests.q('select count(*) from app.season where id = tests.season_id(''Rams'', ''Reg Fall'')')$c$), '0',
  '[data-model §3.6] a season with no registration row (Rams never opened) is deleted as today once its divisions are gone');
select is(tests.err_detail_as('hal', $$select app.remove_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), tests.division_version('Chargers', 'Reg Fall', '3rd–4th'))$$),
  'SM039:1', '[data-model §3.6, FR-015] remove_division with one active registration: SM039, detail = the active count');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1);
                     select app.remove_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), tests.division_version('Chargers', 'Reg Fall', '3rd–4th'))$$,
  $c$tests.q('select count(*) || ''/'' || count(*) filter (where division_id is null) from app.season_registration where child_id = tests.child_id(''C1'') and season_id = tests.season_id(''Chargers'', ''Reg Fall'')')$c$),
  '2/2', '[data-model §3.6, R11] only ended registrations left: the division is removed and those rows keep existing with no division (set null)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'));
                     select app.restore_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
  $c$tests.q('select w.status::text || ''/'' || w.closed_reason || ''/'' || (w.closed_by_adult_id = tests.uid(''hal''))::text || ''/'' || app.registration_state(s, w) from app.season s join app.registration_window w on w.season_id = s.id where s.id = tests.season_id(''Chargers'', ''Reg Fall'')')$c$),
  'closed/season_archived/true/closed', '[data-model §3.6, Plan gate Q4] archive_season closes the open window (reason season_archived, by the admin); restore_season leaves it closed');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
  $c$tests.q('select version::text from app.registration_window where season_id = tests.season_id(''Chargers'', ''Reg Fall'')')$c$), '2', '[data-model §3.6] the archive closes the window: its version moves once');

select * from finish();
rollback;
