-- 129_waitlist_commands.sql  (050, tests-first; brief A1-A8, "Interfaces"; ADR 0032; Principle IV, V, VII, VIII)
-- Limits, the season's switch, the line, offers, accepting, taking back, removing, audit and notices. World tests.seed_all_010.
begin;
select plan(233);

set local check_function_bodies = off;
select tests.seed_all_010();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Places (A1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.division where place_limit is not null$$), '0', '[A1] no limit unless one is set');
select is(tests.wl_c(tests.wl_limit('Chargers', '6th', v)), 'SM009', '[A1] refused limit ' || v) from unnest(array['0','1000','-1','"5"']) v;
select is(tests.rb('select 1', format($c$tests.wl_limit('Chargers','6th',%L) || '|' || tests.wl_places('Chargers','6th','place_limit')$c$, v)),
  'none|' || v, '[A1] limit ' || v) from unnest(array['1','999']) v;
select is(tests.rb($s$select tests.wl_limit('Chargers','6th','5')$s$,
  $c$tests.wl_run($r$tests.wl_limit('Chargers','6th','null')$r$) || '|' || tests.wl_places('Chargers','6th','place_limit')$c$), 'none/1/0|<null>',
  '[A1, IV] a limit can be taken off, audited');
select is(tests.rb($s$select tests.wl_limit('Chargers','6th','5')$s$, $c$tests.q($q$select count(*) from audit.entry where after ->> 'placeLimit' = '5'$q$)$c$),
  '1', '[IV] the audit entry carries placeLimit');
select is(tests.rb('select 1', format($c$tests.err_detail_as('hal', format('select app.update_division(%%L::uuid, %%L::uuid, %s, ''{"placeLimit":5}'')',
    tests.org_id('Chargers'), tests.wl_div('Chargers','6th')))$c$, tests.division_version('Chargers', 'Reg Fall', '6th') + 7)), 'SM022:',
  '[A1] a stale version is refused');
select is(tests.err_as('hal', format($q$select app.add_division(%L::uuid, %L::uuid, %L::uuid, '7th', 'grade', 7, 7, null, 12)$q$,
    tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.wl_rid('div7'))), 'none', '[A1] a new division takes a limit');
select is(tests.q(format('select place_limit from app.division where id = %L', tests.wl_rid('div7'))), '12', '[A1] ... and keeps it');
select is(tests.err_as('hal', format($q$select app.add_division(%L::uuid, %L::uuid, %L::uuid, '8th', 'grade', 8, 8, null, 1000)$q$,
    tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.wl_rid('div8'))), 'SM009', '[A1] out of range on add');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname in ('add_division','place_registration','register_child')$$), '3',
  'no old overload is left beside a changed command');

-- ---------------------------------------------------------------------------------------------------------
-- 2. The season's switch (A8, A5b)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_set_get(k), v, '[A8] default ' || k) from (values ('on','true'), ('afterClose','false'), ('offerDays','3'), ('version','0')) t(k, v);
select is(tests.wl_run($r$tests.wl_setting(true, false, 3)$r$), 'none/0/0', '[IV] no change, no audit');
select is(tests.wl_set_get('version'), '0', '[A8] ... and the same version');
select is(tests.wl_setting(true, false, d), 'SM009:offerDays', '[A5b] refused days ' || coalesce(d::text, 'null')) from unnest(array[0, 15, null]) d;
select is(tests.wl_setting(null, false, 3), 'SM009:on', '[A8] the switch has no default');
select is(tests.wl_setting(true, null, 3), 'SM009:afterClose', '[A8] nor the second switch');
select is(tests.wl_run($r$tests.wl_setting(true, true, 14)$r$), 'none/1/0', '[IV] a change is audited once');
select is(tests.wl_audits('season.waitlist_changed', $$e.after ->> 'offerDays' = '14' and e.after ->> 'afterClose' = 'true' and e.after ? 'name' and e.before ->> 'offerDays' = '3'$$), 1,
  '[IV] ... with name and settings, before and after');
select is(tests.wl_set_get('offerDays') || '/' || tests.wl_set_get('afterClose'), '14/true', '[A5b] saved');
select is(tests.wl_setting(true, false, 1, 'Chargers', null, 0), 'SM022:waitlist', '[A8] a stale version is refused');
select is(tests.rb($s$select tests.wl_archive()$s$, $c$tests.wl_c(tests.wl_setting(false, false, 3))$c$), 'SM026', '[A8] an archived season cannot change');
select is(tests.wl_set_get('offerDays', 'Mustangs'), '3', '[I] another club''s setting is its own');
select is(tests.wl_setting(true, false, 3), 'none', 'setup: back to the defaults');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Full, and joining the line (A2, A3, A4)
-- ---------------------------------------------------------------------------------------------------------
select tests.wl_family('hana', 'H1');
select tests.wl_family('pam', 'W1', 'quin');
select tests.wl_family('rosa', 'W2');
select tests.wl_family('sam', 'W3');
select tests.wl_family('tina', 'W4');
select tests.wl_person('pam');
select tests.authenticate_as_adult('pam');
select app.create_child('W1b', 'Waitfam', null, current_date - 4000, 'mother'::app.relationship);
select tests.become_owner();
select is(tests.wl_limit('Chargers', '6th', '1'), 'none', 'setup: 6th takes one');
select is(tests.wl_reg('hana', 'H1', 'H1'), 'none', '[A2] the last place is taken');
select is(tests.wl_run($r$tests.wl_reg('pam', 'W1', 'W1')$r$), 'SM064/0/0', '[A2] the next family is refused, nothing written');
select is(tests.q(format('select count(*) from app.season_registration where child_id = %L', tests.child_id('W1'))), '0', '[A2] ... no sign-up');
select is(tests.wl_places('Chargers', '6th', 'held'), '1', '[A1] held');
select is(tests.wl_places('Chargers', '6th', 'waiting') || '/' || tests.wl_places('Chargers', '6th', 'offered'), '0/0', '[A1] nobody waits yet');

-- refusals of joining
select is(tests.wl_run($r$tests.wl_join('pam', 'x', 'W1', '3rd–4th')$r$), 'SM067/0/0', '[A4] a division with room: sign up instead');
select is(tests.wl_join('pam', 'x', 'W1', '8U', 'Mustangs', tests.code('Chargers')), 'SM023:divisionId', '[I] another season''s division');
select is(tests.wl_c(tests.wl_join('pam', 'x', 'W1', '6th', 'Chargers', tests.code('nowhere'))), 'SM001', '[I] an unknown link');
select is(tests.wl_c(tests.wl_join(who, 'x', 'W1')), 'SM001', '[V] ' || who || ' is no guardian of W1') from unnest(array['rosa','hal','olga']) who;
select is(tests.wl_c(tests.wl_join('pam', 'x', 'W1', '6th', 'Chargers', null, w)), 'SM009', '[VII] refused wording ' || coalesce(w, 'none'))
  from unnest(array['registration.sharing.v3', 'waitlist.sharing.vx', null]) w;
select is(tests.wl_c(tests.wl_join('pam', 'x', 'W1', '6th', 'Chargers', null, 'waitlist.sharing.v1', null)), 'SM009', '[A3] a grade is needed');
select is(tests.wl_c(tests.wl_join('alice', 'x', 'C1', '6th')), 'SM041', '[A3] a child already signed up');
select is(tests.rb($s$select tests.wl_setting(false, false, 3)$s$, $c$tests.wl_run($r$tests.wl_join('pam','x','W1')$r$)$c$), 'SM065/0/0', '[A8] switched off');
select is(tests.rb($s$select tests.wl_archive()$s$, $c$tests.wl_c(tests.wl_join('pam','x','W1'))$c$), 'SM040', '[A8] an archived season');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2)$s$, $c$tests.wl_c(tests.wl_join('pam','x','W1'))$c$), 'SM040', '[A8] an ended season');

-- joining: one entry, one audit entry, the other guardian told
select is(tests.wl_run($r$tests.wl_join('pam', 'w1', 'W1')$r$), 'none/1/1', '[A3, IV] joined');
select is(tests.wl_notes('quin', 'waitlist_joined') || '/' || tests.wl_notes('pam', 'waitlist_joined'), '1/0', '[V] the other guardian is told');
select is(tests.q(format($q$select (params ?& array['childFirstName','seasonName','orgName','divisionName','actorName'])::text || '|' || (child_id = %L)::text
    from app.notice where recipient_adult_id = %L and kind::text = 'waitlist_joined'$q$, tests.child_id('W1'), tests.uid('quin'))), 'true|true',
  '[V] ... with the names, about the child');
select is(tests.wl_audits('registration.waitlist_joined', format($q$e.child_id = %L and e.season_id = %L and e.division_id = %L and e.organization_ids = array[%L::uuid]
    and e.actor_adult_id = %L and e.after ?& array['seasonName','orgName','divisionName','childFirstName','childLastName']$q$,
    tests.child_id('W1'), tests.season_id('Chargers', 'Reg Fall'), tests.wl_div('Chargers', '6th'), tests.org_id('Chargers'), tests.uid('pam'))), 1,
  '[IV] the audit entry names child, club, season and division');
select is(tests.wl_get('w1', $$status::text || '|' || grade::text || '|' || (joined_by_adult_id = tests.uid('pam'))::text || '|' || sharing_wording_version
    || '|' || (organization_id = tests.org_id('Chargers'))::text || '|' || num_nonnulls(offered_by_adult_id, offered_at, offer_last_day, registration_id, ended_at)$$),
  'waiting|6|true|waitlist.sharing.v1|true|0', '[A3, VII] what is stored');
select is(tests.q(format('select count(*) from app.season_registration where child_id = %L', tests.child_id('W1'))), '0', '[VIII] joining makes no sign-up, so no fee or payment');
select is(tests.wl_run($r$tests.wl_join('pam', 'w1', 'W1')$r$), 'none/0/0', '[A3] the same send again changes nothing');
select is(tests.q_as('pam', format($q$select entry_id::text || '|' || replayed::text from app.join_waitlist(%L::uuid, %L, %L::uuid, '6', %L::uuid, 'waitlist.sharing.v1')$q$,
    tests.wl_id('w1'), tests.code('Chargers'), tests.child_id('W1'), tests.wl_div('Chargers', '6th'))), tests.wl_id('w1') || '|true', '[A3] ... and says so');
select is(tests.wl_run($r$tests.wl_join('pam', 'w1-again', 'W1')$r$), 'SM066/0/0', '[A3] a second join');
select is(tests.wl_run($r$tests.wl_join('quin', 'w1-quin', 'W1')$r$), 'SM066/0/0', '[A3, V] nor by the other guardian');
select is(tests.wl_c(tests.wl_join('pam', 'w1-other', 'W1', '3rd–4th')), 'SM066', '[A3] nor for another division');
select is(tests.q(format('select count(*) from app.waitlist_entry where child_id = %L', tests.child_id('W1'))), '1', '[A3] one entry');
select is(tests.wl_join('rosa', 'w2', 'W2'), 'none', 'setup: W2 joins');
select is(tests.wl_join('sam', 'w3', 'W3'), 'none', 'setup: W3 joins');
select tests.wl_age('w1', 30);
select tests.wl_age('w2', 20);
select tests.wl_age('w3', 10);
select is(tests.wl_mine('pam', 'W1', 'w1', 'position') || tests.wl_mine('rosa', 'W2', 'w2', 'position') || tests.wl_mine('sam', 'W3', 'w3', 'position'), '123',
  '[A3] places in line');
select is(tests.wl_mine('quin', 'W1', 'w1', $$division_name || '|' || org_name || '|' || season_name || '|' || joined_by_is_me::text || '|' || (joined_by_name ~ 'Pam')::text
    || '|' || (offer_last_day is null)::text || '|' || (code = tests.code('Chargers'))::text$$), '6th|Chargers|Reg Fall|false|true|true|true',
  '[V] the other guardian sees the entry and who joined');
select is(tests.wl_places('Chargers', '6th', 'waiting') || '/' || tests.wl_places('Chargers', '6th', 'held'), '3/1', '[A1] three wait, one holds');
select is(tests.wl_row('hal', 'w2', 'position'), '2', '[A3] the club sees the same order');

-- the line is fair: a free place, a raised limit and no limit at all
create function tests.newcomer(p_setup text) returns text language sql as $f$
  select tests.rb(p_setup, $c$tests.wl_run($r$tests.wl_reg('tina','W4','W4')$r$)$c$) $f$;
create function tests.free_h1() returns text language sql as $f$
  select tests.err_as('hal', format('select app.remove_registration(%L::uuid, %L::uuid, 1)', tests.org_id('Chargers'), tests.wl_rid('H1'))) $f$;
select is(tests.newcomer('select tests.free_h1()'), 'SM064/0/0', '[A4] a freed place does not go to a new family');
select is(tests.newcomer($s$select tests.wl_limit('Chargers','6th','5')$s$), 'SM064/0/0', '[A4] nor after the limit is raised');
select is(tests.newcomer($s$select tests.wl_limit('Chargers','6th','null')$s$), 'SM064/0/0', '[A4] or removed');
select is(tests.rb($s$select tests.free_h1()$s$, $c$tests.wl_c(tests.wl_reg('rosa','W2','W2'))$c$), 'SM064', '[A4] a family in line cannot just sign up either');
select is(tests.rb($s$select tests.free_h1()$s$, $c$tests.wl_c(tests.wl_join('tina','w4','W4'))$c$), 'none', '[A4] the newcomer joins behind them');
select is(tests.rb($s$select tests.free_h1()$s$, $c$tests.wl_places('Chargers','6th','held') || '/' || tests.wl_places('Chargers','6th','waiting')$c$), '0/3',
  '[A1] a free place with a line');

-- either guardian leaves
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_leave('rosa','w1'))$c$), 'SM001', '[V] another family cannot take W1 off');
select is(tests.rb('select 1', $c$tests.wl_run($r$tests.wl_leave('quin','w1')$r$) || '|' || tests.wl_get('w1', $q$status::text || '|' || (ended_by_adult_id = tests.uid('quin'))::text || '|' || (ended_at is not null)::text$q$)$c$),
  'none/1/1|left|true|true', '[A3, V] the other guardian leaves; audited, and the joiner is told');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$, $c$tests.wl_run($r$tests.wl_leave('pam','w1')$r$)$c$), 'SM023/0/0', '[A3] leaving twice');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$, $c$tests.wl_mine('rosa','W2','w2','position') || tests.wl_audits('registration.waitlist_left')$c$), '11',
  '[A3] the next one moves up');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$, $c$tests.wl_c(tests.wl_join('pam','w1-new','W1')) || '|' || tests.wl_mine('pam','W1','w1-new','position')$c$), 'none|3',
  '[A3] joining again goes to the back');
select is(tests.rb($s$select tests.wl_leave('pam','w1')$s$,
    format($c$tests.wl_c(tests.err_detail($u$update app.waitlist_entry set grade = '5' where id = %L$u$))$c$, tests.wl_id('w1'))), 'SM023', 'an ended entry never changes');
select is(tests.rb($s$select tests.wl_setting(false, false, 3)$s$, $c$tests.wl_c(tests.wl_leave('pam','w1')) || '|' || tests.wl_get('w2', 'status')$c$), 'none|waiting',
  '[A8] switched off, those in line stay and can leave');

-- "Not sure": refused only when no division is open to families
select is(tests.rb($s$select 1$s$, $c$tests.wl_c(tests.wl_reg('tina','ns','W4',null))$c$), 'none', '[D3] some division is open: not sure is fine');
select tests.wl_family('uma', 'W5');
select is(tests.wl_limit('Wimberley', '3rd–4th', '1'), 'none', 'setup: Wimberley''s only division is full');
select is(tests.wl_run($r$tests.wl_reg('uma','ns','W5',null,'Wimberley')$r$), 'SM064/0/0', '[D3] every division full: not sure is refused');
select is(tests.rb($s$select tests.wl_join('uma','w5','W5','3rd–4th','Wimberley'), tests.wl_limit('Wimberley','3rd–4th','null')$s$,
    $c$tests.wl_c(tests.wl_reg('tina','ns','W4',null,'Wimberley'))$c$), 'SM064', '[D3] no limit but a line: still not open');
select is(tests.rb($s$select tests.wl_limit('Wimberley','3rd–4th','2')$s$, $c$tests.wl_c(tests.wl_reg('uma','ns','W5',null,'Wimberley'))$c$), 'none', '[D3] room again');

-- after sign-ups close
select is(tests.rb($s$select tests.wl_close()$s$, $c$tests.wl_run($r$tests.wl_join('tina','w4','W4')$r$)$c$), 'SM040/0/0', '[D2] closed, second switch off');
select is(tests.rb($s$select tests.wl_close_date()$s$, $c$tests.wl_c(tests.wl_join('tina','w4','W4'))$c$), 'SM040', '[D2] ... by date too');
select is(tests.rb($s$select tests.wl_setting(true, true, 3), tests.wl_close()$s$, $c$tests.wl_c(tests.wl_join('tina','w4','W4'))$c$), 'none', '[D2] switch on');
select is(tests.rb($s$select tests.wl_setting(true, true, 3), tests.wl_close_date()$s$, $c$tests.wl_c(tests.wl_join('tina','w4','W4'))$c$), 'none', '[D2] ... by date');
select is(tests.rb($s$select tests.wl_setting(true, true, 3), tests.wl_close()$s$, $c$tests.wl_c(tests.wl_join('tina','w4','W4','3rd–4th'))$c$), 'none',
  '[D2] closed: a division with room takes no sign-up, so it can be joined');
select is(tests.rb($s$select tests.wl_setting(false, true, 3), tests.wl_close()$s$, $c$tests.wl_c(tests.wl_join('tina','w4','W4'))$c$), 'SM040', '[D2] closed and off');

-- ---------------------------------------------------------------------------------------------------------
-- 4. What the sign-up page says (A2, A8)
-- ---------------------------------------------------------------------------------------------------------
create function tests.page(p_who text, p_expr text) returns text language sql as $f$
  select tests.q_as(p_who, format('select (%s)::text from app.registration_link(%L) l', p_expr, tests.code('Chargers'))) $f$;
create function tests.places(p_div text, p_who text default 'tina') returns text language sql as $f$
  select tests.page(p_who, format($q$select concat_ws('/', coalesce(d #>> '{places,left}', '-'), d #>> '{places,full}', coalesce(d #>> '{places,waiting}', '-'))
    from jsonb_array_elements(l.divisions) d where d ->> 'name' = %L$q$, p_div)) $f$;
select is(tests.places('6th'), '-/true/3', '[A2] full, with the line');
select is(tests.places('3rd–4th'), '-/false/-', '[A2] no limit: nothing said');
select is(tests.rb($s$select tests.wl_limit('Chargers','3rd–4th','7')$s$, $c$tests.places('3rd–4th')$c$), '5/false/-', '[A2] 5 places left is shown');
select is(tests.rb($s$select tests.wl_limit('Chargers','3rd–4th','8')$s$, $c$tests.places('3rd–4th')$c$), '-/false/-', '[A2] 6 is not');
select is(tests.rb($s$select tests.wl_limit('Chargers','3rd–4th','2')$s$, $c$tests.places('3rd–4th')$c$), '-/true/0', '[A2] full with nobody waiting');
select is(tests.rb($s$select tests.wl_limit('Chargers','6th','9')$s$, $c$tests.places('6th')$c$), '-/true/3', '[A4] room but a line: full');
select is(tests.page('tina', $$state || '/' || sign_ups_closed::text || '/' || waitlist_open::text$$), 'open/false/true', '[A8] open');
select is(tests.rb($s$select tests.wl_setting(false, false, 3)$s$, $c$tests.page('tina', 'waitlist_open') || '|' || tests.places('6th')$c$), 'false|-/true/3',
  '[A8] off: full, and no line to join');
select is(tests.rb($s$select tests.wl_close()$s$, $c$tests.page('tina', 'state')$c$), 'closed', '[D2] closed stays closed');
select is(tests.rb($s$select tests.wl_setting(true, true, 3), tests.wl_close()$s$,
    $c$tests.page('tina', $q$state || '/' || sign_ups_closed::text || '/' || waitlist_open::text$q$) || '|' || tests.places('3rd–4th')$c$),
  'open/true/true|-/true/0', '[D2] closed with the line open: every division counts as full');
select is(tests.q_as('pam', format($q$select concat_ws('|', waitlist ->> 'entryId', waitlist ->> 'divisionName', waitlist ->> 'position', coalesce(waitlist ->> 'offerUntil', '-'),
      (waitlist ->> 'divisionId' = %L)::text) from app.registration_link_children(%L) where child_id = %L$q$,
    tests.wl_div('Chargers', '6th'), tests.code('Chargers'), tests.child_id('W1'))), tests.wl_id('w1') || '|6th|1|-|true', '[A3] the child''s place on the page');
select is(tests.q_as('pam', format('select (waitlist is null)::text from app.registration_link_children(%L) where child_id = %L',
    tests.code('Chargers'), tests.child_id('W1b'))), 'true', '[A3] none for the sibling');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Offers (A5, A5b, A7)
-- ---------------------------------------------------------------------------------------------------------
-- at the limit (hana holds the only place)
select is(tests.wl_run($r$tests.wl_offer('hal', array['w1'])$r$), 'SM064/0/0', '[A7] over the limit needs a yes');
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_offer('hal', array['w1'], true))$c$), 'none', '[A7] confirmed');
select is(tests.rb($s$select tests.wl_offer('hal', array['w1'], true)$s$,
    $c$tests.wl_audits('registration.waitlist_offered', $q$e.after ->> 'overLimit' = 'true'$q$) || '/' || tests.wl_places('Chargers','6th','held')$c$), '1/2',
  '[A7, IV] ... audited as over the limit, and it holds a place');

select is(tests.wl_limit('Chargers', '6th', '3'), 'none', 'setup: a new team, two places open');
select is(tests.wl_run($r$tests.wl_offer('hal', array['w1','w2','w3'])$r$), 'SM064/0/0', '[A5] three offers for two places: none');
select is(tests.wl_get('w1', 'status') || tests.wl_get('w2', 'status') || tests.wl_get('w3', 'status'), 'waitingwaitingwaiting', '[A5] ... all still waiting');
select is(tests.wl_run(format($r$tests.wl_offer_raw('hal', jsonb_build_array(tests.wl_items('w1') -> 0, jsonb_build_object('id', %L::uuid, 'version', 99)))$r$, tests.wl_id('w2'))),
  'SM022/0/0', '[A5] one of them changed meanwhile: none');
select is(tests.wl_get('w1', 'status'), 'waiting', '[A5] ... not even the other one');
select is(tests.wl_run($r$tests.wl_offer_raw('hal', tests.wl_items('w1') || jsonb_build_array(jsonb_build_object('id', tests.wl_id('nothing'), 'version', 1)))$r$),
  'SM023/0/0', '[A5] one is missing: none');
select is(tests.rb($s$select tests.wl_leave('sam','w3')$s$, $c$tests.wl_c(tests.wl_offer('hal', array['w1','w3']))$c$), 'SM023', '[A5] one has left');
select is(tests.wl_offer_raw('hal', v), 'SM009:entries', '[A5] refused list: ' || why)
  from (values ('[]'::jsonb, 'empty'), ('{}'::jsonb, 'not a list'), (null::jsonb, 'none')) t(v, why);
select is(tests.wl_offer('hal', array['w1','w1']), 'SM009:entries', '[A5] the same entry twice');
select is(tests.wl_offer_raw('hal', (select jsonb_agg(jsonb_build_object('id', tests.wl_id('n' || i), 'version', 1)) from generate_series(1, 51) i)),
  'SM009:entries', '[A5] more than 50');
select is(tests.rb($s$select tests.wl_join('uma','w5','W5','3rd–4th','Wimberley')$s$, $c$tests.wl_c(tests.wl_offer_raw('hal', tests.wl_items('w5')))$c$), 'SM023',
  '[I] another club''s entry is not there');
select is(tests.rb($s$select tests.wl_limit('Chargers','5th','1'), tests.wl_join('tina','w4','W4','5th')$s$, $c$tests.wl_offer('hal', array['w1','w4'], true)$c$),
  'SM009:entries', '[A5] one division at a time');
select is(tests.rb($s$select tests.wl_archive()$s$, $c$tests.wl_c(tests.wl_offer('hal', array['w1']))$c$), 'SM026', '[A5] archived');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2)$s$, $c$tests.wl_c(tests.wl_offer('hal', array['w1']))$c$), 'SM040', '[A5] ended');
select is(tests.rb($s$select tests.wl_close()$s$, $c$tests.wl_c(tests.wl_offer('hal', array['w1','w2']))$c$), 'none', '[A6] offers go out after closing');
select is(tests.rb($s$select tests.wl_setting(false, false, 3)$s$, $c$tests.wl_c(tests.wl_offer('hal', array['w1']))$c$), 'none', '[A8] and to those in line when the switch is off');

-- two at once, the days counted on the club's calendar, both guardians told
select is(tests.wl_setting(true, false, 5), 'none', 'setup: 5 days');
select is(tests.q_as('hal', format($q$select app.offer_places(%L::uuid, %L::uuid, %L::jsonb, false)::text$q$, tests.org_id('Chargers'),
    tests.season_id('Chargers', 'Reg Fall'), tests.wl_items('w1', 'w2'))), (tests.wl_today() + 5)::text, '[A5b] the last day is today plus the days');
select is(tests.wl_get(l, $$status::text || '|' || (offer_last_day = tests.wl_today() + 5)::text || '|' || (offered_by_adult_id = tests.uid('hal'))::text || '|' || (offered_at is not null)::text$$),
  'offered|true|true|true', '[A5] offered: ' || l) from unnest(array['w1','w2']) l;
select is(tests.wl_get('w3', 'status'), 'waiting', '[A5] only those named');
select is(tests.wl_notes(who, 'place_offered'), 1, '[A5, V] every guardian is told: ' || who) from unnest(array['pam','quin','rosa']) who;
select is(tests.wl_notes('sam', 'place_offered') + tests.wl_notes('hal', 'place_offered'), 0, '[V] ... and nobody else');
select is(tests.q(format($q$select (params ?& array['childFirstName','seasonName','orgName','divisionName'])::text || '|' || (params ->> 'offerUntil') from app.notice
    where recipient_adult_id = %L and kind::text = 'place_offered'$q$, tests.uid('quin'))), 'true|' || (tests.wl_today() + 5), '[A5] ... with the date');
select is(tests.wl_audits('registration.waitlist_offered', format($q$e.after ->> 'offerLastDay' = %L and e.after ->> 'overLimit' = 'false'
    and e.after ? 'childFirstName' and e.child_id is not null$q$, (tests.wl_today() + 5)::text)), 2, '[IV] one entry per child');
select is(tests.wl_places('Chargers', '6th', 'held') || '/' || tests.wl_places('Chargers', '6th', 'offered') || '/' || tests.wl_places('Chargers', '6th', 'waiting'),
  '3/2/1', '[A1] a running offer holds a place');
select is(tests.wl_row('hal', 'w1', $$status || '|' || offer_ran_out::text || '|' || (offer_last_day = tests.wl_today() + 5)::text$$), 'offered|false|true', '[A5] the club sees the offer');
select is(tests.wl_mine('quin', 'W1', 'w1', $$(offer_last_day = tests.wl_today() + 5)::text || '|' || coalesce("position"::text, '-')$$), 'true|-', '[A6] both guardians see it');
select is(tests.wl_mine('sam', 'W3', 'w3', 'position'), '1', '[A3] an offered child is no longer counted ahead');
select is(tests.q_as(who, format($q$select string_agg(child_name || '|' || division_name || '|' || (offer_last_day = tests.wl_today() + 5)::text || '|' || (code = %L)::text, ',')
    from app.my_place_offers() where entry_id = %L$q$, tests.code('Chargers'), tests.wl_id('w1'))), 'W1|6th|true|true', '[A6] Home offers: ' || who)
  from unnest(array['pam','quin']) who;
select is(tests.q_as('rosa', format('select count(*) from app.my_place_offers() where entry_id = %L', tests.wl_id('w1'))), '0', '[I] not another family''s');
select is(tests.wl_setting(true, false, 1), 'none', 'setup: the club changes the days');
select is(tests.wl_get('w1', $$(offer_last_day = tests.wl_today() + 5)::text$$), 'true', '[A5b] an offer already sent keeps its date');
select is(tests.wl_run($r$tests.wl_offer('hal', array['w1'], true)$r$), 'SM009/0/0', '[A5] a running offer cannot be sent again');
select is(tests.rb($s$select tests.wl_lapse('w1','Chargers',0)$s$, $c$tests.wl_row('hal','w1','status') || '|' || tests.wl_places('Chargers','6th','offered')$c$), 'offered|2',
  '[A5b] held to the end of its last day');

-- the days setting applies to the next offer
select is(tests.rb($s$select tests.wl_offer('hal', array['w3'], true)$s$, $c$tests.wl_get('w3', 'offer_last_day - tests.wl_today()')$c$), '1', '[A5b] the next offer uses the new days');

-- ---------------------------------------------------------------------------------------------------------
-- 6. An offer that ran out, and one taken back (A6)
-- ---------------------------------------------------------------------------------------------------------
create function tests.lapsed(p_check text) returns text language sql as $f$ select tests.rb($s$select tests.wl_lapse('w1')$s$, p_check) $f$;
select is(tests.lapsed($c$tests.wl_places('Chargers','6th','held') || '/' || tests.wl_places('Chargers','6th','offered') || '/' || tests.wl_places('Chargers','6th','waiting')$c$),
  '2/1/2', '[A6] the place is free and the child is in line again');
select is(tests.lapsed($c$tests.wl_mine('pam','W1','w1',$q$"position"::text || '|' || coalesce(offer_last_day::text, '-')$q$) || '|' || tests.wl_mine('sam','W3','w3','position')$c$),
  '1|-|2', '[A6] in the same spot');
select is(tests.lapsed($c$tests.wl_row('hal','w1',$q$status || '|' || offer_ran_out::text$q$)$c$), 'waiting|true', '[A6] the club sees that it ran out');
select is(tests.lapsed($c$tests.q_as('pam', 'select count(*) from app.my_place_offers()')$c$), '0', '[A6] gone from Home');
select is(tests.lapsed($c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'SM064', '[A6] it no longer takes the place');
select is(tests.rb($s$select tests.wl_lapse('w1'), tests.wl_limit('Chargers','6th','9'), tests.wl_leave('rosa','w2'), tests.wl_leave('sam','w3')$s$,
    $c$tests.wl_c(tests.wl_reg('tina','W4','W4'))$c$), 'SM064', '[A4] a ran-out offer counts as waiting: a new family stays out');
select is(tests.lapsed($c$tests.wl_c(tests.wl_offer('hal', array['w1'])) || '|' || tests.wl_row('hal','w1','status')$c$), 'none|offered', '[A6] it can be offered again');
select is(tests.lapsed($c$tests.wl_run($r$tests.wl_back('hal','w1')$r$) || '|' || tests.wl_get('w1','status') || '|' || tests.wl_notes('pam','place_offer_taken_back')$c$),
  'none/1/0|waiting|0', '[A6] taking back a ran-out offer tells nobody');

select is(tests.wl_back('hal', 'w3'), 'SM009:status', '[A5] nothing to take back');
select is(tests.wl_c(tests.wl_back('hal', 'w1', 1)), 'SM022', '[A5] a stale version');
select is(tests.rb('select 1', $c$tests.wl_run($r$tests.wl_back('hal','w1')$r$)$c$), 'none/1/2', '[A5] taken back: audited, both guardians told');
select is(tests.rb($s$select tests.wl_back('hal','w1')$s$,
    $c$tests.wl_get('w1', $q$status::text || '|' || num_nonnulls(offered_by_adult_id, offered_at, offer_last_day)$q$) || '|' || tests.wl_mine('pam','W1','w1','position')
       || '|' || tests.wl_notes('quin','place_offer_taken_back') || '|' || tests.wl_audits('registration.waitlist_offer_taken_back')$c$), 'waiting|0|1|1|1',
  '[A5] back in the same spot');
select is(tests.q_as('hal', format('select (app.take_back_offer(%L::uuid, %L::uuid, %s) > %s)::text', tests.org_id('Chargers'), tests.wl_id('w2'),
    tests.wl_ver('w2'), tests.wl_ver('w2'))), 'true', '[A5] ... and returns the new version');
select is(tests.wl_offer('hal', array['w2']), 'none', 'setup: offered to W2 again');

-- ---------------------------------------------------------------------------------------------------------
-- 7. Accepting (A6): the normal sign-up
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_run($r$tests.wl_reg('pam','sib','W1b')$r$), 'SM064/0/0', '[A6] a sibling cannot use the offer');
select is(tests.wl_get('w1', 'status'), 'offered', '[A6] ... which stays');
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_reg('pam','bad','W1','6th','Chargers','registration.sharing.v3'))$c$), 'SM009', 'premise: a sign-up that fails');
select is(tests.wl_get('w1', 'status') || '|' || tests.q(format('select count(*) from app.season_registration where child_id = %L', tests.child_id('W1'))),
  'offered|0', '[A6] a failed sign-up leaves the offer and no sign-up');
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_reg('quin','W1','W1')) || '|' || tests.wl_get('w1', $q$status::text || '|' || (registration_id = tests.wl_rid('W1'))::text
      || '|' || (offer_last_day is not null and offered_at is not null and ended_at is not null)::text$q$)$c$), 'none|signed_up|true|true',
  '[A6, V] the other guardian accepts');
select is(tests.rb($s$select tests.wl_reg('pam','W1','W1')$s$, $c$tests.wl_audits('registration.created', $q$e.after ->> 'fromWaitlist' = 'true'$q$)
      || '|' || tests.wl_places('Chargers','6th','held') || '|' || tests.wl_places('Chargers','6th','offered') || '|' || tests.wl_nrows('hal')$c$), '1|3|1|2',
  '[A6, IV] the place is taken, audited, and the child leaves the line');
select is(tests.rb($s$select tests.wl_reg('pam','W1','W1')$s$, $c$tests.wl_run($r$tests.wl_reg('pam','W1','W1')$r$)$c$), 'none/0/0', '[A6] accepted twice: the same send');
select is(tests.rb($s$select tests.wl_reg('pam','W1','W1')$s$, $c$tests.wl_c(tests.wl_reg('quin','W1-b','W1'))$c$), 'SM041', '[A6] accepted twice: by the other guardian');
select is(tests.rb($s$select tests.wl_back('hal','w1')$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'SM064', '[A6] after being taken back');
select is(tests.rb($s$select tests.wl_limit('Chargers','6th','1')$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'none', '[A6] a lowered limit does not undo an offer');
select is(tests.rb($s$select tests.wl_setting(false, false, 3)$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'none', '[A8] nor the switch');
select is(tests.rb($s$select tests.wl_close()$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'none', '[A6] works after sign-ups closed');
select is(tests.rb($s$select tests.wl_close_date()$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'none', '[A6] ... closed by date');
select is(tests.rb($s$select tests.wl_close(), tests.wl_lapse('w1')$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'SM040', '[A6] closed and run out');
select is(tests.rb($s$select tests.wl_close(), tests.wl_back('hal','w1')$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'SM040', '[A6] closed and taken back');
select is(tests.rb($s$select tests.wl_close()$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1','3rd–4th'))$c$), 'SM040', '[A6] closed: only the offered division');
select is(tests.rb($s$select tests.wl_archive()$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'SM040', '[A6] after archiving');
select is(tests.rb($s$select tests.w_end_season('Chargers', 2)$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1'))$c$), 'SM040', '[A6] after the season ended');
select is(tests.rb($s$select tests.wl_archive()$s$, $c$tests.q_as('pam', 'select count(*) from app.my_place_offers()')
      || tests.q_as('pam', format('select count(*) from app.my_waitlist(%L::uuid)', tests.child_id('W1')))$c$), '00', '[A6] nothing shown once archived');
select is(tests.rb($s$select tests.wl_limit('Chargers','5th','1')$s$, $c$tests.wl_c(tests.wl_reg('pam','W1','W1','5th'))$c$), 'SM064', '[A6] an offer is no pass into another full division');
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_reg('pam','W1','W1','3rd–4th')) || '|' || tests.wl_get('w1','status') || '|'
      || tests.wl_audits('registration.created', $q$e.after ->> 'fromWaitlist' = 'true'$q$)$c$), 'none|left|0', '[D] signing up elsewhere ends the offer as left');
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_reg('sam','W3','W3','3rd–4th')) || '|' || tests.wl_get('w3','status')$c$), 'none|left', '[D] ... and a waiting entry');
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_reg('sam','W3','W3',null)) || '|' || tests.wl_get('w3','status')$c$), 'none|left', '[D] ... also with "Not sure"');
select is(tests.rb($s$select tests.wl_reg('sam','W3','W3','5th','Chargers','registration.sharing.v3')$s$, $c$tests.wl_get('w3','status')$c$), 'waiting', '[D] a failed one does not');
select is(tests.rb($s$select tests.wl_reg('sam','x','W3','8U','Mustangs')$s$, $c$tests.wl_get('w3','status')$c$), 'waiting', '[D] a sign-up in another season changes nothing');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Removing from the line, and the club placing (A7)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select 1', $c$tests.wl_c(tests.wl_rm('hal','w3',99))$c$), 'SM022', '[A5] a stale version');
select is(tests.rb('select 1', $c$tests.wl_run($r$tests.wl_rm('hal','w3')$r$) || '|' || tests.wl_get('w3', $q$status::text || '|' || (ended_by_adult_id = tests.uid('hal'))::text$q$)
      || '|' || tests.wl_notes('sam','waitlist_removed') || '|' || tests.wl_audits('registration.waitlist_removed')$c$), 'none/1/1|removed|true|1|1',
  '[A5, IV] removed: audited, the family told');
select is(tests.rb($s$select tests.wl_rm('hal','w3')$s$, $c$tests.wl_run($r$tests.wl_rm('hal','w3')$r$)$c$), 'SM023/0/0', '[A5] already gone');
select is(tests.rb($s$select tests.wl_rm('hal','w3')$s$, $c$tests.wl_c(tests.wl_join('sam','w3-new','W3'))$c$), 'none', '[A5] the family may join again');

create function tests.place(p_over text) returns text language sql as $f$
  select tests.wl_c(tests.err_detail_as('hal', format('select app.place_registration(%L::uuid, %L::uuid, %s, %L::uuid%s)', tests.org_id('Chargers'),
    tests.registration_id('C2', 'Chargers', 'Reg Fall'), tests.registration_version('C2', 'Chargers', 'Reg Fall'), tests.wl_div('Chargers', '6th'), p_over))) $f$;
select is(tests.wl_run($r$tests.place('')$r$), 'SM064/0/0', '[A7] placing into a full division needs a yes');
select is(tests.rb('select 1', $c$tests.place(', false')$c$), 'SM064', '[A7] ... also when false is said');
select is(tests.rb('select 1', $c$tests.place(', true') || '|' || tests.wl_places('Chargers','6th','held')$c$), 'none|4', '[A7] confirmed');
select is(tests.rb($s$select tests.wl_limit('Chargers','6th','4')$s$, $c$tests.place('')$c$), 'none', '[A7] under the limit, the line is not considered');

-- ---------------------------------------------------------------------------------------------------------
-- 9. Lowering a limit, removing a division, deleting and copying a season (A1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_limit('Chargers', '3rd–4th', '1'), 'none', '[A1] a limit below what is taken is accepted');
select is(tests.wl_places('Chargers', '3rd–4th', 'held') || '|' || tests.q(format($q$select count(*) from app.season_registration where division_id = %L and status = 'active'$q$,
    tests.wl_div('Chargers', '3rd–4th'))), '2|2', '[A1] ... and removes nobody');
select is(tests.wl_limit('Chargers', '6th', '1'), 'none', '[A1] ... also below offers');
select is(tests.wl_get('w1', 'status') || tests.wl_get('w3', 'status'), 'offeredwaiting', '[A1] the line is untouched');

select is(tests.err_as('hal', format($q$select app.create_season(%L::uuid, %L::uuid, 'Next', 'tackle_football', %L::date, %L::date, %L::date, %L::uuid)$q$,
    tests.org_id('Chargers'), tests.wl_rid('next'), tests.wl_today() + 400, tests.wl_today() + 500, tests.wl_today() + 420, tests.season_id('Chargers', 'Reg Fall'))),
  'none', '[A1] copy the season');
select is(tests.q(format($q$select string_agg(name || ':' || place_limit, ',' order by name) from app.division where season_id = %L and name in ('3rd–4th','6th','7th')$q$,
    tests.wl_rid('next'))), '3rd–4th:1,6th:1,7th:12', '[A1] the copy keeps the limits');
select is(tests.q(format($q$select is_on::text || '|' || after_close::text || '|' || offer_days from app.season_waitlist where season_id = %L$q$, tests.wl_rid('next'))),
  'true|false|1', '[A8] ... and the settings');
select is(tests.q(format('select count(*) from app.waitlist_entry where season_id = %L', tests.wl_rid('next'))), '0', '[A1] ... but no line');

-- a division whose only tie is the line
create function tests.lonely() returns text language plpgsql as $f$
begin
  perform tests.wl_limit('Chargers', '7th', '1');
  perform tests.wl_reg('tina', 'W4-7', 'W4', '7th');
  perform tests.wl_join('uma', 'w5', 'W5', '7th');
  perform tests.err_as('hal', format('select app.remove_registration(%L::uuid, %L::uuid, 1)', tests.org_id('Chargers'), tests.wl_rid('W4-7')));
  return 'ok';
end $f$;
create function tests.rm7() returns text language sql as $f$
  select tests.err_detail_as('hal', format('select app.remove_division(%L::uuid, %L::uuid, (select version from app.division where id = %L))',
    tests.org_id('Chargers'), tests.wl_rid('div7'), tests.wl_rid('div7'))) $f$;
select is(tests.rb($s$select tests.lonely()$s$, $c$tests.wl_run($r$tests.rm7()$r$)$c$), 'SM068/0/0', '[A1] a division with a line cannot be removed');
select is(tests.rb($s$select tests.lonely()$s$, $c$tests.rm7()$c$), 'SM068:1', '[A1] ... saying how many');
select is(tests.rb($s$select tests.lonely(), tests.wl_leave('uma','w5')$s$, $c$tests.rm7() || '|' || tests.wl_get('w5', $q$coalesce(division_id::text, '-') || status::text$q$)$c$),
  'none|-left', '[A1] ended entries do not hold it; their division goes empty');
-- a season whose only tie is an ended entry
select is(tests.rb($s$select tests.lonely(), tests.wl_leave('uma','w5'), tests.wl_leave('pam','w1'), tests.wl_leave('rosa','w2'), tests.wl_leave('sam','w3')$s$,
    format($c$tests.err_as('hal', format('select app.delete_season(%%L::uuid, %%L::uuid, %%s)', tests.org_id('Chargers'), tests.season_id('Chargers','Reg Fall'),
      tests.season_version('Chargers','Reg Fall')))$c$)), 'SM027', 'premise: a season with divisions is not deleted');
select is(tests.err_as('hal', format($q$select app.create_season(%L::uuid, %L::uuid, 'Tiny', 'tackle_football', %L::date, %L::date, %L::date, null)$q$,
    tests.org_id('Chargers'), tests.wl_rid('tiny'), tests.wl_today() + 600, tests.wl_today() + 700, tests.wl_today() + 620)), 'none', 'setup: a small season');
select is(tests.err_as('hal', format($q$select app.add_division(%L::uuid, %L::uuid, %L::uuid, 'One', 'grade', 6, 6, null, 1)$q$,
    tests.org_id('Chargers'), tests.wl_rid('tiny'), tests.wl_rid('one'))), 'none', 'setup: with one place');
select is(tests.err_as('hal', format('select app.open_registration(%L::uuid, %L::uuid, null, null, %L)', tests.org_id('Chargers'), tests.wl_rid('tiny'), tests.code('Tiny'))),
  'none', 'setup: open');
select is(tests.err_as('hal', format('select app.set_season_waitlist(%L::uuid, %L::uuid, 0, true, true, 3)', tests.org_id('Chargers'), tests.wl_rid('tiny'))), 'none',
  'setup: the line stays open after closing');
select is(tests.err_as('hal', format('select app.close_registration(%L::uuid, %L::uuid, (select version from app.registration_window where season_id = %L))',
    tests.org_id('Chargers'), tests.wl_rid('tiny'), tests.wl_rid('tiny'))), 'none', 'setup: closed, so no sign-up is ever made');
select is(tests.err_as('uma', format($q$select app.join_waitlist(%L::uuid, %L, %L::uuid, '6', %L::uuid, 'waitlist.sharing.v1')$q$,
    tests.wl_id('tiny-w'), tests.code('Tiny'), tests.child_id('W5'), tests.wl_rid('one'))), 'none', 'setup: one waits');
select is(tests.wl_leave('uma', 'tiny-w'), 'none', 'setup: who then leaves');
select is(tests.err_as('hal', format('select app.remove_division(%L::uuid, %L::uuid, (select version from app.division where id = %L))',
    tests.org_id('Chargers'), tests.wl_rid('one'), tests.wl_rid('one'))), 'none', 'setup: the division goes');
select is(tests.err_as('hal', format('select app.delete_season(%L::uuid, %L::uuid, (select version from app.season where id = %L))',
    tests.org_id('Chargers'), tests.wl_rid('tiny'), tests.wl_rid('tiny'))), 'SM045', '[A1] a season that ever had a line is not deleted');

-- ---------------------------------------------------------------------------------------------------------
-- 10. Pay by, and no money while waiting (A6, VIII)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wl_limit('Chargers', '6th', '9'), 'none', 'setup: room');
select is(tests.err_as('hal', format('select app.set_season_fee(%L::uuid, %L::uuid, null, 15000)', tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))),
  'none', 'setup: a fee');
create function tests.pay(p_who text, p_child text, p_col text) returns text language sql as $f$
  select tests.q_as(p_who, format('select coalesce((%s)::text, ''-'') from app.my_child_registrations(%L::uuid) where registration_id = %L',
    p_col, tests.child_id(p_child), tests.wl_rid(p_child))) $f$;
create function tests.admin_pay(p_child text, p_col text) returns text language sql as $f$
  select tests.q_as('hal', format('select coalesce((%s)::text, ''-'') from app.season_payment_rows(%L::uuid, %L::uuid) where child_first_name = %L',
    p_col, tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), p_child)) $f$;
select is(tests.admin_pay(c, 'count(*) over ()'), '<null>', '[VIII] no payment row for a waiting or offered child: ' || c) from unnest(array['W1','W3']) c;
select is(tests.wl_reg('pam', 'W1', 'W1'), 'none', 'setup: the offer is used');
select is(tests.pay('pam', 'W1', 'pay_by') || '|' || tests.pay('quin', 'W1', 'fee_status'), (tests.wl_today() + 5) || '|unpaid',
  '[A6] "Pay by" is the offer''s last day');
select is(tests.admin_pay('W1', 'pay_by'), (tests.wl_today() + 5)::text, '[A6] the club sees it');
select is(tests.rb($s$select tests.wl_limit('Chargers','5th','9'), tests.wl_reg('tina','W4','W4','5th')$s$,
    $c$tests.pay('tina','W4','pay_by') || '|' || tests.admin_pay('W4','pay_by') || '|' || tests.pay('tina','W4','fee_status')$c$), '-|-|unpaid',
  '[A6] an ordinary sign-up has no date');
select is(tests.rb(format($s$select tests.err_as('hal', format('select app.mark_fee_paid(%%L::uuid, %%L::uuid, %%L::uuid, ''cash'', null)', tests.org_id('Chargers'),
      tests.season_id('Chargers','Reg Fall'), %L::uuid))$s$, tests.wl_rid('W1')),
    $c$tests.pay('pam','W1','pay_by') || '|' || tests.admin_pay('W1','pay_by') || '|' || tests.pay('pam','W1','fee_status')$c$), '-|-|paid',
  '[A6] gone once paid');
select tests.become_owner();
select is(tests.q(format($q$select status::text from app.season_registration where id = %L$q$, tests.wl_rid('W1'))), 'active',
  '[D1, VIII] nothing removes an unpaid sign-up');

-- ---------------------------------------------------------------------------------------------------------
-- 11. The season's sign-ups still open elsewhere (my_open_sign_ups)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', format('select app.open_registration(%L::uuid, %L::uuid, null, null, %L)', tests.org_id('Chargers'), tests.wl_rid('next'), tests.code('Next'))),
  'none', 'setup: the copy opens');
select is(tests.err_as('tina', format($q$select app.register_child(%L::uuid, %L, %L::uuid, '6', %L::uuid, 'registration.sharing.v1')$q$, tests.wl_rid('next-t'),
    tests.code('Next'), tests.child_id('W4'), (select id from app.division where season_id = tests.wl_rid('next') and name = '6th'))), 'none', 'setup: its 6th fills');
create temp table nudge as select tests.q_as('alice', format('select count(*) from app.my_open_sign_ups() where season_id = %L and children::text like %L',
    tests.wl_rid('next'), '%' || tests.child_id('C1') || '%')) as before;
select is((select before from nudge), '1', 'premise: C1 is nudged to the new season');
select is(tests.err_as('alice', format($q$select app.join_waitlist(%L::uuid, %L, %L::uuid, '6', %L::uuid, 'waitlist.sharing.v1')$q$, tests.wl_id('next-c1'),
    tests.code('Next'), tests.child_id('C1'), (select id from app.division where season_id = tests.wl_rid('next') and name = '6th'))), 'none', 'setup: C1 joins the line');
select is(tests.q_as('alice', format('select count(*) from app.my_open_sign_ups() where season_id = %L and children::text like %L',
    tests.wl_rid('next'), '%' || tests.child_id('C1') || '%')), '0', '[A3] a child in line is not nudged');

select * from finish();
rollback;
