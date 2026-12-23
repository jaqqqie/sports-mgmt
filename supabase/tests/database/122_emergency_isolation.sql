-- 122_emergency_isolation.sql  (048, tests-first; brief A3, A4, "Interfaces"; ADR 0030; Principle I, II, IV, V)
-- What app.take_emergency_details gives, to whom, and until when. World: tests.e_world (121 header).
begin;
select plan(77);

set local check_function_bodies = off;
select tests.seed_all_010();
select tests.e_world();

create temp table w(who text primary key, j jsonb);
create function pg_temp.a(p_who text) returns jsonb language sql stable as $$ select j from w where who = p_who $$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Catalog: the functions and the two tables
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select coalesce(string_agg(distinct p.prosecdef::text || ' ' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
            || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
            || (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text, ';'), 'missing')
          from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, fn)),
          'true "" truefalse', '[Principle I] app.' || fn || ': definer, empty search_path, authenticated only')
  from unnest(array['take_emergency_details', 'record_emergency_openings']) fn;
select is(tests.q(format('select relrowsecurity::text from pg_class where oid = to_regclass(%L)', 'app.' || t)), 'true', '[Principle I] RLS on app.' || t)
  from unnest(array['emergency_copy', 'emergency_opening']) t;
select is(tests.q(format($q$select case when to_regclass('app.%1$s') is null then 'missing' else
            (select count(*) from pg_policies where schemaname = 'app' and tablename = '%1$s')::text || '/' ||
            (select count(*) from unnest(array['anon','authenticated','service_role','api_service','sm_operator']) r
              where has_any_column_privilege(r, 'app.%1$s', 'SELECT, INSERT, UPDATE') or has_table_privilege(r, 'app.%1$s', 'DELETE'))::text end$q$, t)),
          '0/0', '[Principle I, II] app.' || t || ': no policy and no grant')
  from unnest(array['emergency_copy', 'emergency_opening']) t;
-- the persona x table matrix (00001 helpers) covers both tables: every persona, every operation
select is((select count(*) from (select distinct persona from tests.matrix) p
            where (select count(*) from tests.matrix m where m.persona = p.persona and m.tbl = 'app.' || t) <> 4)::text
          || '/' || exists (select 1 from tests.matrix_tables() x where x.tbl = 'app.' || t)::text,
          '0/true', '[Principle I] app.' || t || ' is in the persona x table matrix')
  from unnest(array['emergency_copy', 'emergency_opening']) t;
select is((select count(*) from tests.matrix m where m.tbl in ('app.emergency_copy', 'app.emergency_opening')
            and m.op = 'SELECT' and m.expect not in ('hidden', '42501'))::text
          || '/' || exists (select 1 from tests.matrix where tbl = 'app.emergency_copy')::text, '0/true',
          '[Principle I] ... and the matrix lets nobody read them');
select is(tests.q_as('hal', $$select count(*) > 0 from authz.my_org_ids_with('own_team_emergency.read')$$), 'false',
  '[Principle I] own_team_emergency.read is never org-wide, not even for the admin');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Who gets nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.e_take(who), '{"teams": []}'::jsonb, '[A3] ' || who || ' coaches no team: nothing')
  from unnest(array['hal', 'tom', 'carla', 'alice', 'bob', 'olga', 'gus', 'dana', 'jon', 'pia', 'rex']) who;
-- priya is an assistant coach of one team in this world (K–2nd Navy), which has no players
select is((select (j ? 'teams' and not jsonb_path_exists(j, '$.teams[*].players[*]'))::text from (select tests.e_take('priya') j) x), 'true',
  '[A3] priya gets no player: her own team has none');
select is(tests.e_take('nina') ->> 'error', 'SM008', '[A3] no profile');
select is(tests.e_take('anon') ->> 'error', '42501', '[A3] signed out: no execute');
select is(tests.e_take('alice_revoked') ->> 'error', 'SM001', '[A3] a revoked session');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Who gets what
-- ---------------------------------------------------------------------------------------------------------
select tests.d_hide('hal', 'Chargers', 'C1', 'bob');
insert into w select p, tests.e_take(p) from unnest(array['luis', 'kendra', 'ray', 'ida', 'cody']) p;

select is(jsonb_array_length(tests.e_team(pg_temp.a(who), 'Navy') -> 'players')::text, '2', '[A3] ' || who || ': Navy has its two players')
  from unnest(array['luis', 'kendra']) who;
select is((tests.e_player(pg_temp.a(who), p) is null)::text || '/' || (pg_temp.a(who) ? 'teams')::text, 'true/true',
          '[A3] ' || who || ' gets nothing of sign-up ' || p)
  from (values ('luis', 'W'), ('kendra', 'W'), ('ray', 'C1'), ('ray', 'C2'), ('ida', 'C1'), ('cody', 'C1'), ('cody', 'C2')) v(who, p);
select is(tests.e_team(pg_temp.a(who), 'Navy') is null and pg_temp.a(who) ? 'teams', true, '[A3] ' || who || ' does not get Navy')
  from unnest(array['ray', 'ida', 'cody']) who;
select is(tests.e_team(pg_temp.a('cody'), 'Wim') -> 'players' -> 0 ->> 'registrationId', tests.d_id('W')::text, '[A3] the other club''s coach gets her own player');

select is(tests.e_keys(tests.e_team(pg_temp.a('luis'), 'Navy')), 'lastDay,orgName,players,teamId,teamName', '[A3] a team: exactly these fields');
select is((tests.e_team(pg_temp.a('luis'), 'Navy') ->> 'orgName') || '|' || (tests.e_team(pg_temp.a('luis'), 'Navy') ->> 'lastDay'),
  (select o.name || '|' || s.end_date from app.organization o join app.season s on s.organization_id = o.id
    where s.id = tests.season_id('Chargers', 'Reg Fall')), '[A3] ... the club and the season''s last day');
select is(tests.e_keys(tests.e_player(pg_temp.a('luis'), p)), 'age,contacts,firstName,grade,guardians,health,lastName,registrationId,shared',
          '[A3] ' || p || ': exactly the allowed fields') from unnest(array['C1', 'C2']) p;
select is((select (p ->> 'firstName') || '|' || (p ->> 'grade') || '|' || (p ->> 'age') from (select tests.e_player(pg_temp.a('luis'), 'C1') p) x),
  'C1|3|' || (select tests.years(cs.date_of_birth, tests.as_of('Chargers'))::text from app.child_sensitive cs where cs.child_id = tests.child_id('C1')),
  '[A3] name, grade and age as on the roster');
select is(tests.e_player(pg_temp.a('luis'), 'C1') -> 'health', '{"nothing": false, "note": "Qznote peanut"}'::jsonb, '[A4] the health note');
select is(tests.e_player(pg_temp.a('luis'), 'C1') -> 'contacts',
  '[{"name":"Qzcontact One","relationship":"Qzaunt","phone":"+15125550177"},{"name":"Qzcontact Two","relationship":"Qzuncle","phone":"+15125550166"}]'::jsonb,
  '[A1] the emergency contacts, first then second');
select is((select string_agg((g ->> 'name') || ' ' || (g ->> 'phone'), ',' order by n) from jsonb_array_elements(tests.e_player(pg_temp.a('luis'), 'C1') -> 'guardians') with ordinality x(g, n)),
  (select string_agg(a.first_name || ' ' || a.last_name || ' ' || ap.phone_e164, ',' order by g.started_at, g.id)
     from app.guardianship g join app.adult a on a.id = g.adult_id join app.adult_private ap on ap.adult_id = a.id
    where g.child_id = tests.child_id('C1') and g.status = 'active'), '[A1] the guardians'' names and phones, in the club''s order');
select is(tests.e_keys(tests.e_player(pg_temp.a('luis'), 'C1') -> 'guardians' -> 0), 'name,phone', '[A3] a guardian: name and phone only');
select is(tests.e_clean(pg_temp.a(who), 'Qzaddr|Qzcity|79999|Qzschool|Qzdistrict|Qzdoctor|\+15125550188|Qzinsurer|QZPOL|@'), 'true',
          '[A3, V] ' || who || ': no address (hidden, withheld or shown), school, doctor, insurance or email')
  from unnest(array['luis', 'kendra', 'cody', 'ray']) who;
select is(tests.e_clean(pg_temp.a(who), (select string_agg(cs.date_of_birth::text, '|') from app.child_sensitive cs)), 'true',
          '[A3] ' || who || ': no birth date') from unnest(array['luis', 'ray', 'cody']) who;

-- only what the family agreed to share
select is(jsonb_array_length(tests.e_player(pg_temp.a('cody'), 'W') -> 'contacts')::text, '1', '[A3] a second contact this club did not ask for stays away');
select is(tests.e_player(pg_temp.a('cody'), 'W') -> 'health' ->> 'note', 'Qznote peanut', '[A3] ... while the note is shared');
select is(tests.e_player(pg_temp.a('luis'), 'C1') ->> 'shared', 'true', '[A4] wording 3: shared');
select is(tests.e_player(pg_temp.a('luis'), 'C2') -> 'health', '{"nothing": true, "note": null}'::jsonb, '[A4] "nothing to tell"');
select is(jsonb_array_length(tests.e_player(pg_temp.a('luis'), 'C2') -> 'contacts')::text, '1', '[A3] no second contact stored: one');

-- earlier wording: C4 (wording 1) on ray's team
select is((select (p ->> 'shared') || '|' || jsonb_typeof(p -> 'health') || '|' || (p ->> 'contacts') || '|' || (p ->> 'guardians') || '|' || (p ->> 'firstName')
             from jsonb_array_elements(tests.e_team(pg_temp.a('ray'), 'Gold') -> 'players') p), 'false|null|[]|[]|C4',
  '[A3, A4, VII] a wording 1 sign-up: the player, nothing shared, even no guardian');
select is(tests.e_copies('ray'), '0', '[IV] ... and nothing is on record as sent to ray');
-- wording 2
select is(tests.rb($s$select tests.d_withdraw('alice', 'C2', 'Chargers') || tests.d_reg_raw('alice', 'Chargers', 'v2', 'C2', 'registration.sharing.v2', null)
                      || tests.run('hal', format('select app.place_registration(%L::uuid, %L::uuid, %s, %L::uuid)', tests.org_id('Chargers'), tests.d_id('v2'), tests.reg_version(tests.d_id('v2')), tests.division_id('Chargers', 'Reg Fall', '3rd–4th')));
                      select tests.run('hal', tests.set_team_sql('Chargers', tests.d_id('v2'), tests.tm('Navy')))$s$,
  $c$(select (p ->> 'shared') || '|' || jsonb_typeof(p -> 'health') || '|' || (p ->> 'contacts') || '|' || (p ->> 'guardians') from (select tests.e_player(tests.e_take('luis'), 'v2') p) x)
     || '|' || tests.q(format('select count(*) from app.emergency_copy where registration_id = %L', tests.d_id('v2')))$c$),
  'false|null|[]|[]|0', '[VII] a wording 2 sign-up shares nothing and is not on record');

-- "not given" is shared with a null note
select is(tests.rb($s$delete from app.child_health where child_id = tests.child_id('C1')$s$,
  $c$(select (p ->> 'shared') || '|' || jsonb_typeof(p -> 'health') from (select tests.e_player(tests.e_take('luis'), 'C1') p) x)$c$), 'true|null',
  '[A4] no note stored: shared, health null');
select is(tests.rb($s$update app.guardianship set status = 'removed', ended_at = now() where child_id = tests.child_id('C1') and adult_id = tests.uid('bob')$s$,
  $c$jsonb_array_length(tests.e_player(tests.e_take('luis'), 'C1') -> 'guardians')::text$c$), '1', '[A3] a removed guardian is not listed');

-- ---------------------------------------------------------------------------------------------------------
-- 4. When it ends
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($s$select tests.run('hal', format('select app.unassign_staff(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
                        tests.assignment_id('kendra', 'Chargers', 'Reg Fall', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Reg Fall', '3rd–4th Navy')))$s$,
  $c$(select (j ? 'teams' and tests.e_team(j, 'Navy') is null and not jsonb_path_exists(j, '$.teams[*].players[*]'))::text from (select tests.e_take('kendra') j) x)$c$),
  'true', '[A3] a coach who left a team gets nothing of it at the next request');
select is(tests.rb($s$select tests.run('hal', tests.set_team_sql('Chargers', tests.d_id('C1'), tests.tm('Gold')))$s$,
  $c$(select (tests.e_player(tests.e_take('luis'), 'C1') is null)::text || '/' || (tests.e_player(tests.e_take('ray'), 'C1') is not null)::text)$c$),
  'true/true', '[A3] a moved child leaves the old coach and reaches the new one');
select is(tests.rb($s$select tests.d_withdraw('alice', 'C1', 'Chargers')$s$,
  $c$(select (tests.e_player(j, 'C1') is null)::text || '/' || (tests.e_player(j, 'C2') is not null)::text from (select tests.e_take('luis') j) x)$c$),
  'true/true', '[A3] a withdrawn sign-up is gone, the teammate stays');
select is(tests.rb($s$select tests.run('hal', tests.set_team_sql('Chargers', tests.d_id('C1'), null)) || tests.run('hal', tests.set_team_sql('Chargers', tests.d_id('C2'), null))
                      || tests.run('hal', format('select app.archive_team(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'), tests.tm('Navy'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th Navy')))$s$,
  $c$(select (j ? 'teams' and tests.e_team(j, 'Navy') is null)::text from (select tests.e_take('luis') j) x)$c$), 'true', '[A3] an archived team is left out');
select is(tests.rb($s$select tests.d_end_season('Chargers', 0)$s$,
  $c$(select (tests.e_team(j, 'Navy') ->> 'lastDay') = app.org_today(tests.org_id('Chargers'))::text from (select tests.e_take('luis') j) x)::text$c$),
  'true', '[A3] on the season''s last day, in the club''s own date, the team is still there');
select is(tests.rb($s$select tests.d_end_season('Chargers', 1)$s$,
  $c$(select (j ? 'teams' and tests.e_team(j, 'Navy') is null)::text from (select tests.e_take('luis') j) x)$c$), 'true', '[A3] the day after: left out');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The first sending is recorded, once
-- ---------------------------------------------------------------------------------------------------------
-- so far: luis C1, C2; kendra C1, C2; cody W
select is(tests.d_audits('registration.emergency_sent'), 5, '[IV] one entry per coach and sign-up');
select is(tests.e_copies('luis') || '/' || tests.e_copies('kendra') || '/' || tests.e_copies('cody') || '/' || tests.e_copies('hal'), '2/2/1/0',
  '[IV] whose notes went to which coach');
create temp table again as select p, tests.e_take(p) from unnest(array['luis', 'luis', 'kendra', 'cody']) p;
select is(tests.d_audits('registration.emergency_sent') || '/' || tests.e_copies('luis'), '5/2', '[IV] taking again records nothing new');
select is(tests.q(format($q$select string_agg(distinct (x.before is null)::text || ' ' || tests.e_keys(x.after), ';') from audit.entry x
    where x.action = 'registration.emergency_sent'$q$)), 'true childFirstName,childLastName,orgName,seasonName,teamName',
  '[IV] the entry: the names only, no before');
select is(tests.q(format($q$select (x.after ->> 'teamName') || '|' || (x.after ->> 'orgName') || '|' || (x.child_id = tests.child_id('C1'))::text || '|' || (x.organization_ids = array[tests.org_id('Chargers')])::text
    from audit.entry x where x.action = 'registration.emergency_sent' and x.actor_adult_id = %L and x.after ->> 'childFirstName' = 'C1'$q$, tests.uid('luis'))),
  '3rd–4th Navy|Chargers|true|true', '[IV] ... who, which child, which club and team');
select is(tests.d_leaks('Qzaddr|Qznote|Qzdoctor|Qzcontact|\+1512555|Qzschool|QZPOL|Qzinsurer') || '|' || (tests.d_audits('registration.emergency_sent') > 0)::text,
  '0/0/0/0|true', '[IV] no health text, contact or phone in audit, notices or push, with sendings on record');
select is(tests.q($$select count(*) || '/' || count(*) filter (where x::text ~ '\+1[0-9]{10}|Qz') from audit.entry x where x.action like 'registration.emergency%'$$), '5/0',
  '[IV] ... and no phone number at all in these entries');

select * from finish();
rollback;
