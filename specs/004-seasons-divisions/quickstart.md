# Quickstart: Seasons and divisions (004)

How to run and check this slice locally. Machine setup, install and the env snippet are [001's quickstart](../001-family-profiles/quickstart.md) §1–§3; the operator commands and MFA setup are [002's quickstart](../002-org-admin-mfa/quickstart.md) §2–§4. Only the differences are here. Design detail: [plan.md](plan.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md).

## 1. What's new to set up

- **Native dependency, so rebuild the dev client.** `@react-native-community/datetimepicker` 9.2.1 is a new native module (plan D14, research R8).
  - After `pnpm install`, rebuild the development build: `pnpm --filter @sm/mobile ios` (`expo run:ios` recompiles pods), and `pnpm --filter @sm/mobile android` for Android.
  - Rebuild the e2e variant too: `APP_VARIANT=e2e pnpm --filter @sm/mobile ios`.
  - An old dev client without the module fails when a date field opens.
  - The rebuild needs a simulator, so it waits until runs resume; jest and every non-simulator check work without it.
- **No new env variable and no `supabase/config.jsonc` change.** After pulling the branch, apply migrations 24–29:

```bash
pnpm exec supabase db reset          # then re-run 001's and 002's env snippets (the reset drops the role passwords)
```

## 2. Run

```bash
pnpm --filter @sm/api dev                         # API on :8787
pnpm --filter @sm/mobile ios                      # only once simulator runs are allowed again (paused 2026-12-01)
```

## 3. Checks that need no simulator

```bash
scripts/verify --quick                                 # lint, types, unit, jest; pgTAP too if the stack is up
pnpm --filter @sm/e2e e2e:validate                     # the new flows parse, have plans, and their RUNNER markers match checks
VERIFY_E2E=0 scripts/verify                            # everything except e2e (Docker); NOT green by definition (plan Q1)
```

Expected (jest includes `date-field` with the picker mocked): pgTAP `010`, `022`, `030`–`034`, `042`, `064`–`066` pass; API `seasons*.test.ts`, `sc004-season-events`, `sc005-admin-gate`, `org-isolation` pass; jest `seasons-card`, `season-wizard`, `season-page`, `season-edit`, `division-form`, `archived-seasons`, `stepper` pass; domain `season.test.ts` and `orgActivity.test.ts` pass.

## 4. Fixed clock for "today" (FR-003)

The status depends on the org's date in America/Chicago, computed by the database (ADR 0013). To see the boundary without waiting for midnight:

```bash
pnpm exec supabase db query "select app.org_today(gen_random_uuid(), '2027-08-03 04:59:59+00')"   # 2027-08-02 (still Aug 2 in Chicago)
pnpm exec supabase db query "select app.org_today(gen_random_uuid(), '2027-08-03 05:00:00+00')"   # 2027-08-03
```

The domain functions take `today` as an argument: `seasonStatus("2027-08-03", "2027-11-14", "2027-08-02")` is `upcoming`; with `"2027-08-03"` it is `current`; with `"2027-11-15"` it is `ended`.

## 5. API walk-through with curl (maps to the spec's independent tests)

Set up an org and an MFA-checked admin as in 002's quickstart §4–§5 (operator `league:create`, `org:create`, `admin:invite`, accept, set up the second step). Then, with `$T` the admin's access token from a checked session and `$ORG` the org id:

```bash
H=(-H "Authorization: Bearer $T" -H "Content-Type: application/json")
S=$(uuidgen | tr A-Z a-z)
# US1: create Fall 2027, start empty (201); the same request again is a replay (200, still one season)
curl -s "${H[@]}" -X POST localhost:8787/v1/admin/orgs/$ORG/seasons \
  -d "{\"id\":\"$S\",\"name\":\"Fall 2027\",\"sport\":\"tackle_football\",\"startDate\":\"2027-08-03\",\"endDate\":\"2027-11-14\",\"ageAsOf\":\"2027-09-01\",\"copyFromSeasonId\":null}"
# add 3rd–4th by grade, max 100 lb
curl -s "${H[@]}" -X POST localhost:8787/v1/admin/orgs/$ORG/seasons/$S/divisions \
  -d "{\"id\":\"$(uuidgen | tr A-Z a-z)\",\"name\":\"3rd–4th\",\"basis\":\"grade\",\"rangeFrom\":3,\"rangeTo\":4,\"weightLimitLb\":100}"
# the org page now carries seasons.items[0] with status and divisionCount
curl -s "${H[@]}" localhost:8787/v1/admin/orgs/$ORG | jq '.seasons'
# FR-014: the first save at version 1 succeeds (version becomes 2); the same save again is stale and refused
# with who changed it and the current values (adding a division does not bump the season's version)
curl -s "${H[@]}" -X PATCH localhost:8787/v1/admin/orgs/$ORG/seasons/$S -d '{"expectedVersion":1,"endDate":"2027-11-21"}' | jq '.version'
curl -s "${H[@]}" -X PATCH localhost:8787/v1/admin/orgs/$ORG/seasons/$S -d '{"expectedVersion":1,"endDate":"2027-11-28"}' | jq '.error.code, .error.conflict.changedBy'
```

Expected outcomes are the spec's acceptance scenarios; per-scenario test locations are in [plan.md](plan.md) §Testing strategy.

## 6. Phone walk-through (when simulator runs resume)

1. **US1**: rebuild the dev client first (§1) → Admin → org page shows **Seasons** ("No seasons yet") above Admins → **New season** → Fall 2027, Tackle football, then pick Aug 3, 2027, Nov 14, 2027 and Sep 1, 2027 in the calendars (check VoiceOver/TalkBack reads each field's label, value and "Opens a calendar"; plan release blocker 1) → **Next: divisions** → **Start empty** → **Create season** → season page → **Add a division** four times (K–2nd K–2 75; 3rd–4th 3–4 100; 5th 5 120; 6th 6 130) → Back → the card says "4 divisions" with **Upcoming** or **Current**.
2. **US2**: **New season** → Fall 2028 → step 2 preselects "Copy Fall 2027's divisions" and lists the four → **Create season** → open 5th → weight 125 → Save → Back → open Fall 2027 → 5th still "Max 120 lb". Org activity: "… created Fall 2028 (copied 4 divisions from Fall 2027)".
3. **US3**: edit, remove a division ("Remove 5th from Fall 2027?"), archive (the "Archived seasons (1)" row), restore, delete an empty season. For a conflict, open Edit season on two phones (or save once through curl as the co-admin) and save on the other: "<name> changed this a moment ago."

Timings (SC-001, SC-002) are measured in the recorded pass and written to `verification/timings.md`; none are claimed yet.

## 7. Verify

As 001/002: `scripts/verify --fast <file>` after each edit, `scripts/verify --quick` while working. The DB, integration and e2e steps share one local stack: run them one lane at a time. Simulator and Maestro runs stay off until the user lifts the pause; `scripts/verify --flows admin-seasons` is the command for then.
