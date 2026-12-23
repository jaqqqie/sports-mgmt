-- 030_isolation_matrix.sql  (T021, tests-first; SC-004, FR-028, Principle I check; extended for 002 by T010)
-- Persona x table x operation matrix (rows live in tests.matrix, defined with their hand computation in
-- 00001_helpers.sql) plus named access checks across two households. Source: data-model.md §4, §5.2, §5.3.
-- Features 002 + 004 + 005: 24 personas x 48 relations x 4 operations (013 adds five: the fee tables, no policy and no grant: hidden for every persona; 012 adds eight: the chat tables, 0 by construction in seed_world, 096 is the non-vacuous proof; 008b adds three, 009 two, 010 one: app.team_spot, 011 two: app.team_event and app.role_position_permission; the team_event cell is 0 by construction in seed_world, 090 is the non-vacuous proof), on the world of tests.seed_world() (3 orgs in 2 leagues,
-- admin-and-guardian dana; data-model 002 §9). The named org checks are in 031.
begin;
select plan((select count(*)::int from tests.matrix) + 36);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. The matrix: 24 personas x 59 relations x 4 operations (5664 cells)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.matrix_check(m.persona, m.tbl, m.op, m.expect), m.expect,
          format('[SC-004] %s %s %s', m.persona, m.tbl, m.op))
  from tests.matrix m
 order by m.persona, m.tbl, m.op;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Who the database thinks you are (data-model §6.1, §5.3)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('alice');
select is(tests.q($$select authz.current_adult_id() = tests.uid('alice')$$), 'true', '[FR-021] a live session resolves to the adult');
select tests.authenticate_as_adult('alice', 'revoked');
select is(tests.q($$select authz.current_adult_id()$$), '<null>', '[FR-021, SC-003] a session whose auth.sessions row is gone resolves to nobody');
select tests.authenticate_as_adult('nina');
select is(tests.q($$select authz.current_adult_id()$$), '<null>', '[FR-006] an auth user without a profile has no adult id');
select is(tests.q($$select authz.current_auth_user_id() = tests.uid('nina')$$), 'true', '[FR-006] ... but is a known auth user (create_adult_profile needs this)');
select tests.authenticate_as_anon();
select is(tests.q($$select authz.current_adult_id()$$), 'ERROR:42501', '[SC-004] anon cannot even execute the authz functions');
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- 3. The split household and the other tenant
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('bob');
select is(tests.qrows($$select first_name from app.child$$), 'C1', '[SC-004] Bob sees C1 and not the sibling C2, nor C3');
select is(tests.qrows($$select first_name from app.child_sensitive s join app.child c on c.id = s.child_id$$), 'C1',
  '[FR-009] Bob reads the date of birth of C1 only');
select is(tests.q($$select count(*) from app.adult_private where adult_id = tests.uid('alice')$$), '0',
  '[FR-020] Bob cannot read Alice''s phone: adult_private is self-only');
select is(tests.q($$select count(*) from app.adult where id = tests.uid('alice')$$), '1',
  '[FR-020] ... but sees her name as a co-guardian');
select is(tests.err($$select token_hash from app.guardian_invite$$), '42501', '[FR-016] token_hash cannot be selected by any app role');
select is(tests.err($$select app.update_child(tests.child_id('C2'), '{"firstName":"Hacked"}'::jsonb)$$), 'SM001',
  '[SC-004, FR-028] Bob cannot change the sibling C2: SM001, existence not revealed');
select is(tests.q($$select count(*) from app.child where first_name = 'Hacked'$$), '0', '[FR-028] nothing was written');

select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.update_child(tests.child_id('C1'), '{"firstName":"Hacked"}'::jsonb)$$), 'SM001',
  '[FR-028] an outsider with a profile cannot change C1');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM001',
  '[FR-028] an outsider cannot invite for C1');

select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.create_invite(tests.child_id('C3'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM001',
  '[SC-004] a managing guardian of household 1 cannot invite for household 2''s child');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C3','dana'))$$), 'SM001',
  '[SC-004] ... cannot remove household 2''s guardian');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C3'), tests.gship_id('C3','dana'))$$), 'SM001',
  '[SC-004] ... cannot hand off household 2''s child');
select is(tests.err($$select app.revoke_invite(tests.invite_id('fay'))$$), 'SM001',
  '[FR-020, 025] ... cannot revoke household 2''s pending invite for Fay');

select tests.authenticate_as_adult('fay');
select is(tests.q($$select count(*) from app.child$$), '0', '[FR-018] Fay holds only a pending invite and sees nothing of C3');
select tests.authenticate_as_adult('evan');
select is(tests.q($$select count(*) from app.guardian_invite$$), '0', '[FR-016] Evan holds a pending invite but cannot read invites');
select tests.authenticate_as_adult('gus');
select is(tests.q($$select count(*) from app.child$$) || '/' || tests.q($$select count(*) from app.notice$$), '0/2',
  '[FR-025, US3-2] Gus sees nothing of C1 except his own two notices');
select is(tests.q($$select count(*) from app.notice where kind = 'guardian_removed' and audience = 'subject'
                      and params ->> 'actorName' = 'Alice Adams' and params ->> 'childFirstName' = 'C1'$$), '1',
  '[FR-025] the removal notice names who removed him and keeps the child name snapshot, readable after access ended');

select tests.authenticate_as_adult('alice', 'revoked');
select is(tests.err($$select app.update_child(tests.child_id('C1'), '{"firstName":"Hacked"}'::jsonb)$$) in ('SM001', 'SM008'), true,
  '[SC-003, FR-021] a command on a revoked session is refused (SM001 or SM008), nothing written');
select tests.become_owner();
select is(tests.q($$select count(*) from app.child where first_name = 'Hacked'$$), '0', '[FR-021] nothing was written by the revoked session');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Feature 002: who the database thinks you are, as an admin (data-model 002 §5.1, §6.1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from tests.matrix$$), '5664',
  '[SC-004] the matrix holds 24 personas x 59 relations x 4 operations = 5664 cells (a new table or persona changes this on purpose)');
select is(tests.q_as('hal', $$select authz.current_session_id() = tests.session_id('hal')$$), 'true',
  '[FR-007] authz.current_session_id() is the session_id claim of a live session');
select is(tests.q_as('alice_revoked', $$select authz.current_session_id()$$), '<null>', '[FR-017] ... and null once the session row is gone');
select is(tests.q_as('hal', $$select string_agg(o.name, ',' order by o.name) from app.organization o where o.id in (select authz.my_admin_area_org_ids())$$), 'Chargers',
  '[SC-004] hal''s admin orgs: Chargers only');
select is(tests.q_as('ida', $$select string_agg(o.name, ',' order by o.name) from app.organization o where o.id in (select authz.my_admin_area_org_ids())$$), 'Chargers,Rams',
  '[SC-004] ida''s admin orgs: Chargers and Rams (two leagues), not Mustangs');
select is(tests.q_as('dana', $$select string_agg(o.name, ',' order by o.name) from app.organization o where o.id in (select authz.my_admin_area_org_ids())$$), 'Mustangs',
  '[SC-004] dana''s admin orgs: Mustangs only (her guardianship of C3 adds nothing here)');
select is(tests.q_as('jon', $$select count(*) from authz.my_admin_area_org_ids()$$) || '/' || tests.q_as('jon', $$select count(*) from app.organization$$),
  '1/1', '[026] an admin who only signed in with the email code holds the role and reads their org');
select is(tests.q_as('kim', $$select count(*) from authz.my_admin_area_org_ids()$$), '0', '[FR-017] a removed admin holds no admin org');
select is(tests.q_as('hal', $$select authz.holds_permission(tests.org_id('Chargers'), 'staff.read')::text || authz.holds_permission(tests.org_id('Mustangs'), 'staff.read')::text
                                       || authz.has_permission(tests.org_id('Chargers'), 'staff.read')::text || authz.has_permission(tests.org_id('Mustangs'), 'staff.read')::text$$),
  'truefalsetruefalse', '[SC-004] holds_permission / has_permission with staff.read: true for his org, false (not null) for the org in his own league');
select is(tests.q_as('hal', $$select authz.holds_permission(null, 'staff.read')::text || authz.has_permission(null, 'staff.read')::text$$), 'falsefalse',
  '[SC-004] a null org is not administered (false, never null)');
select is(tests.q_as('service_role', $$select authz.holds_permission(tests.org_id('Chargers'), 'staff.read')$$), 'ERROR:42501', '[SC-004] service_role cannot execute authz.holds_permission');
select is(tests.q_as('sm_operator', $$select authz.holds_permission(tests.org_id('Chargers'), 'staff.read')$$), 'ERROR:42501', '[FR-003] the operator role cannot execute authz functions (it holds no usage on authz)');

select * from finish();
rollback;
