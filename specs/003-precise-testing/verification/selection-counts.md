# Selection counts after the review round (2026-12-09)

Flows chosen (core journeys included), old (folder areas only) → new (plus import expansion). `cli.ts select` on single-file changes.

- **One example file per area** (route or screen): unchanged for 16 of 17 areas. admin-mfa (`apps/mobile/src/mfa/client.ts`) went 9 → 22.
- **Shared mode** (unchanged): 107 runs on iPhone 15 + 6 dark tours, about 3 h.

**Modules imported by the most other areas:**

| Module | Importing areas | Old → New |
|---|---|---|
| `apps/api/src/db/queries/seasons.ts` | 7 | 16 → 69 |
| `apps/mobile/src/onboarding/StatusBarSpacer.tsx` | 7 | 11 → 61 |
| `apps/mobile/src/features/notices/useOriginBack.tsx` | 5 | 16 → 53 |
| `apps/mobile/src/features/registration/wording.ts` | 5 | 7 → 70 |
| `apps/mobile/src/features/seasons/ConflictBanner.tsx` | 5 | 16 → 53 |
| `apps/api/src/links/config.ts` | 4 | 11 → 51 |
| `apps/mobile/src/push/registration.ts` | 4 | 13 → 54 |
| `apps/mobile/src/features/admin/goneNotice.ts` | 4 | 16 → 74 |
| `packages/contracts/src/api/staff.ts` | 4 | 16 → 53 |
| `apps/api/src/db/queries/children.ts` | 3 | 9 → 32 |

At about 100 s a flow, 50–74 flows is about 1½–2 h. That's still under shared mode, and it's the honest set while the overnight run is deferred.
