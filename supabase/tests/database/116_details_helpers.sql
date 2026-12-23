-- 116_details_helpers.sql  (047, tests-first): helpers for 117-119. Persistent, like 00001. plpgsql only, so they exist
-- before the 047 migrations do. World: tests.seed_all_009 (or _010) plus what each file adds through the public commands.

-- The values every test stores. The 'Qz' markers and the numbers must never appear in an audit row or a notice.
create or replace function tests.d_value(p_item text) returns jsonb language sql immutable as $$
  select case p_item
    when 'address'   then '{"line1":"4417 Qzaddr Lane","line2":null,"city":"Qzcity","state":"TX","zip":"79999"}'::jsonb
    when 'contact_1' then '{"name":"Qzcontact One","relationship":"Qzaunt","phone":"+15125550177"}'::jsonb
    when 'contact_2' then '{"name":"Qzcontact Two","relationship":"Qzuncle","phone":"+15125550166"}'::jsonb
    when 'health'    then '{"nothing":false,"note":"Qznote peanut"}'::jsonb
    when 'doctor'    then '{"name":"Qzdoctor","phone":"+15125550188"}'::jsonb
    when 'insurance' then '{"company":"Qzinsurer","policyNumber":"QZPOL123"}'::jsonb
    when 'school'    then '{"school":"Qzschool","district":"Qzdistrict"}'::jsonb
  end
$$;

-- {item: value, ...} for the listed items.
create or replace function tests.d_values(variadic p_items text[]) returns jsonb language sql immutable as $$
  select jsonb_object_agg(i, tests.d_value(i)) from unnest(p_items) i
$$;

-- Saves {item: value|null} as p_who at the versions p_who is shown. 'none' or 'SQLSTATE:detail'.
create or replace function tests.d_save(p_who text, p_child text, p_items jsonb) returns text
language plpgsql as $$
declare v_child uuid := tests.child_id(p_child); v_body jsonb := '{}'; v_read jsonb; k text; v jsonb; r text;
begin
  begin
    perform tests.act_as(p_who);
    begin
      execute 'select app.my_child_details($1)' into v_read using v_child;
    exception when others then v_read := null;
    end;
    for k, v in select * from jsonb_each(p_items) loop
      v_body := v_body || jsonb_build_object(k, jsonb_build_object('version', v_read #> array['items', k, 'version'], 'value', v));
    end loop;
    r := tests.err_detail(format('select app.save_child_details(%L::uuid, %L::jsonb)', v_child, v_body));
  exception when others then r := sqlstate || ':';
  end;
  perform tests.become_owner();
  return r;
end $$;

-- The raw command with a literal body.
create or replace function tests.d_save_raw(p_who text, p_child text, p_body jsonb) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.save_child_details(%L::uuid, %L::jsonb)', tests.child_id(p_child), p_body));
end $$;

-- A path in my_child_details as p_who ('<null>' when null, 'ERROR:x' on a refusal). '{}' = the whole answer.
create or replace function tests.d_me(p_who text, p_child text, p_path text default '{}') returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format('select app.my_child_details(%L::uuid) #>> %L::text[]', tests.child_id(p_child), p_path));
end $$;

-- p_details for register_child, read as p_who from the link and my_child_details; p_over replaces top-level keys.
create or replace function tests.d_reg(p_who text, p_org text, p_label text, p_child text, p_over jsonb default '{}',
  p_wording text default 'registration.sharing.v3', p_division text default null) returns text
language plpgsql as $$
declare v_child uuid := tests.child_id(p_child); v_code text := tests.code(p_org); v_qv int; v_items text[]; v_read jsonb;
        v_seen jsonb; v_details jsonb; r text;
begin
  begin
    perform tests.act_as(p_who);
    begin
      execute 'select questions_version, items::text[] from app.registration_link($1)' into v_qv, v_items using v_code;
      execute 'select app.my_child_details($1)' into v_read using v_child;
    exception when others then null;
    end;
    select coalesce(jsonb_object_agg(i, coalesce(v_read #> array['items', i, 'version'], 'null'::jsonb)), '{}') into v_seen
      from (select distinct i from unnest(coalesce(v_items, '{}') || array['address','contact_1','health']) i
             where i in ('address','contact_1','contact_2','health','doctor','insurance','school')) x;
    v_details := jsonb_build_object('questionsVersion', coalesce(v_qv, 0), 'seen', v_seen, 'addressWithheld', false,
                                    'answers', '{}'::jsonb) || p_over;
    r := tests.err_detail(format(
      'select app.register_child(%L::uuid, %L, %L::uuid, ''3''::app.school_grade, %L::uuid, %L, %L::jsonb)',
      tests.uid('d:' || p_label), v_code, v_child, p_division, p_wording, v_details));
  exception when others then r := sqlstate || ':';
  end;
  perform tests.become_owner();
  return r;
end $$;

-- register_child with a literal p_details (null = none).
create or replace function tests.d_reg_raw(p_who text, p_org text, p_label text, p_child text, p_wording text, p_details jsonb)
returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format(
    'select app.register_child(%L::uuid, %L, %L::uuid, ''3''::app.school_grade, null::uuid, %L, %L::jsonb)',
    tests.uid('d:' || p_label), tests.code(p_org), tests.child_id(p_child), p_wording, p_details));
end $$;

-- A number read through tests.q; null when the read failed (so a missing function fails one test, not the file).
create or replace function tests.d_num(p text) returns int language sql immutable as $$ select case when p ~ '^-?[0-9]+$' then p::int end $$;

-- 'true' when two reads both answered and are equal (two identical refusals must not count as "the same answer").
create or replace function tests.d_same(a text, b text) returns text language sql immutable as $$
  select case when a ~ '^(ERROR|[0-9A-Z]{5}:)' or b ~ '^(ERROR|[0-9A-Z]{5}:)' then 'refused:' || a else (a is not distinct from b)::text end
$$;

create or replace function tests.d_id(p_label text) returns uuid language sql immutable as $$ select tests.uid('d:' || p_label) $$;

-- Ends the seed's version-1 sign-up so the child can sign up again.
create or replace function tests.d_withdraw(p_who text, p_child text, p_org text) returns text language plpgsql as $$
begin
  return tests.err_as(p_who, format('select app.withdraw_registration(%L::uuid)', tests.registration_id(p_child, p_org, 'Reg Fall')));
end $$;

-- A path in the club read / in the private details (each call of the latter is an opening).
create or replace function tests.d_club(p_who text, p_org text, p_label text, p_path text default '{}') returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format('select app.registration_details_for_org(%L::uuid, %L::uuid) #>> %L::text[]',
    tests.org_id(p_org), tests.d_id(p_label), p_path));
end $$;

create or replace function tests.d_open(p_who text, p_org text, p_label text, p_path text default '{}') returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format('select app.open_private_details(%L::uuid, %L::uuid) #>> %L::text[]',
    tests.org_id(p_org), tests.d_id(p_label), p_path));
end $$;

create or replace function tests.d_hide(p_who text, p_org text, p_label text, p_adult text, p_school boolean default false,
  p_date date default current_date - 10, p_holds boolean default true) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.hide_address(%L::uuid, %L::uuid, %L::uuid, %L::date, %L::boolean, %L::boolean)',
    tests.org_id(p_org), tests.d_id(p_label), tests.uid(p_adult), p_date, p_holds, p_school));
end $$;

create or replace function tests.d_show(p_who text, p_org text, p_label text, p_adult text) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.show_address(%L::uuid, %L::uuid, %L::uuid)',
    tests.org_id(p_org), tests.d_id(p_label), tests.uid(p_adult)));
end $$;

create or replace function tests.d_set_q(p_who text, p_org text, p_version int, p_items text[]) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.set_season_questions(%L::uuid, %L::uuid, %L::int, %L::text[])',
    tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), p_version, p_items));
end $$;

create or replace function tests.d_every_item() returns text[] language sql immutable as $$
  select array['second_guardian','contact_2','school','doctor','insurance','jersey','pants','helmet','height_weight','tshirt',
               'shorts','tackle','jersey_numbers','volunteer','siblings']
$$;

-- Rows of a table p_who can read ('0' also when the role has no grant).
create or replace function tests.d_n(p_who text, p_from text) returns text language plpgsql as $$
declare v text;
begin
  v := tests.q_as(p_who, 'select count(*) from ' || p_from);
  return case when v = 'ERROR:42501' then '0' else v end;
end $$;

-- Rows in audit, sensitive audit, notices and the push outbox whose text matches p_pattern.
create or replace function tests.d_leaks(p_pattern text) returns text language plpgsql security definer set search_path = '' as $$
declare a int; b int; c int; d int;
begin
  select count(*) into a from audit.entry x where x::text ~* p_pattern;
  select count(*) into b from audit.entry_sensitive x where x::text ~* p_pattern;
  select count(*) into c from app.notice x where x::text ~* p_pattern;
  select count(*) into d from app.push_outbox x where x::text ~* p_pattern;
  return a || '/' || b || '/' || c || '/' || d;
end $$;

create or replace function tests.d_audits(p_action text) returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select count(*) into v from audit.entry where action = p_action;
  return v;
end $$;

-- Moves a season so that it ended p_days_ago days before the club's today (the 30-day end).
create or replace function tests.d_end_season(p_org text, p_days_ago int) returns void language plpgsql as $$
declare v_today date;
begin
  perform tests.become_owner();
  execute 'select app.org_today($1)' into v_today using tests.org_id(p_org);
  update app.season set start_date = v_today - 200, end_date = v_today - p_days_ago, age_as_of = v_today - 150
   where id = tests.season_id(p_org, 'Reg Fall');
end $$;

begin;
select plan(1);
select is(tests.d_value('health') ->> 'note', 'Qznote peanut', '047 helpers loaded');
select * from finish();
rollback;
