# 0003. Tenant-isolation testing

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- Constitution I requires a persona × table test matrix that runs in CI and proves that each role in tenant A can't read or change tenant B's rows. Every new table joins the matrix in the feature that adds it.
- SC-004 requires at least two households, including a split household.
- Supabase's tooling for this is `supabase test db`: pgTAP through `pg_prove`, each file in a rolled-back transaction, against the local stack.
- The Basejump helpers (MIT) provide test users, `authenticate_as` and `rls_enabled`.

## Decision

- **pgTAP is the authority for isolation.** Tests live in `supabase/tests/database/` and run with `pnpm exec supabase test db` in `scripts/verify` (full; and `--quick` when the stack is already up).
- **The Basejump helpers 0.0.6 are vendored** into `00000_supabase_test_helpers.sql`, not fetched from dbdev at test time, so tests stay hermetic and work offline.
- **Our own helper**, `tests.authenticate_as_adult(identifier)`, also creates an `auth.sessions` row and sets the `session_id` claim, because the authz functions check for a live session.
- **The persona matrix** is data: rows of `(persona, table, operation, expected)` in a `tests.matrix` table, looped over by one plpgsql test.
  - SELECT expects a row count. INSERT, UPDATE and DELETE expect `42501`.
  - The slice 001 personas cover two households:
    - a split household, where an adult is a guardian of one sibling but not the other;
    - a removed guardian;
    - a pending invitee;
    - an accepter awaiting confirmation;
    - an outsider with a profile;
    - an auth user without a profile;
    - `anon`;
    - a revoked session.
  - Slice 002 onward adds personas for at least two orgs (constitution: Development Workflow).
- **Catalog guards** (one file) fail the build when:
  - any table in an app schema lacks RLS;
  - any app role has a DML privilege on an app table it shouldn't;
  - a view isn't `security_invoker`;
  - a `SECURITY DEFINER` function lacks `search_path=''`;
  - `public` holds tables;
  - **any table in an app schema is missing from the matrix**.
- **API-level tests use the same personas.** Vitest integration tests use real local Auth sessions, so the API path (FR-028 "by calling the service directly") is covered too.
- **Static and advisory checks**: `scripts/checks/sql-static.sh` runs on every migration edit, and `supabase db lint --schema app,authz,audit --fail-on warning` and `supabase db advisors --type security --fail-on warn` run in full verify.
- CI (when built) runs the same `scripts/verify`. Its timings are unknown until it exists.

## Alternatives considered

- **API-only isolation tests**: they would miss RLS regressions that a future direct path (PowerSync, a portal) would expose.
- **A generated matrix** (TypeScript emitting SQL): another build step. Plain data rows in SQL are reviewable and enough at this size.
- **Installing the helpers through dbdev at test time**: needs network access and extensions (`http`, `pg_tle`) in the test database.

## Consequences

- Adding a table without a matrix row fails verify. That cost is intentional.
- DB tests need Docker. `--quick` skips them when the stack is down and says so. Full verify refuses to run without Docker.
- The matrix gets larger with each slice. It stays one file, extended by each feature.
