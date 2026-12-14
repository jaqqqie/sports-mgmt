-- 024_role_invariants.sql  (T010, tests-first; FR-001, FR-002, FR-004, FR-005, FR-006, SC-005 setup)
-- Role definitions as data: the exact seed, permission list, the MFA invariants (named pin, commit-time SM031), key immutability,
-- the operator-only role functions and their audit entries. Source: data-model 006 §2, §3.1-§3.3, §6.1, §7.4; plan "024_role_invariants".
-- Builds its own org (names outside the §11 seed), so it passes before and after tests.seed_staff() exists.
-- Every statement that touches an 006 object goes through tests.q / tests.err, so one missing object fails one test.
begin;
select plan(112);

create function tests.w024() returns void language plpgsql as $f$
declare v_l uuid;
begin
  perform tests.become_owner();
  perform tests.make_user('ann'); perform tests._ensure_session('ann', 'main');
  perform tests.make_user('carl'); perform tests._ensure_session('carl', 'main');
  perform tests.profile('ann', 'Ann', 'Ames', '+14155550241');
  perform tests.profile('carl', 'Carl', 'Cole', '+14155550242');
  perform tests.become_owner();
  v_l := ops.create_league('League 024');
  perform ops.create_org(v_l, 'Lions 024');
  perform tests.add_first_admin('Lions 024', 'ann');
  perform tests.enroll_mfa('ann');
  perform tests.pass_mfa('ann');
  perform tests.authenticate_as_adult('ann');
  perform app.create_season(tests.org_id('Lions 024'), tests.uid('s024:season'), 'Fall 024', 'tackle_football'::app.sport,
    date '2027-08-03', date '2027-11-14', date '2027-09-01', null::uuid);
  perform app.add_division(tests.org_id('Lions 024'), tests.uid('s024:season'), tests.uid('s024:div'), 'D1', 'grade'::app.division_basis, 0, 2, null);
  perform app.add_team(tests.org_id('Lions 024'), tests.uid('s024:div'), tests.uid('s024:team'), 'Alpha');
  -- carl: invited as head coach, accepts, confirmed: a real coach membership (and a real assignment) to hang the FK checks on
  perform app.create_admin_invite(tests.org_id('Lions 024'), tests.uid('s024:inv'), 'carl', 'email'::app.contact_kind, 'carl@invite.example.test',
    tests.admin_token('carl'), 'coach', tests.uid('s024:team'), 'head'::app.team_position);
  perform tests.authenticate_as_adult('carl');
  perform app.accept_admin_invite(tests.admin_token('carl'));
  perform tests.authenticate_as_adult('ann');
  perform app.confirm_admin_acceptance(tests.uid('s024:inv'));
  perform tests.become_owner();
end $f$;

-- runs p_sql, forces deferred constraints, ALWAYS rolls the statement back; returns the SQLSTATE or 'none'
create function tests.t24(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    execute p_sql;
    execute 'set constraints all immediate';
    v := 'none';
    raise exception 'rollback' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then v := sqlstate; end if;
  end;
  execute 'set constraints all deferred';
  return v;
end $f$;

-- ops.define_role call text: key, needs_mfa, scope, '{perm,perm}'
create function tests.dr(p_key text, p_mfa boolean, p_scope text, p_perms text, p_label text default null) returns text language sql as $f$
  select format('select ops.define_role(%L, %L, %L, %L, %s, %L::app.role_scope, true, null, null, 50::smallint, %L::app.permission_key[])',
                p_key, coalesce(p_label, 'Label ' || p_key), 'Labels ' || p_key, 'Description of ' || p_key, p_mfa::text, p_scope, p_perms)
$f$;

-- 011: a team (or org) role with perms, labels optional, and one head position permission; two statements, run by tests.t24 (the deferred assert runs at "set constraints all immediate")
create function tests.dr11(p_key text, p_scope text, p_perms text, p_head_label text, p_head_pos text default null, p_asst_pos text default null, p_mfa boolean default false) returns text language sql as $f$
  select format('select ops.define_role(%L, %L, %L, %L, %s, %L::app.role_scope, true, %L, %L, 50::smallint, %L::app.permission_key[]); select ops.define_role_positions(%L, %L::app.permission_key[], %L::app.permission_key[])',
                p_key, 'L ' || p_key, 'Ls ' || p_key, 'D ' || p_key, p_mfa::text, p_scope, p_head_label, case when p_head_label is null then null else 'Assistant' end, p_perms, p_key,
                coalesce(p_head_pos, '{}'), coalesce(p_asst_pos, '{}'))
$f$;

create function tests.forget_audit_txid() returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  -- the fixture's deferred audit checks fire now, while its entries are still visible, and are not pending any more
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';
  alter table audit.entry disable trigger entry_forbid_mutation;
  update audit.entry set txid = txid - 1 where txid = txid_current();
  alter table audit.entry enable trigger entry_forbid_mutation;
end $f$;

select is(tests.err($$select tests.w024()$$), 'none', 'fixture: org Lions 024, admin ann, coach carl (invite, accept, confirm) on Alpha');

-- ---------------------------------------------------------------------------------------------------------
-- A. The seed and the fixed permission list (FR-001, FR-002)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.role$$), '5', '[FR-001, 007, 008b] the seed defines exactly five roles (org_admin, coach, registrar, treasurer, league_admin)');
select is(tests.q($$select concat_ws('|', key, label, plural_label, description, needs_mfa::text, scope, invitable::text, coalesce(head_label, '-'),
                                   coalesce(assistant_label, '-'), sort_order, (retired_at is null)::text) from app.role where key = 'org_admin'$$),
  'org_admin|Admin|Admins|Everything: seasons, teams, people and settings. Needs the Face ID step.|true|org|true|-|-|10|true',
  '[FR-001, §3.2 seed, spec "Changed after approval"] org_admin: org scope, needs MFA, invitable, board I2 description');
select is(tests.q($$select concat_ws('|', key, label, plural_label, description, needs_mfa::text, scope, invitable::text, coalesce(head_label, '-'),
                                   coalesce(assistant_label, '-'), sort_order, (retired_at is null)::text) from app.role where key = 'coach'$$),
  'coach|Coach|Coaches|Sees only the teams they coach, each player''s name, grade and age, and the team''s schedule. Head coaches also set practices. Play counts come later.|false|team|true|Head coach|Assistant|20|true',
  '[FR-001, §3.2 seed] coach: team scope, no MFA, invitable, head/assistant labels, board I2 description');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'org_admin'$$),
  tests.srt('season_setup.read', 'season_setup.manage', 'staff.read', 'staff.manage', 'activity.read', 'admin_mfa.manage', 'own_teams.read', 'registrations.read', 'registrations.manage', 'rosters.manage', 'schedules.read', 'schedules.manage', 'team_chats.read', 'team_chats.moderate', 'chat_reports.manage', 'fees.read', 'fees.manage'),
  '[FR-001, §3.2, 009 §2.2, 010 §2.2, 011 §2.2, 012 §2.4, 013 §2.1] org_admin holds all seventeen permissions');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'coach'$$), tests.srt('own_teams.read', 'own_team_rosters.read', 'own_team_schedules.read', 'own_team_chat.participate'),
  '[FR-001, FR-009, §3.2, 010 §2.2, 011 §2.5, 012 §2.4] coach holds own_teams.read, own_team_rosters.read, own_team_schedules.read and own_team_chat.participate (own_team_practices.manage is NOT here: it is held by position only, 011 §2.3)');
select is(tests.q($$select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.permission_key)) e$$),
  'season_setup.read,season_setup.manage,staff.read,staff.manage,activity.read,admin_mfa.manage,own_teams.read,league.read,league_admins.read,league_activity.read,registrations.read,registrations.manage,rosters.manage,own_team_rosters.read,schedules.read,schedules.manage,own_team_schedules.read,own_team_practices.manage,team_chats.read,team_chats.moderate,chat_reports.manage,own_team_chat.participate,own_team_chat.moderate,fees.read,fees.manage',
  '[FR-002, §2, 008b §1, 009 §1] the permission list, in the data-model order (the league permissions, then the two registration permissions, then the four schedule permissions (011 §1), then the five chat permissions (012 §1))');
select is(tests.q($$select (select count(*) from unnest(enum_range(null::app.permission_key)) e join app.permission p on p.key = e) || '/'
                          || (select count(*) from app.permission)$$), '25/25', '[FR-002, §3.1] every permission label has exactly one row, and no other rows exist');
select is(tests.qrows($$select key::text from app.permission where not needs_mfa$$), tests.srt('own_teams.read', 'own_team_rosters.read', 'own_team_schedules.read', 'own_team_practices.manage', 'own_team_chat.participate', 'own_team_chat.moderate'), '[FR-002, §3.1, 010 §2.2, 012 §2.2] needs_mfa is false only for own_teams.read and own_team_rosters.read, the two own_team_ schedule permissions and the two own_team_chat permissions');
select is(tests.qrows($$select key::text from app.permission where area = 'teams'$$), tests.srt('own_teams.read', 'own_team_rosters.read', 'own_team_schedules.read', 'own_team_practices.manage', 'own_team_chat.participate', 'own_team_chat.moderate'), '[§3.1, 010 §2.2, 012 §2.2] the six teams-area permissions; the other nineteen are admin-area (or league)');
select is(tests.q($$select concat_ws('/', (select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.role_scope)) e),
                                    (select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.team_position)) e),
                                    (select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.assignment_status)) e),
                                    (select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.assignment_end_reason)) e))$$),
  'org,team,league/head,assistant/active,ended/removed,stepped_down,left_staff', '[§2, 008b §1] the new enums');
select is(tests.qrows($$select column_name::text from information_schema.columns where table_schema = 'app' and table_name = 'role'$$),
  tests.srt('key', 'label', 'plural_label', 'description', 'needs_mfa', 'scope', 'invitable', 'head_label', 'assistant_label', 'sort_order',
            'retired_at', 'created_at', 'updated_at'), '[FR-001, §3.2] a definition has key, labels, MFA flag, scope, invitable, retired and timestamps');
select is(tests.err($$insert into app.role_permission (role_key, permission_key) values ('coach', 'own_teams.read')$$), '23505', '[§3.3] a role holds a permission once');
select is(tests.err($$insert into app.role (key, label, plural_label, description, needs_mfa, scope, head_label, assistant_label)
                       values ('x_org', 'X', 'Xs', 'x', true, 'org', 'Head', 'Assistant')$$), '23514', '[§3.2] only team roles have position labels');
select is(tests.err($$insert into app.role (key, label, plural_label, description, needs_mfa, scope, head_label)
                       values ('x_team', 'X', 'Xs', 'x', true, 'team', 'Head')$$), '23514', '[§3.2] head and assistant labels come together');
select is(tests.err($$insert into app.role (key, label, plural_label, description, needs_mfa, scope) values ('Bad Key', 'X', 'Xs', 'x', true, 'org')$$), '23514',
  '[§3.2] a key is lower-case words with underscores');

-- ---------------------------------------------------------------------------------------------------------
-- B. FR-004: a role with an MFA permission needs MFA (commit time, SM031); named pin (23514)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t24(tests.dr('spy', false, 'org', '{staff.read}')), 'SM031', '[FR-004, §6.1] a non-MFA role holding staff.read is refused at commit (SM031)');
select is(tests.t24(tests.dr('spy', true, 'org', '{staff.read}')), 'none', '[FR-004] control: the same role with needs_mfa is accepted');
select is(tests.t24(tests.dr('spy', false, 'org', '{own_teams.read}')), 'none', '[FR-004] control: a non-MFA role holding only own_teams.read is accepted');
select is(tests.t24(tests.dr('spy', false, 'org', '{own_teams.read,staff.manage}')), 'SM031', '[FR-004] one MFA permission among several is enough to refuse');
select is(tests.t24(tests.dr('lowteam', true, 'team', '{season_setup.read}')), 'SM031', '[FR-001, §6.1, research R5] a team-scoped role holding an admin-area permission is refused (SM031)');
select is(tests.t24(tests.dr('lowteam', false, 'team', '{own_teams.read}')), 'none', '[§6.1] control: a team-scoped role with own_teams.read is accepted');
select is(tests.t24(tests.dr('treasurer', false, 'org', '{}')), '23514', '[FR-004, constitution] a role keyed treasurer must need MFA (named pin) even before it exists (define_role)');
select is(tests.t24($$update app.role set needs_mfa = false where key = 'treasurer'$$), '23514',
  '[FR-004, 007] ... direct update of the existing treasurer row too (23514)');
select is(tests.t24($$update app.role set needs_mfa = false where key = 'registrar'$$), 'SM031',
  '[007 G5, FR-004] the registrar holds an MFA permission (season_setup.read): it cannot stop needing MFA (SM031 at commit)');
select is(tests.t24($$insert into app.permission (key, description, needs_mfa, area) values ('own_teams.read', 'x', false, 'admin')$$), '23514',
  '[007 §2] an admin-area permission must need MFA (permission_admin_area_needs_mfa)');
select is(tests.t24($$update app.permission set needs_mfa = false where key = 'season_setup.read'$$), '23514',
  '[007 §2] season_setup.read (admin area) cannot stop needing MFA');
select is(tests.t24($$update app.role set needs_mfa = false where key = 'org_admin'$$), '23514', '[FR-004, constitution] org_admin can never stop needing MFA (23514)');
select is(tests.t24(tests.dr('treasurer', true, 'org', '{}')), 'none', '[FR-004] control: treasurer with needs_mfa is accepted');
select is(tests.t24($$update app.permission set needs_mfa = true where key = 'own_teams.read'$$), 'SM031',
  '[FR-004, §6.1] making own_teams.read need MFA while coach does not is refused at commit (SM031)');
select is(tests.t24($$update app.permission set needs_mfa = false where key = 'own_teams.read'$$), 'none', '[FR-004, 007] control: relaxing a teams-area permission under an MFA role is fine (admin-area ones are pinned by the CHECK)');
select is(tests.t24($$update app.permission set area = 'admin', needs_mfa = true where key = 'own_teams.read'$$), 'SM031', '[§6.1] moving own_teams.read to the admin area while coach (team scope) holds it is refused');

-- ---------------------------------------------------------------------------------------------------------
-- C. Keys and references (FR-006: never deleted while referenced)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err($$update app.role set key = 'coach2' where key = 'coach'$$), 'SM009', '[FR-001, §6.1] a role key is immutable (SM009)');
select is(tests.err($$delete from app.role where key = 'coach'$$), '23503', '[FR-006, §3.4] a definition is not deleted while a membership refers to it (23503)');
select is(tests.err($$delete from app.permission where key = 'own_teams.read'$$), '23503', '[§3.3] a permission is not deleted while a role holds it (23503)');
select is(tests.err(tests.dr('coach', false, 'org', '{own_teams.read}')), 'SM009', '[§7.4] scope can not change once a membership or invite uses the role (SM009)');

-- ---------------------------------------------------------------------------------------------------------
-- D. Operator functions and their audit (FR-005, FR-020; §7.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_proc p join pg_roles r on r.rolname in ('authenticated', 'anon', 'service_role', 'api_service', 'sm_operator')
                     where p.pronamespace = 'ops'::regnamespace and p.proname in ('define_role', 'retire_role') and has_function_privilege(r.rolname, p.oid, 'EXECUTE')$$), '0',
  '[FR-005, §1] ops.define_role and ops.retire_role are executable by no database role (only the migration owner)');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'ops'::regnamespace and proname in ('define_role', 'retire_role')$$), '2', '[§7.4] both functions exist');
select is(tests.err_as('ann', tests.dr('mine', false, 'team', '{own_teams.read}')), '42501', '[FR-005] an org admin cannot define roles');
select is(tests.err_as('sm_operator', tests.dr('mine', false, 'team', '{own_teams.read}')), '42501', '[FR-005, §1] not even sm_operator: only the migration owner runs it');
select is(tests.audit_delta(tests.dr('mgr24', false, 'team', '{own_teams.read}')), '1/0/role.defined', '[FR-020, §7.4] defining a role writes one role.defined entry');
select is(tests.q($$select (actor_kind = 'operator' and actor_adult_id is null and organization_ids is null and before is null)::text
                      from audit.entry where action = 'role.defined' order by id desc limit 1$$), 'true',
  '[FR-005, §8] actor_kind operator, no org (so in no org''s activity), before null');
select is(tests.qrows($$select k from audit.entry e, jsonb_object_keys(e.after) k where e.action = 'role.defined' and e.after ->> 'key' = 'mgr24'$$),
  tests.srt('key', 'label', 'pluralLabel', 'description', 'needsMfa', 'scope', 'invitable', 'headLabel', 'assistantLabel', 'sortOrder', 'retired', 'permissions'),
  '[§7.4] the payload keys of a role definition');
select is(tests.q($$select (after ->> 'label') || '/' || (after ->> 'needsMfa') || '/' || (after ->> 'scope') || '/' || (after -> 'permissions')::text
                      from audit.entry where action = 'role.defined' and after ->> 'key' = 'mgr24'$$), 'Label mgr24/false/team/["own_teams.read"]',
  '[§8] the payload carries the definition and its permission list');
select is(tests.audit_delta(tests.dr('mgr24', false, 'team', '{own_teams.read}')), '0/0/-', '[§7.4] defining the same thing again writes nothing');
select is(tests.audit_delta(tests.dr('mgr24', false, 'team', '{own_teams.read}', 'Manager renamed')), '1/0/role.changed', '[FR-020, §7.4] a change writes one role.changed entry');
select is(tests.q($$select (before ->> 'label') || '>' || (after ->> 'label') from audit.entry where action = 'role.changed' order by id desc limit 1$$),
  'Label mgr24>Manager renamed', '[§8] role.changed carries before and after');
select is(tests.audit_delta($$select ops.retire_role('mgr24')$$), '1/0/role.retired', '[FR-006, FR-020] retiring writes one role.retired entry');
select is(tests.q($$select (retired_at is not null)::text || '/' || (select (after ->> 'retired') from audit.entry where action = 'role.retired' order by id desc limit 1)
                      from app.role where key = 'mgr24'$$), 'true/true', '[FR-006] retired_at is set; the entry says retired');
select is(tests.audit_delta($$select ops.retire_role('mgr24')$$), '0/0/-', '[§7.4] retiring a retired role is a no-op');
select is(tests.err($$select ops.retire_role('no_such_role')$$), 'SM001', '[§7.4] retiring an unknown role: SM001');
select is(tests.q($$select count(*) from audit.entry where action like 'role.%' and organization_ids is not null$$), '0', '[FR-021, §8] role entries belong to no org');

-- ---------------------------------------------------------------------------------------------------------
-- E. No unaudited change (Principle IV, §6.8). Last: it hides this transaction's audit entries.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t24($$update app.role set sort_order = 99 where key = 'coach'$$), 'none', 'control: a role change commits while the transaction holds an audit entry');
select is(tests.err($$select tests.forget_audit_txid()$$), 'none', 'machinery: the world''s audit entries are hidden from audit.require_entry (test-only txid shift)');
select is(tests.t24($$update app.role set sort_order = 99 where key = 'coach'$$), 'SM013', '[Principle IV, §6.8] a role changed with no audit entry fails at commit (SM013)');
select is(tests.t24($$insert into app.role_permission (role_key, permission_key) values ('coach', 'own_teams.read') on conflict do nothing$$) , 'none',
  'machinery: a no-op insert touches nothing');
select is(tests.t24($$delete from app.role_permission where role_key = 'coach'$$), 'SM013', '[Principle IV, §6.8] role_permission changes need an audit entry too (SM013)');

-- ---------------------------------------------------------------------------------------------------------
-- Feature 009: registrations.read and registrations.manage (data-model 009 §2.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select key::text || ':' || area || ':' || needs_mfa::text from app.permission where key::text like 'registrations.%'$$),
  tests.srt('registrations.read:admin:true', 'registrations.manage:admin:true'), '[009 §2.2] both registration permissions are admin-area and need the second step');
select is(tests.qrows($$select key::text || '|' || description from app.permission where key::text like 'registrations.%'$$),
  tests.srt('registrations.read|See a season''s registration status, link and counts, and its registrations: each child''s name, birth date and grade, and each guardian''s name, phone and email.',
            'registrations.manage|Open and close registration, set its close date, and place, move or remove registrations.'), '[009 §2.2] the two descriptions say what each shows or does');
select is(tests.q($$select count(*) from app.role_permission where permission_key::text like 'registrations.%' and role_key not in (select key from app.role where scope = 'org' and needs_mfa and key = 'org_admin')$$), '0',
  '[009 §2.2, user decision 2026-12-05] only the org admin role holds either (registrar, treasurer, coach and league admin hold neither)');
select is(tests.q($$select count(*) from audit.entry where action = 'role.changed' and actor_kind = 'operator' and organization_ids is null
                      and after -> 'permissions' ? 'registrations.read' and after -> 'permissions' ? 'registrations.manage' and not (before -> 'permissions' ? 'registrations.read')$$), '1',
  '[009 §2.2] migration 62 recorded one role.changed entry for the org admin role (operator actor, no org)');
select is(tests.t24($$select ops.define_role('reg_t24', 'Reg t24', 'Reg t24s', 'x', true, 'org', true, null, null, 40::smallint, array['registrations.manage', 'season_setup.read']::app.permission_key[])$$), 'SM031',
  '[009 §2.2] a role holding registrations.manage without registrations.read is refused when saved (SM031)');
select is(tests.t24($$select ops.define_role('reg_t24', 'Reg t24', 'Reg t24s', 'x', true, 'org', true, null, null, 40::smallint, array['registrations.read']::app.permission_key[])$$), 'SM031',
  '[009 §2.2] a role holding registrations.read without season_setup.read is refused (SM031)');
select is(tests.t24($$select ops.define_role('reg_t24', 'Reg t24', 'Reg t24s', 'x', true, 'org', true, null, null, 40::smallint, array['registrations.read', 'registrations.manage']::app.permission_key[])$$), 'SM031',
  '[009 §2.2] a role holding both but not season_setup.read is refused (SM031)');
select is(tests.t24($$select ops.define_role('reg_t24', 'Reg t24', 'Reg t24s', 'x', true, 'org', true, null, null, 40::smallint, array['registrations.read', 'season_setup.read']::app.permission_key[])$$), 'none',
  '[009 §2.2, 039] a role holding registrations.read and season_setup.read is accepted');

-- ---------------------------------------------------------------------------------------------------------
-- Feature 010: rosters.manage and own_team_rosters.read (data-model 010 §2.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select key::text || ':' || area || ':' || needs_mfa::text from app.permission where key::text in ('rosters.manage', 'own_team_rosters.read')$$),
  tests.srt('rosters.manage:admin:true', 'own_team_rosters.read:teams:false'), '[010 §2.2] rosters.manage is admin-area and needs the second step; own_team_rosters.read is teams-area and does not');
select is(tests.qrows($$select key::text || '|' || description from app.permission where key::text in ('rosters.manage', 'own_team_rosters.read')$$),
  tests.srt('rosters.manage|Put registered children on teams, move them between teams and take them off.',
            'own_team_rosters.read|See the roster of the teams I''m assigned to: each player''s name, grade and age.'), '[010 §2.2] the two descriptions say what each does');
select is(tests.q($$select count(*) from app.role_permission where permission_key = 'rosters.manage' and role_key <> 'org_admin'$$) || '/' || tests.q($$select count(*) from app.role_permission where permission_key = 'own_team_rosters.read' and role_key <> 'coach'$$)
          || '/' || tests.q($$select count(*) from app.role_permission where permission_key = 'rosters.manage' and role_key = 'org_admin'$$) || '/' || tests.q($$select count(*) from app.role_permission where permission_key = 'own_team_rosters.read' and role_key = 'coach'$$),
  '0/0/1/1', '[010 §2.2, FR-010] only the org admin holds rosters.manage and only the coach holds own_team_rosters.read (registrar, treasurer and league admin hold neither)');
select is(tests.q($$select count(*) from audit.entry where action = 'role.changed' and actor_kind = 'operator' and organization_ids is null and after -> 'permissions' ? 'rosters.manage' and not (before -> 'permissions' ? 'rosters.manage')$$)
          || '/' || tests.q($$select count(*) from audit.entry where action = 'role.changed' and actor_kind = 'operator' and organization_ids is null and after -> 'permissions' ? 'own_team_rosters.read' and not (before -> 'permissions' ? 'own_team_rosters.read')$$), '1/1',
  '[010 §2.2] migration 65 recorded one role.changed entry for the org admin role and one for the coach role (operator actor, no org)');
select is(tests.t24($$select ops.define_role('ros_t24', 'Ros t24', 'Ros t24s', 'x', true, 'org', true, null, null, 40::smallint, array['rosters.manage', 'season_setup.read']::app.permission_key[])$$), 'SM031',
  '[010 §2.2] a role holding rosters.manage without registrations.read is refused when saved (SM031: the roster views read through 009''s reads)');
select is(tests.t24($$select ops.define_role('ros_t24', 'Ros t24', 'Ros t24s', 'x', false, 'team', true, null, null, 40::smallint, array['own_team_rosters.read']::app.permission_key[])$$), 'SM031',
  '[010 §2.2] a role holding own_team_rosters.read without own_teams.read is refused (SM031: the roster sits on the team page that permission opens)');
select is(tests.t24($$select ops.define_role('ros_t24', 'Ros t24', 'Ros t24s', 'x', false, 'team', true, null, null, 40::smallint, array['own_team_rosters.read', 'rosters.manage', 'registrations.read', 'season_setup.read']::app.permission_key[])$$), 'SM031',
  '[010 §2.2, 006 R5] a team-scoped role holding rosters.manage (admin area) is refused (SM031)');
select is(tests.t24($$select ops.define_role('ros_t24', 'Ros t24', 'Ros t24s', 'x', true, 'org', true, null, null, 40::smallint, array['rosters.manage', 'registrations.read', 'season_setup.read']::app.permission_key[])$$) || '/'
          || tests.t24($$select ops.define_role('ros_t24', 'Ros t24', 'Ros t24s', 'x', false, 'team', true, null, null, 40::smallint, array['own_teams.read', 'own_team_rosters.read']::app.permission_key[])$$), 'none/none',
  '[010 §2.2, 039] controls: an org role with rosters.manage + registrations.read + season_setup.read and a team role with own_teams.read + own_team_rosters.read are accepted');

-- 011: grants (data-model §2.5, FR-008)
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key in ('org_admin', 'coach', 'registrar', 'treasurer', 'league_admin') and permission_key::text in ('schedules.read', 'schedules.manage', 'own_team_schedules.read', 'own_team_practices.manage')$$),
  tests.srt('schedules.read', 'schedules.manage', 'own_team_schedules.read'), '[FR-008, 011 §2.5] role-wide: the org admin holds schedules.read and schedules.manage, the coach own_team_schedules.read; nobody holds own_team_practices.manage role-wide');
select is(tests.q($$select count(*) from app.role_permission where permission_key::text like 'schedules.%' and role_key <> 'org_admin'$$) || '/' || tests.q($$select count(*) from app.role_permission where permission_key = 'own_team_schedules.read' and role_key <> 'coach'$$), '0/0',
  '[FR-008] registrar, treasurer and league admin get nothing new');
select is(tests.qrows($$select role_key || ':' || position::text || ':' || permission_key::text from app.role_position_permission$$), tests.srt('coach:head:own_team_practices.manage', 'coach:head:own_team_chat.moderate'), '[FR-008, ADR 0017, 012 §2.4] "a coach in the head position" holds the practice permission and own_team_chat.moderate, as data (two rows)');
select is(tests.qrows($$select key::text || ':' || area || ':' || needs_mfa::text from app.permission where key::text in ('schedules.read', 'schedules.manage', 'own_team_schedules.read', 'own_team_practices.manage')$$),
  tests.srt('schedules.read:admin:true', 'schedules.manage:admin:true', 'own_team_schedules.read:teams:false', 'own_team_practices.manage:teams:false'), '[011 §2.2] areas and MFA flags');
select is(tests.qrows($$select key::text || '|' || description from app.permission where key::text in ('schedules.read', 'schedules.manage', 'own_team_schedules.read', 'own_team_practices.manage')$$),
  tests.srt('schedules.read|See every team''s schedule in the org''s seasons, and who added or changed each event.', 'schedules.manage|Add, change, cancel and delete games and practices on any team''s schedule.',
            'own_team_schedules.read|See the schedule of the teams I''m assigned to.', 'own_team_practices.manage|Add, change, cancel and delete practices on the teams I''m assigned to.'), '[011 §2.2] the four descriptions');
select is(tests.q($$select count(*) from pg_proc p join pg_roles r on r.rolname in ('authenticated', 'anon', 'service_role', 'api_service', 'sm_operator')
                     where p.pronamespace = 'ops'::regnamespace and p.proname = 'define_role_positions' and has_function_privilege(r.rolname, p.oid, 'EXECUTE')$$) || '/'
          || tests.q($$select count(*) from pg_proc where pronamespace = 'ops'::regnamespace and proname = 'define_role_positions'$$), '0/1', '[P8 sibling, 011 §2.4] ops.define_role_positions exists and is executable by no database role');
-- the eight assert_role_definitions refusals (SM031 at commit), each beside the accepted control (§2.3). Base: a team role with labels, own_teams.read + own_team_schedules.read, head may set practices.
select is(tests.t24(tests.dr11('r0', 'team', '{own_teams.read,own_team_schedules.read}', 'Head', '{own_team_practices.manage}')), 'none', 'control: the base role (team scope, labelled, schedule read role-wide, practice permission for the head position) is accepted');
select is(tests.t24(tests.dr11('r1', 'org', '{own_teams.read,own_team_schedules.read}', null, '{own_team_practices.manage}')), 'SM031', '[§2.3 rule 1] a position row on an org-scoped role is refused');
select is(tests.t24(tests.dr11('r1b', 'team', '{own_teams.read,own_team_schedules.read}', null, '{own_team_practices.manage}')), 'SM031', '[§2.3 rule 1] ... and on a team role with no head label');
select is(tests.t24(tests.dr11('r2', 'team', '{own_teams.read,own_team_schedules.read}', 'Head', '{own_teams.read}')), 'SM031', '[§2.3 rule 2] own_teams.read is never granted by position');
select is(tests.t24(tests.dr11('r2b', 'team', '{own_teams.read,own_team_schedules.read}', 'Head', '{season_setup.read}')), 'SM031', '[§2.3 rule 2] nor an admin-area permission');
select is(tests.t24($$update app.permission set needs_mfa = true where key = 'own_team_practices.manage'$$), 'SM031',
  '[§2.3 rule 3] a position row whose permission needs the second step, on a role that does not (the coach): refused at commit');
select is(tests.t24($$update app.permission set needs_mfa = false where key = 'own_team_practices.manage'$$), 'none', 'control: leaving it as it is');
select is(tests.t24(tests.dr('r4', true, 'org', '{season_setup.read,schedules.manage}')), 'SM031', '[§2.3 rule 4] schedules.manage without schedules.read');
select is(tests.t24(tests.dr('r4', true, 'org', '{season_setup.read,schedules.read,schedules.manage}')), 'none', 'control: with it');
select is(tests.t24(tests.dr('r5', true, 'org', '{schedules.read}')), 'SM031', '[§2.3 rule 5] schedules.read without season_setup.read');
select is(tests.t24(tests.dr('r5', true, 'org', '{season_setup.read,schedules.read}')), 'none', 'control: with it');
select is(tests.t24(tests.dr('r6', false, 'team', '{own_team_schedules.read}')), 'SM031', '[§2.3 rule 6] own_team_schedules.read without own_teams.read');
select is(tests.t24(tests.dr('r6', false, 'team', '{own_teams.read,own_team_schedules.read}')), 'none', 'control: with it');
select is(tests.t24(tests.dr('r7', false, 'team', '{own_teams.read,own_team_practices.manage}')), 'SM031', '[§2.3 rule 7] own_team_practices.manage held role-wide without own_team_schedules.read');
select is(tests.t24(tests.dr11('r7b', 'team', '{own_teams.read}', 'Head', '{own_team_practices.manage}')), 'SM031', '[§2.3 rule 7] ... or in any position without own_team_schedules.read role-wide');
select is(tests.t24(tests.dr11('r7c', 'team', '{own_teams.read,own_team_schedules.read}', 'Head', null, '{own_team_practices.manage}')), 'none', 'control: the ASSISTANT position may hold it as data (FR-008: giving it to assistants later is data, not code)');
select is(tests.t24(tests.dr11('r8', 'team', '{own_teams.read,own_team_schedules.read}', 'Head', '{own_team_schedules.read}')), 'SM031', '[§2.3 rule 8] own_team_schedules.read is never granted by position (every coach on a team reads its schedule)');
select is(tests.t24(tests.dr11('r8b', 'team', '{own_teams.read,own_team_schedules.read}', 'Head', null, '{own_team_schedules.read}')), 'SM031', '[§2.3 rule 8] ... for the assistant position either');
select is(tests.q($$select count(*) from app.role_position_permission$$), '2', 'control: none of the refused or accepted trial roles above was kept (the coach''s row is the only one)');

-- 012 §2.3 (SM031 at commit; tests.t24 and tests.dr as in section B of this file)
select is(tests.t24(tests.dr('chatread', true, 'org', '{team_chats.read}')), 'SM031', '[012 §2.3 rule 1] team_chats.read without season_setup.read is refused');
select is(tests.t24(tests.dr('chatmod', true, 'org', '{season_setup.read,team_chats.moderate}')), 'SM031', '[012 §2.3 rule 2] team_chats.moderate without team_chats.read is refused');
select is(tests.t24(tests.dr('chatrep', true, 'org', '{season_setup.read,chat_reports.manage}')), 'SM031', '[012 §2.3 rule 2] chat_reports.manage without team_chats.read is refused');
select is(tests.t24(tests.dr('chatok', true, 'org', '{season_setup.read,team_chats.read,team_chats.moderate,chat_reports.manage}')), 'none', '[012 §2.3] control: all three with their prerequisites are accepted');
select is(tests.t24(tests.dr('ownchat', false, 'team', '{own_team_chat.participate}')), 'SM031', '[012 §2.3 rule 3] own_team_chat.participate without own_teams.read is refused');
select is(tests.t24(tests.dr('ownmod', false, 'team', '{own_teams.read,own_team_chat.moderate}')), 'SM031', '[012 §2.3 rule 4] own_team_chat.moderate role-wide without participate is refused');
select is(tests.t24(tests.dr('ownok', false, 'team', '{own_teams.read,own_team_chat.participate,own_team_chat.moderate}')), 'none', '[012 §2.3] control: participate and moderate together are accepted');
select is(tests.t24(tests.dr11('ownpos', 'team', '{own_teams.read}', 'Head', '{own_team_chat.moderate}')), 'SM031',
  '[012 §2.3 rule 4] own_team_chat.moderate in a POSITION of a role that does not hold own_team_chat.participate role-wide is refused');
select is(tests.t24(tests.dr11('ownpos5', 'team', '{own_teams.read,own_team_chat.participate}', 'Head', '{own_team_chat.participate}')), 'SM031',
  '[012 §2.3 rule 5] a role_position_permission row for own_team_chat.participate is refused: it is never granted by position (app.chat_member_rooms reads role_permission only)');
select is(tests.t24(tests.dr11('ownposok', 'team', '{own_teams.read,own_team_chat.participate}', 'Head', '{own_team_chat.moderate}')), 'none',
  'control: the head position may hold own_team_chat.moderate when the role holds participate role-wide');

-- 012 §2.4 grants (P28-P35 siblings)
select is(tests.qrows($$select role_key || ':' || permission_key::text from app.role_permission where permission_key::text in ('team_chats.read', 'team_chats.moderate', 'chat_reports.manage', 'own_team_chat.participate', 'own_team_chat.moderate')$$),
  tests.srt('org_admin:team_chats.read', 'org_admin:team_chats.moderate', 'org_admin:chat_reports.manage', 'coach:own_team_chat.participate'),
  '[012 §2.4] role-wide: the org admin holds the three admin chat permissions, the coach holds own_team_chat.participate; registrar, treasurer and league admin hold none; nobody holds own_team_chat.moderate role-wide');
select is(tests.qrows($$select role_key || ':' || position::text || ':' || permission_key::text from app.role_position_permission where permission_key::text like 'own\_team\_chat%'$$), 'coach:head:own_team_chat.moderate',
  '[012 §2.4, ADR 0017] the head position holds own_team_chat.moderate as data; the assistant holds nothing');
select is(tests.qrows($$select key::text || ':' || area || ':' || needs_mfa::text from app.permission where key::text in ('team_chats.read', 'team_chats.moderate', 'chat_reports.manage', 'own_team_chat.participate', 'own_team_chat.moderate')$$),
  tests.srt('team_chats.read:admin:true', 'team_chats.moderate:admin:true', 'chat_reports.manage:admin:true', 'own_team_chat.participate:teams:false', 'own_team_chat.moderate:teams:false'), '[012 §2.2] areas and MFA flags');
select is(tests.q($$select count(*) from app.role_permission where permission_key::text in ('team_chats.read', 'team_chats.moderate', 'chat_reports.manage') and role_key <> 'org_admin'$$), '0', '[012 §2.4] registrar, treasurer and league admin get nothing new');

select * from finish();
rollback;
