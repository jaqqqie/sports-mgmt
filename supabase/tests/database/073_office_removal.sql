-- 073_office_removal.sql  (T034, tests-first; specs/007-office-staff FR-012, FR-013, FR-014, FR-015, FR-016, SC-005, US4; data-model §3.1, §3.2, §5; research R4, R5, R6)
-- app.remove_staff ("Remove as <role>") picks its audit action and notice by whether the person keeps another NON-ADMIN role in the org:
--   another remains -> staff.role_removed + staff_role_removed; none remains -> staff.removed + staff_removed (006, unchanged).
-- app.remove_person_from_staff ("Remove from staff") ends EVERY non-admin membership and all their assignments in one change: one audit entry (roles[], teams[]),
--   one staff_removed notice; SM022 when the sets differ from what the admin saw, SM023 when nothing is left (a replay writes nothing), never touches an admin membership.
-- The race (two concurrent Remove as on one person) cannot be shown in one pgTAP transaction: apps/api/test/integration/office-staff-remove.test.ts pins it (data-model §6).
-- The world is tests.seed_world_or_diag() + tests.seed_office_or_diag() (priya registrar+coach, tom treasurer, in Chargers/Rams/Mustangs), plus the multi-role people built in w073():
--   Chargers:  priya {registrar, coach K–2nd Navy}   ray {coach 3rd–4th Gold, registrar}   luis {coach 3rd–4th Navy, treasurer}   kendra {coach 3rd–4th Navy, registrar, treasurer}
--              ida {org_admin, coach K–2nd Navy, registrar}   tom {treasurer}
--   Rams: priya registrar, tom treasurer, ray coach (Mini Stars).     Mustangs: priya registrar, tom treasurer.
begin;
select plan(79);

select tests.seed_world_or_diag();
select tests.seed_office_or_diag();

create function tests.ae73(p_action text, p_expr text) returns text language sql as $f$
  select tests.q(format('select (%s)::text from (select * from audit.entry where action = %L order by id desc limit 1) e', p_expr, p_action))
$f$;
create function tests.ae73j(p_action text, p_expr text) returns jsonb language plpgsql as $f$
declare t text := tests.ae73(p_action, p_expr);
begin
  return case when t like 'ERROR:%' then jsonb_build_object('error', t) else t::jsonb end;
exception when others then
  return jsonb_build_object('error', t);
end $f$;
create function tests.np(p_who text, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v jsonb;
begin
  select n.params into v from app.notice n where n.recipient_adult_id = tests.uid(p_who) and n.kind::text = p_kind order by n.created_at desc, n.id desc limit 1;
  return coalesce(v, jsonb_build_object('error', 'none'));
exception when others then
  return jsonb_build_object('error', sqlstate);
end $f$;
-- SQL text of an array of the person's ACTIVE non-admin membership ids / active assignment ids in the org (owner-side, evaluated before the persona is assumed)
create function tests.mids73(p_who text, p_org text) returns text language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select 'array[' || coalesce(string_agg(quote_literal(m.id::text) || '::uuid', ',' order by m.id), '') || ']::uuid[]' into v
    from app.membership m where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id(p_org) and m.status = 'active' and not app.role_is_admin(m.role);
  return v;
end $f$;
create function tests.aids73(p_who text, p_org text) returns text language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select 'array[' || coalesce(string_agg(quote_literal(a.id::text) || '::uuid', ',' order by a.id), '') || ']::uuid[]' into v
    from app.team_assignment a where a.adult_id = tests.uid(p_who) and a.organization_id = tests.org_id(p_org) and a.status = 'active';
  return v;
end $f$;
-- the full Remove-from-staff call for a person as the caller currently sees them
create function tests.rps(p_org text, p_who text) returns text language sql as $f$
  select format('select app.remove_person_from_staff(tests.org_id(%L), tests.uid(%L), %s, %s)', p_org, p_who, tests.mids73(p_who, p_org), tests.aids73(p_who, p_org))
$f$;

create function tests.w073() returns void language plpgsql as $f$
begin
  perform tests.add_staff('Chargers', 'hal', 'ray',    'registrar', null, null, 'ray_reg');
  perform tests.add_staff('Chargers', 'hal', 'luis',   'treasurer', null, null, 'luis_tre');
  perform tests.add_staff('Chargers', 'hal', 'kendra', 'registrar', null, null, 'kendra_reg');
  perform tests.add_staff('Chargers', 'hal', 'kendra', 'treasurer', null, null, 'kendra_tre');
  perform tests.add_staff('Chargers', 'hal', 'ida',    'registrar', null, null, 'ida_reg');
  perform tests.become_owner();
  perform tests.mark();
end $f$;
select is(tests.err($$select tests.w073()$$), 'none', 'machinery: the multi-role people are built through invite, accept and confirm');
select is(tests.active_roles('priya', 'Chargers') || '|' || tests.active_roles('ray', 'Chargers') || '|' || tests.active_roles('luis', 'Chargers') || '|' || tests.active_roles('kendra', 'Chargers') || '|' || tests.active_roles('ida', 'Chargers'),
  'coach,registrar|coach,registrar|coach,treasurer|coach,registrar,treasurer|coach,org_admin,registrar', 'fixture: the roles each person holds in Chargers');

-- ---------------------------------------------------------------------------------------------------------
-- A. app.remove_staff: Remove as <role> (FR-012, R4)
-- ---------------------------------------------------------------------------------------------------------
-- A1. an org-wide role while another remains: staff.role_removed
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('luis', 'Chargers', 'treasurer'), array[]::uuid[])$$)),
  '1/0/staff.role_removed', '[FR-012, SC-005, R4] Remove as treasurer on luis (he stays a coach) writes ONE staff.role_removed entry');
select is(tests.ae73j('staff.role_removed', $$jsonb_build_object('bs', e.before ->> 'status', 'br', e.before #>> '{role,key}', 'as', e.after ->> 'status', 'ar', e.after #>> '{role,key}', 'subject', e.subject_adult_id = tests.uid('luis'),
      'm', e.membership_id = tests.role_membership_id('luis', 'Chargers', 'treasurer', 'removed'))$$),
  jsonb_build_object('bs', 'active', 'br', 'treasurer', 'as', 'removed', 'ar', 'treasurer', 'subject', true, 'm', true), '[§5] the entry carries the role snapshot before and after, the subject and the membership');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'luis'$$), 'luis:staff_role_removed:subject',
  '[FR-012, FR-016, §5] luis gets exactly one notice: staff_role_removed (not staff_removed)');
select is((tests.np('luis', 'staff_role_removed') ->> 'roleLabel') || '/' || (tests.np('luis', 'staff_role_removed') ->> 'orgName') || '/' || (tests.np('luis', 'staff_role_removed') ->> 'actorName'),
  'Treasurer/Chargers/Hal Hill', '[§5] params: roleLabel Treasurer, orgName, actorName ("Dana Whitfield removed you as registrar of ...")');
select is(tests.q($$select count(*) from tests.new_notices() where recipient in ('hal', 'ida', 'dana') and kind like 'staff\_%'$$), '0', '[FR-016] admins get no staff_* notice');
select is(tests.active_roles('luis', 'Chargers'), 'coach', '[FR-012] luis is still a coach');
select is(tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('luis') and organization_id = tests.org_id('Chargers') and status = 'active'$$), '1', '[FR-012] and still on 3rd–4th Navy: an org-wide role has no assignments to end');

-- A2. a TEAM role while another remains: the assignment ends with it, in one change
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('ray', 'Chargers', 'coach'), array[%s]::uuid[])$$, (select quote_literal(tests.assignment_id('ray', 'Chargers', 'Fall 2027', '3rd–4th Gold')::text)))),
  '1/0/staff.role_removed', '[FR-012, SC-005] Remove as coach on ray (he stays a registrar): ONE staff.role_removed entry, ending the Gold assignment in the same change');
select is(tests.ae73j('staff.role_removed', $$jsonb_build_object('br', e.before #>> '{role,key}', 'n', jsonb_array_length(e.after -> 'teams'), 't0', e.after #>> '{teams,0,name}', 'sn', e.after #>> '{teams,0,seasonName}', 'p0', e.after #>> '{teams,0,position,key}')$$),
  jsonb_build_object('br', 'coach', 'n', 1, 't0', '3rd–4th Gold', 'sn', 'Fall 2027', 'p0', 'head'), '[§5] a team role''s entry names the team, season and position: "removed Ray Dawson as coach (was coach of 3rd–4th Gold)"');
select is(tests.q($$select status::text || '/' || ended_reason::text || '/' || (ended_by_adult_id = tests.uid('hal'))::text from app.team_assignment where adult_id = tests.uid('ray') and team_id = tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold')$$),
  'ended/left_staff/true', '[FR-012] the Gold assignment ended as left_staff, by hal');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'ray'$$), 'ray:staff_role_removed', '[FR-012, FR-016] one staff_role_removed notice to ray');
select is(tests.np('ray', 'staff_role_removed') ->> 'roleLabel', 'Coach', '[§5] naming the coach role');
select is(tests.active_roles('ray', 'Chargers') || '|' || tests.active_roles('ray', 'Rams'), 'registrar|coach', '[FR-012, Principle I] ray is still a Chargers registrar, and his Rams coach role (another org, another league) is untouched');
select is(tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('ray') and status = 'active'$$), '1', '[Principle I] his Mini Stars assignment in Rams is still active');

-- A3. the LAST non-admin role in the org: staff.removed, as 006
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('ray', 'Chargers', 'registrar'), array[]::uuid[])$$)),
  '1/0/staff.removed', '[FR-012, R4] Remove as registrar on ray''s LAST Chargers role writes staff.removed, not staff.role_removed (his Rams coach role is another org)');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'ray'$$), 'ray:staff_removed', '[FR-016] and the notice is staff_removed');
select is(tests.np('ray', 'staff_removed') ->> 'roleLabel', 'Registrar', '[§5, 006] staff_removed from remove_staff still names the role');
select is(tests.ae73j('staff.removed', $$jsonb_build_object('br', e.before #>> '{role,key}', 'ar', e.after #>> '{role,key}', 'roles', e.after -> 'roles')$$),
  jsonb_build_object('br', 'registrar', 'ar', 'registrar', 'roles', null), '[§5] the 006 payload is unchanged: a single role snapshot, no roles[]');
-- A4. an org-wide-only person (tom, treasurer, Rams; ida confirms): the only role
select is(tests.audit_delta_as('ida', format($$select app.remove_staff(tests.org_id('Rams'), tests.role_membership_id('tom', 'Rams', 'treasurer'), array[]::uuid[])$$)),
  '1/0/staff.removed', '[FR-012] tom''s only Rams role ends: staff.removed (his Chargers and Mustangs roles do not count: another org)');
select is(tests.active_roles('tom', 'Chargers') || '|' || tests.active_roles('tom', 'Rams') || '|' || tests.active_roles('tom', 'Mustangs'), 'treasurer|<none>|treasurer', '[Principle I] tom is a treasurer of the other two orgs still');
-- A5. refusals
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('ray', 'Chargers', 'registrar', 'removed'), array[]::uuid[])$$)), 'ERROR:SM023',
  '[FR-014, R6] a repeat: SM023 (gone), and NO second audit entry');
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('kendra', 'Chargers', 'treasurer'), array[%s]::uuid[])$$, (select quote_literal(tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy')::text)))),
  'ERROR:SM022', '[FR-014] an assignment set that differs from the membership''s (kendra''s treasurer role has none): SM022, nothing written');
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ida', 'Chargers'), array[]::uuid[])$$)), 'ERROR:SM015', '[FR-013, 006] an admin membership: SM015 (002''s Remove admin governs it)');
select is(tests.err_as('priya', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('kendra', 'Chargers', 'treasurer'), array[]::uuid[])$$)), 'SM001', '[FR-004, SC-003] a registrar cannot remove staff: SM001');
select is(tests.err_as('hal_stale', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('kendra', 'Chargers', 'treasurer'), array[]::uuid[])$$)), 'SM016', '[FR-014, 002] an admin without a fresh check: SM016');
select is(tests.err_as('dana', format($$select app.remove_staff(tests.org_id('Chargers'), tests.role_membership_id('kendra', 'Chargers', 'treasurer'), array[]::uuid[])$$)), 'SM001', '[Principle I] an admin of another org: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- B. app.remove_person_from_staff: Remove from staff (FR-013, R5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select (pg_get_function_result('app.remove_person_from_staff(uuid, uuid, uuid[], uuid[])'::regprocedure))$$), 'void', '[data-model §3.2] app.remove_person_from_staff(p_org, p_adult, p_expected_membership_ids, p_expected_assignment_ids) returns void');
select is(tests.q($$select has_function_privilege('api_service', 'app.remove_person_from_staff(uuid, uuid, uuid[], uuid[])', 'EXECUTE')::text || '/' || has_function_privilege('authenticated', 'app.remove_person_from_staff(uuid, uuid, uuid[], uuid[])', 'EXECUTE')::text
                      || '/' || has_function_privilege('anon', 'app.remove_person_from_staff(uuid, uuid, uuid[], uuid[])', 'EXECUTE')::text$$), 'false/true/false', '[§3.2, 006] granted as 006 commands are: to authenticated only (api_service is NOINHERIT and runs each request as authenticated), never anon');
select is(tests.q($$select (prosrc ~ 'require_permission\([^;]*''staff\.manage''')::text || '/' || (prosrc !~ '''(org_admin|coach|registrar|treasurer)''')::text from pg_proc where pronamespace = 'app'::regnamespace and proname = 'remove_person_from_staff'$$), 'true/true',
  '[FR-001, 006 FR-003] it asks require_permission(..., ''staff.manage'') and names no role key');

-- refusals first (each writes nothing)
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('priya'), array[%s]::uuid[], %s)$$,
  (select quote_literal(tests.role_membership_id('priya', 'Chargers', 'registrar')::text)), tests.aids73('priya', 'Chargers'))), 'ERROR:SM022',
  '[FR-014] the admin saw only the registrar role, priya also holds coach (another admin added it meanwhile): SM022, nothing written');
select is(tests.audit_delta_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('priya'), %s, array[]::uuid[])$$, tests.mids73('priya', 'Chargers'))), 'ERROR:SM022',
  '[FR-014] the assignment set misses K–2nd Navy: SM022');
select is(tests.audit_delta_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('priya'), array[%s, gen_random_uuid()]::uuid[], %s)$$,
  (select string_agg(quote_literal(m.id::text), ',') from app.membership m where m.adult_id = tests.uid('priya') and m.organization_id = tests.org_id('Chargers') and m.status = 'active'), tests.aids73('priya', 'Chargers'))), 'ERROR:SM022',
  '[FR-014] an expected membership that no longer exists (an extra id): SM022');
select is(tests.audit_delta_as('hal', tests.rps('Chargers', 'alice')), 'ERROR:SM023', '[FR-014] a person with no staff role at all (a guardian): SM023');
select is(tests.audit_delta_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('cody'), array[]::uuid[], array[]::uuid[])$$)), 'ERROR:SM023',
  '[Principle I, FR-014] cody is a Mustangs coach: in Chargers there is nothing to end (SM023)');
select is(tests.audit_delta_as('hal', tests.rps('Chargers', 'hal')), 'ERROR:SM023', '[FR-013] an admin with no non-admin role: nothing to end (SM023); the admin role is never touched');
select is(tests.err_as('luis', tests.rps('Chargers', 'kendra')), 'SM001', '[FR-007] a coach cannot remove people from staff: SM001');
select is(tests.err_as('tom', tests.rps('Chargers', 'kendra')), 'SM001', '[FR-004, SC-003] a treasurer cannot: SM001');
select is(tests.err_as('priya', tests.rps('Chargers', 'kendra')), 'SM001', '[FR-004, SC-003] a registrar cannot: SM001');
select is(tests.err_as('dana', tests.rps('Chargers', 'kendra')), 'SM001', '[Principle I] an admin of another org cannot: SM001');
select is(tests.err_as('hal_stale', tests.rps('Chargers', 'kendra')), 'SM016', '[002] an admin whose check is over 7 days old: SM016');
select is(tests.err_as('hal_nocheck', tests.rps('Chargers', 'kendra')), 'SM016', '[002] an admin with no check: SM016');

-- success: priya, registrar and assistant on K–2nd Navy (the spec's example)
select tests.mark();
select is(tests.audit_delta_as('hal', tests.rps('Chargers', 'priya')), '1/0/staff.removed', '[FR-013, SC-005] Remove from staff on priya: ONE staff.removed entry for both roles and the team');
select is(tests.ae73j('staff.removed', $$jsonb_build_object('bs', e.before ->> 'status', 'as', e.after ->> 'status', 'subject', e.subject_adult_id = tests.uid('priya'), 'nomem', e.membership_id is null,
      'nb', jsonb_array_length(e.before -> 'roles'), 'na', jsonb_array_length(e.after -> 'roles'),
      'keys', (select string_agg(r ->> 'key', ',') from jsonb_array_elements(e.after -> 'roles') r))$$),
  jsonb_build_object('bs', 'active', 'as', 'removed', 'subject', true, 'nomem', true, 'nb', 2, 'na', 2, 'keys', 'registrar,coach'),
  '[§3.2, §5] before and after list both roles in role order (registrar 12, coach 20); the subject is priya; the entry names no single membership');
select is(tests.ae73j('staff.removed', $$jsonb_build_object('n', jsonb_array_length(e.after -> 'teams'), 't0', e.after #>> '{teams,0,name}', 'sn', e.after #>> '{teams,0,seasonName}',
      'role', coalesce(e.after #>> '{teams,0,role,key}', e.after #>> '{teams,0,role}'), 'p0', e.after #>> '{teams,0,position,key}',
      'tid', coalesce(e.after #>> '{teams,0,teamId}', e.after #>> '{teams,0,id}') = tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy')::text)$$),
  jsonb_build_object('n', 1, 't0', 'K–2nd Navy', 'sn', 'Fall 2027', 'role', 'coach', 'p0', 'assistant', 'tid', true),
  '[§3.2, §5] teams[] names K–2nd Navy with its season, the role and the position: "(was registrar, and coach of K–2nd Navy)"');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'priya'$$), 'priya:staff_removed:subject',
  '[FR-013, FR-016] ONE notice to priya, staff_removed: "Dana Whitfield removed you from the staff of Boerne Youth Chargers."');
select is(tests.np('priya', 'staff_removed') -> 'roleLabel', 'null'::jsonb, '[§3.2, §5] roleLabel is JSON null: the app words the notice without a role');
select is((tests.np('priya', 'staff_removed') ->> 'actorName') || '/' || (tests.np('priya', 'staff_removed') ->> 'orgName'), 'Hal Hill/Chargers', '[§5] actorName and orgName');
select is(tests.active_roles('priya', 'Chargers') || '|' || tests.active_roles('priya', 'Rams') || '|' || tests.active_roles('priya', 'Mustangs'), '<none>|registrar|registrar',
  '[FR-013, Principle I] every Chargers role ended; her Rams and Mustangs registrar roles (other orgs, other league) are untouched');
select is(tests.q($$select status::text || '/' || ended_reason::text || '/' || (ended_by_adult_id = tests.uid('hal'))::text from app.team_assignment where adult_id = tests.uid('priya') and team_id = tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy')$$),
  'ended/left_staff/true', '[FR-013] her K–2nd Navy assignment ended as left_staff, by hal, in the same change');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('priya') and organization_id = tests.org_id('Chargers') and status = 'removed' and ended_by_adult_id = tests.uid('hal') and ended_by_kind = 'adult'$$), '2',
  '[FR-013] both memberships are removed, by hal');
-- access ends at once (US4-3): priya now reads seasons of Rams and Mustangs only (she needs a check: she has a factor now)
select is(tests.err($$select tests.enroll_mfa('priya')$$) || '/' || tests.err($$select tests.pass_mfa('priya')$$), 'none/none', 'machinery: priya sets up her second step and passes the check');
select is(tests.qrows_as('priya', $$select o.name || ':' || count(*) from app.season s join app.organization o on o.id = s.organization_id group by o.name$$), tests.srt('Mustangs:1', 'Rams:1'),
  '[FR-013, US4] her access to Chargers season setup ended at once; the other two orgs still show');
select is(tests.audit_delta_as('hal', tests.rps('Chargers', 'priya')), 'ERROR:SM023', '[FR-014, R6] a replay: SM023 (gone) and no second audit entry');
select is(tests.audit_delta_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('priya'), %s, array[]::uuid[])$$, 'array[gen_random_uuid()]')), 'ERROR:SM023',
  '[FR-014, R6] a replay with the OLD expected ids is still SM023, not SM022: nothing is left to compare');

-- three roles (kendra): the list order and one entry
select tests.mark();
select is(tests.audit_delta_as('hal', tests.rps('Chargers', 'kendra')), '1/0/staff.removed', '[FR-013, SC-005] kendra holds three roles: still ONE entry');
select is(tests.ae73('staff.removed', $$(select string_agg(r ->> 'key', ',') from jsonb_array_elements(e.after -> 'roles') r) || '/' || jsonb_array_length(e.after -> 'teams')$$), 'registrar,treasurer,coach/1',
  '[§5] roles in role order (registrar 12, treasurer 14, coach 20), one team: "(was registrar, treasurer, and coach of 3rd–4th Navy)"');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'kendra'$$), 'kendra:staff_removed', '[FR-013] one notice, whatever the number of roles');

-- one role (tom in Mustangs, dana confirms)
select tests.mark();
select is(tests.audit_delta_as('dana', tests.rps('Mustangs', 'tom')), '1/0/staff.removed', '[FR-013] one non-admin role: Remove from staff still writes one staff.removed entry');
select is(tests.ae73('staff.removed', $$jsonb_array_length(e.after -> 'roles') || '/' || jsonb_array_length(e.after -> 'teams') || '/' || (e.after #>> '{roles,0,key}')$$), '1/0/treasurer',
  '[§5] with one role it is a one-item roles[] and no teams: the activity line is identical to the single-role line "(was treasurer)"');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'tom'$$), 'tom:staff_removed', '[FR-013, FR-016] tom gets staff_removed');
select is(tests.active_roles('tom', 'Chargers') || '|' || tests.active_roles('tom', 'Mustangs'), 'treasurer|<none>', '[Principle I] his Chargers role is untouched');

-- an admin who is also staff (ida: org_admin + coach + registrar): only the staff roles end, whoever asks (here ida herself)
select tests.mark();
select is(tests.audit_delta_as('ida', tests.rps('Chargers', 'ida')), '1/0/staff.removed', '[FR-013, 006] an admin may remove her own staff roles: one entry');
select is(tests.active_roles('ida', 'Chargers'), 'org_admin', '[FR-013, US4-5, 002] her admin membership is untouched; her coach and registrar roles ended');
select is(tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('ida') and organization_id = tests.org_id('Chargers') and status = 'active'$$), '0', '[FR-013] and her K–2nd Navy assignment ended');
select is(tests.ae73('staff.removed', $$(select string_agg(r ->> 'key', ',') from jsonb_array_elements(e.after -> 'roles') r)$$), 'registrar,coach', '[§5] the admin role is not in roles[]');
select is(tests.err_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('ida'), array[%L]::uuid[], array[]::uuid[])$$, tests.membership_id('ida', 'Chargers'))), 'SM023',
  '[FR-013, US4-5] naming the admin membership as the thing to end finds nothing to end (SM023): the last-admin rule never comes into play');
select is(tests.q($$select count(*) from app.membership where organization_id = tests.org_id('Chargers') and role = 'org_admin' and status = 'active'$$), '2', '[002] Chargers still has its two active admins, hal and ida (kim was removed in the seed, mia is only awaiting confirmation)');

-- order and duplicates do not matter: the sets are compared as sets
select tests.mark();
select is(tests.err_as('hal', format($$select app.remove_person_from_staff(tests.org_id('Chargers'), tests.uid('luis'), (select array_agg(x order by x desc) || array_agg(x) from unnest(%s) x), %s)$$, tests.mids73('luis', 'Chargers'), tests.aids73('luis', 'Chargers'))), 'none',
  '[FR-014, 006] ids given in another order and with duplicates are compared as sets');
select is(tests.active_roles('luis', 'Chargers'), '<none>', '[FR-013] luis''s coach role ended');

-- ---------------------------------------------------------------------------------------------------------
-- E. Frozen assignments (T057, spec "After review"): an assignment on an archived team or season is not shown to the admin, so it is not compared;
--    it still ends in the same change (left_staff) and stays in the audit teams[]
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$select tests.add_staff('Mustangs', 'dana', 'rex', 'coach', tests.team_id('Mustangs', 'Fall 2027', '8U Navy'), 'assistant', 'rex_frozen')$$), 'none', 'machinery: rex is an assistant coach of Mustangs 8U Navy');
select is(tests.err($$select tests.add_staff('Mustangs', 'dana', 'lee', 'coach', tests.team_id('Mustangs', 'Fall 2027', '8U Navy'), 'assistant', 'lee_frozen')$$), 'none', 'machinery: lee too');
select is(tests.err_as('dana', $$select app.archive_team(tests.org_id('Mustangs'), tests.team_id('Mustangs', 'Fall 2027', '8U Navy'), tests.team_version('Mustangs', 'Fall 2027', '8U Navy'))$$), 'none', 'machinery: the team is archived: both assignments are frozen');
select tests.mark();
select is(tests.audit_delta_as('dana', format($$select app.remove_person_from_staff(tests.org_id('Mustangs'), tests.uid('rex'), %s, array[]::uuid[])$$, tests.mids73('rex', 'Mustangs'))),
  '1/0/staff.removed', '[T057, FR-013] Remove from staff with only the visible assignment ids (none): the frozen assignment does not make it a conflict');
select is(tests.q($$select string_agg(a.status || '/' || a.ended_reason::text, ',') from app.team_assignment a where a.adult_id = tests.uid('rex') and a.organization_id = tests.org_id('Mustangs')$$), 'ended/left_staff',
  '[T057] the frozen assignment ended in the same change, as left_staff');
select is(tests.ae73('staff.removed', $$jsonb_array_length(e.after -> 'teams') || '/' || (e.after #>> '{teams,0,name}')$$), '1/8U Navy', '[T057] and it is still in the audit entry''s teams[]');
select is(tests.audit_delta_as('dana', format($$select app.remove_staff(tests.org_id('Mustangs'), %L::uuid, array[]::uuid[])$$, tests.role_membership_id('lee', 'Mustangs', 'coach'))),
  '1/0/staff.removed', '[T057, FR-012] Remove as coach with no visible assignment ids: removed, not a conflict');
select is(tests.q($$select string_agg(a.status || '/' || a.ended_reason::text, ',') from app.team_assignment a where a.adult_id = tests.uid('lee') and a.organization_id = tests.org_id('Mustangs')$$), 'ended/left_staff',
  '[T057] the frozen assignment ended with the membership');

select * from finish();
rollback;
