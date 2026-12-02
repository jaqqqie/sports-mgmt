# Research: Teams in a division (005)

**Date**: 2026-12-02 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md) (approved 2026-12-02)

Decision / Rationale / Alternatives / Gives up, as in 004. No new dependency and no outside service. Facts come from the repo (file named) or the spec. **Nothing here is measured**; limits are the spec's (20 teams per division, 40-character names) and are kept unchanged.

Stack as on `main` at bdb27d5 (after 004 and its retro): Postgres 17 (Supabase CLI 3.4), Hono 4 on Node 22, Expo 58 / RN 0.88, zod 4, TanStack Query 5, pgTAP, Vitest, jest-expo, Maestro (runs paused).

---

## R1. `app.team` keys: a three-column FK to the division pins the season in the database

- **Decision**: `app.team(organization_id, season_id, division_id, …)` with `foreign key (division_id, season_id, organization_id) references app.division (id, season_id, organization_id) on delete restrict`. Migration 30 adds the target key `unique (id, season_id, organization_id)` to `app.division`. A trigger makes `season_id` and `organization_id` immutable (`SM009`). Plus `unique (id, organization_id)` on team for 006.
- **Rationale**:
  - "A team never moves between seasons" (spec Assumptions) becomes a database fact: a move rewrites only `division_id`, and the FK accepts it only if that division has the same `season_id` and `organization_id`. Bypassing the command can't break it.
  - `season_id` on the row lets the per-season name rule be a plain unique index `(season_id, lower(name))`, with no trigger joining to division.
  - `organization_id` on the row keeps 004's one-column RLS policy (ADR 0010 pattern, 004 R1).
  - `on delete restrict` is FR-007's backstop: a division with any team (archived included) can't be deleted, even by a bypassing caller.
- **Alternatives**:
  - FK `(division_id, organization_id)` only, season derived by a join or kept in step by a trigger: a cross-season move would be stopped only by trigger code. Rejected: weaker than the FK, and more trigger code.
  - No `season_id` on team: the name index would need a trigger (`lower(name)` per season through division), and the copy and counts would join every time. Rejected.
  - Soft-delete divisions (a `removed_at`): the spec keeps 004's hard removal for empty divisions. Rejected.
- **Gives up**: one redundant column and one extra unique index on `app.division`.

## R2. Error codes: three new codes, and a `fields` hint on `gone` for the move target

- **Decision**: `SM028 team_limit`, `SM029 division_not_empty` (the count travels in the exception `detail` and comes back as `error.teamCount`), `SM030 team_archived`. Team name clashes reuse `SM024 name_taken`; archived seasons reuse `SM026`; missing ids reuse `SM023 gone`. A move into a division removed meanwhile is `SM023` with `detail = 'divisionId'`, answered `410 gone` with `fields: { divisionId: "gone" }`.
- **Rationale**:
  - The app reacts differently to each (limit text; the refusal dialog with the count; "restore it first"), the same reason 004 R10 gave for distinct codes.
  - The division-limit code `SM025` names divisions per season; reusing it for teams would make the mapping table lie.
  - The count in `division_not_empty` makes the message right even when the app's view is stale (US3-1: "The service refuses the removal too, even when the app's view is stale"), without a second round trip. It follows the precedent of `SM006`, whose `detail` the mapping already reads.
  - Move target gone: 004 already answers `410 gone` for a body reference that vanished (the copy source on create). On Edit team, two things can be gone (the team, or the target), and the app must tell them apart: "This team was removed." closes the form, while "That division was removed. Choose again." keeps it open (spec Edge Cases). A field hint on the same code keeps the code list short and the meaning ("not there any more") the same.
- **Alternatives**: a fourth code `division_gone` (one more code for one screen state); the app refetching the season to work out which one vanished (004's division form does this, but here a refetch can't distinguish "team gone" from "target gone" in one step when both changed); `422 validation_failed` with `fields.divisionId` (reads as bad input, not a changed world).
- **Gives up**: `mapDbError` gains two `detail` special cases; `ApiErrorSchema` gains one optional member.

## R3. Copy-with-teams: one command, explicit new ids for the copied divisions

- **Decision**: `app.create_season` gains `p_copy_teams boolean default false` (signature changes: drop and recreate in migration 34). The copy is a PL/pgSQL loop over the source's divisions: each copy gets `v_new := gen_random_uuid()` before insert, and that division's **active** teams are inserted under `v_new` with fresh ids. One `season.created` entry with `copiedFrom.teamCount` and `copiedFrom.teams`. Replay unchanged.
- **Rationale**:
  - FR-008: season, divisions and teams together or not at all; one command keeps it one transaction under the org lock (004 D5).
  - 004's copy is one `insert … select` with default ids, so nothing maps a source division to its copy. Generating the id first is the smallest change that gives the mapping. A loop is at most 30 iterations with at most 20 teams each.
  - A data-modifying CTE (`with m as (select id, gen_random_uuid() …), ins as (insert … returning …) insert into app.team …`) was considered: the team insert's limit and frozen triggers would read `app.division` under the statement's snapshot and might not see the divisions inserted by the sibling CTE. The loop has no such subtlety.
  - The default `false` keeps every eight-argument caller (pgTAP `033`, `042`, `064`, `tests.seed_seasons`) valid, so 004's tests don't change for this.
  - Audit keys only when `p_copy_teams` is true: 004's payload checks (`042` compares `copiedFrom - 'divisions'` to an exact object) stay true.
  - Names only (spec "Names only. Archived teams aren't copied."): a team has nothing else in this slice.
- **Alternatives**: a separate `app.copy_teams(p_from_season, p_to_season)` the API calls after `create_season` (two commands, two audit entries, and an API-level transaction spanning them: breaks "one entry"); mapping by division name (names are unique per season, so it would work, but it is an implicit join that silently copies nothing if a name ever changes between read and insert).
- **Gives up**: one signature change (drop + create).

## R4. Teams ride inside `SeasonDetail`, not a separate division endpoint

- **Decision**: `Division` gains `teams`, `teamCount`, `archivedTeamCount`, `can`; `SeasonDetail` gains `teamCount` and `limits.maxTeamsPerDivision`. Every team write returns the whole `SeasonDetail`. No `GET …/divisions/{id}`, no new query key.
- **Rationale**:
  - 004's rule "every season-area response is the whole `SeasonDetail`, so the season page has one cache entry" keeps working: the division page, Edit team, Archived teams and the season page's counts read the same entry, so they never disagree.
  - A move changes two divisions; one response updates both.
  - The conflict body (`current: SeasonDetail`) needs no new shape.
  - "Removed while open" for a division is "the division isn't in the season any more", the same check 004's division form does.
  - Size: at most 600 teams (30 × 20) at the limits; HCYFL-size orgs field 1–4 per division. Unmeasured.
- **Alternatives**: `GET …/divisions/{divisionId}` returning `DivisionDetail` with teams, plus counts on `SeasonDetail` (two cache entries that must be invalidated together after every team and division write; a move needs two; the conflict body needs a second `current` shape). Rejected.
- **Gives up**: a bigger season payload on every season-area call.

## R5. Natural name order in `@sm/domain`, not in SQL

- **Decision**: `compareTeamNames(a, b)` in `packages/domain/src/team.ts`: split each name into digit and non-digit runs; non-digit runs compare by `toLowerCase()` code-unit order (`<`), digit runs by numeric value (strip leading zeros, then length, then lexical), then the whole lowercased name, then the raw name, then `id`. No `Intl`, no `localeCompare`. The API sorts with it; the app never re-sorts.
- **Rationale**: FR-005 "Team 2 before Team 10". Postgres has no natural sort without an ICU collation with `numeric` ordering, which would add a collation to the schema for one list. 004 already orders divisions in TypeScript (`compareDivisions`) with plain `<`, for the same reason: identical results on every runtime (`apps/mobile/src/features/common/format.ts` avoids `Intl`).
- **Alternatives**: an ICU collation `und-u-kn-true` on `name` (a schema-level choice for one list; behaviour of `lower()` with it untested here); `localeCompare(…, { numeric: true })` (Hermes `Intl` behaviour, avoided project-wide).
- **Gives up**: non-ASCII letters sort by code point ("É" after "Z"), the same as 004's divisions.

## R6. Mobile routes: the division page takes the `[divisionId]` path; the edit form moves under it

- **Decision**:
  - `seasons/[seasonId]/divisions/[divisionId].tsx` (today the edit form) moves to `divisions/[divisionId]/edit.tsx` (`git mv`, so history follows).
  - New `divisions/[divisionId]/index.tsx` is the division page.
  - New `divisions/[divisionId]/teams/new.tsx`, `teams/archived.tsx` and `teams/[teamId].tsx`.
- **Rationale**:
  - Expo Router can't have both a `[divisionId].tsx` file and a `[divisionId]/` directory as siblings.
  - The row's href (`/(tabs)/admin/<org>/seasons/<season>/divisions/<division>`) stays the same string, now resolving to the page instead of the form. 004's `season-page` test assertion on that href keeps passing, and its meaning changes as the spec asks (FR-006).
  - Static `new` and `archived` win over `[teamId]`, as 004's `seasons/new` and `seasons/archived` do over `[seasonId]`.
  - `teams/[teamId]` lives under the division it was opened from, so `back()` lands on that division page even after a move.
- **Alternatives**: `divisions/[divisionId]/page.tsx` beside the old form (an ugly URL and a second "division" route); teams under `seasons/[seasonId]/teams/[teamId]` (back() would still work, but then "Archived teams" and the team view would have no division in their path, and the archived list must know its division).
- **Gives up**: three 004 Maestro flows and two 004 jest files change (plan "004 tests that change").

## R7. Focus on return: the opener, else the Teams card

- **Decision**: a new hook `useReturnFocus(fallbackRef)` in `apps/mobile/src/a11y/focus.ts`:
  - It returns `remember(ref)`. Each control that opens a view above (each team row, Add a team, Archived teams, Edit division) calls `remember` before navigating.
  - When the screen is focused again (not the first time), it calls `focusNode(remembered.current ?? fallbackRef.current)`.
  - On the division page the fallback is the Teams card heading. When a page notice ("Moved 3rd–4th White to 5th.") is showing, the notice text is the target instead.
  - `ListItem` (and `Button`, if it doesn't already) passes a `ref` prop through to its `Pressable`: React 19 ref-as-prop, so no `forwardRef`.
- **Rationale**:
  - The spec's table asks, for the division page: "focus returns to the row or button that opened the view above it", and "returns to the division page at the Teams card".
  - 004's `useFocusWhenReady` deliberately leaves focus alone on return, so 005 needs a new mechanism.
  - When the opener is gone (a moved, archived or deleted team), its ref is null, so focus falls back to the card. That is where the change is.
  - The test seam (`setFocusObserver`) already exists, so jest can assert the target.
- **Alternatives**: rely on the platform (iOS VoiceOver often restores focus by itself, Android TalkBack doesn't; untestable in jest); focus the heading on every return (moves the scroll, which the table forbids).
- **Gives up**: each opener needs a ref.

## R8. The "Moved … to …" line: a small per-division notice store

- **Decision**: `apps/mobile/src/features/teams/divisionNotice.ts`:
  - `postDivisionNotice(divisionId, text)` stores the text.
  - `useDivisionNotice(divisionId)` reads it through `useSyncExternalStore` and clears it when the division page blurs, so it shows once.
  - The Edit team form posts the notice and calls `announce(text)` before `router.back()`.
  - The division page shows it as `division-page-notice`, a polite live region at the top of the Teams card.
  - Archive and Delete post "Archived 5th Gold." / "Deleted 5th White." the same way (plan SI-3).
- **Rationale**:
  - US2-2: "…is announced and shown on the page". After `back()` the page is the one already in the stack.
  - The alternatives for showing text on a page you return to are worse. Route params on a `dismissTo` may push a new copy in Expo Router, which would break the "returns with back()" rule.
  - 002's `goneNotice` (`features/admin/goneNotice.ts`) is the same pattern for "You're no longer an admin…".
- **Alternatives**: React Query `setQueryData` on a synthetic key (a cache used as a message bus); a toast component (none exists; a new primitive).
- **Gives up**: one module-level store (cleared on blur, so nothing leaks between visits).

## R9. Wizard step 2: one `copyTeams` boolean, shown only when the chosen source has active teams

- **Decision**:
  - `NewSeasonWizard` holds `copyTeams` (initially `true`).
  - `CopyChoice` shows a new `CheckboxRow` primitive (`apps/mobile/src/ui/Choice.tsx`: `accessibilityRole="checkbox"`, `accessibilityState.checked`, tokens only) only while Copy is selected and the selected source's `teamCount > 0`. Its label is "Also copy team names (8 teams)" and its description "Names only. Archived teams aren't copied."
  - While it is ticked, each "You'll get" row adds " · 3 teams".
  - The request sends `copyTeams: copyTeams && selected !== null && selected.teamCount > 0`, so it is never true without a source (the zod refine would refuse it).
- **Rationale**:
  - US4-1/2: ticked by default, hidden for Start empty and for sources with no active teams.
  - A checkbox is what the spec and the board draw. 004's `SwitchRow` is a switch (role "switch"), and a screen reader would announce it as one.
  - Keeping the admin's last choice across source changes avoids re-ticking (plan SI-6).
- **Alternatives**: reuse `SwitchRow` (wrong role, unlike the board); reset to ticked on every source change (surprising after an explicit untick).
- **Gives up**: one new UI primitive (small, same file as `RadioOption` and `SwitchRow`).

## R10. Refusal dialog with only OK

- **Decision**: `ConfirmDialog`'s `cancelLabel` becomes optional. When omitted, only the confirm button renders (label "OK", testID `<prefix>-confirm`), and `onCancel` still runs on hardware back or dismiss. Remove division with teams uses it: title "3rd–4th still has 3 teams", message "Move them to another division or delete them, then remove 3rd–4th." ("Move it … delete it" for 1).
- **Rationale**: US3-1 "The only button is OK". `ConfirmDialog` is already the app's modal with focus handling and `accessibilityViewIsModal`.
- **Alternatives**: an inline `ActionError` on the page (the spec draws a dialog: "Remove a division that has teams" board); `Alert.alert` (native, untestable with the fake harness, not token-styled).

## R11. Where the division page's data and "removed while open" live

- **Decision**: `useDivision(orgId, seasonId, divisionId)` in `features/teams/useDivision.ts` wraps `useSeason` and returns `{ season, division, missing }`. When `missing` (the season loaded, the division isn't in it) and the page isn't leaving on its own write (a `leaving` ref set before its own Remove), it announces "This division was removed." and calls `router.dismissTo` to the season page. Team screens use a snapshot (as 004's `DivisionForm`) and resolve a `410` by refetching the season: team gone → "This team was removed." and `back()` (or `dismissTo` the season page when the division is gone too); the season gone → 004's `handleSeasonGone`.
- **Rationale**: the spec's last navigation rule ("returns to the nearest page that still exists"). The `leaving` ref prevents the page from announcing its own successful removal as someone else's.

## R12. e2e: written and validated, not run

- **Decision**: new `admin-teams-*` flows and `a11y-04-teams-tour`, plus edits to three 004 flows for the new tap path. Only `pnpm --filter @sm/e2e e2e:validate` runs. 003 has merged, so the lane follows its conventions (`plans-005.ts` imported by `plans.ts`, `# RUNNER:` markers, `_lib/start-signed-in.yaml`) and doesn't wait on anything.
- **Rationale**: the user paused simulator and Maestro runs on 2026-12-01 (spec Assumptions "Tests"; memory). 004 merged on the same terms (004 plan Q1).
- **Gives up**: navigation, focus and keyboard behaviour are proven only by jest until runs resume (plan risk R1, release blocker 17).
