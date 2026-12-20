# Tasks: First sign-in email works the first time (024)

Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md)

## Stage-3 findings (pins and lists)

- Settings pin: `apps/api/test/unit/auth-config.test.ts` (code length, expiry, spacing, Magic Link href). It does not pin `enable_confirmations` or the template list, so the config change broke nothing there; T001 extends it.
- No other test, check or flow names `enable_confirmations`, `magic_link` or the template (grep of `apps/*/test`, `e2e/test`, `packages/*/test`, `scripts/checks`).
- `scripts/verify` `templates_fresh` looks only for the Magic Link mount (T005).
- `e2e/selection/areas.ts` already maps `supabase/config.jsonc`, `supabase/templates/**`, `scripts/staging/**`, `scripts/verify` and `docs/**`; the new integration file needs its `// areas: auth` line.
- Phone flows that sign in through the phone's own code request: the 13 flows that call `_lib/enter-code.yaml` and `us1-02-magic-link`. Not run (simulators off); listed in the wrap-up.
- `scripts/checks/test-emails.sh`: test addresses stay on `@example.test`.

## Phase 1: Tests first (tester, write mode)

- [x] T001 Config pins: confirmations on; `confirmation` and `magic_link` share subject and `content_path`; body has `{{ .Token }}`, the builder's href, no `{{ .ConfirmationURL }}`, no http link — `apps/api/test/unit/auth-config.test.ts` (FR-001, FR-002, FR-004, FR-005)
- [x] T002 First-time sign-in on real Auth via Mailpit: one email, subject, code, app link only; code signs in; link token signs in; returning address; resend makes the first code useless — `apps/api/test/integration/first-sign-in-email.test.ts`, `apps/api/test/integration/_mailpit.ts` (US1 1–5, FR-001 to FR-003, SC-002)
- [x] T003 Check comparison: match; stock Confirm signup; confirmations off; wrong expiry or length; missing field is "unreadable"; the script file holds no write verb — `apps/api/test/unit/staging-auth-email-check.test.ts` (US2 1–4, FR-006)

## Phase 2: Build

- [x] T004 `enable_confirmations: true` and the `confirmation` template — `supabase/config.jsonc`
- [x] T005 `templates_fresh` covers the Confirm signup mount — `scripts/verify`
- [x] T006 The hosted check — `scripts/staging/check-auth-email.mjs`
- [x] T007 Staging guide step 3 and "Not verified" — `docs/staging.md`
- [x] T008 Release list row — `docs/release-blockers.md`

## Phase 3: Verify and review

- [x] T009 `VERIFY_E2E=0 scripts/verify` (not green: phone tests skipped by the owner's rule). 2026-12-19: static, unit, pgTAP (12612) passed; integration 96 of 97 files, `first-sign-in-email.test.ts` 4/4; `office-staff-remove.test.ts` FR-014 timed out at 15 s with the machine at load 10–19 from another checkout's runs, and the file passed alone (20/20) at load 3
- [x] T010 Reviews (security, consistency), tester audit, fixes
- [ ] T011 (deferred to the owner, spec "Assumptions") Owner: paste the template into Confirm signup on staging; run the check with `SUPABASE_ACCESS_TOKEN`; sign in with a fresh address in TestFlight (SC-001, SC-003). Settles the Management API field names.
- [ ] T012 (deferred, simulators off, release blocker 38b) When simulators return: run the 13 flows that call `_lib/enter-code.yaml` and `us1-02-magic-link`
