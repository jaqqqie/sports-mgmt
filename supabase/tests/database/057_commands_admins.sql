-- 057_commands_admins.sql  (T010, tests-first; FR-010, FR-012, FR-017, FR-019, US2-5, US2-6, US2-7, US3-3, SI-9)
-- remove_admin and leave_org as the personas that matter (data-model 002 §5.2, §6.2).
-- World: Chargers {hal, ida}, Mustangs {dana, jon}, Rams {ida}; olga is added to Chargers below so that a removal or a
-- departure leaves a remaining admin other than the actor (notices), while two-admin and one-admin cases use the others.
begin;
select plan(42);

select tests.seed_world_or_diag();
select tests.err($$select tests.add_admin('Chargers', 'hal', 'olga')$$);
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- 1. remove_admin (US2-5, FR-012, FR-017)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.membership where organization_id = tests.org_id('Chargers') and status = 'active' and role = 'org_admin'$$), '3',
  'fixture: Chargers has three active admins (hal, ida, olga)');
select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('hal', 'Chargers'))$$), 'SM015', '[US2-5, data-model 002 §6.2] an admin cannot remove themselves (use leave): SM015');
select is(tests.err_as('mia', $$select app.remove_admin(tests.membership_id('hal', 'Chargers'))$$), 'SM001', '[US2-8] mia, who holds no role, gets SM001');
select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('kim', 'Chargers', 'removed'))$$), 'SM001', '[US2-5] removing someone already removed: SM001 (the target is not an active admin)');
select is(tests.err_as('hal', $$select app.remove_admin(gen_random_uuid())$$), 'SM001', '[US2-5] a membership that does not exist: SM001');

select tests.mark();
select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('olga', 'Chargers'))$$), 'none', '[US2-5] hal removes olga');
select is(tests.q($$select status::text || '/' || ended_by_kind::text || '/' || (ended_by_adult_id = tests.uid('hal'))::text || '/' || (ended_at is not null)::text
                      from app.membership where adult_id = tests.uid('olga') and organization_id = tests.org_id('Chargers')$$), 'removed/adult/true/true',
  '[US2-5, FR-005] the row is removed, by an adult (hal), with an end time: history stays');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('olga:admin_removed:subject', 'ida:admin_removed:admin'), '[US2-5, FR-019] olga and the remaining admin (ida) are told; hal is the actor');
select is(tests.q($$select params ->> 'actorName' || '/' || (params ->> 'orgName') from app.notice where recipient_adult_id = tests.uid('olga') and kind = 'admin_removed'$$),
  'Hal Hill/Chargers', '[US2-5] olga is told who removed her and from which organization');
select is(tests.qrows_as('olga', $$select name from app.organization$$), '<none>', '[FR-017, US2-5] at once: olga reads no organization on her next statement');
select is(tests.err_as('olga', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[FR-017] ... and her next admin command is refused: SM001');
select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('olga', 'Chargers', 'removed'))$$), 'SM001', '[US2-5] removing olga again: SM001');

select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('ida', 'Chargers'))$$), 'none', '[US2-5, FR-012] hal removes ida from Chargers; hal remains');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('ida') and status = 'active' and role = 'org_admin'$$), '1',
  '[FR-009] removal from one organization leaves ida''s Rams membership alone');
select is(tests.qrows_as('ida', $$select name from app.organization$$), 'Rams', '[US2-5] ida still reads Rams');
select is(tests.err_as('ida', $$select app.remove_admin(tests.membership_id('hal', 'Chargers'))$$), 'SM001', '[US2-5] removed from Chargers, ida cannot act on it any more');
select is(tests.err_as('hal', $$select app.remove_admin(tests.membership_id('hal', 'Chargers'))$$) in ('SM015', 'SM018'), true,
  '[US2-7] the last admin cannot remove themselves (SM015, or SM018 last_admin): the org keeps an admin');
select is(tests.q($$select count(*) from app.membership where organization_id = tests.org_id('Chargers') and status = 'active' and role = 'org_admin'$$), '1', '[FR-017] Chargers still has its admin');

-- re-invite: a new row, the old removed row keeps the history
select tests.err($$select tests.add_admin('Chargers', 'hal', 'ida', 'ida_again')$$);
select tests.become_owner();
select is(tests.q($$select string_agg(status::text, ',' order by status::text) from app.membership where adult_id = tests.uid('ida') and organization_id = tests.org_id('Chargers') and role = 'org_admin'$$),
  'active,removed', '[FR-012, Assumptions] a removed admin can be invited again: a new row; the removed row keeps the history');

-- ---------------------------------------------------------------------------------------------------------
-- 2. leave_org (US2-6, US2-7, SI-9)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.add_admin('Chargers', 'hal', 'olga', 'olga_again')$$);
select tests.become_owner();
select is(tests.err_as('mia', $$select app.leave_org(tests.org_id('Chargers'))$$), 'SM001', '[US2-8] a non-admin cannot "leave": SM001');
select is(tests.err_as('hal', $$select app.leave_org(tests.org_id('Mustangs'))$$), 'SM001', '[SC-004] nor can hal leave an organization he does not belong to');
select is(tests.err_as('hal', $$select app.leave_org(gen_random_uuid())$$), 'SM001', '[US2-6] an organization that does not exist: SM001');
select tests.mark();
select is(tests.err_as('olga', $$select app.leave_org(tests.org_id('Chargers'))$$), 'none', '[US2-6] olga leaves');
select is(tests.q($$select status::text || '/' || ended_by_kind::text || '/' || (ended_by_adult_id = tests.uid('olga'))::text
                      from app.membership where adult_id = tests.uid('olga') and organization_id = tests.org_id('Chargers') and status = 'left'$$), 'left/adult/true', '[US2-6] the row is left, ended by olga herself');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:admin_left:admin', 'ida:admin_left:admin'), '[US2-6, FR-019] the others are told');
select is(tests.qrows_as('olga', $$select name from app.organization$$), '<none>', '[FR-017, US2-6] olga loses access at once');
select is(tests.err_as('olga', $$select app.leave_org(tests.org_id('Chargers'))$$), 'SM001', '[US2-6] leaving twice: SM001 (no longer an admin)');
select is(tests.err_as('ida', $$select app.leave_org(tests.org_id('Rams'))$$), 'SM018', '[US2-7] the only admin of Rams cannot leave: SM018 last_admin');
select is(tests.q($$select count(*) from app.membership where organization_id = tests.org_id('Rams') and status = 'active' and role = 'org_admin'$$), '1', '[US2-7, FR-017] Rams still has its admin');
select is(tests.err_as('ida', $$select app.leave_org(tests.org_id('Chargers'))$$), 'none', '[US2-6] ida (of two admins left in Chargers: hal and ida) leaves Chargers');
select is(tests.qrows_as('ida', $$select name from app.organization$$), 'Rams', '[US2-6] ida keeps Rams');
select is(tests.err_as('hal', $$select app.leave_org(tests.org_id('Chargers'))$$), 'SM018', '[US2-7] now hal is the only admin of Chargers: SM018, whatever the number of earlier departures');

select is(tests.err_as('dana', $$select app.leave_org(tests.org_id('Mustangs'))$$), 'none', '[US2-6] dana leaves Mustangs (jon stays); her guardianship of C3 is untouched');
select is(tests.q_as('dana', $$select count(*) from app.child$$), '1', '[FR-005, US1-8] dana still reads C3 after leaving the org');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Nobody else runs them (table-driven)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(p.persona, c.sql), '42501', format('[FR-028, SC-004] %s cannot execute %s', p.persona, c.name))
  from (values ('anon'), ('api_service'), ('service_role')) p(persona)
  cross join (values
    ('remove_admin',    'select app.remove_admin(gen_random_uuid())'),
    ('leave_org',       'select app.leave_org(gen_random_uuid())')
  ) c(name, sql)
 order by p.persona, c.name;
select is(tests.err_as('nina', c.sql) in ('SM008', 'SM001'), true, format('[API: profile gate] nina (no profile): %s is refused with SM008 or SM001', c.name))
  from (values
    ('remove_admin',    'select app.remove_admin(gen_random_uuid())'),
    ('leave_org',       'select app.leave_org(gen_random_uuid())')
  ) c(name, sql)
 order by c.name;

select * from finish();
rollback;
