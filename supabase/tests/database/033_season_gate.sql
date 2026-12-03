-- 033_season_gate.sql  (T010, tests-first; FR-011, SC-003, 002 FR-006/FR-007)
-- No season or division command and no season or division read succeeds without an active admin role in that org AND a passed MFA
-- check, in 100% of the attempts, including direct calls to the database functions the API wraps. TABLE-DRIVEN like 032: for each
-- "state of the caller", every season command of data-model 004 §6.2 (8 commands) is tried against Chargers (or Mustangs for jon),
-- and the two relations are read, each try in its own rolled-back sub-transaction.
--
--   command refused when the check is not fresh:  SM016 mfa_required (an active admin, but this session's check is not fresh)
--   command refused for non-admins:               SM001 (existence not revealed; 002 data-model §5.1, §6.1)
--   reads: zero rows of the target org's seasons and divisions (not an error): 004 data-model §4
--
-- States (plan "Testing strategy"): hal control, ida control (TOTP, two orgs), hal_nocheck, hal_stale, hal after ops.reset_mfa,
-- jon (Mustangs, no factor), kim (removed), olga (no role), alice (guardian), dana (admin of ANOTHER org, aimed at Chargers), and hal
-- with a revoked session. Control rows prove the gate opens (the same calls then succeed).
-- The world is tests.seed_world_or_diag(): data-model 004 §9 (Fall 2026 archived with 2 divisions, Fall 2027 with 2 copies, Spring 2027 Flag
-- empty, all in Chargers; Mustangs has its own "Fall 2027" with 8U). The lookups tests.season_id / division_id / season_version /
-- division_version are written by T022 and are SECURITY DEFINER like tests.child_id (they are called while acting as the persona).
begin;
select plan(113);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
-- The eight season commands, aimed at one organization. p_act: an active season with divisions; p_arch: an archived season;
-- p_empty: an active season without divisions; p_div: a division of p_act.
create function tests.gate_cmds(p_org text, p_act text, p_arch text, p_empty text, p_div text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('create_season',  format('select * from app.create_season(tests.org_id(%L), tests.uid(''gate:new''), ''Gate Season'', ''cheer''::app.sport, ''2028-01-01''::date, ''2028-02-01''::date, ''2028-01-01''::date, null::uuid)', p_org)),
    ('update_season',  format('select app.update_season(tests.org_id(%1$L), tests.season_id(%1$L, %2$L), tests.season_version(%1$L, %2$L), ''{"name":"Gate Renamed"}''::jsonb)', p_org, p_act)),
    ('archive_season', format('select app.archive_season(tests.org_id(%1$L), tests.season_id(%1$L, %2$L), tests.season_version(%1$L, %2$L))', p_org, p_act)),
    ('restore_season', format('select app.restore_season(tests.org_id(%1$L), tests.season_id(%1$L, %2$L), tests.season_version(%1$L, %2$L))', p_org, p_arch)),
    ('delete_season',  format('select app.delete_season(tests.org_id(%1$L), tests.season_id(%1$L, %2$L), tests.season_version(%1$L, %2$L))', p_org, p_empty)),
    ('add_division',   format('select * from app.add_division(tests.org_id(%1$L), tests.season_id(%1$L, %2$L), tests.uid(''gate:div''), ''Gate Division'', ''grade''::app.division_basis, 5, 6, null)', p_org, p_act)),
    ('update_division', format('select app.update_division(tests.org_id(%1$L), tests.division_id(%1$L, %2$L, %3$L), tests.division_version(%1$L, %2$L, %3$L), ''{"weightLimitLb":90}''::jsonb)', p_org, p_act, p_div)),
    ('remove_division', format('select app.remove_division(tests.org_id(%1$L), tests.division_id(%1$L, %2$L, %3$L), tests.division_version(%1$L, %2$L, %3$L))', p_org, p_act, p_div))
  ) v(name, sql)
$fn$;

-- The two reads, counting the target org's rows only (dana legitimately reads her own org's rows).
create function tests.gate_reads(p_org text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('season',   format('select count(*) from app.season where organization_id = tests.org_id(%L)', p_org)),
    ('division', format('select count(*) from app.division where organization_id = tests.org_id(%L)', p_org))
  ) v(name, sql)
$fn$;

-- Put the world into one state (run as the owner inside the sub-transaction of each try).
create function tests.gate_setup(p_scenario text) returns void
language plpgsql as $fn$
begin
  perform tests.become_owner();
  case p_scenario
    when 'control' then null;
    when 'control_empty' then
      -- 005: the seed gives every Chargers Fall 2027 division a team, and remove_division refuses a division with teams (SM029).
      -- The control rows that expect remove_division to succeed run on the 3rd–4th division with its teams taken out
      -- (direct delete with triggers off via session_replication_role; rolled back with the try).
      set local session_replication_role = replica;
      delete from app.team where division_id = tests.division_id('Chargers', 'Fall 2027', '3rd–4th');
      set local session_replication_role = origin;
    when 'reset' then
      perform count(*) from ops.reset_mfa(tests.uid('hal'));
    when 'session_gone' then
      perform tests.revoke_session('hal');
    else
      raise exception 'unknown scenario %', p_scenario;
  end case;
  perform tests.become_owner();
end $fn$;

-- Runs the eight commands and the two reads as p_persona in state p_scenario, each in a rolled-back sub-transaction.
create function tests.gate_run(p_scenario text, p_persona text, p_org text, p_act text, p_arch text, p_empty text, p_div text)
returns table (kind text, name text, code text)
language plpgsql as $fn$
declare r record; v_res jsonb := '[]'::jsonb; v_code text;
begin
  for r in select * from tests.gate_cmds(p_org, p_act, p_arch, p_empty, p_div) loop
    begin
      perform tests.gate_setup(p_scenario);
      v_code := tests.err_as(p_persona, r.sql);
      v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'cmd', 'name', r.name, 'code', v_code));
      raise exception 'rollback this try' using errcode = 'SMZZZ';
    exception when others then
      -- SMZZZ is the deliberate rollback; anything else is the world failing to be set up: report it as the result
      if sqlstate <> 'SMZZZ' then
        v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'cmd', 'name', r.name, 'code', 'SETUP:' || sqlstate));
      end if;
    end;
  end loop;
  for r in select * from tests.gate_reads(p_org) loop
    begin
      perform tests.gate_setup(p_scenario);
      v_code := tests.q_as(p_persona, r.sql);
      v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'read', 'name', r.name, 'code', v_code));
      raise exception 'rollback this try' using errcode = 'SMZZZ';
    exception when others then
      if sqlstate <> 'SMZZZ' then
        v_res := v_res || jsonb_build_array(jsonb_build_object('kind', 'read', 'name', r.name, 'code', 'SETUP:' || sqlstate));
      end if;
    end;
  end loop;
  perform tests.become_owner();
  return query select x ->> 'kind', x ->> 'name', x ->> 'code' from jsonb_array_elements(v_res) x;
end $fn$;

-- ---------------------------------------------------------------------------------------------------------
-- 0. The list above is the whole list (SC-003 says "direct calls to the database functions")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from tests.gate_cmds('Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th')$$)
          || '/' || tests.q($$select count(*) from tests.gate_reads('Chargers')$$), '8/2',
  '[SC-003] the table below drives 8 season commands and 2 reads');
select is(tests.qrows($$select n from unnest(array['create_season','update_season','archive_season','restore_season','delete_season',
                           'add_division','update_division','remove_division']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n
                                             and p.prosrc like '%app.require_permission(p_org, %season_setup.manage%)%')$$), '<none>',
  '[FR-011, SC-003, data-model 004 §6.2, 006 §7.2] each of the eight commands starts with app.require_permission(p_org, ''season_setup.manage'') (and each exists)');
select is(tests.qrows($$select c.relname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname in ('season', 'division') and c.relnamespace = 'app'::regnamespace
                           and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with'$$)
          || '/' || tests.q($$select count(*) from pg_policy pol join pg_class c on c.oid = pol.polrelid
                               where c.relname in ('season', 'division') and c.relnamespace = 'app'::regnamespace$$), '<none>/2',
  '[FR-011, SC-003, data-model 004 §4] season and division each have exactly one policy, built from authz.my_org_ids_with (season_setup.read; no clause without the check)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Refused: SM016 for the admin whose check is not fresh; reads are empty
-- ---------------------------------------------------------------------------------------------------------
-- 1a. hal_nocheck: signed in on a second session, never passed the check
select is(r.code, 'SM016', format('[FR-011, SC-003, 002 FR-006] hal_nocheck (no check on this session): %s is refused with SM016', r.name))
  from tests.gate_run('control', 'hal_nocheck', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003] hal_nocheck reads zero rows: %s', r.name))
  from tests.gate_run('control', 'hal_nocheck', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;

-- 1b. hal_stale: the check is 7 days + 1 minute old (002 FR-007)
select is(r.code, 'SM016', format('[FR-011, SC-003, 002 FR-007] hal_stale (check 7 days + 1 min old): %s is refused with SM016', r.name))
  from tests.gate_run('control', 'hal_stale', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003, 002 FR-007] hal_stale reads zero rows: %s', r.name))
  from tests.gate_run('control', 'hal_stale', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;

-- 1c. hal after ops.reset_mfa: the factor is removed, every phone loses freshness at once (002 FR-010)
select is(r.code, 'SM016', format('[FR-011, SC-003, 002 FR-010] hal after an operator reset: %s is refused with SM016', r.name))
  from tests.gate_run('reset', 'hal', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003, 002 FR-010] hal after an operator reset reads zero rows: %s', r.name))
  from tests.gate_run('reset', 'hal', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;

-- 1d. jon: an admin of Mustangs with no second step yet (aimed at Mustangs, where the seed has Fall 2027 and 8U)
select is(r.code, 'SM016', format('[FR-011, SC-003, 002 US1-3] jon (no factor yet), aimed at Mustangs: %s is refused with SM016', r.name))
  from tests.gate_run('control', 'jon', 'Mustangs', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '8U') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003] jon reads zero rows of Mustangs: %s', r.name))
  from tests.gate_run('control', 'jon', 'Mustangs', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '8U') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Refused: SM001 for adults who are not admins of the org, whatever else they hold
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'SM001', format('[FR-011, SC-003] olga (no role): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'olga', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003] olga reads zero rows: %s', r.name))
  from tests.gate_run('control', 'olga', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-011, SC-003, 002 FR-017] kim (removed, factor and fresh check still in place): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'kim', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003, 002 FR-017] kim reads zero rows: %s', r.name))
  from tests.gate_run('control', 'kim', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-011, SC-003, Principle V] alice (a guardian): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'alice', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003, Principle V] alice reads zero rows: %s', r.name))
  from tests.gate_run('control', 'alice', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-011, SC-003] dana (an admin, fresh, of ANOTHER organization, same league) aimed at Chargers: %s is refused with SM001', r.name))
  from tests.gate_run('control', 'dana', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003] dana reads zero rows of Chargers: %s', r.name))
  from tests.gate_run('control', 'dana', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;

-- 2b. a signed-out session (002 US3-4): the live-session check fails first
select ok(r.code in ('SM001', 'SM008'), format('[FR-011, SC-003, 002 US3-4] hal''s session revoked by "Sign out everywhere": %s is refused (%s)', r.name, r.code))
  from tests.gate_run('session_gone', 'hal', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-011, SC-003, 002 US3-4] hal''s revoked session reads zero rows: %s', r.name))
  from tests.gate_run('session_gone', 'hal', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 3. Control: with a fresh check the very same calls go through (the gate is the only thing that stopped them)
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'none', format('[FR-011, SC-003] control: hal (passkey, fresh): %s succeeds', r.name))
  from tests.gate_run('control_empty', 'hal', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
-- hand computation (data-model 004 §9): Chargers holds 3 seasons (Fall 2026, Fall 2027, Spring 2027 Flag) and 4 divisions
-- (Fall 2026: K–2nd, 3rd–4th; Fall 2027: its 2 copies); a read counts the org's rows only
select is(r.code, case r.name when 'season' then '3' when 'division' then '4' end, format('[FR-011, SC-003] control: hal reads his organization''s rows: %s', r.name))
  from tests.gate_run('control', 'hal', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;
select is(r.code, 'none', format('[FR-011, SC-003, 002 FR-007] control: ida (authenticator app, an admin of Chargers and Rams): %s succeeds', r.name))
  from tests.gate_run('control_empty', 'ida', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'cmd' order by r.name;
select is(r.code, case r.name when 'season' then '3' when 'division' then '4' end, format('[FR-011, SC-003] control: ida reads Chargers'' rows: %s', r.name))
  from tests.gate_run('control', 'ida', 'Chargers', 'Fall 2027', 'Fall 2026', 'Spring 2027 Flag', '3rd–4th') r where r.kind = 'read' order by r.name;

select * from finish();
rollback;
