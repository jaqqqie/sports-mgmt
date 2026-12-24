-- 131_approval_helpers.sql  (051, tests-first): helpers for 132-133. Persistent, like 127. plpgsql, so they exist
-- before the 051 migrations do.
--
-- World (tests.ap_world(), public commands only, on top of tests.seed_households()):
--   league la "Alpha League" (lena): a1 "Anchors" (lena runs it), a2 "Arrows" (ari, invited by lena, accepted)
--   league lb "Bravo League" (brett): b1 "Bears" (brett runs it), b2 "Bulls" (bo, invited by brett, accepted)
--   standalone sc "Solo" (sam). Every club has a season with one division. Everything is left waiting.
-- tests.ap_family(): the operator approves la, a1 and a2 open sign-ups, alice's C1 signs up in a2, dana's C3 in a1.

-- A league or club made here is named by a label (its id is tests.ap(label)).
create or replace function tests.ap(p_label text) returns uuid language sql immutable as $$ select tests.uid('ap:' || p_label) $$;
create or replace function tests.ap_mail(p_who text) returns text language sql immutable as $$ select p_who || '@pgtap.example.test' $$;

create or replace function tests.ap_person(p_who text) returns void language plpgsql as $$
begin
  perform tests.become_owner();
  perform tests.make_user(p_who);
  if not exists (select 1 from app.adult a where a.id = tests.uid(p_who)) then
    perform tests.profile(p_who, initcap(p_who), 'Starter', '+1415558' || lpad((abs(hashtext(p_who)) % 10000)::text, 4, '0'));
  end if;
  perform tests.become_owner();
end $$;

-- One scalar expression as p_who: its value as text, or 'SQLSTATE:detail'.
create or replace function tests.ap_ret(p_who text, p_expr text) returns text language plpgsql as $$
declare v text; v_detail text;
begin
  perform tests.become_owner();
  begin
    perform tests.act_as(p_who);
    execute 'select (' || p_expr || ')::text' into v;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    v := sqlstate || ':' || coalesce(v_detail, '');
  end;
  perform tests.become_owner();
  return coalesce(v, '<null>');
end $$;

-- 'false' (made), 'true' (replay) or 'SQLSTATE:detail'.
create or replace function tests.ap_start(p_who text, p_kind text, p_label text, p_name text) returns text language plpgsql as $$
begin
  return tests.ap_ret(p_who, format('app.%s(%L::uuid, %L)', case p_kind when 'league' then 'start_league' else 'start_club' end,
    tests.ap(p_label), p_name));
end $$;

create or replace function tests.ap_add(p_who text, p_league text, p_label text, p_name text, p_run boolean) returns text
language plpgsql as $$
begin
  return tests.ap_ret(p_who, format('app.add_league_club(%L::uuid, %L::uuid, %L, %L::boolean)',
    tests.ap(p_league), tests.ap(p_label), p_name, p_run));
end $$;

-- p_inv names both the invite id and its token (tests.admin_token(p_inv)).
create or replace function tests.ap_invite(p_who text, p_league text, p_label text, p_inv text, p_email text default null,
  p_name text default 'New Admin') returns text language plpgsql as $$
begin
  return tests.ap_ret(p_who, format('app.invite_club_admin(%L::uuid, %L::uuid, %L::uuid, %L, %L, %L::bytea)',
    tests.ap(p_league), tests.ap(p_label), tests.ap('inv:' || p_inv), p_name, coalesce(p_email, tests.ap_mail(p_inv)),
    tests.admin_token(p_inv)));
end $$;

create or replace function tests.ap_accept(p_who text, p_inv text) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.accept_admin_invite(%L::bytea)', tests.admin_token(p_inv)));
end $$;

create or replace function tests.ap_rename(p_who text, p_kind text, p_label text, p_name text) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.rename_waiting(%L, %L::uuid, %L)', p_kind, tests.ap(p_label), p_name));
end $$;

create or replace function tests.ap_again(p_who text, p_kind text, p_label text, p_name text) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.send_again(%L, %L::uuid, %L)', p_kind, tests.ap(p_label), p_name));
end $$;

create or replace function tests.ap_table(p_kind text) returns text language sql immutable as $$
  select case p_kind when 'league' then 'app.league' else 'app.organization' end
$$;

-- A column of the league or club, read by the owner.
create or replace function tests.ap_col(p_kind text, p_label text, p_col text) returns text language plpgsql as $$
begin
  perform tests.become_owner();
  return tests.q(format('select (%s)::text from %s where id = %L', p_col, tests.ap_table(p_kind), tests.ap(p_label)));
end $$;

-- The code the operator's list shows for a league now.
create or replace function tests.ap_code(p_label text) returns text language plpgsql as $$
begin
  return nullif(tests.q_as('sm_operator', format('select code from ops.list_waiting() where id = %L', tests.ap(p_label))), '<null>');
end $$;

-- The operator's decisions, run as sm_operator. p_name null = the name as it is now.
create or replace function tests.ap_approve(p_kind text, p_label text, p_name text default null) returns text language plpgsql as $$
declare v_name text := coalesce(p_name, tests.ap_col(p_kind, p_label, 'name'));
begin
  return tests.err_detail_as('sm_operator', format('select ops.approve(%L, %L::uuid, %L, %L)', p_kind, tests.ap(p_label), v_name,
    case when p_kind = 'league' then tests.ap_code(p_label) end));
end $$;

create or replace function tests.ap_decline(p_kind text, p_label text, p_reason text default 'We could not confirm it')
returns text language plpgsql as $$
begin
  return tests.err_detail_as('sm_operator', format('select ops.decline(%L, %L::uuid, %L)', p_kind, tests.ap(p_label), p_reason));
end $$;

-- 'state|reason' as p_who is shown it; '<null>' when they get no row.
create or replace function tests.ap_state(p_who text, p_kind text, p_label text) returns text language plpgsql as $$
begin
  return tests.q_as(p_who, format($q$select state || '|' || coalesce(reason, '-') from app.approval_of(%L, %L::uuid)$q$,
    p_kind, tests.ap(p_label)));
end $$;

-- A season with one division, id tests.ap('season:<club>').
create or replace function tests.ap_season(p_who text, p_club text) returns text language plpgsql as $$
declare v_today date := (now() at time zone 'America/Chicago')::date; v text;
begin
  v := tests.err_detail_as(p_who, format($q$select app.create_season(%L::uuid, %L::uuid, 'Fall', 'tackle_football', %L::date, %L::date, %L::date, null)$q$,
    tests.ap(p_club), tests.ap('season:' || p_club), v_today + 60, v_today + 150, v_today + 90));
  if v <> 'none' then return v; end if;
  return tests.err_detail_as(p_who, format($q$select app.add_division(%L::uuid, %L::uuid, %L::uuid, '3rd', 'grade', 3, 3, null)$q$,
    tests.ap(p_club), tests.ap('season:' || p_club), tests.ap('div:' || p_club)));
end $$;

create or replace function tests.ap_open(p_who text, p_club text) returns text language plpgsql as $$
declare v_ver text;
begin
  perform tests.become_owner();
  v_ver := tests.q(format('select version from app.registration_window where season_id = %L', tests.ap('season:' || p_club)));
  return tests.err_detail_as(p_who, format('select app.open_registration(%L::uuid, %L::uuid, %s, null, %L)',
    tests.ap(p_club), tests.ap('season:' || p_club), case when v_ver ~ '^[0-9]+$' then v_ver else 'null' end, tests.code('ap:' || p_club)));
end $$;

create or replace function tests.ap_listing(p_who text, p_kind text, p_label text, p_public boolean) returns text
language plpgsql as $$
declare v_ver text;
begin
  perform tests.become_owner();
  v_ver := tests.q(format('select version from app.%s where %s = %L', case p_kind when 'league' then 'league_listing' else 'org_listing' end,
    case p_kind when 'league' then 'league_id' else 'organization_id' end, tests.ap(p_label)));
  return tests.err_detail_as(p_who, format($q$select app.%s(%L::uuid, %s, %L::boolean, 'Boerne', 'TX')$q$,
    case p_kind when 'league' then 'set_league_listing' else 'set_org_listing' end, tests.ap(p_label),
    case when v_ver ~ '^[0-9]+$' then v_ver else 'null' end, p_public));
end $$;

create or replace function tests.ap_stripe(p_who text, p_club text, p_account text default null) returns text language plpgsql as $$
begin
  return tests.err_detail_as(p_who, format('select app.record_org_stripe_account(%L::uuid, %L)',
    tests.ap(p_club), coalesce(p_account, 'acct_ap' || p_club)));
end $$;

-- Direct writes as the table owner (statement text).
create or replace function tests.ap_raw_window(p_who text, p_club text, p_status text) returns text language sql as $$
  select format($q$insert into app.registration_window (season_id, organization_id, code, status, opened_by_adult_id, opened_at, updated_by_adult_id, closed_at, closed_reason)
    values (%L, %L, %L, %L, %L, now(), %L, %s, %s)$q$,
    tests.ap('season:' || p_club), tests.ap(p_club), tests.code('raw:' || p_club), p_status, tests.uid(p_who), tests.uid(p_who),
    case p_status when 'closed' then 'now()' else 'null' end, case p_status when 'closed' then '''admin''' else 'null' end)
$$;

create or replace function tests.ap_raw_reopen(p_club text) returns text language sql as $$
  select format($q$update app.registration_window set status = 'open', closed_at = null, closed_reason = null, closed_by_adult_id = null where season_id = %L$q$,
    tests.ap('season:' || p_club))
$$;

create or replace function tests.ap_raw_listing(p_who text, p_kind text, p_label text, p_public boolean) returns text language sql as $$
  select format($q$insert into app.%s (%s, is_public, city, state, updated_by_adult_id) values (%L, %L, 'Boerne', 'TX', %L)$q$,
    case p_kind when 'league' then 'league_listing' else 'org_listing' end,
    case p_kind when 'league' then 'league_id' else 'organization_id' end, tests.ap(p_label), p_public, tests.uid(p_who))
$$;

create or replace function tests.ap_raw_publish(p_kind text, p_label text) returns text language sql as $$
  select format('update app.%s set is_public = true where %s = %L',
    case p_kind when 'league' then 'league_listing' else 'org_listing' end,
    case p_kind when 'league' then 'league_id' else 'organization_id' end, tests.ap(p_label))
$$;

create or replace function tests.ap_raw_stripe(p_who text, p_club text) returns text language sql as $$
  select format('insert into app.org_stripe_account (organization_id, stripe_account_id, connected_by_adult_id) values (%L, %L, %L)',
    tests.ap(p_club), 'acct_raw' || p_club, tests.uid(p_who))
$$;

-- Audit entries of an action ('league.x' is matched on the league, anything else on the club). p_where on alias e.
create or replace function tests.ap_audits(p_action text, p_label text, p_where text default 'true') returns int language plpgsql as $$
begin
  perform tests.become_owner();
  return tests.q(format('select count(*) from audit.entry e where e.action = %L and %s and (%s)', p_action,
    case when p_action like 'league.%' then format('e.league_id = %L', tests.ap(p_label))
         else format('e.organization_ids @> array[%L::uuid]', tests.ap(p_label)) end, p_where))::int;
exception when others then return -1;
end $$;

create or replace function tests.ap_notes(p_who text, p_kind text, p_where text default 'true') returns int language plpgsql as $$
declare v text;
begin
  perform tests.become_owner();
  v := tests.q(format('select count(*) from app.notice n where n.recipient_adult_id = %L and n.kind::text = %L and (%s)',
    tests.uid(p_who), p_kind, p_where));
  return case when v ~ '^[0-9]+$' then v::int else -1 end;
end $$;

-- How much exists: a refusal or a failure halfway must leave this as it was.
create or replace function tests.ap_totals() returns text language plpgsql as $$
begin
  perform tests.become_owner();
  return (select count(*) from app.league) || '/' || (select count(*) from app.organization) || '/'
    || (select count(*) from app.league_membership) || '/' || (select count(*) from app.membership) || '/'
    || (select count(*) from app.admin_invite) || '/' || (select count(*) from audit.entry) || '/' || (select count(*) from app.notice);
end $$;

-- Makes every insert into p_table fail (inside tests.rb only): the "failure in the middle".
create or replace function tests.ap_boom() returns trigger language plpgsql as $$
begin
  raise exception 'injected' using errcode = 'P0001';
end $$;
create or replace function tests.ap_break(p_table text, p_when text default 'insert') returns void language plpgsql as $$
begin
  execute format('create trigger ap_boom before %s on %s for each row execute function tests.ap_boom()', p_when, p_table);
end $$;

create or replace function tests.ap_world() returns text language plpgsql as $$
declare v_log text := ''; w text;
begin
  perform tests.seed_households();
  foreach w in array array['lena', 'brett', 'ari', 'bo', 'sam'] loop
    perform tests.ap_person(w);
  end loop;
  v_log := concat_ws(' ',
    tests.ap_start('lena', 'league', 'la', 'Alpha League'),
    tests.ap_add('lena', 'la', 'a1', 'Anchors', true),
    tests.ap_add('lena', 'la', 'a2', 'Arrows', false),
    tests.ap_invite('lena', 'la', 'a2', 'ari'),
    tests.ap_accept('ari', 'ari'),
    tests.ap_start('brett', 'league', 'lb', 'Bravo League'),
    tests.ap_add('brett', 'lb', 'b1', 'Bears', true),
    tests.ap_add('brett', 'lb', 'b2', 'Bulls', false),
    tests.ap_invite('brett', 'lb', 'b2', 'bo'),
    tests.ap_accept('bo', 'bo'),
    tests.ap_start('sam', 'org', 'sc', 'Solo'),
    tests.ap_season('lena', 'a1'), tests.ap_season('ari', 'a2'), tests.ap_season('brett', 'b1'), tests.ap_season('bo', 'b2'),
    tests.ap_season('sam', 'sc'));
  perform tests.become_owner();
  perform tests.mark();
  return v_log;
end $$;

-- What tests.ap_world() returns when every command worked.
create or replace function tests.ap_world_ok() returns text language sql immutable as $$
  select 'false false false false none false false false false none false none none none none none'
$$;

create or replace function tests.ap_family() returns text language plpgsql as $$
declare v text;
begin
  v := concat_ws(' ', tests.ap_approve('league', 'la'), tests.ap_open('lena', 'a1'), tests.ap_open('ari', 'a2'),
    tests.err_detail_as('alice', format($q$select app.register_child(%L::uuid, %L, %L::uuid, '3'::app.school_grade, %L::uuid, 'registration.sharing.v1')$q$,
      tests.ap('reg:c1'), tests.code('ap:a2'), tests.child_id('C1'), tests.ap('div:a2'))),
    tests.err_detail_as('dana', format($q$select app.register_child(%L::uuid, %L, %L::uuid, '3'::app.school_grade, %L::uuid, 'registration.sharing.v1')$q$,
      tests.ap('reg:c3'), tests.code('ap:a1'), tests.child_id('C3'), tests.ap('div:a1'))));
  perform tests.become_owner();
  perform tests.mark();
  return v;
end $$;

begin;
select plan(1);
select is(tests.ap_mail('x'), 'x@pgtap.example.test', '051 helpers loaded');
select * from finish();
rollback;
