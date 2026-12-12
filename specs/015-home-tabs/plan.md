# Implementation Plan: Home, Schedule list and the five icon tabs (UI redo, slice b1)

**Branch**: `015-home-tabs` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md) (approved 2026-12-10) | **Plan approved by the owner 2026-12-11**

**Input**: Feature specification from `specs/015-home-tabs/spec.md`

## Summary

Five icon tabs (Home, Schedule, Chat, Family, Manage) replace six text tabs. Home shows a swipeable banner of today's events, Next up and Chat; Schedule lists every child's upcoming events. Account and Activity open from Home's avatar and bell. One new server read, `GET /v1/family/events`, backed by a definer function, feeds Home and Schedule.

Route folders keep their names: `kids` is Family and `admin` is Manage. `teams`, `activity` and `account` move under `admin` and `home`. Manage chooses its gate per page, so a coach never meets the admin two-step check (ADR 0021). Today's look, with no new colour roles: the banner is `accent`/`onAccent`. Phone flows of the changed screens become journeys; screen details go into component tests.

## Technical Context

**Language/Version**: TypeScript ~6.0; SQL (Supabase Postgres)

**Primary Dependencies**: Expo SDK 58, Expo Router 58.0.33 (JS tabs, native stack), React Native 0.88, TanStack Query, Hono 4, zod. **No new dependencies.**

**Storage**: Postgres. One new `security definer` read function; no schema change.

**Testing**: pgTAP (function); Vitest API integration test; jest-expo component tests and stack simulation; Maestro journeys.

**Target Platform**: iOS and Android phones (iPhone SE to Pro Max), iPad layout as today.

**Project Type**: mobile app + API

**Performance Goals**: Home's first data in one request for a typical family (page of 50). The family read's query time on seed data is **unmeasured**; stage 6 measures it (research R4).

**Constraints**: theme roles only (lint); WCAG 2.1 AA, Dynamic Type to the largest size with 2× cap on rows and tabs; no native module added (no new app build).

**Scale/Scope**: 2 new screens, 1 new endpoint, ~40 files with moved paths, ~100 phone flows touched by tab ids, ~35 component test files naming old tabs or paths.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I Tenant isolation | The new read is a definer function bounded by `authz.my_active_child_ids()`; no table gets a new policy branch. pgTAP and an integration test prove family B sees none of family A's events (two orgs in fixtures). |
| II Data minimization | No new fields. The read returns only columns guardians see today, plus their own children's display names (data-model "Who may see what"). |
| III, IV, VII, VIII, IX, X, XII | Not touched: no documents, audited changes, messages, payments, third parties, rules or checks. |
| V Guardians | Every guardian of a child sees the same events (the read follows `my_active_child_ids`, not the managing role). |
| VI Safe communication | Home's Chat section shows today's team rooms only; no new channel. |
| XI Accessibility | Each new screen passes `expectAccessible` in light/dark, phone/iPad, largest text. The banner cards are single accessible elements with position. The selected tab is marked by more than colour. VoiceOver pass recorded at stage 6. |
| XIII Mobile-first | Phone only. |
| Secrets, offline | No change. Home and Schedule keep cached data on failure (014 blocks). |

No violations. Re-checked after design: same.

## Decisions

| # | Decision | Where |
|---|---|---|
| D1 | Route folders keep their names (`kids` = Family, `admin` = Manage); `teams/**` → `admin/teams/**`; `activity/**`, `account/**` → `home/…` | research R1, ADR 0021 |
| D2 | Manage gates per page via `screenLayout`: TeamsGate for root (adults with teams) and `admin/teams/**`, AdminGate for the rest; new `admin/orgs` holds today's Admin list for coach-admins | R2 |
| D3 | Banner = horizontal `FlatList` with `snapToInterval` and a peek; dots up to 7, then "n of m" | R3 |
| D4 | `GET /v1/family/events` over `app.my_family_events`, keyset on `(starts_at, id)` with microsecond cursors, limit 50 (max 100) | R4, contracts |
| D5 | Home loads pages until it has every today event and two after; Chat section reuses `useChatRooms` | R5 |
| D6 | Banner colours `accent`/`onAccent`; dots differ by shape; no new colour roles | R6 |
| D7 | Guardian `Scope.stack` makes event and team-schedule pages work inside Home and Schedule, and their "go to root" exits stay in that stack | R7 |
| D8 | Tab icons from 014's set, labels below, today's underline and 2× cap | R8 |
| D9 | Test moves as listed in R9; new `home` area in `e2e/selection/areas.ts` | R9 |

### Options considered for the riskiest choice (Manage gating)

| Option | Cost | Gives up |
|---|---|---|
| **Per-page gate via `screenLayout` (chosen)** | 1 layout file + a gate-picker; one test proves the prop reaches the Stack | relies on a navigator prop not yet used here |
| Gate wrapper in each admin route file | ~30 mechanical edits | easy to forget on a new admin page |
| Keep the stack-wide AdminGate; coaches' teams stay a separate tab | none | spec FR-010 and the five-tab bar |

## Project Structure

### Documentation (this feature)

```text
specs/015-home-tabs/
├── plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
└── tasks.md            # /speckit-tasks
```

### Source Code

```text
supabase/
├── migrations/20261210000074_74_family_events.sql        # app.my_family_events + grant
└── tests/database/101_family_events.sql
packages/contracts/src/api/schedules.ts                   # FamilyEvent, FamilyEventsQuery, FamilyEventsResponse
apps/api/src/
├── routes/family.ts                                       # GET /v1/family/events
├── db/queries/family.ts
└── app.ts                                                 # mount
apps/api/test/integration/family-events.test.ts           # areas: schedules, home
apps/mobile/src/
├── app/(tabs)/_layout.tsx                                 # five tabs, icons, visibility
├── app/index.tsx, onboarding/next.ts                      # land on Home
├── app/(tabs)/home/                                       # _layout, index, account/**, activity/**, chat/[teamId], kids/[childId]/teams/[teamId]/{schedule,events/[eventId]}
├── app/(tabs)/schedule/                                   # _layout, index, kids/… (as above)
├── app/(tabs)/admin/_layout.tsx, index.tsx, orgs.tsx, teams/**   # Manage
├── features/home/                                         # HomeScreen, Banner, NextUp, HomeChat, ScheduleList, useFamilyEvents, wording
├── features/schedules/{routes,scheduleApi,lostAccess}.ts  # Scope.stack
├── features/{notices/openNotice,push/handlers,coach/*,chat/*,admin/handleGone,…}  # moved paths, FR-002 table
└── api/keys.ts                                            # familyEvents
apps/mobile/test/screens/                                  # home, home-banner, schedule-list, tab-bar-015, manage-root, manage-gate, stack-sim cases
e2e/flows/                                                 # renamed tab ids; rewritten + new journeys (R9)
e2e/selection/areas.ts                                     # home area, moved paths
docs/adr/0021-tab-layout-and-route-folders.md
```

**Structure Decision**: the existing monorepo layout. New UI code goes in `apps/mobile/src/features/home`, the new read in `apps/api/src/routes/family.ts`.

## Lanes (for stage 5)

1. **DB + API** (one lane): migration, pgTAP, contracts schemas, route, integration test. Creates `specs/015-home-tabs/.lane-api-done` as its last step.
2. **Navigation** (one owner for `(tabs)/_layout.tsx`, every moved route file, `routes.ts`, `lostAccess.ts`, `openNotice.ts`, `push/handlers.ts`, the FR-002 landing places, the Manage layout and root, `areas.ts`, and all e2e flow renames). Most files are here, so it starts first.
3. **Home + Schedule screens** (`features/home/**`, `home/index.tsx`, `schedule/index.tsx`): builds against the fake API from stage 4, so it runs beside lane 1. It waits for lane 2's `home/_layout` and `schedule/_layout` (a marker file).
4. **Journeys** (new and rewritten flows): after lanes 2–3, run with `scripts/verify --flows`.

## Risks

- **`screenLayout` not forwarded by expo-router's Stack** → fallback per-file wrapper (R2). The first stage-4 test decides.
- **~100 flows with renamed tab ids** → one lane does the renames with one scripted pass and a grep that shows no old id is left. `e2e:validate` catches a missing id.
- **Event page in three stacks**: focus and "go to root" exits differ per stack. Stack-sim cases for each exit.
- **Banner gestures at the largest text**: cards get taller and the horizontal swipe must not fight the vertical scroll. Checked on the SE xxxl pass, which is a real-device need and stays a phone test (a11y tour).
- **The family read's cost** is unmeasured until stage 6.

## Complexity Tracking

None.
