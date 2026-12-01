-- 01 schemas and roles (data-model §1, §8). Forward-only: never edit once pushed.

create schema if not exists app;      -- domain tables and command functions
create schema if not exists authz;    -- authorization functions only
create schema if not exists audit;    -- append-only audit tables

-- The API's own login role. The password is set out of band (supabase/seed-roles.sql locally; the dashboard or
-- SQL editor when hosted). No password here: until one is set the role cannot log in.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'api_service') then
    create role api_service login noinherit nobypassrls nocreatedb nocreaterole;
  end if;
end $$;

-- The API switches to `authenticated` per request (set_config('role', ...)), so api_service must be a member.
grant authenticated to api_service;

-- Schema access: authenticated uses all three (RLS and grants do the rest); api_service only needs `app` for the
-- push dispatcher; anon and service_role get nothing.
revoke all on schema app, authz, audit from public, anon, authenticated, service_role, api_service;
grant usage on schema app, authz, audit to authenticated;
grant usage on schema app to api_service;

-- Default privileges: every grant is explicit.
alter default privileges in schema app, authz, audit revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema app, authz, audit revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema app, authz, audit revoke all on functions from public, anon, authenticated, service_role;
-- PUBLIC's built-in EXECUTE on new functions can only be removed globally for the owning role.
alter default privileges for role postgres revoke execute on functions from public;

-- The Data API is never used (ADR 0001): GraphQL goes too.
drop extension if exists pg_graphql;
