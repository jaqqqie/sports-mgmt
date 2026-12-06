# Implementation Plan: Schedules (each team's games and practices)

**Branch**: `011-schedules` (from `main` at 40612af) | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md) (approved 2026-12-06)

**Status**: Approved 2026-12-06 (plan gate; answers under "Questions for the plan gate").

**Artifacts**:
- [research.md](research.md): facts F1–F16 read in the code (the latest migration that defines each function; the stack was not started) and decisions R1–R27 with alternatives.
- [data-model.md](data-model.md): migrations 67–69, two tables, the triggers, policies, commands, reads (exact columns), audit, notices, personal data, the step-5b function list, pgTAP and the test world.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas, errors, the path of each new key to the screen, routes, exact-object pins, wording.
- [quickstart.md](quickstart.md): run and check locally.
- **ADRs** (appended or new, marked Accepted (011 plan gate)):
  - new [0017](../../docs/adr/0017-permissions-by-team-position.md): permissions by team position;
  - amendments to [0008](../../docs/adr/0008-push-notifications.md), [0009](../../docs/adr/0009-consent-records.md), [0013](../../docs/adr/0013-org-local-dates.md) and [0015](../../docs/adr/0015-roles-and-permissions-as-data.md).

## Gate summary

**Approach.**
- **Storage**: one table, `app.team_event`, holds each game and practice. The truth is the org-local date and wall times; a trigger derives `starts_at` and `ends_at` through `app.org_local_instant`, which refuses the spring gap and takes the first of a repeated hour.
- **Commands**: four commands (add, change, cancel, delete) take `p_as = 'org' | 'coach'`. Admins pass `'org'` under `schedules.manage`. A head coach passes `'coach'` under `own_team_practices.manage` and is held to practices.
- **The head coach's permission is data**: a new link table, `role_position_permission`, read only by `authz.my_team_ids_with`.
- **Reads**: every reader goes through definer reads that return the same event columns and compute every count and mark in SQL. The repeat preview is a server read too.
- **Audit and notices**: each save writes one audit entry (History reads it back) and one notice per person: guardians and coaches, deduplicated, actor excluded. A change near the start is marked urgent. Urgent notices sit on top of Activity until opened and are pushed time-sensitive.
- **Coach push consent**: coaches' schedule pushes need the new staff wording `push.staff_notices.v2`, which the server checks at send.
- **Team and season commands** refuse when events stand in the way.

**Key decisions.**
1. **Permission by position** (R1, ADR 0017): `app.role_position_permission(role_key, position, permission_key)`. It is read only by `my_team_ids_with`, so a position permission can never grant anything org-wide. Alternatives: a nullable position column on `role_permission` (every one of 14 readers would need a filter or leak), a "head coach" role, or a code check on `position = 'head'` (fails FR-008).
2. **Four permissions** (R2, gate Q1): `schedules.read` and `schedules.manage` (org admin), `own_team_schedules.read` (coach), `own_team_practices.manage` (coach, head position).
3. **Times** (R3, R4, ADR 0013 amended): date + wall times stored; instants derived; ended and to come by the server clock.
4. **One source for counts and marks** (R8): SQL computes the to-come counts, the Changed mark, the Next box, urgency, the location suggestions and the repeat preview. The preview is a server read (no `@sm/domain` copy, after 010's `ageOn` lesson).
5. **Delete is a hard delete** (R6); the audit entry keeps every field; adds are idempotent on one `addId` per save (R7).
6. **Consent version at send** (R13, ADR 0009 amended): `dispatch_claim` sends a staff schedule notice only under a v2 wording. Coaches on v1 get it in Activity only until the Teams tab re-asks.
7. **Urgent** (R12, R15, R16, ADR 0008 amended): `notice.urgent`, a `pinned` list on the first Activity page, `interruptionLevel: "time-sensitive"` (iOS entitlement, a client rebuild).
8. **No churn of existing whole objects** (R22): schedules come from new endpoints. `SeasonDetail`, `CoachTeamDetail` and `ChildRegistration` don't change. `NoticeItem.urgent` and `NoticesResponse.pinned` are optional in the schema.

**Risks** (full table below). The biggest:
- re-creating ten live functions could drop a later fix (R1);
- a read could leak who changed an event to a coach or guardian (R4);
- urgent pinning breaks the Activity cursor (R6);
- time-sensitive push is unproven on a device until the rebuild (R8).

### Questions for the plan gate

1. **Permission labels (R2).** *Recommended:* four, `schedules.read`, `schedules.manage`, `own_team_schedules.read`, `own_team_practices.manage`. All four are permanent enum labels.
   - (a) Three: admins read with `schedules.manage`. One fewer label, but a read-only schedule role (an office role that checks the schedule but can't change it) would need a new label and a code change later.
   - (b) Admins read with `season_setup.read`. That gives registrar and treasurer schedules today, against the spec's Edge Cases.
2. **The other staff-alert texts (R14).** The spec confirmed the Teams-tab wording (v2). Two more texts promise alerts and don't mention schedules: the ask after accepting a coach invite (`push.staff_notices.invite.v1`) and the Account switch's hint. *Recommended:* a new `push.staff_notices.invite.v2` with the same added clause ("…, and when your team's schedule changes."), and the hint updated to match. Both need product sign-off (release blocker 27(e)).
   - Alternative: keep invite.v1. Every newly invited coach would then be asked twice in a row (at Accept, and again on their first Teams-tab open), and the Account hint would understate what it turns on.
3. **Adding an event that has already ended (R21).** The spec is silent. *Recommended:* refuse it ("Pick a date that hasn't passed."). It could never be changed, cancelled or deleted (FR-005), and its notice would announce the past.
   - Alternative: allow it, with no notice, to record history. That is a new rule for the notice path and gives an event no one can fix.
4. **Who the Teams tab asks again (R14).** *Recommended:* everyone whose last answer on this phone was to an older wording, including people who said "Not now", as the spec reads ("asked again on the coach's next Teams-tab open").
   - Alternative: ask again only those who said yes to v1. A "no" then stays a no until they use Account.

**Answers (user, 2026-12-06):** Q1 four labels; Q2 add `push.staff_notices.invite.v2` and update the Account hint; Q3 refuse adding an event that has ended; Q4 re-ask everyone whose last answer was to an older wording, "Not now" included. All as recommended.

No problem was found in the spec's requirements. Readings recorded in research and not asked:
- "Changed: was …" covers date, time and place only (R9);
- the changed notice names the date before the change, with fields as "now X (was Y)";
- the coach push bodies read "A team event was changed." and so on (R25);
- the cancel sheet's counts exclude the person saving;
- "to come" includes an event in progress (R5).

## Summary

- **Schema** (data-model §2):
  - `app.team_event` (FR-001), with a composite FK to the team and season and `on delete restrict`;
  - trigger-derived `starts_at` and `ends_at`; `last_change_was` for the Changed mark; cancel fields; `version`;
  - `app.role_position_permission`;
  - `notice.urgent` and `notice.team_event_id`;
  - `audit.entry.team_event_ids`.
- **Permissions**: four labels. Grants are made by `ops.define_role` and the new `ops.define_role_positions`, so no role key appears in a policy or in code. The coach description becomes FR-018's.
- **Commands**: `add_team_events` (single or weekly repeat, at most 120, all or nothing, replay on `addId`), `change_team_event`, `cancel_team_event`, `delete_team_event` (version-checked), and `preview_practices`.
- **Reads**:
  - `team_schedule`, `team_schedule_counts`, `team_schedule_header`, `team_event_detail`, `team_event_audience`;
  - `team_event_history` (admins), `season_schedule` and its counts, `my_child_schedules` (the Next box), `schedule_locations`, `schedule_notice_target`, `team_event_last_change`;
  - all gated by `authz.can_read_team_schedule`, which allows admins, the team's coaches and the guardians of its players.
- **Consistency**: move, archive and delete a team, and change a season's dates, refuse with a count (`SM047`, `SM048`).
- **Notices**: eight kinds (four guardian, four staff), written by `notify_schedule`; urgency; `dispatch_claim` checks the wording version and returns `urgent`.
- **API**: three new route files (admin, coach, guardian), one query file, `withEventConflict`, error mapping, notice targets and pinning, org activity, the push builder.
- **App**:
  - new `features/schedules` (cards, add/edit form with repeat and preview, event page with History, cancel sheet, team and season schedules, the Next box, refusal dialogs) and twelve routes;
  - the coach team page moves to a folder route;
  - the Activity tab gets urgent pinning and child names;
  - the Teams-tab re-ask (v2);
  - the iOS time-sensitive entitlement.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0, Node 22.23.5, SQL/PL/pgSQL on Postgres 17, Expo SDK 58 / RN 0.88).

**Primary Dependencies**: none new. `expo-server-sdk` 8.0.0 already types `interruptionLevel`. `@react-native-community/datetimepicker` 9.2.1 (004) is reused in time mode through a new `src/ui/TimeField.tsx`. No new native module; the time-sensitive entitlement is app config.

**Storage**: Supabase Postgres, migrations 67–69:
- 2 new tables (`team_event`, `role_position_permission`), 4 new enum types, 12 enum labels (4 `permission_key`, 8 `notice_kind`);
- 4 permission rows, 3 `role.changed` entries;
- 3 new columns (`notice.urgent`, `notice.team_event_id`, `audit.entry.team_event_ids`), 4 audit actions;
- 4 commands, 1 preview, 12 reads, `practice_dates` and 2 `authz` helpers granted to `authenticated`, 10 internal functions (one of them the operator's `ops.define_role_positions`);
- 10 functions re-created: `my_team_ids_with`, `assert_role_definitions`, `role_definition_json`, `define_role`, `update_team`, `archive_team`, `delete_team`, `update_season`, `dispatch_claim` (dropped and created), `record_consent_for`;
- 2 policies added, none changed.

**Testing**:
- pgTAP: 6 new files (`089`–`094`). Changed: `00001`, `010`, `024`, `030`, `032`, `037`, `039`, `044`, `053`, `060`, `061`, `064`, `067`, `071`, `072`. One add-on world, `tests.seed_schedules()`, on top of 010's.
- Vitest:
  - contracts: schemas, pinned lists, the strict `ScheduleEvent`;
  - domain: `schedule.ts` formatting (SC-007's 6:00 PM on both sides of Nov 7), notice and activity sentences;
  - API integration, new `schedules-*.test.ts`: `org`, `repeat`, `change-cancel-delete`, `race`, `consistency`, `coach`, `guardian`, `isolation`, `notices`, `push`;
  - API unit: `db-errors`, `push-message`.
- jest-expo with the fake API, including stack-sim tests (below).
- 7 Maestro flows, written and validated statically, **not run** (simulator paused since 2026-12-01).

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo). Time-sensitive delivery needs iOS 15+, which is within range.

**Performance Goals**: none set by the spec beyond SC-001 to SC-003 (phone timings, unrun). Unmeasured; measured in stage 6 ("Performance" below).

**Constraints**:
- no role key outside migrations (`no-role-literals.sh`, `no-role-keys.test.ts`, pgTAP `037`);
- no simulator or Maestro runs;
- no offline (spec Assumptions);
- no SMS (012);
- release blockers 16–26 stay open.

**Scale/Scope**:
- 3 migrations;
- contracts: 1 new file plus 6 changed;
- domain: 1 new file plus 2 changed;
- API: 4 new files (`routes/schedules.ts`, `routes/team-schedule.ts`, `routes/child-schedule.ts`, `db/queries/schedules.ts`) and about 8 changed;
- mobile: 12 new routes, 1 new feature folder (about 18 files), 1 new UI primitive, about 16 files changed.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | `team_event` has RLS (`schedules.read`) and no DML grant. Writes go only through four commands that start with `require_permission` or `require_team_permission`. Coaches and guardians read through definer reads gated by `can_read_team_schedule`, with no new policy branch. Same-org integrity is a composite FK. Both new tables join the matrix (3952 cells). The add-on world has 3 orgs (two in leagues, standalone Wimberley), the head and assistant of the team, a head of another team, an admin who coaches, guardians of the team and of another child, registrar, treasurer and league admin (SC-005) | pgTAP `030`, `090`, `094`; API `schedules-isolation.test.ts` |
| II. Data minimisation | No new data about children. Notices carry the recipient's own children's first names only. Coaches and guardians never receive who added, changed or cancelled an event: the read result types are pinned, `ScheduleEvent` is a `strictObject`, a coach's 409 has no name. Free text has limits and a stated purpose (data-model §2.6). No new log fields | `093`, `090`; data-model §6 |
| IV. Append-only audit | Each save writes exactly one entry with before and after; a repeat lists its events; a delete keeps every field. Schedule events are plans, not the sideline events the principle means: the attendance and play-count slices that hang off them must refuse a delete once such data exists (research R6) | `092`; API `schedules-notices.test.ts` |
| V. Guardians, equal access | Every active guardian of every child on the team gets the same notice (actor excluded) and the same reads; a removed guardian loses them at once (`my_active_child_ids`) | `092`, `090` (gus) |
| VI. Safe adult-to-minor communication | No messaging: notices go to guardians and coaches, never to children; no reply channel | – |
| VII. Consent is data | Guardians: `guardian_notices` with "You have a new update." (v1 unchanged). Coaches: `staff_notices`, and schedule pushes need wording v2, checked by `dispatch_claim` at send; an opt-out stops everything at once, as before | `092`, API `schedules-push.test.ts` |
| IX. No child data to third parties | Push to Expo, APNs and FCM gains one flag, `interruptionLevel`; bodies are constants with no names (ADR 0008 amended) | `push-message.test.ts` |
| XI. Accessibility | Headings for the Schedule cards, the Next box and History; struck-through rows also say "Cancelled" in text; focus per the navigation contract (below); targets ≥ 44 pt; filter and segment state exposed; tokens only. **Violation, justified:** the screen-reader pass is deferred to release blocker 27, because simulator runs are paused (user decision 2026-12-01). Automated a11y assertions are in tasks T024, T025, T027, T028, T030, T031 | jest a11y checks; stack-sim tests |
| XIII. Mobile-first | Every task is on the phone. **Violation, justified:** the phone proof (7 Maestro flows; SC-001 to SC-003 timings) is written and validated statically, not run, and deferred to blocker 27 | 7 flows (unrun) |
| Additional constraints: admin MFA | `schedules.*` are admin-area and need MFA (CHECK); commands check it through `require_permission`, routes through `requirePermission` | `032` |
| Additional constraints: offline sideline work | **Violation, justified (spec Assumptions):** schedules don't work offline in this slice. Release blocker 26(c) is widened to "the coach's roster and the team schedule open with no connection, and the guardian's child schedule too" | blocker 26(c) |
| Law follows the user | No SMS in this slice (TCPA untouched); no new data about children | – |
| III, VIII, X, XII | Not touched: no documents, no payments, no league rules, no background checks | – |
| Roles stay abstract | Access is by permission everywhere. The head position's permission is data (ADR 0017). The coach's title in notices comes from `role.label`, not a literal. The only role key is in migration 68 | `039`, `094`, `no-role-literals.sh` |

There are three deferrals (XI, XIII, offline), all in release blockers 26–27. Nothing for Complexity Tracking. No constitution amendment is needed.

## Project Structure

### Documentation (this feature)

```text
specs/011-schedules/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/2026120X0000067_67_enums_011.sql
supabase/migrations/2026120X0000068_68_schedule_schema.sql
supabase/migrations/2026120X0000069_69_schedule_commands.sql
supabase/tests/database/{00001_helpers,010,024,030,032,037,039,044,053,060,061,064,067,071,072}_*.sql
supabase/tests/database/{089_schedule_invariants,090_schedule_isolation,091_commands_schedule,092_schedule_audit_notices,093_schedule_reads,094_position_permissions}.sql
packages/contracts/src/api/{schedules.ts (new),index.ts,staff.ts,notices.ts,admin.ts,push-registrations.ts}, src/{errors.ts,push.ts} (+ tests)
packages/domain/src/{schedule.ts (new),orgActivity.ts,index.ts} (+ tests)
apps/api/src/routes/{schedules.ts,team-schedule.ts,child-schedule.ts (new),withConflict.ts}, src/app.ts
apps/api/src/db/queries/{schedules.ts (new),notices.ts,admin.ts}, src/db/errors.ts
apps/api/src/push/{build-message.ts,dispatcher.ts}
apps/api/test/integration/schedules-{org,repeat,change-cancel-delete,race,consistency,coach,guardian,isolation,notices,push}.test.ts (new), _schedule-util.ts (new); exact-object files per contracts/api.md; test/unit/{db-errors,push-message}.test.ts
apps/mobile/app.config.ts (time-sensitive entitlement; stripped in `personal`)
apps/mobile/src/app/(tabs)/admin/_layout.tsx (add-event, events/[eventId]/edit declared fullScreenModal)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule.tsx (new)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/{schedule,add-event}.tsx, events/[eventId]/{index,edit}.tsx (new)
apps/mobile/src/app/(tabs)/teams/_layout.tsx; teams/[teamId].tsx → teams/[teamId]/index.tsx; teams/[teamId]/{schedule,add-practice}.tsx, events/[eventId]/{index,edit}.tsx (new)
apps/mobile/src/app/(tabs)/kids/[childId]/teams/[teamId]/{schedule.tsx, events/[eventId].tsx} (new)
apps/mobile/src/features/schedules/{scheduleApi,useTeamSchedule,useSeasonSchedule,ScheduleCard,EventRow,AddEventPage,RepeatFields,LocationField,EventPage,HistoryCard,CancelSheet,TeamSchedulePage,SeasonSchedulePage,SeasonScheduleCard,NextBox,lostAccess,wording}.ts(x) (new)
apps/mobile/src/ui/{TimeField.tsx (new),index.ts}
apps/mobile/src/features/staff/TeamPage.tsx, features/coach/{CoachTeamPage.tsx,TeamsGate.tsx,StaffNotificationsPrompt.tsx,wording.ts}, features/seasons/{SeasonPage.tsx,EditSeason.tsx,SeasonEventsOutsideDialog.tsx (new)}, features/registration/SeasonsCard.tsx, features/teams/{TeamForm.tsx,TeamHasEventsDialog.tsx (new)}, features/notices/{noticeText.ts,openNotice.ts}
apps/mobile/src/app/(tabs)/activity/{index.tsx,[noticeId].tsx}, app/(tabs)/account/index.tsx, app/admin-invite/accept.tsx, src/push/registration.ts, src/auth/secure-storage.ts, src/api/{client.ts,keys.ts}
apps/mobile/test/fake-api/{schedules.ts (new),notices.ts,admin.ts,index.ts}, test/{fixtures,admin-fixtures,office-support}.ts
apps/mobile/test/screens/{schedule-card,add-event,repeat-preview,event-page,cancel-sheet,season-schedule,team-schedule,next-box,schedule-stack,schedule-notice-text,activity-urgent,teams-reask}.test.tsx (new); changed per contracts/api.md "Exact-object assertions"
e2e/flows/sched-011-*.yaml (7), e2e/runner/{plans-011.ts (new),plans.ts}
docs/adr/{0008,0009,0013,0015}-*.md (amendments), docs/adr/0017-permissions-by-team-position.md (new), docs/release-blockers.md (wrap-up)
```

**Structure Decision**: the existing monorepo layout. No new package.

## Flows (app): navigation and focus per view

Every Back bar reads "Back" (`headerBackTitle`). Focus calls use `useFocusWhenReady` (open) and `useReturnFocus`/`rememberOpener` (return). Announcements use `@/a11y/announce`.

| View (route) | Opened by tap | Returned to by Back | From a link or notice |
|---|---|---|---|
| Admin team page (`…/teams/[teamId]`), changed | as 006 (focus the team name heading); the Schedule card sits above the Roster card; its heading `Text` holds a ref | **From Add event:** the page remembered the Schedule heading before `push`; the Add page announces `Added …` and `back()`s; focus lands on the heading. **From an event:** the row is the remembered opener; if it's gone, `useReturnFocus` falls back to the Schedule heading. After a delete, the opener announces `Deleted.` with focus on the heading | n/a |
| Add event (`…/add-event`, `fullScreenModal`) / Add practice (`teams/[teamId]/add-practice`) | focus the title; **Game** selected (admin), or no segment (head coach) | **Cancel** (top left) → `back()`, discarding without asking. **Save** → `announce`, invalidate, `back()`. 409 or 422 → stays, with errors by the fields. 404 → lost-access sentence and `back()` | n/a |
| Edit event (`…/events/[eventId]/edit`, `fullScreenModal`) | focus the title | **Cancel** → `back()` to the event page. **Save** → `back()`; the event page announces `Saved.` with focus on its title. 409 conflict → `ConflictBanner`, the form reloads the current event | n/a |
| Season page (`…/seasons/[seasonId]`), changed | as 004 | as 004; from the season schedule, focus returns to the card's **See schedule** (remembered opener) | n/a |
| Season schedule (`…/seasons/[seasonId]/schedule`) | focus the title; **All divisions** selected | the filters are screen state (not route params), so they survive push and pop; the native stack keeps the scroll | n/a |
| Event page (three routes) | focus the event title | to the opener at the event's row (remembered opener, falling back to the list heading). After **Delete**: `back()`, and the opener announces `Deleted.` with focus on its list heading | from a notice in Activity: the event page at the top; Back returns to Activity at its prior scroll (`markOpenedFromActivity` + `useOriginBack`, 001). A deleted or unreadable event: the target is already `team_schedule` / `child_schedule` / `none`, computed by the API |
| Cancel sheet (in-screen sheet on the event page, not a route) | focus the question | **Keep it** → focus **Cancel event**. After cancelling: the sheet closes, the page refetches and shows `Cancelled · <reason>`, announces `Cancelled. Families have been told.`, focus the title | n/a |
| Delete confirm (`ConfirmDialog`) | focus the question | Cancel → focus **Delete** | n/a |
| Coach team page (`(tabs)/teams/[teamId]/index`), changed | as 006 | as 006, and as the admin team page for Add practice and events | as 006 (`my_team` target) |
| Team schedule (coach `teams/[teamId]/schedule`, guardian `kids/[childId]/teams/[teamId]/schedule`, admin `…/teams/[teamId]/schedule`) | focus the title; the list starts at this week | the native stack keeps the scroll | from an "added" or "removed" notice: at this week; Back returns to Activity at its scroll |
| Child page (`kids/[childId]`), changed: Next box | as 009 | as 009; from the team schedule, focus returns to **See schedule** (remembered opener) | as 010 |
| Activity (`activity/index`), changed | pinned urgent rows first | after opening an urgent notice it is read; on refocus the list refetches and the row moves to its place by time, still marked `Urgent` | n/a |

Leaving controls:
- **Admin tab** from Add event, Edit event, an event page, the season schedule or the admin team schedule: the tab's re-press pops the stack to the Admin root (002). Add and Edit have no discard guard.
- **Teams tab** from any coach view: Teams root (006). **Kids tab** from any guardian view: Kids root.
- **Lost access** on the next load (a 404 from the view's query):
  - coach: 006's `You're no longer a coach of <team>.`, then `dismissTo('/(tabs)/teams')`;
  - guardian: `<child> is no longer on <team>.`, then `dismissTo('/(tabs)/kids')`;
  - admin: 002's existing lost-access behaviour for the org.
  - The names come from the last good load (`features/schedules/lostAccess.ts`).

**Navigation-stack tests** (`test/screens/schedule-stack.test.tsx`, `stack-sim.ts`):
1. `[…/teams/T]` + push Add event + Save → `[…/teams/T]` (no second team page); focus target is the Schedule heading.
2. The same with Cancel → `[…/teams/T]`.
3. Team page → event → Edit → Save → `[…/teams/T, …/events/E]`; focus target is the event title.
4. Team page → event → Delete confirm → `[…/teams/T]`; focus target is the Schedule heading; `Deleted.` announced.
5. Season page → season schedule → event → Back → Back → `[…/seasons/S]`; the focus target is **See schedule**; the filters survive the first Back.
6. Season schedule → event → Admin tab re-press → `['/admin']`.
7. Coach: `(tabs)/teams/T` → Add practice → Save → `[…/teams/T]`.
8. Coach: event page, query 404 (assignment ended) → the lost-access sentence; the stack becomes `['/teams']`.
9. Guardian: child page → See schedule → event → Back → Back → `[/kids/C]`, focus **See schedule**.
10. Guardian: schedule query 404 (child taken off the team) → `Leo is no longer on 3rd–4th Gold.`; the stack becomes `['/kids']`.
11. Activity → urgent notice (`child_event`) → the event page; Back → Activity (`useOriginBack`).
12. Activity → `team_schedule` notice → the coach team schedule; Teams tab re-press → `['/teams']`.
13. Cancel sheet: Keep it → focus **Cancel event**; confirm → the stack is unchanged, focus the title.
14. The route move: `(tabs)/teams/T` resolves to `[teamId]/index` and 006's `my_team` notice still opens it.
15. Add event → Admin tab re-press → `['/admin']`; nothing is saved.

## Implementation lanes (stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **Contracts + domain** | `packages/contracts/src/**` (**owns** `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS`, `SM_CODES`/`API_ERROR_CODES`, `ApiErrorSchema`, `push.ts`, `push-registrations.ts`); `packages/domain/src/**` (`schedule.ts`, `orgActivity.ts`) and their tests | none; lands first, verbatim from contracts/api.md |
| **DB** | migrations 67–69; every pgTAP file in data-model §8 (moved from `supabase/tests/pending-011/`), `00001_helpers.sql` | none (the enum lists must match the contracts commit) |
| **API-A (schedules)** | `apps/api/src/routes/{schedules,team-schedule,child-schedule,withConflict}.ts`, `src/app.ts`, `src/db/queries/schedules.ts`, `src/db/errors.ts`; `test/integration/schedules-{org,repeat,change-cancel-delete,race,consistency,coach,guardian,isolation}.test.ts`, `_schedule-util.ts`, `test/unit/db-errors.test.ts` | contracts commit; integration needs DB |
| **API-B (notices, push, activity, consent)** | `apps/api/src/db/queries/{notices,admin}.ts`, `src/push/{build-message,dispatcher}.ts`, the consent route's schema use; `test/integration/schedules-{notices,push}.test.ts`, the exact-object notice and activity files, `test/unit/push-message.test.ts` | contracts commit; DB; `_schedule-util.ts` from API-A (read only) |
| **Mobile-A (schedules UI)** | `features/schedules/**`, `src/ui/TimeField.tsx` and `src/ui/index.ts`, every new route file, `admin/_layout.tsx`, `teams/_layout.tsx`, the `[teamId]` move, `features/staff/TeamPage.tsx`, `features/coach/CoachTeamPage.tsx`, `features/seasons/SeasonPage.tsx`, `features/registration/SeasonsCard.tsx`, `src/api/keys.ts`; `test/fake-api/schedules.ts`, the schedule screen tests, `schedule-stack.test.tsx`, `coach-team`, `my-teams`, `child-seasons*`, `season-page` tests | contracts commit |
| **Mobile-B (notices, consent, refusals, config)** | `app/(tabs)/activity/*`, `features/notices/{noticeText,openNotice}.ts` (route strings verbatim from contracts "Routes"), `features/coach/{TeamsGate,StaffNotificationsPrompt,wording}.ts(x)`, `src/push/registration.ts`, `src/auth/secure-storage.ts`, `app/(tabs)/account/index.tsx`, `app/admin-invite/accept.tsx`, `features/teams/{TeamForm,TeamHasEventsDialog}.tsx`, `features/seasons/{EditSeason,SeasonEventsOutsideDialog}.tsx`, `src/api/client.ts`, `app.config.ts`; `test/fake-api/{notices,admin}.ts`, `test/{fixtures,admin-fixtures,office-support}.ts`, `schedule-notice-text`, `activity-urgent`, `teams-reask`, `app-config`, account, invite, staff-invite and staff-page tests | contracts commit only (the two refusal dialogs are B's own files, beside their only callers) |
| **E2E** | `e2e/flows/sched-011-*.yaml`, `e2e/runner/{plans-011,plans}.ts`, the stage-4 temporary test-id allowlist | mobile test ids (taken from the component tests, feature skill stage 4) |
| **Docs** | ADR statuses after the gate; `docs/release-blockers.md` at wrap-up | plan approval |

Order:
1. The contracts and domain commit lands first.
2. Then **DB ∥ API-A ∥ API-B ∥ Mobile-A ∥ Mobile-B ∥ E2E** in parallel.

A contract shape change after the contracts commit lands in the lane of the server code that produces it, with a `TEMPORARY` exclusion for the consumer (feature skill stage 5).

Sequential inside the DB lane: 67 → 68 → 69; `00001_helpers.sql` with 68.

Within the parallel lanes:
- **API-A**: admin routes, coach routes, guardian routes, conflicts and the consistency errors are independent parts in separate files, except `app.ts` (one owner).
- **Mobile-A**: these are independent: the cards, the form, the event page with its sheet, the season schedule, the team schedule, and the Next box.
- **Mobile-B**: these are independent: the Activity pinning, the notice text, the re-ask, the refusals and the config.

### Tests-first (stage 4, tester in write mode)

- **pgTAP** → `supabase/tests/pending-011/`: `089`–`094`, and a `helpers-011.sql` holding the two `matrix_tables` rows, the matrix expectation rows, `tests.seed_schedules()` and its helpers, to paste into `00001_helpers.sql`. The edits to the fifteen changed files go there too, as patch notes.
- **Vitest**:
  - contracts schema tests: `ScheduleEvent` refusing an extra key, `AddEventsRequest`'s refinements, `CancelEventRequest`'s Other rule, `PushMessage` with and without `interruptionLevel`;
  - domain `schedule.ts`: every wording row, SC-007, the `weekGroups` boundaries (Monday to Sunday), the one-meridiem `timeRange`;
  - API integration files tagged with FR/SC ids, excluded with `TEMPORARY (stage 4 → 6)` until their modules land. `schedules-org.test.ts` builds SC-004's numbers relative to `orgToday`: 28 to come, 9 games, the preview's 20, "Changed: was 10:00", and an urgent cancel within 24 h.
- **jest-expo**: the twelve new screen tests, the stack-sim file, `fake-api/schedules.ts`.
- **E2E**: the seven flows plus a temporary test-id allowlist for `e2e:validate`. The ids come from the component tests (feature skill stage 4, 010's lesson).

## Phone flows (written and validated, not run)

1. `sched-011-us1-add-game-and-practices`: an admin opens a team, taps Add event, saves a game, and checks the announcement and the Schedule card. Then Practice with Repeats every week: two weekdays, the preview, and the "Add <n> practices" label. Saves; the card's counts change. SC-001 is asserted as one save.
2. `sched-011-us2-season-schedule`: season page → See schedule → a division filter → an event → Back; the filter is still selected.
3. `sched-011-us3-change-cancel-delete`: event → Edit (start time) → Saved; Cancel event → Lightning → the Urgent line (the event starts within 24 h in the e2e seed) → confirm → struck through; Delete another → `Deleted.`.
4. `sched-011-us4-head-coach`: Teams → team → the Schedule card shows Add practice → add one; open a game: no buttons. SC-002's five taps for a cancel are counted on screen.
5. `sched-011-us5-guardian`: Kids → child → the Next box → See schedule (SC-003: 3 taps) → an event, read-only.
6. `sched-011-us6-team-refusals`: archive and delete on a team with events show their refusals and OK; Edit season with a shorter end shows the count.
7. `sched-011-nav-01-urgent-notice`: Activity shows the pinned urgent notice first → it opens the event → Back returns to Activity; the row has moved below the pinned area.

All seven join a new release blocker 27 at wrap-up.

## Performance (stage 6; nothing measured now)

Every target is **unmeasured**. Stage 6 measures as 010's T046 did (scratch database copy, the API in-process, one request at a time, load averages recorded):

| What | Measure | Note |
|---|---|---|
| `GET …/teams/{id}/schedule` | 30 and 150 events | a season's team |
| `GET …/seasons/{id}/schedule` | first page of 200 with 300 and 1,200 events to come; with a division filter | 40 teams × 30 |
| `GET …/schedule/summary`, `GET /v1/children/{id}/schedules` | same data | |
| `POST …/teams/{id}/events` | 1 event and 120 practices, on a team of 25 players (about 50 guardians) and 6 coaches | one audit entry, about 56 notices and their outbox rows |
| `POST …/events/preview` | 120-date rule | called while typing (300 ms debounce) |
| `GET /v1/notices` | first page with 20 pinned and 1,000 notices | the partial index `notice_unread_urgent` |
| `app.dispatch_claim(100)` | with the wording check, 1,000 due rows | |
| two writers on one event (admin and head coach) | 50 pairs | `schedules-race.test.ts`; exactly one wins each time |
| pgTAP suite | with `seed_schedules` | compare with 010's run on a fresh reset |

Configured, not measured: the 120 cap (spec), 20 pinned, page size 200, the 300 ms debounce.

## Release blockers (changes at wrap-up)

- **26(c) widened**: "the coach's roster **and the team schedule** open with no connection, **and the guardian's child schedule too**", with the same storage and retention decision.
- **New 27** (first release to real users; right after blocker 26 when simulator runs resume for (a) and (b)):
  - (a) Run the seven `sched-011-*` flows on both phones and fix what fails. Time SC-001 (a season of practices in under 60 s, one save), SC-002 (cancel in 5 taps) and SC-003 (guardian to the schedule in 3 taps).
  - (b) Screen-reader pass of the new and changed views: the Schedule cards, the Add/Edit form (segments, the repeat days, the time pickers, the location chips, the preview), the event page and History, the cancel sheet and delete confirm, the season schedule's filters, the team schedule's week headings, the Next box, the refusal dialogs, Activity's Urgent label and pinned order, and the Teams-tab re-ask. Also the largest Dynamic Type size.
  - (c) **Time-sensitive push**: enable the Time Sensitive Notifications capability on the App ID; rebuild the dev and release clients (the entitlement `com.apple.developer.usernotifications.time-sensitive`); on a real iPhone, check that an urgent cancel breaks through a Focus and a silenced phone where iOS allows it, and that a non-urgent one doesn't; check Android shows it at once.
  - (d) On a device: a coach on `push.staff_notices.v1` gets no schedule push until they accept the re-ask, and still gets 006's pushes.
  - (e) Product sign-off of the new copy: `push.staff_notices.v2` (and `invite.v2` per gate Q2), the four staff push bodies, the coach role description.
  - Checklist: `specs/011-schedules/verification/e2e-unrun.md`.

## Measurements

Machine: another project may be running; each row records `uptime` load averages (1, 5, 15 min) and says whether it is comparable.

**T078 method (stage 6, 2026-12-06).** Copied from 010's "Measurements". A scratch database `scratch011` (`pg_dump`/`pg_restore` of the local stack's database at migration 70, 2,370 users and 6,986 notices of earlier test runs inside it; its one leftover `pending` outbox row was set to `undeliverable` so that only seeded rows were due; dropped afterwards). The API ran in-process through the integration harness (`createWorld`, `DB_URL` pointed at the scratch database, a fast limiter clock), as MFA-checked admins, coaches and guardians. Every row was seeded through the API (`scheduleWorld`, `coachOf`, `enrol`, `putOn`, `addEvents`, `cancelEvent`), nothing by SQL. Timings are the client's wall time for one request at a time: 20 requests after 2 warm-ups (median, min, max), 5 runs for the saves. Pitfall met again: the scratch database cannot see gotrue's `auth.users`/`sessions`/`mfa_factors`/`mfa_amr_claims` (gotrue writes to the main database), so they were `postgres_fdw` foreign tables while every actor was created (117 s for 3 admins, 7 coaches, 53 guardians), then snapshotted into local tables of the same names before any measuring; seeding after the snapshot only used actors that already had a session. Load averages at the start of the run 5.88 4.29 3.73, at its end 5.76 5.90 4.89, peak 1-minute 9.43 (during the saves, the preview and `dispatch_claim`); 8-core machine; the other project was running. **Treat every number as indicative, not comparable**; no run was repeated to chase a better number. Script: scratchpad, not committed.

| What | Result (load average at the time) |
|---|---|
| T001 baseline: pgTAP suite (`supabase test db`) on a fresh `supabase db reset` at migration 66 (main's world, before any 011 migration, no `seed_schedules`), 2026-12-06 | 61 s wall (`time -p`), 9,109 tests in 64 files under `supabase/tests/database/` (the six `pending-011` files and `helpers-011.sql` were also picked up by `supabase test db` and failed at once with "function tests.seed_all_011() does not exist", so they add no time). Load at start 6.64 4.45 3.83, at end 5.67 4.76 4.01 on an 8-core machine: not comparable (indicative only). One run; not repeated |
| `GET …/teams/{id}/schedule`, admin, 30 events on the team (9 KB) | median 407 ms, min 396, max 417 (load 4.55) |
| same, 150 events (43 KB) | median 412 ms, min 399, max 628 (load 4.39). **The same at 30 and at 150**: the time is not in the events. The guardian's twin read (`GET /v1/children/{id}/teams/{id}/schedule`, same 150 events, 43 KB) takes median 153 ms, max 170, so the admin path carries about 250 ms the guardian path does not (the SQL pieces timed alone as the admin were about 13 ms for `team_schedule`, 13 ms for the counts, 7 ms for a permission lookup). Not investigated further (see verdicts) |
| `GET …/seasons/{id}/schedule`, first page, 300 events to come (10 teams × 30; 87 KB) | median 203 ms, min 196, max 217 (load 4.8) |
| same, 1,200 events to come (40 teams × 30; first page of 200 rows, 90 KB) | median 206 ms, min 197, max 218 (load 7.8). The page is capped, so the time does not grow with the season |
| same, with a division filter (300 of the 1,200 events in that division; 90 KB) | median 240 ms, min 193, max 362 (load 8.3) |
| `GET …/schedule/summary` | 300 events: median 87 ms, max 181 (load 4.8); 1,200 events: median 85 ms, max 100 (load 8.3) |
| `GET /v1/children/{id}/schedules` (child on a team with 150 events, 0.5 KB) | median 34 ms, min 32, max 45 (load 4.4) |
| `POST …/teams/{id}/events`, 1 event, team of 25 players (50 guardians, two each) and 6 coaches, all with a phone and consent, 5 runs | 153, 165, 166, 144, 128 ms: median 153, max 166 (load 8.3). First run: 1 event, **56 notices to 56 different people, 56 outbox rows**; one audit entry per save |
| same, 120 practices in one save, 5 runs (a different start time each run, so no clash) | 165, 155, 146, 148, 145 ms: median 148, max 165 (load 8.3). First run: 120 events, **56 notices, 56 outbox rows, one audit entry** whose `team_event_ids` holds 120 ids (checked on `audit.entry`). The team held 613 events by the end of the runs |
| `POST …/events/preview`, 120-date rule | median 100 ms, min 94, max 115 (load 9.4) |
| `GET /v1/notices`, first page (limit 50), guardian with 1,021 notices of which 20 unread urgent (pinned) | **median 2,621 ms**, min 2,310, max 3,997; 42 KB; pinned 20, items 50 (load 6.0) |
| same, the team's coach with the same notices | **median 3,511 ms**, min 3,424, max 3,986; 37 KB (load 5.8) |
| **Stage 7 re-measure (2026-12-06, T102 and T103).** Method as above but on the local stack's database itself (freshly reset, then the test runs of this round, no scratch copy and no gotrue snapshot; the harness actors only; 1,021 notices for the guardian as before, seeded through the API). Load averages 3.3 3.6 4.1 at the start, 3.4 3.6 4.1 at the end; 8-core machine, the other project running: indicative, and the earlier rows are not comparable (other database size) | |
| `GET /v1/notices`, first page (limit 50), same guardian (1,021 notices, 20 pinned), after T102 (page ids and pinned ids chosen first, the target function only on those 70 rows) | **median 717 ms**, min 703, max 747; 42 KB (load 3.6). Was 2,621 ms |
| same, the team's coach | **median 875 ms**, min 862, max 903 (load 3.55). Was 3,511 ms |
| same guardian, second page (cursor, limit 50, no pinned) | median 524 ms, min 511, max 566; 29 KB (load 3.4) |
| where the rest goes | `explain (analyze)` as the guardian on the 51 picked rows: `Function Scan on schedule_notice_target` 9 ms per row under `explain` (about 7 ms in the API), the rest of the query about 5 ms. The cost is now linear in the page (about 10 ms a row), not in the person's notices. Each call runs `authz.my_team_ids_with` and `authz.my_active_child_ids` again. **Not done**: computing the team's coach/child answer once per distinct team (then 50 rows on one team cost one call); a follow-up if the Activity tab on a slow phone link proves to need it |
| `GET …/teams/{id}/schedule`, admin and guardian, 150 events (T103) | Not reproducible at the old size: the earlier "fixed 250 ms" (407 against 153 ms) showed once more on the first run of this round (admin median 328 ms, min 55, against the guardian's 33 ms) and not on any of four later runs on the same data (admin 43 to 63 ms, guardian 19 to 44 ms, whether the database was freshly reset or had a few hundred test notices; load 2.3 to 3.7). A statement-level cause was not found; both slow readings were the first ones on a database whose planner statistics (autoanalyze) had not run yet, which is the likeliest cause (a scratch copy made by `pg_restore` has none either). The permanent difference of about 20 ms was 011's: the route called `permissionsIn` (`authz.has_permission` for all 18 permissions, 28 ms in SQL) only to ask whether `schedules.manage` is usable; replaced by one `has_permission` call (`canUse`). After it: admin median 30 ms (min 24, max 38), guardian 27 ms, same data (load 2.9). `listOrgActivity` also called `permissionsIn` twice; once now |
| the pinned query alone, `explain (analyze)` as the table owner | `Index Only Scan using notice_unread_urgent`, 20 rows, execution 0.096 ms: **the partial index is used and is not the cost** |
| the items query under `authenticated` with the guardian's claims, `explain (analyze)` | 26.7 s under `explain analyze` (2.6 s in the API, so `explain` inflates it ten times): a `Nested Loop Left Join` with `Function Scan on schedule_notice_target` **`loops=1021`**, about 2.5 ms per notice, run for every notice the person has **before** the sort and `limit 51`. The `where n.kind like '%schedule\_event\_%'` in `lateral(tx)` only skips non-schedule rows; every schedule notice pays |
| `app.dispatch_claim(100)`, 1,008 due rows (granted, wording check in the function), inside a rolled-back transaction as the table owner, 20 runs after 2 warm-ups | median 4 ms, min 3, max 12; 100 claimed (load 9.4) |
| `schedules-race.test.ts` (11 tests: both race sets, 50 pairs each, in blocks of ten), shared local database, run alone | 6.26 s vitest duration, passed; each pair had exactly one winner (load 5.6 before, 5.4 after) |
| pgTAP full suite with 011's tests and `seed_schedules` (the DB lane's run; not run again here) | 46 s at load about 3 and 55 s at load 6.4 to 7.0, 9,891 tests in 69 files. T001's baseline (61 s, 9,109 tests, 64 files, at load 6.6) is **not comparable** with these (different load); the run at similar load, 55 s against 61 s, shows no sign of a cost from the new world, and the test count is 782 higher |

**Verdicts.**
- **`SCHEDULE_REPEAT_MAX = 120` is confirmed**: 120 practices cost the same as one event (about 150 ms) because the save is one set-based statement, one audit entry and one notice per person; the fan-out is 56 notices either way (R13 closed). No lower cap is needed. The 120-date preview at 100 ms is fine for a 300 ms debounce.
- The season schedule's page size of 200 is confirmed: 1,200 events to come cost the same as 300 (about 205 ms). The division filter adds no cost worth a variant.
- `dispatch_claim` with the wording check on 1,000 due rows is cheap (4 ms median).
- **Target missed: `GET /v1/notices`.** The plan names the partial index `notice_unread_urgent` and it is used (0.1 ms), but the first page takes 2.6 s (guardian) to 3.5 s (coach) with about 1,000 schedule notices, because `app.schedule_notice_target` is evaluated for every schedule notice of the person before the sort and the `limit` (one per save: a team with a save a day for three years reaches this). The cost is linear in the number of the person's schedule notices (about 2.5 ms each), not in the page. The fix is in `listNotices` (`apps/api/src/db/queries/notices.ts`): choose the page's ids first (the pinned 20 and the next `limit + 1` by `created_at, id`), then apply the lateral and the other per-row columns to those rows only. Done in stage 7 (T102): see the re-measure rows above (2.6 s to 0.72 s, 3.5 s to 0.88 s).
- **To look at, not a missed target**: the admin team schedule has a fixed cost of about 250 ms above the guardian's read of the same data, at 30 and at 150 events alike. It is not caused by schedules (no event-dependent part), so it was not chased in T078; stage 7 (T103) did chase it: see the measurement row above (not reproducible, 20 ms of it was `permissionsIn`, now one `has_permission` call).

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Re-creating 10 live functions drops a later fix (this plan read migration files, not a running database) | Low / high | copy each from `pg_get_functiondef` after a reset at 66; diff old and new bodies in review; every changed line marked `-- 011` |
| R2 | `dispatch_claim` is dropped and created and loses its `api_service` grant, so all push stops | Medium / high | the grant is in the same migration; `010` asserts it; `053` sends a push end to end |
| R3 | `my_team_ids_with` change widens a coach read (a position permission leaking into `own_teams.read` callers) | Low / high | rule 2 forbids `own_teams.read` by position; `094` checks every caller's results are unchanged on `seed_world` |
| R4 | A read returns who changed an event, or a timestamp, to a coach or guardian | Low / high | result types pinned in `093`; `ScheduleEvent` is strict and parsed in API tests; `team_event_last_change` hides the name; `090` checks every non-admin persona |
| R5 | `ops.role_definition_json`'s new key changes every role's audit payload | Medium / medium | the key appears only for roles with position permissions; `044` pins the others byte for byte |
| R6 | Urgent pinning breaks the Activity cursor (duplicates or gaps) | Medium / medium | `items` exclude unread urgent rows on every page; API test pages through 3 pages with pinned rows opened between pages |
| R7 | The clock change rule is wrong on the boundary minutes | Low / high | `089` tests 01:59, 02:00, 02:59, 03:00 on Mar 14 and 00:59, 01:00, 01:59, 02:00 on Nov 7, 2027 |
| R8 | Time-sensitive push doesn't break through on devices (entitlement, provisioning, Focus settings) | Medium / medium | blocker 27(c); the in-app Urgent pinning works regardless |
| R9 | Old app versions reject the new notice kinds and targets (strict enums) and fail the whole Activity list | Certain before release / low | no real users yet; every slice has done this; noted for the first post-release slice (a tolerant parse) |
| R10 | Two admins, or an admin and the head coach, race on one event | Medium / medium | both paths lock the team row then the event; version check; `schedules-race.test.ts` (50 pairs) |
| R11 | Whole-object assertions on notices, permission lists and the coach description go red in lanes that don't own them | High / low | the list in contracts/api.md; stage 3's greps assign each pin to a lane |
| R12 | The coach route move (`[teamId].tsx` → `[teamId]/index.tsx`) breaks 006's links and tests | Medium / low | the URL is unchanged; stack-sim test 14; `coach-team` tests owned by Mobile-A |
| R13 | 30 notices × 120 practices: someone adds a big repeat and the fan-out is slow | Low / medium | one notice per person per save (not per event); measured in stage 6 |
| R14 | `030`'s counts move for every persona (two new relations, permission rows) | Certain / low | the DB lane owns `030` and the helper; expected values in data-model §8 |

## ADRs

- **New 0017** (Accepted, 011 plan gate): permissions held by team position: `app.role_position_permission`, read only by `authz.my_team_ids_with`, guarded by `assert_role_definitions`, written by `ops.define_role_positions`.
- **Amendment to 0015** (Accepted, 011 plan gate): the four schedule permissions and their grants, the four new refusals, the audit residual for `activity.read`, and a pointer to 0017.
- **Amendment to 0013** (Accepted, 011 plan gate): wall-clock times for events, the mapping to instants (gap refused, first of a repeat), ended and to come by the server clock, and the recompute when a per-org zone arrives.
- **Amendment to 0008** (Accepted, 011 plan gate): time-sensitive push for urgent notices, the four staff schedule bodies, and guardian bodies unchanged.
- **Amendment to 0009** (Accepted, 011 plan gate): a notice kind can require specific wording versions within its purpose, checked at send (`app.notice_wordings`); a wording change that widens what a purpose sends needs a new version and a re-ask.

## Complexity Tracking

None.
