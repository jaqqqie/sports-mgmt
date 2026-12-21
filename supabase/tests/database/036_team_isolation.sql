-- 036_team_isolation.sql  (T010, tests-first; SC-004, FR-009, Principle I)
-- Teams of one organization are invisible to, and untouchable by, the admins of every other organization, even when they share a
-- league (Chargers and Mustangs) or one adult administers two orgs (ida: Chargers and Rams). Source: data-model 005 §4, §6.2, §9; plan "pgTAP".
--   reads:  hal sees Chargers' 4 teams; ida Chargers + Rams = 5; dana (Mustangs admin and a guardian) Mustangs' 1 and nothing more.
--   writes: a team command by hal on another org's team id with p_org = Chargers -> SM023 (the team is "gone" in that org);
--           with p_org = the other org -> SM001 (hal is no admin there). Nothing changes.
begin;
select plan(40);

select tests.seed_world_or_diag();

-- Test machinery. p_cmd: add / update / archive / restore / delete; p_org: the org named by the call; p_team: the target team's
-- (org, season, name) as text 'Org|Season|Name' (versions are the team's own, so a refusal can't be a stale version).
create function tests.tc(p_cmd text, p_org text, p_target text) returns text language plpgsql as $f$
declare v_o text := split_part(p_target, '|', 1); v_s text := split_part(p_target, '|', 2); v_n text := split_part(p_target, '|', 3); v_div text := split_part(p_target, '|', 4);
begin
  return case p_cmd
    when 'add'     then format('select * from app.add_team(tests.org_id(%L), tests.division_id(%L, %L, %L), tests.uid(''iso:new''), ''Iso Team'')', p_org, v_o, v_s, v_div)
    when 'update'  then format('select app.update_team(tests.org_id(%L), tests.team_id(%L, %L, %L), tests.team_version(%L, %L, %L), ''{"name":"Iso Renamed"}''::jsonb)', p_org, v_o, v_s, v_n, v_o, v_s, v_n)
    when 'archive' then format('select app.archive_team(tests.org_id(%L), tests.team_id(%L, %L, %L), tests.team_version(%L, %L, %L))', p_org, v_o, v_s, v_n, v_o, v_s, v_n)
    when 'restore' then format('select app.restore_team(tests.org_id(%L), tests.team_id(%L, %L, %L), tests.team_version(%L, %L, %L))', p_org, v_o, v_s, v_n, v_o, v_s, v_n)
    when 'delete'  then format('select app.delete_team(tests.org_id(%L), tests.team_id(%L, %L, %L), tests.team_version(%L, %L, %L))', p_org, v_o, v_s, v_n, v_o, v_s, v_n)
  end;
end $f$;

-- a fingerprint of every team row (so "nothing changed" is one comparison)
create function tests.team_fp() returns text language sql as $f$
  select tests.q($$select count(*) || '/' || coalesce(sum(version), 0) || '/' || coalesce(string_agg(name || (archived_at is not null)::text, ',' order by id), '')
                     || '/' || (select count(*) from audit.entry where team_id is not null) from app.team$$)
$f$;
create temp table iso_fp (fp text);
insert into iso_fp select tests.team_fp();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Reads (SC-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select name from app.team$$), tests.srt('3rd–4th Gold', '3rd–4th Navy', '3rd–4th White', 'K–2nd Navy'),
  '[SC-004, §9] hal reads Chargers'' four teams (archived 3rd–4th White included) and no other organization''s');
select is(tests.qrows_as('ida', $$select name from app.team$$), tests.srt('3rd–4th Gold', '3rd–4th Navy', '3rd–4th White', 'K–2nd Navy', 'Mini Stars'),
  '[SC-004, §9] ida reads Chargers'' four and Rams'' one (5), not Mustangs''');
select is(tests.qrows_as('dana', $$select name from app.team$$), '8U Navy',
  '[SC-004, §9] dana (Mustangs admin, also a guardian) reads Mustangs'' one team and nothing more');
select is(tests.q_as('hal', $$select count(*) from app.team where organization_id = tests.org_id('Mustangs') or organization_id = tests.org_id('Rams')$$), '0',
  '[SC-004] hal asking for Mustangs'' and Rams'' teams by organization gets no row (same league as Mustangs gives nothing)');
select is(tests.q_as('hal', $$select count(*) from app.team where id = tests.team_id('Mustangs', 'Fall 2027', '8U Navy')$$), '0',
  '[SC-004] hal asking for Mustangs'' team by id gets no row');
select is(tests.q_as('dana', $$select count(*) from app.team where organization_id = tests.org_id('Chargers')$$), '0',
  '[SC-004] dana reads none of Chargers'' teams');
select is(tests.q_as('alice', $$select count(*) from app.team$$) || '/' || tests.q_as('hal_stale', $$select count(*) from app.team$$) || '/' || tests.q_as('kim', $$select count(*) from app.team$$),
  '0/0/0', '[SC-004, FR-009] a guardian, an admin without a fresh check and a removed admin read no team');
select is(tests.q_as('ida', $$select count(*) from audit.entry where team_id is not null$$) || '/' || tests.q_as('hal', $$select count(*) from audit.entry where team_id is not null$$)
          || '/' || tests.q_as('dana', $$select count(*) from audit.entry where team_id is not null$$),
  '18/15/4', '[SC-004, §9, 006 §11, 025] team audit entries follow the same walls: ida 18, hal 15, dana 4 (the staff chains, one entry shorter each, and events that name a team)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Writes by hal (Chargers) on other orgs' teams: p_org = Chargers -> SM023; p_org = the team's org -> SM001
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', tests.tc(c, 'Chargers', 'Mustangs|Fall 2027|8U Navy')), 'SM023',
  format('[SC-004, FR-009] hal, p_org = Chargers, %s_team on a Mustangs team id: SM023 (not found in Chargers)', c))
  from unnest(array['update','archive','restore','delete']) c;
select is(tests.err_as('hal', tests.tc(c, 'Chargers', 'Rams|Fall 2027 Cheer|Mini Stars')), 'SM023',
  format('[SC-004, FR-009] hal, p_org = Chargers, %s_team on a Rams team id: SM023', c))
  from unnest(array['update','archive','restore','delete']) c;
select is(tests.err_as('hal', tests.tc(c, 'Mustangs', 'Mustangs|Fall 2027|8U Navy|8U')), 'SM001',
  format('[SC-004, FR-009] hal, p_org = Mustangs, %s_team: SM001 (hal is no admin of Mustangs, though they share a league)', c))
  from unnest(array['add','update','archive','restore','delete']) c;
select is(tests.err_as('hal', tests.tc(c, 'Rams', 'Rams|Fall 2027 Cheer|Mini Stars|Mini')), 'SM001',
  format('[SC-004, FR-009] hal, p_org = Rams, %s_team: SM001', c))
  from unnest(array['add','update','archive','restore','delete']) c;
select is(tests.err_as('hal', tests.tc('add', 'Chargers', 'Mustangs|Fall 2027|8U Navy|8U')), 'SM023',
  '[SC-004] hal, p_org = Chargers, add_team into a Mustangs division: SM023');
select is(tests.err_as('hal', tests.tc('add', 'Chargers', 'Rams|Fall 2027 Cheer|Mini Stars|Mini')), 'SM023',
  '[SC-004] hal, p_org = Chargers, add_team into a Rams division: SM023');

-- the move target is another org's division
select is(tests.err_as('hal', format('select app.update_team(tests.org_id(''Chargers''), tests.team_id(''Chargers'', ''Fall 2027'', ''K–2nd Navy''), tests.team_version(''Chargers'', ''Fall 2027'', ''K–2nd Navy''), %L::jsonb)',
          jsonb_build_object('divisionId', tests.division_id('Mustangs', 'Fall 2027', '8U'))::text)), 'SM023',
  '[SC-004, §6.2] update_team moving a Chargers team into a Mustangs division: SM023');
select is(tests.err_detail_as('hal', format('select app.update_team(tests.org_id(''Chargers''), tests.team_id(''Chargers'', ''Fall 2027'', ''K–2nd Navy''), tests.team_version(''Chargers'', ''Fall 2027'', ''K–2nd Navy''), %L::jsonb)',
          jsonb_build_object('divisionId', tests.division_id('Mustangs', 'Fall 2027', '8U'))::text)), 'SM023:divisionId',
  '[SC-004, §6.2] ... with detail divisionId (the move target is the missing thing, not the team)');

-- ida administers Chargers and Rams: each call is scoped to the org it names
select is(tests.err_as('ida', tests.tc(c, 'Chargers', 'Rams|Fall 2027 Cheer|Mini Stars')), 'SM023',
  format('[SC-004, FR-009] ida, p_org = Chargers, %s_team on her other org''s (Rams) team id: SM023 (an admin of both orgs still names one org per call)', c))
  from unnest(array['update','archive','restore','delete']) c;
select is(tests.err_as('ida', tests.tc('add', 'Chargers', 'Rams|Fall 2027 Cheer|Mini Stars|Mini')), 'SM023',
  '[SC-004] ida, p_org = Chargers, add_team into a Rams division: SM023');
select is(tests.err_as('ida', tests.tc('update', 'Rams', 'Chargers|Fall 2027|K–2nd Navy')), 'SM023',
  '[SC-004] ida, p_org = Rams, update_team on a Chargers team id: SM023');
select is(tests.err_as('dana', tests.tc('update', 'Mustangs', 'Chargers|Fall 2027|K–2nd Navy')), 'SM023',
  '[SC-004] dana, p_org = Mustangs, update_team on a Chargers team id: SM023');

-- a copy from another org's season, with teams
select is(tests.err_as('hal', format('select * from app.create_season(tests.org_id(''Chargers''), tests.uid(''iso:copy''), ''Iso Copy'', ''tackle_football''::app.sport, ''2028-08-01''::date, ''2028-11-01''::date, ''2028-09-01''::date, %L::uuid, true)',
          tests.season_id('Mustangs', 'Fall 2027'))), 'SM023',
  '[SC-004, FR-008] create_season copying a Mustangs season with its teams, p_org = Chargers: SM023');
select is(tests.q($$select count(*) from app.season where id = tests.uid('iso:copy')$$) || '/'
          || tests.q($$select count(*) from app.division d where d.season_id = tests.uid('iso:copy')$$) || '/'
          || tests.q($$select count(*) from app.team where season_id = tests.uid('iso:copy')$$), '0/0/0',
  '[SC-004] ... and nothing was created: no season, no division, no team');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Nothing above changed a single team or wrote an audit entry
-- ---------------------------------------------------------------------------------------------------------
select is(tests.team_fp(), (select fp from iso_fp),
  '[SC-004, FR-010] after every refused call the teams (count, versions, names, archive state) and their audit entries are exactly as seeded');

select * from finish();
rollback;
