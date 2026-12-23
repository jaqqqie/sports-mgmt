-- 119_address_restriction.sql  (047, tests-first; brief A7, "The address rule, and the ways round it"; ADR 0029; rules V)
-- World (tests.seed_all_009). C1's parents alice (managing) and bob are separated; C2 is alice's (the sibling); C1 signs up with
-- version 3 in Chargers and Wimberley. "Bob is hidden" is the usual case; the invite cases hand management to the hidden parent.
begin;
select plan(122);

set local check_function_bodies = off;
select tests.seed_all_009();

select is(tests.d_save('alice', 'C1', tests.d_values('address','contact_1','health','school')), 'none', 'setup: C1''s details');
select is(tests.d_save('alice', 'C2', tests.d_values('address','contact_1','health','school')), 'none', 'setup: C2''s details');
select is(tests.d_withdraw('alice', 'C1', 'Chargers') || tests.d_withdraw('alice', 'C1', 'Wimberley'), 'nonenone', 'setup: free C1');
select is(tests.d_set_q('hal', 'Chargers', 0, array['school']), 'none', 'setup: Chargers asks school');
select is(tests.d_set_q('pia', 'Wimberley', 0, array['school']), 'none', 'setup: Wimberley asks school');
select is(tests.d_reg('alice', 'Chargers', 'C1', 'C1'), 'none', 'setup: C1 in Chargers');
select is(tests.d_reg('alice', 'Wimberley', 'W1', 'C1'), 'none', 'setup: C1 in Wimberley');
select is(tests.d_me('bob', 'C1', '{items,address,value,line1}'), '4417 Qzaddr Lane', 'premise: bob reads it before the order');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Setting it
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob', false, current_date + 2), 'SM009:orderDate', '[A7] an order dated in the future');
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob', false, date '1989-12-31'), 'SM009:orderDate', '[A7] ... or before 1990');
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob', false, current_date - 10, false), 'SM009:holdsOrder', '[A7] the club must hold a copy');
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob', false, current_date - 10, null), 'SM009:holdsOrder', '[A7] ... said explicitly');
select is(tests.d_hide('hal', 'Chargers', 'C1', who), 'SM023:guardianId', '[A7] ' || who || ' is not an active guardian')
  from unnest(array['gus','olga','dana']) who;
select is(left(tests.d_hide('pia', 'Wimberley', 'C1', 'bob'), 5), 'SM023', '[A7] a sign-up of another club');
select is(tests.d_show('hal', 'Chargers', 'C1', 'bob'), 'SM023:', '[A7] nothing to lift');
select is(tests.d_audits('registration.address_hidden'), 0, '[IV] refusals write nothing');

select tests.mark();
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob'), 'none', '[A7] the admin hides C1''s address from bob');
select is(tests.d_audits('registration.address_hidden'), 1, '[IV] audited');
select is((select count(*)::int from audit.entry where action = 'registration.address_hidden' and after::text ~ (current_date - 10)::text), 0,
  '[IV] the order date is not in the plain entry');
select is((select count(*)::int from audit.entry e join audit.entry_sensitive s on s.entry_id = e.id
            where e.action = 'registration.address_hidden' and (coalesce(s.after::text, '') || coalesce(s.before::text, '')) ~ (current_date - 10)::text), 1,
  '[IV] ... it is in the sensitive one');
create temp table r119 as select tests.q('select id from app.address_restriction') as id;
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob'), 'none', '[A7] repeating it');
select is(tests.d_audits('registration.address_hidden') || '/' || tests.q('select count(*) from app.address_restriction'), '1/1', '[A7] ... writes nothing');
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob', false, current_date - 20), 'none', '[A7] a corrected date');
select is(tests.q('select count(*) from app.address_restriction a join r119 on r119.id = a.id::text') || '/' || tests.d_audits('registration.address_hidden'), '1/2',
  '[A7] ... the same row, audited');

-- ---------------------------------------------------------------------------------------------------------
-- 2. What bob sees; what alice and the club see
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_me('bob', 'C1', '{items,address}'), '<null>', '[A7] bob: no address');
select is(tests.d_me('bob', 'C1', '{hidden,orgNames,0}'), 'Chargers', '[A7] ... and which club to ask');
select is(tests.d_me('bob', 'C1', '{hidden,school}'), 'false', '[A7] school was not ticked');
select is(tests.d_me('bob', 'C1', '{items,school,value,school}'), 'Qzschool', '[A7] ... so he still sees it');
select is(tests.d_me('bob', 'C1', '{items,health,value,note}'), 'Qznote peanut', '[A7] and everything else');
select is(tests.d_me('bob', 'C1', '{hiddenFrom}'), '[]', '[A7] bob''s hiddenFrom is empty');
select is(tests.d_n('bob', 'app.child_address where child_id = tests.child_id(''C1'')'), '0', '[A7] no address row under RLS');
select is(tests.d_n('bob', 'app.child_school where child_id = tests.child_id(''C1'')'), '1', '[A7] the school row stays');
select is(tests.d_me('alice', 'C1', '{items,address,value,line1}'), '4417 Qzaddr Lane', '[A7] alice keeps it');
select is(tests.d_me('alice', 'C1', '{hiddenFrom,0,guardianName}') like 'Bob%', true, '[A7] every other guardian sees it is on: who');
select is(tests.d_me('alice', 'C1', '{hiddenFrom,0,orgName}'), 'Chargers', '[A7] ... and which club');
select is(tests.d_me('alice', 'C1', '{hidden}'), '<null>', '[A7] nothing is hidden from her');
select is(tests.d_club('hal', 'Chargers', 'C1', '{hiddenFrom,0,mine}'), 'true', '[A7] the setting club sees it as its own');
select is(tests.d_club('hal', 'Chargers', 'C1', '{hiddenFrom,0,orderDate}'), (current_date - 20)::text, '[A7] ... with the order date');
select is(tests.d_club('pia', 'Wimberley', 'W1', '{hiddenFrom,0,mine}'), 'false', '[A7] the other club sees that one is on');
select is(tests.d_club('pia', 'Wimberley', 'W1', '{hiddenFrom,0,orderDate}') || tests.d_club('pia', 'Wimberley', 'W1', '{hiddenFrom,0,setByName}'),
  '<null><null>', '[A7] ... without the order date or who set it');
select is(tests.d_open('hal', 'Chargers', 'C1', '{address,line1}'), '4417 Qzaddr Lane', '[A7] the club still reads the address');

-- identical with and without a stored address
create temp table i119 as select tests.d_me('bob', 'C1') as me;
select is(tests.d_save('alice', 'C1', '{"address":null}'), 'none', 'setup: alice clears it');
select is(tests.d_same(tests.d_me('bob', 'C1'), (select me from i119)), 'true', '[A7] the same answer with no address stored');
select is(tests.d_save_raw('bob', 'C1', jsonb_build_object('address', jsonb_build_object('version', null, 'value', tests.d_value('address')))), 'SM060:',
  '[A7] save refused with no address stored');
select is(tests.d_save_raw('bob', 'C1', '{"address":{"version":null,"value":null}}'), 'SM060:', '[A7] ... clearing too');
select is(tests.d_save('alice', 'C1', tests.d_values('address')), 'none', 'setup: stored again');
select is(tests.d_save_raw('bob', 'C1', jsonb_build_object('address', jsonb_build_object('version', null, 'value', tests.d_value('address')))), 'SM060:',
  '[A7] save refused with one stored: not "stale"');
select is(tests.d_save_raw('bob', 'C1', '{"address":{"version":null,"value":null}}'), 'SM060:', '[A7] ... clearing too');
select is(tests.d_me('alice', 'C1', '{items,address,value,line1}'), '4417 Qzaddr Lane', '[A7] nothing changed');
select is(tests.d_save('bob', 'C1', tests.d_values('school')), 'none', '[A7] school not ticked: bob may still save it');

-- sign-up by the hidden guardian
select is(tests.d_reg('bob', 'Mustangs', 'm1', 'C1', '{"addressWithheld":true}'), 'SM009:addressWithheld', '[A7] a hidden guardian cannot say it is withheld (stored)');
select is(tests.rb($s$select tests.d_save('alice','C1','{"address":null}')$s$, $c$tests.d_reg('bob','Mustangs','m1','C1','{"addressWithheld":true}')$c$),
  'SM009:addressWithheld', '[A7] ... the same with none stored');
create temp table k119 as select tests.rb('select 1', $c$tests.d_reg('bob','Mustangs','m1','C1')$c$) as with_addr,
  tests.rb($s$select tests.d_save('alice','C1','{"address":null}')$s$, $c$tests.d_reg('bob','Mustangs','m1','C1')$c$) as without_addr;
select is((select with_addr from k119), 'none', '[A7] bob signs up without the address being asked of him');
select is((select without_addr from k119), 'none', '[A7] ... also when none is stored');
create function tests.g119() returns text language sql as $f$
  select tests.d_reg('bob', 'Mustangs', 'm1', 'C1', jsonb_build_object('seen', jsonb_build_object('address', 1,
    'contact_1', tests.d_num(tests.d_me('bob', 'C1', '{items,contact_1,version}')), 'health', tests.d_num(tests.d_me('bob', 'C1', '{items,health,version}'))))) $f$;
create temp table g119 as select tests.rb('select 1', 'tests.g119()') as with_addr,
  tests.rb($s$select tests.d_save('alice','C1','{"address":null}')$s$, 'tests.g119()') as without_addr;
select matches((select with_addr from g119), '^SM', '[A7] a guessed address version is refused');
select is((select without_addr from g119), (select with_addr from g119), '[A7] ... with the same answer when none is stored');

-- notices and audit rows about the address
select tests.mark();
select is(tests.d_save('alice', 'C1', jsonb_build_object('address', tests.d_value('address') || '{"zip":"22222"}',
            'contact_1', tests.d_value('contact_1') || '{"name":"Qzcontact New"}', 'school', tests.d_value('school') || '{"school":"Qzschool New"}')), 'none',
  'setup: alice changes three things');
select is((select count(*)::int from tests.new_notices() where recipient = 'bob' and params::text ~ 'address'), 0, '[A7] no notice about the address reaches bob');
select is((select count(*)::int from tests.new_notices() where recipient = 'bob' and params::text ~ 'contact_1|school'), 2, '[A4] he is told of the rest');
select is(tests.d_n('bob', $f$audit.entry where action = 'child.details_changed' and after -> 'changedFields' ? 'address' and id > (select max(id) - 3 from audit.entry)$f$), '0',
  '[A7] he cannot read that audit row');
select is(tests.d_n('bob', $f$audit.entry where action = 'child.details_changed' and after -> 'changedFields' ? 'contact_1'$f$) <> '0', true, '[A4] ... but reads the others');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Siblings who share another guardian
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q('select authz.address_hidden_from(tests.child_id(''C2''), tests.uid(''bob''))'), 'true', '[A7] the sibling with alice too is covered');
select is(tests.q('select authz.address_hidden_from(tests.child_id(''C3''), tests.uid(''bob''))'), 'false', '[A7] an unrelated child is not');
select is(tests.q('select authz.address_hidden_from(tests.child_id(''C1''), tests.uid(''alice''))'), 'false', '[A7] nor another adult');
select is(tests.q('select authz.address_hidden_from(tests.child_id(''C1''), tests.uid(''bob''), true)'), 'false', '[A7] not the school');
select is(tests.err_as('bob', 'select app.create_child(''Zed'', ''Brown'', null, current_date - 3000, ''father''::app.relationship)'), 'none', 'setup: a child of bob''s alone');
select is(tests.q('select authz.address_hidden_from(tests.child_id(''Zed''), tests.uid(''bob''))'), 'false', '[A7] a child sharing no other guardian is not covered');
select is(tests.d_save('bob', 'Zed', tests.d_values('address')), 'none', '[A7] ... bob enters that one freely');
select tests.add_guardian('C2', 'alice', 'bob', 'parent', 'bobc2');
select tests.become_owner();
select is(tests.d_me('bob', 'C2', '{items,address}') || tests.d_me('bob', 'C2', '{hidden,orgNames,0}'), '<null>Chargers', '[A7] added to the sibling, he still sees no address');
select is(tests.d_n('bob', 'app.child_address where child_id = tests.child_id(''C2'')'), '0', '[A7] ... nor the row');
select is(left(tests.d_save('bob', 'C2', tests.d_values('address')), 5), 'SM060', '[A7] ... nor saves one');
select is(tests.d_me('alice', 'C2', '{hiddenFrom,0,orgName}'), 'Chargers', '[A7] alice sees it is on for the sibling too');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Removed and re-added, ended sign-up, the hidden guardian as the club's admin
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('alice', format('select app.remove_guardian(%L::uuid)', tests.gship_id('C1', 'bob'))), 'none', 'setup: alice removes bob');
select is(tests.d_me('bob', 'C1'), '<null>', '[A7] removed: nothing');
select tests.add_guardian('C1', 'alice', 'bob', 'parent', 'bobagain');
select tests.become_owner();
select is(tests.d_me('bob', 'C1', '{items,address}') || tests.d_me('bob', 'C1', '{hidden,orgNames,0}'), '<null>Chargers', '[A7] added again: still hidden');
select is(tests.rb(format($s$select tests.err_as('hal', 'select app.remove_registration(''%s'', ''%s'', %s)')$s$, tests.org_id('Chargers'), tests.d_id('C1'),
            coalesce(tests.reg_version(tests.d_id('C1')), 1)), $c$tests.d_me('bob','C1','{items,address}') || tests.d_me('bob','C1','{hidden,orgNames,0}')$c$),
  '<null>Chargers', '[A7] the sign-up ended: still hidden');
select is(tests.rb($s$select tests.d_end_season('Chargers', 40)$s$, $c$tests.d_me('bob','C1','{items,address}')$c$), '<null>', '[A7] after the season: still hidden');

select tests.add_admin('Chargers', 'hal', 'bob', 'bobadmin');
select tests.become_owner();
select is(tests.d_open('bob', 'Chargers', 'C1', '{address}'), '<null>', '[A7] as the club''s admin he still cannot open it');
select is(tests.d_open('bob', 'Chargers', 'C1', '{hidden,0}'), 'address', '[A7] ... and is told it is hidden');
select is(tests.d_open('bob', 'Chargers', 'C1', '{health,note}'), 'Qznote peanut', '[A6] the rest opens');
create temp table m119 as select tests.d_club('bob', 'Chargers', 'C1') as j, tests.d_open('bob', 'Chargers', 'C1') as o;
select is(tests.d_save('alice', 'C1', '{"address":null}'), 'none', 'setup: cleared');
select is(tests.d_same(tests.d_club('bob', 'Chargers', 'C1'), (select j from m119)), 'true', '[A7] his club read is the same with none stored');
select is(tests.d_same(tests.d_open('bob', 'Chargers', 'C1'), (select o from m119)), 'true', '[A7] ... and his opening');
select is(tests.d_save('alice', 'C1', tests.d_values('address')), 'none', 'setup: stored');
select is(left(tests.d_show('bob', 'Chargers', 'C1', 'bob'), 5), 'SM061', '[A7] he cannot lift his own');
select is(left(tests.d_hide('bob', 'Chargers', 'C1', 'alice'), 5), 'SM061', '[A7] nor set one on the other parent');
select is(tests.rb(format($s$select tests.err_as('alice', 'select app.remove_guardian(''%s'')')$s$, tests.gship_id('C1', 'bob')),
            $c$left(tests.d_show('bob','Chargers','C1','bob'), 5)$c$), 'SM061', '[A7] not even after he is removed from the child ("has or had")');
select is(tests.d_club('hal', 'Chargers', 'C1', '{hiddenFrom,0,guardianName}') like 'Bob%', true, 'premise: still on');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The school, when the order says so; two clubs; lifting
-- ---------------------------------------------------------------------------------------------------------
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob', true, current_date - 20), 'none', '[A7] the order covers the school too');
select is(tests.q($q$select count(*) from app.address_restriction where child_id = tests.child_id('C1') and lifted_at is null$q$), '1', '[A7] same row');
select is(tests.d_me('bob', 'C1', '{items,school}') || tests.d_me('bob', 'C1', '{hidden,school}'), '<null>true', '[A7] the school is hidden');
select is(tests.d_n('bob', 'app.child_school where child_id = tests.child_id(''C1'')'), '0', '[A7] ... the row too');
select is(left(tests.d_save('bob', 'C1', tests.d_values('school')), 5), 'SM060', '[A7] ... and saving it');
select is(tests.d_club('bob', 'Chargers', 'C1', '{school}'), '<null>', '[A7] ... also through the admin read');
select matches(tests.d_club('hal', 'Chargers', 'C1', '{school,school}'), '^Qzschool', '[A7] other admins still see it');

select is(tests.d_hide('pia', 'Wimberley', 'W1', 'bob'), 'none', '[A7] a second club sets one too');
select is(left(tests.d_show('dana', 'Mustangs', 'C1', 'bob'), 2), 'SM', '[A7] a club that set none cannot lift');
select is(tests.d_show('hal', 'Chargers', 'C1', 'bob'), 'none', '[A7] Chargers lifts its own');
select is(tests.d_me('bob', 'C1', '{items,address}') || tests.d_me('bob', 'C1', '{hidden,orgNames,0}'), '<null>Wimberley', '[A7] still hidden: both must');
select matches(tests.d_me('bob', 'C1', '{items,school,value,school}'), '^Qzschool', '[A7] Wimberley''s did not tick school');
select is(tests.d_show('hal', 'Chargers', 'C1', 'bob'), 'SM023:', '[A7] lifting again: nothing left from this club');
select is(tests.rb(format($s$select tests.err_as('alice', 'select app.withdraw_registration(''%s'')')$s$, tests.d_id('W1')),
            $c$tests.d_show('pia','Wimberley','W1','bob')$c$), 'none', '[A7] the sign-up may have ended when it is lifted');
select is(tests.d_show('pia', 'Wimberley', 'W1', 'bob'), 'none', '[A7] Wimberley lifts');
select is(tests.d_me('bob', 'C1', '{items,address,value,line1}'), '4417 Qzaddr Lane', '[A7] now he sees it');
select is(tests.d_audits('registration.address_shown'), 2, '[IV] each lifting audited');
select is(tests.d_leaks('Qzaddr|Qzcity|79999|22222'), '0/0/0/0', '[IV] no address in audit or notices');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Invites
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('alice', format('select app.hand_off_managing(%L::uuid, %L::uuid)', tests.child_id('C1'), tests.gship_id('C1', 'bob'))), 'none', 'setup: bob manages C1');
select is(tests.err_as('alice', format('select app.hand_off_managing(%L::uuid, %L::uuid)', tests.child_id('C2'), tests.gship_id('C2', 'bob'))), 'none', 'setup: ... and C2');
select tests.make_invite('C1', 'bob', 'nan');
select tests.make_invite('C2', 'bob', 'pop');
select tests.make_invite('Zed', 'bob', 'zee');
select tests.become_owner();
select is(tests.d_hide('hal', 'Chargers', 'C1', 'bob'), 'none', '[A7] hidden again, with invites open');
select is(tests.invite_status('nan') || '/' || tests.invite_status('pop'), 'revoked/revoked', '[A7] his open invites for C1 and the sibling are cancelled');
select is(tests.invite_status('zee'), 'pending', '[A7] not one for a child it does not cover');
select is(left(tests.err_detail_as('bob', format('select app.create_invite(%L::uuid, ''x'', ''other'', ''email'', ''x@invite.example.test'', tests.token_hash(''x-%s''))',
            tests.child_id(c), c)), 5), 'SM060', '[A7] he cannot invite anyone to ' || c)
  from unnest(array['C1','C2']) c;
select is(tests.err_as('bob', format('select app.reshare_invite(%L::uuid, tests.token_hash(''again''))', tests.invite_id('zee'))), 'none', '[A7] an uncovered child''s invite reshares');

-- an invite that somehow stayed open: planted by restoring the restriction after it was made
select is(tests.d_show('hal', 'Chargers', 'C1', 'bob'), 'none', 'setup: lift');
select tests.profile('gran', 'Gran', 'Gray', '+14155550999');
select tests.become_owner();
select tests.make_invite('C1', 'bob', 'gran');
select tests.become_owner();
select is(tests.err($s$insert into app.address_restriction (id, child_id, adult_id, organization_id, hides_school, order_date, set_by_adult_id, set_at)
            values (gen_random_uuid(), tests.child_id('C1'), tests.uid('bob'), tests.org_id('Chargers'), false, current_date - 5, tests.uid('hal'), now())$s$),
  'none', 'setup: a restriction with the invite still open');
select is(tests.q_as('gran', 'select state from app.lookup_invite(tests.token_hash(''gran''))'), 'invalid', '[A7] the link looks invalid');
select is(tests.err_as('gran', 'select app.accept_invite(tests.token_hash(''gran''))'), 'SM007', '[A7] ... and cannot be accepted');
select is((select count(*)::int from app.guardianship where child_id = tests.child_id('C1') and adult_id = tests.uid('gran')), 0, '[A7] no access gained');
select is(tests.err_as('bob', format('select app.reshare_invite(%L::uuid, tests.token_hash(''gran2''))', tests.invite_id('gran'))), 'SM060', '[A7] reshare refused');

select * from finish();
rollback;
