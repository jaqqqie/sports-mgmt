-- 101_family_events.sql  (015 T002, tests-first; FR-007, SC-002, Principle I, II; US1, US2; specs/015-home-tabs/data-model.md "pgTAP", research R4)
-- app.my_family_events(p_after_at, p_after_id, p_limit, p_at): the upcoming events of every team a guardian's children are on, one row per event, with the team name, the event's org's
-- today and the guardian's own children on the team (display name order). Keyset paging on (starts_at, id), the function returns p_limit + 1 rows so the caller can tell there is more.
-- World: seed_all_011 (helpers 00001_helpers.sql, 011 header). Three orgs: Chargers (Navy, Gold), Wimberley (Wim), Mustangs (Reg8U). Families:
--   alice: guardian of C1 (Navy and Wim, a withdrawn first Chargers registration with no team), C2 (registered, "Needs a division", no team) and C4 (Gold) = THREE teams in TWO orgs.
--   bob: guardian of C1 only (Navy, Wim). gus: removed guardian of C1. dana: guardian of C3 (Reg8U, Mustangs). luis, hal, olga, priya: no child.
-- Events (M = tests.sch_monday(), 011 header): Navy P1 (M+1), P2 (M+3, cancelled), game (M+5 09:00-10:30), P3 (M+8), P4 (M+10) = 5; Gold game (M+5 11:00, was 10:00) = 1; Wim practice (M+1) = 1;
-- Reg8U practice (M+1) = 1. So: alice 5 + 1 + 1 = 7; bob 5 + 1 = 6; dana 1; everyone else 0. All are in the future: none has ended.
-- The spec's rule vs the obvious one: "a child's display name" is coalesce(preferred_name, first_name), not first_name (one block gives C4 the preferred name 'Aaron': name order is
-- Aaron, C1; first-name order is C1, C4), and "one row per event" is not "one row per child" (siblings on one team).
-- Every object of the feature is named inside a string, so a missing function fails one check, not the file (red state).
begin;
select plan(53);

select tests.seed_all_011();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction; all plpgsql so a missing function is a failed check, not a failed file)
-- ---------------------------------------------------------------------------------------------------------
-- 'id1,id2,...' ('-' when none) of the rows of the read as p_who, in the read's own order. The p_* arguments are SQL text (null by default).
create function tests.ids101(p_who text, p_at text default 'now()', p_after_at text default 'null', p_after_id text default 'null', p_limit text default '100') returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select coalesce(string_agg(x.id::text, ',' order by x.ordinality), '-') from app.my_family_events(%s::timestamptz, %s::uuid, %s, %s::timestamptz) with ordinality x$q$,
                                  p_after_at, p_after_id, p_limit, p_at));
end $f$;
-- number of rows of the read (limit 100, now) as p_who
create function tests.cnt101(p_who text, p_where text default 'true', p_at text default 'now()') returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select count(*) from app.my_family_events(null, null, 100, %s::timestamptz) f where %s$q$, p_at, p_where));
end $f$;
-- the distinct team names of the read, '|' separated and sorted
create function tests.teams101(p_who text) returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, $q$select coalesce(string_agg(distinct f.team_name, '|' order by f.team_name), '-') from app.my_family_events(null, null, 100)  f$q$);
end $f$;
-- the names in `children` of one event as p_who, in the order the read gives them, '|' separated
create function tests.kids101(p_who text, p_event uuid) returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select coalesce(string_agg(c.j->>'name', '|' order by c.o), '-') from app.my_family_events(null, null, 100) f, jsonb_array_elements(f.children) with ordinality c(j, o) where f.id = %L$q$, p_event));
end $f$;
-- the teams (as a sorted csv of ids, '-' when none) of the Next boxes of all of p_who's children, from the existing read app.my_child_schedules (research R4: the rule the new read must keep)
create function tests.cs101(p_who text, p_children text[]) returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select coalesce(string_agg(distinct s.team_id::text, ',' order by s.team_id::text), '-') from unnest(array(select tests.child_id(n) from unnest(%L::text[]) n)) c(id), app.my_child_schedules(c.id) s$q$, p_children));
end $f$;
-- the ids ('-' when none) of the events of the teams in a csv (the output of cs101) that have not ended at p_at, ordered by (starts_at, id): the spec's union, built from the existing row source
create function tests.want101(p_teams_csv text, p_at text default 'now()') returns text language plpgsql as $f$
begin
  return tests.q(format($q$select coalesce(string_agg(r.id::text, ',' order by r.starts_at, r.id), '-') from app.team_event_rows(string_to_array(%L, ',')::uuid[], %s::timestamptz) r where not r.ended$q$, p_teams_csv, p_at));
end $f$;
-- how many ids two csv lists share
create function tests.inter101(p_a text, p_b text) returns text language sql as $f$
  select count(*)::text from unnest(string_to_array(p_a, ',')) a join unnest(string_to_array(p_b, ',')) b on a = b where a <> '-' $f$;
-- keyset chain as p_who: pages of p_limit, each page after the last KEPT row's (starts_at, id), until a page has no extra row. 'ids|pages' (the ids of all kept rows, in order)
create function tests.chain101(p_who text, p_limit int) returns text language plpgsql as $f$
declare a timestamptz; i uuid; acc text := ''; pages int := 0; kept int; total int; r record;
begin
  perform tests.authenticate_as_adult(p_who);
  loop
    pages := pages + 1; kept := 0; total := 0;
    for r in select x.id, x.starts_at from app.my_family_events(a, i, p_limit, now()) with ordinality x order by x.ordinality loop
      total := total + 1;
      if total <= p_limit then kept := kept + 1; acc := acc || case when acc = '' then '' else ',' end || r.id::text; a := r.starts_at; i := r.id; end if;
    end loop;
    exit when total <= p_limit or pages >= 60;
  end loop;
  perform tests.become_owner();
  return coalesce(nullif(acc, ''), '-') || '|' || pages;
exception when others then
  perform tests.become_owner();
  return 'ERROR:' || sqlstate;
end $f$;
-- the tie of the setup below: Navy's game and the new Gold practice share one starts_at. p_which 1: after (tie, lower id) the first row is the higher id. 2: after (tie, higher id) neither is returned.
create function tests.tie101(p_which int) returns text language plpgsql as $f$
declare a timestamptz; g uuid := tests.game_id('Navy'); n uuid := tests.uid('t101:tie'); lo uuid := least(g, n); hi uuid := greatest(g, n); v text;
begin
  select e.starts_at into a from app.team_event e where e.id = g;
  if p_which = 1 then
    return split_part(tests.ids101('alice', 'now()', quote_literal(a::text), quote_literal(lo::text)), ',', 1) = hi::text || '';
  end if;
  v := tests.ids101('alice', 'now()', quote_literal(a::text), quote_literal(hi::text));
  return (v not like '%' || lo::text || '%' and v not like '%' || hi::text || '%')::text;
end $f$;
-- SQL texts of the setups (run by tests.rb as the owner; the rolled-back block undoes them)
create function tests.tiesetup101() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal'); select app.add_team_events(tests.org_id('Chargers'), tests.tm('Gold'), 'org', tests.uid('t101:tie'),
         tests.ev('practice', tests.sch_monday() + 5, '09:00', '10:00', null, 'Tie Field'), null)$s$ $f$;
-- hal puts C4's registration on Navy (it is on Gold) and C4 gets the preferred name 'Aaron'
create function tests.siblings101() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal'); select app.set_registration_team(tests.org_id('Chargers'), tests.rid('C4'), tests.reg_version(tests.rid('C4')), tests.tm('Navy'));
         select tests.become_owner(); update app.child set preferred_name = 'Aaron' where id = tests.child_id('C4')$s$ $f$;
create function tests.takeoff101() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal'); select app.set_registration_team(tests.org_id('Chargers'), tests.rid('C4'), tests.reg_version(tests.rid('C4')), null)$s$ $f$;

-- ---------------------------------------------------------------------------------------------------------
-- the function: attributes and grants (Principle I, CLAUDE.md: granted to authenticated, not to anon; api_service is NOINHERIT and is not asked)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select p.prosecdef::text || '/' || p.provolatile::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'my_family_events'$$),
  'true/s/true', '[FR-007] my_family_events is security definer, stable, search_path = ""');
select is(tests.q($$select has_function_privilege('authenticated', 'app.my_family_events(timestamptz, uuid, int, timestamptz)', 'execute')::text$$), 'true',
  '[FR-007] authenticated may execute my_family_events');
select is(tests.q($$select has_function_privilege('anon', 'app.my_family_events(timestamptz, uuid, int, timestamptz)', 'execute')::text$$), 'false',
  '[FR-007] anon may not execute my_family_events');
select is(tests.err_as('anon', 'select * from app.my_family_events(null, null, 10)'), '42501', '[FR-007] anon calling my_family_events is refused (42501)');

-- ---------------------------------------------------------------------------------------------------------
-- SC-002: the union over the children, from the existing per-child read
-- ---------------------------------------------------------------------------------------------------------
-- alice: C1 (Navy, Wim), C2 (no team), C4 (Gold). Three teams, two orgs.
select is(tests.cs101('alice', array['C1', 'C2', 'C4']), (select string_agg(x::text, ',' order by x::text) from unnest(array[tests.tm('Navy'), tests.tm('Gold'), tests.tm('Wim')]) x),
  '[SC-002] fixture: my_child_schedules gives alice''s three children exactly Navy, Gold and Wim (C2 has no team; C1''s withdrawn registration gives none)');
select is(tests.ids101('alice'), tests.want101(tests.cs101('alice', array['C1', 'C2', 'C4'])),
  '[SC-002] alice: the family read is exactly the not-ended events of the teams of my_child_schedules, in (starts_at, id) order');
select is(tests.cnt101('alice'), '7', '[SC-002] alice: 7 rows = Navy 5 + Gold 1 + Wim 1 (011 world header; 5 + 1 + 1 = 7)');
select is(tests.teams101('alice'), '3rd–4th Gold|3rd–4th Navy|3rd–4th Wim', '[SC-002] alice: the rows carry the three team names');
select is(tests.ids101('bob'), tests.want101(tests.cs101('bob', array['C1'])), '[SC-002] bob (C1 only): the family read is the events of C1''s teams, Navy and Wim');
select is(tests.cnt101('bob'), '6', '[SC-002] bob: 6 rows = Navy 5 + Wim 1 (not Gold: C4 is not his child)');
select is(tests.cnt101('alice', format('f.id = %L', tests.event_id('Navy', 2))), '1', '[FR-007] a cancelled event that has not ended is in the list (P2 of Navy)');
select is(tests.cnt101('alice', format('f.id = %L and f.cancel_reason is not null', tests.event_id('Navy', 2))), '1', '[FR-007] the cancelled event carries its cancel reason');
select is(tests.cnt101('alice', format('f.id = %L and f.changed_was is not null', tests.game_id('Gold'))), '1', '[FR-007] the changed Gold game carries changed_was');
select is(tests.q_as('alice', format($q$select f.org_today::text from app.my_family_events(null, null, 100) f where f.id = %L$q$, tests.game_id('Navy'))),
  tests.q('select app.org_today(tests.org_id(''Chargers'')) ::text'), '[FR-007] org_today of a Chargers event is Chargers'' today (app.org_today)');
select is(tests.q_as('alice', format($q$select f.org_today::text from app.my_family_events(null, null, 100) f where f.id = %L$q$, tests.event_id('Wim', 1))),
  tests.q('select app.org_today(tests.org_id(''Wimberley'')) ::text'), '[FR-007] org_today of a Wimberley event is Wimberley''s today');
select is(tests.kids101('alice', tests.game_id('Navy')), 'C1', '[FR-007] the Navy game lists only alice''s child on Navy (C1, not C4)');
select is(tests.kids101('alice', tests.game_id('Gold')), 'C4', '[FR-007] the Gold game lists C4');
select is(tests.kids101('bob', tests.game_id('Navy')), 'C1', '[FR-007] bob''s Navy game lists C1');

-- ---------------------------------------------------------------------------------------------------------
-- isolation (Principle I): another family sees none of it, and the one with no child sees nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ids101('dana'), tests.want101(tests.cs101('dana', array['C3'])), '[SC-002] dana (C3, Mustangs Reg8U): exactly her child''s team events');
select is(tests.cnt101('dana'), '1', '[SC-002] dana: 1 row (the Reg8U practice)');
select is(tests.inter101(tests.ids101('dana'), tests.ids101('alice')), '0', '[Principle I] dana''s events and alice''s share no event');
select is(tests.inter101(tests.ids101('bob'), tests.ids101('dana')), '0', '[Principle I] bob and dana share no event');
select is(tests.ids101('gus'), '-', '[FR-007] gus, a removed guardian of C1, gets no row');
select is(tests.ids101('luis'), '-', '[Principle I] luis (head coach of Navy, no child) gets no row: coaching a team is not a child on it');
select is(tests.ids101('hal'), '-', '[Principle I] hal (an org admin, no child) gets no row');
select is(tests.ids101('olga'), '-', '[FR-007] olga (guardian of nothing) gets no row');
select is(tests.ids101('priya'), '-', '[Principle I] priya gets no row');

-- ---------------------------------------------------------------------------------------------------------
-- who is left out (each control runs in a rolled-back block, tests.rb)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$, $$tests.ids101('bob')$$), '-',
  '[FR-007] a guardian removed from C1 (bob, removed by alice) gets no row at once');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$, $$tests.cnt101('alice')$$), '7',
  '[FR-007] removing bob does not change alice''s rows');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.withdraw_registration(tests.rid('C4'))$$, $$tests.teams101('alice')$$), '3rd–4th Navy|3rd–4th Wim',
  '[FR-007] a withdrawn registration (C4 on Gold) gives no rows: alice keeps Navy and Wim');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.withdraw_registration(tests.rid('C1'))$$, $$tests.teams101('alice')$$), '3rd–4th Gold|3rd–4th Wim',
  '[FR-007] a withdrawn registration (C1 on Navy) gives no Navy rows; its other, active registration (Wimberley) still does');
select is(tests.rb(tests.takeoff101(), $$tests.teams101('alice')$$), '3rd–4th Navy|3rd–4th Wim', '[FR-007] a registration with no team (C4 taken off Gold) gives no rows');
select is(tests.rb(tests.takeoff101(), $$tests.cnt101('alice')$$), '6', '[FR-007] C4 off Gold: 6 rows = Navy 5 + Wim 1');
-- ended events: p_at is the clock. Navy game ends at its ends_at (an event ends at its end instant: ended = ends_at <= p_at, migration 69).
select is(tests.rb('select tests.past_event(''Navy'')', $$tests.cnt101('alice')$$), '7', '[FR-007] an event that ended two days ago on Navy is left out (still 7 rows)');
select is(tests.rb('select tests.past_event(''Navy'')', $$tests.cnt101('alice', 'f.event_date < (now() at time zone ''America/Chicago'')::date')$$), '0', '[FR-007] no row is dated before today');
select is(tests.cnt101('alice', 'true', quote_literal(tests.q('select e.ends_at::text from app.team_event e where e.id = tests.game_id(''Navy'')'))), '3',
  '[FR-007] clock at the end of Navy''s game: P1, P2, the game and Wim''s practice have ended; left are Navy P3, P4 and the Gold game (11:00) = 3');
select is(tests.cnt101('alice', 'true', quote_literal(tests.q('select (max(e.ends_at) + interval ''1 minute'')::text from app.team_event e'))), '0', '[FR-007] a clock after every event: no rows');
select is(tests.ids101('alice', quote_literal(tests.q('select (max(e.ends_at) + interval ''1 minute'')::text from app.team_event e'))), '-', '[FR-007] a clock after every event: the list is empty');

-- ---------------------------------------------------------------------------------------------------------
-- siblings on one team: one row, both children, in display-name order
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.siblings101(), $$tests.cnt101('alice')$$), '6', '[FR-007] C1 and C4 both on Navy (C4 off Gold): 6 rows = Navy 5 + Wim 1, not 11');
select is(tests.rb(tests.siblings101(), format($$tests.cnt101('alice', 'f.id = ''%s''')$$, tests.game_id('Navy'))), '1', '[FR-007] siblings on one team give one row for the Navy game');
select is(tests.rb(tests.siblings101(), format($$tests.kids101('alice', %L)$$, tests.game_id('Navy'))), 'Aaron|C1',
  '[FR-007] children holds both, by display name (C4''s preferred name Aaron sorts before C1: first-name order would give C1|C4)');
select is(tests.rb(tests.siblings101(), format($$tests.kids101('bob', %L)$$, tests.game_id('Navy'))), 'C1', '[Principle I] bob, guardian of C1 only, sees only C1 on the shared Navy game');

-- ---------------------------------------------------------------------------------------------------------
-- the cursor is strict and loses nothing, with two events at one starts_at
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.tiesetup101(), $$tests.cnt101('alice', format('f.starts_at = %L', tests.q(format('select e.starts_at::text from app.team_event e where e.id = %L', tests.game_id('Navy')))))$$), '2',
  '[FR-007] fixture: the new Gold practice and the Navy game start at the same instant (2 rows at it)');
select is(tests.rb(tests.tiesetup101(), $$tests.cnt101('alice')$$), '8', '[FR-007] fixture: 7 + the tie event = 8 rows');
select is(tests.rb(tests.tiesetup101(), $$tests.chain101('alice', 1)$$), tests.rb(tests.tiesetup101(), $$tests.ids101('alice') || '|8'$$),
  '[FR-007] pages of 1 chained by the last kept row: the one full list, no repeat, no gap, 8 pages');
select is(tests.rb(tests.tiesetup101(), $$tests.chain101('alice', 2)$$), tests.rb(tests.tiesetup101(), $$tests.ids101('alice') || '|4'$$),
  '[FR-007] pages of 2: the one full list in 4 pages (8 rows; a page of 2 ends on the first row of the tie)');
select is(tests.rb(tests.tiesetup101(), $$tests.chain101('alice', 3)$$), tests.rb(tests.tiesetup101(), $$tests.ids101('alice') || '|3'$$),
  '[FR-007] pages of 3: the one full list in 3 pages');
select is(tests.rb(tests.tiesetup101(), $$tests.tie101(1)$$), 'true', '[FR-007] after (tie instant, the lower id) the first row is the higher id: the cursor is on (starts_at, id), not starts_at alone');
select is(tests.rb(tests.tiesetup101(), $$tests.tie101(2)$$), 'true', '[FR-007] after (tie instant, the higher id) neither tie event comes back: strict');
select is(tests.q_as('alice', 'select count(*) from app.my_family_events(null, null, 3)'), '4', '[FR-007] limit 3 returns 4 rows (p_limit + 1: the extra row says there is another page)');
select is(tests.q_as('alice', 'select count(*) from app.my_family_events(null, null, 7)'), '7', '[FR-007] limit 7 on 7 events returns 7 rows: no extra row, no next page');
select is(tests.q_as('alice', format($q$select count(*) from app.my_family_events(%L::timestamptz, %L::uuid, 10)$q$, tests.q('select (max(e.starts_at))::text from app.team_event e'), 'ffffffff-ffff-ffff-ffff-ffffffffffff')), '0',
  '[FR-007] a cursor after the last event (its starts_at, the highest possible id) gives no rows');
select is(tests.q_as('alice', $q$select count(*) from app.my_family_events(null, null, 100) f where f.starts_at is null$q$), '0', '[FR-007] every row carries starts_at (the API''s cursor reads it)');

select * from finish();
rollback;
