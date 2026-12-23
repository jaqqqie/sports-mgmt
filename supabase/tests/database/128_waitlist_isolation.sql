-- 128_waitlist_isolation.sql  (050, tests-first; brief A3, A9, "Interfaces"; ADR 0032; Principle I, II, IV, V)
-- Who sees a waiting child, and what an entry does not unlock. World tests.seed_all_010: Chargers (hal, ida admins, coaches,
-- priya registrar, tom treasurer), Mustangs (dana), Wimberley (pia). Waiting: W1 (pam + quin; vic removed) and W2 (rosa) in
-- Chargers 6th; C1 (alice + bob; gus removed) in Mustangs 8U.
begin;
select plan(398);

set local check_function_bodies = off;
select tests.seed_all_010();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Catalog
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select coalesce(string_agg(distinct p.prosecdef::text || ' ' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
            || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
            || (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text, ';'), 'missing')
          from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, fn)),
          'true "" truefalse', '[I] app.' || fn || ': definer, empty search_path, authenticated only')
  from unnest(array['join_waitlist','leave_waitlist','my_waitlist','my_place_offers','offer_places','take_back_offer','remove_from_waitlist',
    'set_season_waitlist','season_waitlist_setting','season_places','season_waitlist_rows','register_child','registration_link',
    'registration_link_children','open_waiver','place_registration','add_division','update_division','my_child_registrations',
    'season_payment_rows','my_open_sign_ups']) fn;
select is(tests.q(format('select relrowsecurity::text from pg_class where oid = to_regclass(%L)', 'app.' || t)), 'true', '[I] RLS on app.' || t)
  from unnest(array['season_waitlist','waitlist_entry']) t;
select is(tests.q($$select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = to_regtype('app.waitlist_status')$$),
  'waiting,offered,signed_up,left,removed', 'the statuses');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Set-up: the lines
-- ---------------------------------------------------------------------------------------------------------
select tests.wl_family('hana', 'H1');
select tests.wl_family('pam', 'W1', 'quin');
select tests.wl_family('rosa', 'W2');
select tests.wl_person('vic');
select tests.add_guardian('W1', 'pam', 'vic', 'parent', 'vic:W1');
select tests.become_owner();
select is(tests.err_as('pam', format('select app.remove_guardian(%L::uuid)', tests.gship_id('W1', 'vic'))), 'none', 'setup: vic is removed');
select is(tests.d_save('pam', 'W1', tests.d_values('address','contact_1','health')), 'none', 'setup: W1 has private details saved');
select is(tests.wl_limit('Chargers', '6th', '1'), 'none', 'setup: 6th takes one');
select is(tests.wl_reg('hana', 'H1', 'H1'), 'none', 'setup: taken');
select is(tests.wl_join('pam', 'w1', 'W1'), 'none', 'setup: W1 waits');
select is(tests.wl_join('rosa', 'w2', 'W2'), 'none', 'setup: W2 waits');
select is(tests.wl_limit('Mustangs', '8U', '1'), 'none', 'setup: 8U is full with C3');
select is(tests.wl_join('alice', 'c1', 'C1', '8U', 'Mustangs'), 'none', 'setup: C1 waits at the Mustangs');

-- Everyone of the seeded world who may not read Chargers registrations, read from the world so a new role is covered.
create temp table others as
  select distinct u.raw_user_meta_data ->> 'test_identifier' as who
    from (select adult_id from app.membership union select adult_id from app.league_membership
          union select tests.uid(x) from unnest(array['olga','dana','gus','alice','bob','hana','vic']) x) a
    join auth.users u on u.id = a.adult_id;
delete from others where tests.q_as(who, format('select authz.holds_permission(%L::uuid, ''registrations.read'')::text', tests.org_id('Chargers'))) = 'true';
select ok((select count(*) from others where who in ('luis','priya','tom','dana','jon','pia','carla','olga','gus','vic','alice','hana')) = 12,
  'premise: coach, registrar, treasurer, league admin, other clubs'' admins, unrelated and removed guardians are all covered');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Who sees the entry
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_mine(who, 'W1', 'w1', 'position'), '1', '[V] guardian ' || who) from unnest(array['pam','quin']) who;
select is(tests.wl_row(who, 'w1', $$child_first_name || ' ' || child_last_name || '|' || grade::text || '|' || (age_on_as_of > 0)::text || '|' || (joined_by_name ~ 'Pam')::text
    || '|' || (joined_at is not null)::text || '|' || status$$), 'W1 Waitfam|6|true|true|true|waiting', '[A9] admin ' || who || ' sees what was agreed')
  from unnest(array['hal','ida']) who;
select is(tests.q_as('hal', format($q$select count(*) from app.season_waitlist_rows(%L::uuid, %L::uuid) r, jsonb_object_keys(to_jsonb(r)) k
    where k not in ('entry_id','version','division_id','child_first_name','child_last_name','grade','age_on_as_of','joined_at','joined_by_name','status',
      'offer_last_day','offer_ran_out','position')$q$, tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))), '0',
  '[II, A9] no column beyond those: no birth date, phone or email');
select is(tests.q_as('hal', format($q$select count(*) from app.season_waitlist_rows(%L::uuid, %L::uuid) r where to_jsonb(r)::text ~* '@|\+1415|Qz'$q$,
    tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))), '0', '[II] ... nor any such value');
select is(tests.wl_nrows('dana', 'Mustangs'), '1', '[I] the other club sees its own line');
select is(tests.wl_row('hal', 'c1', 'status'), '<null>', '[I] ... and Chargers do not see it');

select is(tests.wl_nrows(who), '0', '[A9] ' || who || ' sees no line') from others;
select is(tests.q_as(who, format('select count(*) from app.season_places(%L::uuid, %L::uuid)', tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))), '0',
  '[A9] ' || who || ' sees no counts') from others;
select is(tests.err_as(who, format('select * from app.my_waitlist(%L::uuid)', tests.child_id('W1'))), 'SM001', '[V] ' || who || ' is no guardian of W1')
  from (select who from others union select 'hal') o;
select is(tests.q_as(who, format('select count(*) from app.my_place_offers() where entry_id = %L', tests.wl_id('w1'))), '0', '[V] ' || who || ' has no offer for W1')
  from (select who from others union select 'hal') o;
select is(tests.wl_c(tests.wl_leave(who, 'w1')), 'SM001', '[V] ' || who || ' cannot take W1 off')
  from (select who from others union select 'hal') o;
select is(tests.wl_c(tests.wl_join(who, 'x-' || who, 'W1', '3rd–4th')), 'SM001', '[V] ' || who || ' cannot join for W1') from others;

-- tables: no direct reader or writer
select ok(tests.q_as(who, 'select count(*) from app.' || t) in ('0', 'ERROR:42501'), '[I] ' || who || ' reads nothing of app.' || t)
  from unnest(array['pam','quin','hal','luis','priya','dana','olga']) who, unnest(array['waitlist_entry','season_waitlist']) t;
select is(tests.err_as(who, stmt), '42501', '[I] ' || who || ': ' || stmt)
  from unnest(array['pam','hal']) who,
       unnest(array['insert into app.waitlist_entry default values', 'update app.waitlist_entry set grade = grade where false',
                    'delete from app.waitlist_entry where false', 'update app.season_waitlist set is_on = is_on where false']) stmt;

-- ---------------------------------------------------------------------------------------------------------
-- 4. Who changes the line
-- ---------------------------------------------------------------------------------------------------------
create temp table acts as
  select * from (values
    ('offer', format($q$tests.wl_offer(%%L, array['w1'], true)$q$)),
    ('take back', $q$tests.wl_back(%L, 'w1')$q$),
    ('remove', $q$tests.wl_rm(%L, 'w1')$q$),
    ('limit', $q$tests.wl_limit('Chargers', '6th', 'null', %L)$q$),
    ('switch', $q$tests.wl_setting(false, false, 3, 'Chargers', %L, 0)$q$)) a(what, call);
select is(tests.wl_run(format(a.call, o.who)), 'SM001/0/0', '[I] ' || o.who || ' cannot ' || a.what)
  from (select who from others union select 'pam') o, acts a;
select is(tests.wl_c(tests.wl_offer_raw('dana', tests.wl_items('w1'), true, 'Mustangs')), 'SM023', '[I] a club''s own offer cannot name another''s entry');
select ok(tests.wl_c(tests.wl_back('dana', 'w1', null, 'Mustangs')) in ('SM001', 'SM023'), '[I] ... nor take it back');
select ok(tests.wl_c(tests.wl_rm('dana', 'w1', null, 'Mustangs')) in ('SM001', 'SM023'), '[I] ... nor remove it');
select ok(tests.wl_c(tests.wl_offer_raw('dana', tests.wl_items('w1'), true, 'Mustangs', 'Chargers')) in ('SM001', 'SM023'), '[I] ... nor through another club''s season');
select is(tests.wl_get('w1', 'status'), 'waiting', '[I] ... W1 untouched');

-- the setting is season set-up: read by season_setup.read (registrar and treasurer too), changed by admins only
select is(tests.wl_set_get('offerDays', 'Chargers', who), '3', who || ' may read the season''s settings') from unnest(array['hal','priya','tom']) who;
select is(tests.wl_set_get('offerDays', 'Chargers', who), 'ERROR:SM001', who || ' may not') from unnest(array['luis','dana','olga','pam']) who;

-- no profile and signed out
select is(tests.err_as(who, stmt), code, '[I] ' || who || ': ' || split_part(stmt, '(', 1))
  from (values ('nina','SM008'), ('anon','42501')) w(who, code),
       unnest(array[
         format('select * from app.my_waitlist(%L::uuid)', tests.child_id('W1')),
         format('select app.leave_waitlist(%L::uuid)', tests.wl_id('w1')),
         format('select * from app.join_waitlist(%L::uuid, %L, %L::uuid, ''6'', %L::uuid, ''waitlist.sharing.v1'')', tests.wl_id('n'), tests.code('Chargers'),
                tests.child_id('W1'), tests.wl_div('Chargers', '6th')),
         format('select app.offer_places(%L::uuid, %L::uuid, %L::jsonb, true)', tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.wl_items('w1'))]) stmt;

-- ---------------------------------------------------------------------------------------------------------
-- 5. What can be handed on: a waiting child gives the club nothing else (A9, II, VIII)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as(who, q), '0', '[II] ' || who || ' reads nothing from ' || what)
  from unnest(array['hal','ida','luis','priya','tom']) who,
       (values
         (format('select count(*) from app.child where id = %L', tests.child_id('W1')), 'the child''s record'),
         (format('select count(*) from app.child_sensitive where child_id = %L', tests.child_id('W1')), 'the birth date'),
         (format('select count(*) from app.guardianship where child_id = %L', tests.child_id('W1')), 'the guardians'),
         (format('select count(*) from app.adult where id in (%L, %L)', tests.uid('pam'), tests.uid('quin')), 'the guardians'' names'),
         (format('select count(*) from app.adult_private where adult_id in (%L, %L)', tests.uid('pam'), tests.uid('quin')), 'their phones'),
         (format('select count(*) from app.season_registration where child_id = %L', tests.child_id('W1')), 'sign-ups')) t(q, what);
select ok(tests.q_as(who, 'select count(*) from app.' || t || format(' where child_id = %L', tests.child_id('W1'))) in ('0', 'ERROR:42501'),
  '[II] ' || who || ' reads nothing of app.' || t)
  from unnest(array['hal','luis']) who, unnest(array['child_address','child_contact','child_health']) t;
select ok(tests.err_as('hal', format('select app.%s(%L::uuid, %L::uuid)', fn, tests.org_id('Chargers'), tests.wl_id('w1'))) in ('SM001', 'SM023'),
  '[II] an entry id opens no ' || fn)
  from unnest(array['open_private_details','waiver_signatures_for_org']) fn;
-- 047's read answers any id it has nothing for with null, not an error
select is(tests.q_as('hal', format('select app.registration_details_for_org(%L::uuid, %L::uuid)::text', tests.org_id('Chargers'), tests.wl_id('w1'))), '<null>',
  '[II] an entry id opens no registration_details_for_org');
select is(tests.q_as('hal', format('select count(*) from app.season_payment_rows(%L::uuid, %L::uuid) where child_first_name in (''W1'',''W2'')',
    tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))), '0', '[VIII] no payment row for a waiting child');
select is(tests.q_as(who, 'select count(*) from app.chat_room'), '0', '[II] ' || who || ' is in no team chat') from unnest(array['pam','quin','rosa']) who;
select is(tests.q_as(who, 'select count(*) from app.team_event'), '0', '[II] ' || who || ' sees no schedule') from unnest(array['pam','quin','rosa']) who;
select is(tests.q_as('rosa', format('select count(*) from app.child where id = %L', tests.child_id('W1'))), '0', '[I] families in one line don''t see each other');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Audit: admins and guardians only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_offer('hal', array['w1'], true), 'none', 'setup: offered');
select is(tests.wl_back('hal', 'w1'), 'none', 'setup: taken back');
select is(tests.wl_rm('hal', 'w2'), 'none', 'setup: W2 removed');
select is(tests.q_as(who, format($q$select count(distinct action) from audit.entry where action like 'registration.waitlist%%' and child_id = %L$q$, tests.child_id('W1'))),
  '3', '[IV] ' || who || ' reads W1''s history') from unnest(array['hal','pam','quin']) who;
select is(tests.q_as(who, format($q$select count(*) from audit.entry where action like 'registration.waitlist%%' and child_id in (%L, %L)$q$,
    tests.child_id('W1'), tests.child_id('W2'))), '0', '[A9] ' || who || ' reads none of it') from others;
select is(tests.q_as('rosa', format($q$select count(*) from audit.entry where action like 'registration.waitlist%%' and child_id = %L$q$, tests.child_id('W1'))), '0',
  '[A9] nor another family in the line');
select is(tests.q(format($q$select count(*) from audit.entry e where e.action like 'registration.waitlist%%' and e.child_id in (%L, %L)
    and (e.organization_ids is distinct from array[%L::uuid] or e::text ~* '@|\+1415|Qz')$q$, tests.child_id('W1'), tests.child_id('W2'), tests.org_id('Chargers'))), '0',
  '[II] the entries are this club''s and hold no contact details');
select is(tests.q(format($q$select count(*) from app.notice where recipient_adult_id not in (%L, %L, %L) and kind::text in
    ('waitlist_joined','place_offered','place_offer_taken_back','waitlist_removed') and child_id in (%L, %L)$q$,
    tests.uid('pam'), tests.uid('quin'), tests.uid('rosa'), tests.child_id('W1'), tests.child_id('W2'))), '0',
  '[V] notices go to the child''s guardians only, never the removed one');

-- ---------------------------------------------------------------------------------------------------------
-- 7. A removed guardian, mid-offer
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_offer('dana', array['c1'], true, 'Mustangs'), 'none', 'setup: C1 is offered');
select is(tests.wl_notes(who, 'place_offered'), 1, '[A5] ' || who || ' is told') from unnest(array['alice','bob']) who;
select is(tests.wl_notes('gus', 'place_offered'), 0, '[V] gus is not');
select is((select string_agg(x.recipient, ',' order by x.recipient) from tests.new_outbox() x where x.notice_kind = 'place_offered' and x.recipient in ('alice','bob','gus')),
  'alice,bob', '[A5] both guardians get a push');
select is(tests.rb(format($s$select tests.err_as('alice', format('select app.remove_guardian(%%L::uuid)', %L::uuid))$s$, tests.gship_id('C1', 'bob')),
    format($c$tests.wl_c(tests.wl_reg('bob','c1b','C1','8U','Mustangs')) || '|' || tests.wl_c(tests.wl_leave('bob','c1'))
      || '|' || tests.q_as('bob', 'select count(*) from app.my_place_offers()') || '|' || tests.err_as('bob', format('select * from app.my_waitlist(%%L::uuid)', %L::uuid))$c$,
      tests.child_id('C1'))), 'SM001|SM001|0|SM001', '[V] a guardian removed since the offer can do nothing with it');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Nothing once the entry or the season has ended
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_row('hal', 'w2', 'status'), '<null>', '[A9] a removed entry is gone from the club''s line');
select is(tests.wl_mine('rosa', 'W2', 'w2', 'position'), '<null>', '[A9] ... and the family''s');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$, $c$tests.wl_nrows('hal')$c$), '0', '[A9] one who left is gone too');
select is(tests.rb($s$select tests.wl_archive()$s$, $c$tests.wl_nrows('hal') || tests.q_as('pam', format('select count(*) from app.my_waitlist(%L::uuid)', tests.child_id('W1')))$c$),
  '00', '[A9] an archived season shows no line');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2)$s$, $c$tests.wl_nrows('hal') || tests.q_as('pam', format('select count(*) from app.my_waitlist(%L::uuid)', tests.child_id('W1')))$c$),
  '00', '[A9] nor does an ended one');

-- ---------------------------------------------------------------------------------------------------------
-- 9. A waiver opens after closing only with an offer
-- ---------------------------------------------------------------------------------------------------------
select is(tests.w_add('hal', 'Chargers', 'conc'), 'none', 'setup: a paper');
select is(tests.w_set('hal', 'Chargers', 'concussion', 'conc', false), 'none', 'setup: asked for');
select is(tests.wl_setting(true, true, 3), 'none', 'setup: the line stays open after closing');
select is(tests.wl_offer('hal', array['w1'], true), 'none', 'setup: offered again');
select is(tests.wl_close(), 'none', 'setup: sign-ups close');
select is(tests.w_open(who, tests.code('Chargers'), 'conc'), 'none', '[A6] ' || who || ' holds an offer and can read the paper') from unnest(array['pam','quin']) who;
select is(tests.wl_c(tests.w_open(who, tests.code('Chargers'), 'conc')), 'SM040', '[A6] ' || who || ' holds none') from unnest(array['rosa','olga','vic']) who;
select is(tests.q_as('pam', format('select state || ''/'' || sign_ups_closed::text from app.registration_link(%L)', tests.code('Chargers'))), 'open/true',
  '[A6] the page opens for the offer');
select tests.wl_lapse('w1');
select is(tests.wl_c(tests.w_open('pam', tests.code('Chargers'), 'conc')), 'SM040', '[A6] not once the offer ran out');

select * from finish();
rollback;
