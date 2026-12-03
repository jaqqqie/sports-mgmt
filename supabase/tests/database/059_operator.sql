-- 059_operator.sql  (T010, tests-first; FR-001, FR-003, FR-004, FR-015, FR-017, SI-5, Principle I and IV)
-- The operator's functions (schema ops): callable ONLY by the login role sm_operator, writing as "Sports app team"
-- (data-model 002 §1, §6.4; research R3). The pgTAP owner sits in sm_operator (seed-roles / 00001_helpers grant
-- `sm_operator to postgres with set true`), so the tests switch to the role with SET ROLE: tests.act_as('sm_operator').
-- World: Chargers {hal, ida} + lee pending + mia awaiting, Mustangs {dana, jon}, Rams {ida}; kim removed from Chargers.
begin;
select plan(123);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Who may call what (FR-003): sm_operator only, and sm_operator reaches nothing else
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(p.persona, c.sql), '42501', format('[FR-003] %s cannot execute ops.%s', p.persona, c.name))
  from (values ('anon'), ('hal'), ('api_service'), ('service_role')) p(persona)
  cross join (values
    ('create_league',       'select ops.create_league(''x'')'),
    ('rename_league',       'select ops.rename_league(gen_random_uuid(), ''x'')'),
    ('create_org',          'select ops.create_org(gen_random_uuid(), ''x'')'),
    ('rename_org',          'select ops.rename_org(gen_random_uuid(), ''x'')'),
    ('create_admin_invite', 'select ops.create_admin_invite(gen_random_uuid(), ''x'', ''email'', ''x@invite.example.test'', sha256(''x''::bytea))'),
    ('revoke_admin_invite', 'select ops.revoke_admin_invite(gen_random_uuid())'),
    ('remove_admin',        'select ops.remove_admin(gen_random_uuid())'),
    ('restore_admin',       'select ops.restore_admin(gen_random_uuid())'),
    ('reset_mfa',           'select * from ops.reset_mfa(gen_random_uuid())'),
    ('find_adult',          'select * from ops.find_adult(''x@y.z'')'),
    ('list_orgs',           'select * from ops.list_orgs()'),
    ('org_overview',        'select * from ops.org_overview(gen_random_uuid())')
  ) c(name, sql)
 order by p.persona, c.name;
select is(tests.err_as('sm_operator', $$select app.create_admin_invite(tests.org_id('Rams'), null::uuid, 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), '42501',
  '[FR-003, data-model 002 §1] the operator role cannot call app.* commands (no usage on app)');
select is(tests.err_as('sm_operator', $$select count(*) from app.organization$$) || '/' || tests.err_as('sm_operator', $$select count(*) from audit.entry$$)
          || '/' || tests.err_as('sm_operator', $$select authz.mfa_fresh()$$), '42501/42501/42501',
  '[FR-003, Principle I] ... nor read a table or an authz function: the operator reaches data only through ops.*');
select is(tests.err_as('sm_operator', $$delete from app.membership$$) || '/' || tests.err_as('sm_operator', $$update audit.entry set action = 'x'$$), '42501/42501',
  '[Principle IV] ... nor write a table or touch the audit trail directly');
select is(tests.q_as('sm_operator', $$select count(*) from ops.list_orgs()$$), '3', '[FR-003] sm_operator can run an ops function (the three organizations of the world)');
select is(tests.q_as('sm_operator', $$select current_user$$), 'sm_operator', 'fixture: the tests really run as sm_operator (SET ROLE)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Reads for the operator's checks: list_orgs, org_overview, find_adult (before anything changes)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('ops.list_orgs()'::regprocedure)$$),
  'TABLE(league_id uuid, league_name text, org_id uuid, org_name text, active_admins integer, open_invites integer)', '[FR-004] list_orgs: leagues, orgs, admin and invite counts');
select is(tests.qrows_as('sm_operator', $$select league_name || '/' || org_name || ':' || active_admins || ':' || open_invites from ops.list_orgs()$$),
  tests.srt('HCYFL/Chargers:2:2', 'HCYFL/Mustangs:2:0', 'Hill Country/Rams:1:0'),
  '[FR-004] hand count: Chargers has hal and ida active (kim removed) and two open invites (lee pending, mia awaiting); Mustangs dana and jon; Rams ida');
select is(tests.q($$select pg_get_function_result('ops.find_adult(text)'::regprocedure)$$), 'TABLE(adult_id uuid, first_name text, last_name text)',
  '[FR-004, Principle II] find_adult returns an id and a name, never the email or phone it was found by');
select is(tests.qrows_as('sm_operator', $$select (adult_id = tests.uid('hal'))::text || ':' || first_name || ':' || last_name from ops.find_adult('hal@pgtap.example.test')$$), 'true:Hal:Hill',
  '[FR-004] find_adult finds an adult by exact email');
select is(tests.qrows_as('sm_operator', $$select first_name from ops.find_adult('  HAL@PGTAP.EXAMPLE.TEST ')$$), 'Hal', '[FR-004] ... case-insensitively (the email is lower-cased)');
select is(tests.qrows_as('sm_operator', $$select first_name from ops.find_adult('hal@')$$), '<none>', '[FR-004] ... but only an exact match: a part of an address finds nobody');
select is(tests.qrows_as('sm_operator', $$select first_name from ops.find_adult('nobody@pgtap.example.test')$$), '<none>', '[FR-004] an unknown email finds nobody');
select is(tests.q($$select pg_get_function_result('ops.org_overview(uuid)'::regprocedure)$$), 'TABLE(kind text, id uuid, name text, status text, since timestamp with time zone, mfa text)',
  '[FR-004] org_overview: kind, id, name, status, since and the second-step state');
select is(tests.qrows_as('sm_operator', $$select name || ':' || status || ':' || coalesce(mfa, '-') from ops.org_overview(tests.org_id('Chargers'))
                                          where kind ilike '%admin%' and kind not ilike '%invite%' and status = 'active'$$) ~ 'Hal Hill:active:[^,]*passkey.*Ida Ito:active:[^,]*totp', true,
  '[FR-004] the overview lists the active admins with their second step (hal: passkey, ida: authenticator app)');
select is(tests.qrows_as('sm_operator', $$select name || ':' || status from ops.org_overview(tests.org_id('Chargers')) where kind ilike '%invite%'$$),
  tests.srt('lee:pending', 'mia:awaiting_confirmation'), '[FR-004] ... and the open invites by the invitee''s name and status');

-- ---------------------------------------------------------------------------------------------------------
-- 3. League and organization (FR-001, FR-003)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.q_as('sm_operator', $$select (ops.create_league('Op League') is not null)::text$$), 'true', '[FR-003] the operator creates a league');
select is(tests.q($$select count(*) from app.league where name = 'Op League'$$), '1', '[FR-001] ... which exists');
select is(tests.err_as('sm_operator', $$select ops.create_league('   ')$$), 'SM009', '[FR-001] a blank league name is refused');
select is(tests.err_as('sm_operator', $$select ops.create_league(repeat('x', 101))$$), 'SM009', '[FR-001] a league name over 100 characters is refused');
select is(tests.err_as('sm_operator', $$select ops.rename_league(gen_random_uuid(), 'Nope')$$), 'SM001', '[FR-003] renaming a league that does not exist: SM001');
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('Op League'), '')$$), 'SM009', '[FR-001] a blank new name is refused');
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('Op League'), 'Op League 2')$$), 'none', '[FR-003] the operator renames a league');
select is(tests.q($$select count(*) from app.league where name = 'Op League 2'$$), '1', '[FR-003] ... and the name changed');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[FR-019] a league nobody administers notifies nobody');

select is(tests.q_as('sm_operator', $$select (ops.create_org(tests.league_id('Op League 2'), 'Op Org') is not null)::text$$), 'true', '[FR-003] the operator creates an organization under a league');
select is(tests.q($$select (league_id = tests.league_id('Op League 2'))::text from app.organization where name = 'Op Org'$$), 'true', '[FR-001] ... which belongs to that league');
select is(tests.err_as('sm_operator', $$select ops.create_org(gen_random_uuid(), 'Orphan')$$), 'SM001', '[FR-001] an organization needs a league that exists: SM001');
select is(tests.err_as('sm_operator', $$select ops.create_org(tests.league_id('Op League 2'), ' ')$$), 'SM009', '[FR-001] a blank organization name is refused');
select is(tests.err_as('sm_operator', $$select ops.rename_org(gen_random_uuid(), 'Nope')$$), 'SM001', '[FR-003] renaming an organization that does not exist: SM001');
select is(tests.err_as('sm_operator', $$select ops.rename_org(tests.org_id('Op Org'), repeat('y', 101))$$), 'SM009', '[FR-001] a new organization name over 100 characters is refused');
select is(tests.err_as('sm_operator', $$select ops.rename_org(tests.org_id('Op Org'), 'Op Org 2')$$), 'none', '[FR-003] the operator renames an organization');
select is(tests.q($$select count(*) from app.organization where name = 'Op Org 2' and league_id = tests.league_id('Op League 2')$$), '1', '[FR-001] ... and it stays in its league (no command moves it)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. First-admin invites (FR-003, FR-004, SI-5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Op Org 2'), 'first', 'email', '  First@Invite.Example.Test ', tests.admin_token('first'))$$), 'none',
  '[US1-1, FR-003] the operator invites the first admin of an organization with none');
select is(tests.q($$select inviter_kind::text || '/' || (invited_by_adult_id is null)::text || '/' || status::text || '/' || (expires_at = created_at + interval '7 days')::text || '/' || role::text
                      from app.admin_invite where id = tests.admin_invite_id('first')$$), 'operator/true/pending/true/org_admin',
  '[US1-2, FR-014, FR-015] the invite is by the operator (no adult named), pending, 7 days, org_admin');
select is(tests.q($$select contact_kind::text || '/' || contact_value from app.admin_invite_contact where invite_id = tests.admin_invite_id('first')$$), 'email/first@invite.example.test',
  '[FR-013] the contact is kept trimmed and lower-cased');
select is(tests.err_detail_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Chargers'), 'second', 'email', 'second@invite.example.test', tests.admin_token('second'))$$), 'SM009:org_has_admins',
  '[SI-5, FR-004] an organization that has an admin is refused with SM009 detail org_has_admins (admins invite co-admins themselves)');
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Op Org 2'), 'dupe', 'email', 'dupe@invite.example.test', tests.admin_token('first'))$$), '23505', '[FR-014] a token hash is unique');
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Op Org 2'), 'x', 'email', 'not-an-email', tests.admin_token('x'))$$), 'SM009', '[FR-013] a malformed contact is refused');
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Op Org 2'), '', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM009', '[FR-013] a blank name is refused');
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(gen_random_uuid(), 'x', 'email', 'x@invite.example.test', tests.admin_token('x'))$$), 'SM001', '[FR-003] an organization that does not exist: SM001');
select is(tests.err_as('sm_operator', $$select ops.revoke_admin_invite(tests.admin_invite_id('first'))$$), 'none', '[FR-004] the operator revokes a first-admin invite (a lost link)');
select is(tests.q($$select status::text || '/' || closed_by_kind::text || '/' || (closed_by_adult_id is null)::text from app.admin_invite where id = tests.admin_invite_id('first')$$), 'revoked/operator/true',
  '[FR-004] the invite is revoked by the operator, no adult named');
select is(tests.q_as('olga', $$select state from app.lookup_admin_invite(tests.admin_token('first'))$$), 'invalid', '[FR-014] ... and the old link stops working at once');
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Op Org 2'), 'first again', 'email', 'first@invite.example.test', tests.admin_token('first-again'))$$), 'none',
  '[FR-004] a new first-admin invite for the same org (the lost link case)');

-- revoking an adult's invite: the admins are told
select tests.mark();
select is(tests.err_as('sm_operator', $$select ops.revoke_admin_invite(tests.admin_invite_id('lee'))$$), 'none', '[FR-004] the operator revokes a co-admin''s pending invite');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), tests.srt('hal:admin_invite_revoked:admin', 'ida:admin_invite_revoked:admin'),
  '[FR-019] every admin is told (the actor is the operator, so nobody is excluded)');
select is(tests.err_as('sm_operator', $$select ops.revoke_admin_invite(tests.admin_invite_id('lee'))$$), 'SM007', '[FR-004] revoking twice: SM007');
select is(tests.err_as('sm_operator', $$select ops.revoke_admin_invite(tests.admin_invite_id('mia'))$$), 'SM007', '[FR-016] an accepted invite is rejected by an admin, not revoked: SM007');
select is(tests.err_as('sm_operator', $$select ops.revoke_admin_invite(gen_random_uuid())$$), 'SM001', '[FR-004] an invite that does not exist: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Removing, restoring, resetting (FR-004, FR-017)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('sm_operator', $$select ops.remove_admin(tests.membership_id('dana', 'Mustangs'))$$), 'none', '[FR-004] the operator removes dana from Mustangs (jon stays)');
select is(tests.q($$select status::text || '/' || ended_by_kind::text || '/' || (ended_by_adult_id is null)::text from app.membership where adult_id = tests.uid('dana') and organization_id = tests.org_id('Mustangs')$$),
  'removed/operator/true', '[FR-004, FR-015] removed by the operator, no adult named');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || (params ->> 'actorName') from tests.new_admin_notices()$$),
  tests.srt('dana:admin_removed:subject:Sports app team', 'jon:admin_removed:admin:Sports app team'),
  '[FR-004, FR-019] dana is told who removed her ("Sports app team"), and jon is told');
select is(tests.q_as('dana', $$select count(*) from app.child$$), '1', '[FR-005] dana, removed as an admin, still reads her own child');
select is(tests.err_as('sm_operator', $$select ops.remove_admin(tests.membership_id('dana', 'Mustangs', 'removed'))$$), 'SM001', '[FR-004] removing someone already removed: SM001');
select is(tests.err_as('sm_operator', $$select ops.remove_admin(gen_random_uuid())$$), 'SM001', '[FR-004] a membership that does not exist: SM001');
select is(tests.err_as('sm_operator', $$select ops.remove_admin(tests.membership_id('jon', 'Mustangs'))$$), 'none',
  '[FR-004, FR-017] the operator may take away the LAST admin (an adult cannot: SM018)');
select is(tests.q($$select count(*) from app.membership where organization_id = tests.org_id('Mustangs') and status = 'active' and role = 'org_admin'$$) || '/'
          || tests.q($$select count(*) from app.organization where id = tests.org_id('Mustangs')$$), '0/1', '[FR-017, Edge: every admin gone] the org stays, with no admin');
select is(tests.deferred_err($$select 1$$), 'none', '[FR-017, data-model 002 §5.2] the deferred backstop trigger lets the operator''s removal commit');
select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Mustangs'), 'newfirst', 'email', 'newfirst@invite.example.test', tests.admin_token('newfirst'))$$), 'none',
  '[FR-004, Edge: every admin gone] only the operator can invite a new first admin to an org with none');

select tests.mark();
select is(tests.q_as('sm_operator', $$select (ops.restore_admin(tests.membership_id('kim', 'Chargers', 'removed')) = tests.membership_id('kim', 'Chargers'))::text$$), 'true',
  '[FR-004] the operator restores kim: the call returns the new active membership');
select is(tests.q($$select (restored_from_id = tests.membership_id('kim', 'Chargers', 'removed'))::text || '/' || status::text from app.membership where id = tests.membership_id('kim', 'Chargers')$$), 'true/active',
  '[FR-004, data-model 002 §3.3] a new row points at the removed one; the removed row stays as history');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('kim') and organization_id = tests.org_id('Chargers')$$), '2', '[Principle IV] kim has two rows: removed and active');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('kim:admin_restored:subject', 'hal:admin_restored:admin', 'ida:admin_restored:admin'), '[FR-004, FR-019] kim and the admins are told');
select is(tests.qrows_as('kim', $$select name from app.organization$$), 'Chargers',
  '[FR-004] kim, who kept her passkey and a fresh check, reads Chargers again at once');
select is(tests.err_as('sm_operator', $$select ops.restore_admin(tests.membership_id('kim', 'Chargers'))$$) in ('SM001', 'SM007', 'SM009', 'SM015'), true,
  '[FR-004] restoring a membership that is active: refused');
select is(tests.err_as('sm_operator', $$select ops.restore_admin(tests.membership_id('kim', 'Chargers', 'removed'))$$) in ('SM001', 'SM007', 'SM009', 'SM015'), true,
  '[FR-004] restoring the old removed row while kim is active again: refused (one active membership per adult and org)');
select is(tests.err_as('sm_operator', $$select ops.restore_admin(gen_random_uuid())$$), 'SM001', '[FR-004] a membership that does not exist: SM001');
select is(tests.err_as('ida', $$select app.leave_org(tests.org_id('Chargers'))$$), 'none', 'fixture step: ida leaves Chargers (three admins: hal, ida, kim)');
select is(tests.err_as('sm_operator', $$select ops.restore_admin(tests.membership_id('ida', 'Chargers', 'left'))$$), 'none', '[FR-004] a departed (left) admin is restored too');

select tests.mark();
select is(tests.qrows_as('sm_operator', $$select (x = tests.uid('ida:factor'))::text from ops.reset_mfa(tests.uid('ida')) x$$), 'true',
  '[FR-004, FR-010] ops.reset_mfa returns the gotrue factor id for the CLI to delete');
select is(tests.q($$select status::text || '/' || removed_reason::text || '/' || removed_by_kind::text || '/' || (removed_by_adult_id is null)::text from app.mfa_factor where adult_id = tests.uid('ida')$$),
  'removed/operator_reset/operator/true', '[FR-004] the factor is removed by the operator');
select is(tests.q_as('ida', $$select authz.mfa_fresh()$$), 'false', '[FR-010] at once: ida is no longer fresh');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || (params ->> 'method') from tests.new_admin_notices()$$),
  tests.srt('ida:admin_mfa_reset:subject:operator', 'hal:admin_mfa_reset:admin:operator', 'kim:admin_mfa_reset:admin:operator'),
  '[FR-004, FR-019] ida and every other admin of her organizations (hal and kim in Chargers; no one else in Rams) are told, method operator');
select is(tests.err_as('sm_operator', $$select count(*) from ops.reset_mfa(gen_random_uuid())$$) in ('SM001', 'none'), true,
  '[FR-004] an adult that does not exist: refused or an empty result, never a stray factor deleted');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Everything the operator did is audited as the operator (details in 041)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from audit.entry where actor_kind = 'operator' and (actor_adult_id is not null or actor_display_name is distinct from 'Sports app team')$$)
          || '/' || tests.q($$select count(*) > 15 from audit.entry where actor_kind = 'operator'$$), '0/true',
  '[FR-003, FR-015] every audit entry the operator caused (seed and this file) names "Sports app team" and no adult');

select * from finish();
rollback;
