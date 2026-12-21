-- 021_org_invariants.sql  (T010, tests-first; FR-001, FR-005, FR-009, FR-014, FR-016, FR-017, FR-018, FR-021, Principle IV)
-- Database-enforced invariants of feature 002: audit coverage of the new tables, at least one active admin (with the
-- operator exemption), the admin-invite state machine, the limit of 10 admins plus open invites, one active factor
-- per adult, and the check constraints and keys of the new tables.
-- Source: data-model 002 §3, §5.2-§5.6, §6.4. Direct DML here is done as the table owner on purpose: the invariants
-- must hold even when a command is bypassed. The world is tests.seed_world() (00001_helpers.sql header).
begin;
select plan(82);

-- ---------------------------------------------------------------------------------------------------------
-- A. Audit coverage of the new tables (data-model 002 §5.6). Must run BEFORE the seed: the trigger looks for any
--    audit.entry with this transaction's txid, and the seed's commands write entries.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.deferred_err($$insert into app.league (name) values ('Orphan League')$$), 'SM013',
  '[FR-021, Principle IV] a league inserted with no audit entry in the transaction fails at commit with SM013');
select is(tests.deferred_err($$with l as (insert into app.league (name) values ('Orphan League') returning id)
                                insert into app.organization (league_id, name) select id, 'Orphan Org' from l$$), 'SM013',
  '[FR-021, Principle IV] an organization inserted with no audit entry fails at commit with SM013');

select tests.seed_world_or_diag();

select is(tests.deferred_err($$select count(*) from app.organization$$), 'none',
  '[FR-021] after the seed every deferred invariant holds at commit (audit coverage on 7 more tables, at least one admin per org)');
select is(tests.deferred_err($$update app.league set updated_at = now() where id = tests.league_id('HCYFL')$$), 'none',
  '[FR-021] a covered change in a transaction that also holds an audit entry commits');

-- ---------------------------------------------------------------------------------------------------------
-- B. At least one active admin (FR-017, data-model 002 §5.2). Rams has one admin (ida); Chargers has hal and ida.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('hal')
                                where id = (select tests.membership_id('ida', 'Rams'))$$), 'SM021',
  '[FR-017] taking the only admin of Rams away (removed) fails at commit with SM021');
select is(tests.deferred_err($$update app.membership set status = 'left', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('ida')
                                where id = (select tests.membership_id('ida', 'Rams'))$$), 'SM021',
  '[FR-017] the only admin leaving (left) fails at commit with SM021');
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('hal')
                                where organization_id = tests.org_id('Chargers') and status = 'active' and role = 'org_admin'$$), 'SM021',
  '[FR-017] taking away both admins of Chargers in one transaction fails at commit with SM021');
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('hal')
                                where id = (select tests.membership_id('ida', 'Chargers'))$$), 'none',
  '[FR-012] removing one of two admins is fine (hal remains)');
select is(tests.q($$select count(*) from app.membership where organization_id = tests.org_id('Chargers') and status = 'active' and role = 'org_admin'$$), '1',
  '[FR-017] ... and that change committed within the transaction: hal is the only active admin of Chargers now');
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('hal')
                                where id = (select tests.membership_id('hal', 'Chargers'))$$), 'SM021',
  '[FR-017] ... so taking hal away next is refused: no matter how many steps, the last admin stays');
select tests.err($$update app.membership set status = 'active', ended_at = null, ended_by_kind = null, ended_by_adult_id = null
                    where id = (select tests.membership_id('ida', 'Chargers', 'removed'))$$);
select is(tests.deferred_err($$with l as (insert into app.league (name) values ('Fresh League') returning id)
                                insert into app.organization (league_id, name) select id, 'Fresh Org' from l$$), 'none',
  '[FR-003, data-model 002 §5.2] a new organization with no admin yet is fine: the trigger fires only on a status change away from active');

-- ---------------------------------------------------------------------------------------------------------
-- C. Table constraints and keys (data-model 002 §3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$update app.league set name = '   ' where id = tests.league_id('HCYFL')$$), '23514', '[FR-001] a league name cannot be blank');
select is(tests.err($$update app.league set name = repeat('x', 101) where id = tests.league_id('HCYFL')$$), '23514', '[FR-001] a league name is at most 100 characters');
select is(tests.err($$update app.organization set name = '' where id = tests.org_id('Chargers')$$), '23514', '[FR-001] an organization name cannot be blank');
select is(tests.err($$insert into app.organization (league_id, name) values (gen_random_uuid(), 'Nowhere')$$), '23503', '[FR-001] an organization belongs to a league that exists');
select is(tests.err($$delete from app.league where id = tests.league_id('Hill Country')$$), '23503', '[FR-001] a league with organizations cannot be deleted (restrict)');
select is(tests.err($$delete from app.organization where id = tests.org_id('Mustangs')$$), '23503', '[FR-005] an organization with memberships cannot be deleted (restrict)');

select is(tests.err($$update app.membership set status = 'removed' where id = (select tests.membership_id('hal', 'Chargers'))$$), '23514',
  '[data-model 002 §3.3] check: status active <=> ended_at is null (removed without ended_at)');
select is(tests.err($$update app.membership set ended_at = now() where id = (select tests.membership_id('hal', 'Chargers'))$$), '23514',
  '[data-model 002 §3.3] check: status active <=> ended_at is null (active with ended_at)');
select is(tests.err($$update app.membership set status = 'removed', ended_at = now() where id = (select tests.membership_id('hal', 'Chargers'))$$), '23514',
  '[data-model 002 §3.3] check: status active <=> ended_by_kind is null (removed without who)');
select is(tests.err($$insert into app.membership (organization_id, adult_id) values (tests.org_id('Mustangs'), tests.uid('dana'))$$), '23505',
  '[FR-005] an adult has at most one active org_admin membership per organization');
select is(tests.err($$insert into app.membership (organization_id, adult_id) values (gen_random_uuid(), tests.uid('olga'))$$), '23503',
  '[FR-005] a membership belongs to an organization that exists');
select is(tests.q($$select role::text || '/' || status::text from app.membership where id = (select tests.membership_id('dana', 'Mustangs'))$$), 'org_admin/active',
  '[FR-005] role and status are org_admin and active as the invite created them');

select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invitee_name, token_hash)
                       values (tests.org_id('Chargers'), 'adult', 'x1', sha256('x1'::bytea))$$), '23514',
  '[data-model 002 §3.4] check: an adult inviter must name the adult');
select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                       values (tests.org_id('Chargers'), 'operator', tests.uid('hal'), 'x2', sha256('x2'::bytea))$$), '23514',
  '[data-model 002 §3.4] check: an operator invite names no adult');
select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                       values (tests.org_id('Chargers'), 'adult', tests.uid('hal'), 'x3', '\x0102'::bytea)$$), '23514',
  '[FR-014] a token hash is exactly 32 bytes');
select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                       values (tests.org_id('Chargers'), 'adult', tests.uid('hal'), 'x4', tests.admin_token('hal'))$$), '23505',
  '[FR-014] a token hash is unique');
select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                       values (tests.org_id('Chargers'), 'adult', tests.uid('hal'), '   ', sha256('x5'::bytea))$$), '23514', '[FR-013] an invitee name cannot be blank');
select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                       values (tests.org_id('Chargers'), 'adult', tests.uid('hal'), repeat('n', 101), sha256('x6'::bytea))$$), '23514',
  '[FR-013] an invitee name is at most 100 characters');
select is(tests.err($$update app.admin_invite set close_reason = 'bogus' where id = tests.admin_invite_id('lee')$$), '23514',
  '[data-model 002 §3.4] close_reason can only be already_admin');
select is(tests.q($$select (expires_at = created_at + interval '7 days')::text || '/' || status::text from app.admin_invite where id = tests.admin_invite_id('lee')$$),
  'true/pending', '[FR-014] an invite expires 7 days after creation and starts pending');
select is(tests.q($$select contact_kind::text || '/' || contact_value from app.admin_invite_contact where invite_id = tests.admin_invite_id('lee')$$),
  'email/lee@pgtap.example.test', '[FR-013] the invitee contact is kept as typed (email, 025: invites are email only)');
select is(tests.err($$with i as (insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                                  values (tests.org_id('Chargers'), 'adult', tests.uid('hal'), 'c1', sha256('c1'::bytea)) returning id, organization_id)
                       insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
                       select id, organization_id, 'email', 'not-an-email' from i$$), '23514',
  '[FR-013] a malformed email contact is refused by the table too (same checks as guardian_invite_contact)');
select is(tests.err($$delete from app.admin_invite where id = tests.admin_invite_id('lee')$$), 'none',
  '[data-model 002 §3.5] the contact row goes with its invite (on delete cascade; the audit trail lives in audit.entry)');
select is(tests.q($$select count(*) from app.admin_invite_contact where invite_id is not null and not exists
                      (select 1 from app.admin_invite i where i.id = invite_id)$$), '0', '[data-model 002 §3.5] ... leaving no orphan contact');

-- ---------------------------------------------------------------------------------------------------------
-- D. The admin-invite state machine (data-model 002 §5.3). Open units in Chargers: hal, ida (+ ida's row removed
--    above is irrelevant here) and the open invites made below; every invite is closed again before the next.
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.make_admin_invite('Chargers', 'hal', 's' || n) from generate_series(1, 5) n$$);
select tests.become_owner();
select is(tests.q($$select count(*) from app.admin_invite where invitee_name ~ '^s[1-5]$' and status = 'pending'$$), '5',
  '[FR-013] five open invites s1..s5 exist for the transitions below');

select is(tests.err($$update app.admin_invite set status = 'pending' where id = tests.admin_invite_id('hal')$$), 'SM007',
  '[FR-014] confirmed is terminal: confirmed -> pending raises SM007');
select is(tests.err($$update app.admin_invite set status = 'confirmed', decided_at = now() where id = tests.admin_invite_id('s1')$$), 'SM007',
  '[FR-016, 025] pending -> confirmed needs an accepter: with none it raises SM007');
select is(tests.err($$update app.admin_invite set status = 'expired' where id = tests.admin_invite_id('s1')$$), 'SM007',
  '[data-model 002 §3.4] expiry is lazy: nothing writes status expired');
select is(tests.err($$update app.admin_invite set status = 'awaiting_confirmation', accepted_by_adult_id = tests.uid('olga'), accepted_at = now(),
                           acceptance_expires_at = now() + interval '7 days' where id = tests.admin_invite_id('s1')$$), 'SM007',
  '[025] pending -> awaiting_confirmation is no longer a transition: SM007');
select tests.err($$update app.admin_invite_contact set contact_value = 'ida@pgtap.example.test' where invite_id = tests.admin_invite_id('s1')$$);
select is(tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('ida')
                       where id = tests.admin_invite_id('s1')$$), 'SM007',
  '[Edge: invitee is already an admin] an active admin of the org cannot be the accepter (the invite closes instead)');
select is(tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('hal')
                       where id = tests.admin_invite_id('s1')$$), 'SM010',
  '[FR-016] nobody accepts their own invite: accepter = inviter raises SM010');
select is(tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('olga')
                       where id = tests.admin_invite_id('s1')$$), 'SM058',
  '[025, FR-003] pending -> confirmed by someone who is not the invited address raises SM058');
select tests.err($$update app.admin_invite_contact set contact_value = 'olga@pgtap.example.test' where invite_id = tests.admin_invite_id('s1')$$);
select is(tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('olga')
                       where id = tests.admin_invite_id('s1')$$), 'none',
  '[US2-2, 025] pending -> confirmed by the invited address is allowed, in one step');
select is(tests.q($$select (accepted_at is not null and decided_at is not null and decided_by_adult_id is null
                            and acceptance_expires_at is null)::text from app.admin_invite where id = tests.admin_invite_id('s1')$$), 'true',
  '[025] the trigger stamps accepted_at and decided_at, and leaves no decider and no acceptance window');
select is(tests.err($$update app.admin_invite set status = 'pending' where id = tests.admin_invite_id('s1')$$), 'SM007',
  '[FR-016] confirmed is terminal: confirmed -> pending is not a transition');
select is(tests.err($$update app.admin_invite set status = 'rejected', decided_by_adult_id = tests.uid('hal'), decided_at = now()
                       where id = tests.admin_invite_id('s1')$$), 'SM007',
  '[025] confirmed -> rejected is not a transition (nobody rejects an acceptance any more)');

select is(tests.err($$update app.admin_invite set status = 'revoked', close_reason = 'already_admin', closed_by_kind = 'adult',
                           closed_by_adult_id = tests.uid('olga'), closed_at = now() where id = tests.admin_invite_id('s2')$$), 'SM007',
  '[Edge: invitee is already an admin] an already_admin close names an accepter who really is an admin (olga is not)');
select is(tests.err($$update app.admin_invite set status = 'revoked', close_reason = 'already_admin', closed_by_kind = 'adult',
                           closed_by_adult_id = tests.uid('hal'), closed_at = now() where id = tests.admin_invite_id('s2')$$), 'none',
  '[Edge: invitee is already an admin] a pending invite closes with close_reason already_admin when the accepter is an active admin (hal)');
select is(tests.err($$update app.admin_invite set status = 'declined' where id = tests.admin_invite_id('s2')$$), 'SM007', '[FR-014] revoked is terminal');

select is(tests.err($$update app.admin_invite set status = 'declined', closed_by_kind = 'adult', closed_by_adult_id = tests.uid('olga'), closed_at = now()
                       where id = tests.admin_invite_id('s3')$$), 'none', '[US2-4] pending -> declined is allowed');
select is(tests.err($$update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = tests.uid('hal'), closed_at = now()
                       where id = tests.admin_invite_id('s3')$$), 'SM007', '[US2-4] declined is terminal');

select is(tests.err($$update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = tests.uid('hal'), closed_at = now()
                       where id = tests.admin_invite_id('s4')$$), 'none', '[US2-3] pending -> revoked by an admin is allowed');
select is(tests.err($$update app.admin_invite set status = 'declined' where id = tests.admin_invite_id('s4')$$), 'SM007', '[US2-4] revoked is terminal');

select tests.err($$update app.admin_invite set expires_at = now() - interval '1 minute' where id = tests.admin_invite_id('s5')$$);
select is(tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('olga')
                       where id = tests.admin_invite_id('s5')$$), 'SM007',
  '[FR-014, US2-4] an invite older than 7 days (effective status expired) cannot be accepted');
select is(tests.err($$update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = tests.uid('hal'), closed_at = now()
                       where id = tests.admin_invite_id('s5')$$), 'SM007', '[FR-014] ... nor revoked: an expired invite is dead');

-- operator invite: pending -> confirmed without a confirmation step (US1-2)
select tests.err($$select ops.create_org(tests.league_id('HCYFL'), 'Spare')$$);
select tests.err($$select tests.op_invite('Spare', 'op1', 'email', 'olga@pgtap.example.test')$$);
select is(tests.err($$update app.admin_invite set status = 'confirmed', accepted_by_adult_id = tests.uid('olga'), accepted_at = now(), decided_at = now()
                       where id = tests.admin_invite_id('op1')$$), 'none',
  '[US1-2] an operator invite goes pending -> confirmed at once (the invited address accepts)');
select is(tests.err($$update app.admin_invite set status = 'awaiting_confirmation' where id = tests.admin_invite_id('op1')$$), 'SM007', '[US1-2] confirmed is terminal');

-- ---------------------------------------------------------------------------------------------------------
-- E. At most 10 admins plus open invites (FR-018, data-model 002 §5.4). Rams starts with ida = 1 unit.
-- ---------------------------------------------------------------------------------------------------------
select tests.err(format($$select tests.make_admin_invite('Rams', 'ida', 'l%s', 'email', %L)$$, n,
                         case when n = 1 then 'olga@pgtap.example.test' end)) from generate_series(1, 9) n;   -- 1 + 9 = 10
select tests.authenticate_as_adult('ida');
select is(tests.q($$select count(*) from app.admin_invite where organization_id = tests.org_id('Rams') and status = 'pending' and invitee_name ~ '^l[0-9]+$'$$), '9',
  '[FR-018] nine open invites fit next to the one admin (10 units)');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Rams'), null::uuid, 'l10', 'email', 'l10@invite.example.test', tests.admin_token('l10'))$$), 'SM017',
  '[FR-018] the 11th unit is refused with SM017');
select tests.become_owner();
select tests.err($$update app.admin_invite set expires_at = now() - interval '1 minute' where id = tests.admin_invite_id('l9')$$);
select tests.authenticate_as_adult('ida');
select is(tests.err($$select app.create_admin_invite(tests.org_id('Rams'), null::uuid, 'l10', 'email', 'l10@invite.example.test', tests.admin_token('l10'))$$), 'none',
  '[FR-018, §3.4] an expired invite does not count: the invite fits again');
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.accept_admin_invite(tests.admin_token('l1'))$$), 'none',
  '[FR-018] accepting at the limit is net zero (one unit moves from invite to admin at once): no SM017');
select tests.become_owner();
select is(tests.q($$select (select count(*) from app.membership where organization_id = tests.org_id('Rams') and status = 'active' and role = 'org_admin')
                           + (select count(*) from app.admin_invite_v where organization_id = tests.org_id('Rams')
                                and effective_status in ('pending','awaiting_confirmation'))$$), '10',
  '[FR-018] units after the accept: 2 admins + l2..l8 and l10 (8 invites) = 10; expired l9 and confirmed l1 are not open');
select is(tests.err($$insert into app.membership (organization_id, adult_id) values (tests.org_id('Rams'), tests.uid('evan'))$$), 'SM017',
  '[FR-018] a direct membership insert above the limit is refused too (trigger on membership)');
select is(tests.err($$insert into app.admin_invite (organization_id, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
                       values (tests.org_id('Rams'), 'adult', tests.uid('ida'), 'l11', sha256('l11'::bytea))$$), 'SM017',
  '[FR-018] a direct invite insert above the limit is refused too (trigger on admin_invite)');

-- ---------------------------------------------------------------------------------------------------------
-- F. One active factor per adult (FR-009, data-model 002 §5.5, §3.6, §3.8, §3.9)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('hal'), tests.session_id('hal'), tests.uid('hal:factor'), 'passkey')$$), 'SM020',
  '[FR-009] enrolling a second factor while one is active raises SM020 mfa_already_enrolled (before the unique index)');
select is(tests.err($$insert into app.mfa_factor (adult_id, auth_factor_id, kind) values (tests.uid('hal'), gen_random_uuid(), 'passkey')$$), '23505',
  '[FR-009] the unique index mfa_factor_one_active refuses a second active factor');
select is(tests.err($$update app.mfa_factor set status = 'removed' where adult_id = tests.uid('hal')$$), '23514',
  '[data-model 002 §3.6] check: status active <=> removed_at is null');
select is(tests.err($$insert into app.mfa_factor (adult_id, auth_factor_id, kind, status, removed_at, removed_reason, removed_by_kind)
                       values (tests.uid('hal'), tests.uid('hal:factor'), 'passkey', 'removed', now(), 'operator_reset', 'operator')$$), '23505',
  '[data-model 002 §3.6] auth_factor_id is unique: one record per gotrue factor');
select tests.err($$select count(*) from ops.reset_mfa(tests.uid('hal'))$$);
select is(tests.q($$select status::text || '/' || removed_reason::text || '/' || removed_by_kind::text from app.mfa_factor where adult_id = tests.uid('hal')$$),
  'removed/operator_reset/operator', '[FR-004, FR-010] the operator reset marks the factor removed with its reason');
select is(tests.err($$insert into app.mfa_factor (adult_id, auth_factor_id, kind) values (tests.uid('hal'), gen_random_uuid(), 'totp')$$), 'none',
  '[FR-010] after a removal a new active factor can be recorded (history stays: two rows for hal)');
select is(tests.q($$select count(*) from app.mfa_factor where adult_id = tests.uid('hal')$$), '2', '[Principle IV] the removed factor row is kept as history');
select is(tests.err($$insert into app.mfa_failure (adult_id, kind) values (tests.uid('ida'), 'bogus')$$), '23514',
  '[FR-008] a failure is of kind mfa');
select is(tests.err($$insert into app.mfa_failure (adult_id, kind) values (tests.uid('ida'), 'mfa')$$), 'none',
  '[FR-008] bookkeeping rows need no audit entry (the lockout itself is audited)');
select is(tests.err($$insert into app.mfa_check (session_id, adult_id, factor_id, passed_at)
                       select session_id, adult_id, factor_id, now() from app.mfa_check where adult_id = tests.uid('ida')$$), '23505',
  '[FR-007] one check per session (session_id is the key; re-checks upsert)');

-- ---------------------------------------------------------------------------------------------------------
-- G. A removed member can come back as a new row; the history stays (data-model 002 §3.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$insert into app.membership (organization_id, adult_id) values (tests.org_id('Chargers'), tests.uid('kim'))$$), 'none',
  '[FR-004, FR-005] a removed admin can be given a new membership row (an operator restore or a new invite)');
select is(tests.q($$select string_agg(status::text, ',' order by status::text) from app.membership
                     where adult_id = tests.uid('kim') and organization_id = tests.org_id('Chargers')$$), 'active,removed',
  '[Principle IV] the old removed row keeps the history next to the new active one');

-- ---------------------------------------------------------------------------------------------------------
-- H. Last-resort rules and names (run last: they change what the lookups above would find)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('hal')
                                where organization_id = tests.org_id('Rams') and status = 'active' and role = 'org_admin'$$), 'SM021',
  '[FR-017] Rams now has two admins (ida, olga); taking both away without the operator marker fails with SM021');
select tests.err($$select set_config('app.actor', 'operator', true)$$);
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'operator'
                                where organization_id = tests.org_id('Rams') and status = 'active' and role = 'org_admin'$$), 'none',
  '[FR-004, FR-017] the operator may take the last admins away: app.actor = operator, session user a member of sm_operator, role none');
select tests.err($$select set_config('app.actor', '', true)$$);
select is(tests.deferred_err($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'operator'
                                where organization_id = tests.org_id('Chargers') and status = 'active' and role = 'org_admin'$$), 'SM021',
  '[FR-017] ... but once the marker is cleared the invariant bites again (Chargers keeps its admins)');
select is(tests.err($$insert into app.league (name) values ('HCYFL')$$), 'none', '[FR-001] league names need not be unique');
select is(tests.err($$insert into app.organization (league_id, name) values (tests.league_id('Hill Country'), 'Chargers')$$), 'none',
  '[FR-001] organization names need not be unique across leagues');

select * from finish();
rollback;
