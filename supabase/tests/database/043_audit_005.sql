-- 043_audit_005.sql  (T010, tests-first; FR-010, FR-011, SC-005, Principle IV)
-- Every team event writes exactly ONE audit.entry, with the payload of data-model 005 §3.4, and notifies nobody (FR-011: setup edits
-- are not pushed). Format of tests.audit_delta: '<entries>/<sensitive entries>/<action>'. A copy-create of N divisions and M teams
-- writes ONE entry (season.created), not N + M + 1. Replays, no-ops and refused commands write none.
-- The world is tests.seed_world_or_diag() (data-model 005 §9): the seed is built only through the commands, so its own entries are checked first.
-- Source: data-model 005 §3.3, §3.4, §6.2, §9; spec FR-010, FR-011, SC-005.
begin;
select plan(50);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction). Teams of the audit run are tests.uid('au5:<n>'), in Chargers / Fall 2027.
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
create function tests.tj(p_action text, p_team text, p_side text) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare v jsonb;
begin
  select case when p_side = 'before' then e.before else e.after end into v
    from audit.entry e where e.action = p_action and e.team_id = tests.uid(p_team) order by e.id desc limit 1;
  return v;
end $f$;
-- the Nth (0-based) entry of an action for a team
create function tests.tjn(p_action text, p_team text, p_side text, p_n int) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare v jsonb;
begin
  select case when p_side = 'before' then e.before else e.after end into v
    from audit.entry e where e.action = p_action and e.team_id = tests.uid(p_team) order by e.id offset p_n limit 1;
  return v;
end $f$;
create function tests.tcols(p_action text, p_team text) returns text
language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select e.actor_kind || '/' || coalesce(e.actor_display_name, '-') || '/' || (e.organization_ids = array[tests.org_id('Chargers')])::text
         || '/' || (e.season_id = tests.season_id('Chargers', 'Fall 2027'))::text || '/' || (e.division_id is not null)::text
         || '/' || (e.child_id is null and e.subject_adult_id is null and e.membership_id is null and e.invite_id is null and e.guardianship_id is null)::text
    into v from audit.entry e where e.action = p_action and e.team_id = tests.uid(p_team) order by e.id desc limit 1;
  return coalesce(v, '<no entry>');
exception when others then
  return 'ERROR:' || sqlstate;
end $f$;

-- SQL text yielding a Chargers Fall 2027 division id
create function tests.dv(p_name text) returns text language sql as $f$
  select format('tests.division_id(''Chargers'', ''Fall 2027'', %L)', p_name)
$f$;

create function tests.at(p_id text, p_div_sql text, p_name text, p_org text default 'Chargers') returns text language sql as $f$
  select format('select * from app.add_team(tests.org_id(%L), %s, tests.uid(%L), %L)', p_org, p_div_sql, p_id, p_name)
$f$;
create function tests.ut(p_id text, p_ver int, p_patch_sql text, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.update_team(tests.org_id(%L), tests.uid(%L), %s, (%s)::jsonb)', p_org, p_id, p_ver, p_patch_sql)
$f$;
create function tests.art(p_id text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.archive_team(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_id, p_ver)
$f$;
create function tests.rst(p_id text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.restore_team(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_id, p_ver)
$f$;
create function tests.dlt(p_id text, p_ver int, p_org text default 'Chargers') returns text language sql as $f$
  select format('select app.delete_team(tests.org_id(%L), tests.uid(%L), %s)', p_org, p_id, p_ver)
$f$;
create function tests.cs(p_id text, p_name text, p_copy_sql text default 'null::uuid', p_teams text default 'false') returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(''Chargers''), tests.uid(%L), %L, ''tackle_football''::app.sport, ''2028-08-01''::date, ''2028-11-12''::date, ''2028-09-01''::date, %s, %s)',
                p_id, p_name, p_copy_sql, p_teams)
$f$;
create function tests.payload_is(p_action text, p_team text, p_side text, p_expected_sql text) returns text language sql as $f$
  select tests.q(format('select (tests.tj(%L, %L, %L) = (%s))::text', p_action, p_team, p_side, p_expected_sql))
$f$;
create function tests.payload_null(p_action text, p_team text, p_side text) returns text language sql as $f$
  select tests.q(format('select coalesce(tests.tj(%L, %L, %L)::text, ''null'')', p_action, p_team, p_side))
$f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. The seed's own entries (data-model 005 §9 hand count: O1 = team.added x4 + team.archived 1 = 5, O2 = 1, O3 = 1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select o.name || ':' || e.action || ':' || count(*) from audit.entry e join app.organization o on o.id = e.organization_ids[1]
                         where e.team_id is not null and e.action like 'team.%' group by o.name, e.action$$),
  tests.srt('Chargers:team.added:4', 'Chargers:team.archived:1', 'Mustangs:team.added:1', 'Rams:team.added:1'),
  '[FR-010, SC-005, §9] (006: team.* entries only, the staff entries are counted in 044) the seed wrote: Chargers 4 team.added + 1 team.archived (= 5); Mustangs 1; Rams 1');
select is(tests.q($$select count(*) from audit.entry where action = 'team.added' and team_id = tests.team_id('Chargers', 'Fall 2027', '3rd–4th White')$$)
          || '/' || tests.q($$select count(*) from audit.entry where action = 'season.created' and season_id = tests.season_id('Chargers', 'Fall 2027')$$), '1/1',
  '[SC-005, §3.4] White has its own team.added entry; the season''s copy-create is still its single season.created entry');
select is(tests.q($$select count(*) from audit.entry where team_id is not null and action like 'team.%' and (division_id is null or season_id is null)$$) || '/'
          || tests.q($$select count(*) from audit.entry where team_id is not null and action like 'team.%' and (child_id is not null or subject_adult_id is not null or membership_id is not null or invite_id is not null)$$),
  '0/0', '[FR-010, §3.4] every team entry carries season_id, division_id and team_id, and no family or membership reference');

-- ---------------------------------------------------------------------------------------------------------
-- 2. One entry per command, by hal (Chargers, Fall 2027). Nothing else is written: no notice, no outbox row, no sensitive row.
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();


select is(tests.audit_delta_as('hal', tests.at('au5:t1', tests.dv('K–2nd'), 'Audit One')), '1/0/team.added', '[FR-010, SC-005] add_team: exactly one entry');
select is(tests.audit_delta_as('hal', tests.at('au5:t1', tests.dv('K–2nd'), 'Audit One')), '0/0/-', '[R3, §3.4] the same add again (a replay): no entry');
select is(tests.audit_delta_as('hal', tests.ut('au5:t1', 1, format('jsonb_build_object(''name'', ''Audit Two'', ''divisionId'', %s)', tests.dv('3rd–4th')))),
  '1/0/team.updated', '[FR-010, SC-005, US2-3] update_team (rename and move in one save): exactly one entry');
select is(tests.audit_delta_as('hal', tests.ut('au5:t1', 2, format('jsonb_build_object(''name'', ''Audit Two'', ''divisionId'', %s)', tests.dv('3rd–4th')))),
  '0/0/-', '[§6.2, §3.4] update_team that changes nothing: no entry');
select is(tests.audit_delta_as('hal', tests.ut('au5:t1', 2, '''{"name":"Audit Three"}''')), '1/0/team.updated', '[FR-010, SC-005] update_team (rename only): exactly one entry');
select is(tests.audit_delta_as('hal', tests.ut('au5:t1', 3, format('jsonb_build_object(''divisionId'', %s)', tests.dv('K–2nd')))), '1/0/team.updated',
  '[FR-010, SC-005] update_team (move only): exactly one entry');

-- refused commands write nothing (snapshot the audit total, try several refusals, compare)
create temp table t043 (n int);
insert into t043 values (tests.audit_total());
select is(tests.err_as('hal', tests.ut('au5:t1', 1, '''{"name":"Stale"}''')), 'SM022', '[FR-012] a stale update is refused: SM022');
select is(tests.err_as('hal', tests.ut('au5:t1', 4, '''{"name":"K–2nd Navy"}''')), 'SM024', '[FR-001] a taken name is refused: SM024');
select is(tests.err_as('hal', tests.ut('au5:t1', 4, '''{"colour":"red"}''')), 'SM009', '[FR-001] an invalid patch is refused: SM009');
select is(tests.err_as('olga', tests.at('au5:x1', tests.dv('K–2nd'), 'Olga Team')), 'SM001', '[FR-009] a non-admin is refused: SM001');
select is(tests.err_as('hal_nocheck', tests.at('au5:x2', tests.dv('K–2nd'), 'Nocheck Team')), 'SM016', '[FR-009] an admin without a fresh check is refused: SM016');
select is(tests.err_as('hal', tests.at('au5:x3', 'tests.division_id(''Mustangs'', ''Fall 2027'', ''8U'')', 'Foreign Team')), 'SM023',
  '[SC-004] adding to another org''s division is refused: SM023');
select is(tests.err_as('hal', format('select app.remove_division(tests.org_id(''Chargers''), %s, 1)', tests.dv('K–2nd'))), 'SM029',
  '[FR-007] removing a division that holds teams is refused: SM029');
select is(tests.q($$select tests.audit_total() - (select n from t043)$$) || '/'
          || tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname in ('add_team', 'update_team')$$), '0/2',
  '[FR-010, SC-005] none of the seven refused commands wrote an audit entry (and the commands exist, so the refusals above are real)');

select is(tests.audit_delta_as('hal', tests.art('au5:t1', 4)), '1/0/team.archived', '[FR-010, SC-005] archive_team: exactly one entry');
select is(tests.audit_delta_as('hal', tests.rst('au5:t1', 5)), '1/0/team.restored', '[FR-010, SC-005] restore_team: exactly one entry');
select is(tests.audit_delta_as('hal', tests.dlt('au5:t1', 6)), '1/0/team.deleted', '[FR-010, SC-005] delete_team: exactly one entry');

-- ida acts in Rams, where she is also an admin; the entry names the org the command named, not "her orgs"
select is(tests.audit_delta_as('ida', tests.at('au5:r1', 'tests.division_id(''Rams'', ''Fall 2027 Cheer'', ''Mini'')', 'Mini Comets', 'Rams')), '1/0/team.added',
  '[FR-010, SC-005] ida adding a team in Rams: one entry');
select is(tests.q($$select (e.organization_ids = array[tests.org_id('Rams')])::text || '/' || e.actor_display_name from audit.entry e where e.team_id = tests.uid('au5:r1')$$), 'true/Ida Ito',
  '[FR-010, §3.4] ... its organization_ids is {Rams} only (not Chargers, though ida administers both), the actor is ida');

-- the copy-create: ONE entry for the season, its divisions and its teams (SC-005)
select is(tests.audit_delta_as('hal', tests.cs('au5:c1', 'Fall 2028', 'tests.season_id(''Chargers'', ''Fall 2027'')', 'true')), '1/0/season.created',
  '[US4, FR-010, SC-005] a copy-create of 2 divisions with 3 active and 1 archived team writes exactly one entry');
select is(tests.q($$select count(*) from app.division where season_id = tests.uid('au5:c1')$$) || '/' || tests.q($$select count(*) from app.team where season_id = tests.uid('au5:c1')$$)
          || '/' || tests.q($$select count(*) from audit.entry where season_id = tests.uid('au5:c1')$$) || '/'
          || tests.q($$select count(*) from audit.entry where season_id = tests.uid('au5:c1') and team_id is not null$$), '2/3/1/0',
  '[US4, SC-005] ... the copy has 2 divisions and 3 teams (the archived one was not copied) and none of them has an entry of its own');
select is(tests.q($$select (a.cf ->> 'teamCount') || '/' || jsonb_array_length(a.cf -> 'teams')
                      from (select tests.lastj('season.created', tests.uid('au5:c1'), 'after') -> 'copiedFrom' as cf) a$$), '3/3',
  '[SC-005, §3.4] copiedFrom.teamCount = 3 and teams lists the 3');
select is(tests.q($$select (select string_agg(x::text, '|' order by x::text) from jsonb_array_elements(a.cf -> 'teams') x)
                           = (select string_agg(x::text, '|' order by x::text) from jsonb_array_elements(jsonb_build_array(
                                jsonb_build_object('name', 'K–2nd Navy', 'divisionName', 'K–2nd'),
                                jsonb_build_object('name', '3rd–4th Navy', 'divisionName', '3rd–4th'),
                                jsonb_build_object('name', '3rd–4th Gold', 'divisionName', '3rd–4th'))) x)
                      from (select tests.lastj('season.created', tests.uid('au5:c1'), 'after') -> 'copiedFrom' as cf) a$$), 'true',
  '[SC-005, Principle IV, §3.4] ... teams = [{name, divisionName}] for K–2nd Navy, 3rd–4th Navy and 3rd–4th Gold (the order of the list is not asserted)');
select is(tests.audit_delta_as('hal', tests.cs('au5:c2', 'Fall 2029', 'tests.season_id(''Chargers'', ''Fall 2027'')', 'false')), '1/0/season.created',
  '[US4, SC-005] a copy without teams writes one entry');
select is(tests.q($$select (cf ? 'teamCount')::text || '/' || (cf ? 'teams')::text || '/' || (cf ->> 'divisionCount')
                      from (select tests.lastj('season.created', tests.uid('au5:c2'), 'after') -> 'copiedFrom' as cf) a$$), 'false/false/2',
  '[§3.4] ... and its payload is 004''s: copiedFrom has no teamCount and no teams key');
select is(tests.audit_delta_as('hal', tests.cs('au5:c1', 'Fall 2028', 'tests.season_id(''Chargers'', ''Fall 2027'')', 'true')), '0/0/-',
  '[R3, §3.4] the same copy-create again (a replay): no entry, nothing added');

-- nothing was pushed, noticed or queued (FR-011)
select is(tests.qrows($$select recipient || ':' || kind from tests.new_admin_notices()$$) || '/' || tests.q($$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$), '<none>/7',
  '[FR-011, §3.4] none of these events created an admin notice');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$) || '/' || tests.q($$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$), '<none>/7',
  '[FR-011, §3.4] ... nor any notice at all');
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox()$$) || '/' || tests.q($$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$), '<none>/7',
  '[FR-011, §3.4] ... nor any push outbox row');
select is(tests.q($$select count(*) from audit.entry_sensitive s join audit.entry e on e.id = s.entry_id where e.team_id is not null and e.action like 'team.%'$$), '0',
  '[FR-011, §3.4] ... nor any entry_sensitive row');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Columns common to every entry (§3.4: actor, organization_ids, season_id, division_id and team_id, no child)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.tcols(a, 'au5:t1'), 'adult/Hal Hill/true/true/true/true', format('[FR-010, §3.4] %s: actor hal, organization_ids {Chargers}, season, division and team set, no child', a))
  from unnest(array['team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted']) a;
select is(tests.q($$select string_agg((division_id = tests.division_id('Chargers', 'Fall 2027', case when n = 0 then '3rd–4th' when n = 1 then '3rd–4th' else 'K–2nd' end))::text, ',' order by n)
                      from (select division_id, row_number() over (order by id) - 1 as n from audit.entry where team_id = tests.uid('au5:t1') and action = 'team.updated') u$$),
  'true,true,true', '[§3.4] team.updated names the division AFTER the change: 3rd–4th for the rename-and-move and the rename, K–2nd after the move back');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Payloads (§3.4): camelCase keys; names are the names at the time of the event
-- ---------------------------------------------------------------------------------------------------------
select is(tests.payload_null('team.added', 'au5:t1', 'before'), 'null', '[§3.4] team.added: before is null');
select is(tests.payload_is('team.added', 'au5:t1', 'after', $$jsonb_build_object('seasonName', 'Fall 2027', 'divisionId', tests.division_id('Chargers', 'Fall 2027', 'K–2nd'),
            'divisionName', 'K–2nd', 'teamId', tests.uid('au5:t1'), 'name', 'Audit One')$$), 'true',
  '[§3.4] team.added: after = {seasonName, divisionId, divisionName, teamId, name}');

select is(tests.q($$select (tests.tjn('team.updated', 'au5:t1', 'before', 0) = jsonb_build_object('name', 'Audit One', 'divisionId', tests.division_id('Chargers', 'Fall 2027', 'K–2nd'), 'divisionName', 'K–2nd'))::text$$), 'true',
  '[§3.4] team.updated (rename and move): before = {name, divisionId, divisionName}, old values');
select is(tests.q($$select (tests.tjn('team.updated', 'au5:t1', 'after', 0) = jsonb_build_object('name', 'Audit Two', 'divisionId', tests.division_id('Chargers', 'Fall 2027', '3rd–4th'),
                      'seasonName', 'Fall 2027', 'divisionName', '3rd–4th', 'teamName', 'Audit Two', 'changedFields', jsonb_build_array('name', 'division')))::text$$), 'true',
  '[§3.4] team.updated (rename and move): after = {name, divisionId} plus seasonName, divisionName, teamName (after) and changedFields ["name", "division"] (rename and move are ONE entry, US2-3)');
select is(tests.q($$select (tests.tjn('team.updated', 'au5:t1', 'before', 1) = jsonb_build_object('name', 'Audit Two'))::text
                         || '/' || (tests.tjn('team.updated', 'au5:t1', 'after', 1) = jsonb_build_object('name', 'Audit Three', 'seasonName', 'Fall 2027', 'divisionName', '3rd–4th',
                                                                    'teamName', 'Audit Three', 'changedFields', jsonb_build_array('name')))::text$$), 'true/true',
  '[§3.4] team.updated (rename only): before {name}, after {name, seasonName, divisionName, teamName, changedFields: ["name"]}');
select is(tests.q($$select (tests.tjn('team.updated', 'au5:t1', 'before', 2) = jsonb_build_object('divisionId', tests.division_id('Chargers', 'Fall 2027', '3rd–4th'), 'divisionName', '3rd–4th'))::text
                         || '/' || (tests.tjn('team.updated', 'au5:t1', 'after', 2) = jsonb_build_object('divisionId', tests.division_id('Chargers', 'Fall 2027', 'K–2nd'),
                                       'seasonName', 'Fall 2027', 'divisionName', 'K–2nd', 'teamName', 'Audit Three', 'changedFields', jsonb_build_array('division')))::text$$), 'true/true',
  '[§3.4] team.updated (move only): before {divisionId, divisionName}, after {divisionId, seasonName, divisionName, teamName, changedFields: ["division"]}');

select is(tests.payload_is('team.archived', 'au5:t1', 'before', $$jsonb_build_object('archived', false)$$) || '/'
          || tests.payload_is('team.archived', 'au5:t1', 'after', $$jsonb_build_object('archived', true, 'seasonName', 'Fall 2027', 'divisionName', 'K–2nd', 'teamName', 'Audit Three')$$), 'true/true',
  '[§3.4] team.archived: before {archived: false}, after {archived: true, seasonName, divisionName, teamName}');
select is(tests.payload_is('team.restored', 'au5:t1', 'before', $$jsonb_build_object('archived', true)$$) || '/'
          || tests.payload_is('team.restored', 'au5:t1', 'after', $$jsonb_build_object('archived', false, 'seasonName', 'Fall 2027', 'divisionName', 'K–2nd', 'teamName', 'Audit Three')$$), 'true/true',
  '[§3.4] team.restored: before {archived: true}, after {archived: false, seasonName, divisionName, teamName}');
select is(tests.payload_is('team.deleted', 'au5:t1', 'before', $$jsonb_build_object('seasonName', 'Fall 2027', 'divisionId', tests.division_id('Chargers', 'Fall 2027', 'K–2nd'),
            'divisionName', 'K–2nd', 'teamId', tests.uid('au5:t1'), 'name', 'Audit Three', 'endedStaffCount', 0)$$) || '/' || tests.payload_null('team.deleted', 'au5:t1', 'after'), 'true/null',
  '[§3.4, Principle IV] team.deleted: before keeps every field (the row is gone; 006 adds endedStaffCount), after is null');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Who can read the entries (002's audit policy, unchanged): fresh admins of the org only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$), '7',
  '[FR-010, SC-005] hal reads the seven entries of the audit team: added, updated x3, archived, restored, deleted');
select is(tests.q_as('hal_stale', $$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$) || '/'
          || tests.q_as('dana', $$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$) || '/'
          || tests.q_as('alice', $$select count(*) from audit.entry where team_id = tests.uid('au5:t1')$$), '0/0/0',
  '[FR-009, SC-004] without a fresh check, from another org, or as a guardian: none of those entries is readable');

select * from finish();
rollback;
