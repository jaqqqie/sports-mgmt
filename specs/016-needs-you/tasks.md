# Tasks: "Needs you" on Home (UI redo, slice b2)

**Input**: `specs/016-needs-you/` (spec.md, plan.md, contracts/api.md).

Format: `[ID] [P?] Description`. `M` = `apps/mobile/src`, `MT` = `apps/mobile/test`.

## Stage-3 pins found (2026-12-12, `grep` on branch `016-needs-you`)

| Pin | Where | Owner |
|---|---|---|
| The two lists of functions granted to `authenticated` (~lines 295 and 316) and the comment counting them | `supabase/tests/database/010_catalog_guards.sql` | T010 |
| Area map: new `packages/contracts/src/api/family.ts` and migration 75 are unmapped until claimed | `e2e/selection/areas.ts` | T001 |
| `home.test.tsx` and other Home tests use the fake API: an unknown route must answer `{ items: [] }` so Needs you stays absent | `MT/fake-api/` | T004 |
| `origin.ts` / `useOriginBack.tsx` readers: `openNotice.ts`, confirm page, child page, event pages, `origin-back.test.tsx` | `M/features/notices/*`, `MT/screens/origin-back.test.tsx` | T013 (keep `markOpenedFromActivity` and `consumeOrigin`'s "activity" behaviour unchanged) |
| New names (`needs-you`, `NeedsYou`, `my_guardian_confirmations`, `my_open_sign_ups`, `home-needs`): no hits today | — | — |
| Flows that wait on Home's layout (`home-015-*`): Needs you is absent for their seeds (no acceptance, no open season for a child with an earlier season) | `e2e/flows/home-015-*` | T020 runs them |

## Phase 1: Setup

- [x] T001 `e2e/selection/areas.ts`: add `packages/contracts/src/api/family.ts` and `${MIG}/*_75_*.sql` to the `home` rule.

## Phase 2: Tests first (stage 4, `tester` write mode)

- [x] T002 [P] pgTAP `supabase/tests/pending-016/102_needs_you.sql`: both functions' rules (spec Edge "Who sees …"), order, isolation, grants/definer/search_path.
- [x] T003 [P] API integration `apps/api/test/integration/family-needs-you.test.ts` (line 1 `// areas: home, registration, guardian-invites`): built through the API (open registration, register, invite + accept), the response parsed with `NeedsYouResponse`; 401; isolation; withdrawn/removed; closed/close-date-passed; co-guardian not managing.
- [x] T004 [P] Fake API `GET /v1/family/needs-you` in `MT/fake-api/` (default `{ items: [] }`) and fixtures.
- [x] T005 [P] Component tests `MT/screens/home-needs-you.test.tsx`: AS-1–8, FR-001 order, FR-004 (absent while loading and when empty; error box + Try again), FR-005 (push targets with `withAnchor`, origin mark), FR-007 wording, FR-008 `expectAccessible`; origin "home" cases in `MT/screens/origin-back.test.tsx` (Back → `/(tabs)/home`; "activity" unchanged).
- [x] T006 [P] Phone journey `e2e/flows/home-016-01-needs-you-sign-up.yaml` + seed `e2e/runner/plans-016.ts` (registered in `plans.ts`): Home shows the sign-up row → Sign up → sign-up page → Back → Home → Sign up → Register → register form → child's page in Family.

## Phase 3: Server

- [x] T010 Migration `supabase/migrations/20261212000075_75_needs_you.sql` (contracts "Database"); move T002 into `supabase/tests/database/`; update `010_catalog_guards.sql` pins.
- [x] T011 `packages/contracts/src/api/family.ts` + index export.
- [x] T012 `apps/api/src/db/queries/family.ts` `needsYou(tx)`, `apps/api/src/routes/family.ts` `GET /family/needs-you`.

## Phase 4: Mobile

- [x] T013 `M/features/notices/origin.ts`, `useOriginBack.tsx`: "home" origin.
- [x] T014 `M/features/registration/SignUpPage.tsx`: `useOriginBack(code)`.
- [x] T015 `M/api/keys.ts` `needsYou`; `M/features/home/familyApi.ts` `needsYou()`; `wording.ts` `NEEDS`; `useNeedsYou.ts`; `NeedsYou.tsx`; `HomeScreen.tsx` insertion and openers.

## Phase 5: Verify and wrap-up

- [x] T020 `scripts/verify --quick` green; `scripts/verify --flows home-016-01,home-015-01,home-015-02,home-015-04,us2-03-accept-confirm,reg-009-us1-open-register` if load allows.
- [x] T021 Reviews (principal-engineer, security-reviewer), one fix round; converge check (every FR has code and a test).
- [x] T022 `docs/release-blockers.md` row 31.
