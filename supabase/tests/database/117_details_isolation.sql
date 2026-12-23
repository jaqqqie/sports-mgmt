-- 117_details_isolation.sql  (047, tests-first; brief A5, A6, "Interfaces"; ADR 0029; Principle I, II, IV)
-- Who reads a child's details, only what was shared, the 30-day end, and every opening audited.
-- World (tests.seed_all_010): Chargers (hal, ida admins; luis coach of C1's team, priya registrar, tom treasurer), Mustangs (dana, jon),
-- Wimberley (pia). League admins: carla, dana. Families: alice + bob (separated) with C1, alice alone with the sibling C2; dana with C3.
begin;
select plan(230);

set local check_function_bodies = off;
select tests.seed_all_010();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Catalog: the functions and tables
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select coalesce(string_agg(distinct p.prosecdef::text || ' ' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
            || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
            || (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text, ';'), 'missing')
          from pg_proc p where p.pronamespace = %L::regnamespace and p.proname = %L$q$, ns, fn)),
          'true "" truefalse', '[Principle I] ' || ns || '.' || fn || ': definer, empty search_path, authenticated only')
  from (values ('app','season_questions_for_org'), ('app','set_season_questions'), ('app','my_child_details'), ('app','save_child_details'),
               ('app','register_child'), ('app','registration_details_for_org'), ('app','open_private_details'), ('app','hide_address'),
               ('app','show_address'), ('authz','address_hidden_from_me')) v(ns, fn);
select is(tests.q(format($q$select (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text
          from pg_proc p where p.pronamespace = %L::regnamespace and p.proname = %L$q$, ns, fn)), 'false',
          '[Principle I] ' || ns || '.' || fn || ' is not open to anon')
  from (values ('app','season_items'), ('authz','address_hidden_from')) v(ns, fn);
select is(tests.q(format('select relrowsecurity::text from pg_class where oid = to_regclass(%L)', 'app.' || t)), 'true', '[Principle I] RLS on app.' || t)
  from unnest(array['season_questions','child_address','child_contact','child_health','child_doctor','child_insurance','child_school',
                    'registration_answers','address_restriction']) t;

-- permissions: the org admin only
select is(tests.q_as(who, format('select authz.holds_permission(tests.org_id(''Chargers''), %L)', perm)), expect,
          '[A6] ' || who || ' holds ' || perm || ': ' || expect)
  from unnest(array['registration_details.read','guardian_restrictions.manage']) perm,
       (values ('hal','true'), ('ida','true'), ('priya','false'), ('tom','false'), ('luis','false'), ('carla','false'), ('dana','false')) v(who, expect);

-- ---------------------------------------------------------------------------------------------------------
-- 2. Sign-ups under versions 1 and 2 share nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_save('alice', 'C1', tests.d_values('address','contact_1','contact_2','health','doctor','insurance','school')), 'none',
  '[A6] alice stores every child item for C1');
select is(tests.d_save('alice', 'C2', tests.d_values('address','contact_1','health')), 'none', '[A6] ... and the required ones for C2');
select is(tests.d_save('dana', 'C3', tests.d_values('address','contact_1','health')), 'none', '[A6] dana stores C3''s');
select is(tests.d_club('hal', 'Chargers', 'nothing'), '<null>', 'premise: an unknown sign-up reads null');
select is(tests.q_as('hal', format('select app.registration_details_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.registration_id('C1', 'Chargers', 'Reg Fall'))), '<null>', '[A6] a version 1 sign-up shares none of the new details');
select is(tests.err_as('hal', format('select app.open_private_details(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.registration_id('C1', 'Chargers', 'Reg Fall'))), 'SM001', '[A6] ... and nothing can be opened');
select is(tests.d_withdraw('alice', 'C1', 'Chargers'), 'none', 'setup: C1 leaves the v1 sign-up');
select is(tests.d_withdraw('alice', 'C2', 'Chargers'), 'none', 'setup: C2 leaves the v1 sign-up');
select is(tests.d_reg_raw('alice', 'Chargers', 'v2bad', 'C1', 'registration.sharing.v2', '{"questionsVersion":0,"seen":{},"addressWithheld":false,"answers":{}}'),
  'SM009:', '[A6] version 2 takes no details');
select is(tests.d_reg_raw('alice', 'Chargers', 'C2v2', 'C2', 'registration.sharing.v2', null), 'none', '[A6] version 2 is still accepted without them');
select is(tests.d_club('hal', 'Chargers', 'C2v2'), '<null>', '[A6] ... and shares nothing');
select is(tests.err_as('hal', format('select app.open_private_details(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.d_id('C2v2'))), 'SM001',
  '[A6] ... nothing to open');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Version 3: only what was asked at that sign-up
-- ---------------------------------------------------------------------------------------------------------
-- Chargers asks contact 2 and doctor, not school or insurance.
select is(tests.d_set_q('hal', 'Chargers', 0, array['contact_2','doctor']), 'none', 'setup: Chargers'' questions');
select is(tests.d_reg('alice', 'Chargers', 'C1', 'C1'), 'none', '[A6] C1 signs up with version 3');
select is(tests.d_club(who, 'Chargers', 'C1', '{contacts,contact_1,phone}'), '+15125550177', '[A5] ' || who || ' reads the sign-up''s answers')
  from unnest(array['hal','ida']) who;
select is(tests.d_club('hal', 'Chargers', 'C1', '{contacts,contact_2,name}'), 'Qzcontact Two', '[A5] contact 2 was asked');
select is(tests.d_club('hal', 'Chargers', 'C1', '{school}'), '<null>', '[A6] school was not asked: not shown although stored');
select is(tests.q_as('hal', format('select (app.registration_details_for_org(%L::uuid, %L::uuid) -> ''shared'' ?| array[''school'',''insurance''])::text',
            tests.org_id('Chargers'), tests.d_id('C1'))), 'false', '[A6] ... nor listed as shared');
select is(tests.q_as('hal', format('select (app.registration_details_for_org(%L::uuid, %L::uuid) -> ''given'' ?& array[''address'',''health'',''doctor''])::text',
            tests.org_id('Chargers'), tests.d_id('C1'))), 'true', '[A5] the private items that have a value');
select is(tests.q_as('hal', format('select (app.registration_details_for_org(%L::uuid, %L::uuid) -> ''given'' ? ''insurance'')::text',
            tests.org_id('Chargers'), tests.d_id('C1'))), 'false', '[A6] an unshared item is not "given"');
select is(tests.q_as('hal', format($q$select (app.registration_details_for_org(%L::uuid, %L::uuid)::text ~ 'Qzaddr|Qznote|Qzdoctor|QZPOL')::text$q$,
            tests.org_id('Chargers'), tests.d_id('C1'))), 'false', '[A5] the first read carries no address, health, doctor or insurance value');

-- openings
select is(tests.d_audits('registration.private_opened'), 0, 'premise: nothing opened yet');
select is(tests.d_open('hal', 'Chargers', 'C1', '{address,line1}'), '4417 Qzaddr Lane', '[A5] the second tap returns the address');
select is(tests.d_open('hal', 'Chargers', 'C1', '{health,note}'), 'Qznote peanut', '[A5] ... the health note');
select is(tests.d_open('ida', 'Chargers', 'C1', '{doctor,name}'), 'Qzdoctor', '[A5] ... the doctor');
select is(tests.d_audits('registration.private_opened'), 3, '[A5] every opening is audited, repeats included');
select is(tests.d_open('hal', 'Chargers', 'C1', '{insurance}'), '<null>', '[A6] insurance was not shared');
select is(tests.d_leaks('Qzaddr|Qznote|Qzdoctor|Qzcontact|\+1512555|Qzschool|Qzdistrict|QZPOL|Qzinsurer|Qzcity|79999'), '0/0/0/0',
  '[IV] no detail value in audit, sensitive audit, notices or push');

-- switching a question on later shares nothing for an earlier sign-up
select is(tests.d_set_q('hal', 'Chargers', 1, array['contact_2','doctor','school','insurance']), 'none', 'setup: Chargers asks more now');
select is(tests.d_club('hal', 'Chargers', 'C1', '{school}') || '|' || tests.d_open('hal', 'Chargers', 'C1', '{insurance}'), '<null>|<null>',
  '[A6] the earlier sign-up still shares neither');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Every other persona, and the other club, against every read and write
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_club(who, 'Chargers', 'C1'), '<null>', '[A6] ' || who || ' reads no sign-up details')
  from unnest(array['priya','tom','luis','kendra','carla','dana','jon','pia','alice','bob','olga','gus']) who;
select is(tests.err_as(who, format('select app.open_private_details(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.d_id('C1'))), 'SM001',
          '[A6] ' || who || ' cannot open private details')
  from unnest(array['priya','tom','luis','kendra','carla','dana','jon','pia','alice','bob','olga','gus']) who;
select is(tests.d_club('nina', 'Chargers', 'C1') || '/' || tests.d_open('nina', 'Chargers', 'C1'), 'ERROR:SM008/ERROR:SM008', '[A6] no profile');
select is(tests.d_club('anon', 'Chargers', 'C1') || '/' || tests.d_open('anon', 'Chargers', 'C1'), 'ERROR:42501/ERROR:42501', '[A6] signed out');
select is(tests.d_club('pia', 'Wimberley', 'C1'), '<null>', '[A6] another club''s admin with her own org id reads nothing of this sign-up');
select is(tests.d_club('dana', 'Mustangs', 'C1'), '<null>', '[A6] ... nor the other league club''s');
select matches(tests.d_open('pia', 'Wimberley', 'C1'), '^ERROR:SM0(01|23)$', '[A6] ... nor opens it');
select is(tests.d_audits('registration.private_opened'), 5, '[A5] refused openings write no entry');

select is(tests.d_me(who, 'C1'), '<null>', '[A6] ' || who || ' is no guardian of C1: my_child_details is null')
  from unnest(array['hal','ida','priya','tom','luis','carla','dana','pia','olga','gus']) who;
select is(tests.d_save_raw(who, 'C1', '{"health":{"version":null,"value":{"nothing":true,"note":null}}}'), 'SM001:',
          '[A6] ' || who || ' cannot save C1''s details')
  from unnest(array['hal','ida','priya','tom','luis','carla','dana','pia','olga','gus']) who;
select is(tests.d_me('nina', 'C1') || '/' || tests.d_me('anon', 'C1'), 'ERROR:SM008/ERROR:42501', '[A6] no profile, signed out');
select is(left(tests.d_save_raw('nina', 'C1', '{}'), 5) || '/' || left(tests.d_save_raw('anon', 'C1', '{}'), 5), 'SM008/42501', '[A6] ... and cannot save');
select is(tests.d_me('dana', 'C3', '{items,health,value,note}'), 'Qznote peanut', '[A4] a guardian reads her own child''s');
select is(tests.d_me('bob', 'C2'), '<null>', '[A6] bob is not the sibling''s guardian');
select is(tests.d_me('bob', 'C1', '{items,address,value,line1}'), '4417 Qzaddr Lane', '[A4] the separated parent reads what the other stored');

-- hiding and questions
select is(left(tests.d_hide(who, 'Chargers', 'C1', 'bob'), 5), 'SM001', '[A7] ' || who || ' cannot hide an address')
  from unnest(array['priya','tom','luis','carla','dana','jon','pia','alice','olga']) who;
select is(left(tests.d_show(who, 'Chargers', 'C1', 'bob'), 5), 'SM001', '[A7] ' || who || ' cannot show one')
  from unnest(array['priya','tom','luis','carla','dana','jon','pia','alice','olga']) who;
select is(left(tests.d_set_q(who, 'Chargers', 2, array['jersey']), 5), 'SM001', '[A1] ' || who || ' cannot set questions')
  from unnest(array['tom','luis','carla','dana','jon','pia','alice','olga']) who;
select is(tests.err_as(who, format('select * from app.season_questions_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.season_id('Chargers', 'Reg Fall'))), 'SM001', '[A1] ' || who || ' cannot read the club''s questions screen')
  from unnest(array['tom','luis','carla','dana','jon','pia','alice','olga']) who;

-- ---------------------------------------------------------------------------------------------------------
-- 5. The tables themselves, now that they hold rows
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_n(who, 'app.child_' || t || ' where child_id = tests.child_id(''C1'')'), case when who in ('alice','bob') then case t when 'contact' then '2' else '1' end else '0' end,
          '[Principle I] ' || who || ' on C1''s child_' || t)
  from unnest(array['address','contact','health','doctor','insurance','school']) t,
       unnest(array['alice','bob','hal','luis','priya','dana','olga']) who;
select is(tests.d_n(who, 'app.' || t), '0', '[Principle I, A8] ' || who || ' reads no row of app.' || t || ' directly')
  from unnest(array['registration_answers','address_restriction']) t,
       unnest(array['alice','bob','luis','priya','tom','carla','pia','olga']) who;
select is(tests.err_as('alice', format('%s', stmt)), '42501', '[Principle I] no direct write: ' || stmt)
  from unnest(array['delete from app.child_address','update app.child_health set version = version','insert into app.child_contact default values',
                    'delete from app.registration_answers','delete from app.address_restriction','delete from app.season_questions']) stmt;

-- ---------------------------------------------------------------------------------------------------------
-- 6. The end of a club's sight
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_reg('alice', 'Wimberley', 'none', 'C2'), 'none', 'setup: C2 signs up in Wimberley');
select is(tests.d_withdraw('alice', 'C2', 'Wimberley'), 'none', 'setup: ... and withdraws');
select is(tests.d_club('pia', 'Wimberley', 'none'), '<null>', '[A6] a withdrawn sign-up gives the club nothing');
select is(tests.d_open('pia', 'Wimberley', 'none'), 'ERROR:SM023', '[A6] ... and cannot be opened: gone');
select is(tests.rb($s$select tests.d_end_season('Chargers', 30)$s$, $c$tests.d_club('hal','Chargers','C1','{contacts,contact_1,name}')$c$),
  'Qzcontact One', '[A6] 30 days after the season''s end: still visible');
select is(tests.rb($s$select tests.d_end_season('Chargers', 30)$s$, $c$tests.d_open('hal','Chargers','C1','{health,note}')$c$),
  'Qznote peanut', '[A6] ... and still opens');
select is(tests.rb($s$select tests.d_end_season('Chargers', 31)$s$, $c$tests.d_club('hal','Chargers','C1')$c$), '<null>', '[A6] 31 days after: nothing');
select is(tests.rb($s$select tests.d_end_season('Chargers', 31)$s$, $c$tests.d_open('hal','Chargers','C1')$c$), 'ERROR:SM023', '[A6] ... and gone');
select is(tests.rb($s$select tests.d_end_season('Chargers', 31)$s$, $c$tests.d_me('alice','C1','{items,health,value,note}')$c$), 'Qznote peanut',
  '[A4] the family keeps its own details');
select is(tests.err_as('hal', format('select app.remove_registration(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'), tests.d_id('C1'),
            coalesce(tests.reg_version(tests.d_id('C1')), 1))), 'none', 'setup: the club removes C1');
select is(tests.d_club('hal', 'Chargers', 'C1') || '|' || tests.d_open('hal', 'Chargers', 'C1'), '<null>|ERROR:SM023', '[A6] a removed sign-up: nothing');

select * from finish();
rollback;
