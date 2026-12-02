-- 068_copy_teams.sql  (T020, tests-first; FR-008, FR-010, SC-005; US4; research R3)
-- app.create_season with p_copy_teams (data-model 005 §6.2): one nine-argument overload (the eight-argument call form still resolves
-- through the default), the copy of divisions and active teams in one transaction, one season.created entry whose copiedFrom
-- gains teamCount and teams, 004's payload when teams are not copied, replay, validation, and the grants.
-- The world is built HERE: Bears 068 {cora} and Cubs 068 {dev}; names outside the data-model §9 seed.
begin;
select plan(67);

create function tests.w068() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['cora', 'dev'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('cora', 'Cora', 'Cole', '+14155550681');
  perform tests.profile('dev', 'Dev', 'Dale', '+14155550682');
  perform tests.become_owner();
  v_l := ops.create_league('League 068');
  perform ops.create_org(v_l, 'Bears 068');
  perform ops.create_org(v_l, 'Cubs 068');
  perform tests.add_first_admin('Bears 068', 'cora');
  perform tests.enroll_mfa('cora');
  perform tests.pass_mfa('cora');
  perform tests.add_first_admin('Cubs 068', 'dev');
  perform tests.enroll_mfa('dev');
  perform tests.pass_mfa('dev');
  perform tests.become_owner();
end $f$;

create function tests.u_(p text) returns text language sql immutable as $f$
  select format('tests.uid(%L)', 's068:' || p)
$f$;

-- create_season: 8 arguments (p_teams null) or 9
create function tests.cs(p_id text, p_name text, p_from text default null, p_teams boolean default null, p_org text default 'Bears 068') returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, ''tackle_football''::app.sport, ''2027-08-03''::date, ''2027-11-14''::date, ''2027-09-01''::date, %s%s)',
                p_org, tests.u_(p_id), p_name, case when p_from is null then 'null::uuid' else tests.u_(p_from) end,
                case when p_teams is null then '' else ', ' || p_teams::text end)
$f$;
create function tests.cs_null_teams(p_id text, p_name text, p_from text) returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, ''tackle_football''::app.sport, ''2027-08-03''::date, ''2027-11-14''::date, ''2027-09-01''::date, %s, null::boolean)',
                'Bears 068', tests.u_(p_id), p_name, case when p_from is null then 'null::uuid' else tests.u_(p_from) end)
$f$;
create function tests.ad(p_season text, p_id text, p_name text, p_basis text, p_from int, p_to int, p_org text default 'Bears 068') returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), %s, %s, %L, %L::app.division_basis, %L::int, %L::int, null)',
                p_org, tests.u_(p_season), tests.u_(p_id), p_name, p_basis, p_from, p_to)
$f$;
create function tests.at(p_div text, p_id text, p_name text, p_org text default 'Bears 068') returns text language sql as $f$
  select format('select * from app.add_team(tests.org_id(%L), %s, %s, %L)', p_org, tests.u_(p_div), tests.u_(p_id), p_name)
$f$;
create function tests.art(p_team text, p_ver int, p_org text default 'Bears 068') returns text language sql as $f$
  select format('select app.archive_team(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_team), p_ver)
$f$;
create function tests.ars(p_season text, p_org text default 'Bears 068') returns text language sql as $f$
  select format('select app.archive_season(tests.org_id(%L), %s, (select version from app.season where id = %s))', p_org, tests.u_(p_season), tests.u_(p_season))
$f$;
-- what is in a season: 'division:team,team;division:team' in division then team order
create function tests.contents(p_season text) returns text language sql as $f$
  select tests.q(format($q$select coalesce(string_agg(x.d || ':' || x.t, ';' order by x.o), '') from (
      select d.name d, d.range_from o, coalesce(string_agg(t.name, ',' order by lower(t.name)), '') t
        from app.division d left join app.team t on t.division_id = d.id where d.season_id = %s group by d.id) x$q$, tests.u_(p_season)))
$f$;
create function tests.ae(p_expr text) returns text language sql as $f$
  select tests.q(format('select (%s)::text from (select * from audit.entry where action = ''season.created'' and organization_ids @> array[tests.org_id(''Bears 068'')] order by id desc limit 1) e', p_expr))
$f$;

select is(tests.err($$select tests.w068()$$), 'none', 'fixture: Bears 068 (cora) and Cubs 068 (dev), each with a fresh MFA check');

-- Source season "Src 068": D1 (grade 0-2): Red, Blue; D2 (grade 3-4): Green, Grey (archived); D3 (grade 5-6): no teams
select is(tests.err_as('cora', tests.cs('src', 'Src 068')), 'none', 'fixture: season Src 068');
select is(tests.err_as('cora', tests.ad('src', 'd1', 'D1', 'grade', 0, 2)), 'none', 'fixture: division D1');
select is(tests.err_as('cora', tests.ad('src', 'd2', 'D2', 'grade', 3, 4)), 'none', 'fixture: division D2');
select is(tests.err_as('cora', tests.ad('src', 'd3', 'D3', 'grade', 5, 6)), 'none', 'fixture: division D3 (no teams)');
select is(tests.err_as('cora', tests.at('d1', 'red', 'Red')), 'none', 'fixture: team Red');
select is(tests.err_as('cora', tests.at('d1', 'blue', 'Blue')), 'none', 'fixture: team Blue');
select is(tests.err_as('cora', tests.at('d2', 'green', 'Green')), 'none', 'fixture: team Green');
select is(tests.err_as('cora', tests.at('d2', 'grey', 'Grey')), 'none', 'fixture: team Grey');
select is(tests.err_as('cora', tests.art('grey', 1)), 'none', 'fixture: Grey archived');
select is(tests.err_as('cora', tests.cs('empty', 'Empty 068')), 'none', 'fixture: a season with no divisions');
select is(tests.err_as('cora', tests.cs('nt', 'NoTeams 068')), 'none', 'fixture: a season with a division but no team');
select is(tests.err_as('cora', tests.ad('nt', 'ntd', 'Only', 'age', 7, 8)), 'none', 'fixture: division Only in NoTeams 068');
select is(tests.err_as('dev', tests.cs('theirs', 'Theirs 068', null, null, 'Cubs 068')), 'none', 'fixture: a Cubs season');
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- A. The overload and its grants (R5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'create_season'$$), '1', '[R5] exactly one create_season overload exists');
select is(tests.q($$select p.pronargs from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'create_season'$$), '9', '[R5] ... with nine arguments');
select is(tests.q($$select p.pronargdefaults from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'create_season'$$), '1', '[R5] ... and one default (p_copy_teams)');
select is(tests.q($$select (select string_agg(r, ',' order by r) from (select unnest(array['anon','authenticated','service_role','api_service','sm_operator'])) x(r)
                              where has_function_privilege(r, 'app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid, boolean)', 'execute'))$$), 'authenticated',
  '[R5, §6.3] only authenticated can execute create_season');
select is(tests.q($$select has_function_privilege('public'::name, 'app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid, boolean)', 'execute')$$), 'false', '[§6.3] not public either');
select is(tests.q($$select (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'create_season' and p.prosecdef
                                and p.proconfig::text like '%search_path%')$$), '1', '[§6] create_season is security definer with an empty search_path');

-- ---------------------------------------------------------------------------------------------------------
-- B. Copy with teams (FR-008, US4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('cora', tests.cs('c1', 'Copy 068', 'src', true)), '1/0/season.created',
  '[FR-010, SC-005] a copy of 3 divisions and 3 active teams writes exactly one entry (season.created)');
select is(tests.q($$select count(*) from audit.entry where team_id is not null and action = 'team.added' and organization_ids @> array[tests.org_id('Bears 068')]$$), '4', '[FR-010, §3.4] a copy-create writes no team.added entries (only the four fixture adds exist)');
select is(tests.contents('c1'), 'D1:Blue,Red;D2:Green;D3:', '[FR-008] the copy has the divisions and the active teams in their divisions (Grey, archived, is not copied)');
select is(tests.contents('src'), 'D1:Blue,Red;D2:Green,Grey;D3:', '[FR-008] the source is unchanged');
select is(tests.q(format($$select count(*) from app.team t join app.team s on s.name = t.name and s.season_id = tests.uid('s068:src') where t.season_id = %s and t.id = s.id$$, tests.u_('c1'))), '0',
  '[R3] copied teams get fresh ids');
select is(tests.q(format($$select (count(*) filter (where created_by_adult_id = tests.uid('cora') and updated_by_adult_id = tests.uid('cora') and version = 1
                                                      and archived_at is null and organization_id = tests.org_id('Bears 068')))::text || '/' || count(*)
                             from app.team where season_id = %s$$, tests.u_('c1'))), '3/3', '[R3] copied teams: created and changed by the caller, version 1, active, in the org');
select is(tests.q(format($$select count(*) from app.team t join app.division d on d.id = t.division_id where t.season_id = %s and d.season_id <> t.season_id$$, tests.u_('c1'))), '0',
  '[§3.2] every copied team sits in a division of the new season');
select is(tests.ae($$e.after #> '{copiedFrom,teamCount}'$$), '3', '[FR-010, §3.4] copiedFrom.teamCount counts the teams created');
select is(tests.ae($$e.after #> '{copiedFrom,teams}'$$)::jsonb,
  '[{"name":"Blue","divisionName":"D1"},{"name":"Red","divisionName":"D1"},{"name":"Green","divisionName":"D2"}]'::jsonb,
  '[FR-010, §3.4] copiedFrom.teams lists every team created: divisions in order, then teams in natural order');
select is(tests.ae($$(e.after #> '{copiedFrom,divisionCount}')::text || '/' || (e.after #>> '{copiedFrom,name}')$$), '3/Src 068', '[§3.4] the 004 members of copiedFrom are still there');
select is(tests.ae($$(e.season_id = tests.uid('s068:c1') and e.team_id is null and e.division_id is null)$$), 'true', '[§3.4] the entry names the season only');
select is(tests.q(format($$select count(*) from app.division where season_id = %s and id not in (select id from app.division where season_id = tests.uid('s068:src'))$$, tests.u_('c1'))), '3',
  '[R3] copied divisions have fresh ids too');

-- ---------------------------------------------------------------------------------------------------------
-- C. Copy without teams = 004's payload
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('cora', tests.cs('c2', 'Copy2 068', 'src')), '1/0/season.created', '[FR-008] the eight-argument call form still works (default p_copy_teams = false)');
select is(tests.contents('c2'), 'D1:;D2:;D3:', '[FR-008] ... and copies the divisions only');
select is(tests.ae($$(e.after -> 'copiedFrom') ?| array['teamCount', 'teams']$$), 'false', '[§3.4] 004''s payload: no teamCount and no teams key when teams are not copied');
select is(tests.ae($$array(select jsonb_object_keys(e.after -> 'copiedFrom') order by 1)$$), '{divisionCount,divisions,name,seasonId}', '[§3.4] copiedFrom has exactly 004''s four members');
select is(tests.audit_delta_as('cora', tests.cs('c3', 'Copy3 068', 'src', false)), '1/0/season.created', '[FR-008] the nine-argument call with false behaves the same');
select is(tests.contents('c3'), 'D1:;D2:;D3:', '[FR-008] ... no teams');
select is(tests.ae($$(e.after -> 'copiedFrom') ?| array['teamCount', 'teams']$$), 'false', '[§3.4] ... and no teamCount key');
select is(tests.audit_delta_as('cora', tests.cs('plain', 'Plain 068')), '1/0/season.created', '[FR-008] a season with no source is as 004');
select is(tests.ae($$(e.after -> 'copiedFrom')::text$$), 'null', '[§3.4] ... copiedFrom is JSON null');

-- ---------------------------------------------------------------------------------------------------------
-- D. Edge cases
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('cora', tests.cs('c4', 'Copy4 068', 'nt', true)), '1/0/season.created', 'a source with divisions but no team, copy teams on');
select is(tests.ae($$(e.after #> '{copiedFrom,teamCount}')::text || '/' || (e.after #> '{copiedFrom,teams}')::text$$), '0/[]', '[§3.4] teamCount 0 and an empty list (possibly 0)');
select is(tests.contents('c4'), 'Only:', '[FR-008] the division is copied');
select is(tests.audit_delta_as('cora', tests.cs('c5', 'Copy5 068', 'empty', true)), '1/0/season.created', 'a source with no divisions at all, copy teams on');
select is(tests.ae($$(e.after #> '{copiedFrom,teamCount}')::text || '/' || (e.after #> '{copiedFrom,divisionCount}')::text$$), '0/0', '[§3.4] teamCount 0, divisionCount 0');
select is(tests.err_as('cora', tests.ars('src')), 'none', 'fixture: Src 068 archived');
select is(tests.err_as('cora', tests.cs('c6', 'Copy6 068', 'src', true)), 'none', '[Edge Cases] an archived season can be the source, teams included');
select is(tests.contents('c6'), 'D1:Blue,Red;D2:Green;D3:', '[Edge Cases] ... its active teams are copied');

-- replay
select is(tests.audit_delta_as('cora', tests.cs('c1', 'Copy 068', 'src', true)), '0/0/-', '[ADR 0014] replaying the same id writes nothing');
select is(tests.audit_delta_as('cora', tests.cs('c3', 'Anything', 'src', true)), '0/0/-', '[ADR 0014, Edge Cases] a replay whatever p_copy_teams says writes nothing');
select is(tests.contents('c3'), 'D1:;D2:;D3:', '[ADR 0014] ... and adds no teams to the earlier season');
select is(tests.q(format($$select count(*) from app.team where season_id = %s$$, tests.u_('c1'))), '3', '[ADR 0014] a replay does not duplicate teams');

-- validation and refusals; nothing is created
select is(tests.err_as('cora', tests.cs('v1', 'Valid1 068', null, true)), 'SM009', '[§6.2] copy teams without a source is refused (SM009)');
select is(tests.err_as('cora', tests.cs_null_teams('v2', 'Valid2 068', 'src')), 'SM009', '[§6.2] a null p_copy_teams is refused (SM009)');
select is(tests.err_as('cora', tests.cs('v3', 'Copy 068', 'src', true)), 'SM024', '[FR-001] a taken season name is refused (SM024), nothing copied');
select is(tests.err_as('cora', tests.cs('v4', 'Valid4 068', 'theirs', true)), 'SM023', '[Principle I, §6.2] another org''s source is gone (SM023)');
select is(tests.err_as('cora', tests.cs('v5', 'Valid5 068', 'nowhere', true)), 'SM023', '[§6.2] a source that does not exist is gone (SM023)');
select is(tests.q($$select count(*) from app.season where organization_id = tests.org_id('Bears 068') and name like 'Valid_ 068'$$), '0', '[FR-008] a refused call created no season');
select is(tests.q($$select count(*) from app.team where organization_id = tests.org_id('Bears 068') and name in ('Blue', 'Red', 'Green') and season_id not in (select id from app.season where name like 'Copy% 068' or name = 'Src 068')$$), '0',
  '[FR-008] ... and no stray team');
select is(tests.err_as('dev', tests.cs('v6', 'Valid6 068', 'src', true)), 'SM001', '[Principle I, §6.2] an admin of another org aimed at Bears: SM001');
select is(tests.err_as('cora', tests.cs('v7', 'Valid7 068', 'src', true, 'Cubs 068')), 'SM001', '[Principle I, §6.2] cora aimed at Cubs: SM001');

-- the 20-per-division limit holds in a copy (the source obeys the same rule)
select is(tests.err(format($$insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
                              select tests.org_id('Bears 068'), tests.uid('s068:c6'), d.id, 'X' || g, tests.uid('cora'), tests.uid('cora')
                                from generate_series(1, 18) g, app.division d where d.season_id = tests.uid('s068:c6') and d.name = 'D1'$$)), 'none',
  'fixture: the copy Copy6 068 holds 20 teams in D1');
select is(tests.q($$select count(*) from app.team t join app.division d on d.id = t.division_id where d.season_id = tests.uid('s068:c6') and d.name = 'D1'$$), '20', 'machinery: 20 in D1');
select is(tests.err_as('cora', tests.cs('c7', 'Copy7 068', 'c6', true)), 'none', '[FR-002] a source with 20 teams in a division copies all 20 (the limit is not exceeded)');
select is(tests.q(format($$select count(*) from app.team t join app.division d on d.id = t.division_id where d.season_id = %s and d.name = 'D1'$$, tests.u_('c7'))), '20', '[FR-002] ... 20 in the new D1');
select is(tests.ae($$e.after #> '{copiedFrom,teamCount}'$$), '21', '[§3.4] teamCount 21 (D1 has 20, D2 has Green)');

select * from finish();
rollback;
