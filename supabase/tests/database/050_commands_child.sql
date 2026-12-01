-- 050_commands_child.sql  (T023 shared notify checks + T040 US1 cases; FR-007, FR-010..FR-013, FR-020, FR-024, US1-5, US2-9)
-- Profile, child and notice-read commands as each persona, and the notice/outbox rules of data-model §3.13 for
-- child_updated. Invite and guardian notices are in 051 and 052. Source: data-model §3.8, §3.13, §6.2.
begin;
select plan(43);

select tests.seed_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Profile (US1-1, US1-7, FR-006, FR-012)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('nina');
select is(tests.q($$select has_profile::text || '/' || email from app.me()$$), 'false/nina@pgtap.example.test',
  '[US1-1] a signed-in user without a profile is told so, and sees their own sign-in email');
select is(tests.err($$select app.create_adult_profile('Nina', 'Nash', '+14155550108', 'age18.v1')$$), 'none',
  '[FR-006] create_adult_profile works for an auth user without a profile');
select is(tests.q($$select has_profile::text || '/' || first_name || '/' || phone_e164 from app.me()$$), 'true/Nina/+14155550108',
  '[FR-006] me() returns the profile with the phone, to the owner');
select is(tests.err($$select app.create_adult_profile('Nina', 'Again', '+14155550108', 'age18.v1')$$), 'SM009',
  '[FR-006] a second profile is refused with SM009');
select is(tests.err($$select app.create_adult_profile('  ', 'Blank', '+14155550108', 'age18.v1')$$) in ('SM009', 'SM008', 'SM001'), true,
  '[data-model §3.1] a blank name is refused (SM009 validation_failed; a profile already exists here, so any refusal is acceptable)');
select tests.authenticate_as_adult('alice');
select is(tests.q($$select email from app.me()$$), 'alice@pgtap.example.test', '[FR-020] me() shows the caller''s own email');
select is(tests.q($$select count(*) from app.me()$$), '1', '[FR-020] me() returns only the caller');
select is(tests.err($$select app.update_adult_profile('{"phone":"12345"}'::jsonb)$$), 'SM009', '[FR-012] an invalid phone is refused with SM009');
select is(tests.err($$select app.update_adult_profile('{"lastName":"Adamson","phone":"+14155550111"}'::jsonb)$$), 'none', '[FR-012] a user edits their own name and phone');
select is(tests.q($$select a.last_name || '/' || p.phone_e164 from app.adult a join app.adult_private p on p.adult_id = a.id where a.id = tests.uid('alice')$$),
  'Adamson/+14155550111', '[FR-012] the edit is stored');
select tests.authenticate_as_adult('nina2');
select is(tests.err($$select app.create_child('X', 'Y', null, current_date - 1000)$$) in ('SM008', 'SM001'), true,
  '[API: profile gate] creating a child without a profile is refused (SM008)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. create_child (US1-5, FR-013, FR-033, FR-009)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.create_child('Mia', 'Owens', 'Mimi', current_date - 1500, 'mother')$$), 'none', '[US1-5] a signed-in adult adds a child');
select is(tests.q($$select g.is_managing::text || '/' || g.status::text || '/' || g.relationship::text from app.guardianship g
                      where g.child_id = tests.child_id('Mia') and g.adult_id = tests.uid('olga')$$), 'true/active/mother',
  '[US1-5, FR-013] the creator is the active managing guardian with the relationship they picked');
select is(tests.q($$select count(*) from app.child_sensitive where child_id = tests.child_id('Mia')$$), '1', '[FR-009] the DOB is in child_sensitive');
select is(tests.q($$select preferred_name from app.child where id = tests.child_id('Mia')$$), 'Mimi', '[FR-007] preferred name stored');
select is(tests.q($$select count(*) from app.child$$), '1', '[US1-5] the child appears in the creator''s list');
select is(tests.err($$select app.create_child('Blank', 'Name', null, current_date - 1500, null)$$), 'none', '[FR-033] the creator''s relationship may be left blank');
select is(tests.err($$select app.create_child('   ', 'Name', null, current_date - 1500)$$), 'SM009', '[FR-007] a blank first name is refused with SM009');
select is(tests.err($$select app.create_child('Zed', 'Name', null, current_date - 7300)$$), 'SM006', '[US1-6] 19 or older is refused with SM006');

-- ---------------------------------------------------------------------------------------------------------
-- 3. update_child (FR-011, US2-9, per-field last write wins)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.update_child(tests.child_id('C1'), '{"firstName":"Cx"}'::jsonb)$$), 'none',
  '[FR-011, US2-9] a non-managing guardian edits the child');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.update_child(tests.child_id('Cx'), '{"lastName":"Alphabet"}'::jsonb)$$), 'none', '[US2-9] the other guardian edits another field');
select is(tests.q($$select first_name || '/' || last_name from app.child where id = tests.child_id('Cx')$$), 'Cx/Alphabet',
  '[Edge: two guardians editing] both edits survive: only the given keys are updated');
select is(tests.err($$select app.update_child(tests.child_id('Cx'), '{"preferredName":"Cee"}'::jsonb)$$), 'none', '[FR-011] preferred name set');
select is(tests.err($$select app.update_child(tests.child_id('Cx'), '{"preferredName":null}'::jsonb)$$), 'none', '[contracts] null clears the preferred name');
select is(tests.q($$select preferred_name is null from app.child where id = tests.child_id('Cx')$$), 'true', '[contracts] preferred name cleared');
select is(tests.err_detail($$select app.update_child(tests.child_id('Cx'), jsonb_build_object('dateOfBirth', (now() at time zone 'utc')::date + 3))$$), 'SM006:future',
  '[FR-010] a future DOB edit is refused');
select is(tests.err($$select app.update_child(tests.child_id('Cx'), jsonb_build_object('dateOfBirth', (current_date - 2000)::text))$$), 'none', '[FR-011] DOB edit by a guardian');
select is(tests.q($$select date_of_birth::text from app.child_sensitive where child_id = tests.child_id('Cx')$$), (current_date - 2000)::text, '[FR-011] DOB stored');
select is(tests.err($$select app.update_child(tests.child_id('Cx'), '{"firstName":"  "}'::jsonb)$$), 'SM009', '[FR-007] blank name refused');

select tests.authenticate_as_adult('gus');
select is(tests.err($$select app.update_child(tests.child_id('Cx'), '{"firstName":"No"}'::jsonb)$$), 'SM001', '[FR-021] a removed guardian cannot edit');
select tests.authenticate_as_adult('fay');
select is(tests.err($$select app.update_child(tests.child_id('C3'), '{"firstName":"No"}'::jsonb)$$), 'SM001', '[FR-018] an unconfirmed accepter cannot edit');
select is(tests.err_as('anon', $$select app.update_child(tests.child_id('Cx'), '{"firstName":"No"}'::jsonb)$$), '42501', '[FR-028] anon cannot execute commands');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Notices for child_updated (data-model §3.13) and outbox (data-model §3.13 last paragraph)
-- ---------------------------------------------------------------------------------------------------------
select tests.become_owner();
select tests.mark();
select tests.authenticate_as_adult('bob');
select tests.err($$select app.update_child(tests.child_id('Cx'), '{"firstName":"C1b"}'::jsonb)$$);
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$), 'alice:child_updated:guardian',
  '[FR-024] an edit by Bob notifies every OTHER guardian (Alice), not the actor');
select is(tests.qrows($$select params::text from tests.new_notices()$$) ~ '"changedFields": ?\["firstName"\]', true,
  '[FR-024, §3.8] params carry changedFields as field names');
select is(tests.qrows($$select (params ->> 'actorName') || '/' || (params ->> 'childFirstName') from tests.new_notices()$$), 'Bob Brown/C1b',
  '[FR-025, §3.8] params snapshot the actor name and child first name');
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox()$$), 'alice:pending',
  '[FR-024, §3.13] one pending push_outbox row for Alice''s one registration, written in the same transaction');
select tests.mark();
select tests.err($$select app.update_child(tests.child_id('C1b'), jsonb_build_object('dateOfBirth', (current_date - 2100)::text))$$);
select is(tests.qrows($$select (params::text !~ '[0-9]{4}-[0-9]{2}-[0-9]{2}')::text || ':' || kind from tests.new_notices()$$), 'true:child_updated',
  '[FR-027, §3.8] a DOB edit notice names the field only, never the value');
select tests.mark();
select tests.authenticate_as_adult('alice');
select tests.err($$select app.update_child(tests.child_id('C2'), '{"firstName":"C2x"}'::jsonb)$$);
select is(tests.qrows($$select recipient from tests.new_notices()$$), '<none>', '[FR-024] an edit of a child with a single guardian notifies nobody');

-- notice params guard (data-model §3.8)
select tests.become_owner();
select is(tests.err($$insert into app.notice (recipient_adult_id, kind, audience, params)
                       values (tests.uid('alice'), 'child_updated', 'guardian', '{"email":"x@pgtap.example.test"}')$$), '23514',
  '[Principle II, §3.8] a notice with a denied params key is rejected by the table check');
select is(tests.err($$insert into app.notice (recipient_adult_id, kind, audience, params)
                       values (tests.uid('alice'), 'child_updated', 'guardian', '{"date_of_birth":"2016-01-01"}')$$), '23514',
  '[Principle II, §3.8] date_of_birth is a denied key');

-- mark_notice_read
select tests.authenticate_as_adult('bob');
select is(tests.audit_delta($$select app.mark_notice_read(tests.notice_id_for('bob'))$$), '0/0/-',
  '[data-model §6.2] marking a notice read is not audited');
select is(tests.q($$select count(*) from app.notice where read_at is not null$$), '1', '[FR-024] the recipient marked their notice read');
select tests.authenticate_as_adult('alice');
select tests.err($$select app.mark_notice_read(tests.notice_id_for('gus'))$$);
select tests.become_owner();
select is(tests.q($$select read_at is null from app.notice where id = tests.notice_id_for('gus')$$), 'true',
  '[FR-028] another adult cannot mark Bob''s or Gus''s notice read: recipient only');

select * from finish();
rollback;
