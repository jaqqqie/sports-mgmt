# Tasks: League layer, slice 008a: an org can stand alone

**Input**: `specs/008-league-layer/` (spec, plan, research, data-model, contracts/api.md, quickstart)
**Tests**: required (spec SC-002–SC-005; constitution I and IV). Stage 4 (tester, write mode) authors the test tasks marked 🧪 before implementation; each implementing lane makes them pass.

Format: `- [ ] Txxx [P?] [Story?] description (file path)`. [P] = different files, no dependency on an unfinished task.

**Lanes (single owner per file, plan "Implementation lanes")**: DB = `supabase/**`; API = `packages/contracts/**`, `packages/domain/**`, `apps/api/**`; Mobile = `apps/mobile/**`, `e2e/**`; Docs = `docs/**`. Only the orchestrator edits this file.

## Pinned lists and tests the new names hit (stage 3 grep, 2026-12-04)

| Pin | Where | Owner |
|---|---|---|
| `enum_has_labels('app','notice_kind', …)` | `supabase/tests/database/010_catalog_guards.sql:41` | DB (T003) |
| `ops` function list, "twelve operator functions" `'0/12'` | `010_catalog_guards.sql:198-200` | DB (T003) |
| audit action list | `010_catalog_guards.sql:503` | DB (T003) |
| `ops.create_org` under a league | `059_operator.sql:78` | DB (T004) |
| `my_coached_teams` return signature (unchanged, must stay) | `038_coach_isolation.sql:100` | DB (check only) |
| function-body hashes across a role change | `039_role_as_data.sql` | DB (check only) |
| `NOTICE_KINDS` length 34 and `slice(27)` list | `packages/contracts/test/api.test.ts:283-286` | API (T008) |
| `ORG_AUDIT_ACTIONS` length 39, `slice(-7)`, `slice(-13)` parse loop | `packages/contracts/test/api.test.ts:712-713, 1165` | API (T008) |
| `ADMIN_KINDS` slice `admin_invite_sent`…`league_renamed` (append after `staff_role_removed` keeps it unchanged) | `apps/mobile/test/screens/admin-notices.test.tsx:22-24` | Mobile (check only) |
| `orgs:list` output and `org:create --league` | `apps/api/test/integration/operator-cli.test.ts` | API (T013) |
| exact objects with `league: {id, name}` / `leagueName` (still valid for orgs in a league) | `apps/api/test/integration/{org-isolation,admins,admin-invites,coach-*,office-staff-*,sc006-admin-events,staff-invite,admin-consent}.test.ts`, `apps/mobile/test/{admin-fixtures,staff-support}.ts` and 5 screen tests | owners re-run, no edit expected |
| `createLeagueAndOrg` always makes a league | `apps/api/test/integration/_util.ts:111-120` | API (T012 adds an option for no league) |

Grep before stage 5 found no test using `org_league_changed`, `org.league_changed`, `set_org_league`, `join-league` or "standalone".

---

## Phase 1: Setup

- [x] T001 Confirm the live bodies to copy: on a fresh `supabase db reset`, dump `pg_get_functiondef` of `app.lookup_admin_invite(bytea)`, `app.my_coached_teams()`, `ops.list_orgs()`, `ops.create_org(uuid,text)` to scratch, and re-grep `supabase/migrations` and `apps/api/src` for `join app.league` / `.league_id` reads to confirm F2 is complete (plan risk R2). Report any extra site.

## Phase 2: Foundational (blocks both stories)

- [x] T002 DB: migration `supabase/migrations/20261204000056_56_enums_008.sql`: `notice_kind` label `org_league_changed`; `audit.entry_action_check` = migration 50's list + `'org.league_changed'` (data-model §1).
- [x] T003 DB: migration `supabase/migrations/20261204000057_57_standalone_orgs.sql`: `organization.league_id` drop not null; `ops.create_org` accepting null league; new `ops.set_org_league(p_org, p_from, p_to)` with grants to `sm_operator` only; `ops.list_orgs` left join, `l.name nulls last`; `app.lookup_admin_invite` and `app.my_coached_teams` re-created from T001's bodies with only `left join app.league` changed (data-model §2). Update `supabase/tests/database/010_catalog_guards.sql` pins (notice kinds, audit actions, `ops` function list → thirteen, grants).
- [x] T004 [P] API: contracts in `packages/contracts/src/api/{admin,staff,notices}.ts` per contracts/api.md: `OrgSummary.league` and `OrgDetail.league` nullable, `AdminInviteLookupResponse.leagueName` and `CoachTeamDetail.leagueName` `string | null`, `NOTICE_KINDS` + `org_league_changed` (appended last), `ORG_AUDIT_ACTIONS` + `org.league_changed` (appended last), `ActivityChangeField` + `league`.

**Checkpoint**: migrations apply on a fresh reset; contracts build.

---

## Phase 3: User Story 1 — Run an org that isn't in a league (P1) 🎯 MVP

**Goal**: a standalone org works end to end and shows no league line anywhere.
**Independent test**: spec US1 (create with no league, first admin accepts, season, division, team, coach).

### Tests (stage 4, tester) 🧪

- [x] T005 [P] [US1] 🧪 pgTAP `supabase/tests/database/074_standalone_org.sql`: over `tests.seed_world()` plus Wimberley (no league) with an admin, a season, a division, a team and a coach, inside the test: (a) no persona of the world reads any Wimberley row in any org table, Wimberley's admin reads none of theirs; (b) Wimberley's admin reads no league row; (c) `lookup_admin_invite` for a Wimberley invite returns `valid` with null `league_name`; (d) `my_coached_teams` returns the coach's Wimberley team with null `league_name`; (e) `ops.create_org(null, …)` writes one `org.created` entry with null `league_id`; (f) `ops.list_orgs` lists Wimberley with null league (FR-001, FR-002, FR-007, FR-008, FR-012: the "persona matrix" extension is this file over the same world, so `030`'s pinned counts don't move; plan R8, analyze I1).
- [x] T006 [P] [US1] 🧪 API integration `apps/api/test/integration/standalone-org.test.ts`: standalone org → `GET /v1/admin/orgs` row with `league: null`; org page 200 with `league: null`; invite lookup `valid` with `leagueName: null`; season, division, team and coach invite work; coach `GET` team detail `leagueName: null`; an admin of a league org and a standalone org gets both rows (spec US1 AS-1..7).
- [x] T007 [P] [US1] 🧪 Mobile jest: `apps/mobile/test/screens/standalone-org.test.tsx`: Admin list row with `league: null` has no subtitle; org page has no `org-league` element and no empty text; accept screen reads "…invited you to be an admin of Wimberley Youth Football." (admin role) and "…invited you to join Wimberley Youth Football." (other role); with a league both keep today's bracket (SC-003).
- [x] T008 [P] [US1] 🧪 Contracts unit tests `packages/contracts/test/api.test.ts`: nullable `league`/`leagueName` parse, `""` is not produced by fixtures; update the pins listed above (NOTICE_KINDS 35, ORG_AUDIT_ACTIONS 40).

### Implementation

- [x] T009 [US1] API: `apps/api/src/db/queries/admin.ts` `listOrgs`, `getOrgDetail`: `left join app.league`, `league: null` when absent; `lookupAdminInvite`: drop the `league_name !== null` condition, pass null through (data-model §4).
- [x] T010 [P] [US1] API: `apps/api/src/db/queries/coach.ts`: `leagueName: row.league_name` (null, not `""`).
- [x] T011 [P] [US1] API: operator `apps/api/src/operator/commands.ts`: `org:create --league` optional (null to `ops.create_org`); `orgs:list` prints `league: No league` for null.
- [x] T012 [P] [US1] API test util: `apps/api/test/integration/_util.ts` `createLeagueAndOrg` (or a sibling `createOrg`) accepts `{ league: null }` to create a standalone org.
- [x] T013 [US1] API: `apps/api/test/integration/operator-cli.test.ts`: `org:create` without `--league`; `orgs:list` shows "No league".
- [x] T014 [P] [US1] Mobile: `apps/mobile/src/app/(tabs)/admin/index.tsx` subtitle only with a league; `apps/mobile/src/features/admin/OrgPage.tsx` `org-league` only with a league; `apps/mobile/src/app/admin-invite/accept.tsx` bracket only with a league. Update the fake API fixtures (`apps/mobile/test/admin-fixtures.ts`) to type-check with the nullable shapes.

**Checkpoint**: US1 tests green; existing suites unchanged.

---

## Phase 4: User Story 2 — The operator puts an org in a league, takes it out, or moves it (P1)

**Goal**: one-step league changes, each with one audit entry, one activity line and one notice per admin.
**Independent test**: spec US2 (join, move, leave on a standalone org with one MFA-checked admin).

### Tests (stage 4, tester) 🧪

- [x] T015 [P] [US2] 🧪 pgTAP `supabase/tests/database/059b_set_org_league.sql` (a separate file after `059_operator.sql`): `ops.set_org_league` join, leave, move each write exactly one `org.league_changed` entry (before/after per data-model §3, `league_id`, `organization_ids`) and one `org_league_changed` notice per active admin-role holder, none to coach/registrar; refusals with no write: unknown org, unknown league, `from = to`, current ≠ `from`; only `sm_operator` may execute; after leaving, `ops.rename_league` of the old league notifies nobody in the org that left and its entry's `organization_ids` excludes it; the org's admins lose read of the old league row and gain the new one on the next statement (FR-003..006, FR-009, FR-010, FR-011).
- [x] T016 [P] [US2] 🧪 API integration `apps/api/test/integration/standalone-org.test.ts` (US2 block) and `operator-cli.test.ts`: `org:join-league`, `org:leave-league`, `org:move-league` outputs and exit codes; the four refusal messages from contracts/api.md; org activity returns `action: 'org.league_changed'` with `changes: [{field: 'league', before, after}]`; `GET /v1/notices` item `org_league_changed` with `orgName`, `oldName`/`newName` present or absent, target `admin_org`; notices and activity written before the change keep their league names (FR-011); a registrar of the org gets no notice and sees the new `league` on the org page (US2 AS-9, analyze C1).
- [x] T017 [P] [US2] 🧪 Domain unit tests `packages/domain/test/orgActivity.test.ts`: the three sentences for `org.league_changed` (added, took … out of, moved … from … to).
- [x] T018 [P] [US2] 🧪 Mobile jest `apps/mobile/test/screens/admin-notices.test.tsx` (or a new file): `org_league_changed` renders the three notice sentences with full stops; the activity card renders the three activity sentences.

### Implementation

- [x] T019 [US2] (folded into T003, analyze D1) DB: T003's `ops.set_org_league` must meet T015: lock order org then league, refusal details `unchanged` / `league_mismatch`, audit + `app.notify_org_admins`. Checked off with T003.
- [x] T020 [P] [US2] API: operator `apps/api/src/operator/commands.ts` and `cli.ts`: `org:join-league`, `org:leave-league`, `org:move-league`; on `SM001` read the org's current league and print the precise refusal (contracts/api.md); usage text in `cli.ts` header.
- [x] T021 [P] [US2] API: `apps/api/src/db/queries/admin.ts` `toActivityItem`: `org.league_changed` → `changes: [{field: 'league', before, after}]` from the entry's league names.
- [x] T022 [P] [US2] Domain: `packages/domain/src/orgActivity.ts`: `org.league_changed` sentences using the caller's org name.
- [x] T023 [P] [US2] Mobile: `apps/mobile/src/features/notices/noticeText.ts`: `org_league_changed` case (three sentences from `orgName`, `oldName`, `newName`).

**Checkpoint**: US2 tests green.

---

## Phase 5: Polish & cross-cutting

- [x] T024 [P] Mobile e2e: `e2e/flows/admin-008-standalone-org.yaml` and `e2e/runner/plans-008.ts` (seed a standalone org and its first-admin invite); `pnpm --filter e2e e2e:validate` passes. Not run (simulator paused).
- [x] T025 [P] Docs: confirm ADR 0010 amendment (6)–(8) matches what was built (`docs/adr/0010-scopes-and-admin-memberships.md`).
- [x] T026 Run `scripts/verify --quick` per lane; at stage 6 `VERIFY_E2E=0 scripts/verify` on a fresh `supabase db reset` (pgTAP after API integration needs a fresh reset, 007 lesson).
- [x] T027 Wrap-up: `docs/release-blockers.md` adds the unrun flow to blocker 18's set; list unrun flows.

---

## Dependencies & execution order

- T001 → T002 → T003 (DB, sequential, one owner). T004 [P] with T002–T003.
- Stage 4 (tester): T005–T008 and T015–T018 together, after T004 so tests type-check against the new contracts; DB/API test dirs excluded from verify as `TEMPORARY (stage 4 → 6)` where they import missing code.
- US1 implementation: T009–T014 after T003 + T004. T014 (mobile) needs only T004.
- US2 implementation: T019 is part of T003; T020–T023 after T004; T021/T022 pair (API → domain sentence).
- Phase 5 after both stories.

## Parallel lanes (stage 5)

- **DB lane**: T001, T002, T003/T019 (+ makes T005, T015 pass).
- **API lane**: T004, T009–T013, T020–T022 (+ makes T006, T008, T016, T017 pass).
- **Mobile lane**: T014, T023, T024 (+ makes T007, T018 pass); starts after T004 lands.
- **Docs**: T025, T027 (orchestrator).

## Implementation strategy

US1 alone is the MVP (a standalone club can be onboarded); US2 ships in the same PR because an org created standalone must be able to join a league. Both are small; one PR.
