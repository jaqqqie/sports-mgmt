-- 065_commands_divisions.sql  (T010, tests-first; FR-007..FR-009, FR-011, FR-014, Principle I; US1-4..US1-6, US3-2, US3-3, US3-6, Edge Cases)
-- add_division, update_division and remove_division as the personas that matter (data-model 004 §6.2: the order of refusals,
-- replay, the 30 limit, the no-op, the version returned). Source: data-model 004 §3.2, §6.2.
-- Also asserts what the spec ALLOWS is accepted: overlapping divisions (3rd-4th and 4th-5th in one season; Edge Cases).
-- The world is built HERE: league "League 065" with Eagles 065 {pia, rex} and Owls 065 {quin}, plus zed (no role); names outside
-- the data-model §9 seed, so this file passes before and after tests.seed_seasons() exists.
-- The order of refusals (§6.2): SM001/SM016 -> SM023 -> SM022 (update/remove) -> SM026 -> SM009 -> SM025 (add: 30 first) -> SM024 -> write.
begin;
select plan(133);

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
create function tests.w065() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['pia', 'rex', 'quin', 'zed'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('pia', 'Pia', 'Park', '+14155550651');
  perform tests.profile('rex', 'Rex', 'Rowe', '+14155550652');
  perform tests.profile('quin', 'Quin', 'Quade', '+14155550653');
  perform tests.profile('zed', 'Zed', 'Zane', '+14155550654');
  perform tests.become_owner();
  v_l := ops.create_league('League 065');
  perform ops.create_org(v_l, 'Eagles 065');
  perform ops.create_org(v_l, 'Owls 065');
  perform tests.add_first_admin('Eagles 065', 'pia');
  perform tests.enroll_mfa('pia');
  perform tests.pass_mfa('pia');
  perform tests.add_admin('Eagles 065', 'pia', 'rex');
  perform tests.enroll_mfa('rex');
  perform tests.pass_mfa('rex');
  perform tests.add_first_admin('Owls 065', 'quin');
  perform tests.enroll_mfa('quin');
  perform tests.pass_mfa('quin');
  perform tests.become_owner();
end $f$;

create function tests.u_(p text) returns text language sql immutable as $f$
  select case when p is null then 'null::uuid' else format('tests.uid(%L)', 's065:' || p) end
$f$;

create function tests.cs(p_id text, p_name text, p_org text default 'Eagles 065') returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, ''tackle_football''::app.sport, ''2027-08-03''::date, ''2027-11-14''::date, ''2027-09-01''::date, null::uuid)',
                p_org, tests.u_(p_id), p_name)
$f$;
create function tests.ar(p_season text, p_ver int, p_org text default 'Eagles 065') returns text language sql as $f$
  select format('select app.archive_season(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_season), coalesce(p_ver::text, 'null'))
$f$;
create function tests.ad(p_season text, p_id text, p_name text, p_basis text default 'grade', p_from int default 0, p_to int default 2,
                         p_weight int default null, p_org text default 'Eagles 065') returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), %s, %s, %L, %L::app.division_basis, %L::int, %L::int, %L::int)',
                p_org, tests.u_(p_season), tests.u_(p_id), p_name, p_basis, p_from, p_to, p_weight)
$f$;
create function tests.ud(p_div text, p_ver int, p_patch text, p_org text default 'Eagles 065') returns text language sql as $f$
  select format('select app.update_division(tests.org_id(%L), %s, %s, %L::jsonb)', p_org, tests.u_(p_div), coalesce(p_ver::text, 'null'), p_patch)
$f$;
create function tests.rd(p_div text, p_ver int, p_org text default 'Eagles 065') returns text language sql as $f$
  select format('select app.remove_division(tests.org_id(%L), %s, %s)', p_org, tests.u_(p_div), coalesce(p_ver::text, 'null'))
$f$;
-- the two versioned division commands aimed at one division (both would succeed for an admin who may)
create function tests.dcmds(p_div text, p_ver int, p_org text default 'Eagles 065') returns table (name text, sql text) language sql as $f$
  select * from (values ('update_division', tests.ud(p_div, p_ver, '{"name":"Zed was here"}', p_org)),
                        ('remove_division', tests.rd(p_div, p_ver, p_org))) v(name, sql)
$f$;
-- '<id matches>/<replayed>' of an add_division result, as the persona
create function tests.res(p_persona text, p_sql text, p_col text, p_id text) returns text language sql as $f$
  select tests.q_as(p_persona, format('select (t.%s = %s)::text || ''/'' || t.replayed::text from (%s) t', p_col, tests.u_(p_id), p_sql))
$f$;
create function tests.dv(p_div text) returns text language sql as $f$
  select tests.q(format('select version from app.division where id = %s', tests.u_(p_div)))
$f$;
create function tests.sv(p_season text) returns text language sql as $f$
  select tests.q(format('select version from app.season where id = %s', tests.u_(p_season)))
$f$;
create function tests.n_div(p_div text) returns text language sql as $f$
  select tests.q(format('select count(*) from app.division where id = %s', tests.u_(p_div)))
$f$;
create function tests.n_entries(p_action text, p_div text) returns text language sql as $f$
  select tests.q(format('select count(*) from audit.entry where action = %L and division_id = %s', p_action, tests.u_(p_div)))
$f$;
create function tests.row_of(p_div text) returns text language sql as $f$
  select tests.q(format($q$select name || '/' || basis::text || '/' || range_from || '/' || range_to || '/' || coalesce(weight_limit_lb::text, '-') || '/' || version
                           from app.division where id = %s$q$, tests.u_(p_div)))
$f$;

select is(tests.err($$select tests.w065()$$), 'none', 'fixture: Eagles 065 {pia, rex} and Owls 065 {quin} in one league, zed with no role; every admin has a fresh MFA check');
select tests.become_owner();
select is(tests.err_as('pia', tests.cs('sa', 'Div Season A')), 'none', 'fixture: season Div Season A (Eagles)');
select is(tests.err_as('pia', tests.cs('sb', 'Div Season B')), 'none', 'fixture: season Div Season B (Eagles)');
select is(tests.err_as('quin', tests.cs('h', 'Owl Season', 'Owls 065')), 'none', 'fixture: season Owl Season (Owls)');
select is(tests.err_as('quin', tests.ad('h', 'hd', 'Owl Div', 'grade', 0, 2, p_org => 'Owls 065')), 'none', 'fixture: a division in Owl Season');

-- ---------------------------------------------------------------------------------------------------------
-- 1. add_division (FR-007, US1-4, US1-5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.ad('sa', 'd1', 'K–2nd', 'grade', 0, 2, 75)), 'none', '[FR-007, US1-4] pia adds K–2nd (grades 0-2, 75 lb)');
select is(tests.row_of('d1'), 'K–2nd/grade/0/2/75/1', '[FR-007] the row holds name, basis, range and limit as given, version 1');
select is(tests.q(format($$select (created_by_adult_id = tests.uid('pia'))::text || '/' || (updated_by_adult_id = tests.uid('pia'))::text
                              || '/' || (organization_id = tests.org_id('Eagles 065'))::text || '/' || (season_id = %s)::text from app.division where id = %s$$,
                         tests.u_('sa'), tests.u_('d1'))), 'true/true/true/true', '[FR-007, Principle I] created and changed by pia, in the season''s org and season');
select is(tests.res('pia', tests.ad('sa', 'd2', '3rd–4th', 'grade', 3, 4), 'division_id', 'd2'), 'true/false',
  '[§6.2] add_division returns (the id it was given, replayed = false); the weight limit is optional (US1-4)');
select is(tests.row_of('d2'), '3rd–4th/grade/3/4/-/1', '[FR-007] a division without a weight limit stores none');
select is(tests.err_as('pia', tests.ad('sa', 'd3', '4th–5th', 'grade', 4, 5, 110)), 'none',
  '[Edge Cases "Overlapping divisions"] 4th–5th overlaps 3rd–4th and is accepted: no warning, no refusal');
select is(tests.qrows(format($$select name from app.division where season_id = %s$$, tests.u_('sa'))), tests.srt('K–2nd', '3rd–4th', '4th–5th'),
  '[Edge Cases] ... all three divisions exist, overlapping ones included');
select is(tests.err_as('pia', tests.ad('sa', 'd4', 'Same range other name', 'grade', 3, 4)), 'none', '[Edge Cases] a second division with exactly the same range and another name is accepted');
select is(tests.err_as('pia', tests.ad('sa', 'd5', '8U', 'age', 7, 8)), 'none', '[FR-007, US1-5] a division by age (ages 7-8)');
select is(tests.row_of('d5'), '8U/age/7/8/-/1', '[FR-007, US1-5] ... stores basis age and its range');
select is(tests.sv('sa'), '1', '[§6.2] adding divisions does not touch the season''s version (no conflict with someone editing the season''s fields)');

-- replay (R3)
select is(tests.res('pia', tests.ad('sa', 'd1', 'K–2nd', 'grade', 0, 2, 75), 'division_id', 'd1'), 'true/true', '[R3, §6.2] the same add again: (id, replayed = true)');
select is(tests.q(format($$select count(*) from app.division where season_id = %s and name = 'K–2nd'$$, tests.u_('sa'))), '1', '[R3] ... still one division');
select is(tests.res('pia', tests.ad('sa', 'd1', 'Something else', 'age', 9, 10, 200), 'division_id', 'd1'), 'true/true', '[§6.2] a replay with different arguments is still a replay');
select is(tests.row_of('d1'), 'K–2nd/grade/0/2/75/1', '[§6.2] ... and changes nothing');
select is(tests.err_as('pia', tests.ad('sa', null, 'No id')), 'SM009', '[§6.2] a null id: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'hd', 'Reused id')), 'SM009', '[§6.2, Principle I] an id that is another org''s division: SM009');
select is(tests.n_div('hd'), '1', '[Principle I] ... and the other org''s division is untouched');

-- names
select is(tests.err_as('pia', tests.ad('sa', 'x1', 'K–2nd')), 'SM024', '[Edge Cases, §5.1] the same division name in the season: SM024');
select is(tests.err_as('pia', tests.ad('sa', 'x2', ' k–2ND ')), 'SM024', '[Edge Cases, §5.1] ... case-insensitively and after trimming');
select is(tests.err_as('pia', tests.ad('sb', 'x3', 'K–2nd', 'grade', 0, 2, 75)), 'none', '[Edge Cases, §3.2] the same name in another season of the org is fine');
select is(tests.err_as('quin', tests.ad('h', 'x4', 'K–2nd', 'grade', 0, 2, 75, 'Owls 065')), 'none', '[Edge Cases] ... and in another org''s season');
select is(tests.err_as('pia', tests.ad('sa', 'p1', '  Padded  ')), 'none', '[FR-007, §6.1] a division name is trimmed');
select is(tests.row_of('p1'), 'Padded/grade/0/2/-/1', '[FR-007] ... stored trimmed');

-- validation (US1-6)
select is(tests.err_as('pia', tests.ad('sa', 'v1', '')), 'SM009', '[FR-007, US1-6] an empty name: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v2', '   ')), 'SM009', '[FR-007, US1-6] a blank name: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v3', repeat('d', 41))), 'SM009', '[FR-007] 41 characters: SM009 (limit 40)');
select is(tests.err_as('pia', tests.ad('sa', 'v4', repeat('d', 40))), 'none', '[FR-007] 40 characters: accepted');
select is(tests.err_as('pia', tests.ad('sa', 'v5', 'Grade 13', 'grade', 0, 13)), 'SM009', '[FR-007, US1-6] grade 13: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v6', 'Grade -1', 'grade', -1, 2)), 'SM009', '[FR-007, US1-6] grade -1 (pre-K is out of scope): SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v7', 'All grades', 'grade', 0, 12)), 'none', '[FR-007] K to 12th: accepted');
select is(tests.err_as('pia', tests.ad('sa', 'v8', 'Age 2', 'age', 2, 8)), 'SM009', '[FR-007, US1-6] age 2: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v9', 'Age 20', 'age', 3, 20)), 'SM009', '[FR-007, US1-6] age 20: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v10', 'All ages', 'age', 3, 19)), 'none', '[FR-007] ages 3 to 19: accepted');
select is(tests.err_as('pia', tests.ad('sa', 'v11', 'Reversed', 'grade', 5, 4)), 'SM009', '[FR-007, US1-6] from after to: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v12', 'Single grade', 'grade', 5, 5)), 'none', '[FR-007, US1-4] from = to ("Grade 5"): accepted');
select is(tests.err_as('pia', tests.ad('sa', 'v13', 'No from', 'grade', null, 4)), 'SM009', '[FR-007] no "from": SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v14', 'No to', 'grade', 3, null)), 'SM009', '[FR-007] no "to": SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v15', 'No basis', null, 3, 4)), 'SM009', '[FR-007] no basis: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v16', 'Light', 'grade', 0, 2, 39)), 'SM009', '[FR-007] a weight limit of 39 lb: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v17', 'Heavy', 'grade', 0, 2, 301)), 'SM009', '[FR-007] a weight limit of 301 lb: SM009');
select is(tests.err_as('pia', tests.ad('sa', 'v18', 'Huge', 'grade', 0, 2, 100000)), 'SM009', '[FR-007] a weight limit far past smallint is SM009, not a numeric overflow');
select is(tests.err_as('pia', tests.ad('sa', 'v19', 'Low limit', 'grade', 0, 2, 40)), 'none', '[FR-007] 40 lb: accepted');
select is(tests.err_as('pia', tests.ad('sa', 'v20', 'High limit', 'grade', 0, 2, 300)), 'none', '[FR-007] 300 lb: accepted');

-- who may, and where the season is (§6.2 order)
select is(tests.err_as('zed', tests.ad('sa', 'z1', 'Zed div')), 'SM001', '[FR-011, §6.2] an adult with no role: SM001');
select is(tests.err_as('quin', tests.ad('sa', 'z2', 'Quin in Eagles')), 'SM001', '[FR-011, SC-003] another org''s admin aimed at Eagles: SM001');
select is(tests.err_as('zed', tests.ad('nonexistent', 'z3', 'Zed div')), 'SM001', '[§6.2 order] a non-admin asking about a season that does not exist gets SM001, not SM023');
select is(tests.err_as('pia', tests.ad('nonexistent', 'z4', 'Ghost')), 'SM023', '[§6.2] a season that does not exist: SM023');
select is(tests.err_as('pia', tests.ad('h', 'z5', 'Foreign season')), 'SM023', '[SC-003, §6.1] another org''s season under pia''s org id: SM023, like a missing one');
select is(tests.n_div('z1') || '/' || tests.n_div('z2') || '/' || tests.n_div('z4') || '/' || tests.n_div('z5'), '0/0/0/0', '[FR-011, SC-003] none of the refused adds wrote a division');

-- ---------------------------------------------------------------------------------------------------------
-- 2. At most 30 divisions (FR-009, §5.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.cs('lim', 'Limit 065')), 'none', 'fixture: season Limit 065');
select is(tests.q_as('pia', format($$select count(*) from generate_series(1, 30) g,
                                       lateral app.add_division(tests.org_id('Eagles 065'), %s, gen_random_uuid(), 'L' || g, 'grade'::app.division_basis, 0, 1, null) r$$, tests.u_('lim'))), '30',
  '[FR-009] thirty divisions are added through the command');
select is(tests.err_as('pia', tests.ad('lim', 'l31', 'Thirty-first', 'grade', 3, 4)), 'SM025', '[FR-009, §6.2] the 31st: SM025');
select is(tests.err_as('pia', tests.ad('lim', 'l32', 'L7', 'grade', 3, 4)), 'SM025', '[§6.2] at 30 with a taken name: SM025 (the limit is checked before the name)');
select is(tests.n_div('l31') || '/' || tests.q(format($$select count(*) from app.division where season_id = %s$$, tests.u_('lim'))), '0/30', '[FR-009] ... nothing was added');
select is(tests.err_as('pia', tests.ad('sb', 'l33', 'Other season ok', 'grade', 3, 4)), 'none', '[FR-009] the limit is per season');
select is(tests.q_as('pia', format($$select count(*) from (select app.remove_division(tests.org_id('Eagles 065'), id, 1) from app.division where season_id = %s and name = 'L7') t$$, tests.u_('lim'))), '1',
  '[FR-009, US3-3] removing one division');
select is(tests.err_as('pia', tests.ad('lim', 'l34', 'Thirtieth again', 'grade', 3, 4)), 'none', '[FR-009] ... makes room for one more');
select is(tests.err_as('pia', tests.ad('lim', 'l35', 'Thirty-first again', 'grade', 3, 4)), 'SM025', '[FR-009] ... and not for two');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Archived seasons (FR-005, US3-4, §6.2 order)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.cs('ar', 'Archived 065')), 'none', 'fixture: season Archived 065');
select is(tests.err_as('pia', tests.ad('ar', 'ad1', 'In archived', 'grade', 0, 2)), 'none', 'fixture: a division in Archived 065');
select is(tests.q_as('pia', tests.ar('ar', 1)), '2', 'fixture: Archived 065 is archived');
select is(tests.err_as('pia', tests.ad('ar', 'ad2', 'Too late', 'grade', 3, 4)), 'SM026', '[FR-005, US3-4, §6.2] adding to an archived season: SM026');
select is(tests.err_as('pia', tests.ad('ar', 'ad3', '', 'grade', 9, 1)), 'SM026', '[§6.2 order] an archived season with an invalid division: SM026 before SM009');
select is(tests.n_div('ad2') || '/' || tests.n_div('ad3'), '0/0', '[US3-4] ... nothing added');
select is(tests.err_as('pia', c.sql), 'SM026', format('[FR-005, US3-4, §6.2] a division of an archived season: %s is SM026', c.name)) from tests.dcmds('ad1', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM022', format('[§6.2 order] a division of an archived season with a stale version: %s is SM022 before SM026', c.name)) from tests.dcmds('ad1', 9) c order by c.name;
select is(tests.n_div('ad1') || '/' || tests.dv('ad1'), '1/1', '[US3-4] the division is untouched');

-- ---------------------------------------------------------------------------------------------------------
-- 4. update_division (FR-009, US3-2, US3-6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('pia', tests.ud('d1', 1, '{"name":"K–2nd Grade"}')), '2', '[FR-009, US3-2, §6.2] update_division returns the version after: 2');
select is(tests.row_of('d1'), 'K–2nd Grade/grade/0/2/75/2', '[FR-009] the name changed; range and weight limit are untouched (absent keys stay)');
select is(tests.q(format($$select (updated_by_adult_id = tests.uid('pia'))::text from app.division where id = %s$$, tests.u_('d1'))), 'true', '[FR-014] pia changed it');
select is(tests.q_as('rex', tests.ud('d1', 2, '{"weightLimitLb":80}')), '3', '[US3-2] a co-admin raises the limit on the current version: 3');
select is(tests.q(format($$select (updated_by_adult_id = tests.uid('rex'))::text || '/' || (created_by_adult_id = tests.uid('pia'))::text from app.division where id = %s$$, tests.u_('d1'))), 'true/true',
  '[FR-014, Key Entities] updated_by is rex, created_by stays pia');
select is(tests.err_as('pia', tests.ud('d1', 2, '{"weightLimitLb":90}')), 'SM022', '[FR-014, US3-6] pia saves on version 2 after rex made it 3: SM022');
select is(tests.row_of('d1'), 'K–2nd Grade/grade/0/2/80/3', '[FR-014, US3-6] ... rex''s change stands');
select is(tests.q_as('pia', tests.ud('d1', 3, '{"weightLimitLb":null}')), '4', '[FR-007, FR-009] a JSON null clears the weight limit');
select is(tests.row_of('d1'), 'K–2nd Grade/grade/0/2/-/4', '[FR-007] ... no limit now');
select is(tests.q_as('pia', tests.ud('d1', 4, '{"weightLimitLb":75}')), '5', '[FR-009] ... and a number sets it again');
-- no-op
select is(tests.q_as('pia', tests.ud('d1', 5, '{"name":"K–2nd Grade","weightLimitLb":75}')), '5', '[§6.2] a patch with the current values is a no-op: it returns the current version');
select is(tests.q_as('pia', tests.ud('d1', 5, '{}')), '5', '[§6.2] an empty patch is a no-op too');
select is(tests.dv('d1') || '/' || tests.n_entries('division.updated', 'd1'), '5/4', '[§6.2, FR-012] no-ops write nothing: version 5, four division.updated entries (versions 2, 3, 4, 5)');
-- names
select is(tests.err_as('pia', tests.ud('d1', 5, '{"name":"3rd–4th"}')), 'SM024', '[Edge Cases, §6.2] renaming to a name another division of the season holds: SM024');
select is(tests.err_as('pia', tests.ud('d1', 5, '{"name":"3RD–4TH"}')), 'SM024', '[Edge Cases] ... case-insensitively');
select is(tests.q_as('pia', tests.ud('d1', 5, '{"name":"k–2nd GRADE"}')), '6', '[§6.2] a division may take its own name in another case');
select is(tests.q_as('pia', tests.ud('d1', 6, '{"name":"K–2nd"}')), '7', '[Edge Cases, §3.2] a name that only another SEASON holds (Div Season B has K–2nd) is free here');
-- basis and range
select is(tests.err_as('pia', tests.ad('sa', 'd6', 'Switch', 'grade', 0, 2)), 'none', 'fixture: division Switch (grades 0-2)');
select is(tests.err_as('pia', tests.ud('d6', 1, '{"basis":"age"}')), 'SM009', '[FR-007, §6.2] a basis change needs a range valid for the new basis: grades 0-2 are no ages: SM009');
select is(tests.q_as('pia', tests.ud('d6', 1, '{"basis":"age","rangeFrom":15,"rangeTo":19}')), '2', '[FR-009, §6.2] basis and range changed together: ages 15-19');
select is(tests.row_of('d6'), 'Switch/age/15/19/-/2', '[FR-009] ... stored');
select is(tests.err_as('pia', tests.ud('d6', 2, '{"basis":"grade"}')), 'SM009', '[FR-007, §6.2] back to grade basis with ages 15-19 (above 12): SM009');
select is(tests.q_as('pia', tests.ud('d6', 2, '{"basis":"grade","rangeFrom":9,"rangeTo":10}')), '3', '[FR-009] ... with a grade range it goes through');
select is(tests.err_as('pia', tests.ud('d6', 3, '{"rangeFrom":11}')), 'SM009', '[§6.2, US1-6] validated on the merged values: from 11 above the current to (10): SM009');
select is(tests.err_as('pia', tests.ud('d6', 3, '{"rangeTo":13}')), 'SM009', '[§6.2] to 13 on a grade division: SM009');
select is(tests.q_as('pia', tests.ud('d6', 3, '{"rangeFrom":10}')), '4', '[FR-009] from moves up to equal to: accepted');
select is(tests.q_as('pia', tests.ud('d6', 4, '{"rangeTo":12}')), '5', '[FR-009] to moves up: accepted');
select ok(tests.err_as('pia', tests.ud('d6', 5, '{"basis":"team"}')) in ('SM009', '22P02'), '[§6.2] a basis outside the list is refused (SM009; 22P02 from the enum cast is tolerated: §6.2 does not say)');
select is(tests.err_as('pia', tests.ud('d6', 5, '{"seasonId":"x"}')), 'SM009', '[§6.2, §5.4] an unknown key (a division cannot be moved by patch): SM009');
select is(tests.err_as('pia', tests.ud('d6', 5, '{"name":7}')), 'SM009', '[§6.2] a name given as a number: SM009');
select is(tests.err_as('pia', tests.ud('d6', 5, '{"name":""}')), 'SM009', '[§6.2, FR-007] an empty name: SM009');
select is(tests.err_as('pia', tests.ud('d6', 5, format('{"name":"%s"}', repeat('q', 41)))), 'SM009', '[§6.2, FR-007] a 41-character name: SM009');
select is(tests.err_as('pia', tests.ud('d6', 5, '{"weightLimitLb":39}')), 'SM009', '[§6.2, FR-007] a weight limit of 39 lb: SM009');
select is(tests.err_as('pia', tests.ud('d6', 5, '{"weightLimitLb":301}')), 'SM009', '[§6.2, FR-007] a weight limit of 301 lb: SM009');
select is(tests.err_as('pia', tests.ud('d6', 5, '{"name":"3rd–4th","rangeFrom":13}')), 'SM009', '[§6.2 order] an invalid range and a taken name together: SM009 (validation before SM024)');
select is(tests.row_of('d6'), 'Switch/grade/10/12/-/5', '[FR-009] none of the refused patches changed the division');

-- who may, and the order SM001 -> SM023 -> SM022
select is(tests.err_as('zed', c.sql), 'SM001', format('[FR-011, SC-003] an adult with no role: %s is SM001', c.name)) from tests.dcmds('d2', 1) c order by c.name;
select is(tests.err_as('quin', c.sql), 'SM001', format('[FR-011, SC-003] another org''s admin aimed at Eagles: %s is SM001', c.name)) from tests.dcmds('d2', 1) c order by c.name;
select is(tests.err_as('zed', c.sql), 'SM001', format('[§6.2 order] a non-admin asking about a division that does not exist gets SM001: %s', c.name)) from tests.dcmds('nonexistent', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM023', format('[§6.2] a division that does not exist: %s is SM023', c.name)) from tests.dcmds('nonexistent', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM023', format('[SC-003, §6.1] another org''s division under pia''s org id: %s is SM023, like a missing one', c.name)) from tests.dcmds('hd', 1) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM023', format('[§6.2 order] a missing division with a stale version: %s is SM023, not SM022', c.name)) from tests.dcmds('nonexistent', 99) c order by c.name;
select is(tests.err_as('pia', c.sql), 'SM022', format('[FR-014, US3-6, §6.2] a stale version (division is at 1, asked 7): %s is SM022', c.name)) from tests.dcmds('d2', 7) c order by c.name;
select is(tests.dv('d2') || '/' || tests.n_div('d2') || '/' || tests.dv('hd'), '1/1/1', '[FR-011, FR-014] none of the refused commands changed or removed a division');

-- ---------------------------------------------------------------------------------------------------------
-- 5. remove_division (FR-009, US3-3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('pia', tests.rd('d4', 1)), 'none', '[FR-009, US3-3] a division is removed');
select is(tests.n_div('d4'), '0', '[US3-3] ... the row is gone');
select is(tests.err_as('pia', tests.rd('d4', 1)), 'SM023', '[§6.2] removing it again: SM023');
select is(tests.n_div('d1') || '/' || tests.n_div('d2') || '/' || tests.n_div('d3') || '/' || tests.sv('sa'), '1/1/1/1', '[US3-3] the season''s other divisions and the season itself are untouched');
select is(tests.n_entries('division.removed', 'd4'), '1', '[FR-012, US3-3] the removal wrote one entry (its payload is 042''s)');
select is(tests.err_as('rex', tests.rd('d3', 1)), 'none', '[FR-009] a co-admin removes a division too');
select is(tests.err_as('pia', tests.ad('sa', 'd4b', 'Same range other name', 'grade', 3, 4)), 'none', '[FR-009] a removed division''s name is free again');

select * from finish();
rollback;
