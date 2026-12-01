# 0001. Backend shape and client-to-database access rules

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- The phone app is the product and the only client (constitution XIII; `docs/research/2026-11/05-synthesis.md` §7). There's no Next.js app, so the API can't live in route handlers. It has to be its own service.
- Constitution I requires RLS on every table, and requires writes that involve money, eligibility or more than one org to go through an API that checks the same authorization functions as RLS.
- Research (04 §2.1–2.2) recommended Supabase as the database and auth platform rather than the whole backend, with direct client reads allowed under RLS.
- Slice 001 already needs server-side secrets: invite token hashing, the Expo push access token, and deleting the auth user of someone under 18.
- The team is two people. Every additional data path is another surface to secure and test.

## Decision

- **Supabase** provides Postgres and Auth, both hosted by Supabase (local: Supabase CLI stack). Storage, Realtime and Edge Functions are not used in this slice.
- **`apps/api`** is a standalone Node 22 service using **Hono 4**. It's the **only data path from the app**:
  - It verifies the Supabase access token (JWKS, ES256), opens a transaction, and runs `set_config('role','authenticated',true)` and `set_config('request.jwt.claims',<verified claims>,true)`. Every user query therefore runs under RLS as that user.
  - It connects as a dedicated login role, `api_service` (`NOBYPASSRLS`, member of `authenticated`). It never connects as `postgres` or `service_role`.
  - It uses postgres.js. With a transaction pooler, `prepare: false` is required.
- **The mobile app uses supabase-js for Auth only.** PostgREST is not started locally (see the Consequences note below) and `[api] schemas = []` is kept as belt and braces, `pg_graphql` is dropped, and no table is in the Realtime publication. Domain tables live in schemas `app`, `authz` and `audit`.
- **Writes** go only through `app.*` `SECURITY DEFINER` command functions. App roles have no INSERT, UPDATE or DELETE grants on any table.
- **The service role** (`sb_secret_…`) is used by one module, `apps/api/src/admin/auth-admin.ts`, for Auth Admin user deletion only. It is never used for SQL. Every such call writes a system audit entry.
- **No worker process yet.** Push dispatch and daily maintenance are loops inside the API, claiming rows with `FOR UPDATE SKIP LOCKED`. A separate worker arrives with the first heavy or scheduled job.
- **Hosting** for the API is decided in a later ADR, before the first build that talks to a non-local backend. It must be a Node 22 container host. The API builds with `pnpm --filter @sm/api build` (an esbuild bundle: `apps/api/build.mjs`, `@sm/*` compiled in, npm dependencies external) and starts with `node dist/index.js`.
- **Third-party data flow (Principle IX)**: Supabase receives and stores all application data, including children's names and dates of birth, and adults' emails and phones. It acts as hosting and database processor. Nothing else receives application data through this design, except Expo push (ADR 0008).

## Alternatives considered

- **Direct client reads through PostgREST, with API writes** (04 §2.2): fewer endpoints. But there would be two contracts, and the PostgREST surface (including column exposure, views and RPC) would need its own hardening and tests. Revisit when offline sync (PowerSync) or live views arrive.
- **The client calling PostgREST RPC for commands**: there would be no place for the token secret, the push secret, rate limiting or log redaction.
- **Supabase Edge Functions as the API**: 2 s CPU and a Deno runtime (04 §2.1). Business logic would end up hard to test.
- **Fastify**: viable, but heavier. Its JSON-schema-first style duplicates zod. Hono's `app.request()` makes in-process integration tests simple.
- **Neon/RDS plus a separate auth vendor**: 3–6 extra weeks of build (04 §2.1), and no RLS safety net unless we build one.

## Consequences

- (Spike S1, 2026-11-29) `api.schemas = []` is not a guard: PostgREST falls back to exposing `public`. Locally PostgREST isn't started (`-x postgrest,postgres-meta`); in any hosted project the Data API MUST be turned off in project settings, nothing lives in `public`, and `anon`/`authenticated` have no grants there.
- One typed contract (`packages/contracts`) and one surface to secure. RLS is still the enforcing layer underneath the API, and the pgTAP matrix tests it directly.
- Every screen needs an API endpoint, so there's more API code than with direct reads.
- One network hop is added. The API and the database should be co-located in the same region when hosting is chosen.
- Exiting Supabase stays a weeks-long job, not a rewrite. What's Supabase-specific is `auth.uid()` and `auth.jwt()` in the `authz` functions, plus the `auth.sessions` lookup (ADR 0004).
- Revisit when offline sync, realtime or a web portal needs reads at scale.

## Amendment (2026-11-29)

Spike S1 showed `api.schemas = []` does not stop PostgREST exposing `public`. The decision "the app never reaches the database except through the API" stands, and is now enforced differently: locally PostgREST and postgres-meta are not started (`supabase start -x ...,postgrest,postgres-meta`, in `scripts/verify` and `e2e/runner/run.ts`), and hosted projects must turn the Data API off. This strengthens, not changes, the decision. Also: the API production build is an esbuild bundle because the workspace packages export TypeScript source (see ADR 0006).
