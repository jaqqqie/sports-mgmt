# Tasks: Accepting an invite takes effect at once (025)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md)

Plan approved by the owner 2026-12-20, after PR #50 (024) merged. Built on `main` with 024 in it.

Simulators are paused: no simulator or Maestro runs. Checks are `scripts/verify --quick` and `VERIFY_E2E=0 scripts/verify` (not green).

Only the orchestrator edits this file. Lanes are split by file boundary (plan "Lanes and sequencing").

## Stage 4: new acceptance tests (tester, before the code)

- [x] T001 New pgTAP tests written to `supabase/tests/pending-025/`: `109_invite_accept_direct.sql` (FR-001 to FR-006, FR-009, FR-010, SC-002, SC-004, every invite kind) and `110_close_waiting_acceptances.sql` (FR-011). Fixture helpers they need go in a file there for lane A to paste.
- [x] T002 New API test `apps/api/test/integration/invite-accept-direct.test.ts` (line 1 `// areas: …` per contracts §11), including: a password sign-up for an invited address gets no session (plan, spike S1).
- [x] T003 New mobile tests: the accept screens' wrong-address, no-email and joined views (light and dark, `expectAccessible`), the stack tests in contracts §9.3, and the SC-003 wording guard. Marked with a `TEMPORARY (stage 4 → 6)` exclusion where they cannot compile yet.

## Lane 0: contracts package (first; lanes B, C, D compile against it)

- [x] T010 `packages/contracts/src/**` per contracts §2, §4, §8.3, §8.4: error codes SM058/SM059, lookup and accept shapes, email-only contact, removed acceptance schemas and notice targets, push bodies, consent wording version. Update `packages/contracts/test/**` (incl. the "SM058 is not ours" pins → SM060).

## Lane A: database

- [x] T020 Migration `20261220000079_79_invite_accept_direct.sql` per data-model §2 to §6 and contracts §1: helpers (`app.invite_address_state`, `app.mask_email`), trigger bodies, lookup/accept/decline/create bodies for guardian, org, operator and league invites, FR-010 at accept, notices and audit, drops.
- [x] T021 Migration `20261220000080_80_close_waiting_acceptances.sql` per data-model §7 (FR-011).
- [x] T022 pgTAP fixtures in `supabase/tests/database/00001_helpers.sql` per contracts §11, then every pgTAP file listed there changed; `062` deleted; move T001's files in from `supabase/tests/pending-025/` and make them pass.
- [x] T023 Full pgTAP suite and `db-lint`/advisors clean on a fresh reset; create the hand-off marker for lanes B and D as the last step.

## Lane B: API

- [x] T030 Routes and queries per contracts §3, §5, §6, §9.6: `apps/api/src/routes/{invites,admin-invites,admin}.ts`, `db/errors.ts`, `db/queries/*`; six routes removed.
- [x] T031 Operator CLI per contracts §10 (no `--phone`).
- [x] T032 API tests: helpers and every integration and unit file in contracts §11 changed; T002's file passes (needs lane A's marker).

## Lane C1: mobile accept screens, forms, wording, domain sentences

- [x] T040 `packages/domain/src/{activity,orgActivity}.ts` and tests per contracts §8.2.
- [x] T041 Wording and notice text per contracts §8.1, §8.4, §9: `features/staff/wording.ts`, `features/notices/noticeText.ts`, `features/coach/**` consent ask.
- [x] T042 Invite forms email-only per contracts §9.4 (guardian, admin, staff forms, `inviteContact.ts`).
- [x] T043 Accept screens per contracts §9.2 and §9.3 (wrong address, no email, joined views, landings, "Sign out and use another email"); fake API and fixtures; T003's tests pass and their exclusions are removed.

## Lane C2: mobile deletions and openers

- [x] T050 Delete both confirm screens and their tests; remove confirm entry points and waiting rows: notices openers and notice detail, push handler, Home "Needs you", Manage "To do", Guardian list, Admins card, Org page, Staff page, child profile, `api/{client,keys}.ts`, `features/admin/adminApi.ts` (contracts §9.1, §9.5). Change the mobile tests listed in contracts §11 that belong to these files.

## Lane D: e2e code (no simulator)

- [x] T060 `e2e/runner/{harness,seed-demo,plans-001,plans-002,plans-006,plans-007}.ts`, `e2e/selection/areas.ts`, `e2e/test/**` per contracts §11. If `e2e:validate` fails because a flow names a removed test id, edit that flow YAML to the new contract as a best effort (it cannot be run) and list each edited flow in the report. `seed:demo` runs clean against lanes A and B.

## Lane E: docs

- [x] T070 Spec amendments in 001, 002, 006, 007, 016, 020 (plan "Spec amendments"), each marked "Changed by 025 (2026-12-20)".
- [x] T071 `docs/release-blockers.md`: row 31(b) no longer applies; new row 39 (phone flows from contracts §11, the VoiceOver and largest-text check of the new views, the "Confirm email" dependency and the hosted check). `docs/demo-data.md`, `specs/002-org-admin-mfa/quickstart.md`. ADR 0025 status → Accepted.

## Stage 6 and 7

- [x] T080 Reviews in parallel: security-reviewer, principal-engineer, tester audit, converge report. One fix round.
- [x] T081 `VERIFY_E2E=0 scripts/verify` once on the final tree, 2026-12-20 (not green: phone flows paused). Static, unit, release bundle, db reset, db lint, advisors and pgTAP passed; integration "all": 97 of 98 files, 1380 of 1381 tests. One failure: `office-staff-remove.test.ts` FR-014, a 15 s timeout (load 5.4 at start, 3.2 at end, 2 to 3 other checkouts' runs); the same test timed out in 024's run. Alone: 20 of 20. Its limit is now 30 s. No second full run.
- [ ] T082 Deferred (release row 39): repair and run the phone flows in release row 39 when simulators return.
- [ ] T083 Deferred (owner, release row 39): TestFlight pass on staging after deploy: invite a new address as guardian and as coach, accept, land inside.
