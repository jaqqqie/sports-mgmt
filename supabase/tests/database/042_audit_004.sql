-- 042_audit_004.sql  (T010, tests-first; FR-012, FR-013, SC-004, Principle IV; US2-1..US2-4)
-- Every event of FR-012 writes exactly ONE audit.entry, with the payload of data-model 004 §3.4, and notifies nobody (FR-013: setup
-- edits are not pushed; they reach org activity through the audit entries). Format of tests.audit_delta: '<entries>/<sensitive entries>/<action>'.
-- A copy-create of N divisions writes ONE entry (season.created), not N + 1. Replays, no-ops and refused commands write none.
-- The world is tests.seed_world_or_diag() (data-model 004 §9): the seed is built only through the commands, so its own entries are checked first.
-- Source: data-model 004 §3.3, §3.4, §6.2, §9; spec FR-012, FR-013, SC-004.
begin;
select plan(62);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction). Bodies that touch 004 objects are plpgsql so they compile before the migrations exist.
-- ---------------------------------------------------------------------------------------------------------
-- the newest entry of an action for a season: its before or after payload
create function tests.lastj(p_action text, p_season uuid, p_side text) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare v jsonb;
begin
  select case when p_side = 'before' then e.before else e.after end into v
    from audit.entry e where e.action = p_action and e.season_id = p_season order by e.id desc limit 1;
  return v;
end $f$;

-- the non-payload columns of the newest entry of an action for a season, as text
create function tests.ecols(p_action text, p_season uuid, p_org text) returns text
language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select e.actor_kind || '/' || coalesce(e.actor_display_name, '-') || '/' || (e.organization_ids = array[tests.org_id(p_org)])::text
         || '/' || (e.division_id is not null)::text
         || '/' || (e.child_id is null and e.subject_adult_id is null and e.membership_id is null and e.invite_id is null and e.guardianship_id is null)::text
    into v from audit.entry e where e.action = p_action and e.season_id = p_season order by e.id desc limit 1;
  return coalesce(v, '<no entry>');
exception when others then
  return 'ERROR:' || sqlstate;
end $f$;

create function tests.cs(p_id text, p_name text, p_sport text, p_start text, p_end text, p_asof text, p_copy_sql text default 'null::uuid', p_org text default 'Chargers')
returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), tests.uid(%L), %L, %L::app.sport, %L::date, %L::date, %L::date, %s)',
                p_org, p_id, p_name, p_sport, p_start, p_end, p_asof, p_copy_sql)
$f$;
create function tests.ad(p_season text, p_id text, p_name text, p_basis text, p_from int, p_to int, p_weight int default null, p_org text default 'Chargers')
returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), tests.uid(%L), tests.uid(%L), %L, %L::app.division_basis, %L::int, %L::int, %L::int)',
                p_org, p_season, p_id, p_name, p_basis, p_from, p_to, p_weight)
$f$;
create function tests.us(p_season text, p_ver int, p_patch text, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.update_season(tests.org_id(%L), tests.uid(%L), %s, %L::jsonb)', p_org, p_season, p_ver, p_patch)
$f$;
create function tests.ar(p_season text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.archive_season(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_season, p_ver)
$f$;
create function tests.rs(p_season text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.restore_season(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_season, p_ver)
$f$;
create function tests.ds(p_season text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.delete_season(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_season, p_ver)
$f$;
create function tests.ud(p_div text, p_ver int, p_patch text, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.update_division(tests.org_id(%L), tests.uid(%L), %s, %L::jsonb)', p_org, p_div, p_ver, p_patch)
$f$;
create function tests.rd(p_div text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.remove_division(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_div, p_ver)
$f$;
-- jsonb equality as 'true'/'false' (ERROR:<state> when a 004 object is missing)
create function tests.payload_is(p_action text, p_season text, p_side text, p_expected_sql text) returns text language sql as $f$
  select tests.q(format('select (tests.lastj(%L, tests.uid(%L), %L) = (%s))::text', p_action, p_season, p_side, p_expected_sql))
$f$;
create function tests.payload_null(p_action text, p_season text, p_side text) returns text language sql as $f$
  select tests.q(format('select coalesce(tests.lastj(%L, tests.uid(%L), %L)::text, ''null'')', p_action, p_season, p_side))
$f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. The seed's own entries (data-model 004 §9 hand count: O1 = 6, O2 = 2, O3 = 2; the copy-create is one entry)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select o.name || ':' || e.action || ':' || count(*) from audit.entry e join app.organization o on o.id = e.organization_ids[1]
                         where e.season_id is not null and e.team_id is null group by o.name, e.action$$),
  tests.srt('Chargers:season.created:3', 'Chargers:division.added:2', 'Chargers:season.archived:1', 'Mustangs:season.created:1', 'Mustangs:division.added:1',
            'Rams:season.created:1', 'Rams:division.added:1'),
  '[FR-012, SC-004, §9] the seed wrote: Chargers 3 season.created + 2 division.added + 1 season.archived (= 6); Mustangs 1 + 1; Rams 1 + 1');
select is(tests.q($$select count(*) from audit.entry where action = 'division.added' and season_id = tests.season_id('Chargers', 'Fall 2027')$$), '0',
  '[SC-004, §3.4] Fall 2027 was created by copying Fall 2026''s two divisions: that wrote no division.added entry (a copy is one entry, not N + 1)');
select is(tests.q($$select (after -> 'copiedFrom' ->> 'divisionCount') || '/' || (after -> 'copiedFrom' ->> 'name')
                      from audit.entry where action = 'season.created' and season_id = tests.season_id('Chargers', 'Fall 2027')$$), '2/Fall 2026',
  '[FR-012, §3.4] ... and its single entry records the copy: 2 divisions from "Fall 2026"');
select is(tests.q($$select count(*) from audit.entry where organization_ids && array[tests.org_id('Chargers')]$$) || '/'
          || tests.q($$select count(*) from audit.entry where organization_ids && array[tests.org_id('Mustangs')]$$) || '/'
          || tests.q($$select count(*) from audit.entry where organization_ids && array[tests.org_id('Rams')]$$), '35/12/9',
  '[SC-004, §9, 006 §11, 025] per-org entry totals after the seed: Chargers 35, Mustangs 12, Rams 9 (the 42/14/10 of before, each accept now one entry shorter: 7 + 2 + 1) (the 002 hand counts plus the seasons, the 005 teams and the 006 staff chains)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. One entry per command, by hal (Chargers). Nothing else is written: no notice, no outbox row, no sensitive row.
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();

select is(tests.audit_delta_as('hal', tests.cs('au:s1', 'Audit Season', 'flag_football', '2027-06-01', '2027-08-15', '2027-06-01')), '1/0/season.created',
  '[FR-012, SC-004] create_season: exactly one entry');
select is(tests.audit_delta_as('hal', tests.cs('au:s1', 'Audit Season', 'flag_football', '2027-06-01', '2027-08-15', '2027-06-01')), '0/0/-',
  '[R3, §3.4] the same create again (a replay): no entry');
select is(tests.audit_delta_as('hal', tests.ad('au:s1', 'au:d1', 'Audit Div', 'grade', 0, 2)), '1/0/division.added', '[FR-012, SC-004] add_division: exactly one entry');
select is(tests.audit_delta_as('hal', tests.ad('au:s1', 'au:d1', 'Audit Div', 'grade', 0, 2)), '0/0/-', '[R3, §3.4] the same add again (a replay): no entry');
select is(tests.audit_delta_as('hal', tests.ud('au:d1', 1, '{"name":"Audit Div 2","basis":"age","rangeFrom":7,"rangeTo":8}')), '1/0/division.updated',
  '[FR-012, SC-004] update_division (name and range together): exactly one entry');
select is(tests.audit_delta_as('hal', tests.ud('au:d1', 2, '{"name":"Audit Div 2","rangeFrom":7}')), '0/0/-', '[§6.2, §3.4] update_division that changes nothing: no entry');
select is(tests.audit_delta_as('hal', tests.ud('au:d1', 2, '{"weightLimitLb":90}')), '1/0/division.updated', '[FR-012, SC-004] update_division (weight limit only): exactly one entry');
select is(tests.audit_delta_as('hal', tests.ud('au:d1', 3, '{"rangeTo":9}')), '1/0/division.updated', '[FR-012, SC-004] update_division (range only): exactly one entry');
select is(tests.audit_delta_as('hal', tests.rd('au:d1', 4)), '1/0/division.removed', '[FR-012, SC-004] remove_division: exactly one entry');
select is(tests.audit_delta_as('hal', tests.us('au:s1', 1, '{"endDate":"2027-08-20","name":"Audit Season 2"}')), '1/0/season.updated',
  '[FR-012, SC-004] update_season (two fields at once): exactly one entry');
select is(tests.audit_delta_as('hal', tests.us('au:s1', 2, '{"name":"Audit Season 2","endDate":"2027-08-20"}')), '0/0/-', '[§6.2, §3.4] update_season that changes nothing: no entry');

-- refused commands write nothing (snapshot the audit total, try several refusals, compare)
create temp table t042 (n int);
insert into t042 values (tests.audit_total());
select is(tests.err_as('hal', tests.us('au:s1', 1, '{"name":"Stale"}')), 'SM022', '[FR-014] a stale update is refused: SM022');
select is(tests.err_as('hal', tests.us('au:s1', 2, '{"name":"Fall 2026"}')), 'SM024', '[FR-012] a taken name is refused: SM024');
select is(tests.err_as('hal', tests.us('au:s1', 2, '{"endDate":"1999-01-01"}')), 'SM009', '[FR-012] an invalid patch is refused: SM009');
select is(tests.err_as('olga', tests.cs('au:x1', 'Olga Season', 'cheer', '2027-06-01', '2027-08-15', '2027-06-01')), 'SM001', '[FR-011] a non-admin is refused: SM001');
select is(tests.err_as('hal_nocheck', tests.cs('au:x2', 'Nocheck Season', 'cheer', '2027-06-01', '2027-08-15', '2027-06-01')), 'SM016', '[FR-011] an admin without a fresh check is refused: SM016');
select is(tests.err_as('hal', tests.cs('au:x3', 'Foreign Copy', 'cheer', '2027-06-01', '2027-08-15', '2027-06-01', 'tests.season_id(''Mustangs'', ''Fall 2027'')')), 'SM023',
  '[SC-003] copying another org''s season is refused: SM023');
select is(tests.q($$select tests.audit_total() - (select n from t042)$$) || '/'
          || tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname in ('create_season', 'update_season')$$), '0/2',
  '[FR-012, SC-004] none of the six refused commands wrote an audit entry (and the commands exist, so the refusals above are real)');

select is(tests.audit_delta_as('hal', tests.ar('au:s1', 2)), '1/0/season.archived', '[FR-012, SC-004] archive_season: exactly one entry');
select is(tests.audit_delta_as('hal', tests.rs('au:s1', 3)), '1/0/season.restored', '[FR-012, SC-004] restore_season: exactly one entry');
select is(tests.audit_delta_as('hal', tests.ds('au:s1', 4)), '1/0/season.deleted', '[FR-012, SC-004] delete_season: exactly one entry');

-- the copy-create: ONE entry for the season and its N copied divisions (US2-2, FR-012, SC-004)
select is(tests.audit_delta_as('hal', tests.cs('au:c1', 'Fall 2028', 'tackle_football', '2028-08-01', '2028-11-12', '2028-09-01', 'tests.season_id(''Chargers'', ''Fall 2026'')')), '1/0/season.created',
  '[US2-2, FR-012, SC-004] a copy-create of two divisions writes exactly one entry (not 3)');
select is(tests.q($$select count(*) from app.division where season_id = tests.uid('au:c1')$$) || '/'
          || tests.q($$select count(*) from audit.entry where season_id = tests.uid('au:c1') and action = 'division.added'$$), '2/0',
  '[US2-2, SC-004] ... the copy has its 2 divisions and none has an entry of its own');

-- who else: ida acts in Rams, where she is also an admin; the entry names the org the command named, not "her orgs"
select is(tests.audit_delta_as('ida', tests.cs('au:r1', 'Rams Audit', 'cheer', '2027-06-01', '2027-08-15', '2027-06-01', 'null::uuid', 'Rams')), '1/0/season.created',
  '[FR-012, SC-004] ida creating a season in Rams: one entry');
select is(tests.ecols('season.created', tests.uid('au:r1'), 'Rams'), 'adult/Ida Ito/true/false/true',
  '[FR-012, §3.4] ... its organization_ids is {Rams} only (not Chargers, though ida administers both), the actor is ida');

-- nothing was pushed, noticed or queued (FR-013)
select is(tests.qrows($$select recipient || ':' || kind from tests.new_admin_notices()$$) || '/' || tests.q($$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$), '<none>/10', '[FR-013, §3.4] none of these events created an admin notice');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$) || '/' || tests.q($$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$), '<none>/10', '[FR-013, §3.4] ... nor any notice at all');
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox()$$) || '/' || tests.q($$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$), '<none>/10', '[FR-013, §3.4] ... nor any push outbox row');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Columns common to every entry (§3.4: actor, organization_ids, season_id always, division_id for division actions, no child)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ecols('season.created', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/false/true', '[FR-012, §3.4] season.created: actor hal, organization_ids {Chargers}, no division, no child');
select is(tests.ecols('season.updated', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/false/true', '[FR-012, §3.4] season.updated: same columns');
select is(tests.ecols('season.archived', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/false/true', '[FR-012, §3.4] season.archived: same columns');
select is(tests.ecols('season.restored', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/false/true', '[FR-012, §3.4] season.restored: same columns');
select is(tests.ecols('season.deleted', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/false/true', '[FR-012, §3.4] season.deleted: same columns (season_id still set after the row is gone: no foreign key, Principle IV)');
select is(tests.ecols('division.added', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/true/true', '[FR-012, §3.4] division.added: division_id set as well');
select is(tests.ecols('division.updated', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/true/true', '[FR-012, §3.4] division.updated: division_id set');
select is(tests.ecols('division.removed', tests.uid('au:s1'), 'Chargers'), 'adult/Hal Hill/true/true/true', '[FR-012, §3.4] division.removed: division_id set');
select is(tests.q($$select count(distinct division_id) from audit.entry where season_id = tests.uid('au:s1') and division_id is not null$$) || '/'
          || tests.q($$select (division_id = tests.uid('au:d1'))::text from audit.entry where season_id = tests.uid('au:s1') and action = 'division.removed'$$), '1/true',
  '[FR-012, §3.4] the division entries all name the one division (au:d1)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Payloads (§3.4): camelCase keys, dates as YYYY-MM-DD strings, numbers as numbers, weightLimitLb may be null
-- ---------------------------------------------------------------------------------------------------------
select is(tests.payload_null('season.created', 'au:s1', 'before'), 'null', '[§3.4] season.created: before is null');
select is(tests.payload_is('season.created', 'au:s1', 'after', $$jsonb_build_object('seasonId', tests.uid('au:s1'), 'name', 'Audit Season', 'sport', 'flag_football',
            'startDate', '2027-06-01', 'endDate', '2027-08-15', 'ageAsOf', '2027-06-01', 'copiedFrom', null)$$), 'true',
  '[§3.4] season.created: after = {seasonId, name, sport, startDate, endDate, ageAsOf, copiedFrom: null}');

select is(tests.payload_null('division.added', 'au:s1', 'before'), 'null', '[§3.4] division.added: before is null');
select is(tests.q($$select (e.after = jsonb_build_object('seasonName', 'Audit Season', 'divisionId', tests.uid('au:d1'), 'name', 'Audit Div', 'basis', 'grade',
                                                         'rangeFrom', 0, 'rangeTo', 2, 'weightLimitLb', null))::text
                      from audit.entry e where e.action = 'division.added' and e.division_id = tests.uid('au:d1')$$), 'true',
  '[§3.4] division.added: after = {seasonName, divisionId, name, basis, rangeFrom, rangeTo, weightLimitLb: null}');

select is(tests.q($$select (e.before = jsonb_build_object('name', 'Audit Div', 'basis', 'grade', 'rangeFrom', 0, 'rangeTo', 2))::text
                      from audit.entry e where e.action = 'division.updated' and e.division_id = tests.uid('au:d1') order by e.id limit 1$$), 'true',
  '[§3.4] division.updated (name and range): before has the changed name and ALL THREE of basis, rangeFrom, rangeTo, old values');
select is(tests.q($$select (e.after = jsonb_build_object('name', 'Audit Div 2', 'basis', 'age', 'rangeFrom', 7, 'rangeTo', 8, 'seasonName', 'Audit Season',
                                                         'divisionName', 'Audit Div 2', 'changedFields', jsonb_build_array('name', 'range')))::text
                      from audit.entry e where e.action = 'division.updated' and e.division_id = tests.uid('au:d1') order by e.id limit 1$$), 'true',
  '[§3.4] division.updated (name and range): after has the new values plus seasonName, divisionName (after) and changedFields ["name", "range"]');
select is(tests.q($$select (e.before = jsonb_build_object('weightLimitLb', null))::text || '/'
                         || (e.after = jsonb_build_object('weightLimitLb', 90, 'seasonName', 'Audit Season', 'divisionName', 'Audit Div 2', 'changedFields', jsonb_build_array('weightLimitLb')))::text
                      from audit.entry e where e.action = 'division.updated' and e.division_id = tests.uid('au:d1') order by e.id offset 1 limit 1$$), 'true/true',
  '[§3.4] division.updated (weight only): before {weightLimitLb: null}, after {weightLimitLb: 90, seasonName, divisionName, changedFields: ["weightLimitLb"]}');
select is(tests.q($$select (e.before = jsonb_build_object('basis', 'age', 'rangeFrom', 7, 'rangeTo', 8))::text || '/'
                         || (e.after = jsonb_build_object('basis', 'age', 'rangeFrom', 7, 'rangeTo', 9, 'seasonName', 'Audit Season', 'divisionName', 'Audit Div 2', 'changedFields', jsonb_build_array('range')))::text
                      from audit.entry e where e.action = 'division.updated' and e.division_id = tests.uid('au:d1') order by e.id offset 2 limit 1$$), 'true/true',
  '[§3.4] division.updated (rangeTo only): before and after carry basis, rangeFrom AND rangeTo (all three of the triple, though only one changed); changedFields ["range"]');
select is(tests.q($$select (e.before = jsonb_build_object('seasonName', 'Audit Season', 'divisionId', tests.uid('au:d1'), 'name', 'Audit Div 2', 'basis', 'age',
                                                          'rangeFrom', 7, 'rangeTo', 9, 'weightLimitLb', 90))::text
                      from audit.entry e where e.action = 'division.removed' and e.division_id = tests.uid('au:d1')$$), 'true',
  '[§3.4, Principle IV] division.removed: before keeps every field (name, basis, range, weight limit, season name), so the removal loses nothing');
select is(tests.payload_null('division.removed', 'au:s1', 'after'), 'null', '[§3.4] division.removed: after is null');

select is(tests.payload_is('season.updated', 'au:s1', 'before', $$jsonb_build_object('name', 'Audit Season', 'endDate', '2027-08-15')$$), 'true',
  '[§3.4] season.updated: before = the changed keys only, old values (name, endDate; not sport or startDate)');
select is(tests.payload_is('season.updated', 'au:s1', 'after', $$jsonb_build_object('name', 'Audit Season 2', 'endDate', '2027-08-20', 'seasonName', 'Audit Season 2',
            'changedFields', jsonb_build_array('name', 'endDate'))$$), 'true',
  '[§3.4] season.updated: after = the same keys, new values, plus seasonName and changedFields in the order name, sport, startDate, endDate, ageAsOf (here ["name", "endDate"], though the patch listed endDate first)');
select is(tests.payload_is('season.archived', 'au:s1', 'before', $$jsonb_build_object('archived', false)$$) || '/'
          || tests.payload_is('season.archived', 'au:s1', 'after', $$jsonb_build_object('archived', true, 'seasonName', 'Audit Season 2')$$), 'true/true',
  '[§3.4] season.archived: before {archived: false}, after {archived: true, seasonName}');
select is(tests.payload_is('season.restored', 'au:s1', 'before', $$jsonb_build_object('archived', true)$$) || '/'
          || tests.payload_is('season.restored', 'au:s1', 'after', $$jsonb_build_object('archived', false, 'seasonName', 'Audit Season 2')$$), 'true/true',
  '[§3.4] season.restored: before {archived: true}, after {archived: false, seasonName}');
select is(tests.payload_is('season.deleted', 'au:s1', 'before', $$jsonb_build_object('seasonId', tests.uid('au:s1'), 'name', 'Audit Season 2', 'sport', 'flag_football',
            'startDate', '2027-06-01', 'endDate', '2027-08-20', 'ageAsOf', '2027-06-01')$$) || '/' || tests.payload_null('season.deleted', 'au:s1', 'after'), 'true/null',
  '[§3.4, Principle IV] season.deleted: before holds the season''s fields, after is null');

-- the copy-create payload: copiedFrom = {seasonId, name, divisionCount, divisions: [the full list]}; the order of the list is not specified
select is(tests.q($$select ((tests.lastj('season.created', tests.uid('au:c1'), 'after') - 'copiedFrom')
                           = jsonb_build_object('seasonId', tests.uid('au:c1'), 'name', 'Fall 2028', 'sport', 'tackle_football',
                                                'startDate', '2028-08-01', 'endDate', '2028-11-12', 'ageAsOf', '2028-09-01'))::text$$), 'true',
  '[US2-2, §3.4] the copy''s entry holds the new season''s own fields (new name, dates, "as of" 2028-09-01, not the source''s)');
select is(tests.q($$select (a.cf - 'divisions' = jsonb_build_object('seasonId', tests.season_id('Chargers', 'Fall 2026'), 'name', 'Fall 2026', 'divisionCount', 2))::text
                      from (select tests.lastj('season.created', tests.uid('au:c1'), 'after') -> 'copiedFrom' as cf) a$$), 'true',
  '[US2-2, §3.4] ... copiedFrom = {seasonId of the source, the source''s name at copy time, divisionCount: 2, divisions}');
select is(tests.q($$select (select string_agg(x::text, '|' order by x::text) from jsonb_array_elements(a.cf -> 'divisions') x)
                           = (select string_agg(x::text, '|' order by x::text) from jsonb_array_elements(jsonb_build_array(
                                jsonb_build_object('name', 'K–2nd', 'basis', 'grade', 'rangeFrom', 0, 'rangeTo', 2, 'weightLimitLb', 75),
                                jsonb_build_object('name', '3rd–4th', 'basis', 'grade', 'rangeFrom', 3, 'rangeTo', 4, 'weightLimitLb', 100))) x)
                      from (select tests.lastj('season.created', tests.uid('au:c1'), 'after') -> 'copiedFrom' as cf) a$$), 'true',
  '[US2-2, Principle IV, §3.4] ... copiedFrom.divisions lists every copied division with name, basis, rangeFrom, rangeTo, weightLimitLb (K–2nd 75 lb, 3rd–4th 100 lb): the single entry records every weight limit created');
select is(tests.payload_is('season.created', 'au:r1', 'after', $$jsonb_build_object('seasonId', tests.uid('au:r1'), 'name', 'Rams Audit', 'sport', 'cheer',
            'startDate', '2027-06-01', 'endDate', '2027-08-15', 'ageAsOf', '2027-06-01', 'copiedFrom', null)$$), 'true',
  '[§3.4] a season created from scratch has copiedFrom null (also in Rams)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Who can read the entries (002's audit policy, unchanged): fresh admins of the org only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$), '10',
  '[FR-012, SC-004] hal reads the ten entries of the audit season: season.created, division.added, division.updated x3, division.removed, season.updated, season.archived, season.restored, season.deleted');
select is(tests.q_as('hal_stale', $$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$) || '/'
          || tests.q_as('dana', $$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$) || '/'
          || tests.q_as('alice', $$select count(*) from audit.entry where season_id = tests.uid('au:s1')$$), '0/0/0',
  '[FR-011, SC-003] without a fresh check, from another org, or as a guardian: none of those entries is readable');

select * from finish();
rollback;
