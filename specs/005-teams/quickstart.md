# Quickstart: Teams in a division (005)

How to run and check this slice locally. Machine setup, install and the env snippet are [001's quickstart](../001-family-profiles/quickstart.md) §1–§3; operator commands and MFA setup are [002's quickstart](../002-org-admin-mfa/quickstart.md) §2–§4; seasons and divisions are [004's quickstart](../004-seasons-divisions/quickstart.md). Only the differences are here. Design detail: [plan.md](plan.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md).

## 1. What's new to set up

- **No new dependency, no native module, no env variable, no `supabase/config.jsonc` change.** The dev client from 004 is enough (once it has been rebuilt for 004's date picker).
- Apply migrations 30–34 after pulling the branch:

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
pnpm --filter @sm/e2e e2e:validate                     # the new and changed flows parse, have plans, RUNNER markers match
VERIFY_E2E=0 scripts/verify                            # everything except e2e (Docker); NOT green by definition (plan Q1)
```

Expected:
- pgTAP: `010`, `023`, `030`–`036`, `042`, `043`, `064`–`068` pass.
- API: `teams*.test.ts`, `sc005-admin-gate`, `org-isolation`, the 004 `seasons*` files and `db-errors`/`log-redaction` pass.
- jest: `division-page`, `team-form`, `archived-teams`, `season-page`, `division-form`, `season-wizard`, `checkbox-row` pass.
- domain: `team.test.ts`, `season.test.ts`, `orgActivity.test.ts` pass.

## 4. The database rules by hand

As the owner, in `pnpm exec supabase db query`, on rows you made through §5 (pgTAP leaves nothing behind; `023` and `067` are the full checks):

```sql
-- a team can't change season: the FK refuses a division of another season even with season_id unchanged
update app.team set division_id = '<a division of another season>' where id = '<team>';   -- ERROR 23503
-- a division with a team can't be deleted
delete from app.division where id = '<division with a team>';                             -- ERROR 23503
```

## 5. API walk-through with curl (maps to the spec's independent tests)

Set up an org, an MFA-checked admin and Fall 2027 with its divisions as in 004's quickstart §5 (`$T`, `$ORG`, `$S`; `$D34` is the 3rd–4th division id, `$D5` the 5th). Then:

```bash
H=(-H "Authorization: Bearer $T" -H "Content-Type: application/json")
B=localhost:8787/v1/admin/orgs/$ORG/seasons/$S
# US1: add three teams to 3rd–4th; the same request again is a replay (200, still one team)
T1=$(uuidgen | tr A-Z a-z)
curl -s "${H[@]}" -X POST $B/divisions/$D34/teams -d "{\"id\":\"$T1\",\"name\":\"3rd–4th White\"}" | jq '.teamCount'
curl -s "${H[@]}" -X POST $B/divisions/$D34/teams -d "{\"id\":\"$(uuidgen | tr A-Z a-z)\",\"name\":\"3rd–4th Navy\"}" > /dev/null
curl -s "${H[@]}" -X POST $B/divisions/$D34/teams -d "{\"id\":\"$(uuidgen | tr A-Z a-z)\",\"name\":\"3RD–4TH navy\"}" | jq '.error.code'   # name_taken
# US2: rename and move in one save (version 1) -> one activity line naming both
curl -s "${H[@]}" -X PATCH $B/teams/$T1 -d "{\"expectedVersion\":1,\"name\":\"5th White\",\"divisionId\":\"$D5\"}" \
  | jq '[.divisions[] | {name, teamCount}]'
curl -s "${H[@]}" -X PATCH $B/teams/$T1 -d '{"expectedVersion":1,"name":"5th Silver"}' | jq '.error.code, .error.conflict.changedBy'   # edit_conflict
# US3: a division with teams can't be removed; the count comes back
V=$(curl -s "${H[@]}" $B | jq ".divisions[] | select(.id==\"$D34\") | .version")
curl -s "${H[@]}" -X POST $B/divisions/$D34/remove -d "{\"expectedVersion\":$V}" | jq '.error.code, .error.teamCount'   # division_not_empty, 1
# US4: copy Fall 2027 with its team names into Fall 2028
S2=$(uuidgen | tr A-Z a-z)
curl -s "${H[@]}" -X POST localhost:8787/v1/admin/orgs/$ORG/seasons \
  -d "{\"id\":\"$S2\",\"name\":\"Fall 2028\",\"sport\":\"tackle_football\",\"startDate\":\"2028-08-01\",\"endDate\":\"2028-11-12\",\"ageAsOf\":\"2028-09-01\",\"copyFromSeasonId\":\"$S\",\"copyTeams\":true}" \
  | jq '.teamCount, [.divisions[] | {name, teams: [.teams[].name]}]'
# the org activity: "… created Fall 2028 (copied 4 divisions and 2 teams from Fall 2027)" and the team lines
curl -s "${H[@]}" localhost:8787/v1/admin/orgs/$ORG/activity | jq '.items[:6] | map(.action)'
```

Expected outcomes are the spec's acceptance scenarios; per-scenario test locations are in [plan.md](plan.md) §Testing strategy.

## 6. Phone walk-through (when simulator runs resume)

1. **US1**: Admin → org page → Fall 2027 → the 3rd–4th row reads "… · No teams" → tap it → the division page (VoiceOver starts on "3rd–4th") → **Add a team** → "3rd–4th Navy" → **Add team** → back on the division page, focus on **Add a team** → add Gold and White → Back → the row reads "3 teams" and the card line "3 teams in 4 divisions". Time it (SC-001).
2. **US2**: tap 3rd–4th White → rename "5th White", Division **5th** → **Save** → the page says "Moved 5th White to 5th." (and VoiceOver reads it) → open 5th: it's listed. Archive 5th Gold → "Archived teams (1)" → open → **Restore team**. Delete 5th White. Org activity shows one line per step.
3. **US3**: on 3rd–4th, **Remove division** → "3rd–4th still has 2 teams" with OK only. On 6th (no teams) → "Remove 6th from Fall 2027?" → **Remove** → the season page without 6th. **Edit division** on 5th → change the range → Save → the division page shows it.
4. **US4**: **New season** → Fall 2028 → step 2: Copy Fall 2027's divisions, **Also copy team names (N teams)** ticked, the preview shows team counts → **Create season** → the divisions hold the same names; Fall 2027 is unchanged. Time it (SC-002).

Timings (SC-001–SC-003) go to `verification/timings.md` in the recorded pass; none are claimed yet.

## 7. Verify

As before: `scripts/verify --fast <file>` after each edit, `scripts/verify --quick` while working. The DB, integration and e2e steps share one local stack: run them one lane at a time. Simulator and Maestro runs stay off until the user lifts the pause; `scripts/verify --flows admin-teams` is the command for then (after `--flows admin-seasons`, release blocker 16).
