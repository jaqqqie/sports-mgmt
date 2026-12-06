-- 067_commands_teams.sql  (T020, tests-first; FR-001..FR-004, FR-007, FR-010, FR-012; US1, US2, US3, US4)
-- add_team, update_team, archive_team, restore_team, delete_team and remove_division (the SM029 refusal) as the personas that
-- matter (data-model 005 §6.2: the order of refusals, replay, the 20 limit, the no-op, the version returned, audit payloads).
-- The world is built HERE: league "League 067" with Eagles 067 {pia, rex} and Owls 067 {quin}, plus zed (no role); names outside
-- the data-model §9 seed, so this file passes before and after tests.seed_teams() exists.
-- The order of refusals (§6.2): SM001/SM016 -> SM023 -> SM009 (null version) / SM022 -> SM026 -> SM030 -> SM009 / SM023 divisionId
-- -> SM024 -> SM028 -> write.
begin;
select plan(129);

create function tests.w067() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['pia', 'rex', 'quin', 'zed'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('pia', 'Pia', 'Park', '+14155550671');
  perform tests.profile('rex', 'Rex', 'Rowe', '+14155550672');
  perform tests.profile('quin', 'Quin', 'Quade', '+14155550673');
  perform tests.profile('zed', 'Zed', 'Zane', '+14155550674');
  perform tests.become_owner();
  v_l := ops.create_league('League 067');
  perform ops.create_org(v_l, 'Eagles 067');
  perform ops.create_org(v_l, 'Owls 067');
  perform tests.add_first_admin('Eagles 067', 'pia');
  perform tests.enroll_mfa('pia');
  perform tests.pass_mfa('pia');
  perform tests.add_admin('Eagles 067', 'pia', 'rex');
  perform tests.enroll_mfa('rex');
  perform tests.pass_mfa('rex');
  perform tests.add_first_admin('Owls 067', 'quin');
  perform tests.enroll_mfa('quin');
  perform tests.pass_mfa('quin');
  perform tests.become_owner();
end $f$;

create function tests.u_(p text) returns text language sql immutable as $f$
  select case when p is null then 'null::uuid' else format('tests.uid(%L)', 's067:' || p) end
$f$;

create function tests.cs(p_id text, p_name text, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, ''tackle_football''::app.sport, ''2027-08-03''::date, ''2027-11-14''::date, ''2027-09-01''::date, null::uuid)',
                p_org, tests.u_(p_id), p_name)
$f$;
create function tests.ars(p_season text, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select app.archive_season(tests.org_id(%L), %s, (select version from app.season where id = %s))', p_org, tests.u_(p_season), tests.u_(p_season))
$f$;
create function tests.ad(p_season text, p_id text, p_name text, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), %s, %s, %L, ''grade''::app.division_basis, 0, 2, null)',
                p_org, tests.u_(p_season), tests.u_(p_id), p_name)
$f$;
create function tests.rd(p_div text, p_ver int, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select app.remove_division(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_div), coalesce(p_ver::text, 'null'))
$f$;
-- team commands; p_div / p_id / p_team are the short ids of tests.u_ (or null)
create function tests.at(p_div text, p_id text, p_name text, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select * from app.add_team(tests.org_id(%L), %s, %s, %L)', p_org, tests.u_(p_div), tests.u_(p_id), p_name)
$f$;
create function tests.ut(p_team text, p_ver int, p_patch text, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select app.update_team(tests.org_id(%L), %s, %s, %L::jsonb)', p_org, tests.u_(p_team), coalesce(p_ver::text, 'null'), p_patch)
$f$;
create function tests.art(p_team text, p_ver int, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select app.archive_team(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_team), coalesce(p_ver::text, 'null'))
$f$;
create function tests.rt(p_team text, p_ver int, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select app.restore_team(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_team), coalesce(p_ver::text, 'null'))
$f$;
create function tests.dt(p_team text, p_ver int, p_org text default 'Eagles 067') returns text language sql as $f$
  select format('select app.delete_team(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_team), coalesce(p_ver::text, 'null'))
$f$;
create function tests.tv(p_team text) returns text language sql as $f$
  select tests.q(format('select version from app.team where id = %s', tests.u_(p_team)))
$f$;
-- '<id matches>/<replayed>' of an add_team result, as the persona
create function tests.res(p_persona text, p_sql text, p_id text) returns text language plpgsql as $f$
declare v text;
begin
  perform tests.act_as(p_persona);
  begin
    execute format('select (r.team_id = %s)::text || ''/'' || r.replayed::text from (%s) r', tests.u_(p_id), p_sql) into v;
  exception when others then
    v := 'ERROR:' || sqlstate;
  end;
  perform tests.become_owner();
  return v;
end $f$;
-- the newest audit entry of an action, one expression over it (alias e), as text
create function tests.ae(p_action text, p_expr text) returns text language sql as $f$
  select tests.q(format('select (%s)::text from (select * from audit.entry where action = %L order by id desc limit 1) e', p_expr, p_action))
$f$;
-- direct fillers (owner) to reach 20 teams quickly
create function tests.fill(p_season text, p_div text, p_prefix text, p_n int, p_org text default 'Eagles 067') returns text language sql as $f$
  select format($q$insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
                    select tests.org_id(%L), %s, %s, %L || g, tests.uid('pia'), tests.uid('pia') from generate_series(1, %s) g$q$,
                p_org, tests.u_(p_season), tests.u_(p_div), p_prefix, p_n)
$f$;

select is(tests.err($$select tests.w067()$$), 'none', 'fixture: two orgs in one league, pia and rex (Eagles), quin (Owls), zed with no role');

select is(tests.err_as('pia', tests.cs('a', 'Alpha 067')), 'none', 'fixture: season Alpha 067');
select is(tests.err_as('pia', tests.cs('b', 'Beta 067')), 'none', 'fixture: season Beta 067');
select is(tests.err_as('pia', tests.cs('z', 'Zulu 067')), 'none', 'fixture: season Zulu 067 (archived later)');
select is(tests.err_as('quin', tests.cs('o', 'Omega 067', 'Owls 067')), 'none', 'fixture: season Omega 067 (Owls)');
select is(tests.err_as('pia', tests.ad('a', 'da1', 'Alpha One')), 'none', 'fixture: division Alpha One');
select is(tests.err_as('pia', tests.ad('a', 'da2', 'Alpha Two')), 'none', 'fixture: division Alpha Two');
select is(tests.err_as('pia', tests.ad('b', 'db1', 'Beta One')), 'none', 'fixture: division Beta One (another season)');
select is(tests.err_as('pia', tests.ad('z', 'dz1', 'Zulu One')), 'none', 'fixture: division Zulu One');
select is(tests.err_as('quin', tests.ad('o', 'do1', 'Omega One', 'Owls 067')), 'none', 'fixture: division Omega One (Owls)');
select tests.become_owner();
create temp table base067 as select
  (select version from app.division where id = tests.uid('s067:da1')) dv,
  (select version from app.season where id = tests.uid('s067:a')) sv;
grant select on base067 to public;

-- ---------------------------------------------------------------------------------------------------------
-- A. add_team (US1; §6.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.res('pia', tests.at('da1', 't1', '  Navy  '), 't1'), 'true/false', '[FR-001, US1-1] add_team returns the id and replayed = false');
select is(tests.q(format($$select name from app.team where id = %s$$, tests.u_('t1'))), 'Navy', '[FR-001] the name is stored trimmed');
select is(tests.q(format($$select (created_by_adult_id = tests.uid('pia') and updated_by_adult_id = tests.uid('pia') and version = 1 and archived_at is null
                                   and season_id = tests.uid('s067:a') and organization_id = tests.org_id('Eagles 067'))::text from app.team where id = %s$$, tests.u_('t1'))), 'true',
  '[§6.2] created by the caller, version 1, active, season and org from the division');
select is(tests.audit_delta_as('rex', tests.at('da1', 't2', 'Gold')), '1/0/team.added', '[FR-010, SC-005] one team.added entry, no sensitive rows (rex)');
select is(tests.ae('team.added', $$e.after - 'teamId'$$)::jsonb,
  jsonb_build_object('name', 'Gold', 'divisionId', tests.uid('s067:da1'), 'divisionName', 'Alpha One', 'seasonName', 'Alpha 067'),
  '[FR-010, §3.4] team.added after = {seasonName, divisionId, divisionName, teamId, name}');
select is(tests.ae('team.added', $$(e.after ->> 'teamId' = tests.uid('s067:t2')::text and e.before is null)$$), 'true', '[§3.4] teamId in the payload, before null');
select is(tests.ae('team.added', $$(e.team_id = tests.uid('s067:t2') and e.division_id = tests.uid('s067:da1') and e.season_id = tests.uid('s067:a')
                                      and e.child_id is null and e.organization_ids = array[tests.org_id('Eagles 067')] and e.actor_adult_id = tests.uid('rex'))$$), 'true',
  '[§3.4] team_id, division_id, season_id set; child_id null; actor and org');
select is(tests.res('pia', tests.at('da2', 't2', 'Whatever'), 't2'), 'true/true', '[ADR 0014, §6.2] a replay with the same id is (id, true) whatever the other arguments are');
select is(tests.audit_delta_as('pia', tests.at('da2', 't2', 'Whatever')), '0/0/-', '[ADR 0014] a replay writes no audit entry');
select is(tests.q(format($$select name || '/' || division_id::text from app.team where id = %s$$, tests.u_('t2'))), 'Gold/' || tests.uid('s067:da1')::text, '[ADR 0014] and changes nothing');
select is(tests.q($$select ((select version from app.division where id = tests.uid('s067:da1')) || '/' || (select version from app.season where id = tests.uid('s067:a')))$$),
  (select dv || '/' || sv from base067), '[ADR 0014, §6.2] adding teams touches neither the division''s nor the season''s version');
select is(tests.err_as('pia', tests.at('da1', null, 'No id')), 'SM009', '[§6.2] a null id is refused (SM009)');
select is(tests.err_as('quin', tests.at('do1', 't1', 'Hijack', 'Owls 067')), 'SM009', '[§6.2] an id that belongs to another org''s team is refused (SM009)');
select is(tests.err_as('pia', tests.at('db1', 'tz', '')), 'SM009', '[FR-001] an empty name is refused (SM009)');
select is(tests.err_as('pia', tests.at('db1', 'tz', '   ')), 'SM009', '[FR-001] a blank name is refused (SM009)');
select is(tests.err_as('pia', tests.at('db1', 'tz', repeat('x', 41))), 'SM009', '[FR-001] 41 characters is refused (SM009)');
select is(tests.err_as('pia', tests.at('db1', 'tz', repeat('x', 40))), 'none', '[FR-001] 40 characters is fine');
select is(tests.err_as('pia', tests.at('da1', 'tn', 'navy')), 'SM024', '[FR-001, §6.2] a name taken in the season is refused (SM024), case-insensitively');
select is(tests.err_as('pia', tests.at('da2', 'tn', 'GOLD')), 'SM024', '[FR-001, §6.2] ... in another division of the season too');
select is(tests.err_as('pia', tests.at('db1', 'tn', 'Navy')), 'none', '[FR-001] the same name in another season is fine');
select is(tests.err_as('pia', tests.at('da1', 'tx1', 'Ghost')), 'none', 'fixture: Ghost (to be archived)');
select is(tests.err_as('pia', tests.art('tx1', 1)), 'none', 'fixture: Ghost archived');
select is(tests.err_as('pia', tests.at('da2', 'tx2', 'ghost')), 'SM024', '[FR-001, §6.2] archived teams still hold their name (SM024)');
select is(tests.err_as('pia', tests.at('do1', 'tg', 'Cross')), 'SM023', '[Principle I, §6.2] a division of another org is gone (SM023)');
select is(tests.err_as('pia', tests.at('nowhere', 'tg', 'Cross')), 'SM023', '[§6.2] a division that does not exist is gone (SM023)');
select is(tests.err_as('pia', tests.at('dz1', 'tz1', 'Zulu early')), 'none', 'fixture: a team in Zulu while it is open');
select is(tests.err_as('pia', tests.ars('z')), 'none', 'fixture: Zulu 067 archived');
select is(tests.err_as('pia', tests.at('dz1', 'tz2', 'Zulu late')), 'SM026', '[Edge Cases, §6.2] a team in an archived season is refused (SM026)');
-- the limit: Alpha One holds Navy, Gold, Ghost (3); 17 fillers make 20
select is(tests.err(tests.fill('a', 'da1', 'F', 17)), 'none', 'fixture: 17 more teams in Alpha One (20 in all, one archived)');
select is(tests.err_as('pia', tests.at('da1', 'tl', 'Twenty-first')), 'SM028', '[FR-002, §6.2] the 21st team (archived included) is refused (SM028)');
select is(tests.err_as('pia', tests.at('da1', 'tl', 'navy')), 'SM028', '[§6.2] limit before name: both apply, SM028 wins');
select is(tests.err_as('pia', tests.at('da2', 'tl', 'Twenty-first')), 'none', '[FR-002] another division is not limited');
select is(tests.err_as('zed', tests.at('da2', 'tr', 'Nope')), 'SM001', '[§6.2] no role: SM001');
select is(tests.err_as('quin', tests.at('da2', 'tr', 'Nope')), 'SM001', '[Principle I, §6.2] an admin of another org aimed at this org: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- B. update_team (US2; §6.2)
-- ---------------------------------------------------------------------------------------------------------
-- Alpha One: t1 Navy v1, t2 Gold v1; Alpha Two: tl 'Twenty-first' v1; Beta One: tz 40x, tn Navy
select is(tests.err_as('pia', tests.ut('t1', null, '{"name":"Navy 2"}')), 'SM009', '[ADR 0014, §6.2] a null expected version is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 9, '{"name":"Navy 2"}')), 'SM022', '[FR-012, §6.2] a stale version is refused (SM022)');
select is(tests.err_as('pia', tests.ut('tx1', 9, '{"name":"x"}')), 'SM022', '[§6.2] order: a stale version on an archived team is SM022, before SM030');
select is(tests.err_as('pia', tests.ut('tx1', 2, '{"name":"x"}')), 'SM030', '[FR-004, §6.2] an archived team is refused (SM030)');
select is(tests.err_as('pia', tests.ut('t1', 1, 'null')), 'SM009', '[§6.2] a patch that is not an object is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"colour":"red"}')), 'SM009', '[§6.2] an unknown key is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"name":5}')), 'SM009', '[§6.2] a name that is not a string is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"divisionId":null}')), 'SM009', '[§6.2] a null divisionId is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"divisionId":"not-a-uuid"}')), 'SM009', '[§6.2] a divisionId that is not a uuid is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"name":"  "}')), 'SM009', '[FR-001] a blank name is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"name":"gold"}')), 'SM024', '[FR-001, §6.2] renaming to a name another team of the season holds is refused (SM024)');
select is(tests.err_detail_as('pia', tests.ut('t1', 1, format('{"divisionId":"%s"}', tests.uid('s067:do1')))), 'SM023:divisionId',
  '[Principle I, §6.2] a move target of another org is gone: SM023 with detail divisionId');
select is(tests.err_detail_as('pia', tests.ut('t1', 1, format('{"divisionId":"%s"}', gen_random_uuid()))), 'SM023:divisionId', '[§6.2] a move target that does not exist: SM023, detail divisionId');
select is(tests.err_as('pia', tests.ut('t1', 1, '{"name":"x"}', 'Owls 067')), 'SM001', '[Principle I, §6.2] the org must be the caller''s admin org: SM001');
select is(tests.err_detail_as('quin', tests.ut('t1', 1, '{"name":"x"}', 'Owls 067')), 'SM023:', '[Principle I, §6.2] another org''s team id with the caller''s org is gone (SM023, no detail)');
select is(tests.err_as('pia', tests.ut('t1', 1, format('{"divisionId":"%s"}', tests.uid('s067:db1')))), 'SM009', '[FR-003, §6.2] a move to a division of another season is refused (SM009)');
select is(tests.err_as('pia', tests.ut('t2', 1, format('{"name":"Navy","divisionId":"%s"}', tests.uid('s067:da2')))), 'SM024', '[§6.2] order: SM024 before SM028 and before the write');
-- fill Alpha Two to 20 (1 + 19) to test moves into a full division
select is(tests.err(tests.fill('a', 'da2', 'G', 19)), 'none', 'fixture: Alpha Two holds 20 teams');
select is(tests.err_as('pia', tests.ut('t2', 1, format('{"divisionId":"%s"}', tests.uid('s067:da2')))), 'SM028', '[FR-002, §6.2] a move into a division with 20 teams is refused (SM028)');
select is(tests.audit_delta_as('pia', tests.ut('t1', 1, '{"name":"Navy"}')), '0/0/-', '[§6.2] a no-op (same name) writes nothing');
select is(tests.q_as('pia', tests.ut('t1', 1, '{"name":"Navy"}')), '1', '[§6.2] ... and returns the current version');
select is(tests.audit_delta_as('pia', tests.ut('t1', 1, '{}')), '0/0/-', '[§6.2] an empty patch is a no-op too');
select is(tests.q_as('pia', tests.ut('t1', 1, '{"name":"NAVY"}')), '2', '[§6.2] a change of case only is a rename (itself is not a clash); the version after is returned');
select is(tests.audit_delta_as('pia', tests.ut('t1', 2, '{"name":"Navy"}')), '1/0/team.updated', '[FR-010] a rename writes one team.updated entry');
select is(tests.ae('team.updated', $$jsonb_build_object('b', e.before, 'a', e.after)$$)::jsonb,
  jsonb_build_object('b', jsonb_build_object('name', 'NAVY'),
                     'a', jsonb_build_object('name', 'Navy', 'seasonName', 'Alpha 067', 'divisionName', 'Alpha One', 'teamName', 'Navy', 'changedFields', jsonb_build_array('name'))),
  '[FR-010, §3.4] rename payload: before {name}, after {name, seasonName, divisionName, teamName, changedFields}');
select is(tests.err(format($$delete from app.team where division_id = %s and name = 'G1'$$, tests.u_('da2'))), 'none', 'machinery: make room in Alpha Two');
select is(tests.audit_delta_as('pia', tests.ut('t2', 1, format('{"divisionId":"%s"}', tests.uid('s067:da2')))), '1/0/team.updated', '[US2-1, FR-010] a move writes one team.updated entry');
select is(tests.tv('t2'), '2', '[FR-012] the move bumped the team''s version');
select is(tests.ae('team.updated', $$jsonb_build_object('b', e.before, 'a', e.after, 'div', e.division_id = tests.uid('s067:da2'), 't', e.team_id = tests.uid('s067:t2'))$$)::jsonb,
  jsonb_build_object('b', jsonb_build_object('divisionId', tests.uid('s067:da1'), 'divisionName', 'Alpha One'),
                     'a', jsonb_build_object('divisionId', tests.uid('s067:da2'), 'seasonName', 'Alpha 067', 'divisionName', 'Alpha Two', 'teamName', 'Gold',
                                             'changedFields', jsonb_build_array('division')),
                     'div', true, 't', true),
  '[FR-010, §3.4] move payload; the entry''s division_id is the division after the move');
select is(tests.audit_delta_as('pia', tests.ut('t2', 2, format('{"name":"Gold Rush","divisionId":"%s"}', tests.uid('s067:da1')))), '1/0/team.updated',
  '[US2-3, FR-010] rename and move in one save write exactly one entry');
select is(tests.ae('team.updated', $$e.after -> 'changedFields'$$)::jsonb, '["name","division"]'::jsonb, '[§3.4] changedFields lists name, then division');
select is(tests.ae('team.updated', $$(e.before ?& array['name','divisionId','divisionName'])$$), 'true', '[§3.4] before carries both when both changed');
select is(tests.q($$select ((select version from app.division where id = tests.uid('s067:da1')) || '/' || (select version from app.season where id = tests.uid('s067:a')))$$),
  (select dv || '/' || sv from base067), '[ADR 0014, §6.2] moves and renames touch neither the division''s nor the season''s version');
select is(tests.err_as('pia', tests.ut('t1', 3, '{"name":"Navy 9"}')), 'none', '[US2] a fresh version succeeds (rex and pia both read version 3)');
select is(tests.err_as('rex', tests.ut('t1', 3, '{"name":"Navy 8"}')), 'SM022', '[FR-012, Edge Cases] the second admin with the same version loses (SM022)');
select is(tests.err_as('pia', tests.ut('tz1', 1, '{"name":"x"}')), 'SM026', '[Edge Cases, §6.2] a team of an archived season is refused (SM026)');
select is(tests.err_as('zed', tests.ut('t1', 1, '{"name":"x"}')), 'SM001', '[§6.2] no role: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- C. archive_team and restore_team (US3; §6.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.art('t1', null)), 'SM009', '[ADR 0014] archive with a null version: SM009');
select is(tests.err_as('pia', tests.art('t1', 1)), 'SM022', '[FR-012] archive with a stale version: SM022');
select is(tests.err_as('pia', tests.art('tz1', 1)), 'SM026', '[Edge Cases] archive in an archived season: SM026');
select is(tests.audit_delta_as('pia', tests.art('t1', 4)), '1/0/team.archived', '[FR-004, FR-010] archive writes one team.archived entry');
select is(tests.q(format($$select (archived_at is not null and archived_by_adult_id = tests.uid('pia') and updated_by_adult_id = tests.uid('pia'))::text || '/' || version from app.team where id = %s$$, tests.u_('t1'))),
  'true/5', '[FR-004, FR-012] archived by the caller; the version bumped');
select is(tests.ae('team.archived', $$jsonb_build_object('b', e.before, 'a', e.after)$$)::jsonb,
  jsonb_build_object('b', jsonb_build_object('archived', false),
                     'a', jsonb_build_object('archived', true, 'seasonName', 'Alpha 067', 'divisionName', 'Alpha One', 'teamName', 'Navy 9')),
  '[FR-010, §3.4] team.archived payload');
select is(tests.err_as('pia', tests.art('t1', 5)), 'SM030', '[FR-004, §6.2] archiving an archived team: SM030');
select is(tests.err_as('pia', tests.ut('t1', 5, '{"name":"Zzz"}')), 'SM030', '[FR-004, §6.2] an archived team cannot be edited (SM030)');
select is(tests.err_as('pia', tests.dt('t1', 5)), 'SM030', '[FR-004, §6.2] ... nor deleted before it is restored (SM030)');
select is(tests.err_as('pia', tests.rt('tn', 1)), 'SM009', '[§6.2] restoring a team that is not archived: SM009');
select is(tests.err_as('pia', tests.rt('t1', 1)), 'SM022', '[FR-012] restore with a stale version: SM022');
select is(tests.err_as('pia', tests.rt('t1', null)), 'SM009', '[ADR 0014] restore with a null version: SM009');
select is(tests.audit_delta_as('pia', tests.rt('t1', 5)), '1/0/team.restored', '[FR-004, FR-010] restore writes one team.restored entry');
select is(tests.q(format($$select (archived_at is null and archived_by_adult_id is null)::text || '/' || version from app.team where id = %s$$, tests.u_('t1'))), 'true/6',
  '[FR-004, FR-012] restored; the version bumped');
select is(tests.ae('team.restored', $$jsonb_build_object('b', e.before, 'a', e.after)$$)::jsonb,
  jsonb_build_object('b', jsonb_build_object('archived', true),
                     'a', jsonb_build_object('archived', false, 'seasonName', 'Alpha 067', 'divisionName', 'Alpha One', 'teamName', 'Navy 9')),
  '[FR-010, §3.4] team.restored payload');
select is(tests.err_as('pia', tests.art('tx1', 2)), 'SM030', '[FR-004] Ghost is archived already (SM030)');
select is(tests.err_as('pia', tests.rt('tx1', 2)), 'none', '[FR-004, §6.2] a restored team keeps its name and its slot: no SM024 or SM028 (Alpha One is full)');
select is(tests.err_as('pia', tests.rt('tz1', 1)), 'SM026', '[Edge Cases] restore in an archived season: SM026');
select is(tests.err_as('quin', tests.art('t1', 6, 'Owls 067')), 'SM023', '[Principle I] another org''s team: SM023');
select is(tests.err_as('zed', tests.rt('t1', 1)), 'SM001', '[§6.2] no role: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- D. delete_team and remove_division (US3; FR-004, FR-007)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.dt('tn', null)), 'SM009', '[ADR 0014] delete with a null version: SM009');
select is(tests.err_as('pia', tests.dt('tn', 7)), 'SM022', '[FR-012] delete with a stale version: SM022');
select is(tests.err_as('pia', tests.dt('tz1', 1)), 'SM026', '[Edge Cases] delete in an archived season: SM026');
select is(tests.err_as('pia', tests.art('tn', 1)), 'none', 'fixture: Navy in Beta archived');
select is(tests.err_as('pia', tests.dt('tn', 2)), 'SM030', '[FR-004, §6.2] delete of an archived team: SM030');
select is(tests.err_as('pia', tests.rt('tn', 2)), 'none', 'fixture: Navy in Beta restored');
-- Beta One now holds tz (40 x) and tn (Navy)
select is(tests.err_as('pia', tests.rd('db1', 1)), 'SM029', '[FR-007, §6.2] a division with teams is not removed (SM029)');
select is(tests.err_detail_as('pia', tests.rd('db1', 1)), 'SM029:2', '[FR-007, §6.2] the detail is the number of teams');
select is(tests.err_as('pia', tests.art('tz', 1)), 'none', 'fixture: tz archived');
select is(tests.err_detail_as('pia', tests.rd('db1', 1)), 'SM029:2', '[FR-007, §6.2] archived teams count');
select is(tests.audit_delta_as('pia', tests.dt('tn', 3)), '1/0/team.deleted', '[FR-004, FR-010] delete writes one team.deleted entry');
select is(tests.q(format($$select count(*) from app.team where id = %s$$, tests.u_('tn'))), '0', '[FR-004] the team is gone');
select is(tests.ae('team.deleted', $$jsonb_build_object('b', e.before, 'a', e.after, 'div', e.division_id = tests.uid('s067:db1'), 't', e.team_id = tests.uid('s067:tn'))$$)::jsonb,
  jsonb_build_object('b', jsonb_build_object('seasonName', 'Beta 067', 'divisionId', tests.uid('s067:db1'), 'divisionName', 'Beta One',
                                            'teamId', tests.uid('s067:tn'), 'name', 'Navy', 'endedStaffCount', 0),
                     'a', null, 'div', true, 't', true),
  '[FR-010, §3.4] team.deleted: before has every field, after null; the entry carries the team and its division');
select is(tests.err_as('pia', tests.dt('tn', 3)), 'SM023', '[§6.2] deleting it again: gone (SM023)');
select is(tests.err_as('pia', tests.rt('tz', 2)), 'none', 'machinery: restore tz so it can be deleted');
select is(tests.err_as('pia', tests.dt('tz', 3)), 'none', 'fixture: tz deleted, Beta One is empty');
select is(tests.audit_delta_as('pia', tests.rd('db1', 1)), '1/0/division.removed', '[FR-007] a division is removed after its last team is deleted');
select is(tests.err_as('pia', tests.at('db1', 'tafter', 'After')), 'SM023', '[Edge Cases, §6.2] adding a team to the removed division: gone (SM023)');
select is(tests.err_as('quin', tests.dt('t1', 6)), 'SM001', '[Principle I] Owls'' admin aimed at Eagles: SM001');
select is(tests.err_as('zed', tests.dt('t1', 6)), 'SM001', '[§6.2] no role: SM001');
select is(tests.q($$select count(*) from app.notice where kind::text like 'team%'$$), '0', '[FR-011] no team notices');

-- ---------------------------------------------------------------------------------------------------------
-- 011: events keep a team in place (data-model 011 §3.5): move and archive count the events still to come (SM047 with the count, after the players
-- check, which 086 and 091 cover), delete counts every event, before the staff check. Relative dates: season e1 runs today+30 .. today+120 and
-- nothing here expires. tA: one practice; tM: two practices, one cancelled; tB: one cancelled practice; tC: one cancelled practice and a pending coach invite.
-- ---------------------------------------------------------------------------------------------------------
create function tests.d067(p_off int) returns text language sql stable as $f$ select (app.org_today(tests.org_id('Eagles 067')) + 30 + p_off)::text $f$;
create function tests.ev067() returns void language plpgsql as $f$
declare t text; i int; v_org uuid := tests.org_id('Eagles 067');
begin
  perform tests.become_owner();
  perform tests.authenticate_as_adult('pia');
  perform app.create_season(v_org, tests.uid('s067:e1'), 'Events 067', 'tackle_football'::app.sport, tests.d067(0)::date, tests.d067(90)::date, tests.d067(0)::date, null);
  perform app.add_division(v_org, tests.uid('s067:e1'), tests.uid('s067:ed1'), 'D1', 'grade'::app.division_basis, 0, 2, null);
  perform app.add_division(v_org, tests.uid('s067:e1'), tests.uid('s067:ed2'), 'D2', 'grade'::app.division_basis, 3, 5, null);
  foreach t in array array['tA', 'tM', 'tB', 'tC'] loop
    perform app.add_team(v_org, tests.uid('s067:ed1'), tests.uid('s067:' || t), 'Team ' || t);
  end loop;
  for i in 1..5 loop
    perform app.add_team_events(v_org, tests.uid('s067:' || (array['tA', 'tM', 'tM', 'tB', 'tC'])[i]), 'org', tests.uid('s067:ev' || i),
      jsonb_build_object('kind', 'practice', 'date', tests.d067(9 + i), 'startTime', '18:00', 'endTime', '19:30', 'arriveTime', null, 'location', 'Field', 'notes', null), null);
  end loop;
  -- tM's second practice, tB's and tC's only one: cancelled (they stay on the schedule)
  perform app.cancel_team_event(v_org, tests.uid('s067:ev3'), 'org', 1, 'weather', null);
  perform app.cancel_team_event(v_org, tests.uid('s067:ev4'), 'org', 1, 'weather', null);
  perform app.cancel_team_event(v_org, tests.uid('s067:ev5'), 'org', 1, 'weather', null);
  perform app.create_admin_invite(v_org, tests.uid('s067:inv'), 'zed', 'email'::app.contact_kind, 'zed@invite.example.test', tests.admin_token('zed'), 'coach',
    tests.uid('s067:tC'), 'head'::app.team_position);
  perform tests.become_owner();
end $f$;
select is(tests.rb('select tests.ev067()', $$tests.err_detail_as('pia', tests.art('tA', 1))$$), 'SM047:1',
  '[011 §3.5, FR-007] archiving a team with an event still to come: SM047 with the count (1)');
select is(tests.rb('select tests.ev067()', $$tests.err_detail_as('pia', tests.art('tM', 1))$$), 'SM047:1',
  '[011 §3.5] the count is of events to come that are NOT cancelled: tM has two events, one cancelled: 1');
select is(tests.rb('select tests.ev067()', $$tests.err_as('pia', tests.art('tB', 1))$$), 'none',
  '[011 §3.5, US6] a team whose events are all cancelled archives (cancelled events stay readable on the archived team)');
select is(tests.rb('select tests.ev067()', format($$tests.err_detail_as('pia', tests.ut('tA', 1, %L))$$, format('{"divisionId":"%s"}', tests.uid('s067:ed2')))), 'SM047:1',
  '[011 §3.5] moving a team with an event to come to another division: SM047 (the events belong to the team, and so do the divisions of its season)');
select is(tests.rb('select tests.ev067()', $$tests.err_detail_as('pia', tests.dt('tB', 1))$$), 'SM047:1',
  '[011 §3.5] deleting a team counts EVERY event, cancelled included: SM047 with the count (1)');
select is(tests.rb('select tests.ev067()', $$tests.err_as('pia', tests.dt('tC', 1))$$), 'SM047',
  '[011 §3.5] the events check comes before the staff check: tC has a pending coach invite as well and is refused with SM047, not SM032');
select is(tests.rb('select tests.ev067()', $$tests.err_as('pia', tests.ut('tA', 1, '{"name":"Renamed tA"}'))$$), 'none',
  '[011 §3.5] a rename with events present saves (only a division move is refused)');

select * from finish();
rollback;
