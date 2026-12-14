-- 032_mfa_gate.sql  (T010, tests-first; SC-005, FR-006, FR-007, FR-010, FR-017, US1-3, US2-8, US3-3, US3-4)
-- No admin action and no admin read succeeds without a passed MFA check, in 100% of the attempts, including direct
-- calls to the database functions the API wraps. TABLE-DRIVEN: for each "state of the caller", every admin command
-- of data-model 002 §6.2 (9 commands) and every org relation (8 reads) is tried, each in its own rolled-back
-- sub-transaction so one command's effect never colours the next.
--
--   command refused when not fresh:  SM016 mfa_required (the caller is an active admin but this session's check is not fresh)
--   command refused for non-admins:  SM001 (existence not revealed; data-model 002 §5.1, §6.1)
--   reads: an admin without a fresh check reads ZERO rows of org data (not an error): data-model 002 §5.1
--
-- States (data-model 002 §9 and plan "Testing strategy"): hal_nocheck, hal_stale (7 days + 1 minute), hal after
-- ops.reset_mfa, hal after his gotrue factor row is deleted (removed in gotrue), hal whose amr claim is older than his
-- factor, amr claim missing, amr claim with the wrong method, our app.mfa_check missing, check recorded for ANOTHER
-- factor, boundary (7 days - 1 s is fresh; 7 days + 1 s is not), jon (no factor), a revoked session (US3-4), plus the
-- non-admins olga and kim (removed, with a factor and a fresh check still in place). Control rows prove the gate opens.
begin;
select plan(357);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
-- The nine admin commands, aimed at one organization: a pending invite, an awaiting acceptance, a membership to act on.
create function tests.gate_cmds(p_org text, p_pending text, p_awaiting text, p_target text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('create_admin_invite',     format('select app.create_admin_invite(tests.org_id(%L), null::uuid, ''gate'', ''email'', ''gate@invite.example.test'', tests.admin_token(''gate''))', p_org)),
    ('reshare_admin_invite',    format('select app.reshare_admin_invite(tests.admin_invite_id(%L), tests.admin_token(''gate2''))', p_pending)),
    ('revoke_admin_invite',     format('select app.revoke_admin_invite(tests.admin_invite_id(%L))', p_pending)),
    ('get_admin_acceptance',    format('select * from app.get_admin_acceptance(tests.admin_invite_id(%L))', p_awaiting)),
    ('confirm_admin_acceptance',format('select app.confirm_admin_acceptance(tests.admin_invite_id(%L))', p_awaiting)),
    ('reject_admin_acceptance', format('select app.reject_admin_acceptance(tests.admin_invite_id(%L))', p_awaiting)),
    ('remove_admin',            format('select app.remove_admin(tests.membership_id(%L, %L))', p_target, p_org)),
    ('leave_org',               format('select app.leave_org(tests.org_id(%L))', p_org)),
    ('reset_admin_mfa',         format('select * from app.reset_admin_mfa(tests.membership_id(%L, %L))', p_target, p_org))
  ) v(name, sql)
$fn$;

-- The eight org-data reads. Counts exclude the caller's own rows (a membership, factor or adult row of one's own is
-- visible without a check on purpose, data-model 002 §4).
create function tests.gate_reads(p_who text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('organization',        'select count(*) from app.organization'),
    ('league',              'select count(*) from app.league'),
    ('membership_of_others', format('select count(*) from app.membership where adult_id <> tests.uid(%L)', p_who)),
    ('admin_invite',        'select count(*) from app.admin_invite'),
    ('admin_invite_v',      'select count(*) from app.admin_invite_v'),
    ('admin_invite_contact','select count(*) from app.admin_invite_contact'),
    ('audit_org_entries',   'select count(*) from audit.entry where organization_ids is not null'),
    ('mfa_factor_of_others', format('select count(*) from app.mfa_factor where adult_id <> tests.uid(%L)', p_who)),
    ('adult_of_others',     format('select count(*) from app.adult where id <> tests.uid(%L)', p_who))
  ) v(name, sql)
$fn$;

-- Put the world into one state (run as the owner inside the sub-transaction of each try).
create function tests.gate_setup(p_scenario text) returns void
language plpgsql as $fn$
begin
  perform tests.become_owner();
  case p_scenario
    when 'control' then null;
    when 'reset' then
      perform count(*) from ops.reset_mfa(tests.uid('hal'));
    when 'gotrue_deleted' then
      delete from auth.mfa_factors where id = tests.uid('hal:factor');
    when 'amr_older_than_factor' then
      update auth.mfa_factors set created_at = now() + interval '1 minute' where id = tests.uid('hal:factor');
    when 'amr_missing' then
      delete from auth.mfa_amr_claims where session_id = tests.session_id('hal');
    when 'amr_wrong_method' then
      update auth.mfa_amr_claims set authentication_method = 'mfa/totp' where session_id = tests.session_id('hal');
    when 'ida_amr_prefixed_method' then
      -- spike S1: TOTP's method is 'totp', never 'mfa/totp'
      update auth.mfa_amr_claims set authentication_method = 'mfa/totp' where session_id = tests.session_id('ida');
    when 'check_missing' then
      delete from app.mfa_check where session_id = tests.session_id('hal');
    when 'check_for_other_factor' then
      update app.mfa_check set factor_id = (select id from app.mfa_factor where adult_id = tests.uid('ida')) where session_id = tests.session_id('hal');
    when 'boundary_fresh' then
      -- passed 7 days - 1 s ago: still fresh. The factor is older than that, so clause 4's updated_at >= created_at holds.
      update auth.mfa_factors set created_at = now() - interval '8 days' where id = tests.uid('hal:factor');
      perform tests.pass_mfa('hal', 'main', now() - interval '7 days' + interval '1 second');
    when 'boundary_stale' then
      update auth.mfa_factors set created_at = now() - interval '8 days' where id = tests.uid('hal:factor');
      perform tests.pass_mfa('hal', 'main', now() - interval '7 days' - interval '1 second');
    when 'session_gone' then
      perform tests.revoke_session('hal');
    when 'mustangs' then
      -- an open invite and an awaiting acceptance in Mustangs, for jon's attempts
      perform tests.make_admin_invite('Mustangs', 'dana', 'gate_p');
      perform tests.make_admin_invite('Mustangs', 'dana', 'gate_a');
      perform tests.authenticate_as_adult('olga');
      perform app.accept_admin_invite(tests.admin_token('gate_a'));
    else
      raise exception 'unknown scenario %', p_scenario;
  end case;
  perform tests.become_owner();
end $fn$;

-- Runs the nine commands and the eight reads as p_persona in state p_scenario. Every try happens in its own
-- sub-transaction that is rolled back (a local variable keeps its value across the rollback, so the result survives).
create function tests.gate_run(p_scenario text, p_persona text, p_org text, p_pending text, p_awaiting text, p_target text)
returns table (kind text, name text, code text)
language plpgsql as $fn$
declare r record; v_res jsonb := '[]'::jsonb; v_code text; v_who text := split_part(p_persona, '_', 1);
begin
  for r in select * from tests.gate_cmds(p_org, p_pending, p_awaiting, p_target) loop
    begin
      perform tests.gate_setup(p_scenario);
      v_code := tests.err_as(p_persona, r.sql);
      v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'cmd', 'name', r.name, 'code', v_code));
      raise exception 'rollback this try' using errcode = 'SMZZZ';
    exception when others then
      -- SMZZZ is the deliberate rollback; anything else is the world failing to be set up (missing 002 objects): report it as the result
      if sqlstate <> 'SMZZZ' then
        v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'cmd', 'name', r.name, 'code', 'SETUP:' || sqlstate));
      end if;
    end;
  end loop;
  for r in select * from tests.gate_reads(v_who) loop
    begin
      perform tests.gate_setup(p_scenario);
      v_code := tests.q_as(p_persona, r.sql);
      v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'read', 'name', r.name, 'code', v_code));
      raise exception 'rollback this try' using errcode = 'SMZZZ';
    exception when others then
      if sqlstate <> 'SMZZZ' then
        v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'read', 'name', r.name, 'code', 'SETUP:' || sqlstate));
      end if;
    end;
  end loop;
  perform tests.become_owner();
  return query select x ->> 'kind', x ->> 'name', x ->> 'code' from jsonb_array_elements(v_res) x;
end $fn$;

-- ---------------------------------------------------------------------------------------------------------
-- 0. The list above is the whole list (SC-005 says "every admin action")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from tests.gate_cmds('Chargers', 'lee', 'mia', 'ida')$$) || '/' || tests.q($$select count(*) from tests.gate_reads('hal')$$), '9/9',
  '[SC-005] the table below drives 9 admin commands and 9 org reads');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosrc like '%app.require_permission(%'
                         and p.proname not in ('require_permission','org_activity','create_admin_invite','reshare_admin_invite','revoke_admin_invite',
                                               'get_admin_acceptance','confirm_admin_acceptance','reject_admin_acceptance','remove_admin','leave_org','reset_admin_mfa',
                                               'create_season','update_season','archive_season','restore_season','delete_season',
                                               'add_division','update_division','remove_division',
                                               'add_team','update_team','archive_team','restore_team','delete_team',
                                               'assign_staff','set_staff_position','unassign_staff','remove_staff','step_down','remove_person_from_staff',
                                               'open_registration','close_registration','set_registration_close_date','place_registration','remove_registration',
                                               'set_registration_team','add_registrations_to_team',
                                               'add_team_events','schedule_event_open',
                                               'send_chat_post','remove_chat_post','close_chat_report',
                                               'set_season_fee','record_org_stripe_account','mark_fee_paid','undo_fee_mark')$$),
  '<none>', '[SC-005, FR-006] no other app function demands the MFA gate (013: the four fee commands are gated in 105; the five registration commands are gated in 080 section 5, the two roster commands in section 6 below, the four schedule commands in section 7: add_team_events and schedule_event_open, which change, cancel and delete call; 012: send_chat_post, remove_chat_post and close_chat_report are gated in 096): the table covers every function that does (a new admin command must be added here)');
select is(tests.qrows($$select n from unnest(array['create_admin_invite','reshare_admin_invite','revoke_admin_invite','get_admin_acceptance',
                           'confirm_admin_acceptance','reject_admin_acceptance','remove_admin','leave_org','reset_admin_mfa']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n
                                             and p.prosrc like '%app.require_permission(%')$$), '<none>',
  '[SC-005, FR-006, data-model 002 §5.1, 006 §7.2] each of the nine commands starts with app.require_permission (staff.manage, or admin_mfa.manage for reset_admin_mfa)');
select is(tests.qrows($$select c.relname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname in ('league','organization','membership','admin_invite','admin_invite_contact','mfa_factor','entry','adult')
                           and c.relnamespace in ('app'::regnamespace, 'audit'::regnamespace)
                           and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with|my_admin_area_(org|league)_ids_mfa|my_staff_adult_ids|my_mfa_managed_adult_ids|my_co_guardian_adult_ids|my_active_child_ids|current_adult_id'$$)
          || '/' || tests.q($$select count(*) >= 8 from pg_policy pol join pg_class c on c.oid = pol.polrelid
                               where c.relname in ('league','organization','membership','admin_invite','admin_invite_contact','mfa_factor','entry','adult')$$),
  '<none>/true', '[SC-005, FR-006] every policy on the org relations is built from the MFA-gated authz functions');
select is(tests.qrows($$select c.relname || ':' || pol.polname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname in ('league','organization','admin_invite','admin_invite_contact') and c.relnamespace = 'app'::regnamespace
                           and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with|my_admin_area_(org|league)_ids_mfa'$$)
          || '/' || tests.q($$select count(*) >= 4 from pg_policy pol join pg_class c on c.oid = pol.polrelid
                               where c.relname in ('league','organization','admin_invite','admin_invite_contact') and c.relnamespace = 'app'::regnamespace$$),
  '<none>/true', '[SC-005, FR-006, data-model 002 §4] league, organization, admin_invite and admin_invite_contact are readable only through authz.my_org_ids_with / my_admin_area_*_ids_mfa (no clause without the check)');
select is(tests.qrows($$select c.relname || ':' || pol.polname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname in ('registration_window','season_registration') and c.relnamespace = 'app'::regnamespace
                           and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with'$$)
          || '/' || tests.q($$select count(*) from pg_policy pol join pg_class c on c.oid = pol.polrelid
                               where c.relname in ('registration_window','season_registration') and c.relnamespace = 'app'::regnamespace$$),
  '<none>/2', '[SC-005, data-model 009 §2.6] the two registration policies go through authz.my_org_ids_with (registrations.* need MFA); the guardian clause adds only my_active_child_ids');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Refused: SM016 for the admin whose check is not fresh; reads are empty
-- ---------------------------------------------------------------------------------------------------------
-- 1a. hal_nocheck: signed in on a second session, never passed the check (US1-3)
select is(r.code, 'SM016', format('[US1-3, SC-005] hal_nocheck (no check on this session): %s is refused with SM016', r.name))
  from tests.gate_run('control', 'hal_nocheck', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[US1-3, SC-005] hal_nocheck reads zero rows: %s', r.name))
  from tests.gate_run('control', 'hal_nocheck', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1b. hal_stale: the check is 7 days + 1 minute old (FR-007)
select is(r.code, 'SM016', format('[FR-007, SC-005] hal_stale (check 7 days + 1 min old): %s is refused with SM016', r.name))
  from tests.gate_run('control', 'hal_stale', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] hal_stale reads zero rows: %s', r.name))
  from tests.gate_run('control', 'hal_stale', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1c. hal after ops.reset_mfa: the factor is removed, every phone loses freshness at once (FR-010, US3-3)
select is(r.code, 'SM016', format('[FR-010, SC-005] hal after an operator reset: %s is refused with SM016', r.name))
  from tests.gate_run('reset', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-010, SC-005] hal after an operator reset reads zero rows: %s', r.name))
  from tests.gate_run('reset', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1d. hal after his gotrue factor row is deleted (removed in gotrue, e.g. the API's factor delete or stale cleanup)
select is(r.code, 'SM016', format('[FR-010, SC-005] hal whose gotrue factor is gone: %s is refused with SM016', r.name))
  from tests.gate_run('gotrue_deleted', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-010, SC-005] hal whose gotrue factor is gone reads zero rows: %s', r.name))
  from tests.gate_run('gotrue_deleted', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1e. hal whose gotrue amr claim is older than his factor (a check made with a previous factor)
select is(r.code, 'SM016', format('[FR-007, SC-005] hal with an amr claim older than his factor: %s is refused with SM016', r.name))
  from tests.gate_run('amr_older_than_factor', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] hal with an amr claim older than his factor reads zero rows: %s', r.name))
  from tests.gate_run('amr_older_than_factor', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1f. gotrue never accepted the check (amr claim missing) although our own record says so
select is(r.code, 'SM016', format('[FR-007, SC-005] hal with no gotrue amr claim: %s is refused with SM016', r.name))
  from tests.gate_run('amr_missing', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] hal with no gotrue amr claim reads zero rows: %s', r.name))
  from tests.gate_run('amr_missing', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1g. the gotrue claim is for another method than the factor's (webauthn factor, 'mfa/totp' claim)
select is(r.code, 'SM016', format('[FR-007, SC-005] hal with an amr claim of the wrong method: %s is refused with SM016', r.name))
  from tests.gate_run('amr_wrong_method', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] hal with an amr claim of the wrong method reads zero rows: %s', r.name))
  from tests.gate_run('amr_wrong_method', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1h. TOTP's method is 'totp' (spike S1); 'mfa/totp' is not accepted
select is(r.code, 'SM016', format('[FR-007, SC-005] ida (authenticator app) with an amr claim ''mfa/totp'': %s is refused with SM016', r.name))
  from tests.gate_run('ida_amr_prefixed_method', 'ida', 'Chargers', 'lee', 'mia', 'hal') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] ida with an amr claim ''mfa/totp'' reads zero rows: %s', r.name))
  from tests.gate_run('ida_amr_prefixed_method', 'ida', 'Chargers', 'lee', 'mia', 'hal') r where r.kind = 'read' order by r.name;

-- 1i. our own record of the check is missing (the check did not go through our API: no rate limit, no audit)
select is(r.code, 'SM016', format('[FR-007, FR-008, SC-005] hal with no app.mfa_check row: %s is refused with SM016', r.name))
  from tests.gate_run('check_missing', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] hal with no app.mfa_check row reads zero rows: %s', r.name))
  from tests.gate_run('check_missing', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1j. the recorded check belongs to a different factor than hal's current one
select is(r.code, 'SM016', format('[FR-007, SC-005] hal whose check was passed with another factor: %s is refused with SM016', r.name))
  from tests.gate_run('check_for_other_factor', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] hal whose check was passed with another factor reads zero rows: %s', r.name))
  from tests.gate_run('check_for_other_factor', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1k. boundary: 7 days + 1 second old is stale
select is(r.code, 'SM016', format('[FR-007, SC-005] boundary: a check 7 days + 1 s old is stale: %s is refused with SM016', r.name))
  from tests.gate_run('boundary_stale', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-007, SC-005] boundary: a check 7 days + 1 s old reads zero rows: %s', r.name))
  from tests.gate_run('boundary_stale', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- 1l. jon: an admin of Mustangs with no second step yet (US1-3)
select is(r.code, 'SM016', format('[US1-3, SC-005] jon (no factor yet): %s is refused with SM016', r.name))
  from tests.gate_run('mustangs', 'jon', 'Mustangs', 'gate_p', 'gate_a', 'dana') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[US1-3, SC-005] jon reads zero rows: %s', r.name))
  from tests.gate_run('mustangs', 'jon', 'Mustangs', 'gate_p', 'gate_a', 'dana') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Refused: SM001 for adults who are not admins of the org, whatever else they hold
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'SM001', format('[US2-8, FR-023, SC-005] olga (no role): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'olga', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-023, SC-005] olga reads zero rows: %s', r.name))
  from tests.gate_run('control', 'olga', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-017, US2-8, SC-005] kim (removed, factor and fresh check still in place): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'kim', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-017, SC-005] kim reads zero rows of org data: %s', r.name))
  from tests.gate_run('control', 'kim', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-016, SC-005] mia (accepted, awaiting confirmation): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'mia', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, 'SM001', format('[SC-005, FR-023] dana (an admin, fresh, of ANOTHER organization): %s on Chargers is refused with SM001', r.name))
  from tests.gate_run('control', 'dana', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;

-- 2b. a signed-out session (US3-4): the live-session check fails first
select ok(r.code in ('SM001', 'SM008'), format('[US3-4, FR-017, SC-005] hal''s session revoked by "Sign out everywhere": %s is refused (%s)', r.name, r.code))
  from tests.gate_run('session_gone', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[US3-4, SC-005] hal''s revoked session reads zero rows: %s', r.name))
  from tests.gate_run('session_gone', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 3. Control: with a fresh check the very same calls go through (the gate is the only thing that stopped them)
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'none', format('[FR-006, SC-005] control: hal (passkey, fresh): %s succeeds', r.name))
  from tests.gate_run('control', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
-- hand computation (data-model 002 §9, 006 §11): hal's fresh orgs {Chargers}: organization 1, league 1; membership of others: ida x2, kim, luis,
-- kendra, ray, rex = 7; admin_invite = admin_invite_v = admin_invite_contact = 10 (5 of 002 + luis, kendra, ray, rex, Ashley);
-- audit entries with an org = 27 + 15 (staff seed) = 42; mfa_factor of others: ida = 1 (kim is no longer a co-admin, coaches hold none);
-- adult of others: ida, luis, kendra, ray = 4 (rex is removed)
select is(r.code, case r.name when 'organization' then '1' when 'league' then '1' when 'membership_of_others' then '7'
                              when 'admin_invite' then '10' when 'admin_invite_v' then '10' when 'admin_invite_contact' then '10'
                              when 'audit_org_entries' then '42' when 'mfa_factor_of_others' then '1' when 'adult_of_others' then '4' end,
          format('[FR-006, SC-005] control: hal reads his organization''s rows: %s', r.name))
  from tests.gate_run('control', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;
select is(r.code, 'none', format('[FR-007, SC-005] control: ida (authenticator app, amr method ''totp''): %s succeeds', r.name))
  from tests.gate_run('control', 'ida', 'Chargers', 'lee', 'mia', 'hal') r where r.kind = 'cmd' order by r.name;
select is(r.code, 'none', format('[FR-007, SC-005] boundary: a check 7 days - 1 s old is still fresh: %s succeeds', r.name))
  from tests.gate_run('boundary_fresh', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'cmd' order by r.name;
select is(r.code, case r.name when 'organization' then '1' when 'league' then '1' when 'membership_of_others' then '7'
                              when 'admin_invite' then '10' when 'admin_invite_v' then '10' when 'admin_invite_contact' then '10'
                              when 'audit_org_entries' then '42' when 'mfa_factor_of_others' then '1' when 'adult_of_others' then '4' end,
          format('[FR-007, SC-005] boundary: a check 7 days - 1 s old reads the organization''s rows: %s', r.name))
  from tests.gate_run('boundary_fresh', 'hal', 'Chargers', 'lee', 'mia', 'ida') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 4. What a session without a check CAN do (US1-8, FR-006: only admin data is gated)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal_nocheck', $$select admin_org_count || '/' || coalesce(factor_kind::text, '-') || '/' || check_fresh::text from app.my_mfa_status()$$),
  '1/passkey/false', '[US1-3, US1-6] hal_nocheck can ask for his MFA status without a check: one admin org, a passkey, not fresh');
select is(tests.q_as('jon', $$select admin_org_count || '/' || coalesce(factor_kind::text, '-') || '/' || check_fresh::text from app.my_mfa_status()$$),
  '1/-/false', '[US1-3] jon: one admin org, no factor yet, not fresh');
select is(tests.q_as('hal', $$select admin_org_count || '/' || factor_kind::text || '/' || check_fresh::text from app.my_mfa_status()$$),
  '1/passkey/true', '[US1-7] hal: fresh, a passkey');
select is(tests.q_as('alice', $$select admin_org_count || '/' || coalesce(factor_kind::text, '-') || '/' || check_fresh::text from app.my_mfa_status()$$),
  '0/-/false', '[US1-8, US1-9] a guardian who is no admin: no admin org, nothing to set up (the app shows no Admin tab)');
select is(tests.err_as('hal_nocheck', $$select app.update_child(tests.child_id('C1'), '{"firstName":"x"}'::jsonb)$$), 'SM001',
  '[US1-8] family commands are never gated by MFA: for hal_nocheck they fail on access (SM001), not on MFA');
select tests.become_owner();
select tests.err($$delete from app.mfa_check where adult_id = tests.uid('dana')$$);
select is(tests.q_as('dana', $$select count(*) from app.child$$) || '/' || tests.q_as('dana', $$select count(*) from app.organization$$), '1/0',
  '[US1-8, FR-006] with her check gone dana still reads her child C3 but reads no organization: the gate guards admin data only');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Feature 010: the roster commands and team_spot follow the same gate (data-model 010 §2.7, §2.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select c.relname || ':' || pol.polname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname = 'team_spot' and c.relnamespace = 'app'::regnamespace and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with'$$)
          || '/' || tests.q($$select count(*) from pg_policy pol join pg_class c on c.oid = pol.polrelid where c.relname = 'team_spot' and c.relnamespace = 'app'::regnamespace$$),
  '<none>/1', '[SC-005, data-model 010 §2.7] team_spot_select goes through authz.my_org_ids_with (registrations.read needs MFA) and nothing else');
select is(tests.qrows($$select key::text || ':' || needs_mfa::text from app.permission where key::text in ('rosters.manage', 'own_team_rosters.read')$$), tests.srt('rosters.manage:true', 'own_team_rosters.read:false'),
  '[FR-007, data-model 010 §2.2] rosters.manage needs the second step; own_team_rosters.read does not (like own_teams.read)');
select is(tests.err_as('hal_nocheck', $$select app.set_registration_team(tests.org_id('Chargers'), gen_random_uuid(), 1, null)$$) || '/' || tests.err_as('hal_stale', $$select app.set_registration_team(tests.org_id('Chargers'), gen_random_uuid(), 1, null)$$)
          || '/' || tests.err_as('hal_nocheck', $$select app.add_registrations_to_team(tests.org_id('Chargers'), gen_random_uuid(), '[]'::jsonb)$$) || '/' || tests.err_as('hal_stale', $$select app.add_registrations_to_team(tests.org_id('Chargers'), gen_random_uuid(), '[]'::jsonb)$$),
  'SM016/SM016/SM016/SM016', '[US1-3, FR-007, SC-005] without a fresh check (none on this session, or 7 days + 1 minute old) both roster commands are refused with SM016, before anything else is looked at');
select is(tests.q_as('luis', $$select count(*) from app.my_team_roster(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$), '0',
  '[data-model 010 §2.2] luis (a coach, no second step) reads his team''s roster: no MFA needed (an empty roster here, the Fall 2027 world has no registrations)');


-- 7. Feature 011: the schedule permissions and commands (data-model 011 §2.2, §2.8, §3.4)
select is(tests.qrows($$select key::text || ':' || needs_mfa::text from app.permission where key::text in ('schedules.read', 'schedules.manage', 'own_team_schedules.read', 'own_team_practices.manage')$$),
  tests.srt('schedules.read:true', 'schedules.manage:true', 'own_team_schedules.read:false', 'own_team_practices.manage:false'), '[FR-008, 011 §2.2] schedules.* need the second step; the two own_team_ permissions do not (like own_teams.read)');
select is(tests.err_as('hal_nocheck', $$select * from app.add_team_events(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'), 'org', gen_random_uuid(), '{}'::jsonb, null)$$) || '/'
          || tests.err_as('hal_stale', $$select * from app.add_team_events(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'), 'org', gen_random_uuid(), '{}'::jsonb, null)$$), 'SM016/SM016',
  '[SC-005, FR-008] without a fresh check (none on this session, or 7 days + 1 minute old) an admin''s add is SM016, before the body is looked at');
select is(tests.q_as('hal', $$select count(*) from app.team_schedule(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$) || '/' || tests.q_as('hal_stale', $$select count(*) from app.team_schedule(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$)
          || '/' || tests.q_as('hal_nocheck', $$select count(*) from app.team_schedule(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$), '0/ERROR:SM001/ERROR:SM001',
  '[FR-008, data-model 011 §3.4] team_schedule: hal (fresh) is answered (an empty schedule: 0 rows); the same admin on a stale or unchecked session is SM001 (schedules.read needs the check) unless he coaches the team');
select is(tests.q_as('luis', $$select count(*) from app.team_schedule(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$), '0', '[FR-008] a coach (no second step at all) reads his team''s schedule: own_team_schedules.read needs none');
select is(tests.q_as('hal', $$select count(*) from app.team_event$$) || '/' || tests.q_as('hal_stale', $$select count(*) from app.team_event$$) || '/' || tests.q_as('jon', $$select count(*) from app.team_event$$), '0/0/0',
  '[FR-008, 011 §2.8] the team_event policy goes through authz.my_org_ids_with (an admin without a fresh check reads zero rows, not an error)');
select is(tests.qrows($$select c.relname || ':' || pol.polname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname = 'team_event' and c.relnamespace = 'app'::regnamespace and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with'$$), '<none>', '[SC-005, 011 §2.8] team_event_select reads only through authz.my_org_ids_with(''schedules.read'')');

select is(tests.qrows($$select key::text || ':' || needs_mfa::text from app.permission where key::text in ('team_chats.read', 'team_chats.moderate', 'chat_reports.manage', 'own_team_chat.participate', 'own_team_chat.moderate')$$),
  tests.srt('team_chats.read:true', 'team_chats.moderate:true', 'chat_reports.manage:true', 'own_team_chat.participate:false', 'own_team_chat.moderate:false'), '[012 P58, §2.2] the three admin chat permissions need the second step; the two own_team_chat ones do not');
select is(tests.qrows($$select key::text || ':' || needs_mfa::text from app.permission where key::text in ('fees.read', 'fees.manage')$$),
  tests.srt('fees.read:true', 'fees.manage:true'), '[013 §2.1, FR-014] both fee permissions need the second step');

select * from finish();
rollback;
