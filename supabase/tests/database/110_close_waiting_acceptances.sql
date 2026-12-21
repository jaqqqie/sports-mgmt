-- 110_close_waiting_acceptances.sql  (025 T001, tests-first; FR-011, FR-012 remedy, SC-004 for closures)
-- app.close_waiting_acceptances(): the one-time closure of acceptances that were waiting for confirmation when 025 shipped (data-model §6,
-- research R6). The waiting rows are planted with the transition trigger off (tests.plant_waiting, as tests.plant69 plants a head), because
-- no command can enter awaiting_confirmation any more.
--
-- World: tests.seed_invites_025() (in supabase/tests/database/00001_helpers.sql). Planted, by hand count:
--   guardian, child Kit (active guardians: gwen managing, nell):    fay, gus waiting (lapse in 7 days)          -> closed       2
--                                                                  ola waiting, lapsed a day ago (reads expired) -> left alone
--                                                                  pen pending                                   -> left alone
--   org Lions 025 (active admins: ana, cal):                        adel (admin role), cora (head coach of Alpha), rex (registrar) waiting -> closed 3
--                                                                  c1 on a registrar invite, lapsed a day ago     -> left alone
--                                                                  opend pending                                  -> left alone
--   org Tigers 025 (active admin: ben), a second tenant:            tess (registrar) waiting                      -> closed       1
--   closed in all: 2 + 3 + 1 = 6. Notices: a guardian row tells the accepter and every active guardian except her: 1 + 2 = 3, so 2 rows = 6;
--   a Lions row tells the accepter and both admins: 1 + 2 = 3, so 3 rows = 9; the Tigers row tells tess and ben: 1 + 1 = 2. Total 6 + 9 + 2 = 17.
begin;
select plan(45);

select tests.seed_invites_025_or_diag();

create temp table t110 (n int);

-- the invites (all through the commands as they stand after 025), then the waiting rows planted behind them
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'fay', 'fay@pgtap.example.test', 'mother')$$) || '/'
          || tests.err($$select tests.invite_to('Kit', 'gwen', 'gus', 'gus@pgtap.example.test', 'father')$$) || '/'
          || tests.err($$select tests.invite_to('Kit', 'gwen', 'ola', 'ola@pgtap.example.test', 'other')$$) || '/'
          || tests.err($$select tests.invite_to('Kit', 'gwen', 'pen', 'pen@pgtap.example.test', 'other')$$), 'none/none/none/none',
  'machinery: four guardian invites for Kit (gwen, nell + 4 open = 6 counted of 8)');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'adel', 'adel@pgtap.example.test')$$) || '/'
          || tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'cora', 'cora@pgtap.example.test', 'coach', tests.uid('i25:team:alpha'), 'head')$$) || '/'
          || tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'rex', 'rex@pgtap.example.test', 'registrar')$$) || '/'
          || tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'oexp', 'c1@pgtap.example.test', 'registrar')$$) || '/'
          || tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'opend', 'opend@pgtap.example.test', 'registrar')$$) || '/'
          || tests.err($$select tests.admin_invite_to('Tigers 025', 'ben', 'tess', 'tess@pgtap.example.test', 'registrar')$$), 'none/none/none/none/none/none',
  'machinery: five Lions invites and one Tigers invite');
select is(tests.err($$select tests.plant_waiting('guardian', tests.invite_id('fay'), 'fay')$$) || '/' || tests.err($$select tests.plant_waiting('guardian', tests.invite_id('gus'), 'gus')$$)
          || '/' || tests.err($$select tests.plant_waiting('guardian', tests.invite_id('ola'), 'ola', -1)$$), 'none/none/none',
  'machinery: fay and gus wait for confirmation; ola''s acceptance lapsed a day ago');
select is(tests.err($$select tests.plant_waiting('org', tests.admin_invite_id('adel'), 'adel')$$) || '/' || tests.err($$select tests.plant_waiting('org', tests.admin_invite_id('cora'), 'cora')$$)
          || '/' || tests.err($$select tests.plant_waiting('org', tests.admin_invite_id('rex'), 'rex')$$) || '/' || tests.err($$select tests.plant_waiting('org', tests.admin_invite_id('tess'), 'tess')$$)
          || '/' || tests.err($$select tests.plant_waiting('org', tests.admin_invite_id('oexp'), 'c1', -1)$$), 'none/none/none/none/none',
  'machinery: adel, cora, rex and tess wait; c1''s acceptance of oexp lapsed a day ago');
select is(tests.invite_status_of('guardian', 'fay') || '/' || tests.invite_status_of('org', 'cora') || '/' || tests.invite_status_of('org', 'tess'),
  'awaiting_confirmation/awaiting_confirmation/awaiting_confirmation', 'machinery: the planted rows read awaiting_confirmation');
select is(tests.q($$select effective_status::text from app.guardian_invite_v where invitee_name = 'ola'$$) || '/' || tests.q($$select effective_status::text from app.admin_invite_v where invitee_name = 'oexp'$$),
  'expired/expired', 'machinery: the lapsed acceptances read expired');

-- ---------------------------------------------------------------------------------------------------------
-- A. Who can call it, and the one edge the trigger keeps for it (data-model §2, §6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('ana', $$select app.close_waiting_acceptances()$$) || '/' || tests.err_as('anon', $$select app.close_waiting_acceptances()$$) || '/'
          || tests.err_as('service_role', $$select app.close_waiting_acceptances()$$) || '/' || tests.err_as('api_service', $$select app.close_waiting_acceptances()$$) || '/'
          || tests.err_as('sm_operator', $$select app.close_waiting_acceptances()$$), '42501/42501/42501/42501/42501',
  '[contracts §1] no client role can call the closure (an admin, anon, service_role, api_service, sm_operator)');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'revoked', close_reason = 'acceptance_closed' where invitee_name = 'fay'$$)$c$), 'none',
  '[data-model §2] awaiting_confirmation -> revoked is an edge when the reason is acceptance_closed and no adult closes it');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'revoked' where invitee_name = 'fay'$$)$c$), 'SM007',
  '[data-model §2] ... but not without that reason');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'revoked', close_reason = 'already_guardian' where invitee_name = 'fay'$$)$c$), 'SM007',
  '[data-model §2] ... nor with another reason');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'revoked', close_reason = 'acceptance_closed', closed_by_adult_id = tests.uid('gwen') where invitee_name = 'fay'$$)$c$), 'SM007',
  '[data-model §2] ... nor when an adult is named as the closer');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'revoked', close_reason = 'acceptance_closed' where invitee_name = 'ola'$$)$c$), 'SM007',
  '[data-model §2] ... nor for a lapsed acceptance (it needs the effective status awaiting_confirmation)');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'confirmed', decided_by_adult_id = tests.uid('gwen') where invitee_name = 'fay'$$)$c$), 'SM007',
  '[R4] awaiting_confirmation -> confirmed is gone: nobody can confirm a waiting acceptance any more');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.guardian_invite set status = 'rejected', decided_by_adult_id = tests.uid('gwen') where invitee_name = 'fay'$$)$c$), 'SM007',
  '[R4] ... nor reject it');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.admin_invite set status = 'revoked', close_reason = 'acceptance_closed' where invitee_name = 'cora'$$)$c$), 'none',
  '[data-model §2] the org invite has the same narrow edge');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.admin_invite set status = 'revoked' where invitee_name = 'cora'$$)$c$), 'SM007', '[data-model §2] ... and the same condition on the reason');
select is(tests.rb($$select 1$$, $c$tests.err($$update app.admin_invite set status = 'confirmed', decided_by_adult_id = tests.uid('ana') where invitee_name = 'cora'$$)$c$), 'SM007',
  '[R4] an admin can no longer confirm a waiting org acceptance');

-- ---------------------------------------------------------------------------------------------------------
-- B. The closure (FR-011): status, count, audit, notices
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
insert into t110 values (tests.audit_total());
select is(tests.q($$select app.close_waiting_acceptances()$$), '6', '[FR-011] it closes the six waiting acceptances (fay, gus, adel, cora, rex, tess) and returns that count');
select is(tests.audit_total() - (select n from t110), 6, '[FR-011, data-model §6 / §7] one audit entry per closed invite: 6 new entries');
select is(tests.invite_status_of('guardian', 'fay') || '/' || tests.invite_status_of('guardian', 'gus') || '/' || tests.invite_status_of('org', 'adel') || '/' || tests.invite_status_of('org', 'cora')
          || '/' || tests.invite_status_of('org', 'rex') || '/' || tests.invite_status_of('org', 'tess'), 'revoked/revoked/revoked/revoked/revoked/revoked',
  '[FR-011, R6] all six are revoked');
select is(tests.q($$select close_reason || '/' || (closed_by_adult_id is null)::text || '/' || (closed_at is not null)::text from app.guardian_invite where invitee_name = 'fay'$$),
  'acceptance_closed/true/true', '[data-model §1] guardian row: close_reason acceptance_closed, no adult closed it, closed_at stamped');
select is(tests.q($$select close_reason || '/' || closed_by_kind::text || '/' || (closed_by_adult_id is null)::text from app.admin_invite where invitee_name = 'cora'$$),
  'acceptance_closed/operator/true', '[data-model §6] org row: close_reason acceptance_closed, closed by the operator kind, no adult');
select is(tests.q($$select count(*) from app.guardianship where adult_id in (tests.uid('fay'), tests.uid('gus'))$$) || '/'
          || tests.q($$select count(*) from app.membership where adult_id in (tests.uid('adel'), tests.uid('cora'), tests.uid('rex'), tests.uid('tess')) and organization_id in (tests.org_id('Lions 025'), tests.org_id('Tigers 025'))$$),
  '0/0', '[FR-011, spec Edge Cases] closing grants nothing: the unchecked acceptances are closed, not approved');
select is(tests.q($$select (e.actor_kind) || '/' || (e.subject_adult_id = tests.uid('fay'))::text || '/' || (e.child_id = tests.child_of('gwen', 'Kit'))::text || '/' || (e.before ->> 'status')
                           || '/' || (e.after ->> 'status') || '/' || (e.after ->> 'closeReason')
                      from audit.entry e where e.action = 'invite.revoked' and e.invite_id = tests.invite_id('fay')$$),
  'system/true/true/awaiting_confirmation/revoked/acceptance_closed', '[FR-011, data-model §6 step 2] guardian closure entry: written by the system, about fay, with before and after');
select is(tests.q($$select count(*) from audit.entry where action = 'invite.revoked' and invite_id in (tests.invite_id('fay'), tests.invite_id('gus'))$$) || '/'
          || tests.q($$select count(*) from audit.entry where action = 'admin_invite.revoked' and invite_id in (tests.admin_invite_id('adel'), tests.admin_invite_id('cora'), tests.admin_invite_id('rex'), tests.admin_invite_id('tess'))$$),
  '2/4', '[SC-004] exactly one entry per closed invite: 2 guardian + 4 org');
select is(tests.q($$select e.actor_kind || '/' || (e.actor_adult_id is null)::text || '/' || (e.subject_adult_id = tests.uid('cora'))::text || '/' || (e.organization_ids = array[tests.org_id('Lions 025')])::text
                           || '/' || (e.before ->> 'status') || '/' || (e.after ->> 'status') || '/' || (e.after ->> 'closeReason')
                           || '/' || (e.after ->> 'closedBy') || '/' || (e.after ->> 'reason')
                      from audit.entry e where e.action = 'admin_invite.revoked' and e.invite_id = tests.admin_invite_id('cora')$$),
  'operator/true/true/true/awaiting_confirmation/revoked/acceptance_closed/system/025: acceptances no longer wait', '[FR-011, data-model §6] org closure entry: operator kind (the enums have no system), no adult actor, about cora, scoped to Lions; after-data says closedBy system and why');

-- notices (research R6, contracts §7)
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where kind = 'acceptance_rejected'$$),
  tests.srt('fay:acceptance_rejected:subject', 'gwen:acceptance_rejected:guardian', 'nell:acceptance_rejected:guardian',
            'gus:acceptance_rejected:subject', 'gwen:acceptance_rejected:guardian', 'nell:acceptance_rejected:guardian'),
  '[FR-011] each guardian row tells the accepter and every active guardian except her (gwen, nell): 3 + 3 notices');
select is(tests.q($$select string_agg((params ->> 'subjectName') || '/' || (params ->> 'childFirstName'), ',' order by params ->> 'subjectName') from tests.new_notices() where recipient = 'gwen'$$),
  'fay/Kit,gus/Kit', '[contracts §7] the guardian notices carry the invitee name and the child''s first name');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient in ('adel', 'cora', 'rex', 'ana', 'cal')$$),
  tests.srt('adel:admin_acceptance_rejected:subject', 'cora:staff_invite_rejected:subject', 'rex:staff_invite_rejected:subject',
            'ana:admin_acceptance_rejected:admin', 'ana:admin_acceptance_rejected:admin', 'ana:admin_acceptance_rejected:admin',
            'cal:admin_acceptance_rejected:admin', 'cal:admin_acceptance_rejected:admin', 'cal:admin_acceptance_rejected:admin'),
  '[FR-011, contracts §7] Lions: an admin-role accepter gets admin_acceptance_rejected, the others staff_invite_rejected; each of the 3 rows tells both admins: 3 + 6 = 9');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient in ('tess', 'ben')$$),
  tests.srt('tess:staff_invite_rejected:subject', 'ben:admin_acceptance_rejected:admin'),
  '[FR-011, tenants] Tigers: only tess and ben are told; the Lions admins hear nothing about tess, and ben nothing about Lions');
select is(tests.q($$select count(*) from tests.new_notices()$$), '17', '[FR-011] 17 notices in all (6 + 9 + 2): nobody else, and nothing for the lapsed acceptances');
select is(tests.q($$select string_agg((params ->> 'subjectName') || '/' || (params ->> 'actorKind'), ',' order by params ->> 'subjectName') from tests.new_notices() where recipient = 'ana'$$),
  'adel/operator,cora/operator,rex/operator', '[contracts §7] the admins'' notices name the invitee and say the operator closed it');
select is(tests.q($$select (params ->> 'orgName') || '/' || (params ->> 'roleLabel') || '/' || (params ->> 'isAdminRole') from tests.new_notices() where recipient = 'cora'$$),
  'Lions 025/Coach/false', '[contracts §7] staff_invite_rejected carries the org, the role label and isAdminRole');
select is(tests.q($$select (params ->> 'orgName') || '/' || (params ->> 'roleLabel') || '/' || (params ->> 'isAdminRole') from tests.new_notices() where recipient = 'rex'$$),
  'Lions 025/Registrar/false', '[contracts §7] ... for an office role too');

-- ---------------------------------------------------------------------------------------------------------
-- C. What it leaves alone, and idempotence
-- ---------------------------------------------------------------------------------------------------------
select is(tests.invite_status_of('guardian', 'ola') || '/' || tests.invite_status_of('org', 'oexp'), 'awaiting_confirmation/awaiting_confirmation',
  '[R6] a lapsed acceptance is left alone (it reads expired; no notice, no entry)');
select is(tests.invite_status_of('guardian', 'pen') || '/' || tests.invite_status_of('org', 'opend') || '/' || tests.invite_status_of('guardian', 'nell') || '/' || tests.invite_status_of('org', 'cal'),
  'pending/pending/confirmed/confirmed', '[R6] pending and confirmed invites are untouched');
select is(tests.q($$select app.close_waiting_acceptances()$$), '0', '[R6] a second run closes nothing');
select is(tests.audit_total() - (select n from t110), 6, '[R6] ... and writes nothing');
select is(tests.q($$select count(*) from tests.new_notices()$$), '17', '[R6] ... and tells no one');

-- ---------------------------------------------------------------------------------------------------------
-- D. The closed acceptances stay closed; the remedy the notices give works (FR-011: "send a new invite")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('fay', tests.accept_sql('guardian', 'fay')) || '/' || tests.err_as('cora', tests.accept_sql('org', 'cora')), 'SM007/SM007',
  '[R6] revoked is terminal: the accepters can no longer accept the old links');
select is(tests.q_as('fay', $$select count(*) from app.child where first_name = 'Kit'$$), '0', '[FR-011] fay still reads nothing of Kit');
select is(tests.err($$select tests.invite_to('Kit', 'gwen', 'fay2', 'fay@pgtap.example.test', 'mother')$$) || '/' || tests.err_as('fay', tests.accept_sql('guardian', 'fay2')), 'none/none',
  '[FR-011 remedy] a new invite to the same address is sent and accepted');
select is(tests.q_as('fay', $$select first_name from app.child where first_name = 'Kit'$$), 'Kit', '[FR-011 remedy] fay now reads Kit');
select is(tests.err($$select tests.admin_invite_to('Lions 025', 'ana', 'adel2', 'adel@pgtap.example.test')$$) || '/' || tests.err_as('adel', tests.accept_sql('org', 'adel2')), 'none/none',
  '[FR-011 remedy] the same for the closed admin acceptance');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('adel') and organization_id = tests.org_id('Lions 025') and role = 'org_admin' and status = 'active'$$), '1',
  '[FR-011 remedy] adel is an admin');

select * from finish();
rollback;
