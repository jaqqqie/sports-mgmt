-- 127_waitlist_helpers.sql  (050, tests-first): helpers for 128-129. Persistent, like 00001 and 124 (whose w_* helpers these
-- reuse). plpgsql only, so they exist before the 050 migrations do. World: tests.seed_all_010 plus what each file adds through
-- the public commands. Chargers 'Reg Fall' 6th is empty in that world, so it is the division the files fill.
-- A waiting entry is named by a label (id tests.wl_id), a sign-up made here by another (id tests.wl_rid).

create or replace function tests.wl_id(p_label text) returns uuid language sql immutable as $$ select tests.uid('wl:' || p_label) $$;
create or replace function tests.wl_rid(p_label text) returns uuid language sql immutable as $$ select tests.uid('wlr:' || p_label) $$;
-- The SQLSTATE of 'none' / 'SQLSTATE:detail' (also of 'SQLSTATE/audits/notices').
create or replace function tests.wl_c(p text) returns text language sql immutable as $$ select split_part(split_part(p, '/', 1), ':', 1) $$;

create or replace function tests.wl_today(p_org text default 'Chargers') returns date language plpgsql as $$
declare v date;
begin
  execute 'select app.org_today($1)' into v using tests.org_id(p_org);
  return v;
end $$;

create or replace function tests.wl_person(p_who text) returns void language plpgsql as $$
declare v_has boolean;
begin
  perform tests.become_owner();
  perform tests.make_user(p_who);
  select exists (select 1 from app.adult a where a.id = tests.uid(p_who)) into v_has;
  if not v_has then
    perform tests.profile(p_who, initcap(p_who), 'Waitfam', '+1415556' || lpad((abs(hashtext(p_who)) % 10000)::text, 4, '0'));
  end if;
  perform tests.become_owner();
end $$;

-- A parent (made if new) with a child of about 11; p_second is added as the child's second guardian.
create or replace function tests.wl_family(p_who text, p_child text, p_second text default null) returns void language plpgsql as $$
begin
  perform tests.wl_person(p_who);
  perform tests.authenticate_as_adult(p_who);
  perform app.create_child(p_child, 'Waitfam', null, current_date - 4000, 'mother'::app.relationship);
  perform tests.become_owner();
  if p_second is not null then
    perform tests.wl_person(p_second);
    perform tests.add_guardian(p_child, p_who, p_second, 'parent', p_second || ':' || p_child);
    perform tests.become_owner();
  end if;
end $$;

create or replace function tests.wl_div(p_org text, p_div text) returns uuid language plpgsql as $$
begin
  return case when p_div is null then null else tests.division_id(p_org, 'Reg Fall', p_div) end;
end $$;

-- join_waitlist / register_child as p_who: 'none' or 'SQLSTATE:detail'.
create or replace function tests.wl_join(p_who text, p_label text, p_child text, p_div text default '6th', p_org text default 'Chargers',
  p_code text default null, p_wording text default 'waitlist.sharing.v1', p_grade text default '6') returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select * from app.join_waitlist(%L::uuid, %L, %L::uuid, %L::app.school_grade, %L::uuid, %L)',
    tests.wl_id(p_label), coalesce(p_code, tests.code(p_org)), tests.child_id(p_child), p_grade, tests.wl_div(p_org, p_div), p_wording));
end $$;

create or replace function tests.wl_reg(p_who text, p_label text, p_child text, p_div text default '6th', p_org text default 'Chargers',
  p_wording text default 'registration.sharing.v1', p_grade text default '6') returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select * from app.register_child(%L::uuid, %L, %L::uuid, %L::app.school_grade, %L::uuid, %L)',
    tests.wl_rid(p_label), tests.code(p_org), tests.child_id(p_child), p_grade, tests.wl_div(p_org, p_div), p_wording));
end $$;

-- "Places" of a division, set by the club's admin. p_value is the JSON value ('1', 'null', '"x"').
create or replace function tests.wl_limit(p_org text, p_div text, p_value text, p_who text default null) returns text
language plpgsql as $$
begin
  return tests.err_detail_as(coalesce(p_who, tests.w_admin(p_org)), format(
    'select app.update_division(%L::uuid, %L::uuid, %s, jsonb_build_object(''placeLimit'', %L::jsonb))',
    tests.org_id(p_org), tests.wl_div(p_org, p_div), tests.division_version(p_org, 'Reg Fall', p_div), p_value));
end $$;

-- Ids and versions of the labelled entries, as offer_places takes them.
create or replace function tests.wl_items(variadic p_labels text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := '[]'; l text; v_ver int;
begin
  foreach l in array p_labels loop
    v_ver := null;
    begin
      execute 'select version from app.waitlist_entry where id = $1' into v_ver using tests.wl_id(l);
    exception when others then null;
    end;
    v := v || jsonb_build_array(jsonb_build_object('id', tests.wl_id(l), 'version', coalesce(v_ver, 1)));
  end loop;
  return v;
end $$;

create or replace function tests.wl_offer_raw(p_who text, p_entries jsonb, p_over boolean default false, p_org text default 'Chargers',
  p_season_org text default null) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.offer_places(%L::uuid, %L::uuid, %L::jsonb, %L::boolean)',
    tests.org_id(p_org), tests.season_id(coalesce(p_season_org, p_org), 'Reg Fall'), p_entries, p_over));
end $$;

create or replace function tests.wl_offer(p_who text, p_labels text[], p_over boolean default false, p_org text default 'Chargers')
returns text language plpgsql as $$
begin
  return tests.wl_offer_raw(p_who, tests.wl_items(variadic p_labels), p_over, p_org);
end $$;

-- A column of an entry, read by the owner ('<null>', or 'ERROR:x' while the table is missing).
create or replace function tests.wl_get(p_label text, p_col text) returns text language plpgsql as $$
begin
  return tests.q(format('select (%s)::text from app.waitlist_entry where id = %L', p_col, tests.wl_id(p_label)));
end $$;

create or replace function tests.wl_ver(p_label text, p_ver int default null) returns int language plpgsql as $$
declare v text;
begin
  if p_ver is not null then return p_ver; end if;
  v := tests.wl_get(p_label, 'version');
  return case when v ~ '^[0-9]+$' then v::int else 1 end;
end $$;

create or replace function tests.wl_back(p_who text, p_label text, p_ver int default null, p_org text default 'Chargers') returns text
language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.take_back_offer(%L::uuid, %L::uuid, %s)',
    tests.org_id(p_org), tests.wl_id(p_label), tests.wl_ver(p_label, p_ver)));
end $$;

create or replace function tests.wl_rm(p_who text, p_label text, p_ver int default null, p_org text default 'Chargers') returns text
language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.remove_from_waitlist(%L::uuid, %L::uuid, %s)',
    tests.org_id(p_org), tests.wl_id(p_label), tests.wl_ver(p_label, p_ver)));
end $$;

create or replace function tests.wl_leave(p_who text, p_label text) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.leave_waitlist(%L::uuid)', tests.wl_id(p_label)));
end $$;

-- An offer whose last day is p_days before the club's today: it has run out.
create or replace function tests.wl_lapse(p_label text, p_org text default 'Chargers', p_days int default 1) returns void
language plpgsql as $$
begin
  perform tests.become_owner();
  update app.waitlist_entry set offer_last_day = tests.wl_today(p_org) - p_days where id = tests.wl_id(p_label);
exception when undefined_table then null;   -- tests-first: the checks after it fail one by one
end $$;

-- Puts an entry p_minutes back in the line (one pgTAP transaction has one now()).
create or replace function tests.wl_age(p_label text, p_minutes int) returns void language plpgsql as $$
begin
  perform tests.become_owner();
  update app.waitlist_entry set joined_at = now() - make_interval(mins => p_minutes) where id = tests.wl_id(p_label);
exception when undefined_table then null;
end $$;

create or replace function tests.wl_places(p_org text, p_div text, p_col text, p_who text default null) returns text
language plpgsql as $$
begin
  return tests.q_as(coalesce(p_who, tests.w_admin(p_org)), format('select %s::text from app.season_places(%L::uuid, %L::uuid) where division_id = %L',
    p_col, tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), tests.wl_div(p_org, p_div)));
end $$;

-- A column of one row of the club's line, and how many rows p_who is shown.
create or replace function tests.wl_row(p_who text, p_label text, p_col text, p_org text default 'Chargers') returns text
language plpgsql as $$
begin
  return tests.q_as(p_who, format('select (%s)::text from app.season_waitlist_rows(%L::uuid, %L::uuid) r where r.entry_id = %L',
    p_col, tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), tests.wl_id(p_label)));
end $$;

create or replace function tests.wl_nrows(p_who text, p_org text default 'Chargers') returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format('select count(*) from app.season_waitlist_rows(%L::uuid, %L::uuid)',
    tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall')));
end $$;

create or replace function tests.wl_mine(p_who text, p_child text, p_label text, p_col text) returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format('select (%s)::text from app.my_waitlist(%L::uuid) m where m.entry_id = %L',
    p_col, tests.child_id(p_child), tests.wl_id(p_label)));
end $$;

-- A path in the season's waitlist setting.
create or replace function tests.wl_set_get(p_key text, p_org text default 'Chargers', p_who text default null) returns text
language plpgsql as $$
begin
  return tests.q_as(coalesce(p_who, tests.w_admin(p_org)), format('select app.season_waitlist_setting(%L::uuid, %L::uuid) ->> %L',
    tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), p_key));
end $$;

-- set_season_waitlist; p_ver null = what the admin is shown now.
create or replace function tests.wl_setting(p_on boolean, p_after boolean, p_days int, p_org text default 'Chargers',
  p_who text default null, p_ver int default null) returns text language plpgsql as $$
declare v_ver int := p_ver; v text;
begin
  if v_ver is null then
    v := tests.wl_set_get('version', p_org);
    v_ver := case when v ~ '^[0-9]+$' then v::int else 0 end;
  end if;
  return tests.err_detail_as(coalesce(p_who, tests.w_admin(p_org)), format('select app.set_season_waitlist(%L::uuid, %L::uuid, %s, %L::boolean, %L::boolean, %L::int)',
    tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), v_ver, p_on, p_after, p_days));
end $$;

create or replace function tests.wl_close(p_org text default 'Chargers') returns text language plpgsql as $$
begin
  return tests.err_as(tests.w_admin(p_org), format('select app.close_registration(%L::uuid, %L::uuid, %s)',
    tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), tests.window_version(p_org, 'Reg Fall')));
end $$;

-- Sign-ups closed by their date (yesterday).
create or replace function tests.wl_close_date(p_org text default 'Chargers') returns void language plpgsql as $$
begin
  perform tests.become_owner();
  update app.registration_window set close_date = tests.wl_today(p_org) - 1 where season_id = tests.season_id(p_org, 'Reg Fall');
end $$;

create or replace function tests.wl_archive(p_org text default 'Chargers') returns text language plpgsql as $$
begin
  return tests.err_as(tests.w_admin(p_org), format('select app.archive_season(%L::uuid, %L::uuid, %s)',
    tests.org_id(p_org), tests.season_id(p_org, 'Reg Fall'), tests.season_version(p_org, 'Reg Fall')));
end $$;

create or replace function tests.wl_audits(p_action text, p_where text default 'true') returns int language plpgsql as $$
begin
  return tests.q(format('select count(*) from audit.entry e where e.action = %L and (%s)', p_action, p_where))::int;
exception when others then return -1;
end $$;

create or replace function tests.wl_notes(p_who text, p_kind text) returns int language plpgsql as $$
declare v text;
begin
  v := tests.q(format('select count(*) from app.notice where recipient_adult_id = %L and kind::text = %L', tests.uid(p_who), p_kind));
  return case when v ~ '^[0-9]+$' then v::int else -1 end;
end $$;

-- Runs p_sql (one of the helpers above, returning its code) and reports 'code/<audit entries added>/<notices added>'.
create or replace function tests.wl_run(p_call text) returns text language plpgsql as $$
declare a0 bigint; n0 bigint; a1 bigint; n1 bigint; r text;
begin
  perform tests.become_owner();
  select count(*) into a0 from audit.entry;
  select count(*) into n0 from app.notice;
  execute 'select ' || p_call into r;
  perform tests.become_owner();
  select count(*) into a1 from audit.entry;
  select count(*) into n1 from app.notice;
  return tests.wl_c(r) || '/' || (a1 - a0) || '/' || (n1 - n0);
end $$;

begin;
select plan(1);
select is(tests.wl_c('SM064:divisionId'), 'SM064', '050 helpers loaded');
select * from finish();
rollback;
