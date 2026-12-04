# Quickstart: 008b, league admin

1. `nvm use && pnpm install`; start the local stack as in `CLAUDE.md` (Docker running); `pnpm exec supabase db reset` (migrations through 60).
2. As the operator (`OPERATOR_DATABASE_URL` as `sm_operator`, `specs/002-org-admin-mfa/quickstart.md` §4):
   - `pnpm --filter @sm/api operator league:create --name "Hill Country Youth Football and Cheer"` → `league <hcyfl>`; create and join four orgs (`org:create --league <hcyfl>`), CTYFL with Round Rock, and Wimberley with no league (008a).
   - `… operator league:invite-admin --league <hcyfl> --name "Carla Mendez" --email carla@example.test` → four lines ending `Send the link yourself. It is shown only now.`
   - `… operator league:show --league <hcyfl>` → `league …`, `No league admins.`, one `invite …  Carla Mendez  expires …`, four `member …` lines; no contact anywhere.
   - `… operator league:show --league 00000000-0000-0000-0000-000000000000` → `Not found.`, exit 1.
3. On the iOS simulator (paused: skip until runs resume, see plan "Phone flows") or through the API with a signed-in test user: open the link, accept; `GET /v1/me` has `admin.leagueCount: 1`, `orgCount: 0`; `GET /v1/admin/leagues` answers 403 `mfa_required` until the second step is set up, then one league with `memberOrgCount: 4`, `roleLabels: ["League admin"]`.
4. `GET /v1/admin/leagues/<hcyfl>` → four members by name, Carla with `isMe: true`, activity newest first: "Carla Mendez joined as a league admin", "The Sports app team invited Carla Mendez to be a league admin" (rendered by `@sm/domain`). `GET /v1/admin/orgs/<any member>` → 404. `GET /v1/admin/leagues/<ctyfl>` → 404.
5. `… operator org:move-league --org <kerrville> --from <hcyfl> --to <ctyfl>` → HCYFL now has three members; both leagues' activity has the move sentence.
6. Invite an eleventh admin-or-invite → `Hill Country Youth Football and Cheer already has 10 league admins and open invites.`, exit 1. `league:revoke-invite --invite <id>` → `invite <id> revoked`; the link now looks up as `invalid`.
7. `scripts/verify --quick` while working; `VERIFY_E2E=0 scripts/verify` at stage 6 (not green: e2e skipped, simulator paused). League activity shows nothing written before migration 59 (no backfill, research R4).
