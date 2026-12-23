-- 114_listing_isolation.sql  (046, tests-first; brief A3-A6, "Interfaces"; ADR 0028; Principle I, II)
-- Who reads and writes each listing, that private and unknown look the same, what the public reads return.
-- World (tests.seed_all_009): HCYFL {Chargers (hal, ida), Mustangs (dana, jon)}; Hill Country {Rams (ida)}; Wimberley (pia, no league).
-- League admins: HCYFL carla, dana; Hill Country otto, pia. Chargers: luis coach, priya registrar, tom treasurer.
-- 'Reg Fall' is open in Chargers, Mustangs and Wimberley, never opened in Rams.
begin;
select plan(145);

set local check_function_bodies = off;
select tests.seed_all_009();

create function tests.lver(p_org text) returns int language plpgsql security definer set search_path = '' as $f$
declare v int; begin select version into v from app.org_listing where organization_id = tests.org_id(p_org); return v;
exception when others then return null; end $f$;
create function tests.llver(p_league text) returns int language plpgsql security definer set search_path = '' as $f$
declare v int; begin select version into v from app.league_listing where league_id = tests.league_id(p_league); return v;
exception when others then return null; end $f$;
create function tests.set_org(p_org text, p_ver int, p_public boolean, p_city text default 'Boerne', p_state text default 'TX')
returns text language sql as $f$
  select format('select app.set_org_listing(tests.org_id(%L), %L::int, %L::boolean, %L, %L)', p_org, p_ver, p_public, p_city, p_state) $f$;
create function tests.set_league(p_league text, p_ver int, p_public boolean, p_city text default 'Kerrville', p_state text default 'TX')
returns text language sql as $f$
  select format('select app.set_league_listing(tests.league_id(%L), %L::int, %L::boolean, %L, %L)', p_league, p_ver, p_public, p_city, p_state) $f$;
-- save as p_who at the current version
create function tests.org_save(p_who text, p_org text, p_public boolean) returns text language plpgsql as $f$
declare v int;
begin
  begin v := tests.lver(p_org); exception when others then v := null; end;
  return tests.err_as(p_who, tests.set_org(p_org, v, p_public));
end $f$;
create function tests.league_save(p_who text, p_league text, p_public boolean) returns text language plpgsql as $f$
declare v int;
begin
  begin v := tests.llver(p_league); exception when others then v := null; end;
  return tests.err_as(p_who, tests.set_league(p_league, v, p_public));
end $f$;
-- a signed-in database role with no user in its claims
create function tests.no_user(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('role', 'authenticated', true);
  v := tests.err(p_sql);
  perform tests.become_owner();
  return v;
end $f$;
create function tests.org_rows(p_who text) returns text language sql as $f$
  select tests.qrows_as(p_who, $q$select case l.organization_id when tests.org_id('Chargers') then 'Chargers' when tests.org_id('Mustangs') then 'Mustangs'
    when tests.org_id('Rams') then 'Rams' when tests.org_id('Wimberley') then 'Wimberley' else '?' end from app.org_listing l$q$) $f$;
create function tests.league_rows(p_who text) returns text language sql as $f$
  select tests.qrows_as(p_who, $q$select case l.league_id when tests.league_id('HCYFL') then 'HCYFL' when tests.league_id('Hill Country') then 'Hill Country' else '?' end
    from app.league_listing l$q$) $f$;
create function tests.found(p_q text, p_who text default 'olga') returns text language sql as $f$
  select tests.qrows_as(p_who, format('select kind || '':'' || name from app.find_clubs(%L)', p_q)) $f$;
-- rows of the by-id reads of a club: page/seasons; of a league: page/clubs
create function tests.club_page(p_id uuid, p_who text default 'olga') returns text language sql as $f$
  select tests.q_as(p_who, format('select count(*) from app.public_club(%L::uuid)', p_id))
         || '/' || tests.q_as(p_who, format('select count(*) from app.public_club_seasons(%L::uuid)', p_id)) $f$;
create function tests.league_page(p_id uuid, p_who text default 'olga') returns text language sql as $f$
  select tests.q_as(p_who, format('select count(*) from app.public_league(%L::uuid)', p_id))
         || '/' || tests.q_as(p_who, format('select count(*) from app.public_league_clubs(%L::uuid)', p_id)) $f$;
create function tests.seasons_of(p_org text) returns text language sql as $f$
  select tests.qrows_as('olga', format('select name from app.public_club_seasons(tests.org_id(%L))', p_org)) $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. The functions: exact result columns (nothing about a child, family, staff member, team or schedule) and who may execute
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format('select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = ''app''::regnamespace and p.proname = %L', v.fn)), v.result,
          '[A6] the columns of app.' || v.fn)
  from (values
    ('find_clubs',          'TABLE(kind text, id uuid, name text, city text, state text, sports app.sport[], open_season_count integer)'),
    ('public_club',         'TABLE(id uuid, name text, city text, state text, sports app.sport[])'),
    ('public_league',       'TABLE(id uuid, name text, city text, state text, sports app.sport[])'),
    ('public_club_seasons', 'TABLE(season_id uuid, name text, sport app.sport, start_date date, end_date date, close_date date, fee_cents integer, divisions jsonb, code text)'),
    ('public_league_clubs', 'TABLE(kind text, id uuid, name text, city text, state text, sports app.sport[], open_season_count integer)')
  ) v(fn, result);
select is(tests.q(format($q$select p.prosecdef::text || ' ' || coalesce((select option_value from pg_options_to_table(p.proconfig) where option_name = 'search_path'), '-')
            || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
            || (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                or has_function_privilege('api_service', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))::text
          from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, fn)),
          'true "" truefalse', '[Principle I] app.' || fn || ': definer, empty search_path, authenticated only')
  from unnest(array['set_org_listing','set_league_listing','find_clubs','public_club','public_club_seasons','public_league','public_league_clubs']) fn;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Nobody is public by accident: no row = private
-- ---------------------------------------------------------------------------------------------------------
select is(tests.found('Chargers') || '|' || tests.found('HCYFL') || '|' || tests.found('Wimberley'), '<none>|<none>|<none>',
  '[A4] with no listing row, no club or league is in search');
select is(tests.club_page(tests.org_id('Chargers')) || ' ' || tests.league_page(tests.league_id('HCYFL')), '0/0 0/0',
  '[A4] ... and none opens by its id, not even a club with an open season');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Who may change a club's setting (A5), before and after it has a row
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(who, tests.set_org('Chargers', null, true)), 'SM001', '[A5] ' || who || ' cannot make Chargers public')
  from unnest(array['alice','olga','luis','priya','tom','carla','dana','jon','pia','otto','kim']) who;
select is(tests.err_as('nina', tests.set_org('Chargers', null, true)), 'SM008', '[A5] an account with no profile: SM008');
select is(tests.no_user(tests.set_org('Chargers', null, true)), 'SM001', '[A5] no signed-in user: SM001');
select is(tests.err_as('anon', tests.set_org('Chargers', null, true)), '42501', '[A5] signed out: cannot execute');
select is(tests.err_as('hal', 'select app.set_org_listing(gen_random_uuid(), null, true, ''Boerne'', ''TX'')'), 'SM001',
  '[A5] an unknown club id answers like no permission');
select is(tests.org_save('hal', 'Chargers', true), 'none', '[A5] the club''s admin makes it public');
select is(tests.org_save('dana', 'Mustangs', false), 'none', '[A5] Mustangs'' admin saves a private setting');
select is(tests.org_save('ida', 'Rams', true), 'none', '[A5] Rams'' admin makes it public');
select is(tests.org_save('pia', 'Wimberley', true), 'none', '[A5] the standalone club''s admin makes it public');
select is(tests.err_as(who, tests.set_org('Chargers', tests.lver('Chargers'), false)), 'SM001',
          '[A5] ' || who || ' cannot switch Chargers off either, even knowing the version')
  from unnest(array['alice','luis','priya','tom','carla','dana','pia']) who;

-- ... and a league's
select is(tests.err_as(who, tests.set_league('HCYFL', null, true)), 'SM001', '[A5] ' || who || ' cannot make HCYFL public')
  from unnest(array['alice','olga','luis','priya','tom','hal','ida','jon','otto','pia']) who;
select is(tests.err_as('nina', tests.set_league('HCYFL', null, true)) || '/' || tests.no_user(tests.set_league('HCYFL', null, true))
          || '/' || tests.err_as('anon', tests.set_league('HCYFL', null, true)), 'SM008/SM001/42501', '[A5] no profile, no user, signed out');
select is(tests.league_save('carla', 'HCYFL', false), 'none', '[A5] HCYFL''s league admin saves its setting');
select is(tests.league_save('otto', 'Hill Country', false), 'none', '[A5] Hill Country''s league admin saves its setting');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Who reads the two tables, and no direct writes
-- ---------------------------------------------------------------------------------------------------------
select is(tests.org_rows(v.who), v.expect, '[Principle I] org_listing rows ' || v.who || ' reads')
  from (values ('hal','Chargers'), ('ida','Chargers,Rams'), ('dana','Mustangs'), ('jon','Mustangs'), ('pia','Wimberley'),
               ('carla','<none>'), ('otto','<none>'), ('alice','<none>'), ('olga','<none>'), ('luis','<none>'),
               ('priya','<none>'), ('tom','<none>'), ('kim','<none>'), ('nina','<none>'), ('alice_revoked','<none>'),
               ('anon','ERROR:42501')) v(who, expect);
select is(tests.league_rows(v.who), v.expect, '[Principle I] league_listing rows ' || v.who || ' reads')
  from (values ('carla','HCYFL'), ('dana','HCYFL'), ('otto','Hill Country'), ('pia','Hill Country'), ('hal','<none>'),
               ('ida','<none>'), ('jon','<none>'), ('alice','<none>'), ('olga','<none>'), ('priya','<none>'), ('nina','<none>'),
               ('anon','ERROR:42501')) v(who, expect);
select is(tests.err_as(v.who, v.stmt), '42501', '[Principle I] no direct write: ' || v.who || ': ' || v.stmt)
  from (values
    ('hal',   'insert into app.org_listing default values'),
    ('hal',   'update app.org_listing set is_public = true'),
    ('hal',   'delete from app.org_listing'),
    ('carla', 'insert into app.league_listing default values'),
    ('carla', 'update app.league_listing set is_public = true'),
    ('carla', 'delete from app.league_listing'),
    ('olga',  'update app.org_listing set is_public = true')
  ) v(who, stmt);

-- ---------------------------------------------------------------------------------------------------------
-- 5. Private and unknown are the same; public is found by any adult with a profile
-- State here: Chargers, Rams, Wimberley public; Mustangs private; both leagues private.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.found('Chargers', who), 'org:Chargers', '[A1] ' || who || ' finds a public club')
  from unnest(array['olga','alice','luis','priya','tom','carla','dana','pia']) who;
select is(tests.err_as(v.who, $$select * from app.find_clubs('Chargers')$$), v.expect, '[A4] search as ' || v.who)
  from (values ('nina','SM008'), ('anon','42501')) v(who, expect);
select is(tests.err_as(v.who, format('select * from app.%s(tests.org_id(''Chargers''))', v.fn)), v.expect, '[A4] app.' || v.fn || ' as ' || v.who)
  from (values ('nina','public_club','SM008'), ('nina','public_club_seasons','SM008'), ('nina','public_league','SM008'), ('nina','public_league_clubs','SM008'),
               ('anon','public_club','42501'), ('anon','public_club_seasons','42501'), ('anon','public_league','42501'), ('anon','public_league_clubs','42501')) v(who, fn, expect);
select is(tests.no_user($$select * from app.find_clubs('Chargers')$$), 'SM001', '[A4] search with no signed-in user: SM001');
select is(tests.found('Mustangs'), '<none>', '[A4] a private club is not in search');
select is(tests.found('Mustangs', 'dana'), '<none>', '[A4] ... not even for its own admin');
select is(tests.club_page(tests.org_id('Mustangs')), tests.club_page(gen_random_uuid()), '[A4] a private club id answers like an unknown one');
select is(tests.club_page(tests.org_id('Mustangs')), '0/0', '[A4] ... with no rows');
select is(tests.league_page(tests.league_id('HCYFL')) || ' ' || tests.league_page(gen_random_uuid()), '0/0 0/0',
  '[A4] a private league id answers like an unknown one, although it has a public club');
select is(tests.found('HCYFL'), '<none>', '[A4] a private league is not in search');
select is(tests.found('Rams') || '|' || tests.found('Wimberley'), 'org:Rams|org:Wimberley',
  '[A1] a public club in a private league, and a club with no league, are found by themselves');
select is(tests.club_page(tests.org_id('Rams')), '1/0', '[A2] a public club with no open season opens, with no seasons');
select is(tests.q_as('olga', $$select name || '|' || city || '|' || state from app.public_club(tests.org_id('Chargers'))$$), 'Chargers|Boerne|TX',
  '[A2] the public page has the club''s name and town');

-- ---------------------------------------------------------------------------------------------------------
-- 6. A league's page lists only clubs that are public themselves (A3, A4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.league_save('carla', 'HCYFL', true), 'none', '[A5] HCYFL goes public');
select is(tests.found('HCYFL'), 'league:HCYFL', '[A1] a public league is in search');
select is(tests.qrows_as('olga', $$select name from app.public_league_clubs(tests.league_id('HCYFL'))$$), 'Chargers',
  '[A3] the public league lists its public club and not the private Mustangs');
select is(tests.found('Mustangs') || '|' || tests.club_page(tests.org_id('Mustangs')), '<none>|0/0',
  '[A4] the league''s setting never exposes a private club');
select is(tests.q_as('olga', $$select open_season_count from app.find_clubs('HCYFL')$$), '1',
  '[A1] a league''s open season count covers its public clubs only (Mustangs has an open season too)');
select is(tests.org_save('hal', 'Chargers', false), 'none', '[A5] Chargers goes private again');
select is(tests.q_as('olga', $$select count(*) from app.public_league_clubs(tests.league_id('HCYFL'))$$) || '/'
          || tests.q_as('olga', $$select open_season_count || ' ' || cardinality(sports) from app.find_clubs('HCYFL')$$), '0/0 0',
  '[A3] a public league whose clubs are all private lists none, with no sports and no open season');
select is(tests.found('Chargers') || '|' || tests.club_page(tests.org_id('Chargers')), '<none>|0/0',
  '[A4] public then private: hidden from search and by id');
select is(tests.q_as('olga', $$select state from app.registration_link(tests.reg_code('Chargers', 'Reg Fall'))$$), 'open',
  'GUARD [A4] its sign-up link still works');
select is(tests.org_save('hal', 'Chargers', true), 'none', '[A5] Chargers public again');
select is(tests.league_save('carla', 'HCYFL', false), 'none', '[A5] HCYFL private again');
select is(tests.league_page(tests.league_id('HCYFL')) || ' ' || tests.found('HCYFL') || ' ' || tests.found('Chargers'), '0/0 <none> org:Chargers',
  '[A4] the private league lists nothing; its public club is still found');

-- ---------------------------------------------------------------------------------------------------------
-- 7. Only open seasons are listed
-- ---------------------------------------------------------------------------------------------------------
create function tests.mk_season(p_name text, p_start int, p_open boolean default true) returns text language plpgsql as $f$
declare v_today date := (now() at time zone 'America/Chicago')::date; v_id uuid := tests.uid('season:Chargers:' || p_name);
begin
  perform tests.authenticate_as_adult('hal');
  perform app.create_season(tests.org_id('Chargers'), v_id, p_name, 'flag_football', v_today + p_start, v_today + p_start + 60, v_today, null);
  perform app.add_division(tests.org_id('Chargers'), v_id, gen_random_uuid(), 'K', 'grade', 1, 1, null);
  if p_open then
    perform app.open_registration(tests.org_id('Chargers'), v_id, null, v_today + 20, tests.code(p_name));
  end if;
  perform tests.become_owner();
  return p_name;
end $f$;
select tests.mk_season('Never opened', 40, false);
select tests.mk_season(n, 40) from unnest(array['Closed','Past date','Ended','Archived']) n;
select tests.mk_season('Sooner', 30);
select tests.authenticate_as_adult('hal');
select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Closed'), tests.window_version('Chargers', 'Closed'));
select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Archived'), tests.season_version('Chargers', 'Archived'));
select app.set_season_fee(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, 15000);
select tests.become_owner();
update app.registration_window set close_date = current_date - 3 where season_id = tests.season_id('Chargers', 'Past date');
update app.season set start_date = current_date - 90, end_date = current_date - 3 where id = tests.season_id('Chargers', 'Ended');

select is(tests.q($$select string_agg(s.name || '=' || app.registration_state(s, w), ',' order by s.name) from app.season s
                      left join app.registration_window w on w.season_id = s.id
                     where s.organization_id = tests.org_id('Chargers') and s.name in ('Never opened','Closed','Past date','Ended','Archived','Sooner','Reg Fall')$$),
  'Archived=archived,Closed=closed,Ended=ended,Never opened=not_opened,Past date=closed_date,Reg Fall=open,Sooner=open',
  'GUARD premise: one season in each state');
select is(tests.seasons_of('Chargers'), tests.srt('Reg Fall', 'Sooner'), '[A2] only the open seasons are listed');
select is(tests.q_as('olga', $$select string_agg(name, ',') from app.public_club_seasons(tests.org_id('Chargers'))$$), 'Sooner,Reg Fall',
  '[A2] by start date');
select is(tests.q_as('olga', $$select open_season_count from app.find_clubs('Chargers')$$), '2', '[A1] the count is the open seasons');
select is(tests.q_as('olga', $$select fee_cents || '|' || (close_date = (now() at time zone 'America/Chicago')::date + 30)::text || '|' || (code = tests.reg_code('Chargers', 'Reg Fall'))::text
                                  from app.public_club_seasons(tests.org_id('Chargers')) where name = 'Reg Fall'$$), '15000|true|true',
  '[A2] fee, closing date and the season''s own sign-up code');
select is(tests.q_as('olga', $$select (s.divisions = (select jsonb_agg(d - 'places' order by o) from jsonb_array_elements(l.divisions) with ordinality x(d, o)))::text from app.public_club_seasons(tests.org_id('Chargers')) s,
                                   app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) l where s.name = 'Reg Fall'$$), 'true',
  '[A2] divisions exactly as the sign-up link gives them');
select is(tests.q_as('olga', $$select coalesce(fee_cents::text, 'none') from app.public_club_seasons(tests.org_id('Chargers')) where name = 'Sooner'$$), 'none',
  '[A2] a season with no fee has a null fee');

-- ---------------------------------------------------------------------------------------------------------
-- 8. No name of a child, adult or team appears in anything the public reads return
-- ---------------------------------------------------------------------------------------------------------
select is(tests.league_save('carla', 'HCYFL', true), 'none', '[A6] premise: HCYFL public');
select is(tests.q_as('olga', format($q$select string_agg(t::text, ' ') ~* 'Alpha|Beta|Filler|Adams|Brown|Davis|Natarajan|Becker|Mendez|Navy|Gold|pgtap|415555' from %s t$q$, src)), 'false',
          '[A6] no child, family, staff or team text in ' || src)
  from unnest(array[$$app.find_clubs('Chargers')$$, $$app.public_club(tests.org_id('Chargers'))$$, $$app.public_club_seasons(tests.org_id('Chargers'))$$,
                    $$app.public_league(tests.league_id('HCYFL'))$$, $$app.public_league_clubs(tests.league_id('HCYFL'))$$]) src;

-- going private hides the seasons and their codes; the link a parent already has still signs up
select is(tests.org_save('dana', 'Mustangs', true), 'none', '[A5] Mustangs goes public');
select is(tests.org_save('dana', 'Mustangs', false), 'none', '[A5] ... and private again');
select is(tests.club_page(tests.org_id('Mustangs')), '0/0', '[A4] Mustangs is hidden again');
select is(tests.err_as('alice', $$select app.register_child(tests.uid('reg114'), tests.code('Mustangs'), tests.child_id('C2'), 'k'::app.school_grade, null, 'registration.sharing.v1')$$),
  'none', 'GUARD [A4] a family with the link still signs up for a private club');

select * from finish();
rollback;
