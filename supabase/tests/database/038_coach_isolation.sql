-- 038_coach_isolation.sql  (T010, tests-first; SC-004, FR-009, Principles I, II, VI)
-- A coach reads ONLY what FR-009 lists, over three orgs in two leagues (Chargers and Mustangs in HCYFL, Rams in Hill Country), including the
-- other teams of their own org. Every org-data table of data-model 006 §4's policy table and both read functions of §7.3 are covered.
-- The world is tests.seed_world_or_diag() including tests.seed_staff() (data-model 006 §11).
--   luis, kendra  coach, Chargers 3rd-4th Navy (head / assistant)       ray   coach, Chargers 3rd-4th Gold AND Rams Mini Stars (two orgs, two leagues)
--   cody          coach of Mustangs with NO team (assignment ended)      rex   removed coach (K-2nd Navy)
--   ida           admin of Chargers and Rams AND assistant coach of Chargers K-2nd Navy (the Marcus case)
-- Matrix counts of data-model 006 §11 (team_assignment): hal 5, ida 6, dana 1, luis/kendra 2, ray 2, cody/rex 0.
begin;
select plan(77);

select tests.seed_world_or_diag();

-- table -> visible rows (as the current role). 'Y' when rows are visible; 42501 and 0 rows both count as hidden.
create function tests.g38_visible(p_tables text) returns text language plpgsql as $f$
declare r record; n bigint; v text := '';
begin
  for r in select * from (values
      ('league', 'select count(*) from app.league'),
      ('organization', 'select count(*) from app.organization'),
      ('admin_invite', 'select count(*) from app.admin_invite'),
      ('admin_invite_v', 'select count(*) from app.admin_invite_v'),
      ('admin_invite_contact', 'select count(*) from app.admin_invite_contact'),
      ('season', 'select count(*) from app.season'),
      ('division', 'select count(*) from app.division'),
      ('team', 'select count(*) from app.team'),
      ('audit_entry', 'select count(*) from audit.entry'),
      ('audit_entry_sensitive', 'select count(*) from audit.entry_sensitive'),
      ('child', 'select count(*) from app.child'),
      ('child_sensitive', 'select count(*) from app.child_sensitive'),
      ('guardianship', 'select count(*) from app.guardianship'),
      ('guardian_invite', 'select count(*) from app.guardian_invite'),
      ('guardian_invite_v', 'select count(*) from app.guardian_invite_v'),
      ('guardian_invite_contact', 'select count(*) from app.guardian_invite_contact'),
      ('adult_others', 'select count(*) from app.adult where id <> (select authz.current_adult_id())'),
      ('adult_private_others', 'select count(*) from app.adult_private where adult_id <> (select authz.current_adult_id())'),
      ('membership_others', 'select count(*) from app.membership where adult_id <> (select authz.current_adult_id())'),
      ('mfa_factor_others', 'select count(*) from app.mfa_factor where adult_id <> (select authz.current_adult_id())'),
      ('mfa_check', 'select count(*) from app.mfa_check'),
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

create function tests.g38_raw(p_persona text, p_sql text) returns text language plpgsql as $f$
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

create function tests.navy() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Navy'')' $f$;

-- ---------------------------------------------------------------------------------------------------------
-- A. Table reads: luis reads nothing but his own rows and his team's assignments (FR-009)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('luis', $$select tests.g38_visible('')$$), 'nothing',
  '[SC-004, FR-009, Principles I, II, VI] luis sees no row of league, organization, invites (+ contact), season, division, team, audit, mfa, child or family tables, and no other adult');
select is(tests.q_as('luis', $$select count(*) || '/' || count(*) filter (where adult_id = tests.uid('luis')) from app.membership$$), '1/1', '[FR-009] luis reads his own membership row and no other');
select is(tests.q_as('luis', $$select count(*) from app.team_assignment$$), '1', '[FR-009, §11, review S1] luis reads 1 assignment row: his own, never kendra''s');
select is(tests.q_as('luis', $$select count(*) from app.team_assignment where adult_id <> tests.uid('luis')$$), '0', '[FR-009, review S1] no other adult''s raw assignment row, on his team or off it');
select is(tests.q_as('kendra', $$select count(*) from app.team_assignment where adult_id <> tests.uid('kendra') or ended_at is not null or ended_reason is not null$$), '0', '[FR-009, review S1] kendra sees no other adult''s id, no ended row and no ended_reason');
select is(tests.q_as('luis', $$select count(*) from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy')) where kind = 'staff'$$), '2', '[FR-009, review S1] the team''s people still come through app.my_team_people (luis and kendra)');
select is(tests.q_as('luis', $$select count(*) from app.team_assignment where team_id = tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold')$$), '0', '[SC-004] 3rd–4th Gold''s rows are invisible to him (same org, same division)');
select is(tests.q_as('luis', $$select count(*) from app.team_assignment where team_id = tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy')$$), '0', '[SC-004] ... and K–2nd Navy''s (ida, rex)');
select is(tests.q_as('luis', $$select count(*) from app.team_assignment where adult_id = tests.uid('ida') or ended_at is not null$$), '0', '[FR-009] no ended rows and nobody from other teams');
select is(tests.q_as('luis', $$select (select count(*) from app.permission) || '/' || (select count(*) from app.role) || '/' || (select count(*) from app.role_permission)$$), '25/5/26',
  '[§4] the three definition tables are readable by every signed-in adult (not personal data)');
select is(tests.err_as('anon', $$select count(*) from app.role$$), '42501', '[§1] anon cannot read the definition tables');
select is(tests.err_as('service_role', $$select count(*) from app.team_assignment$$), '42501', '[§1] service_role cannot read assignments');
select is(tests.err_as('api_service', $$select count(*) from app.team_assignment$$), '42501', '[§1] api_service has no select on them either');
select is(tests.q_as('kendra', $$select tests.g38_visible('')$$), 'nothing', '[SC-004] kendra (assistant): the same');
select is(tests.q_as('kendra', $$select count(*) from app.team_assignment$$), '1', '[§11, review S1] kendra reads her own row only');
select is(tests.q_as('rex', $$select tests.g38_visible('')$$), 'nothing', '[FR-017] rex (removed coach) reads nothing of the org');
select is(tests.q_as('rex', $$select count(*) from app.team_assignment$$), '0', '[§11] and no assignment rows');
select is(tests.q_as('cody', $$select tests.g38_visible('')$$), 'nothing', '[SC-004] cody (coach with no team) reads nothing of Mustangs');
select is(tests.q_as('cody', $$select count(*) from app.team_assignment$$), '0', '[§11] his ended assignment is not visible to him: it is no team of his (FR-009)');

-- ---------------------------------------------------------------------------------------------------------
-- B. app.my_coached_teams() (§7.3, FR-009, FR-019)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.my_coached_teams()'::regprocedure)$$),
  'TABLE(organization_id uuid, org_name text, league_name text, season_id uuid, season_name text, season_start date, season_end date, season_age_as_of date, division_id uuid, division_name text, division_basis app.division_basis, division_range_from integer, division_range_to integer, division_weight_limit_lb integer, team_id uuid, team_name text, assignment_id uuid, assignment_version integer, role_key text, "position" app.team_position)',
  '[FR-009, §7.3] the result carries exactly the allowed columns: names, dates, range and weight, own assignment; no other adult, no contact, no MFA');
select is(tests.qrows_as('luis', $$select org_name || '|' || league_name || '|' || season_name || '|' || season_start || '|' || season_end || '|' || season_age_as_of || '|' || division_name || '|' || division_range_from
                                     || '-' || division_range_to || '|' || division_weight_limit_lb || '|' || team_name || '|' || role_key || '|' || position from app.my_coached_teams()$$),
  'Chargers|HCYFL|Fall 2027|2027-08-03|2027-11-14|2027-09-01|3rd–4th|3-4|100|3rd–4th Navy|coach|head',
  '[FR-009, §7.3] luis: exactly one row, with the org and league names, the season dates, the division range and weight limit, his role and position');
select is(tests.q_as('luis', $$select count(*) from app.my_coached_teams() where team_id is null$$), '0', '[§7.3] a coach with a team gets no empty-org row');
select is(tests.q_as('luis', $$select (assignment_id = tests.assignment_id('luis', 'Chargers', 'Fall 2027', '3rd–4th Navy'))::text from app.my_coached_teams()$$), 'true', '[§7.3] the row carries his own assignment id');
select is(tests.qrows_as('kendra', $$select team_name || ':' || position from app.my_coached_teams()$$), '3rd–4th Navy:assistant', '[§7.3] kendra: her team, assistant');
select is(tests.qrows_as('ray', $$select org_name || ':' || team_name || ':' || position from app.my_coached_teams()$$), tests.srt('Chargers:3rd–4th Gold:head', 'Rams:Mini Stars:head'),
  '[SC-004, FR-009] ray (two orgs, two leagues): one row per team, no crossing');
select is(tests.qrows_as('ray', $$select league_name from app.my_coached_teams()$$), tests.srt('HCYFL', 'Hill Country'), '[SC-004] ... in two leagues');
select is(tests.qrows_as('cody', $$select org_name || ':' || coalesce(team_name, '-') || ':' || coalesce(season_name, '-') || ':' || coalesce(assignment_id::text, '-') from app.my_coached_teams()$$),
  'Mustangs:-:-:-', '[§7.3, spec Edge Cases] cody (coach, no team): one org row with null team columns (the Teams empty state)');
select is(tests.q_as('rex', $$select count(*) from app.my_coached_teams()$$), '0', '[FR-017, FR-019] rex (removed): no rows');
select is(tests.qrows_as('ida', $$select org_name || ':' || team_name || ':' || position from app.my_coached_teams()$$), 'Chargers:K–2nd Navy:assistant',
  '[FR-010, FR-019, US3-2] ida (admin of O1 and O3 and coach): only the team she coaches. Being an admin adds no empty-org row (README open question 1)');
select is(tests.q_as('hal', $$select count(*) from app.my_coached_teams()$$), '0', '[FR-019] hal (admin, no assignment): no Teams rows');
select is(tests.q_as('alice', $$select count(*) from app.my_coached_teams()$$), '0', '[FR-019] a guardian with no staff role: no rows');
select is(tests.err_as('anon', $$select count(*) from app.my_coached_teams()$$), '42501', '[§7.5] anon cannot call it');
select is(tests.err_as('api_service', $$select count(*) from app.my_coached_teams()$$), '42501', '[§7.5] api_service cannot call it (it is not a service-side function)');

-- ---------------------------------------------------------------------------------------------------------
-- C. app.my_team_people(team) (§7.3, FR-009)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.my_team_people(uuid)'::regprocedure)$$),
  'TABLE(kind text, first_name text, last_name text, role_key text, "position" app.team_position, is_me boolean)',
  '[FR-009, §7.3] names, role and position only: no ids of other adults, no contact, no MFA state');
select is(tests.qrows_as('luis', format($$select kind || ':' || first_name || ' ' || last_name || ':' || coalesce(position::text, '-') || ':' || is_me from app.my_team_people(%s)$$, tests.navy())),
  tests.srt('admin:Hal Hill:-:false', 'admin:Ida Ito:-:false', 'staff:Kendra Price:assistant:false', 'staff:Luis Ortega:head:true'),
  '[FR-009, US3-3] luis on 3rd–4th Navy: himself (you), kendra, and the org''s admins by name; kim (removed) and lee/mia (not admins yet) are not listed');
select is(tests.qrows_as('kendra', format($$select first_name || ':' || is_me from app.my_team_people(%s) where kind = 'staff'$$, tests.navy())), tests.srt('Luis:false', 'Kendra:true'),
  '[US3-3] kendra sees the same team with herself marked');
select is(tests.qrows_as('ray', $$select kind || ':' || first_name from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'))$$),
  tests.srt('staff:Ray', 'admin:Hal', 'admin:Ida'), '[FR-009] ray on Gold: himself and the admins; Ashley''s pending invite is not a person yet');
select is(tests.q_as('ray', $$select string_agg(first_name, ',' order by first_name) from app.my_team_people(tests.team_id('Rams', 'Fall 2027 Cheer', 'Mini Stars'))$$), 'Ida,Ray',
  '[SC-004] ray on Mini Stars (O3): himself and O3''s admin ida only; nothing from O1 mixes in');
select is(tests.err_as('luis', $$select * from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'))$$), 'SM001', '[SC-004] luis on another team of his own org: SM001');
select is(tests.err_as('luis', $$select * from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'))$$), 'SM001', '[SC-004] ... on K–2nd Navy: SM001');
select is(tests.err_as('luis', $$select * from app.my_team_people(tests.team_id('Mustangs', 'Fall 2027', '8U Navy'))$$), 'SM001', '[Principle I] luis on a team of another org: SM001');
select is(tests.err_as('luis', $$select * from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', '3rd–4th White'))$$), 'SM001', '[FR-009] luis on an archived team: SM001');
select is(tests.err_as('luis', $$select * from app.my_team_people(gen_random_uuid())$$), 'SM001', '[FR-009] an unknown team: SM001, the same as a foreign one');
select is(tests.err_as('cody', $$select * from app.my_team_people(tests.team_id('Mustangs', 'Fall 2027', '8U Navy'))$$), 'SM001', '[FR-009] cody on the team he was unassigned from: SM001');
select is(tests.err_as('rex', $$select * from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'))$$), 'SM001', '[FR-017] rex on his old team: SM001');
select is(tests.err_as('hal', format($$select * from app.my_team_people(%s)$$, tests.navy())), 'SM001', '[FR-009] an admin with no assignment is no coach of that team: SM001 (admins read teams through their own policies)');
select is(tests.err_as('anon', format($$select * from app.my_team_people(%s)$$, tests.navy())), '42501', '[§7.5] anon cannot call it');

-- ---------------------------------------------------------------------------------------------------------
-- D. Archived teams and seasons drop out (FR-009, FR-019, spec Edge Cases)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', format($$select app.archive_team(tests.org_id('Chargers'), %s, tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy'))$$, tests.navy())), 'none', 'machinery: hal archives 3rd–4th Navy');
select is(tests.q_as('luis', $$select (select count(team_id) from app.my_coached_teams()) || '/' || (select count(*) from app.team_assignment)$$), '0/0',
  '[FR-009, FR-019] an archived team leaves luis''s teams and his assignment rows');
select is(tests.q_as('luis', $$select string_agg(org_name || ':' || coalesce(team_id::text, '-'), ',') from app.my_coached_teams()$$), 'Chargers:-',
  '[contracts GET /v1/teams, migration 48] ... and his org stays, with no seasons');
select is(tests.err_as('luis', format($$select * from app.my_team_people(%s)$$, tests.navy())), 'SM001', '[FR-009] ... and its people');
select is(tests.q_as('hal', format($$select count(*) from app.team_assignment where team_id = %s$$, tests.navy())), '2', '[FR-009] hal still reads the archived team''s assignments');
select is(tests.err_as('hal', format($$select app.restore_team(tests.org_id('Chargers'), %s, tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy'))$$, tests.navy())), 'none', 'machinery: hal restores it');
select is(tests.q_as('luis', $$select count(*) from app.my_coached_teams()$$), '1', '[spec Edge Cases] restoring the team brings it back');
select is(tests.err_as('hal', $$select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2027'), tests.season_version('Chargers', 'Fall 2027'))$$), 'none', 'machinery: hal archives Fall 2027');
select is(tests.q_as('luis', $$select (select count(team_id) from app.my_coached_teams()) || '/' || (select count(*) from app.team_assignment)$$), '0/0', '[FR-009, spec Edge Cases] an archived season''s teams leave the coach''s Teams');
select is(tests.q_as('ray', $$select org_name || ':' || team_name from app.my_coached_teams() where team_id is not null$$), 'Rams:Mini Stars', '[SC-004] ray keeps his team in the other org''s open season');
select is(tests.err_as('hal', $$select app.restore_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Fall 2027'), tests.season_version('Chargers', 'Fall 2027'))$$), 'none', 'machinery: hal restores Fall 2027');

-- ---------------------------------------------------------------------------------------------------------
-- E. Admins' matrix cells for the new relation and cross-org isolation (§11)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select count(*) from app.team_assignment$$), '5', '[§11, SC-004] hal reads O1''s 5 assignments (luis, kendra, ray, rex ended, ida)');
select is(tests.q_as('ida', $$select count(*) from app.team_assignment$$), '6', '[§11] ida reads O1''s 5 and O3''s 1 (ray on Mini Stars)');
select is(tests.q_as('dana', $$select count(*) from app.team_assignment$$), '1', '[§11, Principle I] dana (O2) reads only cody''s ended row, nothing of O1 or O3');
select is(tests.q_as('hal_stale', $$select count(*) from app.team_assignment$$), '0', '[FR-008] an admin with a stale check reads no assignments (staff.read needs MFA)');
select is(tests.q_as('hal_nocheck', $$select count(*) from app.team_assignment$$), '0', '[FR-008] ... nor one with no check');

-- ---------------------------------------------------------------------------------------------------------
-- F. Direct calls with foreign ids (SC-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.g38_raw('luis', $$select app.step_down(tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), tests.assignment_version('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'))$$), 'SM001',
  '[SC-004, FR-018] luis steps kendra down: SM001');
select is(tests.g38_raw('luis', $$select app.step_down(tests.assignment_id('cody', 'Mustangs', 'Fall 2027', '8U Navy', 'ended'), 1)$$), 'SM001', '[SC-004] ... another org''s ended assignment: SM001');
select is(tests.g38_raw('luis', $$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('iso:asg'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.uid('luis'), 'coach', 'assistant')$$), 'SM001',
  '[SC-004, FR-009] luis assigns himself to another team: SM001');
select is(tests.g38_raw('luis', $$select * from app.assign_staff(tests.org_id('Mustangs'), tests.uid('iso:asg'), tests.team_id('Mustangs', 'Fall 2027', '8U Navy'), tests.uid('luis'), 'coach', 'assistant')$$), 'SM001',
  '[SC-004] ... or aimed at another org: SM001');
select is(tests.g38_raw('luis', $$select app.set_staff_position(tests.org_id('Chargers'), tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy'), 1, 'head', null)$$), 'SM001', '[SC-004] luis makes kendra head: SM001');
select is(tests.g38_raw('luis', $$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('kendra', 'Chargers'), array[tests.assignment_id('kendra', 'Chargers', 'Fall 2027', '3rd–4th Navy')])$$), 'SM001', '[SC-004] luis removes kendra from staff: SM001');
select is(tests.g38_raw('luis', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('iso:inv'), 'X Y', 'email', 'xy@invite.example.test', tests.admin_token('isoxy'), 'org_admin', null, null)$$), 'SM001',
  '[FR-007] luis invites an admin: SM001');
select is(tests.g38_raw('luis', $$select * from app.get_admin_acceptance(tests.admin_invite_id('mia'))$$), 'SM001', '[FR-009] luis reads an acceptance (invitee contact): SM001');
select is(tests.g38_raw('ray', $$select app.remove_staff(tests.org_id('Rams'), tests.membership_id('ray', 'Rams'), array[tests.assignment_id('ray', 'Rams', 'Fall 2027 Cheer', 'Mini Stars')])$$), 'SM001',
  '[SC-004] ray removing himself from the Rams'' staff is an admin act: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- G. Access ends at once (FR-017)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ray', 'Chargers'), array[tests.assignment_id('ray', 'Chargers', 'Fall 2027', '3rd–4th Gold')])$$), 'none',
  'machinery: hal removes ray from Chargers'' staff');
select is(tests.q_as('ray', $$select (select count(*) from app.team_assignment) || '/' || (select string_agg(org_name || ':' || team_name, ',') from app.my_coached_teams())$$), '1/Rams:Mini Stars',
  '[FR-017, SC-004] on the very next request ray has lost the Chargers team and kept the Rams team');
select is(tests.err_as('ray', $$select * from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'))$$), 'SM001', '[FR-017] and the people of the team he was removed from');

-- the guardian-who-coaches case (spec Edge Cases): a guardian's household is unchanged by staff roles; staff roles give no family data
select is(tests.q_as('dana', $$select count(*) from app.child$$), '1', '[spec Edge Cases, Principle I] dana (guardian of C3 and admin of O2) still reads only her household''s child');
select is(tests.q_as('alice', $$select count(*) from app.team_assignment$$) || '/' || tests.q_as('alice', $$select count(*) from app.team$$), '0/0', '[FR-007] guardianship gives no staff or season access');

select * from finish();
rollback;
