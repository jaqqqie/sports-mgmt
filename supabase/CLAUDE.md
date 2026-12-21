# supabase

Migrations in `migrations/`, database tests (pgTAP) in `tests/database/`. Almost everything here is a risky area in `docs/rules.md`: expect the full lane.

## Schema and access

- RLS on every table, with policies that call the shared `authz` functions. Writes only through `app.*` command functions.
- Every function the API calls is granted to `authenticated`. (`api_service` is NOINHERIT and runs each request as `authenticated`, so `has_function_privilege('api_service', …)` is false by design.)
- When a new kind of reader may see only some columns of an existing table, add a definer read function that returns those columns (ADR 0015). Don't add a branch to the table's policy.
- When you add an enum label or a role row, list every live function that branches on it (`pg_get_functiondef` of the current bodies, not old migrations) and check each default case.
- Every new table joins the persona × table matrix in the same change.
- PostgREST and postgres-meta are not started locally; hosted projects must turn the Data API off.

## The local database is shared

- One agent at a time resets the database or runs database-backed tests. Only the agent that owns the migrations runs `supabase db reset`.
- pgTAP runs only on a clean database, straight after a reset: API integration tests leave rows that break its counts. `scripts/verify --quick` skips pgTAP by itself when the database is busy, behind or dirty, and says why.
- Don't reset by hand before a full `scripts/verify`; it resets under its own lock.

## pgTAP

- Fixtures have at least two organizations.
- A control write that sets up a later check runs inside a block that is rolled back, never through a helper that keeps its rows.
- To time a query by hand on a clean database: after a reset, load `00000_supabase_test_helpers.sql` and `00001_helpers.sql` with psql for the `tests.*` helpers.
