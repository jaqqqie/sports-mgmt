-- 088_roster_reads.sql  (010 T002, tests-first; FR-011, FR-012, FR-013, SC-004, Principle II; data-model §2.9, §3.4, §3.5, §8; moves the age cases of packages/domain/test/registration.test.ts:98-113)
-- The pinned result types of the new reads (a column added later without a test fails here), their attributes and grants, app.age_on (the domain's old ageOn cases),
-- my_team_roster's content and order (the coach's four columns), my_child_registrations' team and coaches (head first, role labels from data, only staff whose role holds
-- own_teams.read, a live rename), and app.season_roster_counts: SC-004's numbers (38 registered, 9 with no team = 2 + 3 + 4; Navy 5; 3rd–4th no team 3), built through the
-- commands at the END of the file so no earlier check sees the larger world.
-- World: seed_all_010 (helpers-010.sql). Persona-by-persona refusals are in 085; the entries and notices in 087.
begin;
select plan(59);

select tests.seed_all_010();

create function tests.fr088(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.fa088(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select pg_get_function_arguments(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.attr088(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select p.prosecdef::text || '/' || p.provolatile::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.age088(p_dob text, p_on text) returns text language sql as $f$
  select tests.q(format('select app.age_on(%L::date, %L::date)', p_dob, p_on)) $f$;

select is(tests.q($$select count(*) from app.team_spot$$), '5', 'premise: the 010 world exists (5 team spots), so the content checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Pinned result types, signatures, attributes, grants (data-model §3.4, §3.5, §2.9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.fr088('my_team_roster'), 'TABLE(first_name text, last_name text, grade app.school_grade, age_on_as_of integer)',
  '[FR-012, Principle II, R3] my_team_roster returns exactly: first name, last name, grade, age in whole years. No date, no id, no registration or division column, no guardian');
select is(tests.fr088('season_roster_counts'), 'TABLE(kind text, division_id uuid, team_id uuid, n integer)', '[data-model §3.4, R8a] season_roster_counts returns kind, division, team, n');
select is(tests.fr088('my_child_registrations'),
  'TABLE(registration_id uuid, season_name text, season_start_date date, org_name text, division_name text, registered_by_name text, registered_by_is_me boolean, registered_at timestamp with time zone, org_today date, team_name text, team_staff jsonb, fee_status text, fee_cents integer, paid_via text, card_paid_cents integer, paid_on date, refunded_cents integer, refunded_on date, can_pay boolean, first_card_paid_cents integer)',
  '[FR-013, data-model §3.4] my_child_registrations returns 009''s nine columns plus team_name and team_staff (appended; 013 appends nine fee columns): no team id, no adult id');
select is(tests.fr088('set_registration_team') || '|' || tests.fr088('add_registrations_to_team') || '|' || tests.fr088('age_on'), 'integer|TABLE(registration_id uuid, version integer, change text)|integer',
  '[data-model §3.2, §2.9] set_registration_team returns the version; add_registrations_to_team returns (registration_id, version, change); age_on an integer');
select is(tests.fa088('set_registration_team') || '|' || tests.fa088('add_registrations_to_team') || '|' || tests.fa088('my_team_roster') || '|' || tests.fa088('season_roster_counts') || '|' || tests.fa088('age_on'),
  'p_org uuid, p_registration uuid, p_expected_version integer, p_team uuid|p_org uuid, p_team uuid, p_items jsonb|p_team uuid|p_org uuid, p_season uuid|p_dob date, p_on date',
  '[data-model §3] the signatures');
select is(tests.attr088('my_team_roster') || '|' || tests.attr088('season_roster_counts') || '|' || tests.attr088('my_child_registrations'), 'true/s/true|true/s/true|true/s/true',
  '[data-model §3] the reads are security definer, stable, with an empty search_path');
select is(tests.attr088('set_registration_team') || '|' || tests.attr088('add_registrations_to_team'), 'true/v/true|true/v/true', '[data-model §3] the two commands are security definer, volatile, with an empty search_path');
select is(tests.q($$select p.prosecdef::text || '/' || p.provolatile::text || '/' || p.proparallel::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'age_on'$$),
  'false/i/s/true', '[data-model §2.9] age_on is a plain immutable, parallel-safe SQL function with an empty search_path (no table access)');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('set_registration_team', 'add_registrations_to_team', 'my_team_roster', 'my_child_registrations', 'age_on', 'season_roster_counts')
                         and has_function_privilege('authenticated', p.oid, 'EXECUTE')$$),
  tests.srt('set_registration_team', 'add_registrations_to_team', 'my_team_roster', 'my_child_registrations', 'age_on', 'season_roster_counts'),
  '[data-model §3.5, CLAUDE.md] authenticated can execute the two commands, the three reads and age_on (api_service is NOINHERIT: it runs each request as authenticated)');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('write_roster_audit', 'apply_team_change', 'sync_team_spot', 'enforce_team_spot_transition')
                     and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE')
                          or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE'))$$)
          || '/' || tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('write_roster_audit', 'apply_team_change', 'sync_team_spot', 'enforce_team_spot_transition')$$),
  '0/4', '[data-model §3.1, §3.5] the four internal functions exist and are granted to no app role');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('set_registration_team', 'add_registrations_to_team', 'my_team_roster', 'my_child_registrations', 'age_on', 'season_roster_counts')
                     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE'))$$)
          || '/' || tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('set_registration_team', 'add_registrations_to_team', 'my_team_roster', 'my_child_registrations', 'age_on', 'season_roster_counts')$$),
  '0/6', '[Principle I] anon, public, service_role and api_service cannot execute any of the six, which exist');

-- ---------------------------------------------------------------------------------------------------------
-- 2. app.age_on: whole years on a date (data-model §2.9; the cases of @sm/domain's ageOn, which 010 deletes)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.age088('2018-03-14', '2027-09-01') || '/' || tests.age088('2015-02-09', '2027-09-01'), '9/12', '[Edge Cases: age divisions] Leo (born Mar 14, 2018) is 9 on Sep 1, 2027; Mia (Feb 9, 2015) is 12');
select is(tests.age088('2018-09-01', '2027-09-01') || '/' || tests.age088('2018-09-02', '2027-09-01'), '9/8', '[Edge Cases] the birthday itself counts; the day before does not');
select is(tests.age088('2016-02-29', '2027-02-28') || '/' || tests.age088('2016-02-29', '2027-03-01'), '10/11', '[Edge Cases] a Feb 29 birthday counts on Mar 1 in other years, not on Feb 28');
select is(tests.age088('2016-02-29', '2028-02-29') || '/' || tests.age088('2016-02-29', '2028-02-28'), '12/11', '[Edge Cases] a Feb 29 birthday counts on Feb 29 in a leap year');
select is(tests.age088('2027-09-01', '2027-09-01'), '0', '[Edge Cases] born on the as-of date: 0');
select is(tests.age088('2030-01-01', '2027-09-01') || '/' || tests.age088('2027-09-02', '2027-09-01'), '0/0', '[data-model §2.9] a birth date AFTER the as-of date is 0, never negative (ageOn''s Math.max(0, ...))');
select is(tests.q_as('hal', $$select app.age_on('2018-03-14'::date, '2027-09-01'::date)$$) || '/' || tests.q_as('luis', $$select app.age_on('2018-03-14'::date, '2027-09-01'::date)$$), '9/9',
  '[§3.5] age_on runs for an admin and for a coach (it takes two dates and reads nothing)');

-- ---------------------------------------------------------------------------------------------------------
-- 3. my_team_roster: content and order (FR-012, US3-AS1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select tests.years(cs.date_of_birth, tests.as_of('Chargers'))::text || '/' || tests.years(cs.date_of_birth, current_date)::text from app.child_sensitive cs where cs.child_id = tests.child_id('C1')$$), '10/9',
  'premise: C1 is 10 on the season''s as-of date and 9 today (born 3650 days ago; the as-of date is 90 days ahead), so a roster using today''s date would give a different age');
select is(tests.qrows_as('luis', $$select age_on_as_of::text from app.my_team_roster(tests.tm('Navy'))$$), '10', '[Assumptions: Age, FR-012] the coach''s age is whole years on the season''s "as of" date, not today''s');
select is(tests.qrows_as('luis', $$select first_name || '|' || last_name || '|' || grade::text from app.my_team_roster(tests.tm('Navy'))$$), 'C1|Alpha|3', '[FR-012] first name, last name, and the grade entered at registration');
select is(tests.q_as('luis', $$select coalesce(string_agg(distinct k, ',' order by k), 'none') from app.my_team_roster(tests.tm('Navy')) r, jsonb_object_keys(to_jsonb(r)) k$$), 'age_on_as_of,first_name,grade,last_name',
  '[FR-012, Principle II] a row holds exactly those four fields: no birth date, no registration or child id, no "Outside range" inputs (division, range), no registered at or by, no guardian');
select is(tests.q_as('luis', $$select count(*) from app.my_team_roster(tests.tm('Navy')) r where to_jsonb(r)::text ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' or to_jsonb(r)::text ~* '[0-9a-f]{8}-[0-9a-f]{4}-' or to_jsonb(r)::text ~* '(alice|bob|@|\+1)'$$), '0',
  '[FR-012] no date, no uuid and no guardian name, phone or email anywhere in a row''s text');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), null), $c$tests.qrows_as('luis', 'select first_name from app.my_team_roster(tests.tm(''Navy''))')$c$), '<none>',
  '[US3-AS1] a team with no players returns no rows (not an error): the page says "No players yet"');
select is(tests.rb($$select tests.reg_kid('Zoe', 'Chargers', '3rd–4th', '3', 'Reg Fall', 'adams'); select tests.reg_kid('Bea', 'Chargers', '3rd–4th', '4', 'Reg Fall', 'Brown'); select tests.reg_kid('Abe', 'Chargers', '3rd–4th', '3', 'Reg Fall', 'Brown');
                     select tests.authenticate_as_adult('hal');
                     select app.add_registrations_to_team(tests.org_id('Chargers'), tests.tm('Navy'), tests.items(tests.uid('reg:Zoe:Chargers'), tests.uid('reg:Bea:Chargers'), tests.uid('reg:Abe:Chargers')))$$,
                   $c$tests.q_as('luis', 'select string_agg(f, '','') from (select first_name || '' '' || last_name || ''/'' || grade::text f from app.my_team_roster(tests.tm(''Navy''))) x')$c$),
  'Zoe adams/3,C1 Alpha/3,Abe Brown/3,Bea Brown/4',
  '[US3-AS1] sorted by last name then first name, case-insensitively (lower(last_name), lower(first_name): "adams" before "Alpha" before "Brown"; Abe before Bea), with each registration''s own grade');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.rid('C1'))$$, $c$tests.qrows_as('luis', 'select first_name from app.my_team_roster(tests.tm(''Navy''))')$c$), '<none>',
  '[FR-006, FR-012] a withdrawn registration is no longer on the roster (only active registrations)');
select is(tests.qrows_as('kendra', $$select first_name from app.my_team_roster(tests.tm('Navy'))$$) || '|' || tests.qrows_as('ray', $$select first_name from app.my_team_roster(tests.tm('Gold'))$$), 'C1|C4',
  '[US3-AS1] the assistant sees the same roster as the head; ray sees Gold''s');

-- ---------------------------------------------------------------------------------------------------------
-- 4. my_child_registrations: the team and its coaches (FR-013, US4)
-- ---------------------------------------------------------------------------------------------------------
create function tests.staff088(p_who text, p_child text, p_org text default 'Chargers') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select (select string_agg((a ->> 'firstName') || ':' || (a ->> 'isHead') || ':' || (a ->> 'roleLabel') || ':' || (a ->> 'rolePluralLabel'), ',')
                                                from jsonb_array_elements(team_staff) a) from app.my_child_registrations(tests.child_id(%L)) where org_name = %L$q$, p_child, p_org)) $f$;
select is(tests.staff088('alice', 'C1'), 'Luis:true:Coach:Coaches,Kendra:false:Coach:Coaches',
  '[US4-AS1, FR-013] Navy''s coaches by name, the head first although the assistant''s name sorts first ("Kendra" < "Luis"); labels come from the role data, never a role key');
select is(tests.staff088('alice', 'C4'), 'Ray:true:Coach:Coaches,Ida:false:Coach:Coaches',
  '[US4-AS1, FR-013] Gold''s coaches: Ray (head) first, then Ida (an admin who coaches as an assistant: she appears as a coach, not as an admin)');
select is(tests.q_as('alice', $$select (team_name is null)::text || '/' || (team_staff is null)::text from app.my_child_registrations(tests.child_id('C2'))$$), 'true/true',
  '[US4-AS1] a registration with no team: team_name and team_staff are both null ("Team not assigned yet")');
select is(tests.q_as('dana', $$select (team_name is null)::text || '/' || (team_staff is null)::text from app.my_child_registrations(tests.child_id('C3')) where org_name = 'Chargers'$$), 'true/true',
  '[US4-AS1] ... C3''s Chargers row (5th, no team) likewise, while its Mustangs row has a team');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.update_team(tests.org_id('Chargers'), tests.tm('Gold'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th Gold'), '{"name":"3rd–4th Gold Rush"}'::jsonb)$$,
                   $c$tests.qrows_as('alice', 'select team_name from app.my_child_registrations(tests.child_id(''C4''))') || '/' || tests.q('select count(*) from tests.new_notices() where kind like ''registration%''')$c$), '3rd–4th Gold Rush/0',
  '[US4-AS3] a renamed team shows its new name on the next load (the name is read live, not copied) and no roster notice is sent');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.unassign_staff(tests.org_id('Chargers'), tests.assignment_id('kendra', 'Chargers', 'Reg Fall', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Reg Fall', '3rd–4th Navy'))$$,
                   $c$tests.staff088('alice', 'C1') || '/' || tests.q('select count(*) from tests.new_notices() where kind like ''registration%''')$c$), 'Luis:true:Coach:Coaches/0',
  '[US4-AS3, spec Edge Cases] a coach whose assignment ended drops off the guardian''s row on the next load (only active assignments), with no roster notice');
create function tests.role088(p_key text, p_perms text, p_scope text, p_sort int, p_label text) returns text language sql as $f$
  select format($q$select ops.define_role(%L, %L, %L, 'Test role 088.', %s, %L::app.role_scope, true, null, null, %s::smallint, %L::app.permission_key[])$q$,
                p_key, p_label, p_label || 's', case when p_scope = 'org' then 'true' else 'false' end, p_scope, p_sort, p_perms) $f$;
select is(tests.rb(tests.role088('bench088', '{}', 'team', 40, 'Bench') || '; ' || $$select tests.add_staff('Chargers', 'hal', 'olga', 'bench088', tests.tm('Navy'), null, 'bench088')$$,
                   $c$tests.staff088('alice', 'C1') || '/' || tests.q('select count(*) from app.team_assignment where team_id = tests.tm(''Navy'') and role_key = ''bench088'' and status = ''active''')$c$),
  'Luis:true:Coach:Coaches,Kendra:false:Coach:Coaches/1', '[FR-013, analysis F8, spec "Changed after approval"] a team role that does NOT hold own_teams.read is on the team (its assignment exists) but is left out of the guardian''s coach line');
select is(tests.rb(tests.role088('tm088', '{own_teams.read}', 'team', 30, 'Manager') || '; ' || $$select tests.add_staff('Chargers', 'hal', 'olga', 'tm088', tests.tm('Navy'), null, 'tm088')$$, $c$tests.staff088('alice', 'C1')$c$),
  'Luis:true:Coach:Coaches,Kendra:false:Coach:Coaches,Olga:false:Manager:Managers',
  '[FR-013, R14, ADR 0015] a new team role holding own_teams.read appears under its OWN label from data, after the coaches (role sort order), with no code change');
select is(tests.rb(tests.role088('tm088', '{own_teams.read}', 'team', 30, 'Manager') || '; ' || $$select tests.add_staff('Chargers', 'hal', 'olga', 'tm088', tests.tm('Navy'), null, 'tm088')$$,
                   $c$tests.q_as('alice', 'select (team_staff::text ~ ''coach'' or team_staff::text ~ ''tm088'')::text from app.my_child_registrations(tests.child_id(''C1'')) where org_name = ''Chargers''')$c$), 'false',
  '[FR-013, roles stay abstract] no role key appears in the staff data (only labels)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.update_team(tests.org_id('Chargers'), tests.tm('Gold'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th Gold'), '{"name":"3rd–4th Gold Rush"}'::jsonb)$$,
                   $c$tests.q_as('bob', 'select count(*) from app.my_child_registrations(tests.child_id(''C4''))')$c$), '0', '[US4-AS4] bob is not a guardian of C4: nothing, whatever the team''s name');
select is(tests.q_as('alice', $$select count(*) from app.my_child_registrations(tests.child_id('C1'))$$), '2', '[009 FR-016] ... and the rows are still the child''s ACTIVE registrations only (the withdrawn first one is not listed)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. app.season_roster_counts and SC-004's numbers (data-model §3.4; the world is scaled through the commands, LAST in this file)
-- ---------------------------------------------------------------------------------------------------------
-- Reg Fall in Chargers after this block: 38 active registrations (C1..C4 plus 34 fillers). Hand arithmetic (spec SC-004, research F12):
--   Needs a division 2 (C2 + 1)      3rd–4th 14 = Navy 5 (C1 + 4) + Gold 4 (C4 + 3) + White 2 + no team 3     K–2nd 8 = 4 on 'K–2nd Navy' + 4 no team
--   5th 8 (C3 + 7) all on 5th Navy   6th 6 all on '6th Navy'
--   total 2 + 14 + 8 + 8 + 6 = 38;  no team = 2 + 3 + 4 = 9;  on a team = 5 + 4 + 2 + 4 + 8 + 6 = 29;  29 + 9 = 38.
-- The registrations that are NOT active (C1's withdrawn first registration, C3's removed first one) are in the table and must not be counted: 40 rows, 38 active.
create function tests.scale088() returns text language plpgsql as $f$
declare i int; v_ids uuid[];
begin
  perform tests.authenticate_as_adult('hal');
  perform app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Reg Fall', 'K–2nd'), tests.uid('team:Chargers:Reg Fall:K–2nd Navy'), 'K–2nd Navy');
  perform app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Reg Fall', '6th'), tests.uid('team:Chargers:Reg Fall:6th Navy'), '6th Navy');
  perform tests.become_owner();
  perform tests.reg_kid('F00', 'Chargers', null, 'k');                                      -- needs a division (with C2: 2)
  for i in 1..12 loop perform tests.reg_kid('F' || lpad(i::text, 2, '0'), 'Chargers', '3rd–4th', '3'); end loop;   -- F01-F12: 3rd–4th
  for i in 13..20 loop perform tests.reg_kid('F' || lpad(i::text, 2, '0'), 'Chargers', 'K–2nd', '1'); end loop;     -- F13-F20: K–2nd
  for i in 21..27 loop perform tests.reg_kid('F' || lpad(i::text, 2, '0'), 'Chargers', '5th', '5'); end loop;       -- F21-F27: 5th
  for i in 28..33 loop perform tests.reg_kid('F' || lpad(i::text, 2, '0'), 'Chargers', '6th', '6'); end loop;       -- F28-F33: 6th
  perform tests.authenticate_as_adult('hal');
  -- 3rd–4th: Navy +4 (F01-F04), Gold +3 (F05-F07), White +2 (F08-F09), F10-F12 stay with no team
  perform app.add_registrations_to_team(tests.org_id('Chargers'), tests.tm('Navy'), tests.items(tests.uid('reg:F01:Chargers'), tests.uid('reg:F02:Chargers'), tests.uid('reg:F03:Chargers'), tests.uid('reg:F04:Chargers')));
  perform app.add_registrations_to_team(tests.org_id('Chargers'), tests.tm('Gold'), tests.items(tests.uid('reg:F05:Chargers'), tests.uid('reg:F06:Chargers'), tests.uid('reg:F07:Chargers')));
  perform app.add_registrations_to_team(tests.org_id('Chargers'), tests.tm('White'), tests.items(tests.uid('reg:F08:Chargers'), tests.uid('reg:F09:Chargers')));
  -- K–2nd: F13-F16 on 'K–2nd Navy', F17-F20 stay with no team
  perform app.add_registrations_to_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Reg Fall', 'K–2nd Navy'), tests.items(tests.uid('reg:F13:Chargers'), tests.uid('reg:F14:Chargers'), tests.uid('reg:F15:Chargers'), tests.uid('reg:F16:Chargers')));
  -- 5th: C3 and F21-F27 all on 5th Navy
  select array_agg(r.id) into v_ids from app.season_registration r where r.organization_id = tests.org_id('Chargers') and r.status = 'active'
     and r.division_id = tests.division_id('Chargers', 'Reg Fall', '5th') and r.team_id is null;
  perform app.add_registrations_to_team(tests.org_id('Chargers'), tests.tm('5thNavy'), tests.items(variadic v_ids));
  -- 6th: F28-F33 all on 6th Navy
  select array_agg(r.id) into v_ids from app.season_registration r where r.organization_id = tests.org_id('Chargers') and r.status = 'active'
     and r.division_id = tests.division_id('Chargers', 'Reg Fall', '6th') and r.team_id is null;
  perform app.add_registrations_to_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Reg Fall', '6th Navy'), tests.items(variadic v_ids));
  perform tests.become_owner();
  return '# scaled to 38 active registrations';
exception when others then
  perform tests.become_owner();
  return '# SCALE FAILED (' || sqlstate || '): ' || replace(sqlerrm, E'\n', ' ');
end $f$;
select tests.scale088();

create function tests.cnt088(p_kind text, p_div text default null, p_team text default null) returns text language sql as $f$
  select tests.q_as('hal', format($q$select coalesce((select sum(n) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) c
                                                        where c.kind = %L and (%L is null or c.division_id = tests.division_id('Chargers', 'Reg Fall', %L))
                                                          and (%L is null or c.team_id = tests.team_id('Chargers', 'Reg Fall', %L))), -1)$q$, p_kind, p_div, p_div, p_team, p_team)) $f$;
select is(tests.q($$select count(*) from app.season_registration where organization_id = tests.org_id('Chargers') and season_id = tests.season_id('Chargers', 'Reg Fall')$$) || '/'
          || tests.q($$select count(*) from app.season_registration where organization_id = tests.org_id('Chargers') and season_id = tests.season_id('Chargers', 'Reg Fall') and status = 'active'$$), '40/38',
  '[SC-004] premise: the scaled world has 40 Chargers registrations in the season, of which 38 are active (a withdrawn and a removed one must not be counted)');
select is(tests.cnt088('season_total'), '38', '[SC-004] Registrations: 38 registered (active only)');
select is(tests.cnt088('season_no_team'), '9', '[SC-004] ... 9 have no team: 2 need a division + 3 in 3rd–4th + 4 in K–2nd');
select is(tests.cnt088('needs_division'), '2', '[SC-004, FR-001 of the list] 2 still need a division');
select is(tests.cnt088('division_no_team'), '7', '[SC-004] the divisions'' no-team counts add to 7 (3 + 4 + 0 + 0): "needs a division" is NOT among them, so the 9 is 2 more than their sum');
select is(tests.cnt088('division_no_team', '3rd–4th'), '3', '[SC-004] 3rd–4th has 3 with no team ("3rd–4th · 3 of 14 have no team")');
select is(tests.cnt088('division_no_team', 'K–2nd'), '4', '[SC-004] K–2nd has 4 with no team');
select is(tests.cnt088('division_no_team', '5th') || '/' || tests.cnt088('division_no_team', '6th'), '0/0', '[US2-AS1] 5th and 6th have everyone on a team: 0 and 0 (the app hides them)');
select is(tests.cnt088('team', '3rd–4th', '3rd–4th Navy'), '5', '[SC-004] Navy''s roster: 5 players');
select is(tests.cnt088('team', '3rd–4th', '3rd–4th Gold') || '/' || tests.cnt088('team', '3rd–4th', '3rd–4th White'), '4/2', '[SC-004] Gold 4 and White 2: "On another team · 6" for Navy''s picker');
select is(tests.cnt088('team', '3rd–4th') || '/' || tests.cnt088('team', '5th') || '/' || tests.cnt088('team', 'K–2nd') || '/' || tests.cnt088('team', '6th'), '11/8/4/6', '[SC-004] team rows per division: 3rd–4th 5 + 4 + 2, 5th 8, K–2nd 4, 6th 6');
select is(tests.q_as('hal', $$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where kind = 'team'$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where kind = 'division_no_team'$$), '6/4',
  '[data-model §3.4] one row per team (6, zeros included) and one division_no_team row per division (4, zeros included)');
select is(tests.q_as('hal', $$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where kind in ('needs_division', 'season_no_team', 'season_total') and (division_id is not null or team_id is not null)$$), '0',
  '[data-model §3.4] the three season-level rows have no division and no team');
select is(tests.q_as('hal', $$select (select sum(n) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where kind = 'season_total')::text || '='
                    || ((select sum(n) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where kind = 'team')
                        + (select sum(n) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where kind = 'season_no_team'))::text$$), '38=38',
  '[SC-004] the rows agree with each other: on a team (29) + no team (9) = 38');
select is(tests.q($$select count(*) from app.season_registration where organization_id = tests.org_id('Chargers') and season_id = tests.season_id('Chargers', 'Reg Fall') and status = 'active' and team_id is null$$), '9',
  '[SC-004] independent recount from the spec''s words (an active registration with no team, whether or not it has a division): 9');
select is(tests.q($$select count(*) from app.season_registration where organization_id = tests.org_id('Chargers') and season_id = tests.season_id('Chargers', 'Reg Fall') and status = 'active' and team_id is null and division_id is not null$$), '7',
  '[SC-004] the obvious alternative rule (placed registrations only) gives 7, not 9: the counts above follow the spec''s rule');
select is(tests.q_as('luis', $$select count(*) from app.my_team_roster(tests.tm('Navy'))$$) || '/' || tests.qrows_as('luis', $$select age_on_as_of::text from app.my_team_roster(tests.tm('Navy')) where first_name = 'C1'$$), '5/10',
  '[SC-004] Luis reads Navy''s 5 players (C1 and F01-F04), the same 5 the counts show');
select is(tests.q_as('ray', $$select count(*) from app.my_team_roster(tests.tm('Gold'))$$), '4', '[SC-004] ray reads Gold''s 4');
select is(tests.cnt088('team', '3rd–4th', '3rd–4th Navy') || '/' || tests.q($$select count(*) from app.season_registration where team_id = tests.tm('Navy') and status = 'active'$$), '5/5',
  '[SC-004] the count and a direct recount of the table agree for Navy');
select is(tests.q_as('hal', format($q$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), %L::uuid) where n > 0$q$, tests.season_id('Chargers', 'Fall 2027'))), '0',
  '[data-model §3.4] another season of the same org (Fall 2027 has no registrations) has no non-zero count: nothing leaks across seasons');

select * from finish();
rollback;
