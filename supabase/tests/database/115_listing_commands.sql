-- 115_listing_commands.sql  (046, tests-first; brief A1, A5, "Interfaces"; Principle IV)
-- Saving a listing (validation, versions, audit, activity) and the search rules.
-- World (tests.seed_world + leagues): Chargers (hal), Mustangs (dana) in HCYFL (carla); Rams in Hill Country (otto, pia); Wimberley (pia).
begin;
select plan(76);

set local check_function_bodies = off;
select tests.seed_world_or_diag();
select tests.seed_leagues_or_diag();

create function tests.lver(p_org uuid) returns int language plpgsql security definer set search_path = '' as $f$
declare v int; begin select version into v from app.org_listing where organization_id = p_org; return v;
exception when others then return null; end $f$;
create function tests.llver(p_league uuid) returns int language plpgsql security definer set search_path = '' as $f$
declare v int; begin select version into v from app.league_listing where league_id = p_league; return v;
exception when others then return null; end $f$;
create function tests.row115(p_org text) returns text language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select is_public::text || '|' || coalesce(city, '~') || '|' || coalesce(state, '~') into v from app.org_listing where organization_id = tests.org_id(p_org);
  return coalesce(v, '<none>');
exception when others then return 'ERROR:' || sqlstate;
end $f$;
create function tests.set_org(p_org text, p_ver int, p_public boolean, p_city text default 'Boerne', p_state text default 'TX')
returns text language sql as $f$
  select format('select app.set_org_listing(tests.org_id(%L), %L::int, %L::boolean, %L, %L)', p_org, p_ver, p_public, p_city, p_state) $f$;
create function tests.set_league(p_league text, p_ver int, p_public boolean, p_city text default 'Kerrville', p_state text default 'TX')
returns text language sql as $f$
  select format('select app.set_league_listing(tests.league_id(%L), %L::int, %L::boolean, %L, %L)', p_league, p_ver, p_public, p_city, p_state) $f$;
create function tests.audits(p_action text) returns text language sql as $f$
  select tests.q(format('select count(*) from audit.entry where action = %L', p_action)) $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Validation: nothing is saved
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_detail_as('hal', v.stmt), 'SM009:' || v.field, '[A5] refused: ' || v.why)
  from (values
    (tests.set_org('Chargers', null, true, null, 'TX'),            'city',     'public with no city'),
    (tests.set_org('Chargers', null, true, '   ', 'TX'),           'city',     'public with a blank city'),
    (tests.set_org('Chargers', null, true, U&'\200B', 'TX'),       'city',     'a city of one invisible character'),
    (tests.set_org('Chargers', null, true, E'Boerne\nText 555-0100', 'TX'), 'city', 'a city with a line break'),
    (tests.set_org('Chargers', null, true, '12345', 'TX'),         'city',     'a city with no letter'),
    (tests.set_org('Chargers', null, true, 'Boerne', null),        'state',    'public with no state'),
    (tests.set_org('Chargers', null, true, repeat('a', 61), 'TX'), 'city',     'a city of 61 characters'),
    (tests.set_org('Chargers', null, false, repeat('a', 61), null),'city',     'an over-long city on a private listing'),
    (tests.set_org('Chargers', null, true, 'Boerne', 'XX'),        'state',    'a state that does not exist'),
    (tests.set_org('Chargers', null, true, 'Boerne', 'tx'),        'state',    'a lower-case state'),
    (tests.set_org('Chargers', null, true, 'Boerne', 'PR'),        'state',    'not one of the 50 states or DC'),
    (tests.set_org('Chargers', null, false, null, 'Texas'),        'state',    'a state name on a private listing'),
    (tests.set_org('Chargers', null, null, 'Boerne', 'TX'),        'isPublic', 'no public or private')
  ) v(stmt, field, why);
select is(tests.err_detail_as('carla', tests.set_league('HCYFL', null, true, null, 'TX')) || ' ' || tests.err_detail_as('carla', tests.set_league('HCYFL', null, true, 'Kerrville', 'ZZ')),
  'SM009:city SM009:state', '[A5] the league command validates the same way');
select is(tests.q_as('hal', $$select count(*) from app.org_listing_preview(tests.org_id('Chargers'))$$), '1', '[A5] the club''s admin reads its preview while it is private');
select is(tests.q_as(p.who, $$select count(*) from app.org_listing_preview(tests.org_id('Chargers'))$$), '0', '[A4, A5] no preview for ' || p.who)
  from (values ('dana'), ('carla'), ('olga')) p(who);
select is(tests.row115('Chargers') || ' ' || tests.audits('org.listing_changed') || ' ' || tests.audits('league.listing_changed'), '<none> 0 0',
  '[A5] a refused save writes no row and no audit entry');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Versions, repeats and audit
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', tests.set_org('Chargers', 1, true)), 'SM022', '[A5] no row yet: the expected version must be null');
select is(tests.audit_delta_as('hal', tests.set_org('Chargers', null, true, '  Boerne  ', 'TX')), '1/0/org.listing_changed',
  '[Principle IV] the first save writes one entry');
select is(tests.row115('Chargers'), 'true|Boerne|TX', '[A5] saved, the city trimmed');
select is(tests.q($$select (e.before is null)::text || '|' || (e.after = '{"isPublic":true,"city":"Boerne","state":"TX"}'::jsonb)::text || '|'
                        || (e.organization_ids = array[tests.org_id('Chargers')])::text || '|' || (e.league_ids is null)::text || '|'
                        || (e.actor_adult_id = tests.uid('hal'))::text
                     from audit.entry e where e.action = 'org.listing_changed'$$), 'true|true|true|true|true',
  '[Principle IV] no before, the new values, the club only, by hal');
select is(tests.err_as('hal', tests.set_org('Chargers', null, false)) || '/' || tests.err_as('hal', tests.set_org('Chargers', tests.lver(tests.org_id('Chargers')) + 1, false)),
  'SM022/SM022', '[A5] a stale or missing version is refused');
select is(tests.row115('Chargers'), 'true|Boerne|TX', '[A5] ... and changes nothing');
create temp table v115 as select 1 as n, null::int as v;
do $$ begin update v115 set v = tests.lver(tests.org_id('Chargers')); exception when others then null; end $$;
select is(tests.audit_delta_as('hal', tests.set_org('Chargers', (select v from v115), true, ' Boerne ', 'TX')), '0/0/-', '[A5] an identical save writes no audit entry');
select is(tests.q_as('hal', tests.set_org('Chargers', (select v from v115), true)), (select v from v115)::text, '[A5] ... and returns the same version');
select is(tests.audit_delta_as('hal', tests.set_org('Chargers', (select v from v115), false, 'Comfort', 'TX')), '1/0/org.listing_changed',
  '[Principle IV] a change writes one entry');
select is(tests.q($$select (e.before = '{"isPublic":true,"city":"Boerne","state":"TX"}'::jsonb)::text || '|' || (e.after = '{"isPublic":false,"city":"Comfort","state":"TX"}'::jsonb)::text
                     from audit.entry e where e.action = 'org.listing_changed' order by e.id desc limit 1$$), 'true|true',
  '[Principle IV] before and after');
select is(tests.err_as('hal', tests.set_org('Chargers', (select v from v115), true)), 'SM022', '[A5] the old version is stale after a change');
select is(tests.err_as('hal', tests.set_org('Chargers', tests.lver(tests.org_id('Chargers')), false, '', null)), 'none', '[A5] a private listing may drop its town');
select is(tests.row115('Chargers'), 'false|~|~', '[A5] an empty city is stored as null');
select is(tests.err_as('hal', tests.set_org('Chargers', tests.lver(tests.org_id('Chargers')), true, repeat('a', 60), 'DC')), 'none', '[A5] 60 characters and DC are accepted');

select is(tests.audit_delta_as('carla', tests.set_league('HCYFL', null, true)), '1/0/league.listing_changed', '[Principle IV] one entry for a league save');
select is(tests.q($$select (e.before is null)::text || '|' || (e.after = '{"isPublic":true,"city":"Kerrville","state":"TX"}'::jsonb)::text || '|'
                        || (e.league_ids = array[tests.league_id('HCYFL')])::text || '|' || (e.league_id = tests.league_id('HCYFL'))::text || '|' || (e.organization_ids is null)::text
                     from audit.entry e where e.action = 'league.listing_changed'$$), 'true|true|true|true|true',
  '[Principle IV] the league entry names the league and no organization');
create temp table l115 as select null::int as v;
do $$ begin update l115 set v = tests.llver(tests.league_id('HCYFL')); exception when others then null; end $$;
select is(tests.audit_delta_as('carla', tests.set_league('HCYFL', (select v from l115), true)), '0/0/-', '[A5] an identical league save writes nothing');
select is(tests.err_as('carla', tests.set_league('HCYFL', (select v from l115) + 7, false)), 'SM022', '[A5] a stale league version is refused');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Activity: each entry is in that club's or league's activity only
-- ---------------------------------------------------------------------------------------------------------
select isnt(tests.q_as('hal', $$select count(*) from audit.entry where action = 'org.listing_changed'$$), '0', '[A5] the club''s admin reads its entries');
select is(tests.q_as(who, $$select count(*) from audit.entry where action = 'org.listing_changed'$$), '0', '[A5] ' || who || ' reads none of Chargers'' entries')
  from unnest(array['dana','carla','alice','olga','luis']) who;
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) where action = 'league.listing_changed'$$), '1',
  '[A5] the league''s activity has the league change');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) where action = 'org.listing_changed'$$), '0',
  '[A5] a club''s change is not in the league''s activity');
select is(tests.q_as('otto', $$select count(*) from app.league_activity(tests.league_id('Hill Country')) where action = 'league.listing_changed'$$), '0',
  '[A5] ... and not in another league''s');
select is(tests.q_as('hal', $$select count(*) from audit.entry where action = 'league.listing_changed'$$), '0', '[A5] a member club''s admin does not read the league change');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Search rules. Extra clubs with no league, each made public by pia.
-- ---------------------------------------------------------------------------------------------------------
create function tests.club(p_name text, p_league text default null, p_public boolean default true) returns text language plpgsql as $f$
begin
  perform tests.become_owner();
  perform ops.create_org(case when p_league is null then null else tests.league_id(p_league) end, p_name);
  perform tests.add_first_admin(p_name, 'pia', p_name);
  if not p_public then return 'none'; end if;
  return tests.err_as('pia', tests.set_org(p_name, null, true));
end $f$;
select is(tests.club(n), 'none', 'premise: ' || n || ' is public')
  from unnest(array['Zq Falcons','Alpha Zq','Zq Bears','Pct 100% Club','Pct 100 Club','Under_Dogs Jv','UnderXDogs Jv']) n;
create function tests.names(p_q text) returns text language sql as $f$
  select tests.q_as('olga', format('select coalesce(string_agg(name, '','' order by ord), ''<none>'') from app.find_clubs(%L) with ordinality t(kind, id, name, city, state, sports, n, ord)', p_q)) $f$;

select is(tests.err_detail_as('olga', format('select * from app.find_clubs(%L)', q)), 'SM009:query', '[A1] refused query: ' || coalesce(quote_literal(q), 'null'))
  from (values ('a'), (' a '), (''), (null), (repeat('a', 101))) v(q);
select is(tests.names('zQ'), 'Zq Bears,Zq Falcons,Alpha Zq', '[A1] two letters, any case, contains; names that start with it first, then by name');
select is(tests.names('  zq b  '), 'Zq Bears', '[A1] the query is trimmed');
select is(tests.names('0%'), 'Pct 100% Club', '[A1] % is a plain character');
select is(tests.names('%%'), '<none>', '[A1] %% matches nothing by itself');
select is(tests.names('r_D'), 'Under_Dogs Jv', '[A1] _ is a plain character');
select is(tests.names('__'), '<none>', '[A1] __ matches nothing by itself');
select is(tests.q_as('olga', $$select kind || '|' || city || '|' || state from app.find_clubs('hcy')$$), 'league|Kerrville|TX', '[A1] a public league is found, with its town');

-- at most 21 rows: the API sends 20 and says there are more
select is(string_agg(distinct tests.club('Cap ' || lpad(i::text, 2, '0')), ','), 'none', 'premise: 22 more public clubs') from generate_series(1, 22) i;
select is(tests.q_as('olga', $$select count(*) from app.find_clubs('Cap ')$$), '21', '[A1] at most 21 rows');
select is(tests.q_as('olga', $$select count(*) from app.find_clubs('Cap 2')$$), '3', '[A1] fewer when fewer match');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Sports and open counts: seasons that are not archived and not ended; a league counts its public clubs only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.club('Sporty', 'Hill Country'), 'none', 'premise: Sporty, a public club in Hill Country');
create function tests.sport_season(p_name text, p_sport text) returns uuid language plpgsql as $f$
declare v_today date := (now() at time zone 'America/Chicago')::date; v_id uuid := tests.uid('season:Sporty:' || p_name);
begin
  perform tests.authenticate_as_adult('pia');
  perform app.create_season(tests.org_id('Sporty'), v_id, p_name, p_sport::app.sport, v_today + 30, v_today + 90, v_today, null);
  perform app.add_division(tests.org_id('Sporty'), v_id, gen_random_uuid(), 'K', 'grade', 1, 1, null);
  perform tests.become_owner();
  return v_id;
end $f$;
select is(tests.q_as('olga', $$select sports::text || '/' || open_season_count from app.find_clubs('Sporty')$$), '{}/0', '[A1] no season: no sports');
select tests.sport_season(v.n, v.sport) from (values ('Old cheer', 'cheer'), ('Gone cheer', 'cheer'), ('Flag', 'flag_football'), ('Tackle', 'tackle_football'), ('Flag two', 'flag_football')) v(n, sport);
select tests.authenticate_as_adult('pia');
select app.archive_season(tests.org_id('Sporty'), tests.season_id('Sporty', 'Old cheer'), tests.season_version('Sporty', 'Old cheer'));
select app.open_registration(tests.org_id('Sporty'), tests.season_id('Sporty', 'Flag'), null, null, tests.code('Sporty'));
select tests.become_owner();
update app.season set start_date = current_date - 90, end_date = current_date - 3 where id = tests.season_id('Sporty', 'Gone cheer');
select is(tests.q_as('olga', $$select sports::text || '/' || open_season_count from app.find_clubs('Sporty')$$), '{tackle_football,flag_football}/1',
  '[A1] each sport once, in enum order, without the archived and ended seasons; one open season');
select is(tests.q_as('olga', $$select sports::text from app.public_club(tests.org_id('Sporty'))$$), '{tackle_football,flag_football}', '[A2] the club page says the same');
select is(tests.err_as('otto', tests.set_league('Hill Country', null, true)), 'none', 'premise: Hill Country public (Rams, a cheer club, stays private)');
select is(tests.q_as('olga', $$select sports::text || '/' || open_season_count from app.find_clubs('Hill Country')$$), '{tackle_football,flag_football}/1',
  '[A3] a league''s sports and count cover its public clubs only');
select is(tests.q_as('olga', $$select sports::text from app.public_league(tests.league_id('Hill Country'))$$), '{tackle_football,flag_football}', '[A3] the league page too');

select * from finish();
rollback;
