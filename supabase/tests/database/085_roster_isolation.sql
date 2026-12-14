-- 085_roster_isolation.sql  (010 T002, tests-first; SC-005, FR-010, FR-011, FR-012, FR-013, FR-014, Principle I, II; data-model §2.7, §3.4, §6, §8 "Named checks in 085")
-- Persona x team_spot x 4 operations, persona x my_team_roster, persona x my_child_registrations, persona x season_roster_counts and persona x
-- the two commands, in the 010 world: THREE orgs (Chargers and Mustangs in HCYFL, Wimberley standalone), a coach of the team, a coach of another team in
-- the same org, an admin who also coaches (ida), a coach whose assignment ended (cody), a coach removed from staff (rex), registrar, treasurer, a league
-- admin (carla; dana is also a league admin of HCYFL), a removed guardian (gus), a guardian of another child, outsiders. No new policy on family tables or
-- audit.entry (policy hashes captured from the live database at migration 63, before 010).
-- World: seed_all_010 (helpers-010.sql). Hand counts (helpers-010.sql header): team_spot rows Chargers 3 (C1 Navy, C4 Navy ended, C4 Gold), Wimberley 1,
-- Mustangs 1. my_team_roster: Navy = C1 only (C4 moved to Gold), Gold = C4 only.
begin;
select plan(224);

select tests.seed_all_010();

-- the four columns a coach gets for one child: 'first|last|grade|age' (age from first principles at the season's "as of" date)
create function tests.row085(p_child text, p_grade text) returns text language sql as $f$
  select tests.q(format($q$select %L || '|' || (select last_name from app.child where id = tests.child_id(%L)) || '|' || %L || '|' || tests.years(cs.date_of_birth, tests.as_of('Chargers'))::text from app.child_sensitive cs where cs.child_id = tests.child_id(%L)$q$, p_child, p_child, p_grade, p_child)) $f$;
create function tests.roster085(p_who text, p_team text) returns text language sql as $f$
  select tests.qrows_as(p_who, format($q$select first_name || '|' || last_name || '|' || grade::text || '|' || age_on_as_of::text from app.my_team_roster(tests.tm(%L))$q$, p_team)) $f$;

create function tests.sv085(p_reg text, p_team text, p_who text) returns text language sql as $f$
  select 'select tests.authenticate_as_adult(' || quote_literal(p_who) || '); ' || tests.set_team_sql('Chargers', tests.rid(p_reg), tests.tm(p_team)) $f$;

select is(tests.q($$select count(*) from app.team_spot$$), '5', 'premise: the 010 world exists (5 team spots), so the "sees nothing" checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. persona x team_spot: SELECT (FR-010, FR-014: only admins who read registrations, only their own org)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.matrix_check(v.p, 'app.team_spot', 'SELECT', v.e), v.e, format('[FR-014, SC-005] %s reads %s team_spot rows', v.p, v.e))
  from (values ('hal', '3'), ('ida', '3'), ('dana', '1'), ('pia', '1'),
               ('hal_stale', '0'), ('hal_nocheck', '0'), ('jon', '0'), ('kim', '0'), ('lee', '0'), ('mia', '0'),
               ('alice', '0'), ('bob', '0'), ('gus', '0'), ('evan', '0'), ('fay', '0'), ('olga', '0'), ('nina', '0'), ('alice_revoked', '0'),
               ('luis', '0'), ('kendra', '0'), ('ray', '0'), ('cody', '0'), ('rex', '0'), ('priya', '0'), ('tom', '0'), ('carla', '0'),
               ('anon', '42501'), ('service_role', '42501'), ('sm_operator', '42501'), ('api_service', '42501')) v(p, e)
 order by v.p;
select is(tests.matrix_check(p, 'app.team_spot', o, '42501'), '42501', format('[Principle I, §2.7] %s cannot %s team_spot directly', p, o))
  from unnest(array['hal', 'ida', 'dana', 'pia', 'luis', 'alice', 'carla', 'priya', 'tom', 'anon', 'service_role', 'sm_operator', 'api_service']) p
  cross join unnest(array['INSERT', 'UPDATE', 'DELETE']) o
 order by p, o;
select is(tests.q_as('hal', $$select count(*) from app.team_spot where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('hal', $$select count(*) from app.team_spot where organization_id <> tests.org_id('Chargers')$$),
  '3/0', '[FR-014, SC-005] hal reads the 3 Chargers spots (one ended) and none of Wimberley''s or Mustangs'' (another org, same league or standalone)');
select is(tests.q_as('dana', $$select count(*) from app.team_spot where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('dana', $$select count(*) from app.team_spot where organization_id = tests.org_id('Mustangs')$$),
  '0/1', '[Principle I, 008a] dana is a Mustangs admin AND a league admin of HCYFL (which holds Chargers): the league role reads no Chargers spot (access across orgs needs an explicit grant)');
select is(tests.q_as('dana', $$select count(*) from app.season_registration where child_id = tests.child_id('C3') and organization_id = tests.org_id('Chargers')$$),
  '2', '[FR-013, data-model §8] as C3''s guardian dana reads her child''s two Chargers registrations (the removed one and the active one), which carry team_id, but no spot row');
select is(tests.q_as('alice', $$select count(*) from app.season_registration where team_id is not null$$) || '/' || tests.q_as('bob', $$select count(*) from app.season_registration where team_id is not null$$),
  '3/2', '[FR-013] alice reads the team_id of C1''s two active registrations and of C4''s; bob (guardian of C1 only) reads C1''s two and not C4''s');

-- ---------------------------------------------------------------------------------------------------------
-- 2. persona x my_team_roster (FR-010, FR-012; the named checks of data-model §8)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.roster085('luis', 'Navy'), tests.row085('C1', '3'), '[US3-AS1, FR-012, SC-005] luis gets exactly C1''s four columns from Reg Fall Navy: first name, last name, grade, age');
select is(tests.roster085('kendra', 'Navy'), tests.row085('C1', '3'), '[US3-AS1] kendra (assistant) the same');
select is(tests.roster085('ray', 'Gold'), tests.row085('C4', '4'), '[US3-AS1] ray (head of Gold) gets C4 only: C4 moved from Navy to Gold, so Navy does not list it any more');
select is(tests.roster085('ida', 'Gold'), tests.row085('C4', '4'), '[US3-AS3, FR-012] ida (a Chargers admin AND an assistant coach of Gold) gets the coach''s four columns for C4, although her admin views show more');
select is(tests.err_as('luis', $$select * from app.my_team_roster(tests.tm('Gold'))$$) || '/' || tests.err_as('luis', $$select * from app.my_team_roster(tests.tm('White'))$$)
          || '/' || tests.err_as('luis', $$select * from app.my_team_roster(tests.tm('5thNavy'))$$), 'SM001/SM001/SM001',
  '[FR-010, SC-005] luis is refused (SM001) for another team of his org: Gold, White, 5th Navy');
select is(tests.err_as('luis', $$select * from app.my_team_roster(tests.tm('Wim'))$$) || '/' || tests.err_as('luis', $$select * from app.my_team_roster(tests.tm('Reg8U'))$$)
          || '/' || tests.err_as('luis', $$select * from app.my_team_roster(tests.team_id('Chargers', 'Fall 2027', '3rd–4th White'))$$) || '/' || tests.err_as('luis', $$select * from app.my_team_roster(null)$$)
          || '/' || tests.err_as('luis', $$select * from app.my_team_roster(gen_random_uuid())$$), 'SM001/SM001/SM001/SM001/SM001',
  '[FR-010, FR-014] ... and for another org''s teams (Wimberley, Mustangs), another season''s team of his own org that he is not on (Fall 2027 White; luis does coach Fall 2027 Navy), a null team and a team that does not exist: all SM001 (a team that does not exist looks like one that is not his)');
select is(tests.err_as('ray', $$select * from app.my_team_roster(tests.tm('Navy'))$$) || '/' || tests.err_as('ida', $$select * from app.my_team_roster(tests.tm('Navy'))$$), 'SM001/SM001',
  '[FR-010, data-model §8] ray and ida (coaches of Gold) are refused Navy');
select is(tests.q_as(v.p, $$select count(*) from app.my_team_roster(tests.tm('Navy'))$$), v.e, format('[FR-010, FR-014, SC-005] %s: %s from Navy', v.p, v.e))
  from (values ('luis', '1'), ('kendra', '1'), ('ray', 'ERROR:SM001'), ('ida', 'ERROR:SM001'), ('cody', 'ERROR:SM001'), ('rex', 'ERROR:SM001'), ('priya', 'ERROR:SM001'), ('tom', 'ERROR:SM001'),
               ('carla', 'ERROR:SM001'), ('olga', 'ERROR:SM001'), ('hal', 'ERROR:SM001'), ('dana', 'ERROR:SM001'), ('pia', 'ERROR:SM001'), ('alice', 'ERROR:SM001'), ('bob', 'ERROR:SM001'),
               ('gus', 'ERROR:SM001'), ('evan', 'ERROR:SM001'), ('fay', 'ERROR:SM001'), ('jon', 'ERROR:SM001'), ('hal_stale', 'ERROR:SM001'))
       v(p, e)
 order by v.p;
select is(tests.err_as('hal', $$select * from app.my_team_roster(tests.tm('Navy'))$$) || '/' || tests.err_as('hal', $$select * from app.my_team_roster(tests.tm('Gold'))$$), 'SM001/SM001',
  '[FR-010, research R2] an org admin who holds no coach assignment reads rosters through registrations.read, not through the coach read: hal gets SM001 here for every team');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.unassign_staff(tests.org_id('Chargers'), tests.assignment_id('ray', 'Chargers', 'Reg Fall', '3rd–4th Gold'), tests.assignment_version('ray', 'Chargers', 'Reg Fall', '3rd–4th Gold'))$$,
                   $c$tests.err_as('ray', 'select * from app.my_team_roster(tests.tm(''Gold''))')$c$), 'SM001', '[US3-AS4, 006] a coach whose assignment ended can no longer read the roster (the next request)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('luis', 'Chargers'), (select array_agg(a.id) from app.team_assignment a where a.membership_id = tests.membership_id('luis', 'Chargers') and a.status = 'active'))$$,
                   $c$tests.err_as('luis', 'select * from app.my_team_roster(tests.tm(''Navy''))')$c$), 'SM001', '[US3-AS4, 006] a coach removed from staff: the roster leaves their view at once');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), null) || $$; select app.archive_team(tests.org_id('Chargers'), tests.tm('Navy'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th Navy'))$$,
                   $c$tests.err_as('luis', 'select * from app.my_team_roster(tests.tm(''Navy''))')$c$), 'SM001', '[US3-AS4, 006] an archived team: SM001 for its coach (team and season not archived, the own-team rule)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   $c$tests.err_as('luis', 'select * from app.my_team_roster(tests.tm(''Navy''))') || '/' || tests.q('select count(*) from app.team_spot where registration_id = tests.rid(''C1'')')$c$), 'SM001/1',
  '[US3-AS4, FR-009] an archived season: the coach is refused, the spot itself is untouched (rosters stay readable to admins)');
select is(tests.rb($$select tests.add_guardian('C1', 'alice', 'luis', 'grandparent')$$, $c$tests.roster085('luis', 'Navy')$c$), tests.row085('C1', '3'),
  '[spec Edge Cases] a coach who is also a guardian of a player gets the same four columns for that child as for any other');
select is(tests.rb($$select tests.add_guardian('C1', 'alice', 'luis', 'grandparent')$$, $c$tests.err_as('luis', 'select * from app.my_team_roster(tests.tm(''Gold''))')$c$), 'SM001',
  '[FR-010] ... and being a guardian of C1 gives no access to another team''s roster');
select is(tests.q_as('luis', $$select count(*) from app.season_registration$$) || '/' || tests.q_as('luis', $$select count(*) from app.child$$) || '/' || tests.q_as('luis', $$select count(*) from app.child_sensitive$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.team_spot$$) || '/' || tests.q_as('luis', $$select count(*) from app.guardianship$$), '0/0/0/0/0',
  '[Principle II, FR-012, ADR 0015] a coach reads no row of season_registration, child, child_sensitive, team_spot or guardianship directly: only my_team_roster');
select is(tests.q_as('luis', $$select count(*) from app.adult where id <> (select authz.current_adult_id())$$) || '/' || tests.q_as('luis', $$select count(*) from app.adult_private where adult_id <> (select authz.current_adult_id())$$), '0/0',
  '[FR-012] ... nor a guardian''s name, phone or email');

-- ---------------------------------------------------------------------------------------------------------
-- 3. persona x my_child_registrations: the guardian's team and coaches (FR-013, US4-AS4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('alice', $$select org_name || ':' || coalesce(team_name, '-') from app.my_child_registrations(tests.child_id('C1'))$$), tests.srt('Chargers:3rd–4th Navy', 'Wimberley:3rd–4th Wim'),
  '[US4-AS1, SC-005] alice reads C1''s two rows: Navy at Chargers and Wim at Wimberley (a team in each of two orgs)');
select is(tests.qrows_as('bob', $$select org_name || ':' || coalesce(team_name, '-') from app.my_child_registrations(tests.child_id('C1'))$$), tests.srt('Chargers:3rd–4th Navy', 'Wimberley:3rd–4th Wim'),
  '[Principle V] bob, the other guardian, reads the same two rows');
select is(tests.qrows_as('dana', $$select org_name || ':' || coalesce(team_name, '-') from app.my_child_registrations(tests.child_id('C3'))$$), tests.srt('Chargers:-', 'Mustangs:8U Reg'),
  '[data-model §8] dana reads C3''s rows: no team in Chargers (5th), 8U Reg in Mustangs');
select is(tests.qrows_as('alice', $$select coalesce(team_name, '-') from app.my_child_registrations(tests.child_id('C2'))$$), '-', '[FR-013] C2 (alice''s other child, "Needs a division") has no team');
select is(tests.qrows_as(p, $$select org_name || ':' || coalesce(team_name, '-') from app.my_child_registrations(tests.child_id('C1'))$$), '<none>', format('[FR-013, US4-AS4] %s reads no team of C1 through the guardian view', p))
  from unnest(array['gus', 'olga', 'evan', 'fay', 'dana', 'luis', 'kendra', 'ray', 'hal', 'ida', 'pia', 'carla', 'priya', 'tom']) p order by p;
select is(tests.qrows_as('alice', $$select team_name from app.my_child_registrations(tests.child_id('C3'))$$), '<none>', '[US4-AS4] alice cannot read C3''s team (another family''s child)');
select is(tests.q_as('alice', $$select (select string_agg(a ->> 'firstName', ',' order by a ->> 'firstName') from jsonb_array_elements(team_staff) a) from app.my_child_registrations(tests.child_id('C1')) where org_name = 'Chargers'$$), 'Kendra,Luis',
  '[FR-013, F8] alice sees the Navy coaches by name: Luis and Kendra (ray and ida coach Gold, not Navy)');
select is(tests.q_as('alice', $$select team_staff::text from app.my_child_registrations(tests.child_id('C1')) where org_name = 'Wimberley'$$), '[]',
  '[FR-013] a team with no coach: an empty list, not null (null means no team)');
select is(tests.q_as('alice', $$select coalesce(string_agg(distinct k, ',' order by k), 'none') from app.my_child_registrations(tests.child_id('C1')) r, jsonb_array_elements(r.team_staff) a, jsonb_object_keys(a) k$$),
  'firstName,isHead,lastName,roleLabel,rolePluralLabel', '[FR-013, Principle II] a coach entry holds exactly those five keys: no adult id, no phone, no email, no MFA state, no role key');
select is(tests.q_as('alice', $$select count(*) from app.my_child_registrations(tests.child_id('C1')) r where r.team_staff::text ~* '(\+1|@|phone|email|contact|adult|key)'$$), '0',
  '[FR-013] the staff text contains no phone, email, contact or id');
select is(tests.q_as('alice', $$select count(*) from app.my_child_registrations(tests.child_id('C1')) r where r.team_staff::text ~* 'Hal|Dawson|Ray'$$), '0',
  '[FR-013, F8] no coach of another team and no admin appears in Navy''s staff line');

-- ---------------------------------------------------------------------------------------------------------
-- 4. persona x season_roster_counts: zero rows for non-readers (one source of every count; data-model §3.4)
-- ---------------------------------------------------------------------------------------------------------
-- Rows for a readable org: one per team (Chargers 4, Mustangs 1, Wimberley 1) + one division_no_team per division (Chargers 4, Mustangs 1, Wimberley 1)
-- + needs_division + season_no_team + season_total (3): Chargers 4 + 4 + 3 = 11; Mustangs and Wimberley 1 + 1 + 3 = 5.
select is(tests.q_as(v.p, format($q$select count(*) from app.season_roster_counts(tests.org_id(%L), tests.season_id(%L, 'Reg Fall'))$q$, v.o, v.o)), v.e,
  format('[FR-010, FR-014] %s reads %s count rows for %s', v.p, v.e, v.o))
  from (values ('hal', 'Chargers', '11'), ('ida', 'Chargers', '11'), ('dana', 'Mustangs', '5'), ('pia', 'Wimberley', '5'),
               ('dana', 'Chargers', '0'), ('pia', 'Chargers', '0'), ('hal', 'Mustangs', '0'), ('hal', 'Wimberley', '0'),
               ('luis', 'Chargers', '0'), ('kendra', 'Chargers', '0'), ('ray', 'Chargers', '0'), ('priya', 'Chargers', '0'), ('tom', 'Chargers', '0'),
               ('carla', 'Chargers', '0'), ('carla', 'Mustangs', '0'), ('alice', 'Chargers', '0'), ('bob', 'Chargers', '0'), ('gus', 'Chargers', '0'),
               ('olga', 'Chargers', '0'), ('rex', 'Chargers', '0'), ('cody', 'Chargers', '0')) v(p, o, e)
 order by v.o, v.p;
select is(tests.q_as('hal', $$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Mustangs', 'Reg Fall'))$$), '0',
  '[Principle I] hal''s org with a season of another org: no rows (not an error, not the other org''s counts)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. persona x the two commands: only an admin of the org (Principle I; FR-010, FR-014)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(v.p, tests.set_team_sql(v.o, tests.rid(v.r), tests.tm(v.t))), v.e, format('[FR-010, FR-014] set_registration_team: %s in %s on registration %s -> %s', v.p, v.o, v.r, v.e))
  from (values ('alice', 'Chargers', 'C1', 'Gold', 'SM001'), ('bob', 'Chargers', 'C1', 'Gold', 'SM001'), ('luis', 'Chargers', 'C1', 'Gold', 'SM001'), ('kendra', 'Chargers', 'C1', 'Gold', 'SM001'),
               ('ray', 'Chargers', 'C1', 'Gold', 'SM001'), ('priya', 'Chargers', 'C1', 'Gold', 'SM001'), ('tom', 'Chargers', 'C1', 'Gold', 'SM001'), ('carla', 'Chargers', 'C1', 'Gold', 'SM001'),
               ('olga', 'Chargers', 'C1', 'Gold', 'SM001'), ('gus', 'Chargers', 'C1', 'Gold', 'SM001'), ('rex', 'Chargers', 'C1', 'Gold', 'SM001'),
               ('dana', 'Chargers', 'C1', 'Gold', 'SM001'), ('pia', 'Chargers', 'C1', 'Gold', 'SM001'), ('jon', 'Chargers', 'C1', 'Gold', 'SM001'),
               ('hal_stale', 'Chargers', 'C1', 'Gold', 'SM016'), ('hal_nocheck', 'Chargers', 'C1', 'Gold', 'SM016'),
               ('hal', 'Mustangs', 'M3', 'Reg8U', 'SM001'), ('hal', 'Wimberley', 'W1', 'Wim', 'SM001'))
       v(p, o, r, t, e)
 order by v.p, v.o;
select is(tests.err_as('hal', tests.set_team_sql('Chargers', tests.rid('M3'), tests.tm('Gold'))) || '/' || tests.err_as('hal', tests.set_team_sql('Chargers', tests.rid('W1'), tests.tm('Gold'))), 'SM023/SM023',
  '[Principle I, FR-014] hal naming his own org but another org''s registration (Mustangs'' C3, Wimberley''s C1): SM023, the same as a registration that does not exist');
select is(tests.err_detail_as('hal', tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('Wim'))) || '/' || tests.err_detail_as('hal', tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('Reg8U'))),
  'SM023:teamId/SM023:teamId', '[Principle I, FR-002] hal putting his own org''s registration on ANOTHER org''s team (Wimberley, Mustangs): SM023 teamId');
select is(tests.err_as(p, tests.add_sql('Chargers', tests.tm('Gold'), '[]'::jsonb)) || '/' || tests.err_as(p, tests.add_sql('Chargers', tests.tm('Gold'), tests.items(tests.rid('C1')))), 'SM001/SM001',
  format('[FR-010, FR-014] add_registrations_to_team: %s is refused before the items are even looked at (SM001 for empty and for valid items)', p))
  from unnest(array['alice', 'luis', 'ray', 'priya', 'tom', 'carla', 'dana', 'pia', 'gus', 'olga']) p order by p;
select is(tests.err_as('hal_stale', tests.add_sql('Chargers', tests.tm('Gold'), tests.items(tests.rid('C1')))) || '/' || tests.err_as('hal_nocheck', tests.add_sql('Chargers', tests.tm('Gold'), tests.items(tests.rid('C1')))),
  'SM016/SM016', '[FR-010, 002] rosters.manage needs the MFA check: an admin without a fresh one is refused (SM016)');
select is(tests.err_detail_as('hal', tests.add_sql('Chargers', tests.tm('Wim'), tests.items(tests.rid('C1')))) || '/' || tests.err_detail_as('hal', tests.add_sql('Chargers', tests.tm('Reg8U'), tests.items(tests.rid('C1')))),
  'SM023:teamId/SM023:teamId', '[Principle I] add_registrations_to_team with another org''s team: SM023 teamId (a team of another org looks like a missing one)');
select is(tests.err_as('hal', tests.add_sql('Chargers', tests.tm('Gold'), jsonb_build_array(jsonb_build_object('registrationId', tests.rid('M3'), 'expectedVersion', tests.reg_version(tests.rid('M3')))))), 'SM023',
  '[Principle I, 006/007 lesson] a registration of another org in the list (the server holds a row the caller cannot see): SM023, nothing saved');
select is(tests.rb('', $c$tests.err_as('hal', tests.add_sql('Chargers', tests.tm('Gold'), tests.items(tests.rid('C1'), tests.rid('M3')))) || '/' || tests.spots(tests.rid('C1')) || '/' || tests.spots(tests.rid('M3'))$c$),
  'SM023/3rd–4th Navy=current/8U Reg=current', '[FR-003, Principle I] ... even with a valid first row: the whole save is refused and C1 is still on Navy');

select is(tests.q($$select (select count(*) from pg_proc p cross join unnest(array['anon', 'service_role', 'sm_operator', 'api_service']) r
                          where p.pronamespace = 'app'::regnamespace and p.proname in ('set_registration_team', 'add_registrations_to_team', 'my_team_roster', 'my_child_registrations', 'age_on', 'season_roster_counts')
                            and has_function_privilege(r, p.oid, 'EXECUTE'))::text
                    || '/' || (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('set_registration_team', 'add_registrations_to_team', 'my_team_roster', 'my_child_registrations', 'age_on', 'season_roster_counts'))::text$$),
  '0/6', '[Principle I, CLAUDE.md, data-model §3.5] anon, service_role, sm_operator and api_service (NOINHERIT: it runs each request as authenticated) cannot execute any of the six new or re-created functions, which exist');

-- ---------------------------------------------------------------------------------------------------------
-- 6. audit.entry: who reads the roster entries (Principle I, IV; data-model §2.7, §4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as(v.p, $$select count(*) from audit.entry where action like 'registration.team%'$$), v.e, format('[FR-014, FR-015] %s reads %s roster entries', v.p, v.e))
  from (values ('hal', '3'), ('ida', '3'), ('pia', '1'), ('dana', '1'), ('alice', '4'), ('bob', '2'), ('gus', '0'), ('luis', '0'), ('kendra', '0'), ('ray', '0'),
               ('priya', '0'), ('tom', '0'), ('carla', '0'), ('olga', '0'), ('evan', '0'), ('fay', '0')) v(p, e)
 order by v.p;

-- ---------------------------------------------------------------------------------------------------------
-- 7. No new policy on family tables or audit.entry (the references are from the live database at migration 63, 2026-12-05)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select md5(string_agg(policyname || ':' || cmd || ':' || coalesce(qual, '') || ':' || coalesce(with_check, ''), '|' order by policyname)) || '/' || count(*)
                              from pg_policies where schemaname = %L and tablename = %L$q$, v.s, v.t)), v.h || '/1', format('[FR-013, data-model §2.7] %s.%s: exactly its one policy, text unchanged', v.s, v.t))
  from (values ('app', 'adult', '788cc2bf9d38e453a5390916a81fc59a'), ('app', 'adult_private', 'b486c858c77c1a79e513fe02fc686392'), ('app', 'child', '609a36c3647e5c6febbde443ac81aeb1'),
               ('app', 'child_sensitive', '1ea95d7c46ce0f2944b03a4bfc9a3c59'), ('app', 'guardianship', '7c66a3542dc77d0f4a16c3b0a1eac9f1'), ('app', 'season_registration', '4a763823cb0ea1b702a2372a1f47c3c3'),
               ('app', 'team', '46123c0778c8a5de02c619606f3fd855'), ('app', 'team_assignment', '8fffadffb7943947d26fa30f68fa3d90'), ('audit', 'entry', 'c49ac2a3a40b3d6d068507720f162e22')) v(s, t, h)
 order by v.t;
select is(tests.q($$select (qual ~ 'my_org_ids_with' and qual ~ 'registrations\.read' and qual !~ 'my_active_child_ids' and qual !~ 'my_team')::text from pg_policies where schemaname = 'app' and tablename = 'team_spot'$$), 'true',
  '[FR-010, data-model §2.7] team_spot_select reads through authz.my_org_ids_with(registrations.read) and has no guardian or coach branch');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Roles stay data (FR-010, ADR 0015; the 039 case for 010: another role gets roster access with NO policy or code change)
-- ---------------------------------------------------------------------------------------------------------
create function tests.hash085() returns text language sql security definer set search_path = '' as $f$
  select md5(coalesce((select string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || ':' || coalesce(with_check, ''), '|' order by schemaname, tablename, policyname) from pg_policies where schemaname in ('app', 'audit')), '')
          || coalesce((select string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || p.prosrc, '|' order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
                         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'authz')), '')) $f$;
-- olga becomes the holder of a role defined later: org-wide (needs the second step) or team-scoped (no second step)
create function tests.orgrole085(p_perms text) returns text language sql as $f$
  select format($q$select ops.define_role('ros085', 'Roster helper', 'Roster helpers', 'Puts children on teams.', true, 'org'::app.role_scope, true, null, null, 60::smallint, %L::app.permission_key[]);
                   select tests.add_staff('Chargers', 'hal', 'olga', 'ros085', null, null, 'ros085'); select tests.enroll_mfa('olga'); select tests.pass_mfa('olga')$q$, p_perms) $f$;
create function tests.teamrole085(p_perms text) returns text language sql as $f$
  select format($q$select ops.define_role('tros085', 'Team helper', 'Team helpers', 'Sees the team and its roster.', false, 'team'::app.role_scope, true, null, null, 61::smallint, %L::app.permission_key[]);
                   select tests.add_staff('Chargers', 'hal', 'olga', 'tros085', tests.tm('Navy'), null, 'tros085')$q$, p_perms) $f$;
select is(tests.rb(tests.orgrole085('{season_setup.read,registrations.read,rosters.manage}'), format('tests.err_as(%L, %L)', 'olga', tests.set_team_sql('Chargers', tests.rid('C3'), tests.tm('5thNavy')))), 'none',
  '[FR-010, ADR 0015, 039] a role defined later with season_setup.read + registrations.read + rosters.manage puts a child on a team: no policy or function was changed to allow it');
select is(tests.rb(tests.orgrole085('{season_setup.read,registrations.read,rosters.manage}') || '; ' || tests.sv085('C3', '5thNavy', 'olga'), $c$tests.spots(tests.rid('C3')) || '/' || tests.q_as('olga', 'select count(*) from app.team_spot where organization_id = tests.org_id(''Chargers'')')$c$), '5th Navy=current/4',
  '[FR-010, ADR 0015] the new role''s change is on record, and it reads the 4 Chargers spots (registrations.read): the roles-as-data rule holds for rosters');
select is(tests.rb(tests.orgrole085('{season_setup.read,registrations.read,rosters.manage}'), format('tests.err_as(%L, %L)', 'olga', format('select app.place_registration(tests.org_id(''Chargers''), %L::uuid, tests.reg_version(%L::uuid), %L::uuid)', tests.rid('C3'), tests.rid('C3'), tests.division_id('Chargers', 'Reg Fall', '6th')))), 'SM001',
  '[FR-010] ... the same role holds no registrations.manage: moving a registration to another division is refused (SM001): rosters.manage and registrations.manage are separate');
select is(tests.rb(tests.orgrole085('{season_setup.read,registrations.read}'), format('tests.err_as(%L, %L)', 'olga', tests.set_team_sql('Chargers', tests.rid('C3'), tests.tm('5thNavy')))), 'SM001',
  '[FR-010] a role that reads registrations but lacks rosters.manage cannot put a child on a team (SM001)');
select is(tests.rb(tests.orgrole085('{season_setup.read,registrations.read,rosters.manage}'), format('(tests.hash085() = %L)::text', tests.hash085())), 'true',
  '[FR-010, SC-005 of 006] defining and assigning the role changed no policy and no app or authz function body');
select is(tests.rb(tests.teamrole085('{own_teams.read,own_team_rosters.read}'), $c$tests.q_as('olga', 'select count(*) from app.my_team_roster(tests.tm(''Navy''))') || '/' || tests.err_as('olga', 'select * from app.my_team_roster(tests.tm(''Gold''))')$c$), '1/SM001',
  '[FR-010, US3] a team role holding own_teams.read + own_team_rosters.read reads its own team''s roster (1 player: C1) and no other team''s, with no code or policy change');
select is(tests.rb(tests.teamrole085('{own_teams.read}'), $c$tests.err_as('olga', 'select * from app.my_team_roster(tests.tm(''Navy''))')$c$), 'SM001',
  '[FR-010, research R2] a team role holding only own_teams.read opens its team page but NOT the roster: own_team_rosters.read is a separate permission');

select * from finish();
rollback;
