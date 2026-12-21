-- 020_invariants.sql  (T018, tests-first)
-- Database-enforced invariants: audit coverage, exactly one managing guardian, limit of 8, invite state machine,
-- DOB validity. Source: data-model.md §5.1-§5.7, §6.2; spec FR-010, FR-013, FR-023, US1-6, US2-6, US3-5, US3-6.
-- Direct DML here is done as the table owner on purpose: the invariants must hold even when a command is bypassed.
begin;
select plan(31);

-- ---------------------------------------------------------------------------------------------------------
-- A. Audit coverage (data-model §5.7). Must run BEFORE the seed: the trigger looks for any audit.entry with
--    this transaction's txid, and the seed's commands write entries.
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.make_user('zed')$$);
select is(tests.deferred_err($$insert into app.adult (id, first_name, last_name) values (tests.uid('zed'), 'Zed', 'Zimmer')$$), 'SM013',
  '[FR-026, Principle IV] a covered insert (app.adult) with no audit entry in the transaction fails at commit with SM013');

select tests.seed_or_diag();

select is(tests.deferred_err($$select count(*) from app.child where first_name in ('C1','C2','C3')$$), 'none',
  '[FR-026] after the seed every deferred invariant holds at commit (commands wrote their audit entries and kept one managing guardian)');
select is(tests.deferred_err($$update app.adult set first_name = 'Alicia' where id = tests.uid('alice')$$), 'none',
  '[FR-026] a covered change in a transaction that also holds an audit entry commits');

-- ---------------------------------------------------------------------------------------------------------
-- B. Exactly one managing guardian (data-model §5.1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$update app.guardianship set is_managing = true, managing_since = now() where id = tests.gship_id('C1','bob')$$), '23505',
  '[FR-013] a second managing guardian for C1 violates guardianship_one_managing');
select is(tests.deferred_err($$update app.guardianship set is_managing = false where id = tests.gship_id('C2','alice')$$), 'SM012',
  '[FR-013] a child with no managing guardian fails at commit with SM012');
select is(tests.deferred_err($$update app.guardianship set status = 'removed', ended_at = now(), is_managing = false
                                where id = tests.gship_id('C2','alice')$$), 'SM012',
  '[US3-6] the only guardian cannot leave (no active guardian): SM012 at commit');
select is(tests.deferred_err($$update app.guardianship set status = 'left', ended_at = now(), is_managing = false
                                where id = tests.gship_id('C1','alice')$$), 'SM012',
  '[US3-5] the managing guardian cannot leave while Bob remains (no managing guardian): SM012 at commit');
select is(tests.deferred_err($$insert into app.child (first_name, last_name) values ('Orphan', 'Nobody')$$), 'SM012',
  '[FR-013] a child inserted without a guardianship fails at commit with SM012');
select is(tests.err($$update app.guardianship set status = 'removed' where id = tests.gship_id('C1','bob')$$), '23514',
  '[data-model §3.5] check: status active <=> ended_at is null');
select is(tests.err($$update app.guardianship set is_managing = true where id = tests.gship_id('C1','gus','removed')$$), '23514',
  '[data-model §3.5] check: a managing guardian must be active');
select is(tests.err($$insert into app.guardianship (child_id, adult_id, relationship, is_managing)
                       values (tests.child_id('C1'), tests.uid('bob'), 'father', false)$$), '23505',
  '[FR-019] an adult has at most one active guardianship per child');

-- ---------------------------------------------------------------------------------------------------------
-- C. Re-invite creates a new row (data-model §3.5)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.add_guardian('C1','alice','gus','grandparent','gus2')$$);
select tests.become_owner();
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_id('C1') and adult_id = tests.uid('gus')$$), '2',
  '[Assumptions] a removed guardian can be re-invited: a new row, the old removed row keeps the history');
select is(tests.q($$select status::text from app.guardianship where id = tests.gship_id('C1','gus','removed')$$), 'removed',
  '[Principle IV] the old removed row is unchanged');

-- ---------------------------------------------------------------------------------------------------------
-- D. At most 8 guardians plus open invites (data-model §5.4). C2 starts with Alice only = 1 unit.
-- ---------------------------------------------------------------------------------------------------------
select tests.err(format($$select tests.make_invite('C2','alice','l%s','other','email',%L)$$, n,
                         case when n = 2 then 'olga@pgtap.example.test' end)) from generate_series(1, 7) n;    -- 1 + 7 = 8
select is(tests.q($$select count(*) from app.guardian_invite where child_id = tests.child_id('C2') and status = 'pending'$$), '7',
  '[FR-023] seven open invites fit next to the one guardian (8 units)');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.create_invite(tests.child_id('C2'), 'l8', 'other', 'email', 'l8@invite.example.test', tests.token_hash('l8'))$$), 'SM003',
  '[FR-023] the 9th unit is refused with SM003');
select tests.become_owner();
select tests.err($$update app.guardian_invite set expires_at = now() - interval '1 minute' where id = tests.invite_id('l1')$$);
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.create_invite(tests.child_id('C2'), 'l8', 'other', 'email', 'l8@invite.example.test', tests.token_hash('l8'))$$), 'none',
  '[FR-023, §3.6] an expired invite does not count: the invite fits again');
select tests.become_owner();
-- now 1 guardian + invites l2..l7 + l8 = 8 units; Olga accepts l2 and joins at once (025): net zero
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.accept_invite(tests.token_hash('l2'))$$), 'none',
  '[FR-023] accepting at the limit is net zero (one unit moves from invite to guardian at once): no SM003');
select tests.become_owner();
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_id('C2') and adult_id = tests.uid('olga') and status = 'active'$$), '1',
  '[FR-023, 025] Olga is a guardian of C2 the moment she accepts');
select is(tests.q($$select (select count(*) from app.guardianship where child_id = tests.child_id('C2') and status = 'active')
                           + (select count(*) from app.guardian_invite_v where child_id = tests.child_id('C2')
                                and effective_status in ('pending','awaiting_confirmation'))$$), '8',
  '[FR-023] units after the accept: 2 guardians + l3..l8 (6 invites) = 8; the expired l1 and confirmed l2 are not open');
select is(tests.err($$insert into app.guardianship (child_id, adult_id, relationship) values (tests.child_id('C2'), tests.uid('evan'), 'other')$$), 'SM003',
  '[FR-023] a direct guardianship insert above the limit is refused too (trigger on guardianship)');

-- ---------------------------------------------------------------------------------------------------------
-- E. Invite state machine (data-model §5.5). Evan: pending (C3); Fay: pending (C3, 025: nothing waits); Bob: confirmed (C1).
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$update app.guardian_invite set status = 'pending' where id = tests.invite_id('bob')$$), 'SM007',
  '[US2-6] confirmed is terminal: confirmed -> pending raises SM007');
select is(tests.err($$update app.guardian_invite set status = 'confirmed' where id = tests.invite_id('evan')$$), 'SM007',
  '[FR-018] pending -> confirmed is not a transition (acceptance comes first): SM007');
select is(tests.err($$update app.guardian_invite set status = 'awaiting_confirmation' where id = tests.invite_id('fay')$$), 'SM007',
  '[§5.5, 025] pending -> awaiting_confirmation is no longer a transition: SM007');
select is(tests.err($$update app.guardian_invite set status = 'expired' where id = tests.invite_id('evan')$$), 'SM007',
  '[§3.6] expiry is lazy: nothing writes status expired');
select is(tests.err($$update app.guardian_invite set status = 'revoked', closed_by_adult_id = tests.uid('dana'), closed_at = now()
                       where id = tests.invite_id('evan')$$), 'none',
  '[US2-7] pending -> revoked is allowed');
select is(tests.err($$update app.guardian_invite set status = 'declined' where id = tests.invite_id('evan')$$), 'SM007',
  '[US2-6] revoked is terminal: revoked -> declined raises SM007');

-- ---------------------------------------------------------------------------------------------------------
-- F. DOB (data-model §5.6; spec Changed-after-approval: today and today+1 accepted, today+2 refused)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('alice');
select is(tests.err_detail($$select app.create_child('Fut', 'Ure', null, (now() at time zone 'utc')::date + 2)$$), 'SM006:future',
  '[US1-6, FR-010] today+2 is refused with SM006 detail future');
select is(tests.err($$select app.create_child('Tom', 'Orrow', null, (now() at time zone 'utc')::date + 1)$$), 'none',
  '[FR-010] today+1 is accepted (time-zone tolerance)');
select is(tests.err_detail($$select app.create_child('Old', 'Er', null, ((now() at time zone 'utc')::date - interval '19 years')::date)$$), 'SM006:too_old',
  '[US1-6, FR-010] exactly 19 years ago is refused with SM006 detail too_old');
select is(tests.err($$select app.create_child('Almost', 'Nineteen', null, ((now() at time zone 'utc')::date - interval '19 years')::date + 1)$$), 'none',
  '[FR-010] one day under 19 is accepted');
select tests.become_owner();
select is(tests.err($$update app.child_sensitive set date_of_birth = (now() at time zone 'utc')::date + 5 where child_id = tests.child_id('C2')$$), 'SM006',
  '[FR-010] the DOB trigger guards direct updates too');

select * from finish();
rollback;
