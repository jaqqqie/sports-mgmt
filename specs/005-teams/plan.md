# Implementation Plan: Teams in a division

**Branch**: `005-teams` (from `main` at bdb27d5) | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md) (approved 2026-12-02)

**Status**: Approved 2026-12-02 (Q1 yes, Q2 yes; SI-1..SI-10 defaults taken, recorded in spec.md "Changed after approval").

**Input**: `specs/005-teams/spec.md`

**Artifacts**:
- [research.md](research.md): decisions R1–R12.
- [data-model.md](data-model.md): binding DDL, commands, error codes, audit payloads, pgTAP world.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas, error bodies, activity wording.
- [quickstart.md](quickstart.md): run and check locally.
- **No new ADR.** Teams follow ADR 0014 (version check, client-supplied ids), 0010/0002 (org on every row, one-column RLS), 0007 (audit), 0013 (org dates; teams have none). Research R1–R12 are choices inside this slice.

## Summary

An MFA-checked org admin manages a season's teams on the phone (layout B): division rows on the season page show active-team counts and open a new **division page**. It lists the division's teams, with **Add a team**, **Edit division** (004's form, without Remove) and **Remove division**. **Edit team** renames and moves a team within the season in one save, and archives, restores or deletes it. The new-season wizard can **also copy team names**.

How:
- **Data**: one new table `app.team` with `organization_id`, `season_id`, `division_id`, tied to the division by a three-column FK `(division_id, season_id, organization_id) → division (id, season_id, organization_id) on delete restrict`. A team can't change season, and a division with teams can't be deleted, even if a command is bypassed. RLS is 004's one-column `my_admin_org_ids_mfa` policy. Writes go only through five `app.*` team commands. `app.remove_division` refuses with a count (`SM029`). `app.create_season` gains `p_copy_teams`. Five audit actions; a copy-create stays one entry.
- **API**: a new `routes/teams.ts` (5 routes). Teams ride inside 004's `SeasonDetail`, so every season-area view shares one cache entry. Three new error codes. Org activity learns five sentences and "copied … and N teams".
- **Phone**:
  - New `features/teams` folder: the division page, the team form (add and edit), the read-only team view, the archived teams list.
  - The 004 division edit route moves under `divisions/[divisionId]/edit`.
  - Two small UI additions: a `CheckboxRow` and an OK-only `ConfirmDialog`.
  - One a11y hook, `useReturnFocus`.
- **Tests**: pgTAP (catalog, invariants, gate, isolation over 3 orgs in 2 leagues, audit, commands, copy), API integration, domain unit tests, jest screen tests. Maestro flows are written and statically validated only (`e2e:validate`), **not run**: simulator runs have been paused since 2026-12-01.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0.3, Node 22.23.5, SQL/PL/pgSQL on Postgres 17).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres:
- 1 new table (`app.team`) and 1 new unique key on `app.division`;
- 1 nullable column and 1 index on `audit.entry`;
- 5 new commands, 2 changed (`remove_division`, `create_season` with a new signature);
- 2 helpers, 2 new trigger functions, 1 replaced (`bump_version`);
- migrations 30–34 (data-model §8).

Nothing is stored on the phone.

**Testing**: as 004: pgTAP, Vitest (unit + integration against the local stack), jest-expo + RNTL with the fake API, Maestro (written and validated only).

**Target Platform**: unchanged (iOS 16.4+, Android 7+).

**Project Type**: mobile app + API + database, monorepo (unchanged).

**Performance Goals**: SC-001 (add a team in under 20 s), SC-002 (copy-create with teams in under 1 min) and SC-003 (two taps) are measured by stopwatch in the recorded pass once simulator runs resume. **Nothing is measured yet.** `SeasonDetail` now carries every team of the season: at most 600 at the limits (30 × 20), one indexed query. Its cost is unmeasured.

**Constraints**: admin screens online-only (as 002/004); every colour and size from `packages/theme` tokens (lint-enforced); no `Intl` in the app; team order computed in `@sm/domain` (research R5).

**Scale/Scope**:
- 5 new phone routes, 1 moved, 3 changed screens (season page, division form, wizard step 2);
- 5 new endpoints, 3 changed;
- 1 table, 5 audit actions, 3 error codes.

Limits are the spec's: 20 teams per division (archived included) and names of 1–40 characters. The plan keeps 20: HCYFL-size orgs field 1–4 per division, so 20 leaves room without letting a division page grow unbounded.

## Constitution Check

*GATE: checked before Phase 0 and re-checked after Phase 1. Result: **PASS** with the deviations in Complexity Tracking.*

| Principle / constraint | How this plan complies | Check evidence |
|---|---|---|
| **I. Tenant isolation** | `app.team` has RLS with the 004 one-column policy and no DML grants; writes only through commands that call `app.require_org_admin_mfa`. Same-org by composite FK (a team can't point at another org's or season's division). Joins the persona × table matrix. | pgTAP `010` (RLS count, grants, matrix coverage), `030` matrix (26 relations), `036_team_isolation.sql` named checks over 3 orgs in 2 leagues (SC-004), API `org-isolation.test.ts` extended |
| **II. Data minimization** | A team holds only a name and who/when (data-model §3.2, tier "admin"). Team names aren't personal data. Nothing new is logged (001 allowlist). | `010` `columns_are` for team; `log-redaction.test.ts` new routes |
| **III. Documents** | N/A. | none |
| **IV. Append-only audit** | Teams are not on IV's mandatory list (eligibility, weight, play counts, money, roles, guardianship), but FR-010 asks for the same treatment: one entry per add/change/archive/restore/delete, with before/after, in the same transaction. The copy-create's single entry lists every team created. `audit.require_entry` trigger on team. | `043_audit_005.sql`; API `teams-events.test.ts` |
| **V. Guardians** | Unchanged; guardians read no team (FR-009). | `036`: alice and dana-as-guardian read 0 other-org rows; matrix |
| **VI. Adult-to-minor communication** | No messaging, no notices (FR-011). | none |
| **VII. Consent** | No new message or purpose. | none |
| **VIII. Card data / funds** | N/A. | none |
| **IX. Third parties** | No outbound call, no new dependency. | none |
| **X. League rules versioned** | Teams carry no rule; nothing judges a child (rosters come later). | none |
| **XI. Accessibility** | Existing primitives plus `CheckboxRow` (role checkbox, checked state, tokens) and an OK-only `ConfirmDialog`. Focus follows the spec table, including the new "focus returns to the opener" (`useReturnFocus`, research R7). Announcements for move, archive and delete. `expectAccessible()` in light/dark, phone/iPad, largest text. Screen-reader pass deferred with 001/002/004 (release blocker 2). | jest screen tests; `checkbox-row.test.tsx`; Maestro `a11y-04-teams-tour.yaml` (written, not run) |
| **XII. Background checks** | N/A. | none |
| **XIII. Mobile-first** | Every capability is a phone flow. | jest screens; Maestro flows on iPhone 15 and SE (written) |
| Secrets | None added. | unchanged |
| Admin authentication (MFA) | Every team read (RLS) and write (command) needs a fresh check (002 gate). | `035_team_gate.sql`; API `sc005-admin-gate.test.ts` extended |
| Offline sideline work | N/A: setup is online-only; offline shows 001's banner with Retry; add-team retry reuses the id (ADR 0014). | `team-form` retry test |
| Law follows the user | Nothing touched. | none |
| Outbound requests | None. | none |
| Workflow: tests first | Each lane writes its tests from this plan, tagged `[FR-…]`/`[USn-m]`/`[SC-…]`, failing for the right reason first. | lane tasks |
| Workflow: `scripts/verify` is the single definition of green | **Deviation (Q1)**: like 004, 005 would merge on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`; the unrun flows become release blocker 17. | Complexity Tracking |
| Multi-tenant fixtures ≥ 2 orgs | World of 3 orgs in 2 leagues; teams in all three (data-model §9). | data-model §9 |

**Post-design re-check (after Phase 1)**: PASS. No constitution amendment is needed.

## Spec issues (the plan uses the stated default; raise them with the user)

| # | Issue | Plan default | Alternative |
|---|---|---|---|
| SI-1 | FR-011's examples say "Dana added …"; 002/004 activity uses the full name ("Dana Whitfield"), "You" for the caller. | Full name, as every other activity line. | First name only for team lines (inconsistent). |
| SI-2 | US2-2's "Moved 3rd–4th White to 5th." when the same save also renames. | The name after the save: "Moved 5th White to 5th." | The old name. |
| SI-3 | Only a move is "announced and shown on the page"; archive and delete remove the row silently for screen-reader users. | Also announce and show "Archived 5th Gold." / "Deleted 5th White." on the division page (research R8). | Move only, as written. **Q2.** |
| SI-4 | Moving into a division that already has 20 teams isn't mentioned. | Refused (`team_limit`): "5th already has 20 teams. Choose another division." under the Division choice; the app checks first with the loaded counts. | Allow (the limit would then only cap adds). |
| SI-5 | US3-1's "3rd–4th still has 3 teams" counts archived teams (FR-007), while the Teams card shows only active ones. | Exactly the spec's wording; the count includes archived teams; the division page also shows "Archived teams (N)" just above. | Add "(1 archived)". |
| SI-6 | Wizard: what happens to the checkbox when the admin picks another source. | One `copyTeams` choice kept across sources (initially ticked); shown only when the chosen source has active teams; sent `false` otherwise. | Re-tick on every source change. |
| SI-7 | Where the "8 teams in 4 divisions" line sits, and with no divisions. | The first line inside the season page's Divisions card, under its heading; hidden when the season has no divisions (004's "No divisions yet" stays). | Under the season's dates. |
| SI-8 | An archived season's active teams: what the row opens. | The same read-only team view as an archived team (heading, division line), with no actions. | Not tappable. |
| SI-9 | Edit team in a stale view: the Division choice shows divisions removed meanwhile. | Choosing one and saving gets "That division was removed. Choose again."; the list refreshes and the choice resets to the team's current division; the typed name stays. | none |
| SI-10 | Division page second line for an age division: the spec gives only the grade example. | Range and weight ("Ages 7–8 · Max 80 lb", weight omitted when none) and the season line "Fall 2027 · ages as of Sep 1, 2027" ("grades" for grade divisions). | none |

## Decisions

| # | Decision | Default taken | What it gives up |
|---|---|---|---|
| D1 | Team keys | `organization_id`, `season_id`, `division_id` on the row; three-column FK to a new `division (id, season_id, organization_id)` key, `on delete restrict`; `season_id`/`organization_id` immutable by trigger (R1) | one redundant column, one index |
| D2 | Name rule | unique index `(season_id, lower(name))`, archived included; `SM024` | dash/space variants count as different |
| D3 | Limit | 20 per division, archived included; command check + `before insert or update of division_id` trigger under the division lock (`SM028`) | none |
| D4 | Archive / restore / delete | archive freezes the team (`SM030`); restore clears it; delete only when not archived; hard delete with a full `before` (data-model §6.2) | 006 tightens delete |
| D5 | Division removal with teams | command refuses with the count (`SM029`, `error.teamCount`); FK restrict is the backstop (R2) | none |
| D6 | Copy with teams | `create_season(…, p_copy_teams boolean default false)`, divisions copied in a loop with ids made first, active teams only, one entry (R3) | a signature change (drop + create) |
| D7 | Read shape | teams inside `SeasonDetail`; no new GET, no new query key (R4) | bigger season payload |
| D8 | Concurrency and retry | team `version` + `expectedVersion` on every change; client id on add; the conflict body is 004's with the team's changer (ADR 0014) | none |
| D9 | Move target gone | `410 gone` + `fields.divisionId = "gone"` (R2) | two `detail` cases in `mapDbError` |
| D10 | Natural order | `compareTeamNames` in `@sm/domain`, API sorts (R5) | code-point order for non-ASCII |
| D11 | Routes | division page at `divisions/[divisionId]/index`; edit form moved to `…/edit`; teams under the division path (R6) | three 004 flows and two jest files change |
| D12 | e2e | written and validated only (R12) | late discovery of navigation bugs (risk R1) |

## Architecture

### Components and data flow (additions to 004's diagram)

```
Phone (apps/mobile)
  seasons/[seasonId] (SeasonPage) ─ division row (count) ─▶ divisions/[divisionId] (DivisionPage) ─┬─ team row ─▶ divisions/[divisionId]/teams/[teamId] (TeamForm | TeamView)
                                                                                                    ├─ Add a team ─▶ …/teams/new (TeamForm)
                                                                                                    ├─ Archived teams (N) ─▶ …/teams/archived ─▶ …/teams/[teamId] (TeamView, Restore)
                                                                                                    ├─ Edit division ─▶ divisions/[divisionId]/edit (DivisionForm, no Remove)
                                                                                                    └─ Remove division (dialog; refusal with count) ─▶ dismissTo season page
  seasons/new step 2 (CopyChoice) ─ "Also copy team names (N teams)" ─▶ POST …/seasons { copyTeams }
apps/api
  routes/teams.ts ─ requireOrgAdminMfa ─▶ requireSeasonInOrg ─▶ requireDivisionInSeason | requireTeamInSeason ─▶ db/queries/teams.ts ─▶ select app.<team command>(…)
  routes/withConflict.ts (moved from seasons.ts) ─ conflictFor(target: season | division | team)
  db/queries/seasons.ts getSeasonDetail ─▶ + teams per division, counts, can     copySources ─▶ + teamCount
  db/queries/admin.ts toActivityItem ─▶ + teamParts (team, division change, copied.teamCount)
Postgres: app.team (RLS: my_admin_org_ids_mfa), 5 commands, remove_division (SM029), create_season(+p_copy_teams), triggers; audit.entry(+team_id)
packages/domain/team.ts: TEAM_LIMITS, compareTeamNames, validateTeamName, teamCountLabel, seasonTeamsLine, divisionLimitsLine
```

### Flow: add a team (US1)

1. Season page row → division page (focus on the name heading). The Teams card lists `division.teams.filter(t => !t.archived)` in API order, with "No teams yet" when there are none. Below them are **Add a team** (when `division.can.addTeam`, otherwise the limit text) and "Archived teams (N)" when N > 0.
2. **Add a team** → `teams/new`. On mount, `teamId = randomUUID()`. Focus goes to the name field with the keyboard up. **Cancel** (a body button `team-new-cancel`, as 004's wizard `season-new-cancel`; accepted in review 2026-12-02) is guarded by `useDiscardGuard(dirty, { title: "Discard this team?", message: "What you entered hasn't been saved." })`. The hint under the field reads "Each team in the season needs its own name."
3. **Add team** runs `validateTeamName`, then the pre-check: the name is taken when a case-insensitive match exists among **all** the season's teams, archived included. If taken, the field error shows and nothing is sent. Otherwise `POST …/divisions/{divisionId}/teams { id, name }`.
   - 201 or 200: `markSaved()`, `cache.changed(season)`, `router.back()`. The division page lists the team in name order and focus returns to **Add a team**, in the Teams card (R7).
   - `name_taken`: field error.
   - `team_limit`: `team-error` with the limit text.
   - `410` (division or season gone): see "Gone".
   - Offline: 001's banner with Retry, which sends the same id.

### Flow: edit, move, archive, restore, delete (US2)

- **Team row → `teams/[teamId]`.** The mode is fixed from a snapshot taken when the view opens, so a refetch never flips it:
  - `team.can.edit` → `TeamForm` in edit mode;
  - otherwise (team archived, or season archived) → `TeamView`, read-only.
- **The edit form**: the name field (focused, keyboard up) and the **Division** choice. The choice is a `RadioGroup` of the season's divisions in `compareDivisions` order, the current one selected, each option labelled with its name. Below it: **Save**, **Archive team**, **Delete team**.
- **Save** sends `PATCH { expectedVersion, name?, divisionId? }` with only the changed keys. Nothing changed → `back()` without a request. Client pre-checks: the name rule, and the target division's `teams.length` against 20.
- **Save succeeds**:
  - `markSaved()` and `cache.changed`;
  - if the division changed, `postDivisionNotice(originDivisionId, "Moved <new name> to <target>.")` and `announce` it;
  - `router.back()` to the division page it came from. The moved team is gone from that list, and focus lands on the notice (R7, R8).
- **Archive team** confirms with "Archive 5th Gold?" / "It leaves the Teams card. You can restore it later." / **Archive**. Then `POST …/archive`, notice "Archived 5th Gold." (SI-3), and `back()`.
- **Delete team** confirms with "Delete 5th White?" / "This can't be undone." / **Delete**. Then `POST …/delete`, notice "Deleted 5th White.", and `back()`.
- **TeamView** (archived team): the name heading (focused), "<division> · Archived <date>", and **Restore team** when `team.can.restore`. Restore → `POST …/restore` → `back()` to the Archived teams list.
- **Archived teams** (`teams/archived`): the title "Archived teams" (focused) and one row per archived team, which opens `TeamView`.

### Flow: remove a division, edit a division (US3)

- **Remove division** on the division page (shown when `division.can.remove`):
  - `division.teams.length > 0` → the OK-only `ConfirmDialog` (R10) with `REMOVE_REFUSED`, and no request.
  - Otherwise 004's confirm, "Remove 6th from Fall 2027?" / "You can add it again later." / **Remove**. Then `POST …/remove` with `division.version`.
- **Remove succeeds**: set the `leaving` ref, `router.dismissTo({ pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]", params })`, then `cache.changed(season)`.
- **Remove fails**:
  - `409 division_not_empty` (stale view): `cache.changed(await seasonsApi.season(...))`, then the refusal dialog with `error.teamCount`.
  - `409 edit_conflict`: `division-page-conflict` banner (004's `ConflictBanner`) and `cache.conflicted`.
  - `season_archived`: `division-page-error`.
  - `410`: see "Gone".
- **Edit division** → `divisions/[divisionId]/edit`: 004's `DivisionForm`, unchanged except that **Remove division** and its mutation are deleted. Save → `router.back()` to the division page, which shows the new name and range. On the season page the row updates from the same cache entry.

### Flow: copy teams (US4)

`CopyChoice` receives `copyTeams` and `onCopyTeamsChange`. While Copy is selected and `selected.teamCount > 0`, it shows the `CheckboxRow` `season-new-copy-teams` ("Also copy team names (8 teams)", description "Names only. Archived teams aren't copied."), and, while ticked, each preview row's caption adds " · 3 teams". `NewSeasonWizard` sends `copyTeams: copyTeams && selected?.teamCount > 0`. Everything else (retry with the same `seasonId`, `name_taken` back to step 1, source gone) is 004's.

### Conflicts and gone

- `409 edit_conflict` on a team save, archive, restore or delete: the form keeps the snapshot pattern of 004's `DivisionForm`:
  - `team-conflict` banner with 004's `conflictText` ("Marcus Lee changed this a moment ago. Here's what's saved now.", "…at 3:40 PM" after 5 minutes, "You changed this…");
  - the body remounts on `conflict.current` (the team found by id in any division) with the new `version`;
  - `cache.conflicted`.

  Saving again applies on top of the current values.
- `410` on a team route: fetch the season once, then the first of these that applies:
  - the season is gone → 004's `handleSeasonGone`;
  - `fields.divisionId === "gone"` → the form stays; `team-division-error` "That division was removed. Choose again."; the choice resets to the team's current division and the list refreshes (`cache.changed(fresh)`);
  - the team is missing → `announce("This team was removed.")`, then `back()` when the origin division still exists, else `dismissTo` the season page;
  - add, with the division missing → `announce("This division was removed.")` and `dismissTo` the season page.
- Division page opened while someone removes the division: `useDivision` sees `missing`, then announces "This division was removed." and calls `dismissTo` to the season page (R11). Not while its own Remove is in flight.
- `DivisionForm` (edit) when its division is gone: "This division was removed." and **`dismissTo` the season page** (was `back()`; the division page under it is gone too).
- `404` → 002's `handleOrgGone`; `403 mfa_required` → 002's gate. Both through `useSeasonFailure`.

### Navigation and focus (the spec table is binding; implementation notes)

| View | Route file | Open focus | On return |
|---|---|---|---|
| Season page (changed) | `seasons/[seasonId]/index.tsx` (unchanged file) | 004 | 004; rows show counts from the cache |
| Division page | `seasons/[seasonId]/divisions/[divisionId]/index.tsx` | `division-page-heading` (`useFocusWhenReady`) | `useReturnFocus`: the remembered opener (team row by id, `division-add-team`, `division-archived-teams-row`, `division-edit`), else `division-page-notice` when it is showing, else `division-teams-heading` |
| Add a team | `…/divisions/[divisionId]/teams/new.tsx` | `team-name`, keyboard | n/a |
| Edit team / team view | `…/divisions/[divisionId]/teams/[teamId].tsx` | edit: `team-name`, keyboard; view: `team-view-heading` | n/a |
| Archived teams | `…/divisions/[divisionId]/teams/archived.tsx` | `archived-teams-title` | `useReturnFocus` with fallback the title |
| Edit division (moved) | `…/divisions/[divisionId]/edit.tsx` (`git mv` of 004's `[divisionId].tsx`) | `division-name`, keyboard (004) | n/a |

- **Writes**:
  - add, edit and restore → `router.back()`;
  - archive and delete → `router.back()` (the edit form is only ever opened from the division page, so back is the division page);
  - remove division → `router.dismissTo` the season page.
- **Admin tab, other tab, losing access, unsaved forms**: 004's mechanisms unchanged (`leaveViaTab`, `useDiscardGuard`, `handleOrgGone`). Add-team uses `useDiscardGuard`'s `{ title, message }` option; edit team uses the default "Discard changes?".
- **Archived season**: division rows still open the division page. It shows no Add, Edit or Remove; team rows open `TeamView`; "Archived teams (N)" is still listed.

### Wording (`apps/mobile/src/features/teams/wording.ts`, single owner; season-page and wizard additions in `features/seasons/wording.ts`)

| Key | Text |
|---|---|
| `teamCountLabel(n)` (domain) | "No teams" · "1 team" · "3 teams" |
| `seasonTeamsLine(teams, divisions)` (domain) | "8 teams in 4 divisions" · "1 team in 1 division" · teams 0 → "No teams yet" |
| `divisionLimitsLine(d)` (domain) | "Grades 3–4 · Max 100 lb" · "Ages 7–8" (no weight → range only) |
| season page row subtitle | `${divisionSummary(d, ageAsOf)} · ${teamCountLabel(d.teamCount)}` |
| `DIVISION_PAGE.seasonLine(season, basis, asOf)` | "Fall 2027 · grades as of Sep 1, 2027" / "… · ages as of …" |
| `DIVISION_PAGE.teams` / `.noTeams` / `.addTeam` | "Teams" / "No teams yet" / "Add a team" |
| `DIVISION_PAGE.teamLimit` | "A division can have up to 20 teams, archived ones included." |
| `DIVISION_PAGE.archivedRow(n)` | "Archived teams (N)" |
| `DIVISION_PAGE.edit` / `.remove` | "Edit division" / "Remove division" |
| `DIVISION_PAGE.removed` | "This division was removed." (= 004 `DIVISION_FORM.removed`) |
| `REMOVE_REFUSED.title(name, n)` | "3rd–4th still has 3 teams" ("1 team") |
| `REMOVE_REFUSED.message(name, n)` | "Move them to another division or delete them, then remove 3rd–4th." · n = 1: "Move it to another division or delete it, then remove 3rd–4th." |
| `REMOVE_REFUSED.ok` | "OK" |
| `TEAM_FORM.addTitle` / `.editTitle` | "Add a team" / "Edit team" |
| `TEAM_FORM.name` / `.hint` | "Team name" / "Each team in the season needs its own name." |
| `TEAM_FORM.add` / `.save` / `.cancel` | "Add team" / "Save" / "Cancel" |
| `TEAM_FORM.division` | "Division" |
| `TEAM_ERRORS.required` / `.tooLong` / `.taken(name)` | "Enter a team name." / "Use 40 characters or fewer." / "Another team in this season is called 3rd–4th Navy." |
| `TEAM_ERRORS.limit` (add) / `.targetFull(division)` (move) | "A division can have up to 20 teams, archived ones included." / "5th already has 20 teams. Choose another division." |
| `TEAM_ERRORS.targetGone` | "That division was removed. Choose again." |
| `TEAM_ERRORS.teamArchived` | "This team is archived. Restore it to make changes." |
| `DISCARD_TEAM` | "Discard this team?" / "What you entered hasn't been saved." |
| `TEAM_FORM.archive` + confirm | "Archive team" · "Archive 5th Gold?" / "It leaves the Teams card. You can restore it later." / "Archive" |
| `TEAM_FORM.delete` + confirm | "Delete team" · "Delete 5th White?" / "This can't be undone." / "Delete" |
| `NOTICE.moved(team, division)` / `.archived(team)` / `.deleted(team)` | "Moved 5th White to 5th." / "Archived 5th Gold." / "Deleted 5th White." |
| `TEAM_VIEW.archivedLine(division, at)` / `.activeLine(division)` | "5th · Archived Nov 2, 2027" / "5th" |
| `TEAM_VIEW.restore` | "Restore team" |
| `TEAM_GONE` | "This team was removed." |
| `ARCHIVED_TEAMS.title` | "Archived teams" |
| `STEP2.copyTeams(n)` / `.copyTeamsHint` (seasons wording) | "Also copy team names (8 teams)" ("1 team") / "Names only. Archived teams aren't copied." |
| preview row caption, ticked | `${divisionSummary(d, ageAsOf)} · ${teamCountLabel(d.teamCount)}` |

## Project Structure

### Documentation (this feature)

```text
specs/005-teams/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/api.md
├── checklists/requirements.md
├── verification/            # stage 6: timings.md (SC-001/002/003, once runs resume), a11y notes, e2e-unrun.md
└── tasks.md                 # /speckit-tasks
```

### Source code: files per lane (a lane edits only its files)

**Lane C (contracts + domain)**:
```text
packages/domain/src/team.ts (new) + test/team.test.ts      # TEAM_LIMITS {nameMax 40, maxPerDivision 20}, compareTeamNames, validateTeamName
                                                            #   ("required" | "too_long"), teamCountLabel, seasonTeamsLine
packages/domain/src/season.ts (+ test)                      # divisionLimitsLine
packages/domain/src/orgActivity.ts (+ test)                 # team sentences; copied with teams; OrgActivityItemInput.team, copied.teamCount
packages/domain/src/index.ts                                # export team.ts
packages/contracts/src/api/seasons.ts                       # TeamParams, Team, Division/SeasonDetail/CopySource additions,
                                                            #   TeamCreateRequest, TeamUpdateRequest, SeasonCreateRequest.copyTeams
packages/contracts/src/api/admin.ts                         # ORG_AUDIT_ACTIONS +5, ActivityChangeField "division", OrgActivityItem.team, copied.teamCount
packages/contracts/src/errors.ts                            # SM028–SM030, three API codes, ApiErrorSchema.error.teamCount
packages/contracts/test/{api,errors}.test.ts                # pinned lengths and fixtures (Pinned lists)
```

**Lane DB**:
```text
supabase/migrations/20261202000030_30_teams.sql … 20261202000034_34_commands_teams.sql     (data-model §8)
supabase/tests/database/00001_helpers.sql                 # tests.seed_teams(), seed_world(_or_diag) stage 4, team_id/team_version, matrix col 26
supabase/tests/database/010_catalog_guards.sql            # pinned counts and lists (+13 assertions)
supabase/tests/database/023_team_invariants.sql (new)     # as owner: checks, name index, limit trigger, frozen season/team, key immutability,
                                                          #   cross-season move → 23503, division delete with a team → 23503, version bump, SM013
supabase/tests/database/030_isolation_matrix.sql          # header text only
supabase/tests/database/031_org_isolation.sql             # two pinned audit counts
supabase/tests/database/032_mfa_gate.sql                  # exclusion list (+5 commands) + control counts
supabase/tests/database/034_season_isolation.sql          # one pinned count (data-model §9)
supabase/tests/database/035_team_gate.sql (new)           # FR-009: 5 commands × caller states (table-driven like 033); reads of app.team
supabase/tests/database/036_team_isolation.sql (new)      # SC-004 named checks across O1/O2/O3, direct calls with foreign ids
supabase/tests/database/042_audit_004.sql                 # two edits (data-model §9)
supabase/tests/database/043_audit_005.sql (new)           # one entry per action, payloads, move+rename = 1, copy = 1 with teamCount/teams, no notices
supabase/tests/database/067_commands_teams.sql (new)      # add/replay/update/move/archive/restore/delete; order of refusals; limits;
                                                          #   remove_division SM029 with detail; add vs remove race outcome (sequential)
supabase/tests/database/068_copy_teams.sql (new)          # create_season p_copy_teams: mapping, fresh ids, archived not copied, unticked,
                                                          #   no source → SM009, replay, atomicity, 8-arg call still works
```

**Lane API**:
```text
apps/api/src/routes/teams.ts (new) · src/routes/withConflict.ts (new, moved from seasons.ts) · src/app.ts (mount)
apps/api/src/routes/seasons.ts                            # uses withConflict.ts; createSeason passes copyTeams
apps/api/src/db/queries/teams.ts (new)                    # requireTeamInSeason, addTeam, updateTeam, archiveTeam, restoreTeam, deleteTeam
apps/api/src/db/queries/seasons.ts                        # getSeasonDetail + teams/counts/can; copySources + teamCount; createSeason(copyTeams);
                                                          #   conflictFor(target)
apps/api/src/db/queries/admin.ts                          # toActivityItem: teamParts, "division" change, copied.teamCount
apps/api/src/db/errors.ts · src/middleware/errors.ts      # messages, SM023 detail, SM029 teamCount
apps/api/test/unit/{db-errors,log-redaction}.test.ts      # new codes and details; 5 routes
apps/api/test/integration/{teams,teams-edit,teams-division-remove,teams-copy,teams-idempotency,teams-events}.test.ts (new)
apps/api/test/integration/{sc005-admin-gate,org-isolation}.test.ts   # ROUTES + a team in the scene
apps/api/test/integration/_util.ts                        # addTeam helper
```

**Lane MOBILE**:
```text
apps/mobile/src/ui/Choice.tsx · src/ui/index.ts                         # CheckboxRow (R9)
apps/mobile/src/ui/ConfirmDialog.tsx                                    # cancelLabel optional (R10)
apps/mobile/src/ui/ListItem.tsx (· Button.tsx if needed)                # ref prop passed to Pressable (R7)
apps/mobile/src/a11y/focus.ts                                           # useReturnFocus (R7)
apps/mobile/src/api/client.ts                                           # ApiError.teamCount
apps/mobile/src/features/teams/{teamsApi,wording,useDivision,divisionNotice}.ts (new)
apps/mobile/src/features/teams/{DivisionPage,RemoveDivision,TeamForm,DivisionChoice,TeamView,ArchivedTeams}.tsx (new)
apps/mobile/src/features/seasons/SeasonPage.tsx                         # rows always open the division page; count in subtitle; season-teams-line
apps/mobile/src/features/seasons/DivisionForm.tsx                       # Remove deleted; gone → dismissTo season page
apps/mobile/src/features/seasons/{CopyChoice,NewSeasonWizard}.tsx       # copy-teams checkbox and request
apps/mobile/src/features/seasons/wording.ts                             # STEP2.copyTeams, copyTeamsHint
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId].tsx  → git mv → [divisionId]/edit.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/{index,edit}.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/{new,archived,[teamId]}.tsx
apps/mobile/test/seasons-support.ts · test/fake-api/seasons.ts           # team() fixture, Division defaults, team endpoints, copy teams, SM029
apps/mobile/test/screens/{division-page,team-form,archived-teams}.test.tsx (new) · test/ui/checkbox-row.test.tsx (new)
apps/mobile/test/screens/{season-page,division-form,season-wizard}.test.tsx (changed)
```

**Lane E2E**:
```text
e2e/flows/admin-teams-*.yaml, e2e/flows/a11y-04-teams-tour.yaml, e2e/flows/_lib/add-team.yaml (new)
e2e/flows/admin-seasons-us2-01-copy.yaml, admin-seasons-us3-01-edit-remove.yaml, admin-seasons-us3-03-conflict.yaml (changed: new tap path)
e2e/flows/TESTIDS.md                                      # "005 Teams" section (Appendix A); 004 section: division-remove* ids retired
e2e/runner/plans-005.ts (new) + plans.ts import · e2e/runner/run.ts (SE_SMOKE)
e2e/runner/harness.ts                                     # addTeam, updateTeamAs, teamCommandAs, removeDivisionAs
```

**Structure Decision**: same monorepo, no new package. Team screens get their own `features/teams` folder and `routes/teams.ts` rather than growing 004's files. 004's files change only where the spec moves behaviour: the season page rows, the division form's Remove, wizard step 2, and the shared `withConflict`.

## Testing strategy

**Tests first** (constitution): each lane writes its tests from this plan, data-model and contracts, tagged `[FR-…]`, `[USn-m]`, `[SC-…]`, failing for the right reason before implementation.

### pgTAP (Docker; DB lane)

- `023`, `067` and `068` build their own org (`ops.create_org` + `tests.add_first_admin`/`enroll_mfa`/`pass_mfa`) and use names that aren't in the §9 seed, so they pass before and after T-DB-2 adds the seed.
- `023_team_invariants` (as owner, commands bypassed):
  - checks: name trimmed and 1–40, archive pair;
  - `team_name_per_season`: case-insensitive, archived included; the same name in another season or org is allowed;
  - 21st team in a division (archived included) → `SM028`, also on an `update … set division_id`;
  - archived season: insert, update or delete of a team → `SM026`;
  - archived team: rename, move or delete → `SM030`; restore passes;
  - changing `season_id` or `organization_id` → `SM009`;
  - moving to another season's division (with `season_id` unchanged) → `23503`;
  - deleting a division with a team → `23503`;
  - version bumps only on `name, division_id, archived_at`; the division's and season's versions don't change on team writes;
  - unaudited insert → `SM013`.
- `035_team_gate` (FR-009): table-driven like 033. The 5 commands, aimed at O1, run for each caller state:
  - `hal` (control) → `none`;
  - `hal_nocheck`, `hal_stale`, `hal` after `ops.reset_mfa` → `SM016`;
  - `jon` (aimed at O2), `kim`, `olga`, `alice`, `dana` (O2 admin aimed at O1) → `SM001`.

  Reads of `app.team` return 0 rows for every non-control state. A catalog line pins that the 5 commands each call `require_org_admin_mfa`.
- `036_team_isolation` (SC-004):
  - reads: hal sees O1's 4 teams; ida sees O1 + O3 = 5; dana sees O2's 1 and, as a guardian, nothing more;
  - writes: every team command by hal on an O2 or O3 team id with `p_org` = O1 → `SM023`, and with `p_org` = O2 → `SM001`;
  - `add_team` into an O2 division with `p_org` = O1 → `SM023`;
  - `update_team` moving an O1 team to an O2 division id → `SM023` (detail `divisionId`), nothing changed;
  - `create_season(…, p_copy_from := <O2 season>, p_copy_teams := true)` by hal for O1 → `SM023`, nothing created.
- `043_audit_005` (FR-010, SC-005):
  - `tests.audit_delta` = `1/0/<action>` for each of the 5 commands;
  - rename + move in one save = 1 entry, `changedFields = ["name","division"]`;
  - replays and no-op updates = 0;
  - payload shapes per data-model §3.4; `team_id`, `division_id`, `season_id` set; `child_id` null;
  - copy of 2 divisions with 3 active teams + 1 archived = exactly 1 entry, `copiedFrom.teamCount = 3`, `teams` lists the 3;
  - copy without teams = 004's payload (no `teamCount` key);
  - `tests.new_admin_notices()` empty, no outbox rows.
- `067_commands_teams`: every rule and code in data-model §6.2, including:
  - the order of refusals (stale version on an archived team → `SM022`; archived season + archived team → `SM026`);
  - `SM023` with `detail = 'divisionId'` for a removed target;
  - `SM009` for a target in another season;
  - `remove_division` with 1 archived team → `SM029`, `detail = '1'`;
  - remove after the last team is deleted succeeds;
  - add after the division was removed → `SM023`.
- `068_copy_teams`:
  - copies land in the division copy that matches their source (by name), with fresh ids (`id <> all(source ids)`);
  - archived teams aren't copied;
  - `p_copy_teams := false` copies divisions only;
  - `p_copy_teams := null` → `SM009`; `true` with no source → `SM009`;
  - replay with `p_copy_teams := true` → `replayed`, nothing added;
  - source from an archived season → its active teams are copied;
  - atomicity: a copy that fails (name taken) leaves no season, division or team;
  - the eight-argument call still creates a season.
- Updated files: `010`, `00001`, `030` header, `031`, `032`, `034`, `042` (Pinned lists).

### API (Vitest; API lane)

- **Unit**: `db-errors` (SM028–SM030 mapping; `SM023` with `detail "divisionId"` → `fields.divisionId`; `SM029` with `detail "3"` → `teamCount: 3`, with `detail "x"` → no `teamCount`); `log-redaction` (the 5 routes, no body values logged).
- **Integration** (local stack, MFA-checked admins via `_util.ts`, each test its own org):
  - `teams.test.ts` [US1, FR-001/002/005]:
    - add the three teams; `SeasonDetail.teamCount` and per-division counts;
    - order "Team 2" before "Team 10";
    - names: empty or 41 characters → 422; taken in another division, archived, other case → `name_taken`; the same name in another season and in another org is fine;
    - the 21st team (with 1 archived) → `team_limit`; `can.addTeam` false at 20;
    - archived season → `season_archived`.
  - `teams-edit.test.ts` [US2, FR-003/004/012]:
    - rename; move; both in one PATCH → one activity line;
    - archive (off the counts, `archivedTeamCount`), restore, delete; delete archived → `team_archived`; edit archived → `team_archived`; restore active → 422;
    - stale `expectedVersion` → 409 with the other admin's `changedBy.name` and `current` holding the team;
    - team removed → 410; move target removed → 410 with `fields.divisionId`; target in another season → 422; full target → `team_limit`.
  - `teams-division-remove.test.ts` [US3, FR-006/007, SC-006]: a division with 2 active + 1 archived teams → `409 division_not_empty`, `teamCount: 3`, also when the request's version is current (stale app view); after deleting and restoring-then-deleting all three, removal succeeds; editing the division's range from the API is unaffected by teams (versions independent).
  - `teams-copy.test.ts` [US4, FR-008]:
    - copy-sources show `teamCount` (active only) per source and division;
    - copy with `copyTeams` → the new season has the same names in matching divisions and no archived team;
    - renaming a copy leaves the source unchanged;
    - `copyTeams: false` → divisions only;
    - `copyTeams: true` with no source → 422;
    - one activity line "(copied 4 divisions and 8 teams from Fall 2027)".
  - `teams-idempotency.test.ts`: the same add twice → 201 then 200, one team, one audit entry; an id used in another org → 422; season create with teams replayed → 200 and the teams appear once.
  - `teams-events.test.ts` (SC-005): table-driven, each of the 5 events plus the copy → exactly one audit entry and one activity item with the expected sentence via `orgActivitySentence`; zero notices, zero fake pushes.
  - `sc005-admin-gate.test.ts`, `org-isolation.test.ts`: the 5 routes added to `ROUTES`; 404 for another org; 403 `mfa_required` without a fresh check.

### Domain unit (Vitest; lane C)

`team.test.ts`:
- `compareTeamNames`: "Team 2" < "Team 10"; "team 2" vs "Team 2" (case-insensitive, then raw); "3rd–4th Gold" < "3rd–4th Navy"; leading zeros ("Team 02" vs "Team 2"); ties by id;
- `validateTeamName`: "", spaces only, 40 vs 41 characters, trimmed;
- `teamCountLabel` for 0/1/3; `seasonTeamsLine` for 0, (1, 1), (8, 4);
- `divisionLimitsLine` for grade + weight and age without weight.

`orgActivity.test.ts`: every sentence in contracts/api.md, "You" variants, the missing-name fallbacks, and the 004 copy sentence with `teamCount` 0 or missing.

### Mobile (jest-expo + RNTL; MOBILE lane)

Each new screen runs with the fake API, in light and dark, at phone and iPad widths, with `expectAccessible()` and initial-focus assertions:
- `division-page`:
  - heading focus; limits and season lines (grade and age); active teams in API order; "No teams yet";
  - Add replaced by the limit text at 20 (2 archived + 18 active);
  - "Archived teams (2)" row;
  - archived season: no Add, Edit or Remove; rows open the view; the archived row is still listed;
  - SC-003: two taps from the season page;
  - remove with teams → OK-only dialog with the count and no request;
  - remove empty → 004 confirm, then POST with the version, then `dismissTo` the season page, with no "removed" announcement for its own removal;
  - stale view: the fake returns `division_not_empty` with `teamCount 3`, then a refetch and the dialog says 3;
  - removal conflict → banner;
  - removed by someone else → announcement and `dismissTo`;
  - `useReturnFocus`: back from Add focuses `division-add-team`; back after a move focuses `division-page-notice`; back from Edit division focuses `division-edit`;
  - the notice shows once, not on a later visit.
- `team-form`:
  - add: focus with keyboard; the hint; errors (empty, 41, taken in another division, taken by an archived team in another case);
  - a retry after a network error sends the same `id` and the fake ends with one team;
  - `team_limit`; Cancel asks "Discard this team?" only when typed; the Admin tab leaves without asking.
  - edit: prefilled name; the Division choice lists the season's divisions with the current one selected;
  - rename only → PATCH `{ expectedVersion, name }`; move → `{ divisionId }`, the "Moved …" notice and announcement, and `back()`; both → one PATCH;
  - full target → field error with no request; target gone (410 + fields) → form stays, choice reset, message;
  - team gone → "This team was removed." and `back()`;
  - conflict banner wording at 5 minutes and 5 minutes 1 second, and `changedBy: null`;
  - archive and delete confirmations and notices;
  - a background refetch doesn't take the typing away (004 PE-1).
- `archived-teams`: title focus; rows; `TeamView` heading focus with the division and archived line; Restore → POST, then `back()`, then the list without it; an archived season's team view has no Restore.
- `season-page` (changed): row subtitles end with the count; `season-teams-line` "8 teams in 4 divisions" / "No teams yet", hidden with no divisions; archived season rows now open the division page.
- `division-form` (changed): import from `…/divisions/[divisionId]/edit`; no Remove; save → `back()`; gone → "This division was removed." and `dismissTo` the season page. The 004 "[US3-3] remove a division" describe moves to `division-page`.
- `season-wizard` (changed):
  - the copy-teams checkbox shows only for a source with active teams, ticked, with the label count and hint;
  - preview captions show team counts while ticked;
  - unticking sends `copyTeams: false`; Start empty hides it;
  - picking another source keeps the choice (SI-6);
  - the retry sends the same `id` and `copyTeams`.
- `checkbox-row`: role checkbox, checked state, label and description, press toggles, minimum tap target from tokens.

### Maestro e2e (written and `e2e:validate`d; **not run**: simulator runs paused 2026-12-01)

| Flow | Covers |
|---|---|
| `admin-teams-us1-01-add.yaml` | US1-1..3, independent test US1, SC-001 (timed in the recorded pass), SC-003 |
| `admin-teams-us1-02-validation.yaml` | US1-4 |
| `admin-teams-us2-01-edit-move.yaml` | US2-1..3, independent test US2 step 1 |
| `admin-teams-us2-02-archive-restore-delete.yaml` | US2-4..6 |
| `admin-teams-us2-03-conflict.yaml` | US2-7, FR-012 (the harness renames as Ida while Hal's form is open) |
| `admin-teams-us3-01-remove-division.yaml` | US3-1..3 |
| `admin-teams-us4-01-copy.yaml` | US4-1..4, independent test US4, SC-002 |
| `admin-teams-nav-01-removed-while-open.yaml` | Edge: team removed while Edit is open; move into a removed division; division removed while its page is open |
| `admin-teams-edge-limit.yaml` | US1-5 (harness seeds 20 teams); Edge "archived season" read-only |
| `a11y-04-teams-tour.yaml` | SC-007 (dark, largest text): division page, Add team, Edit team, archived list, team view, the refusal dialog |

The add-team retry is covered by `teams-idempotency.test.ts` and the `team-form` jest test (Maestro can't drop a response). The add/remove race is covered by `067` (sequential outcomes under the org lock) and `teams-division-remove.test.ts`.

### 004 tests that change (the new tap path and the moved Remove)

| File | Change |
|---|---|
| `e2e/flows/admin-seasons-us2-01-copy.yaml` (~l.100–135) | Tapping the 5th row opens the division page. Then tap `division-edit`; the form; save returns to the **division page**, so assert `division-page-limits` "Grade 5 · Max 125 lb"; tap Back to the season page; the row assertion stays (its regex still matches with the count appended). |
| `e2e/flows/admin-seasons-us3-01-edit-remove.yaml` (~l.70–135) | 3rd–4th: row → division page → `division-edit` → form → save → division page → Back. 6th: row → division page → `division-page-remove` → "Remove 6th from Fall 2027 Tackle?" → `division-page-remove-confirm` → season page (`season-name-heading`). The `division-remove*` ids are gone. |
| `e2e/flows/admin-seasons-us3-03-conflict.yaml` (~l.80–92) | 5th row → division page → `division-edit` → `division-name`; the rest unchanged. |
| `e2e/flows/TESTIDS.md` | 004 section: `division-remove`, `division-remove-dialog/-confirm/-cancel` retired (moved to `division-page-remove*`); division rows now open the division page. |
| `apps/mobile/test/screens/division-form.test.tsx` | import path; "Remove offered" → "no Remove"; `[US3-3]` describe moved to `division-page.test.tsx`; the "removed while open" expectations → `dismissTo` the season page. |
| `apps/mobile/test/screens/season-page.test.tsx` (~l.224–229) | "division rows are listed but not tappable" (archived season) → rows open the division page. Row-tap href assertions (~l.78–80) keep the same string. |
| `apps/mobile/test/screens/seasons-card.test.tsx` | Fixtures only (Division gains members via `seasons-support.ts`). |
| `apps/api/test/integration/seasons-copy.test.ts` | Any `toEqual` on copy-source divisions gains `teamCount: 0`. |
| unchanged | `admin-seasons-us1-01-create-empty` (row assertions only, regexes end in `.*`), `us1-02-validation`, `_lib/add-division.yaml`, `a11y-03-seasons-tour` (add-division path only), `nav-02`, `edge-limit`, `us3-02` |

### Acceptance scenario → test location

| Scenario | pgTAP | API integration | Mobile / domain unit | Maestro (unrun) |
|---|---|---|---|---|
| US1-1 counts on the season page | none | teams | season-page, team.test | us1-01 |
| US1-2 division page | none | teams | division-page | us1-01 |
| US1-3 add, order, focus | 067 | teams | team-form, division-page, team.test | us1-01 |
| US1-4 validation | 023, 067 | teams | team-form | us1-02 |
| US1-5 limit 20 | 023, 067 | teams | division-page | edge-limit |
| US2-1/2/3 edit, move, both | 043, 067 | teams-edit, teams-events | team-form, orgActivity.test | us2-01 |
| US2-4/5/6 archive, restore, delete | 023, 067 | teams-edit | team-form, archived-teams | us2-02 |
| US2-7 conflict | 067 | teams-edit | team-form | us2-03 |
| US3-1 refuse with count | 023, 067 | teams-division-remove | division-page | us3-01 |
| US3-2 remove empty | 067 | teams-division-remove | division-page | us3-01, admin-seasons-us3-01 |
| US3-3 edit division from the page | none | none | division-form, division-page | us3-01, admin-seasons-us2-01/us3-01/us3-03 |
| US4-1..4 copy teams | 068, 043 | teams-copy | season-wizard | us4-01 |
| Edge: archived season, removed while open, move into removed, race, retry | 023, 067, 068 | teams-edit, teams-division-remove, teams-idempotency | division-page, team-form, archived-teams | nav-01, edge-limit |
| FR-009 / SC-004 | 030, 035, 036 | sc005-admin-gate, org-isolation | none | none |
| FR-010/011 / SC-005 | 043 | teams-events | orgActivity.test | us2-01 (activity lines), us4-01 |
| SC-006 | 023, 067 | teams-division-remove | division-page | us3-01 |
| SC-007 | none | none | every screen test | a11y-04 |

## Pinned lists the new names will hit (each owned by one lane)

| Pinned list | File | Lane | Change |
|---|---|---|---|
| `tables_are('app', …)` (21 names, "twenty-one") | `010` l.23 | DB | + `team` (22, "twenty-two") |
| `select plan(143)` | `010` l.12 | DB | **+13 new assertions → `plan(156)`** (listed below) |
| RLS-enabled count `'23'` | `010` ~l.67 | DB | `'24'` |
| DML `'0 of 300'` / `'0 of 150'` / service_role `'0 of 25'` / sm_operator `'0 of 125'` (25 relations) | `010` | DB | 26 relations: `'0 of 312'`, `'0 of 156'`, `'0 of 26'`, `'0 of 130'` |
| `pg_tables` `'23'`; matrix coverage `'0/23'` ×2, `'0/115'` | `010` ~l.491–503 | DB | `'24'`, `'0/24'` ×2, `'0/120'` (5 × 24) |
| "every command … exists in app" list; "authenticated can execute every app command"; the "nothing else" list; helpers granted to no role | `010` ~l.208, 243, 256, 299 | DB | + `add_team`, `update_team`, `archive_team`, `restore_team`, `delete_team` (authenticated); + `team_in_org`, `write_team_audit`, `enforce_team_limit`, `enforce_team_open` (no grant) |
| audit action check for 004 (`'8'`) | `010` ~l.444 | DB | unchanged; a new assertion for the 5 team actions (`'5'`) |
| `audit.require_entry` on season/division | `010` ~l.449 | DB | unchanged; a new assertion for `team` |
| `audit.entry` action check constraint | migration 26 (replaced in 31) | DB | 26's list + 5 |
| `tests.matrix_tables()` (25 rows); `ext` length 11; `array_fill(…, array[11])` | `00001` ~l.964–1065 | DB | 26 rows; length 12; `array[12]`; cells per data-model §9 |
| matrix `audit.entry` cells hal 22 / ida 27 / dana 13 | `00001` | DB | 27 / 33 / 14 |
| header "21 personas x 25 relations" (and 2100 cells) | `030` l.4, l.12 | DB | 26 relations (2184 cells) |
| dana Mustangs `'9/4'`; hal `'0/0/23'` ("the 22 of the seed") | `031` ~l.116, ~l.140 | DB | `'10/4'`; `'0/0/28'` ("the 27 of the seed") |
| "no other app function demands the MFA gate" exclusion list | `032` ~l.148 | DB | + the 5 team commands |
| `audit_org_entries` `'22'` ×2 | `032` ~l.277, ~l.286 | DB | `'27'` |
| ida Rams season entries `'2/0'` | `034` ~l.150 | DB | `'3/0'` |
| seed grouped entries (season_id not null); per-org totals `'22/9/6'` | `042` ~l.77, ~l.88 | DB | add `and e.team_id is null`; `'27/10/7'` |
| `SM_CODES` length 27, "SM001..SM027", `isSmCode("SM028")` false, `API_ERROR_CODES` length 29 | `packages/contracts/test/errors.test.ts` | C | 30; "SM001..SM030"; `isSmCode("SM031")` false and `SM030` true; 32 |
| `ORG_AUDIT_ACTIONS` length 27; `OrgDetail`/activity fixtures | `packages/contracts/test/api.test.ts` | C | 32; activity items gain `team: null`; `copied` gains `teamCount` |
| `SeasonDetail` / `Division` / `CopySource` fixtures | `packages/contracts/test/api.test.ts` | C | new members |
| `orgActivitySentence` switch | `packages/domain/src/orgActivity.ts` | C | 5 cases + copied-with-teams |
| `ERROR_MESSAGES: Record<ApiErrorCode, string>` | `apps/api/src/db/errors.ts` | API | 3 entries (type error until added) |
| route mounts | `apps/api/src/app.ts` | API | `teamsRoutes` after `seasonsRoutes` |
| `ROUTES` | `apps/api/test/unit/log-redaction.test.ts`, `integration/sc005-admin-gate.test.ts`, `org-isolation.test.ts` | API | + 5 routes; scenes gain a team |
| `division()` / `season()` builders, `fullWorld()`; fake `SeasonDetail` derivation | `apps/mobile/test/seasons-support.ts`, `test/fake-api/seasons.ts` | MOBILE | `teams`, `teamCount`, `archivedTeamCount`, `can`, `limits.maxTeamsPerDivision`; team endpoints |
| `OrgDetail` activity fixtures | `apps/mobile/test/admin-fixtures.ts` | MOBILE | `team: null`, `copied.teamCount` |
| `PLANS` / `planFor` | `e2e/runner/plans-005.ts` (new), `plans.ts` | E2E | one entry per new flow |
| `MAIN = /^(us\d|edge|nav|admin-)/`; `SE_SMOKE` | `e2e/runner/run.ts` | E2E | names start `admin-teams-`, so `MAIN` matches unchanged; `SE_SMOKE` + `admin-teams-us1-01-add` |
| test ids | `e2e/flows/TESTIDS.md` | E2E (MOBILE uses them) | Appendix A |

**The 13 new assertions in `010`** (N for `plan(143)` → `plan(156)`):
- 1 `columns_are('app', 'team', …)`;
- 1 for `audit.entry.team_id` (uuid, no FK);
- 4 `has_index`: `team_name_per_season`, `team_by_division`, `team_by_org`, `audit_entry_by_team`;
- 1 `indexdef` check: `team_name_per_season` is UNIQUE on `(season_id, lower(name))`;
- 1 the unique constraint `division_id_season_org_key` on `app.division (id, season_id, organization_id)`;
- 1 the team FK is `(division_id, season_id, organization_id) → app.division (id, season_id, organization_id)` with `confdeltype = 'r'`;
- 1 the audit action check lists the 5 team actions (`'5'`);
- 1 the `audit.require_entry` trigger is on `team`;
- 1 the 5 team commands are SECURITY DEFINER and volatile (`'0/5'`);
- 1 `app.create_season` has exactly one overload: 9 arguments, the last `boolean` with a default (`pronargs = 9`, `pronargdefaults = 1`).

If the DB lane adds or drops an assertion, it updates N here and in tasks.

## Lanes and sequencing

Each item is sized for one implementer agent. `→` is a hard dependency. Lanes never edit another lane's files; shared names come from data-model.md, contracts/api.md and the Wording table verbatim.

**Phase 0 (first, small)**
- **C1 CONTRACTS + DOMAIN**: everything under Lane C, with its tests.

**Phase 1 (parallel)**
- **T-DB-1**: migrations 30–34; `023`, `067`, `068` (they build their own rows). No dependency on C1.
- **T-API-1**: `queries/teams.ts`, `routes/teams.ts`, `routes/withConflict.ts`, the `seasons.ts`/`admin.ts`/errors edits, unit tests. → C1.
- **T-MOB-1** (foundations), → C1:
  - UI and a11y: `CheckboxRow` + test, OK-only `ConfirmDialog`, `ListItem`/`Button` ref, `useReturnFocus`;
  - client: `ApiError.teamCount`;
  - `features/teams/{teamsApi, wording, useDivision, divisionNotice}`;
  - test kit: `seasons-support.ts` and `fake-api/seasons.ts` (team endpoints, copy teams, `division_not_empty`), `admin-fixtures.ts`.

**Phase 2 (parallel)**
- **T-DB-2**: `00001` world (`seed_teams`, lookups, matrix), the `010`/`030`/`031`/`032`/`034`/`042` edits, `035`, `036`, `043`. → T-DB-1.
- **T-MOB-2a** (division page), → T-MOB-1:
  - `DivisionPage`, `RemoveDivision`, the route move (`git mv`) and the new `index.tsx`/`edit.tsx`;
  - the `SeasonPage` changes and the `DivisionForm` Remove deletion;
  - tests: `division-page` (new), `season-page` and `division-form` (changed).
- **T-MOB-2b** (team screens), → T-MOB-1: `TeamForm`, `DivisionChoice`, `TeamView`, `ArchivedTeams`, `teams/{new,archived,[teamId]}.tsx`; tests `team-form`, `archived-teams`. It links to the division page by path only, so it runs alongside 2a.
- **T-MOB-2c** (wizard), → T-MOB-1: `CopyChoice`, `NewSeasonWizard`, seasons `wording.ts` additions; `season-wizard` test changes.
- **T-API-2**: integration tests written and green. → T-DB-1, T-API-1.
- **T-E2E-1**: the new flows, `_lib/add-team.yaml`, the three changed 004 flows, `plans-005.ts`, harness helpers, `TESTIDS.md`; `pnpm --filter @sm/e2e e2e:validate` green. → C1 and Appendix A (003 has merged; no other wait). Not run.

**Phase 3**
- **T-VERIFY**: `scripts/verify --quick`, then `VERIFY_E2E=0 scripts/verify` (not green by definition; Q1) and `e2e:validate`. → all.
- **T-DOC**: release blocker 17, `verification/e2e-unrun.md` (flows listed), the 004 TESTIDS note. → T-VERIFY.

**Parallel groups**: {C1, T-DB-1} → {T-API-1, T-MOB-1, T-DB-2, T-E2E-1} → {T-MOB-2a, T-MOB-2b, T-MOB-2c, T-API-2} → {T-VERIFY} → reviews → {T-DOC}.

**Strictly sequential**: C1 → T-API-1, T-MOB-1 → T-MOB-2a/2b/2c; T-DB-1 → T-DB-2; T-DB-1 + T-API-1 → T-API-2.

**Shared files to watch**: `features/seasons/wording.ts` is edited only by T-MOB-2c. `SeasonPage.tsx` and `DivisionForm.tsx` are edited only by T-MOB-2a. `fake-api/seasons.ts` and `seasons-support.ts` are edited only by T-MOB-1: 2a, 2b and 2c add fixtures through new helper functions in their own test files, or ask T-MOB-1.

**Shared local DB** (as 004): one lane at a time runs `supabase db reset`, pgTAP or integration tests on the shared stack; the others run `scripts/verify --quick` without it.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Screens ship without an e2e run (simulator pause); navigation, focus-return and `dismissTo` bugs surface late | High / medium | jest covers focus targets, `dismissTo` vs `back`, notices, retry and conflicts; flows validated statically; release blocker 17, run right after 004's (blocker 16) |
| R2 | `useReturnFocus` behaves differently on device (VoiceOver may move focus after our call; a ref through `ListItem` may not reach the native view) | Medium / medium | the hook calls `focusNode` after the focus event; jest asserts the target via the observer; recorded pass checks it (blocker 17) |
| R3 | `router.dismissTo` to the season page with matching params pushes a new copy instead of popping (Expo Router matching) | Low / medium | 004 already uses `dismissTo` with params for the org page (`handleSeasonGone`); jest records the call; checked in the recorded pass |
| R4 | Pinned pgTAP counts miscounted (seed adds audit entries; `team.added` carries `season_id`, which 004 counts) | Medium / low | hand counts in data-model §9 and Pinned lists, including the 034/042 queries |
| R5 | Dropping and recreating `create_season` misses a grant or leaves an overload | Low / high | the new `010` assertion pins one 9-argument overload; `033`'s eight-argument calls keep running through the default |
| R6 | `SeasonDetail` grows (teams nested); slower season page on large orgs | Low / low | bounded at 600 teams; one indexed query; unmeasured |
| R7 | 006 adds roles that don't require MFA, and `my_admin_org_ids_mfa()` returns their orgs too, so they would read teams | Certain when 006 lands / high | Carried from 004 R7; `team_select` uses the same function. 006's plan must narrow org-data policies per role. |
| R8 | The moved route file loses history or a stale `[divisionId].tsx` survives beside the directory (Expo Router error) | Low / medium | `git mv`; the typed-routes build fails if both exist |

## Release blockers this slice adds (wrap-up writes them into `docs/release-blockers.md`)

17. **005's phone flows were written but never run** (simulator runs paused 2026-12-01). When runs resume, right after blocker 16 (004):
    - (a) run every `admin-teams-*` flow, `a11y-04-teams-tour` and the three changed `admin-seasons-*` flows on both phones, and fix what fails;
    - (b) time SC-001, SC-002 and SC-003 into `specs/005-teams/verification/timings.md`;
    - (c) check by hand that focus returns to the opener (team row, Add a team, Edit division) and to the "Moved …" line after a move, with VoiceOver and TalkBack;
    - (d) check that Remove division returns to the season page with one org and with two.

    Checklist: `specs/005-teams/verification/e2e-unrun.md`.
18. Screen-reader pass of the new screens (folds into existing blocker 2).

## Open questions

- **Q1. Merging without e2e.** Same as 004: merge on `VERIFY_E2E=0 scripts/verify` + `e2e:validate`, with release blocker 17 recorded? (The plan assumes yes, because simulator runs are still paused.)
- **Q2. Archive and delete notices (SI-3).** Also show and announce "Archived 5th Gold." / "Deleted 5th White." on the division page, like "Moved …"? (The plan assumes yes.)

## Appendix A: test ids (MOBILE and E2E; add to `e2e/flows/TESTIDS.md` "005 Teams")

Every id below is used by a jest test or a flow. 004 ids that keep working are listed where 005 relies on them.

- **Season page (changed)**: `season-division-row` (now always pressable; text "<name>, <summary> · <count>"), `season-teams-line` ("8 teams in 4 divisions" / "No teams yet"), plus 004's `season-name-heading`, `season-divisions-card`, `season-add-division`.
- **Division page**: `division-page-heading` (focus), `division-page-limits`, `division-page-season`, `division-page-notice`, `division-page-conflict`, `division-page-error`, `division-teams-card`, `division-teams-heading`, `division-teams-empty`, `division-team-row` (one per active team; text = name), `division-add-team`, `division-team-limit`, `division-archived-teams-row` ("Archived teams (N)"), `division-edit`, `division-page-remove`, `division-page-remove-dialog` / `division-page-remove-confirm` / `division-page-remove-cancel`, `division-remove-refused-dialog` / `division-remove-refused-confirm` (the OK button).
- **Add / Edit team**:
  - fields and buttons: `team-name`, `team-name-hint`, `team-name-error`, `team-save` ("Add team" or "Save"), `team-new-cancel` (header Cancel on Add), `team-error`, `team-conflict`;
  - Division choice: `team-division-choice` (the group), `team-division-option` (one per division; text = name), `team-division-error`;
  - archive and delete: `team-archive`, `team-archive-dialog` / `team-archive-confirm` / `team-archive-cancel`, `team-delete`, `team-delete-dialog` / `team-delete-confirm` / `team-delete-cancel`;
  - discard: 001's `discard-dialog` / `discard-confirm` / `discard-cancel` (titled "Discard this team?" on Add).
- **Archived teams**: `archived-teams-title` (focus), `archived-team-row`.
- **Team view (read-only)**: `team-view-heading` (focus), `team-view-line` (division, and "Archived <date>" when archived), `team-restore`, `team-view-error`.
- **Edit division (moved)**: 004's `division-name`, `division-basis-*`, `division-from-*`, `division-to-*`, `division-weight`, `division-save`, `division-error`, `division-conflict`. **Retired**: `division-remove`, `division-remove-dialog`, `division-remove-confirm`, `division-remove-cancel`.
- **Wizard step 2 (changed)**: `season-new-copy-teams` (the checkbox; label "Also copy team names (N teams)"), plus (the hint is the checkbox's accessibility hint, not its own element; `season-new-copy-teams-hint` retired in review 2026-12-02), 004's `season-new-copy`, `season-new-start-empty`, `season-new-preview`, `season-new-preview-row` (caption gains " · N teams" while ticked), `season-new-create`.
- **Org page**: 004's `org-season-row`, plus 002's activity ids (the activity card rows that flows read for the activity lines).
- **UI primitive**: `CheckboxRow` puts its `testID` on the pressable. `ConfirmDialog` without `cancelLabel` renders only `<prefix>-confirm`.

## Complexity Tracking

| Deviation | Why | Approved by |
|---|---|---|
| Workflow: full `scripts/verify` (with e2e) can't be green; e2e flows are written and validated but not run | The user paused all simulator and Maestro runs on 2026-12-01 (spec Assumptions "Tests") | pending (Q1); 004 precedent approved by the user 2026-12-01 |
| Principle XI: the recorded VoiceOver/TalkBack pass for 005's screens is deferred with 001/002/004's (release blocker 2); automated checks run in jest | Same reason | user, 2026-11-30 (001), extended per slice |
