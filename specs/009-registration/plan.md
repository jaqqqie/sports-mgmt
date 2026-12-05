# Implementation Plan: Registration (a parent signs a child up for an org's season)

**Branch**: `009-registration` (from `main` at 6b8b926) | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md) (approved 2026-12-05)

**Status**: Approved 2026-12-05 (plan gate: the six decisions taken as recommended).

**Artifacts**:
- [research.md](research.md): facts F1–F16 read in the code and the live database, decisions R1–R20.
- [data-model.md](data-model.md): migrations 61–63, tables, triggers, policies, commands, reads (with exact columns), audit, notices, personal data, the step-5b function list, pgTAP and the test world.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas, errors, `@sm/domain` functions, the path of each new key to the screen, wording.
- [quickstart.md](quickstart.md): run and check locally.
- **ADRs:** new [0016](../../docs/adr/0016-registration-links-and-sharing-child-data.md) (Proposed); amendments to [0015](../../docs/adr/0015-roles-and-permissions-as-data.md) and [0009](../../docs/adr/0009-consent-records.md), appended to those files marked "Proposed (009 plan gate)". All three take effect when 009 merges.

## Summary

- **Two tables.** `app.registration_window` (per season: open/closed, close date, the link code, version) and `app.season_registration` (season, org, child, grade, division or none, status, who registered and when, sharing-wording version, version). One active registration per child and season by a partial unique index plus a child-row lock (R1, R9).
- **Two permissions**, `registrations.read` and `registrations.manage` (admin area, MFA), held only by the org admin role through one `ops.define_role` call; the database refuses a role that holds them without `season_setup.read` (R7).
- **The org reads child and guardian data only through three column-limited definer reads** (FR-012's columns exactly); no policy on any child, adult or guardianship table changes. The birth date is read from `child_sensitive`, never copied (R5).
- **A shared link per season** (`{base}r#c=<22-char code>`), stored in plain text because it is meant to be re-shared, readable only by registration readers; a signed-in adult reaches the season only through a definer lookup by code that returns FR-022's public fields and their own children (R4).
- **Grade** is an enum on the registration (`pre_k`, `k`, `1`…`12`, `not_in_school`); recommendation and "Outside range" are one `@sm/domain` implementation used by API and app, computed from the division's current range (R2, R3).
- **Window state is computed** in America/Chicago (`org_today`); archiving stores a close; admin commands are version-checked (R8, R9).
- **Audit**: one entry per change through one new writer, carrying both `child_id` (child activity) and `organization_ids` (org activity). **Notices**: five guardian kinds through `app.notify_guardians`, purpose `guardian_notices` unchanged (R12–R14).
- **App**: a Registration card on the season page, Registrations and Registration views, the link page and register form in the Kids stack, a Seasons card on the child page (R17, R18).

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0, Node 22.23.5, SQL/PL/pgSQL on Postgres 17, Expo SDK 58 / RN 0.88).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres. Migrations 61–63. 2 new tables; 3 new enum types; 7 enum labels (2 `permission_key`, 5 `notice_kind`); 8 audit actions; 2 permission rows; 1 role changed (`role.changed`); 7 new commands, 6 new reads, 3 new internal helpers (`registration_state`, `write_registration_audit`, `enforce_registration_transition`); 6 functions re-created (`bump_version`, `notify`, `remove_division`, `delete_season`, `archive_season`, `assert_role_definitions`); 2 policies added, none changed.

**Testing**:
- pgTAP: 5 new files (`079`–`083`), changed `00001`, `010`, `024`, `030`, `032`, `037`, `039`, `064`, `065`, `072` (and whatever stage 3's pin grep adds); one add-on world `tests.seed_registrations()`.
- Vitest: contracts (links parse/build, schemas, pinned lists), domain (grade, age, school year, recommend/preselect/outside range for SC-003's four children, sharing wording pin, activity sentences); API integration (new `registrations-window`, `registrations-register`, `registrations-race`, `registrations-org`, `registrations-withdraw-remove`, `registrations-isolation`, `registrations-notices` `.test.ts`; changed `teams-division-remove`, `seasons-edit`, `seasons`, `role-as-data`, `office-staff-access`, whole-`SeasonDetail` assertions; unit `db-errors`, `push-message`).
- jest-expo with the fake API, including stack-sim tests (below).
- 4 Maestro flows written and validated statically, **not run** (simulator paused since 2026-12-01).

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo).

**Performance Goals**: none set by the spec beyond SC-001/SC-002 (phone timings, unrun). Unmeasured; measured in stage 6 (below).

**Constraints**: no role key outside migrations (`no-role-literals.sh`, `no-role-keys.test.ts`, pgTAP `037`); no simulator or Maestro runs; no notices to admins; no payments, documents or rosters; release blockers 16–24 stay open.

**Scale/Scope**: 3 migrations; 1 new contracts file + 6 changed; 1 new domain file + 2 changed; 1 new API route file + 1 query file, ~7 API files changed; 5 new mobile routes, ~12 mobile files changed.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | Both new tables have RLS with policies that call `authz.my_org_ids_with('registrations.read')` and (registrations only) `my_active_child_ids()`; no DML grant; writes only through `app.*` commands that start with `require_permission` or an active-guardian check. The guardian→org flow is not "access across organizations": the registration itself is the recorded, scoped grant (child × org × season, with who, when and the wording version), and the org's reads end when it ends (reads return active registrations only). Both tables join the matrix (3640 cells), and an add-on world covers ≥ 3 orgs (two in HCYFL, standalone Wimberley), guardians with a child in two orgs, an admin who is also a guardian, coaches, registrar, treasurer and a league admin (SC-004). | pgTAP `030`, `080`, `072`; API `registrations-isolation.test.ts` |
| II. Data minimisation and sensitivity split | New personal data: `grade` (purpose and readers in data-model §2.4, §6). The birth date stays in `child_sensitive` and is read by a definer function **because the spec names the need** (FR-012, US2-3: age on the as-of date); the list response drops it; the link page sends only `ageOnAsOf`. Guardian phone and email reach the org only through `registration_guardians_for_org` on the one-registration view. Coaches, registrar, treasurer and league admins read none of it. No new log fields; the code travels in bodies. | `083` (pinned result types), `080` (coach, registrar, treasurer rows), data-model §6 |
| IV. Append-only audit | Each of FR-020's changes writes exactly one `audit.entry` with before and after; no-ops write none; ended registrations stay as rows and in the trail (FR-018); a season with registrations can't be deleted (R11). No audit column added, no backfill. | `082`; API `registrations-*.test.ts` count entries |
| V. Guardians, equal access | Any active guardian registers or withdraws (FR-009); no managing-guardian check; admin or staff roles give no shortcut (the commands never read memberships on the guardian path). Every other guardian is notified; a removed guardian loses the view at once (`my_active_child_ids`). Settled by the user: the org sees every current guardian's contact once one guardian registers; the form names them before consent. | `081`, `082`, `080` (gus) |
| VII. Consent is data | The sharing wording is versioned (`registration.sharing.v1`), its text pinned to the version by a unit test, and the registration row records who agreed (`registered_by_adult_id`), when (`registered_at`) and which version (`sharing_wording_version`). Notices use the existing `guardian_notices` push consent; `app.dispatch_claim` still checks it at send (no change). ADR 0009 amendment records that sharing consent lives on the record it authorises. | domain `sharing.test.ts`; `079` (CHECK), `082` (purpose) |
| XI. Accessibility | Headings for card and group titles, focus per the navigation contract (below), ≥ 44 pt rows and buttons, tokens only, `Show all` and badges as text with labels. **Violation, justified:** the screen-reader pass is deferred to a new release blocker (25), because simulator runs are paused (user decision 2026-12-01). | jest a11y checks on every new view; stack-sim tests |
| XIII. Mobile-first | Every task (open, share, list, place, remove, register, withdraw) is on the phone; nothing needs the operator. **Violation, justified:** the phone proof (4 Maestro flows, SC-001/SC-002 timings) is written and validated statically, not run, deferred to release blocker 25 for the same pause. | 4 flows (unrun) |
| Additional constraints (admin MFA) | Both permissions are admin-area, so MFA by CHECK; commands check `mfa_fresh` through `require_permission`; reads go through `requirePermission`. | `032` |
| III, VI, VIII, IX, X, XII | Not touched: no documents, no messaging channel to minors, no payments ("Fees are paid … outside the app"), no new third party, no league rules, no background checks. | – |
| Roles stay abstract | Access by permission everywhere; the one role grant is data in a migration, as 38/51/59 do; giving another role these permissions later is one `ops.define_role` call (FR-010). | `039`, `no-role-literals.sh` |

Two deferrals (XI, XIII), both in release blocker 25. Nothing for Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/009-registration/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/20261205000061_61_enums_009.sql
supabase/migrations/20261205000062_62_registration_schema.sql
supabase/migrations/20261205000063_63_registration_commands.sql
supabase/tests/database/{00001_helpers,010,024,030,032,037,039,064,065,072}_*.sql
supabase/tests/database/{079_registration_invariants,080_registration_isolation,081_commands_registration,082_registration_audit_notices,083_registration_reads}.sql
packages/domain/src/{registration.ts (new),activity.ts,orgActivity.ts,index.ts} (+ tests)
packages/contracts/src/api/{registrations.ts (new),index.ts,seasons.ts,staff.ts,notices.ts,children.ts,admin.ts}, src/{errors.ts,links.ts} (+ tests)
apps/api/src/routes/{registrations.ts (new),seasons.ts,withConflict.ts,links.ts}, src/app.ts
apps/api/src/db/queries/{registrations.ts (new),seasons.ts,activity.ts,admin.ts,notices.ts}, src/db/errors.ts, src/links/aasa.ts
apps/api/test/integration/registrations-*.test.ts (new, 7), teams-division-remove, seasons-edit, seasons, role-as-data, office-staff-access .test.ts, _util.ts; test/unit/{db-errors,push-message}.test.ts
apps/mobile/app.config.ts (Android intent filter + /r)
apps/mobile/src/app/(tabs)/_layout.tsx (Kids tabPress marks leaving), (tabs)/kids/_layout.tsx, (tabs)/admin/_layout.tsx
apps/mobile/src/app/(tabs)/kids/sign-up/{index,[childId]}.tsx (new)
apps/mobile/src/app/(tabs)/kids/[childId]/index.tsx (Seasons card, confirmation banner)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/{registration.tsx,registrations/index.tsx,registrations/[registrationId].tsx} (new)
apps/mobile/src/features/registration/* (new: RegistrationCard, RegistrationSheet, RegistrationsList, RegistrationView, SignUpPage, RegisterForm, SeasonsCard, WithdrawDialog, hooks, api, wording)
apps/mobile/src/features/seasons/SeasonPage.tsx, features/teams/RemoveDivision.tsx, features/children/ActivityList.tsx, features/notices/noticeText.ts, features/admin/ActivityCard.tsx
apps/mobile/src/auth/pendingInvite.ts, src/onboarding/{captureInvite,next}.ts, src/app/+native-intent.tsx, src/api/keys.ts
apps/mobile/test/fake-api/{registrations.ts (new),seasons.ts,notices…,index.ts}, test/{fixtures,seasons-support}.ts
apps/mobile/test/screens/{registration-card,registration-sheet,registrations-list,registration-view,sign-up,register-form,child-seasons,registration-stack}.test.tsx (new); season-page, division-page, notice-detail, child-profile, child-activity, admin-activity .test.tsx
e2e/flows/reg-009-{us1-open-register,us2-place-move,us3-withdraw-close,nav-01-link-signed-out}.yaml, e2e/runner/{plans-009.ts (new),plans.ts}
docs/adr/0016-*.md (new), docs/adr/{0009,0015}-*.md (amendments), docs/release-blockers.md (wrap-up)
```

**Structure Decision**: the existing monorepo layout. No new package.

## Flows (app): navigation and focus per view

Every Back bar reads "Back" (`headerBackTitle`). Focus calls use `useFocusWhenReady` (open) and `useReturnFocus`/`rememberOpener` (return), as 004–008b.

| View (route) | Opened by tap | Returned to by Back | From a link / after sign-in |
|---|---|---|---|
| Season page (`admin/[orgId]/seasons/[seasonId]`), changed | unchanged (004). The Registration card's status `Text` holds a ref; the sheet's opener calls `rememberOpener(statusRef)` before `router.push`, so closing the sheet (Cancel, swipe, or success) focuses the status | unchanged | n/a |
| Open / change-close-date sheet (`…/[seasonId]/registration?mode=open\|close-date`), modal declared in `admin/_layout.tsx` | focus the sheet title | `useDiscardGuard(dirty)` with copy `Discard changes?` only when the date was changed; Cancel → `router.back()`; success → invalidate season detail, `router.back()` | n/a |
| Registrations (`…/[seasonId]/registrations`) | top; focus the season-name heading | native stack keeps scroll; the row that opened the registration view is the remembered opener and gets focus | n/a |
| Registration (`…/registrations/[registrationId]`) | focus the child-name heading | Back → Registrations at its scroll, focus on the row. **Remove**: `router.dismissTo({pathname: ".../registrations", params: {orgId, seasonId, focusGroup: <divisionId\|"none">}})` (Registrations is in the stack, so this pops to it); Registrations refetches and focuses the group heading named by `focusGroup`, then clears the param (`setParams`) | n/a (admins get no registration notices) |
| Lost access (any registrations view) | a 404 on load → `You no longer have access to registrations for <org>.` (`goneNotice`), then `router.dismissTo({pathname: "/(tabs)/admin/[orgId]", params: {orgId}})`; if the org page then 404s, 002's `handleOrgGone` takes over (Admin root or Kids) | | |
| Link page (`kids/sign-up?c=`) | n/a (opened only by a link) | Back (the header's Back bar, the spec's "Close") → Kids list; returning from **Add a child** (`kids/add` ends with `router.back()`) restores scroll and refetches on focus so the new child appears | signed in: `+native-intent` → `/kids/sign-up?c=<code>`; the Kids stack's `initialRouteName` puts the Kids list under it. Signed out: `usePendingInviteCapture` saves `{kind: "registration", token: code}`; after sign-in, profile and first-sign-in prompts, `finalRoute()` replaces into `/(tabs)/kids/sign-up?c=`; the page clears the pending entry once loaded. Top, focus the season heading |
| Register form (`kids/sign-up/[childId]?c=`) | focus the grade field | `useDiscardGuard(gradePicked)`; Back → link page, focus on that child's Register button (remembered opener) | n/a |
| After **Register** | `markSaved()`, then `router.dismissTo("/(tabs)/kids")` and `router.push({pathname: "/(tabs)/kids/[childId]", params: {childId, registered: registrationId}})`: stack `[kids, sign-up, form]` → `[kids, child]`. The child page shows the success banner (from its registrations query, matched by id), focuses it, and clears it on blur through local state (as built; the param stays in the route, so a remount of the page would show the banner again: accepted at review 2026-12-05) | Back from the child page → Kids list | n/a |
| Child page Seasons card (changed `kids/[childId]`) | unchanged | unchanged | unchanged |
| Withdraw confirm (`ConfirmDialog` on the child page, not a route) | focus the question | Cancel → focus the Withdraw button; confirm → refetch registrations and child activity, focus the Seasons heading | n/a |

Leaving controls:
- **Kids tab** from the link page or the form: the tab's re-press pops the Kids stack to its root. `(tabs)/_layout.tsx` adds `tabPress: markLeavingViaTab` for `kids` as it has for `admin`, so the form's discard guard lets it through without asking (spec: discarded without asking).
- **Admin tab** from Registrations or a registration → Admin root (002, unchanged).
- **A registration notice** in Activity → target `child` (computed by `toItem`) → the child page; Back to Activity at its scroll (`useOriginBack`, 001). A child I no longer see → target `none` (unchanged).

**Navigation-stack tests** (`test/screens/registration-stack.test.tsx`, `stack-sim.ts`):
1. `['/kids', '/kids/sign-up?c=X', '/kids/sign-up/<child>?c=X']` + Register → `['/kids', '/kids/<child>?registered=<id>']`; Back → `['/kids']`.
2. Same, with a child page already open under the link: `['/kids', '/kids/<other>', '/kids/sign-up?c=X', …]` → `['/kids', '/kids/<child>…']`.
3. Registrations → registration → Remove → `dismissTo` leaves `[…, '/admin/<org>/seasons/<s>/registrations?focusGroup=<d>']` (not a second Registrations on top).
4. Link page → Add a child → save → back on the link page (`['/kids', '/kids/sign-up?c=X']`).
5. Pending registration link + `finalRoute()` → `/(tabs)/kids/sign-up?c=X` (unit test on `next.ts` with an admin, a guardian and a registration entry).
6. Kids tab pressed on the form with a grade picked → no dialog, `['/kids']`.

## Implementation lanes (stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **DB** | migrations 61–63; every pgTAP file in data-model §8 (moved from `supabase/tests/pending-009/`), `00001_helpers.sql` | none |
| **Contracts + domain** | `packages/domain/src/registration.ts` and the two activity files; `packages/contracts/src/**` (**owns** `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS`, `SM_CODES`/`API_ERROR_CODES`, `links.ts`) | none; lands first, verbatim from contracts/api.md |
| **API** | `apps/api/src/**` (**owns** `app.ts` route table, `db/errors.ts`, `links/aasa.ts`, `routes/links.ts`), `apps/api/test/**`, `scripts/checks/no-role-literals.sh` if it needs a line | contracts commit; integration tests need the DB lane |
| **Mobile** | `apps/mobile/src/**` (**owns** the three `_layout.tsx` files and `app.config.ts`), `apps/mobile/test/**` | contracts commit |
| **E2E** | `e2e/flows/reg-009-*.yaml`, `e2e/runner/{plans-009,plans}.ts`, the stage-4 temporary test-id allowlist | mobile test ids (the allowlist shrinks as screens land) |
| **Docs** | ADR 0016 status and the 0009/0015 amendments after the gate; `docs/release-blockers.md` at wrap-up | plan approval |

Order: contracts + domain commit first; then DB, API, mobile and e2e in parallel. A contract shape change after that lands in the API lane with a `TEMPORARY` exclusion for the mobile consumer (feature skill stage 5).

### Tests-first (stage 4, tester in write mode)

- **pgTAP** → `supabase/tests/pending-009/`: `079`–`083` and a `helpers-009.sql` holding the `matrix_tables` rows, the matrix expectation rows and `tests.seed_registrations()`, to paste into `00001_helpers.sql`; plus the edits to `010`, `024`, `030`, `032`, `037`, `039`, `064`, `065`, `072` as patch notes in the same directory (those files can't be red before the migrations exist).
- **Vitest**: domain `registration.test.ts` (SC-003: Leo 3rd → 3rd–4th recommended and preselected; Sofia 5th → 5th; Mia 7th → none, "let org choose"; a pre-K child → same as Mia; Leo in 5th → `isOutsideRange` true; two-fit case → no preselect; school year; Feb 29 age), `sharing.test.ts` (wording pin), activity sentence tests; contracts `links.test.ts` (`/r` parse/build, bad code → unknown), schema tests, pinned-list tests; API integration files listed under Testing, each tagged with FR/SC ids, excluded from verify with a `TEMPORARY (stage 4 → 6)` mark until their modules land.
- **jest-expo**: the eight new screen tests and the stack-sim file above, with `fake-api/registrations.ts`.
- **E2E**: the four flows plus a temporary test-id allowlist for `e2e:validate`.

## Phone flows (written and validated, not run)

1. `reg-009-us1-open-register`: hal opens Fall 2027 with a close date, shares (share sheet asserted by id), then signs in as a guardian with the link: picks Leo, grade 3rd, sees 3rd–4th selected and the sharing lines, taps Register; lands on Leo's page with the banner focused; Seasons card shows Fall 2027. SC-001's tap count is asserted on screen.
2. `reg-009-us2-place-move`: admin opens See registrations, Needs a division first, opens Mia, places in 6th, then moves Leo; checks "Outside range" text.
3. `reg-009-us3-withdraw-close`: guardian withdraws before the start date; admin removes a registration (lands on Registrations, focus on the group); admin closes; the link page says closed.
4. `reg-009-nav-01-link-signed-out`: link opened signed out → sign in → the link page; Add a child → back to the link page.

All four join a new release blocker 25 with the screen-reader pass of the new views at wrap-up.

## Measurements (stage 6; nothing below is known yet)

| What | How | Why |
|---|---|---|
| `GET …/registrations` time and response size with 600 active registrations in one season (local stack, no other load) | seed through the commands in a scratch database, 20 requests, report median and max | the list has no paging (groups expand in place); if the median exceeds what the user accepts at the gate, add paging per group |
| pgTAP full-suite time before and after `seed_registrations` | `scripts/verify --quick` timing lines, compared with 008b's run | feature skill stage 3 step 2 (a new world) |
| The register race | `registrations-race.test.ts` fires two registrations for one child 50 times in parallel | proves exactly one 201 and one 409 each time |

**Measured 2026-12-05** (local stack, nothing else running tests; load 4.3–5.0 from outside work):
- `GET …/registrations` with 600 active registrations (20 with no division, 900 guardianships), made through the real commands: 20 sequential requests after 2 warm-ups, **median 23.1 ms, max 27.5 ms**, response 137,625 bytes uncompressed. `app.season_registration_rows` alone: 4.2 ms (warm). No paging needed.
- pgTAP full suite on a fresh reset: **58 files, 8,478 checks, 23 s** wallclock. 008b's suite time wasn't recorded, so no before/after comparison.
- The register race: 50 parallel pairs, exactly one 201 and one 409 each (`registrations-race.test.ts`, passing).
- Full `VERIFY_E2E=0 scripts/verify` (2026-12-05, load 3.2–3.6): all stages pass except one 5 s timeout in 007's `office-staff-remove.test.ts` (FR-014 test, untouched by 009), which passes alone 20/20 (slowest 3.4 s). Integration stage 726 s.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Re-creating 6 live functions drops a later fix | Low / high | copy from `pg_get_functiondef` after a reset at 60; diff old and new bodies in review |
| R2 | `bump_version`'s `else` (team columns) catches a new table | Certain if missed / high | explicit branches; `079` updates both tables and asserts the version |
| R3 | A guardian notice sets `organization_id` and opens the Admin tab for an admin-guardian | Medium / medium | `082` asserts `organization_id` null; API notice test with dana as recipient |
| R4 | A definer read returns a column beyond FR-012, or rows of ended registrations | Medium / high | `083` pins result types; `080` checks ended rows give nothing |
| R5 | Deadlock between register and archive/close | Low / medium | one lock order (research R9) written into every function's header comment; race test |
| R6 | Whole-`SeasonDetail` assertions across API and mobile tests go red in lanes that don't own them | High / low | stage 3's pin grep gives each to the API or mobile lane; `registration` is `null` for non-readers so most fixtures only add two nulls |
| R7 | The link in custom-scheme form doesn't open from SMS on some phones, and a parent without the app gets nothing | High / high for real use | out of 009 (spec: link format follows 001/002); release blocker 25 item and gate Q3 |
| R8 | `030`'s counts move for every persona (permission and role_permission rows) | Certain / low | DB lane owns `030` and the helper; expected values in data-model §8 |

## ADRs

- **New: 0016** "Registration links and sharing a child's data with an organization" (Proposed): per-season shareable link codes stored in plain text and readable only by registration readers, in contrast to hashed single-use invite tokens; guardian-side access by a definer lookup by code; org reads of child and guardian data only through column-limited definer reads over active registrations; the registration as the recorded, scoped grant. File: `docs/adr/0016-registration-links-and-sharing-child-data.md`.
- **Amendment to 0015** (appended, Proposed): `registrations.read`/`registrations.manage`; only the org admin role holds them in 009; `assert_role_definitions` requires `registrations.read` for `.manage` and `season_setup.read` for either.
- **Amendment to 0009** (appended, Proposed): consent to share a child's data with an org is recorded on the registration row (who, when, wording version), not in `consent_event`; wording versions `registration.sharing.vN` are pinned by a test.

## Questions for the gate

1. **Org name in wording.** The spec writes "the Chargers" ("let the Chargers choose", "Fees are paid to the Chargers"); the app has only the full name. Recommended: the full name everywhere ("Not sure: let Boerne Youth Chargers choose"). Alternative: a short-name field on the org (operator-set), a separate change.
2. **How long the org reads a past season's families.** Active registrations stay active after the season ends, so the org keeps reading the child's birth date and the guardians' phone and email indefinitely. Recommended: accept for 009 (no past seasons exist yet) and add a release-blocker item to decide retention or an end-of-season cut-off before real families. Alternative: reads stop N days after the season's end date (a small change to the three reads now).
3. **The link outside the app.** Shared by text, the custom-scheme link isn't tappable in some messaging apps, and a parent without the app reaches nothing (`/r` is a plain 404 page, like `/i` and `/a`). Recommended: release blocker 25 item: before real families, links use the https form (blocker 1) and `/r` serves a short "get the app" page with no season details. Also: Android's intent filter already lacks `/a` (found while planning); recommended: fix it in this branch next to `/r` (one line).
4. **Archive closes registration for good.** Recommended (research R8): archiving stores "closed"; restoring the season leaves it closed until an admin opens it. Alternative: purely computed, so a restored season reopens with its old link.
5. **A season with registrations can't be deleted** (`season_has_registrations`, "Archive it instead"), even when all are withdrawn or removed. Recommended, so the records later slices hang from never cascade away.
6. **The admin's name in the audit row.** Guardians see "Boerne Youth Chargers placed Mia in 6th" in the app; the audit row they can read under RLS still holds the admin's name. Recommended: accept (residual, research R12); the alternative is a column or a second entry, which FR-020's "exactly one entry" rules out.

## Complexity Tracking

None.
