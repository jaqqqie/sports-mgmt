# Tasks: Sign-in and family profiles

**Input**: `specs/001-family-profiles/` — spec.md, plan.md, research.md, data-model.md, contracts/ (api, links, push, theme-tokens), quickstart.md
**Prerequisites**: plan approved 2026-11-29; machine setup from quickstart.md §1 (pnpm via corepack, Docker running, Maestro) before Phase 2 DB/e2e work.

**Tests**: required (constitution: tests first, tagged with requirement IDs). Stage 4 (`tester`, write mode) authors every task marked **(tests-first)**; they must fail for the right reason before the matching implementation tasks start.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel with other [P] tasks in the same phase (different files, no unfinished dependency)
- **[USn]**: user story from spec.md (US1 sign in + add child, US2 invite, US3 remove/hand off)
- Paths are from the repo root. Plan task IDs (T00, S1, T10…) are given in brackets for traceability.

## Single owners for shared files (no two lanes edit these)

| File(s) | Owner task |
|---|---|
| root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `biome.json`, `tsconfig.base.json`, `scripts/verify` | T001–T004 |
| `supabase/config.jsonc`, `supabase/migrations/*_01…_09_*.sql` | T020 |
| `supabase/migrations/*_10_commands_core.sql` | T024 |
| `supabase/migrations/*_11_commands_invites.sql` | T052 |
| `supabase/migrations/*_12_commands_guardians.sql` | T062 |
| `supabase/tests/database/00001_helpers.sql`, `030_isolation_matrix.sql` (the persona matrix; every new table needs a row — `010` fails otherwise) | T021 |
| `apps/api/src/app.ts` (router mounting) | T028 |
| `apps/mobile/src/app/_layout.tsx`, `src/app/(tabs)/_layout.tsx` | T031 |
| `apps/mobile/test/fake-api/index.ts` (each story adds its own `fake-api/<area>.ts`) | T032 |
| `e2e/runner/*` | T035 |
| `specs/001-family-profiles/tasks.md` | orchestrator only |

---

## Phase 1: Setup (one agent, sequential) [plan T00]

**Gate**: `scripts/verify --quick` green without Docker, and `scripts/verify --fast` on a `.tsx` file runs Biome + ESLint.

- [x] T001 Create the pnpm workspace root: `package.json` (private, `packageManager: "pnpm@12.23.0"`, engines per plan, `supabase ^3.4.0` devDependency), `pnpm-workspace.yaml` (apps/*, packages/*, e2e, supabase; `nodeLinker: hoisted`), `turbo.json` (tasks build, typecheck, lint, test:unit, test:integration, e2e:ios with inputs per plan §Project Structure), `biome.json`, `tsconfig.base.json` (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes)
- [x] T002 Create empty packages with `typecheck` and `test:unit` scripts: `packages/contracts`, `packages/domain`, `packages/theme`, `packages/eslint-plugin-local` (names `@sm/*`), and `e2e/package.json` (`@sm/e2e`, depends on `@sm/mobile`, `@sm/api`; `supabase/` hashed via `e2e:ios` inputs)
- [x] T003 Create `apps/api` (Hono 4 on Node 22, `@sm/api`) with only `src/index.ts`, `src/app.ts` factory and `GET /healthz` (`src/routes/health.ts`), `apps/api/.env.example` per plan §Configuration
- [x] T004 Create `apps/mobile` from the Expo SDK 58 default template (`@sm/mobile`), pruned to one screen; `app.config.ts` with placeholder identifiers (`com.example.sportsmgmt`, scheme `sportsmgmt`, `links.example.invalid`, plan D1), `ios.supportsTablet: true`, `APP_VARIANT`; `apps/mobile/.env.example`; `apps/mobile/eslint.config.mjs` (parser + react-hooks; local plugin wired later in T013)
- [x] T005 Run `pnpm exec supabase init`; set `supabase/config.jsonc` per research R3/R4/R15 (`[api] schemas = []`, email OTP length 6 and expiry 600 s, `max_frequency` 60 s, `[auth.sessions] inactivity_timeout = "720h"`, magic-link template path); add `supabase/templates/magic_link.html` (one email with code and link, token in the URL fragment per contracts/links.md)
- [x] T006 Write `scripts/checks/sql-static.sh` and `scripts/checks/no-secrets-in-mobile.sh` per plan §Project Structure; confirm `scripts/verify` (already applied) runs `--fast`, `--quick` and full in the scaffolded workspace; remove its pre-scaffold clause only if it no longer triggers (it keys on `package.json`, so it goes inert by itself)
- [x] T007 Check the CLAUDE.md Stack section against what was actually scaffolded (commands, package names, port 8787) and fix any drift

---

## Phase 2: Foundational (blocks every story)

### Spikes (parallel, timeboxed 1 day each; each updates research.md, turning UNVERIFIED into verified or changed) [plan S1–S4]

- [x] T008 [P] Spike S1 auth and links: one email carrying code + link; `verifyOtp` with token hash on RN; local ES256 signing key + JWKS; `session_id` claim; `auth.sessions` columns used by `authz.current_adult_id()`; `[api] schemas = []`; `+native-intent` receives the fragment; `supabase status -o env` names; the `supabase start -x` list. Record in `specs/001-family-profiles/research.md` and a throwaway dir in the scratchpad (not committed)
- [x] T009 [P] Spike S2 e2e harness: Release simulator build time (measured); Maestro on iOS 26.5; Mailpit API; `xcrun simctl pbpaste` after share-sheet Copy; `simctl ui` appearance/content_size; biometric match/nomatch; `simctl push` reaching expo-notifications; personal-team device build for VoiceOver (plan D4); Maestro and an Android Gradle build on JDK 21 (and whether 25 works). Record in research.md
- [x] T010 [P] Spike S3 navigation and lock on SDK 58: tab re-press pop-to-root and scroll-to-top, prevent-remove for discard confirmation, `setAccessibilityFocus` timing, privacy cover captured in the app-switcher snapshot. Record in research.md
- [x] T011 [P] Spike S4 lint performance: ESLint per-file time on a mobile `.tsx` against the ~2 s `--fast` budget; fallback per plan R7 if over. Record in research.md

### Shared packages (parallel) [plan T12–T15]

- [x] T012 [P] `packages/contracts`: zod schemas for every route in contracts/api.md (`src/api/*.ts`), `src/links.ts` (`parseIncomingUrl`, internal routes per contracts/links.md), `src/push.ts` (strict payload `{v:1, noticeId}`, constant title/body), `src/errors.ts` (SM001–SM015 codes); tests in `packages/contracts/test/*.test.ts` incl. link parsing cases
- [x] T013 [P] `packages/eslint-plugin-local`: rules for colour literals, literal style values (colour, font, size, spacing, radius, width/minWidth/maxWidth), raw RN `Text`/`TextInput`/`Pressable`/`Touchable*` outside `apps/mobile/src/ui/`, `allowFontScaling={false}`; RuleTester tests in `packages/eslint-plugin-local/test/`; wire into `apps/mobile/eslint.config.mjs`
- [x] T014 [P] `packages/theme`: light and dark token sets per contracts/theme-tokens.md (direction A values, provisional), incl. `layout.maxContentWidth` / `tabletMinWidth`, `themeFor`, `withAccent`; `packages/theme/test/contrast.test.ts` (all declared pairs, both themes, WCAG ratios)
- [x] T015 [P] `packages/domain`: `src/dob.ts` (past date, under 19; leap day and today boundaries), `src/phone.ts` (E.164 via libphonenumber-js, default US), `src/relationship.ts` (FR-015 list + creator's optional relationship, FR-033), `src/activity.ts` (plain-language activity strings; DOB values never rendered, FR-027); tests in `packages/domain/test/`

### Database foundation [plan T10, T11, part of T20]

- [x] T016 [P] (tests-first) Vendor Basejump test helpers 0.0.6 to `supabase/tests/database/00000_supabase_test_helpers.sql` (MIT notice kept): drop the first two lines (`\echo … \quit`) and append `select plan(1); select has_function('tests','authenticate_as',array['text']); select * from finish();` or pg_prove fails with "No plan found" (spike S1)
- [x] T017 (tests-first) `supabase/tests/database/010_catalog_guards.sql`: RLS on every `app`/`audit` table; no DML grants to anon/authenticated/service_role; `api_service` only on dispatcher tables; views `security_invoker`; SECURITY DEFINER functions have `search_path=''`; `has_column` guards on `auth.sessions`; `public` has no tables; `pg_graphql` absent; every `app`/`audit` table has a row in `tests.matrix`
- [x] T018 (tests-first) `supabase/tests/database/020_invariants.sql`: one managing guardian (direct owner inserts fail at commit); limit 8 incl. expired invite not counted; invite state machine; DOB future / 19+ / boundaries; audit coverage trigger
- [x] T019 (tests-first) `supabase/tests/database/040_audit.sql`: each command writes exactly one `audit.entry` (+ `entry_sensitive` exactly when DOB/phone/contact changed); DOB values never in `audit.entry`; UPDATE/DELETE/TRUNCATE denied (42501 for app roles, SM014 for owner)
- [x] T020 Migrations 1–9 per data-model.md §8 in `supabase/migrations/` (`…_01_schemas_roles.sql` … `…_09_invariants.sql`) and `supabase/seed-roles.sql` (local `api_service` password set by the harness, not committed values) — makes T017–T018 structure tests pass
- [x] T021 (tests-first) `supabase/tests/database/00001_helpers.sql` (`tests.authenticate_as_adult`, `tests.revoke_session`, `tests.seed_households()` with Household 1 split: Alice/Bob/Gus/C1/C2; Household 2: Dana/Evan/Fay/C3; outsiders Olga, Nina, anon, revoked-session Alice) and `030_isolation_matrix.sql` (persona × table × SELECT/INSERT/UPDATE/DELETE, SC-004). This is the one shared DB test world; every later pgTAP file reuses `tests.seed_households()` rather than building its own
- [x] T022 (tests-first) `supabase/tests/database/053_commands_push.sql` and `060_consent.sql`: push registration commands; consent_event append-only; `dispatch_claim` marks rows without consent `skipped_no_consent`
- [x] T023 (tests-first) `supabase/tests/database/050_commands_child.sql` scaffold shared by stories: `app.notify` recipients and audiences per data-model §3.13 (story-specific cases are added in T040, T050, T063)
- [x] T024 Migration (follow data-model §7b; `00001_helpers.sql` grants `api_service` to `postgres` with `set true` for tests, since local `postgres` isn't a superuser) `supabase/migrations/…_10_commands_core.sql`: `app.notify`, profile commands (create profile, update me, age-declined marker), child commands (create child with creator's optional relationship, update child incl. DOB in `child_sensitive`), push registration and consent commands, read functions used by Kids/child detail/activity/notices; grants per data-model §6.2 — makes T019, T021–T023 pass

### API core [plan T21]

- [x] T025 [P] (tests-first) API unit tests in `apps/api/test/unit/`: JWT verify (good, expired, wrong issuer, missing session_id), SQLSTATE → HTTP mapping, config validation (missing var named, value never printed; HS256 refused in production), rate limiter, log redaction (personal data absent from captured pino output, FR-029)
- [x] T026 `apps/api/src/config.ts`, `src/auth/verify-jwt.ts` (jose + JWKS), `src/db/{pool.ts,as-user.ts,errors.ts}` (BEGIN; set role/claims/request_id; COMMIT), `src/middleware/{request-id,auth,profile-gate,rate-limit,errors,logging}.ts` — makes T025 pass
- [x] T027 `apps/api/src/admin/auth-admin.ts` (the only user of `SUPABASE_SECRET_KEY`: delete auth user) and `src/links/{aasa.ts,assetlinks.ts}` with placeholder identifiers. The computer fallback page is NOT built in this slice (plan D1, spec Out of Scope); a browser request to a link path gets a plain 404 with no token echo
- [x] T028 `apps/api/src/app.ts`: mount every router from contracts/api.md as empty files that story tasks fill (`src/routes/{me,children,activity,invites,guardians,notices,push-registrations,links}.ts`); integration test world `apps/api/test/integration/setup.ts` (boots the app in-process against the local stack, `PUSH_SENDER=fake`, personas with real sessions via admin `generateLink({type:'magiclink'})` + `verifyOtp({token_hash, type:'email'})`: sends no email and isn't subject to the 60 s per-address limit (spike S1)) — one global setup for all integration files; JWKS URL is `API_URL + '/auth/v1/.well-known/jwks.json'`, issuer `API_URL + '/auth/v1'`
- [x] T029 [P] (tests-first) `apps/api/test/unit/push-message.test.ts` (payload has no personal data, strict schema) and `apps/api/test/integration/push-dispatcher.test.ts` (no send without consent; opt-out then new notice → `skipped_no_consent`; receipts; dead tokens removed)
- [x] T030 `apps/api/src/push/{build-message.ts,expo-sender.ts,fake-sender.ts,dispatcher.ts}` (loop inside the API, `skip locked` claims, consent checked at send time, ADR 0008/0009) and `src/routes/push-registrations.ts` (PUT/DELETE per contracts/api.md) — makes T029 pass [plan T31]

### Mobile foundation [plan T22, part of T33/T34]

- [x] T031 `apps/mobile/src/app/_layout.tsx` (ThemeProvider, QueryClient with `networkMode: 'online'`, focusManager on AppState, LockGate slot) and `src/app/(tabs)/_layout.tsx` (Kids, Activity, Account tabs, each its own Stack; current-tab press pops to root and scrolls to top per spike T010)
- [x] T032 `apps/mobile/src/ui/` primitives (Screen with `layout.maxContentWidth` centring, Text, Button, TextField, ListRow, Sheet, Banner, Avatar; labels required props; minTapTarget), `src/a11y/{focus.ts,announce.ts}`, `src/api/client.ts` (typed over `@sm/contracts`, error mapping, 404 → remove child from cache + announce), `test/a11y.ts` (`expectAccessible()`), `test/render.tsx` (light/dark × phone/iPad widths), `test/fake-api/index.ts` (contract-typed fake; areas register handlers); add the `local/pressable-needs-label` rule (contracts/theme-tokens.md) with RuleTester tests to `packages/eslint-plugin-local` and wire it for `src/ui/**`; replace the scaffold `src/app/index.tsx` raw `Text` (remove its TEMPORARY eslint-disable)
- [x] T033 [P] (tests-first) `apps/mobile/test/ui/*.test.tsx` primitives: labels, tap targets, Dynamic Type (no `allowFontScaling={false}`), Screen centring at iPad width, offline Banner
- [x] T034 `apps/mobile/src/auth/{supabase.ts,secure-storage.ts,session.ts}` (auth-only supabase-js client; SecureStore adapter with chunking over 2,000 bytes; first-launch keychain clear; `lastActiveAt` 30-day local sign-out; sign out local/global) and `src/app/+native-intent.tsx` mapping via `@sm/contracts` `parseIncomingUrl`; tests in `apps/mobile/test/auth/*.test.ts`
- [x] T035 `e2e/runner/{run.ts,build-ios.sh,mailpit.ts,harness.ts}` per plan §Maestro (DB reset, API with fake push, boot iPhone 15 + iPhone SE 3rd gen, Mailpit code/link reads via `MAILPIT_URL` `GET /api/v1/messages` (newest first, match `To[].Address`) then `GET /api/v1/message/{ID}` (`HTML`/`Text`); a unique email per UI sign-in (`max_frequency` 60 s is per address); code and link are one single-use token, so a flow uses one or the other (spike S1); `simctl pbpaste`, other actors via API), `turbo` task `e2e:ios` — informed by spike T009

**Checkpoint**: `scripts/verify --quick` green; with Docker, `pnpm exec supabase test db` passes 010/020/030/040/053/060.

---

## Phase 3: User Story 1 — Sign in on the phone and add my child (P1) 🎯 MVP

**Goal**: a new user signs in by code or magic link, completes their profile with the 18+ confirmation, can turn on biometric unlock, and adds a child, becoming managing guardian.

**Independent Test**: on an iPhone-sized simulator, sign in, complete profile, add a child, background > 5 min (or restart), unlock with simulated Face ID, see the child (spec US1).

### Tests (tests-first)

- [x] T036 [P] [US1] Maestro flows `e2e/flows/us1-01-signin-code.yaml`, `us1-02-magic-link.yaml`, `us1-03-biometric-lock.yaml`, `us1-04-biometric-fallback.yaml`, `us1-05-add-child.yaml`, `us1-06-dob-invalid.yaml`, `us1-07-age-gate.yaml` (tagged `[US1-n]`)
- [x] T037 [P] [US1] API integration `apps/api/test/integration/me.test.ts` (GET /v1/me, POST /v1/me/profile, PATCH /v1/me, POST /v1/me/age-declined deletes the auth user, FR-006/SI-9) and `children-create.test.ts` (POST /v1/children incl. 422 DOB, creator's relationship optional FR-033; GET /v1/children)
- [x] T038 [P] [US1] Mobile unit `apps/mobile/test/lock/machine.test.ts` (all transitions; 299,999 vs 300,001 ms; clock moved back; 3 failures; unavailable codes → fallback)
- [x] T039 [P] [US1] Mobile screen tests `apps/mobile/test/screens/{sign-in,code,profile-setup,biometric-offer,notifications-prompt,kids,add-child}.test.tsx`: initial focus per the navigation contract, `expectAccessible()` light/dark, error states (wrong/expired code, 429), age gate, DOB refusal, discard confirmation
- [x] T040 [US1] Add US1 cases to `supabase/tests/database/050_commands_child.sql`: create child → creator managing, `child_sensitive` row, audit entry; profile creation audited

### Implementation

- [x] T041 [P] [US1] `apps/api/src/routes/me.ts` and `src/db/queries/me.ts` (incl. age-declined → `auth-admin` delete) and the abandoned-sign-up daily sweep loop `apps/api/src/admin/sweep.ts` [plan T32]
- [x] T042 [P] [US1] `apps/api/src/routes/children.ts` (GET list, POST create, GET detail with `can.*` and `limits`, PATCH) and `src/db/queries/children.ts`; guardian `relationship` is nullable (FR-033; `@sm/contracts` `GuardianView.relationship: Relationship | null`), the client renders null as "Guardian"
- [x] T043 [P] [US1] Mobile sign-in screens `apps/mobile/src/app/(auth)/{sign-in.tsx,code.tsx,confirm.tsx}` (one-time-code autofill, resend after 60 s, magic-link handler `auth/confirm`) and `src/app/(onboarding)/{profile.tsx,under-18.tsx}`
- [x] T044 [P] [US1] Mobile lock `apps/mobile/src/lock/{machine.ts,LockGate.tsx,LockScreen.tsx,PrivacyCover.tsx}`, `src/app/(onboarding)/biometric-offer.tsx`, `expo-local-authentication` plugin config — makes T038 pass
- [x] T045 [P] [US1] Notifications pre-prompt `apps/mobile/src/app/(onboarding)/notifications.tsx` + `src/push/{registration.ts,handlers.ts}` (consent record via PUT /v1/push-registrations, FR-034)
- [x] T046 [US1] Kids tab `apps/mobile/src/app/(tabs)/kids/{index.tsx,add.tsx}` with `apps/mobile/test/fake-api/kids.ts` — makes T039 kids/add-child pass
- [x] T047 [US1] Make US1 Maestro flows (T036) green on both iPhone simulators

**Checkpoint**: US1 independent test passes; one parent can keep a child's record on the phone.

---

## Phase 4: User Story 2 — Invite the child's other guardian (P1)

**Goal**: the managing guardian invites by share sheet; the invitee accepts on their own login; the managing guardian confirms; all guardians then have equal access and see each other's edits.

**Independent Test**: A invites B for child C; B accepts on a second simulator; A confirms; B sees and edits C; A sees B's edit; both appear in C's guardian list (spec US2).

### Tests (tests-first)

- [x] T048 [P] [US2] Maestro flows `e2e/flows/us2-01-invite-share.yaml` … `us2-10-non-managing.yaml` (US2-1 … US2-10, incl. `us2-08-share-again.yaml`) and `edge-limit.yaml`, `edge-already-guardian.yaml`
- [x] T049 [P] [US2] API integration `apps/api/test/integration/invites.test.ts` (create, reshare rotates token, revoke, lookup per state incl. expiry by moving `expires_at`, accept, decline, acceptance, confirm, reject; FR-017 reveals only inviter first name, child first name, relationship) and `children-coedit.test.ts` (PATCH by either guardian, activity shows who/when, DOB change shown as changed only)
- [x] T050 [P] [US2] `supabase/tests/database/051_commands_invites.sql` (every invite command × persona, SM codes, notices incl. `invite_revoked` SI-4 and `possible_duplicate_child` after confirmation SI-5, outbox rows; `params` never contain denied keys)
- [x] T051 [P] [US2] Mobile screen tests `apps/mobile/test/screens/{child-profile,edit-child,child-activity,invite,accept-invite,confirm-acceptance}.test.tsx` (managing vs non-managing controls US2-10, limit message, initial focus, Share again, waiting state)

### Implementation

- [x] T052 [US2] Migration `supabase/migrations/…_11_commands_invites.sql`: create/reshare/revoke/lookup/accept/decline/acceptance/confirm/reject per data-model §5.5 and §6.2, token hash only stored — makes T050 pass
- [x] T053 [P] [US2] `apps/api/src/routes/invites.ts`, `src/db/queries/invites.ts` (32-byte random token, base64url, sha256 stored) and `src/routes/activity.ts` (cursor pagination) — makes T049 pass
- [x] T054 [P] [US2] Child profile and edit: `apps/mobile/src/app/(tabs)/kids/[childId]/{index.tsx,edit.tsx,activity.tsx}` (details, guardians, open invites, activity section latest 5 + See all) with `test/fake-api/children.ts`
- [x] T055 [P] [US2] Invite screens: `apps/mobile/src/app/(tabs)/kids/[childId]/invite.tsx` (form → `Share.share`, Share again, Revoke), `src/app/invite/accept.tsx` (from link; pending invite survives sign-in via `src/auth/pendingInvite.ts`), `src/app/(tabs)/kids/[childId]/confirm/[inviteId].tsx` with `test/fake-api/invites.ts`
- [x] T056 [US2] Make US2 Maestro flows (T048) green; run the two-simulator independent test manually and record it in `specs/001-family-profiles/verification/us2-two-device.md`

**Checkpoint**: US1 + US2 work together; the founders' main ask is usable.

---

## Phase 5: User Story 3 — Remove a guardian or hand off the managing role (P2)

**Goal**: the managing guardian removes guardians and hands off; others can leave; access ends at once; everyone affected is told.

**Independent Test**: A (managing) and B guard C. A removes B: B loses access at once and sees a notice. Separately A hands off to B: B gets the controls, A keeps access without them (spec US3).

### Tests (tests-first)

- [x] T057 [P] [US3] Maestro flows `e2e/flows/us3-01-remove.yaml` … `us3-05-managing-leave.yaml` and `edge-signout-everywhere.yaml`
- [x] T058 [P] [US3] API integration `apps/api/test/integration/guardians.test.ts` (remove, leave incl. 409 managing and 409 last_guardian, hand-off; Bob as non-managing gets 403 on remove/hand-off/invite/confirm, US3-7) and `access-after-removal.test.ts` (SC-003: every child-scoped route 404, lists exclude the child; sign-out-everywhere → 401 from another session)
- [x] T059 [P] [US3] `supabase/tests/database/052_commands_guardians.sql` (remove/leave/hand-off × persona, SM codes, notices to removed guardian persist)
- [x] T060 [P] [US3] API integration `apps/api/test/integration/sc005-events.test.ts`: table-driven over every FR-024 event (from US1–US3) → exactly one audit entry and exactly the expected notices and fake pushes
- [x] T061 [P] [US3] Mobile screen tests `apps/mobile/test/screens/{remove-sheet,handoff-sheet,leave,activity,notice-detail,account,edit-profile}.test.tsx` (404 handling announces loss of access; notice target routing; notifications switch records opt-out)

### Implementation

- [x] T062 [US3] Migration `supabase/migrations/…_12_commands_guardians.sql`: remove, leave, hand-off per data-model §5.1–5.3 — makes T059 pass
- [x] T063 [US3] Add removal/hand-off cases to `supabase/tests/database/050_commands_child.sql` notify checks if T059 does not already cover them (else mark not needed)
- [x] T064 [P] [US3] `apps/api/src/routes/guardians.ts` and `src/db/queries/guardians.ts` — makes T058 pass
- [x] T065 [P] [US3] `apps/api/src/routes/notices.ts` (list, detail with `target` computed now, read) — with T064 makes T060 pass
- [x] T066 [P] [US3] Mobile remove / hand-off / leave sheets in `apps/mobile/src/app/(tabs)/kids/[childId]/` (`remove.tsx`, `hand-off.tsx`, leave action in `index.tsx` is owned by T054 — coordinate by adding a `LeaveAction` component in `src/features/guardians/LeaveAction.tsx` that T054's screen imports)
- [x] T067 [P] [US3] Activity and Account tabs: `apps/mobile/src/app/(tabs)/activity/{index.tsx,[noticeId].tsx}`, `src/app/(tabs)/account/{index.tsx,edit.tsx}` (edit profile, biometric toggle, "Notifications on this phone", sign out, sign out everywhere) with `test/fake-api/{notices,account}.ts` [plan T42]
- [x] T068 [US3] Make US3 Maestro flows (T057) green

**Checkpoint**: all three stories work; full guardian lifecycle on the phone.

---

## Phase 6: Polish and cross-cutting

- [x] T069 Maestro accessibility smoke `e2e/flows/a11y-*.yaml` in dark mode and at the largest content size, plus one smoke flow on an iPad simulator (iPad readiness); time recorded in `specs/001-family-profiles/verification/timings.md`
- [x] T070 DEFERRED by the user 2026-11-30 to before the first release (spec.md Out of Scope / Follow-ups). Recorded accessibility pass `specs/001-family-profiles/verification/a11y-pass.md`: Accessibility Inspector per screen, VoiceOver on a physical iPhone (personal-team build, plan D4), TalkBack on an API 34 Play emulator — per-screen checklist (labels, focus order, focus contract, Dynamic Type max, contrast both themes, tap targets) [plan T51]
- [x] T071 Stopwatch SC-001 / SC-002 runs on the simulator, recorded in `verification/timings.md`; first green full `scripts/verify` time recorded there too
- [x] T072 Run quickstart.md end to end from a clean clone and fix any step that's wrong
- [x] T073 Docs: ADRs 0001–0009 match what was built (amend any that drifted, with the user told); CLAUDE.md Stack text checked again [plan T52; ADRs already Accepted 2026-11-29]

---

## Dependencies and execution order

- **Phase 1** → everything.
- **Phase 2**: spikes T008–T011 and packages T012–T015 run in parallel right after Phase 1. DB chain: T016–T019 (tests) and T020 → T021–T023 → T024. API: T025 → T026 → T027/T028 → T029 → T030 (T026 needs T012 and spike T008). Mobile: T031/T032 need T013/T014/T012; T034 needs T008; T035 needs T009.
- **US1 (Phase 3)** needs Phase 2. **US2** needs US1's child routes and screens (T042, T046) for the child profile. **US3** needs US2's child profile (T054) and invites (to create the second guardian in tests via the harness).
- Within each story: tests-first tasks (stage 4) → DB migration → API routes ∥ mobile screens (screens use the fake API, so they don't wait for routes) → Maestro green.
- Migrations are numbered and each has one owner, so DB work across stories is sequential: T020 → T024 → T052 → T062.

### Parallel opportunities

- Phase 2 start: {T008, T009, T010, T011, T012, T013, T014, T015, T016}.
- US1: {T041, T042, T043, T044, T045} after T040; T046 after T032.
- US2: {T053, T054, T055} after T052.
- US3: {T064, T065, T066, T067} after T062.

### Example: launching US2 implementation lanes together

```text
Lane A (API):    T053  apps/api/src/routes/{invites,activity}.ts, src/db/queries/invites.ts
Lane B (mobile): T054  apps/mobile/src/app/(tabs)/kids/[childId]/{index,edit,activity}.tsx
Lane C (mobile): T055  apps/mobile/src/app/(tabs)/kids/[childId]/invite.tsx, src/app/invite/accept.tsx, confirm/[inviteId].tsx
```

## Implementation strategy

1. **MVP = Phase 1 + Phase 2 + US1**: proves the whole stack (sign-in, RLS, audit, push consent, theme tokens, e2e) on the smallest surface. Stop and check the spikes' findings against the plan here.
2. **+ US2**: delivers the founders' main ask.
3. **+ US3**: completes the guardian lifecycle; then Phase 6.

## Notes

- Spikes may change the plan. A spike finding that changes an approved plan decision is reported to the user and recorded in spec.md "Changed after approval" before code relies on it.
- Stage-4 tests import modules that don't exist yet; exclude their directories from verify as `TEMPORARY (stage 4 → 6)` per the `/feature` skill.
- There are no existing tests, so there are no pinned lists or golden outputs to update; the only pinned list this feature creates is `tests.matrix` (T021), and `010` fails if a table lacks a row.

## Spike directives for later lanes (2026-11-29; orchestrator)

From research.md "Spike S1" and "Spikes S2/S3". Each lane brief includes the lines for its tasks.

- **T031:** `Tabs` from `expo-router/js-tabs` + `useScrollToTop`; no custom tab-press code. Tab labels must scale with Dynamic Type (the JS tab bar didn't): use themed tab labels via `tabBarLabel` with the `Text` primitive, or evaluate `expo-router/native-tabs`; record the choice.
- **T032 primitives:** the typography prop is `variant` (theme `TypeRole`), never `role`, which stays React Native's accessibility role. Text-rendering primitives are listed in `biome.json` `noReactNativeRawText.skip`; add any new one there.
- **T032 / screens with discard confirmation (T046, T054, T055, T067):** `usePreventRemove(dirty, ({ repeat }) => …)`, leave with `repeat()`.
- **T044 lock machine:** BACKGROUND/FOREGROUND key on AppState `background` only; `inactive` (Face ID sheet, Control Center) must not lock. The privacy cover shows on `inactive`.
- **T045 / T067 push:** the notification response listener lives in the root layout; a `personal` app variant (plan D4) requests no push token.
- **T004 follow-up (owned by T035):** add an `APP_VARIANT=personal` config plugin that removes `aps-environment` and `associatedDomains` for free-team device builds.
- **T055 invite screen:** add an in-app "Copy link" control (`expo-clipboard`) next to Share; e2e reads it with `simctl pbpaste`.
- **T035 runner:** prebuild + xcodebuild + `simctl install` (not `expo run:ios`); `simctl create` iPhone 15 and SE 3rd gen on iOS 26.5 if missing; run Maestro per directory with a warm-up flow and retry; `MAESTRO_CLI_NO_ANALYTICS=1`, `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true`; set `content_size` then relaunch; send biometric `notifyutil` events from the runner after the prompt appears; `.apns` fixtures put data under `body`; tapping a push banner is covered by `simctl openurl` + unit test.
- **Test contracts (stage 4, mobile):** `apps/mobile/test/_helpers.d.ts` defines what T032 builds in `test/a11y.ts`, `test/render.tsx` (also exports `createFakeDevice()`, `VARIANTS`) and `test/fake-api/` (`createFakeApi()`); `e2e/flows/TESTIDS.md` lists every testID screens must carry and the runner contract for T035 (`# RUNNER:` segments, env `EMAIL`, `CODE`, `EMAIL2`, `CODE2`, `MAGIC_LINK`, `INVITE_URL`, `INVITE_URL_NEW` rewritten to the custom scheme, 60 s wait before re-sign-in with the same address, don't run `_lib/` as a suite).
- **Mobile decisions (orchestrator, 2026-11-29):** confirm screen at `(tabs)/kids/[childId]/confirm/[inviteId]`; biometric offer at `(onboarding)/biometric-offer`, shown on the first sign-in on each phone (installation) when biometrics are available and not yet enabled, not only after profile setup; the invite screen takes an optional `inviteId` for manage mode (Share again, Revoke), opened from the guardian-list row; `LeaveAction` shows when a child has ≥2 guardians, and for the managing guardian shows the hand-off-first message (US3-5); "Notifications on this phone" state is kept in SecureStore key `pushEnabled`; "Sign out everywhere" has no confirm dialog; "Not now" on the notifications pre-prompt records a declined consent (FR-034) with `POST /v1/consent` `{installationId, channel:"push", purpose:"guardian_notices", granted:false, consentWordingVersion:"push.guardian_notices.v1"}` → 204 (built; migration 13 `app.record_consent`); a yes still goes through `PUT /v1/push-registrations/{installationId}`.
- [x] T074 Promote lane A's `src/ui/Choice.tsx` (`RadioOption`, `SwitchRow`) to exported primitives (`@/ui`, biome skip list, tests in `test/ui/`), give `Button` a `ref` and delete `src/ui/FocusButton.tsx`; add a `Radio`/`RadioGroup` primitive to `apps/mobile/src/ui` (selected state, accessibilityRole `radio`, tokens only, tests in `test/ui/`), and replace the `ChoiceList` stand-in in lane B's screens and the relationship picker in lane A's (after both lanes report) — identified 2026-11-29 by lane B
- [x] T075 `apps/api` production start: `node dist/index.js` fails with `ERR_MODULE_NOT_FOUND` because `@sm/contracts` (and other workspace packages) export TS source with `.js` specifiers. Build the workspace packages (or bundle the API, e.g. tsup/esbuild) so `pnpm --filter @sm/api start` runs; then switch `e2e/runner` off `node --import tsx`. Found by the e2e lane 2026-11-29.
- [x] T076 [US1] FR-030: at the largest content size on iPhone SE the "Account" tab label still clips on the right edge (screenshots `.e2e/logs/xxxl-se__a11y-01-tour__a1/`). Fix (e.g. shorter label, icon tabs, or a wrapped label layout) and re-run `a11y-01-tour` on `xxxl-se`; record in T070.

## Phase 7: Convergence

From `speckit-converge` (code vs spec, 2026-11-30) and the stage-6 tester audit (test gaps). Lane C = API/DB, lane D = mobile.

- [x] T077 [US2] Emit links in the configured form: in 001 the API share message uses `${APP_SCHEME}://i#t=…` and the magic-link email uses `${APP_SCHEME}://auth/confirm#th=…` (a `LINKS_FORM=scheme|https` config switch, default `scheme`), with the template href generated from `@sm/contracts` link builders; drop the e2e runner's link rewrite and quickstart's "rewrite by hand" step — per plan D1, US1-2, US2-2, contracts/links.md (partial) [lane C]
- [x] T078 [US2] A push-opened notice whose `target.type` is `confirm_acceptance` replaces itself with `/(tabs)/kids/[childId]/confirm/[inviteId]` (lock first; Back to the child profile) — per FR-031 contract row "Confirm acceptance", contracts/push.md, SC-002 (partial) [lane D]
- [x] T079 [US1] After any re-sign-in on a phone, re-register push when the OS permission is granted and the adult's latest consent is yes; otherwise show the pre-prompt again (also for a different adult on the same phone) — per FR-024, FR-034 (partial) [lane D]
- [x] T080 [US2] The `invite_declined` notice names who declined (not "Someone") — per US2-5, FR-024 (partial) [lane D]
- [x] T081 Pending `push_outbox` rows whose registration was deleted become `undeliverable` so the 24 h cleanup removes them — per data-model §3.11 / §7b.10 (partial) [lane C]
- [x] T082 [US1] Record a consent event (granted=false) via `POST /v1/consent` when the OS refuses notification permission after the pre-prompt's "Allow" — per FR-034 (partial) [lane D]
- [x] T083 [US1] Stamp `lastActiveAt` only while unlocked or with the lock off, so opening the app to the lock screen doesn't extend the 30-day limit — per plan "Session lifetime", FR-005 (contradicts) [lane D]
- [x] T084 Test that the real `supabase/config.jsonc` keeps `otp_length 6`, `otp_expiry 600`, `sessions.inactivity_timeout "720h"`, `max_frequency` 1m, and an integration test that a used code is refused the second time — per FR-002, FR-005 (test gap) [lane C]
- [x] T085 `scripts/checks/no-tracking-sdks.sh` (run by verify's static checks) fails if `apps/*/package.json` gains a known analytics or error-reporting SDK — per FR-029 (test gap) [lane C]
- [x] T086 [US1] lock-gate jest tests: with the lock on, a pending invite link or push notice shows nothing of its destination until AUTH_OK, then the destination; offline while locked renders no personal data — per FR-031 contract rows "Biometric lock", "Confirm acceptance / Notice detail from a push notice", Edge "No connection" (test gap) [lane D]
- [x] T087 Maestro `nav-04-tab-switch-keeps-stack.yaml`: Kids → child profile scrolled → Activity → Kids shows the same child profile at the same scroll — per FR-031 contract "switching tabs" (test gap) [lane D]
- [x] T088 Extend `nav-03`: Kids list scroll restore on Back; re-pressing the Kids tab at its root scrolls to top — per FR-031 contract (test gap) [lane D]
