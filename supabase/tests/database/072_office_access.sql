-- 072_office_access.sql  (T010 + T021, tests-first; specs/007-office-staff FR-004, FR-005, FR-008, FR-016, FR-006, SC-003, SC-005, Principles I, II, VII)
-- Part 1 (T010): who is told, and how, when a NON-ADMIN ORG-WIDE role (registrar, treasurer) is confirmed or rejected (data-model §3.3, research R3, F3, F4), and that
--                an admin-role subject, the admins' own notices and the already-held case are unchanged.
-- Part 2 (T021, SC-003): a registrar and a treasurer read ONLY what FR-004 lists (org name and league, seasons, divisions, teams) and only AFTER a fresh MFA check,
--                read nothing else (staff, invites, contacts, MFA status, activity, audit, children), and every write command refuses them (SM001).
-- The world is tests.seed_world_or_diag() + tests.seed_office_or_diag() (00001_helpers.sql; research R13): 3 orgs in 2 leagues (Chargers and Mustangs in HCYFL, Rams in Hill Country).
--   priya  registrar of all three AND assistant of Chargers K–2nd Navy, no second-step factor.     tom  treasurer of all three, factor set up, no check passed yet.
-- Added in this file: olga (registrar of Chargers ONLY: made in part 1), fay (treasurer of Rams ONLY: other league, other org). They prove one tenant's office staff cannot reach another's.
-- Hand-computed counts (Fall 2027 world, 004/005 seeds): seasons Chargers 3 (Fall 2026 archived, Spring 2027 Flag, Fall 2027) + Mustangs 1 + Rams 1 = 5;
--   divisions Chargers 2 (Fall 2026) + 2 (Fall 2027 copy) + Mustangs 1 (8U) + Rams 1 (Mini) = 6; teams Chargers 4 (K–2nd Navy, 3rd–4th Navy, Gold, White) + Mustangs 1 + Rams 1 = 6.
begin;
select plan(103);

select tests.seed_world_or_diag();
select tests.seed_office_or_diag();

create function tests.q_sess(p_who text, p_session text, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform tests.authenticate_as_adult(p_who, p_session);
  v := tests.q(p_sql);
  perform tests.become_owner();
  return v;
end $f$;

-- params of the newest notice of a kind for a recipient (owner-side), as jsonb; {"error": ...} when none
create function tests.np(p_who text, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v jsonb;
begin
  select n.params into v from app.notice n where n.recipient_adult_id = tests.uid(p_who) and n.kind::text = p_kind order by n.created_at desc, n.id desc limit 1;
  return coalesce(v, jsonb_build_object('error', 'none'));
exception when others then
  return jsonb_build_object('error', sqlstate);
end $f$;
create function tests.ntarget(p_who text, p_kind text) returns text language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select coalesce(t.name, '-') into v from app.notice n left join app.team t on t.id = n.team_id
   where n.recipient_adult_id = tests.uid(p_who) and n.kind::text = p_kind order by n.created_at desc, n.id desc limit 1;
  return coalesce(v, 'none');
exception when others then
  return 'ERROR:' || sqlstate;
end $f$;

-- ---------------------------------------------------------------------------------------------------------
-- Part 1A. Confirm a registrar: the person concerned gets a STAFF notice (F3, R3), the admins their usual one
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.role where key in ('registrar', 'treasurer') and scope = 'org' and needs_mfa and invitable$$), '2',
  '[FR-001, machinery] the registrar and treasurer role rows exist: org-wide, need MFA, invitable (migration 51)');
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n72:i1'), 'olga_reg', 'email', 'olgareg@invite.example.test', tests.admin_token('olga_reg'), 'registrar', null, null)$$), 'none',
  'machinery: hal invites olga as registrar (no team, no position)');
select tests.mark();
select is(tests.q_as('olga', $$select app.accept_admin_invite(tests.admin_token('olga_reg'))$$), 'awaiting_confirmation', 'machinery: olga accepts');
select is(tests.q($$select count(*) from tests.new_notices() where recipient = 'olga'$$), '0',
  '[FR-016, F3 (the same leak at accept, not in data-model §3.3)] the registrar invitee gets NO subject notice at accept, as a coach gets none (071): today the admin wording "you will become an admin" goes to her, pushed under admin_notices');
select tests.mark();
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('olga_reg'))$$), 'none', 'machinery: hal confirms');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'olga'$$), 'olga:staff_confirmed:subject',
  '[FR-008, FR-016, §3.3] the new registrar gets exactly one notice: staff_confirmed, audience subject, and NO admin_acceptance_confirmed');
select is(tests.np('olga', 'staff_confirmed'),
  jsonb_build_object('actorName', 'Hal Hill', 'orgName', 'Chargers', 'roleLabel', 'Registrar', 'needsMfa', true, 'scope', 'org', 'position', null, 'isAdminRole', false),
  '[§3.3] params exactly {actorName, orgName, roleLabel, needsMfa, scope: org, position: null, isAdminRole: false}: the second-step sentence in the app keys on needsMfa');
select is(tests.ntarget('olga', 'staff_confirmed'), '-', '[§3.3] no team: team_id is null for an org-wide role');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient in ('hal', 'ida', 'dana', 'jon', 'kim', 'lee')$$),
  'ida:admin_acceptance_confirmed:admin', '[FR-006, §3.3] the admins'' notices are unchanged: ida (the other Chargers admin) gets admin_acceptance_confirmed; hal (the actor) gets none');
select is(tests.active_roles('olga', 'Chargers'), 'registrar', '[FR-008] confirmation gave olga an active registrar membership');
-- T058 (spec "After review", FR-016): the other admins' notices about a registrar invite name the role, not "admin"
select is((tests.np('ida', 'admin_acceptance_awaiting_confirmation') ->> 'roleLabel') || '/' || (tests.np('ida', 'admin_acceptance_awaiting_confirmation') ->> 'isAdminRole'), 'Registrar/false',
  '[FR-016, T058] ida''s admin_acceptance_awaiting_confirmation for the registrar invite carries roleLabel Registrar and isAdminRole false');
select is((tests.np('ida', 'admin_acceptance_confirmed') ->> 'roleLabel') || '/' || (tests.np('ida', 'admin_acceptance_confirmed') ->> 'isAdminRole'), 'Registrar/false',
  '[FR-016, T058] ... and so does her admin_acceptance_confirmed');

-- the subject's push goes under staff_notices (FR-016, ADR 0009): olga's phone has said yes to staff notices only (the new wording version), then jon is confirmed treasurer
select is(tests.err_as('jon', $$select app.register_push(tests.installation('jon'), tests.push_token('jon'), 'ios', null)$$), 'none', 'machinery: jon registers a phone');
select is(tests.err_as('jon', $$select app.record_consent_for(tests.installation('jon'), 'staff_notices', true, 'push.staff_notices.invite_org.v1')$$), 'none',
  '[FR-016, R8, ADR 0009] the alerts ask after Accept for an org-wide role records under its own wording version push.staff_notices.invite_org.v1 (the database accepts it)');
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n72:i2'), 'jon_tre', 'email', 'jontre@invite.example.test', tests.admin_token('jon_tre'), 'treasurer', null, null)$$), 'none',
  'machinery: hal invites jon (admin of Mustangs, no role in Chargers) as treasurer');
select is(tests.q_as('jon', $$select app.accept_admin_invite(tests.admin_token('jon_tre'))$$), 'awaiting_confirmation', 'machinery: jon accepts');
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('jon_tre'))$$), 'none', 'machinery: hal confirms jon as treasurer');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'jon'$$), 'jon:staff_confirmed', '[FR-008] a treasurer gets staff_confirmed too');
select is(tests.np('jon', 'staff_confirmed') ->> 'roleLabel', 'Treasurer', '[FR-008] the notice names the role from its definition: Treasurer');
select is(tests.qrows($$select recipient || ':' || status || ':' || notice_kind from tests.new_outbox() where recipient = 'jon'$$), 'jon:pending:staff_confirmed',
  '[FR-016] the confirmation queues one push for jon''s phone');
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text || ':' || notice_kind::text from app.dispatch_claim(100)$$),
  tests.push_token('jon') || ':true:staff_confirmed', '[FR-016, ADR 0009] it is claimed WITH consent: the notice''s purpose is staff_notices (with admin_acceptance_confirmed it would be skipped: jon never answered admin_notices)');
select is(tests.q($$select app.notice_purpose('staff_confirmed')::text || '/' || app.notice_purpose('staff_invite_rejected')::text || '/' || app.notice_purpose('staff_role_removed')::text$$),
  'staff_notices/staff_notices/staff_notices', '[FR-016, data-model §1] staff_confirmed, staff_invite_rejected and the new staff_role_removed all belong to staff_notices');

-- ---------------------------------------------------------------------------------------------------------
-- Part 1B. Reject
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n72:i3'), 'fay_rej', 'email', 'fayrej@invite.example.test', tests.admin_token('fay_rej'), 'registrar', null, null)$$), 'none',
  'machinery: hal invites fay as registrar');
select is(tests.q_as('fay', $$select app.accept_admin_invite(tests.admin_token('fay_rej'))$$), 'awaiting_confirmation', 'machinery: fay accepts');
select tests.mark();
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('fay_rej'))$$), 'none', 'machinery: hal rejects');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'fay'$$), 'fay:staff_invite_rejected:subject',
  '[FR-016, §3.3] the rejected registrar invitee gets staff_invite_rejected (subject), not admin_acceptance_rejected');
select is((tests.np('fay', 'staff_invite_rejected') ->> 'roleLabel') || '/' || (tests.np('fay', 'staff_invite_rejected') ->> 'orgName') || '/' || (tests.np('fay', 'staff_invite_rejected') ->> 'isAdminRole'),
  'Registrar/Chargers/false', '[§5] params carry the role label and org name, isAdminRole false');
select is(tests.ntarget('fay', 'staff_invite_rejected'), '-', '[§3.3] no team');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient in ('hal', 'ida', 'dana', 'jon')$$),
  'ida:admin_acceptance_rejected:admin', '[§3.3] the admins'' rejection notice is unchanged (ida; the actor hal gets none)');
select is(tests.active_roles('fay', 'Chargers'), '<none>', '[FR-006] a rejection gives no membership');

-- ---------------------------------------------------------------------------------------------------------
-- Part 1C. An ADMIN-role subject is unchanged (002, §3.3): admin_acceptance_* with audience subject, in both outcomes
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$$), 'none', 'machinery: hal confirms mia (accepted a co-admin invite in the seed)');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'mia'$$), 'mia:admin_acceptance_confirmed:subject',
  '[002, §3.3] an admin-role subject still gets admin_acceptance_confirmed (audience subject): the choice follows the role, not the scope');
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n72:i4'), 'dana_adm', 'email', 'danaadm@invite.example.test', tests.admin_token('dana_adm'), 'org_admin', null, null)$$), 'none',
  'machinery: hal invites dana (admin of Mustangs) as a Chargers admin');
select is(tests.q_as('dana', $$select app.accept_admin_invite(tests.admin_token('dana_adm'))$$), 'awaiting_confirmation', 'machinery: dana accepts');
select tests.mark();
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('dana_adm'))$$), 'none', 'machinery: hal rejects dana');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'dana'$$), 'dana:admin_acceptance_rejected:subject',
  '[002, §3.3] an admin-role subject still gets admin_acceptance_rejected (subject)');

-- ---------------------------------------------------------------------------------------------------------
-- Part 1D. An existing registrar who accepts a registrar invite: the invite closes as already held (US1-7, 006)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n72:i5'), 'priya_dup', 'email', 'priyadup@invite.example.test', tests.admin_token('priya_dup'), 'registrar', null, null)$$), 'none',
  'machinery: hal invites priya (already a registrar of Chargers) as registrar again');
select tests.mark();
select is(tests.q_as('priya', $$select app.accept_admin_invite(tests.admin_token('priya_dup'))$$), 'already_admin',
  '[US1-7, 006] accepting a role she already holds closes the invite: the result is already_admin');
select is(tests.admin_invite_status('priya_dup'), 'revoked', '[US1-7] the invite is closed');
select is(tests.q($$select count(*) from audit.entry where action = 'admin_invite.closed_already_admin' and subject_adult_id = tests.uid('priya') and txid = txid_current()$$), '1',
  '[US1-7, FR-015] one admin_invite.closed_already_admin entry: the activity line "already a registrar" reads from it');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('priya') and organization_id = tests.org_id('Chargers') and role = 'registrar' and status = 'active'$$), '1', '[US1-7] still exactly one registrar membership');
select is(tests.q($$select count(*) from tests.new_notices() where recipient = 'priya' and kind = 'staff_confirmed'$$), '0', '[US1-7] and no second "confirmed" notice');

-- ---------------------------------------------------------------------------------------------------------
-- Part 2. SC-003: office staff reach season setup and nothing else, only after a fresh check; every write is refused
-- ---------------------------------------------------------------------------------------------------------
-- every probe: 'Y' when rows are visible as the current role (42501 and 0 rows both count as hidden). Order is the order of the expectations below.
create function tests.g72_visible() returns text language plpgsql as $f$
declare r record; n bigint; v text := '';
begin
  for r in select * from (values
      ('league', 'select count(*) from app.league'),
      ('organization', 'select count(*) from app.organization'),
      ('season', 'select count(*) from app.season'),
      ('division', 'select count(*) from app.division'),
      ('team', 'select count(*) from app.team'),
      ('admin_invite', 'select count(*) from app.admin_invite'),
      ('admin_invite_v', 'select count(*) from app.admin_invite_v'),
      ('admin_invite_contact', 'select count(*) from app.admin_invite_contact'),
      ('audit_entry', 'select count(*) from audit.entry'),
      ('audit_entry_sensitive', 'select count(*) from audit.entry_sensitive'),
      ('child', 'select count(*) from app.child'),
      ('child_sensitive', 'select count(*) from app.child_sensitive'),
      ('guardianship', 'select count(*) from app.guardianship'),
      ('guardian_invite', 'select count(*) from app.guardian_invite'),
      ('guardian_invite_contact', 'select count(*) from app.guardian_invite_contact'),
      ('adult_others', 'select count(*) from app.adult where id <> (select authz.current_adult_id())'),
      ('adult_private_others', 'select count(*) from app.adult_private where adult_id <> (select authz.current_adult_id())'),
      ('membership_others', 'select count(*) from app.membership where adult_id <> (select authz.current_adult_id())'),
      ('team_assignment_others', 'select count(*) from app.team_assignment where adult_id <> (select authz.current_adult_id())'),
      ('mfa_factor_others', 'select count(*) from app.mfa_factor where adult_id <> (select authz.current_adult_id())'),
      ('mfa_check_others', 'select count(*) from app.mfa_check where adult_id <> (select authz.current_adult_id())'),
      ('mfa_failure', 'select count(*) from app.mfa_failure'),
      ('push_registration', 'select count(*) from app.push_registration'),
      ('consent_event', 'select count(*) from app.consent_event'),
      ('push_outbox', 'select count(*) from app.push_outbox'),
      ('notice_others', 'select count(*) from app.notice where recipient_adult_id <> (select authz.current_adult_id())')
    ) t(name, sql) loop
    begin
      execute r.sql into n;
      if n > 0 then v := v || r.name || ' '; end if;
    exception when others then
      if sqlstate <> '42501' then v := v || r.name || ':E' || sqlstate || ' '; end if;
    end;
  end loop;
  return coalesce(nullif(btrim(v), ''), 'nothing');
end $f$;

-- the commands of 037 (every org command of data-model 006 §7.2/§7.3) plus 007's remove_person_from_staff, aimed at Chargers
create function tests.g72_cmds() returns table (name text, sql text) language sql as $f$
  select * from (values
    ('create_admin_invite', $c$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('g72:inv'), 'Gate Person', 'email', 'gate72@invite.example.test', tests.admin_token('g72'), 'coach', tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), 'assistant')$c$),
    ('create_admin_invite_registrar', $c$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('g72:inv2'), 'Gate Person 2', 'email', 'gate72b@invite.example.test', tests.admin_token('g72b'), 'registrar', null, null)$c$),
    ('reshare_admin_invite', $c$select app.reshare_admin_invite(tests.admin_invite_id('Ashley Moore'), tests.admin_token('g72re'))$c$),
    ('revoke_admin_invite', $c$select app.revoke_admin_invite(tests.admin_invite_id('Jordan Ellis'))$c$),
    ('get_admin_acceptance', $c$select * from app.get_admin_acceptance(tests.admin_invite_id('Jordan Ellis'))$c$),
    ('confirm_admin_acceptance', $c$select app.confirm_admin_acceptance(tests.admin_invite_id('Jordan Ellis'))$c$),
    ('reject_admin_acceptance', $c$select app.reject_admin_acceptance(tests.admin_invite_id('Jordan Ellis'))$c$),
    ('remove_admin', $c$select app.remove_admin(tests.membership_id('ida', 'Chargers'))$c$),
    ('leave_org', $c$select app.leave_org(tests.org_id('Chargers'))$c$),
    ('reset_admin_mfa', $c$select app.reset_admin_mfa(tests.role_membership_id('tom', 'Chargers', 'treasurer'))$c$),
    ('reset_admin_mfa_admin', $c$select app.reset_admin_mfa(tests.membership_id('ida', 'Chargers'))$c$),
    ('create_season', $c$select * from app.create_season(tests.org_id('Chargers'), tests.uid('g72:season'), 'Gate Season', 'tackle_football', '2028-08-01', '2028-11-01', '2028-09-01', null)$c$),
    ('update_season', $c$select app.update_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.season_version('Chargers', 'Spring 2027 Flag'), '{"name":"Gate Renamed"}'::jsonb)$c$),
    ('archive_season', $c$select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.season_version('Chargers', 'Spring 2027 Flag'))$c$),
    ('restore_season', $c$select app.restore_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2026'), tests.season_version('Chargers', 'Fall 2026'))$c$),
    ('delete_season', $c$select app.delete_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.season_version('Chargers', 'Spring 2027 Flag'))$c$),
    ('add_division', $c$select * from app.add_division(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.uid('g72:div'), 'Gate Div', 'grade', 0, 2, null)$c$),
    ('update_division', $c$select app.update_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'), tests.division_version('Chargers', 'Fall 2027', '3rd–4th'), '{"name":"Gate Div 2"}'::jsonb)$c$),
    ('remove_division', $c$select app.remove_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', 'K–2nd'), tests.division_version('Chargers', 'Fall 2027', 'K–2nd'))$c$),
    ('add_team', $c$select * from app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'), tests.uid('g72:team'), 'Gate Team')$c$),
    ('update_team', $c$select app.update_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), tests.team_version('Chargers', 'Fall 2027', 'K–2nd Navy'), '{"name":"Gate Renamed"}'::jsonb)$c$),
    ('archive_team', $c$select app.archive_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Gold'))$c$),
    ('restore_team', $c$select app.restore_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th White'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th White'))$c$),
    ('delete_team', $c$select app.delete_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy'))$c$),
    ('assign_staff', $c$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('g72:asg'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.uid('kendra'), 'coach', 'assistant')$c$),
    ('set_staff_position', $c$select app.set_staff_position(tests.org_id('Chargers'), tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), 'head', tests.assignment_id('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$c$),
    ('unassign_staff', $c$select app.unassign_staff(tests.org_id('Chargers'), tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$c$),
    ('remove_staff', $c$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ray', 'Chargers'), array[tests.assignment_id('ray', 'Chargers', 'Fall 2027', '3rd–4th Gold')])$c$),
    ('remove_staff_registrar', $c$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('olga', 'Chargers', 'registrar'), array[]::uuid[])$c$),
    ('remove_person_from_staff', $c$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('ray'), array[tests.membership_id('ray', 'Chargers')], array[tests.assignment_id('ray', 'Chargers', 'Fall 2027', '3rd–4th Gold')])$c$),
    ('open_registration', $c$select app.open_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), null, null, tests.code('g72'))$c$),
    ('close_registration', $c$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), null)$c$),
    ('set_registration_close_date', $c$select app.set_registration_close_date(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), null, null)$c$),
    ('place_registration', $c$select app.place_registration(tests.org_id('Chargers'), tests.uid('g72:reg'), 1, tests.division_id('Chargers', 'Fall 2027', '3rd–4th'))$c$),
    ('remove_registration', $c$select app.remove_registration(tests.org_id('Chargers'), tests.uid('g72:reg'), 1)$c$)
  ) v(name, sql)
$f$;

-- one try, rolled back; the raw SQLSTATE ('none' when it ran)
create function tests.g72_raw(p_persona text, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    v := tests.err_as(p_persona, p_sql);
    raise exception 'rollback this try' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then v := 'SETUP:' || sqlstate; end if;
  end;
  perform tests.become_owner();
  return v;
end $f$;

-- 'ok' when EVERY command is refused with SM001 for the persona; otherwise the "name:got" list. A missing function shows as 42883, so it is red.
create function tests.g72_refused(p_persona text) returns text language plpgsql as $f$
declare r record; v_bad text := ''; v_code text;
begin
  for r in select * from tests.g72_cmds() loop
    v_code := tests.g72_raw(p_persona, r.sql);
    if v_code is distinct from 'SM001' then v_bad := v_bad || r.name || ':' || v_code || ' '; end if;
  end loop;
  return coalesce(nullif(btrim(v_bad), ''), 'ok');
end $f$;

-- machinery: the world is what the comments say
select is(tests.q($$select (select count(*) from app.season where organization_id in (select id from app.organization where name in ('Chargers', 'Mustangs', 'Rams')))
                       || '/' || (select count(*) from app.division where organization_id in (select id from app.organization where name in ('Chargers', 'Mustangs', 'Rams')))
                       || '/' || (select count(*) from app.team where organization_id in (select id from app.organization where name in ('Chargers', 'Mustangs', 'Rams')))$$), '5/6/6',
  'fixture: 5 seasons, 6 divisions, 6 teams over the three orgs (other test files may leave orgs of their own in the database: counted by name)');
select is(tests.q($$select count(distinct m.organization_id) || '/' || count(distinct o.league_id) from app.membership m join app.organization o on o.id = m.organization_id
                      where m.adult_id = tests.uid('tom') and m.role = 'treasurer' and m.status = 'active'$$), '3/2', '[SC-003, fixture] tom is treasurer in 3 orgs of 2 leagues');
select is(tests.q($$select count(*) from app.admin_invite where invitee_name in ('Jordan Ellis', 'Ashley Moore') and status = 'pending' and organization_id = tests.org_id('Chargers')$$), '2', 'fixture: two pending invites (a registrar and a coach) in Chargers, with contact rows to protect');

-- enrol and check: Priya has no factor in the seed; olga and fay are new
select is(tests.err($$select tests.enroll_mfa('priya')$$) || '/' || tests.err($$select tests.enroll_mfa('olga')$$), 'none/none', 'machinery: priya and olga set up their second step');
select is(tests.err_as('ida', $$select * from app.create_admin_invite(tests.org_id('Rams'), tests.uid('n72:i6'), 'fay_tre', 'email', 'faytre@invite.example.test', tests.admin_token('fay_tre'), 'treasurer', null, null)$$), 'none', 'machinery: ida invites fay as treasurer of Rams');
select is(tests.q_as('fay', $$select app.accept_admin_invite(tests.admin_token('fay_tre'))$$), 'awaiting_confirmation', 'machinery: fay accepts');
select is(tests.err_as('ida', $$select app.confirm_admin_acceptance(tests.admin_invite_id('fay_tre'))$$), 'none', 'machinery: ida confirms fay (treasurer of Rams only: the other league)');
select is(tests.err($$select tests.enroll_mfa('fay')$$), 'none', 'machinery: fay sets up her second step');

-- ---- before the check: nothing at all (FR-004, US2-5) ----
select is(tests.q_as('tom', $$select tests.g72_visible()$$), 'nothing', '[FR-004, US2-5, SC-003] tom has a factor but has not passed the check: he reads no org data at all, not even the org name');
select is(tests.q_as('priya', $$select tests.g72_visible()$$), 'nothing', '[US2-5, SC-003] priya (registrar and coach, factor set up, no check): nothing');
select is(tests.q_as('olga', $$select tests.g72_visible()$$), 'nothing', '[US2-5, SC-003] olga before the check: nothing');
select is(tests.q_as('fay', $$select tests.g72_visible()$$), 'nothing', '[US2-5, SC-003] fay before the check: nothing');
select is(tests.g72_refused('tom'), 'ok', '[FR-004, SC-003] before the check, every write command refuses tom with SM001 (not SM016: he holds no manage permission at all)');

-- ---- after a fresh check ----
select is(tests.err($$select tests.pass_mfa('tom')$$) || '/' || tests.err($$select tests.pass_mfa('priya')$$) || '/' || tests.err($$select tests.pass_mfa('olga')$$) || '/' || tests.err($$select tests.pass_mfa('fay')$$), 'none/none/none/none',
  'machinery: all four pass the second-step check now');
select is(tests.q_as('tom', $$select tests.g72_visible()$$), 'league organization season division team',
  '[FR-004, SC-003] tom after the check reads exactly the org''s name and league, its seasons, divisions and teams: no staff, invite, contact, audit, MFA, push, notice or child table');
select is(tests.q_as('priya', $$select tests.g72_visible()$$), 'league organization season division team',
  '[US2-3, SC-003] priya (registrar AND coach) reads exactly the same: holding both roles gives nothing beyond the two put together, and no other adult''s assignment');
select is(tests.q_as('tom', $$select (select count(*) from app.season) || '/' || (select count(*) from app.division) || '/' || (select count(*) from app.team)$$), '5/6/6',
  '[FR-004, SC-003] tom, treasurer in all 3 orgs, reads all 5 seasons (archived ones too), 6 divisions and 6 teams: 3 + 1 + 1, 2 + 2 + 1 + 1, 4 + 1 + 1');
select is(tests.qrows_as('priya', $$select o.name || ':' || count(*) from app.season s join app.organization o on o.id = s.organization_id group by o.name$$),
  tests.srt('Chargers:3', 'Mustangs:1', 'Rams:1'), '[SC-003] priya''s seasons by org: Chargers 3, Mustangs 1, Rams 1');
select is(tests.qrows_as('tom', $$select distinct l.name from app.league l$$), tests.srt('HCYFL', 'Hill Country'), '[FR-004] tom reads both league names (his orgs are in two leagues)');
select is(tests.g72_refused('tom'), 'ok', '[FR-004, FR-005, SC-003] after the check, every command in the list refuses tom with SM001: invites, confirmations, MFA reset, removals, season, division, team, staff writes');
select is(tests.g72_refused('priya'), 'ok', '[FR-004, FR-005, SC-003, US2-3] and priya: even her coach membership gives no write command');
select is(tests.g72_refused('olga'), 'ok', '[SC-003] and olga');
select is(tests.g72_refused('fay'), 'ok', '[SC-003, Principle I] and fay, whose org is Rams: aimed at Chargers every command is SM001 too');
select is(tests.q_as('priya', $$select count(*) from app.team_assignment$$), '1', '[US2-3, 006 FR-009] priya''s coach part reads her own assignment row and no other');
select is(tests.qrows_as('priya', $$select org_name || ':' || team_name || ':' || position from app.my_coached_teams()$$), 'Chargers:K–2nd Navy:assistant',
  '[US2-3] the Teams tab data is unchanged: K–2nd Navy as in 006, and no empty-org row for the orgs where she is only registrar');
select is(tests.q_as('tom', $$select count(*) from app.my_coached_teams()$$), '0', '[US2, SC-003] tom has no Teams rows: the treasurer role adds no team');
select is(tests.q_as('tom', $$select count(*) from app.mfa_factor where adult_id = tests.uid('tom')$$), '1', '[FR-004] a person reads their own second-step factor');
select is(tests.q_as('priya', $$select count(*) from app.mfa_factor where adult_id = tests.uid('tom')$$), '0', '[FR-004, Principle II] but not anyone else''s: no MFA status for office staff');
select is(tests.q_as('hal', $$select count(*) from app.mfa_factor where adult_id = tests.uid('tom')$$), '1', '[FR-011, F13, control] an admin (admin_mfa.manage) does read tom''s: the staff page''s second-step line');
select ok(tests.q_as('tom', $$select count(*) from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'))$$) in ('0', 'ERROR:SM001'),
  '[FR-004] the people of a team are not readable by a treasurer (no rows or SM001)');

-- ---- tenant isolation: office staff of ONE org ----
select is(tests.q_as('olga', $$select tests.g72_visible()$$), 'league organization season division team', '[SC-003] olga (registrar of Chargers only) after the check: the same table list');
select is(tests.qrows_as('olga', $$select o.name from app.organization o$$), 'Chargers', '[Principle I, SC-003] olga reads the Chargers row and no other org');
select is(tests.qrows_as('olga', $$select name from app.league$$), 'HCYFL', '[Principle I, SC-003] and HCYFL only, not Hill Country');
select is(tests.q_as('olga', $$select (select count(*) from app.season) || '/' || (select count(*) from app.division) || '/' || (select count(*) from app.team)$$), '3/4/4',
  '[Principle I, SC-003] olga reads Chargers'' 3 seasons, 4 divisions and 4 teams, and none of Mustangs'' or Rams''');
select is(tests.q_as('olga', $$select count(*) from app.season where organization_id in (tests.org_id('Rams'), tests.org_id('Mustangs'))$$), '0', '[Principle I] no season of the other two orgs, in either league');
select is(tests.qrows_as('fay', $$select o.name from app.organization o$$), 'Rams', '[Principle I, SC-003] fay (treasurer of Rams, league Hill Country) reads Rams only');
select is(tests.q_as('fay', $$select (select count(*) from app.season) || '/' || (select count(*) from app.division) || '/' || (select count(*) from app.team) || '/' || (select count(*) from app.league)$$), '1/1/1/1',
  '[Principle I, SC-003] one season, one division, one team and one league: nothing of HCYFL');
select is(tests.err_as('olga', $$select * from app.create_season(tests.org_id('Rams'), tests.uid('g72:xs'), 'Cross Season', 'cheer', '2028-08-01', '2028-11-01', '2028-09-01', null)$$), 'SM001', '[Principle I, SC-003] olga cannot write in Rams (SM001)');
select is(tests.err_as('olga', $$select * from app.create_admin_invite(tests.org_id('Mustangs'), tests.uid('g72:xi'), 'Cross Invite', 'email', 'cross72@invite.example.test', tests.admin_token('g72x'), 'registrar', null, null)$$), 'SM001', '[Principle I, SC-003] nor invite in Mustangs');
select is(tests.err_as('fay', $$select * from app.add_team(tests.org_id('Rams'), tests.division_id('Rams', 'Fall 2027 Cheer', 'Mini'), tests.uid('g72:xt'), 'Own Org Team')$$), 'SM001', '[FR-004, SC-003] fay cannot write in her OWN org either: read-only');

-- ---- a stale check (older than 7 days) is no check ----
select is(tests.err($$select tests.pass_mfa('tom', 'stale', now() - interval '7 days' - interval '1 minute')$$), 'none', 'machinery: tom has a second session whose check is 7 days and 1 minute old');
select is(tests.q_sess('tom', 'stale', $$select tests.g72_visible()$$), 'nothing', '[US2-5, 002] a check older than 7 days gives no read: the gate asks again');

-- ---- direct writes are refused too (the database, not the app, holds the line) ----
select is(tests.err_as('tom', $$update app.season set name = 'Hacked'$$), '42501', '[FR-004, FR-005, Principle I] tom cannot update a season by direct SQL');
select is(tests.err_as('priya', $$insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Chargers'), tests.uid('priya'), 'treasurer')$$), '42501', '[FR-004] priya cannot give herself a role by direct SQL');
select is(tests.err_as('tom', $$delete from app.team$$), '42501', '[FR-004] nor delete teams by direct SQL');
select is(tests.err_as('tom', $$insert into audit.entry (action, actor_kind) values ('season.created', 'adult')$$), '42501', '[Principle IV] nor write the audit log');

-- ---- the command list is complete: a new org command cannot slip past this file ----
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace and 'p_org' = any(p.proargnames)
                          and p.proname !~ '^(notify_|write_|org_t|require_permission$)' and p.proname !~ '_in_org$'
                          and p.proname !~ '^(season_registration_rows|registration_for_org|registration_guardians_for_org)$'   -- 009: reads, zero rows for non-readers (080, 083)
                          and p.proname !~ '^(set_registration_team|add_registrations_to_team|season_roster_counts)$'   -- 010: refused for priya and tom in Part 3 below; the count is a read (zero rows, 088)
                          and p.proname !~ '^(add_team_events|change_team_event|cancel_team_event|delete_team_event|preview_practices|schedule_locations|season_schedule|season_schedule_counts|team_event_history)$'   -- 011: refused for priya and tom in Part 4 below (change, cancel and delete in 090)
                          and p.proname !~ '^(org_local_instant|schedule_event_open|schedule_fields)$'   -- 011: internal helpers, granted to no role
                          and p.proname !~ '^(adult_holds_permission|chat_moderator_tag)$'   -- 012: internal helpers, granted to no role
                          and p.proname !~ '^(set_season_fee|record_org_stripe_account|mark_fee_paid|undo_fee_mark)$'   -- 013: refused for priya and tom in 105 (and for every other persona)
                          and p.proname !~ '^(org_stripe_connection|season_fee_card|season_payment_rows|registration_payment_detail)$'   -- 013: reads, zero rows for non-readers (104)
                          and p.proname !~ '^(org_card_payments_ready|org_stripe_state)$'   -- 013: internal helpers, granted to no role
                          and p.proname !~ '^(close_chat_report|chat_report_detail)$'   -- 012: refused for priya, tom and carla, and zero rows, in 096 (no persona but an org admin holds chat_reports.manage)
                          and p.proname not in (select substring(sql from 'app\.([a-z_]+)\(') from tests.g72_cmds())$$), '<none>',
  '[SC-003] every app function that takes an org (except notice and audit helpers) is in the refused list above: "cover every existing org-data write"');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname = 'remove_person_from_staff'$$), '1', '[FR-013, data-model §3.2] the new command exists');

-- ---- T054: league renamed reaches admins and not office staff ----
select tests.mark();
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL'), 'HCYFL Renamed')$$), 'none', 'machinery: the operator renames HCYFL');
select is(tests.q($$select count(*) from tests.new_notices() where kind = 'league_renamed' and recipient in ('priya', 'tom', 'olga', 'fay')$$), '0',
  '[T054, R12] registrars and treasurers (priya, tom, olga, fay) get no league_renamed notice');
select is(tests.q($$select string_agg(recipient, ',' order by recipient) from tests.new_notices() where kind = 'league_renamed' and recipient in ('hal', 'ida', 'dana', 'jon')$$), 'dana,hal,ida,jon',
  '[T054, R12] the admins of HCYFL''s orgs are told, as before');

-- ---- T059: a second step reset by an admin of another club names no one in the clubs the actor never belonged to ----
select tests.mark();
select is(tests.err_as('dana', $$select * from app.reset_admin_mfa(tests.role_membership_id('tom', 'Mustangs', 'treasurer'))$$), 'none', 'machinery: dana (Mustangs only) resets tom''s second step');
select is(coalesce(tests.np('hal', 'admin_mfa_reset') ->> 'actorElsewhere', '-') || '/' || (tests.np('hal', 'admin_mfa_reset') ? 'actorName')::text, 'true/false',
  '[T059, FR-016] hal (Chargers admin; dana never held a role there) gets actorElsewhere true and no actorName');
select is(coalesce(tests.np('jon', 'admin_mfa_reset') ->> 'actorName', '-') || '/' || (tests.np('jon', 'admin_mfa_reset') ? 'actorElsewhere')::text, 'Dana Davis/false',
  '[T059] jon (Mustangs admin, dana''s own club) gets her name and no actorElsewhere');

-- ---------------------------------------------------------------------------------------------------------
-- Part 3 (010, FR-010): the office roles get nothing from rosters (data-model 010 §8)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('priya', $$select count(*) from app.team_spot$$) || '/' || tests.q_as('tom', $$select count(*) from app.team_spot$$), '0/0',
  '[FR-010, SC-005] the registrar and the treasurer read no team spot (the table exists and the policy needs registrations.read)');
select is(tests.err_as('priya', $$select app.set_registration_team(tests.org_id('Chargers'), gen_random_uuid(), 1, null)$$) || '/' || tests.err_as('tom', $$select app.set_registration_team(tests.org_id('Chargers'), gen_random_uuid(), 1, null)$$)
          || '/' || tests.err_as('priya', $$select app.add_registrations_to_team(tests.org_id('Chargers'), gen_random_uuid(), '[]'::jsonb)$$) || '/' || tests.err_as('tom', $$select app.add_registrations_to_team(tests.org_id('Chargers'), gen_random_uuid(), '[]'::jsonb)$$),
  'SM001/SM001/SM001/SM001', '[FR-010, SC-005] both roster commands refuse the registrar and the treasurer (SM001: they hold no rosters.manage)');
select is(tests.err_as('tom', $$select * from app.my_team_roster(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$) || '/' || tests.err_as('priya', $$select * from app.my_team_roster(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$),
  'SM001/SM001', '[FR-010, SC-005] the treasurer, and the registrar for a team she does not coach, are refused the coach roster read (SM001)');
select is(tests.q_as('priya', $$select count(*) from app.my_team_roster(tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'))$$), '0',
  '[FR-010, 007] priya is also an assistant coach of K–2nd Navy: through THAT role she reads its roster (empty here): her registrar role adds nothing, her coach role gives the coach read');
select is(tests.q_as('priya', $$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2027'))$$) || '/' || tests.q_as('tom', $$select count(*) from app.season_roster_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2027'))$$), '0/0',
  '[FR-010, spec Edge Cases] the registrar and the treasurer get no roster counts (no registrations.read)');

select is(tests.q($$select pg_get_function_result('app.dispatch_claim(integer)'::regprocedure) ~ 'chat_post_id uuid\)$'$$), 'true', '[012 §3.6, 011 §3.5, R15] the claim result ends with the chat_post_id column (appended last)');

-- ---------------------------------------------------------------------------------------------------------
-- Part 4 (011, FR-008): the office roles get nothing from schedules (data-model 011 §8; 090 has the event-bound commands on a world with events)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('priya', $$select * from app.add_team_events(tests.org_id('Chargers'), gen_random_uuid(), 'org', gen_random_uuid(), '{}'::jsonb, null)$$) || '/'
          || tests.err_as('tom', $$select * from app.add_team_events(tests.org_id('Chargers'), gen_random_uuid(), 'org', gen_random_uuid(), '{}'::jsonb, null)$$) || '/'
          || tests.err_as('priya', $$select * from app.team_event_history(tests.org_id('Chargers'), gen_random_uuid())$$) || '/'
          || tests.err_as('tom', $$select * from app.team_event_history(tests.org_id('Chargers'), gen_random_uuid())$$) || '/'
          || tests.err_as('priya', $$select * from app.season_schedule_counts(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2027'), null, null)$$) || '/'
          || tests.err_as('tom', $$select * from app.season_schedule(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2027'), null, null, false, null, null, null, 10)$$),
  'SM001/SM001/SM001/SM001/SM001/SM001', '[FR-008, SC-005] the registrar and the treasurer hold neither schedules.manage nor schedules.read: the add, the History and the season schedule are refused (SM001)');

select * from finish();
rollback;
