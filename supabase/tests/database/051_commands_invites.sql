-- 051_commands_invites.sql  (T050, tests-first; FR-014..FR-018, FR-020, FR-023, US2-1..US2-8, edge cases SI-3..SI-5)
-- (025: accepting an invite grants access at once; only the invited email address can look up, accept or decline.)
-- Every invite command as the personas that matter, SM codes, notices and outbox rows (data-model §3.13, §5.5, §6.2).
-- Ambiguity flagged in the report: §3.13 says invite_accepted goes to "other guardians"; here that is read as
-- "active guardians other than the managing guardian (who gets acceptance_awaiting_confirmation) and the actor".
-- Where the spec leaves the SQLSTATE open (no profile, wrong-state reads) the test accepts the listed alternatives.
begin;
select plan(83);

select tests.seed_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. create_invite (US2-1, FR-015, FR-016, FR-023)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('alice');
select tests.mark();
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'hank', 'grandparent', 'email', '  Olga@PgTap.Example.TEST ', tests.token_hash('hank'))$$), 'none',
  '[US2-1] the managing guardian creates an invite');
select is(tests.q($$select status::text || '/' || relationship::text || '/' || (expires_at = created_at + interval '7 days')::text
                      from app.guardian_invite where id = tests.invite_id('hank')$$), 'pending/grandparent/true',
  '[FR-016] the invite is pending and expires 7 days after creation');
select is(tests.q($$select contact_kind::text || '/' || contact_value from app.guardian_invite_contact where invite_id = tests.invite_id('hank')$$),
  'email/olga@pgtap.example.test', '[FR-015] the contact is kept, trimmed and lower-cased');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$), 'bob:invite_sent:guardian',
  '[FR-024] invite_sent goes to the other guardians (Bob), not the actor');
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox()$$), 'bob:pending', '[FR-024] one pending push for Bob''s registration');
select is(tests.qrows($$select (params::text ~ 'olga@')::text from tests.new_notices()$$), 'false', '[FR-029, §3.8] the notice never carries the contact');
select tests.authenticate_as_adult('bob');
select is(tests.q($$select invitee_name || '/' || effective_status::text from app.guardian_invite_v where id = tests.invite_id('hank')$$), 'hank/pending',
  '[US2-1, US2-10] every guardian sees "Invited, pending" in the guardian list');
select is(tests.q($$select count(*) from app.guardian_invite_contact$$), '0', '[FR-020] a non-managing guardian never sees the invite contact');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM002',
  '[FR-014, US3-7] a non-managing guardian cannot invite: SM002');
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM001',
  '[FR-028] an outsider gets SM001, which does not reveal that C1 exists');
select tests.authenticate_as_adult('gus');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM001',
  '[FR-021] a removed guardian gets SM001');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'not-an-email', tests.token_hash('x'))$$), 'SM009', '[FR-015] a malformed email contact is refused');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'phone', '555', tests.token_hash('x'))$$), 'SM009', '[FR-015, 025] a phone contact is refused: invites are email only');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), '  ', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), 'SM009', '[FR-015] a blank invitee name is refused');
select is(tests.err($$select app.create_invite(tests.child_id('C1'), 'dupe', 'other', 'email', 'x@invite.example.test', tests.token_hash('hank'))$$), '23505',
  '[FR-016] a token hash is unique');
select is(tests.err_as('anon', $$select app.create_invite(gen_random_uuid(), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$), '42501', '[FR-028] anon cannot execute');
select is(tests.err_as('nina', $$select app.create_invite(tests.child_id('C1'), 'x', 'other', 'email', 'x@invite.example.test', tests.token_hash('x'))$$) in ('SM008','SM001'), true,
  '[API: profile gate] no profile: SM008 (or SM001)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. lookup_invite (FR-016, FR-017, US2-2, US2-6; 025 FR-003, FR-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.lookup_invite(bytea)'::regprocedure)$$),
  'TABLE(state text, invite_id uuid, inviter_first_name text, child_first_name text, relationship app.relationship, masked_email text)',
  '[FR-017, 025] lookup returns the inviter first name, child first name, relationship and a masked address, and nothing else about the child');
select tests.authenticate_as_adult('olga');
select is(tests.q($$select state || '/' || inviter_first_name || '/' || child_first_name || '/' || relationship::text from app.lookup_invite(tests.token_hash('hank'))$$),
  'valid/Alice/C1/grandparent', '[US2-2, FR-017] a signed-in adult sees who invited them, the child''s first name and the relationship');
select is(tests.q($$select (invite_id = tests.invite_id('hank'))::text from app.lookup_invite(tests.token_hash('hank'))$$), 'true', '[US2-3] lookup returns the invite id');
select is(tests.q($$select state || '/' || coalesce(inviter_first_name, '-') || '/' || coalesce(child_first_name, '-') || '/' || coalesce(invite_id::text, '-')
                      from app.lookup_invite(tests.token_hash('no-such-token'))$$), 'invalid/-/-/-',
  '[FR-016] an unknown token is "invalid" and reveals nothing');
select tests.authenticate_as_adult('bob');
select is(tests.q($$select state || '/' || coalesce(masked_email, '-') || '/' || coalesce(inviter_first_name, '-') || '/' || coalesce(child_first_name, '-') || '/' || coalesce(invite_id::text, '-')
                      from app.lookup_invite(tests.token_hash('hank'))$$), 'wrong_address/o' || repeat(chr(8226), 3) || '@pgtap.example.test/-/-/-',
  '[025, FR-004, SC-002] another address gets wrong_address and the masked address only: no inviter, child or invite id');
select tests.err($$select tests.make_invite('C1', 'alice', 'bobinv', 'other', 'email', 'bob@pgtap.example.test')$$);
select tests.authenticate_as_adult('bob');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('bobinv'))$$), 'already_guardian', '[Edge: already a guardian] the lookup says so');
select is(tests.q($$select coalesce(child_first_name, '-') from app.lookup_invite(tests.token_hash('bobinv'))$$), '-', '[FR-016] ... and reveals no child details');
select is(tests.err_as('nina', $$select * from app.lookup_invite(tests.token_hash('hank'))$$) in ('SM008','SM001'), true, '[API: profile gate] lookup needs a profile');
select is(tests.err_as('anon', $$select * from app.lookup_invite(tests.token_hash('hank'))$$), '42501', '[FR-016] anon cannot look links up');
select tests.authenticate_as_adult('alice');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('hank'))$$), 'own_invite', '[lookup] the inviter sees own_invite');

-- ---------------------------------------------------------------------------------------------------------
-- 3. reshare_invite (US2-8 / SI-3)
-- ---------------------------------------------------------------------------------------------------------
select tests.become_owner();
select tests.err($$update app.guardian_invite set expires_at = now() + interval '1 day' where id = tests.invite_id('hank')$$);
select tests.mark();
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.reshare_invite(tests.invite_id('hank'), tests.token_hash('hank-new'))$$), 'none', '[US2-8] Share again rotates the link');
select is(tests.q($$select (expires_at = now() + interval '7 days')::text from app.guardian_invite where id = tests.invite_id('hank')$$), 'true',
  '[US2-8] the 7 days start again');
select is(tests.qrows($$select recipient from tests.new_notices()$$), '<none>', '[data-model §3.13] a reshare notifies nobody');
select tests.authenticate_as_adult('olga');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('hank'))$$), 'invalid', '[US2-8] the old link stops working');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('hank-new'))$$), 'valid', '[US2-8] the new link works');
select is(tests.err($$select app.reshare_invite(tests.invite_id('hank'), tests.token_hash('x'))$$), 'SM001', '[FR-028] an outsider cannot reshare');
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.reshare_invite(tests.invite_id('hank'), tests.token_hash('x'))$$), 'SM002', '[FR-014] a non-managing guardian cannot reshare');

-- ---------------------------------------------------------------------------------------------------------
-- 4. revoke_invite (US2-7 / SI-4)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.make_invite('C1', 'alice', 'rex')$$);
select tests.mark();
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.revoke_invite(tests.invite_id('rex'))$$), 'SM002', '[FR-014] a non-managing guardian cannot revoke');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.revoke_invite(tests.invite_id('rex'))$$), 'none', '[US2-7] the managing guardian revokes a pending invite');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$), 'bob:invite_revoked:guardian',
  '[US2-7, FR-024] the other guardians are notified of the revocation');
select tests.authenticate_as_adult('olga');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('rex'))$$), 'invalid', '[US2-7] a revoked link stops working at once');
select is(tests.err($$select app.accept_invite(tests.token_hash('rex'))$$), 'SM007', '[US2-6] accepting a revoked invite raises SM007');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.revoke_invite(tests.invite_id('rex'))$$), 'SM007', '[US2-6] revoking twice raises SM007');

-- ---------------------------------------------------------------------------------------------------------
-- 5. accept_invite (US2-3, FR-018, Edge cases; 025: access at once, only the invited address)
-- ---------------------------------------------------------------------------------------------------------
-- the wrong address: nothing is written and the invite stays open (FR-004)
select tests.err($$select tests.make_invite('C1', 'alice', 'wrong1', 'other', 'email', 'evan@pgtap.example.test')$$);
select tests.mark();
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.accept_invite(tests.token_hash('wrong1'))$$), 'SM058', '[025, FR-003] accepting with another address raises SM058');
select is(tests.err($$select app.decline_invite(tests.token_hash('wrong1'))$$), 'SM058', '[025, FR-003] ... and so does declining');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || (accepted_by_adult_id is null)::text || '/' || (closed_by_adult_id is null)::text from app.guardian_invite where id = tests.invite_id('wrong1')$$),
  'pending/true/true', '[025, FR-004] the invite is still pending and unused');
select is(tests.qrows($$select recipient from tests.new_notices()$$), '<none>', '[025, FR-004] a refused accept or decline notifies nobody');

-- olga already has her own copy of the child: the duplicate check names it
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.create_child('C1', 'Alpha', null, ((now() at time zone 'utc')::date - 3650))$$), 'none', '[Edge: duplicate child] Olga adds her own copy of the same child');
select tests.mark();
select is(tests.q($$select state || '/' || (child_id = tests.child_id('C1'))::text from app.accept_invite(tests.token_hash('hank-new'))$$), 'guardian/true',
  '[US2-3, 025] accepting returns guardian and the child');
select is(tests.q($$select count(*) from app.guardianship g join app.child c on c.id = g.child_id where c.id = tests.child_id('C1') and g.status = 'active'$$), '3',
  '[FR-019, 025] Olga sees the guardian list of C1 at once: Alice, Bob and Olga');
select tests.become_owner();
select is(tests.q($$select g.relationship::text || '/' || g.is_managing::text || '/' || g.status::text || '/' || (g.source_invite_id = tests.invite_id('hank'))::text
                      from app.guardianship g where g.child_id = tests.child_id('C1') and g.adult_id = tests.uid('olga')$$),
  'grandparent/false/active/true', '[US2-3, FR-019] a non-managing active guardian with the invite''s relationship and the source invite');
select is(tests.q($$select status::text || '/' || (accepted_by_adult_id = tests.uid('olga'))::text || '/' || (decided_at = accepted_at)::text || '/'
                      || (acceptance_expires_at is null and decided_by_adult_id is null)::text
                      from app.guardian_invite where id = tests.invite_id('hank')$$), 'confirmed/true/true/true',
  '[FR-018, 025] confirmed in one step: accepter recorded, decided_at = accepted_at, no decider, no acceptance window');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where kind <> 'possible_duplicate_child'$$),
  tests.srt('olga:acceptance_confirmed:subject', 'alice:acceptance_confirmed:guardian', 'bob:acceptance_confirmed:guardian'),
  '[FR-024, FR-008, 025] the new guardian and every other guardian, the managing one included, are told');
select is(tests.qrows($$select recipient from tests.new_notices() where kind = 'possible_duplicate_child'$$), 'olga',
  '[Edge: duplicate child, SI-5] the new guardian is told of a possible duplicate');
select is(tests.qrows($$select (params::text ~* '(dateOfBirth|date_of_birth|email|phone|token|contact)')::text from tests.new_notices()$$), 'false,false,false,false',
  '[§3.8] none of the four new notices carries a denied key');
select is(tests.q($$select count(*) from audit.entry where invite_id = tests.invite_id('hank') and action in ('invite.accepted', 'invite.confirmed')$$) || '/'
          || tests.q($$select count(*) from audit.entry where invite_id = tests.invite_id('hank') and action = 'invite.confirmed' and actor_adult_id = tests.uid('olga') and subject_adult_id = tests.uid('olga')$$), '1/1',
  '[SC-004, 025] one audit entry for the acceptance, with the accepter as actor and subject');
select tests.authenticate_as_adult('olga');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('hank-new'))$$), 'invalid', '[FR-016] the used link is invalid for everyone, including the accepter');
select is(tests.err($$select app.accept_invite(tests.token_hash('hank-new'))$$), 'SM007', '[US2-6] a used link cannot be accepted again');

-- own invite and already guardian
select tests.authenticate_as_adult('bob');
select tests.mark();
select is(tests.q($$select state || '/' || coalesce(child_id::text, '-') from app.accept_invite(tests.token_hash('bobinv'))$$), 'already_guardian/-', '[Edge: already a guardian] accept returns already_guardian');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || close_reason || '/' || (closed_by_adult_id = tests.uid('bob'))::text from app.guardian_invite where id = tests.invite_id('bobinv')$$),
  'revoked/already_guardian/true', '[§5.5] the invite closes as revoked with close_reason already_guardian');
select is(tests.qrows($$select recipient from tests.new_notices()$$), '<none>', '[§3.13] invite.closed_already_guardian notifies nobody');
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_id('C1') and status = 'active'$$), '3', '[Edge] no guardianship was added');
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.accept_invite(tests.token_hash('bobinv'))$$), 'SM007', '[US2-6] the closed invite is dead');
select is(tests.err_as('anon', $$select app.accept_invite(tests.token_hash('x'))$$), '42501', '[FR-028] anon cannot accept');

-- household 2: Fay holds a pending invite for C3 and joins at once when she accepts
select tests.mark();
select tests.authenticate_as_adult('fay');
select is(tests.q($$select state from app.accept_invite(tests.token_hash('fay'))$$), 'guardian', '[US2-3, 025] Fay accepts and is a guardian of C3 at once');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$),
  tests.srt('fay:acceptance_confirmed:subject', 'dana:acceptance_confirmed:guardian'),
  '[FR-024, FR-008, 025] Fay and the managing guardian (C3 has no other) are told');
select tests.become_owner();
select is(tests.q($$select count(*) from app.guardianship where adult_id = tests.uid('fay') and status = 'active'$$), '1', '[US2-3] Fay holds a guardianship');
select tests.authenticate_as_adult('fay');
select is(tests.err($$select app.accept_invite(tests.token_hash('fay'))$$), 'SM007', '[US2-6] Fay cannot accept again');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Duplicate check, decline, expiry, handoff before acceptance
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('evan');
select tests.err($$select app.create_child('C3', 'Beta', null, current_date - 4001)$$);
select tests.mark();
select tests.authenticate_as_adult('evan');
select is(tests.q($$select state from app.accept_invite(tests.token_hash('evan'))$$), 'guardian', '[US2-3, 025] Evan accepts at once');
select is(tests.qrows($$select recipient from tests.new_notices() where kind = 'possible_duplicate_child'$$), '<none>',
  '[Edge: duplicate child] same names but a different date of birth is not reported');

select tests.err($$select tests.make_invite('C2', 'alice', 'dee', 'other', 'email', 'olga@pgtap.example.test')$$);
select tests.authenticate_as_adult('alice');
select tests.mark();
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.decline_invite(tests.token_hash('dee'))$$), 'none', '[US2-5] the invitee declines');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$), 'alice:invite_declined:guardian',
  '[US2-5, FR-024] all active guardians (here only Alice) are notified');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || (closed_by_adult_id = tests.uid('olga'))::text from app.guardian_invite where id = tests.invite_id('dee')$$), 'declined/true', '[US2-5] declined, closed by Olga');
select tests.authenticate_as_adult('olga');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('dee'))$$), 'invalid', '[US2-6] a declined link is invalid');
select is(tests.err($$select app.decline_invite(tests.token_hash('dee'))$$), 'SM007', '[US2-6] declining twice raises SM007');
select is(tests.err($$select app.decline_invite(tests.token_hash('never-issued'))$$), 'SM007', '[FR-016] declining an unknown token raises SM007');
select tests.authenticate_as_adult('alice');
select is(tests.err($$select app.decline_invite(tests.token_hash('wrong1'))$$), 'SM010', '[025] the inviter cannot decline their own invite: SM010');

-- expiry (lazy, by time): an invite past its 7 days
select tests.err($$select tests.make_invite('C2', 'alice', 'old')$$);
select tests.become_owner();
select tests.err($$update app.guardian_invite set expires_at = now() - interval '1 second' where id = tests.invite_id('old')$$);
select tests.authenticate_as_adult('evan');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('old'))$$), 'invalid', '[US2-6, FR-016] an invite older than 7 days is invalid');
select is(tests.err($$select app.accept_invite(tests.token_hash('old'))$$), 'SM007', '[US2-6] ... and cannot be accepted');
select tests.authenticate_as_adult('alice');
select is(tests.q($$select effective_status::text from app.guardian_invite_v where id = tests.invite_id('old')$$), 'expired', '[US2-6, §3.6] a pending invite past its expiry reads as expired');
select is(tests.err($$select app.revoke_invite(tests.invite_id('old'))$$), 'SM007', '[US2-6] an expired invite cannot be revoked');
select is(tests.err($$select app.reshare_invite(tests.invite_id('old'), tests.token_hash('old-new'))$$), 'SM007', '[US2-8] an expired invite cannot be reshared');

-- inviter hands off before the invite is accepted (Edge): pending invites stay valid; every guardian but the accepter is told
select tests.err($$select tests.make_invite('C1', 'alice', 'hand', 'other', 'email', 'evan@pgtap.example.test')$$);
select tests.authenticate_as_adult('alice');
select tests.err($$select app.hand_off_managing(tests.child_id('C1'), tests.gship_id('C1','bob'))$$);
select tests.err($$select app.leave_child(tests.child_id('C1'))$$);
select tests.authenticate_as_adult('alice');
select is(tests.q($$select state from app.lookup_invite(tests.token_hash('hand'))$$), 'own_invite', '[lookup] the inviter, no longer a guardian, sees own_invite');
select is(tests.err($$select app.accept_invite(tests.token_hash('hand'))$$), 'SM010', '[FR-018] accepting your own invite raises SM010');
select tests.authenticate_as_adult('evan');
select tests.mark();
select is(tests.q($$select state from app.accept_invite(tests.token_hash('hand'))$$), 'guardian', '[Edge: inviter handed off] the invite is still valid and Evan joins at once');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where kind = 'acceptance_confirmed' and audience = 'guardian'$$),
  tests.srt('bob:acceptance_confirmed:guardian', 'olga:acceptance_confirmed:guardian'),
  '[FR-008, Edge] the current guardians, the new managing guardian (Bob) included, are told');

select * from finish();
rollback;
