-- 037_permission_gate.sql  (T010, tests-first; FR-003, FR-007, FR-008, SC-004)
-- No command and no org-data read succeeds without the permission it names, and the MFA check applies exactly when the permission needs it.
-- TABLE-DRIVEN like 032/033/035: every command of data-model 006 §7.2 and §7.3, aimed at Chargers (O1), tried by each state of the caller,
-- each try in its own rolled-back sub-transaction. Plus the catalog pins (no role key in a policy or an authz function; the old functions gone).
-- The world is tests.seed_world_or_diag() including tests.seed_staff() (data-model 006 §11; helper block in pending-tests/pgtap/README.md).
-- 007 (T022, specs/007-office-staff research R12, FR-001, FR-003, SC-004): section F adds the registrar (priya) and treasurer (tom) rows to the matrix, from
--   tests.seed_office_or_diag() (00001_helpers.sql): both hold only season_setup.read, so every command is SM001 whatever their check, and their reads are exactly
--   season setup after a fresh check. The catalog pin on role literals widens from authz to the app and ops function bodies.
--
-- Result of one try: 'pass' = the gate let it through (the command ran or was refused LATER, by an SMxxx rule other than SM001/SM016),
-- 'SM001' / 'SM016' = refused by the gate, anything else (42883 missing function, 42501, ...) is reported as it is, so a missing 006 object is red.
--   hal (control)                   pass for every command
--   hal_stale, hal_nocheck          SM016 (every command's permission needs MFA)
--   luis (coach O1)                 SM001 for every admin command
--   dana (admin of O2, aimed at O1) SM001;  kim (removed admin), alice (guardian) SM001
begin;
select plan(53);

select tests.seed_world_or_diag();
select tests.seed_office_or_diag();

-- (name, permission, sql). Targets exist in the world and are valid for hal.
create function tests.g37_cmds() returns table (name text, perm text, sql text) language sql as $f$
  select * from (values
    ('create_admin_invite', 'staff.manage', $c$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('g37:inv'), 'Gate Person', 'email', 'gate37@invite.example.test', tests.admin_token('g37'), 'coach', tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), 'assistant')$c$),
    ('reshare_admin_invite', 'staff.manage', $c$select app.reshare_admin_invite(tests.admin_invite_id('Ashley Moore'), tests.admin_token('g37re'))$c$),
    ('revoke_admin_invite', 'staff.manage', $c$select app.revoke_admin_invite(tests.admin_invite_id('Ashley Moore'))$c$),
    ('get_admin_acceptance', 'staff.manage', $c$select * from app.get_admin_acceptance(tests.admin_invite_id('mia'))$c$),
    ('confirm_admin_acceptance', 'staff.manage', $c$select app.confirm_admin_acceptance(tests.admin_invite_id('mia'))$c$),
    ('reject_admin_acceptance', 'staff.manage', $c$select app.reject_admin_acceptance(tests.admin_invite_id('mia'))$c$),
    ('remove_admin', 'staff.manage', $c$select app.remove_admin(tests.membership_id('ida', 'Chargers'))$c$),
    ('leave_org', 'staff.manage', $c$select app.leave_org(tests.org_id('Chargers'))$c$),
    ('reset_admin_mfa', 'admin_mfa.manage', $c$select app.reset_admin_mfa(tests.membership_id('ida', 'Chargers'))$c$),
    ('create_season', 'season_setup.manage', $c$select * from app.create_season(tests.org_id('Chargers'), tests.uid('g37:season'), 'Gate Season', 'tackle_football', '2028-08-01', '2028-11-01', '2028-09-01', null)$c$),
    ('update_season', 'season_setup.manage', $c$select app.update_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.season_version('Chargers', 'Spring 2027 Flag'), '{"name":"Gate Renamed"}'::jsonb)$c$),
    ('archive_season', 'season_setup.manage', $c$select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.season_version('Chargers', 'Spring 2027 Flag'))$c$),
    ('restore_season', 'season_setup.manage', $c$select app.restore_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2026'), tests.season_version('Chargers', 'Fall 2026'))$c$),
    ('delete_season', 'season_setup.manage', $c$select app.delete_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.season_version('Chargers', 'Spring 2027 Flag'))$c$),
    ('add_division', 'season_setup.manage', $c$select * from app.add_division(tests.org_id('Chargers'), tests.season_id('Chargers', 'Spring 2027 Flag'), tests.uid('g37:div'), 'Gate Div', 'grade', 0, 2, null)$c$),
    ('update_division', 'season_setup.manage', $c$select app.update_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'), tests.division_version('Chargers', 'Fall 2027', '3rd–4th'), '{"name":"Gate Div 2"}'::jsonb)$c$),
    ('remove_division', 'season_setup.manage', $c$select app.remove_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', 'K–2nd'), tests.division_version('Chargers', 'Fall 2027', 'K–2nd'))$c$),
    ('add_team', 'season_setup.manage', $c$select * from app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'), tests.uid('g37:team'), 'Gate Team')$c$),
    ('update_team', 'season_setup.manage', $c$select app.update_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), tests.team_version('Chargers', 'Fall 2027', 'K–2nd Navy'), '{"name":"Gate Renamed"}'::jsonb)$c$),
    ('archive_team', 'season_setup.manage', $c$select app.archive_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Gold'))$c$),
    ('restore_team', 'season_setup.manage', $c$select app.restore_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th White'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th White'))$c$),
    ('delete_team', 'season_setup.manage', $c$select app.delete_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy'))$c$),
    ('assign_staff', 'staff.manage', $c$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('g37:asg'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.uid('kendra'), 'coach', 'assistant')$c$),
    ('set_staff_position', 'staff.manage', $c$select app.set_staff_position(tests.org_id('Chargers'), tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), 'head', tests.assignment_id('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$c$),
    ('unassign_staff', 'staff.manage', $c$select app.unassign_staff(tests.org_id('Chargers'), tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$c$),
    ('remove_staff', 'staff.manage', $c$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ray', 'Chargers'), array[tests.assignment_id('ray', 'Chargers', 'Fall 2027', '3rd–4th Gold')])$c$)
  ) v(name, perm, sql)
$f$;

-- one try, rolled back; classified as described in the header
create function tests.g37_code(p_persona text, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    v := tests.err_as(p_persona, p_sql);
    raise exception 'rollback this try' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then v := 'SETUP:' || sqlstate; end if;
  end;
  perform tests.become_owner();
  return case when v in ('SM001', 'SM016') then v when v = 'none' or v ~ '^SM' then 'pass' else v end;
end $f$;

-- 'ok' when every command gives p_expected for the caller; otherwise the list of "name:got" that differ
create function tests.g37_run(p_persona text, p_expected text) returns text language plpgsql as $f$
declare r record; v_bad text := ''; v_code text;
begin
  for r in select * from tests.g37_cmds() loop
    v_code := tests.g37_code(p_persona, r.sql);
    if v_code is distinct from p_expected then v_bad := v_bad || r.name || ':' || v_code || ' '; end if;
  end loop;
  return coalesce(nullif(btrim(v_bad), ''), 'ok');
end $f$;

-- raw SQLSTATE of one try, rolled back
create function tests.g37_raw(p_persona text, p_sql text) returns text language plpgsql as $f$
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

-- the org-data reads: 'Y' (rows visible), 'N' (zero rows), 'E<sqlstate>'
create function tests.g37_reads() returns text language plpgsql as $f$
declare r record; n bigint; v text := '';
begin
  for r in select * from (values
      ('league', 'select count(*) from app.league'),
      ('organization', 'select count(*) from app.organization'),
      ('membership_others', 'select count(*) from app.membership where adult_id <> tests.uid(''hal'')'),
      ('admin_invite', 'select count(*) from app.admin_invite'),
      ('admin_invite_v', 'select count(*) from app.admin_invite_v'),
      ('admin_invite_contact', 'select count(*) from app.admin_invite_contact'),
      ('season', 'select count(*) from app.season'),
      ('division', 'select count(*) from app.division'),
      ('team', 'select count(*) from app.team'),
      ('team_assignment', 'select count(*) from app.team_assignment'),
      ('audit_org_entries', 'select count(*) from audit.entry where organization_ids is not null'),
      ('adult_others', 'select count(*) from app.adult where id <> tests.uid(''hal'')'),
      ('mfa_factor_others', 'select count(*) from app.mfa_factor where adult_id <> tests.uid(''hal'')')
    ) t(name, sql) loop
    begin
      execute r.sql into n;
      v := v || r.name || ':' || case when n > 0 then 'Y' else 'N' end || ' ';
    exception when others then
      v := v || r.name || ':E' || sqlstate || ' ';
    end;
  end loop;
  return btrim(v);
end $f$;
create function tests.g37_expect(p_letter text) returns text language sql as $f$
  select string_agg(n || ':' || p_letter, ' ' order by ord) from unnest(array['league', 'organization', 'membership_others', 'admin_invite', 'admin_invite_v',
    'admin_invite_contact', 'season', 'division', 'team', 'team_assignment', 'audit_org_entries', 'adult_others', 'mfa_factor_others']) with ordinality u(n, ord)
$f$;

-- ---------------------------------------------------------------------------------------------------------
-- A. Commands (FR-007, FR-008): every command of §7.2 and §7.3 against O1, one caller state at a time
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from tests.g37_cmds()$$), '26', 'machinery: 26 commands (every §7.2 command with an org argument and every §7.3 org command)');
select is(tests.g37_run('hal', 'pass'), 'ok', '[FR-007, control] hal (admin, fresh check): no command is refused by the gate');
select is(tests.g37_run('hal_stale', 'SM016'), 'ok', '[FR-008, 002 FR-006] hal with a 7-day-old check: every command needs MFA and gets SM016');
select is(tests.g37_run('hal_nocheck', 'SM016'), 'ok', '[FR-008] hal on a session with no check: SM016 everywhere');
select is(tests.g37_run('luis', 'SM001'), 'ok', '[FR-007, FR-009] luis (coach of O1): every admin command is SM001, whatever role he holds');
select is(tests.g37_run('dana', 'SM001'), 'ok', '[Principle I, FR-007] dana (admin of O2, fresh) aimed at O1: SM001');
select is(tests.g37_run('kim', 'SM001'), 'ok', '[002 FR-017] kim (removed admin of O1): SM001');
select is(tests.g37_run('alice', 'SM001'), 'ok', '[FR-007] alice (guardian, no role): SM001');
select is(tests.g37_run('rex', 'SM001'), 'ok', '[FR-017] rex (removed coach): SM001');
select is(tests.g37_run('ray', 'SM001'), 'ok', '[FR-007] ray (coach of O1 and O3, no admin role anywhere): SM001 aimed at O1');
select is(tests.g37_run('ida', 'pass'), 'ok', '[FR-010] ida (admin of O1 and also an assistant coach): the admin role still passes');

-- ---------------------------------------------------------------------------------------------------------
-- B. Step down: self-service, no MFA (FR-008, FR-018)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.g37_raw('luis', $$select app.step_down(tests.assignment_id('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$$), 'none',
  '[FR-018, FR-008] luis (no second factor at all) steps down from his own assignment: own_teams.read does not need MFA');
select is(tests.g37_raw('luis', $$select app.step_down(tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$$), 'SM001',
  '[FR-018, §7.3] luis cannot step kendra down: SM001');
select is(tests.g37_raw('hal', $$select app.step_down(tests.assignment_id('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$$), 'SM001',
  '[§7.3] step down is self-service only: hal on luis''s assignment gets SM001');
select is(tests.g37_raw('hal_nocheck', $$select app.step_down(tests.assignment_id('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'), 1)$$), 'SM001', '[§7.3] and an admin without a check gets SM001, not SM016');
select is(tests.g37_raw('luis', $$select app.step_down(gen_random_uuid(), 1)$$), 'SM001', '[§7.3] an unknown assignment is SM001');
select is(tests.g37_raw('rex', $$select app.step_down(tests.assignment_id('rex', 'Chargers', 'Fall 2027', 'K–2nd Navy', 'ended'), 1)$$), 'SM001', '[§7.3] an ended assignment cannot be stepped down from');

-- ---------------------------------------------------------------------------------------------------------
-- C. Reads (FR-007: a membership in some role gives no access by itself)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', 'select tests.g37_reads()'), tests.g37_expect('Y'), '[FR-007, control] hal (fresh) reads every org table: admins'' access is exactly what it was');
select is(tests.q_as('hal_stale', 'select tests.g37_reads()'), tests.g37_expect('N'), '[FR-008] hal with a stale check reads none of them');
select is(tests.q_as('hal_nocheck', 'select tests.g37_reads()'), tests.g37_expect('N'), '[FR-008] hal with no check reads none of them');
-- the two "others" probes exclude hal, so luis's own membership and adult rows count as Y (test fix: luis sees his own rows)
select is(tests.q_as('luis', 'select tests.g37_reads()'),
  replace(replace(replace(tests.g37_expect('N'), 'team_assignment:N', 'team_assignment:Y'), 'membership_others:N', 'membership_others:Y'), 'adult_others:N', 'adult_others:Y'),
  '[FR-007, FR-009] luis reads none of them, except his own membership and adult rows and the assignment rows of his own team (038 pins the exact rows)');

-- ---------------------------------------------------------------------------------------------------------
-- D. A permission that does not need MFA works without the check (FR-008)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('luis', $$select count(*) from app.my_coached_teams()$$), '1', '[FR-008, FR-019] luis has no factor and no check: his teams are still readable');
select is(tests.q_as('luis', $$select count(*) from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$), '4', '[FR-008, FR-009] ... and the people of his team: 2 coaches and 2 admins');

-- ---------------------------------------------------------------------------------------------------------
-- E. Catalog (FR-003): permissions, never role keys
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select v.fn || ':' || v.perm from (values
    ('create_admin_invite', 'staff.manage'), ('reshare_admin_invite', 'staff.manage'), ('revoke_admin_invite', 'staff.manage'),
    ('get_admin_acceptance', 'staff.manage'), ('confirm_admin_acceptance', 'staff.manage'), ('reject_admin_acceptance', 'staff.manage'),
    ('remove_admin', 'staff.manage'), ('leave_org', 'staff.manage'), ('reset_admin_mfa', 'admin_mfa.manage'),
    ('create_season', 'season_setup.manage'), ('update_season', 'season_setup.manage'), ('archive_season', 'season_setup.manage'),
    ('restore_season', 'season_setup.manage'), ('delete_season', 'season_setup.manage'), ('add_division', 'season_setup.manage'),
    ('update_division', 'season_setup.manage'), ('remove_division', 'season_setup.manage'),
    ('add_team', 'season_setup.manage'), ('update_team', 'season_setup.manage'), ('archive_team', 'season_setup.manage'),
    ('restore_team', 'season_setup.manage'), ('delete_team', 'season_setup.manage'),
    ('assign_staff', 'staff.manage'), ('set_staff_position', 'staff.manage'), ('unassign_staff', 'staff.manage'), ('remove_staff', 'staff.manage'),
    ('step_down', 'own_teams.read')) v(fn, perm)
  where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = v.fn
                      and p.prosrc ~ ('require_permission\([^;]*''' || replace(v.perm, '.', '\.') || '''')
                      and p.prosrc !~ 'require_org_admin')$$),
  '<none>', '[FR-003, §7.2, §7.3] each command''s source asks require_permission(…, ''<its permission>'') and no longer require_org_admin');
select is(tests.q($$select count(*) from pg_policies where schemaname in ('app', 'audit')
                      and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '(org_admin|coach|treasurer|registrar|league_admin\M)'$$), '0',
  '[FR-003, §4] no row-level policy names a role key');
select is(tests.q($$select (qual ~ 'my_org_ids_with')::text from pg_policies where schemaname = 'app' and tablename = 'season' and policyname = 'season_select'$$), 'true',
  '[FR-003, §4] season_select asks authz.my_org_ids_with(...): the policy is written on permissions');
select is(tests.q($$select count(*) from pg_policies where schemaname = 'app' and tablename = 'team_assignment' and policyname = 'team_assignment_select'$$), '1', '[§4] team_assignment_select exists');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'authz'::regnamespace and prosrc ~ '''(org_admin|coach|treasurer|registrar|league_admin)'''$$), '0',
  '[FR-003, §5] no authz function body contains a quoted role key');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'authz'::regnamespace$$), '28', '[§5, 008b §2.6, 011 §3.1, 012 §3.2] the authz schema holds 28 functions (+ can_read_chat and can_post_chat for 012; 15 - 6 + 10, + 5 league functions, + my_child_team_ids and can_read_team_schedule)');
select is(tests.q($$select count(*) from pg_proc p where (p.pronamespace = 'authz'::regnamespace and p.proname in
    ('my_admin_org_ids', 'my_admin_org_ids_mfa', 'my_admin_league_ids_mfa', 'my_co_admin_adult_ids', 'is_org_admin', 'is_org_admin_mfa'))
    or (p.pronamespace = 'app'::regnamespace and p.proname in ('require_org_admin', 'require_org_admin_mfa'))$$), '0',
  '[§5, migration 46] the role-shaped functions are gone');
select is(tests.q($$select (to_regtype('app.membership_role') is null)::text$$), 'true', '[§2, migration 39] the app.membership_role enum is gone');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname = 'require_permission'
                      and (has_function_privilege('authenticated', oid, 'EXECUTE') or has_function_privilege('anon', oid, 'EXECUTE') or has_function_privilege('api_service', oid, 'EXECUTE'))$$),
  '0', '[§7.1] require_permission is granted to no role');
select is(tests.q($$select has_function_privilege('authenticated', 'app.role_is_admin(text)', 'EXECUTE')::text$$), 'true', '[§5] app.role_is_admin(text) is executable by authenticated');

-- ---------------------------------------------------------------------------------------------------------
-- F. 007: office staff (registrar priya, treasurer tom) in the matrix; the role-literal scan widens (R12)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from tests.g37_cmds()$$), '26', 'machinery: still the same 26 commands (072 runs 007''s own list, with remove_person_from_staff, for every office persona)');
select is(tests.q($$select string_agg(role_key || ':' || permission_key::text, ',' order by role_key) from app.role_permission where role_key in ('registrar', 'treasurer')$$), 'registrar:season_setup.read,treasurer:season_setup.read',
  '[FR-001, FR-002] the registrar and treasurer roles hold exactly one permission each: season_setup.read');
select is(tests.q($$select app.role_is_admin('registrar')::text || '/' || app.role_is_admin('treasurer')::text || '/' || app.role_is_admin('org_admin')::text || '/' || app.role_is_admin('coach')::text$$), 'false/false/true/false',
  '[FR-001, ADR 0015] neither office role is an admin role (they cannot manage staff); org_admin is, coach is not');
select is(tests.q($$select count(*) from app.permission where area = 'admin' and not needs_mfa$$), '0', '[FR-003] every permission used in the Admin tab (area admin) needs MFA');
select is(tests.q($$select count(*) from pg_constraint where conrelid = 'app.permission'::regclass and conname = 'permission_admin_area_needs_mfa' and contype = 'c'$$), '1',
  '[FR-003, R2] the database enforces it: the CHECK permission_admin_area_needs_mfa exists (024 tests its two refusals)');
select is(tests.q($$select count(*) from app.role where key in ('registrar', 'treasurer') and needs_mfa and scope = 'org' and invitable and retired_at is null$$), '2', '[FR-001] both roles are org-wide, invitable, need MFA');
select is(tests.q($$select string_agg(key, ',' order by sort_order) from app.role$$), 'org_admin,registrar,treasurer,coach,league_admin', '[FR-001, 008b] the roles'' order: Admin, Registrar, Treasurer, Coach, League admin (sort_order 10, 12, 14, 20, 30)');
-- tom: a factor, no check passed yet; priya: no factor at all
select is(tests.g37_run('tom', 'SM001'), 'ok', '[FR-001, SC-003] tom (treasurer of O1, factor but no check): every command is SM001: he holds none of their permissions (not SM016)');
select is(tests.g37_run('priya', 'SM001'), 'ok', '[FR-001, SC-003] priya (registrar and assistant coach of O1, no factor): every command is SM001');
select is(tests.q_as('tom', 'select tests.g37_reads()'),
  replace(replace(replace(tests.g37_expect('N'), 'membership_others:N', 'membership_others:Y'), 'adult_others:N', 'adult_others:Y'), 'mfa_factor_others:N', 'mfa_factor_others:Y'),
  '[FR-004, SC-003] tom before the check reads none of them, except his own membership, adult and factor rows (the "others" probes exclude hal, not him)');
select is(tests.q_as('priya', 'select tests.g37_reads()'),
  replace(replace(replace(tests.g37_expect('N'), 'membership_others:N', 'membership_others:Y'), 'adult_others:N', 'adult_others:Y'), 'team_assignment:N', 'team_assignment:Y'),
  '[FR-004, US2-3] priya before the check: only her own rows, and her own coach assignment (own_teams.read needs no MFA); no season setup yet');
select is(tests.err($$select tests.enroll_mfa('priya')$$) || '/' || tests.err($$select tests.pass_mfa('tom')$$) || '/' || tests.err($$select tests.pass_mfa('priya')$$), 'none/none/none', 'machinery: priya sets up her second step; tom and priya pass the check');
select is(tests.g37_run('tom', 'SM001'), 'ok', '[FR-001, SC-003] tom after a fresh check: every command is still SM001: the check adds read access, never write');
select is(tests.g37_run('priya', 'SM001'), 'ok', '[FR-001, SC-003] priya after a fresh check: every command is still SM001');
select is(tests.q_as('tom', 'select tests.g37_reads()'),
  replace(replace(replace(replace(replace(replace(replace(replace(tests.g37_expect('N'), 'membership_others:N', 'membership_others:Y'), 'adult_others:N', 'adult_others:Y'), 'mfa_factor_others:N', 'mfa_factor_others:Y'),
    'league:N', 'league:Y'), 'organization:N', 'organization:Y'), 'season:N', 'season:Y'), 'division:N', 'division:Y'), 'team:N', 'team:Y'),
  '[FR-004, SC-003] tom after the check reads the league and org, seasons, divisions and teams, and nothing else (admin_invite, contacts, audit, other adults'' MFA all N)');
select is(tests.q_as('priya', 'select tests.g37_reads()'),
  replace(replace(replace(replace(replace(replace(replace(replace(replace(tests.g37_expect('N'), 'membership_others:N', 'membership_others:Y'), 'adult_others:N', 'adult_others:Y'), 'mfa_factor_others:N', 'mfa_factor_others:Y'),
    'league:N', 'league:Y'), 'organization:N', 'organization:Y'), 'season:N', 'season:Y'), 'division:N', 'division:Y'), 'team:N', 'team:Y'), 'team_assignment:N', 'team_assignment:Y'),
  '[FR-004, US2-3] priya after the check: the same plus her own assignment: holding two roles gives the two together and nothing more');
select is(tests.q_as('tom', $$select (select count(*) from app.membership where adult_id <> tests.uid('tom') and organization_id = tests.org_id('Chargers'))
                              + (select count(*) from app.admin_invite_contact) + (select count(*) from app.mfa_factor where adult_id <> tests.uid('tom'))$$), '0',
  '[FR-004, Principle II] no co-staff membership, no invitee contact and nobody else''s second step, over three orgs');
select is(tests.q($$select count(*) from pg_proc where pronamespace in ('app'::regnamespace, 'ops'::regnamespace) and proname not in ('define_role', 'retire_role')
                      and prosrc ~ '''(org_admin|coach|treasurer|registrar|league_admin)'''$$), '0',
  '[FR-001, SC-004, R12] no app or ops function body contains a quoted role key (ops.rename_league was the last: migration 54)');
select is(tests.q($$select count(*) from pg_policies where schemaname in ('app', 'audit', 'ops', 'authz') and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '(org_admin|coach|treasurer|registrar|league_admin\M)'$$), '0',
  '[FR-001, SC-004] and no policy of any schema names one');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'remove_person_from_staff'
                      and p.prosrc ~ 'require_permission\([^;]*''staff\.manage'''$$), '1', '[FR-013, §3.2] remove_person_from_staff asks require_permission(..., ''staff.manage'')');

select * from finish();
rollback;
