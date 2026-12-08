-- 044_audit_006.sql  (T010, tests-first; FR-020, FR-021, FR-022, SC-006, Principle IV)
-- Every staff event writes exactly ONE audit.entry with the payload of data-model 006 §8; replays, no-ops and refused commands write none; a swap is ONE entry
-- naming both people; remove-from-staff with two teams is ONE entry with both; the operator's role entries belong to no org.
-- Format of tests.audit_delta: '<entries>/<sensitive entries>/<action>'.
-- Who is told is pinned here only as far as audit is concerned (admins get 002's invite notices, nobody but the staff person gets a staff_* notice;
-- the notice content is 071). README open question 2: plan 044 says "no notice", data-model §3.8 says one to the staff person; this file follows the data-model.
-- The world is tests.seed_world_or_diag() including tests.seed_staff() (data-model 006 §11): Chargers Fall 2027 with luis head and kendra assistant on 3rd–4th Navy,
-- ray head on 3rd–4th Gold, ida assistant on K–2nd Navy, Ashley Moore's pending invite on Gold. olga (001 outsider) is the new coach.
begin;
select plan(69);

select tests.seed_world_or_diag();

-- the newest entry of an action, one expression over it (alias e), as text
create function tests.ae44(p_action text, p_expr text) returns text language sql as $f$
  select tests.q(format('select (%s)::text from (select * from audit.entry where action = %L order by id desc limit 1) e', p_expr, p_action))
$f$;
create function tests.ae44j(p_action text, p_expr text) returns jsonb language plpgsql as $f$
declare t text := tests.ae44(p_action, p_expr);
begin
  return case when t like 'ERROR:%' then jsonb_build_object('error', t) else t::jsonb end;
exception when others then
  return jsonb_build_object('error', t);
end $f$;
create function tests.k2() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''K–2nd Navy'')' $f$;
create function tests.navy() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Navy'')' $f$;
create function tests.gold() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Gold'')' $f$;
create function tests.aid(p_who text, p_team text, p_status text default 'active') returns text language sql as $f$
  select format('tests.assignment_id(%L, ''Chargers'', ''Fall 2027'', %L, %L)', p_who, p_team, p_status)
$f$;
create function tests.aver(p_who text, p_team text) returns text language sql as $f$
  select format('tests.assignment_version(%L, ''Chargers'', ''Fall 2027'', %L)', p_who, p_team)
$f$;

-- ---------------------------------------------------------------------------------------------------------
-- A. Invite events carry role, team and position (FR-013, FR-020)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('a44:i1'), 'aud1', 'email', 'aud1@invite.example.test', tests.admin_token('aud1'), 'coach', %s, 'head')$$, tests.k2())),
  '1/1/admin_invite.created', '[FR-020, SC-006] (test fix: the contact stays in entry_sensitive, as in 041) a coach invite writes one admin_invite.created entry');
select is(tests.ae44j('admin_invite.created', $$jsonb_build_object('n', e.after ->> 'inviteeName', 's', e.after ->> 'status', 'k', e.after ->> 'inviterKind', 'r', e.after #>> '{role,key}', 'rl', e.after #>> '{role,label}',
                                                                  't', e.after #>> '{team,name}', 'sn', e.after ->> 'seasonName', 'p', e.after #>> '{position,key}', 'pl', e.after #>> '{position,label}')$$),
  jsonb_build_object('n', 'aud1', 's', 'pending', 'k', 'adult', 'r', 'coach', 'rl', 'Coach', 't', 'K–2nd Navy', 'sn', 'Fall 2027', 'p', 'head', 'pl', 'Head coach'),
  '[FR-020, §8] 002''s payload plus {role, team, seasonName, position}, each a snapshot with its label');
select is(tests.ae44('admin_invite.created', $$(e.team_id = tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy') and e.invite_id = tests.uid('a44:i1')
                                                  and e.organization_ids = array[tests.org_id('Chargers')] and e.actor_adult_id = tests.uid('hal') and e.actor_kind = 'adult')$$), 'true',
  '[§8] the entry carries team_id, invite_id, the org and the actor');
select is(tests.ae44('admin_invite.created', $$(e.after #>> '{team,id}') = tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy')::text$$), 'true', '[§8] the team snapshot holds {id, name}');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), 'ida:admin_invite_sent:admin',
  '[FR-021, 002 FR-019] the other admin is told about the invite (the actor is not); nobody else');
select is(tests.audit_delta_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('a44:i1'), 'aud1', 'email', 'aud1@invite.example.test', tests.admin_token('aud1'), 'coach', %s, 'head')$$, tests.k2())),
  '0/0/-', '[FR-022, ADR 0014] a replay of the same invite id writes nothing');
select is(tests.audit_delta_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('a44:i2'), 'aud2', 'email', 'aud2@invite.example.test', tests.admin_token('aud2'), 'coach', %s, 'head')$$, tests.k2())),
  'ERROR:SM035', '[§6.5, SC-006] a refused invite (the head slot is held by the open invite) writes nothing');

select tests.mark();
select is(tests.audit_delta_as('olga', $$select app.accept_admin_invite(tests.admin_token('aud1'))$$), '1/0/admin_invite.accepted', '[FR-020] accepting writes one admin_invite.accepted entry');
select is(tests.ae44('admin_invite.accepted', $$(e.after #>> '{role,key}') || '/' || (e.after #>> '{team,name}') || '/' || (e.after #>> '{position,key}') || '/' || (e.after ->> 'status')$$),
  'coach/K–2nd Navy/head/awaiting_confirmation', '[§8] the accepted entry carries role, team and position');
select is(tests.qrows($$select count(*)::text from tests.new_notices() where recipient = 'olga'$$), '0',
  '[§3.8] a coach invitee gets no admin_* subject notice at accept (the staff_* notices are 071''s)');
select is(tests.q($$select (count(*) > 0)::text from tests.new_notices() where recipient in ('hal', 'ida')$$), 'true', '[FR-021, 002 FR-019] admins are notified of the acceptance as in 002');

select tests.mark();
select is(tests.audit_delta_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('aud1'))$$), '1/0/admin_invite.confirmed', '[FR-020, SC-006] confirming writes ONE entry (membership and assignment included)');
select is(tests.ae44j('admin_invite.confirmed', $$jsonb_build_object('st', e.after ->> 'status', 'r', e.after #>> '{role,key}', 't', e.after #>> '{team,name}', 'p', e.after #>> '{position,key}',
                                                                      'arch', e.after -> 'teamArchived', 'reused', e.after -> 'membershipReused', 'req', e.after ? 'requestedPosition',
                                                                      'aid', (e.after ->> 'assignmentId')::uuid = tests.assignment_id('olga', 'Chargers', 'Fall 2027', 'K–2nd Navy'))$$),
  jsonb_build_object('st', 'confirmed', 'r', 'coach', 't', 'K–2nd Navy', 'p', 'head', 'arch', false, 'reused', false, 'req', false, 'aid', true),
  '[§8] confirmed: role, team, position as assigned, teamArchived false, membershipReused false, the assignment id, no requestedPosition');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'olga'$$), 'olga:staff_confirmed', '[§3.8] the new coach gets exactly one notice: staff_confirmed (no admin_* kind)');
select is(tests.q($$select count(*) from tests.new_notices() where recipient in ('hal', 'ida') and kind like 'staff\_%'$$), '0', '[FR-021] admins get no staff_* notice');
select is(tests.audit_delta_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('a44:x'), %s, tests.uid('olga'), 'coach', 'assistant')$$, tests.k2())), 'ERROR:SM037',
  '[SC-006] a refused assignment (already on the team) writes nothing');

-- ---------------------------------------------------------------------------------------------------------
-- B. Assign, position, unassign, step down, remove from staff
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('a44:a1'), %s, tests.uid('ray'), 'coach', 'assistant')$$, tests.navy())),
  '1/0/staff.assigned', '[FR-020, US2-2] assign_staff writes one staff.assigned entry');
select is(tests.ae44j('staff.assigned', $$jsonb_build_object('b', e.before, 'r', e.after #>> '{role,key}', 'rl', e.after #>> '{role,label}', 't', e.after #>> '{team,name}', 'sn', e.after ->> 'seasonName',
                                                            'p', e.after #>> '{position,key}', 'pl', e.after #>> '{position,label}', 'mc', e.after -> 'membershipCreated',
                                                            'aid', (e.after ->> 'assignmentId')::uuid = tests.uid('a44:a1'))$$),
  jsonb_build_object('b', null, 'r', 'coach', 'rl', 'Coach', 't', '3rd–4th Navy', 'sn', 'Fall 2027', 'p', 'assistant', 'pl', 'Assistant', 'mc', false, 'aid', true),
  '[§8] staff.assigned: before null; after {role, team, seasonName, position, assignmentId, membershipCreated false (ray already had one)}');
select is(tests.ae44('staff.assigned', $$(e.subject_adult_id = tests.uid('ray') and e.membership_id = tests.membership_id('ray', 'Chargers') and e.team_id = tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy')
                                            and e.season_id = tests.season_id('Chargers', 'Fall 2027') and e.division_id = tests.division_id('Chargers', 'Fall 2027', '3rd–4th')
                                            and e.organization_ids = array[tests.org_id('Chargers')] and e.actor_adult_id = tests.uid('hal'))$$), 'true',
  '[§8] subject, membership, team, season, division, org and actor are on the entry');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'ray:staff_assigned', '[FR-021, FR-025] the only notice is to the person assigned (no admin is told)');
select is(tests.qrows($$select recipient from tests.new_outbox()$$), '<none>', '[§3.8] ray has no push registration: no outbox row');
select is(tests.audit_delta_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('a44:a1'), %s, tests.uid('ray'), 'coach', 'assistant')$$, tests.navy())), '0/0/-', '[FR-022] a replay writes nothing');
select is(tests.audit_delta_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('a44:a2'), %s, tests.uid('hal'), 'coach', 'assistant')$$, tests.gold())), '1/0/staff.assigned',
  '[SI-19] an admin can be assigned as a coach (hal, who has no coach membership yet)');
select is(tests.ae44('staff.assigned', $$e.after -> 'membershipCreated'$$), 'true', '[§8] ... and membershipCreated is true: one entry covers the new membership too');

select tests.mark();
select is(tests.audit_delta_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'head', %s)$$, tests.aid('kendra', '3rd–4th Navy'), tests.aver('kendra', '3rd–4th Navy'), tests.aid('luis', '3rd–4th Navy'))),
  '1/0/staff.position_changed', '[FR-020, US2-4, SC-006] a swap (kendra head, luis assistant) is ONE entry');
select is(tests.ae44j('staff.position_changed', $$jsonb_build_object('b', e.before #>> '{position,key}', 'a', e.after #>> '{position,key}', 'al', e.after #>> '{position,label}', 'r', e.after #>> '{role,key}',
                                                                    't', e.after #>> '{team,name}', 'sn', e.after ->> 'seasonName', 'swn', e.after #>> '{swappedWith,name}', 'swp', e.after #>> '{swappedWith,position,key}',
                                                                    'swa', (e.after #>> '{swappedWith,adultId}')::uuid = tests.uid('luis'))$$),
  jsonb_build_object('b', 'assistant', 'a', 'head', 'al', 'Head coach', 'r', 'coach', 't', '3rd–4th Navy', 'sn', 'Fall 2027', 'swn', 'Luis Ortega', 'swp', 'assistant', 'swa', true),
  '[§8] the entry names both: kendra before assistant, after head; swappedWith luis, now assistant');
select is(tests.ae44('staff.position_changed', $$(e.subject_adult_id = tests.uid('kendra') and e.team_id = tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$), 'true', '[§8] the subject is the person whose position was asked for');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), tests.srt('kendra:staff_position_changed', 'luis:staff_position_changed'), '[FR-025] both people in a swap are told, nobody else');
select is(tests.audit_delta_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'head', %s)$$, tests.aid('kendra', '3rd–4th Navy'), tests.aver('kendra', '3rd–4th Navy'), tests.aid('kendra', '3rd–4th Navy'))),
  '0/0/-', '[§7.3] asking for the position someone already has is a no-op: nothing written');
select is(tests.audit_delta_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'assistant', null)$$, tests.aid('kendra', '3rd–4th Navy'), tests.aver('kendra', '3rd–4th Navy'))),
  '1/0/staff.position_changed', '[FR-020] a demotion with no swap is one entry too');
select is(tests.ae44('staff.position_changed', $$coalesce(jsonb_typeof(e.after -> 'swappedWith'), 'null') || '/' || (e.after #>> '{position,key}')$$), 'null/assistant', '[§8] ... with swappedWith null');
select is(tests.audit_delta_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, 99, 'head', null)$$, tests.aid('kendra', '3rd–4th Navy'))), 'ERROR:SM022', '[FR-022, SC-006] a stale position change writes nothing');

select is(tests.audit_delta_as('hal', format($$select app.unassign_staff(tests.org_id('Chargers'), %s, %s)$$, tests.aid('ray', '3rd–4th Navy'), tests.aver('ray', '3rd–4th Navy'))),
  '1/0/staff.unassigned', '[FR-020] removing from a team writes one staff.unassigned entry');
select is(tests.ae44j('staff.unassigned', $$jsonb_build_object('bs', e.before ->> 'status', 'bp', e.before #>> '{position,key}', 'as', e.after ->> 'status', 'ar', e.after ->> 'endedReason',
                                                              'r', e.after #>> '{role,key}', 't', e.after #>> '{team,name}', 'sn', e.after ->> 'seasonName')$$),
  jsonb_build_object('bs', 'active', 'bp', 'assistant', 'as', 'ended', 'ar', 'removed', 'r', 'coach', 't', '3rd–4th Navy', 'sn', 'Fall 2027'), '[§8] staff.unassigned before and after');
select is(tests.audit_delta_as('hal', format($$select app.unassign_staff(tests.org_id('Chargers'), %s, 1)$$, tests.aid('ray', '3rd–4th Navy', 'ended'))), 'ERROR:SM023', '[SC-006] unassigning an ended row writes nothing (gone)');

select tests.mark();
select is(tests.audit_delta_as('luis', format($$select app.step_down(%s, %s)$$, tests.aid('luis', '3rd–4th Navy'), tests.aver('luis', '3rd–4th Navy'))), '1/0/staff.stepped_down',
  '[FR-020, FR-018] stepping down writes one staff.stepped_down entry');
select is(tests.ae44j('staff.stepped_down', $$jsonb_build_object('k', e.actor_kind, 'actor', e.actor_adult_id = tests.uid('luis'), 'subject', e.subject_adult_id = tests.uid('luis'),
                                                                'bs', e.before ->> 'status', 'as', e.after ->> 'status', 'ar', e.after ->> 'endedReason', 't', e.after #>> '{team,name}')$$),
  jsonb_build_object('k', 'adult', 'actor', true, 'subject', true, 'bs', 'active', 'as', 'ended', 'ar', 'stepped_down', 't', '3rd–4th Navy'), '[§8] the actor is the coach himself; reason stepped_down');
select is(tests.q($$select count(*) from tests.new_notices()$$), '0', '[FR-025] stepping down sends nobody a notice');
select is(tests.audit_delta_as('luis', format($$select app.step_down(%s, 1)$$, tests.aid('luis', '3rd–4th Navy', 'ended'))), 'ERROR:SM001', '[SC-006] stepping down twice writes nothing');

-- remove from staff with two teams: ray is on Gold (O1); put him back on Navy first
select is(tests.err_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('a44:a3'), %s, tests.uid('ray'), 'coach', 'assistant')$$, tests.navy())), 'none', 'machinery: ray is on Navy again (and on Gold)');
select tests.mark();
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ray', 'Chargers'), array[%s, %s])$$, tests.aid('ray', '3rd–4th Gold'), tests.aid('ray', '3rd–4th Navy'))),
  '1/0/staff.removed', '[FR-020, SC-006] removing a coach from staff with TWO teams writes ONE entry');
select is(tests.ae44j('staff.removed', $$jsonb_build_object('bs', e.before ->> 'status', 'br', e.before #>> '{role,key}', 'as', e.after ->> 'status', 'ar', e.after #>> '{role,key}', 'n', jsonb_array_length(e.after -> 'teams'),
                                                           't0', e.after #>> '{teams,0,name}', 't1', e.after #>> '{teams,1,name}', 'p0', e.after #>> '{teams,0,position,key}', 'sn', e.after #>> '{teams,0,seasonName}',
                                                           'subject', e.subject_adult_id = tests.uid('ray'))$$),
  jsonb_build_object('bs', 'active', 'br', 'coach', 'as', 'removed', 'ar', 'coach', 'n', 2, 't0', '3rd–4th Gold', 't1', '3rd–4th Navy', 'p0', 'head', 'sn', 'Fall 2027', 'subject', true),
  '[§8] staff.removed lists both teams (season start, then team name) with their positions');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'ray:staff_removed', '[FR-025] one notice to ray, whatever the number of teams');
select is(tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('ray') and team_id in (tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy')) and status = 'active'$$), '0',
  '[FR-017] both assignments ended in the same change');
select is(tests.audit_delta_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ray', 'Chargers'), array[]::uuid[])$$)), 'ERROR:SM023', '[SC-006] removing him again: gone, nothing written');

-- ---------------------------------------------------------------------------------------------------------
-- C. Other invite events carry the snapshot too; the duplicate-accept close
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('hal', format($$select app.revoke_admin_invite(tests.admin_invite_id('Ashley Moore'))$$)), '1/0/admin_invite.revoked', '[FR-020, US1-8] revoking Ashley''s invite writes one entry');
select is(tests.ae44('admin_invite.revoked', $$(e.after #>> '{role,key}') || '/' || (e.after #>> '{team,name}') || '/' || (e.after #>> '{position,key}')$$), 'coach/3rd–4th Gold/assistant', '[§8] and carries role, team and position');
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('a44:dup'), 'dup', 'email', 'dup@invite.example.test', tests.admin_token('dup'), 'coach', %s, 'assistant')$$, tests.k2())),
  'none', 'machinery: hal invites olga (already on K–2nd Navy) to the same team');
select is(tests.audit_delta_as('olga', $$select app.accept_admin_invite(tests.admin_token('dup'))$$), '1/0/admin_invite.closed_already_on_team', '[FR-020, §8] accepting when already on the team closes the invite with one entry');
select is(tests.ae44j('admin_invite.closed_already_on_team', $$jsonb_build_object('bs', e.before ->> 'status', 'as', e.after ->> 'status', 'cr', e.after ->> 'closeReason', 'r', e.after #>> '{role,key}', 't', e.after #>> '{team,name}')$$),
  jsonb_build_object('bs', 'pending', 'as', 'revoked', 'cr', 'already_on_team', 'r', 'coach', 't', 'K–2nd Navy'), '[§8] closed_already_on_team payload');
select is(tests.q($$select status::text || '/' || close_reason from app.admin_invite where id = tests.uid('a44:dup')$$) , 'revoked/already_on_team', '[§3.5] the invite is closed with the new reason');

-- an org-scoped invite keeps 002's payload (role admin, no team)
select is(tests.audit_delta_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('a44:adm'), 'aud_admin', 'email', 'audadm@invite.example.test', tests.admin_token('aud_admin'), 'org_admin', null, null)$$),
  '1/1/admin_invite.created', '[FR-020] (test fix: contact in entry_sensitive) an admin invite writes one entry as before');
select is(tests.ae44('admin_invite.created', $$(e.after #>> '{role,key}') || '/' || coalesce(e.after ->> 'team', '-') || '/' || coalesce(e.after ->> 'position', '-') || '/' || coalesce(e.after ->> 'seasonName', '-') || '/' || (e.team_id is null)$$),
  'org_admin/-/-/-/true', '[§8] role org_admin; team, position and seasonName null for an org role; no team_id');

-- archived team at confirm: teamArchived, no assignment
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('a44:arch'), 'aud_arch', 'email', 'audarch@invite.example.test', tests.admin_token('aud_arch'), 'coach', %s, 'assistant')$$, tests.gold())), 'none',
  'machinery: a pending invite for Gold');
select is(tests.err_as('fay', $$select app.accept_admin_invite(tests.admin_token('aud_arch'))$$), 'none', 'machinery: fay accepts');
select is(tests.err_as('hal', $$select app.archive_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Gold'))$$), 'none', 'machinery: Gold is archived meanwhile');
select is(tests.audit_delta_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('aud_arch'))$$), '1/0/admin_invite.confirmed', '[FR-014, FR-020] confirming into an archived team writes one entry');
select is(tests.ae44j('admin_invite.confirmed', $$jsonb_build_object('arch', e.after -> 'teamArchived', 'aid', e.after -> 'assignmentId', 'reused', e.after -> 'membershipReused', 'team', e.after -> 'team')$$),
  jsonb_build_object('arch', true, 'aid', null, 'reused', false, 'team', null), '[§8] teamArchived true, no assignment, team null: the person joins with no team');

-- ---------------------------------------------------------------------------------------------------------
-- D. Operator role entries (FR-005, FR-020, FR-021)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta($$select ops.define_role('aud_role', 'Aud role', 'Aud roles', 'For the audit test', false, 'team'::app.role_scope, true, null, null, 60::smallint, array['own_teams.read']::app.permission_key[])$$),
  '1/0/role.defined', '[FR-020] defining a role writes one role.defined entry');
select is(tests.audit_delta($$select ops.define_role('aud_role', 'Aud role', 'Aud roles', 'For the audit test', false, 'team'::app.role_scope, true, null, null, 60::smallint, array['own_teams.read']::app.permission_key[])$$),
  '0/0/-', '[SC-006] defining it again writes nothing');
select is(tests.audit_delta($$select ops.retire_role('aud_role')$$), '1/0/role.retired', '[FR-020] retiring writes one role.retired entry');
select is(tests.q($$select count(*) from audit.entry where action in ('role.defined', 'role.changed', 'role.retired') and (organization_ids is not null or actor_kind <> 'operator')$$), '0',
  '[FR-005, FR-021, §8] every role entry has the operator as actor and no organization: in no org''s activity');
select is(tests.q($$select count(*) from audit.entry where action = 'role.defined' and txid = txid_current()$$), '1', '[§10, SC-006] the seed''s own role.defined entries (migration 38) are from before this transaction; this one added exactly one');

-- ---------------------------------------------------------------------------------------------------------
-- E. Every FR-020 action is in the action list (§3.7)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from unnest(array['admin_invite.closed_already_on_team', 'staff.assigned', 'staff.position_changed', 'staff.unassigned', 'staff.stepped_down', 'staff.removed',
                                                      'role.defined', 'role.changed', 'role.retired']) a
                     where exists (select 1 from pg_constraint c where c.conrelid = 'audit.entry'::regclass and c.conname = 'entry_action_check' and pg_get_constraintdef(c.oid) like '%' || a || '%')$$), '9',
  '[§3.7] the nine new actions are all in audit.entry''s action check');
select is(tests.q($$select count(*) from audit.entry where action like 'staff.%' and organization_ids is null$$), '0', '[§8] every staff entry belongs to its org (so it shows in that org''s activity)');
select is(tests.q($$select count(*) from audit.entry_sensitive where entry_id in (select id from audit.entry where action like 'staff.%' or action like 'role.%')$$), '0', '[Principle II] staff and role entries hold nothing sensitive (names and labels only, no contact)');
select is(tests.q($$select count(*) from audit.entry where (action like 'staff.%' or action = 'admin_invite.created') and (before::text ~ '@invite|\+1415' or after::text ~ '@invite|\+1415')$$), '0',
  '[Principle II, 002 FR-024] no payload carries an invitee''s phone or email');


-- 011: role payloads (data-model 011 §2.4)
select is(tests.q($$select (after -> 'positionPermissions') = '{"head":["own_team_practices.manage","own_team_chat.moderate"],"assistant":[]}'::jsonb from audit.entry where action = 'role.changed' and after ->> 'key' = 'coach' order by id desc limit 1$$), 'true',
  '[011 §2.4] the coach''s newest role.changed entry carries positionPermissions (head: the practice permission and own_team_chat.moderate, assistant: none; the entry of migration 71 is the newest, 012 §2.4)');
select is(tests.q($$select count(*) from audit.entry where action = 'role.changed' and after ->> 'key' in ('org_admin', 'registrar', 'treasurer', 'league_admin') and after ? 'positionPermissions'$$), '0',
  '[011 §2.4] roles without position permissions keep a byte-identical payload: no positionPermissions key');

select * from finish();
rollback;
