-- 077_league_scope_guards.sql  (008b T008, tests-first; FR-007, FR-008, FR-013, FR-014, FR-016, FR-017; feature skill step 5b; data-model §6)
-- The live functions that branch on role scope, permission area or role identity: one check per "must change" row and per "refuse a league
-- role" row, and the safe set. World: tests.seed_world() + tests.seed_leagues() (00002_league_helpers.sql). State-destroying sections (lockout,
-- reset) come last because they end sessions and remove factors.
-- Assumed error codes (data-model §2.3, §3.4 and the 002/006 pattern; the DB lane confirms or tells the tester): a scope refusal is SM009 with detail
-- role_scope; an unknown or foreign id is SM001; a token no table holds is SM007 on accept.
begin;
select plan(88);

select tests.seed_world_or_diag();
select tests.seed_leagues_or_diag();

-- runs p_sql, forces deferred constraints, ALWAYS rolls the statement back; returns the SQLSTATE or 'none' (as 024's t24)
create function tests.t77(p_sql text) returns text language plpgsql as $f$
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

create function tests.dr77(p_key text, p_mfa boolean, p_scope text, p_perms text) returns text language sql as $f$
  select format('select ops.define_role(%L, %L, %L, %L, %s, %L::app.role_scope, true, null, null, 50::smallint, %L::app.permission_key[])',
                p_key, 'Label ' || p_key, 'Labels ' || p_key, 'Description of ' || p_key, p_mfa::text, p_scope, p_perms)
$f$;

-- a league-scoped role held only by an invite, then asked to change scope
create function tests.t77_invite_scope() returns text language plpgsql as $f$
declare v text := 'not run';
begin
  begin
    perform ops.define_role('lr77', 'LR 77', 'LRs 77', 'd', true, 'league'::app.role_scope, true, null, null, 50::smallint, '{}'::app.permission_key[]);
    insert into app.league_invite (league_id, role, inviter_kind, invitee_name, token_hash) values (tests.league_id('HCYFL'), 'lr77', 'operator', 'Q 77', tests.league_admin_token('q77'));
    v := tests.err(tests.dr77('lr77', true, 'org', '{}'));
    raise exception 'rollback' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then v := 'setup:' || sqlstate; end if;
  end;
  return v;
end $f$;

select is(tests.q($$select count(*) from app.league_membership where status = 'active'$$), '4', 'premise: the league world exists (carla, dana, otto, pia hold league roles), so the "nothing" checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- A. MUST CHANGE: app.assert_role_definitions, the permission CHECKs, the role pin (FR-017)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t77(tests.dr77('lr_ok', true, 'league', '{league.read,league_admins.read}')), 'none', '[FR-017] control: a league role needs MFA and holds league permissions: accepted');
select is(tests.t77(tests.dr77('lr_none', true, 'league', '{}')), 'none', '[FR-017] control: a league role holding nothing is accepted');
select is(tests.t77(tests.dr77('xo', true, 'org', '{league.read}')), 'SM031', '[FR-017, data-model §2.1] an org-scoped role holding a league permission is refused at commit (SM031)');
select is(tests.t77(tests.dr77('xt', true, 'team', '{league_activity.read}')), 'SM031', '[FR-017] a team-scoped role holding a league permission is refused (SM031)');
select is(tests.t77(tests.dr77('xl1', true, 'league', '{staff.read}')), 'SM031', '[FR-017] a league-scoped role holding an org permission (admin area) is refused (SM031)');
select is(tests.t77(tests.dr77('xl2', true, 'league', '{own_teams.read}')), 'SM031', '[FR-017] ... and a teams-area permission (SM031)');
select is(tests.t77(tests.dr77('xl3', true, 'league', '{league.read,season_setup.read}')), 'SM031', '[FR-017] ... one org permission among league ones is enough to refuse');
select is(tests.t77(tests.dr77('xn', false, 'league', '{league.read}')), 'SM031', '[FR-017] a league role without the second step holding a league permission is refused (SM031)');
select is(tests.err($$update app.role set needs_mfa = false where key = 'league_admin'$$), '23514', '[FR-017] the league admin role is pinned to need the second step (role_mfa_named_pin, 23514)');
select is(tests.err($$update app.permission set needs_mfa = false where key = 'league.read'$$), '23514', '[FR-017] a league permission must need the second step (permission_admin_area_needs_mfa, 23514)');
select is(tests.err($$update app.permission set area = 'bogus' where key = 'league.read'$$), '23514', '[FR-017] the permission area is a closed list (permission_area_check, 23514)');
select is(tests.q($$select r.scope::text || '/' || r.needs_mfa::text || '/' || r.invitable::text || '/' || r.label || '/' || r.sort_order::text from app.role r where r.key = 'league_admin'$$), 'league/true/true/League admin/30',
  '[FR-017, research R9] the role row: league scope, needs the second step, invitable, label "League admin", sort 30');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'league_admin'$$), tests.srt('league.read', 'league_admins.read', 'league_activity.read'),
  '[FR-017] it holds exactly the three league permissions');
select is(tests.q($$select count(*) from app.permission where area = 'league' and needs_mfa$$) || '/' || tests.q($$select count(*) from app.permission where area = 'league'$$), '3/3', '[FR-017] three league-area permissions, every one needing the second step');
select is(tests.q($$select count(*) from audit.entry where action = 'role.defined' and after ->> 'key' = 'league_admin'$$), '1', '[Principle IV] defining the role wrote one role.defined entry');

-- ---------------------------------------------------------------------------------------------------------
-- B. MUST CHANGE: app.enforce_role_open on all five role-holding tables (scope check)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_detail($$insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Chargers'), tests.uid('olga'), 'league_admin')$$), 'SM009:role_scope',
  '[FR-017, data-model §2.3] a league role cannot be written into an org membership (SM009, detail role_scope)');
select is(tests.err_detail($$insert into app.admin_invite (organization_id, role, inviter_kind, invitee_name, token_hash) values (tests.org_id('Chargers'), 'league_admin', 'operator', 'Q', tests.admin_token('q77'))$$), 'SM009:role_scope',
  '[FR-017] ... nor into an org admin invite');
select is(tests.err($$insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, created_by_adult_id, updated_by_adult_id)
                      select organization_id, team_id, membership_id, adult_id, 'league_admin', created_by_adult_id, updated_by_adult_id from app.team_assignment limit 1$$), 'SM009',
  '[FR-017] ... nor into a team assignment');
select is(tests.err_detail($$insert into app.league_membership (league_id, adult_id, role) values (tests.league_id('HCYFL'), tests.uid('hal'), 'org_admin')$$), 'SM009:role_scope', '[FR-017] an org role cannot be written into a league membership (SM009)');
select is(tests.err_detail($$insert into app.league_membership (league_id, adult_id, role) values (tests.league_id('HCYFL'), tests.uid('hal'), 'coach')$$), 'SM009:role_scope', '[FR-017] ... nor a team role');
select is(tests.err_detail($$insert into app.league_invite (league_id, role, inviter_kind, invitee_name, token_hash) values (tests.league_id('HCYFL'), 'org_admin', 'operator', 'Q', tests.league_admin_token('q77'))$$), 'SM009:role_scope',
  '[FR-017] ... nor into a league invite');
-- the controls roll back (tests.t77): a kept row would make hal a league admin and olga a coach for every later check of this file
select is(tests.t77($$insert into app.league_membership (league_id, adult_id, role) values (tests.league_id('HCYFL'), tests.uid('hal'), 'league_admin')$$), 'none', '[FR-017] control: the league role into a league membership passes the scope check');
select is(tests.t77($$insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Chargers'), tests.uid('olga'), 'coach')$$), 'none', '[FR-017] control: an org-side role into an org membership still passes');

-- ---------------------------------------------------------------------------------------------------------
-- C. REFUSE A LEAGUE ROLE: the admin-invite family and the staff commands (bodies unchanged)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), null::uuid, 'Q Quinn', 'email'::app.contact_kind, 'q@invite.example.test', tests.admin_token('q77'), 'league_admin', null::uuid, null::app.team_position)$$), 'SM009',
  '[FR-017, §6 refuse] app.create_admin_invite: an org admin cannot invite someone to a league role (the scope trigger refuses)');
select is(tests.q($$select count(*) from app.admin_invite where invitee_name = 'Q Quinn'$$), '0', '[§6] ... and nothing was written');
select is(tests.q_as('glenn', $$select state from app.lookup_admin_invite(tests.league_admin_token('glenn'))$$), 'invalid',
  '[FR-017, §6 refuse] app.lookup_admin_invite never sees a league invite: "invalid"');
select is(tests.err_as('glenn', $$select app.accept_admin_invite(tests.league_admin_token('glenn'))$$), 'SM007', '[§6 refuse] app.accept_admin_invite: a league token is no org invite (SM007)');
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.league_invite_id('glenn'))$$), 'SM001', '[§6 refuse] app.confirm_admin_acceptance: a league invite id names nothing (SM001)');
select is(tests.err_as('hal', $$select app.assign_staff(tests.org_id('Chargers'), gen_random_uuid(), tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), tests.uid('olga'), 'league_admin', 'assistant')$$), 'SM009',
  '[§6 refuse] app.assign_staff / enforce_assignment_rules: a league role is no team role (SM009)');
select is(tests.q($$select count(*) from app.membership m join app.role r on r.key = m.role where r.scope = 'league'$$) || '/' || tests.q($$select count(*) from app.admin_invite i join app.role r on r.key = i.role where r.scope = 'league'$$)
          || '/' || tests.q($$select count(*) from app.team_assignment a join app.role r on r.key = a.role_key where r.scope = 'league'$$), '0/0/0',
  '[FR-016, §6] after the whole seed, no org membership, org admin invite or team assignment holds a league role');
select is(tests.q($$select count(*) from app.league_membership m join app.role r on r.key = m.role where r.scope <> 'league'$$) || '/' || tests.q($$select count(*) from app.league_invite i join app.role r on r.key = i.role where r.scope <> 'league'$$), '0/0',
  '[FR-017] ... and no league membership or invite holds an org or team role');

-- ops side: a new org, so the operator's first-admin invite picks its role from data
select tests.err($$select ops.create_league('League 077')$$);
select tests.err($$select ops.create_org(tests.league_id('League 077'), 'Org 077')$$);
select tests.err($$select ops.create_org(null, 'Org 077b')$$);
select tests.err($$select ops.create_admin_invite(tests.org_id('Org 077b'), 'First 077', 'email', 'f77@invite.example.test', tests.admin_token('first77'))$$);
select is(tests.q($$select i.role from app.admin_invite i where i.invitee_name = 'First 077'$$), 'org_admin',
  '[§6 refuse] ops.create_admin_invite still invites an org admin (default_invite_role filters scope = org), never the league role');
select is(tests.q($$select app.default_invite_role()$$) || '/' || tests.q($$select app.default_league_invite_role()$$), 'org_admin/league_admin',
  '[§6, data-model §3.3] the org default is unchanged; the league default is the first live invitable league role holding league_admins.read');
select is(tests.err_as('hal', $$select app.default_league_invite_role()$$) || '/' || tests.err_as('api_service', $$select app.default_league_invite_role()$$) || '/' || tests.err_as('dana', $$select app.default_league_invite_role()$$),
  '42501/42501/42501', '[data-model §3.3] app.default_league_invite_role is granted to no app role');

-- ---------------------------------------------------------------------------------------------------------
-- D. MUST CHANGE: the operator's audit writers name their leagues (FR-013)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select (e.league_ids = array[e.league_id])::text from audit.entry e where e.action = 'league.created' and e.league_id = tests.league_id('League 077')$$), 'true', '[FR-013, §3.3] ops.create_league: league_ids = [the new league]');
select is(tests.q($$select (e.league_ids = array[tests.league_id('League 077')])::text from audit.entry e where e.action = 'org.created' and e.after ->> 'name' = 'Org 077'$$), 'true', '[FR-012, §3.3] ops.create_org with a league: league_ids = [that league]');
select is(tests.q($$select (e.league_ids is null)::text from audit.entry e where e.action = 'org.created' and e.after ->> 'name' = 'Org 077b'$$), 'true', '[FR-012, §3.3] ops.create_org with no league: league_ids null (never an empty array)');
select is(tests.err($$select ops.rename_league(tests.league_id('League 077'), 'League 077 renamed')$$), 'none', 'fixture step: rename the new league');
select is(tests.q($$select (e.league_ids = array[tests.league_id('League 077 renamed')])::text || '/' || (e.organization_ids = array[tests.org_id('Org 077')])::text from audit.entry e where e.action = 'league.renamed' and e.league_id = tests.league_id('League 077 renamed')$$),
  'true/true', '[FR-012, §3.3] ops.rename_league: league_ids = [the league]; organization_ids = its member orgs at rename (as today)');
select is(tests.err($$select ops.set_org_league(tests.org_id('Org 077'), tests.league_id('League 077 renamed'), tests.league_id('Hill Country'))$$), 'none', 'fixture step: move the new org to Hill Country');
select is(tests.q($$select (e.league_ids @> array[tests.league_id('League 077 renamed'), tests.league_id('Hill Country')] and cardinality(e.league_ids) = 2)::text
                      from audit.entry e where e.action = 'org.league_changed' and e.organization_ids = array[tests.org_id('Org 077')]$$), 'true',
  '[FR-012, §3.3] ops.set_org_league: league_ids = both leagues of the move');
select is(tests.err($$select ops.set_org_league(tests.org_id('Org 077b'), null, tests.league_id('Hill Country'))$$), 'none', 'fixture step: a standalone org joins Hill Country');
select is(tests.q($$select (e.league_ids = array[tests.league_id('Hill Country')])::text from audit.entry e where e.action = 'org.league_changed' and e.organization_ids = array[tests.org_id('Org 077b')]$$), 'true',
  '[FR-012, §3.3] ... league_ids drops the null side: [Hill Country]');
select is(tests.q($$select pg_get_function_arguments('app.write_org_audit'::regproc)$$),
  'p_action text, p_actor_kind text, p_actor uuid, p_org_ids uuid[], p_league uuid DEFAULT NULL::uuid, p_subject uuid DEFAULT NULL::uuid, p_membership uuid DEFAULT NULL::uuid, p_invite uuid DEFAULT NULL::uuid, p_before jsonb DEFAULT NULL::jsonb, p_after jsonb DEFAULT NULL::jsonb, p_sens_before jsonb DEFAULT NULL::jsonb, p_sens_after jsonb DEFAULT NULL::jsonb, p_league_ids uuid[] DEFAULT NULL::uuid[]',
  '[§3.1, §6 must change] app.write_org_audit has one trailing parameter p_league_ids uuid[] default null, and is the only function of its name (a stale overload would make ::regproc ambiguous)');

-- ---------------------------------------------------------------------------------------------------------
-- E. MUST CHANGE: the Admin area ids, my_mfa_status, the enrollment (FR-007, FR-008)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('carla', $$select l.name from app.league l where l.id in (select authz.my_admin_area_league_ids_mfa())$$) || '/'
          || tests.qrows_as('carla_stale', $$select l.name from app.league l where l.id in (select authz.my_admin_area_league_ids_mfa())$$) || '/'
          || tests.qrows_as('otto', $$select l.name from app.league l where l.id in (select authz.my_admin_area_league_ids_mfa())$$) || '/'
          || tests.qrows_as('pia', $$select l.name from app.league l where l.id in (select authz.my_admin_area_league_ids_mfa())$$) || '/'
          || tests.qrows_as('hal', $$select l.name from app.league l where l.id in (select authz.my_admin_area_league_ids_mfa())$$) || '/'
          || tests.qrows_as('glenn', $$select l.name from app.league l where l.id in (select authz.my_admin_area_league_ids_mfa())$$),
  'HCYFL/<none>/Hill Country/Hill Country/HCYFL/<none>',
  '[§2.6] authz.my_admin_area_league_ids_mfa = leagues of my fresh admin orgs (hal: HCYFL, as today) plus leagues where I hold league.read fresh (carla, otto, pia); stale and invite-only: none');
select is(tests.qrows_as('carla_stale', $$select authz.my_league_area_ids()$$) || '/' || tests.qrows_as('glenn', $$select authz.my_league_area_ids()$$) || '/' || tests.qrows_as('hal', $$select authz.my_league_area_ids()$$) || '/'
          || tests.qrows_as('dana', $$select authz.my_league_area_ids()$$) || '/' || tests.qrows_as('olga', $$select authz.my_league_area_ids()$$),
  tests.league_id('HCYFL')::text || '/<none>/<none>/' || tests.league_id('HCYFL')::text || '/<none>',
  '[FR-007, §2.6] authz.my_league_area_ids (Admin tab, no check needed): carla on a stale session and dana: HCYFL; an invitee, an org-only admin and a stranger: none');
select is(tests.q($$select pg_get_function_result('app.my_mfa_status()'::regprocedure)$$),
  'TABLE(admin_org_count integer, factor_kind app.mfa_kind, check_fresh boolean, check_expires_at timestamp with time zone, locked_until timestamp with time zone, admin_league_count integer)',
  '[FR-008, §3.2] my_mfa_status gains a last column admin_league_count');
select is(tests.q_as('carla', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' ' || tests.q_as('otto', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' '
          || tests.q_as('pia', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' ' || tests.q_as('dana', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' '
          || tests.q_as('hal', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' ' || tests.q_as('ida', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' '
          || tests.q_as('glenn', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$) || ' ' || tests.q_as('olga', $$select admin_org_count || '/' || admin_league_count from app.my_mfa_status()$$),
  '0/1 0/1 1/1 1/1 1/0 2/0 0/0 0/0', '[FR-008, §3.2] admin_org_count / admin_league_count: carla 0/1, otto 0/1, pia 1/1, dana 1/1, hal 1/0, ida 2/0 (Chargers, Rams), an invitee and a stranger 0/0');
select is(tests.q($$select count(*) from app.mfa_factor where adult_id in (tests.uid('carla'), tests.uid('otto')) and status = 'active'$$), '2',
  '[FR-008, US1-AS4] a league-only admin could set up the second step (carla and otto each hold an active factor: mfa_record_enrollment accepted them)');
select is(tests.err($$select tests.enroll_mfa('olga')$$) || '/' || tests.err($$select tests.enroll_mfa('glenn')$$), 'SM019/SM019',
  '[FR-008, §3.2] mfa_record_enrollment still refuses someone with neither an org nor a league role (SM019): a stranger, and an invitee who has not accepted');
select is(tests.q($$select coalesce((e.league_ids = array[tests.league_id('HCYFL')])::text, 'null') || '/' || coalesce(cardinality(e.organization_ids), 0)::text
                      from audit.entry e where e.action = 'admin.mfa_enrolled' and e.subject_adult_id = tests.uid('carla')$$), 'true/0',
  '[FR-013, §3.2] carla''s enrollment entry names her league and no org');
select is(tests.q($$select (e.league_ids is null)::text || '/' || (e.organization_ids = array[tests.org_id('Wimberley')])::text from audit.entry e where e.action = 'admin.mfa_enrolled' and e.subject_adult_id = tests.uid('pia')$$), 'true/true',
  '[FR-013] pia enrolled before she held a league role: her entry names Wimberley and no league (no league_ids on an entry about no league)');

-- ---------------------------------------------------------------------------------------------------------
-- F. MUST CHANGE: ops.define_role looks in the league tables before changing a scope
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.dr77('league_admin', true, 'org', '{}')), 'SM009', '[§3.3, ops.define_role] the scope of a role held in a league membership cannot change (SM009)');
select is(tests.t77_invite_scope(), 'SM009', '[§3.3] ... nor the scope of a role held only by a league invite (SM009)');

-- ---------------------------------------------------------------------------------------------------------
-- G. SAFE SET, as carla (league-only, fresh): every org authz function returns nothing, the org-role functions are unchanged
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('carla', $$select count(*) from (select authz.my_admin_area_org_ids() union all select authz.my_admin_area_org_ids_mfa() union all select authz.my_staff_adult_ids()
                                union all select authz.my_mfa_managed_adult_ids() union all select authz.my_team_ids_with('own_teams.read')) t$$), '0',
  '[FR-016, §6 safe] carla: my_admin_area_org_ids(_mfa), my_staff_adult_ids, my_mfa_managed_adult_ids and my_team_ids_with are empty');
select is(tests.q_as('carla', $$select count(*) from app.permission p, lateral (select authz.my_org_ids_with(p.key) union all select authz.my_org_ids_holding(p.key)) t$$), '0',
  '[FR-016, §6 safe] carla: my_org_ids_with and my_org_ids_holding are empty for EVERY permission key (a league permission opens no org)');
select is(tests.q_as('carla', $$select count(*) filter (where authz.has_permission(o, p.key) or authz.holds_permission(o, p.key))
                                  from app.permission p, unnest(array[tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'), tests.org_id('Wimberley')]) o$$), '0',
  '[FR-016, §6 safe] carla: has_permission and holds_permission are false for every permission in every org');
select is(tests.q_as('carla', $$select count(*) from app.my_coached_teams()$$) || '/' || tests.q_as('carla', $$select count(*) from app.my_team_people(tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'))$$), '0/ERROR:SM001',
  '[§6 safe] carla: my_coached_teams() is empty and my_team_people(<a Chargers team>) refuses her as it refuses any stranger (SM001: unchanged; it names no team of hers)');
select is(tests.q($$select app.role_is_admin('league_admin')::text || '/' || app.role_is_admin('org_admin')::text || '/' || app.role_requires_mfa('league_admin')::text$$), 'false/true/true',
  '[§6 safe] role_is_admin is false for the league admin (it holds no staff.manage), true for the org admin; role_requires_mfa is true for both');
select is(tests.q_as('carla', $$select authz.has_league_permission(tests.league_id('HCYFL'), 'league.read')::text || '/' || authz.has_league_permission(tests.league_id('Hill Country'), 'league.read')::text || '/'
                               || authz.has_league_permission(null, 'league.read')::text || '/' || authz.has_league_permission(gen_random_uuid(), 'league.read')::text$$), 'true/false/false/false',
  '[§2.6] has_league_permission is true for her league, false (never null) for another league, null and an unknown id');
select is(tests.q_as('carla_stale', $$select authz.has_league_permission(tests.league_id('HCYFL'), 'league.read')::text || '/' || authz.holds_league_permission(tests.league_id('HCYFL'), 'league.read')::text$$), 'false/true',
  '[FR-017, §2.6] on a stale check: has_ is false, holds_ is true (held, not usable)');
select is(tests.q_as('dana', $$select authz.has_league_permission(tests.league_id('HCYFL'), 'league_activity.read')::text$$) || '/' || tests.qrows_as('dana', $$select authz.my_org_ids_with('staff.read')$$),
  'true/' || tests.org_id('Mustangs')::text, '[FR-016] dana: league permissions in HCYFL, org permissions in Mustangs only; neither adds to the other');
select is(tests.qrows_as('hal', $$select authz.my_league_ids_with('league.read')$$) || '/' || tests.qrows_as('hal', $$select authz.my_league_ids_holding('league_admins.read')$$) || '/' || tests.qrows_as('hal', $$select authz.my_league_area_ids()$$),
  '<none>/<none>/<none>', '[FR-016] hal (org admin of an HCYFL member): no league function returns anything');
select is(tests.q($$select pg_get_functiondef(p.oid) ~ 'app\.membership' from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname in ('my_league_ids_with', 'my_league_ids_holding', 'has_league_permission', 'holds_league_permission', 'my_league_area_ids') limit 1$$), 'false',
  '[§2.6] none of the league authz functions reads app.membership (spot check of the first)');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname in ('my_league_ids_with', 'my_league_ids_holding', 'has_league_permission', 'holds_league_permission', 'my_league_area_ids')
                      and pg_get_functiondef(p.oid) ~ 'app\.membership'$$) || '/' ||
          tests.q($$select count(*) from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname in ('my_admin_area_org_ids', 'my_admin_area_org_ids_mfa', 'my_org_ids_with', 'my_org_ids_holding', 'has_permission', 'holds_permission', 'my_team_ids_with', 'my_staff_adult_ids', 'my_mfa_managed_adult_ids')
                      and pg_get_functiondef(p.oid) ~ 'league_membership'$$), '0/0',
  '[§2.6, §6] no league authz function reads app.membership, and none of today''s org functions reads app.league_membership');

-- ---------------------------------------------------------------------------------------------------------
-- H. MUST CHANGE: app.reset_admin_mfa (co-admin reset) and ops.reset_mfa; an org admin cannot reset a league-only admin (FR-016)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select * from app.reset_admin_mfa(tests.league_membership_id('carla', 'HCYFL'))$$) || '/' || tests.err_as('dana', $$select * from app.reset_admin_mfa(tests.league_membership_id('carla', 'HCYFL'))$$),
  'SM001/SM001', '[FR-016, §6 safe] an org admin (hal), even one who is also a league admin of the same league (dana), cannot reset a league-only admin''s factor: a league membership id names no org membership (SM001)');
select is(tests.q_as('hal', $$select count(*) from authz.my_mfa_managed_adult_ids() a where a = tests.uid('carla')$$) || '/' || tests.q_as('dana', $$select count(*) from authz.my_mfa_managed_adult_ids() a where a = tests.uid('carla')$$) || '/'
          || tests.q_as('dana', $$select count(*) from app.mfa_factor where adult_id = tests.uid('carla')$$), '0/0/0',
  '[FR-016] ... carla is in nobody''s managed set, and her factor is not readable by dana');
select tests.mark();
select tests.err($$select tests.reset_pia_by_wanda()$$);
select is(tests.q($$select (e.league_ids = array[tests.league_id('Hill Country')])::text || '/' || (e.organization_ids = array[tests.org_id('Wimberley')])::text || '/' || e.actor_kind || '/' || (e.actor_adult_id = tests.uid('wanda'))::text
                      from audit.entry e where e.action = 'admin.mfa_reset' and e.subject_adult_id = tests.uid('pia')$$), 'true/true/adult/true',
  '[FR-013, §3.2] app.reset_admin_mfa: the entry for a dual-role person names her org AND her league');
select is(tests.qrows($$select recipient || ':' || audience from tests.new_admin_notices() where kind = 'admin_mfa_reset' and recipient in ('otto', 'carla', 'glenn')$$), '<none>',
  '[FR-014, §3.2] ... and no league admin is told (notices are the org admins'', unchanged)');

-- SC-004: the safe-set functions the audit found unnamed. Each is read-only or leaves no trace here.
select is(tests.q($$select coalesce(cardinality(app.subject_org_ids(tests.uid('carla'))), 0) || '/' || coalesce(cardinality(app.subject_org_ids(tests.uid('otto'))), 0)$$), '0/0',
  '[SC-004, §6 safe] app.subject_org_ids: a league-only admin (carla, otto) belongs to no org through a league role: empty');
select tests.mark();
select is(tests.q($$select app.notify_subject_orgs_admins(tests.uid('carla'), 'admin_mfa_reset', '{}', (select max(id) from audit.entry), '{}'::jsonb)$$) || '/' || tests.q($$select count(*) from tests.new_admin_notices()$$), '0/0',
  '[SC-004, §6 safe] app.notify_subject_orgs_admins for a league-only admin: no org to tell, so no notice to any league admin');
select is(tests.q($$select count(*) from ops.org_overview(tests.org_id('Mustangs')) o
                     where o.name = any (select app.display_name(tests.uid(x)) from unnest(array['carla', 'otto', 'glenn']) x)$$), '0',
  '[SC-004, §6 safe] ops.org_overview of a league member org lists no league role holder or league invitee (only org_admin rows and org invites)');
select is(tests.q($$select (app.role_snapshot('league_admin') ->> 'scope') || '/' || (app.role_snapshot('league_admin') ->> 'isAdmin') || '/' || (app.role_snapshot('org_admin') ->> 'scope')$$), 'league/false/org',
  '[SC-004, §6 safe] app.role_snapshot: unchanged for org roles; the league role reads as a non-admin league role');
select is(tests.q($$select count(*) filter (where app.invite_snapshot(i) -> 'role' ->> 'scope' = 'league') || '/' || (count(*) > 0)::text from app.admin_invite i$$), '0/true',
  '[SC-004, §6 safe] app.invite_snapshot: no org invite carries a league role (premise: org invites exist)');
select is(tests.q($$select count(*) filter (where app.assignment_snapshot(a) -> 'role' ->> 'scope' = 'league') || '/' || (count(*) > 0)::text from app.team_assignment a$$), '0/true',
  '[SC-004, §6 safe] app.assignment_snapshot: no team assignment carries a league role (premise: assignments exist)');
select is(tests.q_as('hal', $$select state || '/' || coalesce(role_key, '~') || '/' || coalesce(org_name, '~') || '/' || coalesce(league_name, '~') from app.lookup_admin_invite(tests.league_admin_token('glenn'))$$), 'invalid/~/~/~',
  '[SC-004, §6 safe] app.lookup_admin_invite with a league invite token: invalid, and no league role or league name surfaces');

-- ---------------------------------------------------------------------------------------------------------
-- I. State-destroying: lockout and operator reset for a league-only admin and for a dual one (FR-013, FR-014)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
do $$ begin for i in 1..5 loop perform tests.q_as('api_service', $q$select app.mfa_record_failure(tests.uid('carla'), 'mfa')$q$); end loop; end $$;
select is(tests.q($$select count(*) from audit.entry where action = 'admin.mfa_locked_out' and subject_adult_id = tests.uid('carla')$$), '1', 'fixture step: five wrong tries lock carla out (one lockout entry)');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || coalesce(cardinality(e.organization_ids), 0)::text from audit.entry e where e.action = 'admin.mfa_locked_out' and e.subject_adult_id = tests.uid('carla')$$), 'true/0',
  '[FR-013, §3.2] app.mfa_after_failure: a league-only admin''s lockout entry names her league (and no org)');
select is(tests.q($$select count(*) from tests.new_admin_notices()$$), '0', '[FR-014] ... and tells nobody (no org, no league notice)');
select tests.mark();
select is(tests.err($$select count(*) from ops.reset_mfa(tests.uid('carla'))$$), 'none', 'fixture step: the operator resets carla''s second step');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || coalesce(cardinality(e.organization_ids), 0)::text || '/' || e.actor_kind from audit.entry e where e.action = 'admin.mfa_reset' and e.subject_adult_id = tests.uid('carla')$$), 'true/0/operator',
  '[FR-013, §3.2] ops.reset_mfa: the entry names her league, no org, the operator');
select is(tests.q($$select count(*) from tests.new_admin_notices()$$), '0', '[FR-014] ... and tells nobody');
select tests.mark();
do $$ begin for i in 1..5 loop perform tests.q_as('api_service', $q$select app.mfa_record_failure(tests.uid('dana'), 'mfa')$q$); end loop; end $$;
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || (e.organization_ids = array[tests.org_id('Mustangs')])::text from audit.entry e where e.action = 'admin.mfa_locked_out' and e.subject_adult_id = tests.uid('dana')$$), 'true/true',
  '[FR-013, §3.2] a dual-role admin''s lockout entry names her league AND her org');
select is(tests.qrows($$select recipient || ':' || audience from tests.new_admin_notices() where kind = 'admin_mfa_locked_out'$$), tests.srt('dana:subject', 'jon:admin'),
  '[FR-014, §3.2] notices are unchanged: dana and her Mustangs co-admin; carla, the other league admin, is not told');
select is(tests.err($$select count(*) from ops.reset_mfa(tests.uid('dana'))$$), 'none', 'fixture step: the operator resets dana''s second step');
select is(tests.q($$select (e.league_ids = array[tests.league_id('HCYFL')])::text || '/' || (e.organization_ids = array[tests.org_id('Mustangs')])::text from audit.entry e where e.action = 'admin.mfa_reset' and e.subject_adult_id = tests.uid('dana')$$), 'true/true',
  '[FR-013, §3.2] ops.reset_mfa: the same for the dual-role admin');
select is(tests.q($$select count(*) from app.notice n where n.recipient_adult_id in (tests.uid('carla'), tests.uid('otto'), tests.uid('glenn'))$$), '0',
  '[FR-014] after every 008b event of this file and the seed, the league-only people and the invitee hold not one notice');

select * from finish();
rollback;
