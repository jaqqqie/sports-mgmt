-- 094_position_permissions.sql  (011 T005, tests-first; FR-008, US4-AS3, US4-AS4, US4-AS6, SC-005, Principle I; data-model §2.3 (rules are in 024), §3.1, §7 "Correct untouched, pinned by tests"; plan Risk R3; ADR 0017)
-- A permission held only while the adult is assigned to a team in a position. authz.my_team_ids_with('own_team_practices.manage') gives the head coach's team and
-- not the assistant's; moving the position moves it at once; an ended assignment, an archived team or an archived season gives nothing; has_permission,
-- holds_permission, my_org_ids_with and my_org_ids_holding never return an org for a position-only permission, so every 'org' command answers SM001 for a head
-- coach; and every OTHER caller of my_team_ids_with returns exactly the rows it returned before 011 (recomputed here from role_permission alone, the old definition).
-- The eight assert_role_definitions refusals (incl. rule 8) are NOT repeated: they live in 024 (patches.md).
-- World: seed_all_011. Chargers teams of personas (006 + 010 seeds):
--   luis head of Navy (Reg Fall) and Navy27 ('Fall 2027' 3rd-4th Navy); kendra assistant of both; ray head of Gold (Reg Fall)? NO: ray is head of Gold27 and of Mini Stars (Rams)
--   and of Gold (Reg Fall); ida (a Chargers admin) assistant of Gold and K2Navy27; priya (registrar) assistant of K2Navy27; cody's and rex's assignments have ended.
begin;
select plan(37);

select tests.seed_all_011();

-- team ids by label, sorted as text
create function tests.ids094(variadic p text[]) returns text language sql as $f$
  select tests.srt(variadic array(select (case l
      when 'Navy' then tests.tm('Navy') when 'Navy27' then tests.tm('Navy27') when 'Gold' then tests.tm('Gold')
      when 'Gold27' then tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold') when 'K2Navy27' then tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy')
      when 'Stars' then tests.team_id('Rams', 'Fall 2027 Cheer', 'Mini Stars') end)::text from unnest(p) l)) $f$;
-- what the function returns for a persona (a one-column set, as text)
create function tests.mine094(p_who text, p_perm text) returns text language sql as $f$
  select tests.qrows_as(p_who, format('select authz.my_team_ids_with(%L)', p_perm)) $f$;
-- the PRE-011 definition recomputed from first principles: an active assignment, through a role that holds the permission role-wide, on a team and a season
-- that are not archived (none of the three permissions below needs MFA)
create function tests.ref094(p_who text, p_perm text) returns text language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select coalesce(string_agg(x.id, ',' order by x.id collate "C"), '<none>') into v
    from (select distinct a.team_id::text as id
            from app.team_assignment a
            join app.membership m on m.id = a.membership_id and m.status = 'active'
            join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_perm::app.permission_key
            join app.team t on t.id = a.team_id and t.archived_at is null
            join app.season s on s.id = t.season_id and s.archived_at is null
           where a.adult_id = tests.uid(p_who) and a.status = 'active') x;
  return v;
end $f$;
-- setups (run by tests.rb as the owner; hal acts)
create function tests.hal094(p_sql text) returns text language sql as $f$ select 'select tests.authenticate_as_adult(''hal''); ' || p_sql $f$;
create function tests.aid094(p_who text, p_team text) returns text language sql as $f$
  select format('tests.assignment_id(%L, ''Chargers'', ''Reg Fall'', %L)', p_who, p_team) $f$;
create function tests.aver094(p_who text, p_team text) returns text language sql as $f$
  select format('tests.assignment_version(%L, ''Chargers'', ''Reg Fall'', %L)', p_who, p_team) $f$;

select is(tests.q($$select count(*) from app.team_event$$) || '/' || tests.q($$select count(*) from app.role_position_permission$$), '8/2',
  'premise: the 011 world exists (8 events) and the coach role has exactly two position rows (the practice permission and 012''s own_team_chat.moderate), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. The data: one row, the head position of the coach role (data-model §2.5); readable by everyone with a session
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select role_key || ':' || position::text || ':' || permission_key::text from app.role_position_permission$$), tests.srt('coach:head:own_team_practices.manage', 'coach:head:own_team_chat.moderate'),
  '[FR-008, ADR 0017, 012 §2.4] the practice permission and own_team_chat.moderate are given to "a coach in the head position" as data');
select is(tests.qrows($$select permission_key::text from app.role_permission where role_key = 'coach'$$), tests.srt('own_teams.read', 'own_team_rosters.read', 'own_team_schedules.read', 'own_team_chat.participate'),
  '[FR-008, US4-AS1, 012 §2.4] the coach role holds the schedule read role-wide (every coach reads the team''s schedule) and the practice permission is NOT among its role-wide permissions');
select is(tests.q_as('hal', $$select count(*) from app.role_position_permission$$) || '/' || tests.q_as('alice', $$select count(*) from app.role_position_permission$$), '2/2',
  '[data-model §2.3] product data, readable by every signed-in persona (the policy is true), like role_permission');

-- ---------------------------------------------------------------------------------------------------------
-- 2. head vs assistant (US4-AS3, US4-AS4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.mine094('luis', 'own_team_practices.manage'), tests.ids094('Navy', 'Navy27'), '[FR-008, US4-AS3] luis, head of Navy (and of Navy27), gets both teams');
select is(tests.mine094('kendra', 'own_team_practices.manage'), '<none>', '[FR-008, US4-AS4] kendra, assistant of the same teams, gets none');
select is(tests.mine094('ray', 'own_team_practices.manage'), tests.ids094('Gold', 'Gold27', 'Stars'),
  '[FR-008] ray, head of Gold, Gold27 and Rams'' Mini Stars, gets all three (position permissions follow the adult across orgs, team by team)');
select is(tests.mine094('ida', 'own_team_practices.manage') || '/' || tests.mine094('priya', 'own_team_practices.manage'), '<none>/<none>',
  '[FR-008, US4-AS4] ida (an admin, assistant of Gold) and priya (a registrar, assistant of K2Navy27) get none: an assistant never holds it');
select is(tests.mine094('hal', 'own_team_practices.manage') || '/' || tests.mine094('alice', 'own_team_practices.manage') || '/' || tests.mine094('olga', 'own_team_practices.manage'),
  '<none>/<none>/<none>', '[FR-008, Principle I] an org admin, a guardian and a person with no role get none (an admin acts through the Admin tab: schedules.manage)');
select is(tests.mine094('cody', 'own_team_practices.manage') || '/' || tests.mine094('rex', 'own_team_practices.manage'), '<none>/<none>',
  '[US4-AS6] cody (assignment ended) and rex (head of K2Navy27, then removed from staff: assignment ended) get none although rex was a head');
select is(tests.mine094('luis', 'own_team_schedules.read'), tests.ids094('Navy', 'Navy27'), 'control: the role-wide schedule read gives luis the same two teams');
select is(tests.mine094('kendra', 'own_team_schedules.read'), tests.ids094('Navy', 'Navy27'),
  '[FR-010, US4-AS1] ... and kendra the same two: every coach of a team reads its schedule, whatever the position (rule 8: never by position)');

-- ---------------------------------------------------------------------------------------------------------
-- 3. A change of position moves it at once (US4-AS3; the answer is read live, nothing cached: ADR 0002)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.hal094(format('select app.set_staff_position(tests.org_id(''Chargers''), %s, %s, ''head'', %s)', tests.aid094('kendra', '3rd–4th Navy'), tests.aver094('kendra', '3rd–4th Navy'), tests.aid094('luis', '3rd–4th Navy'))),
                   $$tests.mine094('kendra', 'own_team_practices.manage') || '/' || tests.mine094('luis', 'own_team_practices.manage')$$),
  tests.ids094('Navy') || '/' || tests.ids094('Navy27'),
  '[FR-008, US4-AS3] hal makes kendra head of Reg Fall Navy (swapping luis): kendra gets Navy at once, luis keeps only Navy27 (his other team) and loses Navy');
select is(tests.rb(tests.hal094(format('select app.set_staff_position(tests.org_id(''Chargers''), %s, %s, ''assistant'', null)', tests.aid094('luis', '3rd–4th Navy'), tests.aver094('luis', '3rd–4th Navy'))),
                   $$tests.mine094('luis', 'own_team_practices.manage')$$), tests.ids094('Navy27'),
  '[FR-008] hal makes luis an assistant of Reg Fall Navy: the permission leaves with the position at once; the other team still counts');
select is(tests.mine094('luis', 'own_team_practices.manage'), tests.ids094('Navy', 'Navy27'), 'control: after those rolled-back moves luis is back to both teams (no leak from the setups)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Ended assignment, archived team, archived season: nothing (006's own-team rule; US4-AS6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.hal094(format('select app.unassign_staff(tests.org_id(''Chargers''), %s, %s)', tests.aid094('luis', '3rd–4th Navy'), tests.aver094('luis', '3rd–4th Navy'))),
                   $$tests.mine094('luis', 'own_team_practices.manage') || '/' || tests.mine094('luis', 'own_team_schedules.read')$$), tests.ids094('Navy27') || '/' || tests.ids094('Navy27'),
  '[US4-AS6] hal takes luis off Reg Fall Navy: both the practice permission and the schedule read go with the ended assignment (Navy27 stays)');
select is(tests.rb(tests.hal094(format('select app.archive_team(tests.org_id(''Chargers''), tests.tm(''Navy27''), tests.team_version(''Chargers'', ''Fall 2027'', ''3rd–4th Navy''))')),
                   $$tests.mine094('luis', 'own_team_practices.manage') || '/' || tests.mine094('luis', 'own_team_schedules.read')$$), tests.ids094('Navy') || '/' || tests.ids094('Navy'),
  '[US4-AS6] an archived team (Navy27, no events) drops out of both answers');
select is(tests.rb(tests.hal094($$select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$),
                   $$tests.mine094('luis', 'own_team_practices.manage') || '/' || tests.mine094('luis', 'own_team_schedules.read') || '/' || tests.mine094('ray', 'own_team_practices.manage')$$),
  tests.ids094('Navy27') || '/' || tests.ids094('Navy27') || '/' || tests.ids094('Gold27', 'Stars'),
  '[US4-AS6, US6-AS4] archiving Reg Fall (events and all) drops its teams out for luis and for ray (ray keeps Gold27 and Mini Stars): coaches lose an archived season''s team pages');

-- ---------------------------------------------------------------------------------------------------------
-- 5. A position permission never makes anyone an org-wide holder (data-model §7: has_permission, holds_permission, my_org_ids_* read role_permission only)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('luis', $$select authz.has_permission(tests.org_id('Chargers'), 'own_team_practices.manage')::text || '/' || authz.holds_permission(tests.org_id('Chargers'), 'own_team_practices.manage')::text$$),
  'false/false', '[FR-008, data-model §7] luis does not "have" or "hold" the practice permission in the org: it is held team by team, by position');
select is(tests.q_as('luis', $$select authz.has_permission(tests.org_id('Chargers'), 'own_team_schedules.read')::text || '/' || authz.holds_permission(tests.org_id('Chargers'), 'own_team_schedules.read')::text$$),
  'true/true', 'control: the role-wide schedule read is held org-wide (both functions say true), so the false above is about the position, not the function');
select is(tests.qrows_as('luis', $$select authz.my_org_ids_with('own_team_practices.manage')$$) || '/' || tests.qrows_as('luis', $$select authz.my_org_ids_holding('own_team_practices.manage')$$),
  '<none>/<none>', '[FR-008, data-model §7] my_org_ids_with and my_org_ids_holding never return the org for a position-only permission (no org-wide effect, no Admin-tab effect)');
select is(tests.qrows_as('luis', $$select authz.my_org_ids_with('own_team_schedules.read')$$), tests.org_id('Chargers')::text, 'control: the same function returns the org for the role-wide permission');
select is(tests.qrows_as('ray', $$select authz.my_org_ids_with('own_team_practices.manage')$$) || '/' || tests.qrows_as('ida', $$select authz.my_org_ids_with('own_team_practices.manage')$$),
  '<none>/<none>', '[FR-008] ray (head in two orgs) and ida (an admin who coaches) get no org either');
select is(tests.q_as('hal', $$select authz.has_permission(tests.org_id('Chargers'), 'schedules.manage')::text || '/' || authz.has_permission(tests.org_id('Chargers'), 'own_team_practices.manage')::text$$),
  'true/false', '[FR-008] control: the admin holds schedules.manage and does not hold the practice permission (it is a coach''s, by position)');

-- every 'org' command answers SM001 for a head coach (the admin path needs schedules.manage), where the coach path accepts the same call
select is(tests.err_as('luis', tests.sql_add('Chargers', 'Navy', 'org', tests.uid('t094:add'), tests.ev('practice', tests.sch_monday() + 15, '18:00', '19:30', null, 'Boerne City Park, Field 3'))) || '/'
          || tests.err_as('luis', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'org', '{"location":"Elsewhere"}')) || '/'
          || tests.err_as('luis', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'org', 'weather')) || '/'
          || tests.err_as('luis', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'org')), 'SM001/SM001/SM001/SM001',
  '[FR-008, US4-AS3, data-model §7] luis, head of Navy, is refused (SM001) by all four commands on the admin path: the position permission grants nothing org-wide');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t094:add'), tests.ev('practice', tests.sch_monday() + 15, '18:00', '19:30', null, 'Boerne City Park, Field 3')))),
  'none', 'control: the same add through the coach path is accepted for luis');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'coach', '{"location":"Elsewhere"}'))) || '/'
          || tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'coach', 'weather'))) || '/'
          || tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'coach'))), 'none/none/none',
  'control: change, cancel and delete of a practice are accepted for luis through the coach path');
select is(tests.err_as('kendra', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t094:add'), tests.ev('practice', tests.sch_monday() + 15, '18:00', '19:30', null, 'Boerne City Park, Field 3'))) || '/'
          || tests.err_as('kendra', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'coach', '{"location":"Elsewhere"}')) || '/'
          || tests.err_as('kendra', tests.sql_cancel('Chargers', tests.event_id('Navy', 1), 'coach', 'weather')) || '/'
          || tests.err_as('kendra', tests.sql_delete('Chargers', tests.event_id('Navy', 1), 'coach')), 'SM001/SM001/SM001/SM001',
  '[FR-008, US4-AS4] kendra, the assistant, is refused by all four commands on the coach path');
select is(tests.err_as('hal', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t094:add'), tests.ev('practice', tests.sch_monday() + 15, '18:00', '19:30', null, 'Boerne City Park, Field 3'))) || '/'
          || tests.err_as('hal', tests.sql_change('Chargers', tests.event_id('Navy', 1), 'coach', '{"location":"Elsewhere"}')), 'SM001/SM001',
  '[FR-008, US4-AS7] an org admin who is not assigned to the team gets nothing from the coach path (the coach path needs the assignment, not the admin role)');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'hal', tests.sql_add('Chargers', 'Navy', 'org', tests.uid('t094:add'), tests.ev('practice', tests.sch_monday() + 15, '18:00', '19:30', null, 'Boerne City Park, Field 3')))),
  'none', 'control: hal''s add through the admin path is accepted');

-- T091 (FR-008): a new rule is data. Giving the assistant position the practice permission (rolled back) lets kendra add a practice with no code change
select is(tests.rb($$select ops.define_role_positions('coach', array['own_team_practices.manage']::app.permission_key[], array['own_team_practices.manage']::app.permission_key[]); set constraints all immediate$$,
                   format('tests.err_as(%L, %L) || ''/'' || tests.mine094(%L, %L)', 'kendra', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t094:asst'), tests.ev('practice', tests.sch_monday() + 15, '18:00', '19:30', null, 'Boerne City Park, Field 3')),
                          'kendra', 'own_team_practices.manage')),
  'none/' || tests.ids094('Navy', 'Navy27'),
  '[FR-008, T091] with the assistant position given the practice permission by data (ops.define_role_positions), kendra adds a practice and holds the permission on both her teams');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Plan Risk R3: every OTHER caller of my_team_ids_with returns the rows it returned before 011
-- ---------------------------------------------------------------------------------------------------------
select is(tests.mine094('luis', 'own_teams.read') || '|' || tests.mine094('kendra', 'own_teams.read') || '|' || tests.mine094('ray', 'own_teams.read'),
  tests.ref094('luis', 'own_teams.read') || '|' || tests.ref094('kendra', 'own_teams.read') || '|' || tests.ref094('ray', 'own_teams.read'),
  '[plan R3] own_teams.read (006): luis, kendra and ray get the rows the pre-011 definition gives (head and assistant alike)');
select is(tests.mine094('luis', 'own_team_rosters.read') || '|' || tests.mine094('kendra', 'own_team_rosters.read') || '|' || tests.mine094('ray', 'own_team_rosters.read'),
  tests.ref094('luis', 'own_team_rosters.read') || '|' || tests.ref094('kendra', 'own_team_rosters.read') || '|' || tests.ref094('ray', 'own_team_rosters.read'),
  '[plan R3] own_team_rosters.read (010): the same three personas get the rows the pre-011 definition gives');
select is(tests.mine094('ida', 'own_teams.read') || '|' || tests.mine094('priya', 'own_teams.read') || '|' || tests.mine094('cody', 'own_teams.read') || '|' || tests.mine094('rex', 'own_teams.read')
          || '|' || tests.mine094('hal', 'own_teams.read') || '|' || tests.mine094('alice', 'own_teams.read'),
  tests.ref094('ida', 'own_teams.read') || '|' || tests.ref094('priya', 'own_teams.read') || '|' || tests.ref094('cody', 'own_teams.read') || '|' || tests.ref094('rex', 'own_teams.read')
  || '|' || tests.ref094('hal', 'own_teams.read') || '|' || tests.ref094('alice', 'own_teams.read'),
  '[plan R3] ida, priya, cody (ended), rex (ended), hal (no assignment) and alice (a guardian) get the same rows as before too');
select isnt(tests.ref094('luis', 'own_teams.read') || tests.ref094('ray', 'own_teams.read') || tests.ref094('ida', 'own_teams.read'), '<none><none><none>',
  'premise: the reference is not vacuous (luis, ray and ida each have teams under role-wide own_teams.read)');
select is(tests.mine094('luis', 'own_team_schedules.read') || '|' || tests.mine094('ray', 'own_team_schedules.read') || '|' || tests.mine094('ida', 'own_team_schedules.read') || '|' || tests.mine094('priya', 'own_team_schedules.read'),
  tests.ref094('luis', 'own_team_schedules.read') || '|' || tests.ref094('ray', 'own_team_schedules.read') || '|' || tests.ref094('ida', 'own_team_schedules.read') || '|' || tests.ref094('priya', 'own_team_schedules.read'),
  '[plan R3, FR-010] the new role-wide permission behaves exactly like the old ones: the same recomputation matches for luis, ray, ida and priya');
select is(tests.mine094('anon', 'own_teams.read'), 'ERROR:42501', '[Principle I] anon can not call the function at all (control for the persona helper)');

select * from finish();
rollback;
