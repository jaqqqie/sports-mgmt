-- 086_commands_roster.sql  (010 T002, tests-first; FR-001, FR-002, FR-003, FR-006, FR-007, FR-008, FR-009, FR-017, US1-AS6, US2-AS6, US5-AS1..AS6; data-model §3.2, §3.3, research R5, R6, R10)
-- The rules and refusals of set_registration_team and add_registrations_to_team in the order of data-model §3.2, the version-first ordering
-- (analysis F1: a stale save that matches the current team is a conflict; an archived season refuses even an unchanged save), all-or-nothing Add players,
-- the 500-row cap, "Needs a division", archived season and team, the SM046 refusals of update_team / archive_team / delete_team (with the count), and the
-- three 009 commands that now end a spot in their own change (withdraw, remove, a division move; FR-017's single entry and notice are counted in 087).
-- Order of refusals (§3.2), set_registration_team: SM001/SM016 -> SM023 (no such registration in the org) -> SM009 (null version) -> SM022 (detail = id)
--   -> SM023 (not active) -> SM026 (archived) -> [unchanged: return the version, write nothing] -> SM009 needsDivision -> SM023 teamId -> SM030 -> write.
-- add_registrations_to_team: SM001/SM016 -> SM009 (the list) -> SM023 teamId -> SM026 -> SM030 -> SM023 (a listed row is missing) -> per row in id order:
--   SM022 (detail = its id) -> SM023 (not active) -> unchanged -> SM009 needsDivision -> SM023 teamId (another division) -> write.
-- World: seed_all_010 plus five more children K1..K5 of alice in Chargers 3rd–4th (no team). Rows: C1 Navy, C4 Gold, K1..K5 no team, C3 (5th) no team,
-- C2 no division, C1w withdrawn (see helpers-010.sql; tests.rid labels).
begin;
select plan(94);

select tests.seed_all_010();

create function tests.kids086() returns text language plpgsql as $f$
declare i int;
begin
  for i in 1..5 loop perform tests.reg_kid('K' || i, 'Chargers', '3rd–4th', '3'); end loop;
  perform tests.become_owner();
  perform tests.mark();
  return '# five children registered';
end $f$;
select tests.kids086();

-- one registration's SQL text with an explicit version offset from the current one (0 = current, -1 = stale)
create function tests.sv086(p_reg text, p_team text, p_off int default 0) returns text language sql as $f$
  select tests.set_team_sql('Chargers', tests.rid(p_reg), case when p_team = 'null' then null else tests.tm(p_team) end, tests.reg_version(tests.rid(p_reg)) + p_off) $f$;
-- items by label with an explicit version offset per label: 'K1' (current) or 'K1:-1' (stale)
create function tests.it086(variadic p_labels text[]) returns jsonb language sql as $f$
  select coalesce(jsonb_agg(jsonb_build_object('registrationId', tests.rid(split_part(l, ':', 1)), 'expectedVersion', tests.reg_version(tests.rid(split_part(l, ':', 1))) + coalesce(nullif(split_part(l, ':', 2), ''), '0')::int)), '[]'::jsonb)
    from unnest(p_labels) l $f$;
create function tests.ad086(p_team text, p_items jsonb) returns text language sql as $f$ select tests.add_sql('Chargers', tests.tm(p_team), p_items) $f$;
-- the rows an Add players call returns, 'id:change:version', as a SELECT text
create function tests.rows086(p_team text, p_items jsonb) returns text language sql as $f$
  select format($q$select registration_id::text || ':' || change || ':' || version::text from app.add_registrations_to_team(tests.org_id('Chargers'), %L::uuid, %L::jsonb)$q$, tests.tm(p_team), p_items::text) $f$;
-- 'team name or -' of a registration
create function tests.on086(p_reg text) returns text language sql as $f$
  select tests.q(format($q$select coalesce((select t.name from app.team t where t.id = r.team_id), '-') from app.season_registration r where r.id = tests.rid(%L)$q$, p_reg)) $f$;
create function tests.hal086(p_sql text) returns text language sql as $f$ select 'select tests.authenticate_as_adult(''hal''); ' || p_sql $f$;
create function tests.ut086(p_team text, p_patch text) returns text language sql as $f$
  select format('select app.update_team(tests.org_id(''Chargers''), tests.tm(%L), tests.team_version(''Chargers'', ''Reg Fall'', %L), %L::jsonb)', p_team, tests.q(format('select name from app.team where id = %L', tests.tm(p_team))), p_patch) $f$;
create function tests.div086(p_name text) returns text language sql as $f$ select tests.division_id('Chargers', 'Reg Fall', p_name)::text $f$;

select is(tests.on086('C1') || '/' || tests.on086('C4') || '/' || tests.on086('K1') || '/' || tests.on086('C2') || '/' || tests.q($$select count(*) from app.season_registration where organization_id = tests.org_id('Chargers') and status = 'active'$$),
  '3rd–4th Navy/3rd–4th Gold/-/-/9', 'premise: the 010 world exists (C1 on Navy, C4 on Gold) plus K1..K5, so the checks below are not vacuous (9 active Chargers registrations: C1-C4 and K1-K5)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. set_registration_team: what it does (FR-001; §3.2 step 8)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.q_as(%L, %L)', 'hal', tests.sv086('K1', 'Navy'))), (tests.reg_version(tests.rid('K1')) + 1)::text,
  '[§3.2] put on a team: the command returns the new version (old + 1)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('K1', 'Navy'), $c$tests.on086('K1') || '/' || tests.spots(tests.rid('K1')) || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Navy/3rd–4th Navy=current/0', '[FR-001] put on: the registration has the team and one current spot');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'Gold'), $c$tests.on086('C1') || '/' || tests.spots(tests.rid('C1')) || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Gold/3rd–4th Gold=current,3rd–4th Navy=moved/0', '[FR-001] moved: the old spot ends (moved), a new one starts; the registration is on at most one team');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'null'), $c$tests.on086('C1') || '/' || tests.spots(tests.rid('C1')) || '/' || tests.spot_mismatches()::text$c$),
  '-/3rd–4th Navy=taken_off/0', '[FR-001] taken off: no team; the spot is history (taken_off); the registration itself stays active');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'null'), $c$tests.q('select status::text from app.season_registration where id = tests.rid(''C1'')')$c$), 'active',
  '[US1-AS5] ... and the registration is still active');
select is(tests.rb('', format('tests.q_as(%L, %L)', 'ida', tests.sv086('K1', 'Navy'))), (tests.reg_version(tests.rid('K1')) + 1)::text, '[FR-010] ida (a Chargers admin) may make the change too');

-- ---------------------------------------------------------------------------------------------------------
-- 2. set_registration_team: the order of refusals and version first (research R6, analysis F1/F12)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.run('hal', tests.set_team_sql('Chargers', gen_random_uuid(), tests.tm('Navy'), 1)), 'SM023/0/0', '[§3.2 step 2] a registration that does not exist: SM023, nothing written');
select is(tests.run('hal', format('select app.set_registration_team(tests.org_id(''Chargers''), %L::uuid, null, %L::uuid)', tests.rid('K1'), tests.tm('Navy'))), 'SM009/0/0',
  '[§3.2 step 3] a null expected version: SM009');
select is(tests.err_detail_as('hal', tests.sv086('K1', 'Navy', -1)), 'SM022:' || tests.rid('K1')::text, '[FR-003, §3.2 step 4] a stale version: SM022, detail = the registration id (409 edit conflict)');
select is(tests.run('hal', tests.sv086('K1', 'Navy', 1)), 'SM022/0/0', '[FR-003] a version from the future is just as stale');
select is(tests.run('hal', tests.sv086('C1', 'Navy', -1)), 'SM022/0/0',
  '[research R6, analysis F1] VERSION FIRST: a stale save whose team EQUALS the current team (C1 is on Navy) is a conflict, not a quiet success');
select is(tests.run('hal', tests.sv086('K1', 'null', -1)), 'SM022/0/0', '[research R6] ... and a stale "take off" of a child already on no team is a conflict too');
select is(tests.run('hal', tests.sv086('C1', 'Navy', 0)), 'none/0/0', '[§3.2 step 6, FR-015] an unchanged save with the CURRENT version succeeds and writes no entry and no notice');
select is(tests.q_as('hal', tests.sv086('C1', 'Navy', 0)), tests.reg_version(tests.rid('C1'))::text, '[§3.2 step 6] ... and returns the registration''s version unchanged (no bump)');
select is(tests.rb('', format('tests.run(%L, %L) || ''/'' || tests.reg_version(tests.rid(''K1'')) || ''/'' || tests.spots(tests.rid(''K1''))', 'hal', tests.sv086('K1', 'null', 0))), 'none/0/0/1/<none>',
  '[§3.2 step 6] taking off a child who is on no team: nothing written, no spot, version untouched');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'Gold'), format('tests.run(%L, %L)', 'hal', tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('Navy'), tests.reg_version(tests.rid('C1'))))), 'SM022/0/0',
  '[research R6, FR-003] a retry with the OLD version after the first save went through (a lost response) is a conflict: 009''s rule, accepted by the plan');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('K1', 'Navy'), format('tests.err_detail_as(%L, %L)', 'hal', tests.set_team_sql('Chargers', tests.rid('K1'), tests.tm('Navy'), tests.reg_version(tests.rid('K1'))))), 'SM022:' || tests.rid('K1')::text,
  '[US2-AS6] two admins: the second save (made from the version the first one replaced) is a conflict naming the registration, and nothing is overwritten');
select is(tests.run('hal', tests.set_team_sql('Chargers', tests.rid('C1w'), tests.tm('Navy'), tests.reg_version(tests.rid('C1w')))), 'SM023/0/0', '[FR-006, §3.2 step 5] a withdrawn registration cannot be put on a team: SM023');
select is(tests.run('hal', tests.set_team_sql('Chargers', tests.rid('C1w'), tests.tm('Navy'), tests.reg_version(tests.rid('C1w')) - 1)), 'SM022/0/0', '[§3.2] ... but a stale version on it is SM022 first (the version check comes before the status check)');
select is(tests.err_detail_as('hal', tests.sv086('C2', 'Navy')), 'SM009:needsDivision', '[FR-002, US2-AS2] a registration in "Needs a division" cannot be put on a team: SM009, detail needsDivision (422 fields.divisionId)');
select is(tests.run('hal', tests.sv086('C2', 'Navy')), 'SM009/0/0', '[FR-002] ... and nothing is written');
select is(tests.run('hal', tests.sv086('C2', 'null')), 'none/0/0', '[FR-002] "no team" for a registration in "Needs a division" is the unchanged save: succeeds, writes nothing');
select is(tests.err_detail_as('hal', tests.sv086('C1', '5thNavy')), 'SM023:teamId', '[FR-002, §3.2 step 7] a team of ANOTHER division of the same org and season: SM023, detail teamId');
select is(tests.err_detail_as('hal', tests.sv086('C1', 'Navy27')), 'SM023:teamId', '[FR-002] a team of ANOTHER SEASON (Fall 2027 3rd–4th Navy): SM023 teamId');
select is(tests.err_detail_as('hal', tests.set_team_sql('Chargers', tests.rid('C1'), gen_random_uuid(), tests.reg_version(tests.rid('C1')))), 'SM023:teamId', '[FR-002] a team that does not exist: SM023 teamId');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_team(tests.org_id('Chargers'), tests.tm('White'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th White'))$$, format('tests.run(%L, %L)', 'hal', tests.sv086('K1', 'White'))),
  'SM030/0/0', '[FR-002, §3.2 step 7] an archived team: SM030');

-- archived season (FR-009): the order is version, then archived, then "unchanged"
create function tests.arch086() returns text language sql as $f$
  select 'select tests.authenticate_as_adult(''hal''); select app.archive_season(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), tests.season_version(''Chargers'', ''Reg Fall''))' $f$;
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.sv086('K1', 'Navy'))), 'SM026/0/0', '[FR-009, US5-AS5] an archived season: a put-on is refused (SM026), nothing written');
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.sv086('C1', 'Navy'))), 'SM026/0/0',
  '[research R6, analysis F12] ... EVEN an unchanged save with the current version is refused: nothing is accepted in an archived season (archived is checked before "unchanged")');
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.sv086('C1', 'null'))), 'SM026/0/0', '[FR-009] ... and a take-off');
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.sv086('C1', 'Navy', -1))), 'SM022/0/0', '[research R6] a stale version in an archived season: SM022 first (version before archived)');
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.ad086('Gold', tests.it086('K1')))), 'SM026/0/0', '[FR-009] Add players in an archived season: SM026');
select is(tests.rb(tests.arch086(), $c$tests.spots(tests.rid('C1')) || '/' || tests.on086('C1')$c$), '3rd–4th Navy=current/3rd–4th Navy', '[FR-009, US5-AS5] archiving a season leaves its rosters as they are');

-- ---------------------------------------------------------------------------------------------------------
-- 3. add_registrations_to_team: the list (data-model §3.2: 1-500 objects, exactly two keys, distinct ids)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.run('hal', tests.ad086('Gold', '{}'::jsonb)), 'SM009/0/0', '[§3.2 step 2] a list that is not an array: SM009');
select is(tests.run('hal', tests.ad086('Gold', '[]'::jsonb)), 'SM009/0/0', '[§3.2 step 2] an empty list: SM009 (1 to 500)');
select is(tests.err_as('hal', format('select app.add_registrations_to_team(tests.org_id(''Chargers''), %L::uuid, null::jsonb)', tests.tm('Gold'))), 'SM009', '[§3.2 step 2] a null list: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', '[5]'::jsonb)), 'SM009', '[§3.2 step 2] an item that is not an object: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'))))), 'SM009', '[§3.2 step 2] an item without expectedVersion: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('expectedVersion', 1)))), 'SM009', '[§3.2 step 2] an item without registrationId: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', 1, 'teamId', tests.tm('Navy'))))), 'SM009',
  '[§3.2 step 2] an item with a key beyond the two (a team id smuggled in): SM009 (exactly two keys)');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', 'not-a-uuid', 'expectedVersion', 1)))), 'SM009', '[§3.2 step 2] a registrationId that is not a uuid: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', null, 'expectedVersion', 1)))), 'SM009', '[§3.2 step 2] a null registrationId: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', 0)))), 'SM009', '[§3.2 step 2] expectedVersion 0 (must be >= 1): SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', -1)))), 'SM009', '[§3.2 step 2] a negative expectedVersion: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', 1.5)))), 'SM009', '[§3.2 step 2] a fractional expectedVersion: SM009');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', '1')))), 'SM009', '[§3.2 step 2] expectedVersion as a string: SM009 (an integer)');
select is(tests.err_as('hal', tests.ad086('Gold', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', 1), jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', 1)))), 'SM009',
  '[§3.2 step 2] the same registration twice: SM009 (ids distinct)');
select is(tests.err_as('hal', tests.add_sql('Chargers', tests.tm('Gold'), tests.rand_items(501))), 'SM009', '[plan gate Q4, R10] 501 items: SM009 (the cap is 500 per save, not a roster size limit)');
select is(split_part(tests.err_detail_as('hal', tests.add_sql('Chargers', tests.tm('Gold'), tests.rand_items(500))), ':', 1), 'SM023',
  '[plan gate Q4] exactly 500 items pass the cap (they are random ids here, so the missing registrations are what stops the call: SM023)');
select is(tests.err_as('hal', tests.add_sql('Chargers', gen_random_uuid(), '[]'::jsonb)), 'SM009', '[§3.2] the list is validated before the team is looked up (an empty list with a missing team: SM009)');
select is(tests.err_detail_as('hal', tests.add_sql('Chargers', gen_random_uuid(), tests.it086('K1'))), 'SM023:teamId', '[§3.2 step 3] a team that does not exist: SM023, detail teamId');

-- ---------------------------------------------------------------------------------------------------------
-- 4. add_registrations_to_team: the rules per row; all or nothing (FR-003, US1-AS3/4/6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.qrows_as(%L, %L)', 'hal', tests.rows086('Navy', tests.it086('K1', 'K2', 'K3')))),
  tests.srt(tests.rid('K1')::text || ':added:' || (tests.reg_version(tests.rid('K1')) + 1), tests.rid('K2')::text || ':added:' || (tests.reg_version(tests.rid('K2')) + 1), tests.rid('K3')::text || ':added:' || (tests.reg_version(tests.rid('K3')) + 1)),
  '[US1-AS3, §3.2] three children with no team are added: one row each, change "added", the new version (old + 1)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.ad086('Navy', tests.it086('K1', 'K2', 'K3')),
                   $c$tests.on086('K1') || '/' || tests.on086('K2') || '/' || tests.on086('K3') || '/' || tests.on086('K4') || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Navy/3rd–4th Navy/3rd–4th Navy/-/0', '[FR-003] all three are on Navy, the child not listed is not');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('K1', 'Gold'),
                   $c$tests.qrows_as('hal', tests.rows086('Navy', tests.it086('K1', 'K2', 'C1')))$c$),   -- late binding: the items are built AFTER K1 moved to Gold
  tests.srt(tests.rid('K1')::text || ':moved:' || (tests.reg_version(tests.rid('K1')) + 2), tests.rid('K2')::text || ':added:' || (tests.reg_version(tests.rid('K2')) + 1), tests.rid('C1')::text || ':unchanged:' || tests.reg_version(tests.rid('C1'))),
  '[US1-AS4, §3.2 step 5] a mixed save: K1 (on Gold) is "moved", K2 (no team) "added", C1 (already on Navy, current version) "unchanged" with its version untouched');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('K1', 'Gold'),
                   $c$split_part(tests.run('hal', tests.ad086('Navy', tests.it086('K1', 'K2', 'C1'))), '/', 2)$c$), '2',
  '[FR-015, FR-003] the mixed save writes exactly two entries (the move and the add); the unchanged row writes none');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.ad086('Navy', tests.it086('C1')))), 'none/0/0', '[§3.2 step 5] only an unchanged row: succeeds, writes nothing');
select is(tests.rb('', format('tests.qrows_as(%L, %L)', 'hal', tests.rows086('Navy', tests.it086('C1')))), tests.rid('C1')::text || ':unchanged:' || tests.reg_version(tests.rid('C1')),
  '[§3.2 step 5] ... and says "unchanged" with the current version');
select is(tests.rb('', format('tests.run(%L, %L) || ''/'' || tests.on086(%L) || ''/'' || tests.on086(%L) || ''/'' || tests.on086(%L)', 'hal',
                              tests.ad086('Navy', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', tests.reg_version(tests.rid('K1'))),
                                                                   jsonb_build_object('registrationId', tests.rid('K2'), 'expectedVersion', tests.reg_version(tests.rid('K2'))),
                                                                   jsonb_build_object('registrationId', tests.rid('K3'), 'expectedVersion', 99))), 'K1', 'K2', 'K3')),
  'SM022/0/0/-/-/-', '[FR-003, US1-AS6] ALL OR NOTHING: a stale version on the third of three saves nothing (no team, no entry, no notice for the first two)');
select is(tests.rb('', format('tests.err_detail_as(%L, %L)', 'hal',
                              tests.ad086('Navy', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', tests.reg_version(tests.rid('K1'))),
                                                                   jsonb_build_object('registrationId', tests.rid('K2'), 'expectedVersion', 99))))), 'SM022:' || tests.rid('K2')::text,
  '[US1-AS6, §3.2 step 5] the conflict names the stale row (its registration id), not the first row');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.ad086('Navy', tests.it086('C1:-1', 'K1')))), 'SM022/0/0',
  '[research R6, analysis F1] VERSION FIRST in the list too: C1 is already on Navy and its version is stale: a conflict, not "unchanged"; nothing saved (K1 stays off)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.ad086('Navy', tests.it086('K1', 'K2')),
                   format('tests.run(%L, %L)', 'hal', tests.ad086('Navy', tests.it086('K1', 'K2')))), 'SM022/0/0',
  '[research R6, FR-003] saving the same list twice with the old versions (a lost response, a double tap): the second is a conflict and adds nothing');
select is(tests.err_detail_as('hal', tests.ad086('Navy', tests.it086('K1', 'C2'))), 'SM009:needsDivision', '[FR-002, §3.2 step 5] a registration in "Needs a division" in the list: SM009 needsDivision, nothing saved');
select is(tests.err_detail_as('hal', tests.ad086('Navy', tests.it086('K1', 'C3'))), 'SM023:teamId', '[FR-002] a registration of ANOTHER division (C3 is in 5th) in the list: SM023 teamId');
select is(tests.run('hal', tests.ad086('Navy', tests.it086('K1', 'C1w'))), 'SM023/0/0', '[FR-006, §3.2 step 5] a withdrawn registration in the list: SM023, nothing saved');
select is(tests.run('hal', tests.ad086('Navy', jsonb_build_array(jsonb_build_object('registrationId', tests.rid('K1'), 'expectedVersion', tests.reg_version(tests.rid('K1'))),
                                                                  jsonb_build_object('registrationId', gen_random_uuid(), 'expectedVersion', 1)))), 'SM023/0/0',
  '[§3.2 step 4] a listed registration that does not exist (or is another org''s): SM023, nothing saved');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_team(tests.org_id('Chargers'), tests.tm('White'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th White'))$$,
                   format('tests.run(%L, %L)', 'hal', tests.ad086('White', tests.it086('K1')))), 'SM030/0/0', '[§3.2 step 3] an archived team: SM030');
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.ad086('Navy', tests.it086('K1')))), 'SM026/0/0', '[FR-009, §3.2 step 3] an archived season: SM026');
select is(tests.rb(tests.arch086(), format('tests.run(%L, %L)', 'hal', tests.ad086('Navy', tests.it086('C1')))), 'SM026/0/0',
  '[research R6] an archived season refuses a list that would change nothing, too');

-- ---------------------------------------------------------------------------------------------------------
-- 5. SM046: a team with players cannot move, be archived or be deleted; the count is in the refusal (FR-008, US5-AS3, AS4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_detail_as('hal', tests.ut086('Navy', format('{"divisionId":"%s"}', tests.div086('5th')))), 'SM046:1', '[FR-008, US5-AS3] moving Navy (1 player) to another division: SM046, detail = the count (1)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.ad086('Navy', tests.it086('K1', 'K2')), format('tests.err_detail_as(%L, %L)', 'hal', tests.ut086('Navy', format('{"divisionId":"%s"}', tests.div086('5th'))))), 'SM046:3',
  '[FR-008] ... with three players: detail 3');
select is(tests.run('hal', tests.ut086('Navy', format('{"divisionId":"%s"}', tests.div086('5th')))), 'SM046/0/0', '[FR-008] ... and the refusal writes nothing');
select is(tests.err_detail_as('hal', format('select app.archive_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))')), 'SM046:1',
  '[FR-008, US5-AS3] archiving a team with a player: SM046, detail 1');
select is(tests.err_detail_as('hal', 'select app.delete_team(tests.org_id(''Chargers''), tests.tm(''Gold''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Gold''))'), 'SM046:1',
  '[FR-008, US5-AS3] deleting a team with a player AND a coach: SM046 (the player count is checked BEFORE the staff check, SM032)');
select is(tests.err_as('hal', 'select app.archive_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy'') - 1)'), 'SM022',
  '[§3.3] a stale version on archive_team is SM022 first (the player count is checked after the archived checks)');
select is(tests.run('hal', 'select app.delete_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))'), 'SM046/0/0', '[FR-008] a refused delete writes nothing');
select is(split_part(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'null'),
                   $c$tests.err_detail_as('hal', 'select app.delete_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))')$c$), ':', 1), 'SM032',
  '[FR-008, 006] once the players are off, 006''s own rule applies as before: Navy still has staff, so SM032 (team_has_staff)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'null'),
                   $c$tests.err_as('hal', 'select app.archive_team(tests.org_id(''Chargers''), tests.tm(''Navy''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))')$c$), 'none',
  '[FR-008, US5-AS4] a team whose players all left can be archived (006: coaches do not stop an archive)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'null'),
                   format('tests.err_as(%L, %L)', 'hal', tests.ut086('Navy', format('{"divisionId":"%s"}', tests.div086('5th'))))), 'none',
  '[FR-008, US5-AS4] ... and moved to another division (006''s coach rules for a move apply on top, as today)');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'hal', tests.ut086('White', format('{"divisionId":"%s"}', tests.div086('5th'))))), 'none', '[US5-AS4] a team that never had players (White) moves, as today');
select is(tests.rb('', $c$tests.err_as('hal', 'select app.archive_team(tests.org_id(''Chargers''), tests.tm(''White''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th White''))')$c$), 'none', '[US5-AS4] ... archives, as today');
select is(tests.rb('', $c$tests.err_as('hal', 'select app.delete_team(tests.org_id(''Chargers''), tests.tm(''White''), tests.team_version(''Chargers'', ''Reg Fall'', ''3rd–4th White''))')$c$), 'none', '[US5-AS4] ... and is deleted, as today (never moved or archived first: an archived team cannot be deleted)');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'hal', tests.ut086('Navy', '{"name":"Navy Blue"}'))), 'none', '[FR-008] a team with players can be RENAMED: only a division move is refused');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'hal', tests.ut086('Navy', format('{"divisionId":"%s"}', tests.div086('3rd–4th'))))), 'none', '[FR-008] ... and a patch that names its own division is not a move');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('K1', 'Navy'), format('tests.run(%L, %L)', 'hal', tests.ut086('Navy', '{"name":"Navy Blue"}'))), 'none/0/0',
  '[FR-017] renaming a team writes no roster entry and no notice (a rename shows on the next load, US4-AS3)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. The three 009 commands end a spot in their own change (FR-006, FR-007, US5-AS1, AS2, AS6; data-model §3.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.rid('C1'))$$,
                   $c$tests.on086('C1') || '/' || tests.spots(tests.rid('C1')) || '/' || tests.q('select (ended_by_adult_id = tests.uid(''bob''))::text from app.team_spot where registration_id = tests.rid(''C1'')') || '/' || tests.spot_mismatches()::text$c$),
  '-/3rd–4th Navy=registration_ended/true/0', '[FR-006, US5-AS1] a guardian''s withdrawal takes the child off the team in the same change (reason registration_ended, ended by the guardian)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')))$$,
                   $c$tests.on086('C1') || '/' || tests.spots(tests.rid('C1')) || '/' || tests.q('select (ended_by_adult_id = tests.uid(''hal''))::text from app.team_spot where registration_id = tests.rid(''C1'')') || '/' || tests.spot_mismatches()::text$c$),
  '-/3rd–4th Navy=registration_ended/true/0', '[FR-006, US5-AS1] an admin''s removal does the same (ended by the admin)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')), tests.division_id('Chargers', 'Reg Fall', 'K–2nd'))$$,
                   $c$tests.on086('C1') || '/' || tests.spots(tests.rid('C1')) || '/' || tests.q('select (s.ended_by_adult_id = tests.uid(''hal''))::text || ''/'' || (r.division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''K–2nd''))::text from app.team_spot s join app.season_registration r on r.id = s.registration_id where s.registration_id = tests.rid(''C1'')') || '/' || tests.spot_mismatches()::text$c$),
  '-/3rd–4th Navy=division_changed/true/true/0', '[FR-007, US5-AS2] moving the registration to another division takes the child off the team in the same change (division_changed, by the admin); the child shows with no team in the new division');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))$$,
                   $c$tests.on086('C1') || '/' || tests.spots(tests.rid('C1'))$c$), '3rd–4th Navy/3rd–4th Navy=current',
  '[FR-007] "moving" a registration to the division it is already in is the existing no-op: the child stays on the team');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C3'), tests.reg_version(tests.rid('C3')), tests.division_id('Chargers', 'Reg Fall', '6th'))$$,
                   $c$tests.on086('C3') || '/' || tests.spots(tests.rid('C3'))$c$), '-/<none>', '[FR-007] a division move of a registration with no team writes no spot (nothing to end)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C2'), tests.reg_version(tests.rid('C2')), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))$$,
                   $c$tests.on086('C2') || '/' || tests.spots(tests.rid('C2'))$c$), '-/<none>', '[US2-AS1] placing a "Needs a division" registration in a division: no team (it is placed, not put on a team)');
select is(tests.rb($$select tests.authenticate_as_adult('dana'); select app.withdraw_registration(tests.rid('C3'))$$, $c$tests.spots(tests.rid('C3'))$c$), '<none>',
  '[FR-006] withdrawing a registration that has no team writes no spot');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.rid('C1')); select tests.authenticate_as_adult('alice');
                     select * from app.register_child(tests.uid('reg:C1:Chargers:again'), tests.code('Chargers'), tests.child_id('C1'), '3', tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), 'registration.sharing.v1')$$,
                   $c$tests.q('select coalesce(team_id::text, ''no team'') from app.season_registration where id = tests.uid(''reg:C1:Chargers:again'')') || '/' || tests.spots(tests.uid('reg:C1:Chargers:again')) || '/' || tests.spots(tests.rid('C1'))$c$),
  'no team/<none>/3rd–4th Navy=registration_ended', '[US5-AS6, 009 FR-018] a registration made again after a withdrawal starts on no team (a new row, no spot); the old row keeps its ended spot');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv086('C1', 'Gold'),
                   format('tests.err_as(%L, %L)', 'hal', format('select app.place_registration(tests.org_id(''Chargers''), %L::uuid, %s, %L::uuid)', tests.rid('C1'), tests.reg_version(tests.rid('C1')), tests.division_id('Chargers', 'Reg Fall', 'K–2nd')))), 'SM022',
  '[research R5] a division move made from the version before a team change is a conflict (one version covers division and team)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')), tests.division_id('Chargers', 'Reg Fall', '5th'))$$,
                   format('tests.err_as(%L, %L)', 'hal', tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('Gold'), tests.reg_version(tests.rid('C1'))))), 'SM022',
  '[research R5, US2-AS6] ... and a team save made from the version before a division move is a conflict');

select * from finish();
rollback;
