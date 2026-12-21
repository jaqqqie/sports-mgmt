-- 00001_helpers.sql  (T021, tests-first)
--
-- The ONE shared DB test world for feature 001. Every later pgTAP file starts with
--   begin; select plan(n); select tests.seed_households(); ...
-- and never builds another world.
--
-- Part 1 (autocommit, persists in the dev DB like 00000): helper functions, the persona x table matrix.
-- Part 2 (one transaction): pgTAP checks of the fixture shape itself.
--
-- Fixture (specs/001-family-profiles/plan.md, 030_isolation_matrix row; built ONLY through the public
-- app.* commands, so it is also what production would produce):
--
--   Household 1 (split)  Alice Adams  managing guardian of C1 and C2   (alice@pgtap.example.test)
--                        Bob Brown    guardian of C1 only (father), NOT of the sibling C2
--                        Gus Green    was added to C1, then removed by Alice (status 'removed')
--   Household 2          Dana Davis   managing guardian of C3
--                        Evan Evans   holds a PENDING invite for C3 (evan@pgtap.example.test)
--                        Fay Foster   holds a PENDING invite for C3 too (025: no waiting acceptances; no access)
--   Outsiders            Olga Owens   profile, no children
--                        Nina Nash    auth user + live session, NO profile
--                        anon         role only
--                        alice_revoked  a second session of Alice whose auth.sessions row was deleted
--
--   Children: C1 (Alpha), C2 (Alpha, preferred 'Cee', creator relationship left blank: FR-033), C3 (Beta).
--   Push: alice, bob, gus, dana each have one registration with a granted consent (registered LAST, so the
--   seed itself leaves push_outbox empty).
--
-- Persona identifiers: lower-case first names ('alice', ...), plus 'alice_revoked', 'anon',
-- 'service_role', 'api_service'.
--
-- Feature 002 (specs/002-org-admin-mfa/data-model.md §9) EXTENDS this world without changing it: tests.seed_households()
-- is untouched, so 001's files keep passing before the 002 migrations land. The 002 world is built on top by
-- tests.seed_orgs() (below); files that need it start with `select tests.seed_world_or_diag();` instead of
-- seed_or_diag(). seed_orgs() runs AFTER the 001 push registrations (data-model §9 says "before"), so its notices
-- also queue outbox rows for dana's phone: tests that count outbox rows call tests.mark() first, as 001's do.
--
--   Leagues/orgs:  L1 "HCYFL" {O1 "Chargers", O2 "Mustangs"}, L2 "Hill Country" {O3 "Rams"}
--   hal    admin O1 (operator invite), passkey, sessions main (fresh), stale (check 7 d + 1 min old), nocheck (none)
--   ida    admin O3 (operator invite) and O1 (co-admin, confirmed by hal), TOTP, fresh
--   dana   (001 guardian of C3) also admin O2 (operator invite), passkey, fresh
--   jon    admin O2 (co-admin, confirmed by dana), NO factor
--   kim    admin O1 (confirmed by hal), enrolled with a fresh check, then removed by hal (factor + check remain)
--   lee    pending co-admin invite for O1                       mia   pending co-admin invite for O1 (025: no waiting acceptances)
--   olga   (001) outsider with no role
-- Extra personas for tests.act_as: 'hal_stale', 'hal_nocheck' (hal's other sessions), 'sm_operator' (database role).

-- Let the owner (`postgres`, which runs pg_prove) SET ROLE sm_operator (feature 002; the role comes from migration 23;
-- supabase/seed-roles.sql grants the same locally). A no-op before that migration exists.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'sm_operator') then
    begin
      execute 'grant sm_operator to postgres with set true';
    exception when others then
      raise notice 'tests: could not let postgres SET ROLE sm_operator: %', sqlerrm;
    end;
  end if;
end $$;

-- Let the owner (`postgres`, which runs pg_prove) SET ROLE api_service. The role is created by migration 01
-- (data-model §1); on Postgres 16+ its creator only gets ADMIN OPTION, not SET.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'api_service') then
    begin
      execute 'grant api_service to postgres with set true';
    exception when others then
      raise notice 'tests: could not let postgres SET ROLE api_service: %', sqlerrm;
    end;
  end if;
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 1a: bookkeeping tables (persistent; rows only ever written inside rolled-back test transactions)
------------------------------------------------------------------------------------------------------------
create table if not exists tests.revoked_session (session_id uuid primary key);
create table if not exists tests.seen_notice (id uuid primary key);
create table if not exists tests.seen_outbox (id bigint primary key);
create table if not exists tests.matrix (
  persona text not null,
  tbl     text not null,
  op      text not null check (op in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')),
  -- SELECT: an exact row count, 'own_only' (every visible row belongs to the persona), or 'hidden'
  --         (0 rows or 42501; the spec does not say which for tables with RLS on and no policy)
  --         or '42501'.
  -- INSERT/UPDATE/DELETE: '42501' (permission denied) or 'allowed'.
  expect  text not null,
  primary key (persona, tbl, op)
);

------------------------------------------------------------------------------------------------------------
-- Part 1b: identities and sessions
------------------------------------------------------------------------------------------------------------
create or replace function tests.uid(p_who text) returns uuid
language sql immutable as $$ select md5('sm-test-user:' || p_who)::uuid $$;

create or replace function tests.session_id(p_who text, p_session text default 'main') returns uuid
language sql immutable as $$ select md5('sm-test-session:' || p_who || ':' || p_session)::uuid $$;

create or replace function tests.installation(p_who text, p_n int default 1) returns uuid
language sql immutable as $$ select md5('sm-test-installation:' || p_who || ':' || p_n)::uuid $$;

create or replace function tests.push_token(p_who text, p_n int default 1) returns text
language sql immutable as $$ select 'ExponentPushToken[' || p_who || p_n || ']' $$;

-- A raw invite token never appears in tests: only its SHA-256 (what the API stores).
create or replace function tests.token_hash(p_label text) returns bytea
language sql immutable as $$ select sha256(convert_to('sm-test-token:' || p_label, 'UTF8')) $$;

-- auth.users row with a deterministic id and an example.test address. No profile.
create or replace function tests.make_user(p_who text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := tests.uid(p_who);
begin
  insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_id, 'authenticated', 'authenticated', p_who || '@pgtap.example.test', now(),
          '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('test_identifier', p_who), now(), now())
  on conflict (id) do nothing;
  return v_id;
end $$;

-- Creates (or reuses) the auth.sessions row for (who, session label). A revoked session is never re-created.
create or replace function tests._ensure_session(p_who text, p_session text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_sid uuid := tests.session_id(p_who, p_session);
begin
  if exists (select 1 from tests.revoked_session where session_id = v_sid) then
    return v_sid;
  end if;
  perform tests.make_user(p_who);
  insert into auth.sessions (id, user_id, created_at, updated_at)
  values (v_sid, tests.uid(p_who), now(), now())
  on conflict (id) do nothing;
  return v_sid;
end $$;

-- "Sign out" of one session: deletes the auth.sessions row, which is exactly what GoTrue does (spike S1).
create or replace function tests.revoke_session(p_who text, p_session text default 'main') returns void
language plpgsql security definer set search_path = '' as $$
declare v_sid uuid := tests.session_id(p_who, p_session);
begin
  insert into tests.revoked_session values (v_sid) on conflict do nothing;
  delete from auth.sessions where id = v_sid;
end $$;

create or replace function tests.become_owner() returns void
language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Claims as the API sets them: {sub, role, session_id, aal} (plan: 00001_helpers row).
create or replace function tests.authenticate_as_adult(p_who text, p_session text default 'main') returns void
language plpgsql as $$
declare v_sid uuid;
begin
  execute 'reset role';
  v_sid := tests._ensure_session(p_who, p_session);
  perform set_config('request.jwt.claims',
    json_build_object('sub', tests.uid(p_who)::text, 'role', 'authenticated',
                      'session_id', v_sid::text, 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function tests.authenticate_as_anon() returns void
language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

-- service_role and api_service: a database role with no user claims.
create or replace function tests.authenticate_as_role(p_role text) returns void
language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    case when p_role = 'service_role' then '{"role":"service_role"}' else '' end, true);
  perform set_config('role', p_role, true);
end $$;

create or replace function tests.act_as(p_persona text) returns void
language plpgsql as $$
begin
  case p_persona
    when 'anon' then perform tests.authenticate_as_anon();
    when 'service_role' then perform tests.authenticate_as_role('service_role');
    when 'api_service' then perform tests.authenticate_as_role('api_service');
    when 'sm_operator' then perform tests.authenticate_as_role('sm_operator');
    when 'alice_revoked' then perform tests.authenticate_as_adult('alice', 'revoked');
    when 'hal_stale' then perform tests.authenticate_as_adult('hal', 'stale');
    when 'hal_nocheck' then perform tests.authenticate_as_adult('hal', 'nocheck');
    when 'carla_stale' then perform tests.authenticate_as_adult('carla', 'stale');   -- 008b
    else perform tests.authenticate_as_adult(p_persona);
  end case;
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 1c: catching errors and counting audit rows (all run as the CURRENT role unless marked definer)
------------------------------------------------------------------------------------------------------------
-- SQLSTATE of the first error, or 'none'.
create or replace function tests.err(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'none';
exception when others then
  return sqlstate;
end $$;

-- 'SQLSTATE:detail'
create or replace function tests.err_detail(p_sql text) returns text
language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  return 'none';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlstate || ':' || coalesce(v_detail, '');
end $$;

-- tests.err_detail as another persona; always returns to the owner. (Feature 002.)
create or replace function tests.err_detail_as(p_persona text, p_sql text) returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform tests.act_as(p_persona);
  exception when others then
    perform tests.become_owner();
    return 'cannot_assume_role:' || sqlstate;
  end;
  v_res := tests.err_detail(p_sql);
  perform tests.become_owner();
  return v_res;
end $$;

-- Runs p_sql as `p_persona`, returns the SQLSTATE (or 'none'), then goes back to the owner.
create or replace function tests.err_as(p_persona text, p_sql text) returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform tests.act_as(p_persona);
  exception when others then
    perform tests.become_owner();
    return 'cannot_assume_role:' || sqlstate;
  end;
  v_res := tests.err(p_sql);
  perform tests.become_owner();
  return v_res;
end $$;

-- tests.q as another persona; always returns to the owner.
create or replace function tests.q_as(p_persona text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  begin
    perform tests.act_as(p_persona);
  exception when others then
    perform tests.become_owner();
    return 'ERROR:cannot_assume_role:' || sqlstate;
  end;
  v := tests.q(p_sql);
  perform tests.become_owner();
  return v;
end $$;

-- First column of the first row as text ('<null>' for null or no row, 'ERROR:<sqlstate>' on failure).
-- Used so one missing object fails one test instead of aborting the whole file's transaction.
create or replace function tests.q(p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

-- tests.qrows as another persona; always returns to the owner. (Feature 002.)
create or replace function tests.qrows_as(p_persona text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  begin
    perform tests.act_as(p_persona);
  exception when others then
    perform tests.become_owner();
    return 'ERROR:cannot_assume_role:' || sqlstate;
  end;
  v := tests.qrows(p_sql);
  perform tests.become_owner();
  return v;
end $$;

-- A one-column query as a sorted, comma-joined string ('<none>' when empty, 'ERROR:<sqlstate>' on failure).
-- Compare with tests.srt(...), which sorts its arguments the same way, so the order of rows never matters.
create or replace function tests.qrows(p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  execute 'select coalesce(string_agg(v::text, '','' order by v::text collate "C"), ''<none>'') from ('
          || p_sql || ') t(v)' into v;
  return v;
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

create or replace function tests.srt(variadic p_vals text[]) returns text
language sql immutable as $$
  select coalesce(string_agg(v, ',' order by v collate "C"), '<none>') from unnest(p_vals) v
$$;

-- Every test file starts with `select tests.seed_or_diag();`. A failing seed (missing schema, a command that
-- raises) is rolled back and reported as a TAP comment; the file's tests then fail one by one.
create or replace function tests.seed_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_households();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# world seeded';
end $$;

-- For deferred constraint triggers: runs p_sql, then forces every deferred trigger to fire now.
-- Returns the SQLSTATE or 'none'. Constraints go back to deferred afterwards.
create or replace function tests.deferred_err(p_sql text) returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    execute p_sql;
    execute 'set constraints all immediate';
    v_res := 'none';
  exception when others then
    v_res := sqlstate;
  end;
  execute 'set constraints all deferred';
  return v_res;
end $$;

create or replace function tests.audit_total() returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select count(*) into v from audit.entry;
  return v;
exception when others then
  return -1;
end $$;

create or replace function tests.sensitive_total() returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select count(*) into v from audit.entry_sensitive;
  return v;
exception when others then
  return -1;
end $$;

create or replace function tests.last_audit_action() returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select action into v from audit.entry order by id desc limit 1;
  return v;
exception when others then
  return null;
end $$;

-- Runs p_sql as the current role and reports '<audit entries added>/<sensitive entries added>/<action>'.
-- '0/0/-' when nothing was written. The action is that of the newest entry.
create or replace function tests.audit_delta(p_sql text) returns text
language plpgsql as $$
declare v_e int := tests.audit_total(); v_s int := tests.sensitive_total(); v_de int; v_ds int;
begin
  if v_e < 0 then return 'ERROR:no audit.entry'; end if;
  begin
    execute p_sql;
  exception when others then
    return 'ERROR:' || sqlstate;
  end;
  v_de := tests.audit_total() - v_e;
  v_ds := tests.sensitive_total() - v_s;
  return v_de || '/' || v_ds || '/' || case when v_de > 0 then tests.last_audit_action() else '-' end;
end $$;

create or replace function tests.audit_delta_as(p_persona text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  begin
    perform tests.act_as(p_persona);
  exception when others then
    perform tests.become_owner();
    return 'ERROR:cannot_assume_role:' || sqlstate;
  end;
  v := tests.audit_delta(p_sql);
  perform tests.become_owner();
  return v;
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 1d: lookups by fixture name (owner-side reads, so tests can ask while acting as a persona)
------------------------------------------------------------------------------------------------------------
create or replace function tests.child_id(p_first text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.child where first_name = p_first order by created_at, id limit 1;
  return v;
end $$;

-- Feature 004 lookups (owner-side reads; SECURITY DEFINER like child_id, since callers are acting as a persona).
create or replace function tests.season_id(p_org text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select s.id into v from app.season s join app.organization o on o.id = s.organization_id
   where o.name = p_org and s.name = p_name order by s.created_at, s.id limit 1;
  return v;
end $$;

create or replace function tests.division_id(p_org text, p_season text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select d.id into v from app.division d join app.season s on s.id = d.season_id
    join app.organization o on o.id = s.organization_id
   where o.name = p_org and s.name = p_season and d.name = p_name order by d.created_at, d.id limit 1;
  return v;
end $$;

create or replace function tests.season_version(p_org text, p_name text) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select s.version into v from app.season s join app.organization o on o.id = s.organization_id
   where o.name = p_org and s.name = p_name order by s.created_at, s.id limit 1;
  return v;
end $$;

create or replace function tests.division_version(p_org text, p_season text, p_name text) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select d.version into v from app.division d join app.season s on s.id = d.season_id
    join app.organization o on o.id = s.organization_id
   where o.name = p_org and s.name = p_season and d.name = p_name order by d.created_at, d.id limit 1;
  return v;
end $$;

-- p_status: 'active' (default), 'removed', 'left'
create or replace function tests.gship_id(p_child_first text, p_who text, p_status text default 'active') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select g.id into v
    from app.guardianship g
   where g.child_id = tests.child_id(p_child_first) and g.adult_id = tests.uid(p_who) and g.status::text = p_status
   order by g.started_at desc, g.id limit 1;
  return v;
end $$;

-- invitee_name is the label used when the invite was made (unique per test).
create or replace function tests.invite_id(p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.guardian_invite where invitee_name = p_label order by created_at desc, id limit 1;
  return v;
end $$;

create or replace function tests.invite_status(p_label text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select status::text into v from app.guardian_invite where invitee_name = p_label order by created_at desc, id limit 1;
  return v;
end $$;

create or replace function tests.dob_text(p_child_first text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select date_of_birth::text into v from app.child_sensitive where child_id = tests.child_id(p_child_first);
  return v;
end $$;

create or replace function tests.notice_id_for(p_who text, p_kind text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.notice where recipient_adult_id = tests.uid(p_who) and (p_kind is null or kind::text = p_kind)
   order by created_at, id limit 1;
  return v;
end $$;

-- Marks every notice and outbox row that exists now as "seen"; tests.new_notices() / new_outbox() list the rest.
create or replace function tests.mark() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from tests.seen_notice;
  insert into tests.seen_notice select id from app.notice;
  delete from tests.seen_outbox;
  insert into tests.seen_outbox select id from app.push_outbox;
exception when others then
  null;   -- world missing (red state): the tests that need it fail on their own
end $$;

create or replace function tests.new_notices()
returns table (recipient text, kind text, audience text, child_first text, params jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    select u.raw_user_meta_data ->> 'test_identifier', n.kind::text, n.audience::text, c.first_name, n.params
      from app.notice n
      join auth.users u on u.id = n.recipient_adult_id
      left join app.child c on c.id = n.child_id
     where n.id not in (select s.id from tests.seen_notice s);
end $$;

create or replace function tests.new_outbox()
returns table (recipient text, status text, notice_kind text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    select u.raw_user_meta_data ->> 'test_identifier', o.status::text, n.kind::text
      from app.push_outbox o
      join app.push_registration r on r.id = o.push_registration_id
      join app.notice n on n.id = o.notice_id
      join auth.users u on u.id = r.adult_id
     where o.id not in (select s.id from tests.seen_outbox s);
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 1e: world builders (public commands only)
------------------------------------------------------------------------------------------------------------
create or replace function tests.profile(p_who text, p_first text, p_last text, p_phone text) returns void
language plpgsql as $$
begin
  perform tests.authenticate_as_adult(p_who);
  perform app.create_adult_profile(p_first, p_last, p_phone, 'age18.v1');
end $$;

-- p_managing makes a pending invite (invitee_name = p_label; contact p_email, else p_label || '@pgtap.example.test',
-- the address tests.make_user(p_label) gives that persona, so the default accepter matches (025).
create or replace function tests.make_invite(p_child_first text, p_managing text, p_label text,
                                             p_rel text default 'other', p_kind text default 'email', p_email text default null)
returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  perform tests.authenticate_as_adult(p_managing);
  v_id := app.create_invite(
    tests.child_id(p_child_first), p_label, p_rel::app.relationship, p_kind::app.contact_kind,
    case when p_kind = 'phone' then '+1415555' || lpad((abs(hashtext(p_label)) % 10000)::text, 4, '0')
         else coalesce(p_email, p_label || '@pgtap.example.test') end,
    tests.token_hash(p_label));
  return v_id;
end $$;

-- invite -> accept (as p_who, access at once; 025). Returns the invite id.
create or replace function tests.add_guardian(p_child_first text, p_managing text, p_who text,
                                              p_rel text default 'parent', p_label text default null)
returns uuid
language plpgsql as $$
declare v_label text := coalesce(p_label, p_who); v_inv uuid;
begin
  v_inv := tests.make_invite(p_child_first, p_managing, v_label, p_rel, 'email', p_who || '@pgtap.example.test');
  perform tests.authenticate_as_adult(p_who);
  perform app.accept_invite(tests.token_hash(v_label));
  return v_inv;
end $$;

create or replace function tests.seed_households() returns void
language plpgsql as $$
declare v_dob1 date := current_date - 3650;   -- about 10 years old
        v_dob2 date := current_date - 2200;   -- about 6
        v_dob3 date := current_date - 4000;   -- about 11
        w text;
begin
  perform tests.become_owner();
  foreach w in array array['alice','bob','gus','dana','evan','fay','olga','nina'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;

  perform tests.profile('alice', 'Alice', 'Adams',  '+14155550101');
  perform tests.profile('bob',   'Bob',   'Brown',  '+14155550102');
  perform tests.profile('gus',   'Gus',   'Green',  '+14155550103');
  perform tests.profile('dana',  'Dana',  'Davis',  '+14155550104');
  perform tests.profile('evan',  'Evan',  'Evans',  '+14155550105');
  perform tests.profile('fay',   'Fay',   'Foster', '+14155550106');
  perform tests.profile('olga',  'Olga',  'Owens',  '+14155550107');
  -- nina: auth user and live session, deliberately no profile

  -- Household 1
  perform tests.authenticate_as_adult('alice');
  perform app.create_child('C1', 'Alpha', null, v_dob1, 'mother'::app.relationship);
  perform app.create_child('C2', 'Alpha', 'Cee', v_dob2);            -- creator's relationship left blank (FR-033)
  perform tests.add_guardian('C1', 'alice', 'bob', 'father');
  perform tests.add_guardian('C1', 'alice', 'gus', 'grandparent');
  perform tests.authenticate_as_adult('alice');
  perform app.remove_guardian(tests.gship_id('C1', 'gus'));

  -- Household 2
  perform tests.authenticate_as_adult('dana');
  perform app.create_child('C3', 'Beta', null, v_dob3, 'mother'::app.relationship);
  perform tests.make_invite('C3', 'dana', 'evan', 'father');           -- stays pending
  perform tests.make_invite('C3', 'dana', 'fay', 'mother');            -- stays pending (025: no waiting acceptances)

  -- Alice's second session, signed out (the revoked-session persona)
  perform tests.authenticate_as_adult('alice', 'revoked');
  perform tests.revoke_session('alice', 'revoked');

  -- Push registrations last, so the seed itself queues nothing
  foreach w in array array['alice','bob','gus','dana'] loop
    perform tests.authenticate_as_adult(w);
    perform app.register_push(tests.installation(w), tests.push_token(w), 'ios'::app.push_platform,
                              'push.guardian_notices.v1');
  end loop;

  perform tests.become_owner();
  perform tests.mark();
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 1e2: the feature 002 world (data-model §9). Signatures use text where the data model names a new enum
-- (app.mfa_kind, app.contact_kind), so this file loads before the 002 migrations exist.
------------------------------------------------------------------------------------------------------------
-- Owner-side lookups by fixture name
create or replace function tests.league_id(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.league where name = p_name order by created_at, id limit 1;
  return v;
end $$;

create or replace function tests.org_id(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.organization where name = p_name order by created_at, id limit 1;
  return v;
end $$;

-- p_status: 'active' (default), 'removed', 'left'. The newest row of that status.
-- 006: where id = tests.membership_id(...) in an UPDATE is evaluated per row (volatile), so after the first row changes status it can pick
-- the adult's other row (ida holds two in Chargers): wrap it as (select tests.membership_id(...)) there, which is evaluated once.
create or replace function tests.membership_id(p_who text, p_org text, p_status text default 'active') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select m.id into v from app.membership m
   where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id(p_org) and m.status::text = p_status
   -- 006: an adult can hold two roles in one org (ida is admin and coach of Chargers); the admin row is the one 002's tests mean
   order by (m.role = 'org_admin') desc, m.started_at desc, m.id limit 1;
  return v;
end $$;

-- invitee_name is the label used when the admin invite was made (unique per test).
create or replace function tests.admin_invite_id(p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.admin_invite where invitee_name = p_label order by created_at desc, id limit 1;
  return v;
end $$;

create or replace function tests.admin_invite_status(p_label text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select status::text into v from app.admin_invite where invitee_name = p_label order by created_at desc, id limit 1;
  return v;
end $$;

-- The raw link token never appears in tests: the hash of label 'adm:<label>' is what the API would store.
create or replace function tests.admin_token(p_label text) returns bytea
language sql immutable as $$ select tests.token_hash('adm:' || p_label) $$;

-- Admin-notice view for tests.mark()-style diffs: who got which notice, with the org name snapshot target.
create or replace function tests.new_admin_notices()
returns table (recipient text, kind text, audience text, org_name text, params jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    select u.raw_user_meta_data ->> 'test_identifier', n.kind::text, n.audience::text, o.name, n.params
      from app.notice n
      join auth.users u on u.id = n.recipient_adult_id
      left join app.organization o on o.id = n.organization_id
     where n.id not in (select s.id from tests.seen_notice s);
end $$;

-- Operator-made invite (run as the owner, role 'none', which ops.* accepts as the operator; data-model §6.4).
create or replace function tests.op_invite(p_org text, p_label text, p_kind text default 'email', p_email text default null) returns uuid
language plpgsql as $$
begin
  perform tests.become_owner();
  return ops.create_admin_invite(
    tests.org_id(p_org), p_label, p_kind::app.contact_kind,
    case when p_kind = 'phone' then '+1415556' || lpad((abs(hashtext(p_label)) % 10000)::text, 4, '0')
         else coalesce(p_email, p_label || '@pgtap.example.test') end,
    tests.admin_token(p_label));
end $$;

-- Co-admin invite made by the admin p_by.
create or replace function tests.make_admin_invite(p_org text, p_by text, p_label text, p_kind text default 'email', p_email text default null) returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  perform tests.authenticate_as_adult(p_by);
  -- 006: the invite id comes second (null = no replay protection, as 002's callers) and the call returns (invite_id, replayed)
  select r.invite_id into v_id from app.create_admin_invite(
    tests.org_id(p_org), null::uuid, p_label, p_kind::app.contact_kind,
    case when p_kind = 'phone' then '+1415556' || lpad((abs(hashtext(p_label)) % 10000)::text, 4, '0')
         else coalesce(p_email, p_label || '@pgtap.example.test') end,
    tests.admin_token(p_label)) r;
  return v_id;
end $$;

-- operator invite -> accepted by p_who: an admin of the org at once (US1-2). Returns the membership id.
create or replace function tests.add_first_admin(p_org text, p_who text, p_label text default null) returns uuid
language plpgsql as $$
declare v_label text := coalesce(p_label, p_who);
begin
  perform tests.op_invite(p_org, v_label, 'email', p_who || '@pgtap.example.test');
  perform tests.authenticate_as_adult(p_who);
  perform app.accept_admin_invite(tests.admin_token(v_label));
  perform tests.become_owner();
  return tests.membership_id(p_who, p_org);
end $$;

-- co-admin invite by p_by -> accept (p_who, an admin at once; 025). Returns the membership id.
create or replace function tests.add_admin(p_org text, p_by text, p_who text, p_label text default null) returns uuid
language plpgsql as $$
declare v_label text := coalesce(p_label, p_who); v_inv uuid;
begin
  v_inv := tests.make_admin_invite(p_org, p_by, v_label, 'email', p_who || '@pgtap.example.test');
  perform tests.authenticate_as_adult(p_who);
  perform app.accept_admin_invite(tests.admin_token(v_label));
  perform tests.become_owner();
  return tests.membership_id(p_who, p_org);
end $$;

-- MFA test helpers (data-model §9). enroll_mfa: a verified gotrue factor row (every column explicit, none has a
-- default: spike S3) and then the real api_service attestation, exactly as the API would call it. The factor row
-- is dated one minute back so a check passed "now" is not older than the factor. p_kind: 'passkey' | 'totp'.
create or replace function tests.enroll_mfa(p_who text, p_kind text default 'passkey', p_session text default 'main') returns uuid
language plpgsql as $$
declare v_uid uuid := tests.uid(p_who); v_fid uuid := tests.uid(p_who || ':factor'); v_sid uuid; v_fac uuid; v_prev int;
begin
  perform tests.become_owner();
  -- A later factor of the same adult (after a reset) is a NEW gotrue factor with a new id: app.mfa_factor
  -- keeps the removed row as history and auth_factor_id is unique (data-model 002 §3.6), so the id is never reused.
  select count(*) into v_prev from app.mfa_factor f where f.adult_id = v_uid;
  if v_prev > 0 then
    v_fid := tests.uid(p_who || ':factor:' || v_prev);
    -- The whole test is one transaction, so now() is frozen: the earlier removal or reset happened "two minutes ago",
    -- before the new gotrue factor below is created (app.mfa_enrollable_factor adopts only a factor created after it).
    update app.mfa_factor set removed_at = removed_at - interval '2 minutes' where adult_id = v_uid and status = 'removed';
  end if;
  v_sid := tests._ensure_session(p_who, p_session);
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (v_fid, v_uid,
          (case when p_kind = 'totp' then 'totp' else 'webauthn' end)::auth.factor_type, 'verified'::auth.factor_status,
          now() - interval '1 minute', now() - interval '1 minute');
  perform tests.authenticate_as_role('api_service');
  begin
    v_fac := app.mfa_record_enrollment(v_uid, v_sid, v_fid, p_kind::app.mfa_kind);
  exception when others then
    perform tests.become_owner();
    raise;
  end;
  perform tests.become_owner();
  return v_fac;
end $$;

-- pass_mfa: this session passed the check at p_at, in both places the freshness rule reads (data-model §5.1):
-- gotrue's auth.mfa_amr_claims (id has no default) and our app.mfa_check. Needs an active factor.
create or replace function tests.pass_mfa(p_who text, p_session text default 'main', p_at timestamptz default now()) returns void
language plpgsql as $$
declare v_sid uuid; v_factor uuid; v_type text;
begin
  perform tests.become_owner();
  v_sid := tests._ensure_session(p_who, p_session);
  select f.id, mf.factor_type::text into v_factor, v_type
    from app.mfa_factor f join auth.mfa_factors mf on mf.id = f.auth_factor_id
   where f.adult_id = tests.uid(p_who) and f.status = 'active';
  if v_factor is null then
    raise exception 'tests.pass_mfa: % has no active factor', p_who;
  end if;
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
  values (gen_random_uuid(), v_sid, p_at, p_at, case when v_type = 'webauthn' then 'mfa/webauthn' else 'totp' end)
  on conflict (session_id, authentication_method) do update set updated_at = excluded.updated_at;
  insert into app.mfa_check (session_id, adult_id, factor_id, passed_at)
  values (v_sid, tests.uid(p_who), v_factor, p_at)
  on conflict (session_id) do update set factor_id = excluded.factor_id, passed_at = excluded.passed_at;
end $$;

-- The 002 world, on top of tests.seed_households() (see the header). Built only through ops.*, app.* and the MFA helpers.
create or replace function tests.seed_orgs() returns void
language plpgsql as $$
declare w text; v_l1 uuid; v_l2 uuid; v_o1 uuid; v_o2 uuid; v_o3 uuid; v_i int := 0;
begin
  perform tests.become_owner();
  foreach w in array array['hal','ida','jon','kim','lee','mia'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests._ensure_session('hal', 'stale');
  perform tests._ensure_session('hal', 'nocheck');

  perform tests.profile('hal', 'Hal', 'Hill',   '+14155550108');
  perform tests.profile('ida', 'Ida', 'Ito',    '+14155550109');
  perform tests.profile('jon', 'Jon', 'Jones',  '+14155550110');
  perform tests.profile('kim', 'Kim', 'Knight', '+14155550111');
  perform tests.profile('lee', 'Lee', 'Long',   '+14155550112');
  perform tests.profile('mia', 'Mia', 'Moore',  '+14155550113');

  -- structure: the operator (role 'none' as the owner)
  perform tests.become_owner();
  v_l1 := ops.create_league('HCYFL');
  v_l2 := ops.create_league('Hill Country');
  v_o1 := ops.create_org(v_l1, 'Chargers');
  v_o2 := ops.create_org(v_l1, 'Mustangs');
  v_o3 := ops.create_org(v_l2, 'Rams');

  -- hal: first admin of O1, passkey, fresh on main; his stale session's check is 7 days + 1 minute old
  perform tests.add_first_admin('Chargers', 'hal');
  perform tests.enroll_mfa('hal');
  perform tests.pass_mfa('hal');
  perform tests.pass_mfa('hal', 'stale', now() - interval '7 days' - interval '1 minute');
  -- 'nocheck': signed in, never checked

  -- ida: first admin of O3 (operator), then co-admin of O1 (hal confirms), TOTP
  perform tests.add_first_admin('Rams', 'ida');
  perform tests.add_admin('Chargers', 'hal', 'ida', 'ida_o1');
  perform tests.enroll_mfa('ida', 'totp');
  perform tests.pass_mfa('ida');

  -- dana (001 guardian): first admin of O2, passkey
  perform tests.add_first_admin('Mustangs', 'dana');
  perform tests.enroll_mfa('dana');
  perform tests.pass_mfa('dana');

  -- jon: co-admin of O2 (dana confirms), no factor yet
  perform tests.add_admin('Mustangs', 'dana', 'jon');

  -- kim: co-admin of O1, enrolled, then removed by hal (her factor and check stay)
  perform tests.add_admin('Chargers', 'hal', 'kim');
  perform tests.enroll_mfa('kim');
  perform tests.pass_mfa('kim');
  perform tests.authenticate_as_adult('hal');
  perform app.remove_admin(tests.membership_id('kim', 'Chargers'));

  -- lee, mia: pending invites (025: nobody waits for a confirmation any more)
  perform tests.make_admin_invite('Chargers', 'hal', 'lee');
  perform tests.make_admin_invite('Chargers', 'hal', 'mia');

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- The 004 world (data-model 004 §9), built only through the season commands as the named admins (fresh `main` sessions).
-- Chargers: "Fall 2026" (hal, divisions K–2nd and 3rd–4th, then archived), "Fall 2027" (ida, copying Fall 2026),
-- "Spring 2027 Flag" (hal, no divisions). Mustangs: "Fall 2027" with "8U" (dana). Rams: "Fall 2027 Cheer" with "Mini" (ida).
-- The en dash in the division names is U+2013.
create or replace function tests.seed_seasons() returns void
language plpgsql as $$
begin
  perform tests.become_owner();

  perform tests.authenticate_as_adult('hal');
  perform app.create_season(tests.org_id('Chargers'), tests.uid('season:Chargers:Fall 2026'), 'Fall 2026',
    'tackle_football', date '2026-08-04', date '2026-11-15', date '2026-09-01', null);
  perform app.add_division(tests.org_id('Chargers'), tests.uid('season:Chargers:Fall 2026'),
    tests.uid('division:Chargers:Fall 2026:K–2nd'), 'K–2nd', 'grade', 0, 2, 75);
  perform app.add_division(tests.org_id('Chargers'), tests.uid('season:Chargers:Fall 2026'),
    tests.uid('division:Chargers:Fall 2026:3rd–4th'), '3rd–4th', 'grade', 3, 4, 100);
  perform app.archive_season(tests.org_id('Chargers'), tests.uid('season:Chargers:Fall 2026'), 1);
  perform app.create_season(tests.org_id('Chargers'), tests.uid('season:Chargers:Spring 2027 Flag'), 'Spring 2027 Flag',
    'flag_football', date '2027-03-01', date '2027-05-15', date '2026-09-01', null);

  perform tests.authenticate_as_adult('ida');
  perform app.create_season(tests.org_id('Chargers'), tests.uid('season:Chargers:Fall 2027'), 'Fall 2027',
    'tackle_football', date '2027-08-03', date '2027-11-14', date '2027-09-01', tests.uid('season:Chargers:Fall 2026'));
  perform app.create_season(tests.org_id('Rams'), tests.uid('season:Rams:Fall 2027 Cheer'), 'Fall 2027 Cheer',
    'cheer', date '2027-08-01', date '2027-11-30', date '2027-09-01', null);
  perform app.add_division(tests.org_id('Rams'), tests.uid('season:Rams:Fall 2027 Cheer'),
    tests.uid('division:Rams:Fall 2027 Cheer:Mini'), 'Mini', 'age', 5, 7, null);

  perform tests.authenticate_as_adult('dana');
  perform app.create_season(tests.org_id('Mustangs'), tests.uid('season:Mustangs:Fall 2027'), 'Fall 2027',
    'tackle_football', date '2027-08-03', date '2027-11-14', date '2027-09-01', null);
  perform app.add_division(tests.org_id('Mustangs'), tests.uid('season:Mustangs:Fall 2027'),
    tests.uid('division:Mustangs:Fall 2027:8U'), '8U', 'age', 7, 8, null);

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- The 005 world (data-model 005 §9), built only through app.add_team / app.archive_team as the named admins.
-- The Fall 2027 divisions of Chargers are copies with random ids, so they are looked up by name.
create or replace function tests.seed_teams() returns void
language plpgsql as $$
begin
  perform tests.become_owner();

  perform tests.authenticate_as_adult('hal');
  perform app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', 'K–2nd'),
    tests.uid('team:Chargers:Fall 2027:K–2nd Navy'), 'K–2nd Navy');
  perform app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'),
    tests.uid('team:Chargers:Fall 2027:3rd–4th Navy'), '3rd–4th Navy');
  perform app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'),
    tests.uid('team:Chargers:Fall 2027:3rd–4th Gold'), '3rd–4th Gold');

  perform tests.authenticate_as_adult('ida');
  perform app.add_team(tests.org_id('Chargers'), tests.division_id('Chargers', 'Fall 2027', '3rd–4th'),
    tests.uid('team:Chargers:Fall 2027:3rd–4th White'), '3rd–4th White');
  perform app.archive_team(tests.org_id('Chargers'), tests.uid('team:Chargers:Fall 2027:3rd–4th White'), 1);
  perform app.add_team(tests.org_id('Rams'), tests.division_id('Rams', 'Fall 2027 Cheer', 'Mini'),
    tests.uid('team:Rams:Fall 2027 Cheer:Mini Stars'), 'Mini Stars');

  perform tests.authenticate_as_adult('dana');
  perform app.add_team(tests.org_id('Mustangs'), tests.division_id('Mustangs', 'Fall 2027', '8U'),
    tests.uid('team:Mustangs:Fall 2027:8U Navy'), '8U Navy');

  perform tests.become_owner();
  perform tests.mark();
end $$;

create or replace function tests.team_id(p_org text, p_season text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select t.id into v from app.team t join app.season s on s.id = t.season_id
    join app.organization o on o.id = t.organization_id
   where o.name = p_org and s.name = p_season and t.name = p_name order by t.created_at, t.id limit 1;
  return v;
end $$;

create or replace function tests.team_version(p_org text, p_season text, p_name text) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select t.version into v from app.team t join app.season s on s.id = t.season_id
    join app.organization o on o.id = t.organization_id
   where o.name = p_org and s.name = p_season and t.name = p_name order by t.created_at, t.id limit 1;
  return v;
end $$;

-- ===== BEGIN 006 helpers (T010 -> T022) =====
-- Owner-side lookups. p_status: 'active' (default) or 'ended'.
create or replace function tests.assignment_id(p_who text, p_org text, p_season text, p_team text, p_status text default 'active') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select a.id into v from app.team_assignment a
   where a.adult_id = tests.uid(p_who) and a.team_id = tests.team_id(p_org, p_season, p_team) and a.status::text = p_status
   order by a.created_at desc, a.id limit 1;
  return v;
end $$;

create or replace function tests.assignment_version(p_who text, p_org text, p_season text, p_team text, p_status text default 'active') returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select a.version into v from app.team_assignment a
   where a.adult_id = tests.uid(p_who) and a.team_id = tests.team_id(p_org, p_season, p_team) and a.status::text = p_status
   order by a.created_at desc, a.id limit 1;
  return v;
end $$;

-- Staff invite made by the admin p_by (fresh `main` session). p_team null for org roles. Returns the invite id (client-chosen, deterministic).
-- The invitee_name is p_label; the raw token never appears: tests.admin_token(p_label) is what the API would store.
create or replace function tests.make_staff_invite(p_org text, p_by text, p_label text, p_role text, p_team uuid, p_position text default null,
                                                   p_kind text default 'email', p_email text default null) returns uuid
language plpgsql as $$
declare v_id uuid := tests.uid('staff-invite:' || p_label);
begin
  perform tests.authenticate_as_adult(p_by);
  perform app.create_admin_invite(tests.org_id(p_org), v_id, p_label, p_kind::app.contact_kind,
    case when p_kind = 'phone' then '+1415556' || lpad((abs(hashtext(p_label)) % 10000)::text, 4, '0')
         else coalesce(p_email, lower(replace(p_label, ' ', '.')) || '@pgtap.example.test') end,
    tests.admin_token(p_label), p_role, p_team, p_position::app.team_position);
  return v_id;
end $$;

-- invite -> accept (p_who; joins at once, 025). Returns the invite id.
create or replace function tests.add_staff(p_org text, p_by text, p_who text, p_role text, p_team uuid, p_position text default null,
                                           p_label text default null) returns uuid
language plpgsql as $$
declare v_label text := coalesce(p_label, p_who); v_inv uuid;
begin
  v_inv := tests.make_staff_invite(p_org, p_by, v_label, p_role, p_team, p_position, 'email', p_who || '@pgtap.example.test');
  perform tests.authenticate_as_adult(p_who);
  perform app.accept_admin_invite(tests.admin_token(v_label));
  perform tests.become_owner();
  return v_inv;
end $$;

-- The 006 world (data-model §11): called by tests.seed_world() after tests.seed_teams(), and as a fifth stage of
-- tests.seed_world_or_diag() ('# 006 SEED FAILED (...)'). Built only through the public commands.
create or replace function tests.seed_staff() returns void
language plpgsql as $$
declare w text; v_a uuid;
begin
  perform tests.become_owner();
  foreach w in array array['luis', 'kendra', 'ray', 'cody', 'rex'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('luis',   'Luis',   'Ortega', '+14155550121');
  perform tests.profile('kendra', 'Kendra', 'Price',  '+14155550122');
  perform tests.profile('ray',    'Ray',    'Dawson', '+14155550123');
  perform tests.profile('cody',   'Cody',   'Webb',   '+14155550124');
  perform tests.profile('rex',    'Rex',    'Hale',   '+14155550125');

  perform tests.add_staff('Chargers', 'hal', 'luis',   'coach', tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'), 'head');
  perform tests.add_staff('Chargers', 'hal', 'kendra', 'coach', tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy'), 'assistant');
  perform tests.add_staff('Chargers', 'hal', 'ray',    'coach', tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), 'head');
  perform tests.add_staff('Rams',     'ida', 'ray',    'coach', tests.team_id('Rams', 'Fall 2027 Cheer', 'Mini Stars'), 'head', 'ray_rams');

  perform tests.add_staff('Mustangs', 'dana', 'cody', 'coach', tests.team_id('Mustangs', 'Fall 2027', '8U Navy'), 'assistant');
  perform tests.authenticate_as_adult('dana');
  perform app.unassign_staff(tests.org_id('Mustangs'), tests.assignment_id('cody', 'Mustangs', 'Fall 2027', '8U Navy'),
                             tests.assignment_version('cody', 'Mustangs', 'Fall 2027', '8U Navy'));

  perform tests.add_staff('Chargers', 'hal', 'rex', 'coach', tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), 'head');
  perform tests.authenticate_as_adult('hal');
  perform app.remove_staff(tests.org_id('Chargers'), tests.membership_id('rex', 'Chargers'),
                           array[tests.assignment_id('rex', 'Chargers', 'Fall 2027', 'K–2nd Navy')]);

  -- Marcus-style: ida (admin of O1 and O3) is also an assistant coach of O1 K-2nd Navy
  perform tests.authenticate_as_adult('hal');
  perform app.assign_staff(tests.org_id('Chargers'), tests.uid('seed:ida-assign'), tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'),
                           tests.uid('ida'), 'coach', 'assistant');

  -- Ashley Moore: no account, pending invite as assistant on 3rd-4th Gold
  perform tests.make_staff_invite('Chargers', 'hal', 'Ashley Moore', 'coach', tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), 'assistant');

  perform tests.become_owner();
  perform tests.mark();
end $$;
-- ===== END 006 helpers =====

create or replace function tests.seed_world() returns void
language plpgsql as $$
begin
  perform tests.seed_households();
  perform tests.seed_orgs();
  perform tests.seed_seasons();
  perform tests.seed_teams();
  perform tests.seed_staff();
end $$;

-- ===== BEGIN 007 helpers (T005) =====
-- 007 (specs/007-office-staff, research R13). NOT part of tests.seed_world(): 006's tests pin that world's counts. The new tests call
-- `select tests.seed_world_or_diag(); select tests.seed_office_or_diag();` inside their own transaction.

-- The membership of p_who in p_org with ONE role key (an adult can hold several roles in an org: Priya is registrar and coach in Chargers, so
-- tests.membership_id, which picks the admin row or the newest, cannot name the one a test means). p_status: 'active' (default), 'removed', 'left'.
create or replace function tests.role_membership_id(p_who text, p_org text, p_role text, p_status text default 'active') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select m.id into v from app.membership m
   where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id(p_org) and m.role = p_role and m.status::text = p_status
   order by m.started_at desc, m.id limit 1;
  return v;
end $$;

-- Owner-side: how many ACTIVE memberships / assignments p_who holds in p_org.
create or replace function tests.active_roles(p_who text, p_org text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select coalesce(string_agg(m.role, ',' order by m.role collate "C"), '<none>') into v from app.membership m
   where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id(p_org) and m.status = 'active';
  return v;
end $$;

-- The 007 world, on top of tests.seed_world(). Built only through the public commands, as the 006 staff are.
--   priya  Priya Natarajan  registrar of Chargers, Rams and Mustangs; also assistant (coach) of Chargers Fall 2027 K–2nd Navy. NO second-step factor.
--   tom    Tom Becker       treasurer of Chargers, Rams and Mustangs. HAS an active passkey factor; his sessions have NOT passed a check yet
--                           (tests call tests.pass_mfa('tom') where they mean "after the check").
--   Jordan Ellis            a PENDING registrar invite for Chargers (phone contact; no account, label 'Jordan Ellis').
-- Admins who confirm: hal (Chargers), ida (Rams), dana (Mustangs), each with the fresh `main` check the 002 seed gives them.
-- Invite labels (admin_invite.invitee_name, unique per invite): 'priya_reg_<Org>', 'tom_tre_<Org>', 'priya_coach'.
create or replace function tests.seed_office() returns void
language plpgsql as $$
declare o text; a text;
begin
  perform tests.become_owner();
  perform tests.make_user('priya');
  perform tests._ensure_session('priya', 'main');
  perform tests.make_user('tom');
  perform tests._ensure_session('tom', 'main');
  perform tests.profile('priya', 'Priya', 'Natarajan', '+14155550131');
  perform tests.profile('tom',   'Tom',   'Becker',    '+14155550132');

  foreach o in array array['Chargers', 'Rams', 'Mustangs'] loop
    a := case o when 'Chargers' then 'hal' when 'Rams' then 'ida' else 'dana' end;
    perform tests.add_staff(o, a, 'priya', 'registrar', null, null, 'priya_reg_' || o);
    perform tests.add_staff(o, a, 'tom',   'treasurer', null, null, 'tom_tre_' || o);
  end loop;
  perform tests.add_staff('Chargers', 'hal', 'priya', 'coach', tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy'), 'assistant', 'priya_coach');

  -- Tom's second step is set up (one factor serves every org); Priya has not set hers up
  perform tests.enroll_mfa('tom');

  perform tests.make_staff_invite('Chargers', 'hal', 'Jordan Ellis', 'registrar', null, null);

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- As seed_world_or_diag: a failing 007 seed (the role rows do not exist yet) is rolled back and reported as a TAP comment, so the file's tests
-- fail one by one for the right reason instead of the whole file aborting.
create or replace function tests.seed_office_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_office();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 007 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# office staff seeded (007)';
end $$;
-- ===== END 007 helpers =====

-- ===== BEGIN 008b helpers (T008) =====
-- 008b (specs/008b-league-admin, research R11). NOT part of tests.seed_world(): 030's pinned counts move only by the three new
-- relations. Files call `select tests.seed_world_or_diag(); select tests.seed_leagues_or_diag();`. Built only through the public commands.
-- Wimberley (standalone) pia; HCYFL (L1) carla (league-only), dana (also league admin), glenn (open invite); Hill Country (L2) otto, pia.
-- The raw league invite token never appears in tests: the hash of 'ladm:<label>' is what the API would store.
create or replace function tests.league_admin_token(p_label text) returns bytea
language sql immutable as $$ select tests.token_hash('ladm:' || p_label) $$;

-- Owner-side lookups by token label (the invite's token hash is the one key a test knows).
create or replace function tests.league_invite_id(p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from app.league_invite where token_hash = tests.league_admin_token(p_label);
  return v;
end $$;

create or replace function tests.league_invite_status(p_label text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select status::text into v from app.league_invite where token_hash = tests.league_admin_token(p_label);
  return v;
end $$;

-- p_status: 'active' (default), 'removed', 'left'. The newest row of that status.
create or replace function tests.league_membership_id(p_who text, p_league text, p_status text default 'active') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select m.id into v from app.league_membership m
   where m.adult_id = tests.uid(p_who) and m.league_id = tests.league_id(p_league) and m.status::text = p_status
   order by m.started_at desc, m.id limit 1;
  return v;
end $$;

-- Operator-made league invite (run as the owner, role 'none', which ops.* accepts as the operator). Returns the invite id.
create or replace function tests.op_league_invite(p_league text, p_label text, p_name text default null, p_kind text default 'email',
                                                   p_email text default null) returns uuid
language plpgsql as $$
begin
  perform tests.become_owner();
  return ops.create_league_admin_invite(
    tests.league_id(p_league), coalesce(p_name, p_label), p_kind::app.contact_kind,
    case when p_kind = 'phone' then '+1415557' || lpad((abs(hashtext(p_label)) % 10000)::text, 4, '0')
         else coalesce(p_email, lower(replace(p_label, ' ', '.')) || '@pgtap.example.test') end,
    tests.league_admin_token(p_label));
end $$;

-- operator invite -> accepted by p_who: a league admin at once (no confirmation). Returns the league membership id.
create or replace function tests.add_league_admin(p_league text, p_who text, p_label text default null, p_name text default null) returns uuid
language plpgsql as $$
declare v_label text := coalesce(p_label, p_who);
begin
  perform tests.op_league_invite(p_league, v_label, coalesce(p_name, v_label), 'email', p_who || '@pgtap.example.test');
  perform tests.authenticate_as_adult(p_who);
  perform app.accept_league_invite(tests.league_admin_token(v_label));
  perform tests.become_owner();
  return tests.league_membership_id(p_who, p_league);
end $$;

create or replace function tests.seed_leagues() returns void
language plpgsql as $$
declare w text;
begin
  perform tests.become_owner();
  foreach w in array array['carla', 'otto', 'pia', 'glenn'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests._ensure_session('carla', 'stale');
  perform tests.profile('carla', 'Carla', 'Mendez', '+14155550151');
  perform tests.profile('otto',  'Otto',  'Ortega', '+14155550152');
  perform tests.profile('pia',   'Pia',   'Price',  '+14155550153');
  perform tests.profile('glenn', 'Glenn', 'Hartley', '+14155550154');

  -- the standalone org and its first admin, who sets up the second step BEFORE holding any league role
  perform tests.become_owner();
  perform ops.create_org(null, 'Wimberley');
  perform tests.add_first_admin('Wimberley', 'pia');
  perform tests.enroll_mfa('pia');
  perform tests.pass_mfa('pia');

  -- carla: league-only admin of HCYFL (the league-only second step: mfa_record_enrollment must accept a league membership)
  perform tests.add_league_admin('HCYFL', 'carla', 'carla', 'Carla Mendez');
  perform tests.enroll_mfa('carla');
  perform tests.pass_mfa('carla');
  perform tests.pass_mfa('carla', 'stale', now() - interval '7 days' - interval '1 minute');

  -- otto: league-only admin of Hill Country
  perform tests.add_league_admin('Hill Country', 'otto', 'otto', 'Otto Ortega');
  perform tests.enroll_mfa('otto');
  perform tests.pass_mfa('otto');

  -- pia: also a league admin of Hill Country (her factor already exists: one factor serves every scope)
  perform tests.add_league_admin('Hill Country', 'pia', 'pia', 'Pia Price');

  -- dana: admin of Mustangs (seed_orgs), now also league admin of HCYFL
  perform tests.add_league_admin('HCYFL', 'dana', 'dana_l1', 'Dana Davis');

  -- glenn: an open invite (pending), an account, no role
  perform tests.op_league_invite('HCYFL', 'glenn', 'Glenn Hartley');

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- As seed_world_or_diag: a failing 008b seed (the schema does not exist yet) is rolled back and reported as a TAP comment, so the file's
-- tests fail one by one for the right reason instead of the whole file aborting.
create or replace function tests.seed_leagues_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_leagues();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 008b SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# leagues seeded (008b)';
end $$;

-- The I1 scenario (spec FR-015, data-model §8 076/078): pia (Wimberley admin AND Hill Country league admin) has her factor reset by a
-- Wimberley co-admin, wanda (Wanda Webb: invited by pia, confirmed by pia, her own factor, fresh `main`).
-- Needs tests.seed_leagues() first. Leaves the owner role; pia's sessions end (the reset ends them) and she has no factor.
create or replace function tests.reset_pia_by_wanda() returns void
language plpgsql as $$
begin
  perform tests.become_owner();
  perform tests.make_user('wanda');
  perform tests._ensure_session('wanda', 'main');
  perform tests.profile('wanda', 'Wanda', 'Webb', '+14155550155');
  perform tests.add_admin('Wimberley', 'pia', 'wanda');
  perform tests.enroll_mfa('wanda');
  perform tests.pass_mfa('wanda');
  perform tests.authenticate_as_adult('wanda');
  perform app.reset_admin_mfa(tests.membership_id('pia', 'Wimberley'));
  perform tests.become_owner();
end $$;
-- ===== END 008b helpers =====

-- ===== BEGIN 009 helpers (T010) =====
-- 009 (specs/009-registration, data-model §8). NOT part of tests.seed_world(): 030's pinned counts move only by the two new relations.
-- Files call `select tests.seed_world_or_diag(); select tests.seed_office_or_diag(); select tests.seed_leagues_or_diag();
-- select tests.seed_registrations_or_diag();`.

-- A rolled-back block: runs p_setup (SQL, as the owner; may hold several statements, may act as a persona), then p_check (one
-- scalar expression, usually `tests.err_as(...)`, `tests.q_as(...)` or `tests.q(...)`), returns the check's text, and then
-- ROLLS EVERYTHING BACK, so a control write that sets up a refusal check can never leak into a later check in the file
-- (008b retro: control inserts through tests.err made a persona a league admin for every later check). plpgsql variables
-- survive the sub-transaction's rollback; the GUCs (role, claims) are restored by it too.
create or replace function tests.rb(p_setup text, p_check text) returns text
language plpgsql as $$
declare v text := 'ERROR:no_result';
begin
  begin
    perform tests.become_owner();
    execute p_setup;
    perform tests.become_owner();
    execute 'select ' || p_check into v;
    raise exception 'rollback this block' using errcode = 'SMRB0';
  exception
    when sqlstate 'SMRB0' then null;
    when others then v := 'SETUP_ERROR:' || sqlstate || ':' || sqlerrm;
  end;
  perform tests.become_owner();
  return coalesce(v, '<null>');
end $$;

-- 22 base64url characters from a label (the shape of a registration code, REGISTRATION_CODE_RE); deterministic.
create or replace function tests.code(p_label text) returns text
language sql immutable as $$
  select substr(translate(encode(sha256(convert_to('sm-test-code:' || p_label, 'UTF8')), 'base64'), '+/=', '-_'), 1, 22)
$$;

-- Owner-side lookups. p_status: 'active' (default), 'withdrawn', 'removed'. The newest row of that status for the child in that org's season.
create or replace function tests.registration_id(p_child_first text, p_org text, p_season text, p_status text default 'active') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select r.id into v from app.season_registration r
   where r.child_id = tests.child_id(p_child_first) and r.season_id = tests.season_id(p_org, p_season) and r.status::text = p_status
   order by r.registered_at desc, r.id limit 1;
  return v;
end $$;

create or replace function tests.registration_version(p_child_first text, p_org text, p_season text, p_status text default 'active') returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select r.version into v from app.season_registration r where r.id = tests.registration_id(p_child_first, p_org, p_season, p_status);
  return v;
end $$;

create or replace function tests.reg_code(p_org text, p_season text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select w.code into v from app.registration_window w where w.season_id = tests.season_id(p_org, p_season);
  return v;
end $$;

create or replace function tests.window_version(p_org text, p_season text) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select w.version into v from app.registration_window w where w.season_id = tests.season_id(p_org, p_season);
  return v;
end $$;

-- The 009 world, built only through the public commands (data-model §8). Needs seed_world(), seed_office() and seed_leagues() first.
-- Every season is dated relative to today (America/Chicago): start +60 days, end +150, grades and ages as of start + 30. (The spec's
-- Fall 2027 has fixed dates; after Nov 14, 2027 its window would read `ended` and every check below would change meaning. The seasons
-- here are called 'Reg Fall'. Chargers' fixed-date Fall 2027 from seed_seasons stays untouched and has no window.)
--   Chargers (hal): 'Reg Fall' with K–2nd (0-2), 3rd–4th (3-4), 5th (5), 6th (6), window open, close date today + 30.
--   Mustangs (dana): 'Reg Fall' with 8U (age 7-8), open, no close date.     Wimberley (pia): 'Reg Fall' with 3rd–4th, open.
--   Rams (ida): 'Reg Fall' with Mini (age 5-7), NEVER opened.
-- Registrations (ids deterministic: tests.uid('reg:<label>')); notices go to the other guardians only:
--   1 alice registers C1 in Chargers 3rd–4th (grade 3)         -> bob: registration_made
--   2 bob withdraws it                                          -> alice: registration_withdrawn
--   3 alice registers C1 in Chargers again, 3rd–4th             -> bob: registration_made      (FR-018: a new row; the old one stays)
--   4 alice registers C1 in Wimberley 3rd–4th                   -> bob: registration_made
--   5 alice registers C2 in Chargers with no division (grade k) -> nobody (C2 has one guardian)
--   6 dana registers C3 in Chargers 5th (grade 5)               -> nobody (C3's other adults are pending/awaiting, not guardians)
--   7 hal removes it                                            -> dana: registration_removed
--   8 dana registers C3 in Chargers again, 5th                  -> nobody
--   9 dana registers C3 in Mustangs 8U (grade 5)                -> nobody
-- Rows afterwards: Chargers R1 C1 withdrawn, R2 C1 active (3rd–4th), R3 C2 active (none), R4 C3 removed, R5 C3 active (5th);
-- Wimberley R6 C1 active (3rd–4th); Mustangs R7 C3 active (8U). So the table rows a persona reads (any status): hal and ida 5 (R1-R5),
-- dana 3 (Mustangs R7 as admin + her child's R4, R5, R7), pia 1 (R6), alice 4 (C1: R1, R2, R6; C2: R3), bob 3 (R1, R2, R6), everyone else 0.
-- The windows: hal and ida 1 (Chargers), dana 1 (Mustangs), pia 1 (Wimberley), everyone else 0.
create or replace function tests.seed_registrations() returns void
language plpgsql as $$
declare v_start date := (now() at time zone 'America/Chicago')::date + 60;
        v_end   date := (now() at time zone 'America/Chicago')::date + 150;
        v_asof  date := (now() at time zone 'America/Chicago')::date + 90;
        v_close date := (now() at time zone 'America/Chicago')::date + 30;
        v_w text; v_ver int;
begin
  perform tests.become_owner();
  -- seasons and divisions
  perform tests.authenticate_as_adult('hal');
  perform app.create_season(tests.org_id('Chargers'), tests.uid('season:Chargers:Reg Fall'), 'Reg Fall', 'tackle_football', v_start, v_end, v_asof, null);
  perform app.add_division(tests.org_id('Chargers'), tests.uid('season:Chargers:Reg Fall'), tests.uid('division:Chargers:Reg Fall:K–2nd'), 'K–2nd', 'grade', 0, 2, 75);
  perform app.add_division(tests.org_id('Chargers'), tests.uid('season:Chargers:Reg Fall'), tests.uid('division:Chargers:Reg Fall:3rd–4th'), '3rd–4th', 'grade', 3, 4, 100);
  perform app.add_division(tests.org_id('Chargers'), tests.uid('season:Chargers:Reg Fall'), tests.uid('division:Chargers:Reg Fall:5th'), '5th', 'grade', 5, 5, 120);
  perform app.add_division(tests.org_id('Chargers'), tests.uid('season:Chargers:Reg Fall'), tests.uid('division:Chargers:Reg Fall:6th'), '6th', 'grade', 6, 6, 130);
  perform app.open_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, v_close, tests.code('Chargers'));

  perform tests.authenticate_as_adult('dana');
  perform app.create_season(tests.org_id('Mustangs'), tests.uid('season:Mustangs:Reg Fall'), 'Reg Fall', 'tackle_football', v_start, v_end, v_asof, null);
  perform app.add_division(tests.org_id('Mustangs'), tests.uid('season:Mustangs:Reg Fall'), tests.uid('division:Mustangs:Reg Fall:8U'), '8U', 'age', 7, 8, null);
  perform app.open_registration(tests.org_id('Mustangs'), tests.season_id('Mustangs', 'Reg Fall'), null, null, tests.code('Mustangs'));

  perform tests.authenticate_as_adult('pia');
  perform app.create_season(tests.org_id('Wimberley'), tests.uid('season:Wimberley:Reg Fall'), 'Reg Fall', 'tackle_football', v_start, v_end, v_asof, null);
  perform app.add_division(tests.org_id('Wimberley'), tests.uid('season:Wimberley:Reg Fall'), tests.uid('division:Wimberley:Reg Fall:3rd–4th'), '3rd–4th', 'grade', 3, 4, 100);
  perform app.open_registration(tests.org_id('Wimberley'), tests.season_id('Wimberley', 'Reg Fall'), null, null, tests.code('Wimberley'));

  perform tests.authenticate_as_adult('ida');
  perform app.create_season(tests.org_id('Rams'), tests.uid('season:Rams:Reg Fall'), 'Reg Fall', 'cheer', v_start, v_end, v_asof, null);
  perform app.add_division(tests.org_id('Rams'), tests.uid('season:Rams:Reg Fall'), tests.uid('division:Rams:Reg Fall:Mini'), 'Mini', 'age', 5, 7, null);

  -- registrations (the notice and push rows they cause are the world's: files call tests.mark() when they count notices)
  perform tests.authenticate_as_adult('alice');
  perform app.register_child(tests.uid('reg:C1:Chargers:1'), tests.code('Chargers'), tests.child_id('C1'), '3'::app.school_grade,
                             tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), 'registration.sharing.v1');
  perform tests.authenticate_as_adult('bob');
  perform app.withdraw_registration(tests.uid('reg:C1:Chargers:1'));
  perform tests.authenticate_as_adult('alice');
  perform app.register_child(tests.uid('reg:C1:Chargers:2'), tests.code('Chargers'), tests.child_id('C1'), '3'::app.school_grade,
                             tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), 'registration.sharing.v1');
  perform app.register_child(tests.uid('reg:C1:Wimberley:1'), tests.code('Wimberley'), tests.child_id('C1'), '3'::app.school_grade,
                             tests.division_id('Wimberley', 'Reg Fall', '3rd–4th'), 'registration.sharing.v1');
  perform app.register_child(tests.uid('reg:C2:Chargers:1'), tests.code('Chargers'), tests.child_id('C2'), 'k'::app.school_grade,
                             null, 'registration.sharing.v1');
  perform tests.authenticate_as_adult('dana');
  perform app.register_child(tests.uid('reg:C3:Chargers:1'), tests.code('Chargers'), tests.child_id('C3'), '5'::app.school_grade,
                             tests.division_id('Chargers', 'Reg Fall', '5th'), 'registration.sharing.v1');
  perform tests.authenticate_as_adult('hal');
  perform app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C3:Chargers:1'), 1);
  perform tests.authenticate_as_adult('dana');
  perform app.register_child(tests.uid('reg:C3:Chargers:2'), tests.code('Chargers'), tests.child_id('C3'), '5'::app.school_grade,
                             tests.division_id('Chargers', 'Reg Fall', '5th'), 'registration.sharing.v1');
  perform app.register_child(tests.uid('reg:C3:Mustangs:1'), tests.code('Mustangs'), tests.child_id('C3'), '5'::app.school_grade,
                             tests.division_id('Mustangs', 'Reg Fall', '8U'), 'registration.sharing.v1');

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- As seed_leagues_or_diag: a failing 009 seed (the commands do not exist yet) is rolled back and reported as a TAP comment, so the file's tests
-- fail one by one for the right reason instead of the whole file aborting.
create or replace function tests.seed_registrations_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_registrations();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 009 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# registrations seeded (009)';
end $$;

-- The world of the four files that need all four seeds, in one call: world, office staff, leagues, registrations.
create or replace function tests.seed_all_009() returns text
language plpgsql as $$
declare v text;
begin
  v := tests.seed_world_or_diag();
  if v like '#%FAILED%' then return v; end if;
  v := tests.seed_office_or_diag();
  if v like '#%FAILED%' then return v; end if;
  v := tests.seed_leagues_or_diag();
  if v like '#%FAILED%' then return v; end if;
  return tests.seed_registrations_or_diag();
end $$;
-- ===== END 009 helpers =====

-- ===== BEGIN 010 helpers =====
-- 010 (specs/010-rosters, data-model §8). Files call `select tests.seed_all_010();`.

-- The version of a registration (owner-side read, so a test can ask while acting as a persona).
create or replace function tests.reg_version(reg uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select r.version into v from app.season_registration r where r.id = reg;
  return v;
end $$;

-- A child of alice's (her only guardian, birth date about 9 years ago) with one registration in p_org's season, made through the
-- public commands. p_division null = "Needs a division". Returns the registration id (deterministic: tests.uid('reg:<child>:<org>')).
-- The org's registration window must be open (009's world opens Chargers, Mustangs and Wimberley).
create or replace function tests.reg_kid(p_first text, p_org text, p_division text, p_grade text,
                                         p_season text default 'Reg Fall', p_last text default 'Filler') returns uuid
language plpgsql as $$
declare v_id uuid := tests.uid('reg:' || p_first || ':' || p_org);
begin
  perform tests.authenticate_as_adult('alice');
  perform app.create_child(p_first, p_last, null, current_date - 3300, 'mother'::app.relationship);
  perform app.register_child(v_id, tests.code(p_org), tests.child_id(p_first), p_grade::app.school_grade,
                             case when p_division is null then null else tests.division_id(p_org, p_season, p_division) end,
                             'registration.sharing.v1');
  perform tests.become_owner();
  return v_id;
end $$;

-- SQL text of a team change as `select app.set_registration_team(...)`. p_ver null = the registration's version at the moment the SQL runs.
-- p_team null = take off.
create or replace function tests.set_team_sql(p_org text, p_reg uuid, p_team uuid, p_ver int default null) returns text
language sql as $$
  select format('select app.set_registration_team(tests.org_id(%L), %L::uuid, %s, %L::uuid)', p_org, p_reg,
                coalesce(p_ver::text, format('tests.reg_version(%L::uuid)', p_reg)), p_team)
$$;

-- jsonb items for add_registrations_to_team: the listed registrations at their CURRENT versions.
create or replace function tests.items(variadic p_regs uuid[]) returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('registrationId', r.id, 'expectedVersion', r.version) order by r.id), '[]'::jsonb)
    from app.season_registration r where r.id = any(p_regs)
$$;

-- SQL text of `select ... from app.add_registrations_to_team(...)` returning 'id:change' pairs, sorted.
create or replace function tests.add_sql(p_org text, p_team uuid, p_items jsonb) returns text
language sql as $$
  select format('select app.add_registrations_to_team(tests.org_id(%L), %L::uuid, %L::jsonb)', p_org, p_team, p_items::text)
$$;

-- '<n>' registrations whose current team (season_registration.team_id) disagrees with their current team_spot (data-model §2.5: the
-- column is the single source of truth and the spot is derived from it). 0 means in step. Called after every command in 084.
create or replace function tests.spot_mismatches() returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select count(*) into v
    from app.season_registration r
    full join (select x.* from app.team_spot x where x.ended_at is null) s on s.registration_id = r.id
   where r.team_id is distinct from s.team_id;
  return v;
exception when others then
  return -1;
end $$;

-- The constraint (or trigger-less SQLSTATE) that refused p_sql: 'SQLSTATE:constraint_name' ('none' when it ran).
create or replace function tests.con(p_sql text) returns text
language plpgsql as $$
declare v_c text;
begin
  execute p_sql;
  return 'none';
exception when others then
  get stacked diagnostics v_c = constraint_name;
  return sqlstate || ':' || coalesce(v_c, '');
end $$;

-- Whole years between a birth date and a date, from first principles (NOT from app.age_on): year difference, minus one when the
-- birthday has not come yet (month and day compared). A Feb 29 birthday has not "come" on Feb 28 and has on Mar 1.
create or replace function tests.years(p_dob date, p_on date) returns int
language sql immutable as $$
  select (extract(year from p_on) - extract(year from p_dob))::int
         - case when (extract(month from p_on), extract(day from p_on)) < (extract(month from p_dob), extract(day from p_dob)) then 1 else 0 end
$$;

-- The "as of" date (age_as_of) of p_org's p_season and a child's birth date, for hand-computed ages (owner-side reads).
create or replace function tests.as_of(p_org text, p_season text default 'Reg Fall') returns date
language plpgsql security definer set search_path = '' as $$
declare v date;
begin
  select s.age_as_of into v from app.season s where s.id = tests.season_id(p_org, p_season);
  return v;
end $$;

-- Short names for the world's registrations and teams (data-model §8 persona table): C1, C2, C3, C4 are the Chargers 'Reg Fall'
-- registrations of that child (C1: reg:C1:Chargers:2, the second one: the first was withdrawn), W1 is C1's Wimberley registration, M3 is
-- C3's Mustangs registration, C1w is C1's first, withdrawn Chargers registration. Teams: Navy, Gold, White, 5thNavy (Chargers 'Reg Fall'),
-- Wim (Wimberley), Reg8U (Mustangs), Navy27 (Chargers 'Fall 2027' 3rd–4th Navy, another season).
create or replace function tests.rid(p text) returns uuid
language sql stable as $$
  select tests.uid(case p when 'C1' then 'reg:C1:Chargers:2' when 'C1w' then 'reg:C1:Chargers:1' when 'C2' then 'reg:C2:Chargers:1'
                          when 'C3' then 'reg:C3:Chargers:2' when 'C4' then 'reg:C4:Chargers:1' when 'W1' then 'reg:C1:Wimberley:1'
                          when 'M3' then 'reg:C3:Mustangs:1' else 'reg:' || p || ':Chargers' end)   -- K1..: tests.reg_kid(..., 'Chargers')
$$;
create or replace function tests.tm(p text) returns uuid
language sql stable as $$
  select case p when 'Navy' then tests.team_id('Chargers', 'Reg Fall', '3rd–4th Navy') when 'Gold' then tests.team_id('Chargers', 'Reg Fall', '3rd–4th Gold')
                when 'White' then tests.team_id('Chargers', 'Reg Fall', '3rd–4th White') when '5thNavy' then tests.team_id('Chargers', 'Reg Fall', '5th Navy')
                when 'Wim' then tests.team_id('Wimberley', 'Reg Fall', '3rd–4th Wim') when 'Reg8U' then tests.team_id('Mustangs', 'Reg Fall', '8U Reg')
                when 'Navy27' then tests.team_id('Chargers', 'Fall 2027', '3rd–4th Navy') end
$$;

-- The spots of one registration as a sorted string 'team name=current|end reason', '<none>' when there are none ('<deleted>' for a team
-- that was deleted later: its ended spots keep their rows with team_id null). Sorted, because every row of one transaction shares now().
create or replace function tests.spots(p_reg uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select coalesce(string_agg(coalesce(t.name, '<deleted>') || '=' || coalesce(s.end_reason::text, 'current'), ',' order by coalesce(t.name, '<deleted>') collate "C", coalesce(s.end_reason::text, 'current') collate "C"), '<none>')
    into v from app.team_spot s left join app.team t on t.id = s.team_id where s.registration_id = p_reg;
  return v;
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

-- 'registration entries / registration notices' that exist now (every action starting 'registration', every kind starting 'registration': the
-- prefix 009's activity filters use, so a stray extra entry or notice from a 010 change is counted too).
create or replace function tests.reg_counts() returns text
language plpgsql security definer set search_path = '' as $$
declare a int; n int;
begin
  select count(*) into a from audit.entry where action like 'registration%' and action not like 'registration\_window%';
  select count(*) into n from app.notice where kind::text like 'registration%';
  return a || '/' || n;
exception when others then
  return '-1/-1';
end $$;

-- Runs p_sql as p_who and reports 'SQLSTATE/<audit entries added>/<notices added>' (registration entries and notices only; 'none' for no error).
-- A refusal must read 'SMxxx/0/0'. The counts are read immediately before and after the action under test.
create or replace function tests.run(p_who text, p_sql text) returns text
language plpgsql as $$
declare v0 text := tests.reg_counts(); v_err text; v1 text;
begin
  v_err := tests.err_as(p_who, p_sql);
  v1 := tests.reg_counts();
  return v_err || '/' || (split_part(v1, '/', 1)::int - split_part(v0, '/', 1)::int)::text || '/' || (split_part(v1, '/', 2)::int - split_part(v0, '/', 2)::int)::text;
end $$;

-- p_n items with random ids (none is a registration), expectedVersion 1: only the SIZE of the list matters (the 500-item cap).
create or replace function tests.rand_items(p_n int) returns jsonb
language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('registrationId', gen_random_uuid(), 'expectedVersion', 1)), '[]'::jsonb) from generate_series(1, p_n)
$$;

-- The 010 world, built only through the public commands, on top of seed_all_009 (data-model §8). Relative dates (009's).
--   Chargers 'Reg Fall': teams 3rd–4th Navy, 3rd–4th Gold, 3rd–4th White (empty, no coach) in 3rd–4th and 5th Navy in 5th.
--     luis head and kendra assistant of Navy; ray head and ida assistant of Gold (ida is also a Chargers admin: the Marcus persona).
--   alice adds C4 (Delta) and registers C4 in Chargers 3rd–4th, grade 4.
--   hal puts C1 (reg:C1:Chargers:2) on Navy; puts C4 on Navy, then moves C4 to Gold. C3 (5th) stays on no team; C2 stays in Needs a division.
--   pia (Wimberley): team '3rd–4th Wim'; puts C1 (reg:C1:Wimberley:1) on it.   dana (Mustangs): team '8U Reg'; puts C3 (reg:C3:Mustangs:1) on it.
-- After it (hand count, used by 084-088):
--   season_registration.team_id set on: Chargers C1 (Navy), C4 (Gold); Wimberley C1 (Wim); Mustangs C3 (8U Reg). Chargers C2 and C3 have none.
--   team_spot rows: Chargers 3 (C1 Navy current; C4 Navy ended 'moved'; C4 Gold current), Wimberley 1, Mustangs 1  = 5 rows, 4 current.
--   audit entries 'registration.team_%': put_on x4 (C1 Navy, C4 Navy, C1 Wim, C3 8U Reg), moved x1 (C4 Navy -> Gold) = 5.
--   notices 'registration_team_%': put_on to alice and bob (C1 Navy), put_on to alice (C4 Navy), moved to alice (C4), put_on to alice and bob
--     (C1 Wim) = 6. None to dana for C3 (she is the actor and C3's only active guardian), none to a coach or an admin.
create or replace function tests.seed_rosters() returns void
language plpgsql as $$
declare v_chg uuid := tests.org_id('Chargers');
        v_r1 uuid := tests.uid('reg:C1:Chargers:2');
        v_r4 uuid := tests.uid('reg:C4:Chargers:1');
begin
  perform tests.become_owner();

  perform tests.authenticate_as_adult('hal');
  perform app.add_team(v_chg, tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), tests.uid('team:Chargers:Reg Fall:3rd–4th Navy'), '3rd–4th Navy');
  perform app.add_team(v_chg, tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), tests.uid('team:Chargers:Reg Fall:3rd–4th Gold'), '3rd–4th Gold');
  perform app.add_team(v_chg, tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), tests.uid('team:Chargers:Reg Fall:3rd–4th White'), '3rd–4th White');
  perform app.add_team(v_chg, tests.division_id('Chargers', 'Reg Fall', '5th'), tests.uid('team:Chargers:Reg Fall:5th Navy'), '5th Navy');
  perform app.assign_staff(v_chg, tests.uid('seed010:luis'), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Navy'), tests.uid('luis'), 'coach', 'head');
  perform app.assign_staff(v_chg, tests.uid('seed010:kendra'), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Navy'), tests.uid('kendra'), 'coach', 'assistant');
  perform app.assign_staff(v_chg, tests.uid('seed010:ray'), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Gold'), tests.uid('ray'), 'coach', 'head');
  perform app.assign_staff(v_chg, tests.uid('seed010:ida'), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Gold'), tests.uid('ida'), 'coach', 'assistant');

  perform tests.authenticate_as_adult('alice');
  perform app.create_child('C4', 'Delta', null, current_date - 3300, 'mother'::app.relationship);
  perform app.register_child(v_r4, tests.code('Chargers'), tests.child_id('C4'), '4'::app.school_grade,
                             tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), 'registration.sharing.v1');

  perform tests.authenticate_as_adult('hal');
  perform app.set_registration_team(v_chg, v_r1, tests.reg_version(v_r1), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Navy'));
  perform app.set_registration_team(v_chg, v_r4, tests.reg_version(v_r4), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Navy'));
  perform app.set_registration_team(v_chg, v_r4, tests.reg_version(v_r4), tests.team_id('Chargers', 'Reg Fall', '3rd–4th Gold'));

  perform tests.authenticate_as_adult('pia');
  perform app.add_team(tests.org_id('Wimberley'), tests.division_id('Wimberley', 'Reg Fall', '3rd–4th'), tests.uid('team:Wimberley:Reg Fall:3rd–4th Wim'), '3rd–4th Wim');
  perform app.set_registration_team(tests.org_id('Wimberley'), tests.uid('reg:C1:Wimberley:1'), tests.reg_version(tests.uid('reg:C1:Wimberley:1')),
                                    tests.team_id('Wimberley', 'Reg Fall', '3rd–4th Wim'));

  perform tests.authenticate_as_adult('dana');
  perform app.add_team(tests.org_id('Mustangs'), tests.division_id('Mustangs', 'Reg Fall', '8U'), tests.uid('team:Mustangs:Reg Fall:8U Reg'), '8U Reg');
  perform app.set_registration_team(tests.org_id('Mustangs'), tests.uid('reg:C3:Mustangs:1'), tests.reg_version(tests.uid('reg:C3:Mustangs:1')),
                                    tests.team_id('Mustangs', 'Reg Fall', '8U Reg'));

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- As seed_registrations_or_diag: a failing 010 seed (the commands do not exist yet) is rolled back and reported as a TAP comment.
create or replace function tests.seed_rosters_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_rosters();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 010 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# rosters seeded (010)';
end $$;

-- Every file of 084-088 starts with `select tests.seed_all_010();`: the 009 world (each failing stage reported) then the 010 add-on.
create or replace function tests.seed_all_010() returns text
language plpgsql as $$
declare v text;
begin
  v := tests.seed_all_009();
  if v like '#%FAILED%' then return v; end if;
  return tests.seed_rosters_or_diag();
end $$;
-- ===== END 010 helpers =====

-- ===== BEGIN 011 helpers =====

-- The first date on or after p_from whose ISO day of week is p_isodow (1 = Monday ... 7 = Sunday).
create or replace function tests.next_dow(p_from date, p_isodow int) returns date
language sql immutable as $$ select p_from + ((p_isodow - extract(isodow from p_from)::int + 7) % 7) $$;

-- M of the header: the first Monday on or after Reg Fall's start (009's seasons start today + 60 in America/Chicago).
create or replace function tests.sch_monday() returns date
language sql stable as $$ select tests.next_dow((now() at time zone 'America/Chicago')::date + 60, 1) $$;

-- The event object of the add command (data-model §3.2 "Field object"). p_date null = no date key (a repeat). Practices carry no opponent or homeAway key.
create or replace function tests.ev(p_kind text, p_date date, p_start text, p_end text, p_arrive text, p_location text,
                                    p_opponent text default null, p_home text default null, p_notes text default null) returns jsonb
language sql immutable as $$
  select jsonb_build_object('kind', p_kind, 'startTime', p_start, 'endTime', p_end, 'arriveTime', p_arrive, 'location', p_location, 'notes', p_notes)
         || case when p_date is null then '{}'::jsonb else jsonb_build_object('date', p_date::text) end
         || case when p_kind = 'game' then jsonb_build_object('opponent', p_opponent, 'homeAway', p_home) else '{}'::jsonb end
$$;

-- The repeat object of the add command: firstDate, untilDate, weekdays (ISO, 1 = Monday).
create or replace function tests.rep(p_first date, p_until date, p_weekdays int[]) returns jsonb
language sql immutable as $$
  select jsonb_build_object('firstDate', p_first::text, 'untilDate', p_until::text, 'weekdays', to_jsonb(p_weekdays))
$$;

-- Owner-side lookups. p_team is a tests.tm label ('Navy', 'Gold', 'Wim', 'Reg8U', 'White', ...). The nth event of the team by date, start, id
-- (a past event made by tests.past_event comes first). In the 011 world Navy is P1, P2, game, P3, P4 (header).
create or replace function tests.event_id(p_team text, p_n int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select e.id into v from app.team_event e where e.team_id = tests.tm(p_team) order by e.event_date, e.start_time, e.id offset greatest(p_n, 1) - 1 limit 1;
  return v;
end $$;

-- The team's first game, and its nth practice (by date). Stable names for files that must not depend on where a game falls in the order.
create or replace function tests.game_id(p_team text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select e.id into v from app.team_event e where e.team_id = tests.tm(p_team) and e.kind = 'game' order by e.event_date, e.start_time, e.id limit 1;
  return v;
end $$;
create or replace function tests.practice_id(p_team text, p_n int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select e.id into v from app.team_event e where e.team_id = tests.tm(p_team) and e.kind = 'practice' order by e.event_date, e.start_time, e.id offset greatest(p_n, 1) - 1 limit 1;
  return v;
end $$;

create or replace function tests.event_version(p_event uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select e.version into v from app.team_event e where e.id = p_event;
  return v;
end $$;

-- An ENDED event on a Chargers team (hal is its author), inserted as the owner WITH its audit entry in the same transaction (the deferred
-- require-audit trigger fires under tests.deferred_err). The 009 world's seasons start 60 days ahead and the trigger refuses a date outside the
-- season, so the season's start date is pulled back to cover the date. The event is two days ago, 17:00-18:00 (never crosses midnight or a clock
-- change) and ended well over 24 hours ago. p_cancelled makes it a cancelled (weather) one. Call it as the owner, inside tests.rb for a control.
create or replace function tests.past_event(p_team text default 'Navy', p_cancelled boolean default false, p_days_ago int default 2) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t app.team; v_id uuid := gen_random_uuid(); v_hal uuid := tests.uid('hal');
        v_date date := (now() at time zone 'America/Chicago')::date - greatest(p_days_ago, 2);
begin
  select * into t from app.team x where x.id = tests.tm(p_team);
  update app.season s set start_date = least(s.start_date, v_date) where s.id = t.season_id;
  insert into audit.entry (actor_kind, actor_adult_id, actor_display_name, action, organization_ids, season_id, division_id, team_id, team_event_ids, before, after)
  values ('adult', v_hal, 'Hal Hill', 'team_event.added', array[t.organization_id], t.season_id, t.division_id, t.id, array[v_id], null,
          jsonb_build_object('count', 1, 'kind', 'practice'));
  insert into app.team_event (id, organization_id, season_id, team_id, add_id, kind, event_date, start_time, end_time, location,
                              created_by_adult_id, updated_by_adult_id, cancelled_at, cancelled_by_adult_id, cancel_reason)
  values (v_id, t.organization_id, t.season_id, t.id, v_id, 'practice', v_date, '17:00', '18:00', 'Past Field', v_hal, v_hal,
          case when p_cancelled then now() end, case when p_cancelled then v_hal end,
          case when p_cancelled then 'weather'::app.event_cancel_reason end);
  return v_id;
end $$;

-- A practice (or game) on a Chargers team that starts p_hours from now, added by hal through the real command ('org'), so a change, cancel or
-- delete of it is urgent (starts within 24 hours). The start is clamped to 23:00 and out of the 02:00-02:59 hour so the event never crosses midnight
-- or lands in a clock-change gap. The season's start is pulled back to cover the date (as past_event). Call it as the owner (inside tests.rb for a
-- control); it returns to the owner. Returns the event id (a single add's event id is its add id).
create or replace function tests.near_event(p_team text default 'Navy', p_hours int default 3, p_kind text default 'practice') returns uuid
language plpgsql as $$
declare t app.team; v_id uuid := gen_random_uuid(); v_at timestamp := (now() at time zone 'America/Chicago') + make_interval(hours => p_hours);
        v_date date; v_start time;
begin
  perform tests.become_owner();
  v_date := v_at::date;
  v_start := least(date_trunc('minute', v_at)::time, time '23:00');
  if v_start >= time '02:00' and v_start < time '03:00' then v_start := time '03:00'; end if;
  select * into t from app.team x where x.id = tests.tm(p_team);
  update app.season s set start_date = least(s.start_date, v_date) where s.id = t.season_id;
  perform tests.authenticate_as_adult('hal');
  perform app.add_team_events(t.organization_id, t.id, 'org', v_id,
    tests.ev(p_kind, v_date, to_char(v_start, 'HH24:MI'), to_char(v_start + interval '30 minutes', 'HH24:MI'), null, 'Near Field',
             case when p_kind = 'game' then 'Near Opp' end, case when p_kind = 'game' then 'home' end), null);
  perform tests.become_owner();
  return v_id;
end $$;

-- SQL texts of the four commands (for tests.err_as / tests.q_as / tests.rb / tests.audit_delta_as). p_org is the org NAME, p_team a tests.tm label,
-- p_as 'org' or 'coach'. p_ver null = the event's version at the moment the SQL runs (a current-version call).
create or replace function tests.sql_add(p_org text, p_team text, p_as text, p_add_id uuid, p_event jsonb, p_repeat jsonb default null) returns text
language sql as $$
  select format('select * from app.add_team_events(tests.org_id(%L), tests.tm(%L), %L::app.schedule_actor, %L::uuid, %L::jsonb, %L::jsonb)',
                p_org, p_team, p_as, p_add_id, p_event::text, p_repeat::text)
$$;
create or replace function tests.sql_change(p_org text, p_event uuid, p_as text, p_patch jsonb, p_ver int default null) returns text
language sql as $$
  select format('select app.change_team_event(tests.org_id(%L), %L::uuid, %L::app.schedule_actor, %s, %L::jsonb)', p_org, p_event, p_as,
                coalesce(p_ver::text, format('tests.event_version(%L::uuid)', p_event)), p_patch::text)
$$;
create or replace function tests.sql_cancel(p_org text, p_event uuid, p_as text, p_reason text, p_text text default null, p_ver int default null) returns text
language sql as $$
  select format('select app.cancel_team_event(tests.org_id(%L), %L::uuid, %L::app.schedule_actor, %s, %L::app.event_cancel_reason, %L)', p_org, p_event, p_as,
                coalesce(p_ver::text, format('tests.event_version(%L::uuid)', p_event)), p_reason, p_text)
$$;
create or replace function tests.sql_delete(p_org text, p_event uuid, p_as text, p_ver int default null) returns text
language sql as $$
  select format('select app.delete_team_event(tests.org_id(%L), %L::uuid, %L::app.schedule_actor, %s)', p_org, p_event, p_as,
                coalesce(p_ver::text, format('tests.event_version(%L::uuid)', p_event)))
$$;

-- 'recipient:kind' of the schedule notices made since tests.mark(), sorted ('<none>' when there are none). Both kind families.
create or replace function tests.new_sched() returns text
language sql as $$
  select tests.qrows($q$select recipient || ':' || kind from tests.new_notices() where kind like '%schedule\_event\_%'$q$)
$$;

-- An owner-side INSERT statement (text) for one app.team_event row of p_team's season, valid by default (a practice 14 days into the season,
-- 18:00-19:30), with p_over's keys (column names) overriding. For the invariants file: control writes run inside tests.rb. The derived instants are
-- left to the trigger. Hal is the author.
create or replace function tests.raw_event(p_team text, p_over jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare t app.team; v_base jsonb; v_hal uuid := tests.uid('hal');
begin
  select * into t from app.team x where x.id = tests.tm(p_team);
  v_base := jsonb_build_object('id', gen_random_uuid(), 'organization_id', t.organization_id, 'season_id', t.season_id, 'team_id', t.id,
    'add_id', gen_random_uuid(), 'kind', 'practice', 'event_date', (select s.start_date + 14 from app.season s where s.id = t.season_id)::text,
    'start_time', '18:00', 'end_time', '19:30', 'arrive_time', null, 'location', 'Raw Field', 'opponent', null, 'home_away', null, 'notes', null,
    'starts_at', now(), 'ends_at', now(), 'cancelled_at', null, 'cancelled_by_adult_id', null, 'cancel_reason', null, 'cancel_reason_text', null,
    'last_change_at', null, 'last_change_was', null, 'created_by_adult_id', v_hal, 'created_at', now(), 'updated_by_adult_id', v_hal,
    'updated_at', now(), 'version', 1);
  return format('insert into app.team_event select * from jsonb_populate_record(null::app.team_event, %L::jsonb)', (v_base || p_over)::text);
end $$;

-- The 011 world on top of seed_rosters() (see the header). Built only through the public commands, as hal / luis / pia / dana.
create or replace function tests.seed_schedules() returns void
language plpgsql as $$
declare v_chg uuid := tests.org_id('Chargers'); v_m date := tests.sch_monday(); v_gold uuid; v_p2 uuid;
begin
  perform tests.become_owner();

  perform tests.authenticate_as_adult('hal');
  perform app.add_team_events(v_chg, tests.tm('Navy'), 'org', tests.uid('seed011:navy-game'),
    tests.ev('game', v_m + 5, '09:00', '10:30', '08:15', 'Champion HS Stadium', 'Helotes Hawks', 'home'), null);
  perform app.add_team_events(v_chg, tests.tm('Navy'), 'org', tests.uid('seed011:navy-practices'),
    tests.ev('practice', null, '18:00', '19:30', null, 'Boerne City Park, Field 3'), tests.rep(v_m + 1, v_m + 10, array[2, 4]));
  perform app.add_team_events(v_chg, tests.tm('Gold'), 'org', tests.uid('seed011:gold-game'),
    tests.ev('game', v_m + 5, '10:00', '11:30', null, 'Tivy HS, Field 2', 'Kerrville Knights', 'away'), null);
  v_gold := tests.uid('seed011:gold-game');
  perform app.change_team_event(v_chg, v_gold, 'org', tests.event_version(v_gold), jsonb_build_object('startTime', '11:00'));

  perform tests.authenticate_as_adult('luis');
  v_p2 := tests.event_id('Navy', 2);
  perform app.cancel_team_event(v_chg, v_p2, 'coach', tests.event_version(v_p2), 'lightning', null);

  perform tests.authenticate_as_adult('pia');
  perform app.add_team_events(tests.org_id('Wimberley'), tests.tm('Wim'), 'org', tests.uid('seed011:wim-practice'),
    tests.ev('practice', v_m + 1, '18:00', '19:30', null, 'Wimberley Park'), null);

  perform tests.authenticate_as_adult('dana');
  perform app.add_team_events(tests.org_id('Mustangs'), tests.tm('Reg8U'), 'org', tests.uid('seed011:reg8u-practice'),
    tests.ev('practice', v_m + 1, '18:00', '19:30', null, 'Mustang Field'), null);

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- As seed_rosters_or_diag: a failing 011 seed (the commands do not exist yet) is rolled back and reported as a TAP comment, so the file's tests
-- fail one by one for the right reason instead of the whole file aborting.
create or replace function tests.seed_schedules_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_schedules();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 011 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# schedules seeded (011)';
end $$;

-- Every file of 089-094 starts with `select tests.seed_all_011();`: the 010 world (each failing stage reported) then the 011 add-on.
create or replace function tests.seed_all_011() returns text
language plpgsql as $$
declare v text;
begin
  v := tests.seed_all_010();
  if v like '#%FAILED%' then return v; end if;
  return tests.seed_schedules_or_diag();
end $$;
-- ===== END 011 helpers =====

-- ===== 012 helpers: header =====
-- Load order inside a test file: `select tests.seed_all_012();` (the 011 world, then seed_chat). Files that only need the world before chat
-- call `select tests.seed_all_011();`. The 012 world is built ONLY through the public commands (data-model 012 §8).
-- One property of that is load-bearing for every test of "unread": a pgTAP file runs in ONE transaction, so `now()` is the same instant for
-- every post, assignment, guardianship and spot. A post counts as unread only when `created_at > joined_at` (gate Q6), so in the pure world
-- nothing is unread for anyone. The tests that count unread call tests.chat_age_paths() (joins moved three days back) and
-- tests.chat_later(post) (a post after a later join) as the owner, inside tests.rb blocks.
-- Hand counts of the world (used by 096-100; Reg Fall teams are the ones with children, Fall 2027 teams have coaches only):
--   Navy = Chargers 'Reg Fall' 3rd-4th Navy: head luis, assistant kendra, C1 (guardians alice, bob). Gold: head ray, assistant ida, C4 (alice).
--   Wim = Wimberley 3rd-4th Wim: C1 (alice, bob); admin pia (not a member). Reg8U = Mustangs 8U Reg: C3 (dana); dana is also a Mustangs admin.
--   Posts (seq order) in Navy: L1 luis; A1 alice (quotes L1); K1 kendra (mentions luis); A2 alice (REMOVED by luis, head coach);
--     A3 alice (EDITED once); H1 hal (an admin, not a member: place org_moderator, tag Admin) = 6 posts, 1 removed, 1 edited.
--   Gold: G1 ray. Wim: W1 pia (org_moderator). Reg8U: D1 dana (family: the member place wins over her admin role).
--   Reactions on L1: bob thumbs_up, bob heart, kendra thumbs_up. Mentions: K1 -> luis. luis muted Navy.
--   Report: bob reported K1 (reporter_place family); notices admin_chat_post_reported to hal and ida (minus the reporter bob and the sender kendra).
--   chat_room rows 4; chat_post 9; chat_post_history 2; chat_mention 1; chat_reaction 3; chat_room_state 7; chat_report 1; chat_viewer 0.

-- ===== BEGIN 012 helpers =====

-- Team ids by label. 'Navy', 'Gold', 'White', 'Wim', 'Reg8U', 'Navy27' are 010's (tests.tm); the rest are 006's Fall 2027 teams.
create or replace function tests.chat_team(p_label text) returns uuid
language sql stable as $$
  select case p_label
    when 'Navy' then tests.tm('Navy') when 'Gold' then tests.tm('Gold') when 'White' then tests.tm('White')
    when 'Wim' then tests.tm('Wim') when 'Reg8U' then tests.tm('Reg8U') when 'Navy27' then tests.tm('Navy27')
    when 'Gold27' then tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold')
    when 'K2Navy27' then tests.team_id('Chargers', 'Fall 2027', 'K–2nd Navy')
    when 'White27' then tests.team_id('Chargers', 'Fall 2027', '3rd–4th White')        -- archived team
    when 'Stars' then tests.team_id('Rams', 'Fall 2027 Cheer', 'Mini Stars')
    when 'Mustang27' then tests.team_id('Mustangs', 'Fall 2027', '8U Navy')
  end
$$;


-- The n-th post (1-based, by seq) of a room, or null. Owner-side read, so a test can ask while acting as a persona.
create or replace function tests.chat_post(p_team text, p_n int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select p.id into v from app.chat_post p where p.team_id = tests.chat_team(p_team) order by p.seq offset p_n - 1 limit 1;
  return v;
exception when others then
  return null;
end $$;

-- The id tests.chat_send gives a post (deterministic from room label, sender and text), so a check can name a post it sent in the same rolled-back block.
create or replace function tests.chat_id(p_team text, p_persona text, p_body text) returns uuid
language sql immutable as $$ select tests.uid('chat:' || p_team || ':' || p_persona || ':' || md5(p_body)) $$;

-- Sends as p_persona through app.send_chat_post and returns the post id (deterministic from room, sender and text, so a replay is the same id).
-- p_mentions null = none. Leaves the session as the owner.
create or replace function tests.chat_send(p_persona text, p_team text, p_body text, p_quote uuid default null, p_mentions uuid[] default null) returns uuid
language plpgsql as $$
declare v_id uuid := tests.chat_id(p_team, p_persona, p_body);
begin
  perform tests.authenticate_as_adult(p_persona);
  perform app.send_chat_post(tests.chat_team(p_team), v_id, p_body, p_quote, coalesce(p_mentions, '{}'::uuid[]));
  perform tests.become_owner();
  return v_id;
end $$;

-- The organization id of a team label, and the seq of a post (owner-side reads, so a persona's command can name them).
create or replace function tests.chat_org(p_team text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select t.organization_id into v from app.team t where t.id = tests.chat_team(p_team);
  return v;
end $$;
create or replace function tests.chat_seq(p_post uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  select p.seq into v from app.chat_post p where p.id = p_post;
  return v;
exception when others then
  return null;
end $$;

-- The 1-based place of a post in its room by seq (owner-side read; null when unknown).
create or replace function tests.chat_idx(p_post uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  select count(*) into v from app.chat_post p where p.team_id = (select x.team_id from app.chat_post x where x.id = p_post) and p.seq <= (select x.seq from app.chat_post x where x.id = p_post);
  return nullif(v, 0);
exception when others then
  return null;
end $$;

-- Opens the room as p_persona (one viewer id per persona and room): presence for push suppression (research R5). Leaves the owner.
create or replace function tests.set_viewer(p_persona text, p_team text) returns void
language plpgsql as $$
begin
  perform tests.authenticate_as_adult(p_persona);
  perform app.chat_watch(tests.chat_team(p_team), tests.uid('viewer:' || p_persona || ':' || p_team));
  perform tests.become_owner();
end $$;

-- Owner-side clock edits, for the tests that need time to pass inside one transaction. `session_replication_role = replica` skips user triggers
-- (chat_post_guard refuses created_at changes; the audit-coverage trigger) for the statement only; the CHECKs still apply (quickstart step 8).
create or replace function tests.chat_set_created_at(p_post uuid, p_at timestamptz) returns void
language plpgsql as $$
begin
  perform tests.become_owner();
  execute 'set local session_replication_role = replica';
  update app.chat_post set created_at = p_at where id = p_post;
  execute 'set local session_replication_role = origin';
end $$;

-- A post that was sent after every join of the world (and after earlier posts): created_at = now() + p_by.
create or replace function tests.chat_later(p_post uuid, p_by interval default interval '1 minute') returns void
language plpgsql as $$
begin
  perform tests.chat_set_created_at(p_post, now() + p_by);
end $$;

-- Moves the start of every membership, assignment, guardianship and team spot back p_by (default three days), so posts sent "now" count as after the join.
-- Rows added AFTER this call start at now(): the posts that exist then are "before they joined" (gate Q6).
create or replace function tests.chat_age_paths(p_by interval default interval '3 days') returns void
language plpgsql as $$
begin
  perform tests.become_owner();
  execute 'set local session_replication_role = replica';
  update app.membership set started_at = started_at - p_by;
  update app.team_assignment set created_at = created_at - p_by;
  update app.guardianship set started_at = started_at - p_by;
  update app.team_spot set started_at = started_at - p_by;
  execute 'set local session_replication_role = origin';
end $$;

-- Chat push rows since tests.mark(): recipient test identifier, status, and the post's text (null when removed). Not tests.new_outbox(): that one
-- inner-joins notice, so chat rows are invisible to it (pin P24).
create or replace function tests.new_chat_outbox()
returns table (recipient text, status text, chat_post_id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    select u.raw_user_meta_data ->> 'test_identifier', o.status::text, o.chat_post_id
      from app.push_outbox o
      join app.push_registration r on r.id = o.push_registration_id
      join auth.users u on u.id = r.adult_id
     where o.chat_post_id is not null and o.id not in (select s.id from tests.seen_outbox s);
end $$;

-- 'recipient:status' of the new chat rows of one post, sorted.
create or replace function tests.chat_outbox_of(p_post uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select coalesce(string_agg(u.raw_user_meta_data ->> 'test_identifier' || ':' || o.status::text, ',' order by u.raw_user_meta_data ->> 'test_identifier', o.status::text), '<none>')
    into v
    from app.push_outbox o
    join app.push_registration r on r.id = o.push_registration_id
    join auth.users u on u.id = r.adult_id
   where o.chat_post_id = p_post and o.id not in (select s.id from tests.seen_outbox s);
  return v;
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

-- A phone for p_who on the given consent wording: register_push (no consent in the call) then record_consent_for. Leaves the owner.
-- p_purpose: guardian_notices | staff_notices | admin_notices. A guardian's consent goes through record_consent (app.record_consent_for is for staff/admin).
create or replace function tests.chat_phone(p_who text, p_purpose text, p_version text, p_granted boolean default true) returns void
language plpgsql as $$
begin
  perform tests.authenticate_as_adult(p_who);
  perform app.register_push(tests.installation(p_who), tests.push_token(p_who), 'ios'::app.push_platform, null);
  if p_purpose = 'guardian_notices' then
    perform app.record_consent(tests.installation(p_who), p_granted, p_version);
  else
    perform app.record_consent_for(tests.installation(p_who), p_purpose::app.consent_purpose, p_granted, p_version);
  end if;
  perform tests.become_owner();
end $$;

-- The 012 world, on top of seed_all_011 (see the header for the cast). Public commands only; ends with tests.mark().
create or replace function tests.seed_chat() returns void
language plpgsql as $$
declare l1 uuid; a1 uuid; k1 uuid; a2 uuid; a3 uuid; h1 uuid; v_navy uuid := tests.chat_team('Navy');
begin
  perform tests.become_owner();

  l1 := tests.chat_send('luis', 'Navy', 'Thursday''s practice moves to Field 4 — Field 3 is being reseeded.');
  a1 := tests.chat_send('alice', 'Navy', 'Got it, thank you!', l1);
  perform tests.authenticate_as_adult('bob');
  perform app.set_chat_reaction(l1, 'thumbs_up'::app.chat_emoji, true);
  perform app.set_chat_reaction(l1, 'heart'::app.chat_emoji, true);
  perform tests.authenticate_as_adult('kendra');
  perform app.set_chat_reaction(l1, 'thumbs_up'::app.chat_emoji, true);
  k1 := tests.chat_send('kendra', 'Navy', '@Luis Ortega can you confirm the new field with the other coach?', null, array[tests.uid('luis')]);
  perform tests.authenticate_as_adult('luis');
  perform app.set_chat_mute(v_navy, true);

  a2 := tests.chat_send('alice', 'Navy', 'Can anyone carpool on Thursday? Call me at 210-555-0142.');
  a3 := tests.chat_send('alice', 'Navy', 'Practice is at 5 on Thursday');
  perform tests.authenticate_as_adult('alice');
  perform app.edit_chat_post(a3, 1, 'Practice is at 5:30 on Thursday', '{}'::uuid[]);
  h1 := tests.chat_send('hal', 'Navy', 'Welcome, families. Please keep the chat friendly.');

  perform tests.authenticate_as_adult('bob');
  perform app.report_chat_post(tests.uid('seed012:report'), k1, 'Not appropriate for this chat');
  perform tests.authenticate_as_adult('luis');
  perform app.remove_chat_post(a2, null);

  perform tests.chat_send('ray', 'Gold', 'Gold practice is at 6 PM.');
  perform tests.chat_send('pia', 'Wim', 'Welcome to the 3rd–4th Wim chat.');
  perform tests.chat_send('dana', 'Reg8U', 'Reg 8U: please bring a water bottle.');

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- As seed_schedules_or_diag: a failing 012 seed (the commands do not exist yet) is rolled back and reported as a TAP comment, so the file's tests
-- fail one by one for the right reason instead of the whole file aborting.
create or replace function tests.seed_chat_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_chat();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 012 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# chat seeded (012)';
end $$;

-- Every file of 095-100 starts with `select tests.seed_all_012();`: the 011 world (each failing stage reported) then the 012 add-on.
create or replace function tests.seed_all_012() returns text
language plpgsql as $$
declare v text;
begin
  v := tests.seed_all_011();
  if v like '#%FAILED%' then return v; end if;
  return tests.seed_chat_or_diag();
end $$;

-- ===== END 012 helpers =====

-- ===== BEGIN 013 helpers (PART A) =====

-- The 009 registrations by their data-model §8 labels R1..R7 (and R8 = C4's Chargers registration, which exists only from the 010 world on).
--   R1 C1 Chargers withdrawn   R2 C1 Chargers active (3rd-4th)   R3 C2 Chargers active (no division)   R4 C3 Chargers removed
--   R5 C3 Chargers active (5th)   R6 C1 Wimberley active   R7 C3 Mustangs active   R8 C4 Chargers active (3rd-4th; 010 world)
create or replace function tests.fee_reg(p text) returns uuid
language sql immutable as $$
  select tests.uid(case p when 'R1' then 'reg:C1:Chargers:1' when 'R2' then 'reg:C1:Chargers:2' when 'R3' then 'reg:C2:Chargers:1'
                          when 'R4' then 'reg:C3:Chargers:1' when 'R5' then 'reg:C3:Chargers:2' when 'R6' then 'reg:C1:Wimberley:1'
                          when 'R7' then 'reg:C3:Mustangs:1' when 'R8' then 'reg:C4:Chargers:1' end)
$$;

-- 'a, b' -> a null-safe text expression "coalesce(a::text,'~') || sep || coalesce(b::text,'~')" for building SQL (null prints as ~).
create or replace function tests.fee_cols(p_cols text, p_sep text default '|') returns text
language sql immutable as $$
  select string_agg(format('coalesce((%s)::text, ''~'')', btrim(c)), format(' || %L || ', p_sep))
    from unnest(string_to_array(p_cols, ',')) c
$$;

-- The season_fee row of the org's 'Reg Fall' season, one column as text ('<none>' without a row). Owner-side read.
create or replace function tests.fee_row(p_org text, p_col text default 'amount_cents') returns text
language plpgsql security definer set search_path = '' as $$
declare v text; n int;
begin
  execute format('select count(*), max(%s::text) from app.season_fee where season_id = tests.season_id(%L, ''Reg Fall'')', p_col, p_org) into n, v;
  if n = 0 then return '<none>'; end if;
  return coalesce(v, '~');
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

-- One registration's fee state through the internal core: p_cols = a comma list of season_fee_states columns, printed with '|' (null = ~).
-- '<none>' when the core returns no row for it. 'ERROR:<sqlstate>' while the function does not exist.
create or replace function tests.fee_state(p_reg uuid, p_cols text default 'status') returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  execute format('select %s from app.season_fee_states((select season_id from app.season_registration where id = %L)) where registration_id = %L',
                 tests.fee_cols(p_cols), p_reg, p_reg) into v;
  return coalesce(v, '<none>');
exception when others then
  return 'ERROR:' || sqlstate;
end $$;

-- A card payment row, inserted as the owner (what a Stripe event would have stored). Returns its id (tests.uid('card:<label>')).
-- Org and season come from the registration; the account is the org's stored account, or 'acct_testunconnected'. The PaymentIntent id is
-- 'pi_' || the label's letters and digits. p_refunded > 0 stores one succeeded refund (id 're_...', at p_refund_at).
-- p_at is the charge time (succeeded_at); fixed instants, so org-local dates read the same at any hour of the day.
create or replace function tests.fee_card(p_label text, p_reg uuid, p_amount int, p_status text default 'succeeded', p_refunded int default 0,
                                          p_at timestamptz default '2026-12-02 17:04:11+00', p_by text default 'alice',
                                          p_refund_at timestamptz default '2026-12-05 15:00:00+00') returns uuid
language plpgsql security definer set search_path = '' as $$
declare r app.season_registration; v_id uuid := tests.uid('card:' || p_label); v_clean text := regexp_replace(p_label, '[^A-Za-z0-9]', '', 'g');
begin
  select * into r from app.season_registration where id = p_reg;
  insert into app.card_payment (id, organization_id, season_id, registration_id, stripe_account_id, stripe_payment_intent_id, amount_cents,
                                status, amount_refunded_cents, refunds, succeeded_at, started_by_adult_id, stripe_synced_at)
  values (v_id, r.organization_id, r.season_id, r.id,
          coalesce((select a.stripe_account_id from app.org_stripe_account a where a.organization_id = r.organization_id), 'acct_testunconnected'),
          'pi_' || v_clean, p_amount, p_status, p_refunded,
          case when p_refunded > 0 then jsonb_build_array(jsonb_build_object('id', 're_' || v_clean, 'amountCents', p_refunded,
                 'at', to_char(p_refund_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))) else '[]'::jsonb end,
          case when p_status = 'succeeded' then p_at end, tests.uid(p_by), now());
  return v_id;
end $$;

-- A standing (or any) org mark inserted as the owner, by hal. p_amount null = the season's current fee (null when it has none).
create or replace function tests.fee_mark_row(p_reg uuid, p_method text default 'cash', p_note text default null, p_amount int default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r app.season_registration; v_id uuid := gen_random_uuid();
begin
  select * into r from app.season_registration where id = p_reg;
  insert into app.fee_mark (id, organization_id, season_id, registration_id, method, note, amount_cents, marked_by_adult_id)
  values (v_id, r.organization_id, r.season_id, r.id, p_method, p_note,
          coalesce(p_amount, (select f.amount_cents from app.season_fee f where f.season_id = r.season_id)), tests.uid('hal'));
  return v_id;
end $$;

-- Undo the standing mark of a registration as the owner (by p_by), as undo_fee_mark would.
create or replace function tests.fee_undo_row(p_reg uuid, p_by text default 'hal') returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.fee_mark set undone_by_adult_id = tests.uid(p_by), undone_at = now() where registration_id = p_reg and undone_at is null;
end $$;

-- The audit entry a Stripe event writes for a card payment row (data-model §2.4: system actor "Stripe", child_id null). p_kind is
-- 'fee.card_paid' or 'fee.card_refunded'. Used by the seed ("audit rows as the commands would write", like tests.past_event).
create or replace function tests.fee_audit_card(p_card uuid, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c app.card_payment; r app.season_registration; ch app.child; v_season text; v_div text; v_names jsonb;
begin
  select * into c from app.card_payment where id = p_card;
  select * into r from app.season_registration where id = c.registration_id;
  select * into ch from app.child where id = r.child_id;
  select s.name into v_season from app.season s where s.id = r.season_id;
  select d.name into v_div from app.division d where d.id = r.division_id;
  v_names := jsonb_build_object('childFirstName', ch.first_name, 'childLastName', ch.last_name, 'seasonName', v_season, 'divisionName', v_div);
  if p_kind = 'fee.card_paid' then
    return app.write_fee_audit('fee.card_paid', 'system', null, r.organization_id, r.season_id, r.division_id,
      jsonb_build_object('status', 'requires_payment_method'),
      jsonb_build_object('registrationId', r.id, 'paymentIntentId', c.stripe_payment_intent_id, 'amountCents', c.amount_cents) || v_names);
  end if;
  return app.write_fee_audit('fee.card_refunded', 'system', null, r.organization_id, r.season_id, r.division_id,
    jsonb_build_object('amountRefundedCents', 0),
    jsonb_build_object('registrationId', r.id, 'paymentIntentId', c.stripe_payment_intent_id, 'amountRefundedCents', c.amount_refunded_cents,
                       'amountCents', c.amount_cents) || v_names);
end $$;

-- SQL texts of the commands (for tests.err_as / tests.q_as / tests.rb / tests.audit_delta_as). p_org is the org NAME; the season is its 'Reg Fall'.
-- p_ver and p_amount are SQL text ('null', '1', '15000').
create or replace function tests.fee_sql_set(p_org text, p_ver text, p_amount text) returns text language sql as $$
  select format('select app.set_season_fee(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), %s, %s)', p_org, p_org, p_ver, p_amount) $$;
create or replace function tests.fee_sql_connect(p_org text, p_account text) returns text language sql as $$
  select format('select app.record_org_stripe_account(tests.org_id(%L), %L)', p_org, p_account) $$;
create or replace function tests.fee_sql_mark(p_org text, p_reg uuid, p_method text default 'cash', p_note text default null) returns text language sql as $$
  select format('select app.mark_fee_paid(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), %L::uuid, %L, %L)', p_org, p_org, p_reg, p_method, p_note) $$;
create or replace function tests.fee_sql_undo(p_org text, p_reg uuid) returns text language sql as $$
  select format('select app.undo_fee_mark(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), %L::uuid)', p_org, p_org, p_reg) $$;
-- begin_card_payment: a row, printed as the listed columns joined by '/' (null = ~). Columns: outcome, amount_cents, stripe_account_id,
-- stripe_payment_intent_id, description, org_name.
create or replace function tests.fee_sql_begin(p_attempt text, p_child text, p_reg uuid, p_cols text default 'outcome') returns text language sql as $$
  select format('select %s from app.begin_card_payment(tests.uid(%L), tests.child_id(%L), %L::uuid)', tests.fee_cols(p_cols, '/'), 'attempt:' || p_attempt, p_child, p_reg) $$;
create or replace function tests.fee_sql_record(p_attempt text, p_reg uuid, p_account text, p_pi text, p_amount text) returns text language sql as $$
  select format('select app.record_card_payment(tests.uid(%L), %L::uuid, %L, %L, %s)', 'attempt:' || p_attempt, p_reg, p_account, p_pi, p_amount) $$;

-- The 013 world (data-model §7) on top of seed_all_009 (or any later world). Public commands where a command exists; the owner for what only
-- Stripe writes (the account's state, the card payments and their audit entries, the events). Ends with tests.mark().
--   Chargers 'Reg Fall': fee 15000 (hal), connected as acct_testchargers, status 'active' (details submitted).
--   Mustangs 'Reg Fall': fee 9000 (dana), not connected.   Wimberley 'Reg Fall': no fee.   Rams: no fee.
--   R1 (C1, withdrawn): succeeded card payment pi_testr1 15000, fully refunded (refund 2026-12-05 15:00Z)  -> Refunded
--   R2 (C1, active):    succeeded card payment pi_testr2 15000 (2026-12-02 17:04:11Z)                      -> Paid
--   R3 (C2, active):    nothing                                                                            -> Unpaid
--   R4 (C3, removed):   nothing                                                                            -> none (not active, no payment)
--   R5 (C3, active):    marked cash by hal, note 'Cheque 1042', amount 15000                               -> Paid
--   R6 (C1, Wimberley): nothing, the season has no fee                                                     -> none
--   R7 (C3, Mustangs):  nothing                                                                            -> Unpaid
--   (010 world on: R8, C4 Chargers 3rd-4th, nothing                                                         -> Unpaid)
-- Events: evt_test_seed_1 (payments, applied, pi_testr2), evt_test_seed_2 (payments, ignored, unknown_payment).
-- Audit entries the seed writes (7): fee.amount_changed x2 (Chargers, Mustangs), fee.stripe_connected x1, fee.marked_paid x1,
-- fee.card_paid x2 (R1, R2), fee.card_refunded x1 (R1).
create or replace function tests.seed_fees() returns void
language plpgsql as $$
declare v_chg uuid := tests.org_id('Chargers'); v_mus uuid := tests.org_id('Mustangs');
        v_s_chg uuid := tests.season_id('Chargers', 'Reg Fall'); v_s_mus uuid := tests.season_id('Mustangs', 'Reg Fall');
        v_c1 uuid; v_c2 uuid;
begin
  perform tests.become_owner();

  perform tests.authenticate_as_adult('hal');
  perform app.set_season_fee(v_chg, v_s_chg, null, 15000);
  perform app.record_org_stripe_account(v_chg, 'acct_testchargers');
  perform tests.authenticate_as_adult('dana');
  perform app.set_season_fee(v_mus, v_s_mus, null, 9000);

  perform tests.become_owner();
  update app.org_stripe_account set card_payments_status = 'active', details_submitted = true, status_synced_at = now() where organization_id = v_chg;

  perform tests.authenticate_as_adult('hal');
  perform app.mark_fee_paid(v_chg, v_s_chg, tests.fee_reg('R5'), 'cash', 'Cheque 1042');

  perform tests.become_owner();
  v_c2 := tests.fee_card('testr2', tests.fee_reg('R2'), 15000);
  v_c1 := tests.fee_card('testr1', tests.fee_reg('R1'), 15000, 'succeeded', 15000, '2026-12-01 02:30:00+00', 'alice', '2026-12-05 15:00:00+00');
  perform tests.fee_audit_card(v_c1, 'fee.card_paid');
  perform tests.fee_audit_card(v_c2, 'fee.card_paid');
  perform tests.fee_audit_card(v_c1, 'fee.card_refunded');

  insert into app.stripe_event (id, endpoint, type, stripe_account_id, object_id, outcome, reason)
  values ('evt_test_seed_1', 'payments', 'payment_intent.succeeded', 'acct_testchargers', 'pi_testr2', 'applied', null),
         ('evt_test_seed_2', 'payments', 'payment_intent.succeeded', 'acct_testchargers', 'pi_testunknown', 'ignored', 'unknown_payment');

  perform tests.mark();
end $$;

-- As seed_registrations_or_diag: a failing 013 seed (the schema or commands do not exist yet) is rolled back and reported as a TAP comment,
-- so the file's tests fail one by one for the right reason instead of the whole file aborting.
create or replace function tests.seed_fees_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_fees();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 013 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# fees seeded (013)';
end $$;

-- 103, 104, 107, 108: the 009 world, then the fee world.
create or replace function tests.seed_fees_world() returns text
language plpgsql as $$
declare v text;
begin
  v := tests.seed_all_009();
  if v like '#%FAILED%' then return v; end if;
  return tests.seed_fees_or_diag();
end $$;

-- 105 (FR-018 needs teams, schedules and chat): the 012 world, then the fee world.
create or replace function tests.seed_all_013() returns text
language plpgsql as $$
declare v text;
begin
  v := tests.seed_all_012();
  if v like '#%FAILED%' then return v; end if;
  return tests.seed_fees_or_diag();
end $$;

-- ===== END 013 helpers (PART A) =====

-- ===== BEGIN 025 helpers (invites bound to the sign-in address) =====
-- helpers.sql  (025 T001): fixture helpers for 109_invite_accept_direct.sql and 110_close_waiting_acceptances.sql.
--
-- LANE A: paste this whole file at the end of supabase/tests/database/00001_helpers.sql (before the Part 2 checks of the file, with the other
-- "===== BEGIN ... helpers =====" blocks), then move 109 and 110 into supabase/tests/database/.
--
-- Everything here is NEW and has its own names, so it does not depend on how you change the existing helpers
-- (make_invite, make_admin_invite, op_invite, make_staff_invite, add_*): it calls app.* / ops.* directly with an explicit address.
-- It does use these existing helpers, unchanged: tests.make_user, _ensure_session, profile, authenticate_as_adult, act_as,
-- become_owner, token_hash, admin_token, league_admin_token, org_id, league_id, uid, add_first_admin (operator invite -> accept; the
-- accepting persona's address must equal the invited one, which your new default (p_who || '@pgtap.example.test') gives),
-- enroll_mfa, pass_mfa, mark, new_notices, new_admin_notices, q, q_as, qrows, srt, err, err_as, audit_delta_as, audit_total.
--
-- Addresses: every persona's sign-in address is the one tests.make_user gives it: <who>@pgtap.example.test.
-- The world (tests.seed_invites_025) is built only through the public commands, except where a limit fixture has to be written directly.

-- ---------------------------------------------------------------------------------------------------------
-- Small utilities
-- ---------------------------------------------------------------------------------------------------------
-- The masked form data-model 025 R3 describes, built here WITHOUT app.mask_email so the test and the code do not share a rule:
-- first character, three U+2022 bullets, '@', the domain.
create or replace function tests.masked025(p_first text, p_domain text) returns text
language sql immutable as $$ select p_first || repeat(chr(8226), 3) || '@' || p_domain $$;

-- Change the sign-in address (and whether it is confirmed) of a test persona. Owner-side.
create or replace function tests.set_email(p_who text, p_email text, p_confirmed boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform tests.make_user(p_who);
  update auth.users
     set email = p_email,
         email_confirmed_at = case when p_confirmed then coalesce(email_confirmed_at, now()) else null end
   where id = tests.uid(p_who);
end $$;

-- The one active child of p_who with this first name (several children may share a first name: p_who tells them apart).
create or replace function tests.child_of(p_who text, p_first text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select c.id into v
    from app.child c join app.guardianship g on g.child_id = c.id
   where g.adult_id = tests.uid(p_who) and g.status = 'active' and c.first_name = p_first
   order by c.created_at, c.id limit 1;
  return v;
end $$;

-- The newest audit entry of an action, one expression over alias e (text, or 'ERROR:<sqlstate>' / '<null>').
create or replace function tests.last_entry(p_action text, p_expr text) returns text
language sql as $$
  select tests.q(format('select (%s)::text from (select * from audit.entry where action = %L order by id desc limit 1) e', p_expr, p_action))
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Invite makers with an explicit address. The label is the invitee name and the token label (as the older makers).
-- ---------------------------------------------------------------------------------------------------------
-- Guardian invite for child p_child_first (a child of p_managing) to p_email. Returns the invite id.
create or replace function tests.invite_to(p_child_first text, p_managing text, p_label text, p_email text, p_rel text default 'other') returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  perform tests.authenticate_as_adult(p_managing);
  v_id := app.create_invite(tests.child_of(p_managing, p_child_first), p_label, p_rel::app.relationship,
                            'email'::app.contact_kind, p_email, tests.token_hash(p_label));
  perform tests.become_owner();   -- the caller goes on reading as the owner
  return v_id;
end $$;

-- Org invite made by the admin p_by. p_role null = the default (org admin); p_team null for org roles. Returns the invite id
-- (client-chosen, deterministic). Token: tests.admin_token(p_label).
create or replace function tests.admin_invite_to(p_org text, p_by text, p_label text, p_email text, p_role text default null,
                                                 p_team uuid default null, p_position text default null) returns uuid
language plpgsql as $$
declare v_id uuid := tests.uid('inv025:' || p_label);
begin
  perform tests.authenticate_as_adult(p_by);
  perform app.create_admin_invite(tests.org_id(p_org), v_id, p_label, 'email'::app.contact_kind, p_email,
                                  tests.admin_token(p_label), p_role, p_team, p_position::app.team_position);
  perform tests.become_owner();   -- the caller goes on reading as the owner
  return v_id;
end $$;

-- Operator-made first-admin invite (run as the owner, role 'none', which ops.* accepts as the operator). Token: admin_token(p_label).
create or replace function tests.op_invite_to(p_org text, p_label text, p_email text) returns uuid
language plpgsql as $$
begin
  perform tests.become_owner();
  return ops.create_admin_invite(tests.org_id(p_org), p_label, 'email'::app.contact_kind, p_email, tests.admin_token(p_label));
end $$;

-- Operator-made league admin invite. Token: league_admin_token(p_label).
create or replace function tests.op_league_invite_to(p_league text, p_label text, p_email text, p_name text default null) returns uuid
language plpgsql as $$
begin
  perform tests.become_owner();
  return ops.create_league_admin_invite(tests.league_id(p_league), coalesce(p_name, p_label), 'email'::app.contact_kind, p_email,
                                        tests.league_admin_token(p_label));
end $$;

-- Turn an existing invite into a LEGACY phone invite (what staging holds from before 025: FR-006). p_family: 'guardian' | 'org' | 'league'.
-- The email-only check that 025 puts on the contact tables (NOT VALID, so old rows stay) rejects the new value, so it is dropped for
-- this one write and put back. Everything runs in the caller's (rolled-back) test transaction. Leaves the owner role.
create or replace function tests.to_phone_contact(p_family text, p_invite uuid) returns void
language plpgsql as $$
declare v_phone text := '+14155558' || lpad((abs(hashtext(p_invite::text)) % 1000)::text, 3, '0');
begin
  perform tests.become_owner();
  execute 'set constraints all immediate';   -- ALTER TABLE refuses a table with pending deferred trigger events
  if p_family = 'guardian' then
    alter table app.guardian_invite_contact drop constraint if exists guardian_invite_contact_email_only;
    update app.guardian_invite_contact set contact_kind = 'phone', contact_value = v_phone where invite_id = p_invite;
    alter table app.guardian_invite_contact add constraint guardian_invite_contact_email_only check (contact_kind = 'email') not valid;
  elsif p_family = 'org' then
    alter table app.admin_invite_contact drop constraint if exists admin_invite_contact_email_only;
    update app.admin_invite_contact set contact_kind = 'phone', contact_value = v_phone where invite_id = p_invite;
    alter table app.admin_invite_contact add constraint admin_invite_contact_email_only check (contact_kind = 'email') not valid;
  else
    alter table app.league_invite_contact drop constraint if exists league_invite_contact_email_only;
    update app.league_invite_contact set contact_kind = 'phone', contact_value = v_phone where invite_id = p_invite;
    alter table app.league_invite_contact add constraint league_invite_contact_email_only check (contact_kind = 'email') not valid;
  end if;
  execute 'set constraints all deferred';
end $$;

-- Plant an acceptance that is WAITING (status awaiting_confirmation, what 001/002/006/007 left on staging), with the transition trigger off,
-- as tests.plant69 plants a head. p_days: how many days from now the acceptance lapses (negative: it already lapsed, so it reads 'expired').
-- p_family: 'guardian' | 'org'. Leaves the owner role.
create or replace function tests.plant_waiting(p_family text, p_invite uuid, p_accepter text, p_days int default 7) returns void
language plpgsql as $$
begin
  perform tests.become_owner();
  execute 'set constraints all immediate';
  if p_family = 'guardian' then
    alter table app.guardian_invite disable trigger user;
    update app.guardian_invite
       set status = 'awaiting_confirmation', accepted_by_adult_id = tests.uid(p_accepter), accepted_at = now() - interval '1 day',
           acceptance_expires_at = now() + make_interval(days => p_days)
     where id = p_invite;
    alter table app.guardian_invite enable trigger user;
  else
    alter table app.admin_invite disable trigger user;
    update app.admin_invite
       set status = 'awaiting_confirmation', accepted_by_adult_id = tests.uid(p_accepter), accepted_at = now() - interval '1 day',
           acceptance_expires_at = now() + make_interval(days => p_days)
     where id = p_invite;
    alter table app.admin_invite enable trigger user;
  end if;
  execute 'set constraints all deferred';
end $$;

-- Plant a HEAD assignment of p_team held by p_who (a bare or full adult), bypassing the triggers (a pending head invite on the team
-- would otherwise refuse it), as tests.plant69 does. Needs the 025 world. Leaves the owner role.
create or replace function tests.plant_head(p_org text, p_team uuid, p_who text) returns void
language plpgsql as $$
begin
  perform tests.become_owner();
  execute 'set constraints all immediate';
  alter table app.team_assignment disable trigger user;
  insert into app.membership (organization_id, adult_id, role)
    select tests.org_id(p_org), tests.uid(p_who), 'coach'
     where not exists (select 1 from app.membership m where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id(p_org)
                          and m.role = 'coach' and m.status = 'active');
  insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, created_by_adult_id, updated_by_adult_id)
    select m.organization_id, p_team, m.id, m.adult_id, m.role, 'head'::app.team_position, tests.uid('ana'), tests.uid('ana')
      from app.membership m
     where m.adult_id = tests.uid(p_who) and m.organization_id = tests.org_id(p_org) and m.role = 'coach' and m.status = 'active';
  alter table app.team_assignment enable trigger user;
  execute 'set constraints all deferred';
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- Looking, accepting, declining as a persona
-- ---------------------------------------------------------------------------------------------------------
-- The lookup row as jsonb with the null columns dropped, so a test can say "this and nothing else".
-- p_family: 'guardian' | 'org' | 'league'. Never raises: a failure is {"error": "<sqlstate>"}; no row is {"error": "no_row"}.
create or replace function tests.lookup_json(p_persona text, p_family text, p_label text) returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  begin
    perform tests.act_as(p_persona);
    if p_family = 'guardian' then
      select jsonb_strip_nulls(to_jsonb(l)) into v from app.lookup_invite(tests.token_hash(p_label)) l;
    elsif p_family = 'org' then
      select jsonb_strip_nulls(to_jsonb(l)) into v from app.lookup_admin_invite(tests.admin_token(p_label)) l;
    else
      select jsonb_strip_nulls(to_jsonb(l)) into v from app.lookup_league_invite(tests.league_admin_token(p_label)) l;
    end if;
  exception when others then
    v := jsonb_build_object('error', sqlstate);
  end;
  perform tests.become_owner();
  return coalesce(v, jsonb_build_object('error', 'no_row'));
end $$;

-- Just the state ('valid', 'wrong_address', ...), or 'ERROR:<sqlstate>'.
create or replace function tests.lookup_state(p_persona text, p_family text, p_label text) returns text
language sql as $$
  select coalesce(j ->> 'state', 'ERROR:' || (j ->> 'error')) from (select tests.lookup_json(p_persona, p_family, p_label) j) x
$$;

-- The SQL of an accept / decline for a label (use with tests.err_as, tests.q_as, tests.audit_delta_as).
create or replace function tests.accept_sql(p_family text, p_label text) returns text
language sql immutable as $$
  select case p_family
    when 'guardian' then format('select * from app.accept_invite(tests.token_hash(%L))', p_label)
    when 'org' then format('select * from app.accept_admin_invite(tests.admin_token(%L))', p_label)
    else format('select app.accept_league_invite(tests.league_admin_token(%L))', p_label)
  end
$$;

create or replace function tests.decline_sql(p_family text, p_label text) returns text
language sql immutable as $$
  select case p_family
    when 'guardian' then format('select app.decline_invite(tests.token_hash(%L))', p_label)
    when 'org' then format('select app.decline_admin_invite(tests.admin_token(%L))', p_label)
    else format('select app.decline_league_invite(tests.league_admin_token(%L))', p_label)
  end
$$;

-- Status of an invite by label, any family ('<null>' when there is none).
create or replace function tests.invite_status_of(p_family text, p_label text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if p_family = 'guardian' then
    select status::text into v from app.guardian_invite where token_hash = tests.token_hash(p_label);
  elsif p_family = 'org' then
    select status::text into v from app.admin_invite where token_hash = tests.admin_token(p_label);
  else
    select status::text into v from app.league_invite where token_hash = tests.league_admin_token(p_label);
  end if;
  return coalesce(v, '<null>');
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- The 025 world
-- ---------------------------------------------------------------------------------------------------------
-- Personas (profile 'Xxx Test', address <name>@pgtap.example.test):
--   guardians   gwen (managing guardian of Kit, Lim and Dup), nell (guardian of Kit; joined by the new path), stan (stranger: managing guardian
--               of Sol, so "has a child elsewhere"), gran dot unc rue phil dupe lm1..lm7 ola fay gus (invitees), noprof (a sign-in, no profile)
--               dupe is the managing guardian of her own child Dup (same first name, last name and birth date as gwen's Dup: US1-AS6)
--   orgs        League 025 {Lions 025, Tigers 025, Hawks 025, Limits 025}, League 025b {} (a second tenant of leagues)
--               Lions 025: admins ana (operator invite) and cal (invited by ana, accepted); season Fall 025 (D1: teams Alpha Bravo Charlie Delta Echo),
--                 season Old 025 (OD: team Relic); Delta already holds 5 assistants (z1..z5); role ret025 (team scope, not yet retired)
--               Tigers 025: admin ben.   Hawks 025: no admin (operator first-admin invites).
--               Limits 025: admin lim, plus 99 coach memberships (x1..x99) and 8 more org admins (y1..y8), written directly.
--   other       co1 co2 reg1 c1 c1b c2 c3 c3b c6 c7 ph1 rg100 ad10 op1 op2 op3 hk lea lea2 lea3 lp cora adel rex tess (invitees; profile only)
--               hd (holds Bravo's head place when a test plants it), z1..z5 x1..x99 y1..y8 (bare adults: an adult row, no profile, no session)
-- Notices and outbox rows made by building the world are marked seen (tests.mark()), so tests.new_notices() starts empty.
create or replace function tests.seed_invites_025() returns void
language plpgsql as $$
declare
  w text; gi int := 0; v_l uuid; v_org uuid; v_dob date := current_date - 3000;
  v_names text[] := array['gwen','nell','stan','gran','dot','unc','rue','phil','dupe','lm1','lm2','lm3','lm4','lm5','lm6','lm7','ola','fay','gus',
                          'ana','cal','ben','co1','co2','reg1','c1','c1b','c2','c3','c3b','c6','c7','ph1','rg100','ad10','op1','op2','op3','hk',
                          'lea','lea2','lea3','lp','cora','adel','rex','tess','lim'];
begin
  perform tests.become_owner();
  foreach w in array v_names loop
    gi := gi + 1;
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
    perform tests.profile(w, initcap(w), 'Test', '+14155559' || lpad(gi::text, 3, '0'));
  end loop;
  perform tests.become_owner();
  perform tests.make_user('noprof');
  perform tests._ensure_session('noprof', 'main');
  perform tests.set_email('unc', 'unc@pgtap.example.test', false);   -- signed in, but the address was never confirmed

  -- bare adults (an adult row only): they fill the limits and hold places
  for gi in 1..99 loop perform tests.make_user('x' || gi); end loop;
  for gi in 1..8 loop perform tests.make_user('y' || gi); end loop;
  for gi in 1..5 loop perform tests.make_user('z' || gi); end loop;
  perform tests.make_user('hd');
  insert into app.adult (id, first_name, last_name)
    select tests.uid(p || g), 'Bare', p || g
      from (values ('x', 99), ('y', 8), ('z', 5)) v(p, n), generate_series(1, 99) g
     where g <= n;
  insert into app.adult (id, first_name, last_name) values (tests.uid('hd'), 'Bare', 'hd');

  -- guardians' children
  perform tests.authenticate_as_adult('gwen');
  perform app.create_child('Kit', 'Kane', null, v_dob, 'mother'::app.relationship);
  perform app.create_child('Lim', 'Kane', null, v_dob, 'mother'::app.relationship);
  perform app.create_child('Dup', 'Twin', null, v_dob, 'mother'::app.relationship);
  perform tests.authenticate_as_adult('dupe');
  perform app.create_child('Dup', 'Twin', null, v_dob, 'mother'::app.relationship);
  perform tests.authenticate_as_adult('stan');
  perform app.create_child('Sol', 'Soto', null, v_dob, 'father'::app.relationship);
  -- nell joins Kit through the new path
  perform tests.invite_to('Kit', 'gwen', 'nell', 'nell@pgtap.example.test', 'father');
  perform tests.authenticate_as_adult('nell');
  perform app.accept_invite(tests.token_hash('nell'));

  -- leagues, orgs and their first admins (operator invite -> accept by the invited address)
  perform tests.become_owner();
  v_l := ops.create_league('League 025');
  perform ops.create_league('League 025b');
  perform ops.create_org(v_l, 'Lions 025');
  perform ops.create_org(v_l, 'Tigers 025');
  perform ops.create_org(v_l, 'Hawks 025');
  perform ops.create_org(v_l, 'Limits 025');
  perform tests.add_first_admin('Lions 025', 'ana');
  perform tests.add_first_admin('Tigers 025', 'ben');
  perform tests.add_first_admin('Limits 025', 'lim');
  foreach w in array array['ana', 'ben', 'lim'] loop
    perform tests.enroll_mfa(w);
    perform tests.pass_mfa(w);
  end loop;
  -- cal: second admin of Lions 025, invited by ana
  perform tests.admin_invite_to('Lions 025', 'ana', 'cal', 'cal@pgtap.example.test');
  perform tests.authenticate_as_adult('cal');
  perform app.accept_admin_invite(tests.admin_token('cal'));

  -- a team-scoped role that has no positions, retired later by the tests that need it
  perform tests.become_owner();
  perform ops.define_role('ret025', 'Retired 025', 'Retired 025', 'Retired later', false, 'team'::app.role_scope, true, null, null, 43::smallint,
    array['own_teams.read']::app.permission_key[]);

  -- Lions 025: two seasons (two periods), teams
  perform tests.authenticate_as_adult('ana');
  v_org := tests.org_id('Lions 025');
  perform app.create_season(v_org, tests.uid('i25:season'), 'Fall 025', 'tackle_football'::app.sport, date '2027-08-03', date '2027-11-14', date '2027-09-01', null::uuid);
  perform app.add_division(v_org, tests.uid('i25:season'), tests.uid('i25:div'), 'D1', 'grade'::app.division_basis, 0, 2, null);
  perform app.create_season(v_org, tests.uid('i25:old'), 'Old 025', 'tackle_football'::app.sport, date '2026-08-03', date '2026-11-14', date '2026-09-01', null::uuid);
  perform app.add_division(v_org, tests.uid('i25:old'), tests.uid('i25:odiv'), 'OD', 'grade'::app.division_basis, 0, 2, null);
  foreach w in array array['alpha', 'bravo', 'charlie', 'delta', 'echo'] loop
    perform app.add_team(v_org, tests.uid('i25:div'), tests.uid('i25:team:' || w), initcap(w));
  end loop;
  perform app.add_team(v_org, tests.uid('i25:odiv'), tests.uid('i25:team:relic'), 'Relic');

  -- Delta: five assistants already (the 6-per-role limit is at 5 + the invite under test)
  perform tests.become_owner();
  insert into app.membership (organization_id, adult_id, role)
    select v_org, tests.uid('z' || g), 'coach' from generate_series(1, 5) g;
  insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, created_by_adult_id, updated_by_adult_id)
    select m.organization_id, tests.uid('i25:team:delta'), m.id, m.adult_id, m.role, 'assistant'::app.team_position, tests.uid('ana'), tests.uid('ana')
      from app.membership m
     where m.organization_id = v_org and m.adult_id in (select tests.uid('z' || g) from generate_series(1, 5) g);

  -- Limits 025: lim + 8 admins = 9 of 10; 99 staff of 100
  insert into app.membership (organization_id, adult_id, role)
    select tests.org_id('Limits 025'), tests.uid('y' || g), 'org_admin' from generate_series(1, 8) g;
  insert into app.membership (organization_id, adult_id, role)
    select tests.org_id('Limits 025'), tests.uid('x' || g), 'coach' from generate_series(1, 99) g;

  perform tests.become_owner();
  perform tests.mark();
end $$;

-- 'true' when the world is what the header says it is (the first checks of 109 read it).
create or replace function tests.world_ok() returns text
language plpgsql security definer set search_path = '' as $$
declare v_kit text; v_lions text;
begin
  select string_agg(a.first_name, ',' order by a.first_name) into v_kit
    from app.guardianship g join app.adult a on a.id = g.adult_id
   where g.child_id = tests.child_of('gwen', 'Kit') and g.status = 'active';
  select string_agg(a.first_name, ',' order by a.first_name) into v_lions
    from app.membership m join app.adult a on a.id = m.adult_id
   where m.organization_id = tests.org_id('Lions 025') and m.status = 'active' and m.role = 'org_admin';
  return ((v_kit = 'Gwen,Nell') and (v_lions = 'Ana,Cal'))::text;
exception when others then
  return 'false';
end $$;

-- A failing seed (a command that does not exist yet) is rolled back and reported as a TAP comment, so the file's tests fail one by one.
create or replace function tests.seed_invites_025_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_invites_025();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 025 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# invites 025 world seeded';
end $$;
-- ===== END 025 helpers =====

-- The 002 files start with `select tests.seed_world_or_diag();`. The 001 world is seeded first; if only the 002 part
-- fails (the 002 migrations are missing), the 001 world stays, so the checks on 001 data keep their meaning.
create or replace function tests.seed_world_or_diag() returns text
language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    perform tests.seed_households();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  begin
    perform tests.seed_orgs();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 002 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  begin
    perform tests.seed_seasons();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 004 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  begin
    perform tests.seed_teams();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 005 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  begin
    perform tests.seed_staff();
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_state := sqlstate;
    perform tests.become_owner();
    return '# 006 SEED FAILED (' || v_state || '): ' || replace(v_msg, E'\n', ' ');
  end;
  return '# world seeded (001 + 002 + 004 + 005 + 006)';
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 1f: the persona x table matrix (SC-004, Principle I check)
------------------------------------------------------------------------------------------------------------
create or replace function tests.matrix_tables() returns table (ord int, tbl text)
language sql immutable as $$
  values (1, 'app.adult'), (2, 'app.adult_private'), (3, 'app.child'), (4, 'app.child_sensitive'),
         (5, 'app.guardianship'), (6, 'app.guardian_invite'), (7, 'app.guardian_invite_v'),
         (8, 'app.guardian_invite_contact'), (9, 'app.notice'), (10, 'app.push_registration'),
         (11, 'app.consent_event'), (12, 'app.push_outbox'), (13, 'audit.entry'), (14, 'audit.entry_sensitive'),
         -- feature 002 (data-model §9)
         (15, 'app.league'), (16, 'app.organization'), (17, 'app.membership'), (18, 'app.admin_invite'),
         (19, 'app.admin_invite_v'), (20, 'app.admin_invite_contact'), (21, 'app.mfa_factor'),
         (22, 'app.mfa_check'), (23, 'app.mfa_failure'),
         -- feature 004 (data-model §9)
         (24, 'app.season'), (25, 'app.division'),
         -- feature 005 (data-model 005 §9)
         (26, 'app.team'),
         -- feature 006 (data-model 006 §11)
         (27, 'app.permission'), (28, 'app.role'), (29, 'app.role_permission'), (30, 'app.team_assignment'),
         -- feature 008b (data-model 008b §8)
         (31, 'app.league_membership'), (32, 'app.league_invite'), (33, 'app.league_invite_contact'), (34, 'app.registration_window'), (35, 'app.season_registration'),
         -- feature 010 (data-model 010 §8)
         (36, 'app.team_spot'),
         -- feature 011 (data-model 011 §8)
         (37, 'app.team_event'), (38, 'app.role_position_permission'),
         -- feature 012 (data-model 012 §8)
         (39, 'app.chat_room'), (40, 'app.chat_post'), (41, 'app.chat_post_history'), (42, 'app.chat_mention'), (43, 'app.chat_reaction'),
         (44, 'app.chat_room_state'), (45, 'app.chat_report'), (46, 'app.chat_viewer'),
         -- feature 013 (data-model 013 §2.3)
         (47, 'app.season_fee'), (48, 'app.org_stripe_account'), (49, 'app.card_payment'), (50, 'app.fee_mark'), (51, 'app.stripe_event')
$$;

truncate tests.matrix;

-- SELECT expectations, column order = tests.matrix_tables().ord:
--   adult | adult_private | child | child_sensitive | guardianship | guardian_invite | guardian_invite_v |
--   guardian_invite_contact | notice | push_registration | consent_event | push_outbox | audit.entry |
--   audit.entry_sensitive
--
-- Hand computation for the 001 columns (data-model §4 policies, §3.13 for audit and notice counts; fixture above);
-- the 002 columns and the cells 002 changes (dana's app.adult and audit.entry) are explained further down:
--  active children: alice {C1,C2}; bob {C1}; gus {} (removed); dana {C3}; evan {}; fay {} (awaiting); olga {}.
--  adult   = self + adults with an active guardianship on my active children:
--            alice 1 + bob = 2; bob 1 + alice = 2; gus 1 (no active child); dana 1 (evan/fay are not guardians);
--            evan/fay/olga 1; nina 0 (no adult row => authz.current_adult_id() null).
--  adult_private = own row only: 1 for the seven adults, 0 for nina.
--  child, child_sensitive = my active children: alice 2, bob 1, dana 1, others 0.
--  guardianship (status active, child in mine): alice C1{alice,bob} 2 + C2{alice} 1 = 3; bob C1 2; dana C3 1.
--  guardian_invite (every status, child in mine): C1 has 2 invites (bob confirmed, gus confirmed) so alice 2, bob 2;
--            C2 has 0; C3 has 2 (evan pending, fay awaiting) so dana 2.
--  guardian_invite_contact (child in MY MANAGED children): alice C1 2 + C2 0 = 2; bob 0 (not managing); dana 2.
--  notice  = own rows only. Exact totals only where §3.13 leaves no doubt:
--            bob 6 (awaiting_confirmation[subject], acceptance_confirmed[subject], invite_sent for gus, invite_accepted
--                   for gus, acceptance_confirmed[guardian] for gus, guardian_removed[guardian] for gus);
--            gus 3 (awaiting_confirmation, acceptance_confirmed, guardian_removed: all subject); fay 1 (awaiting_confirmation);
--            evan 0; olga 0. alice and dana are 'own_only' because whether the managing guardian also receives
--            invite_accepted next to acceptance_awaiting_confirmation is ambiguous in §3.13 (see 051).
--  push_registration / consent_event: alice, bob, gus, dana 1 each; others 0.
--  audit.entry by child: C1 = child.created, invite.created, invite.accepted, invite.confirmed (bob),
--            invite.created, invite.accepted, invite.confirmed, guardian.removed (gus) = 8; C2 = child.created = 1;
--            C3 = child.created, invite.created x2, invite.accepted (fay) = 4.  alice 8+1 = 9; bob 8; dana 4; gus 0 (removed).
-- Feature 002 columns 15..23 = league | organization | membership | admin_invite | admin_invite_v |
-- admin_invite_contact | mfa_factor | mfa_check | mfa_failure.  The expectations below are for the
-- world of tests.seed_world() (seed_households + seed_orgs), computed by hand from data-model §4, §5.1, §9:
--  fresh admin orgs (authz.my_admin_org_ids_mfa): hal {O1}; ida {O1, O3}; dana {O2}; hal_stale, hal_nocheck, jon (no
--            factor), kim (removed), lee, mia, olga and every 001 persona: {} (no fresh check or no active role).
--  league       = distinct leagues of my fresh orgs: hal 1 (L1); ida 2 (L1, L2); dana 1 (L1, through O2).
--  organization = my fresh orgs: hal 1; ida 2; dana 1.
--  membership   = every row (any status) of my fresh orgs + my own rows (any status).
--            Rows: O1 = hal, ida, kim(removed) = 3; O2 = dana, jon = 2; O3 = ida = 1.
--            hal 3; hal_stale/hal_nocheck/jon/kim own row only = 1; ida 3 + 1 = 4; dana 2; lee, mia, others 0.
--  admin_invite (= admin_invite_v = admin_invite_contact) = every invite of my fresh orgs, any status.
--            Invites: O1 = hal(op), ida_o1, kim, lee(pending), mia(awaiting) = 5; O2 = dana(op), jon = 2; O3 = ida(op) = 1.
--            hal 5; ida 5 + 1 = 6; dana 2; everyone else 0.
--  mfa_factor   = own factor + factors of co-admins (active members of my fresh orgs) under a fresh check.
--            Factors: hal, ida, dana, kim (all active); jon none.  hal: own + co-admin ida = 2 (kim is no longer a member);
--            ida: hal + ida = 2; dana: dana + jon(none) = 1; hal_stale/hal_nocheck: own only = 1; kim: own = 1; jon 0.
--  mfa_check, mfa_failure: no policy and no grant for anyone: hidden (42501 or 0 rows).
--  app.adult    = 001 rule + co-admin names under a fresh check: hal self + ida = 2; ida self + hal = 2; dana self + jon = 2;
--            hal_stale/hal_nocheck/jon/kim/lee/mia 1 (self only).
--  audit.entry  = 001 rule + entries whose organization_ids overlap my fresh orgs (data-model §3.11; org.created counts for
--            its org, league.created for none).  O1 = org.created 1 + hal (invite, accepted_direct, mfa_enrolled) 3 +
--            ida_o1 (invite, accepted, confirmed) 3 + ida mfa_enrolled 1 (shared with O3) + kim (invite, accepted,
--            confirmed, mfa_enrolled, removed) 5 + lee invite 1 + mia (invite, accepted) 2 = 16;
--            O2 = org.created 1 + dana (invite, accepted_direct, mfa_enrolled) 3 + jon (invite, accepted, confirmed) 3 = 7;
--            O3 = org.created 1 + ida (invite, accepted_direct) 2 + the shared ida mfa_enrolled 1 = 4.
--            hal 16; ida 16 + 4 - 1 (shared entry) = 19; dana 7 + her 001 child entries (C3 = 4) = 11.
--  audit.entry, feature 004 (data-model 004 §9, §3.4; the copy-create is ONE entry): O1 gains season.created x3 (Fall 2026,
--            Spring 2027 Flag, Fall 2027) + division.added x2 + season.archived 1 = 6; O2 gains season.created + division.added = 2;
--            O3 gains season.created + division.added = 2.  hal 16 + 6 = 22; ida 19 + 6 + 2 = 27; dana 11 + 2 = 13.
-- Feature 004 columns 24..25 = season | division, from data-model 004 §4 (fresh admin orgs as above) and the §9 table:
--            O1 has 3 seasons and 4 divisions (Fall 2026 and its 2 copies in Fall 2027), O2 1 and 1, O3 1 and 1.
--            hal 3/4; ida O1 + O3 = 4/5; dana O2 = 1/1; everyone else 0/0 (no fresh admin role); anon, service_role,
--            sm_operator, api_service 42501 (no grant). INSERT/UPDATE/DELETE: 42501 for everyone (no DML grant).
-- Feature 005 (data-model 005 §9): audit.entry gains team.added x4 + team.archived 1 in O1 (5), 1 in O2, 1 in O3:
--            hal 22 + 5 = 27; ida 27 + 5 + 1 = 33; dana 13 + 1 = 14.  Column 26 = app.team (RLS shows archived teams too):
--            O1 has 4 teams (K-2nd Navy, 3rd-4th Navy/Gold/White[archived]), O2 1, O3 1.  hal 4; ida O1 + O3 = 5; dana 1;
--            everyone else 0; anon, service_role, sm_operator, api_service 42501. INSERT/UPDATE/DELETE: 42501 for everyone.
-- Feature 006 (data-model 006 §11 "Hand counts"): five personas (luis, kendra, ray, cody, rex) and 30 relations.
--            Existing cells that change: app.membership hal 8, ida 10, dana 3 (coach memberships, ida's second row in O1); admin_invite
--            (= _v = _contact) hal 10, ida 12, dana 3; app.adult hal 5, ida 5, dana 3 (staff names); audit.entry hal 27+15 = 42,
--            ida 33+15+3 = 51, dana 14+4 = 18.  The coach personas: adult/adult_private 1 (self), notice luis 1, kendra 1, ray 2, cody 2,
--            rex 2, membership own rows (luis 1, kendra 1, ray 2, cody 1, rex 1), everything else 0 or hidden.
--            Columns 27..30 = permission | role | role_permission | team_assignment: every persona with a session reads 10 | 5 | 13 (007 adds registrar and treasurer; 008b adds the three league permissions, league_admin and its three rows);
--            team_assignment hal 5, ida 6, dana 1, luis 1, kendra 1, ray 2, others 0; anon, service_role, sm_operator, api_service 42501.
--            3120 cells = 26 personas x 30 relations x 4 operations.
-- Feature 008b (data-model 008b §8): columns 31..33 = league_membership | league_invite | league_invite_contact. Nobody holds a league role
--            in this world, so 0 | 0 | hidden for every persona with a session; anon, service_role, sm_operator, api_service 42501.
--            3432 cells = 26 personas x 33 relations x 4 operations.
-- Feature 009 (data-model 009 §8): columns 34..35 = registration_window | season_registration; nobody holds a window or a registration in
--            seed_world(): 0 | 0 for every persona with a session, 42501 for the four roles; permission | role_permission 12 | 15.
--            3640 cells = 26 personas x 35 relations x 4 operations.
-- Feature 010 (data-model 010 §8): column 36 = app.team_spot; nobody has a spot in seed_world(): 0 for every persona with a session, 42501 for the four
--            roles; permission | role_permission 14 | 17 (rosters.manage on the org admin role, own_team_rosters.read on the coach role).
--            3744 cells = 26 personas x 36 relations x 4 operations.
-- Feature 011 (data-model 011 §8): columns 37..38 = app.team_event | app.role_position_permission; nobody holds an event in seed_world(): team_event 0 for every persona
--            with a session (the non-vacuous proof is 090 on tests.seed_schedules), role_position_permission 1 (the coach role's one head-position row; the policy is true), 42501 for the
--            four roles; permission | role_permission 18 | 20 (schedules.read and schedules.manage on the org admin role, own_team_schedules.read on the coach role).
-- Feature 012 (data-model 012 §8): columns 39..46 = chat_room | chat_post | chat_post_history | chat_mention | chat_reaction | chat_room_state | chat_report | chat_viewer.
--            seed_world() holds no chat row: 0 for the six tables with a policy for every persona with a session, 42501 (no grant) on chat_post_history and chat_viewer
--            for every persona, 42501 for the four roles on all eight; permission | role_permission 23 | 24 (five chat keys; org admin +3, coach +1), role_position_permission 2.
-- Feature 013 (data-model 013 §2.3): columns 47..51 = season_fee | org_stripe_account | card_payment | fee_mark | stripe_event: no policy, no grant: hidden for every persona with a session, 42501 for the four roles; permission | role_permission 25 | 26 (fees.read and fees.manage on the org admin role).
--            5304 cells = 26 personas x 51 relations x 4 operations. The non-vacuous proof of the chat cells is 096 on tests.seed_chat.
--  notice       = own rows only: 'own_only' for every admin; mia 0 (025: her invite is still pending); lee 0.
insert into tests.matrix (persona, tbl, op, expect)
select s.persona, t.tbl, 'SELECT', (s.base || s.ext)[t.ord]
  from (values
    ('alice',        array['2','1','2','2','3','2','2','2','own_only','1','1','hidden','7','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('bob',          array['2','1','1','1','2','2','2','0','4','1','1','hidden','6','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('gus',          array['1','1','0','0','0','0','0','0','2','1','1','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('dana',         array['3','1','1','1','1','2','2','2','own_only','1','1','hidden','15','hidden'], array['1','1','3','3','3','3','1','hidden','hidden','1','1','1','25','5','26','1','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('evan',         array['1','1','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('fay',          array['1','1','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('olga',         array['1','1','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('nina',         array['0','0','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('alice_revoked',array['0','0','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('hal',          array['5','1','0','0','0','0','0','0','own_only','0','0','hidden','35','hidden'], array['1','1','8','10','10','10','2','hidden','hidden','3','4','4','25','5','26','5','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('hal_stale',    array['1','1','0','0','0','0','0','0','own_only','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','1','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('hal_nocheck',  array['1','1','0','0','0','0','0','0','own_only','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','1','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('ida',          array['5','1','0','0','0','0','0','0','own_only','0','0','hidden','43','hidden'], array['2','2','10','12','12','12','2','hidden','hidden','4','5','5','25','5','26','6','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('jon',          array['1','1','0','0','0','0','0','0','own_only','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('kim',          array['1','1','0','0','0','0','0','0','own_only','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','1','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('lee',          array['1','1','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('mia',          array['1','1','0','0','0','0','0','0','0','0','0','hidden','0','hidden'], array['0','0','0','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('luis',         array['1','1','0','0','0','0','0','0','1','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','0','hidden','hidden','0','0','0','25','5','26','1','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('kendra',       array['1','1','0','0','0','0','0','0','1','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','0','hidden','hidden','0','0','0','25','5','26','1','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('ray',          array['1','1','0','0','0','0','0','0','2','0','0','hidden','0','hidden'], array['0','0','2','0','0','0','0','hidden','hidden','0','0','0','25','5','26','2','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('cody',         array['1','1','0','0','0','0','0','0','2','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('rex',          array['1','1','0','0','0','0','0','0','2','0','0','hidden','0','hidden'], array['0','0','1','0','0','0','0','hidden','hidden','0','0','0','25','5','26','0','0','0','hidden','0','0','0','0','2','0','0','42501','0','0','0','0','42501']),
    ('anon',          array_fill('42501'::text, array[14]), array_fill('42501'::text, array[32])),
    ('service_role',  array_fill('42501'::text, array[14]), array_fill('42501'::text, array[32])),
    ('sm_operator',   array_fill('42501'::text, array[14]), array_fill('42501'::text, array[32])),
    ('api_service',   array['42501','42501','42501','42501','42501','42501','42501','42501','42501','allowed','allowed','allowed','42501','42501'],
                      array_fill('42501'::text, array[32]))
  ) as s(persona, base, ext)
  cross join tests.matrix_tables() t
 where t.ord <= 46;   -- 013: the arrays above stop at 46; PART B adds 47..51 as separate rows

-- ===== BEGIN 013 matrix rows (PART B) =====
-- Data-model 013 §2.3, §7: columns 47..51 = season_fee | org_stripe_account | card_payment | fee_mark | stripe_event. All five have RLS on, NO policy and NO grant, so
-- every persona with a session gets 42501 (matrix_check reports 'hidden') even where the fee world holds rows (104 proves the rows exist);
-- anon, service_role, sm_operator and api_service get 42501. INSERT/UPDATE/DELETE: 42501 for everyone (the generic insert after the SELECT rows).
-- 5304 cells = 26 personas x 51 relations x 4 operations. permission | role_permission read by every persona with a session: 25 | 26.
insert into tests.matrix (persona, tbl, op, expect)
select p.persona, t.tbl, 'SELECT', case when p.persona in ('anon', 'service_role', 'sm_operator', 'api_service') then '42501' else 'hidden' end
  from (select distinct persona from tests.matrix) p
  cross join tests.matrix_tables() t
 where t.ord between 47 and 51;
-- ===== END 013 matrix rows (PART B) =====

-- INSERT / UPDATE / DELETE: nobody but the command functions writes (data-model §1, §5.2). Every cell is
-- 42501, except the dispatcher's rights for api_service: update+delete on push_outbox, delete on push_registration.
insert into tests.matrix (persona, tbl, op, expect)
select p.persona, t.tbl, o.op,
       case when p.persona = 'api_service'
              and (t.tbl, o.op) in (('app.push_outbox', 'UPDATE'), ('app.push_outbox', 'DELETE'),
                                    ('app.push_registration', 'DELETE'))
            then 'allowed' else '42501' end
  from (select distinct persona from tests.matrix) p
  cross join tests.matrix_tables() t
  cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) o(op);

-- Runs one matrix cell as the persona and returns a string comparable with `expect`.
create or replace function tests.matrix_check(p_persona text, p_tbl text, p_op text, p_expect text) returns text
language plpgsql as $$
declare v_col text; v_n bigint; v_foreign bigint; v_raw text; v_who text;
begin
  execute 'reset role';
  begin
    perform tests.act_as(p_persona);
  exception when others then
    return 'cannot_assume_role:' || sqlstate;
  end;
  begin
    if p_op = 'SELECT' then
      execute format('select count(*) from %s', p_tbl) into v_n;
      v_raw := v_n::text;
      if p_expect = 'own_only' then
        v_who := split_part(p_persona, '_', 1);   -- alice_revoked -> alice, hal_stale -> hal
        execute format('select count(*) from %s where recipient_adult_id is distinct from $1', p_tbl)
          into v_foreign using tests.uid(v_who);
        v_raw := case when v_foreign = 0 then 'own_only' else 'foreign:' || v_foreign end;
      end if;
    elsif (select c.relkind from pg_class c where c.oid = p_tbl::regclass) = 'v' and p_op in ('INSERT', 'UPDATE', 'DELETE') then
      -- views with computed columns fail in the rewriter (0A000) before any privilege check: ask the catalog instead
      v_raw := case when (case when p_op = 'DELETE' then has_table_privilege(current_user, p_tbl, 'DELETE')
                               else has_any_column_privilege(current_user, p_tbl, p_op) end)
                    then 'allowed' else '42501' end;
    elsif p_op = 'INSERT' then
      -- no explicit values: a GENERATED ALWAYS identity column would raise 428C9 before the privilege check
      execute format('insert into %s default values', p_tbl);
      v_raw := 'allowed';
    elsif p_op = 'UPDATE' then
      select a.attname into v_col from pg_attribute a
       where a.attrelid = p_tbl::regclass and a.attnum > 0 and not a.attisdropped and a.attidentity = '' and a.attgenerated = ''
       order by a.attnum limit 1;
      execute format('update %1$s set %2$I = %2$I where false', p_tbl, v_col);
      v_raw := 'allowed';
    elsif p_op = 'DELETE' then
      execute format('delete from %s where false', p_tbl);
      v_raw := 'allowed';
    end if;
  exception when others then
    v_raw := sqlstate;
  end;
  execute 'reset role';
  if p_expect = 'hidden' and v_raw in ('0', '42501') then return 'hidden'; end if;
  if p_expect = 'allowed' and v_raw ~ '^([0-9]+|allowed)$' then return 'allowed'; end if;
  return v_raw;
end $$;

-- api_service (a plain role, not covered by Basejump's grants) is used as a persona by tests.err_as / matrix_check.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'api_service') then
    execute 'grant usage on schema tests to api_service';
    execute 'grant execute on all functions in schema tests to api_service';
  end if;
end $$;

-- sm_operator (feature 002) is used as a persona the same way: tests.err_as / matrix_check run as it.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'sm_operator') then
    execute 'grant usage on schema tests to sm_operator';
    execute 'grant execute on all functions in schema tests to sm_operator';
  end if;
end $$;

------------------------------------------------------------------------------------------------------------
-- Part 2: the fixture itself (T021). Fails until migrations 01-10 and 11 exist; these are the world's own checks.
------------------------------------------------------------------------------------------------------------
begin;
select plan(17);

select tests.seed_or_diag();

select is(tests.q($$select count(*) from app.child where first_name in ('C1','C2','C3')$$), '3',
  '[SC-004] fixture: three children C1, C2, C3');

select is(tests.q($$select count(*) from app.guardianship g join app.child c on c.id = g.child_id
            where c.first_name in ('C1','C2') and g.adult_id = tests.uid('alice') and g.is_managing and g.status = 'active'$$), '2',
  '[SC-004] fixture: Alice is the active managing guardian of both C1 and C2');

select is(tests.q($$select g.relationship is null from app.guardianship g where g.id = tests.gship_id('C2','alice')$$), 'true',
  '[FR-033] fixture: Alice left her relationship to C2 blank');

select is(tests.qrows($$select c.first_name from app.guardianship g join app.child c on c.id = g.child_id
     where g.adult_id = tests.uid('bob') and g.status = 'active'$$),
  'C1',
  '[SC-004] fixture: split household, Bob is a guardian of C1 and not of the sibling C2');

select is(tests.q($$select g.status::text || '/' || (g.ended_by_adult_id = tests.uid('alice'))::text
             from app.guardianship g where g.id = tests.gship_id('C1','gus','removed')$$),
  'removed/true', '[US3-1] fixture: Gus was removed from C1 by Alice');

select is(tests.q($$select count(*) from app.guardianship where adult_id = tests.uid('gus') and status = 'active'$$), '0',
  '[FR-021] fixture: Gus has no active guardianship');

select is(tests.q($$select count(*) from app.guardianship g join app.child c on c.id = g.child_id
            where c.first_name = 'C3' and g.adult_id = tests.uid('dana') and g.is_managing$$), '1',
  '[SC-004] fixture: Dana is the managing guardian of C3');

select is(tests.q($$select tests.invite_status('evan')$$), 'pending', '[US2-1] fixture: Evan holds a pending invite for C3');

select is(tests.q($$select i.status::text || '/' || (i.accepted_by_adult_id is null)::text
             from app.guardian_invite i where i.id = tests.invite_id('fay')$$),
  'pending/true', '[US2-3] fixture: Fay still holds a pending invite (025: nothing waits for a confirmation)');

select is(tests.q($$select count(*) from app.guardianship where adult_id = tests.uid('fay')$$), '0',
  '[FR-018] fixture: Fay has no guardianship until she accepts');

select is(tests.q($$select count(*) from app.adult where id in (tests.uid('olga'), tests.uid('nina'))$$), '1',
  '[SC-004] fixture: Olga has a profile, Nina (auth user only) has none');

select is(tests.q($$select count(*) from auth.users where id = tests.uid('nina')$$), '1',
  '[SC-004] fixture: Nina exists as an auth user');

select is(tests.q($$select count(*) from auth.sessions where user_id = tests.uid('alice')$$), '1',
  '[FR-021] fixture: Alice has one live session; the second ("revoked") session row is gone');

select is(tests.q($$select count(*) from app.push_registration where adult_id in
             (tests.uid('alice'), tests.uid('bob'), tests.uid('gus'), tests.uid('dana'))$$), '4',
  '[FR-024] fixture: four push registrations');

select is(tests.q($$select count(*) from app.consent_event where granted and wording_version = 'push.guardian_notices.v1'
             and adult_id in (tests.uid('alice'), tests.uid('bob'), tests.uid('gus'), tests.uid('dana'))$$), '4',
  '[FR-034] fixture: each registration carries a granted consent record');

select is(tests.q($$select count(*) from app.push_outbox$$), '0',
  '[FR-024] fixture: registered last, so the seed queued no push');

select is(tests.q($$select count(*) from app.notice where recipient_adult_id = tests.uid('gus')$$), '2',
  '[FR-025] fixture: Gus holds the two notices of his own add and removal (025: accepting joins at once, so no awaiting-confirmation notice)');

select * from finish();
rollback;
