# T015: integration choice on trial changes (2026-12-09)

Run with `selectInteg`, the real 88 tags (`// areas:`) and the real import graph, one changed file at a time. Estimates use `integ-times.md` (file time + 2.5 s set-up each + 15 s start-up).

```

## apps/api/src/routes/rosters.ts
mode selected, 14 files, est 5.7 min
  rosters    <- apps/api/src/routes/rosters.ts
  core       org-isolation, league-isolation, coach-isolation, access-after-removal, sc005-admin-gate, role-as-data
  running    14 of 88 files; the rest wait for the full --all run
files: access-after-removal, coach-isolation, league-isolation, org-isolation, role-as-data, rosters-bulk, rosters-coach, rosters-consistency, rosters-guardian, rosters-isolation, rosters-notices, rosters-org, rosters-race, sc005-admin-gate

## apps/api/src/db/queries/staff.ts
mode selected, 65 files, est 20.1 min
  staff      <- apps/api/src/db/queries/staff.ts
  admin      <- (imported by) apps/api/src/db/queries/admin.ts
  seasons    <- (imported by) apps/api/src/db/queries/seasons.ts
  coach      <- (imported by) apps/api/src/db/queries/coach.ts
  schedules  <- (imported by) apps/api/src/db/queries/schedules.ts
  registration <- (imported by) apps/api/src/routes/registrations.ts
  rosters    <- (imported by) apps/api/src/routes/rosters.ts
  teams      <- (imported by) apps/api/src/routes/teams.ts
  core       org-isolation, league-isolation, coach-isolation, access-after-removal, sc005-admin-gate, role-as-data
  running    65 of 88 files; the rest wait for the full --all run
files: access-after-removal, admin-invites, admins, coach-isolation, coach-teams, league-admin, league-isolation, me-teams, mfa-enroll, mfa-hardening, office-staff-access, office-staff-invite, office-staff-lifecycle, office-staff-remove, operator-cli, org-isolation, registrations-isolation, registrations-notices, registrations-org, registrations-race, registrations-register, registrations-window, registrations-withdraw-remove, review-fixes, role-as-data, rosters-bulk, rosters-coach, rosters-consistency, rosters-guardian, rosters-isolation, rosters-notices, rosters-org, rosters-race, sc004-season-events, sc005-admin-gate, sc006-admin-events, schedules-change-cancel-delete, schedules-coach, schedules-consistency, schedules-guardian, schedules-isolation, schedules-notices, schedules-org, schedules-push, schedules-race, schedules-repeat, seasons, seasons-copy, seasons-edit, seasons-idempotency, staff-assign, staff-events, staff-invite, staff-notices, staff-page, staff-position, staff-race, staff-remove, standalone-org, teams, teams-copy, teams-division-remove, teams-edit, teams-events, teams-idempotency

## supabase/migrations/20261207000072_72_chat_commands.sql
mode selected, 15 files, est 2.2 min
  chat       <- supabase/migrations/20261207000072_72_chat_commands.sql
  core       org-isolation, league-isolation, coach-isolation, access-after-removal, sc005-admin-gate, role-as-data
  running    15 of 88 files; the rest wait for the full --all run
files: access-after-removal, chat-concurrency, chat-consent, chat-isolation, chat-live, chat-membership, chat-posts, chat-push, chat-reports, chat-rooms, coach-isolation, league-isolation, org-isolation, role-as-data, sc005-admin-gate

## apps/api/src/routes/registrations.ts
mode selected, 18 files, est 6.8 min
  registration <- apps/api/src/routes/registrations.ts
  core       org-isolation, league-isolation, coach-isolation, access-after-removal, sc005-admin-gate, role-as-data
  running    18 of 88 files; the rest wait for the full --all run
files: access-after-removal, coach-isolation, league-isolation, org-isolation, registrations-isolation, registrations-notices, registrations-org, registrations-race, registrations-register, registrations-window, registrations-withdraw-remove, role-as-data, rosters-consistency, rosters-guardian, rosters-isolation, rosters-org, rosters-race, sc005-admin-gate

## apps/api/src/routes/admin.ts
mode selected, 22 files, est 7.0 min
  admin      <- apps/api/src/routes/admin.ts
  core       org-isolation, league-isolation, coach-isolation, access-after-removal, sc005-admin-gate, role-as-data
  running    22 of 88 files; the rest wait for the full --all run
files: access-after-removal, admin-invites, admins, coach-isolation, league-admin, league-isolation, mfa-enroll, mfa-hardening, office-staff-access, office-staff-invite, office-staff-lifecycle, office-staff-remove, operator-cli, org-isolation, review-fixes, role-as-data, rosters-isolation, sc005-admin-gate, sc006-admin-events, staff-events, staff-invite, standalone-org

## apps/mobile/src/app/_layout.tsx
mode none, 0 files, est 0.3 min
no server change (phone, tooling, docs or unit tests only): no integration tests
files: 
```

## Every server file (192: apps/api/src, packages/contracts|domain/src, supabase/migrations)

| Estimated integration step | With import expansion | Without |
|---|---|---|
| up to 3 min | 54 | 65 |
| 3–7 min | 71 | 83 |
| 7–12 min | 13 | 0 |
| over 12 min | 10 | 0 |
| all (shared, 22 min) | 44 | 44 |

Over 12 min with expansion: queries/rosterCounts.ts, queries/seasons.ts, queries/staff.ts (20.1 each), contracts api/registrations.ts (18.6), contracts api/rosters.ts (16.5), links/config.ts (15.5), domain dob.ts (14.6), domain season.ts (14.3), queries/teams.ts (13.6), contracts api/staff.ts (13.2).

**Owner's decision (2026-12-09):** keep import expansion for integration tests (the safer option), accepting 8–20 min for the 23 widely used files.
