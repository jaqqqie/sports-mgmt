-- 110_no_second_step.sql  (026-no-second-sign-in, T1)
--
-- The admin second sign-in step is gone: a person who signed in with the email code alone (a plain session, no factor, no check) reads and
-- changes what their role allows, and still gets nothing from another organization or league.
--   Org A (in league A): ns_admin (org admin, co-admin invited by ns_setup), ns_treas (treasurer), ns_reg (registrar), ns_coach (head coach)
--   League A: ns_lead (league admin).   Org B (in league B): ns_admin_b, with its own team, season and registration window.   League B: ns_lead_b.
--   ns_setup builds the world. Everybody works on a plain session.
begin;
select plan(48);

-- SQLSTATE of one try (or 'none'), rolled back, as a persona with a plain session
create function tests.ns_try(p_persona text, p_sql text) returns text language plpgsql as $f$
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

-- the world ---------------------------------------------------------------------------------------------------------------------------
create function tests.ns_world() returns void language plpgsql as $f$
declare w text; n int := 0; v_la uuid; v_lb uuid; v_oa uuid; v_ob uuid;
begin
  perform tests.become_owner();
  foreach w in array array['ns_setup', 'ns_admin', 'ns_treas', 'ns_reg', 'ns_coach', 'ns_lead', 'ns_admin_b', 'ns_lead_b'] loop
    n := n + 1;
    perform tests.make_user(w);
    perform tests.profile(w, 'Ns' || n, 'Person', '+1415555' || lpad((9100 + n)::text, 4, '0'));
  end loop;
  perform tests.become_owner();
  v_la := ops.create_league('NS League A');
  v_lb := ops.create_league('NS League B');
  v_oa := ops.create_org(v_la, 'NS Org A');
  v_ob := ops.create_org(v_lb, 'NS Org B');

  perform tests.add_first_admin('NS Org A', 'ns_setup', 'ns_setup_a');
  perform tests.add_first_admin('NS Org B', 'ns_admin_b');

  -- seasons, divisions, teams, registration windows in both orgs
  perform tests.authenticate_as_adult('ns_setup');
  perform app.create_season(v_oa, tests.uid('ns:sa'), 'NS Season A', 'tackle_football', current_date + 60, current_date + 150, current_date + 90, null);
  perform app.add_division(v_oa, tests.uid('ns:sa'), tests.uid('ns:da'), 'NS Div A', 'grade', 0, 2, 75);
  perform app.add_team(v_oa, (select id from app.division where season_id = tests.uid('ns:sa') limit 1), tests.uid('ns:ta'), 'NS Team A');
  perform app.open_registration(v_oa, tests.uid('ns:sa'), null, current_date + 30, tests.code('ns:a'));
  perform tests.authenticate_as_adult('ns_admin_b');
  perform app.create_season(v_ob, tests.uid('ns:sb'), 'NS Season B', 'tackle_football', current_date + 60, current_date + 150, current_date + 90, null);
  perform app.add_division(v_ob, tests.uid('ns:sb'), tests.uid('ns:db'), 'NS Div B', 'grade', 0, 2, 75);
  perform app.add_team(v_ob, (select id from app.division where season_id = tests.uid('ns:sb') limit 1), tests.uid('ns:tb'), 'NS Team B');
  perform app.open_registration(v_ob, tests.uid('ns:sb'), null, current_date + 30, tests.code('ns:b'));

  -- the people under test: invited by ns_setup, accepted on plain sessions
  perform tests.add_admin('NS Org A', 'ns_setup', 'ns_admin');
  perform tests.add_staff('NS Org A', 'ns_setup', 'ns_treas', 'treasurer', null);
  perform tests.add_staff('NS Org A', 'ns_setup', 'ns_reg', 'registrar', null);
  perform tests.add_staff('NS Org A', 'ns_setup', 'ns_coach', 'coach', tests.uid('ns:ta'), 'head');
  perform tests.add_league_admin('NS League A', 'ns_lead');
  perform tests.add_league_admin('NS League B', 'ns_lead_b');
  perform tests.become_owner();
end $f$;

select tests.ns_world();

-- helpers for the checks
create function tests.ns_oa() returns uuid language sql as $f$ select tests.org_id('NS Org A') $f$;
create function tests.ns_ob() returns uuid language sql as $f$ select tests.org_id('NS Org B') $f$;
create function tests.ns_cnt(p_persona text, p_sql text) returns text language sql as $f$ select tests.q_as(p_persona, p_sql) $f$;
create function tests.ns_create_season(p_org uuid) returns text language sql as $f$
  select format('select app.create_season(%L::uuid, %L::uuid, ''NS New'', ''flag_football'', current_date + 200, current_date + 260, current_date + 220, null)',
                p_org, gen_random_uuid())
$f$;
create function tests.ns_practice(p_org uuid, p_team uuid) returns text language sql as $f$
  select format('select * from app.add_team_events(%L::uuid, %L::uuid, ''coach''::app.schedule_actor, %L::uuid, %L::jsonb, null)',
                p_org, p_team, gen_random_uuid(),
                tests.ev('practice', current_date + 70, '17:00', '18:30', '16:45', 'Field 1')::text)
$f$;

-- 1. org admin, plain session: a read and a command in every family ------------------------------------------------------------------
select is(tests.ns_try('ns_admin', tests.ns_create_season(tests.ns_oa())), 'none', 'org admin, plain session: season create (season_setup.manage) works');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.season where organization_id = %L', tests.ns_oa())), '1', 'org admin: season read (season_setup.read)');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.membership where organization_id = %L', tests.ns_oa())) > '1', true, 'org admin: staff read (staff.read) sees the other members');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.season_fee_card(%L, %L)', tests.ns_oa(), tests.uid('ns:sa'))), '1', 'org admin: fees read (fees.read)');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.registration_window where organization_id = %L', tests.ns_oa())), '1', 'org admin: registrations read (registrations.read)');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.chat_room_header(%L)', tests.uid('ns:ta'))), '1', 'org admin: chat moderation read (team_chats.read)');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.organization where id = %L', tests.ns_oa())), '1', 'org admin: the organization row is readable');
select is(tests.ns_try('ns_admin', format('select app.set_season_fee(%L::uuid, %L::uuid, null, 5000)', tests.ns_oa(), tests.uid('ns:sa'))), 'none', 'org admin: fees command (fees.manage) works');
select is(tests.ns_try('ns_admin', format('select * from app.create_admin_invite(%L::uuid, %L::uuid, ''Ns Invitee'', ''email'', ''ns.invitee@pgtap.example.test'', tests.admin_token(''ns_inv''), null, null, null)', tests.ns_oa(), gen_random_uuid())), 'none', 'org admin: staff command (staff.manage) works');

-- 2. treasurer and registrar, plain sessions ---------------------------------------------------------------------------------------------
select is(tests.ns_cnt('ns_treas', format('select count(*) from app.season where organization_id = %L', tests.ns_oa())), '1', 'treasurer, plain session: season read');
select is(tests.ns_cnt('ns_reg',   format('select count(*) from app.season where organization_id = %L', tests.ns_oa())), '1', 'registrar, plain session: season read');
select is(tests.ns_try('ns_treas', tests.ns_create_season(tests.ns_oa())), 'SM001', 'treasurer: a command it does not hold is SM001, not a check error');
select is(tests.ns_try('ns_reg',   tests.ns_create_season(tests.ns_oa())), 'SM001', 'registrar: a command it does not hold is SM001, not a check error');

-- 3. head coach, plain session -------------------------------------------------------------------------------------------------------------
select is(tests.ns_try('ns_coach', tests.ns_practice(tests.ns_oa(), tests.uid('ns:ta'))), 'none', 'head coach, plain session: practice add on their own team works');
select is(tests.ns_cnt('ns_coach', 'select count(*) from app.my_coached_teams()'), '1', 'head coach: reads their team');

-- 4. league admin, plain session -----------------------------------------------------------------------------------------------------------
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.league where id = %L', tests.league_id('NS League A'))), '1', 'league admin, plain session: league read (league.read)');
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.league_membership where league_id = %L', tests.league_id('NS League A'))), '1', 'league admin: league admins read (league_admins.read)');
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.league_member_orgs(%L)', tests.league_id('NS League A'))), '1', 'league admin: member orgs of their league');

-- 5. isolation: org A people get nothing from org B ---------------------------------------------------------------------------------------
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.season where organization_id = %L', tests.ns_ob())), '0', 'org A admin: no org B seasons');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.membership where organization_id = %L', tests.ns_ob())), '0', 'org A admin: no org B members');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.registration_window where organization_id = %L', tests.ns_ob())), '0', 'org A admin: no org B registration windows');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.chat_room_header(%L)', tests.uid('ns:tb'))), '0', 'org A admin: no org B chat room');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.organization where id = %L', tests.ns_ob())), '0', 'org A admin: no org B organization row');
select is(tests.ns_cnt('ns_admin', format('select count(*) from app.season_fee_card(%L, %L)', tests.ns_ob(), tests.uid('ns:sb'))), '0', 'org A admin: no org B fee card');
select is(tests.ns_try('ns_admin', tests.ns_create_season(tests.ns_ob())), 'SM001', 'org A admin: season create in org B is SM001');
select is(tests.ns_cnt('ns_treas', format('select count(*) from app.season where organization_id = %L', tests.ns_ob())), '0', 'treasurer A: no org B seasons');
select is(tests.ns_cnt('ns_reg',   format('select count(*) from app.season where organization_id = %L', tests.ns_ob())), '0', 'registrar A: no org B seasons');
select is(tests.ns_try('ns_coach', tests.ns_practice(tests.ns_ob(), tests.uid('ns:tb'))), 'SM001', 'head coach A: practice add on an org B team is SM001');
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.league where id = %L', tests.league_id('NS League B'))), '0', 'league A admin: no league B row');
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.league_membership where league_id = %L', tests.league_id('NS League B'))), '0', 'league A admin: no league B admins');
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.league_member_orgs(%L)', tests.league_id('NS League B'))), '0', 'league A admin: no league B member orgs');
select is(tests.ns_cnt('ns_lead', format('select count(*) from app.season where organization_id = %L', tests.ns_ob())), '0', 'league A admin: no org B seasons');
select is(tests.ns_cnt('ns_admin_b', format('select count(*) from app.season where organization_id = %L', tests.ns_oa())), '0', 'org B admin: no org A seasons (both directions)');
select is(tests.ns_cnt('ns_lead_b', format('select count(*) from app.league where id = %L', tests.league_id('NS League A'))), '0', 'league B admin: no league A row');

-- 6. the machinery is gone (catalog) -------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname in ('app', 'authz', 'ops')
                      and (p.prosrc ilike '%mfa_fresh%' or p.prosrc ilike '%app.mfa\_%' or p.prosrc ilike '%SM016%')$$), '0',
  'no app/authz/ops function body mentions mfa_fresh, app.mfa_ or SM016');
select is(tests.q($$select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname in ('app', 'authz', 'ops') and p.proname ilike '%mfa%'$$), '0', 'no app/authz/ops function is named for mfa');
select is(to_regclass('app.mfa_factor') is null, true, 'app.mfa_factor is gone');
select is(to_regclass('app.mfa_check') is null, true, 'app.mfa_check is gone');
select is(to_regclass('app.mfa_failure') is null, true, 'app.mfa_failure is gone');
select is(to_regtype('app.mfa_kind') is null, true, 'type app.mfa_kind is gone');
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'role' and column_name = 'needs_mfa'$$), '0', 'app.role.needs_mfa is gone');
select is(tests.q($$select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'permission' and column_name = 'needs_mfa'$$), '0', 'app.permission.needs_mfa is gone');
select is(tests.q($$select count(*) from app.permission where key::text = 'admin_mfa.manage'$$), '0', 'admin_mfa.manage has no permission row');
select is(tests.q($$select count(*) from app.role_permission where permission_key::text = 'admin_mfa.manage'$$), '0', 'no role holds admin_mfa.manage');
select is(coalesce(has_function_privilege('authenticated', to_regprocedure('authz.my_admin_area_league_ids()'), 'execute'), false), true,
  'authz.my_admin_area_league_ids() exists and authenticated can run it');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'authz'::regnamespace and p.proname = 'my_admin_area_league_ids'$$), '1', 'exactly one authz.my_admin_area_league_ids');
select is(tests.q($$select count(*) from pg_policies where schemaname = 'app' and tablename in ('organization', 'league') and qual ilike '%mfa%'$$), '0', 'organization and league policies no longer name an mfa function');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'authz'::regnamespace)
                      and p.prosrc ~ 'needs_mfa'$$), '0', 'no function reads needs_mfa');

select * from finish();
rollback;
