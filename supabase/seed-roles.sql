-- Local only: sets the api_service password for this run. No value is committed; the harness generates a random
-- one per run and passes it as a psql variable through the local superuser connection:
--   psql "$SUPERUSER_URL" -v api_service_password="$PW" -f supabase/seed-roles.sql
-- (Hosted: set the password in the dashboard or SQL editor; see data-model §8 step 1.)
alter role api_service password :'api_service_password';
-- The local `postgres` role is not a superuser; let it SET ROLE api_service (pgTAP and the harness do).
grant api_service to postgres with set true;
