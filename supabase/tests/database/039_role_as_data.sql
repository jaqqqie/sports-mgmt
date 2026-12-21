-- 039_role_as_data.sql  (T010, tests-first; SC-005, US5, FR-001, FR-003, FR-006, FR-008)
-- Adding a role is data, not code: a team_manager role defined with the coach's permissions behaves exactly like a coach (invite, accept, confirm,
-- read their team), with zero policies or functions changed, and retiring it follows FR-006. Also: changing a role's permissions changes access on the
-- next request (US5-2), and a role holding an MFA permission is held to the MFA check whatever its name (FR-008).
-- The world is tests.seed_world_or_diag() including tests.seed_staff() (data-model 006 §11). olga (001 outsider with a profile) becomes the team manager.
begin;
select plan(68);

select tests.seed_world_or_diag();

-- hashes of every policy and every app/authz function body BEFORE the new role exists (SC-005: nothing is rewritten)
create function tests.h39_policies() returns text language sql security definer set search_path = '' as $f$
  select md5(coalesce(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || ':' || coalesce(with_check, ''), '|'
                                 order by schemaname, tablename, policyname), ''))
    from pg_policies where schemaname in ('app', 'audit')
$f$;
create function tests.h39_functions() returns text language sql security definer set search_path = '' as $f$
  select md5(coalesce(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || p.prosrc, '|'
                                 order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), ''))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'authz')
$f$;
create temp table h39 as select tests.h39_policies() as pol, tests.h39_functions() as fn;
grant select on h39 to public;

create function tests.navy() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Navy'')' $f$;
-- table names with visible rows (none expected for a coach-like role); 42501 counts as hidden
create function tests.g39_visible() returns text language plpgsql as $f$
declare r record; n bigint; v text := '';
begin
  for r in select * from (values ('league', 'select count(*) from app.league'), ('organization', 'select count(*) from app.organization'),
      ('admin_invite', 'select count(*) from app.admin_invite'), ('admin_invite_contact', 'select count(*) from app.admin_invite_contact'),
      ('season', 'select count(*) from app.season'), ('division', 'select count(*) from app.division'), ('team', 'select count(*) from app.team'),
      ('audit_entry', 'select count(*) from audit.entry'), ('child', 'select count(*) from app.child'),
      ('adult_others', 'select count(*) from app.adult where id <> (select authz.current_adult_id())'),
      ('membership_others', 'select count(*) from app.membership where adult_id <> (select authz.current_adult_id())'),
      ('mfa_factor_others', 'select count(*) from app.mfa_factor where adult_id <> (select authz.current_adult_id())')) t(name, sql) loop
    begin
      execute r.sql into n;
      if n > 0 then v := v || r.name || ' '; end if;
    exception when others then
      if sqlstate <> '42501' then v := v || r.name || ':E' || sqlstate || ' '; end if;
    end;
  end loop;
  return coalesce(nullif(btrim(v), ''), 'nothing');
end $f$;
create function tests.gold() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Gold'')' $f$;
create function tests.tmdef(p_perms text default '{own_teams.read}', p_mfa boolean default false, p_scope text default 'team') returns text language sql as $f$
  select format($q$select ops.define_role('team_manager', 'Team manager', 'Team managers', 'Helps run a team. Sees the teams they manage.', %s, %L::app.role_scope, true, null, null, 30::smallint, %L::app.permission_key[])$q$,
                p_mfa::text, p_scope, p_perms)
$f$;

-- ---------------------------------------------------------------------------------------------------------
-- A. The operator adds the role (SC-005, US5-1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.tmdef()), 'none', 'machinery: the operator defines team_manager (team scope, no MFA, own_teams.read, no positions)');
select is(tests.q($$select label || '/' || plural_label || '/' || scope || '/' || needs_mfa || '/' || invitable || '/' || coalesce(head_label, '-') from app.role where key = 'team_manager'$$),
  'Team manager/Team managers/team/false/true/-', '[FR-001, US5-1] the definition is stored with its labels');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'team_manager'$$), 'own_teams.read', '[SC-005] it holds the coach''s permission set');
select is(tests.q($$select ((select pol from h39) = tests.h39_policies())::text$$), 'true', '[SC-005, FR-003] zero policies changed: the hash of every app and audit policy is the same after the role exists');
select is(tests.q($$select ((select fn from h39) = tests.h39_functions())::text$$), 'true', '[SC-005, FR-003] zero functions changed: the hash of every app and authz function body is the same');

-- ---------------------------------------------------------------------------------------------------------
-- B. Invite, accept, confirm through the ordinary commands (US5-1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('tm:inv'), 'olga_tm', 'email', 'olga@pgtap.example.test', tests.admin_token('olga_tm'), 'team_manager', %s, null)$$, tests.gold())),
  'none', '[US5-1, FR-013] hal invites olga as team manager of 3rd–4th Gold (no position: the role has none)');
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('tm:inv2'), 'olga_bad', 'email', 'olga2@invite.example.test', tests.admin_token('olga_bad'), 'team_manager', %s, 'head')$$, tests.gold())),
  'SM009', '[§3.5] a position for a role without positions (SM009)');
select is(tests.q_as('olga', $$select state || '/' || role_key || '/' || role_label || '/' || role_needs_mfa || '/' || team_name || '/' || season_name || '/' || coalesce(position_label, '-')
                                 from app.lookup_admin_invite(tests.admin_token('olga_tm'))$$),
  'valid/team_manager/Team manager/false/3rd–4th Gold/Fall 2027/-', '[US5-1, FR-013] the acceptance screen shows the role''s own label, the team, and that no second step is needed');
select is(tests.q_as('olga', $$select state || '/' || (team_id is not null)::text || '/' || coalesce(position::text, '-') from app.accept_admin_invite(tests.admin_token('olga_tm'))$$), 'staff/true/-',
  '[002 FR-016, 025] olga accepts: she joins at once, on the team, with no position');
select is(tests.q($$select (params ->> 'roleLabel') || '/' || kind::text from app.notice where recipient_adult_id = tests.uid('olga') and kind = 'staff_confirmed'$$),
  'Team manager/staff_confirmed', '[FR-014, 025] her joined notice shows the label too');
select is(tests.q($$select status::text || '/' || (decided_by_adult_id is null)::text from app.admin_invite where id = tests.admin_invite_id('olga_tm')$$), 'confirmed/true',
  '[FR-014, 025] the invite is confirmed in one step and nobody decided it');
select is(tests.q($$select role || '/' || status from app.membership where adult_id = tests.uid('olga') and organization_id = tests.org_id('Chargers')$$), 'team_manager/active',
  '[FR-010, FR-014] olga now holds an active team_manager membership');
select is(tests.q($$select role_key || '/' || (team_id = tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'))::text || '/' || coalesce(position::text, '-') from app.team_assignment where adult_id = tests.uid('olga')$$),
  'team_manager/true/-', '[FR-011] ... assigned to Gold with no position');

-- ---------------------------------------------------------------------------------------------------------
-- C. She sees exactly what a coach sees (SC-005)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('olga', $$select org_name || '|' || league_name || '|' || season_name || '|' || division_name || '|' || team_name || '|' || role_key || '|' || coalesce(position::text, '-') from app.my_coached_teams()$$),
  'Chargers|HCYFL|Fall 2027|3rd–4th|3rd–4th Gold|team_manager|-', '[SC-005, FR-019] my_coached_teams shows her team with role_key team_manager (the Teams tab appears)');
select is(tests.qrows_as('olga', format($$select kind || ':' || first_name || ':' || coalesce(role_key, '-') from app.my_team_people(%s)$$, tests.gold())),
  tests.srt('staff:Ray:coach', 'staff:Olga:team_manager', 'admin:Hal:-', 'admin:Ida:-'), '[SC-005, FR-009] my_team_people: the staff of Gold (ray the coach, herself) and the admins, names only');
select is(tests.q_as('olga', $$select tests.g39_visible()$$) , 'nothing', '[SC-005, FR-009] she reads no org-data table, exactly like a coach (see 038)');
select is(tests.q_as('olga', $$select count(*) from app.team_assignment$$), '1', '[SC-005, review S1] she reads her own assignment row only (not ray''s): the same rule as a coach');
select is(tests.err_as('olga', format($$select * from app.my_team_people(%s)$$, tests.navy())), 'SM001', '[SC-005] and no other team');
select is(tests.err_as('olga', $$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('tm:asg'), tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), tests.uid('olga'), 'coach', 'assistant')$$), 'SM001',
  '[SC-005] she cannot manage staff (the role does not hold staff.manage)');
select is(tests.err_as('olga', $$select app.revoke_admin_invite(tests.admin_invite_id('mia'))$$), 'SM001', '[SC-005, 025] nor revoke an invite');
select is(tests.err_as('olga', $$select app.step_down(tests.assignment_id('olga', 'Chargers', 'Fall 2027', '3rd–4th Gold'), tests.assignment_version('olga', 'Chargers', 'Fall 2027', '3rd–4th Gold'))$$), 'none',
  '[FR-018] she can step down (it is the own_teams.read permission, not the coach role)');
select is(tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('olga') and status = 'active'$$), '0', 'machinery: stepped down');
select is(tests.err_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('tm:asg2'), %s, tests.uid('olga'), 'team_manager', null)$$, tests.gold())), 'none',
  'machinery: hal puts her back on Gold through assign_staff (role team_manager, no position)');

-- ---------------------------------------------------------------------------------------------------------
-- D. Labels in history (FR-006) and in the audit payloads
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select (after -> 'role' ->> 'label') || '/' || (after -> 'role' ->> 'key') from audit.entry where action = 'admin_invite.confirmed' and subject_adult_id = tests.uid('olga') order by id desc limit 1$$),
  'Team manager/team_manager', '[FR-020, §8] the confirmation entry snapshots the role''s label "Team manager"');
select is(tests.q($$select (after -> 'role' ->> 'label') from audit.entry where action = 'admin_invite.created' and invite_id = tests.admin_invite_id('olga_tm')$$), 'Team manager', '[FR-020, §8] so does the invite entry');
select is(tests.q($$select (after -> 'role' ->> 'label') from audit.entry where action = 'staff.assigned' and subject_adult_id = tests.uid('olga') order by id desc limit 1$$), 'Team manager', '[§8] and the assignment entry');

-- ---------------------------------------------------------------------------------------------------------
-- E. US5-2: change the role's permissions, access changes on the next request, no release
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.tmdef('{}')), 'none', 'machinery: the operator removes every permission from team_manager');
select is(tests.q_as('olga', $$select count(*) from app.my_coached_teams()$$) || '/' || tests.q_as('olga', $$select count(*) from app.team_assignment$$), '0/0',
  '[US5-2, SC-005] on her next request olga sees no team and no assignment row: access follows the role''s permissions');
select is(tests.err(tests.tmdef('{own_teams.read}')), 'none', 'machinery: the permission comes back');
select is(tests.q_as('olga', $$select count(*) from app.my_coached_teams()$$), '1', '[US5-2] and so does her access');
select is(tests.err(tests.tmdef('{own_teams.read}')), 'none', 'machinery: re-defining the same thing is allowed (a no-op)');

-- ---------------------------------------------------------------------------------------------------------
-- F. US5-3 / FR-006: retire the role
-- ---------------------------------------------------------------------------------------------------------
-- two pending invites, made before the retirement (025: nothing waits for a confirmation any more)
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('tm:inv3'), 'pend_tm', 'email', 'olga@pgtap.example.test', tests.admin_token('pend_tm'), 'team_manager', %s, null)$$, tests.gold())),
  'none', 'machinery: a pending team_manager invite (pend_tm)');
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('tm:inv4'), 'wait_tm', 'email', 'fay@pgtap.example.test', tests.admin_token('wait_tm'), 'team_manager', %s, null)$$, tests.gold())),
  'none', 'machinery: another (wait_tm)');
select is(tests.q($$select status::text from app.admin_invite where id = tests.admin_invite_id('wait_tm')$$), 'pending', 'machinery: wait_tm stays pending');
select is(tests.audit_delta($$select ops.retire_role('team_manager')$$), '1/0/role.retired', '[FR-006, FR-020] the operator retires team_manager');
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('tm:inv5'), 'late_tm', 'email', 'late@invite.example.test', tests.admin_token('late_tm'), 'team_manager', %s, null)$$, tests.gold())),
  'SM036', '[FR-006, US5-3] a new invite in the retired role: SM036 role_retired');
select is(tests.err_as('hal', $$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('tm:asg3'), tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), tests.uid('ray'), 'team_manager', null)$$), 'SM036',
  '[FR-006] assign_staff in the retired role: SM036');
select is(tests.q_as('olga', $$select state from app.lookup_admin_invite(tests.admin_token('pend_tm'))$$), 'invalid', '[FR-006] the lookup of a pending invite in a retired role says invalid');
select is(tests.err_as('olga', $$select app.accept_admin_invite(tests.admin_token('pend_tm'))$$), 'SM007', '[FR-006, §7.3] accepting it: SM007');
select is(tests.err_as('fay', $$select app.accept_admin_invite(tests.admin_token('wait_tm'))$$), 'SM007', '[FR-006, §6.6, 025] accepting the other pending invite in the retired role: SM007');
select is(tests.err_as('fay', $$select app.decline_admin_invite(tests.admin_token('wait_tm'))$$), 'SM007', '[§6.6, 025, contracts §1 step 5] declining it: SM007 too (a retired role reads as invalid)');
select is(tests.err_as('hal', $$select app.revoke_admin_invite(tests.admin_invite_id('pend_tm'))$$), 'none', '[FR-006, US5-3] a pending invite in a retired role can be revoked');
select is(tests.qrows_as('olga', $$select team_name from app.my_coached_teams()$$), '3rd–4th Gold', '[FR-006, US5-3] the existing holder keeps her access');
select is(tests.q($$select status::text from app.membership where adult_id = tests.uid('olga') and role = 'team_manager'$$), 'active', '[FR-006] ... and her membership');
select is(tests.err_as('hal', $$select app.unassign_staff(tests.org_id('Chargers'), tests.assignment_id('olga', 'Chargers', 'Fall 2027', '3rd–4th Gold'), tests.assignment_version('olga', 'Chargers', 'Fall 2027', '3rd–4th Gold'))$$), 'none',
  '[FR-006] an admin can still remove her from the team');
select is(tests.err_as('hal', $$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('olga', 'Chargers'), array[]::uuid[])$$), 'none', '[FR-006, US5-3] and from staff: holders keep the role "until an admin removes them"');
select is(tests.q($$select (after -> 'role' ->> 'label') from audit.entry where action = 'staff.assigned' and subject_adult_id = tests.uid('olga') order by id desc limit 1$$), 'Team manager',
  '[FR-006, §8] history keeps the label of the retired role');
select is(tests.q($$select count(*) from app.role where key = 'team_manager' and retired_at is not null$$), '1', '[FR-006] the definition stays (never deleted while referenced)');
select is(tests.err($$delete from app.role where key = 'team_manager'$$), '23503', '[FR-006] and cannot be deleted while memberships, invites or history refer to it');

-- ---------------------------------------------------------------------------------------------------------
-- G. FR-004 / FR-008: a role with an MFA permission is refused unless it needs MFA, and then the gate applies to its holders
-- ---------------------------------------------------------------------------------------------------------
select is(tests.deferred_err(tests.tmdef('{staff.read}', false, 'team')), 'SM031', '[FR-004, SC-005] (test fix: team scope, an org-scoped role without MFA is refused earlier with SM009) an attempt to give a no-MFA role an admin permission is refused when saved');
select is(tests.err($$select ops.define_role('office', 'Office', 'Office', 'Reads staff', true, 'org'::app.role_scope, true, null, null, 50::smallint, array['staff.read']::app.permission_key[])$$), 'none',
  'machinery: an MFA role holding staff.read is accepted');
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('off:inv'), 'office_p', 'email', 'fay@pgtap.example.test', tests.admin_token('office_p'), 'office', null, null)$$), 'none',
  'machinery: hal invites fay as office staff (org scope)');
select is(tests.err_as('fay', $$select app.accept_admin_invite(tests.admin_token('office_p'))$$), 'none', 'machinery: fay accepts');
select is(tests.q($$select status::text from app.membership where adult_id = tests.uid('fay') and role = 'office'$$), 'active', 'machinery: fay holds the office role in Chargers at once');
select is(tests.q_as('fay', $$select count(*) from app.admin_invite$$), '0', '[FR-008, SC-005] fay holds staff.read but has no second factor or check: she reads no invites');
select is(tests.err_as('fay', $$select app.revoke_admin_invite(tests.admin_invite_id('mia'))$$), 'SM001', '[FR-008, FR-007] and gets no command through (office does not hold staff.manage): SM001');
select is(tests.err($$select ops.define_role('office', 'Office', 'Office', 'Reads staff', true, 'org'::app.role_scope, true, null, null, 50::smallint, array['staff.read', 'staff.manage']::app.permission_key[])$$), 'none', 'machinery: the operator gives office staff.manage too');
select is(tests.err_as('fay', $$select app.revoke_admin_invite(tests.admin_invite_id('mia'))$$), 'SM016',
  '[FR-008, SC-005] on her next request the permission is live, and because it needs MFA and she has no check: SM016, whatever the role is called');


-- 011: schedules as data (data-model 011 §8)
create function tests.nav39() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Navy'')' $f$;
-- ten days into the Fall 2027 season, or two days from today when that is later (read from the season, no date literal). The season itself is the fixed 2027 world of
-- tests.seed_world (as 036's and 038's); once its last day has passed no add can succeed (date:past), and then the world moves, not this test.
create function tests.d39() returns text language sql as $f$
  select greatest(s.start_date + 10, app.org_today(s.organization_id) + 2)::text from app.season s where s.id = tests.season_id('Chargers', 'Fall 2027') $f$;
-- a practice add as the coach path for p_who on Navy (Fall 2027), SQL text
create function tests.add39(p_who text) returns text language sql as $f$
  select format($q$select * from app.add_team_events(tests.org_id('Chargers'), %s, 'coach', tests.uid(%L), jsonb_build_object('kind', 'practice', 'date', %L, 'startTime', '18:00', 'endTime', '19:30', 'arriveTime', null, 'location', 'Field', 'notes', null), null)$q$,
                tests.nav39(), 't39:add:' || p_who, tests.d39()) $f$;
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.add39('luis'))) || '/' || tests.err_as('kendra', tests.add39('kendra')), 'none/SM001',
  '[FR-008, 011] the head coach adds a practice, the assistant is refused: the practice permission goes by position, as data');
select is(tests.rb($$select ops.define_role_positions('coach', array['own_team_practices.manage']::app.permission_key[], array['own_team_practices.manage']::app.permission_key[])$$, format('tests.err_as(%L, %L)', 'kendra', tests.add39('kendra'))), 'none',
  '[FR-008, US5-2 spirit] ops.define_role_positions gives the ASSISTANT position the permission: kendra adds a practice with no code or policy change');
select is(tests.rb($$select ops.define_role_positions('coach', array[]::app.permission_key[], array[]::app.permission_key[])$$, format('tests.err_as(%L, %L)', 'luis', tests.add39('luis'))), 'SM001',
  '[FR-008] taking it away from the head position stops luis on the next request');
select is(tests.rb($$select ops.define_role('sched_viewer', 'Viewer', 'Viewers', 'Reads schedules', true, 'org', true, null, null, 60::smallint, array['season_setup.read', 'schedules.read']::app.permission_key[])$$, $$tests.q('select count(*) from app.permission where key = ''schedules.read'' and exists (select 1 from app.role_permission where role_key = ''sched_viewer'' and permission_key = key)')$$), '1',
  '[FR-008, SC-005] a role defined with season_setup.read + schedules.read holds the permission as data (an invitee in it would read every schedule through the unchanged team_event policy; the read itself is 090''s)');

-- ---------------------------------------------------------------------------------------------------------
-- 012: roles are data (data-model §8 row 039). Each block is rolled back (tests.rb).
-- ---------------------------------------------------------------------------------------------------------
-- luis (head, Fall 2027 Navy) posts; kendra (assistant) tries to remove it: refused until the ASSISTANT position holds own_team_chat.moderate
select is(tests.rb($$select tests.chat_send('luis', 'Navy27', 'Field change')$$, $$tests.err_as('kendra', format('select app.remove_chat_post(%L, null)', tests.chat_id('Navy27', 'luis', 'Field change')))$$), 'SM001',
  '[012, ADR 0017] control: the assistant cannot remove another''s post (own_team_chat.moderate is the head position''s, as data)');
select is(tests.rb($$select tests.chat_send('luis', 'Navy27', 'Field change'); select ops.define_role_positions('coach', array['own_team_practices.manage', 'own_team_chat.moderate']::app.permission_key[], array['own_team_chat.moderate']::app.permission_key[])$$,
                   $$tests.err_as('kendra', format('select app.remove_chat_post(%L, null)', tests.chat_id('Navy27', 'luis', 'Field change')))$$), 'none',
  '[012, ADR 0017] ops.define_role_positions gives the ASSISTANT position own_team_chat.moderate: kendra removes luis''s post with no code or policy change');
-- a role the code has never heard of, holding season_setup.read and team_chats.read, reads a room (after the second step)
select is(tests.rb($$select ops.define_role('chatreader', 'Chat reader', 'Chat readers', 'Reads team chats', true, 'org', true, null, null, 90::smallint, array['season_setup.read', 'team_chats.read']::app.permission_key[]);
                     select tests.add_staff('Chargers', 'hal', 'olga', 'chatreader', null, null, 'olga_cr'); select tests.enroll_mfa('olga'); select tests.pass_mfa('olga')$$,
                   $$tests.q_as('olga', 'select count(*) from app.chat_room_header(tests.chat_team(''Navy27''))')$$), '1',
  '[012, SC-005] a role defined with season_setup.read and team_chats.read reads a team''s room: no code or policy names it');
-- taking own_team_chat.participate from the coach role empties coaches' rooms (the position row that needs it is dropped in the same step)
select is(tests.rb($$select tests.chat_send('luis', 'Navy27', 'Field change')$$, $$tests.q_as('luis', 'select count(*) > 0 from app.my_chat_rooms(now())')$$), 'true',
  '[012 FR-001] control: luis has a room (head coach of Navy)');
select is(tests.rb($$select ops.define_role_positions('coach', array['own_team_practices.manage']::app.permission_key[], '{}'::app.permission_key[]);
                     select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable, r.head_label, r.assistant_label, r.sort_order,
                                            array(select rp.permission_key from app.role_permission rp where rp.role_key = 'coach' and rp.permission_key <> 'own_team_chat.participate'))
                       from app.role r where r.key = 'coach'$$,
                   $$tests.q_as('luis', 'select count(*) from app.my_chat_rooms(now())')$$), '0',
  '[012 FR-001] without own_team_chat.participate the coach role gives no room: luis''s list is empty (the block is rolled back, which restores it)');
select is(tests.deferred_err($$select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable, r.head_label, r.assistant_label, r.sort_order,
                                            array(select rp.permission_key from app.role_permission rp where rp.role_key = 'coach' and rp.permission_key <> 'own_team_chat.participate'))
                       from app.role r where r.key = 'coach'$$), 'SM031',
  '[012 §2.3 rule 4] taking participate away while the head position still holds own_team_chat.moderate is refused at commit');

select * from finish();
rollback;
