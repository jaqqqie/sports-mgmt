-- 056_commands_admin_invites.sql  (T010, tests-first; FR-013..FR-016, FR-018, US1-1, US1-2, US2-1..US2-4, US2-8)
-- Every admin-invite command as the personas that matter: SM codes, state changes, who is told (data-model 002 §3.4,
-- §5.3, §6.2). MFA gating of the admin-side commands is table-driven in 032; here the admin personas are fresh.
-- The world: Chargers {hal, ida} with lee (pending, phone) and mia (awaiting confirmation); Mustangs; Rams.
-- Ambiguity flagged in the report: when the accepter is both the inviter and an active admin, this file expects the
-- "own invite" outcome (lookup state 'own_invite', accept SM010) rather than 'already_admin'.
begin;
select plan(138);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. create_admin_invite (US2-1, FR-013, FR-014, FR-018)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('hal');
select tests.mark();
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'hank', 'email', '  Hank@PgTap.Example.TEST ', tests.admin_token('hank'))$$), 'none',
  '[US2-1, FR-013] a fresh admin creates a co-admin invite');
select is(tests.q($$select status::text || '/' || inviter_kind::text || '/' || (invited_by_adult_id = tests.uid('hal'))::text || '/'
                           || (expires_at = created_at + interval '7 days')::text || '/' || role::text
                      from app.admin_invite where id = tests.admin_invite_id('hank')$$), 'pending/adult/true/true/org_admin',
  '[FR-014, FR-015] the invite is pending, by an adult (hal), org_admin, and expires 7 days after creation');
select is(tests.q($$select contact_kind::text || '/' || contact_value from app.admin_invite_contact where invite_id = tests.admin_invite_id('hank')$$),
  'email/hank@pgtap.example.test', '[FR-013] the contact is kept, trimmed and lower-cased');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || org_name from tests.new_admin_notices()$$), 'ida:admin_invite_sent:admin:Chargers',
  '[FR-019] the other admin is told (with the org name), not the actor');
select is(tests.qrows($$select (params::text ~ 'hank@')::text from tests.new_admin_notices()$$), 'false', '[FR-025, §3.10] the notice never carries the contact');
select tests.become_owner();   -- ida's notice is not readable as hal
select is(tests.q($$select (n.admin_invite_id = tests.admin_invite_id('hank'))::text || '/' || (n.organization_id = tests.org_id('Chargers'))::text
                      from app.notice n where n.recipient_adult_id = tests.uid('ida') and n.kind = 'admin_invite_sent' order by n.created_at desc, n.id limit 1$$), 'true/true',
  '[FR-016, data-model 002 §3.10] the notice points at the invite and the org');
select tests.authenticate_as_adult('ida');
select is(tests.q($$select invitee_name || '/' || effective_status::text from app.admin_invite_v where id = tests.admin_invite_id('hank')$$), 'hank/pending',
  '[US2-1] every admin sees "Invited, pending" in the admin list');
select is(tests.q($$select contact_value from app.admin_invite_contact where invite_id = tests.admin_invite_id('hank')$$), 'hank@pgtap.example.test',
  '[FR-013] admins see the intended contact (to confirm the right person accepted)');

select tests.authenticate_as_adult('hal');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'phoned', 'phone', '+14155559999', tests.admin_token('phoned'))$$), 'none',
  '[FR-013] a phone contact in E.164 is accepted');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'not-an-email', tests.admin_token('x'))$$), 'SM009', '[FR-013] a malformed email contact is refused');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'phone', '555', tests.admin_token('x'))$$), 'SM009', '[FR-013] a non-E.164 phone contact is refused');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, '  ', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM009', '[FR-013] a blank invitee name is refused');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, repeat('n', 101), 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM009',
  '[FR-013] an invitee name over 100 characters is refused');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'dupe', 'email', 'x@invite.example.test', tests.admin_token('hank'))$$), '23505',
  '[FR-014] a token hash is unique');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', '\x0102'::bytea)$$) in ('SM009', '23514'), true,
  '[FR-014] a token hash that is not 32 bytes is refused');
select is(tests.err($$select app.create_admin_invite(gen_random_uuid(), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[FR-023] an organization that does not exist: SM001, like one the caller does not administer');
select is(tests.err_as('olga', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[US2-8] an outsider gets SM001, which does not reveal that Chargers exists');
select is(tests.err_as('kim', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001',
  '[FR-017] a removed admin gets SM001');
select is(tests.err_as('hal_nocheck', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM016',
  '[FR-006] an admin without a check on this session gets SM016');

-- ---------------------------------------------------------------------------------------------------------
-- 2. lookup_admin_invite (FR-014, FR-015, US1-1, US2-4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.lookup_admin_invite(bytea)'::regprocedure)$$),
  'TABLE(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, needs_confirmation boolean, role_key text, role_label text, role_needs_mfa boolean, role_is_admin boolean, team_name text, season_name text, position_label text)',
  '[FR-015, 006 §7.3] lookup returns who invited, the org name, the league name, whether a confirmation follows, and the invited role with its team and position labels: nothing else');
select tests.err($$select ops.create_org(tests.league_id('HCYFL'), 'Fresh')$$);
select tests.err($$select tests.op_invite('Fresh', 'fa')$$);

select tests.authenticate_as_adult('olga');
select is(tests.q($$select state || '/' || inviter_kind::text || '/' || inviter_first_name || '/' || org_name || '/' || league_name || '/' || needs_confirmation::text
                      from app.lookup_admin_invite(tests.admin_token('hank'))$$), 'valid/adult/Hal/Chargers/HCYFL/true',
  '[US2-2, FR-015] an adult sees who invited them (first name), the org, its league, and that an admin confirms afterwards');
select is(tests.q($$select (invite_id = tests.admin_invite_id('hank'))::text from app.lookup_admin_invite(tests.admin_token('hank'))$$), 'true', '[US2-2] lookup returns the invite id');
select is(tests.q($$select state || '/' || inviter_kind::text || '/' || coalesce(inviter_first_name, '-') || '/' || org_name || '/' || league_name || '/' || needs_confirmation::text
                      from app.lookup_admin_invite(tests.admin_token('fa'))$$), 'valid/operator/-/Fresh/HCYFL/false',
  '[US1-1, FR-015] a first-admin invite shows no inviter name (the app says "Sports app team") and needs no confirmation');
select is(tests.q($$select state || '/' || coalesce(invite_id::text, '-') || '/' || coalesce(inviter_kind::text, '-') || '/' || coalesce(inviter_first_name, '-') || '/'
                           || coalesce(org_name, '-') || '/' || coalesce(league_name, '-') || '/' || coalesce(needs_confirmation::text, '-')
                      from app.lookup_admin_invite(tests.admin_token('no-such-token'))$$), 'invalid/-/-/-/-/-/-',
  '[FR-014] an unknown token is "invalid" and reveals nothing');
select is(tests.q($$select state || '/' || coalesce(org_name, '-') from app.lookup_admin_invite(tests.admin_token('mia'))$$), 'invalid/-',
  '[US2-4, FR-014] an invite that was accepted (mia awaits confirmation) is invalid for anyone else, and reveals nothing');

select tests.authenticate_as_adult('hal');
select is(tests.q($$select state || '/' || coalesce(org_name, '-') from app.lookup_admin_invite(tests.admin_token('hank'))$$), 'own_invite/-',
  '[FR-016] the inviter opening their own link: state own_invite, nothing else');
select tests.authenticate_as_adult('ida');
select is(tests.q($$select state || '/' || coalesce(org_name, '-') || '/' || coalesce(league_name, '-') from app.lookup_admin_invite(tests.admin_token('hank'))$$), 'already_admin/-/-',
  '[Edge: invitee is already an admin] an existing admin of the org sees "already an admin" and no org details');
select tests.authenticate_as_adult('kim');
select is(tests.q($$select state from app.lookup_admin_invite(tests.admin_token('hank'))$$), 'valid',
  '[FR-017] a removed admin is no longer an admin: the invite is valid for them');
select is(tests.q($$select state from app.lookup_admin_invite(tests.admin_token('lee'))$$), 'valid', '[FR-013] a phone-contact invite looks up like any other');

select tests.err_as('dana', $$select app.create_admin_invite(tests.org_id('Mustangs'), null::uuid, 'zz1', 'email', 'zz1@invite.example.test', tests.admin_token('zz1'))$$);
select tests.err_as('dana', $$select app.revoke_admin_invite(tests.admin_invite_id('zz1'))$$);
select tests.err_as('hal', $$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'ex0', 'email', 'ex0@invite.example.test', tests.admin_token('ex0'))$$);
select tests.become_owner();
select tests.err($$update app.admin_invite set expires_at = now() - interval '1 minute' where id = tests.admin_invite_id('ex0')$$);
select is(tests.q_as('olga', $$select state || '/' || coalesce(org_name, '-') from app.lookup_admin_invite(tests.admin_token('zz1'))$$), 'invalid/-',
  '[US2-4, FR-014] a revoked invite looks "invalid" and names nothing');
select is(tests.q_as('olga', $$select state || '/' || coalesce(org_name, '-') from app.lookup_admin_invite(tests.admin_token('ex0'))$$), 'invalid/-',
  '[US2-4, FR-014] an invite more than 7 days old looks "invalid" and names nothing');
select is(tests.err_as('nina', $$select * from app.lookup_admin_invite(tests.admin_token('hank'))$$) in ('SM008', 'SM001'), true, '[API: profile gate] lookup needs a profile');
select is(tests.err_as('anon', $$select * from app.lookup_admin_invite(tests.admin_token('hank'))$$), '42501', '[FR-014] anon cannot look links up');
select is(tests.err_as('api_service', $$select * from app.lookup_admin_invite(tests.admin_token('hank'))$$), '42501', '[data-model 002 §6.2] api_service is not a user: it cannot look links up either');

-- ---------------------------------------------------------------------------------------------------------
-- 3. accept_admin_invite (US1-2, US2-2, Edge cases)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select tests.authenticate_as_adult('olga');
select is(tests.q($$select app.accept_admin_invite(tests.admin_token('hank'))$$), 'awaiting_confirmation', '[US2-2] accepting a co-admin invite returns awaiting_confirmation');
select is(tests.q($$select count(*) from app.organization$$) || '/' || tests.q($$select count(*) from app.membership$$) || '/' || tests.q($$select count(*) from app.admin_invite$$), '0/0/0',
  '[FR-016] accepting grants no access by itself: olga reads no organization, membership or invite');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || (accepted_by_adult_id = tests.uid('olga'))::text || '/' || (acceptance_expires_at = accepted_at + interval '7 days')::text
                      from app.admin_invite where id = tests.admin_invite_id('hank')$$), 'awaiting_confirmation/true/true',
  '[FR-016] status, accepter and a 7-day acceptance window are recorded');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('olga')$$), '0', '[FR-016] no membership exists before the confirmation');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('hal:admin_acceptance_awaiting_confirmation:admin', 'ida:admin_acceptance_awaiting_confirmation:admin', 'olga:admin_acceptance_awaiting_confirmation:subject'),
  '[FR-016, FR-019] every admin and the accepter are told');

select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.accept_admin_invite(tests.admin_token('hank'))$$), 'SM007', '[US2-4] an accepted invite cannot be accepted again: SM007');
select tests.authenticate_as_adult('hal');
select tests.err($$select app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'hank2', 'email', 'hank2@invite.example.test', tests.admin_token('hank2'))$$);
select is(tests.err($$select app.accept_admin_invite(tests.admin_token('hank2'))$$), 'SM010', '[FR-016] accepting your own invite raises SM010');
select tests.authenticate_as_adult('ida');
select is(tests.q($$select app.accept_admin_invite(tests.admin_token('hank2'))$$), 'already_admin', '[Edge: invitee is already an admin] an existing admin accepting gets already_admin');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || close_reason || '/' || (closed_by_adult_id = tests.uid('ida'))::text from app.admin_invite where id = tests.admin_invite_id('hank2')$$),
  'revoked/already_admin/true', '[Edge: invitee is already an admin] the invite closes without changes (no second membership)');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('ida') and organization_id = tests.org_id('Chargers') and status = 'active' and role = 'org_admin'$$), '1',
  '[Edge: invitee is already an admin] ida still holds exactly one active admin membership (006: and her coach row)');
select is(tests.err_as('olga', $$select app.accept_admin_invite(tests.admin_token('hank2'))$$), 'SM007', '[US2-4] a closed invite is invalid for everyone after');
select is(tests.err_as('olga', $$select app.accept_admin_invite(tests.admin_token('no-such-token'))$$), 'SM007', '[FR-014] an unknown token raises SM007');
select is(tests.err_as('olga', $$select app.accept_admin_invite(tests.admin_token('ex0'))$$), 'SM007', '[US2-4] an expired invite raises SM007');
select is(tests.err_as('olga', $$select app.accept_admin_invite(tests.admin_token('zz1'))$$), 'SM007', '[US2-3] a revoked invite raises SM007');

-- operator invite: an admin at once (US1-2)
select tests.mark();
select tests.authenticate_as_adult('evan');
select is(tests.q($$select app.accept_admin_invite(tests.admin_token('fa'))$$), 'admin', '[US1-2] accepting the operator''s first-admin invite makes evan an admin at once');
select tests.become_owner();
select is(tests.q($$select m.role::text || '/' || m.status::text || '/' || (m.source_invite_id = tests.admin_invite_id('fa'))::text || '/' || o.name
                      from app.membership m join app.organization o on o.id = m.organization_id where m.adult_id = tests.uid('evan')$$), 'org_admin/active/true/Fresh',
  '[US1-2, FR-005] the membership is active, remembers the invite it came from, and belongs to Fresh');
select is(tests.q($$select status::text || '/' || (accepted_by_adult_id = tests.uid('evan'))::text || '/' || (decided_by_adult_id is null)::text
                      from app.admin_invite where id = tests.admin_invite_id('fa')$$), 'confirmed/true/true', '[US1-2] the invite is confirmed with no deciding adult (no in-app confirmation)');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'evan:admin_joined:subject',
  '[FR-019] evan is told; Fresh has no other admin');
select is(tests.q_as('evan', $$select count(*) from app.organization$$) || '/' || tests.q_as('evan', $$select count(*) from authz.my_admin_area_org_ids()$$)
          || '/' || tests.q_as('evan', $$select admin_org_count from app.my_mfa_status()$$), '0/1/1',
  '[US1-3] evan holds the role but reads no organization until MFA is set up (the Admin tab shows the setup)');
select is(tests.err_as('evan', $$select app.accept_admin_invite(tests.admin_token('fa'))$$), 'SM007', '[US1-2] an operator invite is single-use');

select is(tests.err_as('nina', $$select app.accept_admin_invite(tests.admin_token('lee'))$$) in ('SM008', 'SM001'), true, '[API: profile gate] accepting needs a profile (18+)');
select is(tests.err_as('anon', $$select app.accept_admin_invite(tests.admin_token('lee'))$$), '42501', '[FR-014] anon cannot accept');

-- ---------------------------------------------------------------------------------------------------------
-- 4. decline_admin_invite (US2-4)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'dec1')$$);
select tests.mark();
select tests.authenticate_as_adult('gus');
select is(tests.err($$select app.decline_admin_invite(tests.admin_token('dec1'))$$), 'none', '[US2-4] the invitee declines');
select tests.become_owner();
select is(tests.q($$select status::text || '/' || closed_by_kind::text || '/' || (closed_by_adult_id = tests.uid('gus'))::text from app.admin_invite where id = tests.admin_invite_id('dec1')$$),
  'declined/adult/true', '[US2-4] the invite is declined, by gus');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), tests.srt('hal:admin_invite_declined:admin', 'ida:admin_invite_declined:admin'),
  '[FR-019] every admin is told (the decliner is not an admin)');
select is(tests.err_as('gus', $$select app.decline_admin_invite(tests.admin_token('dec1'))$$), 'SM007', '[US2-4] declining twice raises SM007');
select is(tests.err_as('gus', $$select app.decline_admin_invite(tests.admin_token('no-such-token'))$$), 'SM007', '[FR-014] an unknown token raises SM007');
select is(tests.err_as('gus', $$select app.accept_admin_invite(tests.admin_token('dec1'))$$), 'SM007', '[US2-4] a declined invite cannot be accepted');

-- ---------------------------------------------------------------------------------------------------------
-- 5. reshare_admin_invite (US2-3)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'rs1')$$);
select tests.become_owner();
select tests.err($$update app.admin_invite set expires_at = now() + interval '1 day' where id = tests.admin_invite_id('rs1')$$);
select tests.mark();
select tests.authenticate_as_adult('ida');
select is(tests.err($$select app.reshare_admin_invite(tests.admin_invite_id('rs1'), tests.admin_token('rs1-new'))$$), 'none',
  '[US2-3, FR-012] any fresh admin (ida, not the inviter) shares the link again');
select is(tests.q($$select (expires_at = now() + interval '7 days')::text from app.admin_invite where id = tests.admin_invite_id('rs1')$$), 'true', '[US2-3, FR-014] the 7 days start again');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[data-model 002 §3.11] a reshare notifies nobody');
select is(tests.q_as('olga', $$select state from app.lookup_admin_invite(tests.admin_token('rs1'))$$), 'invalid', '[US2-3, FR-014] the old link stops working at once');
select is(tests.q_as('olga', $$select state from app.lookup_admin_invite(tests.admin_token('rs1-new'))$$), 'valid', '[US2-3] the new link works');
select is(tests.err_as('olga', $$select app.reshare_admin_invite(tests.admin_invite_id('rs1'), tests.admin_token('zzz'))$$), 'SM001', '[US2-8] an outsider cannot reshare');
select is(tests.err_as('hal_stale', $$select app.reshare_admin_invite(tests.admin_invite_id('rs1'), tests.admin_token('zzz'))$$), 'SM016', '[FR-006] a stale check cannot reshare');
select is(tests.err_as('ida', $$select app.reshare_admin_invite(tests.admin_invite_id('mia'), tests.admin_token('zzz'))$$), 'SM007',
  '[US2-4] an invite that was accepted cannot be shared again (SM007)');
select is(tests.err_as('ida', $$select app.reshare_admin_invite(tests.admin_invite_id('ex0'), tests.admin_token('zzz'))$$), 'SM007',
  '[US2-4, data-model 002 §6.2] an expired invite cannot be shared again: SM007 (effective status must be pending)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. revoke_admin_invite (US2-3)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('olga', $$select app.revoke_admin_invite(tests.admin_invite_id('rs1'))$$), 'SM001', '[US2-8] an outsider cannot revoke');
select is(tests.err_as('hal', $$select app.revoke_admin_invite(tests.admin_invite_id('rs1'))$$), 'none', '[US2-3, FR-012] hal revokes an invite ida shared');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'ida:admin_invite_revoked:admin',
  '[FR-019] the other admin is told of the revocation');
select is(tests.q_as('olga', $$select state from app.lookup_admin_invite(tests.admin_token('rs1-new'))$$), 'invalid', '[US2-3] a revoked link stops working at once');
select is(tests.err_as('olga', $$select app.accept_admin_invite(tests.admin_token('rs1-new'))$$), 'SM007', '[US2-3] accepting a revoked invite raises SM007');
select is(tests.err_as('hal', $$select app.revoke_admin_invite(tests.admin_invite_id('rs1'))$$), 'SM007', '[US2-4] revoking twice raises SM007');
select is(tests.err_as('hal', $$select app.revoke_admin_invite(tests.admin_invite_id('mia'))$$), 'SM007',
  '[US2-4] an accepted invite is rejected, not revoked: SM007');
select is(tests.err_as('hal_nocheck', $$select app.revoke_admin_invite(tests.admin_invite_id('lee'))$$), 'SM016', '[FR-006] no check, no revoke');

-- ---------------------------------------------------------------------------------------------------------
-- 7. get_admin_acceptance (FR-016, FR-024): the only place an accepter's sign-in email is shown
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.get_admin_acceptance(uuid)'::regprocedure)$$),
  'TABLE(invite_id uuid, organization_id uuid, org_name text, invitee_name text, contact_kind app.contact_kind, contact_value text, accepter_first_name text, accepter_last_name text, accepter_email text, accepted_at timestamp with time zone, acceptance_expires_at timestamp with time zone, role_key text, role_label text, role_needs_mfa boolean, team_id uuid, team_name text, season_name text, team_usable boolean, "position" app.team_position, position_label text, position_available boolean, current_head_name text)',
  '[FR-016, 006 §7.3] the acceptance read holds the invitee name and contact, the accepter''s name, sign-in email and times, and the invited role, team and position state');
select is(tests.q_as('hal', $$select invitee_name || '/' || org_name || '/' || contact_kind::text || '/' || contact_value || '/' || accepter_first_name || '/' || accepter_last_name
                                  || '/' || accepter_email from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$),
  'mia/Chargers/email/mia@invite.example.test/Mia/Moore/mia@pgtap.example.test',
  '[FR-016, FR-024] a fresh admin sees who was invited, where it was sent, and who accepted with their sign-in email');
select is(tests.q_as('ida', $$select count(*) from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), '1', '[FR-012] any fresh admin can read it');
select is(tests.q_as('hal', $$select (acceptance_expires_at = accepted_at + interval '7 days')::text from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), 'true',
  '[FR-016] the acceptance expires 7 days after it was made');
select is(tests.err_as('hal', $$select * from app.get_admin_acceptance(tests.admin_invite_id('lee'))$$), 'SM007', '[FR-016] a pending (not yet accepted) invite has no acceptance: SM007');
select is(tests.err_as('olga', $$select * from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[FR-016, FR-024] an outsider cannot read the accepter''s email: SM001');
select is(tests.err_as('mia', $$select * from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[FR-016] the accepter cannot read it either');
select is(tests.err_as('hal_stale', $$select * from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM016', '[FR-006] a stale check cannot read it');
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'app' and column_name ~ 'email' and table_name not in ('admin_invite_contact', 'guardian_invite_contact', 'get_admin_acceptance')$$), '0',
  'GUARD [FR-024, Principle II] no table of ours stores a sign-in email (contact values are the invitee''s intended contact): it comes from auth.users and appears only in get_admin_acceptance');

-- ---------------------------------------------------------------------------------------------------------
-- 8. confirm / reject (US2-2, FR-016, FR-018)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('olga', $$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[US2-8] an outsider cannot confirm: SM001');
select is(tests.err_as('mia', $$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[FR-016] mia cannot confirm her own acceptance: SM001');
select is(tests.err_as('hal_nocheck', $$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM016', '[FR-006] no check, no confirmation');
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('lee'))$$), 'SM007', '[FR-016] a pending invite cannot be confirmed (no one accepted): SM007');
select tests.authenticate_as_adult('hal');
select is(tests.q($$select (app.confirm_admin_acceptance(tests.admin_invite_id('mia')) = tests.membership_id('mia', 'Chargers'))::text$$), 'true',
  '[US2-2] confirm_admin_acceptance returns the new membership id');
select tests.become_owner();
select is(tests.q($$select m.role::text || '/' || m.status::text || '/' || (m.source_invite_id = tests.admin_invite_id('mia'))::text || '/' || (m.ended_at is null)::text
                      from app.membership m where m.id = tests.membership_id('mia', 'Chargers')$$), 'org_admin/active/true/true',
  '[US2-2, FR-005] only on confirmation does mia become an admin');
select is(tests.q($$select status::text || '/' || (decided_by_adult_id = tests.uid('hal'))::text || '/' || (decided_at is not null)::text from app.admin_invite where id = tests.admin_invite_id('mia')$$),
  'confirmed/true/true', '[FR-016] the invite records who confirmed and when');
select is(tests.q_as('mia', $$select count(*) from app.organization$$) || '/' || tests.q_as('mia', $$select count(*) from authz.my_admin_area_org_ids()$$), '0/1',
  '[US2-2, US1-3] mia holds the role now, but reads nothing until she sets up the second step');
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM007', '[FR-016] confirming twice raises SM007');
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM007', '[FR-016] rejecting a confirmed acceptance raises SM007');

select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'aw1')$$);
select tests.authenticate_as_adult('fay');
select tests.err($$select app.accept_admin_invite(tests.admin_token('aw1'))$$);
select tests.become_owner();
select is(tests.err_as('ida', $$select app.reject_admin_acceptance(tests.admin_invite_id('aw1'))$$), 'none', '[US2-2, FR-012] a fresh admin rejects an acceptance');
select is(tests.q($$select status::text || '/' || (decided_by_adult_id = tests.uid('ida'))::text from app.admin_invite where id = tests.admin_invite_id('aw1')$$), 'rejected/true',
  '[US2-2] the invite is rejected, by ida');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('fay')$$), '0', '[FR-016] a rejected accepter holds no membership');
select is(tests.err_as('ida', $$select app.confirm_admin_acceptance(tests.admin_invite_id('aw1'))$$), 'SM007', '[FR-016] rejected is terminal');
select is(tests.err_as('olga', $$select app.reject_admin_acceptance(tests.admin_invite_id('lee'))$$), 'SM001', '[US2-8] an outsider cannot reject');
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('lee'))$$), 'SM007', '[FR-016] a pending invite cannot be rejected: SM007');

-- an unconfirmed acceptance expires after 7 days (FR-016)
select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 'ex1')$$);
select tests.authenticate_as_adult('bob');
select tests.err($$select app.accept_admin_invite(tests.admin_token('ex1'))$$);
select tests.become_owner();
select tests.err($$update app.admin_invite set accepted_at = now() - interval '8 days', acceptance_expires_at = now() - interval '1 day' where id = tests.admin_invite_id('ex1')$$);
select is(tests.err_as('hal', $$select * from app.get_admin_acceptance(tests.admin_invite_id('ex1'))$$), 'SM007', '[FR-016] an acceptance older than 7 days can no longer be read: SM007');
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('ex1'))$$), 'SM007', '[FR-016] ... nor confirmed');
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('ex1'))$$), 'SM007', '[FR-016] ... nor rejected');
select is(tests.q($$select effective_status::text from app.admin_invite_v where id = tests.admin_invite_id('ex1')$$), 'expired', '[FR-016, data-model 002 §3.4] its effective status reads expired');

-- ---------------------------------------------------------------------------------------------------------
-- 9. Nobody but the commands changes invites; anon and api_service run none of them (table-driven)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(p.persona, c.sql), '42501', format('[FR-028, SC-004] %s cannot execute %s', p.persona, c.name))
  from (values ('anon'), ('api_service'), ('service_role')) p(persona)
  cross join (values
    ('create_admin_invite',      'select app.create_admin_invite(gen_random_uuid(), null::uuid, ''x'', ''email'', ''x@invite.example.test'', sha256(''x''::bytea))'),
    ('reshare_admin_invite',     'select app.reshare_admin_invite(gen_random_uuid(), sha256(''x''::bytea))'),
    ('revoke_admin_invite',      'select app.revoke_admin_invite(gen_random_uuid())'),
    ('decline_admin_invite',     'select app.decline_admin_invite(sha256(''x''::bytea))'),
    ('get_admin_acceptance',     'select * from app.get_admin_acceptance(gen_random_uuid())'),
    ('confirm_admin_acceptance', 'select app.confirm_admin_acceptance(gen_random_uuid())'),
    ('reject_admin_acceptance',  'select app.reject_admin_acceptance(gen_random_uuid())')
  ) c(name, sql)
 order by p.persona, c.name;
select is(tests.err_as('nina', c.sql) in ('SM008', 'SM001'), true, format('[API: profile gate] nina (no profile): %s is refused with SM008 or SM001', c.name))
  from (values
    ('create_admin_invite',      'select app.create_admin_invite(gen_random_uuid(), null::uuid, ''x'', ''email'', ''x@invite.example.test'', sha256(''x''::bytea))'),
    ('reshare_admin_invite',     'select app.reshare_admin_invite(gen_random_uuid(), sha256(''x''::bytea))'),
    ('revoke_admin_invite',      'select app.revoke_admin_invite(gen_random_uuid())'),
    ('decline_admin_invite',     'select app.decline_admin_invite(sha256(''x''::bytea))'),
    ('get_admin_acceptance',     'select * from app.get_admin_acceptance(gen_random_uuid())'),
    ('confirm_admin_acceptance', 'select app.confirm_admin_acceptance(gen_random_uuid())'),
    ('reject_admin_acceptance',  'select app.reject_admin_acceptance(gen_random_uuid())')
  ) c(name, sql)
 order by c.name;
select is(tests.err_as('hal', $$update app.admin_invite set status = 'revoked' where id = tests.admin_invite_id('lee')$$), '42501',
  '[data-model 002 §1] even a fresh admin cannot write invites directly: only the commands do');
select is(tests.q($$select status::text from app.admin_invite where id = tests.admin_invite_id('lee')$$), 'pending', '[data-model 002 §1] ... and the invite is unchanged');

select * from finish();
rollback;
