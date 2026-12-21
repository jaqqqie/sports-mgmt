-- 102_needs_you.sql  (016 T002, tests-first; FR-002, SC-001, Principle I, II; US1-AS1, AS3, AS5, AS7, AS8; specs/016-needs-you/contracts/api.md "Database", spec Edge "Who sees an acceptance", "Who sees a sign-up", "Siblings")
-- (025: app.my_guardian_confirmations is gone with the confirmation step; only the sign-ups remain.)
-- app.my_open_sign_ups(p_at): one row per open season of an org where at least one of the caller's active children has an ACTIVE registration in ANOTHER season of the org and
--   no registration of any status in this season; `children` names the qualifying children (display name = preferred name else first name, name order). Order: close_date nulls last, season name, id.
-- World: seed_all_009 (helpers 00001_helpers.sql, 009 header) plus the seasons below. Families:
--   alice: managing guardian of C1 (first name 'C1') and C2 (first name 'C2', preferred 'Cee'). bob: co-guardian of C1, NOT managing. gus: REMOVED guardian of C1.
--   C1: Chargers 'Reg Fall' R1 withdrawn + R2 active, Wimberley 'Reg Fall' R6 active.  C2: Chargers 'Reg Fall' R3 active.
--   dana: managing guardian of C3 (first name 'C3'): Chargers 'Reg Fall' R4 removed + R5 active, Mustangs 'Reg Fall' R7 active. fay's and evan's invites for C3 are still pending (025: nothing waits for a confirmation).
--   hal, pia (admins), luis (coach), olga (profile, no child): no child.
-- Seasons this file adds (today = org's today, America/Chicago; every season starts today+200 and ends today+300 unless said):
--   Chargers (hal): 'Winter 16' close today+10; 'Spring 16' close today+40; 'Beta 16' close today+40; 'Alt 16' no close; 'Zeta 16' no close.
--   Wimberley (pia): 'Wim Spring 16' no close.   Mustangs (dana): 'Mus Spring 16' no close.
-- Hand-computed baseline (the rule, not the code):
--   alice: Chargers seasons for [C1, Cee] (C1 and C2 both have an active Chargers registration, none in these seasons; display-name order 'C1' < 'Cee'), Wimberley's for [C1] only
--     (C2 has no Wimberley registration), nothing of Mustangs (neither child plays there). Order = close_date nulls last, then name:
--     Winter 16 (+10), Beta 16 (+40), Spring 16 (+40, 'Beta' < 'Spring'), then no close date by name: Alt 16, Wim Spring 16, Zeta 16.
--   bob (C1 only): the same six seasons, each [C1].  dana (C3): Chargers five [C3], Mustangs' one [C3]: Winter 16, Beta 16, Spring 16, Alt 16, Mus Spring 16, Zeta 16.
-- The spec's rule vs the obvious one: "an ACTIVE registration elsewhere in the org" (a child with only a withdrawn or removed registration in the org does not qualify); a child withdrawn or
--   removed from THIS season is not nudged back; the display name is the preferred name, not first_name (one block gives C2 the preferred name 'Aaron': name order Aaron, C1; first-name order C1, C2);
--   any guardian for sign-ups (bob sees them).
-- Every object of the feature is named inside a string, so a missing function fails one check, not the file (red state).
begin;
select plan(58);

select tests.seed_all_009();

-- ---------------------------------------------------------------------------------------------------------
-- machinery (lives only in this transaction; plpgsql/SQL text so a missing function is a failed check, not a failed file)
-- ---------------------------------------------------------------------------------------------------------
-- the org's today (America/Chicago, as the 009 helpers), plus n days
create function tests.day016(p_n int) returns date language sql as $f$ select (now() at time zone 'America/Chicago')::date + p_n $f$;
-- noon Chicago time of today + n, as SQL text of a timestamptz (a p_at on a given org-local date)
create function tests.at016(p_n int) returns text language sql as $f$ select format('%L::timestamptz', ((tests.day016(p_n) + time '12:00') at time zone 'America/Chicago')::text) $f$;
-- a season of p_org (admin p_by) with one grade division, dated today+p_start .. today+p_end; opened (code tests.code('016:<org>:<name>')) with close date today+p_close unless p_open is false
create function tests.mk016(p_org text, p_by text, p_name text, p_close int, p_open boolean default true, p_start int default 200, p_end int default 300) returns void language plpgsql as $f$
begin
  perform tests.authenticate_as_adult(p_by);
  perform app.create_season(tests.org_id(p_org), tests.uid('season:' || p_org || ':' || p_name), p_name, 'tackle_football', tests.day016(p_start), tests.day016(p_end), tests.day016(p_start + 30), null);
  perform app.add_division(tests.org_id(p_org), tests.uid('season:' || p_org || ':' || p_name), tests.uid('division:' || p_org || ':' || p_name || ':3rd–4th'), '3rd–4th', 'grade', 3, 4, 100);
  if p_open then
    perform app.open_registration(tests.org_id(p_org), tests.uid('season:' || p_org || ':' || p_name), null, case when p_close is null then null else tests.day016(p_close) end, tests.code('016:' || p_org || ':' || p_name));
  end if;
  perform tests.become_owner();
end $f$;
-- sign-ups of p_who as 'Season[Child,Child];Season[...]' in the read's own order ('-' when none). p_at is SQL text.
create function tests.sign016(p_who text, p_at text default 'now()') returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select coalesce(string_agg(s.season_name || '[' || (select string_agg(e.c->>'name', ',' order by e.o) from jsonb_array_elements(s.children) with ordinality e(c, o)) || ']', ';' order by s.ord), '-')
    from app.my_open_sign_ups(%s::timestamptz) with ordinality as s(season_id, season_name, org_name, close_date, code, children, ord)$q$, p_at));
end $f$;
-- the same, as the season names only
create function tests.seasons016(p_who text, p_at text default 'now()') returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select coalesce(string_agg(s.season_name, '|' order by s.ord), '-') from app.my_open_sign_ups(%s::timestamptz) with ordinality as s(season_id, season_name, org_name, close_date, code, children, ord)$q$, p_at));
end $f$;
-- one column of the one row named p_season for p_who
create function tests.col016(p_who text, p_season text, p_col text) returns text language plpgsql as $f$
begin
  return tests.q_as(p_who, format($q$select s.%I::text from app.my_open_sign_ups(now()) s where s.season_name = %L$q$, p_col, p_season));
end $f$;
-- alice registers a child in the season (grade k, no division: always allowed), withdraws, or hal removes
create function tests.regin016(p_child text, p_season text) returns text language sql as $f$
  select format($s$select tests.authenticate_as_adult('alice'); select app.register_child(tests.uid('reg:016:%1$s:%2$s'), tests.reg_code('Chargers', %2$L), tests.child_id(%1$L), 'k'::app.school_grade, null, 'registration.sharing.v1')$s$, p_child, p_season) $f$;
create function tests.wd016(p_child text, p_season text) returns text language sql as $f$
  select format($s$select tests.authenticate_as_adult('alice'); select app.withdraw_registration(tests.uid('reg:016:%1$s:%2$s'))$s$, p_child, p_season) $f$;
create function tests.rm016(p_child text, p_season text) returns text language sql as $f$
  select format($s$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:016:%1$s:%2$s'), 1)$s$, p_child, p_season) $f$;

-- ---------------------------------------------------------------------------------------------------------
-- the world's additions (all through the public commands)
-- ---------------------------------------------------------------------------------------------------------
select tests.mk016('Chargers', 'hal', 'Winter 16', 10);
select tests.mk016('Chargers', 'hal', 'Spring 16', 40);
select tests.mk016('Chargers', 'hal', 'Beta 16', 40);
select tests.mk016('Chargers', 'hal', 'Alt 16', null);
select tests.mk016('Chargers', 'hal', 'Zeta 16', null);
select tests.mk016('Wimberley', 'pia', 'Wim Spring 16', null);
select tests.mk016('Mustangs', 'dana', 'Mus Spring 16', null);
select tests.authenticate_as_adult('olga');
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- the functions: shape, attributes and grants (Principle I, CLAUDE.md: granted to authenticated, not to anon; api_service is NOINHERIT and is not asked)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'my_open_sign_ups'$$),
  'TABLE(season_id uuid, season_name text, org_name text, close_date date, code text, children jsonb)', '[FR-002] my_open_sign_ups returns exactly (season_id, season_name, org_name, close_date, code, children)');
select is(tests.q($$select p.prosecdef::text || '/' || p.provolatile::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'my_open_sign_ups'$$),
  'true/s/true', '[FR-002] my_open_sign_ups is security definer, stable, search_path = ""');
select is(tests.q($$select has_function_privilege('authenticated', 'app.my_open_sign_ups(timestamptz)', 'execute')::text$$), 'true', '[FR-002] authenticated may execute my_open_sign_ups');
select is(tests.q($$select has_function_privilege('anon', 'app.my_open_sign_ups(timestamptz)', 'execute')::text$$), 'false', '[Principle I] anon may not execute my_open_sign_ups');
select is(tests.q($$select has_function_privilege('service_role', 'app.my_open_sign_ups(timestamptz)', 'execute')::text$$), 'false', '[Principle I] service_role may execute it not');
select is(tests.q($$select count(*) from pg_proc p, aclexplode(p.proacl) a where p.pronamespace = 'app'::regnamespace and p.proname in ('my_open_sign_ups') and a.grantee = 0$$), '0',
  '[Principle I] neither function is granted to PUBLIC');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('my_open_sign_ups')$$), '1', '[FR-002] the function exists once (one signature, p_at defaulted)');
select is(tests.err_as('anon', 'select * from app.my_open_sign_ups()'), '42501', '[Principle I] anon calling my_open_sign_ups is refused (42501)');
select is(tests.q_as('alice', 'select count(*) from app.my_open_sign_ups()'), '6', '[FR-002] p_at defaults to now(): alice gets 6 seasons without an argument');

-- ---------------------------------------------------------------------------------------------------------
-- sign-ups: the baseline and who sees what (US1-AS3, AS7, Edge "Who sees a sign-up", "Siblings", "A child with no history")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.seasons016('alice'), 'Winter 16|Beta 16|Spring 16|Alt 16|Wim Spring 16|Zeta 16',
  '[US1-AS7] alice: close date first (Winter +10), ties by name (Beta before Spring, both +40), no close date last by name (Alt, Wim Spring, Zeta); Reg Fall seasons never (her children are registered in them)');
select is(tests.sign016('alice'), 'Winter 16[C1,Cee];Beta 16[C1,Cee];Spring 16[C1,Cee];Alt 16[C1,Cee];Wim Spring 16[C1];Zeta 16[C1,Cee]',
  '[US1-AS3] siblings are ONE row per season naming both; Wimberley''s names C1 only (C2 has no Wimberley registration); display names, name order');
select is(tests.sign016('bob'), 'Winter 16[C1];Beta 16[C1];Spring 16[C1];Alt 16[C1];Wim Spring 16[C1];Zeta 16[C1]', '[Edge] bob, a non-managing guardian, sees the sign-ups for C1 (any guardian may register)');
select is(tests.sign016('dana'), 'Winter 16[C3];Beta 16[C3];Spring 16[C3];Alt 16[C3];Mus Spring 16[C3];Zeta 16[C3]', '[Principle I] dana: her child''s org seasons only (Chargers five and Mustangs'' one), never Wimberley''s');
select is(tests.seasons016('alice') like '%Mus Spring%', 'false', '[Principle I] alice does not see Mustangs'' season: neither child plays there');
select is(tests.seasons016('dana') like '%Wim Spring%', 'false', '[Principle I] dana does not see Wimberley''s season: C3 never registered there');
select is(tests.sign016('gus'), '-', '[Edge] gus, a removed guardian, sees none');
select is(tests.sign016('hal'), '-', '[Principle I] hal (an org admin of the offering org, no child) sees none');
select is(tests.sign016('pia'), '-', '[Principle I] pia (admin of Wimberley, no child) sees none');
select is(tests.sign016('luis'), '-', '[Principle I] luis (a coach, no child) sees none');
select is(tests.sign016('olga'), '-', '[Edge] olga (no child) sees none');
select is(tests.sign016('evan'), '-', '[Edge] evan (a pending invitee, no child) sees none');
select is(tests.col016('alice', 'Spring 16', 'code'), tests.reg_code('Chargers', 'Spring 16'), '[FR-002] code is the window''s own code');
select is(tests.col016('alice', 'Wim Spring 16', 'code'), tests.reg_code('Wimberley', 'Wim Spring 16'), '[FR-002] code of Wimberley''s season is Wimberley''s window code');
select is(tests.col016('alice', 'Spring 16', 'season_id'), tests.season_id('Chargers', 'Spring 16')::text, '[FR-002] season_id is the season''s id');
select is(tests.col016('alice', 'Spring 16', 'close_date'), tests.day016(40)::text, '[US1-AS3] close_date is the window''s close date (today + 40)');
select is(tests.col016('alice', 'Alt 16', 'close_date'), '<null>', '[US1-AS5] a season with no close date has a null close_date');
select is(tests.col016('alice', 'Spring 16', 'org_name'), 'Chargers', '[US1-AS3] org_name is the org''s name');
select is(tests.col016('alice', 'Wim Spring 16', 'org_name'), 'Wimberley', '[US1-AS3] org_name of Wimberley''s season');
select is(tests.q_as('alice', $q$select count(*) from app.my_open_sign_ups() s where s.season_name = 'Spring 16' and jsonb_array_length(s.children) = 2$q$), '1', '[Edge Siblings] one row for the season, two children in it');
select is(tests.q_as('alice', $q$select (s.children->0->>'id' = tests.child_id('C1')::text and s.children->1->>'id' = tests.child_id('C2')::text)::text from app.my_open_sign_ups() s where s.season_name = 'Spring 16'$q$), 'true', '[FR-002] each child object carries the child''s id');
select is(tests.q_as('alice', $q$select count(*) from app.my_open_sign_ups() s where s.season_name in ('Reg Fall')$q$), '0', '[Edge] a season both children are registered in is never offered');

-- display names: the spec's rule (preferred else first name) against first_name order
select is(tests.rb($$update app.child set preferred_name = 'Aaron' where id = tests.child_id('C2')$$, $$tests.sign016('alice')$$),
  'Winter 16[Aaron,C1];Beta 16[Aaron,C1];Spring 16[Aaron,C1];Alt 16[Aaron,C1];Wim Spring 16[C1];Zeta 16[Aaron,C1]', '[Edge Child names] preferred name, else first name, in name order: Aaron before C1 (first-name order would be C1, C2)');
select is(tests.rb($$update app.child set preferred_name = null where id = tests.child_id('C2')$$, $$tests.sign016('alice')$$),
  'Winter 16[C1,C2];Beta 16[C1,C2];Spring 16[C1,C2];Alt 16[C1,C2];Wim Spring 16[C1];Zeta 16[C1,C2]', '[Edge Child names] no preferred name: the first name');

-- a child with no history, a child never registered in the org
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.create_child('Nia', 'Alpha', null, current_date - 3000)$$, $$tests.sign016('alice')$$),
  'Winter 16[C1,Cee];Beta 16[C1,Cee];Spring 16[C1,Cee];Alt 16[C1,Cee];Wim Spring 16[C1];Zeta 16[C1,Cee]', '[Edge A child with no history] a new child with no registration anywhere is never named');
select is(tests.rb($$select tests.authenticate_as_adult('olga'); select app.create_child('Nia', 'Owens', null, current_date - 3000)$$, $$tests.sign016('olga')$$), '-',
  '[Edge A child with no history] olga''s only child has no registration anywhere: nothing offered (no directory of orgs)');
select is(tests.rb($$select tests.authenticate_as_adult('olga'); select app.create_child('Nia', 'Owens', null, current_date - 3000)$$, $$tests.sign016('alice')$$) = tests.sign016('alice'), 'true',
  '[Principle I] another family''s new child changes nothing for alice');

-- ---------------------------------------------------------------------------------------------------------
-- who is nudged and who is not (each control runs in a rolled-back block, tests.rb)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.regin016('C2', 'Spring 16'), $$tests.sign016('alice')$$),
  'Winter 16[C1,Cee];Beta 16[C1,Cee];Spring 16[C1];Alt 16[C1,Cee];Wim Spring 16[C1];Zeta 16[C1,Cee]', '[US1-AS8] C2 registered for Spring 16: the row names C1 only; other seasons keep both');
select is(tests.rb(tests.regin016('C2', 'Spring 16') || '; ' || tests.regin016('C1', 'Spring 16'), $$tests.seasons016('alice')$$),
  'Winter 16|Beta 16|Alt 16|Wim Spring 16|Zeta 16', '[US1-AS8] both registered for Spring 16: the row is gone');
select is(tests.rb(tests.regin016('C2', 'Spring 16') || '; ' || tests.wd016('C2', 'Spring 16'), $$tests.sign016('alice')$$),
  'Winter 16[C1,Cee];Beta 16[C1,Cee];Spring 16[C1];Alt 16[C1,Cee];Wim Spring 16[C1];Zeta 16[C1,Cee]', '[Edge] C2 withdrawn from Spring 16 is NOT nudged back into it (a registration of any status counts)');
select is(tests.rb(tests.regin016('C2', 'Spring 16') || '; ' || tests.rm016('C2', 'Spring 16'), $$tests.sign016('alice')$$),
  'Winter 16[C1,Cee];Beta 16[C1,Cee];Spring 16[C1];Alt 16[C1,Cee];Wim Spring 16[C1];Zeta 16[C1,Cee]', '[Edge] C2 removed from Spring 16 by the org is NOT nudged back into it');
select is(tests.rb(tests.regin016('C2', 'Spring 16'), $$tests.sign016('bob')$$) = tests.sign016('bob'), 'true', '[Principle I] registering alice''s other child changes nothing for bob, whose child is C1');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.withdraw_registration(tests.registration_id('C1', 'Chargers', 'Reg Fall'))$$, $$tests.sign016('alice')$$),
  'Winter 16[Cee];Beta 16[Cee];Spring 16[Cee];Alt 16[Cee];Wim Spring 16[C1];Zeta 16[Cee]', '[Edge] C1''s only active Chargers registration withdrawn: C1 no longer qualifies for Chargers'' seasons (needs an ACTIVE registration in the org), Wimberley''s still names C1');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.withdraw_registration(tests.registration_id('C1', 'Chargers', 'Reg Fall'))$$, $$tests.sign016('bob')$$), 'Wim Spring 16[C1]',
  '[Edge] bob (C1 only): with C1''s Chargers registrations all withdrawn only Wimberley''s season remains');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.registration_id('C3', 'Chargers', 'Reg Fall'), tests.registration_version('C3', 'Chargers', 'Reg Fall'))$$, $$tests.sign016('dana')$$),
  'Mus Spring 16[C3]', '[Edge] C3''s only active Chargers registration removed (R4 was removed before): Chargers'' seasons are gone for dana, Mustangs'' stays');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$, $$tests.sign016('bob')$$), '-', '[Edge] a guardian removed from C1 (bob, removed by alice) sees none at once');

-- the window's state (Edge: "open by 009's rule")
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Beta 16'), tests.window_version('Chargers', 'Beta 16'))$$, $$tests.seasons016('alice')$$),
  'Winter 16|Spring 16|Alt 16|Wim Spring 16|Zeta 16', '[Edge] a window closed by the org is not offered');
select is(tests.seasons016('alice', tests.at016(10)), 'Winter 16|Beta 16|Spring 16|Alt 16|Wim Spring 16|Zeta 16', '[Edge] on the close date itself (noon, org''s today = close date) the window is still open');
select is(tests.seasons016('alice', tests.at016(11)), 'Beta 16|Spring 16|Alt 16|Wim Spring 16|Zeta 16', '[Edge] the day after the close date (org''s today, via p_at) Winter 16 is closed: not offered; the later ones stay');
select is(tests.seasons016('alice', tests.at016(41)), 'Alt 16|Wim Spring 16|Zeta 16', '[Edge] after 41 days only the windows with no close date remain');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Short 16', null, true, 1, 3)$$, $$tests.seasons016('alice') like '%Short 16%'$$), 'true', '[Edge] fixture: a season ending in 3 days is offered today');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Short 16', null, true, 1, 3)$$, $$tests.seasons016('alice', tests.at016(3)) like '%Short 16%'$$), 'true', '[Edge] on the season''s end date it is still offered');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Short 16', null, true, 1, 3)$$, $$tests.seasons016('alice', tests.at016(4)) like '%Short 16%'$$), 'false', '[Edge] the day after the season ended it is not offered (p_at)');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Short 16', null, true, 1, 3)$$, $$(tests.seasons016('alice', tests.at016(4)) like '%Winter 16%')::text$$), 'true', '[Edge] a season ended at p_at does not hide the others');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Arch 16', null)$$, $$(tests.seasons016('alice') like '%Arch 16%')::text$$), 'true', '[Edge] fixture: a fresh open season (Arch 16) is offered');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Arch 16', null); select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Arch 16'), tests.season_version('Chargers', 'Arch 16'))$$,
  $$(tests.seasons016('alice') like '%Arch 16%')::text$$), 'false', '[Edge] an archived season is not offered');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Never 16', null, false)$$, $$(tests.seasons016('alice') like '%Never 16%')::text$$), 'false', '[Edge] a season whose registration was never opened is not offered');
select is(tests.rb($$select tests.mk016('Chargers', 'hal', 'Never 16', null, false)$$, $$tests.seasons016('alice')$$), tests.seasons016('alice'), '[Edge] and it changes nothing else');

-- the reads write nothing
select is(tests.audit_delta_as('alice', $$select count(*) from app.my_open_sign_ups()$$), '0/0/-', '[FR-002] my_open_sign_ups writes no audit row');

select * from finish();
rollback;
