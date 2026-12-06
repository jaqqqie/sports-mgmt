# Implementation Plan: Rosters (the org puts registered children on teams)

**Branch**: `010-rosters` (from `main` at 7257390) | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md) (approved 2026-12-05)

**Status**: Approved 2026-12-05 (plan gate: the four questions taken as recommended; analysis fixes F1–F13 applied 2026-12-05).

**Artifacts**:
- [research.md](research.md): facts F1–F14 read in the code (latest migration bodies), decisions R1–R18 with alternatives.
- [data-model.md](data-model.md): migrations 64–66, the column and table, triggers, policy, commands, reads (exact columns), audit, notices, personal data, the step-5b function list, pgTAP and the test world.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas, errors, the age move, the path of each new key to the screen, exact-object assertions to update, wording.
- [quickstart.md](quickstart.md): run and check locally.
- **ADRs:** amendments to [0015](../../docs/adr/0015-roles-and-permissions-as-data.md) and [0016](../../docs/adr/0016-registration-links-and-sharing-child-data.md), appended to those files marked "Proposed (010 plan gate)", as 009 did. No new ADR.

## Gate summary

**Approach.** The child's current team is one new column on the registration, `season_registration.team_id`, with a composite foreign key to `team (id, division_id, organization_id)`. The database itself then refuses a team outside the registration's current division, a division move that keeps the team, and a team move or delete while it has players. History lives in a new table `app.team_spot` (who put the child on, when, who ended it, why), written only by a trigger on that column. Two commands do every roster change: `set_registration_team` for one child (Team card, Assign sheet, Remove) and `add_registrations_to_team` for Add players (all or nothing). Both are checked against the registration's version, which now also bumps when the team changes. 009's withdraw, remove and division move clear the team in the same change and keep their single audit entry and notice. 005's team move, archive and delete refuse a team with players (`SM046`).

**Key decisions.**
1. **Storage** (R1): a column for the current team plus a trigger-fed history table. Alternative: a spot table alone, which needs triggers on both tables and a second version.
2. **Permissions** (R2, gate Q1): admins read rosters with 009's `registrations.read`. Two new permissions: `rosters.manage` (admin area, MFA, org admin role) and `own_team_rosters.read` (teams area, coach role). Both are granted by `ops.define_role` in the migration, so no role key appears in any policy or in code.
3. **Coach and guardian reads** (R3, R14): one column-limited definer read for coaches, `my_team_roster(team)`, which returns first name, last name, grade and age only. `my_child_registrations` gains the team name and its staff's names and head flags, with role labels. No policy on any family table changes.
4. **One age rule, in SQL** (R7): `app.age_on`, so a coach can never be sent a birth date. `@sm/domain`'s `ageOn` is deleted, and 009's three API call sites move into their SQL.
5. **Versions** (R5, R6): one version per registration covers both division and team. The version is checked first (as 009), then the archived season, then an unchanged save is a no-op; a stale save is always a 409.
6. **No new admin read function** (R8): the admin views compose 009's definer read with the existing row-level security (RLS) on `season_registration` and `team`.
7. **Naming** (R13): audit actions `registration.team_*`, so 009's `registration%` gate on `audit_entry_select` and the org activity filter cover them unchanged. Notice kinds `registration_team_*` fall to `guardian_notices`.

**ADR changes.** These are amendments only, appended now and marked Proposed:
- **ADR 0015**: the two permissions and the two new `assert_role_definitions` shapes.
- **ADR 0016**: coaches read child name, grade and age through a team-scoped definer read; guardians read coach names through the child's registration read; age is computed in SQL; the current team lives on the registration and history in a trigger-fed table.

**Risks** (the full table is below). The biggest:
- Re-creating 10 live functions could drop a later fix (R1).
- Whole-object assertions on `SeasonDetail`, `RegistrationDetail`, `ChildRegistration` and `CoachTeamDetail` will churn across lanes (R5).
- A coach read could leak a field (R6).
- The 500-row save and the bulk path's time are unmeasured (R8).
- Offline rosters are deferred against a constitution constraint (gate Q2).

### Questions for the plan gate

1. **Permission shape (R2).** *Recommended:* admins read with `registrations.read`; add `rosters.manage` (org admin) and `own_team_rosters.read` (coach). This means two permanent enum labels. Alternatives:
   - (a) Reuse `registrations.read/.manage` and `own_teams.read`, with no new labels. This gives up granting team assignment without registration removal (and the reverse). Any future team role that can open its team page would also read its roster, and changing that later needs a new label plus code changes to the read.
   - (b) Add `rosters.read` too, for three labels. The separation is not real while the team sits on the registration row that `registrations.read` already reads; making it real means moving the team to its own table (research R1 alternative a).
2. **Offline rosters (constitution, Additional Constraints: rosters must work at fields without a connection).** The spec puts offline views out of scope. *Recommended:* accept this as a justified violation for 010, and add a release-blocker item: before the first real use at a field, the coach's roster opens with no connection. Alternative: cache the coach roster on the phone in this slice. That puts children's names, grades and ages on the device and needs a storage and retention decision (an ADR, Principle II) that the spec did not cover.
3. **Announcement after a mixed save (wording the spec leaves open, R16).** *Recommended:* "Added 2 players and moved 1 to 3rd–4th Navy." Alternatives:
   - two sentences ("Added 2 players to 3rd–4th Navy. Moved 1 from another team."), which is longer for screen readers;
   - counting everything as added ("Added 3 players to 3rd–4th Navy."), which hides that a child left another team.
4. **Per-save cap on Add players (R10).** *Recommended:* 500 rows per save. This is configured, not measured, and stage 6 measures 100 and 500. It is not a roster size limit (FR-005): a bigger roster takes two saves. Alternatives:
   - no cap: one request could write thousands of rows (audit entries, notices, push rows) in one transaction, which is untested;
   - a cap of 100: safe, but a large division needs several saves on the phone.

No problem was found in the spec's requirements. Three readings are recorded in research R16 and are not questions:
- the Registrations row keeps 009's two-line layout, with the team added to the first line;
- the spec's "ended spots stay as history" holds for deleted teams through set-null (R4);
- the Remove confirm's body text.

### Plan gate answers (user, 2026-12-05)

1. Permissions: two new, `rosters.manage` (org admin) and `own_team_rosters.read` (coach); admins read with `registrations.read`.
2. Offline rosters: deferred as a justified violation; a release blocker is added at wrap-up (the coach's roster opens with no connection before first real use at a field).
3. Mixed save announcement: "Added 2 players and moved 1 to 3rd–4th Navy."
4. Add players cap: 500 rows per save, measured at stage 6 (100 and 500).

## Summary

- **One column, one history table** (R1): `season_registration.team_id` (current team) has a composite FK to `team (id, division_id, organization_id)` and two CHECKs. `app.team_spot` (who, when, why ended) is written by `app.sync_team_spot()` from that column, with one current spot per registration.
- **Two permissions** (R2): `rosters.manage` and `own_team_rosters.read`. Admin reads use `registrations.read`.
- **Two commands** (R6, R10): `set_registration_team(org, registration, expectedVersion, team|null)` and `add_registrations_to_team(org, team, items)`. Both check the registration's version first (it now bumps on `team_id`), then the archived season; a save with the current version that changes nothing writes nothing.
- **Consistency** (R9):
  - withdraw, remove and division move clear the team in the same change, with 009's single entry and notice (FR-007 adds one optional notice param);
  - `update_team` (move), `archive_team` and `delete_team` refuse a team with players (`SM046 team_has_players`, with the count).
- **Reads** (R3, R7, R8, R14):
  - coach: `my_team_roster(team)`, four columns;
  - guardian: `my_child_registrations` gains the team name and staff;
  - admin: 009's read plus RLS;
  - age comes from `app.age_on` everywhere.
- **Audit and notices** (R13): three actions `registration.team_put_on|moved|taken_off` through `write_roster_audit` (which sets `team_id` and `child_id`). Three guardian notice kinds `registration_team_*`.
- **API** (R11):
  - `GET …/divisions/{id}/roster`, `POST …/teams/{id}/players`, `POST …/registrations/{id}/team`;
  - `SeasonDetail`, the Registrations list and detail, `CoachTeamDetail` and `ChildRegistration` gain fields.
- **App**:
  - Roster card on the admin team page, the Add players route (full screen), and a Team card on the registration;
  - Registrations gets the No team filter and counts; the division page gets counts plus the No team yet card and Assign sheet;
  - the coach page gets the roster, and the Seasons card shows team and coaches;
  - a refusal dialog for team move, archive and delete.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0, Node 22.23.5, SQL/PL/pgSQL on Postgres 17, Expo SDK 58 / RN 0.88).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres, migrations 64–66:
- 1 new table, 1 new column, 1 new enum type;
- 5 enum labels (2 `permission_key`, 3 `notice_kind`), 3 audit actions, 2 permission rows, 2 roles changed (`role.changed` ×2);
- 3 new unique keys, 1 composite FK, 2 CHECKs;
- 2 commands, 1 coach read, 1 count read (`season_roster_counts`), 1 pure helper (`age_on`), 4 internal functions (`write_roster_audit`, `apply_team_change`, `sync_team_spot`, `enforce_team_spot_transition`);
- 10 functions re-created (`bump_version`, `assert_role_definitions`, `notify`, `withdraw_registration`, `remove_registration`, `place_registration`, `update_team`, `archive_team`, `delete_team`, and `my_child_registrations` dropped and re-created);
- 1 policy added, none changed.

**Testing**:
- pgTAP: 5 new files (`084`–`088`); changed `00001`, `010`, `024`, `030`, `032`, `037`, `039`, `067`, `072`, `079`, `081`, `082`, `083`. One add-on world, `tests.seed_rosters()`, on top of 009's.
- Vitest:
  - contracts: schemas, pinned lists, the strict coach row;
  - domain: activity sentences, and removal of the `ageOn` tests;
  - API integration, new `rosters-*.test.ts`: `org`, `bulk`, `race`, `consistency`, `coach`, `guardian`, `isolation`, `notices`;
  - API integration, changed: the exact-object files in contracts/api.md;
  - unit: `db-errors`, `push-message`.
- jest-expo with the fake API, including stack-sim tests (below).
- 4 Maestro flows, written and validated statically, **not run** (simulator paused since 2026-12-01).

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo).

**Performance Goals**: none set by the spec beyond SC-001/SC-002/SC-003 (phone timings, unrun). Unmeasured; measured in stage 6 (below).

**Constraints**:
- no role key outside migrations (`no-role-literals.sh`, `no-role-keys.test.ts`, pgTAP `037`);
- no simulator or Maestro runs;
- no notices to coaches or admins;
- no offline (gate Q2);
- release blockers 16–25 stay open.

**Scale/Scope**:
- 3 migrations;
- 1 new contracts file plus 6 changed;
- domain: 2 files changed, `ageOn` removed;
- API: 2 new files (`routes/rosters.ts`, `db/queries/rosters.ts`) and about 9 changed;
- mobile: 1 new route, 1 new feature folder (about 9 files), about 12 files changed.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | `team_spot` has RLS (`registrations.read`) and no DML grant; writes only through two `app.*` commands that start with `require_permission(rosters.manage)`. The current team inherits `season_registration`'s unchanged policy. Same-org and same-division integrity are composite FKs. Coaches read through a definer read gated on their own active assignment. `team_spot` joins the matrix (3744 cells); the add-on world covers 3 orgs (two in HCYFL, standalone Wimberley), a coach of the team, a coach of another team in the same org, an admin who coaches, registrar, treasurer, league admin, a removed guardian and a guardian of another child (SC-005) | pgTAP `030`, `085`, `072`; API `rosters-isolation.test.ts` |
| II. Data minimisation and sensitivity split | No new personal data. Coaches get name, grade and age, never the birth date: the age is computed in SQL (`app.age_on`), the coach read's result type is pinned, and the API test asserts the row's exact keys. Guardians see coach first and last names only. The list and link paths stop selecting the birth date (R7). No new log fields | `088`, `085`; data-model §6 |
| IV. Append-only audit | Each put-on, move and take-off writes exactly one entry with before and after. Repeats write none. Withdraw, remove and division move keep 009's single entry, now recording the team left (FR-017). History is kept in `team_spot`, even after a team is deleted (R4) | `087`, `082`; API `rosters-notices.test.ts` |
| V. Guardians, equal access | Every active guardian is notified except the acting admin-guardian; every guardian sees the same team line; a removed guardian loses it at once (`my_active_child_ids`) | `087`, `085` (gus) |
| VII. Consent is data | Notices use the existing `guardian_notices` purpose; `dispatch_claim` still checks consent at send. The sharing wording `registration.sharing.v1` is unchanged: the team is org data, not shared family data, and coaches' new view (name, grade, age) is in the spec (FR-012, "the guardians' sharing wording v1 is unchanged") | `087` (purpose) |
| XI. Accessibility | Headings for the Roster, Team and No team yet cards; focus per the navigation contract (below); rows and buttons ≥ 44 pt; checkbox state and filter selection exposed to screen readers; tokens only. **Violation, justified:** the screen-reader pass is deferred to a new release blocker (26), because simulator runs are paused (user decision 2026-12-01) | jest a11y checks on every new view; stack-sim tests |
| XIII. Mobile-first | Every task is on the phone. **Violation, justified:** the phone proof (4 Maestro flows; SC-001 to SC-003 timings) is written and validated statically, not run, and deferred to release blocker 26 | 4 flows (unrun) |
| Additional constraints: admin MFA | `rosters.manage` is admin-area, so MFA is enforced by CHECK; commands check it through `require_permission`; routes through `requirePermission` | `032` |
| Additional constraints: offline sideline work | **Violation, justified (gate Q2):** rosters don't work offline in this slice (spec Out of Scope). A release-blocker item requires it before the first real use at a field | release blocker 26 |
| III, VI, VIII, IX, X, XII | Not touched: no documents, no messaging (no adult-to-minor channel; coach contact is out of scope), no payments, no third party, no league rules (no roster size limit, FR-005), no background checks | – |
| Roles stay abstract | Access by permission everywhere; the two role grants are data in a migration; the guardian's coach line uses role labels from data | `039`, `no-role-literals.sh`, `no-role-keys.test.ts` |

There are three deferrals (XI, XIII, offline), all in release blocker 26. Nothing for Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/010-rosters/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/2026120X0000064_64_enums_010.sql
supabase/migrations/2026120X0000065_65_roster_schema.sql
supabase/migrations/2026120X0000066_66_roster_commands.sql
supabase/tests/database/{00001_helpers,010,024,030,032,037,039,067,072,079,081,082,083}_*.sql
supabase/tests/database/{084_roster_invariants,085_roster_isolation,086_commands_roster,087_roster_audit_notices,088_roster_reads}.sql
packages/domain/src/{registration.ts (ageOn removed),activity.ts,orgActivity.ts,index.ts} (+ tests)
packages/contracts/src/api/{rosters.ts (new),index.ts,seasons.ts,staff.ts,registrations.ts,notices.ts,children.ts,admin.ts}, src/errors.ts (+ tests)
apps/api/src/routes/{rosters.ts (new),registrations.ts,withConflict.ts,coach.ts}, src/app.ts
apps/api/src/db/queries/{rosters.ts (new),registrations.ts,seasons.ts,coach.ts,activity.ts,admin.ts}, src/db/errors.ts
apps/api/test/integration/rosters-{org,bulk,race,consistency,coach,guardian,isolation,notices}.test.ts (new), _roster-util.ts (new); exact-object files per contracts/api.md; test/unit/{db-errors,push-message}.test.ts
apps/mobile/src/app/(tabs)/admin/_layout.tsx (add-players declared fullScreenModal)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players.tsx (new)
apps/mobile/src/features/rosters/{rosterApi,useDivisionRoster,RosterCard,AddPlayersPage,NoTeamCard,AssignSheet,TeamChoiceCard,CoachRosterCard,TeamHasPlayersDialog,wording}.ts(x) (new)
apps/mobile/src/features/staff/{TeamPage.tsx,wording.ts}, features/teams/{DivisionPage.tsx,TeamForm.tsx}, features/registration/{RegistrationsList.tsx,RegistrationView.tsx,SeasonsCard.tsx,wording.ts}, features/coach/{CoachTeamPage.tsx,wording.ts}, features/notices/noticeText.ts, src/api/keys.ts
apps/mobile/test/fake-api/{rosters.ts (new),seasons.ts,registrations.ts,coach.ts,notices.ts,index.ts}, test/{fixtures,seasons-support}.ts
apps/mobile/test/screens/{team-roster,add-players,assign-sheet,team-choice,coach-roster,roster-stack}.test.tsx (new); division-page, registrations-list, registration-view, seasons-card, child-seasons, coach-team, registration-notice-text, child-activity, admin-activity, the team page and team form tests
e2e/flows/roster-010-{us1-add-players,us2-no-team-assign,us3-coach-roster,us5-team-refusals}.yaml, e2e/runner/{plans-010.ts (new),plans.ts}
docs/adr/{0015,0016}-*.md (amendments), docs/release-blockers.md (wrap-up: blocker 26)
```

**Structure Decision**: the existing monorepo layout. No new package.

## Flows (app): navigation and focus per view

Every Back bar reads "Back" (`headerBackTitle`). Focus calls use `useFocusWhenReady` (open) and `useReturnFocus`/`rememberOpener` (return); announcements use `@/a11y/announce`.

| View (route) | Opened by tap | Returned to by Back | From a link |
|---|---|---|---|
| Admin team page (`…/teams/[teamId]`), changed | as 006 (focus the team name heading). The Roster card's heading `Text` holds a ref | as 006. **From Add players:** the page remembered the Roster heading (`rememberOpener(rosterHeadingRef)`) before `router.push`, so focus returns there after Add players' announcement. **From a player's registration:** the row is the remembered opener; if it's gone (moved or taken off meanwhile), `useReturnFocus` falls back to the Roster heading | n/a |
| Remove confirm (`ConfirmDialog`, not a route) | focus the question | Cancel → focus the row's Remove; confirm → `setTeam(null)`, refetch the roster, focus the Roster heading | n/a |
| Add players (`…/teams/[teamId]/add-players`, `fullScreenModal` declared in `admin/_layout.tsx`) | focus the title; **No team** selected | Cancel (header left) → `router.back()`, no discard dialog. **Add** → `announce(<sentence>)`, invalidate queries, `router.back()`. 409 → banner, refetch, keep ticks on rows still offered. 404 → `announce(lost access)` then `router.back()` | n/a |
| Registrations (`…/registrations`), changed | as 009 (focus the season heading); **All** selected | native stack keeps scroll; the selected filter is screen state, so it survives a push and pop (not a route param) | n/a |
| Registration (`…/registrations/[registrationId]`), changed | as 009 | as 009. After **Save team**, focus stays on the Team heading with the announcement. Opened from a team page's player row: Back pops to the team page (above) | n/a |
| Division page (`…/divisions/[divisionId]`), changed | as 005 | as 005. After the Assign sheet saves: focus the No team yet heading, or the Teams heading when the card is gone | n/a |
| Assign sheet (in-screen sheet on the division page) | focus the sheet title | Cancel → focus the row's Assign; tapping a team saves at once, closes, announces | n/a |
| Coach team page (`(tabs)/teams/[teamId]`), changed | as 006 | as 006 | n/a |
| Child page Seasons card (`kids/[childId]`), changed | as 009 | as 009 | from a roster notice: the target is `child` (computed by `toItem`), so the child page opens at the top; Back returns to Activity at its scroll (`useOriginBack`, 001) |

Leaving controls:
- **Admin tab** from Add players, or from a registration opened from a team page: the tab's re-press pops the Admin stack to its root (002). Add players has no discard guard, so its ticks go without asking.
- **Teams tab** from the coach team page: Teams root (006, unchanged).
- **A roster notice** about a child I no longer see: target `none` (unchanged).
- **Losing `registrations.read`** on a team page: the roster query's 404 hides the Roster card on the next load. On Add players, a 404 gives the lost-access sentence and `back()`. Losing the coach assignment: 006's "You're no longer a coach of <team>." (unchanged).

**Navigation-stack tests** (`test/screens/roster-stack.test.tsx`, `stack-sim.ts`):
1. `[…/teams/T]` + push Add players + Add → `[…/teams/T]` (no second team page); focus target is the Roster heading.
2. The same with Cancel → `[…/teams/T]`.
3. Team page → a player's registration (`…/registrations/R`) → Back → `[…/teams/T]`.
4. Team page → Add players → Admin tab re-press → `['/admin']`.
5. Division page → Assign → save: the stack is unchanged (sheet, not a route).
6. Remove confirm on the team page: Cancel → focus on that row's Remove; confirm → focus on the Roster heading (stack unchanged).
7. Assign sheet Cancel → focus on the row's Assign.
8. Add players gets 404 (lost `registrations.read`): the lost-access sentence is announced and `back()` leaves `[…/teams/T]`.
9. Team page → a player's registration → Admin tab re-press → `['/admin']`.
10. Registrations with **No team** selected → a registration → Back: **No team** is still selected (screen state survives push/pop).
11. A roster notice in Activity → the child page → Back → Activity at its prior scroll (`useOriginBack`).

## Implementation lanes (stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **DB** | migrations 64–66; every pgTAP file in data-model §8 (moved from `supabase/tests/pending-010/`), `00001_helpers.sql` | none |
| **Contracts + domain** | `packages/contracts/src/**` (**owns** `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS`, `SM_CODES`/`API_ERROR_CODES`, `ApiErrorSchema`); `packages/domain/src/**` (`ageOn` removal, activity sentences) | none; lands first, verbatim from contracts/api.md |
| **API** | `apps/api/src/**` (**owns** `app.ts`, `db/errors.ts`, `routes/withConflict.ts`), `apps/api/test/**` | contracts commit; integration tests need the DB lane |
| **Mobile** | `apps/mobile/src/**` (**owns** `admin/_layout.tsx`, `src/api/keys.ts`), `apps/mobile/test/**` | contracts commit |
| **E2E** | `e2e/flows/roster-010-*.yaml`, `e2e/runner/{plans-010,plans}.ts`, the stage-4 temporary test-id allowlist | mobile test ids |
| **Docs** | ADR 0015/0016 amendment status after the gate; `docs/release-blockers.md` at wrap-up | plan approval |

Order: the contracts and domain commit first, then DB, API, mobile and e2e in parallel. The `ageOn` removal lands in the contracts+domain commit, with the API lane's three call sites in the same commit (the API stops compiling otherwise), so that one edit to `apps/api/src/db/queries/registrations.ts` belongs to the contracts+domain lane. A contract shape change after that lands in the API lane with a `TEMPORARY` exclusion for the mobile consumer (feature skill stage 5).

Parallel after the contracts commit: DB ∥ API ∥ Mobile ∥ E2E. Within the API lane, the parts are independent but touch different files: roster routes and queries, the `SeasonDetail` counts, the registrations list and detail fields, the coach roster, the guardian team, activity mapping and errors. Within mobile, these are independent too: Roster card with Add players, division page with Assign, the registration Team card, Registrations filters, coach page, Seasons card, notice wording, TeamForm refusals.

### Tests-first (stage 4, tester in write mode)

- **pgTAP** → `supabase/tests/pending-010/`: `084`–`088` and a `helpers-010.sql` holding the `matrix_tables` row, the matrix expectation rows and `tests.seed_rosters()`, to paste into `00001_helpers.sql`. The edits to `010`, `024`, `030`, `032`, `037`, `039`, `067`, `072`, `079`, `081`, `082`, `083` go in the same directory as patch notes.
- **Vitest**:
  - contracts schema tests, including `CoachRosterPlayer` refusing a fifth key and `AddPlayersRequest` refusing 501 items and duplicate ids;
  - domain activity sentences (three child, three org, "You …");
  - API integration files tagged with FR/SC ids, excluded with `TEMPORARY (stage 4 → 6)` until their modules land. `rosters-org.test.ts` builds SC-004's numbers (38 registered, 9 with no team, picker 3 and 6, roster 5, Ella "Outside range" for the admin and absent for the coach).
- **jest-expo**: the six new screen tests and the stack-sim file above, with `fake-api/rosters.ts`.
- **E2E**: the four flows plus a temporary test-id allowlist for `e2e:validate`.

## Phone flows (written and validated, not run)

1. `roster-010-us1-add-players`: an admin opens 3rd–4th Navy, taps Add players, ticks two rows under No team, taps "Add 2 players". The flow checks the Roster card and the announcement, then removes one player (confirm). SC-001's tap count is asserted on screen.
2. `roster-010-us2-no-team-assign`: Registrations → No team → opens a child → Team card → Save team. Then the division page → Assign → team (SC-002: two taps).
3. `roster-010-us3-coach-roster`: a coach opens Teams → their team. The flow checks the Roster card's names, grades and ages, and that no "Outside range" text is shown (SC-003).
4. `roster-010-us5-team-refusals`: archive and delete on a team with players show the refusal and OK; the team page stays.

All four join a new release blocker 26 at wrap-up, together with the screen-reader pass of the new and changed views, the offline item (gate Q2) and a largest-Dynamic-Type check.

## Measurements (stage 6; measured 2026-12-05)

Machine: another project was running, so these are indicative, not clean. `uptime` load averages (1, 5, 15 min): at the start of the final measuring run 3.95 6.47 7.26; at its end 6.23 6.64 7.17 (earlier attempts in the session: 5 to 9). Numbers below are from the second full attempt; the first measuring attempt was discarded for the method reason below.

**Method.** A scratch database `scratch010` (`pg_dump`/`pg_restore` of the local stack's database, dropped afterwards); the API ran in-process through the integration harness (`createWorld`, `DB_URL` pointed at the scratch database), as an MFA-checked admin. Seeded through the API: world A has 600 active registrations in the season (150 each in 3rd-4th, K-2nd, 5th, 6th); world B has 600 in 3rd-4th with two teams. Timings are the client's wall time for one request, one at a time. Pitfall found: the scratch database cannot see gotrue's `auth.users`/`sessions`/`mfa_factors`/`mfa_amr_claims` (gotrue writes to the main database), so they were foreign tables during seeding; with them every admin request cost about 1.7 s (a plain season read), which swamped everything. The final run snapshots those four tables into local tables after seeding and before measuring; a plain season read then takes about 55 ms (the same call on the shared database).

| What | Result |
|---|---|
| `GET …/divisions/{id}/roster`, 600 in the season, 150 in the division, 33 KB body, 20 requests after 2 warm-ups | median 272 ms, max 288 ms |
| `POST …/teams/{id}/players`, 100 items, 5 runs (run 1 adds, runs 2-5 move the same 100 between two teams) | median 244 ms, max 248 ms |
| `POST …/teams/{id}/players`, 500 items, 5 runs (same pattern) | median 410 ms, max 419 ms |
| `rosters-race.test.ts` (5 tests, including the 50 pairs) | 25.3 s wall (vitest duration), shared local database, load 4.4 to 4.7 |
| pgTAP full suite (`supabase test db`) | not comparable: 294 s, 63 files, 8,952 tests, run on the shared database that has had many integration runs and no reset, and `088_roster_reads.sql` failed 39 of 59 tests (1, 20-51, 53-58). Re-run on a fresh `supabase db reset` before comparing with 009's 23 s |

**Verdicts.** `ROSTER_ADD_MAX = 500` is confirmed: 500 items take 0.41 s median, far under 5 s, and 100 items 0.24 s. The division roster read at 0.27 s with 600 in the season does not call for a division-scoped variant of `season_registration_rows` yet.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Re-creating 10 live functions drops a later fix (this plan read migration files, not a running database) | Low / high | copy each from `pg_get_functiondef` after a reset at 63; diff old and new bodies in review; every changed line marked `-- 010` |
| R2 | `my_child_registrations` is dropped and re-created and loses its grant, so the Seasons card gets a 500 | Medium / high | the grant is in the same migration; `010` asserts the grant; `083` pins the result type |
| R3 | The sync trigger picks the wrong end reason, or the current spot disagrees with `team_id` | Medium / medium | `084` checks every path and asserts the agreement after each command in the file |
| R4 | A command misses the `SM046` check and the FK answers with a raw `23503` (a 500) | Medium / medium | `067` and the API `rosters-consistency.test.ts` cover move, archive and delete with players; the FK is the backstop, not the message |
| R5 | Whole-object assertions (`SeasonDetail`, `RegistrationDetail`, `ChildRegistration`, `CoachTeamDetail`, activity items) go red in lanes that don't own them | High / low | stage 3's pin grep assigns each to the API or mobile lane (list in contracts/api.md); the new fields are null or `[]` for most fixtures |
| R6 | A coach read returns a field beyond FR-012, or the API adds one | Low / high | the result type is pinned in `088`; `CoachRosterPlayer` is a `strictObject` parsed in the API test; `085` checks every non-coach persona gets `SM001` |
| R7 | Removing `ageOn` breaks a consumer the grep missed | Low / low | the TypeScript compile fails at once; the grep found only the API |
| R8 | The bulk save's time at 500 rows is too slow on a phone connection | Unknown / medium | measured in stage 6; the cap can drop without a contract change beyond `ROSTER_ADD_MAX` |
| R9 | Someone later renames the actions away from the `registration` prefix and the audit gate stops covering them | Low / high | `087` asserts that a role without `registrations.read` reads 0 of the three actions |
| R10 | `030`'s counts move for every persona (permission and role_permission rows, one more relation) | Certain / low | the DB lane owns `030` and the helper; expected values in data-model §8 |
| R11 | Making `team.division_id` part of a referenced key slows team moves | Low / low | all team commands already hold the org row lock; measured indirectly by the `teams-*` integration suite time |

## ADRs

- **Amendment to 0015** (appended, Proposed): `rosters.manage` and `own_team_rosters.read`, and the two new `assert_role_definitions` shapes. Admin roster reads use `registrations.read`.
- **Amendment to 0016** (appended, Proposed):
  - the current team is `season_registration.team_id`, with same-division integrity by composite FK, and history in `team_spot`, written by a trigger;
  - coaches read child name, grade and age through `my_team_roster`, team-scoped and column-limited, with no policy branch on family tables;
  - guardians read the team and coach names through `my_child_registrations`;
  - age is computed only in SQL (`app.age_on`), so a reader who must not see birth dates never receives one.
- No new ADR: storage and permissions extend 0015 and 0016's patterns rather than adding a new cross-cutting one.

## Complexity Tracking

None.
