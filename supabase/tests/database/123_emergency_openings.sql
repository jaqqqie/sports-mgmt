-- 123_emergency_openings.sql  (048, tests-first; brief A5, "Interfaces"; Principle I, IV)
-- app.record_emergency_openings: once each, only for notes this coach was sent, with a time held in bounds, and audited.
-- "Two at once" is in apps/api/test/integration/emergency.test.ts (it needs two connections). World: tests.e_world (121 header).
begin;
select plan(52);

set local check_function_bodies = off;
select tests.seed_all_010();
select tests.e_world();

-- the time and audit of one stored opening
create function pg_temp.at(p_opening text) returns text language sql as $f$
  select tests.q(format('select app.iso_utc(opened_at) from app.emergency_opening where id = %L', tests.uid('opening:' || p_opening))) $f$;
create function pg_temp.opened(p_expr text) returns text language sql as $f$
  select tests.last_entry('registration.emergency_opened', p_expr) $f$;

create temp table sent as select p, tests.e_take(p) from unnest(array['luis', 'kendra', 'ray', 'cody']) p;
-- the notes reached these coaches ten days ago
create function pg_temp.age_copies() returns void language plpgsql as $f$
begin execute $q$update app.emergency_copy set first_sent_at = now() - interval '10 days'$q$; exception when others then null; end $f$;
select pg_temp.age_copies();

-- ---------------------------------------------------------------------------------------------------------
-- 1. One opening, repeated
-- ---------------------------------------------------------------------------------------------------------
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('1', 'C1', date_trunc('second', now()) - interval '2 days'))), tests.e_done('1'),
  '[A5] an opening is taken');
select is(tests.e_openings() || '/' || tests.d_audits('registration.emergency_opened'), '1/1', '[A5, IV] stored and audited');
select is(pg_temp.at('1'), app.iso_utc(date_trunc('second', now()) - interval '2 days'), '[A5] with the time it happened');
select is(pg_temp.opened($$actor_adult_id = tests.uid('luis') and child_id = tests.child_id('C1') and organization_ids = array[tests.org_id('Chargers')]$$), 'true',
  '[IV] ... by whom, on which child, in which club');
select is(pg_temp.opened($$tests.e_keys(after)$$), 'childFirstName,childLastName,openedAt,orgName,seasonName,teamName', '[IV] ... names, team and time only');
select is(pg_temp.opened($$(after ->> 'teamName') || '|' || (after ->> 'openedAt')$$), '3rd–4th Navy|' || app.iso_utc(date_trunc('second', now()) - interval '2 days'),
  '[IV] ... the team and the time');
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('1', 'C1', now()))), tests.e_done('1'), '[A5] sent again: dealt with');
select is(tests.e_openings() || '/' || tests.d_audits('registration.emergency_opened'), '1/1', '[A5] ... and counted once');
select is(pg_temp.at('1'), app.iso_utc(date_trunc('second', now()) - interval '2 days'), '[A5] ... its first time kept');
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('2', 'C2'), tests.e_item('2', 'C2'))) is not null
          and tests.e_openings() = '2' and tests.d_audits('registration.emergency_opened') = 2, true, '[A5] the same id twice in one call: once');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Forged
-- ---------------------------------------------------------------------------------------------------------
select is(tests.e_record('kendra', jsonb_build_array(tests.e_item('k', 'C1'))), tests.e_done('k'), 'setup: kendra''s own opening');
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('f1', 'W'))), tests.e_done('f1'),
  '[A5] a sign-up never sent to him: the id comes back, so the phone stops sending it');
select is(tests.e_record('luis', jsonb_build_array(jsonb_build_object('id', tests.uid('opening:f2'), 'registrationId', gen_random_uuid(), 'openedAt', now()))),
  tests.e_done('f2'), '[A5] ... a sign-up that does not exist');
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('k', 'C1'))), tests.e_done('k'), '[A5] another coach''s opening id: comes back');
select is(tests.e_record(who, jsonb_build_array(tests.e_item('f-' || who, 'C1'))), tests.e_done('f-' || who), '[A5] ' || who || ' was sent nothing')
  from unnest(array['alice', 'hal', 'ray', 'cody']) who;
select is(tests.e_openings() || '/' || tests.d_audits('registration.emergency_opened'), '3/3', '[A5, IV] none of these was written');
select is(tests.q(format('select adult_id = %L from app.emergency_opening where id = %L', tests.uid('kendra'), tests.uid('opening:k'))), 'true',
  '[A5] kendra''s opening is still hers');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The time is held between the first sending and now
-- ---------------------------------------------------------------------------------------------------------
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('future', 'C1', now() + interval '3 days'))), tests.e_done('future'), '[A5] a future time is taken');
select is(tests.q(format('select opened_at between now() and clock_timestamp() from app.emergency_opening where id = %L', tests.uid('opening:future'))), 'true',
  '[A5] ... and held at now');
select is(tests.e_record('luis', jsonb_build_array(tests.e_item('early', 'C1', now() - interval '30 days'))), tests.e_done('early'), '[A5] a time before the sending is taken');
select is(pg_temp.at('early'), app.iso_utc(now() - interval '10 days'), '[A5] ... and held at the first sending');
select is(pg_temp.opened($$after ->> 'openedAt'$$), app.iso_utc(now() - interval '10 days'), '[IV] the audit says the held time');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Late
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($s$select tests.run('hal', format('select app.unassign_staff(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
                        tests.assignment_id('kendra', 'Chargers', 'Reg Fall', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Reg Fall', '3rd–4th Navy')))$s$,
  $c$tests.e_record('kendra', jsonb_build_array(tests.e_item('late', 'C2'))) || '|' || (pg_temp.at('late') ~ '^2')::text$c$),
  tests.e_done('late') || '|true', '[A5] a coach who has left can still hand in what they opened');
select is(tests.rb($s$select tests.run('hal', tests.set_team_sql('Chargers', tests.d_id('C1'), null))$s$,
  $c$tests.e_record('luis', jsonb_build_array(tests.e_item('moved', 'C1'))) || '|' || pg_temp.opened($$(after ? 'teamName')::text || ' ' || coalesce(after ->> 'teamName', '-')$$)$c$),
  tests.e_done('moved') || '|true -', '[A5] the child off the team since: recorded, team null');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Malformed and too many: nothing written
-- ---------------------------------------------------------------------------------------------------------
create temp table before_bad as select tests.e_openings() as n, tests.d_audits('registration.emergency_opened') as a;
select is(tests.e_record('luis', body), 'SM009:openings', '[A5] refused: ' || label)
  from (select 'an object' as label, '{}'::jsonb as body
        union all select 'a string', '"x"'::jsonb
        union all select 'null', 'null'::jsonb
        union all select label, jsonb_build_array(tests.e_item('good', 'C1'), bad)
          from (values ('an item that is not an object', '1'::jsonb),
                       ('no id', tests.e_item('b', 'C1') - 'id'),
                       ('a bad id', tests.e_item('b', 'C1') || '{"id":"nope"}'),
                       ('no registrationId', tests.e_item('b', 'C1') - 'registrationId'),
                       ('a bad registrationId', tests.e_item('b', 'C1') || '{"registrationId":"nope"}'),
                       ('no openedAt', tests.e_item('b', 'C1') - 'openedAt'),
                       ('a bad openedAt', tests.e_item('b', 'C1') || '{"openedAt":"Qznote"}')) v(label, bad)) x;
select is(case when tests.d_num(tests.e_openings()) > 0 then tests.e_openings() || '/' || tests.d_audits('registration.emergency_opened') end, (select n || '/' || a from before_bad),
  '[A5] not even the good item beside a bad one is written');
create temp table many as
  select n, (select jsonb_agg(tests.e_item('m' || i, 'C1', now() - (i % 9) * interval '1 day')) from generate_series(1, n) i) as body from unnest(array[200, 201]) n;
select is(tests.e_record('luis', (select body from many where n = 201)), 'SM009:openings', '[A5] 201 openings: refused');
select is(tests.d_num(tests.e_openings()), tests.d_num((select n from before_bad)), '[A5] ... nothing written');
select isnt(tests.d_num(tests.e_openings()), null, '[A5] premise: the openings can be counted');
select is(cardinality(string_to_array(tests.e_record('luis', (select body from many where n = 200)), ',')), 200, '[A5] 200 are taken');
select is(tests.d_num(tests.e_openings()) - tests.d_num((select n from before_bad)), 200, '[A5] ... all stored');
select is(tests.e_record('luis', '[]'::jsonb), 'none', '[A5] an empty list');

-- ---------------------------------------------------------------------------------------------------------
-- 5b. A family's activity can't be flooded (security review)
-- ---------------------------------------------------------------------------------------------------------
create temp table before_flood as select tests.d_num(tests.e_openings()) as n;
select is(cardinality(string_to_array(tests.e_record('kendra', (select jsonb_agg(tests.e_item('fl' || i, 'C2')) from generate_series(1, 60) i)), ',')), 60,
  '[A5] 60 openings of one player in a day: every id comes back');
select is(tests.d_num(tests.e_openings()) - (select n from before_flood), 50, '[A5] ... 50 are stored');
select is(tests.rb($s$update app.emergency_copy set first_sent_at = now() - interval '20 days', last_sent_at = now() - interval '9 days'$s$,
  $c$tests.e_record('kendra', jsonb_build_array(tests.e_item('old', 'C2'))) || '|' || pg_temp.at('old')$c$),
  tests.e_done('old') || '|<null>', '[A5] longer after the last sending than a phone keeps the notes: the id comes back, nothing stored');
select is(tests.rb($s$update app.emergency_copy set first_sent_at = now() - interval '20 days', last_sent_at = now() - interval '9 days'$s$,
  $c$tests.e_record('kendra', jsonb_build_array(tests.e_item('within', 'C2', now() - interval '5 days'))) || '|' || (pg_temp.at('within') ~ '^2')::text$c$),
  tests.e_done('within') || '|true', '[A5] ... one from within those days, sent late, is stored');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Who can call it, and what leaks
-- ---------------------------------------------------------------------------------------------------------
select is(tests.e_record('nina', '[]'::jsonb), 'SM008:', '[A5] no profile');
select is(left(tests.e_record('anon', '[]'::jsonb), 5), '42501', '[A5] signed out');
select is(left(tests.e_record('alice_revoked', '[]'::jsonb), 5), 'SM001', '[A5] a revoked session');
select is(tests.d_leaks('Qzaddr|Qznote|Qzdoctor|Qzcontact|\+1512555|Qzschool|QZPOL|Qzinsurer') || '|' || (tests.d_audits('registration.emergency_opened') > 0)::text,
  '0/0/0/0|true', '[IV] no health text, contact or phone anywhere in audit, with openings on record');

select * from finish();
rollback;
