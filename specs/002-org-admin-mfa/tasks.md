# Tasks: Org admin with MFA

**Input**: `specs/002-org-admin-mfa/` — spec.md (approved 2026-11-30), plan.md (approved 2026-12-01 by the orchestrator under the user's explicit delegation of 2026-11-30: "use your best judgement and i trust your recommendations on any questions"; the user confirms or reverses at their next review), research.md, data-model.md, contracts/ (api, links, push), quickstart.md; ADR 0010, 0011.
**Prerequisites**: local stack per CLAUDE.md (Docker); spike S1 done (research.md); `supabase/config.jsonc` already carries the S1 edits.

**Tests**: required (constitution). Phase 2 tasks marked **(tests-first)** are written by `tester` agents from the spec and plan, tagged `[FR-xxx]`/`[USn-m]`/`[SC-00x]`, and must fail for the right reason before the matching Phase 3 implementation lands. Mobile screen tests are written first by the mobile lanes themselves (same lane, tests before screens).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel with other [P] tasks in the same phase (different files, no unfinished dependency)
- **[USn]**: user story (US1 first admin + MFA, US2 co-admins, US3 lost phone)
- Plan lane IDs (C1, T-DB-1 …) in brackets.

## Single owners for shared files

| File(s) | Owner task |
|---|---|
| `supabase/config.jsonc`, `supabase/seed-roles.sql`, `supabase/migrations/20261201*` | T020 (T-DB-1), T021 (T-DB-2) |
| `supabase/tests/database/*` | T010 (tests-first) then T020/T021 fix only test-world helpers they own (`00001_helpers.sql` world functions) |
| `packages/contracts/**`, `packages/domain/src/orgActivity.ts`, `packages/test-authenticator/**` | T001 (C1) |
| `apps/api/src/{app,config,index}.ts`, `apps/api/package.json` (incl. the `operator` script stub `tsx src/operator/cli.ts`), `src/middleware/rate-limit.ts`, `src/db/errors.ts` (all new code messages), `src/db/queries/mfa.ts`, `.env.example` | T030 (T-API-1) |
| `apps/api/src/routes/{admin,admin-invites,links,push-registrations}.ts`, `src/db/queries/{admin,me,notices}.ts`, `src/links/{aasa,assetlinks}.ts`, `src/admin/maintenance.ts` | T031 (T-API-2) |
| `apps/api/src/operator/**` | T032 (T-API-3) |
| `apps/api/test/integration/*` (new 002 files), `apps/api/test/unit/*` (new/edited 002 files) | T011 (tests-first) |
| `apps/mobile/package.json`, `app.config.ts`, `metro.config.js`, `src/mfa/**`, `src/features/admin/{AdminGate,MfaSetup,TotpSetup,RecoveryCodes,MfaCheck,CantUse,AdminNotificationsPrompt}.tsx`, `src/auth/secure-storage.ts` (all new SECURE_KEYS for 002), `src/push/registration.ts` (admin consent helpers), `test/fake-api/mfa.ts` | T040 (T-MOB-1) |
| `apps/mobile/src/app/**` (tabs layout, admin routes, admin-invite modal, `_layout.tsx`, `+native-intent.tsx`), other `src/features/admin/*`, notices, account screen, `src/api/keys.ts`, `src/auth/pendingInvite.ts`, `src/onboarding/captureInvite.ts`, `test/fake-api/admin.ts` | T041 (T-MOB-2) |
| `e2e/**` (incl. `e2e/package.json`) | T012 (tests-first), then T051 |
| `specs/002-org-admin-mfa/tasks.md`, `spec.md` | orchestrator only |

---

## Phase 1: Contracts, shared packages and spikes (parallel) [C1, S2, S3]

**Gate**: `scripts/verify --quick` green; S2/S3 results written into research.md §Remaining spikes.

- [x] T001 [P] [C1] `packages/contracts`: new `src/api/admin.ts`, `src/api/mfa.ts`; edits to `account`, `notices`, `push-registrations`, `index`, `errors` (SM016–SM021 + API codes), `links` (`/a`, `buildAdminInviteUrl`) per contracts/api.md and links.md; tests (errors length, schema round-trips, link rows). `packages/domain/src/orgActivity.ts` + test. New package `packages/test-authenticator` (`@sm/test-authenticator`: soft authenticator, CBOR, `totpCode`) per plan Appendix A, its test verifying signatures with `node:crypto.verify`.
- [x] T002 [P] [S3] DB facts (research.md §S3 a–d): privileges on `auth.mfa_factors` / `auth.mfa_amr_claims` as owner and from a definer function; fixture inserts; `sm_operator` role membership and `pg_has_role`; gotrue TOTP previous-step acceptance. Record results; adjust data-model.md only if a fact contradicts it (note it in research.md).
- [x] T003 [P] [S2] Mobile/e2e facts (research.md §S2 a–c): `react-native-passkey@~3.6.2` builds in the Release simulator build and `isSupported()` doesn't crash (else `react-native-passkeys`); Maestro `runScript` http fetch of a TOTP from a local helper on the iOS 26.5 simulator; 4-tab bar on the SE at the largest text size. Record results.

## Phase 2: Tests first (parallel, after T001) [tests-first]

- [x] T010 [P] (tests-first) pgTAP: `00001_helpers.sql` world + personas + `matrix_tables()` rows (data-model §9), `010` pinned counts, `021`, `030` matrix, `031` (SC-004), `032` (SC-005), `041`, `056`–`059`, `061` per plan §Testing strategy. Fails because migrations 14–23 don't exist.
- [x] T011 [P] (tests-first) API: unit tests (`mfa-recovery-codes`, `config`, `log-redaction`, `push-message`, `aasa`) and integration tests (`mfa-enroll`, `mfa-verify`, `mfa-lockout`, `mfa-recovery`, `admin-invites`, `admins`, `org-isolation`, `sc005-admin-gate`, `sc006-admin-events`, `admin-consent`, `operator-cli`) + `_util.ts` personas. Fails on missing routes/modules.
- [x] T012 [P] (tests-first) e2e: the 20 flows in plan §Maestro e2e, `_lib` subflows, `TESTIDS.md` (Appendix B), runner `plans.ts`/`harness.ts`/`run.ts` (MAIN regex, SE smoke, TOTP helper server, operator helpers, e2e passkey link). Runner unit tests pass; flows fail on missing screens.

## Phase 3: Implementation (parallel lanes)

- [x] T020 [US1] [T-DB-1] Migrations 14–20 (enums, league/org, memberships, invites, MFA tables, authz functions, RLS) per data-model §1–§5, §8; `seed-roles.sql` (`sm_operator`); keep config S1 edits. Make `010`, `021`, `030`, `031` pass.
- [x] T021 [US1] [T-DB-2] Migrations 21–23 (commands for invites/admins/MFA attestation, notices/consent/`dispatch_claim` per purpose, `ops.*`) per data-model §6–§7. Make `032`, `041`, `056`–`059`, `061` pass. → T020
- [x] T030 [P] [US1] [T-API-1] `config.ts` (WEBAUTHN_* = LINKS_HOST), `mfa/{gotrue-mfa,verifier,service,recovery-codes}.ts`, `admin/auth-admin.ts` (+listFactors, deleteFactor), `db/as-service.ts`, `routes/mfa.ts`, rate-limit rules, error messages, mount in `app.ts`; unit tests green.
- [x] T031 [P] [US2] [T-API-2] `routes/{admin,admin-invites}.ts`, `db/queries/{admin,mfa,me,notices}.ts`, consent edit in `push-registrations.ts`, links `/a` + AASA/assetlinks (`webcredentials`, `get_login_creds`), `admin/maintenance.ts` (daily `app.mfa_cleanup()`); unit tests green.
- [x] T032 [P] [US1] [T-API-3] Operator CLI `apps/api/src/operator/{cli,commands,config}.ts` + `operator` script (12 commands per quickstart.md).
- [x] T033 [T-API-4] Integration tests green against the stack (serialised DB use). → T021, T030–T032
- [x] T040 [P] [US1] [T-MOB-1] Passkey client (`native` via react-native-passkey, `software` via @sm/test-authenticator, Metro alias by `APP_VARIANT`), `mfa/client.ts`, `AdminGate` state machine + gate screens (Face ID setup, authenticator fallback, recovery codes, check, can't use, admin notifications prompt) per mockups 2/2b/3/4/8; screen tests first; `app.config.ts` webcredentials.
- [x] T041 [P] [US2] [T-MOB-2] Admin tab (only when `admin.orgCount > 0`), org page 5A, activity, invite co-admin (share sheet), admin detail (reset, remove), confirm acceptance, leave, accept-admin-invite modal, pending-invite kind, notice text/targets for new kinds, Account admin-notices switch, removed-while-open handling; screen tests first.
- [x] T050 [US3] Wire US3 end to end: recovery-code and co-admin reset paths through T030/T031/T040 (owned by those lanes; this task is the cross-lane check that `admin-us3-*` flows pass).
- [x] T051 [T-E2E-2] e2e flows green on the e2e build (`scripts/verify --flows admin-` while building). → T033, T040, T041

## Phase 4: Verify, review, docs

- [x] T060 `scripts/verify` full green; `speckit-converge`; tester audit (no UNCOVERED). Timings SC-001–003: a runbook (`verification/timings-runbook.md`, per /feature stage 2e) for the user's stopwatch pass; `verification/timings.md` records Maestro run times now and the user's times later (unmeasured until then).
- [x] T061 security-reviewer + principal-engineer in parallel; fixes; full verify again.
- [x] T062 [T-DOC] `docs/release-blockers.md` (plan §Release blockers 1–5), CLAUDE.md operator command line, `verification/passkey-device-check.md` (manual S4 runbook), ADR 0010/0011 stay Proposed until the user approves; release blockers also get: screen-reader pass extended to 002's screens (item 2), and the TOTP lockout gap (FR-008 is enforced only through our API; a direct gotrue TOTP verify is limited per IP only — fix with a gotrue MFA verification hook or our own verifier).

## Dependencies

{T001, T002, T003} → {T010, T011, T012} → {T020→T021, T030, T031, T032, T040, T041} → T033 → T050/T051 → T060 → T061 → T062. Tests first is strict: T020 starts only after T010's files exist and fail for the right reason; T030–T032 after T011; T051 after T012. T032 uses the `operator` script stub T030 adds (T032 starts after T030's first commit-free hand-off, or adds nothing to package.json itself).

## Follow-ups found during implementation (orchestrator)

- [x] T063 [US1] Account: turning "Notifications on this phone" (guardian notices) off must keep the push registration while admin notices are on, and record only the guardian-notices no (contracts/api.md consent section). Today `disablePush` drops the registration, silencing admin notices too. Owner: mobile follow-up (apps/mobile/src/app/(tabs)/account/index.tsx, src/push/registration.ts) + a jest test.
- [ ] T064 DEFERRED by the user 2026-12-01 (see spec Out of Scope / Follow-ups). USER STEP (agents were denied access to this file by permission settings): add to `apps/api/.env.example` the new API settings: `SUPABASE_PUBLISHABLE_KEY=`, `WEBAUTHN_RP_ID=links.example.invalid` (must equal `LINKS_HOST`), `WEBAUTHN_RP_ORIGINS=https://links.example.invalid` (comma list), optional `MFA_TOTP_ISSUER=` (defaults to the app display name). Startup fails without the required ones.

## Phase 5: Drop recovery codes (user decision 2026-12-01, option A)

Spec rows "Recovery codes dropped", "FR-009 followed as written", "Release blocker 12 accepted" (spec.md, Changed after approval). Contracts and `packages/domain` already trimmed by the orchestrator (no `recovery_code` method, no `recoveryCodesRemaining`, no `recoveryCodes` on verify, no recovery routes/schemas, no `recovery_code_invalid`, no `admin.mfa_recovered` / `admin.recovery_codes_replaced`).

- [x] T065 [P] [server] Migrations 20261201* (unshipped, edited in place), pgTAP, API routes/service/queries, API unit + integration tests, and data-model.md / contracts/{api,push}.md / ADR 0011 / research.md: remove recovery codes end to end; FR-008 counts passkey and authenticator tries only.
- [x] T066 [P] [mobile] Remove the recovery-codes screen and code entry; "I can't use Face ID here" explains co-admin reset and the Sports app team; FR-009 authenticator button only when a passkey can't be saved; FR-011 backup-admin card on the org page; screen tests first.
- [x] T067 [e2e] Flows, `_lib` sub-flows, runner checks and TESTIDS.md for T065/T066 (delete admin-us3-01-recovery-code; FR-011 card in admin-us1-01); flows green. → T065, T066
- [x] T068 [docs] plan.md, quickstart.md, verification runbooks (SC-003 by co-admin reset), CLAUDE.md operator line, docs/release-blockers.md (RB12 accepted; support identity-check process for a sole admin's reset).
- [x] T069 Full `scripts/verify` green; reviews of the change. → T065–T068
