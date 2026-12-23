-- 118_details_commands.sql  (047, tests-first; brief A1, A3, A4, A8, "Interfaces")
-- Questions per season, saving a child's details (all or nothing, versions, audit, notices), and the version 3 sign-up.
-- World as 117 (tests.seed_all_009).
begin;
select plan(144);

set local check_function_bodies = off;
select tests.seed_all_009();

create function tests.q_ver(p_org text, p_season uuid, p_who text) returns text language sql as $f$
  select tests.q_as(p_who, format('select version from app.season_questions_for_org(%L::uuid, %L::uuid)', tests.org_id(p_org), p_season)) $f$;
create function tests.has_q(p_org text, p_season uuid, p_who text, p_item text) returns text language sql as $f$
  select tests.q_as(p_who, format('select (%L = any(items::text[]))::text from app.season_questions_for_org(%L::uuid, %L::uuid)', p_item, tests.org_id(p_org), p_season)) $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Questions (A1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_ver('Chargers', tests.season_id('Chargers', 'Reg Fall'), 'hal'), '0', '[A1] no row yet: version 0');
select is(tests.has_q('Chargers', tests.season_id('Chargers', 'Reg Fall'), 'hal', i.item), i.expect, '[A1] tackle football list: ' || i.item)
  from (values ('second_guardian','true'), ('jersey','true'), ('pants','true'), ('helmet','true'), ('height_weight','true'), ('tshirt','false'),
               ('siblings','false'), ('school','false'), ('doctor','false'), ('address','false'), ('contact_1','false'), ('health','false')) i(item, expect);
select is(tests.has_q('Rams', tests.season_id('Rams', 'Reg Fall'), 'ida', i.item), i.expect, '[A1] cheer list: ' || i.item)
  from (values ('second_guardian','true'), ('tshirt','true'), ('shorts','true'), ('siblings','true'), ('helmet','false'), ('pants','false')) i(item, expect);
select is(tests.err_as('hal', format($q$select app.create_season(%L::uuid, %L::uuid, 'Flag', 'flag_football', current_date + 60, current_date + 150, current_date + 90, null)$q$,
            tests.org_id('Chargers'), tests.uid('season:flag'))), 'none', 'setup: a flag football season');
select is(tests.has_q('Chargers', tests.uid('season:flag'), 'hal', i.item), i.expect, '[A1] flag football list: ' || i.item)
  from (values ('second_guardian','true'), ('jersey','true'), ('shorts','true'), ('helmet','false'), ('pants','false'), ('height_weight','false')) i(item, expect);

select is(tests.d_set_q('hal', 'Chargers', 1, array['jersey']), 'SM022:questions', '[A1] a version that does not exist is stale');
select is(tests.d_set_q('hal', 'Chargers', 0, array['jersey','shoe']), 'SM009:items', '[A1] an unknown item');
select is(tests.d_set_q('hal', 'Chargers', 0, array['jersey','jersey']), 'SM009:items', '[A1] a repeated item');
select is(tests.d_set_q('hal', 'Chargers', 0, array[x]), 'SM009:items', '[A1] an always-asked item cannot be listed: ' || x)
  from unnest(array['address','contact_1','health']) x;
select is(tests.err_as('hal', format('select app.set_season_questions(%L::uuid, %L::uuid, 0, array[''jersey''])', tests.org_id('Chargers'),
            tests.season_id('Mustangs', 'Reg Fall'))), 'SM023', '[A1] another club''s season');
select is(tests.err_as('hal', format('select * from app.season_questions_for_org(%L::uuid, %L::uuid)', tests.org_id('Chargers'),
            tests.season_id('Mustangs', 'Reg Fall'))), 'SM023', '[A1] ... also on read');
select is(tests.d_audits('season.questions_changed'), 0, '[A1] refused saves write nothing');
select is(tests.d_set_q('hal', 'Chargers', 0, array['jersey','school']), 'none', '[A1] the admin saves');
select is(tests.q_ver('Chargers', tests.season_id('Chargers', 'Reg Fall'), 'hal') || tests.has_q('Chargers', tests.season_id('Chargers', 'Reg Fall'), 'hal', 'school')
          || tests.has_q('Chargers', tests.season_id('Chargers', 'Reg Fall'), 'hal', 'helmet'), '1truefalse', '[A1] ... and reads it back');
select is(tests.d_audits('season.questions_changed'), 1, '[A1] audited');
select is(tests.d_set_q('hal', 'Chargers', 0, array['pants']), 'SM022:questions', '[A1] the second of two admins is stale');
select is(tests.d_set_q('hal', 'Chargers', 1, array['school','jersey']), 'none', '[A1] the same items again');
select is(tests.q_ver('Chargers', tests.season_id('Chargers', 'Reg Fall'), 'hal') || '/' || tests.d_audits('season.questions_changed'), '1/1',
  '[A1] ... same version, no audit entry');

-- a copied season copies them
select is(tests.err_as('hal', format($q$select app.create_season(%L::uuid, %L::uuid, 'Next', 'tackle_football', current_date + 400, current_date + 500, current_date + 420, %L::uuid)$q$,
            tests.org_id('Chargers'), tests.uid('season:next'), tests.season_id('Chargers', 'Reg Fall'))), 'none', 'setup: copy the season');
select is(tests.q_ver('Chargers', tests.uid('season:next'), 'hal') || tests.has_q('Chargers', tests.uid('season:next'), 'hal', 'school')
          || tests.has_q('Chargers', tests.uid('season:next'), 'hal', 'helmet'), '1truefalse', '[A1] the copy has the source''s items, at version 1');
select is(tests.err_as('hal', format('select app.archive_season(%L::uuid, %L::uuid, 1)', tests.org_id('Chargers'), tests.uid('season:next'))), 'none', 'setup: archive');
select is(tests.err_as('hal', format('select app.set_season_questions(%L::uuid, %L::uuid, 1, array[''pants''])', tests.org_id('Chargers'), tests.uid('season:next'))),
  'SM026', '[A1] an archived season''s questions cannot change');
select is(tests.q_as('alice', format('select (''school'' = any(items::text[]) and questions_version = 1)::text from app.registration_link(%L)', tests.code('Chargers'))),
  'true', '[A2] the link carries the questions and their version');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Saving a child's details (A4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_save('alice', 'C1', jsonb_build_object(i, v)), 'SM009:' || i, '[II] refused ' || i || ': ' || why)
  from (values
    ('address',   tests.d_value('address') || '{"state":"ZZ"}', 'not a US state'),
    ('address',   tests.d_value('address') || '{"zip":"7999"}', 'short zip'),
    ('address',   tests.d_value('address') - 'city', 'no city'),
    ('address',   tests.d_value('address') || jsonb_build_object('line1', repeat('a', 101)), 'line1 too long'),
    ('address',   tests.d_value('address') || jsonb_build_object('line1', '12 Ma' || chr(8203) || 'in'), 'invisible character'),
    ('contact_1', tests.d_value('contact_1') || '{"phone":"512-555"}', 'not E.164'),
    ('contact_1', tests.d_value('contact_1') || '{"name":"  "}', 'blank name'),
    ('health',    '{"nothing":true,"note":"bees"}'::jsonb, 'nothing and a note'),
    ('health',    '{"nothing":false,"note":null}'::jsonb, 'neither'),
    ('health',    jsonb_build_object('nothing', false, 'note', repeat('a', 1001)), 'note too long'),
    ('health',    jsonb_build_object('nothing', false, 'note', 'a' || chr(7) || 'b'), 'control character'),
    ('doctor',    '{"name":"x"}'::jsonb, 'no phone'),
    ('insurance', tests.d_value('insurance') || jsonb_build_object('policyNumber', repeat('1', 51)), 'too long'),
    ('school',    '{"school":null,"district":"x"}'::jsonb, 'no school')
  ) t(i, v, why);
select matches(tests.d_save('alice', 'C1', '{"shoe":{"a":1}}'), '^SM009:', '[II] an unknown item');
select is(tests.d_save('alice', 'C1', tests.d_values('contact_1') || '{"health":{"nothing":false,"note":null}}'), 'SM009:health', '[A4] one bad item');
select is(tests.d_me('alice', 'C1', '{items,contact_1}'), '<null>', '[A4] ... nothing was stored');
select is(tests.d_audits('child.details_changed'), 0, '[IV] ... nor audited');

select tests.mark();
select is(tests.d_save('alice', 'C1', tests.d_values('address','school','health')), 'none', '[A4] alice saves three items');
select is(tests.d_audits('child.details_changed'), 3, '[IV] address, school and the rest each get their own entry');
select is((select count(*)::int from tests.new_notices() where kind = 'child_updated' and recipient = 'bob'), 3, '[A4] ... and their own notice to the other guardian');
select is((select count(*)::int from tests.new_notices() where kind = 'child_updated' and recipient <> 'bob'), 0, '[A4] ... and to nobody else');
select is((select count(*)::int from tests.new_notices() where recipient = 'bob' and params -> 'changedFields' ? i), 1, '[A4] bob is told what kind changed: ' || i)
  from unnest(array['address','school','health']) i;
select is((select count(*)::int from audit.entry where action = 'child.details_changed' and before is null and child_id = tests.child_id('C1')
             and after -> 'changedFields' is not null), 3, '[IV] changedFields only; before is null');
select is(tests.d_leaks('Qzaddr|Qzcity|79999|Qznote|peanut|Qzschool|Qzdistrict'), '0/0/0/0', '[IV] no value in any audit row or notice');

-- unchanged, stale, clear
select tests.mark();
select is(tests.d_save('bob', 'C1', tests.d_values('address')), 'none', '[A4] saving the same value is fine');
select is(tests.d_me('bob', 'C1', '{items,address,value,line1}'), '4417 Qzaddr Lane', 'premise: stored');
select is(tests.d_audits('child.details_changed') || '/' || (select count(*) from tests.new_notices()), '3/0', '[A4] ... and writes nothing');
create temp table v118 as select tests.d_me('alice', 'C1', '{items,address,version}') as v1;
select is(tests.d_save('alice', 'C1', jsonb_build_object('address', tests.d_value('address') || '{"line1":"  9 Qzaddr Road  ","line2":""}')), 'none',
  '[A4] a change');
select is(tests.d_me('alice', 'C1', '{items,address,value,line1}') || '|' || tests.d_me('alice', 'C1', '{items,address,value,line2}'),
  '9 Qzaddr Road|<null>', '[II] text is trimmed and empty becomes null');
select is(tests.d_save_raw('alice', 'C1', jsonb_build_object('address', jsonb_build_object('version', (select tests.d_num(v1) from v118), 'value', tests.d_value('address')))),
  'SM022:details', '[A4] a stale save');
select is(tests.d_save_raw('alice', 'C1', jsonb_build_object('address', jsonb_build_object('version', null, 'value', tests.d_value('address')))),
  'SM022:details', '[A4] "none stored" when one is stored is stale');
select is(tests.d_save_raw('alice', 'C1', jsonb_build_object(
            'contact_1', jsonb_build_object('version', null, 'value', tests.d_value('contact_1')),
            'address', jsonb_build_object('version', (select tests.d_num(v1) from v118), 'value', tests.d_value('address')))),
  'SM022:details', '[A4] one stale item refuses the whole save');
select is(tests.d_me('alice', 'C1', '{items,contact_1}'), '<null>', '[A4] ... the other item is not stored');
-- a repeat of an identical request
select matches(tests.d_save_raw('alice', 'C1', jsonb_build_object('contact_1', jsonb_build_object('version', null, 'value', tests.d_value('contact_1')))), '^none', 'setup: first send');
create temp table w118 as select tests.d_me('alice', 'C1', '{items,contact_1,version}') as v, tests.d_audits('child.details_changed') as n;
select matches(tests.d_save_raw('alice', 'C1', jsonb_build_object('contact_1', jsonb_build_object('version', null, 'value', tests.d_value('contact_1')))),
  '^(none|SM022:details)$', '[A4] sending it again');
select is(tests.d_same(tests.d_me('alice', 'C1', '{items,contact_1,version}') || '/' || tests.d_audits('child.details_changed'),
  (select v || '/' || n from w118)), 'true', '[A4] ... writes nothing twice');

create temp table c118 as select tests.d_num(tests.d_me('alice', 'C1', '{items,address,version}')) as v;
select is(tests.d_save('alice', 'C1', '{"address":null}'), 'none', '[A4] a guardian clears an item');
select is(tests.d_me('bob', 'C1', '{items,address}'), '<null>', '[A4] ... it is gone for both');
select is(tests.d_save('alice', 'C1', tests.d_values('address')), 'none', '[A4] entered again');
select is((tests.d_num(tests.d_me('alice', 'C1', '{items,address,version}')) > (select v from c118))::text, 'true', '[A4] a version is never used twice');
select is(tests.d_save_raw('alice', 'C1', jsonb_build_object('address', jsonb_build_object('version', (select v from c118), 'value', null))),
  'SM022:details', '[A4] so an old form cannot clear the new one');
select matches(tests.d_me('alice', 'C1', '{items,address,confirmedAt}'), '^\d{4}-', '[A2] each item says when it was confirmed');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The version 3 sign-up (A3, A8)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_withdraw('alice', 'C1', 'Chargers'), 'none', 'setup: free C1');
select is(tests.d_withdraw('alice', 'C2', 'Chargers'), 'none', 'setup: free C2');
select is(tests.d_save('alice', 'C1', '{"health":null,"contact_1":null,"school":null}'), 'none', 'setup: C1 has an address only');
select is(tests.d_set_q('hal', 'Chargers', 1, tests.d_every_item()), 'none', 'setup: Chargers asks everything');

select is(tests.d_reg_raw('alice', 'Chargers', 'x', 'C1', 'registration.sharing.v3', null), 'SM009:', '[A3] version 3 needs details');
select is(tests.d_reg('alice', 'Chargers', 'x', 'C1', '{"questionsVersion":1}'), 'SM022:questions', '[A2] the questions changed mid-form');
select is(tests.d_reg('alice', 'Chargers', 'x', 'C1'), 'SM009:contact_1', '[A3] the first emergency contact is required');
select is(tests.d_save('alice', 'C1', tests.d_values('contact_1')), 'none', 'setup: contact');
select is(tests.d_reg('alice', 'Chargers', 'x', 'C1'), 'SM009:health', '[A3] a health answer is required');
select is(tests.d_save('alice', 'C1', '{"health":{"nothing":true,"note":null}}'), 'none', '[A3] "Nothing to tell" is an answer');
select is(tests.d_reg('alice', 'Chargers', 'x', 'C1', '{"seen":{}}'), 'SM022:details', '[A2] every child item asked must be in seen');

-- mid-form: bob changes, or adds, after alice read the form
create temp table s118 as
  select jsonb_object_agg(i, coalesce(to_jsonb(tests.d_num(tests.d_me('alice', 'C1', format('{items,%s,version}', i)))), 'null'::jsonb)) as seen
    from unnest(array['address','contact_1','contact_2','health','doctor','insurance','school']) i;
select is(tests.rb($s$select tests.d_save('bob', 'C1', jsonb_build_object('address', tests.d_value('address') || '{"zip":"11111"}'))$s$,
            format($c$tests.d_reg('alice','Chargers','x','C1', jsonb_build_object('seen', %L::jsonb))$c$, (select seen from s118))),
  'SM022:details', '[A2] a detail changed mid-form');
select is(tests.rb($s$select tests.d_save('bob', 'C1', tests.d_values('doctor'))$s$,
            format($c$tests.d_reg('alice','Chargers','x','C1', jsonb_build_object('seen', %L::jsonb))$c$, (select seen from s118))),
  'SM022:details', '[A2] a detail added mid-form (seen said none)');

select is(tests.d_reg('alice', 'Chargers', 'x', 'C1', '{"addressWithheld":true}'), 'SM009:addressWithheld', '[A8] cannot withhold a stored address');
select is(tests.d_reg('alice', 'Chargers', 'x', 'C1', jsonb_build_object('answers', a)), 'SM009:' || k, '[A3] refused answer ' || a::text)
  from (values
    ('{"shoe":"am"}'::jsonb, 'shoe'), ('{"jersey":"xxl"}', 'jersey'), ('{"pants":1}', 'pants'), ('{"tshirt":"M"}', 'tshirt'), ('{"shorts":""}', 'shorts'),
    ('{"headIn":14}', 'headIn'), ('{"headIn":21.55}', 'headIn'), ('{"heightIn":91}', 'heightIn'), ('{"heightIn":50.5}', 'heightIn'),
    ('{"weightLb":19}', 'weightLb'), ('{"weightLb":401}', 'weightLb'), ('{"tackleSeasons":16}', 'tackleSeasons'),
    ('{"jerseyNumbers":[7,7]}', 'jerseyNumbers'), ('{"jerseyNumbers":[]}', 'jerseyNumbers'), ('{"jerseyNumbers":[100]}', 'jerseyNumbers'),
    ('{"jerseyNumbers":[1,2,3,4]}', 'jerseyNumbers'), ('{"volunteer":["referee"]}', 'volunteer'), ('{"siblingsTogether":"yes"}', 'siblingsTogether')
  ) t(a, k);
select is((select count(*)::int from app.season_registration where id = tests.d_id('x')), 0, '[II] no refused sign-up left a row');
select is(tests.d_reg('alice', 'Chargers', 'C1', 'C1',
  '{"answers":{"jersey":"ym","pants":null,"headIn":21.5,"heightIn":50,"weightLb":70,"tackleSeasons":0,"jerseyNumbers":[7,12],"volunteer":["team_parent"],"siblingsTogether":true}}'),
  'none', '[A3] everything optional may be skipped; good answers are taken');
select is(tests.d_club('hal', 'Chargers', 'C1', '{answers,jersey}') || '|' || tests.d_club('hal', 'Chargers', 'C1', '{answers,pants}')
          || '|' || tests.d_club('hal', 'Chargers', 'C1', '{contacts,contact_2}') || '|' || tests.d_club('hal', 'Chargers', 'C1', '{school}'),
  'ym|<null>|<null>|<null>', '[A3] the admin sees the answers, and nothing for what was skipped');
select is(tests.d_me('bob', 'C1', '{last,answers,jersey}'), 'ym', '[A2] either guardian gets last time''s answers');

-- an answer for an item that is not asked
select is(tests.d_save('dana', 'C3', tests.d_values('contact_1','health')), 'none', 'setup: C3 has no address');
select is(tests.d_reg_raw('dana', 'Wimberley', 'y', 'C3', 'registration.sharing.v3',
  format('{"questionsVersion":0,"addressWithheld":true,"answers":{"tshirt":"ym"},"seen":{"address":null,"contact_1":%s,"health":%s}}',
    coalesce(tests.d_num(tests.d_me('dana', 'C3', '{items,contact_1,version}'))::text, 'null'), coalesce(tests.d_num(tests.d_me('dana', 'C3', '{items,health,version}'))::text, 'null'))::jsonb),
  'SM009:tshirt', '[A3] a value for an item this season does not ask');

-- address: required, unless withheld
select is(tests.d_reg('dana', 'Wimberley', 'y', 'C3'), 'SM009:address', '[A3] the address is required');
select tests.mark();
select is(tests.d_reg('dana', 'Wimberley', 'y', 'C3', '{"addressWithheld":true}'), 'none', '[A8] withheld: the sign-up goes through');
select is(tests.d_club('pia', 'Wimberley', 'y', '{addressWithheld}'), 'true', '[A8] the club is told');

-- withheld is visible to the club and to no guardian (the separated parents)
select is(tests.d_save('alice', 'C2', tests.d_values('contact_1','health')), 'none', 'setup: C2 has no address');
select tests.mark();
select tests.add_guardian('C2', 'alice', 'bob', 'parent', 'bob2');
select tests.become_owner();
select tests.mark();
select is(tests.d_reg('alice', 'Wimberley', 'w', 'C2', '{"addressWithheld":true}'), 'none', '[A8] alice withholds C2''s address');
select is((select count(*)::int from tests.new_notices() where params::text ~* 'withheld'), 0, '[A8] no notice says so');
select is(tests.d_leaks('withheld'), '0/0/0/0', '[A8] no audit row or notice says so');
select is((left(tests.d_me(who, 'C2'), 1) = '{' and tests.d_me(who, 'C2') !~* 'withheld')::text, 'true', '[A8] no details read says so: ' || who)
  from unnest(array['alice','bob']) who;
select is(tests.q_as('bob', format('select (to_jsonb(array_agg(r))::text ~* ''withheld'')::text from app.my_child_registrations(%L::uuid) r', tests.child_id('C2'))),
  'false', '[A8] nor the registrations read');
select is(tests.d_n('bob', 'app.registration_answers'), '0', '[A8] nor the table');

-- stamps confirmed_at on what was seen
select is(tests.err($$update app.child_health set confirmed_at = now() - interval '1 year' where child_id = tests.child_id('C2')$$), 'none', 'setup: age the answer');
select is(tests.d_reg('alice', 'Chargers', 'C2', 'C2'), 'SM009:address', 'premise: Chargers needs C2''s address too');
select is(tests.d_reg('alice', 'Chargers', 'C2', 'C2', '{"addressWithheld":true}'), 'none', '[A3] withheld again');
select is(tests.q($$select (confirmed_at > now() - interval '1 day')::text from app.child_health where child_id = tests.child_id('C2')$$), 'true',
  '[A2] signing up confirms the items seen');

select * from finish();
rollback;
