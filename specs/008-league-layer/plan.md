# Implementation Plan: League layer, slice 008a: an org can stand alone

**Branch**: `008-league-layer` (from `main` at aa5c5b3) | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md) (approved 2026-12-04)

**Status**: Approved 2026-12-04

**Artifacts**:
- [research.md](research.md): facts F1–F10 read in the code, decisions R1–R10.
- [data-model.md](data-model.md): migrations 56–57, operator functions, audit and activity, API reads, tests.
- [contracts/api.md](contracts/api.md): changed schemas, the path of each new key to the screen, wording, operator CLI.
- [quickstart.md](quickstart.md): run and check locally.
- **ADR:** [0010](../../docs/adr/0010-scopes-and-admin-memberships.md) gets an amendment (R9): an org belongs to at most one league; only the operator changes it.

## Summary

- **The org's league becomes optional:** `app.organization.league_id` drops `not null`. Existing orgs keep theirs.
- **Six reads stop dropping standalone orgs** (F2): two SQL functions and the operator list switch to a left join; the API's Admin list, org page and invite lookup do the same and stop requiring a league name.
- **Contracts say "no league" as `null`**, never `""` (R6); the app renders nothing for it.
- **The operator gets three commands** (join, leave, move) over one function, `ops.set_org_league(org, from, to)`, which refuses a stale or empty change (R2). `org:create --league` becomes optional.
- **Each change is one audit entry (`org.league_changed`), one activity line and one notice (`org_league_changed`) per admin** (R4, R5).

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0.3, Node 22.23.5, SQL/PL/pgSQL on Postgres 17).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres. No new table. One column made nullable; 1 notice-kind label; 1 audit action; 2 new `ops` functions (`set_org_league`, `list_leagues`, the second added in stage 5); 5 re-created (`ops.create_org`, `ops.list_orgs`, `app.lookup_admin_invite`, `app.my_coached_teams`, and `app.notice_purpose`, found in stage 5). Migrations 56–57.

**Testing**:
- pgTAP: `010` and `059` changed, new `074_standalone_org.sql`;
- Vitest: contracts and domain unit tests; API integration (new `standalone-org.test.ts`, `operator-cli.test.ts` changed);
- jest-expo with the fake API;
- one Maestro flow written and validated statically, **not run** (simulator paused since 2026-12-01).

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo).

**Performance Goals**: no policy changes. A left join instead of an inner join on a primary key costs nothing measurable; no measurement planned.

**Constraints**: no role key in policies, the API or the app; no simulator or Maestro runs; release blockers 16–22 stay open.

**Scale/Scope**: 2 migrations; 4 contract fields plus 3 enum additions; about 5 API files, 4 app files, 1 domain file; no new screen.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | No policy changes. A standalone org's rows stay behind the same permission policies; league rows follow the org's current league per statement (F6). League co-membership still grants nothing. | pgTAP `074` over `seed_world()` + a standalone org; API `standalone-org.test.ts` |
| II. Data minimisation | Nothing new stored beyond the org's league (already stored). Notices carry names only, as `org_renamed`. | data-model §2.2 |
| IV. Append-only audit | One entry per create and per league change, with before and after; earlier entries untouched (FR-011). | pgTAP `059`, `010` action list |
| XI. Accessibility | Changed views only lose a line; focus and scroll unchanged (spec contract). | jest a11y checks on the three views |
| XIII. Mobile-first | The org admin's experience is the app's; only the operator uses the CLI, as in 002. | – |
| Additional constraints | MFA, consent and roles unchanged. | – |
| Roles stay abstract | Notices go through `notify_org_admins` (admin role by permission), no role key added. | `no-role-literals.sh`, pgTAP role-literal scan |

No violations. Nothing for Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/008-league-layer/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/2026120400005{6,7}_*.sql        # 56 enum+audit action; 57 nullable league, ops functions, left joins
supabase/tests/database/{010,059}_*.sql, 074_standalone_org.sql
packages/contracts/src/api/{admin,staff,notices}.ts (+ tests)
packages/domain/src/orgActivity.ts (+ tests)
apps/api/src/db/queries/{admin,coach}.ts, src/operator/{commands,cli}.ts (+ integration tests)
apps/mobile/src/app/(tabs)/admin/index.tsx, src/features/admin/OrgPage.tsx, src/app/admin-invite/accept.tsx
apps/mobile/src/features/notices/noticeText.ts (+ jest)
e2e/flows/admin-008-standalone-org.yaml, e2e/runner/plans-008.ts (written, validated, not run)
docs/adr/0010-scopes-and-admin-memberships.md (amendment)
```

**Structure Decision**: the existing monorepo layout. No new package or screen.

## Flows (app)

- **Admin list** (`admin/index.tsx`): `subtitle={o.league?.name}`; `ListItem` renders no second line for `undefined` (jest pins it).
- **Org page** (`OrgPage.tsx`): the `org-league` line renders only when `data.league` is not null; no placeholder.
- **Invite accept** (`accept.tsx`): the bracket appears only when `invite.leagueName` is not null.
- **Notices** (`noticeText.ts`): `org_league_changed` picks one of three sentences from `oldName`/`newName` presence.
- **Activity** (`@sm/domain`): `org.league_changed` picks the sentence from the `league` change's null side; org name from the caller.
- Navigation and focus: unchanged (spec contract). No screen closes or replaces itself, so no new stack-sim test.

## Implementation lanes (for stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **DB** | migrations 56–57; pgTAP `010`, `059`, `074`; helpers in `00001_helpers.sql` if needed | none |
| **Contracts + domain + API** | `packages/contracts/*`, `packages/domain/*`, `apps/api/src/**` (+ tests) | DB (integration tests) |
| **Mobile** | `apps/mobile/src/**` (+ jest), `e2e/flows/admin-008-*`, `e2e/runner/plans-008.ts` | contracts (shapes in contracts/api.md verbatim) |
| **Docs** | ADR 0010 amendment; `docs/release-blockers.md` at wrap-up | none |

Contracts land with the API that produces them (006 lesson). Mobile builds against the fake API with the shapes from contracts/api.md and starts when the contracts commit lands. The lanes are small enough that DB and Contracts+API may run as one implementer if parallelism buys little. Tests-first (stage 4) goes to the tester.

## Phone flows (written and validated, not run)

1. `admin-008-standalone-org`: a seeded standalone org's first-admin invite; the accept screen has no bracket; after the second sign-in step the org page shows no `org-league` element; Fall 2027 can be created.

It joins release blocker 18's unrun set at wrap-up. Existing flows that read HCYFL are unchanged.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Re-creating `lookup_admin_invite` / `my_coached_teams` from their latest bodies drops a later fix | Low / high | Copy from `pg_get_functiondef` after a fresh reset at migration 55; change only the join; review diffs old and new bodies |
| R2 | A read missed in F2 still inner-joins the league | Medium / medium | Stage 3 greps migrations and `apps/api/src` for `join app.league` and `league_id` again; `074` and the API test exercise every view named in the spec with a standalone org |
| R3 | A test pins `league` as non-null or `leagueName` as a string (contracts tests, fake API fixtures, jest snapshots) | Medium / low | Stage 3 greps tests for `league:`, `leagueName` and the three new names, and assigns each hit to its lane |
| R4 | Pinned lists (`010` notice kinds, audit actions, `ops` grants; contracts enum tests) go red in a lane that doesn't own them | Medium / low | Listed in data-model §5, owned by the DB lane and the Contracts+API lane |
| R5 | A league row read by an admin is cached in the app after the org leaves | Low / low | The league name comes with the org page, refetched on focus; nothing caches the league separately |

## Questions for the gate

None. The spec's decisions cover the choices; R2 (three named commands with an expected current league) is the only design choice beyond it, and it implements the spec's edge case.

## Complexity Tracking

None.
