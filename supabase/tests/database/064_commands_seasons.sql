-- 064_commands_seasons.sql  (T010, tests-first; FR-001..FR-005, FR-011, FR-014, Principle I; US1-2, US1-3, US1-6, US2-1..US2-4, US3-1, US3-4..US3-6, Edge Cases)
-- create_season, update_season, archive_season, restore_season and delete_season as the personas that matter
-- (data-model 004 §6.2: the order of refusals, replay, copy, no-op, the version returned). Source: data-model 004 §3.1, §6.2.
-- The world is built HERE: league "League 064" with Falcons 064 {pia, rex} and Hornets 064 {quin}, plus zed (no role); names
-- outside the data-model §9 seed, so this file passes before and after tests.seed_seasons() exists.
-- The order of refusals (§6.2 "in this order"): SM001/SM016 -> SM023 -> SM022 -> SM026 -> SM009 -> SM024/SM025/SM027 -> write.
-- Audit counts and payloads are 042's job; this file counts entries only where a replay or a no-op must write none.
begin;
select plan(161);

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
create function tests.w064() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['pia', 'rex', 'quin', 'zed'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('pia', 'Pia', 'Park', '+14155550641');
  perform tests.profile('rex', 'Rex', 'Rowe', '+14155550642');
  perform tests.profile('quin', 'Quin', 'Quade', '+14155550643');
  perform tests.profile('zed', 'Zed', 'Zane', '+14155550644');
  perform tests.become_owner();
  v_l := ops.create_league('League 064');
  perform ops.create_org(v_l, 'Falcons 064');
  perform ops.create_org(v_l, 'Hornets 064');
  perform tests.add_first_admin('Falcons 064', 'pia');
  perform tests.enroll_mfa('pia');
  perform tests.pass_mfa('pia');
  perform tests.add_admin('Falcons 064', 'pia', 'rex');
  perform tests.enroll_mfa('rex');
  perform tests.pass_mfa('rex');
  perform tests.add_first_admin('Hornets 064', 'quin');
  perform tests.enroll_mfa('quin');
  perform tests.pass_mfa('quin');
  perform tests.become_owner();
end $f$;

create function tests.u_(p text) returns text language sql immutable as $f$
  select case when p is null then 'null::uuid' else format('tests.uid(%L)', 's064:' || p) end
$f$;

create function tests.cs(p_id text, p_name text, p_org text default 'Falcons 064', p_start text default '2027-08-03', p_end text default '2027-11-14',
                         p_asof text default '2027-09-01', p_copy text default null, p_sport text default 'tackle_football') returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, %L::app.sport, %L::date, %L::date, %L::date, %s)',
                p_org, tests.u_(p_id), p_name, p_sport, p_start, p_end, p_asof, tests.u_(p_copy))
$f$;
create function tests.us(p_season text, p_ver int, p_patch text, p_org text default 'Falcons 064') returns text language sql as $f$
  select format('select app.update_season(tests.org_id(%L), %s, %s, %L::jsonb)', p_org, tests.u_(p_season), coalesce(p_ver::text, 'null'), p_patch)
$f$;
create function tests.ar(p_season text, p_ver int, p_org text default 'Falcons 064') returns text language sql as $f$
  select format('select app.archive_season(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_season), coalesce(p_ver::text, 'null'))
$f$;
create function tests.rs(p_season text, p_ver int, p_org text default 'Falcons 064') returns text language sql as $f$
  select format('select app.restore_season(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_season), coalesce(p_ver::text, 'null'))
$f$;
create function tests.ds(p_season text, p_ver int, p_org text default 'Falcons 064') returns text language sql as $f$
  select format('select app.delete_season(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_season), coalesce(p_ver::text, 'null'))
$f$;
create function tests.ad(p_season text, p_id text, p_name text, p_basis text, p_from int, p_to int, p_weight int default null, p_org text default 'Falcons 064')
returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), %s, %s, %L, %L::app.division_basis, %L::int, %L::int, %L::int)',
                p_org, tests.u_(p_season), tests.u_(p_id), p_name, p_basis, p_from, p_to, p_weight)
$f$;
-- the four versioned season commands aimed at one season (every one would succeed for an admin who may)
create function tests.scmds(p_season text, p_ver int, p_org text default 'Falcons 064') returns table (name text, sql text) language sql as $f$
  select * from (values ('update_season', tests.us(p_season, p_ver, '{"name":"Zed was here"}', p_org)),
                        ('archive_season', tests.ar(p_season, p_ver, p_org)),
                        ('restore_season', tests.rs(p_season, p_ver, p_org)),
                        ('delete_season', tests.ds(p_season, p_ver, p_org))) v(name, sql)
$f$;
-- '<id matches>/<replayed>' of a create_season / add_division result, as the persona
create function tests.res(p_persona text, p_sql text, p_col text, p_id text) returns text language sql as $f$
  select tests.q_as(p_persona, format('select (t.%s = %s)::text || ''/'' || t.replayed::text from (%s) t', p_col, tests.u_(p_id), p_sql))
$f$;
-- the version of a season, and a row summary
create function tests.v(p_season text) returns text language sql as $f$
  select tests.q(format('select version from app.season where id = %s', tests.u_(p_season)))
$f$;
create function tests.n_entries(p_action text, p_season text) returns text language sql as $f$
  select tests.q(format('select count(*) from audit.entry where action = %L and season_id = %s', p_action, tests.u_(p_season)))
$f$;
create function tests.n_seasons(p_season text) returns text language sql as $f$
  select tests.q(format('select count(*) from app.season where id = %s', tests.u_(p_season)))
$f$;

select is(tests.err($$select tests.w064()$$), 'none', 'fixture: Falcons 064 {pia, rex} and Hornets 064 {quin} in one league, zed with no role; every admin has a fresh MFA check');
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- 1. create_season (FR-001, FR-002, US1-2, US1-3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.cs('s1', 'Fall 064')), 'none', '[FR-001, US1-2] pia creates Fall 064');
select is(tests.q(format($$select name || '/' || sport::text || '/' || start_date || '/' || end_date || '/' || age_as_of || '/' || version
                              || '/' || (created_by_adult_id = tests.uid('pia'))::text || '/' || (updated_by_adult_id = tests.uid('pia'))::text
                              || '/' || (archived_at is null)::text || '/' || (copied_from_season_id is null)::text
                              || '/' || (organization_id = tests.org_id('Falcons 064'))::text
                         from app.season where id = %s$$, tests.u_('s1'))),
  'Fall 064/tackle_football/2027-08-03/2027-11-14/2027-09-01/1/true/true/true/true/true',
  '[FR-001, Key Entities] the row holds the fields as given, version 1, created and changed by pia, not archived, no source, in pia''s org');
select is(tests.res('pia', tests.cs('s2', 'Winter 064', p_start => '2027-11-01', p_end => '2028-02-28', p_asof => '2027-12-01', p_sport => 'cheer'), 'season_id', 's2'), 'true/false',
  '[FR-001, §6.2] create_season returns (the id it was given, replayed = false); a season across New Year is accepted (Edge Cases)');
select is(tests.err_as('pia', tests.ds('s2', 1)), 'none', 'fixture: Winter 064 is deleted again (the delete rules are tested in section 6); its name is free');
select is(tests.err_as('pia', tests.cs('s2', 'Winter 064', p_sport => 'cheer')), 'none', '[FR-005, §3.1] ... and the name can be used again once the season is deleted');

-- replay (R3, SI-10): the same id again is not a second season
select is(tests.res('pia', tests.cs('s1', 'Fall 064'), 'season_id', 's1'), 'true/true', '[US1-2, R3] the same create again: (id, replayed = true)');
select is(tests.n_seasons('s1') || '/' || tests.n_entries('season.created', 's1'), '1/1', '[R3, FR-012] ... one season and one season.created entry: a replay writes nothing');
select is(tests.res('pia', tests.cs('s1', 'Something Else 064', p_start => '2027-01-01', p_end => '2027-02-01', p_asof => '2027-01-01', p_sport => 'cheer'), 'season_id', 's1'),
  'true/true', '[SI-10, §6.2] a replay with different arguments returns the season as created, whatever the other arguments');
select is(tests.q(format($$select name || '/' || sport::text from app.season where id = %s$$, tests.u_('s1'))), 'Fall 064/tackle_football', '[SI-10] ... and changes nothing');
select is(tests.res('pia', tests.cs('s1', ''), 'season_id', 's1'), 'true/true', '[§6.2] a replay is answered before the arguments are validated (a blank name does not matter)');
select is(tests.res('rex', tests.cs('s1', 'Fall 064'), 'season_id', 's1'), 'true/true', '[R3] a co-admin''s retry with the same id is a replay too');
select is(tests.err_as('pia', tests.cs(null, 'No Id 064')), 'SM009', '[§6.2] a null id: SM009');
select is(tests.err_as('quin', tests.cs('h1', 'Hornet Fall 064', 'Hornets 064')), 'none', 'fixture: quin creates a season in Hornets 064');
select is(tests.err_as('pia', tests.cs('h1', 'Reused Id 064')), 'SM009', '[§6.2, Principle I] an id that is another org''s season: SM009 (not a replay, nothing revealed)');
select is(tests.n_seasons('h1'), '1', '[Principle I] ... and Hornets'' season is untouched');

-- names (Edge Cases "Same name twice")
select is(tests.err_as('pia', tests.cs('x1', 'Fall 064')), 'SM024', '[Edge Cases, §5.1] the same name in the org: SM024');
select is(tests.err_as('pia', tests.cs('x2', '  fALL 064  ')), 'SM024', '[Edge Cases, §5.1] ... case-insensitively and after trimming');
select is(tests.err_as('quin', tests.cs('h2', 'Fall 064', 'Hornets 064')), 'none', '[Edge Cases, §3.1] the same name in another org is fine');
select is(tests.err_as('pia', tests.cs('p1', '  Padded 064  ')), 'none', '[FR-001, §6.1] a name is trimmed: leading and trailing spaces are accepted');
select is(tests.q(format($$select name from app.season where id = %s$$, tests.u_('p1'))), 'Padded 064', '[FR-001, §3.1] ... and stored trimmed');
select is(tests.err_as('pia', tests.cs('p2', 'Padded 064')), 'SM024', '[Edge Cases] ... so the trimmed name is taken');
select is(tests.err_as('pia', tests.cs('v1', '')), 'SM009', '[FR-001, US1-6] an empty name: SM009');
select is(tests.err_as('pia', tests.cs('v2', '    ')), 'SM009', '[FR-001, US1-6] a blank name: SM009');
select is(tests.err_as('pia', tests.cs('v3', repeat('n', 61))), 'SM009', '[FR-001] 61 characters: SM009 (limit 60)');
select is(tests.err_as('pia', tests.cs('v4', repeat('n', 60))), 'none', '[FR-001] 60 characters: accepted');

-- other fields
select is(tests.err_as('pia', tests.cs('v5', 'No Sport 064', p_sport => null)), 'SM009', '[FR-001] no sport: SM009');
select is(tests.err_as('pia', tests.cs('v6', 'No Start 064', p_start => null)), 'SM009', '[FR-001, US1-6] no start date: SM009');
select is(tests.err_as('pia', tests.cs('v7', 'No End 064', p_end => null)), 'SM009', '[FR-001, US1-6] no end date: SM009');
select is(tests.err_as('pia', tests.cs('v8', 'No AsOf 064', p_asof => null)), 'SM009', '[FR-001, US1-6] no "as of" date: SM009');
select is(tests.err_as('pia', tests.cs('v9', 'Backwards 064', p_start => '2027-11-14', p_end => '2027-08-03')), 'SM009', '[FR-001, US1-6] end before start: SM009');
select is(tests.err_as('pia', tests.cs('v10', 'Early 064', p_start => '1999-12-31', p_end => '2000-02-01', p_asof => '2000-01-01')), 'SM009', '[SI-5] a start date before 2000-01-01: SM009');
select is(tests.err_as('pia', tests.cs('v11', 'Late 064', p_start => '2099-12-01', p_end => '2100-01-01', p_asof => '2099-12-01')), 'SM009', '[SI-5] an end date after 2099-12-31: SM009');
select is(tests.err_as('pia', tests.cs('v12', 'AsOf Early 064', p_asof => '1999-12-31')), 'SM009', '[SI-5] an "as of" date before 2000-01-01: SM009');
select is(tests.err_as('pia', tests.cs('v13', 'AsOf Late 064', p_asof => '2100-01-01')), 'SM009', '[SI-5] an "as of" date after 2099-12-31: SM009');
select is(tests.err_as('pia', tests.cs('b1', 'Lowest 064', p_start => '2000-01-01', p_end => '2000-01-01', p_asof => '2000-01-01')), 'none', '[SI-5] the lowest dates, a one-day season: accepted');
select is(tests.err_as('pia', tests.cs('b2', 'Highest 064', p_start => '2099-12-31', p_end => '2099-12-31', p_asof => '2099-12-31')), 'none', '[SI-5] the highest dates: accepted');
select is(tests.err_as('pia', tests.cs('o1', 'AsOf Before Start 064', p_start => '2027-09-15', p_end => '2027-11-14', p_asof => '2027-09-01')), 'none',
  '[Edge Cases "As of date outside the season"] an "as of" date (Sep 1) before the start (Sep 15) is accepted');
select is(tests.err_as('pia', tests.cs('o2', 'AsOf After End 064', p_start => '2027-09-15', p_end => '2027-11-14', p_asof => '2027-12-31')), 'none',
  '[Edge Cases "As of date outside the season"] an "as of" date after the end is accepted');
select is(tests.err_as('pia', tests.cs('o3', 'Two Current 064', p_start => '2027-08-03', p_end => '2027-11-14', p_sport => 'cheer')), 'none',
  '[Edge Cases "Two seasons at once"] a second season with the same dates but another sport is accepted');

-- who may (FR-011; 033 has the full table)
select is(tests.err_as('zed', tests.cs('z1', 'Zed Season 064')), 'SM001', '[FR-011, §6.2] an adult with no role: SM001');
select is(tests.err_as('quin', tests.cs('z2', 'Quin In Falcons 064')), 'SM001', '[FR-011, SC-003, §6.2] another org''s admin aimed at Falcons: SM001');
select is(tests.n_seasons('z1') || '/' || tests.n_seasons('z2'), '0/0', '[FR-011, SC-003] ... and nothing was created');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Copy (FR-002, US2-1..US2-4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.ad('s1', 'da', 'K–2nd', 'grade', 0, 2, 75)), 'none', 'fixture: Fall 064 gets K–2nd (grades 0-2, 75 lb)');
select is(tests.err_as('pia', tests.ad('s1', 'db', '3rd–4th', 'grade', 3, 4)), 'none', 'fixture: ... and 3rd–4th (grades 3-4, no limit)');
select is(tests.err_as('pia', tests.ad('s1', 'dc', '8U', 'age', 7, 8, 100)), 'none', 'fixture: ... and 8U (ages 7-8, 100 lb)');
select is(tests.res('pia', tests.cs('c1', 'Fall 064 Next', p_start => '2028-08-01', p_end => '2028-11-12', p_asof => '2028-09-01', p_copy => 's1'), 'season_id', 'c1'), 'true/false',
  '[US2-2, FR-002] create_season copying Fall 064: a new season');
select is(tests.q(format($$select name || '/' || start_date || '/' || end_date || '/' || age_as_of || '/' || (copied_from_season_id = %s)::text
                              || '/' || (created_by_adult_id = tests.uid('pia'))::text
                         from app.season where id = %s$$, tests.u_('s1'), tests.u_('c1'))),
  'Fall 064 Next/2028-08-01/2028-11-12/2028-09-01/true/true',
  '[US2-1, US2-2] the copy has the new name, dates and "as of" date (not the source''s) and records its source');
select is(tests.qrows(format($$select name || ':' || basis::text || ':' || range_from || ':' || range_to || ':' || coalesce(weight_limit_lb::text, '-')
                                 from app.division where season_id = %s$$, tests.u_('c1'))),
  tests.srt('K–2nd:grade:0:2:75', '3rd–4th:grade:3:4:-', '8U:age:7:8:100'),
  '[US2-2, FR-002] the copy has every division with the same name, basis, range and weight limit');
select is(tests.q(format($$select count(distinct id) from app.division where season_id in (%s, %s)$$, tests.u_('s1'), tests.u_('c1'))), '6',
  '[US2-2] ... as new rows (six distinct ids, none shared with the source)');
select is(tests.q(format($$select count(*) || '/' || max(version) from app.division where season_id = %s$$, tests.u_('c1'))), '3/1', '[US2-2] ... each at version 1');
select is(tests.q(format($$select count(*) from app.division d where d.season_id = %s and d.organization_id = tests.org_id('Falcons 064')
                              and d.created_by_adult_id = tests.uid('pia') and d.updated_by_adult_id = tests.uid('pia')$$, tests.u_('c1'))), '3',
  '[US2-2, Principle I] ... in the same org, created by the copier');
select is(tests.q(format($$select count(*) || '/' || s.version from app.division d, app.season s where d.season_id = s.id and s.id = %s group by s.version$$, tests.u_('s1'))), '3/1',
  '[US2-3] the source keeps its three divisions and its version');
select is(tests.res('pia', tests.cs('c1', 'Fall 064 Next', p_copy => 's1'), 'season_id', 'c1'), 'true/true', '[R3, US2-2] a retried copy-create is a replay');
select is(tests.q(format($$select count(*) from app.division where season_id = %s$$, tests.u_('c1'))), '3', '[R3] ... and does not copy the divisions again');
select is(tests.err_as('pia', tests.cs('c2', 'Copy Of Another Org 064', p_copy => 'h1')), 'SM023', '[US2-4, Principle I, §6.2] copying another org''s season: SM023 (it looks like a missing season)');
select is(tests.n_seasons('c2'), '0', '[US2-4, FR-002] ... and no season is created');
select is(tests.err_as('pia', tests.cs('c3', 'Copy Of Nothing 064', p_copy => 'nonexistent')), 'SM023', '[§6.2] copying a season that does not exist: SM023');
select is(tests.n_seasons('c3'), '0', '[FR-002] ... and no season is created');
select is(tests.err_as('pia', tests.cs('c4', 'Fall 064', p_copy => 's1')), 'SM024', '[Edge Cases, §6.2] a copy whose name is taken: SM024');
select is(tests.n_seasons('c4') || '/' || tests.q($$select count(*) from app.division where organization_id = tests.org_id('Falcons 064')$$), '0/6',
  '[FR-002] ... nothing is created, divisions included (Falcons 064 still holds 3 + 3 divisions): the season and its copies exist together or not at all');
select is(tests.err_as('pia', tests.cs('c5', 'Copy Of Empty 064', p_copy => 'p1')), 'none', '[§6.2] copying a season without divisions creates a season without divisions');
select is(tests.q(format($$select count(*) from app.division where season_id = %s$$, tests.u_('c5'))), '0', '[§6.2] ... none');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The gate and the order of refusals (FR-011, §6.2): SM001 -> SM023 -> SM022
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('zed', c.sql), 'SM001', format('[FR-011, SC-003] an adult with no role: %s is SM001', c.name)) from tests.scmds('s1', 1) c order by c.name;
select is(tests.err_as('quin', c.sql), 'SM001', format('[FR-011, SC-003] another org''s admin aimed at Falcons: %s is SM001', c.name)) from tests.scmds('s1', 1) c order by c.name;
select is(tests.err_as('zed', c.sql), 'SM001', format('[§6.2 order] a non-admin asking about a season that does not exist still gets SM001, not SM023: %s', c.name))
  from tests.scmds('nonexistent', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM023', format('[§6.2] a season that does not exist: %s is SM023', c.name)) from tests.scmds('nonexistent', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM023', format('[SC-003, §6.1] a season of another org under pia''s org id: %s is SM023, exactly like a missing one', c.name)) from tests.scmds('h1', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM023', format('[§6.2 order] a missing season with a stale version: %s is SM023, not SM022', c.name)) from tests.scmds('nonexistent', 99) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM022', format('[FR-014, §6.2] a stale version (season is at 1, asked 7): %s is SM022', c.name)) from tests.scmds('s1', 7) c order by c.name;
select is(tests.v('s1') || '/' || tests.v('h1'), '1/1', '[FR-011, FR-014] none of the refused commands changed a season');

-- ---------------------------------------------------------------------------------------------------------
-- 4. update_season (FR-004, FR-014, US3-1, US3-6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('pia', tests.us('s1', 1, '{"name":"Fall 064 B"}')), '2', '[FR-004, US3-1, §6.2] update_season returns the version after: 2');
select is(tests.q(format($$select name || '/' || version || '/' || (updated_by_adult_id = tests.uid('pia'))::text from app.season where id = %s$$, tests.u_('s1'))), 'Fall 064 B/2/true',
  '[FR-004, FR-014] the name changed, the version is 2, pia changed it');
select is(tests.q_as('rex', tests.us('s1', 2, '{"endDate":"2027-11-21"}')), '3', '[US3-1] a co-admin''s edit on the current version: 3');
select is(tests.q(format($$select end_date || '/' || (updated_by_adult_id = tests.uid('rex'))::text || '/' || (created_by_adult_id = tests.uid('pia'))::text
                             from app.season where id = %s$$, tests.u_('s1'))), '2027-11-21/true/true', '[FR-014, Key Entities] updated_by is rex, created_by stays pia');
select is(tests.err_as('pia', tests.us('s1', 2, '{"name":"Fall 064 Stale"}')), 'SM022', '[FR-014, US3-6] pia saves on version 2 after rex made it 3: SM022, not applied over rex''s change');
select is(tests.q(format($$select name || '/' || version from app.season where id = %s$$, tests.u_('s1'))), 'Fall 064 B/3', '[FR-014, US3-6] ... pia''s stale edit changed nothing');
select is(tests.q_as('pia', tests.us('s1', 3, '{"name":"Fall 064 B"}')), '3', '[§6.2] a patch with the current values is a no-op: it returns the current version (3)');
select is(tests.q_as('pia', tests.us('s1', 3, '{"name":"Fall 064 B","endDate":"2027-11-21","sport":"tackle_football","startDate":"2027-08-03","ageAsOf":"2027-09-01"}')), '3',
  '[§6.2] ... also when every key is given with its current value');
select is(tests.q_as('pia', tests.us('s1', 3, '{}')), '3', '[§6.2] an empty patch is a no-op too');
select is(tests.v('s1') || '/' || tests.n_entries('season.updated', 's1'), '3/2', '[§6.2, FR-012] no-ops write nothing: version still 3, two season.updated entries (pia''s and rex''s edits)');
select is(tests.err_as('pia', tests.us('s1', 3, '{"name":"Fall 064 Same Version"}')), 'none', 'fixture: an edit on the current version goes through');
select is(tests.q_as('pia', tests.us('s1', 4, '{"name":"Fall 064 B"}')), '5', 'fixture: the name goes back, version 5');
select is(tests.err_as('pia', tests.us('s1', 5, '{"name":"Winter 064"}')), 'SM024', '[Edge Cases, §6.2] renaming to a name another season holds: SM024');
select is(tests.err_as('pia', tests.us('s1', 5, '{"name":"WINTER 064"}')), 'SM024', '[Edge Cases] ... case-insensitively');
select is(tests.q_as('pia', tests.us('s1', 5, '{"name":"FALL 064 B"}')), '6', '[§6.2] a season may take its own name in another case (it is not "another season")');
select is(tests.q_as('pia', tests.us('s1', 6, '{"name":"  Fall 064 C  "}')), '7', '[§6.1] a padded name in a patch is trimmed');
select is(tests.q(format($$select name from app.season where id = %s$$, tests.u_('s1'))), 'Fall 064 C', '[FR-001] ... stored trimmed');
select is(tests.err_as('pia', tests.us('s1', 7, '{"colour":"red"}')), 'SM009', '[§6.2] an unknown key: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"name":5}')), 'SM009', '[§6.2] a key of the wrong type (name is a number): SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"startDate":"garbage"}')), 'SM009', '[§6.2] a date that is not a date: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"startDate":20270801}')), 'SM009', '[§6.2] a date given as a number: SM009');
select ok(tests.err_as('pia', tests.us('s1', 7, '{"sport":"rugby"}')) in ('SM009', '22P02'), '[§6.2, FR-001] a sport outside the list is refused (SM009; 22P02 from the enum cast is tolerated: §6.2 does not say)');
select is(tests.err_as('pia', tests.us('s1', 7, '{"startDate":"2027-12-01"}')), 'SM009', '[§6.2, US1-6] validated on the merged values: a start after the current end (2027-11-21): SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"endDate":"2027-07-01"}')), 'SM009', '[§6.2, US1-6] ... an end before the current start: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"name":""}')), 'SM009', '[§6.2, FR-001] an empty name: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, format('{"name":"%s"}', repeat('m', 61)))), 'SM009', '[§6.2, FR-001] a 61-character name: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"ageAsOf":"2100-01-01"}')), 'SM009', '[SI-5] an "as of" date after 2099-12-31: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"startDate":"1999-12-31","endDate":"2000-01-02"}')), 'SM009', '[SI-5] a start date before 2000-01-01: SM009');
select is(tests.err_as('pia', tests.us('s1', 7, '{"name":"Winter 064","endDate":"1999-01-01"}')), 'SM009', '[§6.2 order] an invalid field and a taken name together: SM009 (validation before SM024)');
select is(tests.q_as('pia', tests.us('s1', 7, '{"sport":"flag_football"}')), '8', '[FR-004] the sport can change: version 8');
select is(tests.q_as('pia', tests.us('s1', 8, '{"startDate":"2027-12-01","endDate":"2028-01-31"}')), '9', '[FR-004, Edge Cases] both dates move together, validated as a pair (a season across New Year): version 9');
select is(tests.q_as('pia', tests.us('s1', 9, '{"ageAsOf":"2030-01-01"}')), '10', '[Edge Cases "As of date outside the season"] the "as of" date may lie outside the season''s dates');
select is(tests.q(format($$select name || '/' || sport::text || '/' || start_date || '/' || end_date || '/' || age_as_of || '/' || version from app.season where id = %s$$, tests.u_('s1'))),
  'Fall 064 C/flag_football/2027-12-01/2028-01-31/2030-01-01/10', '[FR-004] the row holds every accepted change and none of the refused ones');
select is(tests.n_entries('season.updated', 's1'), '9', '[FR-012] the nine accepted edits (versions 2 to 10) wrote nine season.updated entries; the stale, invalid and no-op tries wrote none');

-- ---------------------------------------------------------------------------------------------------------
-- 5. archive_season, restore_season (FR-005, US3-4, US3-5, SI-6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.ar('s1', 9)), 'SM022', '[FR-014, §6.2] archive on a stale version: SM022');
select is(tests.q_as('pia', tests.ar('s1', 10)), '11', '[FR-005, US3-4, §6.2] archive_season returns the version after: 11');
select is(tests.q(format($$select (archived_at is not null)::text || '/' || (archived_by_adult_id = tests.uid('pia'))::text || '/' || (updated_by_adult_id = tests.uid('pia'))::text
                              || '/' || version from app.season where id = %s$$, tests.u_('s1'))), 'true/true/true/11',
  '[FR-005, §6.2] archived now, by pia, version 11');
select is(tests.err_as('pia', tests.ar('s1', 11)), 'SM026', '[§6.2] archiving an archived season: SM026');
select is(tests.err_as('pia', tests.us('s1', 11, '{"name":"Edited While Archived"}')), 'SM026', '[FR-004, FR-005, US3-4, §6.2] editing an archived season: SM026');
select is(tests.err_as('pia', tests.us('s1', 10, '{"name":"Edited While Archived"}')), 'SM022', '[§6.2 order] an archived season with a stale version: SM022 before SM026');
select is(tests.err_as('pia', tests.us('s1', 11, '{"endDate":"1999-01-01"}')), 'SM026', '[§6.2 order] an archived season with an invalid patch: SM026 before SM009');
select is(tests.err_as('pia', tests.us('s1', 11, '{"name":"Fall 064 C"}')), 'SM026', '[§6.2 order] an archived season with a patch that changes nothing: SM026 (the freeze is checked before the no-op)');
select is(tests.err_as('pia', tests.cs('a1', 'Fall 064 C')), 'SM024', '[Edge Cases, §5.1] an archived season keeps its name: SM024');
select is(tests.err_as('pia', tests.cs('a2', 'Copy Of Archived 064', p_copy => 's1')), 'none', '[§6.2] an archived season can be copied');
select is(tests.q(format($$select count(*) from app.division where season_id = %s$$, tests.u_('a2'))), '3', '[§6.2, US2-1] ... with its divisions');
select is(tests.err_as('pia', tests.ds('s1', 11)), 'SM026', '[FR-005, SI-6, §6.2 order] deleting an archived season that also has divisions: SM026 (restore first), before SM027');
select is(tests.err_as('pia', tests.rs('s1', 10)), 'SM022', '[FR-014, §6.2] restore on a stale version: SM022');
select is(tests.err_as('pia', tests.rs('o1', 1)), 'SM009', '[§6.2] restoring a season that is not archived: SM009');
select is(tests.q_as('pia', tests.rs('s1', 11)), '12', '[FR-005, US3-5, §6.2] restore_season returns the version after: 12');
select is(tests.q(format($$select (archived_at is null)::text || '/' || (archived_by_adult_id is null)::text || '/' || version from app.season where id = %s$$, tests.u_('s1'))), 'true/true/12',
  '[FR-005, US3-5] both archive columns are cleared');
select is(tests.err_as('pia', tests.rs('s1', 12)), 'SM009', '[§6.2] restoring twice: SM009');
select is(tests.q_as('pia', tests.us('s1', 12, '{"name":"Fall 064 D"}')), '13', '[US3-5] a restored season can be edited again');
select is(tests.err_as('zed', tests.ar('s1', 13)), 'SM001', '[FR-011] archive by a non-admin: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 6. delete_season (FR-005, US3-5, SI-6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.ds('s1', 13)), 'SM027', '[FR-005, US3-5, §6.2] a season with divisions cannot be deleted: SM027');
select is(tests.err_as('pia', tests.ds('p1', 5)), 'SM022', '[FR-014, §6.2] delete on a stale version: SM022');
select is(tests.q_as('pia', tests.ar('p1', 1)), '2', 'fixture: the empty season Padded 064 is archived');
select is(tests.err_as('pia', tests.ds('p1', 2)), 'SM026', '[FR-005, SI-6, §6.2] an archived empty season cannot be deleted: SM026 (restore first)');
select is(tests.q_as('pia', tests.rs('p1', 2)), '3', 'fixture: ... restored');
select is(tests.err_as('quin', tests.ds('p1', 3, 'Hornets 064')), 'SM023', '[SC-003, §6.1] quin deleting Falcons'' season under his own org id: SM023');
select is(tests.n_seasons('p1'), '1', '[SC-003] ... it is still there');
select is(tests.err_as('pia', tests.ds('p1', 3)), 'none', '[FR-005, US3-5, §6.2] an empty season that is not archived is deleted');
select is(tests.n_seasons('p1'), '0', '[FR-005] ... the row is gone');
select is(tests.err_as('pia', tests.ds('p1', 3)), 'SM023', '[§6.2] deleting it again: SM023');
select is(tests.err_as('pia', tests.cs('p3', 'Padded 064')), 'none', '[FR-005, §3.1] a deleted season''s name can be used again');
select is(tests.n_seasons('s1') || '/' || tests.n_seasons('h1'), '1/1', '[FR-005] the other seasons are untouched');

-- ---------------------------------------------------------------------------------------------------------
-- 011: a season's dates can't move past an event (data-model 011 §3.5, SM048 with the count). The world below is built relative to the org's today
-- (nothing here expires): season e1 runs today+30 .. today+120 with a team and p_n practices from d(10); season e0 only gives a taken name.
-- ---------------------------------------------------------------------------------------------------------
create function tests.d064(p_off int) returns text language sql stable as $f$ select (app.org_today(tests.org_id('Falcons 064')) + 30 + p_off)::text $f$;
create function tests.ev064(p_n int) returns void language plpgsql as $f$
declare i int;
begin
  perform tests.become_owner();
  perform tests.authenticate_as_adult('pia');
  perform app.create_season(tests.org_id('Falcons 064'), tests.uid('s064:e0'), 'Taken e0', 'tackle_football'::app.sport, tests.d064(0)::date, tests.d064(90)::date, tests.d064(0)::date, null);
  perform app.create_season(tests.org_id('Falcons 064'), tests.uid('s064:e1'), 'Events 064', 'tackle_football'::app.sport, tests.d064(0)::date, tests.d064(90)::date, tests.d064(0)::date, null);
  perform app.add_division(tests.org_id('Falcons 064'), tests.uid('s064:e1'), tests.uid('s064:e1d'), 'D1', 'grade'::app.division_basis, 0, 2, null);
  perform app.add_team(tests.org_id('Falcons 064'), tests.uid('s064:e1d'), tests.uid('s064:e1t'), 'Alpha');
  for i in 1..p_n loop
    perform app.add_team_events(tests.org_id('Falcons 064'), tests.uid('s064:e1t'), 'org', tests.uid('s064:e1ev' || i),
      jsonb_build_object('kind', 'practice', 'date', tests.d064(9 + i), 'startTime', '18:00', 'endTime', '19:30', 'arriveTime', null, 'location', 'Field', 'notes', null), null);
  end loop;
  perform tests.become_owner();
end $f$;
select is(tests.rb('select tests.ev064(1)', format($$tests.err_detail_as('pia', tests.us('e1', 1, %L))$$, format('{"endDate":"%s"}', tests.d064(5)))), 'SM048:1',
  '[011 §3.5, FR-002] shortening the season to end before its one event: SM048 with the count (1)');
select is(tests.rb('select tests.ev064(2)', format($$tests.err_detail_as('pia', tests.us('e1', 1, %L))$$, format('{"startDate":"%s","endDate":"%s"}', tests.d064(0), tests.d064(5)))), 'SM048:2',
  '[011 §3.5] two events outside the new end: SM048 with the count (2); a start date moved past the events is refused the same way');
select is(tests.rb('select tests.ev064(2)', format($$tests.err_as('pia', tests.us('e1', 1, %L))$$, format('{"endDate":"%s"}', tests.d064(89))))
          || '/' || tests.rb('select tests.ev064(2)', format($$tests.err_as('pia', tests.us('e1', 1, %L))$$, '{"name":"Renamed 064"}')),
  'none/none', '[011 §3.5] a change that keeps every event inside saves, and so does a rename with events present (the dates did not move)');
select is(tests.rb('select tests.ev064(1)', format($$tests.err_detail_as('pia', tests.us('e1', 1, %L))$$, format('{"name":"Taken e0","endDate":"%s"}', tests.d064(5)))), 'SM048:1',
  '[011 §3.5] the events check comes after assert_season_dates and before the name check: a taken name (SM024) and an event outside the new dates is SM048');

select * from finish();
rollback;
