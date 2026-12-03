# 007 phone flows: written and validated, not run

Simulator and Maestro runs have been paused since 2026-12-01. These flows pass `pnpm --filter @sm/e2e e2e:validate` (88 flows, 0 problems on 2026-12-03) and have not been run on any device. Release blocker 21 tracks them.

| Flow | Story | What it checks |
|---|---|---|
| `e2e/flows/admin-staff-007-us1-invite-registrar.yaml` | US1 | Invite staff → Registrar → step 2 → share sheet; Staff page shows "Invite pending" |
| `e2e/flows/office-007-us2-readonly.yaml` | US2 | A seeded registrar passes MFA, sees Seasons only; season, division and team pages have no write controls or coach rows |
| `e2e/flows/admin-staff-007-us3-office-cards.yaml` | US3 | By role shows Registrars, Treasurers, Coaches with their subtitles |
| `e2e/flows/admin-staff-007-us4-remove-as.yaml` | US4 | Priya: Remove as registrar, then Remove from staff |
| `e2e/flows/admin-staff-us2-03-remove-from-staff.yaml` (006) | US4 | Unchanged steps, now served by the new endpoint; re-validated only |

Plans: `e2e/runner/plans-007.ts`, merged into `e2e/runner/plans.ts`.
