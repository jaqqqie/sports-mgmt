-- 024_role_invariants.sql  (T010, tests-first; FR-001, FR-002, FR-004, FR-005, FR-006, SC-005 setup)
-- Role definitions as data: the exact seed, permission list, the MFA invariants (named pin, commit-time SM031), key immutability,
-- the operator-only role functions and their audit entries. Source: data-model 006 §2, §3.1-§3.3, §6.1, §7.4; plan "024_role_invariants".
-- Builds its own org (names outside the §11 seed), so it passes before and after tests.seed_staff() exists.
-- Every statement that touches an 006 object goes through tests.q / tests.err, so one missing object fails one test.
begin;
select plan(57);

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
  'coach|Coach|Coaches|Sees only the teams they coach. Rosters and play counts come later.|false|team|true|Head coach|Assistant|20|true',
  '[FR-001, §3.2 seed] coach: team scope, no MFA, invitable, head/assistant labels, board I2 description');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'org_admin'$$),
  tests.srt('season_setup.read', 'season_setup.manage', 'staff.read', 'staff.manage', 'activity.read', 'admin_mfa.manage', 'own_teams.read'),
  '[FR-001, §3.2] org_admin holds all seven permissions');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'coach'$$), 'own_teams.read',
  '[FR-001, FR-009, §3.2] coach holds only own_teams.read');
select is(tests.q($$select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.permission_key)) e$$),
  'season_setup.read,season_setup.manage,staff.read,staff.manage,activity.read,admin_mfa.manage,own_teams.read,league.read,league_admins.read,league_activity.read',
  '[FR-002, §2, 008b §1] the permission list, in the data-model order (the three league permissions last)');
select is(tests.q($$select (select count(*) from unnest(enum_range(null::app.permission_key)) e join app.permission p on p.key = e) || '/'
                          || (select count(*) from app.permission)$$), '10/10', '[FR-002, §3.1] every permission label has exactly one row, and no other rows exist');
select is(tests.qrows($$select key::text from app.permission where not needs_mfa$$), 'own_teams.read', '[FR-002, §3.1] needs_mfa is false only for own_teams.read');
select is(tests.qrows($$select key::text from app.permission where area = 'teams'$$), 'own_teams.read', '[§3.1] own_teams.read is the only teams-area permission; the other six are admin-area');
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

select * from finish();
rollback;
