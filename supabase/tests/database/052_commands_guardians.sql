-- 052_commands_guardians.sql  (T059, tests-first; FR-014, FR-021, FR-022, FR-025, US3-1..US3-7, SC-003)
-- remove_guardian, leave_child, hand_off_managing as each persona. Source: data-model §3.13, §5.1-§5.3, §6.2.
begin;
select plan(51);

select tests.seed_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. remove_guardian (US3-1, US3-7, FR-021, FR-025)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','alice'))$$), 'SM002', '[US3-7, FR-014] a non-managing guardian cannot remove the managing guardian: SM002');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','bob'))$$), 'SM002', '[US3-7] ... nor himself through remove');
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','bob'))$$), 'SM001', '[FR-028] an outsider gets SM001');
select tests.authenticate_as_adult('gus');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','bob'))$$), 'SM001', '[FR-021] a removed guardian gets SM001');
select is(tests.err_as('anon', $$select app.remove_guardian(gen_random_uuid())$$), '42501', '[FR-028] anon cannot execute');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.remove_guardian(gen_random_uuid())$$), 'SM001', '[FR-028] an unknown guardianship id is SM001');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','alice'))$$), 'SM015', '[US3-6, §6.2] the managing guardian cannot remove themselves: SM015');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C2','alice'))$$), 'SM015', '[US3-6] the only guardian cannot remove themselves: SM015');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','gus','removed'))$$), 'SM015', '[§6.2] an already removed guardianship is not an eligible target');

-- with three guardians: Alice (managing), Bob, Olga
select tests.err($$select tests.add_guardian('C1', 'alice', 'olga', 'mother')$$);
select tests.authenticate_as_adult('bob');
select is(tests.q($$select count(*) from app.child$$), '1', '[SC-003] before the removal Bob sees C1');
select tests.mark();
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1','bob'))$$), 'none', '[US3-1] the managing guardian removes Bob');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$),
  tests.srt('bob:guardian_removed:subject', 'olga:guardian_removed:guardian'),
  '[US3-1, FR-024] Bob is told; every remaining guardian except the actor is notified');
select is(tests.qrows($$select (params ->> 'actorName') || '/' || (params ->> 'childFirstName') || '/' || coalesce(params ->> 'subjectName', '-') from tests.new_notices() where audience = 'subject'$$),
  'Alice Adams/C1/-', '[FR-025] the removed guardian''s notice carries who removed them and the child name snapshot');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || (ended_by_adult_id = tests.uid('alice'))::text || '/' || (ended_at is not null)::text || '/' || is_managing::text
                      from app.guardianship where id = tests.gship_id('C1','bob','removed')$$), 'removed/true/true/false',
  '[FR-025] removed, by Alice, with an end time');
select tests.authenticate_as_adult('bob');
select is(tests.q($$select count(*) from app.child$$) || '/' || tests.q($$select count(*) from app.child_sensitive$$) || '/' || tests.q($$select count(*) from app.guardianship$$)
          || '/' || tests.q($$select count(*) from app.guardian_invite$$) || '/' || tests.q($$select count(*) from audit.entry$$),
  '0/0/0/0/0', '[FR-021, SC-003] on the very same session Bob now sees nothing of C1: child, DOB, guardians, invites, activity');
select is(tests.q($$select authz.current_adult_id() = tests.uid('bob')$$) || '/' || tests.q($$select authz.is_active_guardian(tests.child_id('C1'))$$), 'true/false',
  '[SC-003] his session is still valid; he is simply not a guardian of C1 any more');
select is(tests.err($$select app.update_child(tests.child_id('C1'), '{"firstName":"No"}'::jsonb)$$), 'SM001', '[SC-003] writes are refused at once');
select is(tests.q($$select count(*) from app.notice where kind = 'guardian_removed' and audience = 'subject' and params ->> 'actorName' = 'Alice Adams'$$), '1',
  '[FR-025, US3-2] the removal notice stays readable after access is gone');
select is(tests.q($$select count(*) from app.child where id = tests.child_id('C2')$$), '0', '[SC-004] Bob still sees nothing of C2');

-- ---------------------------------------------------------------------------------------------------------
-- 2. leave_child (US3-4, US3-5, US3-6)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.leave_child(tests.child_id('C1'))$$), 'SM004', '[US3-5] the managing guardian must hand off first: SM004');
select is(tests.err($$select app.leave_child(tests.child_id('C2'))$$), 'SM005', '[US3-6] the only guardian cannot leave: SM005');
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.leave_child(tests.child_id('C2'))$$), 'SM001', '[FR-028] an outsider gets SM001');
select tests.authenticate_as_adult('gus');
select is(tests.err($$select app.leave_child(tests.child_id('C1'))$$), 'SM001', '[FR-021] an already removed guardian gets SM001');
select tests.authenticate_as_adult('evan');
select is(tests.err($$select app.leave_child(tests.child_id('C3'))$$), 'SM001', '[FR-018] an invitee with a pending invite has nothing to leave');
select is(tests.err_as('anon', $$select app.leave_child(gen_random_uuid())$$), '42501', '[FR-028] anon cannot execute');
select tests.mark();
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.leave_child(tests.child_id('C1'))$$), 'none', '[US3-4] a non-managing guardian leaves');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$), 'alice:guardian_left:guardian',
  '[US3-4, FR-024] the remaining guardians are notified');
select is(tests.q($$select count(*) from app.child where first_name = 'C1'$$), '0', '[US3-4] Olga loses access to C1');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || (ended_at is not null)::text from app.guardianship where id = tests.gship_id('C1','olga','left')$$), 'left/true',
  '[US3-4] status left');

-- ---------------------------------------------------------------------------------------------------------
-- 3. hand_off_managing (US3-3, FR-022)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.add_guardian('C1', 'alice', 'bob', 'father', 'bob2')$$);
select tests.err($$select tests.add_guardian('C1', 'alice', 'olga', 'mother', 'olga2')$$);
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','bob'))$$), 'SM002', '[US3-7] a non-managing guardian cannot hand off to himself');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','olga'))$$), 'SM002', '[US3-7] ... nor to another guardian');
select tests.authenticate_as_adult('gus');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','bob'))$$), 'SM001', '[FR-021] a removed guardian gets SM001');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','alice'))$$), 'SM015', '[§6.2] the target must be a non-managing guardian: not oneself');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','gus','removed'))$$), 'SM015', '[§6.2] ... not a removed guardianship');
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C2','alice'))$$), 'SM015', '[§6.2] ... not a guardianship of another child');
select tests.mark();
select is(tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','bob'))$$), 'none', '[US3-3] the managing guardian hands off to Bob');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$),
  tests.srt('bob:managing_handed_off:subject', 'olga:managing_handed_off:guardian'),
  '[US3-3, FR-024] the new managing guardian and the other guardians are notified; the actor is not');
select tests.become_owner();
select is(tests.q($$select string_agg(a.first_name || ':' || g.is_managing::text, ',' order by a.first_name)
                      from app.guardianship g join app.adult a on a.id = g.adult_id where g.child_id = tests.child_id('C1') and g.status = 'active'$$),
  'Alice:false,Bob:true,Olga:false', '[FR-013, FR-022] exactly one managing guardian, effective at once');
select is(tests.q($$select (managing_since is not null)::text from app.guardianship where id = tests.gship_id('C1','bob')$$), 'true', '[§3.5] managing_since is set');
select tests.authenticate_as_adult('alice');
select is(tests.q($$select count(*) from app.child where first_name = 'C1'$$), '1', '[US3-3] the previous managing guardian keeps access');
select is(tests.err($$select app.update_child(tests.child_id('C1'), '{"firstName":"C1y"}'::jsonb)$$), 'none', '[US3-3, FR-019] ... including edits');
select is(tests.err($$select app.create_invite(tests.child_id('C1y'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM002', '[US3-3] ... but without the management controls');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1y','olga'))$$), 'SM002', '[US3-3] ... nor can she remove guardians');
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.create_invite(tests.child_id('C1y'), 'bobinv', 'other', 'email', 'x@invite.example.test', tests.token_hash('bobinv'))$$), 'none', '[US3-3] the new managing guardian can invite');
select is(tests.err($$select app.remove_guardian(tests.gship_id('C1y','olga'))$$), 'none', '[US3-3] ... and remove');

-- the old managing guardian can now leave (US3-5 resolved)
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.leave_child(tests.child_id('C1y'))$$), 'none', '[US3-5] after the hand-off the former managing guardian can leave');
select tests.become_owner();
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_id('C1y') and is_managing and status = 'active'$$), '1',
  '[FR-013] still exactly one managing guardian');

-- re-invite after removal creates a new guardianship row (Assumptions)
select tests.err($$select tests.add_guardian('C1y', 'bob', 'olga', 'mother', 'olga3')$$);
select tests.become_owner();  -- count history rows without RLS (removed/left rows are hidden from guardians)
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_id('C1y') and adult_id = tests.uid('olga')$$), '3',
  '[Assumptions] a removed guardian can be re-invited: the history rows stay (left, removed) and a third row starts');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Handoff inside a pending invite and audit-visible state in activity
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('bob');
select is(tests.q($$select count(*) from audit.entry where child_id = tests.child_id('C1y') and action = 'guardian.removed'$$), '3',
  '[FR-026, FR-027] all three removals (Gus in the seed, Bob by Alice, Olga by Bob) are visible in the child''s activity to the current guardians');
select is(tests.q($$select string_agg(distinct action, ',' order by action) from audit.entry where child_id = tests.child_id('C1y')
                       and action in ('guardian.managing_handed_off','guardian.left','guardian.removed')$$),
  'guardian.left,guardian.managing_handed_off,guardian.removed', '[FR-026] hand-off, leave and removal each wrote their entry');
select is(tests.q($$select count(*) from app.child where first_name = 'C2'$$), '0', '[SC-004] Bob never sees C2');

select * from finish();
rollback;
