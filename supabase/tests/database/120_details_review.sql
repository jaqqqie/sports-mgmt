-- 120_details_review.sql  (047, security review): ways round a hidden address that the review found.
begin;
select plan(26);
set local check_function_bodies = off;
select tests.seed_all_009();

select is(tests.d_withdraw('alice', 'C1', 'Chargers') || tests.d_withdraw('alice', 'C1', 'Wimberley') || tests.d_withdraw('alice', 'C2', 'Chargers'), 'nonenonenone', 'setup: the seed''s sign-ups are ended');
select is(tests.d_save('alice', 'C1', tests.d_values('address','contact_1','health','school')), 'none', 'setup: C1''s details');
select is(tests.d_reg('alice', 'Chargers', 'C1', 'C1'), 'none', 'setup: alice signs C1 up at Chargers');
select is(tests.d_reg('bob', 'Mustangs', 'M', 'C1'), 'none', 'setup: bob, not hidden yet, signs C1 up at Mustangs');
select is(tests.d_club('dana', 'Mustangs', 'M', '{given}') like '%address%', true, 'premise: Mustangs sees that an address was given');
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob'), 'none', 'setup: hal hides the address from bob');

-- a hidden guardian must not hand the address to a club of his choice
select is(tests.d_reg('bob', 'Wimberley', 'W', 'C1'), 'none', '[A7] bob can still sign C1 up');
select is(tests.d_club('pia', 'Wimberley', 'W', '{shared}') like '%address%', false, '[A7] ... but the address is not among what he shared');
select is(tests.d_open('pia', 'Wimberley', 'W', '{address}'), '<null>', '[A7] ... and that club can''t open it');
select is(tests.d_open('pia', 'Wimberley', 'W', '{health,note}'), 'Qznote peanut', '[A6] ... while the health note he can see is shared');
select is(tests.d_open('dana', 'Mustangs', 'M', '{address}'), '<null>', '[A7] the club he chose before the hiding loses it too');
select is(tests.d_club('dana', 'Mustangs', 'M', '{given}') like '%address%', false, '[A7] ... and is not told one is stored');
select is(tests.d_open('hal', 'Chargers', 'C1', '{address,line1}'), '4417 Qzaddr Lane', '[A5] the sign-up alice made is untouched');

-- withheld stays withheld, whatever is entered later
select is(tests.rb($s$select tests.d_save('dana','C3', tests.d_values('contact_1','health')) || tests.d_reg('dana','Wimberley','y','C3','{"addressWithheld":true}') || tests.d_save('dana','C3', tests.d_values('address'))$s$,
  $c$tests.d_club('pia','Wimberley','y','{given}') || tests.d_open('pia','Wimberley','y','{address}')$c$), '["health"]<null>',
  '[A8] an address entered after it was withheld does not reach that club');

-- an admin the address is hidden from is not told a sibling's was withheld
select tests.add_admin('Chargers', 'hal', 'bob', 'bobadmin');
select is(tests.d_save('alice', 'C2', tests.d_values('contact_1','health')), 'none', 'setup: C2''s details, no address');
select is(tests.d_reg('alice', 'Chargers', 'C2', 'C2', '{"addressWithheld":true}'), 'none', 'setup: alice withholds C2''s address');
select is(tests.d_club('hal', 'Chargers', 'C2', '{addressWithheld}'), 'true', '[A8] hal is told');
select is(tests.d_club('bob', 'Chargers', 'C2', '{addressWithheld}'), 'false', '[A8] bob, hidden through C1, is not');
select is(tests.d_club('bob', 'Chargers', 'C2', '{hiddenBy}'), '["Chargers"]', '[A7] ... and is told which club to ask');

-- a removed guardian's restriction can still be seen and lifted
select is(tests.d_me('alice', 'C1', '{seenBy}') like '%Bob%', false, '[A8] bob is not among those who will see it');
select tests.become_owner();
update app.guardianship set status = 'removed', ended_at = now() where child_id = tests.uid('C1') and adult_id = tests.uid('bob');
select is(tests.d_club('hal', 'Chargers', 'C1', '{hiddenFrom,0,mine}'), 'true', '[A7] the restriction on a removed guardian is still listed');
select is(tests.d_show('hal', 'Chargers', 'C1', 'bob'), 'none', '[A7] ... and can be lifted');

-- a new sport changes what is asked, so it must change the version
select is(tests.d_set_q('hal', 'Chargers', 0, array['doctor']), 'none', 'setup: hal chose his own list');
select tests.become_owner();
update app.season set sport = 'cheer' where id = (select season_id from app.season_registration where id = tests.d_id('C1'));
select is((select items::text || version from app.season_questions where season_id = (select season_id from app.season_registration where id = tests.d_id('C1'))),
  '{doctor}1', '[A1] a chosen list survives a change of sport');
update app.season set sport = 'cheer' where id = (select season_id from app.season_registration where id = tests.d_id('W'));
select is((select version from app.season_questions where season_id = (select season_id from app.season_registration where id = tests.d_id('W'))),
  1, '[A1] an untouched list follows the sport, under a new version');

-- lock mode: hiding must not block, or deadlock with, notices that only reference the child
select is(tests.q($$select (prosrc ~ 'for no key update')::text from pg_proc where oid = 'app.hide_address'::regproc$$), 'true',
  '[review] hide_address takes the child lock that foreign keys don''t wait for');
select * from finish();
rollback;
