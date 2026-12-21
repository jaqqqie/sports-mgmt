# 026 — No second sign-in for admins

**Lane:** full — sign-in and MFA, access rules (every admin permission checks MFA today), and a migration that drops tables.

## What and why

Org admins, treasurers, registrars and league admins currently set up and pass a passkey or authenticator-code check before
any admin screen opens. The owner approved dropping it (roadmap 6c): an admin who has signed in with their email code goes
straight to the admin screens. We remove the feature entirely, not switch it off (owner's choice, 2026-12-20).

## Done when

- A1. An admin, treasurer, registrar or league admin who has only signed in with the email code can read and change
  everything their role allows, on the phone and through the API: no setup, check or "confirm it's you" screen anywhere,
  chat included.
- A2. Isolation is unchanged: each of those roles in org A (or league A) still gets nothing from org B (league B).
- A3. The one-time "admin updates" notifications prompt still appears once, before the first admin page, for people
  who receive admin updates.
- A4. Nothing in the database, API, app, phone flows or demo seed refers to a second sign-in step. `react-native-passkey`
  and `@sm/test-authenticator` are gone. Past activity entries about the second step still show.
- A5. `docs/rules.md`, the ADRs and the release blockers say this.

## Out of scope

- Anything replacing the check (shorter sessions, re-confirming before payouts). This could be a later brief.
- Hosted gotrue settings and factors that already exist in gotrue. Nothing reads them anymore; we leave them as they are,
  so sign-in can't be affected.
- The JWT `aal` pass-through in `verify-jwt.ts` (harmless, used by no decision).

## Plan

**Approach.** One migration removes freshness from every gate and drops the MFA machinery. Then delete the API's MFA
surface, the app's screens and the test scaffolding. Old audit rows and notices stay untouched (audit is append-only),
so their enum labels and activity wording stay. `AdminGate` keeps only its non-MFA work: loading or error for `me`, the
focus rule, and the notifications prompt.

**Migration `20261220000082_82_remove_admin_mfa.sql`** (bodies copied from `pg_get_functiondef`, changed lines marked `-- 026`):
- Re-create without the `needs_mfa`/`mfa_fresh` clause or the `SM016` raise: `authz.my_org_ids_with`,
  `authz.my_team_ids_with`, `authz.my_league_ids_with`, `app.require_permission`, `app.require_team_permission`.
- New `authz.my_admin_area_league_ids()`: the leagues of `authz.my_admin_area_org_ids()`, granted to `authenticated`.
  Policies `organization_select` and `league_select` switch to `authz.my_admin_area_org_ids()` and
  `authz.my_admin_area_league_ids()`.
- Re-create without `needs_mfa`: `app.accept_admin_invite` (no `needsMfa` param),
  `app.lookup_admin_invite`/`app.lookup_league_invite` (drop the `role_needs_mfa` column, re-grant),
  `app.assert_role_definitions`, `ops.define_role` (drop `p_needs_mfa`), `ops.role_definition_json`,
  `ops.org_overview`/`ops.league_overview` (drop the `mfa` column).
- Drop:
  - `app.reset_admin_mfa`, `ops.reset_mfa`, `app.my_mfa_status`
  - every `app.mfa_*` function, `app.mfa_fresh_for`, `authz.mfa_fresh`
  - `authz.my_admin_area_{org,league}_ids_mfa`, `authz.my_mfa_managed_adult_ids`
  - `app.subject_org_ids`, `app.subject_league_ids`, `app.notify_subject_orgs_admins`, `app.end_adult_sessions`,
    `app.role_requires_mfa` (all their callers are MFA functions; checked on the live database)
  - tables `app.mfa_check`, `app.mfa_failure`, `app.mfa_factor`, and type `app.mfa_kind`
- Delete the `admin_mfa.manage` rows from `app.role_permission` and `app.permission`. Drop constraints
  `permission_admin_area_needs_mfa` and `role_mfa_named_pin`, then the columns `app.role.needs_mfa` and
  `app.permission.needs_mfa`.
- Kept: enum labels `admin_mfa.manage` (permission_key) and `admin_mfa_*` (notice_kind); the `admin.mfa_*` audit actions
  and how `app.league_activity` renders them.

**API and contracts.**
- Delete `/v1/mfa/*`, `POST /admin/orgs/:orgId/admins/:membershipId/reset-mfa` and the operator `mfa:reset`, with
  `src/mfa/`, `db/queries/mfa.ts` and the auth-admin `listFactors`/`deleteFactor`.
- `authz.ts` gates become "held, else 404".
- Config loses `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_ORIGINS` and `MFA_TOTP_ISSUER`; the AASA file loses `webcredentials`.
- Contracts remove:
  - `api/mfa.ts`
  - error codes `mfa_required` (SM016), `mfa_already_enrolled` (SM020), `mfa_invalid`, `mfa_locked`
  - fields `needsMfa`, `secondStep`, `can.resetSecondStep`, `needsCheck`
  - `admin_mfa.manage` from the staff permissions
- Kept for history: the `admin.mfa_*` activity actions with their `method`, and the `admin_mfa_*` notice kinds.

**App.** Delete `src/mfa/`, MfaCheck, MfaSetup, TotpSetup, CantUse, gateState, ResetSecondStepDialog and ChatMfaNeeded,
and every `mfa_required` branch. The Manage root shows admin sections at once. Remove `webcredentials:` and the
dependency. The notifications prompt's wording drops its second-step line.

**Rules kept.**
- I: every gate still names a permission, held through an active membership; the persona × table matrix loses the 3
  dropped tables and keeps two-org coverage.
- IV: no audit row is changed or deleted.
- Additional Constraints: the "Admin authentication" constraint is removed (owner approval; rules v2.1.0), and the
  risky-areas line reads "sign-in".
- XI: no new screens.

**Decision record.** ADR 0026 "No admin second sign-in step" supersedes 0011. 0004 and 0010 get dated amendment notes.

**Release blockers.**
- Close 7, 8, 11 and 15: they are moot.
- Close 14: its MFA limit is no longer used.
- Narrow 9 to its LISTEN part.
- Phone flows changed here are recorded as unrun: this machine has no simulator.

**Tests first** (a separate agent; each fails today):
- T1 pgTAP `110_no_second_step.sql`:
  - Org admin, treasurer and registrar of org A, the head coach and a league admin, each with a plain session, run a
    read and a command of each permission family. Org B and league B still give nothing or SM001.
  - No live `app`/`authz`/`ops` function mentions `mfa_fresh`, `app.mfa_` or `SM016`.
  - The tables and columns are gone, and `admin_mfa.manage` has no row.
- T2 API `no-second-step.test.ts`:
  - A new org admin with no factor gets 200 on admin reads and a season create, and a league admin reads their league.
  - Org A's admin gets 404 on org B.
  - `/v1/mfa/enroll` and `reset-mfa` answer 404.
- T3 jest:
  - Opening an admin page as an admin shows it directly.
  - The prompt shows once for `receivesUpdates`, and never for a registrar.
  - A coach who is also an admin sees the org sections on the Manage root.

**Measured:** function callers, policies and constraints come from the live local database at migration 81. Unmeasured:
nothing the design depends on. No credentials needed.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Tests first (T1–T3), shown failing (separate agent); excluded with TEMPORARY (tests-first) markers
- [x] Contracts (done inline so both lanes build against them)
- [x] Docs: rules v2.1.0, ADR 0026 + notes on 0004/0010/0011, release blockers 7/8/11/14/15 closed and 9 narrowed, roadmap, staging, demo-data, README
- [x] Pre-existing: `integ-wiring.test.ts` count-guard stub used `\x1b` (dash can't expand it); octal now. Logged in lessons.
- [x] Lane A: migration 82, API, 60 pgTAP files, integration tests, config (supabase, render, staging env)
- [x] Lane B: app, e2e runner/flows/seed, package removals (flows unrun: no simulator)
- [x] Consent wording v3 (migration 83, contracts, ADR 0009, tests); role descriptions lose "Needs the Face ID step."
- [x] Removed the `admin-mfa` selection area; `sc005-admin-gate` left INTEG_CORE (file deleted; org-/coach-isolation cover its 404 cases)
- [x] verify --quick green; security review (nothing to fix; notes → release blocker 41); code review (3 findings, all
  fixed: stale acceptance/reset notice sentences, old notices' `needsMfa` kept as history-only, admin consent accepts v2
  from older builds)
- [x] Full check, `VERIFY_E2E=0` (NOT green by definition: no simulator here): static, types/lint/unit/build, release
  bundle, db lint, advisors, pgTAP all ok; integration: 4 files pinned the old role descriptions, fixed and re-run (66/66)

### Changed after approval

- 2026-12-20: migration 82 also writes one operator `role.changed` audit entry per role that lost `admin_mfa.manage` (the
  unaudited-change guard requires it) and re-creates trigger `permission_assert_definitions` without `needs_mfa`.
- 2026-12-20: migration 83 drops "Needs the Face ID step." from the org_admin, registrar and treasurer descriptions
  (shown on invite screens), one audited `role.changed` each.

- 2026-12-20: SM016 and SM020 stay in the contracts' SM list as retired codes mapped to `internal`, and
  `admin_mfa.manage` stays in `PERMISSION_KEYS`. The database enum keeps that label, and the contract tests pin a
  gap-free code list; codes are not reused.
- 2026-12-20 (owner decision): the admin notifications prompt drops "change their second sign-in step", so its consent
  wording becomes `push.admin_notices.v3` (Principle VII). Migration 83 accepts v3 and counts it for chat pushes;
  existing v2 consents keep working (v2 covered more).

### Deferred

- The chat reads (`app.chat_room_access`, `app.chat_my_rooms_core`, `app.my_chat_rooms`) still carry a `needs_check`
  branch. It can no longer be true (holding and having a permission are the same now), and the API ignores it.
  Removing it changes return types of three chat reads: a later cleanup, not worth the risk here. (A4 is met
  everywhere else.)
- `SUPABASE_PUBLISHABLE_KEY` is still required by the API config though nothing reads it now: a config cleanup.
- Phone flows changed here are unrun: release blocker 40.
