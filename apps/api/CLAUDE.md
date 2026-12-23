# apps/api

Hono API. Every request runs in Postgres as `authenticated` with the caller's claims, so RLS decides what it sees.

## Routes and contracts

- A new payload key, notice param or response field is added to every schema it passes through in `packages/contracts` (the endpoint, the notice params, the activity item, the error envelope), in the same change as the server code that produces it.
- For each table a new route reads, check the caller's role can read it under RLS. If it can't, use a granted definer read function (see `supabase/CLAUDE.md`), never a TypeScript copy of a database rule.
- Roles are data: no role key or label in server or shared code (`scripts/checks/no-role-literals.sh`).
- Timestamps go to postgres.js as text, or microseconds are lost (`scripts/checks/no-timestamptz-param.sh`).

## Integration tests (`test/integration`)

- Line 1 names the areas the file asserts (`// areas: rosters, teams`), not the ones its set-up passes through. The PR check chooses files by them.
- They need the local stack up, and they leave rows behind: one agent at a time, and never while database tests (pgTAP) run.
- They set the `api_service` password themselves. Only an API you start by hand needs it set again after a reset (the snippet in `specs/001-family-profiles/quickstart.md`).
- A test that calls an existing endpoint follows its rules: read its validation, its order of refusals and whether its list is paged (`nextCursor`) first.
- Access tests use two organizations and prove one cannot see or change the other's records.
- A lost, repeated or reordered row is a bug until shown otherwise, even if the test passes when run alone. A timeout or set-up error under load can be load: re-run that file alone, don't re-run the suite.
- Don't assert whole response objects or list lengths when the test is about one field.
