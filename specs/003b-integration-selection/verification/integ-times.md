# API integration tests: time per file (2026-12-09)

One run of `vitest run test/integration` in `apps/api` after `supabase db reset`, on `003b-integration-selection`
(code as merged in 003). Load 3.2 at the start, 4.1 at the end; no other test run beside it.

- Wall clock: 22 min 11 s (20:53:30 to 21:15:41). Sum of file times: 18.6 min (1115 s).
- The other 3.6 min (216 s) is start-up and per-file set-up outside the files' own times: about 2.5 s per file.
- 1225 tests in 88 files, all passed.

## T018: the integration step for the three largest areas (measured 2026-12-09)

The file lists `selectInteg` gives for a change to one route file of each area (real tags after review, import expansion, core set), each run alone after `supabase db reset`, by `vitest run <exact paths>` as `scripts/verify` does.

| Change | Files | Tests | Time | Load (1 min) | Estimate (T015) |
|---|---|---|---|---|---|
| `apps/api/src/routes/admin.ts` | 22 | 344 passed | 6 min 29 s | 4.3 | 7.0 min |
| `apps/api/src/routes/registrations.ts` | 18 | 261 passed | 6 min 29 s | 5.5 | 6.8 min |
| `apps/api/src/routes/staff.ts` | 19 | 247 passed | 6 min 3 s | 3.0 | 6.2 min |

All 88 files: 22 min 11 s. SC-001's 6 min is missed by 3–29 s on these three areas; every other area is below it (`selection-trials.md`).

## Per file (all 88, one run)

| File | Seconds |
|---|---|
| office-staff-remove.test.ts | 52.9 |
| rosters-org.test.ts | 43.4 |
| rosters-isolation.test.ts | 40.1 |
| rosters-coach.test.ts | 36.7 |
| rosters-guardian.test.ts | 32.8 |
| teams-edit.test.ts | 31.1 |
| rosters-race.test.ts | 30.5 |
| staff-invite.test.ts | 29.5 |
| rosters-consistency.test.ts | 29.3 |
| staff-events.test.ts | 28.8 |
| registrations-org.test.ts | 28.1 |
| coach-teams.test.ts | 25.8 |
| registrations-register.test.ts | 24.2 |
| registrations-isolation.test.ts | 23.4 |
| staff-assign.test.ts | 22.2 |
| office-staff-invite.test.ts | 21.6 |
| rosters-notices.test.ts | 21.1 |
| operator-cli.test.ts | 20.6 |
| staff-notices.test.ts | 19.5 |
| registrations-window.test.ts | 19.5 |
| sc005-admin-gate.test.ts | 19.1 |
| office-staff-access.test.ts | 18.7 |
| seasons-edit.test.ts | 18.0 |
| sc004-season-events.test.ts | 17.8 |
| teams-copy.test.ts | 17.0 |
| staff-page.test.ts | 16.2 |
| seasons.test.ts | 16.1 |
| staff-race.test.ts | 15.9 |
| teams.test.ts | 15.8 |
| staff-remove.test.ts | 15.4 |
| staff-position.test.ts | 14.9 |
| registrations-withdraw-remove.test.ts | 14.9 |
| sc006-admin-events.test.ts | 14.4 |
| league-admin.test.ts | 14.3 |
| teams-events.test.ts | 12.8 |
| me-teams.test.ts | 12.3 |
| admins.test.ts | 12.2 |
| role-as-data.test.ts | 11.2 |
| standalone-org.test.ts | 11.0 |
| rosters-bulk.test.ts | 10.9 |
| teams-idempotency.test.ts | 10.9 |
| registrations-notices.test.ts | 10.6 |
| teams-division-remove.test.ts | 10.6 |
| admin-invites.test.ts | 10.0 |
| chat-membership.test.ts | 9.8 |
| chat-live.test.ts | 9.8 |
| seasons-copy.test.ts | 8.5 |
| office-staff-lifecycle.test.ts | 8.5 |
| mfa-lockout.test.ts | 8.2 |
| review-fixes.test.ts | 7.8 |
| org-isolation.test.ts | 7.7 |
| schedules-org.test.ts | 7.6 |
| schedules-notices.test.ts | 7.4 |
| registrations-race.test.ts | 7.0 |
| mfa-hardening.test.ts | 6.5 |
| schedules-consistency.test.ts | 6.2 |
| invites.test.ts | 6.0 |
| admin-consent.test.ts | 6.0 |
| sc005-events.test.ts | 5.4 |
| mfa-verify.test.ts | 5.4 |
| guardians.test.ts | 5.4 |
| schedules-guardian.test.ts | 5.2 |
| schedules-change-cancel-delete.test.ts | 4.9 |
| mfa-enroll.test.ts | 4.8 |
| push-dispatcher.test.ts | 4.7 |
| seasons-idempotency.test.ts | 4.6 |
| schedules-coach.test.ts | 4.0 |
| league-isolation.test.ts | 3.9 |
| chat-rooms.test.ts | 3.6 |
| chat-consent.test.ts | 3.4 |
| schedules-isolation.test.ts | 3.3 |
| chat-isolation.test.ts | 3.2 |
| schedules-race.test.ts | 3.2 |
| children-coedit.test.ts | 2.9 |
| chat-reports.test.ts | 2.9 |
| children-create.test.ts | 2.4 |
| coach-isolation.test.ts | 2.3 |
| access-after-removal.test.ts | 2.1 |
| me.test.ts | 1.8 |
| chat-posts.test.ts | 1.7 |
| chat-push.test.ts | 1.0 |
| schedules-push.test.ts | 1.0 |
| schedules-repeat.test.ts | 0.7 |
| chat-concurrency.test.ts | 0.7 |
| consent.test.ts | 0.5 |
| otp-single-use.test.ts | 0.2 |
| cursor-micros.test.ts | 0.2 |
| sweep.test.ts | 0.0 |
