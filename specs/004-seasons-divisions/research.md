# Research: Seasons and divisions (004)

**Date**: 2026-12-01 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md) (approved 2026-12-01)

Decision / Rationale / Alternatives / Gives up, as in 001 and 002. There is one new dependency (the date picker, R8, chosen by the user on 2026-12-01) and no outside service. Facts come from the repo (file named), the spec, or for R8 the Expo docs, the library's README and the npm registry (named there). **No time, size or limit here is measured**; the numbers are the spec's proposed defaults or this plan's proposals, marked as such. Nothing from 001/002's timings is reused as fact.

Stack as on `main` at 16b0fc7: Postgres 17 (Supabase CLI 3.4), Hono 4 on Node 22, Expo 58 / RN 0.88, zod 4, TanStack Query 5, pgTAP, Vitest, jest-expo, Maestro.

---

## R1. Tables: `app.season` and `app.division`, typed, with the org on every row

- **Decision**: two ordinary tables (data-model §3). `division` carries `organization_id` as well as `season_id`, tied by the composite FK `(season_id, organization_id) → season (id, organization_id)`. Both have `unique (id, organization_id)`.
- **Rationale**: 002's ADR 0010 pattern: every org-data policy is the one-column `organization_id in (select authz.my_admin_org_ids_mfa())`; no join in RLS. The composite FK makes "a division's org is its season's org" a database fact, and the same `unique (id, organization_id)` lets 005's teams and 007's rule rows do the same (FR-015) without touching these tables.
- **Alternatives**: division without `organization_id`, policy `season_id in (select id from app.season)` (a join per row, and a second shape of policy to test); a generic "setup item" table (no typed columns for ranges and weights). Rejected.
- **Gives up**: one redundant column per division.

## R2. Optimistic concurrency: an integer `version`, bumped by trigger

- **Decision**: `version int` on both tables. Every edit, archive, restore, delete and remove takes `expectedVersion`; a mismatch raises `SM022 edit_conflict`; the API answers `409` with who changed it, when, and the current season (contracts/api.md). A `before update` trigger bumps the version and `updated_at` when a tracked column changes, so no write path can forget. Recorded as ADR 0014.
- **Rationale**: FR-014 needs "refused, names who changed it, shows the current values". A counter compares exactly; `updated_at` would work too but timestamps from `now()` are per transaction and two saves in one transaction (or a clock step) could tie. `updated_by_adult_id` on the row names the last changer without reading audit. Adding a division doesn't bump the season's version, so one admin adding divisions doesn't block another fixing the season's dates.
- **Alternatives**: last write wins per field (001's `update_child`): violates FR-014. `updated_at` compare: ties possible, and the client would need microsecond precision on the wire. Row locking while a form is open: impossible over HTTP.
- **Gives up**: the app must hold and send the version; a conflict costs one extra read.

## R3. Retry without creating twice: the app supplies the new row's id

- **Decision**: the wizard generates the season's UUID (`expo-crypto` `randomUUID`, already a dependency) when it opens and sends it on every **Create season** attempt. `app.create_season` returns `replayed = true` without writing when that id already exists in the org; the API answers `200` with the season as it is now. Same for **Add a division**. ADR 0014.
- **Rationale**: the spec's edge case: a wizard that fails on Create keeps the entries and "can retry without creating the season twice". If the first attempt committed and only the response was lost, the retry finds the row. The id is a natural idempotency key: no extra table, no expiry, and the copy-create stays one transaction. Replay ignores the other arguments: whatever was created is what the season page then shows, and the admin can edit it (spec issue SI-10).
- **Alternatives**: an `Idempotency-Key` header with a stored-response table (more moving parts, expiry policy, stored bodies); relying on the unique name (a retry would answer "name already used" for the admin's own season, which reads as an error).
- **Gives up**: ids are chosen by the client (harmless: they're random, and an id that exists in another org is refused with `SM009`, which reveals nothing useful).

## R4. "Today" in the org's time zone: computed by the server

- **Decision**: the database is the clock. `app.org_today(p_org, p_at default now())` returns `(p_at at time zone app.org_time_zone(p_org))::date`; `app.org_time_zone` returns `'America/Chicago'` for every org (spec Assumptions). The API reads it once per request and derives `status` and the card order with pure functions in `@sm/domain` (`seasonStatus(startDate, endDate, today)`, `compareSeasonsForCard`). The app renders what it gets and never uses the phone's clock or zone for org dates. Recorded as ADR 0013 (it outlives this slice: registration deadlines, age cutoffs, game days, rules in force on a date).
- **Rationale**:
  - FR-003 says the org's time zone, not the phone's. A parent travelling, or a phone set to UTC, must not see a different status.
  - The app deliberately avoids `Intl` (`apps/mobile/src/features/common/format.ts`: "No `Intl`: the output is the same on every runtime"); Hermes' time-zone support would be a new dependency to verify.
  - Testable with a fixed clock at both layers: pgTAP passes `p_at` (CDT/CST boundaries, DST day); the domain functions take `today` as an argument (unit tests with fixed dates); API integration tests read `today` from the response and create seasons relative to it.
- **Alternatives**: the app computes with `Intl.DateTimeFormat(…, { timeZone })` (Hermes ICU risk, phone clock trust); a `time_zone` column on `organization` now (a setting with one allowed value, and a pinned `columns_are` change in 002's catalog test for nothing).
- **Gives up**: a status can go stale while a screen stays open over midnight (refresh-on-focus refetches it).

## R5. Audit: one entry per event, a copy-create included

- **Decision**: eight actions (data-model §3.4) written by a new internal `app.write_season_audit` that also fills two new nullable `audit.entry` columns, `season_id` and `division_id`. A copy-create writes one `season.created` whose `after.copiedFrom` holds the source's name, the count, and the copied divisions' fields. No notices (FR-013).
- **Rationale**: FR-012/SC-004 "one entry, not N + 1". Principle IV still wants every weight limit created to be recorded: the single entry carries the list (at most 30 small objects). The two columns let the season page find "who changed it last" without scanning JSON, and give 007's rule history a key; they are additive and need no rewrite. A separate writer keeps 002's `write_org_audit` signature (and its pinned catalog checks) untouched.
- **Alternatives**: one entry per copied division plus the season (contradicts FR-012); season id only inside JSON (no index); extending `write_org_audit` with two defaulted parameters (a new overload, two functions with one name).
- **Gives up**: one more internal helper.

## R6. Org page: the Seasons summary rides on `GET /v1/admin/orgs/{orgId}`

- **Decision**: `OrgDetail.seasons: SeasonsSummary` (today, non-archived cards with status and division count, archived count). The season page, the archived list and the copy sources are their own GETs.
- **Rationale**: the org page already loads one payload with one error banner, one pull-to-refresh and one 404 path (`useOrg` → `handleOrgGone`). A second call would add a second loading state and a second place to handle "no longer an admin". The summary is small (a handful of seasons per org per year).
- **Alternatives**: `GET …/seasons` called by the Seasons card (two spinners, two failure modes, and the card would have to re-implement the 404 path).
- **Gives up**: the org page payload grows; every org page fetch also counts divisions (one indexed query).

## R7. The wizard: one route, two steps held in component state

- **Decision**: `(tabs)/admin/[orgId]/seasons/new.tsx` renders step 1 or step 2 from a `step` state; the draft (`seasonId`, the step-1 fields, the copy choice) lives in that component. Back on step 2 is intercepted with `usePreventRemove(step === 2)` and sets `step = 1` (entries kept). On step 1, `useDiscardGuard` asks "Discard this season?" when anything was typed. Focus: step 1 → the name field with the keyboard; step 2 → its heading (`useFocusWhenReady` with `ready = step === n`).
- **Rationale**: the state can't be lost between steps (it's one component), the retry id stays stable for the wizard's life, and jest can drive both steps in one render. 002's forms already use `usePreventRemove` through `useDiscardGuard`.
- **Alternatives**: two routes under a nested stack with a context provider (state shared across routes; relies on `beforeRemove` propagating from a parent pop to nested screens, which nothing in the app exercises today); a module-level store (must be cleared by hand on every exit path).
- **Gives up**: step 2 is not a separate screen in the navigator (no separate deep link; none is needed, spec "n/a").

## R8. Date entry: a native calendar picker (user decision Q2, 2026-12-01)

- **Decision**: a new `DateField` primitive (`apps/mobile/src/ui/DateField.tsx`) on **`@react-native-community/datetimepicker` 9.2.1**, exact version.
  - **Install**: `pnpm --filter @sm/mobile exec expo install @react-native-community/datetimepicker`, with the lockfile updated in the same change.
  - **Where it's used**: the wizard's start, end and "as of" dates, and Edit season.
- **Version source (not guessed)**:
  - The installed `expo@58.1.0` pins `"@react-native-community/datetimepicker": "9.2.1"` in `node_modules/expo/bundledNativeModules.json`, the table `expo install` reads.
  - The Expo docs page `docs.expo.dev/versions/latest/sdk/date-time-picker/` gives "Recommended version: 9.2.1" and says it is "Included in Expo Go", so it builds with the SDK's native setup.
  - Read 2026-12-01.
- **How the field behaves**:
  - **The field**: a pressable row built from our tokens and `Text`, so it scales with Dynamic Type and font scale. It shows the label ("Start date") and the value ("Aug 3, 2027", or "Choose a date").
    - `accessibilityRole="button"`.
    - `accessibilityLabel` = "<label>, <long date>" (e.g. "Start date, August 3, 2027"), or "<label>, not set".
    - `accessibilityHint` = "Opens a calendar".
    - Errors use 001's `TextField` pattern: text below the field, announced as an alert.
    - Minimum height `t.size.minTapTarget`.
  - **iOS**: tapping opens a bottom sheet (RN `Modal`, same pattern as `ConfirmDialog`).
    - The sheet holds `<DateTimePicker mode="date" display="inline" />`, the full-month UIKit calendar, plus **Done** and **Cancel** buttons.
    - The sheet content scrolls, so a large calendar is never clipped.
    - Focus moves to the sheet's title ("Start date") on open and back to the field on close.
    - Inline is used, not compact, because the compact control is a small UIKit button that our label and hint can't describe, and it opens its own popover. Inline is a plain grid that VoiceOver reads day by day.
  - **Android**: tapping calls `DateTimePickerAndroid.open({ mode: "date", display: "calendar", value, minimumDate, maximumDate, timeZoneName: "UTC", onChange })`. This is the system Material date dialog (TalkBack and font scale are the platform's), which is the README's recommended imperative API. Nothing of ours renders inside it.
  - **Bounds**: `minimumDate` 2000-01-01 and `maximumDate` 2099-12-31 (`SEASON_LIMITS`, SI-5).
  - **Initial value when unset**:
    - start: the org's `today` from the summary;
    - end: the start date;
    - "as of": September 1 of the start year.
    - All three are only where the calendar opens. Nothing is stored until the admin picks.
  - **Calendar days, not instants**:
    - The picker hands back a JS `Date`. One module, `apps/mobile/src/ui/dateFieldValue.ts`, converts between `YYYY-MM-DD` and a `Date` at UTC midnight.
    - `timeZoneName: "UTC"` is set on both platforms so the picker shows that same day. The README documents `timeZoneName` (an IANA name) as the recommended prop, which defaults to the device zone.
    - This keeps a phone in any zone from shifting a date by one (ADR 0013: dates are calendar dates).
- **Jest**:
  - `test/fake-api/setup.ts` adds `jest.mock("@react-native-community/datetimepicker", () => require("./mocks/datetimepicker"))`.
  - The mock's default export is a `View` with the given `testID` that records its props, so a test can read `display`, `timeZoneName`, `minimumDate` and `maximumDate`. A `testID`-addressable `onChange` trigger lets the test pick a date.
  - `DateTimePickerAndroid.open`/`dismiss` are `jest.fn`s whose last call's `onChange` the test invokes with `{ type: "set" }` or `{ type: "dismissed" }`.
  - No vendor mock is relied on; the README only points at example tests.
  - Tests switch `Platform.OS` between `ios` and `android` and set `process.env.TZ` (UTC−6, UTC+13) to prove the conversion.
- **Supply chain (for the security review)**:
  - **Licence and maintainers**: MIT. Published by the react-native-datetimepicker community org (repo `github.com/react-native-datetimepicker/datetimepicker`). The version is the one Expo pins for SDK 58.
  - **Registry metadata for 9.2.1** (read 2026-12-01 with a project User-Agent):
    - one runtime dependency, `invariant ^2.2.4`;
    - peer dependencies `expo >=52`, `react`, `react-native`, `react-native-windows`;
    - **no `preinstall`/`install`/`postinstall` script** (only dev scripts);
    - npm provenance attestations are present;
    - an integrity hash is recorded.
  - **No build approval needed**: `pnpm-workspace.yaml`'s `allowBuilds` stays unchanged. If pnpm reports an install script anyway, stop and review it before approving.
  - **Native code** (Objective-C/Swift on iOS, Kotlin/Java on Android) is compiled into the app. It makes no network calls and touches no data outside the picker.
  - **No config plugin added**: the package ships one only for styling the Android dialog, which we don't use, so `app.config.ts` `plugins` stays as is.
  - **Upgrades**: only through `expo install`, i.e. with the SDK.
- **Rationale**: this is the user's choice (Q2). A calendar is faster and less error-prone than typing four `YYYY-MM-DD` dates, and it serves SC-001. The Expo-pinned community picker is the one the SDK builds against, with no extra native setup.
- **Alternatives**:
  - **Typed `YYYY-MM-DD`** (001's DOB pattern): rejected by the user.
  - **`@expo/ui`'s date picker**: the Expo docs mention it as a drop-in replacement built on SwiftUI/Compose. It's a larger new surface, its SDK 58 a11y behaviour is unknown, and nothing in the repo uses `@expo/ui`.
  - **A custom JS calendar grid**: no native dependency, but we'd own its a11y entirely.
  - **iOS `display="compact"`**: rejected (above).
- **Gives up**:
  - The dev client must be rebuilt (quickstart §1).
  - The picker's native UI, its screen-reader reading, large-text layout and the `timeZoneName` behaviour can't be checked until simulator runs resume (plan risk R6, release blocker 1).
  - Maestro must tap calendar days by accessibility label (`_lib/pick-date.yaml`, unverified), with an e2e-variant text-entry fallback through 003's Metro alias.

## R9. Grade and age ranges: a `Stepper` primitive

- **Decision**: new `apps/mobile/src/ui/Stepper.tsx`: label, value text, − and + buttons (each at least `t.size.minTapTarget`), `accessibilityRole="adjustable"` with `increment`/`decrement` actions and `accessibilityValue.text` ("3rd", "Age 7"). "From" and "To" steppers; changing "From" past "To" moves "To" with it. Basis is a two-option `RadioGroup` ("By grade" / "By age"). New divisions default to the range just above the highest existing division of the same basis (`nextDivisionDefaults` in `@sm/domain`), so K–2nd → 3rd–4th → 5th is one or two taps each.
- **Rationale**: 13 grade values as radio rows don't fit a phone screen twice; a stepper is a native-feeling, screen-reader-adjustable control built from existing tokens.
- **Alternatives**: two pickers in a modal sheet (a new modal pattern); free-text numbers (grade "K" isn't a number).
- **Gives up**: many taps for a far value (12th from K); mitigated by the defaults.

## R10. Error codes: six new SM codes rather than `SM009` details

- **Decision**: `SM022`–`SM027` (data-model §6.2), each a distinct API code.
- **Rationale**: the app reacts differently to each (a conflict banner with current values; "this was deleted" and go back; a field error on the name; the 30 limit text; "archived, restore first"; "remove its divisions or archive it"). `mapDbError` passes only SM006's detail to the client today; distinct codes keep the mapping table-driven.
- **Alternatives**: `SM009` with `detail` strings mapped to `fields` (mixes "the input is malformed" with "the world changed").
- **Gives up**: two pinned lengths grow (`SM_CODES`, `API_ERROR_CODES`).

## R11. `410 gone` for a season or division that isn't there

- **Decision**: inside an org the caller administers, a missing or foreign season/division id is `410 gone`; outside it stays `404`. Commands take `p_org` first and lock the org row before looking the target up, so "missing" is decided under the same lock as the write.
- **Rationale**: the app already treats any `404` on an org route as "you're no longer an admin" (`useAdminFailure` → `handleOrgGone`, which navigates to Kids). A season deleted by a co-admin must not trigger that. Reporting `gone` only after the admin check reveals nothing to non-admins, and a foreign id reads exactly like a deleted one.
- **Alternatives**: `404` plus a body flag (every 404 consumer would have to read it); re-checking admin status after a `SM001` (a race window).

## R12. FR-015 future-proofing: leave room, build nothing

- **Decision**: data-model §7: composite-FK-ready unique keys, `organization_id` on division, dates as the org layer's window, one time-zone function. No `league_season_id`, no team or rule tables, no per-division cutoff.
- **Rationale**: each of those is a nullable column or a new table that 005/007 add without changing this slice's screens; adding them now would be speculative schema with no reader.

## R13. pgTAP: seed seasons into the shared world and update the pinned counts

- **Decision**: `tests.seed_seasons()` (data-model §9) runs inside `tests.seed_world()`, built through the real commands, so the persona × table matrix proves isolation on rows that exist. The audit-count cells and named checks that 002 pinned are updated (plan.md "Pinned lists").
- **Rationale**: SC-003 needs reads that would return rows if isolation failed; an empty table passes trivially. Building the seed through the commands also exercises them.
- **Alternatives**: a separate world only for 004 files (no matrix coverage on the shared world, and two worlds to keep in step); inserting seed rows as the owner without audit (keeps 002's counts but bypasses the commands).
- **Gives up**: five pinned numbers in 002's files change.

## R14. e2e while 003 is open and simulator runs are paused

- **Decision**: the e2e lane writes flows, plans and test ids and runs only `pnpm --filter @sm/e2e e2e:validate`. It starts **after 003's PR #4 merges** (rebasing onto `main`), and then follows 003's conventions: `_lib/start-signed-in.yaml` with a `# RUNNER: session link for $EMAIL -> SESSION_LINK` marker, a `PLANS_004` map in `e2e/runner/plans-004.ts` imported by `plans.ts`, and `tags: [admin, seasons]`. If 003 hasn't merged when the rest of 004 is done, only this lane and the final merge check wait; verification, reviews and docs go ahead (tasks T071–T082).
- **Rationale**: 003 rewrites `e2e/runner/plans.ts` (split into `plans-001.ts`/`plans-002.ts`), `run.ts`, `validate.ts`, `harness.ts` and `TESTIDS.md` (`git diff --stat main...003-precise-testing`); writing 004's flows on the old layout guarantees a conflict in every one of those files.
- **Gives up**: the e2e lane is last in the sequence.

## R15. Serialisation: the org row lock 002 already takes

- **Decision**: no new locking. `app.require_org_admin_mfa(p_org)` locks the organization row `for update` (migration 21, `app.require_org_admin`), so all admin writes in one org run one at a time; the version check, name checks, 30-count and copy all happen under it. The unique indexes and triggers stay as the backstop.
- **Rationale**: removes every race the spec cares about without advisory locks. Pilot scale is a handful of admins per org.
- **Gives up**: two admins saving in the same org at the same instant wait for each other (milliseconds; unmeasured).
