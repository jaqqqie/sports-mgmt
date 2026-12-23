-- 121_emergency_helpers.sql  (048, tests-first): helpers for 122-123. Persistent, like 00001. plpgsql only, so they exist
-- before the 048 migrations do.
-- World (tests.e_world, on tests.seed_all_010 and the 116 helpers), every new sign-up under sharing wording 3:
--   Chargers Navy (coaches luis, kendra): C1 (alice + bob; every item stored), C2 (alice; nothing to tell, address withheld).
--   Chargers Gold (coaches ray, ida): C4, still under wording 1. Wimberley Wim (coach cody): C1 (label 'W'), no second contact asked.
--   Mustangs 8U Reg (no coach): C3 (label 'M').

create or replace function tests.e_world() returns void language plpgsql as $$
declare v text;
begin
  v := tests.d_save('alice', 'C1', tests.d_values('address','contact_1','contact_2','health','doctor','insurance','school'))
    || tests.d_save('alice', 'C2', jsonb_build_object('contact_1', tests.d_value('contact_1'),
                                                     'health', '{"nothing":true,"note":null}'::jsonb))
    || tests.d_set_q('hal', 'Chargers', 0, array['contact_2','doctor','school','insurance'])
    || tests.d_set_q('pia', 'Wimberley', 0, array[]::text[])
    || tests.d_withdraw('alice', 'C1', 'Chargers') || tests.d_withdraw('alice', 'C2', 'Chargers')
    || tests.d_withdraw('alice', 'C1', 'Wimberley')
    || tests.d_reg('alice', 'Chargers', 'C1', 'C1', p_division => tests.division_id('Chargers', 'Reg Fall', '3rd–4th')::text)
    || tests.d_reg('alice', 'Chargers', 'C2', 'C2', '{"addressWithheld":true}', p_division => tests.division_id('Chargers', 'Reg Fall', '3rd–4th')::text)
    || tests.d_reg('alice', 'Wimberley', 'W', 'C1', p_division => tests.division_id('Wimberley', 'Reg Fall', '3rd–4th')::text);
  if v <> repeat('none', 10) then raise exception 'e_world setup: %', v; end if;
  perform tests.authenticate_as_adult('hal');
  perform app.set_registration_team(tests.org_id('Chargers'), tests.d_id('C1'), tests.reg_version(tests.d_id('C1')), tests.tm('Navy'));
  perform app.set_registration_team(tests.org_id('Chargers'), tests.d_id('C2'), tests.reg_version(tests.d_id('C2')), tests.tm('Navy'));
  perform tests.authenticate_as_adult('pia');
  perform app.set_registration_team(tests.org_id('Wimberley'), tests.d_id('W'), tests.reg_version(tests.d_id('W')), tests.tm('Wim'));
  perform tests.become_owner();
  perform tests.add_staff('Wimberley', 'pia', 'cody', 'coach', tests.tm('Wim'), 'head', 'cody_wim');
  perform tests.become_owner();
end $$;

-- One call of app.take_emergency_details() as p_who (it writes); {"error": SQLSTATE} on a refusal.
create or replace function tests.e_take(p_who text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  begin
    perform tests.act_as(p_who);
    execute 'select app.take_emergency_details()' into v;
  exception when others then v := jsonb_build_object('error', sqlstate);
  end;
  perform tests.become_owner();
  return v;
end $$;

-- The team names in an answer, sorted; 'none' for an empty list.
create or replace function tests.e_teams(j jsonb) returns text language sql immutable as $$
  select case when j ? 'teams' then coalesce((select string_agg(t ->> 'teamName', ',' order by t ->> 'teamName') from jsonb_array_elements(j -> 'teams') t), 'none')
              else 'ERROR:' || coalesce(j ->> 'error', 'shape') end
$$;

create or replace function tests.e_team(j jsonb, p_team text) returns jsonb language sql stable as $$
  select t from jsonb_array_elements(j -> 'teams') t where t ->> 'teamId' = tests.tm(p_team)::text
$$;

-- The player entry of a sign-up, from any team of the answer.
create or replace function tests.e_player(j jsonb, p_label text) returns jsonb language sql stable as $$
  select p from jsonb_array_elements(j -> 'teams') t, jsonb_array_elements(t -> 'players') p where p ->> 'registrationId' = tests.d_id(p_label)::text
$$;

-- The sorted keys of an object.
create or replace function tests.e_keys(j jsonb) returns text language sql immutable as $$
  select case when jsonb_typeof(j) = 'object' then (select string_agg(k, ',' order by k) from jsonb_object_keys(j) k) end
$$;

-- 'true' when the answer holds players and nothing in it matches. A refusal or an empty answer is never 'clean'.
create or replace function tests.e_clean(j jsonb, p_pattern text) returns text language sql immutable as $$
  select case when jsonb_path_exists(j, '$.teams[*].players[*]') then (not (j::text ~* p_pattern))::text else 'no players: ' || coalesce(j::text, 'null') end
$$;

create or replace function tests.e_item(p_opening text, p_label text, p_at timestamptz default now()) returns jsonb language sql stable as $$
  select jsonb_build_object('id', tests.uid('opening:' || p_opening), 'registrationId', tests.d_id(p_label), 'openedAt', app.iso_utc(p_at))
$$;

-- app.record_emergency_openings as p_who with a literal body: the ids handled, sorted, or 'SQLSTATE:detail'.
create or replace function tests.e_record(p_who text, p_body jsonb) returns text language plpgsql as $$
declare v text; v_detail text;
begin
  begin
    perform tests.act_as(p_who);
    execute 'select coalesce((select string_agg(x::text, '','' order by x::text) from unnest(app.record_emergency_openings($1)) x), ''none'')'
      into v using p_body;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    v := sqlstate || ':' || coalesce(v_detail, '');
  end;
  perform tests.become_owner();
  return v;
end $$;

-- What e_record answers when every one of these openings was dealt with.
create or replace function tests.e_done(variadic p_openings text[]) returns text language sql stable as $$
  select string_agg(tests.uid('opening:' || o)::text, ',' order by tests.uid('opening:' || o)::text) from unnest(p_openings) o
$$;

-- Owner-side reads of the two new tables, through tests.q so that a missing table fails one test, not the file.
create or replace function tests.e_copies(p_who text) returns text language sql as $$
  select tests.q(format('select count(*) from app.emergency_copy where adult_id = %L', tests.uid(p_who)))
$$;
create or replace function tests.e_openings() returns text language sql as $$
  select tests.q('select count(*) from app.emergency_opening')
$$;

begin;
select plan(1);
select is(tests.d_value('health') ->> 'note', 'Qznote peanut', '048 helpers loaded');
select * from finish();
rollback;
