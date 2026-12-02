# Implementation Plan: Seasons and divisions

**Branch**: `004-seasons-divisions` (from `main` at 16b0fc7) | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md) (approved 2026-12-01)

**Status**: Approved 2026-12-01 (user).

**User answers (2026-12-01)**:
- **Q1 Merge**: 004 may merge on `VERIFY_E2E=0 scripts/verify` plus `pnpm --filter @sm/e2e e2e:validate`. The unrun 004 flows become a release blocker (T-DOC), and when simulator runs resume, 004's flows run first.
- **Q2 Dates**: a **calendar picker now**, not typed dates: `@react-native-community/datetimepicker` **9.2.1** (research R8, D14). This is a new native dependency, so the dev client must be rebuilt.
- **Q3 Step 2**: Copy is preselected, with the "You'll get" preview, when a source season has divisions (SI-3 as proposed).
- **SI-1–SI-13**: the plan defaults apply (SI-8 now reads "calendar picker"). ADRs 0013/0014 stay Proposed until the wrap-up.

**Input**: `specs/004-seasons-divisions/spec.md`

**Artifacts**:
- [research.md](research.md): decisions R1–R15.
- [data-model.md](data-model.md): binding DDL, commands, error codes, audit payloads, pgTAP world.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas, error bodies, activity wording.
- [quickstart.md](quickstart.md): run and check locally.
- ADRs [0013](../../docs/adr/0013-org-local-dates.md) (org-local "today", Proposed) and [0014](../../docs/adr/0014-edit-conflicts-and-idempotent-creates.md) (version check and client-supplied ids, Proposed). 0012 is on the unmerged 003 branch.

## Summary

An MFA-checked org admin sets up seasons and their divisions on the phone: a two-step **New season** wizard (details, then Start empty or copy an earlier season's divisions), a season page listing divisions in grade/age order, add/edit/remove a division, edit/archive/restore/delete a season, and a Seasons card first on the org page with **Current**/**Upcoming**/"Ended <date>".

How:
- **Data**: two typed tables, `app.season` and `app.division`, each row carrying its `organization_id`, RLS through 002's `authz.my_admin_org_ids_mfa()`, writes only through eight `app.*` commands that start with 002's `app.require_org_admin_mfa`. A `version` column (bumped by trigger) makes stale saves fail with `edit_conflict`; the app supplies new rows' ids, so a retried create is a replay. Eight audit actions, one entry each; a copy-create is one entry.
- **Today**: the database computes the org's date in America/Chicago (`app.org_today`); the API derives status and order with pure `@sm/domain` functions. The phone's clock is never used for org dates (ADR 0013).
- **API**: one new router, `routes/seasons.ts`; the org page payload gains a `seasons` summary; org activity learns the eight actions.
- **Phone**: a Seasons card in `OrgPage`, six new routes under `(tabs)/admin/[orgId]/seasons/`, two new UI primitives (`Stepper`, `DateField`). One new dependency: the calendar picker `@react-native-community/datetimepicker` 9.2.1 (user decision Q2).
- **Tests**: pgTAP (catalog, invariants, MFA gate, isolation over 3 orgs in 2 leagues, audit, commands, time-zone boundaries), API integration, domain unit tests, jest screen tests; Maestro flows written and statically validated, **not run** (the user paused simulator runs on 2026-12-01).

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0.3, Node 22.23.5, SQL/PL/pgSQL on Postgres 17).

**Primary Dependencies**: one new, in mobile only: **`@react-native-community/datetimepicker` 9.2.1**, exact. Source: Expo SDK 58's own pin. The installed `expo@58.1.0` lists `"@react-native-community/datetimepicker": "9.2.1"` in `node_modules/expo/bundledNativeModules.json`, and the Expo docs page (date-time-picker) gives 9.2.1 as the recommended version. Install it with `pnpm --filter @sm/mobile exec expo install @react-native-community/datetimepicker`, which writes that version. Supply-chain notes are under research R8. Mobile also uses `expo-crypto` (already a dependency) for `randomUUID`.

**Storage**: Supabase Postgres. 2 new tables (`app.season`, `app.division`), 2 new enums, 2 nullable columns and 1 index on `audit.entry`, 8 commands, 1 read function, 7 internal helpers, 4 trigger functions (data-model §8, migrations 24–29). Nothing on the phone.

**Testing**: as 002: pgTAP, Vitest (unit + integration against the local stack), jest-expo + RNTL with the fake API, Maestro (written and validated only).

**Target Platform**: unchanged (iOS 16.4+, Android 7+).

**Project Type**: mobile app + API + database, monorepo (unchanged).

**Performance Goals**: SC-001 (copy-create under 1 min; from scratch with four divisions under 4 min) and SC-002 (two taps) are measured by stopwatch in the recorded pass, once simulator runs resume. **Nothing measured yet.** The org page now also counts divisions per season (one indexed query); its cost is unmeasured.

**Constraints**: admin screens online-only (as 002); every colour and size from `packages/theme` tokens (lint-enforced); no `Intl` in the app. The one new native module (the date picker) means a dev-client rebuild, and its native UI can't be checked until simulator runs resume (release blocker 1).

**Scale/Scope**: 6 new phone routes + 1 changed screen, 11 new endpoints + the changed org page, 2 tables, 8 audit actions, 6 error codes. Proposed limits (spec Assumptions): 30 divisions per season, names 60/40 characters, weight 40–300 lb; plus this plan's date bounds 2000–2099 (SI-5).

## Constitution Check

*GATE: checked before Phase 0 and re-checked after Phase 1. Result: **PASS** with the deviations in Complexity Tracking.*

| Principle / constraint | How this plan complies | Check evidence |
|---|---|---|
| **I. Tenant isolation** | RLS on both new tables with the 002 one-column policy; no DML grants; writes only through commands that call `app.require_org_admin_mfa` (the same `authz` functions as RLS). Copying is same-org only (composite FK + command check), so no write spans two orgs. Both tables join the persona × table matrix. | pgTAP `010` (RLS count, grants, matrix coverage), `030` matrix (25 relations), `034_season_isolation.sql` named checks over 3 orgs in 2 leagues (SC-003), API `org-isolation.test.ts` extended. |
| **II. Data minimization** | No personal data except who created/changed/archived a row (purpose: FR-014, FR-012); tier "admin" (data-model §3). Names of seasons and divisions are not personal. Nothing new is logged beyond 001's allowlist. | `010` `columns_are` for both tables; `log-redaction.test.ts` new routes. |
| **III. Documents** | N/A. | none |
| **IV. Append-only audit** | Weight limits and division rules are "changes to weight/eligibility" settings: every change writes one entry (8 actions), in the same transaction, with before/after; a copy-create's single entry lists every copied division. `audit.require_entry` triggers on both tables. | `042_audit_004.sql` (exactly one entry per command, copy = 1, payload shapes, no notices); API `sc004-season-events.test.ts`. |
| **V. Guardians** | Unchanged. Guardians read nothing of seasons (FR-011). | `034`: alice and dana-as-guardian read 0 rows of other orgs; matrix. |
| **VI. Adult-to-minor communication** | No messaging, no notices (FR-013). | none |
| **VII. Consent** | No new message or purpose. | none |
| **VIII. Card data / funds** | N/A. | none |
| **IX. Third parties** | No outbound call. The new date-picker package is on-device UI only: no network, no data leaves the phone (research R8). | security review (dependency notes in R8) |
| **X. League rules versioned** | Division ranges, weight limits and the "as of" date are stored per season as the org's own setup; **nothing judges a child against them** in this slice (FR-010). The season's dates are the window that layer is in force when 007 adds rule sets with effective dates; data-model §7 names exactly what 007 adds. The X *Check* (one record under two rule versions) applies when judging arrives. | data-model §7; review |
| **XI. Accessibility** | Existing primitives + new `DateField` (button role, label "<field>, <date>", hint "Opens a calendar"; native iOS inline calendar in a scrolling sheet, Android system dialog; research R8) + new `Stepper` (adjustable role, increment/decrement actions, value text, minimum tap targets from tokens); status shown as text, not colour; focus per the spec's navigation table; `expectAccessible()` light/dark, phone/iPad. Screen-reader pass: deferred as 001/002 (release blocker 2). | jest screen tests, `stepper.test.tsx`; Maestro `a11y-03-seasons-tour.yaml` (written, not run). |
| **XII. Background checks** | N/A. | none |
| **XIII. Mobile-first** | Every capability is a phone flow; no browser-only path. | jest screens; Maestro flows on iPhone 15 and SE (written). |
| Secrets | None added. | `no-secrets-in-mobile.sh` unchanged |
| Admin authentication (MFA) | Every read (RLS) and write (command) needs a fresh check: 002's gate, unchanged. | `033_season_gate.sql`; API `sc005-admin-gate.test.ts` extended. |
| Offline sideline work | N/A: setup is online-only; offline shows 001's banner with Retry; nothing saves halfway (one transaction per command). | wizard retry test |
| Law follows the user | Nothing touched. | none |
| Outbound requests | None. | none |
| Workflow: tests first | Each lane writes its tests from this plan, tagged `[FR-…]`/`[USn-m]`/`[SC-…]`, failing for the right reason first. | lane tasks |
| Workflow: `scripts/verify` is the single definition of green | **Deviation, approved by the user (Q1)**: 004 merges on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`; the unrun flows become a release blocker. | Complexity Tracking |
| Multi-tenant fixtures ≥ 2 orgs | World of 3 orgs in 2 leagues (002) + seasons in all three. | data-model §9 |

**Post-design re-check (after Phase 1)**: PASS with the two deviations in Complexity Tracking.

## Spec issues (the plan uses the stated default; raise them with the user)

| # | Issue | Plan default | Alternative |
|---|---|---|---|
| SI-1 | The Seasons card "comes first, above Admins", but 002 already shows the backup-admin prompt card first when the org has one admin. | Order: name, league, backup-admin prompt (only when shown), **Seasons**, Admins, Activity. | Seasons above the backup prompt. |
| SI-2 | "Copy … any other season of the org": copying a season with no divisions copies nothing. | Copy sources are seasons with ≥ 1 division (archived included). With none, step 2 offers Start empty only, with the line "You can copy divisions once a season has some." | List empty seasons too. |
| SI-3 | Which step-2 option is selected when copying is possible. | **Confirmed by the user (Q3).** **Copy** with the preselected (most recently started) source, and the "You'll get" preview showing; Start empty is one tap away. Serves SC-001. | Nothing selected; Create season disabled until a choice. |
| SI-4 | FR-013's example "Marcus changed 5th's weight limit from 120 to 125 lb" doesn't say which season; an org has a "5th" every year. | Append the season: "… from 120 to 125 lb (Fall 2028)". | The sentence as written. |
| SI-5 | Only `end ≥ start` is required for dates; a typo like 2207 would pass. | Dates must lie in 2000-01-01..2099-12-31 (all three). | No bounds. |
| SI-6 | Delete rules for a season with no divisions: is Archive also offered, and can an archived empty season be deleted? | Empty, not archived: **Archive season** and **Delete season**. Archived: **Restore season** only (archived means frozen; restore, then delete). | Delete only (no Archive) for empty seasons. |
| SI-7 | "Marcus changed this a moment ago" when the change wasn't recent (a form left open for an hour). | Two separate choices. **When**: "a moment ago" when `now − changedAt ≤ 5 minutes`, else "at 3:40 PM" (`formatWhen`). **Who**: the name, or "Another admin" when it can't be shown. Joined: "<who> changed this <when>." | Always "a moment ago". |
| SI-8 | Date entry isn't specified. | **Decided by the user (Q2): a calendar picker.** A `DateField` opens the native calendar: an inline calendar in a sheet on iOS, the system dialog on Android (research R8). | (typed `YYYY-MM-DD`, rejected) |
| SI-9 | Range entry isn't specified. | `Stepper`s for From/To; new divisions default to the range just above the previous one of that basis (research R9). | Pickers in a sheet. |
| SI-10 | A retry after the first Create actually committed, with fields changed in between. | The retry returns the season as created (no error, nothing duplicated); the season page shows what exists and the admin edits it. | Refuse the retry when the fields differ. |
| SI-11 | Archived season page: what's offered. | Read-only page with an "Archived <date>" banner and **Restore season**; no Edit, no Add, division rows not tappable. | Allow viewing division detail read-only. |
| SI-12 | Ordering ties. | Card: status group, then start date desc, then name (case-insensitive), then id. Divisions: basis (grade first), `rangeFrom`, name, id. Archived list and copy sources: start date desc, then name. | none |
| SI-13 | "Loaded fresh from a link: n/a" for every new view; a notice can't target a season. | No deep links; `+native-intent` unchanged. | none |

## Decisions

| # | Decision | Default taken | What it gives up |
|---|---|---|---|
| D1 | Tables | `app.season`, `app.division` with `organization_id` on both, composite FKs, unique `(id, organization_id)` (R1) | one redundant column |
| D2 | Archive / restore / delete | Archive sets `archived_at/by` and freezes the season and its divisions (trigger + `SM026`); restore clears it; delete only when not archived and empty (`SM027`); divisions hard-deleted with a full `before` in audit (data-model §5) | 005 must decide removal once teams exist |
| D3 | Uniqueness | `lower(name)` unique indexes: per org for seasons (archived included), per season for divisions; `SM024 name_taken` | whitespace or dash variants count as different names |
| D4 | 30-division cap | command check + `before insert` trigger counting under a season lock (`SM025`) | none |
| D5 | Atomic create-with-copy | one command, one transaction, under the org lock; source must be in the same org (`SM023`) | none |
| D6 | Optimistic concurrency | integer `version` bumped by trigger; `expectedVersion` on every change; 409 body names the last changer and carries the current season (R2, ADR 0014) | one extra read on conflict |
| D7 | Retry without duplicates | client-supplied UUID for new seasons and divisions; replay returns the existing row (R3, ADR 0014) | client-chosen ids |
| D8 | Audit | 8 actions, one entry each, payloads in data-model §3.4; copy-create is one entry listing the copies; new `audit.entry.season_id/division_id`; no notices (R5) | one more audit helper |
| D9 | Today | DB `app.org_today(org)` (America/Chicago via `app.org_time_zone`); status and order in `@sm/domain` with `today` as an argument (R4, ADR 0013) | stale status over midnight until refetch |
| D10 | Org page | `OrgDetail.seasons` summary on the existing endpoint (R6) | bigger payload |
| D11 | Wizard | one route, `step` state, `usePreventRemove` for step-2 Back, stable `seasonId` (R7) | step 2 not its own route |
| D12 | "Not found" inside an org | `410 gone`, so the app doesn't mistake it for losing admin access (R11) | a new status code to handle |
| D13 | e2e | written and validated only; the lane starts after 003 merges and uses its conventions (R14) | e2e lane last |
| D14 | Date entry | `DateField` primitive on `@react-native-community/datetimepicker` 9.2.1. iOS: an inline calendar in a sheet. Android: `DateTimePickerAndroid.open`. Dates handled as UTC calendar days (R8). | a native dependency and a dev-client rebuild; the native picker can't be checked until runs resume |

## Architecture

### Components and data flow (additions to 002's diagram)

```
Phone (apps/mobile)
  Admin tab ─▶ OrgPage ─ SeasonsCard (from OrgDetail.seasons) ─┬─ row ─▶ seasons/[seasonId] (SeasonPage) ─┬─ Edit season ─▶ seasons/[seasonId]/edit
                                                               │                                       ├─ Add a division ─▶ seasons/[seasonId]/divisions/new
                                                               │                                       └─ row ─▶ seasons/[seasonId]/divisions/[divisionId]
                                                               ├─ New season ─▶ seasons/new (step 1 ⇄ step 2; GET copy-sources) ─▶ replace ─▶ season page
                                                               └─ Archived seasons (N) ─▶ seasons/archived ─▶ season page (read-only, Restore)
apps/api
  routes/seasons.ts ─ requireOrgAdminMfa(org) ─▶ db/queries/seasons.ts ─▶ select app.<command>(org, …) │ SELECT under RLS
  db/queries/admin.ts getOrgDetail ─▶ + seasonsSummary(tx, org)      toActivityItem ─▶ + season/division/copied/changes
Postgres: app.season, app.division (RLS: my_admin_org_ids_mfa), app.org_today, 8 commands, triggers; audit.entry(+season_id, division_id)
packages/domain/season.ts: limits, labels, seasonStatus, compareSeasonsForCard, divisionSummary, nextDivisionDefaults, validators, formatShortDate/Range
```

### Status and order (FR-003, FR-006; ADR 0013)

`getOrgDetail` and `getSeasonDetail` run `select app.org_today($org) as today` in the caller's transaction, then `seasonStatus(startDate, endDate, today)`: `today < start` → `upcoming`; `start ≤ today ≤ end` → `current`; `today > end` → `ended` (shown "Ended Nov 14, 2027"). `compareSeasonsForCard`: current, upcoming, ended; start desc; name; id. All comparisons are on `YYYY-MM-DD` strings (lexical = chronological). The app shows `status` as text ("Current", "Upcoming", "Ended <date>"), never by colour alone.

### Flow: new season (US1, US2)

1. Seasons card → **New season** → `seasons/new`: `seasonId = Crypto.randomUUID()` on mount; step 1 (name, sport, then start, end and "as of" through three `DateField`s that open the calendar; focus on name with the keyboard). Client validation via `validateSeasonFields` (same rules as the DB); field messages next to each field.
2. **Next: divisions** → step 2 (focus on the heading "Divisions for <name>"): `GET …/seasons/copy-sources`. With sources: Copy (preselected source, SI-3) or Start empty; "Choose another season" expands the source list (radio rows, archived marked "Archived"); "You'll get" lists the chosen source's divisions with `divisionSummary`. Back (header or gesture) → step 1, entries kept.
3. **Create season** → `POST …/seasons { id: seasonId, …, copyFromSeasonId }`. 201/200 → `markSaved()`, `setQueryData(season)`, invalidate org/copy-sources, `router.replace` to `seasons/[seasonId]` (focus on its heading). Failure: offline banner with Retry (same `seasonId`), or the field error (`name_taken` → name field on step 1: the wizard returns to step 1 and focuses the field), or `gone` (source deleted meanwhile: refetch sources, "That season was deleted. Choose again.").

### Flow: divisions (US1-4..6, US3-2/3)

Season page → **Add a division** (hidden while archived; at 30 replaced by "A season can have up to 30 divisions.") → form: name, basis (`RadioGroup`), From/To `Stepper`s, optional weight (number pad). Defaults from `nextDivisionDefaults`. Save → `POST …/divisions { id, … }` with a stable id per form → `router.back()` to the season page (scroll restored at the list). Edit: same form prefilled; Save → `PATCH` with `expectedVersion`; **Remove division** → confirm "Remove 5th from Fall 2027?" → `POST …/remove`. Duplicate name → field error "Another division in this season is called 5th."

### Flow: edit, archive, restore, delete (US3)

Edit season = the step-1 fields in their own route, prefilled, `PATCH` with `expectedVersion`. Archive (confirm "Archive Fall 2026? It leaves the Seasons card and can't be changed until you restore it.") → `POST …/archive` → back to the org page (it now shows "Archived seasons (1)"). Restore on an archived season page → `POST …/restore` → the page becomes editable. Delete (only when empty, confirm "Delete Spring 2027 Flag? This can't be undone.") → `POST …/delete` → `router.back()` to the org page.

### Conflicts and gone (FR-014, edge "removed while editing")

- `409 edit_conflict` on any save: the form keeps the admin's typed values out of the way and shows a banner (`season-conflict` / `division-conflict`, role alert): "<who> changed this <when>. Here's what's saved now." (SI-7: "a moment ago" when ≤ 5 minutes, else "at <time>"; "Another admin" when there's no name), replaces the form's values with `conflict.current` (the division found by id), stores the new `version`, and `setQueryData(season, conflict.current)`. Saving again applies on top of the current values.
- `410 gone`: season page or season form → `announce("This season was deleted.")`, remove the season query, invalidate the org page, `router.navigate` to `/(tabs)/admin/[orgId]`; division form → "This division was removed." and back to the season page (refetched).
- `404`: 002's `handleOrgGone` ("You're no longer an admin of <org>." → Kids). `403 mfa_required`: 002's gate.

### Navigation and focus (spec table is binding; implementation notes)

- Routes (Expo Router, inside the Admin stack, behind `AdminGate`): `(tabs)/admin/[orgId]/seasons/new.tsx`, `…/seasons/archived.tsx`, `…/seasons/[seasonId]/index.tsx`, `…/seasons/[seasonId]/edit.tsx`, `…/seasons/[seasonId]/divisions/new.tsx`, `…/seasons/[seasonId]/divisions/[divisionId].tsx`. Static `new` and `archived` win over `[seasonId]`.
- Focus: `useFocusWhenReady` (002). Season page → name heading; wizard step 1 / edit season / division forms → name field with `{ keyboard: true }`; step 2 → step heading; archived list → title. Returning by Back keeps the prior scroll (the hook leaves focus alone on return).
- Discard: `useDiscardGuard(dirty, { title, message })` (new optional copy): wizard "Discard this season?"; edit forms keep "Discard changes?".
- **Admin tab tap discards without asking** (spec: "the Admin tab tap counts as leaving"). This is new: today a re-press pops the stack through react-navigation, and `usePreventRemove` would show the dialog. Add `apps/mobile/src/features/common/leaveViaTab.ts` (`markLeavingViaTab()`, `isLeavingViaTab()`; the flag clears on the next navigation state change), a `listeners={{ tabPress: markLeavingViaTab }}` on the `admin` tab in `(tabs)/_layout.tsx`, and in `useDiscardGuard`'s handler: when `isLeavingViaTab()`, call `repeat()` without the dialog. Switching to another tab removes no screen, so it never asks and the stack is kept (002 behaviour). jest: `season-wizard` and `division-form` press the Admin tab with typed input and expect no dialog and the root.
- Wizard header: step 1 left button "Cancel" (`season-new-cancel`) = `router.back()` (guarded); step 2 shows Back. Title "New season" with "Step 1 of 2" / "Step 2 of 2" as the first line of the screen (read by screen readers with the heading).

## Project Structure

### Documentation (this feature)

```text
specs/004-seasons-divisions/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/api.md
├── checklists/requirements.md
├── verification/            # stage 6: timings.md (SC-001/002, once runs resume), a11y notes, e2e-unrun.md (the flows awaiting the bulk run)
└── tasks.md                 # /speckit-tasks
docs/adr/0013-org-local-dates.md · docs/adr/0014-edit-conflicts-and-idempotent-creates.md
```

### Source code: files per lane (a lane edits only its files)

**Lane C (contracts + domain)**:
```text
packages/domain/src/season.ts (+ test/season.test.ts)    # SPORTS, SPORT_LABELS, DIVISION_BASES, BASIS_LABELS, SEASON_LIMITS, gradeLabel, rangeLabel,
                                                          #   weightLabel, divisionSummary, compareDivisions, seasonStatus, statusLabel,
                                                          #   compareSeasonsForCard, formatShortDate, formatDateRange, validateSeasonFields,
                                                          #   validateDivisionFields, nextDivisionDefaults, isCalendarDate
packages/domain/src/orgActivity.ts (+ test)               # the eight sentences (contracts/api.md table); widened change values
packages/domain/src/index.ts                              # export season.ts
packages/contracts/src/api/seasons.ts (new)               # every schema in contracts/api.md "Shared shapes", CopySource(s), ArchivedSeasonsResponse
packages/contracts/src/api/admin.ts                       # OrgDetail.seasons, ORG_AUDIT_ACTIONS (+8), OrgActivityItem changes/season/division/copied
packages/contracts/src/api/index.ts                       # export seasons.ts
packages/contracts/src/errors.ts                          # SM022–SM027, six API codes, ApiErrorSchema.error.conflict
packages/contracts/test/{api,errors}.test.ts              # pinned lengths and fixtures (see Pinned lists); seasons round-trips
```

**Lane DB**:
```text
supabase/migrations/20261202000024_24_enums_004.sql … 20261202000029_29_commands_seasons.sql   (data-model §8)
supabase/tests/database/00001_helpers.sql                 # tests.seed_seasons(), seed_world(_or_diag) stage 3, lookups, matrix rows and cells
supabase/tests/database/010_catalog_guards.sql            # pinned counts and lists
supabase/tests/database/022_season_invariants.sql         # constraints, unique indexes, cap and frozen triggers, key immutability, version bump, FK rules (as owner, commands bypassed)
supabase/tests/database/030_isolation_matrix.sql          # header text only (plan count follows the matrix)
supabase/tests/database/031_org_isolation.sql             # two pinned audit counts
supabase/tests/database/032_mfa_gate.sql                  # exclusion list + control counts
supabase/tests/database/033_season_gate.sql               # FR-011/SC-003: 8 commands × caller states, 2 reads (table-driven like 032)
supabase/tests/database/034_season_isolation.sql          # SC-003 named checks across O1/O2/O3 and direct calls with foreign ids
supabase/tests/database/042_audit_004.sql                 # one entry per action, payloads, copy = 1, no notices, no child_id
supabase/tests/database/064_commands_seasons.sql          # create/replay/copy/update/archive/restore/delete, versions, order of refusals
supabase/tests/database/065_commands_divisions.sql        # add/replay/update/remove, limits, basis change, archived refusals
supabase/tests/database/066_org_today.sql                 # app.org_today with fixed p_at: CDT/CST midnights, DST days
```

**Lane API**:
```text
apps/api/src/routes/seasons.ts (new) · src/app.ts (mount)
apps/api/src/db/queries/seasons.ts (new)                  # orgToday, seasonsSummary, archivedSeasons, copySources, getSeasonDetail, changedBy,
                                                          #   createSeason, updateSeason, archiveSeason, restoreSeason, deleteSeason,
                                                          #   addDivision, updateDivision, removeDivision, conflictFor
apps/api/src/db/queries/admin.ts                          # getOrgDetail + seasons; toActivityItem for the eight actions
apps/api/src/db/errors.ts · src/middleware/errors.ts      # messages, SM024 fields, ApiProblem.conflict
apps/api/test/unit/{db-errors,log-redaction}.test.ts      # new codes; new routes
apps/api/test/integration/{seasons,seasons-copy,seasons-edit,seasons-idempotency,sc004-season-events}.test.ts (new)
apps/api/test/integration/{sc005-admin-gate,org-isolation}.test.ts   # ROUTES + scene with a season and a division
apps/api/test/integration/_util.ts                        # createSeason/addDivision helpers
```

**Lane MOBILE**:
```text
apps/mobile/src/ui/Stepper.tsx (new) · src/ui/DateField.tsx (new) · src/ui/dateFieldValue.ts (new) · src/ui/index.ts
apps/mobile/package.json                                  # + "@react-native-community/datetimepicker": "9.2.1" via `expo install` (lockfile updated in the same change)
apps/mobile/test/fake-api/mocks/datetimepicker.tsx (new) · test/fake-api/setup.ts (jest.mock line)
apps/mobile/src/features/common/useDiscardGuard.tsx       # optional { title, message }; skips the dialog when leaving via the Admin tab
apps/mobile/src/features/common/leaveViaTab.ts (new) · src/app/(tabs)/_layout.tsx (admin tabPress listener)
apps/mobile/src/api/client.ts                             # ApiError.conflict
apps/mobile/src/api/keys.ts                               # season, archivedSeasons, copySources
apps/mobile/src/features/seasons/{seasonsApi,useSeasonQueries,wording}.ts
apps/mobile/src/features/seasons/{SeasonsCard,SeasonPage,SeasonFields,NewSeasonWizard,CopyChoice,DivisionForm,ArchivedSeasons,ConflictBanner}.tsx
apps/mobile/src/features/admin/OrgPage.tsx                # SeasonsCard after the backup prompt, before AdminsCard (SI-1)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/{new,archived}.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/{index,edit}.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/{new,[divisionId]}.tsx
apps/mobile/test/admin-fixtures.ts · test/fake-api/{admin,seasons}.ts (seasons new)
apps/mobile/test/screens/{seasons-card,season-wizard,season-page,season-edit,division-form,archived-seasons}.test.tsx · test/ui/{stepper,date-field}.test.tsx
```

**Lane E2E** (after 003 merges, research R14):
```text
e2e/flows/admin-seasons-*.yaml, e2e/flows/a11y-03-seasons-tour.yaml, e2e/flows/_lib/{new-season,add-division,pick-date}.yaml
e2e/flows/TESTIDS.md                                      # Appendix A ids
e2e/runner/plans-004.ts (new) + plans.ts import           # (main's single plans.ts if 003 hasn't merged)
e2e/runner/harness.ts                                     # createSeason, addDivision, updateSeasonAs, orgToday (API as an MFA-checked persona)
```

**Structure Decision**: same monorepo, no new package. Season code gets its own `features/seasons` folder and `routes/seasons.ts` rather than growing 002's admin files; only the org page and org activity touch 002's files.

## Testing strategy

**Tests first** (constitution): each lane writes its tests from this plan and data-model/contracts, tagged `[FR-…]`, `[USn-m]`, `[SC-…]`, failing for the right reason before implementation.

### pgTAP (Docker; DB lane)

- `022`, `064`, `065`, `066` build their own org (`ops.create_org` + `tests.add_first_admin`/`enroll_mfa`/`pass_mfa` for a new persona) and use season names that aren't in the data-model §9 seed, so they pass before and after T-DB-2 adds the seed.
- `022_season_invariants`: as owner, bypassing commands: name uniqueness case-insensitive (season per org incl. archived; same name in two orgs allowed; division per season), check constraints (lengths, end ≥ start, bounds, basis ranges, from ≤ to, weight 40–300), 31st division → SM025, archived season update/insert/delete of divisions → SM026, restore passes, key immutability → SM009, version bumps only on tracked columns, `copied_from` set null on source delete without a version bump, season delete with divisions → 23503, `audit.require_entry` → SM013 for an unaudited insert.
- `033_season_gate` (FR-011): table-driven like 032: the 8 commands aimed at O1 × states {`hal` control, `hal_nocheck`, `hal_stale`, `hal` after `ops.reset_mfa`, `jon` (O2, no factor; aimed at O2), `kim` (removed), `olga`, `alice` (guardian), `dana` (O2 admin aimed at O1)} → `none` for the controls, `SM016` for the unchecked admin states, `SM001` for non-admins and other orgs' admins; reads of `app.season`/`app.division` → 0 rows for every non-control state. A catalog line pins that the 8 commands each call `require_org_admin_mfa`.
- `034_season_isolation` (SC-003): 3 orgs, 2 leagues: hal sees only O1's 3 seasons / 4 divisions; ida O1 + O3; dana O2 only, and as a guardian nothing more; every command by hal with an O2 or O3 season id under `p_org` = O1 → `SM023` and with `p_org` = O2 → `SM001`; copy from another org's season → SM023, nothing created; `app.org_today` reveals nothing org-specific.
- `042_audit_004` (FR-012, SC-004): `tests.audit_delta` = `1/0/<action>` for each of the 8 commands; copy of 2 divisions = exactly 1 entry; replays and no-op updates = 0; payload shapes per data-model §3.4 (`changedFields`, range triple, `copiedFrom.divisions`); `organization_ids = {org}`, `season_id`/`division_id` set, `child_id` null; `tests.new_admin_notices()` empty and no outbox rows.
- `064_commands_seasons`, `065_commands_divisions`: every rule and error code in data-model §6.2, the order of refusals, replay returns `replayed = true`, the version returned.
- `066_org_today`: `p_at` = `2027-08-03 04:59:59+00` → `2027-08-02`; `05:00:00+00` → `2027-08-03` (CDT); `2027-01-15 05:59:59+00` → `2027-01-14`, `06:00+00` → `2027-01-15` (CST); DST start 2027-03-14 and end 2027-11-07 boundaries.
- Updated files: `010`, `00001`, `030` header, `031`, `032` (Pinned lists).

### API (Vitest; API lane)

- **Unit**: `db-errors` (SM022–SM027 mapping; SM024 sets `fields.name`); `log-redaction` (the 11 routes mounted, no body values logged).
- **Integration** (local stack, MFA-checked admins via `_util.ts`, each test its own org through the operator functions):
  - `seasons.test.ts` [US1]: overlapping divisions (3rd–4th and 4th–5th) both save, and an "as of" date outside the season's dates saves (Edge Cases); empty card; create empty (201); add the four HCYFL divisions; FR-008 order; `divisionSummary`-ready fields; card shows status relative to `seasons.today` (seasons created at today, today+1, today−1, and two current at once, Edge Cases); validation 422s; `name_taken` (case-insensitive, archived included; same name in another org OK); 30-limit → `division_limit`.
  - `seasons-copy.test.ts` [US2]: copy-sources (archived included, empty seasons excluded, preselection rule incl. none-started fallback); copy-create copies fields and applies the new "as of"; editing a copy leaves the source alone and vice versa; copy from another org's season → 410 and no season; one activity item "…(copied 4 divisions from Fall 2027)".
  - `seasons-edit.test.ts` [US3]: edit season and division (activity before/after); archive → off the card, `archivedCount`, edits → `season_archived`; restore; delete empty; delete non-empty → `season_not_empty`; stale `expectedVersion` → 409 with `changedBy.name` of the other admin and `current` (FR-014); removed division → 410; season of another season id in the path → 410.
  - `seasons-idempotency.test.ts`: the same create twice → 201 then 200, one season, one audit entry; same for a division; an id used in another org → 422.
  - `sc004-season-events.test.ts` (SC-004): table-driven: each of the 8 events → exactly one audit entry and exactly one org activity item with the expected sentence via `orgActivitySentence`; zero notices, zero fake pushes.
  - `sc005-admin-gate.test.ts`, `org-isolation.test.ts`: the 11 routes added to `ROUTES` (FR-011, SC-003 via HTTP: 404 for another org; 403 `mfa_required` without a fresh check).

### Domain unit (Vitest; lane C)

`season.test.ts`: `seasonStatus` with fixed `today` at start−1, start, end, end+1, a season across New Year; `compareSeasonsForCard` with two current, upcoming, ended; labels ("K", "1st", "2nd", "3rd", "4th", "11th", "12th"; "Grades K–2", "Grade 5", "Ages 7–8", "Age 8"; "Max 100 lb"); `divisionSummary` (AS1-4 "Grades 3–4 · Max 100 lb", AS1-5 "Ages 7–8 · as of Sep 1, 2027"); validators (each issue); `nextDivisionDefaults`; `formatDateRange` ("Aug 3 – Nov 14, 2027", "Nov 1, 2027 – Feb 28, 2028"). `orgActivity.test.ts`: every sentence in contracts/api.md.

### Mobile (jest-expo + RNTL; MOBILE lane)

Each new screen with the fake API, light and dark, phone and iPad widths, `expectAccessible()`, initial-focus assertions:
- `seasons-card`: "No seasons yet" + New season (US1-1); rows with name, sport, dates, status text, "4 divisions"; order; "Archived seasons (N)"; card above Admins (SI-1).
- `season-wizard`: step-1 focus with keyboard; field errors (US1-6: end before start); step 2 heading focus; Back keeps entries; Cancel asks "Discard this season?" only when typed; copy preselect + "You'll get"; Start empty; Create → season page; **retry after a network error sends the same `id`** and the fake API ends with one season; `name_taken` returns to step 1 with the field error.
- `season-page`: heading focus; division rows and order; Add at 30 shows the limit text; archived banner + Restore only; Delete only when empty; 410 → announcement + org page.
- `seasons-card` also covers SC-002: from the org page, tap a season row, and the season page lists its divisions.
- `season-edit`, `division-form`: prefill, focus, discard, conflict banner with the other admin's name and current values (US3-6). The time wording and the name are two separate choices, tested at exactly 5 minutes ("a moment ago"), at 5 minutes 1 second ("at <time>"), and with `changedBy: null` ("Another admin"). `name_taken` field error, remove confirmation wording, basis switch resets the range.
- `archived-seasons`: title focus; rows open the read-only season page.
- `stepper`: adjustable role, increment/decrement actions, value text, bounds disable −/+, tokens only.
- `date-field` (`test/ui/date-field.test.tsx`), with the picker mocked (research R8). Checks:
  - the field's accessible label and hint, unset and set ("Start date, August 3, 2027");
  - on iOS (`Platform.OS = "ios"`), tapping opens the sheet and Done commits the date; on Android, tapping calls `DateTimePickerAndroid.open` with `mode: "date"`, `minimumDate`/`maximumDate` and `timeZoneName: "UTC"`, and the mocked `onChange` commits;
  - Cancel/dismiss changes nothing;
  - the value never shifts a day for a phone in UTC−6 or UTC+13 (`process.env.TZ` set per test).
  `season-wizard` picks dates through the same mock.

### Maestro e2e (written and `e2e:validate`d; **not run**: user paused simulator runs 2026-12-01)

| Flow | Covers |
|---|---|
| `admin-seasons-us1-01-create-empty.yaml` | US1-1..5, independent test US1 (four HCYFL divisions), SC-002 |
| `admin-seasons-us1-02-validation.yaml` | US1-6 |
| `admin-seasons-us1-03-status-order.yaml` | US1-7, Edge "two seasons at once" (harness seeds relative to `app.org_today`) |
| `admin-seasons-us2-01-copy.yaml` | US2-1..4, independent test US2, SC-001 (timed in the recorded pass) |
| `admin-seasons-us3-01-edit-remove.yaml` | US3-1..3 |
| `admin-seasons-us3-02-archive-restore-delete.yaml` | US3-4, US3-5 |
| `admin-seasons-us3-03-conflict.yaml` | US3-6, FR-014 (the harness saves as the co-admin while the form is open) |
| `admin-seasons-nav-01-wizard.yaml` | navigation: step 2 Back keeps entries; Cancel discard; Admin tab pops to root |
| `admin-seasons-nav-02-removed-while-open.yaml` | navigation: removed while on the season page → message → Kids |
| `admin-seasons-edge-limit.yaml` | Edge "many divisions" (harness seeds 30) |
| `a11y-03-seasons-tour.yaml` | SC-005 (dark, largest text) |

The wizard retry edge case is covered by `seasons-idempotency.test.ts` and the `season-wizard` jest test (Maestro can't drop a response).

### Acceptance scenario → test location

| Scenario | pgTAP | API integration | Mobile / domain unit | Maestro (unrun) |
|---|---|---|---|---|
| US1-1 empty card | none | seasons | seasons-card | us1-01 |
| US1-2/3 wizard, start empty | 064 | seasons | season-wizard | us1-01 |
| US1-4/5 add divisions, row wording | 065 | seasons | season-page, division-form, season.test | us1-01 |
| US1-6 validation | 022, 064, 065 | seasons | season-wizard, division-form | us1-02 |
| US1-7 status | 066 | seasons | season.test, seasons-card | us1-03 |
| US2-1..4 copy | 064, 042 | seasons-copy | season-wizard | us2-01 |
| US3-1/2 edit | 064, 065, 042 | seasons-edit | season-edit, division-form | us3-01 |
| US3-3 remove | 065 | seasons-edit | division-form | us3-01 |
| US3-4/5 archive, restore, delete | 022, 064 | seasons-edit | season-page, archived-seasons | us3-02 |
| US3-6 conflict | 064, 065 | seasons-edit | season-edit, division-form | us3-03 |
| Edge: retry, limit, two current, same name | 022, 064, 065 | seasons, seasons-idempotency | season-wizard | edge-limit, us1-03 |
| FR-011 / SC-003 | 030, 033, 034 | sc005-admin-gate, org-isolation | none | nav-02 |
| FR-012/013 / SC-004 | 042 | sc004-season-events | orgActivity.test | us2-01 (activity line) |
| SC-005 | none | none | every screen test | a11y-03 |

## Pinned lists the new names will hit (each owned by one lane)

| Pinned list | File | Lane | Change |
|---|---|---|---|
| `tables_are('app', …)` (19 names, "nineteen") | `supabase/tests/database/010_catalog_guards.sql` | DB | + `season`, `division` (21) |
| `select plan(127)` | `010_catalog_guards.sql` l.12 | DB | **+16 new assertions → `plan(143)`** (listed under the table) |
| RLS-enabled table count `'21'` | `010` | DB | `'23'` |
| DML on relations `'0 of 276'` / `'0 of 138'` / service_role `'0 of 23'` / sm_operator `'0 of 115'` | `010` | DB | 25 relations: `'0 of 300'`, `'0 of 150'`, `'0 of 25'`, `'0 of 125'` |
| `pg_tables` count `'21'`; matrix coverage `'0/21'` ×2, `'0/105'`; "21 tables and 2 views" | `010` | DB | `'23'`, `'0/23'` ×2, `'0/115'` (5 × 23); text "23 tables and 2 views" |
| enum checks | `010` | DB | + `enum_has_labels` for `app.sport`, `app.division_basis` |
| "every command … exists in app" name list; "authenticated can execute every app command"; "nothing else" list; internal-helpers-granted-to-no-role list | `010` | DB | + the 8 commands and `org_today` (authenticated); a **new** assertion: the 8 commands are SECURITY DEFINER and volatile; a **separate new** assertion: `app.org_today` is STABLE SECURITY DEFINER with `search_path = ''`; + `org_time_zone`, `valid_label`, `season_in_org`, `division_in_org`, `write_season_audit`, `season_fields_json`, `division_fields_json`, `enforce_division_limit`, `enforce_season_frozen`, `enforce_division_season_open`, `bump_version` (no grant) |
| audit action check: 19 new-action names, `'19'` | `010` | DB | new test listing the 8 004 actions (`'8'`); the 002 test stays |
| `audit.require_entry` trigger table list | `010` | DB | new test for `season`, `division` |
| `columns_are` / `has_index` | `010` | DB | new: `season`, `division`, `audit.entry.season_id/division_id`, `season_name_per_org`, `division_name_per_season`, `season_by_org`, `division_by_org`, `audit_entry_by_season` |
| `audit.entry` action check constraint | migration 17 (replaced in 26) | DB | 002 list + 8 |
| `tests.matrix_tables()` (23 rows); `ext` arrays length 9; `array_fill(…, array[9])` | `00001_helpers.sql` | DB | 25 rows; length 11; `array[11]`; cells per data-model §9 |
| matrix `audit.entry` cells hal 16 / ida 19 / dana 11 | `00001_helpers.sql` | DB | 22 / 27 / 13 |
| header "21 personas x 23 relations" | `030_isolation_matrix.sql` | DB | 25 relations |
| dana Mustangs entries `'7/4'` | `031_org_isolation.sql` ~l.115 | DB | `'9/4'` |
| hal total `'0/0/17'` (+ text "the 16 of the seed") | `031_org_isolation.sql` ~l.138 | DB | `'0/0/23'` ("the 22 of the seed") |
| "no other app function demands the MFA gate" exclusion list | `032_mfa_gate.sql` ~l.150 | DB | + the 8 command names |
| control/boundary `audit_org_entries` `'16'` ×2 (+ comment) | `032_mfa_gate.sql` ~l.275, ~l.284 | DB | `'22'` |
| `SM_CODES` length 21, test name "SM001..SM021", `isSmCode("SM022")` false, `API_ERROR_CODES` length 23 | `packages/contracts/test/errors.test.ts` | C | 27; "SM001..SM027"; `isSmCode("SM028")` false and `SM027` true; 29 |
| `ORG_AUDIT_ACTIONS` length 19; `OrgDetail` fixture; `activity` fixture | `packages/contracts/test/api.test.ts` ~l.497–516 | C | 27; fixture gains `seasons`; activity gains `season/division/copied: null` |
| `ORG_AUDIT_ACTIONS`, `OrgActivityItem.changes.field` literal `"name"` | `packages/contracts/src/api/admin.ts` | C | +8; `ActivityChangeField` |
| `orgActivitySentence` switch (default "made a change") | `packages/domain/src/orgActivity.ts` | C | 8 cases |
| `KNOWN_ACTIONS` (derived from `ORG_AUDIT_ACTIONS`) and `toActivityItem` (renames only) | `apps/api/src/db/queries/admin.ts` | API | derived automatically; `toActivityItem` builds the new members |
| `ERROR_MESSAGES: Record<ApiErrorCode, string>` | `apps/api/src/db/errors.ts` | API | 6 entries (type error until added) |
| route mounts | `apps/api/src/app.ts` | API | `seasonsRoutes` |
| `ROUTES` | `apps/api/test/unit/log-redaction.test.ts` | API | + 11 routes |
| `ROUTES` (+ `Scene`/`OrgFixture`) | `apps/api/test/integration/sc005-admin-gate.test.ts`, `org-isolation.test.ts` | API | + 11 routes; fixtures gain a season and a division |
| `OrgDetail` fixtures `chargers()`, `colts()`, `chargersAtLimit()`; `recomputeOrg` | `apps/mobile/test/admin-fixtures.ts`, `test/fake-api/admin.ts` | MOBILE | `seasons` member; fake season endpoints in `test/fake-api/seasons.ts` |
| `queryKeys` | `apps/mobile/src/api/keys.ts` | MOBILE | 3 keys |
| dependencies + lockfile; jest native mocks | `apps/mobile/package.json`, `pnpm-lock.yaml`, `apps/mobile/test/fake-api/setup.ts` | MOBILE | + `@react-native-community/datetimepicker` 9.2.1 (via `expo install`); + its `jest.mock` line. `pnpm-workspace.yaml` `allowBuilds` unchanged (no install script) |
| `TABS` / tab screen options | `apps/mobile/src/app/(tabs)/_layout.tsx` | MOBILE | `tabPress` listener on `admin` (no new tab) |
| `PLANS` / `planFor` (throws on a missing flow) | `e2e/runner/plans.ts` (`plans-004.ts` after 003) | E2E | one entry per new flow |
| `MAIN = /^(us\d|edge|nav|admin-)/`; `SE_SMOKE` | `e2e/runner/run.ts` | E2E | names start `admin-seasons-` so `MAIN` matches unchanged; `SE_SMOKE` + `admin-seasons-us2-01-copy` |
| test ids | `e2e/flows/TESTIDS.md` | E2E (MOBILE uses them) | Appendix A |
| No snapshot or golden files exist (`git grep toMatchSnapshot` finds none). | | | |

**The 16 new assertions in `010`** (N for `plan(127)` → `plan(143)`):
- 2 `enum_has_labels` (`app.sport`, `app.division_basis`);
- 1 audit check for the 8 004 actions;
- 1 `audit.require_entry` trigger on season/division;
- 2 `columns_are` (season, division);
- 1 for `audit.entry.season_id/division_id`;
- 5 `has_index` (`season_name_per_org`, `division_name_per_season`, `season_by_org`, `division_by_org`, `audit_entry_by_season`);
- 2 `indexdef` checks that the two name indexes are UNIQUE on `lower(name)`;
- 1 "8 commands are SECURITY DEFINER and volatile";
- 1 "`app.org_today` is STABLE SECURITY DEFINER with `search_path = ''`".

Every other 004 change to `010` edits an existing assertion's expected value or name list (count unchanged). If the DB lane adds or drops an assertion, it updates N here and in tasks T022.

## Lanes and sequencing

Each item is sized for one implementer agent. `→` is a hard dependency. Lanes never edit another lane's files; shared names come from data-model.md and contracts/api.md verbatim.

**Phase 0 (first, small)**
- **C1 CONTRACTS + DOMAIN**: everything under Lane C, with its tests. Every TypeScript lane imports it.

**Phase 1 (parallel)**
- **T-DB-1** migrations 24–29; `022`, `064`, `065`, `066` (they build their own rows). No dependency on C1.
- **T-DB-2** `00001` world (`seed_seasons`, matrix), `010`, `030`/`031`/`032` edits, `033`, `034`, `042`. → T-DB-1 (seed uses the commands).
- **T-API-1** `queries/seasons.ts`, `routes/seasons.ts`, `app.ts`, `admin.ts` edits, errors, unit tests. → C1.
- **T-MOB-1** `Stepper`, `DateField` (install the picker with `expo install`, the jest mock, `date-field` test), `useDiscardGuard` options and the Admin-tab bypass (`leaveViaTab.ts`, tab listener), `ApiError.conflict`, keys, `seasonsApi`, `useSeasonQueries`, `SeasonsCard` in `OrgPage`, fixtures and fake API for seasons, `seasons-card` + `stepper` tests. → C1.
- **T-MOB-2a** wizard (`new.tsx`, `NewSeasonWizard`, `SeasonFields`, `CopyChoice`) + test. → T-MOB-1.
- **T-MOB-2b** season page, edit season, division form, archived list, `ConflictBanner` + tests. → T-MOB-1. (2a and 2b in parallel; `SeasonFields` is owned by 2a and imported by 2b's edit route: 2b starts its edit screen after 2a lands that one file, or 2a lands `SeasonFields` first.)

**Phase 2**
- **T-API-2** integration tests written and green. → T-DB-1, T-API-1 (T-DB-2 for nothing; integration tests make their own orgs).
- **T-E2E-1** flows, `_lib`, plans, harness helpers, `TESTIDS.md`; `pnpm --filter @sm/e2e e2e:validate` green. → C1, the test ids in Appendix A, and **003 merged** (research R14). Not run.

**Phase 3**
- **T-VERIFY** `scripts/verify --quick`, then `VERIFY_E2E=0 scripts/verify` (not green by definition; see Q1). → all except T-E2E-1. After T-E2E-1 and the merge of `main` (with 003), a final run of `e2e:validate` + `VERIFY_E2E=0 scripts/verify` is the merge check (tasks T072).
- **T-DOC** release-blocker row for the unrun 004 flows **and the native date-picker checks** (text of "Release blockers this slice adds" item 1; user decision Q1), `verification/e2e-unrun.md`, ADR 0013/0014 status after the user approves. → T-VERIFY.

**Parallel groups**: {C1, T-DB-1} → {T-DB-2, T-API-1, T-MOB-1} → {T-MOB-2a, T-MOB-2b, T-API-2} → {T-VERIFY} → reviews → {T-DOC}; separately {T-E2E-1 (after 003)} → final merge check (T072).

**Strictly sequential**: C1 → T-API-1, T-MOB-1 → T-MOB-2a/2b; T-DB-1 → T-DB-2; T-DB-1 + T-API-1 → T-API-2.

**Shared local DB** (as 002): one lane at a time runs `supabase db reset`, pgTAP or integration tests on the shared stack; the others run `scripts/verify --quick` without the stack.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Screens ship without one e2e run (simulator pause): navigation, focus and keyboard bugs surface late | High / medium | jest covers focus, discard, retry and conflicts; flows validated statically; release blocker + first-thing bulk run when unpaused (Q1). |
| R2 | 003 lands mid-way and conflicts with e2e runner, harness and `TESTIDS.md` | High / low | E2E lane starts after 003 merges (R14); no other lane touches those files. |
| R3 | Pinned pgTAP counts miscounted (seed adds audit entries) | Medium / low | Hand counts in data-model §9 and Pinned lists; the DB lane re-derives each and documents it in the matrix comment. |
| R4 | `OrgDetail` gains a required member: every 002 mobile fixture and the dev-time contract check fail until updated | Certain / low | Listed; T-MOB-1 updates fixtures first. |
| R5 | `usePreventRemove` turning step-2 Back into "go to step 1" misbehaves with the iOS swipe gesture on native-stack | Medium / medium | jest tests the handler; fallback: disable the gesture on step 2 (`gestureEnabled: false`) and keep the header Back. Confirmed only when runs resume. |
| R6 | The native date picker is unverified: no simulator run. Risks: VoiceOver/TalkBack reading of the iOS inline calendar and the Android dialog; Dynamic Type at the largest sizes (the iOS calendar is UIKit-sized and may clip in the sheet); `timeZoneName: "UTC"` honoured on both platforms (else off-by-one-day dates); Maestro driving the calendar (`_lib/pick-date.yaml` taps days by accessibility label). | Medium / medium | The sheet scrolls; dates are converted in one tested module with the zone fixed; the jest mock pins the props we pass. Release blocker 1 lists each item. **Fallback if Maestro can't drive the calendar**: 003's e2e Metro alias swaps `DateField`'s picker for a test-only text entry in the e2e variant (only the picker body; the field, label and value logic stay real). The real picker is then checked by hand in the recorded pass. |
| R6b | A native module added while runs are paused: the iOS/Android build itself is unproven (pods, Gradle) | Low / medium | The version is Expo SDK 58's own pin; it is included in Expo Go, so it builds with the SDK. The first dev-client build after the pause confirms it (release blocker 1). |
| R7 | 006 adds roles that don't require MFA; `authz.my_admin_org_ids_mfa()` returns their orgs too, so those roles would read seasons and every 002 org table | Certain when 006 lands / high | Not new to 004; recorded for 006's plan: it must narrow org-data policies per role. |
| R8 | All admin writes in an org serialise on the org row lock | Low / low | Pilot scale; unmeasured. |
| R9 | A status shown across midnight is a day stale | Low / low | Refresh on focus (002's `useRefreshOnFocus`). |

## Release blockers this slice adds (wrap-up writes them into `docs/release-blockers.md`)

1. **The unrun 004 flows (user decision Q1, 2026-12-01).** When simulator runs resume, 004 goes **first**.
   - Rebuild the dev clients (the new native date picker).
   - Run every `admin-seasons-*` flow and `a11y-03-seasons-tour` on both phones, and fix what fails.
   - Time SC-001/SC-002 into `verification/timings.md`.
   - Check the native date picker by hand:
     - (a) the iOS inline calendar in its sheet and the Android dialog open, select and cancel correctly;
     - (b) VoiceOver and TalkBack read the field label, the value, the "Opens a calendar" hint and the calendar's days, and can pick a day;
     - (c) at the largest Dynamic Type / font scale the sheet and calendar aren't clipped (scrolls) in light and dark;
     - (d) a phone set to a far zone (UTC+13, UTC−10) stores the chosen calendar day unchanged;
     - (e) `_lib/pick-date.yaml` can drive the calendar, else switch on the e2e text-entry alias (plan R6).
   - Record the results in `verification/e2e-unrun.md` and close the blocker.
2. Screen-reader pass of the new screens (folds into existing blocker 2).

## Open questions (answered by the user 2026-12-01; see Status at the top)

- **Q1. Merging without e2e.** **Answer: yes.** Merge on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`, with release blocker 1 recorded; 004's flows run first when runs resume.
- **Q2. Date entry.** **Answer: a calendar picker now** (D14, research R8).
- **Q3. Step-2 default (SI-3).** **Answer: Copy is preselected, with the "You'll get" preview, when a source season has divisions.**

## Appendix A: test ids (MOBILE and E2E; add to `e2e/flows/TESTIDS.md`)

Org page: `org-seasons-card`, `org-seasons-empty`, `org-season-row`, `org-season-status`, `org-season-new`, `org-seasons-archived-row` · Wizard: `season-new-step`, `season-new-name`, `season-new-sport-tackle_football`, `season-new-sport-flag_football`, `season-new-sport-cheer`, `season-new-start`, `season-new-end`, `season-new-asof` (each a `DateField`; its sheet: `<id>-sheet`, `<id>-sheet-title`, `<id>-done`, `<id>-cancel`; the picker host `<id>-picker`; the field error `<id>-error`), `season-new-next`, `season-new-cancel`, `season-new-step2-heading`, `season-new-start-empty`, `season-new-copy`, `season-new-copy-choose`, `season-new-copy-source`, `season-new-preview`, `season-new-preview-row`, `season-new-create`, `season-new-error` (discard dialog uses 001's `discard-dialog`, `discard-confirm`, `discard-cancel`) · Season page: `season-name-heading`, `season-meta`, `season-status`, `season-asof`, `season-archived-banner`, `season-divisions-card`, `season-divisions-empty`, `season-division-row`, `season-add-division`, `season-division-limit`, `season-edit`, `season-archive`, `season-archive-confirm`, `season-restore`, `season-delete`, `season-delete-confirm`, `season-error` · Edit season: `season-edit-name`, `season-edit-sport-<sport>`, `season-edit-start`, `season-edit-end`, `season-edit-asof`, `season-edit-save`, `season-conflict` · Division form: `division-name`, `division-basis-grade`, `division-basis-age`, `division-from-dec`, `division-from-inc`, `division-from-value`, `division-to-dec`, `division-to-inc`, `division-to-value`, `division-weight`, `division-save`, `division-remove`, `division-remove-confirm`, `division-error`, `division-conflict` · Archived: `archived-seasons-title`, `archived-season-row`.

## Complexity Tracking

| Deviation | Why | Approved by |
|---|---|---|
| Workflow: full `scripts/verify` (with e2e) can't be green for this slice; e2e flows are written and validated but not run; the native date picker is unchecked | The user paused all simulator and Maestro runs on 2026-12-01 (spec Assumptions "Tests") | user, 2026-12-01 (Q1): merge on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`; release blocker 1 |
| Principle XI: the recorded VoiceOver/TalkBack pass for 004's screens is deferred with 001/002's (release blocker 2); automated a11y checks run in jest | Same reason as 001 T070 / 002 | user, 2026-11-30 (001), extended per slice |
