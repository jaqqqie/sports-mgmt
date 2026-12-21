-- 075_league_invites.sql  (008b T008, tests-first; FR-001, FR-002, FR-003, FR-005, FR-006, FR-013, FR-014, US1-AS1/2/3/7/8, US3-AS2/4, Principle IV)
-- League admin invites end to end, in SQL: create (hash only, contact apart, one entry), lookup, accept (a league admin at once, one entry),
-- the already-admin close, decline, revoke, expired / cancelled / used links, the limit of 10, and no notice for any of it.
-- World: tests.seed_world() + tests.seed_leagues() (00002_league_helpers.sql). Source: data-model 008b §2.2, §3.3, §3.4, §4.
-- Hand counts (all from the seed): HCYFL holds carla, dana (active league memberships) and glenn (pending) = 3 counted. Hill Country holds otto, pia = 2.
begin;
select plan(75);

select tests.seed_world_or_diag();
select tests.seed_leagues_or_diag();

select is(tests.q($$select count(*) from pg_proc where pronamespace = 'ops'::regnamespace and proname in ('create_league_admin_invite', 'revoke_league_invite', 'league_overview')$$), '3',
  '[FR-001, FR-003, FR-004] the three operator functions exist (so the 42501 checks below are about privileges, not about a missing function)');

-- ---------------------------------------------------------------------------------------------------------
-- A. the seed itself went through the commands under test
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select tests.league_invite_status('carla') || '/' || tests.league_invite_status('dana_l1') || '/' || tests.league_invite_status('glenn')$$),
  'confirmed/confirmed/pending', '[FR-006] seed: carla and dana accepted, glenn is still pending');
select is(tests.qrows($$select a.first_name from app.league_membership m join app.adult a on a.id = m.adult_id
                         where m.league_id = tests.league_id('HCYFL') and m.status = 'active'$$), tests.srt('Carla', 'Dana'),
  '[FR-006] seed: HCYFL has two active league admins (carla, dana)');
select is(tests.qrows($$select a.first_name from app.league_membership m join app.adult a on a.id = m.adult_id
                         where m.league_id = tests.league_id('Hill Country') and m.status = 'active'$$), tests.srt('Otto', 'Pia'),
  '[FR-006] seed: Hill Country has two (otto, pia)');

-- ---------------------------------------------------------------------------------------------------------
-- B. create (FR-001, FR-013, US1-AS1)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'Mina Moreno', 'email', 'mina@invite.example.test', tests.league_admin_token('mina'))$$),
  '1/1/league_invite.created', '[FR-001, FR-013, US1-AS1] the operator invites a league admin: exactly one entry (and its sensitive companion), action league_invite.created');
select is(tests.q($$select i.status::text || '/' || i.inviter_kind::text || '/' || (i.invited_by_adult_id is null)::text || '/' || (i.expires_at = i.created_at + interval '7 days')::text
                           || '/' || (select r.scope::text from app.role r where r.key = i.role)
                      from app.league_invite i where i.id = tests.league_invite_id('mina')$$),
  'pending/operator/true/true/league', '[FR-001] the invite is pending, made by the operator, expires after 7 days, and carries a league-scoped role');
select is(tests.q($$select (i.token_hash = tests.league_admin_token('mina'))::text || '/' || octet_length(i.token_hash)::text from app.league_invite i where i.id = tests.league_invite_id('mina')$$),
  'true/32', '[FR-001] only the 32-byte hash of the token is stored');
select is(tests.q($$select c.contact_kind::text || '/' || c.contact_value || '/' || (c.league_id = tests.league_id('HCYFL'))::text
                      from app.league_invite_contact c where c.invite_id = tests.league_invite_id('mina')$$),
  'email/mina@invite.example.test/true', '[FR-001, data-model §2.2] the contact is kept in its own table, with the league');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || (e.league_id = e.league_ids[1])::text || '/' || (e.organization_ids is null)::text
                           || '/' || (e.invite_id = tests.league_invite_id('mina'))::text || '/' || e.actor_kind || '/' || (e.after ->> 'inviteeName') || '/' || (e.after ->> 'status')
                           || '/' || (e.after #>> '{role,scope}') || '/' || (e.after ->> 'inviterKind')
                      from audit.entry e where e.action = 'league_invite.created' and e.invite_id = tests.league_invite_id('mina')$$),
  'true/true/true/true/operator/Mina Moreno/pending/league/operator',
  '[FR-013, data-model §3.3/§4] the entry names the league (league_ids = [L], league_id = L), no org, the invite, the operator and the role snapshot');
select is(tests.q($$select count(*) from audit.entry e where to_jsonb(e)::text like '%mina@invite.example.test%'$$) || '/'
          || tests.q($$select count(*) from audit.entry_sensitive s where to_jsonb(s)::text like '%mina@invite.example.test%'$$), '0/1',
  '[Principle II, data-model §5] the contact is in the sensitive companion only, never in audit.entry');
select is(tests.q($$select count(*) from tests.new_admin_notices()$$) || '/' || tests.q($$select count(*) from tests.new_notices()$$), '0/0',
  '[FR-014] inviting a league admin tells nobody (no notice at all)');

-- ---------------------------------------------------------------------------------------------------------
-- C. invite_target and lookup (FR-005)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('glenn', $$select app.invite_target(tests.league_admin_token('glenn'))$$), 'league', '[data-model §3.4] a league invite hash targets "league"');
select is(tests.q_as('glenn', $$select app.invite_target(tests.admin_token('lee'))$$), 'org', '[data-model §3.4] an org admin invite hash (lee, Chargers) targets "org"');
select is(tests.q_as('glenn', $$select app.invite_target(tests.token_hash('no such token'))$$), '<null>', '[data-model §3.4] an unknown hash targets nothing');
select is(tests.err_as('anon', $$select app.invite_target(tests.league_admin_token('glenn'))$$), '42501', '[data-model §3.4] anon cannot ask which table holds a hash');
select is(tests.q_as('glenn', $$select concat_ws('/', state, league_name, role_label, role_needs_mfa::text, inviter_kind::text, coalesce(inviter_first_name, '~'), (role_description is not null)::text)
                                  from app.lookup_league_invite(tests.league_admin_token('glenn'))$$),
  'valid/HCYFL/League admin/true/operator/~/true',
  '[FR-005, US1-AS2] the lookup gives the league name, the role "League admin", that it needs the second step, and the operator as inviter (no first name)');
select is(tests.q_as('glenn', $$select state || '/' || (invite_id is not null)::text from app.lookup_league_invite(tests.league_admin_token('glenn'))$$), 'valid/true',
  '[FR-005] a valid lookup carries the invite id');
select is(tests.q_as('olga', $$select state || '/' || (invite_id is null)::text || '/' || (league_name is null)::text from app.lookup_league_invite(tests.token_hash('no such token'))$$),
  'invalid/true/true', '[FR-005] an unknown token is "invalid" with nothing else');

-- ---------------------------------------------------------------------------------------------------------
-- D. accept: a league admin at once (FR-006, US1-AS3, FR-013)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('glenn', $$select app.accept_league_invite(tests.league_admin_token('glenn'))$$), '1/0/league_invite.accepted',
  '[FR-013, US1-AS3] accepting writes exactly one entry: league_invite.accepted');
select is(tests.q($$select i.status::text || '/' || (i.accepted_by_adult_id = tests.uid('glenn'))::text || '/' || (i.accepted_at is not null)::text
                      from app.league_invite i where i.id = tests.league_invite_id('glenn')$$), 'confirmed/true/true',
  '[FR-006] the invite is confirmed, with who accepted and when');
select is(tests.q($$select m.status::text || '/' || (m.source_invite_id = tests.league_invite_id('glenn'))::text || '/' || (m.ended_at is null)::text
                      from app.league_membership m where m.id = tests.league_membership_id('glenn', 'HCYFL')$$), 'active/true/true',
  '[FR-006, US1-AS3] glenn holds an active league membership at once (an operator invite needs no confirmation), tied to the invite');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || (e.organization_ids is null)::text || '/' || (e.actor_adult_id = tests.uid('glenn'))::text
                           || '/' || (e.subject_adult_id = tests.uid('glenn'))::text || '/' || (e.membership_id = tests.league_membership_id('glenn', 'HCYFL'))::text
                           || '/' || (e.invite_id = tests.league_invite_id('glenn'))::text || '/' || (e.before ->> 'status') || '/' || (e.after ->> 'status') || '/' || (e.after #>> '{role,scope}')
                      from audit.entry e where e.action = 'league_invite.accepted' and e.invite_id = tests.league_invite_id('glenn')$$),
  'true/true/true/true/true/true/pending/confirmed/league', '[FR-013, data-model §3.4] the entry: league only, glenn as actor and subject, the membership and invite, pending -> confirmed, the role snapshot');
select is(tests.qrows_as('glenn', $$select league_id::text from app.league_membership where adult_id = authz.current_adult_id()$$), tests.league_id('HCYFL')::text,
  '[FR-006] glenn reads his own league membership row (own rows are always readable)');
select is(tests.qrows_as('glenn', $$select authz.my_league_ids_holding('league.read')$$), tests.league_id('HCYFL')::text,
  '[FR-006, FR-007] glenn now holds league.read in HCYFL');
select is(tests.qrows_as('glenn', $$select authz.my_league_ids_with('league.read')$$), '<none>',
  '[FR-007, FR-017] ... but it is not usable until he has set up and passed the second step (every league permission needs it)');
select is(tests.q($$select count(*) from tests.new_admin_notices()$$), '0', '[FR-014] accepting tells nobody');
select is(tests.err_as('glenn', $$select app.accept_league_invite(tests.league_admin_token('glenn'))$$), 'SM007', '[FR-006] a used link cannot be accepted again: SM007');
select is(tests.err_as('olga', $$select app.accept_league_invite(tests.league_admin_token('glenn'))$$), 'SM007', '[FR-006] nor by someone else: SM007');
select is(tests.err_as('glenn', $$select app.decline_league_invite(tests.league_admin_token('glenn'))$$), 'SM007', '[FR-006] nor declined: SM007');
select is(tests.q_as('olga', $$select state from app.lookup_league_invite(tests.league_admin_token('glenn'))$$), 'invalid', '[spec edge case] a used link reads "invalid"');

-- the return value of accept, on a second league (Hill Country has two admins, nowhere near the limit)
select tests.make_user('ned');
select tests._ensure_session('ned', 'main');
select tests.profile('ned', 'Ned', 'Nunez', '+14155550156');
select tests.err($$select tests.op_league_invite('Hill Country', 'ned', 'Ned Nunez')$$);
select is(tests.q_as('ned', $$select app.accept_league_invite(tests.league_admin_token('ned'))$$), 'admin', '[FR-006] accept returns "admin"');

-- ---------------------------------------------------------------------------------------------------------
-- E. already a league admin (FR-006, US3-AS4)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.op_league_invite('HCYFL', 'carla2', 'Carla Mendez', 'email', 'carla@pgtap.example.test')$$);
select tests.err($$select tests.op_league_invite('HCYFL', 'carla3', 'Carla Mendez', 'email', 'carla@pgtap.example.test')$$);
select is(tests.q_as('carla', $$select concat_ws('/', state, role_label, (invite_id is null)::text) from app.lookup_league_invite(tests.league_admin_token('carla2'))$$),
  'already_admin/League admin/true', '[FR-006] the lookup for someone who already holds the role: already_admin with the role label, no invite id');
select is(tests.q_as('carla', $$select app.accept_league_invite(tests.league_admin_token('carla3'))$$), 'already_admin', '[FR-006] accept returns "already_admin"');
select tests.mark();
select is(tests.audit_delta_as('carla', $$select app.accept_league_invite(tests.league_admin_token('carla2'))$$), '1/0/league_invite.closed_already_admin',
  '[FR-006, FR-013] the close writes exactly one entry: league_invite.closed_already_admin');
select is(tests.q($$select i.status::text || '/' || i.close_reason || '/' || i.closed_by_kind::text || '/' || (i.closed_by_adult_id = tests.uid('carla'))::text
                      from app.league_invite i where i.id = tests.league_invite_id('carla2')$$), 'revoked/already_admin/adult/true',
  '[FR-006] the invite is closed with reason already_admin, by carla');
select is(tests.q($$select count(*) from app.league_membership where adult_id = tests.uid('carla') and league_id = tests.league_id('HCYFL') and status = 'active'$$), '1',
  '[FR-006] nothing else changed: carla still holds exactly one active membership in HCYFL');
select is(tests.q($$select count(*) from tests.new_admin_notices()$$), '0', '[FR-014] no notice');

-- ---------------------------------------------------------------------------------------------------------
-- F. decline (US1-AS7)
-- ---------------------------------------------------------------------------------------------------------
select tests.make_user('dee');
select tests._ensure_session('dee', 'main');
select tests.profile('dee', 'Dee', 'Dunn', '+14155550157');
select tests.err($$select tests.op_league_invite('HCYFL', 'dee', 'Dee Dunn')$$);
select tests.mark();
select is(tests.audit_delta_as('dee', $$select app.decline_league_invite(tests.league_admin_token('dee'))$$), '1/0/league_invite.declined',
  '[FR-013, US1-AS7] declining writes exactly one entry: league_invite.declined');
select is(tests.q($$select i.status::text || '/' || i.closed_by_kind::text || '/' || (i.closed_by_adult_id = tests.uid('dee'))::text || '/' || (i.closed_at is not null)::text
                      from app.league_invite i where i.id = tests.league_invite_id('dee')$$), 'declined/adult/true/true', '[US1-AS7] the invite is declined, closed by dee');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || (e.actor_adult_id = tests.uid('dee'))::text || '/' || (e.after ->> 'status') || '/' || (e.after ->> 'inviteeName')
                      from audit.entry e where e.action = 'league_invite.declined' and e.invite_id = tests.league_invite_id('dee')$$), 'true/true/declined/Dee Dunn',
  '[FR-013] the entry names the league, dee as actor, and the invitee name for the activity line');
select is(tests.q($$select count(*) from app.league_membership where adult_id = tests.uid('dee')$$) || '/' || tests.qrows_as('dee', $$select authz.my_league_area_ids()$$), '0/<none>',
  '[US1-AS7] dee holds no league role and gets no Admin tab');
select is(tests.err_as('dee', $$select app.accept_league_invite(tests.league_admin_token('dee'))$$) || '/' || tests.err_as('dee', $$select app.decline_league_invite(tests.league_admin_token('dee'))$$),
  'SM007/SM007', '[spec edge case] a declined link can be neither accepted nor declined again: SM007');
select is(tests.q_as('dee', $$select state from app.lookup_league_invite(tests.league_admin_token('dee'))$$), 'invalid', '[spec edge case] ... and reads "invalid"');
select is(tests.q($$select count(*) from tests.new_admin_notices()$$), '0', '[FR-014] no notice');

-- ---------------------------------------------------------------------------------------------------------
-- G. revoke (FR-003, US1-AS8)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.revoke_league_invite(tests.league_invite_id('mina'))$$), '1/0/league_invite.revoked',
  '[FR-003, FR-013] the operator cancels an open invite: exactly one entry, league_invite.revoked');
select is(tests.q($$select i.status::text || '/' || i.closed_by_kind::text || '/' || (i.closed_by_adult_id is null)::text from app.league_invite i where i.id = tests.league_invite_id('mina')$$),
  'revoked/operator/true', '[FR-003] the invite is revoked by the operator');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || (e.before ->> 'status') || '/' || (e.after ->> 'status') || '/' || (e.after #>> '{role,scope}') || '/' || e.actor_kind
                      from audit.entry e where e.action = 'league_invite.revoked' and e.invite_id = tests.league_invite_id('mina')$$), 'true/pending/revoked/league/operator',
  '[FR-013, data-model §3.3] the entry: the league, pending -> revoked, the role snapshot, the operator');
select is(tests.q_as('olga', $$select state from app.lookup_league_invite(tests.league_admin_token('mina'))$$) || '/' || tests.err_as('olga', $$select app.accept_league_invite(tests.league_admin_token('mina'))$$),
  'invalid/SM007', '[FR-003, US1-AS8] the link stops working');
select is(tests.err_as('sm_operator', $$select ops.revoke_league_invite(tests.league_invite_id('mina'))$$), 'SM007', '[FR-003] revoking twice: SM007');
select is(tests.err_as('sm_operator', $$select ops.revoke_league_invite(tests.league_invite_id('carla'))$$), 'SM007', '[FR-003] a confirmed invite cannot be revoked: SM007');
select is(tests.err_as('sm_operator', $$select ops.revoke_league_invite(gen_random_uuid())$$), 'SM001', '[FR-003] an unknown invite: SM001');
select is(tests.err_as('sm_operator', $$select ops.revoke_league_invite(tests.admin_invite_id('lee'))$$), 'SM001',
  '[FR-003, data-model §3.3] the id of an ORG admin invite names no league invite: SM001 (the two tables are apart)');
select is(tests.err_as('hal', $$select ops.revoke_league_invite(tests.league_invite_id('dee'))$$) || '/' || tests.err_as('carla', $$select ops.revoke_league_invite(tests.league_invite_id('dee'))$$) || '/'
          || tests.err_as('anon', $$select ops.revoke_league_invite(tests.league_invite_id('dee'))$$), '42501/42501/42501', '[FR-001, FR-003] no app role can run the operator''s revoke');
select is(tests.err_as('hal', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'X', 'email', 'x@invite.example.test', tests.league_admin_token('x'))$$) || '/'
          || tests.err_as('carla', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'X', 'email', 'x@invite.example.test', tests.league_admin_token('x'))$$) || '/'
          || tests.err_as('dana', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'X', 'email', 'x@invite.example.test', tests.league_admin_token('x'))$$),
  '42501/42501/42501', '[FR-001] no app role can invite a league admin (an org admin, a league admin, a dual admin): the operator only until 008e');
select is(tests.err_as('hal', $$select ops.league_overview(tests.league_id('HCYFL'))$$), '42501', '[FR-004] nor read the operator''s league overview');

-- ---------------------------------------------------------------------------------------------------------
-- H. expired links (spec edge case)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.op_league_invite('HCYFL', 'old', 'Olive Old')$$);
select tests.err($$update app.league_invite set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = tests.league_invite_id('old')$$);
select is(tests.q_as('olga', $$select state from app.lookup_league_invite(tests.league_admin_token('old'))$$), 'invalid', '[spec edge case] an expired link reads "invalid"');
select is(tests.err_as('olga', $$select app.accept_league_invite(tests.league_admin_token('old'))$$), 'SM007', '[spec edge case] ... cannot be accepted: SM007');
select is(tests.err_as('olga', $$select app.decline_league_invite(tests.league_admin_token('old'))$$), 'SM007', '[spec edge case] ... nor declined: SM007');
select is(tests.err_as('sm_operator', $$select ops.revoke_league_invite(tests.league_invite_id('old'))$$), 'SM007', '[FR-003] ... nor revoked (effective status is not pending): SM007');

-- ---------------------------------------------------------------------------------------------------------
-- I. validation
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), '  ', 'email', 'x@invite.example.test', tests.league_admin_token('v1'))$$), 'SM009', '[FR-001] a blank name is refused: SM009');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'V', 'email', 'not-an-email', tests.league_admin_token('v2'))$$), 'SM009', '[FR-001] a malformed contact is refused: SM009');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'V', 'email', 'v@invite.example.test', '\x0102'::bytea)$$), 'SM009', '[FR-001] a hash that is not 32 bytes is refused: SM009');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(gen_random_uuid(), 'V', 'email', 'v@invite.example.test', tests.league_admin_token('v3'))$$), 'SM001', '[FR-001] an unknown league: SM001');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.org_id('Chargers'), 'V', 'email', 'v@invite.example.test', tests.league_admin_token('v4'))$$), 'SM001',
  '[FR-001] an org id is not a league id: SM001');
select is(tests.q($$select count(*) from app.league_invite where invitee_name in ('V', '  ') or token_hash in (tests.league_admin_token('v1'), tests.league_admin_token('v2'), tests.league_admin_token('v3'), tests.league_admin_token('v4'))$$), '0',
  '[FR-001] the refused calls wrote nothing');

-- ---------------------------------------------------------------------------------------------------------
-- J. the limit: 10 league admins and open invites together (FR-002, US3-AS2)
-- HCYFL counts now: carla, dana, glenn (active memberships) = 3. Not counted: mina (revoked), carla2 (closed), dee (declined), old (pending but EXPIRED).
-- Seven more open invites make 10; the 11th is refused.
-- ---------------------------------------------------------------------------------------------------------
select is((select string_agg(tests.err($$select tests.op_league_invite('HCYFL', 'f$$ || g || $$', 'Fill $$ || g || $$'$$ || case when g = 1 then $$, 'email', 'ned@pgtap.example.test'$$ else '' end || $$)$$), ',' order by g) from generate_series(1, 7) g), 'none,none,none,none,none,none,none',
  '[FR-002] seven more open invites (3 + 7 = 10) are accepted: revoked, declined, closed and expired invites do not count');
select tests.mark();
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'Fill 8', 'email', 'f8@invite.example.test', tests.league_admin_token('f8'))$$), 'SM017',
  '[FR-002, US3-AS2] the 11th league admin or open invite is refused: SM017 admin_limit');
select is(tests.q($$select count(*) from app.league_invite where token_hash = tests.league_admin_token('f8')$$) || '/' || tests.q($$select count(*) from audit.entry where action = 'league_invite.created' and after ->> 'inviteeName' = 'Fill 8'$$), '0/0',
  '[FR-002] ... and nothing is written (no invite, no entry)');
select is(tests.err($$insert into app.league_membership (league_id, adult_id, role) select tests.league_id('HCYFL'), tests.uid('hal'), i.role from app.league_invite i limit 1$$), 'SM017',
  '[FR-002, data-model §2.3] the limit also holds for a membership written directly (the trigger, not the command): SM017');
select is(tests.err($$select tests.op_league_invite('Hill Country', 'hc1', 'Hill One')$$), 'none', '[FR-002] the limit is per league: Hill Country (3 admins) still takes an invite');
-- accepting an open invite at the limit leaves the total unchanged (invite -> membership), so it is allowed
select is(tests.q_as('ned', $$select app.accept_league_invite(tests.league_admin_token('f1'))$$), 'admin',
  '[FR-002] at 10, accepting one of the open invites is allowed (the invite stops counting as the membership starts)');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'Fill 8', 'email', 'f8@invite.example.test', tests.league_admin_token('f8'))$$), 'SM017',
  '[FR-002] ... still 10, still refused');
select is(tests.err_as('sm_operator', $$select ops.revoke_league_invite(tests.league_invite_id('f7'))$$), 'none', '[FR-002, FR-003] the operator cancels one open invite');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'Fill 9', 'email', 'f9@invite.example.test', tests.league_admin_token('f9'))$$), 'none',
  '[FR-002] ... which frees a place');
select is(tests.err_as('sm_operator', $$select ops.create_league_admin_invite(tests.league_id('HCYFL'), 'Fill 10', 'email', 'f10@invite.example.test', tests.league_admin_token('f10'))$$), 'SM017',
  '[FR-002] ... exactly one');

select * from finish();
rollback;
