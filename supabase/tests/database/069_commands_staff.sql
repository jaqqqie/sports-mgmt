-- 069_commands_staff.sql  (T010, tests-first; FR-011..FR-014, FR-017, FR-018, FR-022, SC-007; US1, US2)
-- The new and re-signed commands of data-model 006 §7.3 as the personas that matter: SM codes, state changes, the ORDER of refusals (§7.3 list),
-- replays, the confirm edges, delete_team's SM032, remove_admin / remove_staff on the wrong kind of membership, and SC-007 (never two heads; stale
-- expected head refused) as sequential outcomes under the org lock.
-- The world is built HERE: league "League 069" with Lions 069 {ana, cal admins; teams a..k, ghost x, archived-season team r} and Tigers 069 {ben; team tg};
-- p1..p8 and zoe are adults with a profile and no role. Names outside the §11 seed, so this file passes before and after tests.seed_staff() exists.
-- Roles added for the file (operator, as 039 does): mgr69 (team, no positions), nop69 (team, no positions), noinv69 (team, not invitable), ret69 (team, retired).
--
-- Order of refusals (§7.3): SM001/SM016 -> replay -> locate (SM023) -> null version (SM009) / stale (SM022) -> season/team archived (SM026/SM030)
--   -> role (SM009 unknown or wrong scope; SM036 retired) -> field validation (SM009) -> SM037 / SM035 / SM034 / SM033 / SM017 -> write.
begin;
select plan(173);

create function tests.w069() returns void language plpgsql as $f$
declare v_l uuid; w text; t text;
begin
  perform tests.become_owner();
  foreach w in array array['ana', 'cal', 'ben', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'zoe'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('ana', 'Ana', 'Admin', '+14155550680');
  perform tests.profile('cal', 'Cal', 'Cross', '+14155550681');
  perform tests.profile('ben', 'Ben', 'Bell', '+14155550682');
  perform tests.profile('p1', 'Pat', 'Num1', '+14155550691');
  perform tests.profile('p2', 'Pat', 'Num2', '+14155550692');
  perform tests.profile('p3', 'Pat', 'Num3', '+14155550693');
  perform tests.profile('p4', 'Pat', 'Num4', '+14155550694');
  perform tests.profile('p5', 'Pat', 'Num5', '+14155550695');
  perform tests.profile('p6', 'Pat', 'Num6', '+14155550696');
  perform tests.profile('p7', 'Pat', 'Num7', '+14155550697');
  perform tests.profile('p8', 'Pat', 'Num8', '+14155550698');
  perform tests.profile('zoe', 'Zoe', 'Zane', '+14155550699');
  perform tests.become_owner();
  v_l := ops.create_league('League 069');
  perform ops.create_org(v_l, 'Lions 069');
  perform ops.create_org(v_l, 'Tigers 069');
  perform tests.add_first_admin('Lions 069', 'ana');
  perform tests.add_first_admin('Tigers 069', 'ben');
  foreach w in array array['ana', 'ben'] loop
    perform tests.enroll_mfa(w);
    perform tests.pass_mfa(w);
  end loop;
  -- cal is a second admin: invited by ana (operator invites only start an org with no admin), accepted, confirmed
  perform tests.add_admin('Lions 069', 'ana', 'cal');
  perform tests.enroll_mfa('cal');
  perform tests.pass_mfa('cal');
  perform tests.become_owner();
  perform ops.define_role('mgr69', 'Manager 069', 'Managers 069', 'No positions', false, 'team'::app.role_scope, true, null, null, 40::smallint, array['own_teams.read']::app.permission_key[]);
  perform ops.define_role('nop69', 'Nopos 069', 'Nopos 069', 'No positions', false, 'team'::app.role_scope, true, null, null, 41::smallint, array['own_teams.read']::app.permission_key[]);
  perform ops.define_role('noinv69', 'Noinv 069', 'Noinv 069', 'Not invitable', false, 'team'::app.role_scope, false, null, null, 42::smallint, array['own_teams.read']::app.permission_key[]);
  perform ops.define_role('ret69', 'Retired 069', 'Retired 069', 'Retired at once', false, 'team'::app.role_scope, true, null, null, 43::smallint, array['own_teams.read']::app.permission_key[]);
  perform ops.retire_role('ret69');
  perform tests.authenticate_as_adult('ana');
  perform app.create_season(tests.org_id('Lions 069'), tests.uid('s69:season'), 'Fall 069', 'tackle_football'::app.sport, date '2027-08-03', date '2027-11-14', date '2027-09-01', null::uuid);
  perform app.add_division(tests.org_id('Lions 069'), tests.uid('s69:season'), tests.uid('s69:div'), 'D1', 'grade'::app.division_basis, 0, 2, null);
  perform app.create_season(tests.org_id('Lions 069'), tests.uid('s69:old'), 'Old 069', 'tackle_football'::app.sport, date '2026-08-03', date '2026-11-14', date '2026-09-01', null::uuid);
  perform app.add_division(tests.org_id('Lions 069'), tests.uid('s69:old'), tests.uid('s69:odiv'), 'OD', 'grade'::app.division_basis, 0, 2, null);
  foreach t in array array['a', 'b', 'c', 'd', 'e', 'f', 'h', 'k', 'x'] loop
    perform app.add_team(tests.org_id('Lions 069'), tests.uid('s69:div'), tests.uid('s69:team:' || t), case t when 'a' then 'Alpha' when 'b' then 'Beta' when 'c' then 'Gamma' when 'd' then 'Delta'
      when 'e' then 'Epsilon' when 'f' then 'Fifth' when 'h' then 'Hotel' when 'k' then 'Kilo' else 'Ghost' end);
  end loop;
  perform app.add_team(tests.org_id('Lions 069'), tests.uid('s69:odiv'), tests.uid('s69:team:r'), 'Relic');
  perform app.archive_team(tests.org_id('Lions 069'), tests.uid('s69:team:x'), 1);
  perform app.archive_season(tests.org_id('Lions 069'), tests.uid('s69:old'), (select version from app.season where id = tests.uid('s69:old')));
  perform tests.authenticate_as_adult('ben');
  perform app.create_season(tests.org_id('Tigers 069'), tests.uid('s69:tseason'), 'Fall T', 'tackle_football'::app.sport, date '2027-08-03', date '2027-11-14', date '2027-09-01', null::uuid);
  perform app.add_division(tests.org_id('Tigers 069'), tests.uid('s69:tseason'), tests.uid('s69:tdiv'), 'TD', 'grade'::app.division_basis, 0, 2, null);
  perform app.add_team(tests.org_id('Tigers 069'), tests.uid('s69:tdiv'), tests.uid('s69:team:tg'), 'Tiger');
  perform tests.become_owner();
end $f$;

-- ---- builders (SQL text) ------------------------------------------------------------------------------
create function tests.t69(p text) returns text language sql immutable as $f$ select format('tests.uid(%L)', 's69:team:' || p) $f$;
create function tests.iid(p text) returns text language sql immutable as $f$ select case when p is null then 'null::uuid' else format('tests.uid(%L)', 's69:inv:' || p) end $f$;
-- create_admin_invite: p_id short id (or null), label = invitee name and token label
create function tests.ci(p_id text, p_label text, p_role text, p_team text, p_pos text, p_org text default 'Lions 069') returns text language sql as $f$
  select format('select * from app.create_admin_invite(tests.org_id(%L), %s, %L, ''email'', %L, tests.admin_token(%L), %L, %s, %s)',
                p_org, tests.iid(p_id), p_label, p_label || '@invite.example.test', p_label, p_role,
                case when p_team is null then 'null::uuid' when p_team = 'tg' then tests.t69('tg') else tests.t69(p_team) end,
                case when p_pos is null then 'null::app.team_position' else quote_literal(p_pos) || '::app.team_position' end)
$f$;
-- assign_staff
create function tests.as69(p_id text, p_team text, p_who text, p_role text, p_pos text, p_org text default 'Lions 069') returns text language sql as $f$
  select format('select * from app.assign_staff(tests.org_id(%L), %s, %s, tests.uid(%L), %L, %s)', p_org,
                case when p_id is null then 'null::uuid' else format('tests.uid(%L)', 's69:asg:' || p_id) end, tests.t69(p_team), p_who, p_role,
                case when p_pos is null then 'null::app.team_position' else quote_literal(p_pos) || '::app.team_position' end)
$f$;
create function tests.aid69(p_who text, p_team text, p_status text default 'active') returns text language sql as $f$
  select format('(select id from app.team_assignment where adult_id = tests.uid(%L) and team_id = %s and status = %L)', p_who, tests.t69(p_team), p_status)
$f$;
create function tests.av69(p_who text, p_team text, p_status text default 'active') returns text language sql as $f$
  select format('(select version from app.team_assignment where adult_id = tests.uid(%L) and team_id = %s and status = %L)', p_who, tests.t69(p_team), p_status)
$f$;
create function tests.mid69(p_who text, p_role text) returns text language sql as $f$
  select format('(select id from app.membership where adult_id = tests.uid(%L) and organization_id = tests.org_id(''Lions 069'') and role = %L and status = ''active'')', p_who, p_role)
$f$;
-- set_staff_position: version null = pass null; p_exp_head is an assignment-id SQL expression or null
create function tests.sp69(p_who text, p_team text, p_ver text, p_pos text, p_exp_head text, p_org text default 'Lions 069') returns text language sql as $f$
  select format('select app.set_staff_position(tests.org_id(%L), %s, %s, %s, %s)', p_org, tests.aid69(p_who, p_team), p_ver,
                case when p_pos is null then 'null::app.team_position' else quote_literal(p_pos) || '::app.team_position' end, coalesce(p_exp_head, 'null::uuid'))
$f$;
create function tests.tver(p_team_name text) returns text language sql as $f$ select tests.q(format('select version from app.team where id = (select id from app.team where name = %L and organization_id = tests.org_id(''Lions 069''))', p_team_name)) $f$;
-- the replayed flag of a create/assign result, as the persona
create function tests.rep(p_persona text, p_sql text) returns text language sql as $f$ select tests.q_as(p_persona, format('select r.replayed::text from (%s) r', p_sql)) $f$;
create function tests.lk(p_label text) returns text language sql as $f$
  select format($q$select state || '/' || coalesce(role_key, '-') || '/' || coalesce(role_label, '-') || '/' || coalesce(role_needs_mfa::text, '-') || '/' || coalesce(team_name, '-') || '/' || coalesce(season_name, '-') || '/' || coalesce(position_label, '-') || '/' || coalesce(needs_confirmation::text, '-')
                  from app.lookup_admin_invite(tests.admin_token(%L))$q$, p_label)
$f$;
create function tests.invid(p_label text) returns text language sql as $f$ select format('tests.admin_invite_id(%L)', p_label) $f$;
create function tests.ae69(p_action text, p_expr text) returns text language sql as $f$
  select tests.q(format('select (%s)::text from (select * from audit.entry where action = %L order by id desc limit 1) e', p_expr, p_action))
$f$;
create function tests.plant69(p_who text, p_team text, p_pos text) returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  execute 'set constraints all immediate';   -- ALTER TABLE refuses a table with pending deferred trigger events
  alter table app.team_assignment disable trigger user;
  insert into app.membership (organization_id, adult_id, role)
    select tests.org_id('Lions 069'), tests.uid(p_who), 'coach'
     where not exists (select 1 from app.membership m where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id('Lions 069') and m.role = 'coach' and m.status = 'active');
  insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, created_by_adult_id, updated_by_adult_id)
    select m.organization_id, tests.uid('s69:team:' || p_team), m.id, m.adult_id, m.role, p_pos::app.team_position, tests.uid('ana'), tests.uid('ana')
      from app.membership m where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id('Lions 069') and m.role = 'coach' and m.status = 'active';
  alter table app.team_assignment enable trigger user;
  execute 'set constraints all deferred';
end $f$;

select is(tests.err($$select tests.w069()$$), 'none', 'fixture: Lions 069 (ana, cal admins; teams a..k, ghost x, relic r in an archived season), Tigers 069 (ben), p1..p8 and zoe without roles');

-- =========================================================================================================
-- A. create_admin_invite (§7.3)
-- =========================================================================================================
select is(tests.rep('ana', tests.ci('ia', 'p1', 'coach', 'a', 'head')), 'false', '[FR-013, US1-5] a head-coach invite for Alpha is created (replayed = false)');
select is(tests.rep('ana', tests.ci('ia', 'p1', 'coach', 'a', 'head')), 'true', '[FR-022, ADR 0014] the same invite id again is a replay (replayed = true)');
select is(tests.audit_delta_as('ana', tests.ci('ia', 'p1', 'coach', 'a', 'head')), '0/0/-', '[ADR 0014] a replay writes nothing');
select is(tests.q($$select count(*) from app.admin_invite where id = tests.uid('s69:inv:ia')$$), '1', '[ADR 0014] and creates no second invite');
select is(tests.err_as('ben', tests.ci('ia', 'p1x', 'coach', 'tg', 'head', 'Tigers 069')), 'SM009', '[§7.3] an invite id that belongs to another org''s invite is refused (SM009)');
select is(tests.err_as('ana', tests.ci(null, 'n1', 'coach', 'f', 'assistant')) || '/' || tests.err_as('ana', tests.ci(null, 'n2', 'coach', 'f', 'assistant')), 'none/none',
  '[§7.3] a null invite id means "no replay protection": two calls make two invites (002 callers)');
select is(tests.err_as('ana', tests.ci('u1', 'u1', 'no_such_role', 'a', 'assistant')), 'SM009', '[§7.3] an unknown role (SM009)');
select is(tests.err_as('ana', tests.ci('u2', 'u2', 'org_admin', 'a', null)), 'SM009', '[§3.5] an org-scoped role with a team (SM009)');
select is(tests.err_as('ana', tests.ci('u3', 'u3', 'coach', null, 'assistant')), 'SM009', '[§3.5] a team-scoped role with no team (SM009)');
select is(tests.err_as('ana', tests.ci('u4', 'u4', 'coach', 'a', null)), 'SM009', '[§3.5] a coach invite with no position (SM009)');
select is(tests.err_as('ana', tests.ci('u5', 'u5', 'mgr69', 'a', 'head')), 'SM009', '[§3.5] a position for a role that has none (SM009)');
select is(tests.err_as('ana', tests.ci('u6', 'u6', 'noinv69', 'a', null)), 'SM009', '[FR-001, FR-013] a role that admins may not invite to from the phone (SM009)');
select is(tests.err_detail_as('ana', tests.ci('u7', 'u7', 'coach', 'tg', 'assistant')), 'SM023:teamId', '[Principle I, §7.3] a team of another org is gone: SM023 with detail teamId');
select is(tests.err_as('ana', tests.ci('u8', 'u8', 'coach', 'x', 'assistant')), 'SM030', '[FR-011, §7.3] an archived team (SM030)');
select is(tests.err_as('ana', tests.ci('u9', 'u9', 'coach', 'r', 'assistant')), 'SM026', '[§7.3] a team of an archived season (SM026)');
select is(tests.err_as('ana', tests.ci('u10', 'u10', 'coach', 'x', null)), 'SM030', '[§7.3 order] an archived team and a missing position: SM030 first (step 4 before step 6)');
select is(tests.err_as('ana', tests.ci('u11', 'u11', 'ret69', 'a', 'head')), 'SM036', '[FR-006, §7.3 order] a retired role and a bad position: SM036 first (step 5 before step 6)');
select is(tests.err_as('ana', tests.ci('u12', 'u12', 'coach', 'a', 'head')), 'SM035', '[FR-011, US1-4, §7.3] a second head invite on Alpha: SM035 position_taken');
select is(tests.err_as('ben', tests.ci('u13', 'u13', 'coach', 'a', 'assistant')), 'SM001', '[Principle I] an admin of another org: SM001');
select is(tests.err_as('zoe', tests.ci('u14', 'u14', 'coach', 'a', 'assistant')), 'SM001', '[FR-007] a signed-in adult with no role: SM001');
-- team b: 6 open invites (the limit), the 7th is refused; another role is counted separately
select is(tests.err_as('ana', $$select count(*) from generate_series(1, 6) g,
    lateral app.create_admin_invite(tests.org_id('Lions 069'), tests.uid('s69:bf' || g), 'bf' || g, 'email', 'bf' || g || '@invite.example.test', tests.admin_token('bf' || g), 'coach', tests.uid('s69:team:b'), 'assistant')$$),
  'none', 'machinery: six open assistant invites on Beta');
select is(tests.err_as('ana', tests.ci('bf7', 'bf7', 'coach', 'b', 'assistant')), 'SM034', '[FR-011, §7.3] the 7th coach invite on a team: SM034 team_staff_limit');
select is(tests.err_as('ana', tests.ci('mgrb', 'mgrb', 'mgr69', 'b', null)), 'none', '[SI-4] a different role on a full team is fine (the limit is per role)');
select is(tests.audit_delta_as('ana', tests.ci('ic', 'p2', 'org_admin', null, null)), '1/1/admin_invite.created', '[FR-013] an org-scoped invite still works with the new signature (org_admin, no team)');
select is(tests.q($$select role || '/' || coalesce(team_id::text, '-') || '/' || coalesce(position::text, '-') from app.admin_invite where invitee_name = 'p2'$$), 'org_admin/-/-', '[§3.5] and stores no team or position');
select is(tests.q($$select role || '/' || (team_id = tests.uid('s69:team:a'))::text || '/' || position::text || '/' || status::text from app.admin_invite where id = tests.uid('s69:inv:ia')$$), 'coach/true/head/pending', '[FR-013] the coach invite stores role, team and position');

-- =========================================================================================================
-- B. lookup, accept, get_admin_acceptance, confirm (§7.3)
-- =========================================================================================================
select is(tests.q_as('p1', tests.lk('p1')), 'valid/coach/Coach/false/Alpha/Fall 069/Head coach/true', '[US1-6, FR-013] the acceptance screen: role, team, season, position, and no second step needed');
select is(tests.q_as('p1', $$select app.accept_admin_invite(tests.admin_token('p1'))$$), 'awaiting_confirmation', '[002 FR-016] accepting waits for an admin');
select is(tests.q_as('ana', $$select role_key || '/' || role_label || '/' || team_name || '/' || season_name || '/' || team_usable || '/' || position || '/' || position_available || '/' || coalesce(current_head_name, '-')
                               from app.get_admin_acceptance(tests.admin_invite_id('p1'))$$), 'coach/Coach/Alpha/Fall 069/true/head/true/-',
  '[FR-014, §7.3] the confirmation screen: role, team, usable, position free, nobody holds the head slot');
select is(tests.err_as('p1', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p1'))$$), 'SM001', '[FR-007] the accepter cannot confirm herself (no staff.manage): SM001');
select is(tests.err_as('ben', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p1'))$$), 'SM001', '[Principle I] an admin of another org: SM001');
select is(tests.audit_delta_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p1'))$$), '1/0/admin_invite.confirmed', '[FR-014] Ana confirms');
select is(tests.q($$select a.position::text || '/' || a.status::text || '/' || a.role_key || '/' || (a.source_invite_id = tests.uid('s69:inv:ia'))::text || '/' || (a.created_by_adult_id = tests.uid('ana'))::text || '/' || (a.membership_id = m.id)::text
                      from app.team_assignment a join app.membership m on m.adult_id = a.adult_id and m.organization_id = a.organization_id and m.role = a.role_key
                     where a.adult_id = tests.uid('p1')$$), 'head/active/coach/true/true/true', '[FR-014] in one change: a coach membership and an active head assignment from the invite');
-- reuse of the coach membership (a second team)
select is(tests.err_as('ana', tests.ci('ic2', 'p1_c', 'coach', 'c', 'assistant')), 'none', 'machinery: p1 is invited to Gamma as assistant');
select is(tests.q_as('p1', $$select app.accept_admin_invite(tests.admin_token('p1_c'))$$), 'awaiting_confirmation', 'machinery: p1 accepts');
select is(tests.q_as('ana', $$select (app.confirm_admin_acceptance(tests.admin_invite_id('p1_c')) = (select id from app.membership where adult_id = tests.uid('p1') and role = 'coach' and status = 'active'))::text$$), 'true',
  '[FR-014, spec Edge Cases] an existing coach''s second invite reuses the coach membership (it returns its id)');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('p1') and role = 'coach'$$) || '/' || tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('p1') and status = 'active'$$), '1/2',
  '[FR-010, FR-014] one coach membership, two team assignments');
select is(tests.ae69('admin_invite.confirmed', $$(e.after -> 'membershipReused')::text || '/' || (e.after ->> 'assignmentId' is not null)$$), 'true/true', '[§8] the entry says membershipReused');
-- already on the team: lookup, accept
select is(tests.err_as('ana', tests.ci('ic3', 'p1_a', 'coach', 'c', 'assistant')), 'none', 'machinery: an invite for p1 to Gamma again');
select is(tests.q_as('p1', tests.lk('p1_a')), 'already_on_team/coach/Coach/false/-/-/-/-', '[§7.3, 007] lookup: state already_on_team carries the invite''s role (key, label, needs MFA), nothing else');
select is(tests.q_as('p1', $$select app.accept_admin_invite(tests.admin_token('p1_a'))$$), 'already_on_team', '[Edge Cases, §7.3] accepting while already on the team closes the invite: already_on_team');
select is(tests.q($$select status::text || '/' || close_reason from app.admin_invite where invitee_name = 'p1_a'$$), 'revoked/already_on_team', '[§3.5] closed with the new reason');
-- SM037 at confirm
select is(tests.err_as('ana', tests.ci('ic4', 'p2_c', 'coach', 'c', 'assistant')), 'none', 'machinery: an invite for p2 to Gamma');
select is(tests.q_as('p2', $$select app.accept_admin_invite(tests.admin_token('p2_c'))$$), 'awaiting_confirmation', 'machinery: p2 accepts');
select is(tests.err_as('ana', tests.as69('as_p2c', 'c', 'p2', 'coach', 'assistant')), 'SM023', '[§7.3] assign_staff: p2 has no active membership yet, so there is nobody to pick (SM023)');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p2_c'))$$), 'none', '[FR-014] the confirmation creates p2''s membership and assignment');
-- head taken at confirm (planted: the commands never let it happen, §6.5)
select is(tests.err_as('ana', tests.ci('ic5', 'p3_d', 'coach', 'd', 'head')), 'none', 'machinery: an invite for p3 as head of Delta');
select is(tests.q_as('p3', $$select app.accept_admin_invite(tests.admin_token('p3_d'))$$), 'awaiting_confirmation', 'machinery: p3 accepts');
select is(tests.err($$select tests.plant69('p4', 'd', 'head')$$), 'none', 'machinery: a head (p4) is planted on Delta directly, bypassing the triggers');
select is(tests.q_as('ana', $$select team_usable || '/' || position_available || '/' || current_head_name from app.get_admin_acceptance(tests.admin_invite_id('p3_d'))$$), 'true/false/Pat Num4',
  '[FR-014, §7.3] the screen says the head slot is taken and by whom');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p3_d'))$$), 'SM035', '[FR-014, §7.3] confirming as head when the slot is taken: SM035');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p3_d'), 'head')$$), 'SM035', '[§7.3] ... also when head is asked for again');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p3_d'), 'assistant')$$), 'none', '[FR-014, US] ... and the override "assistant" is accepted');
select is(tests.q($$select position::text from app.team_assignment where adult_id = tests.uid('p3') and status = 'active'$$), 'assistant', '[FR-014] p3 joins as assistant');
select is(tests.ae69('admin_invite.confirmed', $$(e.after #>> '{position,key}') || '/' || (e.after ? 'requestedPosition')$$), 'assistant/true', '[§8] the entry records the position given and that another was requested');
-- archived team at confirm
select is(tests.err_as('ana', tests.ci('ic6', 'p5_e', 'coach', 'e', 'assistant')), 'none', 'machinery: an invite for p5 to Epsilon');
select is(tests.q_as('p5', $$select app.accept_admin_invite(tests.admin_token('p5_e'))$$), 'awaiting_confirmation', 'machinery: p5 accepts');
select is(tests.err_as('ana', $$select app.archive_team(tests.org_id('Lions 069'), tests.uid('s69:team:e'), 1)$$), 'none', 'machinery: Epsilon is archived meanwhile (allowed with a pending invite)');
select is(tests.q_as('ana', $$select team_usable::text from app.get_admin_acceptance(tests.admin_invite_id('p5_e'))$$), 'false', '[FR-014, §7.3] the screen says the team is no longer usable');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p5_e'))$$), 'none', '[FR-014, spec Edge Cases] confirming adds the person with no team');
select is(tests.q($$select (select count(*) from app.membership where adult_id = tests.uid('p5') and role = 'coach' and status = 'active') || '/' || (select count(*) from app.team_assignment where adult_id = tests.uid('p5'))$$), '1/0',
  '[FR-014] a coach membership and no assignment');
select is(tests.ae69('admin_invite.confirmed', $$(e.after -> 'teamArchived')::text || '/' || coalesce(e.after ->> 'assignmentId', 'none')$$), 'true/none', '[§8] teamArchived true, no assignment id');
-- retired role at lookup, accept, confirm, reject, revoke
select is(tests.err_as('ana', tests.ci('ic7', 'm2', 'mgr69', 'f', null)), 'none', 'machinery: a mgr69 invite m2 on Fifth');
select is(tests.q_as('p6', $$select app.accept_admin_invite(tests.admin_token('m2'))$$), 'awaiting_confirmation', 'machinery: p6 accepts m2');
select is(tests.err($$select ops.retire_role('mgr69')$$), 'none', 'machinery: the operator retires mgr69 (m1 = mgrb is still pending, m2 awaits confirmation)');
select is(tests.q_as('p7', tests.lk('mgrb')), 'invalid/-/-/-/-/-/-/-', '[FR-006, §7.3] a pending invite of a retired role looks up as invalid');
select is(tests.err_as('p7', $$select app.accept_admin_invite(tests.admin_token('mgrb'))$$), 'SM007', '[FR-006, §7.3] and cannot be accepted (SM007)');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('m2'))$$), 'SM036', '[FR-006, §6.6] confirming an awaiting acceptance of a retired role: SM036');
select is(tests.err_as('ana', $$select app.reject_admin_acceptance(tests.admin_invite_id('m2'))$$), 'none', '[§6.6] rejecting it is allowed');
select is(tests.err_as('ana', $$select app.revoke_admin_invite(tests.admin_invite_id('mgrb'))$$), 'none', '[FR-006] a pending invite of a retired role can be revoked');
select is(tests.err_as('ana', tests.ci('ic8', 'm3', 'mgr69', 'f', null)), 'SM036', '[FR-006] and a new one cannot be made');
-- an admin invite is exactly 002's
select is(tests.q_as('zoe', $$select app.accept_admin_invite(tests.admin_token('p2'))$$), 'awaiting_confirmation', 'machinery: zoe accepts the admin invite made for "p2"');
select is(tests.err_as('ana', $$select app.confirm_admin_acceptance(tests.admin_invite_id('p2'))$$), 'none', '[FR-014, 002] confirming an admin invite is 002''s insert');
select is(tests.q($$select role || '/' || status::text from app.membership where adult_id = tests.uid('zoe') and organization_id = tests.org_id('Lions 069')$$), 'org_admin/active', '[002 FR-016] zoe is an admin');
select is(tests.q($$select count(*) from app.team_assignment where adult_id = tests.uid('zoe')$$), '0', '[FR-014] with no team assignment');

-- =========================================================================================================
-- C. assign_staff (§7.3)
-- =========================================================================================================
select is(tests.audit_delta_as('ana', tests.as69('s1', 'a', 'cal', 'coach', 'assistant')), '1/0/staff.assigned', '[FR-017, US2-2] an admin (cal) is assigned to Alpha as assistant: one entry');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('cal') and role = 'coach' and status = 'active'$$), '1', '[SI-19, FR-010] cal got a coach membership next to his admin one');
select is(tests.rep('ana', tests.as69('s1', 'a', 'cal', 'coach', 'assistant')), 'true', '[FR-022] the same assignment id again: replayed');
select is(tests.err_as('ben', tests.as69('s1', 'tg', 'ben', 'coach', 'assistant', 'Tigers 069')), 'SM009', '[§7.3] an id that belongs to another org''s assignment (SM009)');
select is(tests.err_as('ana', tests.as69(null, 'a', 'p3', 'coach', 'assistant')), 'SM009', '[§7.3] a null assignment id (SM009)');
select is(tests.err_as('ana', tests.as69('s2', 'tg', 'p3', 'coach', 'assistant')), 'SM023', '[Principle I] a team of another org (SM023)');
select is(tests.err_as('ana', tests.as69('s2', 'x', 'p3', 'coach', 'assistant')), 'SM030', '[§7.3] an archived team (SM030)');
select is(tests.err_as('ana', tests.as69('s2', 'r', 'p3', 'coach', 'assistant')), 'SM026', '[§7.3] a team of an archived season (SM026)');
select is(tests.err_as('ana', tests.as69('s2', 'x', 'p3', 'org_admin', null)), 'SM030', '[§7.3 order] an archived team and a wrong role: SM030 first');
select is(tests.err_as('ana', tests.as69('s2', 'tg', 'p3', 'org_admin', null)), 'SM023', '[§7.3 order] a foreign team and a wrong role: SM023 first (step 2 before step 5)');
select is(tests.err_as('ana', tests.as69('s2', 'a', 'p3', 'org_admin', null)), 'SM009', '[§7.3] an org-scoped role is not assigned to a team (SM009)');
select is(tests.err_as('ana', tests.as69('s2', 'f', 'p3', 'no_such', null)), 'SM009', '[§7.3] an unknown role (SM009)');
select is(tests.err_as('ana', tests.as69('s2', 'f', 'p3', 'ret69', null)), 'SM036', '[FR-006] a retired role (SM036)');
select is(tests.err_as('ana', tests.as69('s2', 'f', 'p3', 'coach', null)), 'SM009', '[§7.3] a coach with no position (SM009)');
select is(tests.err_as('ana', tests.as69('s2', 'f', 'p3', 'nop69', 'head')), 'SM009', '[§7.3] a position for a role that has none (SM009)');
select is(tests.err_detail_as('ana', tests.as69('s2', 'f', 'p8', 'coach', 'assistant')), 'SM023:adultId', '[§7.3] a person with no membership in the org: SM023, detail adultId');
select is(tests.err_detail_as('ana', tests.as69('s2', 'f', 'ben', 'coach', 'assistant')), 'SM023:adultId', '[Principle I] an admin of another org is not "staff of this org": SM023 adultId');
select is(tests.err_as('ana', tests.as69('s2', 'a', 'p1', 'coach', 'assistant')), 'SM037', '[§7.3] already on the team: SM037 already_on_team');
select is(tests.err_as('ana', tests.as69('s2', 'a', 'p3', 'coach', 'head')), 'SM035', '[FR-011, SC-007] a head on a team that has one: SM035');
select is(tests.err_as('ana', tests.as69('s2', 'd', 'cal', 'coach', 'head')), 'SM035', '[SC-007] ... also where the head was planted: SM035');
select is(tests.err_as('ana', tests.as69('s2', 'b', 'p3', 'coach', 'assistant')), 'SM034', '[FR-011] a 7th coach on Beta (6 open invites): SM034');
select is(tests.err_as('p1', tests.as69('s2', 'f', 'p3', 'coach', 'assistant')), 'SM001', '[FR-007] a coach cannot assign: SM001');
select is(tests.err_as('ana', tests.as69('s2', 'f', 'p3', 'coach', 'assistant')), 'none', '[FR-017] control: p3 (a coach already) is added to Fifth');
select is(tests.q($$select count(*) from app.membership where adult_id = tests.uid('p3') and role = 'coach'$$), '1', '[FR-010] p3 still has one coach membership');
select is(tests.audit_delta_as('ana', tests.as69('s3', 'f', 'cal', 'nop69', null)), '1/0/staff.assigned', '[FR-011] a role without positions is assigned with position null');

-- =========================================================================================================
-- D. set_staff_position and SC-007 (§7.3)
-- =========================================================================================================
-- Alpha: p1 head, cal assistant. Hotel: cal assistant, then archived.
select is(tests.err_as('ana', tests.as69('s4', 'h', 'cal', 'coach', 'assistant')), 'none', 'machinery: cal is assistant on Hotel');
select is(tests.err_as('ana', $$select app.archive_team(tests.org_id('Lions 069'), tests.uid('s69:team:h'), 1)$$), 'none', 'machinery: Hotel is archived');
select is(tests.err_as('ana', tests.sp69('cal', 'a', 'null', 'head', tests.aid69('p1', 'a'))), 'SM009', '[ADR 0014, §7.3] a null expected version (SM009)');
select is(tests.err_as('ana', tests.sp69('cal', 'a', '99', 'head', tests.aid69('p1', 'a'))), 'SM022', '[FR-022, §7.3] a stale version (SM022)');
select is(tests.err_as('ana', tests.sp69('cal', 'h', '99', 'head', null)), 'SM022', '[§7.3 order] a stale version on an archived team: SM022 before SM030');
select is(tests.err_as('ana', tests.sp69('cal', 'h', tests.av69('cal', 'h'), 'head', null)), 'SM030', '[FR-011, §7.3] the right version on an archived team: SM030');
select is(tests.err_as('ana', tests.sp69('cal', 'a', tests.av69('cal', 'a'), null, null)), 'SM009', '[§7.3] a null position (SM009)');
select is(tests.err_as('ana', format('select app.set_staff_position(tests.org_id(''Lions 069''), gen_random_uuid(), 1, ''head'', null)')), 'SM023', '[§7.3] an unknown assignment (SM023)');
select is(tests.err_as('ben', tests.sp69('cal', 'a', tests.av69('cal', 'a'), 'head', null, 'Tigers 069')), 'SM023', '[Principle I, §7.3] another org''s assignment with the caller''s org: SM023');
select is(tests.err_as('ana', tests.sp69('cal', 'f', tests.av69('cal', 'f'), 'head', null)), 'SM009', '[§7.3] a role without positions cannot be given one (SM009)');
select is(tests.err_as('p1', tests.sp69('cal', 'a', tests.av69('cal', 'a'), 'head', tests.aid69('p1', 'a'))), 'SM001', '[FR-007] a coach cannot change positions: SM001');
select is(tests.audit_delta_as('ana', tests.sp69('cal', 'a', tests.av69('cal', 'a'), 'assistant', null)), '0/0/-', '[§7.3] the same position: nothing written');
select is(tests.q_as('ana', tests.sp69('cal', 'a', tests.av69('cal', 'a'), 'assistant', null)), tests.q('select ' || tests.av69('cal', 'a')), '[§7.3] ... and the current version is returned');
create temp table tv69 as select tests.tver('Alpha') as team_v,
  tests.q('select version from app.team_assignment where adult_id = tests.uid(''cal'') and team_id = tests.uid(''s69:team:a'') and status = ''active''') as cal_v;
grant select on tv69 to public;
select is(tests.q_as('ana', tests.sp69('cal', 'a', tests.av69('cal', 'a'), 'head', tests.aid69('p1', 'a'))), (select (case when cal_v ~ '^[0-9]+$' then (cal_v::int + 1)::text else cal_v end) from tv69), '[§7.3, ADR 0014] making cal head swaps with p1 in one change and returns his version after (+1)');
select is(tests.q($$select (select position::text from app.team_assignment where adult_id = tests.uid('cal') and team_id = tests.uid('s69:team:a') and status = 'active') || '/'
                       || (select position::text from app.team_assignment where adult_id = tests.uid('p1') and team_id = tests.uid('s69:team:a') and status = 'active')$$), 'head/assistant',
  '[FR-017, US2-4] cal is head and p1 an assistant');
select is(tests.tver('Alpha'), (select team_v from tv69), '[§6.4, ADR 0014] the team''s own version did not change');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('s69:team:a') and status = 'active' and position = 'head'$$), '1', '[SC-007] exactly one head');
-- the loser of a race: a second admin acts on what he saw BEFORE the swap (p1 was head)
select is(tests.err_detail_as('cal', tests.sp69('p1', 'a', tests.av69('p1', 'a'), 'head', tests.aid69('p1', 'a'))), 'SM022:head',
  '[SC-007, FR-022, §7.3] a second "make p1 head" that still expects p1 as head is stale: SM022, detail head');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('s69:team:a') and status = 'active' and position = 'head'$$), '1', '[SC-007] still exactly one head after the refused call');
select is(tests.err_as('cal', tests.sp69('p1', 'a', tests.av69('p1', 'a'), 'head', tests.aid69('cal', 'a'))), 'none', '[§7.3] with the right expected head the swap back works');
select is(tests.err_as('ana', tests.sp69('p1', 'a', tests.av69('p1', 'a'), 'assistant', 'gen_random_uuid()')), 'none', '[§7.3] a demotion ignores p_expected_head');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('s69:team:a') and status = 'active' and position = 'head'$$), '0', '[§7.3] a team may have no head');
select is(tests.err_as('ana', tests.sp69('cal', 'a', tests.av69('cal', 'a'), 'head', null)), 'none', '[§7.3] making someone head when nobody is: no swap, expected head null matches');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('s69:team:a') and status = 'active' and position = 'head'$$), '1', '[SC-007] exactly one head (cal)');
select is(tests.err_as('ana', tests.as69('s5', 'a', 'p3', 'coach', 'head')), 'SM035', '[SC-007] assign_staff head after another head: SM035');

-- =========================================================================================================
-- E. unassign_staff, step_down, remove_staff
-- =========================================================================================================
select is(tests.err_as('ana', format('select app.unassign_staff(tests.org_id(''Lions 069''), %s, null)', tests.aid69('p2', 'c'))), 'SM009', '[ADR 0014] unassign with a null version (SM009)');
select is(tests.err_as('ana', format('select app.unassign_staff(tests.org_id(''Lions 069''), %s, 99)', tests.aid69('p2', 'c'))), 'SM022', '[FR-022] a stale version (SM022)');
select is(tests.err_as('ana', format('select app.unassign_staff(tests.org_id(''Lions 069''), %s, %s)', tests.aid69('cal', 'h'), tests.av69('cal', 'h'))), 'SM030', '[§7.3] an archived team (SM030)');
select is(tests.err_as('p1', format('select app.unassign_staff(tests.org_id(''Lions 069''), %s, %s)', tests.aid69('p2', 'c'), tests.av69('p2', 'c'))), 'SM001', '[FR-007] a coach cannot unassign: SM001');
select is(tests.err_as('ana', format('select app.unassign_staff(tests.org_id(''Lions 069''), %s, %s)', tests.aid69('p2', 'c'), tests.av69('p2', 'c'))), 'none', '[FR-017] unassign p2 from Gamma');
select is(tests.q($$select status::text || '/' || ended_reason::text || '/' || (ended_by_adult_id = tests.uid('ana'))::text || '/' || (ended_at is not null)::text from app.team_assignment where adult_id = tests.uid('p2') and team_id = tests.uid('s69:team:c')$$),
  'ended/removed/true/true', '[FR-011] the row is ended: removed, by ana, with a time');
select is(tests.q($$select status::text from app.membership where adult_id = tests.uid('p2') and role = 'coach'$$), 'active', '[FR-017] the coach membership stays');
select is(tests.err_as('ana', format('select app.unassign_staff(tests.org_id(''Lions 069''), %s, 2)', tests.aid69('p2', 'c', 'ended'))), 'SM023', '[§7.3] unassigning an ended row: SM023');
-- step down
select is(tests.err_as('p2', format('select app.step_down(%s, 1)', tests.aid69('p1', 'c'))), 'SM001', '[FR-018, §7.3] stepping down from someone else''s assignment: SM001');
select is(tests.err_as('p1', format('select app.step_down(%s, 99)', tests.aid69('p1', 'c'))), 'SM022', '[FR-022] a stale version (SM022)');
select is(tests.audit_delta_as('p1', format('select app.step_down(%s, %s)', tests.aid69('p1', 'c'), tests.av69('p1', 'c'))), '1/0/staff.stepped_down', '[FR-018] p1 steps down from Gamma');
select is(tests.q($$select status::text || '/' || ended_reason::text || '/' || (ended_by_adult_id = tests.uid('p1'))::text from app.team_assignment where adult_id = tests.uid('p1') and team_id = tests.uid('s69:team:c')$$),
  'ended/stepped_down/true', '[FR-018, FR-011] ended as stepped_down by herself');
select is(tests.q($$select status::text from app.membership where adult_id = tests.uid('p1') and role = 'coach'$$), 'active', '[FR-018] the membership stays');
select is(tests.err_as('p1', format('select app.step_down(%s, 2)', tests.aid69('p1', 'c', 'ended'))), 'SM001', '[§7.3] stepping down twice: SM001');
select is(tests.err_as('ana', $$select app.archive_team(tests.org_id('Lions 069'), tests.uid('s69:team:d'), (select version from app.team where id = tests.uid('s69:team:d')))$$), 'none', 'machinery: Delta is archived');
-- the id and version are read as the owner: p4's own RLS no longer shows an assignment of an archived team (§5 my_team_ids_with)
select is(tests.err_as('p4', format('select app.step_down(%L::uuid, %s)', tests.q('select ' || tests.aid69('p4', 'd')), tests.q('select ' || tests.av69('p4', 'd')))), 'SM030', '[§7.3] stepping down from an archived team: SM030');
-- remove_staff
select is(tests.err_as('ana', format('select app.remove_staff(tests.org_id(''Lions 069''), %s, null)', tests.mid69('cal', 'coach'))), 'SM009', '[§7.3] a null expected set (SM009)');
select is(tests.err_as('ana', format('select app.remove_staff(tests.org_id(''Lions 069''), %s, array[]::uuid[])', tests.mid69('cal', 'coach'))), 'SM022', '[FR-022, §7.3, 007 T057] a set that misses one of his VISIBLE assignments (Alpha; Hotel is archived, so it is not compared) (SM022)');
select is(tests.err_as('ana', format('select app.remove_staff(tests.org_id(''Lions 069''), %s, array[]::uuid[])', tests.mid69('cal', 'org_admin'))), 'SM015', '[FR-017, §7.3] remove_staff on an admin membership: SM015 not_eligible_target');
select is(tests.err_as('ana', format('select app.remove_staff(tests.org_id(''Lions 069''), gen_random_uuid(), array[]::uuid[])')), 'SM023', '[§7.3] an unknown membership (SM023)');
select is(tests.err_as('ben', format('select app.remove_staff(tests.org_id(''Tigers 069''), %s, array[]::uuid[])', tests.mid69('cal', 'coach'))), 'SM023', '[Principle I] another org''s membership with the caller''s org: SM023');
select is(tests.err_as('p1', format('select app.remove_staff(tests.org_id(''Lions 069''), %s, array[]::uuid[])', tests.mid69('p2', 'coach'))), 'SM001', '[FR-007] a coach cannot remove staff: SM001');
select is(tests.err_as('ana', format('select app.remove_admin(%s)', tests.mid69('p2', 'coach'))), 'SM015', '[§7.2, spec Edge Cases] remove_admin on a coach membership: SM015');
select is(tests.err_as('ana', format('select app.remove_staff(tests.org_id(''Lions 069''), %s, array[%s])', tests.mid69('cal', 'coach'), tests.aid69('cal', 'a'))), 'none',
  '[FR-017, 007 T057] only the visible assignments (Alpha) are compared; Hotel is archived and is ended too (left_staff)');
select is(tests.q($$select string_agg(status::text || ':' || ended_reason::text, ',' order by team_id) from app.team_assignment a where adult_id = tests.uid('cal') and role_key = 'coach'$$),
  (select string_agg('ended:left_staff', ',') from generate_series(1, 2)), '[FR-017, §6.3] both assignments ended as left_staff');
select is(tests.q($$select status::text from app.membership where adult_id = tests.uid('cal') and role = 'coach'$$), 'removed', '[FR-017] the coach membership ended');
select is(tests.q($$select status::text from app.membership where adult_id = tests.uid('cal') and role = 'org_admin'$$), 'active', '[FR-010, spec Edge Cases] Marcus: his admin membership is untouched');
select is(tests.err_as('cal', tests.ci('ic9', 'cal_inv', 'coach', 'f', 'assistant')), 'none', '[FR-010] and he still acts as an admin');
select is(tests.q($$select status::text from app.team_assignment where adult_id = tests.uid('cal') and role_key = 'nop69'$$), 'active', '[FR-017] his other role (nop69) is another membership: untouched by removing the coach one');

-- =========================================================================================================
-- F. delete_team (§7.3, FR-017, spec Edge Cases)
-- =========================================================================================================
select is(tests.err_as('ana', tests.ci('ic10', 'ik', 'coach', 'k', 'assistant')), 'none', 'machinery: Kilo has one pending coach invite');
select is(tests.err_detail_as('ana', $$select app.delete_team(tests.org_id('Lions 069'), tests.uid('s69:team:k'), (select version from app.team where id = tests.uid('s69:team:k')))$$), 'SM032:1', '[FR-017, Edge Cases, §7.3] deleting a team with an open invite: SM032, detail 1');
select is(tests.err_detail_as('ana', $$select app.delete_team(tests.org_id('Lions 069'), tests.uid('s69:team:a'), (select version from app.team where id = tests.uid('s69:team:a')))$$), 'SM032:1',
  '[§7.3] with an active assignment the count is active assignments plus open invites: Alpha has p1 only (cal was removed from staff)');
select is(tests.err_as('ana', $$select app.delete_team(tests.org_id('Lions 069'), tests.uid('s69:team:c'), 99)$$), 'SM022', '[§7.3] 005''s rules come first: a stale version (SM022)');
select is(tests.audit_delta_as('ana', $$select app.delete_team(tests.org_id('Lions 069'), tests.uid('s69:team:c'), (select version from app.team where id = tests.uid('s69:team:c')))$$), '1/0/team.deleted',
  '[§7.3] a team with only ended rows is deleted, with one team.deleted entry');
select is(tests.q($$select count(*) from app.team_assignment where team_id = tests.uid('s69:team:c')$$), '0', '[§7.3, research R12] ... and its ended assignment rows went with it');
select is(tests.ae69('team.deleted', $$(e.before ->> 'endedStaffCount')$$), '2', '[§8] team.deleted before gains endedStaffCount (p1 stepped down, p2 removed)');
select is(tests.q($$select count(*) from app.admin_invite where invitee_name in ('p1_c', 'p2_c') and team_id is null$$), '2', '[research R12] closed invites to the deleted team keep their row with team_id null');

-- ---- review S2: nobody confirms or rejects their own acceptance, also with staff.manage (002 FR-016) -------------------------------
select is(tests.rep('ana', tests.ci('is2', 'cal_self', 'coach', 'k', 'assistant')), 'false', 'machinery S2: ana invites cal (an admin) to coach Kappa');
select is(tests.q_as('cal', $$select app.accept_admin_invite(tests.admin_token('cal_self'))$$), 'awaiting_confirmation', 'machinery S2: cal accepts a coach invite');
select is(tests.err_as('cal', 'select app.confirm_admin_acceptance(tests.admin_invite_id(''cal_self''))'), 'SM001', '[review S2, 002 FR-016] an admin who accepted a coach invite cannot confirm it: SM001');
select is(tests.err_as('cal', 'select app.reject_admin_acceptance(tests.admin_invite_id(''cal_self''))'), 'SM001', '[review S2] ... nor reject it');
select is(tests.err($$update app.admin_invite set status = 'confirmed', decided_by_adult_id = tests.uid('cal') where id = tests.admin_invite_id('cal_self')$$), 'SM001',
  '[review S2] the transition trigger refuses it too (a direct write)');
select is(tests.q('select status::text from app.admin_invite where id = tests.admin_invite_id(''cal_self'')'), 'awaiting_confirmation', '[review S2] still awaiting confirmation');
select is(tests.err_as('ana', 'select app.confirm_admin_acceptance(tests.admin_invite_id(''cal_self''))'), 'none', '[review S2] another admin confirms it');
select is(tests.q('select count(*) from app.team_assignment where adult_id = tests.uid(''cal'') and status = ''active'' and team_id = ' || tests.t69('k')), '1', '[review S2] and cal is then on Kappa');

-- ---- review P5d / P6 -----------------------------------------------------------------------------------------------------------------
select is(tests.q('select app.default_invite_role()'), 'org_admin', '[review P5d] the implicit invite role is resolved from role data: the invitable, live, org-scoped role holding staff.manage');
select is(tests.q($$select app.role_snapshot('coach')::text$$), '{"key": "coach", "label": "Coach", "scope": "team", "isAdmin": false, "hasPositions": true}', '[review P6] the role snapshot freezes scope, isAdmin and hasPositions with the label');

select * from finish();
rollback;
