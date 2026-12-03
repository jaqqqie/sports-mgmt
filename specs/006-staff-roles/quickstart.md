# Quickstart: Staff roles, starting with coaches (006)

How to run and check this slice locally. Only the differences from earlier slices are here:
- machine setup, install and the env snippet: [001's quickstart](../001-family-profiles/quickstart.md) §1–§3;
- operator commands and MFA setup: [002's quickstart](../002-org-admin-mfa/quickstart.md) §2–§4;
- seasons and teams: [004's](../004-seasons-divisions/quickstart.md) and [005's](../005-teams/quickstart.md).

Design detail is in [plan.md](plan.md), [data-model.md](data-model.md) and [contracts/api.md](contracts/api.md).

## 1. What's new to set up

- **Nothing to install or configure**: no new dependency, native module, env variable or `supabase/config.jsonc` change. The 005 dev client is enough.
- Apply migrations 36–46 after pulling the branch:

```bash
pnpm exec supabase db reset          # then re-run 001's and 002's env snippets (the reset drops the role passwords)
```

- The roles `org_admin` and `coach` are seeded by migration 38. Check them:

```bash
pnpm exec supabase db query "select key, label, needs_mfa, scope, retired_at from app.role order by sort_order"
pnpm exec supabase db query "select role_key, permission_key from app.role_permission order by 1, 2"
```

## 2. Run

```bash
pnpm --filter @sm/api dev                         # API on :8787
pnpm --filter @sm/mobile ios                      # only once simulator runs are allowed again (paused 2026-12-01)
```

## 3. Checks that need no simulator

```bash
scripts/verify --quick                                 # lint, types, unit, jest; pgTAP too if the stack is up
pnpm --filter @sm/e2e e2e:validate                     # new and changed flows parse, have plans, RUNNER markers match
VERIFY_E2E=0 scripts/verify                            # everything except e2e (Docker); NOT green by definition (plan Q1)
```

Expected:
- **pgTAP**: `010`, `021`–`025`, `030`–`039`, `040`–`044`, `056`–`059`, `064`–`069`, `071` pass.
- **API**: `staff*.test.ts`, `coach*.test.ts`, `role-as-data.test.ts`, `staff-notices.test.ts`, `sc005-admin-gate`, `org-isolation`, `me`, the 002/004/005 files and `db-errors`/`log-redaction` pass.
- **jest**: `staff-page`, `staff-member`, `staff-invite-step1`, `staff-invite-step2`, `team-page`, `staff-picker`, `coach-sheet`, `my-teams`, `coach-team`, `tabs-teams`, `teams-notifications-prompt`, `no-role-keys`, the changed `admin-accept-invite` (D19 prompt), and the changed `admin-org-page`, `admin-confirm`, `admin-accept-invite`, `team-form`, `archived-teams` and `division-page` pass.
- **domain**: `staff.test.ts` and `orgActivity.test.ts` pass.

## 4. The database rules by hand

As the owner, in `pnpm exec supabase db query`. pgTAP leaves nothing behind; `024`, `025` and `069` are the full checks.

```sql
-- FR-004: a role without MFA can't hold an MFA permission (checked at commit)
begin;
select ops.define_role('tm_test', 'Test', 'Tests', 'x', false, 'org', true, null, null, 99::smallint,
                       array['staff.read']::app.permission_key[]);
commit;                                                                   -- ERROR SM031
-- the constitution pin, even though treasurer doesn't exist yet
insert into app.role (key, label, plural_label, description, needs_mfa, scope)
values ('treasurer', 'Treasurer', 'Treasurers', 'x', false, 'org');       -- ERROR 23514 role_mfa_named_pin
-- one head per team (the index backstop): insert a second active head as owner
-- -> ERROR 23505 team_assignment_one_head
```

**RLS cost probe** (research R3, **unmeasured until this is run**). On the seeded world (`tests.seed_world()` inside a transaction, as in pgTAP), act as hal and compare with the same probe run on `main`. Record both numbers in `verification/rls-cost.md`:

```sql
begin; select tests.seed_world(); select tests.act_as('hal');
explain (analyze, buffers) select * from app.team where season_id = tests.uid('season:Chargers:Fall 2027');
explain (analyze, buffers) select * from audit.entry where organization_ids @> array[tests.org_id('Chargers')];
rollback;
```

## 5. API walk-through with curl (maps to the spec's independent tests)

Set up as 005's quickstart §5: an org, an MFA-checked admin (`$T`), Fall 2027 (`$S`) with teams. `$TW` is the id of 3rd–4th White, `$TN` of 3rd–4th Navy, `$T5N` of 5th Navy. A second adult has signed in (`$T2`, no admin role).

```bash
H=(-H "Authorization: Bearer $T" -H "Content-Type: application/json")
H2=(-H "Authorization: Bearer $T2" -H "Content-Type: application/json")
A=localhost:8787/v1/admin/orgs/$ORG
curl -s "${H[@]}" localhost:8787/v1/roles | jq '.roles[] | {key, label, invitable, positions}'
# US1: invite a head coach to 3rd–4th White; the same id again is a replay (200, no link)
I=$(uuidgen | tr A-Z a-z)
BODY="{\"id\":\"$I\",\"inviteeName\":\"Ashley Moore\",\"contact\":{\"kind\":\"phone\",\"value\":\"+15125550100\"},\"roleKey\":\"coach\",\"teamId\":\"$TW\",\"position\":\"head\"}"
URL=$(curl -s "${H[@]}" -X POST $A/invites -d "$BODY" | jq -r '.inviteUrl')
curl -s "${H[@]}" -X POST $A/invites -d "$BODY" | jq '.replayed, .inviteUrl'          # true, null
TOKEN=${URL##*#t=}                                                                      # the token is the "#t=" fragment (buildAdminInviteUrl)
curl -s "${H2[@]}" -X POST localhost:8787/v1/admin-invites/lookup -d "{\"token\":\"$TOKEN\"}" | jq '.role, .team'
curl -s "${H2[@]}" -X POST localhost:8787/v1/admin-invites/accept -d "{\"token\":\"$TOKEN\"}" | jq '.state'   # awaiting_confirmation
curl -s "${H[@]}" -X POST localhost:8787/v1/admin/invites/$I/confirm -d '{}' | jq '.staff'
curl -s "${H2[@]}" localhost:8787/v1/me | jq '.admin.orgCount, .teams.count'           # 0, 1
curl -s "${H2[@]}" localhost:8787/v1/teams | jq '.orgs[0].seasons[0].teams'
# SC-004: the new coach is refused every admin read (404), and every other team
curl -s -o /dev/null -w '%{http_code}\n' "${H2[@]}" $A                                 # 404
curl -s -o /dev/null -w '%{http_code}\n' "${H2[@]}" $A/seasons/$S                      # 404
curl -s -o /dev/null -w '%{http_code}\n' "${H2[@]}" localhost:8787/v1/teams/$TN        # 404
# US2: put the coach (adult id from /people or /staff) on 5th Navy as head; swap on 3rd–4th Navy needs two coaches there
AD=$(curl -s "${H[@]}" "$A/staff?seasonId=$S" | jq -r '.people[] | select(.firstName=="Ashley") | .adultId')
curl -s "${H[@]}" -X POST $A/seasons/$S/teams/$T5N/staff \
  -d "{\"id\":\"$(uuidgen | tr A-Z a-z)\",\"adultId\":\"$AD\",\"roleKey\":\"coach\",\"position\":\"head\"}" \
  | jq '[.divisions[].teams[] | select(.id=="'$T5N'") | .staff]'
# US4: the org page's Staff row
curl -s "${H[@]}" $A | jq '.permissions, .staff'
# activity: one line per change
curl -s "${H[@]}" $A/activity | jq '.items[:6] | map(.action)'
```

Expected outcomes are the spec's acceptance scenarios. Per-scenario test locations are in [plan.md](plan.md) §Testing strategy.

## 6. Phone walk-through (when simulator runs resume)

1. **US1** (SC-001, time it):
   - Admin → org page → Fall 2027 → 3rd–4th → **3rd–4th White** (the team page; VoiceOver starts on "3rd–4th White") → **Add a coach** → **Invite a new coach**.
   - Enter "Ashley Moore", a phone number and **Head coach** → **Create invite link**. The share sheet opens. Back on the team page: "Ashley Moore · invite pending".
   - Sign in as Ashley on a second phone, open the link, see "Coach: head coach of 3rd–4th White (Fall 2027)", **Accept**. "Want a heads-up when an admin confirms you?" appears: **Turn on alerts** (D19). Opening Teams later doesn't ask again.
   - On a real device only (simulators get no remote push): after the admin confirms, Ashley's phone shows "You've joined a club's staff. Open the app to see it."
   - Back as the admin: confirm. On Ashley's phone the Teams tab appears.
2. **US2** (SC-002, time it):
   - 5th Navy → **Add a coach** → pick Ray → **Head coach** → focus is back on the Coaches card and the page announces "Added Ray Dawson as head coach."
   - On 3rd–4th Navy, tap Kendra → **Make head coach** → "Luis Ortega is head coach. Make Kendra Price head coach and Luis an assistant?" → confirm.
   - Ray's staff page → **Remove from staff** → "Remove Ray Dawson from staff? He comes off 3rd–4th Gold and 5th Navy." On Ray's phone (signed in) the next action says "You're no longer a coach of 3rd–4th Gold." and the Teams tab goes on the next `me` load.
3. **US3** (SC-003): as Luis, the tabs are Kids, Teams, Activity and Account. Teams → 3rd–4th Navy (two taps). The page shows the division, weight limit, season dates, Kendra, the admins' names, the roster placeholder and **Step down from this team**.
4. **US4**: org page → "Staff · 5 coaches, 3 teams without a coach" → Staff page → By team.
5. **US5**: in a local database only, run `ops.define_role('team_manager', …)` as the owner with coach's permissions, then invite one from Invite staff step 1.

Timings (SC-001 to SC-003) go to `verification/timings.md` in the recorded pass. None are claimed yet.

## 7. Verify

- `scripts/verify --fast <file>` after each edit, and `scripts/verify --quick` while working.
- The DB, integration and e2e steps share one local stack: run them one lane at a time.
- Simulator and Maestro runs stay off until the user lifts the pause. When they resume, the command is `scripts/verify --flows admin-staff,coach`, after release blockers 16 and 17.
