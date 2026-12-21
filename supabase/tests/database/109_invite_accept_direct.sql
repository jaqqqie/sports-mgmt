-- 109_invite_accept_direct.sql  (025 T001, tests-first; FR-001..FR-006, FR-009, FR-010, FR-012, SC-002, SC-004; US1-AS1..AS6, US2-AS1..AS7)
-- Accepting an invite takes effect at once, and only the invited address can look up, accept or decline it. Guardian invites, org invites an
-- admin sends (co-admin, office role, team role), operator first-admin invites and league admin invites. Source of every expected value:
-- specs/025-invite-accept-no-approval/{spec.md, contracts/api.md, data-model.md, research.md}; sections are cited as "contracts §n" etc.
--
-- World: tests.seed_invites_025() (helpers in supabase/tests/database/00001_helpers.sql). Every persona signs in
-- as <name>@pgtap.example.test. Hand counts are shown next to the check that uses them.
--
-- Order of refusals in every accept and decline (contracts §1): unknown / not effectively pending SM007 -> own invite SM010 -> no email SM059
-- -> wrong address SM058 -> role retired SM007 -> the function's own closures. Lookup states (contracts §1): invalid, own_invite, no_email,
-- wrong_address, already_*, valid.
begin;
select plan(194);

select tests.seed_invites_025_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- A. The interface itself (contracts §1) and the two internal helpers (data-model §4.1, research R3 and R13)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.world_ok(), 'true', 'machinery: the 025 world is seeded (Kit has gwen and nell, Lions has ana and cal)');
select is(tests.q($$select pg_get_function_result('app.lookup_invite(bytea)'::regprocedure)$$),
  'TABLE(state text, invite_id uuid, inviter_first_name text, child_first_name text, relationship app.relationship, masked_email text)',
  '[contracts §1] lookup_invite returns the new masked_email column');
select is(tests.q($$select pg_get_function_result('app.accept_invite(bytea)'::regprocedure)$$), 'TABLE(state text, child_id uuid)',
  '[contracts §1] accept_invite returns (state, child_id)');
select is(tests.q($$select pg_get_function_result('app.accept_admin_invite(bytea)'::regprocedure)$$),
  'TABLE(state text, team_id uuid, "position" app.team_position, position_label text, head_taken boolean, no_team boolean)',
  '[contracts §1] accept_admin_invite returns the place given, head_taken and no_team');
select is(tests.q($$select pg_get_function_result('app.lookup_admin_invite(bytea)'::regprocedure) ~ 'masked_email text'
                           and pg_get_function_result('app.lookup_admin_invite(bytea)'::regprocedure) !~ 'needs_confirmation'$$), 'true',
  '[contracts §1] lookup_admin_invite has masked_email and no needs_confirmation column');
select is(tests.q($$select pg_get_function_result('app.lookup_league_invite(bytea)'::regprocedure) ~ 'masked_email text'$$), 'true',
  '[contracts §1] lookup_league_invite has masked_email');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace
                      and proname in ('get_acceptance', 'confirm_acceptance', 'reject_acceptance', 'get_admin_acceptance', 'confirm_admin_acceptance',
                                      'reject_admin_acceptance', 'admin_invite_awaiting_for_me', 'my_guardian_confirmations')$$), '0',
  '[FR-007, data-model §4.5] the confirm, reject and acceptance-read functions are gone');
select is(tests.q($$select count(*) from unnest(array['authenticated', 'anon', 'service_role', 'api_service', 'sm_operator']) r,
                         unnest(array['app.invite_address_state(app.contact_kind, text, uuid)', 'app.mask_email(text)',
                                      'app.close_waiting_acceptances()']) f
                     where has_function_privilege(r, f, 'execute')$$), '0',
  '[contracts §1] the internal helpers have no grant to any client role (5 roles x 3 functions = 0 grants)');
select is(tests.q($$select count(*) from unnest(array['app.lookup_invite(bytea)', 'app.accept_invite(bytea)', 'app.decline_invite(bytea)',
                         'app.lookup_admin_invite(bytea)', 'app.accept_admin_invite(bytea)', 'app.decline_admin_invite(bytea)',
                         'app.lookup_league_invite(bytea)', 'app.accept_league_invite(bytea)', 'app.decline_league_invite(bytea)']) f
                     where has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')$$), '9',
  '[contracts §1] the nine invitee functions are granted to authenticated and not to anon (9)');
select is(tests.err_as('anon', $$select * from app.accept_invite(tests.token_hash('gran'))$$), '42501', '[contracts §1] anon cannot accept a guardian invite');
select is(tests.err_as('noprof', $$select * from app.accept_invite(tests.token_hash('gran'))$$), 'SM008',
  '[contracts §1] a sign-in without a profile is refused first: SM008');

select is(tests.q($$select app.mask_email('  Gran@Example.COM ')$$), tests.masked025('g', 'example.com'),
  '[research R3] the mask keeps the first character and the whole domain, trimmed and lower-cased: g•••@example.com');
select is(tests.q($$select app.mask_email('a@b.co')$$), tests.masked025('a', 'b.co'), '[research R3] a one-letter local part still gets three bullets: a•••@b.co');
select is(tests.q($$select app.invite_address_state('email', 'gran@pgtap.example.test', tests.uid('gran'))$$), 'match', '[R1] the invited address of this person: match');
select is(tests.q($$select app.invite_address_state('email', '  GRAN@PgTap.Example.TEST ', tests.uid('gran'))$$), 'match',
  '[FR-003, US1-AS5, R13] capital letters and surrounding spaces do not matter');
select is(tests.q($$select app.invite_address_state('email', 'gran@pgtap.example.test', tests.uid('stan'))$$), 'wrong_address', '[R1] another person: wrong_address');
select is(tests.q($$select app.invite_address_state('email', 'unc@pgtap.example.test', tests.uid('unc'))$$), 'wrong_address',
  '[R13] a sign-in whose address was never confirmed never matches, even its own address');
select is(tests.q($$select app.invite_address_state('email', 'gran@pgtap.example.test', gen_random_uuid())$$), 'wrong_address', '[R1] no such sign-in: wrong_address');
select is(tests.q($$select app.invite_address_state('phone', '+14155550123', tests.uid('gran'))$$), 'no_email', '[FR-006] a phone contact: no_email');
select is(tests.q($$select app.invite_address_state('email', null, tests.uid('gran'))$$), 'no_email', '[FR-006] a missing contact: no_email');

-- ---------------------------------------------------------------------------------------------------------
-- B. Guardian invite, wrong address (FR-003, FR-004, SC-002, US1-AS2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'gran', 'gran@pgtap.example.test', 'grandparent')$$), 'none',
  'machinery: gwen invites gran@pgtap.example.test as grandparent of Kit');
select is(tests.lookup_json('stan', 'guardian', 'gran'),
  jsonb_build_object('state', 'wrong_address', 'masked_email', tests.masked025('g', 'pgtap.example.test')),
  '[FR-004, SC-002, US1-AS2] another signed-in adult sees the state and the masked address and NOTHING else: no child, no inviter, no relationship, no invite id');
select is(tests.lookup_state('stan', 'guardian', 'gran'), 'wrong_address', '[US1-AS2] ... even though stan is a guardian of another child (Sol)');
select is(tests.err_as('stan', tests.accept_sql('guardian', 'gran')), 'SM058', '[FR-003, SC-002] accepting with the wrong address: SM058');
select is(tests.err_as('stan', tests.decline_sql('guardian', 'gran')), 'SM058', '[R9, FR-004] declining with the wrong address: SM058');
select is(tests.invite_status_of('guardian', 'gran'), 'pending', '[FR-004] the failed attempts did not use up or close the invite');
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_of('gwen', 'Kit') and adult_id = tests.uid('stan')$$), '0',
  '[SC-002] stan holds no guardianship of Kit');
select is(tests.q_as('stan', $$select count(*) from app.child where first_name = 'Kit'$$), '0', '[SC-002] and cannot read Kit through RLS');
select is(tests.q_as('gran', $$select count(*) from app.child where first_name = 'Kit'$$), '0', '[FR-001] gran cannot read Kit before accepting');
select is(tests.lookup_state('anon', 'guardian', 'gran'), 'ERROR:42501', '[contracts §1] anon cannot look an invite up');
select is(tests.lookup_state('stan', 'guardian', 'no-such-token'), 'invalid', '[contracts §1 state 1] an unknown token is invalid for everyone');

-- the right address looks the same invite up in full
select is(tests.q_as('gran', $$select state || '/' || inviter_first_name || '/' || child_first_name || '/' || relationship::text || '/' || (masked_email is null)::text
                                 from app.lookup_invite(tests.token_hash('gran'))$$), 'valid/Gwen/Kit/grandparent/true',
  '[US1-AS1, contracts §1 state 6] the invited address is told who invited it, the child and the relationship, and gets no masked address');

-- ---------------------------------------------------------------------------------------------------------
-- C. Guardian accept takes effect at once (FR-001, FR-008, FR-009, SC-004, US1-AS1, US1-AS3)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('gran', tests.accept_sql('guardian', 'gran')) r) s),
  '1/invite.confirmed', '[FR-009, SC-004, data-model §7] accepting writes exactly one audit entry: invite.confirmed');
select is(tests.invite_status_of('guardian', 'gran'), 'confirmed', '[FR-001, R4] the invite went pending -> confirmed in one step');
select is(tests.q($$select (accepted_by_adult_id = tests.uid('gran'))::text || '/' || (decided_by_adult_id is null)::text || '/' || (acceptance_expires_at is null)::text
                           || '/' || (accepted_at is not null and decided_at = accepted_at)::text
                      from app.guardian_invite where id = tests.invite_id('gran')$$), 'true/true/true/true',
  '[data-model §1 columns] accepted_by is the accepter; no one decided; no acceptance expiry; decided_at = accepted_at');
select is(tests.q($$select relationship::text || '/' || is_managing::text || '/' || (source_invite_id = tests.invite_id('gran'))::text
                      from app.guardianship where child_id = tests.child_of('gwen', 'Kit') and adult_id = tests.uid('gran') and status = 'active'$$),
  'grandparent/false/true', '[FR-001, data-model §1] an active, non-managing guardianship with the invited relationship, pointing at the invite');
select is(tests.q_as('gran', $$select first_name from app.child where first_name = 'Kit'$$), 'Kit', '[US1-AS1, SC-001] gran reads Kit through RLS at once, nobody else acting');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$),
  tests.srt('gran:acceptance_confirmed:subject', 'gwen:acceptance_confirmed:guardian', 'nell:acceptance_confirmed:guardian'),
  '[FR-008, SC-004, contracts §7] the accepter gets the subject notice; every other active guardian incl. the managing guardian gets one (gwen, nell = 2); no waiting notice, no duplicate-child notice');
select is(tests.q($$select (params ->> 'actorName') || '/' || (params ->> 'subjectName') || '/' || (params ->> 'relationship') || '/' || (params ->> 'childFirstName')
                      from tests.new_notices() where recipient = 'gwen'$$), 'Gran Test/Gran Test/grandparent/Kit',
  '[contracts §7] the params name the accepter as actor and subject, the relationship and the child (profile names are "<Name> Test")');
select is(tests.last_entry('invite.confirmed', $$(e.actor_adult_id = tests.uid('gran'))::text || '/' || (e.subject_adult_id = tests.uid('gran'))::text
                           || '/' || (e.invite_id = tests.invite_id('gran'))::text || '/' || (e.child_id = tests.child_of('gwen', 'Kit'))::text
                           || '/' || (e.before ->> 'status') || '/' || (e.after ->> 'status') || '/' || (e.after ->> 'role')$$),
  'true/true/true/true/pending/confirmed/guardian', '[FR-009, data-model §5.1 step 7] the entry records who accepted, which invite and child, and what it granted');
select is(tests.err_as('gran', tests.accept_sql('guardian', 'gran')), 'SM007', '[contracts §1] a used link cannot be accepted again: SM007');
select is(tests.lookup_state('stan', 'guardian', 'gran'), 'invalid', '[contracts §1 state 1] a used link is invalid for everyone, before the address is even compared');

-- US1-AS4 / FR-012: removal works as for any guardian
select is(tests.err_as('gwen', $$select app.remove_guardian(tests.gship_id('Kit', 'gran'))$$), 'none', '[FR-012, US1-AS4] the managing guardian removes the new guardian');

-- ---------------------------------------------------------------------------------------------------------
-- D. Guardian: case and spaces, unconfirmed address, legacy phone, own invite, already a guardian, decline, expired (FR-003, FR-006)
-- ---------------------------------------------------------------------------------------------------------
-- D1 address written with other capitals and spaces on BOTH sides (US1-AS5)
select tests.set_email('dot', ' Dot@PgTap.Example.TEST ');
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'dot', '  DOT@pgtap.example.test ', 'other')$$), 'none', 'machinery: an invite typed with capitals and spaces');
select is(tests.lookup_state('dot', 'guardian', 'dot'), 'valid', '[FR-003, US1-AS5] capitals and spaces on the sign-in and the typed address still match: lookup is valid');
select is(tests.q_as('dot', $$select state || '/' || (child_id = tests.child_of('gwen', 'Kit'))::text from app.accept_invite(tests.token_hash('dot'))$$), 'guardian/true',
  '[FR-001, contracts §1] accept answers guardian and the child id');

-- D2 a sign-in whose address was never confirmed
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'unc', 'unc@pgtap.example.test', 'other')$$), 'none', 'machinery: an invite for unc@pgtap.example.test');
select is(tests.lookup_state('unc', 'guardian', 'unc'), 'wrong_address', '[R13] an unconfirmed address cannot match: the lookup says wrong_address');
select is(tests.err_as('unc', tests.accept_sql('guardian', 'unc')), 'SM058', '[R13, FR-003] and accept answers SM058');
select is(tests.invite_status_of('guardian', 'unc') || '/' || tests.q($$select count(*) from app.guardianship where adult_id = tests.uid('unc')$$), 'pending/0',
  '[FR-004] the invite is untouched and unc holds nothing');
select tests.set_email('unc', 'unc@pgtap.example.test', true);
select is(tests.err_as('unc', tests.accept_sql('guardian', 'unc')), 'none', '[FR-003] once the address is confirmed the same invite is accepted');

-- D3 legacy phone invite (FR-006): the lookup answers no_email to everyone, accept and decline answer SM059, the invite stays
select is(tests.err($$select tests.to_phone_contact('guardian', tests.invite_to('Kit', 'gwen', 'phil', 'phil@pgtap.example.test', 'other'))$$), 'none',
  'machinery: a legacy phone invite for Kit exists (made as an email invite, its contact turned into a phone number)');
select is(tests.lookup_json('phil', 'guardian', 'phil'), jsonb_build_object('state', 'no_email'), '[FR-006] the lookup says no_email and nothing else');
select is(tests.lookup_state('stan', 'guardian', 'phil'), 'no_email', '[contracts §1 state 3 before 4] a stranger gets no_email too, not wrong_address');
select is(tests.err_as('phil', tests.accept_sql('guardian', 'phil')), 'SM059', '[FR-006] accept: SM059');
select is(tests.err_as('stan', tests.accept_sql('guardian', 'phil')), 'SM059', '[contracts §1 order] SM059 comes before SM058');
select is(tests.err_as('phil', tests.decline_sql('guardian', 'phil')), 'SM059', '[FR-006, R9] decline: SM059');
select is(tests.invite_status_of('guardian', 'phil') || '/' || tests.q($$select count(*) from app.guardianship where adult_id = tests.uid('phil')$$), 'pending/0',
  '[FR-006] nothing was granted and the invite is untouched');

-- D4 own invite
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'oi', 'oi@pgtap.example.test', 'other')$$), 'none', 'machinery: gwen makes an invite');
select is(tests.lookup_state('gwen', 'guardian', 'oi'), 'own_invite', '[contracts §1 state 2] the inviter opening her own link: own_invite');
select is(tests.err_as('gwen', tests.accept_sql('guardian', 'oi')) || '/' || tests.err_as('gwen', tests.decline_sql('guardian', 'oi')), 'SM010/SM010',
  '[contracts §1 order, spec "Accepting your own invite"] accept and decline by the inviter: SM010, before the address is compared');

-- D5 already a guardian: wrong address first, then the as-today close
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'nell2', 'nell@pgtap.example.test', 'other')$$), 'none', 'machinery: a second invite for nell, who is already a guardian');
select is(tests.lookup_state('stan', 'guardian', 'nell2'), 'wrong_address', '[contracts §1 state 4 before 5] another address learns nothing about who is a guardian');
select is(tests.lookup_state('nell', 'guardian', 'nell2'), 'already_guardian', '[contracts §1 state 5] the right address sees already_guardian');
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('nell', tests.accept_sql('guardian', 'nell2')) r) s),
  '1/invite.closed_already_guardian', '[contracts §1, data-model §7] accepting it closes it as today, with one entry that is not an acceptance');
select is(tests.q($$select status::text || '/' || close_reason from app.guardian_invite where id = tests.invite_id('nell2')$$), 'revoked/already_guardian',
  '[contracts §1] revoked, close_reason already_guardian');

-- D6 decline
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'rue', 'rue@pgtap.example.test', 'other')$$), 'none', 'machinery: an invite for rue');
select is(tests.err_as('stan', tests.decline_sql('guardian', 'rue')) || '/' || tests.invite_status_of('guardian', 'rue'), 'SM058/pending',
  '[FR-004, R9] a wrong-address decline is refused and the invite stays pending');
select is(tests.lookup_state('rue', 'guardian', 'rue'), 'valid', '[FR-004] ... so the right address still finds it usable');
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('rue', tests.decline_sql('guardian', 'rue')) r) s),
  '1/invite.declined', '[contracts §1] the right address declines: one entry, invite.declined');
select is(tests.invite_status_of('guardian', 'rue') || '/' || tests.err_as('rue', tests.accept_sql('guardian', 'rue')), 'declined/SM007', '[contracts §1] a declined invite is closed: SM007');

-- D7 expired: SM007 first, so a wrong address learns nothing either
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'old1', 'old1@pgtap.example.test', 'other')$$), 'none', 'machinery: an invite for old1');
select tests.become_owner();
update app.guardian_invite set expires_at = now() - interval '1 minute' where invitee_name = 'old1';
select is(tests.lookup_state('stan', 'guardian', 'old1') || '/' || tests.err_as('stan', tests.accept_sql('guardian', 'old1')), 'invalid/SM007',
  '[contracts §1 state 1 and order step 1] an expired link is invalid and SM007 for a wrong address too (the address is never compared)');

-- D8 US1-AS6: possible duplicate child, now at accept
select is(tests.err($$select tests.invite_to('Dup', 'gwen', 'dupe', 'dupe@pgtap.example.test', 'step_parent')$$), 'none',
  'machinery: gwen invites dupe, who already guards a child Dup Twin of the same birth date');
select tests.mark();
select is(tests.err_as('dupe', tests.accept_sql('guardian', 'dupe')), 'none', '[US1-AS6] dupe accepts');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices()$$),
  tests.srt('dupe:acceptance_confirmed:subject', 'dupe:possible_duplicate_child:guardian', 'gwen:acceptance_confirmed:guardian'),
  '[US1-AS6, contracts §7] the possible-duplicate notice goes to the accepter at accept (gwen is the only other guardian of her Dup)');
select is(tests.q($$select params ->> 'childFirstName' from tests.new_notices() where kind = 'possible_duplicate_child'$$), 'Dup', '[contracts §7] it names the child');

-- ---------------------------------------------------------------------------------------------------------
-- E. Guardian limit of 8: one unit moves from invite to guardian (net zero) (data-model §3)
-- ---------------------------------------------------------------------------------------------------------
-- Lim: gwen (1) + 7 open invites = 8 counted. Each accept turns one counted invite into one counted guardian: 8 stay 8.
select is((select string_agg(tests.err($$select tests.invite_to('Lim', 'gwen', 'lm$$ || n || $$', 'lm$$ || n || $$@pgtap.example.test', 'other')$$), ',' order by n) from generate_series(1, 7) n),
  'none,none,none,none,none,none,none', 'machinery: seven invites fit next to the managing guardian (1 + 7 = 8)');
select is((select string_agg(tests.err_as('lm' || n, tests.accept_sql('guardian', 'lm' || n)), ',' order by n) from generate_series(1, 7) n),
  'none,none,none,none,none,none,none', '[data-model §3, FR-001] all seven accept with no SM003: each accept is net zero at the limit of 8');
select is(tests.q($$select count(*) from app.guardianship where child_id = tests.child_of('gwen', 'Lim') and status = 'active'$$), '8', '[data-model §3] Lim now has 8 guardians (1 + 7)');

-- ---------------------------------------------------------------------------------------------------------
-- F. Org invites: co-admin, office role, team role (FR-002, FR-003, FR-004, FR-008, FR-009, FR-010, SC-002, SC-004; US2-AS1..AS6)
-- ---------------------------------------------------------------------------------------------------------
-- F0 wrong address on an org invite, from a stranger and from an admin of another org (two tenants)
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'reg1', 'reg1@pgtap.example.test', 'registrar')$$), 'none', 'machinery: ana invites reg1 as registrar');
select is(tests.lookup_json('stan', 'org', 'reg1'), jsonb_build_object('state', 'wrong_address', 'masked_email', tests.masked025('r', 'pgtap.example.test')),
  '[FR-004, SC-002, US2-AS2, spec "Settled at the plan gate"] another address sees no org name, role or inviter: only the masked address');
select is(tests.lookup_json('ben', 'org', 'reg1'), jsonb_build_object('state', 'wrong_address', 'masked_email', tests.masked025('r', 'pgtap.example.test')),
  '[SC-002] an admin of ANOTHER org (Tigers) sees the same and nothing of Lions');
select is(tests.err_as('stan', tests.accept_sql('org', 'reg1')) || '/' || tests.err_as('ben', tests.accept_sql('org', 'reg1')), 'SM058/SM058', '[FR-003] accept: SM058 for both');
select is(tests.err_as('stan', tests.decline_sql('org', 'reg1')) || '/' || tests.invite_status_of('org', 'reg1'), 'SM058/pending',
  '[R9, FR-004] decline: SM058, and the invite is still pending');
select is(tests.q($$select count(*) from app.membership where adult_id in (tests.uid('stan'), tests.uid('ben')) and organization_id = tests.org_id('Lions 025')$$), '0',
  '[SC-002] neither holds a Lions membership');
select is(tests.q_as('reg1', $$select count(*) from app.membership where adult_id = tests.uid('reg1') and organization_id = tests.org_id('Lions 025')$$), '0',
  '[FR-002] reg1 sees no membership of the org before accepting');
select is(tests.q_as('reg1', $$select state || '/' || role_key || '/' || org_name || '/' || role_needs_mfa::text || '/' || role_is_admin::text || '/' || (masked_email is null)::text
                                from app.lookup_admin_invite(tests.admin_token('reg1'))$$), 'valid/registrar/Lions 025/true/false/true',
  '[contracts §1 state 6] the invited address sees the org, the role (registrar needs the second step, is not an admin) and no masked address');

-- F1 office role: registrar (org-wide, non-admin) accepts at once
select tests.mark();
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('reg1', tests.accept_sql('org', 'reg1')) r) s),
  '1/admin_invite.confirmed', '[FR-009, SC-004] one entry: admin_invite.confirmed');
select is(tests.invite_status_of('org', 'reg1') || '/' || tests.q($$select (i.decided_by_adult_id is null)::text || '/' || (i.accepted_by_adult_id = tests.uid('reg1'))::text
                                                                   from app.admin_invite i where i.id = tests.admin_invite_id('reg1')$$),
  'confirmed/true/true', '[FR-002, R4] confirmed in one step, accepted by reg1, decided by no one');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('reg1') and organization_id = tests.org_id('Lions 025')
                      and role = 'registrar' and status = 'active' and source_invite_id = tests.admin_invite_id('reg1')$$), '1',
  '[FR-002] reg1 holds an active registrar membership pointing at the invite');
select is(tests.q_as('reg1', $$select count(*) from app.membership where adult_id = tests.uid('reg1') and organization_id = tests.org_id('Lions 025')$$), '1',
  '[US2-AS1, SC-001] reg1 reads her own new membership through RLS at once, nobody else acting');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('ana:admin_acceptance_confirmed:admin', 'cal:admin_acceptance_confirmed:admin', 'reg1:staff_confirmed:subject'),
  '[FR-008, US2-AS6, contracts §7] both admins (ana, cal = 2) get one notice; the accepter gets staff_confirmed; nothing says waiting');
select is(tests.q($$select (params ->> 'scope') || '/' || (params ->> 'needsMfa') || '/' || (params ->> 'roleLabel') || '/' || (params ->> 'orgName') || '/' || (params ->> 'isAdminRole')
                      from tests.new_admin_notices() where recipient = 'reg1'$$), 'org/true/Registrar/Lions 025/false',
  '[contracts §7] the org-role staff_confirmed params: scope org, needsMfa, role label, org name, isAdminRole false');

-- F2 team role, head coach on Alpha
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c1', 'c1@pgtap.example.test', 'coach', tests.uid('i25:team:alpha'), 'head')$$), 'none',
  'machinery: ana invites c1 as head coach of Alpha');
select is(tests.q_as('c1', $$select state || '/' || role_key || '/' || team_name || '/' || season_name || '/' || position_label from app.lookup_admin_invite(tests.admin_token('c1'))$$),
  'valid/coach/Alpha/Fall 025/Head coach', '[US2-AS1] the invited address sees role, team, season and place');
select is(tests.q_as('c1', $$select (count(*) > 0)::text from app.team_assignment where team_id = tests.uid('i25:team:alpha')$$), 'false', '[FR-002] c1 reads nothing of Alpha before accepting');
select tests.mark();
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('c1', tests.accept_sql('org', 'c1')) r) s),
  '1/admin_invite.confirmed', '[FR-009, SC-004] one entry: admin_invite.confirmed');
select is(tests.q($$select a.position::text || '/' || (a.source_invite_id = tests.admin_invite_id('c1'))::text from app.team_assignment a
                     where a.adult_id = tests.uid('c1') and a.team_id = tests.uid('i25:team:alpha') and a.status = 'active'$$), 'head/true',
  '[FR-002] c1 is the head coach of Alpha, the assignment pointing at the invite');
select is(tests.q_as('c1', $$select (count(*) > 0)::text from app.team_assignment where team_id = tests.uid('i25:team:alpha')$$), 'true', '[US2-AS1, SC-001] c1 reads Alpha''s staff at once (own_teams.read)');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('ana:admin_acceptance_confirmed:admin', 'cal:admin_acceptance_confirmed:admin', 'c1:staff_confirmed:subject'),
  '[FR-008, contracts §7] ana, cal and c1: exactly these three notices');
select is(tests.q($$select (params ->> 'teamName') || '/' || (params ->> 'seasonName') || '/' || (params ->> 'positionLabel') || '/' || coalesce(params ->> 'headTaken', '-')
                      from tests.new_admin_notices() where recipient = 'c1'$$), 'Alpha/Fall 025/Head coach/-',
  '[contracts §7] the subject notice names the place actually given, with no headTaken when the head place was free (the invite does not block its own place)');
select is(tests.q($$select (e.after #>> '{position,key}') || '/' || (e.after -> 'requestedPosition' is null)::text || '/' || (e.after ->> 'teamArchived') || '/' || (e.after ->> 'membershipReused')
                      from (select * from audit.entry where action = 'admin_invite.confirmed' order by id desc limit 1) e$$), 'head/true/false/false',
  '[data-model §5.2 step 7] the entry holds the place, no requestedPosition, teamArchived false, membershipReused false');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c1b', 'c1b@pgtap.example.test', 'coach', tests.uid('i25:team:alpha'), 'assistant')$$), 'none',
  'machinery: ana invites c1b as assistant of Alpha');
select is(tests.q_as('c1b', $$select state || '/' || (team_id = tests.uid('i25:team:alpha'))::text || '/' || "position"::text || '/' || position_label || '/' || head_taken::text || '/' || no_team::text
                              from app.accept_admin_invite(tests.admin_token('c1b'))$$), 'staff/true/assistant/Assistant/false/false',
  '[contracts §1 accept results] state staff, the team, the place and its label, head_taken false, no_team false');

-- F3 head place taken after the invite (FR-010, US2-AS3)
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c2', 'c2@pgtap.example.test', 'coach', tests.uid('i25:team:bravo'), 'head')$$), 'none',
  'machinery: ana invites c2 as head coach of Bravo (the place is free)');
select is(tests.err($$select tests.plant_head('Lions 025', tests.uid('i25:team:bravo'), 'hd')$$), 'none', 'machinery: hd takes the head place of Bravo behind the invite');
select tests.mark();
select is(tests.q_as('c2', $$select state || '/' || (team_id = tests.uid('i25:team:bravo'))::text || '/' || "position"::text || '/' || position_label || '/' || head_taken::text || '/' || no_team::text
                              from app.accept_admin_invite(tests.admin_token('c2'))$$), 'staff/true/assistant/Assistant/true/false',
  '[FR-010, US2-AS3, R8] the head place was taken: c2 joins as assistant and is told (head_taken true)');
select is(tests.q($$select a.position::text from app.team_assignment a where a.adult_id = tests.uid('c2') and a.team_id = tests.uid('i25:team:bravo') and a.status = 'active'$$),
  'assistant', '[FR-010] the assignment is an assistant place');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('i25:team:bravo') and position = 'head' and status = 'active'$$), '1',
  '[SC-007 of 006, FR-010] Bravo still has exactly one head (hd)');
select is(tests.q($$select (params ->> 'headTaken') || '/' || (params ->> 'positionLabel') from tests.new_admin_notices() where recipient = 'c2'$$), 'true/Assistant',
  '[contracts §7] c2''s notice says headTaken and the assistant place');
select is(tests.q($$select (params ->> 'headTaken') || '/' || (params ->> 'positionLabel') || '/' || (params ->> 'subjectName') from tests.new_admin_notices() where recipient = 'ana'$$),
  'true/Assistant/C2 Test', '[FR-008, contracts §7] the admins are told too, with the place actually given');
select is(tests.q($$select (e.after #>> '{requestedPosition,key}') || '/' || (e.after #>> '{position,key}')
                      from (select * from audit.entry where action = 'admin_invite.confirmed' order by id desc limit 1) e$$), 'head/assistant',
  '[data-model §5.2 step 7] the entry records both the place asked for and the place given');

-- F4 team archived after the invite, and a season archived after the invite: org place, no team (FR-010, US2-AS4)
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c3', 'c3@pgtap.example.test', 'coach', tests.uid('i25:team:charlie'), 'assistant')$$), 'none',
  'machinery: ana invites c3 as assistant of Charlie');
select is(tests.err_as('ana', $$select app.archive_team(tests.org_id('Lions 025'), tests.uid('i25:team:charlie'), 1)$$), 'none', 'machinery: Charlie is archived behind the invite');
select tests.mark();
select is(tests.q_as('c3', $$select state || '/' || coalesce(team_id::text, '-') || '/' || coalesce("position"::text, '-') || '/' || coalesce(position_label, '-') || '/' || head_taken::text || '/' || no_team::text
                              from app.accept_admin_invite(tests.admin_token('c3'))$$), 'staff/-/-/-/false/true',
  '[FR-010, US2-AS4, contracts §1] archived team: staff with no team, no place, no_team true');
select is(tests.q($$select (select count(*) from app.membership where adult_id = tests.uid('c3') and role = 'coach' and status = 'active')::text || '/'
                      || (select count(*) from app.team_assignment where adult_id = tests.uid('c3'))::text$$), '1/0', '[FR-010] one coach membership of the org and no assignment');
select is(tests.q($$select coalesce(params ->> 'teamName', '-') || '/' || (params ->> 'roleLabel') || '/' || (params ->> 'orgName') from tests.new_admin_notices() where recipient = 'c3'$$),
  '-/Coach/Lions 025', '[contracts §7] the subject notice has no team name, so the words say "not on a team yet"');
select is(tests.q($$select (e.after ->> 'teamArchived') || '/' || ((e.after ->> 'assignmentId') is null)::text
                      from (select * from audit.entry where action = 'admin_invite.confirmed' order by id desc limit 1) e$$), 'true/true',
  '[data-model §5.2 step 7] the entry says teamArchived and has no assignment');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c3b', 'c3b@pgtap.example.test', 'coach', tests.uid('i25:team:relic'), 'assistant')$$), 'none',
  'machinery: ana invites c3b as assistant of Relic, a team of the other season (Old 025)');
select is(tests.err_as('ana', $$select app.archive_season(tests.org_id('Lions 025'), tests.uid('i25:old'), (select version from app.season where id = tests.uid('i25:old')))$$), 'none',
  'machinery: Old 025 is archived behind the invite');
select is(tests.q_as('c3b', $$select state || '/' || coalesce(team_id::text, '-') || '/' || no_team::text from app.accept_admin_invite(tests.admin_token('c3b'))$$), 'staff/-/true',
  '[FR-010] a team of an archived season is the same: no_team true');

-- F5 team limit of 6 per role: 5 assistants on Delta + the invite = 6, accepting is net zero
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c6', 'c6@pgtap.example.test', 'coach', tests.uid('i25:team:delta'), 'assistant')$$), 'none',
  'machinery: the sixth assistant invite fits (5 active + 1 open = 6)');
select is(tests.err_as('c6', tests.accept_sql('org', 'c6')), 'none', '[data-model §3] accepting at the limit of 6 is net zero: no SM034');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('i25:team:delta') and role_key = 'coach' and status = 'active'$$), '6', '[data-model §3] Delta now has 6 assistants (5 + 1)');

-- F6 retired role: refused, rolled back so the role stays live for later checks (FR-010, US2-AS5)
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c7', 'c7@pgtap.example.test', 'ret025', tests.uid('i25:team:echo'), null)$$), 'none',
  'machinery: ana invites c7 for the role ret025 (still live)');
select is(tests.rb($$select ops.retire_role('ret025')$$, $$tests.lookup_state('c7', 'org', 'c7')$$), 'invalid', '[US2-AS5, contracts §1 state 1] a retired role: the lookup says invalid');
select is(tests.rb($$select ops.retire_role('ret025')$$, $$tests.err_as('c7', tests.accept_sql('org', 'c7'))$$), 'SM007', '[FR-010, US2-AS5] accept: SM007');
select is(tests.rb($$select ops.retire_role('ret025')$$, $$tests.err_as('c7', tests.decline_sql('org', 'c7'))$$), 'SM007', '[contracts §1 order step 5] decline: SM007');
select is(tests.rb($$select ops.retire_role('ret025')$$, $$tests.err_as('stan', tests.accept_sql('org', 'c7'))$$), 'SM058',
  '[contracts §1 order] the address is compared (step 4) before the role is looked at (step 5): a stranger gets SM058');
select is(tests.rb($$select ops.retire_role('ret025')$$, $$tests.invite_status_of('org', 'c7')$$), 'pending', '[FR-004] the refused calls leave the invite alone');
select is(tests.q_as('c7', $$select state from app.lookup_admin_invite(tests.admin_token('c7'))$$), 'valid', 'machinery: the rollback block left ret025 live');

-- F7 legacy phone invite, own invite, already on the team, already an admin
select is(tests.err($$select tests.to_phone_contact('org', tests.admin_invite_to('Lions 025', 'ana', 'ph1', 'ph1@pgtap.example.test', 'registrar'))$$), 'none',
  'machinery: a legacy phone invite for a registrar');
select is(tests.lookup_json('ph1', 'org', 'ph1') = jsonb_build_object('state', 'no_email') and tests.lookup_json('stan', 'org', 'ph1') = jsonb_build_object('state', 'no_email'), true,
  '[FR-006] no_email and nothing else, for the invited person and for a stranger');
select is(tests.err_as('ph1', tests.accept_sql('org', 'ph1')) || '/' || tests.err_as('ph1', tests.decline_sql('org', 'ph1')) || '/' || tests.invite_status_of('org', 'ph1'),
  'SM059/SM059/pending', '[FR-006] accept and decline: SM059; the invite stays');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'ownadm', 'ownadm@pgtap.example.test')$$), 'none', 'machinery: ana makes a co-admin invite');
select is(tests.lookup_state('ana', 'org', 'ownadm') || '/' || tests.err_as('ana', tests.accept_sql('org', 'ownadm')), 'own_invite/SM010', '[contracts §1] the inviter: own_invite, SM010');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'c1again', 'c1@pgtap.example.test', 'coach', tests.uid('i25:team:alpha'), 'assistant')$$), 'none',
  'machinery: a second Alpha invite for c1, who is already on Alpha');
select is(tests.lookup_state('stan', 'org', 'c1again') || '/' || tests.lookup_state('c1', 'org', 'c1again'), 'wrong_address/already_on_team',
  '[contracts §1 states 4 and 5] a stranger learns nothing; the right address sees already_on_team');
select is(tests.q_as('c1', tests.accept_sql('org', 'c1again') || ' limit 1') , 'already_on_team', '[contracts §1] accept answers already_on_team');
select is(tests.invite_status_of('org', 'c1again') || '/' || tests.q($$select close_reason from app.admin_invite where id = tests.admin_invite_id('c1again')$$), 'revoked/already_on_team',
  '[contracts §1] the invite is closed as today');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'caldup', 'cal@pgtap.example.test')$$), 'none', 'machinery: another admin invite for cal, who is an admin');
select is(tests.lookup_state('cal', 'org', 'caldup') || '/' || tests.q_as('cal', tests.accept_sql('org', 'caldup') || ' limit 1'), 'already_admin/already_admin',
  '[contracts §1] an admin invited again: already_admin');

-- F8 limits at 10 admins and 100 staff (data-model §3), in Limits 025: lim + y1..y8 = 9 admins, x1..x99 = 99 staff
select is(tests.err($$select tests.admin_invite_to('Limits 025', 'lim', 'ad10', 'ad10@pgtap.example.test')$$) || '/' || tests.err($$select tests.admin_invite_to('Limits 025', 'lim', 'rg100', 'rg100@pgtap.example.test', 'registrar')$$),
  'none/none', 'machinery: the 10th admin unit (9 + 1) and the 100th staff unit (99 + 1) both fit');
select is(tests.err_as('ad10', tests.accept_sql('org', 'ad10')) || '/' || tests.err_as('rg100', tests.accept_sql('org', 'rg100')), 'none/none',
  '[data-model §3] accepting at 10 admins and at 100 staff is net zero: no SM017, no SM033');
select is(tests.q($$select (count(*) filter (where role = 'org_admin'))::text || '/' || (count(*) filter (where role <> 'org_admin'))::text from app.membership
                     where organization_id = tests.org_id('Limits 025') and status = 'active'$$), '10/100', '[data-model §3] 10 admins (lim, y1..y8, ad10) and 100 staff (x1..x99, rg100)');

-- F9 co-admin accepts at once (last: it adds admins, so the earlier notice sets stay at ana + cal)
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'co1', 'co1@pgtap.example.test')$$) || '/' || tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'co2', 'co2@pgtap.example.test')$$),
  'none/none', 'machinery: ana invites co1 and co2 as co-admins');
select is(tests.q_as('co1', $$select count(*) from app.membership where adult_id = tests.uid('co1') and organization_id = tests.org_id('Lions 025')$$), '0', '[FR-002] co1 holds nothing before accepting');
select is(tests.q_as('co1', $$select state || '/' || role_key || '/' || role_is_admin::text || '/' || role_needs_mfa::text from app.lookup_admin_invite(tests.admin_token('co1'))$$),
  'valid/org_admin/true/true', '[contracts §1] the lookup says admin role, second step needed');
select tests.mark();
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('co1', tests.accept_sql('org', 'co1')) r) s),
  '1/admin_invite.confirmed', '[FR-009, SC-004] one entry: admin_invite.confirmed');
select is(tests.q_as('co1', $$select count(*) from app.membership where adult_id = tests.uid('co1') and organization_id = tests.org_id('Lions 025')$$), '1', '[US2-AS1, SC-001] co1 reads her own admin membership at once');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('ana:admin_acceptance_confirmed:admin', 'cal:admin_acceptance_confirmed:admin', 'co1:admin_acceptance_confirmed:subject'),
  '[FR-008, contracts §7] ana, cal and co1 get one notice each; no waiting notice');
select is(tests.q($$select (params ->> 'actorName') || '/' || (params ->> 'subjectName') from tests.new_admin_notices() where recipient = 'ana'$$), 'Co1 Test/Co1 Test',
  '[contracts §7] actor and subject are the accepter');
select is(tests.last_entry('admin_invite.confirmed', $$(e.actor_adult_id = tests.uid('co1'))::text || '/' || (e.subject_adult_id = tests.uid('co1'))::text
                           || '/' || (e.invite_id = tests.admin_invite_id('co1'))::text || '/' || (e.organization_ids = array[tests.org_id('Lions 025')])::text
                           || '/' || (e.before ->> 'status') || '/' || (e.after ->> 'status')$$), 'true/true/true/true/pending/confirmed',
  '[FR-009] the entry records who accepted, which invite, which org and the change');
select is(tests.q_as('co2', $$select state || '/' || coalesce(team_id::text, '-') || '/' || head_taken::text || '/' || no_team::text from app.accept_admin_invite(tests.admin_token('co2'))$$),
  'admin/-/false/false', '[contracts §1] accept answers admin, with no place, head_taken false and no_team false');

-- FR-012: removing a staff member still works
select is(tests.err_as('ana', $$select app.remove_staff(tests.org_id('Lions 025'), tests.role_membership_id('c1', 'Lions 025', 'coach'),
                                   array[tests.assignment_id('c1', 'Lions 025', 'Fall 025', 'Alpha')])$$), 'none', '[FR-012] an admin removes a coach who joined by the new path');

-- ---------------------------------------------------------------------------------------------------------
-- G. Operator first-admin invites (US2-AS7, spec "Settled at the plan gate": checked like the rest)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_detail_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Hawks 025'), 'ph', 'phone', '+14155550199', tests.admin_token('ph'))$$), 'SM009:contact',
  '[FR-005, R7] an operator first-admin invite for a phone number is refused: SM009 with detail contact');
select is(tests.err($$select tests.op_invite_to('Hawks 025', 'op1', 'op1@pgtap.example.test')$$) || '/' || tests.err($$select tests.op_invite_to('Hawks 025', 'op2', 'op2@pgtap.example.test')$$)
          || '/' || tests.err($$select tests.to_phone_contact('org', tests.op_invite_to('Hawks 025', 'op3', 'op3@pgtap.example.test'))$$),
  'none/none/none', 'machinery: the operator invites op1 and op2 as first admins of Hawks 025 (no admin yet), and op3 whose contact is a legacy phone number');
select is(tests.lookup_json('stan', 'org', 'op1'), jsonb_build_object('state', 'wrong_address', 'masked_email', tests.masked025('o', 'pgtap.example.test')),
  '[US2-AS7, SC-002] an operator invite is address-checked too: only the masked address is shown');
select is(tests.err_as('stan', tests.accept_sql('org', 'op1')) || '/' || tests.err_as('stan', tests.decline_sql('org', 'op1')) || '/' || tests.invite_status_of('org', 'op1'),
  'SM058/SM058/pending', '[US2-AS7, FR-003] accept and decline by another address: SM058; the invite stays pending');
select tests.mark();
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('op1', tests.accept_sql('org', 'op1')) r) s),
  '1/admin_invite.accepted_direct', '[FR-009, SC-004, data-model §7] the operator path keeps its one entry: admin_invite.accepted_direct');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('op1') and organization_id = tests.org_id('Hawks 025') and role = 'org_admin' and status = 'active'$$), '1',
  '[US2-AS7] op1 is an admin of Hawks 025 at once');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'op1:admin_joined:subject',
  '[contracts §7] admin_joined to the accepter; there is no other admin to tell');
select is(tests.q_as('op2', $$select state || '/' || coalesce(team_id::text, '-') || '/' || head_taken::text || '/' || no_team::text from app.accept_admin_invite(tests.admin_token('op2'))$$),
  'admin/-/false/false', '[contracts §1] an operator invite answers admin with the null place');
select is(tests.lookup_state('op3', 'org', 'op3') || '/' || tests.err_as('op3', tests.accept_sql('org', 'op3')), 'no_email/SM059', '[FR-006, R7] an operator invite with a phone number: no_email, SM059');

-- ---------------------------------------------------------------------------------------------------------
-- H. League admin invites (contracts §1, data-model §2 league edge)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$select tests.op_league_invite_to('League 025', 'lea', 'lea@pgtap.example.test', 'Lea Test')$$), 'none', 'machinery: the operator invites lea as league admin');
select is(tests.lookup_json('stan', 'league', 'lea'), jsonb_build_object('state', 'wrong_address', 'masked_email', tests.masked025('l', 'pgtap.example.test')),
  '[SC-002] another address sees only the masked address (no league name, no role)');
select is(tests.err_as('stan', tests.accept_sql('league', 'lea')) || '/' || tests.err_as('stan', tests.decline_sql('league', 'lea')) || '/' || tests.invite_status_of('league', 'lea'),
  'SM058/SM058/pending', '[FR-003, R9] accept and decline: SM058; the invite stays pending');
select is(tests.q_as('lea', $$select state || '/' || league_name || '/' || (masked_email is null)::text from app.lookup_league_invite(tests.league_admin_token('lea'))$$), 'valid/League 025/true',
  '[contracts §1] the invited address sees the league');
select is(tests.q_as('lea', $$select count(*) from app.league_membership where adult_id = tests.uid('lea')$$), '0', '[SC-001] lea holds nothing before accepting');
select tests.mark();
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('lea', tests.accept_sql('league', 'lea')) r) s),
  '1/league_invite.accepted', '[FR-009, SC-004] one entry: league_invite.accepted');
select is(tests.q_as('lea', $$select count(*) from app.league_membership where adult_id = tests.uid('lea')$$), '1', '[SC-001] lea reads her league membership at once');
select is(tests.q($$select count(*) from app.league_membership where adult_id = tests.uid('lea') and league_id = tests.league_id('League 025b')$$), '0',
  '[SC-002] and holds nothing in the second league (two tenants)');
select is(tests.q($$select count(*) from tests.new_notices()$$) || '/' || tests.q($$select count(*) from tests.new_admin_notices()$$), '0/0', '[research R5] a league accept sends no notice, as today');
select is(tests.err($$select tests.op_league_invite_to('League 025', 'lea_b', 'lea@pgtap.example.test', 'Lea Again')$$), 'none', 'machinery: a second league invite for lea');
select is(tests.lookup_state('lea', 'league', 'lea_b') || '/' || tests.q_as('lea', tests.accept_sql('league', 'lea_b')), 'already_admin/already_admin', '[contracts §1] already a league admin');
select is(tests.err($$select tests.to_phone_contact('league', tests.op_league_invite_to('League 025', 'lp', 'lp@pgtap.example.test'))$$), 'none', 'machinery: a legacy phone league invite');
select is(tests.lookup_state('lp', 'league', 'lp') || '/' || tests.err_as('lp', tests.accept_sql('league', 'lp')) || '/' || tests.err_as('lp', tests.decline_sql('league', 'lp')),
  'no_email/SM059/SM059', '[FR-006, R7] no_email, SM059, SM059');
select is(tests.err($$select tests.op_league_invite_to('League 025', 'lea3', 'lea3@pgtap.example.test')$$), 'none', 'machinery: an invite for lea3');
select is(tests.rb($$select ops.retire_role('league_admin')$$, $$tests.lookup_state('lea3', 'league', 'lea3') || '/' || tests.err_as('lea3', tests.accept_sql('league', 'lea3'))$$), 'invalid/SM007',
  '[contracts §1 league: role retired] invalid and SM007');
select is(tests.q_as('lea3', $$select state from app.lookup_league_invite(tests.league_admin_token('lea3'))$$), 'valid', 'machinery: the rollback block left league_admin live');
select is((select split_part(r, '/', 1) || '/' || split_part(r, '/', 3) from (select tests.audit_delta_as('lea3', tests.decline_sql('league', 'lea3')) r) s) like '1/%', true,
  '[contracts §1] the right address declines the league invite: one entry');
select is(tests.invite_status_of('league', 'lea3'), 'declined', '[contracts §1] declined');

-- ---------------------------------------------------------------------------------------------------------
-- I. Email only (FR-005) and the backstop in the state-machine triggers (research R1, R4, data-model §2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_detail_as('gwen', $$select app.create_invite(tests.child_of('gwen', 'Kit'), 'ph', 'other', 'phone', '+14155550199', tests.token_hash('ph'))$$), 'SM009:contact',
  '[FR-005, R7] a guardian invite for a phone number is refused: SM009 with detail contact');
select is(tests.err_detail_as('ana', $$select app.create_admin_invite(tests.org_id('Lions 025'), null::uuid, 'ph', 'phone', '+14155550199', tests.admin_token('ph'))$$), 'SM009:contact',
  '[FR-005, R7] an org invite for a phone number: SM009 contact');
select is(tests.err_detail_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('League 025'), 'ph', 'phone', '+14155550199', tests.league_admin_token('ph'))$$), 'SM009:contact',
  '[FR-005, R7] a league invite for a phone number: SM009 contact');
select is(tests.rb($$select tests.invite_to('Kit', 'gwen', 'ph2', 'ph2@pgtap.example.test')$$,
                   $c$tests.err($$update app.guardian_invite_contact set contact_kind = 'phone', contact_value = '+14155550198' where invite_id = tests.invite_id('ph2')$$)$c$), '23514',
  '[data-model §1] a new phone contact row is refused by the email-only check even when written directly (23514)');

-- the trigger itself refuses, so no future function can grant access without the check (R1, R4)
select is(tests.err($$update app.guardian_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('stan') where id = tests.invite_id('phil')$$), 'SM059',
  '[R1, data-model §2 step 4] directly confirming a phone invite: SM059');
select is(tests.rb($$select tests.invite_to('Kit', 'gwen', 'bk', 'bk@pgtap.example.test')$$,
                   $c$tests.err($$update app.guardian_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('stan') where id = tests.invite_id('bk')$$)$c$), 'SM058',
  '[R1, data-model §2 step 4] directly confirming a guardian invite for another address: SM058');
select is(tests.rb($$select tests.invite_to('Kit', 'gwen', 'bk', 'bk@pgtap.example.test')$$,
                   $c$tests.err($$update app.guardian_invite set status = 'awaiting_confirmation', accepted_by_adult_id = tests.uid('stan') where id = tests.invite_id('bk')$$)$c$), 'SM007',
  '[R4, data-model §2] pending -> awaiting_confirmation is no longer an edge: SM007');
select is(tests.rb($$select tests.admin_invite_to('Lions 025', 'ana', 'bk2', 'bk2@pgtap.example.test')$$,
                   $c$tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('stan') where id = tests.admin_invite_id('bk2')$$)$c$), 'SM058',
  '[R1] directly confirming an org invite for another address: SM058');
select is(tests.rb($$select tests.admin_invite_to('Lions 025', 'ana', 'bk2', 'bk2@pgtap.example.test')$$,
                   $c$tests.err($$update app.admin_invite set status = 'awaiting_confirmation', accepted_by_adult_id = tests.uid('stan') where id = tests.admin_invite_id('bk2')$$)$c$), 'SM007',
  '[R4] an org invite cannot enter awaiting_confirmation any more: SM007');
select is(tests.rb($$select tests.op_league_invite_to('League 025', 'bk3', 'bk3@pgtap.example.test')$$,
                   $c$tests.err($$update app.league_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('stan') where id = tests.league_invite_id('bk3')$$)$c$), 'SM058',
  '[R1, data-model §2] directly confirming a league invite for another address: SM058');

-- ---------------------------------------------------------------------------------------------------------
-- J. Nothing about an invite leaks to a wrong address through the other states (SC-002, contracts §1 note)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from (select tests.lookup_json('stan', 'guardian', l) j from unnest(array['dot', 'unc', 'rue', 'old1', 'nell2', 'dupe']) l) s
                     where j::text ~* '(Kit|Gwen|Kane|grandparent|step_parent|other)'$$), '0',
  '[FR-004, SC-002] across used, declined, expired and already-guardian invites, a wrong address never gets a child, inviter or relationship in any lookup');

select * from finish();
rollback;
