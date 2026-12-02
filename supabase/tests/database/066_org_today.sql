-- 066_org_today.sql  (T010, tests-first; FR-003, US1-7, Edge Cases "Two seasons at once"; ADR 0013)
-- app.org_today(p_org, p_at) is the org's calendar date in America/Chicago, computed by the database (data-model 004 §6.1, §6.2).
-- The phone's clock and the server's UTC date are never used for org dates. p_at exists for this file's fixed clock.
-- Hand computation (America/Chicago: CST = UTC-6 in winter, CDT = UTC-5 in summer; the US switches at 02:00 local):
--   Local midnight of a day is 06:00 UTC in CST and 05:00 UTC in CDT, so
--     CDT day D starts at D 05:00Z : D 04:59:59Z is still D-1, D 05:00:00Z is D.
--     CST day D starts at D 06:00Z : D 05:59:59Z is still D-1, D 06:00:00Z is D.
--   2027 DST starts Sunday 2027-03-14 at 02:00 CST (= 08:00Z) and ends Sunday 2027-11-07 at 02:00 CDT (= 07:00Z).
--     Mar 14 starts in CST (06:00Z); Mar 15 starts in CDT (05:00Z). A fixed UTC-6 offset would call 2027-03-15 05:00Z "Mar 14 23:00".
--     Nov 7 starts in CDT (05:00Z); Nov 8 starts in CST (06:00Z). A fixed UTC-5 offset would call 2027-11-08 05:59:59Z "Nov 8 00:59:59".
-- The world is built HERE (one org, one admin pia, an adult with no role zed, a second org with quin); nothing from the §9 seed.
begin;
select plan(38);

create function tests.w066() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['pia', 'quin', 'zed'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('pia', 'Pia', 'Park', '+14155550661');
  perform tests.profile('quin', 'Quin', 'Quade', '+14155550662');
  perform tests.profile('zed', 'Zed', 'Zane', '+14155550663');
  perform tests.become_owner();
  v_l := ops.create_league('League 066');
  perform ops.create_org(v_l, 'Lions 066');
  perform ops.create_org(v_l, 'Tigers 066');
  perform tests.add_first_admin('Lions 066', 'pia');
  perform tests.enroll_mfa('pia');
  perform tests.pass_mfa('pia');
  perform tests.add_first_admin('Tigers 066', 'quin');
  perform tests.enroll_mfa('quin');
  perform tests.pass_mfa('quin');
  perform tests.become_owner();
end $f$;

-- app.org_today('Lions 066', <instant>) as the admin, as text
create function tests.today(p_at text, p_persona text default 'pia', p_org text default 'Lions 066') returns text language sql as $f$
  select tests.q_as(p_persona, format('select app.org_today(tests.org_id(%L), %L::timestamptz)::text', p_org, p_at))
$f$;

select is(tests.err($$select tests.w066()$$), 'none', 'fixture: Lions 066 {pia} and Tigers 066 {quin} in one league, zed with no role; pia and quin have a fresh MFA check');
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Summer (CDT, UTC-5): the date changes at 05:00 UTC (US1-7 "Current" starts on the start date, in Texas)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.today('2027-08-03 04:59:59+00'), '2027-08-02', '[FR-003, US1-7] 2027-08-03 04:59:59Z is 23:59:59 on Aug 2 in Chicago (CDT)');
select is(tests.today('2027-08-03 05:00:00+00'), '2027-08-03', '[FR-003, US1-7] 2027-08-03 05:00:00Z is midnight Aug 3 in Chicago: the new day');
select is(tests.today('2027-08-03 12:00:00+00'), '2027-08-03', '[FR-003] midday UTC is the same day');
select is(tests.today('2027-08-04 04:59:59+00'), '2027-08-03', '[FR-003] ... until 04:59:59Z the next day (the last second of Aug 3)');
select is(tests.today('2027-08-04 00:30:00+00'), '2027-08-03', '[FR-003] 00:30Z is the evening before in Chicago: the server''s UTC date would say Aug 4, the org''s date is Aug 3');
select is(tests.today('2027-11-14 23:59:59+00'), '2027-11-14', '[FR-003] the last season day (2027-11-14) is still Nov 14 at 23:59:59Z (17:59:59 CST)');
-- ---------------------------------------------------------------------------------------------------------
-- 2. Winter (CST, UTC-6): the date changes at 06:00 UTC
-- ---------------------------------------------------------------------------------------------------------
select is(tests.today('2027-01-15 05:59:59+00'), '2027-01-14', '[FR-003] 2027-01-15 05:59:59Z is 23:59:59 on Jan 14 in Chicago (CST)');
select is(tests.today('2027-01-15 06:00:00+00'), '2027-01-15', '[FR-003] 2027-01-15 06:00:00Z is midnight Jan 15 in Chicago');
select is(tests.today('2027-01-15 23:59:59+00'), '2027-01-15', '[FR-003] ... and the day lasts to 23:59:59Z, Jan 15');
select is(tests.today('2028-01-01 05:59:59+00'), '2027-12-31', '[FR-003, Edge Cases "New year"] the new year starts at 06:00Z: 05:59:59Z on 2028-01-01 is still Dec 31, 2027');
select is(tests.today('2028-01-01 06:00:00+00'), '2028-01-01', '[FR-003, Edge Cases "New year"] 06:00:00Z on 2028-01-01 is Jan 1, 2028');
-- ---------------------------------------------------------------------------------------------------------
-- 3. DST starts 2027-03-14 02:00 CST (08:00Z)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.today('2027-03-14 05:59:59+00'), '2027-03-13', '[FR-003] Mar 14 starts at 06:00Z (still CST): 05:59:59Z is Mar 13');
select is(tests.today('2027-03-14 06:00:00+00'), '2027-03-14', '[FR-003] 2027-03-14 06:00:00Z is midnight Mar 14');
select is(tests.today('2027-03-14 07:59:59+00'), '2027-03-14', '[FR-003] 07:59:59Z is 01:59:59 CST, the last second before the clocks jump');
select is(tests.today('2027-03-14 08:00:00+00'), '2027-03-14', '[FR-003] 08:00:00Z is 03:00 CDT, the same day');
select is(tests.today('2027-03-15 04:59:59+00'), '2027-03-14', '[FR-003] Mar 14 is a 23-hour day: Mar 15 starts at 05:00Z, so 04:59:59Z is still Mar 14');
select is(tests.today('2027-03-15 05:00:00+00'), '2027-03-15', '[FR-003] 2027-03-15 05:00:00Z is midnight Mar 15 (CDT): a fixed UTC-6 offset would still say Mar 14 here');
-- ---------------------------------------------------------------------------------------------------------
-- 4. DST ends 2027-11-07 02:00 CDT (07:00Z)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.today('2027-11-07 04:59:59+00'), '2027-11-06', '[FR-003] Nov 7 starts at 05:00Z (still CDT): 04:59:59Z is Nov 6');
select is(tests.today('2027-11-07 05:00:00+00'), '2027-11-07', '[FR-003] 2027-11-07 05:00:00Z is midnight Nov 7');
select is(tests.today('2027-11-07 06:59:59+00'), '2027-11-07', '[FR-003] 06:59:59Z is 01:59:59 CDT, the first pass through the repeated hour');
select is(tests.today('2027-11-07 07:00:00+00'), '2027-11-07', '[FR-003] 07:00:00Z is 01:00 CST, the second pass: still Nov 7');
select is(tests.today('2027-11-08 05:59:59+00'), '2027-11-07', '[FR-003] Nov 7 is a 25-hour day: Nov 8 starts at 06:00Z, so 05:59:59Z is still Nov 7 (a fixed UTC-5 offset would say Nov 8)');
select is(tests.today('2027-11-08 06:00:00+00'), '2027-11-08', '[FR-003] 2027-11-08 06:00:00Z is midnight Nov 8 (CST)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The clock, the signature and what the function reveals
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('pia', $$select app.org_today(tests.org_id('Lions 066')) = (now() at time zone 'America/Chicago')::date$$), 'true',
  '[FR-003, ADR 0013] without p_at the function uses now(), in America/Chicago');
select is(tests.q_as('pia', $$select app.org_today(tests.org_id('Lions 066'), now()) = app.org_today(tests.org_id('Lions 066'))$$), 'true', '[§6.2] p_at defaults to now()');
select is(tests.q($$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'org_today'$$), 'date', '[§6.2] the result is a date');
select is(tests.q($$select pg_get_function_arguments(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'org_today'$$),
  'p_org uuid, p_at timestamp with time zone DEFAULT now()', '[§6.2] signature org_today(p_org uuid, p_at timestamptz default now())');
select is(tests.q($$select p.provolatile::text || '/' || p.prosecdef::text || '/' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
                      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'org_today'$$), 's/true/""',
  '[§6.2, §6.3] org_today is STABLE, SECURITY DEFINER, search_path = '''' (it is the one 004 read-side function; the commands are volatile)');
select is(tests.q($$select (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'org_time_zone' and p.provolatile = 's')
                         || '/' || (select app.org_time_zone(tests.org_id('Lions 066')))$$), '1/America/Chicago',
  '[§6.1, ADR 0013, Assumptions] app.org_time_zone is stable and answers America/Chicago for an org (the one place a per-org zone plugs in later)');
select is(tests.today('2027-08-03 05:00:00+00', 'zed'), '2027-08-03', '[§6.2] org_today needs no admin role: an adult with no role gets the answer');
select is(tests.today('2027-08-03 05:00:00+00', 'quin'), '2027-08-03', '[§6.2] ... and so does the admin of another org (it reveals nothing: the zone is the same for every id)');
select is(tests.q_as('zed', $$select app.org_today(gen_random_uuid(), '2027-08-03 05:00:00+00')::text$$), '2027-08-03',
  '[§6.2, Principle I] an id that is no org at all gets the same answer: it does not reveal which organizations exist');
select is(tests.q_as('zed', $$select app.org_today(null, '2027-08-03 05:00:00+00')::text$$), '2027-08-03', '[§6.2] ... nor does a null org id break it');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname = 'org_today'$$) || '/' || tests.err_as('anon', $$select app.org_today(tests.org_id('Lions 066'))$$), '1/42501', '[§6.3] anon cannot execute org_today');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname = 'org_today'$$) || '/' || tests.err_as('service_role', $$select app.org_today(tests.org_id('Lions 066'))$$), '1/42501', '[§6.3] service_role cannot execute org_today');
select is(tests.err_as('api_service', $$select app.org_today(tests.org_id('Lions 066'))$$), '42501', '[§6.3] api_service cannot execute org_today (it runs as authenticated; §1: nothing new for api_service)');
select is(tests.err_as('pia', $$select app.org_time_zone(tests.org_id('Lions 066'))$$), '42501', '[§6.1, §6.3] the internal helper app.org_time_zone is granted to no role');

select * from finish();
rollback;
