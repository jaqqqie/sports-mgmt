-- 090_schedule_isolation.sql  (011 T009, tests-first; SC-005, FR-008, FR-009, FR-010, FR-011, Principle I, II; US4-AS4, US4-AS5, US4-AS6, US5-AS5; data-model §3.4, §6, §8 "Named checks in 090")
-- The isolation of schedules in THE 011 WORLD (tests.seed_schedules), because the 030 matrix's team_event cell is 0 by construction (seed_world makes no event): 30 personas x app.team_event x
-- four operations with non-zero expected counts (hal and ida 6, dana 1, pia 1), and the personas x every read of §3.4 for each of four teams in THREE orgs: Chargers and Mustangs (in the HCYFL
-- league) and the standalone Wimberley. The reads are asked of every one of the 26 human personas and the set that gets an answer is compared with the set the spec allows. The writes the same way,
-- each success rolled back. Then SC-005's named checks (data-model §8): luis and kendra Navy only, ray Gold only, alice and bob their children's teams, gus and olga nothing, priya, tom, carla, rex
-- and cody SM001 from every read and 0 rows, 0 writes from assistants, other teams' coaches, a head coach on a game, 0 History rows for any coach or guardian.
-- Who may read what (hand-derived from the world, helpers-011.sql header): Navy {hal, ida, luis, kendra, alice, bob}; Gold {hal, ida, ray, alice (C4)}; Wim {pia, alice, bob (C1)}; Reg8U {dana (admin and
-- guardian of C3)}. Who may manage (admin path: hal, ida; head coach: luis on Navy, ray on Gold). History: admins only. Anything not listed is refused (SM001) or returns zero rows.
-- Mustangs' second admin jon reads and writes exactly what dana does as an admin (026: plain sessions); kim (removed), lee and mia hold no role: nothing.
begin;
select plan(108);

select tests.seed_all_011();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
create function tests.people090() returns text[] language sql immutable as $f$
  select array['alice', 'bob', 'gus', 'dana', 'evan', 'fay', 'olga', 'nina', 'alice_revoked', 'hal', 'ida', 'jon', 'kim', 'lee', 'mia',
               'luis', 'kendra', 'ray', 'cody', 'rex', 'pia', 'priya', 'tom', 'carla'] $f$;
-- the SQL of one read for one of the four teams (p_org = the org's name; the season is the org's 'Reg Fall')
create function tests.sql090(p_read text, p_team text, p_org text) returns text language sql as $f$
  select case p_read
    when 'team_schedule' then format('select * from app.team_schedule(tests.tm(%L))', p_team)
    when 'team_schedule_counts' then format('select * from app.team_schedule_counts(tests.tm(%L))', p_team)
    when 'team_schedule_header' then format('select * from app.team_schedule_header(tests.tm(%L))', p_team)
    when 'team_event_detail' then format('select * from app.team_event_detail(tests.event_id(%L, 1))', p_team)
    when 'team_event_last_change' then format('select * from app.team_event_last_change(tests.event_id(%L, 1))', p_team)
    when 'team_event_history' then format('select * from app.team_event_history(tests.org_id(%L), tests.event_id(%L, 1))', p_org, p_team)
    when 'team_event_audience' then format('select * from app.team_event_audience(tests.event_id(%L, 1))', p_team)
    when 'schedule_locations' then format('select * from app.schedule_locations(tests.org_id(%L), tests.tm(%L))', p_org, p_team)
    when 'preview_practices' then format('select * from app.preview_practices(tests.org_id(%L), tests.tm(%L), tests.sch_monday() + 1, tests.sch_monday() + 10, array[2, 4])', p_org, p_team)
    when 'season_schedule' then format('select * from app.season_schedule(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), null, null, false, null, null, null, 200)', p_org, p_org)
    when 'season_schedule_counts' then format('select * from app.season_schedule_counts(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), null, null)', p_org, p_org)
    end $f$;
-- the personas (of the 26 humans) for whom the SQL returns at least one row, sorted ('<none>' when nobody does); an error counts as "no answer"
create function tests.who090(p_sql text) returns text language plpgsql as $f$
declare w text; v text; acc text[] := '{}';
begin
  foreach w in array tests.people090() loop
    v := tests.q_as(w, format('select count(*) from (%s) t', p_sql));
    if v ~ '^[0-9]+$' and v::int > 0 then acc := acc || w; end if;
  end loop;
  return tests.srt(variadic acc);
end $f$;
-- the personas for whom a write SUCCEEDS (each tried inside a rolled-back block, so nothing is kept)
create function tests.wwho090(p_sql text) returns text language plpgsql as $f$
declare w text; acc text[] := '{}';
begin
  foreach w in array tests.people090() loop
    if tests.rb('', format('tests.err_as(%L, %L)', w, p_sql)) = 'none' then acc := acc || w; end if;
  end loop;
  return tests.srt(variadic acc);
end $f$;
-- the three change commands in a row, as 'set|set|set' of the personas for whom each succeeds
create function tests.www090(p_org text, p_event_sql text, p_as text) returns text language plpgsql as $f$
declare v_ev uuid; r text;
begin
  execute 'select ' || p_event_sql into v_ev;
  r := tests.wwho090(tests.sql_change(p_org, v_ev, p_as, '{"location":"Elsewhere"}')) || '|'
    || tests.wwho090(tests.sql_cancel(p_org, v_ev, p_as, 'weather')) || '|'
    || tests.wwho090(tests.sql_delete(p_org, v_ev, p_as));
  return r;
end $f$;
-- '10 gated reads then the two zero-row reads' for one persona on Navy: 'ERROR:SM001|' x 10, then '0|0|' when nothing is allowed
create function tests.every090(p_who text) returns text language plpgsql as $f$
declare s text; v text := '';
begin
  foreach s in array array['team_schedule', 'team_schedule_counts', 'team_schedule_header', 'team_event_detail', 'team_event_history', 'team_event_audience', 'schedule_locations', 'preview_practices',
                           'season_schedule', 'season_schedule_counts', 'team_event_last_change'] loop
    v := v || tests.q_as(p_who, format('select count(*) from (%s) t', tests.sql090(s, 'Navy', 'Chargers'))) || '|';
  end loop;
  return v || tests.q_as(p_who, $q$select count(*) from app.my_child_schedules(tests.child_id('C1'))$q$) || '|';
end $f$;
create function tests.body090(p_kind text default 'practice') returns jsonb language sql stable as $f$
  select case when p_kind = 'game' then tests.ev('game', tests.sch_monday() + 20, '09:00', '10:30', null, 'Champion HS Stadium', 'Helotes Hawks', 'home')
              else tests.ev('practice', tests.sch_monday() + 20, '18:00', '19:30', null, 'Boerne City Park, Field 3') end $f$;

select is(tests.q($$select count(*) from app.team_event$$), '8', 'premise: the 011 world exists (8 events in three orgs), so every "sees nothing" below is not vacuous');
select is(tests.q($$select string_agg(o.name || ':' || coalesce(l.name, '-'), ',' order by o.name) from app.organization o left join app.league l on l.id = o.league_id where o.name in ('Chargers', 'Mustangs', 'Wimberley')$$),
  'Chargers:HCYFL,Mustangs:HCYFL,Wimberley:-', '[FR-011, SC-005] three orgs: Chargers and Mustangs in one league, Wimberley standalone');
select is(tests.q($$select string_agg(o.name || ':' || n, ',' order by o.name) from (select o.name, count(*) n from app.team_event e join app.organization o on o.id = e.organization_id group by o.name) o$$),
  'Chargers:6,Mustangs:1,Wimberley:1', 'premise: events per org (Chargers 6, Mustangs 1, Wimberley 1)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. persona x app.team_event x four operations (the non-vacuous matrix row; the 030 cell is 0 by construction)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.matrix_check(v.p, 'app.team_event', 'SELECT', v.e), v.e, format('[SC-005, FR-011] %s reads %s team_event rows', v.p, v.e))
  from (values ('hal', '6'), ('ida', '6'), ('dana', '1'), ('pia', '1'),
               ('jon', '1'), ('kim', '0'), ('lee', '0'), ('mia', '0'),
               ('alice', '0'), ('bob', '0'), ('gus', '0'), ('evan', '0'), ('fay', '0'), ('olga', '0'), ('nina', '0'), ('alice_revoked', '0'),
               ('luis', '0'), ('kendra', '0'), ('ray', '0'), ('cody', '0'), ('rex', '0'), ('priya', '0'), ('tom', '0'), ('carla', '0'),
               ('anon', '42501'), ('service_role', '42501'), ('sm_operator', '42501'), ('api_service', '42501')) v(p, e)
 order by v.p;
select is(tests.matrix_check(p, 'app.team_event', 'INSERT', '42501') || '/' || tests.matrix_check(p, 'app.team_event', 'UPDATE', '42501') || '/' || tests.matrix_check(p, 'app.team_event', 'DELETE', '42501'),
  '42501/42501/42501', format('[Principle I, §2.8] %s can not insert, update or delete team_event directly: only the commands write', p))
  from unnest(tests.people090() || array['anon', 'service_role', 'sm_operator', 'api_service']) p
 order by p;
select is(tests.q_as('hal', $$select count(*) from app.team_event where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('hal', $$select count(*) from app.team_event where organization_id <> tests.org_id('Chargers')$$),
  '6/0', '[FR-011, SC-005] hal reads the six Chargers events and none of Wimberley''s or Mustangs'' (another org, in the same league or standalone)');
select is(tests.q_as('dana', $$select count(*) from app.team_event where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('dana', $$select count(*) from app.team_event where organization_id = tests.org_id('Mustangs')$$)
          || '/' || tests.q_as('carla', $$select count(*) from app.team_event$$), '0/1/0',
  '[Principle I, 008a, FR-011] dana is a Mustangs admin AND a league admin of HCYFL (which holds Chargers): the league role reads no Chargers event; carla, a league admin only, reads none');
select is(tests.q_as('pia', $$select count(*) from app.team_event where organization_id <> tests.org_id('Wimberley')$$) || '/' || tests.q_as('pia', $$select count(*) from app.team_event$$), '0/1',
  '[FR-011] pia (standalone Wimberley) reads her org''s one event and nothing of a league org''s');

-- ---------------------------------------------------------------------------------------------------------
-- 2. personas x every read: who gets an answer (the set compared with the spec's), per team
-- ---------------------------------------------------------------------------------------------------------
select is(tests.who090(tests.sql090('team_schedule', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('team_schedule_counts', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('team_schedule_header', 'Navy', 'Chargers'))
          || '|' || tests.who090(tests.sql090('team_event_detail', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('team_event_last_change', 'Navy', 'Chargers')),
  repeat(tests.srt('hal', 'ida', 'luis', 'kendra', 'alice', 'bob') || '|', 4) || tests.srt('hal', 'ida', 'luis', 'kendra', 'alice', 'bob'),
  '[FR-008, FR-009, FR-010, SC-005] Navy''s schedule, counts, header, event and last-change are answered to exactly: the two admins, its two coaches, and the guardians of a player on it');
select is(tests.who090(tests.sql090('team_schedule', 'Gold', 'Chargers')) || '|' || tests.who090(tests.sql090('team_schedule_counts', 'Gold', 'Chargers')) || '|' || tests.who090(tests.sql090('team_schedule_header', 'Gold', 'Chargers'))
          || '|' || tests.who090(tests.sql090('team_event_detail', 'Gold', 'Chargers')) || '|' || tests.who090(tests.sql090('team_event_last_change', 'Gold', 'Chargers')),
  repeat(tests.srt('hal', 'ida', 'ray', 'alice') || '|', 4) || tests.srt('hal', 'ida', 'ray', 'alice'),
  '[FR-009, FR-010, SC-005] Gold''s: the admins, its head coach ray, ida (an assistant coach of Gold), and alice (guardian of C4); NOT luis, kendra or bob (C1 is on Navy)');
select is(tests.who090(tests.sql090('team_schedule', 'Wim', 'Wimberley')) || '|' || tests.who090(tests.sql090('team_schedule_counts', 'Wim', 'Wimberley')) || '|' || tests.who090(tests.sql090('team_schedule_header', 'Wim', 'Wimberley'))
          || '|' || tests.who090(tests.sql090('team_event_detail', 'Wim', 'Wimberley')) || '|' || tests.who090(tests.sql090('team_event_last_change', 'Wim', 'Wimberley')),
  repeat(tests.srt('pia', 'alice', 'bob') || '|', 4) || tests.srt('pia', 'alice', 'bob'),
  '[FR-011, SC-005] Wimberley''s standalone team: its admin pia and C1''s guardians (alice and bob), who read it as guardians of a child on it; no Chargers admin, no Chargers coach');
select is(tests.who090(tests.sql090('team_schedule', 'Reg8U', 'Mustangs')) || '|' || tests.who090(tests.sql090('team_schedule_counts', 'Reg8U', 'Mustangs')) || '|' || tests.who090(tests.sql090('team_schedule_header', 'Reg8U', 'Mustangs'))
          || '|' || tests.who090(tests.sql090('team_event_detail', 'Reg8U', 'Mustangs')) || '|' || tests.who090(tests.sql090('team_event_last_change', 'Reg8U', 'Mustangs')),
  repeat(tests.srt('dana', 'jon') || '|', 4) || tests.srt('dana', 'jon'), '[FR-011, SC-005] Mustangs'' team: dana (its admin, and the guardian of C3) and jon (the other Mustangs admin); the league''s admins and the Chargers'' admin neither');
select is(tests.who090(tests.sql090('team_event_audience', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('schedule_locations', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('preview_practices', 'Navy', 'Chargers')),
  repeat(tests.srt('hal', 'ida', 'luis') || '|', 2) || tests.srt('hal', 'ida', 'luis'),
  '[FR-008, US4-AS4, SC-005] the audience, the location suggestions and the repeat preview on Navy: the admins and luis (head coach); NOT kendra (assistant) and not a guardian');
select is(tests.who090(tests.sql090('team_event_audience', 'Gold', 'Chargers')) || '|' || tests.who090(tests.sql090('schedule_locations', 'Gold', 'Chargers')) || '|' || tests.who090(tests.sql090('preview_practices', 'Gold', 'Chargers')),
  repeat(tests.srt('hal', 'ida', 'ray') || '|', 2) || tests.srt('hal', 'ida', 'ray'),
  '[FR-008, US4-AS7] on Gold: the admins (ida as an admin) and ray; ida''s assistant place gives her nothing more');
select is(tests.who090(tests.sql090('team_event_audience', 'Wim', 'Wimberley')) || '|' || tests.who090(tests.sql090('schedule_locations', 'Wim', 'Wimberley')) || '|' || tests.who090(tests.sql090('preview_practices', 'Wim', 'Wimberley'))
          || '|' || tests.who090(tests.sql090('team_event_audience', 'Reg8U', 'Mustangs')) || '|' || tests.who090(tests.sql090('schedule_locations', 'Reg8U', 'Mustangs')) || '|' || tests.who090(tests.sql090('preview_practices', 'Reg8U', 'Mustangs')),
  'pia|pia|pia|' || repeat(tests.srt('dana', 'jon') || '|', 2) || tests.srt('dana', 'jon'), '[FR-011] the other two orgs: their admins only');
select is(tests.who090(tests.sql090('team_event_history', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('team_event_history', 'Gold', 'Chargers')) || '|' || tests.who090(tests.sql090('team_event_history', 'Wim', 'Wimberley'))
          || '|' || tests.who090(tests.sql090('team_event_history', 'Reg8U', 'Mustangs')), tests.srt('hal', 'ida') || '|' || tests.srt('hal', 'ida') || '|pia|' || tests.srt('dana', 'jon'),
  '[FR-009, FR-010, SC-005] the History: admins only (schedules.read, their own org); not a coach, not a guardian, not an admin of another org: 0 History rows for any coach or guardian');
select is(tests.who090(tests.sql090('season_schedule', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('season_schedule_counts', 'Navy', 'Chargers')) || '|' || tests.who090(tests.sql090('season_schedule', 'Wim', 'Wimberley'))
          || '|' || tests.who090(tests.sql090('season_schedule_counts', 'Wim', 'Wimberley')) || '|' || tests.who090(tests.sql090('season_schedule', 'Reg8U', 'Mustangs')) || '|' || tests.who090(tests.sql090('season_schedule_counts', 'Reg8U', 'Mustangs')),
  tests.srt('hal', 'ida') || '|' || tests.srt('hal', 'ida') || '|pia|pia|' || tests.srt('dana', 'jon') || '|' || tests.srt('dana', 'jon'), '[US2, FR-008, FR-011] the season schedule and its numbers: the org''s admins only (not a coach, a registrar, a treasurer, a league admin)');
select is(tests.who090($$select * from app.my_child_schedules(tests.child_id('C1'))$$) || '|' || tests.who090($$select * from app.my_child_schedules(tests.child_id('C3'))$$) || '|' || tests.who090($$select * from app.my_child_schedules(tests.child_id('C4'))$$)
          || '|' || tests.who090($$select * from app.my_child_schedules(tests.child_id('C2'))$$), tests.srt('alice', 'bob') || '|dana|alice|<none>',
  '[FR-009, US5-AS5, SC-005] a child''s Next box: only the child''s active guardians (C1: alice and bob; C3: dana; C4: alice only); C2 has no team, so nobody has a row; never an error');

-- ---------------------------------------------------------------------------------------------------------
-- 3. personas x the writes: who succeeds (each in a rolled-back block); everyone else is refused
-- ---------------------------------------------------------------------------------------------------------
select is(tests.wwho090(tests.sql_add('Chargers', 'Navy', 'org', tests.uid('t090:a1'), tests.body090())), tests.srt('hal', 'ida'),
  '[FR-008, SC-005] adding a practice to Navy on the admin path succeeds for the two admins and nobody else (not luis, not kendra, not ray, not another org''s admin, not a registrar, treasurer or league admin)');
select is(tests.wwho090(tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t090:a2'), tests.body090())), 'luis',
  '[FR-008, US4-AS3, SC-005] ... and on the coach path for luis alone: the head coach of that team (0 writes from kendra, from ray on Navy, from ida, an admin who is not its coach)');
select is(tests.wwho090(tests.sql_add('Chargers', 'Navy', 'org', tests.uid('t090:a3'), tests.body090('game'))) || '|' || tests.wwho090(tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t090:a4'), tests.body090('game'))),
  tests.srt('hal', 'ida') || '|<none>', '[US4-AS4, SC-005] a GAME: the admins only; a head coach on the coach path: nobody (0 writes from a head coach on a game)');
select is(tests.wwho090(tests.sql_add('Chargers', 'Gold', 'coach', tests.uid('t090:a5'), tests.body090())) || '|' || tests.wwho090(tests.sql_add('Chargers', 'Gold', 'org', tests.uid('t090:a6'), tests.body090())),
  'ray|' || tests.srt('hal', 'ida'), '[FR-008, FR-011] Gold: its head coach ray (coach path) and the admins; luis, head of Navy, can not (0 writes from the coach of another team)');
select is(tests.wwho090(tests.sql_add('Wimberley', 'Wim', 'org', tests.uid('t090:a7'), tests.body090())) || '|' || tests.wwho090(tests.sql_add('Wimberley', 'Wim', 'coach', tests.uid('t090:a8'), tests.body090()))
          || '|' || tests.wwho090(tests.sql_add('Mustangs', 'Reg8U', 'org', tests.uid('t090:a9'), tests.body090())), 'pia|<none>|' || tests.srt('dana', 'jon'),
  '[FR-011, SC-005] the other orgs: each org''s own admins write to its own team and nobody else does (no Chargers admin, no league admin); nobody has a coach path there');
select is(tests.www090('Chargers', $$tests.event_id('Navy', 1)::text$$, 'org'), tests.srt('hal', 'ida') || '|' || tests.srt('hal', 'ida') || '|' || tests.srt('hal', 'ida'),
  '[FR-008, SC-005] change, cancel and delete of a Navy practice on the admin path: the two admins only');
select is(tests.www090('Chargers', $$tests.event_id('Navy', 1)::text$$, 'coach'), 'luis|luis|luis',
  '[US4-AS3, SC-005] ... and on the coach path: luis only (kendra the assistant, ray, ida: refused)');
select is(tests.www090('Chargers', $$tests.game_id('Navy')::text$$, 'coach'), '<none>|<none>|<none>', '[US4-AS4, SC-005] change, cancel and delete of a GAME on the coach path: nobody, the head coach included');
select is(tests.www090('Chargers', $$tests.game_id('Gold')::text$$, 'coach'), '<none>|<none>|<none>', '[US4-AS4, FR-011] Gold''s game on the coach path: nobody, not ray (a game), not luis (another team)');
select is(tests.www090('Chargers', $$tests.game_id('Gold')::text$$, 'org'), tests.srt('hal', 'ida') || '|' || tests.srt('hal', 'ida') || '|' || tests.srt('hal', 'ida'), 'control: the admins change, cancel and delete Gold''s game');
select is(tests.www090('Wimberley', $$tests.event_id('Wim', 1)::text$$, 'org'), 'pia|pia|pia', '[FR-011] Wimberley''s practice: pia only on the admin path');
select is(tests.www090('Chargers', $$tests.event_id('Wim', 1)::text$$, 'org'), '<none>|<none>|<none>',
  '[FR-011, SC-005] an event of ANOTHER org named under the Chargers'' org id: nobody can change, cancel or delete it (the Chargers'' admins included: the event is not in that org)');
select is(tests.q($$select count(*) from app.team_event$$) || '/' || tests.q($$select count(*) from audit.entry where action like 'team_event.%'$$), '8/7',
  '[SC-005] after all those attempts nothing was kept: still 8 events and 7 entries (every success was rolled back, every refusal wrote nothing)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. SC-005's named checks
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select count(*) from app.team_schedule(tests.tm('Navy')) $$) || '/' || tests.q_as('hal', $$select count(*) from app.team_schedule(tests.tm('Gold'))$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.team_schedule(tests.tm('White'))$$) || '/' || tests.q_as('ida', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.team_schedule(tests.tm('Wim'))$$) || '/' || tests.q_as('ida', $$select count(*) from app.team_schedule(tests.tm('Reg8U'))$$), '5/1/0/5/ERROR:SM001/ERROR:SM001',
  '[SC-005] hal and ida read every Chargers team (Navy 5, Gold 1, White 0) and nothing of Wimberley''s or the Mustangs'' team (SM001)');
select is(tests.q_as('luis', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$) || '/' || tests.q_as('kendra', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.team_schedule(tests.tm('Gold'))$$) || '/' || tests.q_as('kendra', $$select count(*) from app.team_schedule(tests.tm('White'))$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.team_schedule(tests.tm('Wim'))$$) || '/' || tests.q_as('kendra', $$select count(*) from app.team_schedule(tests.tm('Reg8U'))$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.team_schedule(tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'))$$),
  '5/5/ERROR:SM001/ERROR:SM001/ERROR:SM001/ERROR:SM001/0', '[FR-010, US4-AS5, SC-005] luis and kendra read Navy''s five events and get SM001 for Gold, White, Wimberley''s and the Mustangs'' team (luis''s other team, Navy of Fall 2027, is his and has an empty schedule: 0, not an error)');
select is(tests.q_as('ray', $$select count(*) from app.team_schedule(tests.tm('Gold'))$$) || '/' || tests.q_as('ray', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$)
          || '/' || tests.q_as('ray', $$select count(*) from app.team_schedule(tests.tm('White'))$$) || '/' || tests.q_as('ida', $$select count(*) from app.team_schedule(tests.tm('Gold'))$$),
  '1/ERROR:SM001/ERROR:SM001/1', '[FR-010, SC-005] ray reads Gold only; ida reads Gold, as an admin and as its assistant coach, through the coach path of her Teams tab too (the same answer)');
select is(tests.q_as('alice', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$) || '/' || tests.q_as('alice', $$select count(*) from app.team_schedule(tests.tm('Gold'))$$)
          || '/' || tests.q_as('alice', $$select count(*) from app.team_schedule(tests.tm('Wim'))$$) || '/' || tests.q_as('bob', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$)
          || '/' || tests.q_as('bob', $$select count(*) from app.team_schedule(tests.tm('Gold'))$$) || '/' || tests.q_as('bob', $$select count(*) from app.team_schedule(tests.tm('Wim'))$$)
          || '/' || tests.q_as('alice', $$select count(*) from app.team_schedule(tests.tm('White'))$$) || '/' || tests.q_as('alice', $$select count(*) from app.team_schedule(tests.tm('Reg8U'))$$),
  '5/1/1/5/ERROR:SM001/1/ERROR:SM001/ERROR:SM001',
  '[FR-009, SC-005, US5-AS5] alice reads the teams of her children (C1 on Navy and on Wimberley''s, C4 on Gold) and bob those of C1; neither reads White''s or the Mustangs''; bob, who is not C4''s guardian, gets SM001 for Gold');
select is(tests.q_as('dana', $$select count(*) from app.team_schedule(tests.tm('Reg8U'))$$) || '/' || tests.q_as('dana', $$select count(*) from app.team_schedule(tests.tm('Navy'))$$)
          || '/' || tests.q_as('dana', $$select count(*) from app.team_schedule(tests.tm('Wim'))$$), '1/ERROR:SM001/ERROR:SM001',
  '[FR-009, FR-011, SC-005] dana, as guardian of C3 and as a Mustangs admin, reads 8U Reg; she is a league admin of HCYFL but reads no Chargers team');
select is(tests.every090('gus'), repeat('ERROR:SM001|', 10) || '0|0|', '[US5-AS5, SC-005] gus (a guardian who was removed): SM001 from every read, zero rows from the two that return none');
select is(tests.every090('olga'), repeat('ERROR:SM001|', 10) || '0|0|', '[SC-005] olga (no role): SM001 from every read, zero rows from the two that return none');
select is(tests.every090('priya'), repeat('ERROR:SM001|', 10) || '0|0|', '[FR-008, FR-011, SC-005] priya (a registrar, and an assistant coach of ANOTHER team): SM001 from every read on Navy');
select is(tests.every090('tom'), repeat('ERROR:SM001|', 10) || '0|0|', '[FR-008, SC-005] tom (a treasurer): SM001 from every read');
select is(tests.every090('carla'), repeat('ERROR:SM001|', 10) || '0|0|', '[FR-008, FR-011, SC-005] carla (a league admin of HCYFL, which holds Chargers): SM001 from every read');
select is(tests.every090('rex'), repeat('ERROR:SM001|', 10) || '0|0|', '[US4-AS6, SC-005] rex (removed from staff: his assignment ended): SM001 from every read');
select is(tests.every090('cody'), repeat('ERROR:SM001|', 10) || '0|0|', '[US4-AS6, SC-005] cody (his assignment ended): SM001 from every read');
select is(tests.q_as('priya', $$select count(*) from app.team_event$$) || '/' || tests.q_as('tom', $$select count(*) from app.team_event$$) || '/' || tests.q_as('carla', $$select count(*) from app.team_event$$)
          || '/' || tests.q_as('rex', $$select count(*) from app.team_event$$) || '/' || tests.q_as('cody', $$select count(*) from app.team_event$$) || '/' || tests.q_as('gus', $$select count(*) from app.team_event$$)
          || '/' || tests.q_as('olga', $$select count(*) from app.team_event$$), '0/0/0/0/0/0/0', '[SC-005] and 0 team_event rows for each of them, read directly');
select is(tests.every090('luis'), '5|1|1|1|ERROR:SM001|1|3|1|ERROR:SM001|ERROR:SM001|1|0|',
  '[FR-010, US4-AS4, SC-005] the head coach''s view of Navy: the schedule (5 rows), counts, header, event, the audience (a row) and the suggestions (3), the preview; History SM001, the season schedule and its numbers SM001; zero Next-box rows (luis is not C1''s guardian)');
select is(tests.every090('kendra'), '5|1|1|1|ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001|1|0|',
  '[US4-AS4, FR-010, SC-005] the assistant''s view: the schedule, counts, header, event and last change, and nothing of the audience, suggestions, preview, History or season (SM001)');
select is(tests.every090('alice'), '5|1|1|1|ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001|1|2|',
  '[FR-009, SC-005] a guardian''s view of Navy: the schedule, counts, header and event, the last change (a row), and her Next box (two rows: C1 is on Navy and on Wimberley''s team); nothing that needs a permission');
select is(tests.rb('', $$tests.q_as('luis', format('select count(*) from app.team_event_history(%L, %L)', tests.org_id('Chargers'), tests.event_id('Navy', 1))) || '/' || tests.q_as('alice', format('select count(*) from app.team_event_history(%L, %L)', tests.org_id('Chargers'), tests.event_id('Navy', 1)))$$),
  'ERROR:SM001/ERROR:SM001', '[FR-009, FR-010, SC-005] 0 History rows for a coach or a guardian (the read is refused outright)');

-- T093: the replay branch reveals nothing about an event that is not this team's own (the add_id of the seed's Navy game and of its practices)
select is(tests.err_as('hal', tests.sql_add('Chargers', 'Gold', 'org', tests.uid('seed011:navy-game'), tests.body090())) || '/'
          || tests.err_as('hal', tests.sql_add('Chargers', 'Gold', 'org', tests.uid('seed011:navy-practices'), tests.body090())) || '/'
          || tests.err_as('ray', tests.sql_add('Chargers', 'Gold', 'coach', tests.uid('seed011:navy-practices'), tests.body090())) || '/'
          || tests.err_as('luis', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('seed011:navy-game'), tests.body090())),
  'SM009/SM009/SM009/SM009', '[T093, SC-005] a known add_id used on ANOTHER team of the same org (as admin, or as that team''s head coach), or by a head coach for a GAME on his own team, is SM009: no other team''s event date is returned');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'hal', tests.sql_add('Chargers', 'Navy', 'org', tests.uid('seed011:navy-game'), tests.body090('game'))))
          || '/' || tests.rb('', format('tests.err_as(%L, %L)', 'luis', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('seed011:navy-practices'), tests.body090()))),
  'none/none', 'control: the same replays on the event''s own team are accepted (the admin of the game, the head coach of the practices)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. A refused write writes nothing, and the notices of the world reach only the people they were for (Principle I, VII)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('kendra', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t090:w1'), tests.body090())) || '|' || tests.audit_delta_as('ray', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t090:w2'), tests.body090()))
          || '|' || tests.audit_delta_as('luis', tests.sql_add('Chargers', 'Navy', 'coach', tests.uid('t090:w3'), tests.body090('game'))) || '|' || tests.audit_delta_as('luis', tests.sql_add('Chargers', 'Gold', 'coach', tests.uid('t090:w4'), tests.body090())),
  'ERROR:SM001|ERROR:SM001|ERROR:SM001|ERROR:SM001', '[SC-005, Principle I] the four refused writes (the assistant, another team''s head, a head coach on a game, a head coach on another team) are SM001 (the final count check below proves nothing was kept)');
select is(tests.q($$select count(*) from app.notice n where n.kind::text like '%schedule\_event\_%' and not (
                      (n.audience = 'guardian' and exists (select 1 from app.guardianship g join app.season_registration r on r.child_id = g.child_id and r.status = 'active' and r.team_id = n.team_id
                                                            where g.adult_id = n.recipient_adult_id and g.status = 'active'))
                      or (n.audience = 'subject' and exists (select 1 from app.team_assignment a where a.team_id = n.team_id and a.adult_id = n.recipient_adult_id)))$$), '0',
  '[FR-014, SC-005] every schedule notice of the world went to an active guardian of a child on its team, or to an adult assigned to it: nobody else (19 notices checked)');
select is(tests.q_as('alice', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$) || '/' || tests.q_as('bob', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$) || '/' || tests.q_as('kendra', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$)
          || '/' || tests.q_as('ray', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$) || '/' || tests.q_as('ida', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$),
  '6/4/2/3/2/2', '[SC-006, FR-014] each reads her own notices only: alice 6, bob 4, luis 2 (his own cancellation is not one of them), kendra 3, ray 2, ida 2 (19 in all)');
select is(tests.q_as('hal', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$) || '/' || tests.q_as('dana', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$)
          || '/' || tests.q_as('priya', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$) || '/' || tests.q_as('carla', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$)
          || '/' || tests.q_as('pia', $$select count(*) from app.notice where kind::text like '%schedule\_event\_%'$$), '0/0/0/0/0',
  '[FR-014, Principle I] the actors (hal, dana, pia), a registrar and a league admin read no schedule notice: an admin sees the activity line, not a notice about her own save');

select * from finish();
rollback;
