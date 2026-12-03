-- 035_team_gate.sql  (T010, tests-first; FR-009, SC-004, 002 FR-006/FR-007)
-- No team command and no team read succeeds without an active admin role in that org AND a passed MFA check, in 100% of the
-- attempts, including direct calls to the database functions the API wraps. TABLE-DRIVEN like 033: for each "state of the caller",
-- the five team commands of data-model 005 §6.2 are tried against Chargers (or Mustangs for jon), and app.team is read, each try in
-- its own rolled-back sub-transaction.
--
--   command refused when the check is not fresh:  SM016 mfa_required (an active admin, but this session's check is not fresh)
--   command refused for non-admins:               SM001 (existence not revealed)
--   reads: zero rows of the target org's teams (not an error): 005 data-model §4
--
-- States (plan "Testing strategy"): hal control, ida control (TOTP, two orgs), hal_nocheck, hal_stale, hal after ops.reset_mfa,
-- jon (Mustangs, no factor yet: SM016 like 033, the plan's SM001 for jon is a slip: he is an active admin), kim (removed), olga (no role),
-- alice (guardian), dana (admin of ANOTHER org, aimed at Chargers), and hal with a revoked session.
-- The world is tests.seed_world_or_diag(): data-model 005 §9 (Chargers Fall 2027 holds K–2nd Navy, 3rd–4th Navy / Gold / White[archived]).
begin;
select plan(69);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
-- The five team commands, aimed at one organization's Fall 2027 (p_nav: an active team, p_gold: another active team, p_white: an archived team).
create function tests.gate_cmds(p_org text, p_div text, p_nav text, p_gold text, p_white text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('add_team',     format('select * from app.add_team(tests.org_id(%1$L), tests.division_id(%1$L, ''Fall 2027'', %2$L), tests.uid(''gate:team''), ''Gate Team'')', p_org, p_div)),
    ('update_team',  format('select app.update_team(tests.org_id(%1$L), tests.team_id(%1$L, ''Fall 2027'', %2$L), tests.team_version(%1$L, ''Fall 2027'', %2$L), ''{"name":"Gate Renamed"}''::jsonb)', p_org, p_nav)),
    ('archive_team', format('select app.archive_team(tests.org_id(%1$L), tests.team_id(%1$L, ''Fall 2027'', %2$L), tests.team_version(%1$L, ''Fall 2027'', %2$L))', p_org, p_gold)),
    ('restore_team', format('select app.restore_team(tests.org_id(%1$L), tests.team_id(%1$L, ''Fall 2027'', %2$L), tests.team_version(%1$L, ''Fall 2027'', %2$L))', p_org, p_white)),
    ('delete_team',  format('select app.delete_team(tests.org_id(%1$L), tests.team_id(%1$L, ''Fall 2027'', %2$L), tests.team_version(%1$L, ''Fall 2027'', %2$L))', p_org, p_nav))
  ) v(name, sql)
$fn$;

create function tests.gate_reads(p_org text)
returns table (name text, sql text)
language sql as $fn$
  select * from (values
    ('team', format('select count(*) from app.team where organization_id = tests.org_id(%L)', p_org))
  ) v(name, sql)
$fn$;

-- Put the world into one state (run as the owner inside the sub-transaction of each try).
create function tests.gate_setup(p_scenario text) returns void
language plpgsql as $fn$
begin
  perform tests.become_owner();
  -- 006: ida coaches K–2nd Navy, so delete_team would refuse with SM032 (team_has_staff). The gate is what this file tests, so the
  -- state of every try is "no staff on the team" (the refusal itself is tested in 069 and 067).
  update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = tests.uid('hal'), ended_reason = 'removed'
   where status = 'active' and team_id = tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy');
  case p_scenario
    when 'control' then null;
    when 'reset' then
      perform count(*) from ops.reset_mfa(tests.uid('hal'));
    when 'session_gone' then
      perform tests.revoke_session('hal');
    else
      raise exception 'unknown scenario %', p_scenario;
  end case;
  perform tests.become_owner();
end $fn$;

-- Runs the five commands and the read as p_persona in state p_scenario, each in a rolled-back sub-transaction.
create function tests.gate_run(p_scenario text, p_persona text, p_org text, p_div text, p_nav text, p_gold text, p_white text)
returns table (kind text, name text, code text)
language plpgsql as $fn$
declare r record; v_res jsonb := '[]'::jsonb; v_code text;
begin
  for r in select * from tests.gate_cmds(p_org, p_div, p_nav, p_gold, p_white) loop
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
-- 0. The list above is the whole list
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from tests.gate_cmds('Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White')$$)
          || '/' || tests.q($$select count(*) from tests.gate_reads('Chargers')$$), '5/1',
  '[FR-009] the table below drives 5 team commands and 1 read');
select is(tests.qrows($$select n from unnest(array['add_team','update_team','archive_team','restore_team','delete_team']) n
                         where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = n
                                             and p.prosrc like '%app.require_permission(p_org, %season_setup.manage%)%')$$), '<none>',
  '[FR-009, data-model 005 §6.2, 006 §7.2] each of the five commands starts with app.require_permission(p_org, ''season_setup.manage'') (and each exists)');
select is(tests.qrows($$select c.relname from pg_policy pol join pg_class c on c.oid = pol.polrelid
                         where c.relname = 'team' and c.relnamespace = 'app'::regnamespace
                           and pg_get_expr(pol.polqual, pol.polrelid) !~ 'my_org_ids_with'$$)
          || '/' || tests.q($$select count(*) from pg_policy pol join pg_class c on c.oid = pol.polrelid
                               where c.relname = 'team' and c.relnamespace = 'app'::regnamespace$$), '<none>/1',
  '[FR-009, data-model 005 §4] team has exactly one policy, built from authz.my_org_ids_with (season_setup.read; no clause without the check)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Refused: SM016 for the admin whose check is not fresh; reads are empty
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'SM016', format('[FR-009, SC-004] hal_nocheck (no check on this session): %s is refused with SM016', r.name))
  from tests.gate_run('control', 'hal_nocheck', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] hal_nocheck reads zero rows: %s', r.name))
  from tests.gate_run('control', 'hal_nocheck', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM016', format('[FR-009, SC-004] hal_stale (check 7 days + 1 min old): %s is refused with SM016', r.name))
  from tests.gate_run('control', 'hal_stale', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] hal_stale reads zero rows: %s', r.name))
  from tests.gate_run('control', 'hal_stale', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM016', format('[FR-009, SC-004] hal after an operator reset: %s is refused with SM016', r.name))
  from tests.gate_run('reset', 'hal', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] hal (reset) reads zero rows: %s', r.name))
  from tests.gate_run('reset', 'hal', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM016', format('[FR-009, SC-004] jon (no factor yet), aimed at Mustangs: %s is refused with SM016', r.name))
  from tests.gate_run('control', 'jon', 'Mustangs', '8U', '8U Navy', '8U Navy', '8U Navy') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] jon reads zero rows: %s', r.name))
  from tests.gate_run('control', 'jon', 'Mustangs', '8U', '8U Navy', '8U Navy', '8U Navy') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Refused: SM001 for adults who are not admins of the org, whatever else they hold
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'SM001', format('[FR-009, SC-004] olga (no role): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'olga', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] olga reads zero rows: %s', r.name))
  from tests.gate_run('control', 'olga', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-009, SC-004] kim (removed, factor and fresh check still in place): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'kim', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] kim reads zero rows: %s', r.name))
  from tests.gate_run('control', 'kim', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-009, SC-004] alice (a guardian): %s is refused with SM001', r.name))
  from tests.gate_run('control', 'alice', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] alice reads zero rows: %s', r.name))
  from tests.gate_run('control', 'alice', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'SM001', format('[FR-009, SC-004] dana (an admin, fresh, of ANOTHER organization) aimed at Chargers: %s is refused with SM001', r.name))
  from tests.gate_run('control', 'dana', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] dana reads zero rows: %s', r.name))
  from tests.gate_run('control', 'dana', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;

-- 2b. a signed-out session: the live-session check fails first
select ok(r.code in ('SM001', 'SM008'), format('[FR-009, SC-004, 002 US3-4] hal''s session revoked by "Sign out everywhere": %s is refused (%s)', r.name, r.code))
  from tests.gate_run('session_gone', 'hal', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '0', format('[FR-009, SC-004] hal''s revoked session reads zero rows: %s', r.name))
  from tests.gate_run('session_gone', 'hal', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;

-- ---------------------------------------------------------------------------------------------------------
-- 3. Control: with a fresh check the very same calls go through (the gate is the only thing that stopped them)
-- ---------------------------------------------------------------------------------------------------------
select is(r.code, 'none', format('[FR-009, SC-004] control: hal (passkey, fresh): %s is allowed', r.name))
  from tests.gate_run('control', 'hal', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '4', format('[FR-009, SC-004] hal reads 4 rows: %s', r.name))
  from tests.gate_run('control', 'hal', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;
select is(r.code, 'none', format('[FR-009, SC-004] control: ida (authenticator app, an admin of Chargers and Rams): %s is allowed', r.name))
  from tests.gate_run('control', 'ida', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'cmd' order by r.name;
select is(r.code, '4', format('[FR-009, SC-004] ida reads 4 rows: %s', r.name))
  from tests.gate_run('control', 'ida', 'Chargers', 'K–2nd', 'K–2nd Navy', '3rd–4th Gold', '3rd–4th White') r where r.kind = 'read' order by r.name;

select * from finish();
rollback;
