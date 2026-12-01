-- 062_admin_invite_awaiting.sql  (T021; FR-016, FR-006, Principle I)
-- app.admin_invite_awaiting_for_me(invite): the notices API asks it whether a notice can offer the confirm screen. True only
-- for an active admin of the invite's org while the invite awaits confirmation. It needs no MFA check (the invite rows are
-- readable only under one) and reveals nothing else. Not in data-model 002 §6.2: added at the API lane's request.
begin;
select plan(11);

select tests.seed_world_or_diag();

select is(tests.q_as('hal', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('mia'))$$), 'true',
  '[FR-016] a fresh admin of Chargers: mia''s acceptance awaits confirmation');
select is(tests.q_as('hal_nocheck', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('mia'))$$), 'true',
  '[FR-016] ... also without a fresh check (the confirm screen itself is behind the gate)');
select is(tests.q_as('hal_stale', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('mia'))$$), 'true', '[FR-016] ... and with a stale one');
select is(tests.q_as('hal', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('lee'))$$), 'false', '[FR-016] a pending invite is not awaiting confirmation');
select is(tests.q_as('hal', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('hal'))$$), 'false', '[FR-016] a confirmed invite is not either');
select is(tests.q_as('dana', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('mia'))$$), 'false', '[SC-004] an admin of another organization: false');
select is(tests.q_as('kim', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('mia'))$$), 'false', '[FR-017] a removed admin: false');
select is(tests.q_as('mia', $$select app.admin_invite_awaiting_for_me(tests.admin_invite_id('mia'))$$), 'false', '[FR-016] the accepter herself: false');
select is(tests.q_as('hal', $$select app.admin_invite_awaiting_for_me(gen_random_uuid())$$), 'false', '[FR-014] an unknown invite: false, never null');
select is(tests.err_as('anon', $$select app.admin_invite_awaiting_for_me(gen_random_uuid())$$), '42501', '[FR-006] anon cannot ask');
select is(tests.err_as('api_service', $$select app.admin_invite_awaiting_for_me(gen_random_uuid())$$), '42501', '[FR-006] api_service cannot either');

select * from finish();
rollback;
