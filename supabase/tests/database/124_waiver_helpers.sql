-- 124_waiver_helpers.sql  (049, tests-first): helpers for 125-126. Persistent, like 00001 and 116 (whose d_* helpers these
-- reuse). plpgsql only, so they exist before the 049 migrations do. World: tests.seed_all_010 plus what each file adds through
-- the public commands. A file id is kept under a label for the rest of the transaction.

create or replace function tests.w_pdf(p_label text) returns bytea language sql immutable as $$
  select convert_to('%PDF-1.7 ' || p_label, 'UTF8')
$$;
create or replace function tests.w_sha(p_bytes bytea) returns text language sql immutable as $$ select encode(sha256(p_bytes), 'hex') $$;

create or replace function tests.w_admin(p_org text) returns text language sql immutable as $$
  select case p_org when 'Chargers' then 'hal' when 'Mustangs' then 'dana' when 'Wimberley' then 'pia' end
$$;

create or replace function tests.w_file(p_label text) returns uuid language plpgsql as $$
begin
  return coalesce(nullif(current_setting('tests.wf_' || p_label, true), '')::uuid, tests.uid('nofile:' || p_label));
end $$;

-- add_waiver_file as p_who: 'none' or 'SQLSTATE:detail'. The id is remembered under p_label.
create or replace function tests.w_add(p_who text, p_org text, p_label text, p_bytes bytea default null, p_name text default null)
returns text language plpgsql as $$
declare v_org uuid := tests.org_id(p_org); v_id uuid; v_detail text; r text := 'none';
begin
  begin
    perform tests.act_as(p_who);
    execute 'select app.add_waiver_file($1, $2, $3)' into v_id
      using v_org, coalesce(p_name, p_label || '.pdf'), coalesce(p_bytes, tests.w_pdf(p_label));
    perform set_config('tests.wf_' || p_label, v_id::text, true);
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    r := sqlstate || ':' || coalesce(v_detail, '');
  end;
  perform tests.become_owner();
  return r;
end $$;

-- A field of one waiver in season_waivers_for_org ('<null>' when the season has none of that kind).
create or replace function tests.w_get(p_who text, p_org text, p_kind text, p_field text, p_season text default 'Reg Fall')
returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format(
    'select e ->> %L from jsonb_array_elements(app.season_waivers_for_org(%L::uuid, %L::uuid)) e where e ->> ''kind'' = %L',
    p_field, tests.org_id(p_org), tests.season_id(p_org, p_season), p_kind));
end $$;

-- set_season_waiver as p_who; p_version null = what the club's admin is shown now (0 when none).
create or replace function tests.w_set(p_who text, p_org text, p_kind text, p_label text, p_child boolean,
  p_amount int default null, p_version int default null, p_season text default 'Reg Fall') returns text language plpgsql as $$
declare v_ver int := p_version; v text;
begin
  if v_ver is null then
    v := tests.w_get(tests.w_admin(p_org), p_org, p_kind, 'version', p_season);
    v_ver := case when v ~ '^[0-9]+$' then v::int else 0 end;
  end if;
  return tests.err_detail_as(p_who, format('select app.set_season_waiver(%L::uuid, %L::uuid, %L, %s, %L::uuid, %L::boolean, %L::int)',
    tests.org_id(p_org), tests.season_id(p_org, p_season), p_kind, v_ver, tests.w_file(p_label), p_child, p_amount));
end $$;

create or replace function tests.w_rm(p_who text, p_org text, p_kind text, p_version int default null, p_season text default 'Reg Fall')
returns text language plpgsql as $$
declare v_ver int := p_version; v text;
begin
  if v_ver is null then
    v := tests.w_get(tests.w_admin(p_org), p_org, p_kind, 'version', p_season);
    v_ver := case when v ~ '^[0-9]+$' then v::int else 0 end;
  end if;
  return tests.err_detail_as(p_who, format('select app.remove_season_waiver(%L::uuid, %L::uuid, %L, %s)',
    tests.org_id(p_org), tests.season_id(p_org, p_season), p_kind, v_ver));
end $$;

-- open_waiver: 'none' or 'SQLSTATE:detail'. p_code defaults to the club's Reg Fall link.
create or replace function tests.w_open(p_who text, p_code text, p_label text) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select * from app.open_waiver(%L, %L::uuid)', p_code, tests.w_file(p_label)));
end $$;

-- The `waivers` of the sign-up page, as p_who.
create or replace function tests.w_link(p_who text, p_code text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  begin
    perform tests.act_as(p_who);
    execute 'select waivers from app.registration_link($1)' into v using p_code;
  exception when others then v := null;
  end;
  perform tests.become_owner();
  return v;
end $$;

-- Opens every paper the page lists. 'none', or the first refusal.
create or replace function tests.w_open_all(p_who text, p_code text) returns text language plpgsql as $$
declare x jsonb; r text;
begin
  if tests.w_link(p_who, p_code) is null then return 'no_waivers_on_page'; end if;
  for x in select * from jsonb_array_elements(tests.w_link(p_who, p_code)) loop
    r := tests.err_detail_as(p_who, format('select * from app.open_waiver(%L, %L::uuid)', p_code, x ->> 'fileId'));
    if r <> 'none' then return r; end if;
  end loop;
  return 'none';
end $$;

-- p_signatures as the app builds it from the page: every paper signed. p_over = {kind: {keys to replace} | null (leave out)}.
create or replace function tests.w_sigs(p_who text, p_code text, p_over jsonb default '{}') returns jsonb language plpgsql as $$
declare x jsonb; v_papers jsonb := '[]'; v_paper jsonb;
begin
  for x in select * from jsonb_array_elements(coalesce(tests.w_link(p_who, p_code), '[]')) loop
    continue when jsonb_typeof(p_over -> (x ->> 'kind')) = 'null';
    v_paper := jsonb_build_object('kind', x -> 'kind', 'fileId', x -> 'fileId', 'childAsked', x -> 'childSigns',
      'amountCents', x -> 'amountCents', 'answer', 'signed', 'typedName', 'Qzsigner Person',
      'childTypedName', case when (x ->> 'childSigns')::boolean then 'Qzkid Name' end, 'childTooYoung', false)
      || coalesce(p_over -> (x ->> 'kind'), '{}');
    v_papers := v_papers || jsonb_build_array(v_paper);
  end loop;
  return jsonb_build_object('wordingVersion', 'waiver.sign.v1', 'papers', v_papers);
end $$;

-- register_child with sharing v3 and the details built from the page and my_child_details. p_sigs null = the argument is left
-- out. 'none' or 'SQLSTATE:detail'.
create or replace function tests.w_reg(p_who text, p_org text, p_label text, p_child text, p_sigs jsonb default null,
  p_code text default null) returns text language plpgsql as $$
declare v_child uuid := tests.child_id(p_child); v_code text := coalesce(p_code, tests.code(p_org)); v_qv int; v_items text[];
        v_read jsonb; v_seen jsonb; v_details jsonb; r text;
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
                                    'answers', '{}'::jsonb);
    r := tests.err_detail(format(
      'select app.register_child(%L::uuid, %L, %L::uuid, ''3''::app.school_grade, null::uuid, ''registration.sharing.v3'', %L::jsonb%s)',
      tests.d_id(p_label), v_code, v_child, v_details,
      case when p_sigs is null then '' else format(', %L::jsonb', p_sigs) end));
  exception when others then r := sqlstate || ':';
  end;
  perform tests.become_owner();
  return r;
end $$;

-- Opens everything, then signs up with p_over applied.
create or replace function tests.w_sign_up(p_who text, p_org text, p_label text, p_child text, p_over jsonb default '{}')
returns text language plpgsql as $$
declare r text;
begin
  r := tests.w_open_all(p_who, tests.code(p_org));
  if r <> 'none' then return 'open:' || r; end if;
  return tests.w_reg(p_who, p_org, p_label, p_child, tests.w_sigs(p_who, tests.code(p_org), p_over));
end $$;

-- One paper (by kind) of my_waiver_signatures (p_org null) or waiver_signatures_for_org, at a key.
create or replace function tests.w_rec(p_who text, p_org text, p_child text, p_label text, p_kind text, p_key text)
returns text language plpgsql as $$
declare v_from text;
begin
  v_from := case when p_org is null
    then format('app.my_waiver_signatures(%L::uuid, %L::uuid)', tests.child_id(p_child), tests.d_id(p_label))
    else format('app.waiver_signatures_for_org(%L::uuid, %L::uuid)', tests.org_id(p_org), tests.d_id(p_label)) end;
  return tests.q_as(p_who, format('select e ->> %L from jsonb_array_elements(%s) e where e ->> ''kind'' = %L', p_key, v_from, p_kind));
end $$;

-- The season list: a path inside one sign-up's entry; p_kind picks a paper first.
create or replace function tests.w_list(p_who text, p_org text, p_label text, p_key text, p_kind text default null,
  p_season text default 'Reg Fall') returns text language plpgsql as $$
declare v_sql text;
begin
  v_sql := format('from jsonb_array_elements(app.season_waiver_signatures(%L::uuid, %L::uuid)) e', tests.org_id(p_org),
                  tests.season_id(p_org, p_season));
  if p_kind is null then
    return tests.q_as(p_who, format('select e ->> %L %s where e ->> ''registrationId'' = %L', p_key, v_sql, tests.d_id(p_label)));
  end if;
  return tests.q_as(p_who, format(
    'select p ->> %L %s, jsonb_array_elements(e -> ''papers'') p where e ->> ''registrationId'' = %L and p ->> ''kind'' = %L',
    p_key, v_sql, tests.d_id(p_label), p_kind));
end $$;

-- open_signed_waiver: the fingerprint of the bytes returned, or 'ERROR:SQLSTATE'. p_org null = as guardian.
create or replace function tests.w_signed(p_who text, p_label text, p_kind text, p_org text default null) returns text
language plpgsql as $$
begin
  return tests.q_as(p_who, format('select tests.w_sha(bytes) from app.open_signed_waiver(%L::uuid, %L%s)', tests.d_id(p_label), p_kind,
    case when p_org is null then '' else format(', %L::uuid', tests.org_id(p_org)) end));
end $$;

-- Owner-side: count of rows ('ERROR:x' while the table is missing).
create or replace function tests.w_n(p_from text) returns text language plpgsql as $$
begin
  return tests.q('select count(*) from ' || p_from);
end $$;

create or replace function tests.w_end_season(p_org text, p_days_ago int) returns void language plpgsql as $$
declare v_today date;
begin
  perform tests.become_owner();
  execute 'select app.org_today($1)' into v_today using tests.org_id(p_org);
  update app.season set start_date = v_today - p_days_ago - 100, end_date = v_today - p_days_ago, age_as_of = v_today - p_days_ago - 50
   where id = tests.season_id(p_org, 'Reg Fall');
end $$;

-- Runs the deferred checks now: ALTER TABLE and TRUNCATE refuse a table with pending trigger events.
create or replace function tests.w_settle() returns void language plpgsql as $$
begin
  set constraints all immediate;
  set constraints all deferred;
end $$;

-- Ages openings behind the append-only trigger (table owner; call inside a rolled-back block).
create or replace function tests.w_age(p_who text, p_label text, p_age interval) returns void language plpgsql as $$
begin
  perform tests.become_owner();
  perform tests.w_settle();
  execute 'alter table app.waiver_opening disable trigger user';
  execute format('update app.waiver_opening set opened_at = now() - %L::interval where adult_id = %L and file_id = %L',
                 p_age, tests.uid(p_who), tests.w_file(p_label));
  execute 'alter table app.waiver_opening enable trigger user';
end $$;

begin;
select plan(1);
select is(tests.w_sha(tests.w_pdf('a')), encode(sha256(convert_to('%PDF-1.7 a', 'UTF8')), 'hex'), '049 helpers loaded');
select * from finish();
rollback;
