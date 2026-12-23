-- 125_waiver_isolation.sql  (049, tests-first; brief A5, A6, A7, "Interfaces"; ADR 0031; Principle I, II, IV, V)
-- Who reads signatures, signed PDFs and club files. World tests.seed_all_010: Chargers (hal, ida admins, coaches, priya registrar,
-- tom treasurer), Mustangs (dana), Wimberley (pia). Families: alice + bob (separated) with C1 (gus removed), dana with C3.
begin;
select plan(319);

set local check_function_bodies = off;
select tests.seed_all_010();

-- Every other person of the seeded world: all members (any role, any club) without registration_details.read in Chargers, all
-- league admins, and the parents who are not C1's. Read from the world, so a new role is covered when it is seeded.
create temp table others as
  select distinct u.raw_user_meta_data ->> 'test_identifier' as who
    from (select adult_id from app.membership union select adult_id from app.league_membership
          union select tests.uid(x) from unnest(array['olga','dana','gus']) x) a
    join auth.users u on u.id = a.adult_id;
delete from others where who in ('hal', 'alice', 'bob')
  or tests.q_as(who, format('select authz.holds_permission(%L::uuid, ''registration_details.read'')::text', tests.org_id('Chargers'))) = 'true';
select ok((select count(*) from others where who in ('luis','priya','tom','dana','jon','pia','carla','olga','gus')) = 9,
  'premise: coach, registrar, treasurer, league admin, other clubs'' admins, unrelated and removed guardians are all covered');
select is((select string_agg(distinct m.role, ',' order by m.role) from app.membership m where m.organization_id = tests.org_id('Chargers')
             and m.status = 'active' and m.adult_id in (select tests.uid(who) from others)), 'coach,registrar,treasurer',
  'premise: the Chargers roles among them');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Catalog
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select coalesce(string_agg(distinct p.prosecdef::text || ' ' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
            || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
            || (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text, ';'), 'missing')
          from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, fn)),
          'true "" truefalse', '[I] app.' || fn || ': definer, empty search_path, authenticated only')
  from unnest(array['add_waiver_file','season_waivers_for_org','set_season_waiver','remove_season_waiver','waiver_file_for_org',
    'open_waiver','register_child','registration_link','my_waiver_signatures','my_ended_signed_sign_ups','waiver_signatures_for_org','season_waiver_signatures',
    'open_signed_waiver']) fn;
select is(tests.q(format('select relrowsecurity::text from pg_class where oid = to_regclass(%L)', 'app.' || t)), 'true', '[I] RLS on app.' || t)
  from unnest(array['waiver_file','season_waiver','waiver_opening','waiver_signature']) t;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Set-up: Chargers' waivers, C1 signs (photo: no), C3 signs; C2 stays signed up without any
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_save(who, child, tests.d_values('address','contact_1','health')), 'none', 'premise: ' || child || '''s details')
  from (values ('alice','C1'), ('dana','C3')) v(who, child);
select is(tests.d_withdraw('alice', 'C1', 'Chargers') || '/' || tests.d_withdraw('dana', 'C3', 'Chargers'), 'none/none', 'premise: C1 and C3 free');

select is(tests.w_add('hal', 'Chargers', l), 'none', 'setup: hal adds ' || l) from unnest(array['conc','liab','photo','spare']) l;
select is(tests.w_add('dana', 'Mustangs', 'must'), 'none', 'setup: dana adds a file');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', true), 'none', 'setup: concussion');
select is(tests.w_set('hal', 'Chargers', 'liability', 'liab', false), 'none', 'setup: liability');
select is(tests.w_set('hal', 'Chargers', 'photo', 'photo', false), 'none', 'setup: photo');
select is(tests.w_set('dana', 'Mustangs', 'concussion', 'must', false), 'none', 'setup: the Mustangs'' own');
select is(tests.w_sign_up('alice', 'Chargers', 'C1', 'C1', '{"photo":{"answer":"declined","typedName":null}}'), 'none', 'setup: alice signs C1 up');
select is(tests.w_sign_up('dana', 'Chargers', 'C3', 'C3'), 'none', 'setup: dana signs C3 up');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Who reads signatures (A5, A6, A7)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_rec(who, null, 'C1', 'C1', 'concussion', 'typedName'), 'Qzsigner Person', '[A5, V] guardian ' || who || ' reads the record')
  from unnest(array['alice','bob']) who;
select matches(tests.w_rec('bob', null, 'C1', 'C1', 'concussion', 'signerName'), 'Alice', '[A5] the other guardian sees who signed');
select matches(tests.q_as('bob', format('select app.my_waiver_signatures(%L::uuid, %L::uuid)::text', tests.child_id('C1'), tests.d_id('C1'))),
  '^\[[^@]*\]$', '[II] ... and no email address');
select is(tests.w_rec(who, 'Chargers', 'C1', 'C1', 'concussion', 'signerEmail'), 'alice@pgtap.example.test', '[A5] admin ' || who || ' sees the email')
  from unnest(array['hal','ida']) who;
select is(tests.w_list('hal', 'Chargers', 'C1', 'answer', 'photo'), 'declined', '[A6] the list shows the no to photos');

select is(tests.err_as(who, format('select app.my_waiver_signatures(%L::uuid, %L::uuid)', tests.child_id('C1'), tests.d_id('C1'))), 'SM001',
          '[A7] ' || who || ' is no guardian of C1')
  from (select who from others union select 'hal') o;
select is(tests.err_as(who, format('select app.waiver_signatures_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.d_id('C1'))), 'SM001',
          '[A7] ' || who || ' cannot read the club''s record')
  from (select who from others union select 'alice' union select 'bob') o;
select is(tests.err_as(who, format('select app.season_waiver_signatures(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.season_id('Chargers', 'Reg Fall'))), 'SM001', '[A7] ' || who || ' cannot read who signed')
  from (select who from others union select 'alice' union select 'bob') o;
select is(tests.err_as(who, format('select * from app.open_signed_waiver(%L::uuid, ''concussion'')', tests.d_id('C1'))), 'SM001',
          '[A7] ' || who || ' cannot open C1''s signed PDF as a guardian')
  from (select who from others union select 'hal') o;
select is(tests.w_signed(who, 'C1', 'concussion', 'Chargers'), 'ERROR:SM001', '[A7] ' || who || ' cannot open it as the club')
  from (select who from others union select 'alice' union select 'bob') o;

-- another club using its own id on this sign-up
select is(tests.err_as(who, format('select app.waiver_signatures_for_org(%L::uuid, %L::uuid)', tests.org_id(org), tests.d_id('C1'))), 'SM001',
          '[I] ' || who || ' with her own club id reads nothing of it')
  from (values ('dana','Mustangs'), ('pia','Wimberley')) v(who, org);
select is(tests.w_signed(who, 'C1', 'concussion', org), 'ERROR:SM001', '[I] ... nor opens it (' || who || ')')
  from (values ('dana','Mustangs'), ('pia','Wimberley')) v(who, org);

-- no profile and signed out
select is(tests.err_as(who, stmt), code, '[I] ' || who || ': ' || split_part(stmt, '(', 1))
  from (values ('nina','SM008'), ('anon','42501')) w(who, code),
       unnest(array[
         format('select app.my_waiver_signatures(%L::uuid, %L::uuid)', tests.child_id('C1'), tests.d_id('C1')),
         format('select app.waiver_signatures_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.d_id('C1')),
         format('select app.season_waiver_signatures(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')),
         format('select * from app.open_signed_waiver(%L::uuid, ''concussion'')', tests.d_id('C1')),
         format('select * from app.open_waiver(%L, %L::uuid)', tests.code('Chargers'), tests.w_file('conc'))]) stmt;

-- ---------------------------------------------------------------------------------------------------------
-- 4. The club's files and settings: registrations.manage only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', format('select tests.w_sha(bytes) from app.waiver_file_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.w_file('spare'))), tests.w_sha(tests.w_pdf('spare')), '[A1] the admin looks at a file, used or not');
select is(tests.err_as(who, stmt), 'SM001', '[A7] ' || who || ': ' || split_part(stmt, '(', 1))
  from (select who from others union select 'alice' union select 'bob') o,
       unnest(array[
         format('select * from app.waiver_file_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.w_file('conc')),
         format('select app.season_waivers_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')),
         format('select app.add_waiver_file(%L::uuid, ''x.pdf'', tests.w_pdf(''x''))', tests.org_id('Chargers')),
         format('select app.set_season_waiver(%L::uuid, %L::uuid, ''conduct'', 0, %L::uuid, false, null)', tests.org_id('Chargers'),
                tests.season_id('Chargers', 'Reg Fall'), tests.w_file('spare')),
         format('select app.remove_season_waiver(%L::uuid, %L::uuid, ''concussion'', 1)', tests.org_id('Chargers'),
                tests.season_id('Chargers', 'Reg Fall'))]) stmt;
select is(tests.err_as('dana', format('select * from app.waiver_file_for_org(%L::uuid, %L::uuid)', tests.org_id('Mustangs'), tests.w_file('conc'))),
  'SM001', '[I] a club cannot fetch another club''s file through its own id');
select is(tests.err_as('hal', format('select * from app.waiver_file_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.w_file('must'))),
  'SM001', '[I] ... in either direction');
select is(tests.err_as('hal', format('select app.season_waivers_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.season_id('Mustangs', 'Reg Fall'))), 'SM023', '[I] another club''s season');

-- the sign-up link: any signed-in person with a profile may open a paper in use, and nothing else
select is(tests.w_open('olga', tests.code('Chargers'), 'conc'), 'none', '[A2] a stranger with the open link opens a paper in use');
select is(tests.w_open('olga', tests.code('Chargers'), 'spare'), 'SM022:waivers', '[I] ... not a file the season does not use');
select is(tests.w_open('olga', tests.code('Chargers'), 'must'), 'SM022:waivers', '[I] ... nor another club''s through this link');
select matches(tests.w_open('olga', tests.code('nobody'), 'conc'), '^SM001:', '[I] ... nor with an unknown code');
select matches(tests.rb($s$select tests.err_as('hal', format('select app.close_registration(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
              tests.season_id('Chargers', 'Reg Fall'), tests.window_version('Chargers', 'Reg Fall')))$s$,
            $c$tests.w_open('olga', tests.code('Chargers'), 'conc')$c$), '^SM040:', '[I] ... nor once registration is closed');

select is(tests.rb($s$select tests.err_as('hal', format('select app.close_registration(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
              tests.season_id('Chargers', 'Reg Fall'), tests.window_version('Chargers', 'Reg Fall')))$s$,
  $c$tests.q_as('alice', format('select state from app.registration_link(%L)', tests.code('Chargers')))$c$), 'closed', 'premise: registration can be closed');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The tables, now that they hold rows
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_n(who, 'app.' || t), '0', '[I] ' || who || ' reads no row of app.' || t || ' directly')
  from unnest(array['waiver_file','season_waiver','waiver_opening','waiver_signature']) t,
       unnest(array['alice','bob','olga','gus','hal','luis','priya','tom','carla','dana']) who;
select is(tests.err_as(who, stmt), '42501', '[I] no direct write by ' || who || ': ' || stmt)
  from unnest(array['hal','alice']) who,
       unnest(array['insert into app.waiver_file default values','insert into app.season_waiver default values',
                    'insert into app.waiver_opening default values','insert into app.waiver_signature default values',
                    'delete from app.season_waiver','delete from app.waiver_signature','update app.waiver_file set name = ''x''']) stmt;

-- ---------------------------------------------------------------------------------------------------------
-- 6. After withdrawal, after the season, and after a guardian is removed
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('alice', format('select app.withdraw_registration(%L::uuid)', tests.d_id('C1'))), 'none', 'setup: the family withdraws C1');
select is(tests.q_as('hal', format('select app.registration_details_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.d_id('C1'))),
  '<null>', 'premise: the child''s other details stop, as today');
select is(tests.w_rec('hal', 'Chargers', 'C1', 'C1', 'concussion', 'typedName'), 'Qzsigner Person', '[A6] withdrawn: the club still reads it');
select is(tests.w_signed('hal', 'C1', 'concussion', 'Chargers'), tests.w_sha(tests.w_pdf('conc')), '[A6] ... and opens the PDF');
select is(tests.w_signed('bob', 'C1', 'concussion'), tests.w_sha(tests.w_pdf('conc')), '[A5] ... so does a guardian');
select is(tests.q_as(who, format('select e ->> ''registrationId'' from jsonb_array_elements(app.my_ended_signed_sign_ups(%L::uuid)) e', tests.child_id('C1'))),
  tests.d_id('C1')::text, '[A5] ... and guardian ' || who || ' can still find it') from unnest(array['alice','bob']) who;
select is(tests.q_as('dana', format('select app.my_ended_signed_sign_ups(%L::uuid)::text', tests.child_id('C3'))), '[]', '[A5] an active sign-up is not in that list');
select is(tests.err_as(who, format('select app.my_ended_signed_sign_ups(%L::uuid)', tests.child_id('C1'))), 'SM001', '[A7] ' || who || ' finds nothing of C1')
  from (select who from others union select 'hal') o;
select is(tests.w_list('hal', 'Chargers', 'C1', 'status'), 'withdrawn', '[A6] an ended sign-up that signed stays in the list');

select is(tests.rb($s$select tests.w_end_season('Chargers', 2000)$s$,
            $c$tests.w_rec('hal','Chargers','C1','C1','concussion','typedName')$c$), 'Qzsigner Person', '[A6] years after the season: still read');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2000)$s$, $c$tests.w_signed('hal','C1','liability','Chargers')$c$),
  tests.w_sha(tests.w_pdf('liab')), '[A6] ... and opened');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2000)$s$, $c$tests.w_list('hal','Chargers','C3','status')$c$), 'active',
  '[A6] ... and listed');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2000)$s$, $c$tests.w_signed('alice','C1','liability')$c$),
  tests.w_sha(tests.w_pdf('liab')), '[A5] ... and the family keeps it');

select is(tests.err_as('alice', format('select app.remove_guardian(%L::uuid)', tests.gship_id('C1', 'bob'))), 'none', 'setup: alice removes bob');
select is(tests.err_as('bob', format('select app.my_waiver_signatures(%L::uuid, %L::uuid)', tests.child_id('C1'), tests.d_id('C1'))), 'SM001',
  '[A7] a removed guardian reads no record');
select is(tests.w_signed('bob', 'C1', 'concussion'), 'ERROR:SM001', '[A7] ... and opens no PDF');
select is(tests.w_rec('alice', null, 'C1', 'C1', 'concussion', 'typedName'), 'Qzsigner Person', '[A5] the signer still does');

select * from finish();
rollback;
