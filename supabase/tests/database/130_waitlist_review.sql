-- 130_waitlist_review.sql  (050, review findings): who is told and what the club learns when a child leaves the line, removing
-- a division after the season, an offer's last day at the season's end, and a replayed join. World tests.seed_all_010.
begin;
select plan(15);

set local check_function_bodies = off;
select tests.seed_all_010();
select tests.wl_family('hana', 'H1');
select tests.wl_family('pam', 'W1', 'quin');
select tests.wl_family('rosa', 'W2');
select is(tests.wl_limit('Chargers', '6th', '1'), 'none', 'setup: 6th takes one');
select is(tests.wl_reg('hana', 'H1', 'H1'), 'none', 'setup: taken');
select is(tests.wl_join('pam', 'w1', 'W1') || tests.wl_join('rosa', 'w2', 'W2'), 'nonenone', 'setup: two wait');

-- leaving: the other guardians are told; the club learns no name it was never given
create function tests.left_actor(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select actor_display_name from audit.entry where action = 'registration.waitlist_left' and child_id = %L$q$,
    tests.child_id('W1'))) $f$;
select is(tests.rb($s$select tests.wl_leave('quin','w1')$s$,
    $c$tests.wl_notes('pam', 'waitlist_left') || '/' || tests.wl_notes('quin', 'waitlist_left')$c$), '1/0',
  '[V] the other guardian is told that the child left the line');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$,
    format($c$tests.wl_notes('quin', 'waitlist_left') || '|' || tests.q($q$select (params ?& array['childFirstName','seasonName','orgName','divisionName','actorName'])::text
      from app.notice where recipient_adult_id = %L and kind::text = 'waitlist_left'$q$)$c$, tests.uid('quin'))), '1|true',
  '[V] ... whoever leaves, with the names');
select is(tests.rb($s$select tests.wl_leave('quin','w1')$s$, $c$tests.left_actor('hal')$c$), 'A guardian',
  '[I, II] the club does not learn the name of a guardian who did not join');
select is(tests.rb($s$select tests.wl_leave('quin','w1')$s$,
    $c$(select (e.actor_adult_id = tests.uid('quin'))::text || '|' || (s.after ->> 'actorName' ~ 'Quin')::text
          from audit.entry e join audit.entry_sensitive s on s.entry_id = e.id where e.action = 'registration.waitlist_left')$c$), 'true|true',
  '[IV] the record still says who, the name where no role reads it');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$, $c$(tests.left_actor('hal') ~ 'Pam')::text$c$), 'true',
  'the joiner, whose name the club has, is named');

-- the last day never passes the season's end
select is(tests.wl_setting(true, false, 14), 'none', 'setup: 14 days');
select is(tests.rb($s$select tests.w_end_season('Chargers', -2), tests.wl_offer('hal', array['w1'], true)$s$,
    $c$(tests.wl_get('w1', 'offer_last_day') = (tests.wl_today() + 2)::text)::text$c$), 'true',
  '[A5b] an offer ends with the season');
select is(tests.rb($s$select tests.wl_offer('hal', array['w1'], true)$s$,
    $c$(tests.wl_get('w1', 'offer_last_day') = (tests.wl_today() + 14)::text)::text$c$), 'true', '[A5b] ... otherwise after the days set');

-- a replay whose entry has ended
create function tests.replay() returns text language sql as $f$ select tests.wl_c(tests.wl_join('pam', 'w1', 'W1')) $f$;
select is(tests.rb($s$select tests.wl_leave('quin','w1')$s$, $c$tests.replay()$c$), 'SM023', 'a replayed join whose entry has ended says gone');

-- a division after the season: its line ends with it
select is(tests.err_as('hal', format('select app.remove_registration(%L::uuid, %L::uuid, 1)', tests.org_id('Chargers'), tests.wl_rid('H1'))),
  'none', 'setup: no sign-up is left in 6th');
create function tests.drop_6th() returns text language sql as $f$
  select tests.err_as('hal', format('select app.remove_division(%L::uuid, %L::uuid, %s)', tests.org_id('Chargers'),
    tests.wl_div('Chargers', '6th'), tests.division_version('Chargers', 'Reg Fall', '6th'))) $f$;
select is(tests.drop_6th(), 'SM068', 'while the season runs the line is cleared first');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2)$s$,
    $c$tests.wl_run($r$tests.drop_6th()$r$) || '|' || tests.wl_get('w1', 'status') || '|' || tests.wl_get('w2', 'status')
       || '|' || tests.wl_audits('registration.waitlist_removed')$c$), 'none/3/0|removed|removed|2',
  '[IV] after the season: removed, each entry audited, nobody messaged');

select * from finish();
rollback;
