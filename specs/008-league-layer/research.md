# Research: 008a, an org can stand alone

Facts (F) were read in the code on 2026-12-04 at `main` aa5c5b3. Decisions (R) follow.

## Facts

- **F1. The column.** `app.organization.league_id uuid not null references app.league on delete restrict` (migration 15). Index `organization_by_league`. pgTAP `010` pins the column list, not nullability.
- **F2. Live reads that inner-join `app.league`**, and so drop an org with no league:

  | Read | Latest definition | Effect on a standalone org |
  |---|---|---|
  | `app.lookup_admin_invite(bytea)` | migration 52 | returns no row: the invite looks invalid |
  | `app.my_coached_teams()` | migration 48 | the coach's Teams tab loses the org's teams |
  | `ops.list_orgs()` | migration 44 | the operator's list omits the org |
  | `listOrgs` (`GET /v1/admin/orgs`) | `apps/api/src/db/queries/admin.ts:140` | the Admin tab has no row for it |
  | `getOrgDetail` (org page) | `admin.ts:204` | the org page answers 404 |
  | `lookupAdminInvite` (API) | `admin.ts:62` | additionally requires `league_name !== null`, so even a fixed SQL read reads as invalid |

  Older bodies in migrations 21, 23, 45 and 47 are superseded. `ops.org_overview` doesn't read the league.
- **F3. Contracts that require a league:** `OrgSummary.league`, `OrgDetail.league` (`{id, name}`), `AdminInviteLookupResponse.leagueName` (string), `CoachTeamDetail.leagueName` (string; the API sends `""` when null, `coach.ts:194`). `NoticeParams` already has optional `orgName`, `leagueName`, `oldName`, `newName`, `actorKind`.
- **F4. The app shows the league in three places:** the Admin org list subtitle (`app/(tabs)/admin/index.tsx:49`), the org page line under the heading (`features/admin/OrgPage.tsx:68`, testID `org-league`), and invite acceptance's bracket (`app/admin-invite/accept.tsx:152-153`). `CoachTeamDetail.leagueName` isn't shown anywhere.
- **F5. Renames notify by current membership.** `ops.rename_league` (migration 54) collects the league's orgs at rename time; `ops.rename_org` notifies through `app.notify_org_admins` (admin roles only). League-rename audit entries carry `organization_ids` as of the rename, and org activity reads entries whose `organization_ids` overlap the org, so history stays with the orgs that were members then.
- **F6. League row reads follow live membership.** `league_select` uses `authz.my_admin_area_league_ids_mfa()` = leagues of the orgs where I hold an admin-area permission, read per statement. A null `league_id` adds a null to the set, which `id in (…)` ignores.
- **F7. Every org write needs an audit entry in the same transaction** (`organization_require_audit`, migration 20). Audit `entry.league_id` exists (002).
- **F8. Pinned lists the new names hit:** `010_catalog_guards` pins notice kinds (line 47), audit actions (line 503) and the `ops` function list with grants (line 199); `audit.entry` has a CHECK listing every action (migration 50). Contracts pin `NOTICE_KINDS`, `ORG_AUDIT_ACTIONS` and `ActivityChangeField`. Stage 3 greps tests for each.
- **F9. The test worlds.** pgTAP `tests.seed_world()` builds 3 orgs in 2 leagues; `030` pins counts over it (e.g. "distinct leagues of my fresh orgs"). API `_util.ts` `createLeagueAndOrg` always makes a league.
- **F10. Push bodies are constant** (`packages/contracts/src/push.ts`): a new non-staff notice kind needs no push change.

## Decisions

- **R1. Keep the current league on the org; make the column nullable.** No membership table for org-in-league: one league at a time, and history is in the audit (spec Assumptions). Alternatives: a `league_member(org, league, joined_at, left_at)` table gives in-app history, which nobody asked for, and would make every league read a join on an interval. Deferred.
- **R2. Three operator commands, one SQL function.** `org:join-league --org --league`, `org:leave-league --org --league`, `org:move-league --org --from --to`, all calling `ops.set_org_league(p_org, p_from, p_to)`, where `p_from`/`p_to` null means "no league". The function locks the org and refuses unless the org's current league is `p_from` (`SM001`, existence hidden as elsewhere in `ops`), and refuses `p_from` = `p_to`. Naming the expected current league makes a stale command fail instead of doing the wrong change (spec edge case). The CLI turns a refusal into the precise reason by reading the org's current league ("Kerrville Youth Football is already in HCYFL", "… has no league", "… is in CTYFL, not HCYFL"). Alternatives: one `org:set-league --league <id>|--none` is shorter but can't tell a stale take-out from an intended one.
- **R3. `org:create --league` becomes optional.** `ops.create_org(p_league uuid, p_name text)` keeps its signature and accepts null. The audit entry's `after.leagueId` is null.
- **R4. One audit action, one notice kind.** Audit `org.league_changed` with `league_id` = the league after (the one before when leaving), `organization_ids = [org]`, `before = {leagueId, leagueName}`, `after = {leagueId, leagueName, orgName}` (nulls for none). Notice kind `org_league_changed`, audience `admin`, sent by `app.notify_org_admins` (admin roles only, as `org_renamed`), params `actorName: 'Sports app team'`, `actorKind: 'operator'`, `orgName`, `oldName` (the league before, absent when none), `newName` (the league after, absent when none). Reusing `oldName`/`newName` adds no key to `NoticeParams`. A move is one entry and one notice per admin (FR-005, FR-006).
- **R5. Activity renders from a `league` change.** `ORG_AUDIT_ACTIONS` gains `org.league_changed`; `ActivityChangeField` gains `league`; `toActivityItem` maps the entry to `changes: [{field: 'league', before, after}]` (names). `@sm/domain`'s org activity text picks one of three sentences from which side is null, using the org name the screen already passes (the activity is the org's own).
- **R6. Contracts: the league becomes nullable**, never an empty string: `OrgSummary.league` and `OrgDetail.league` become `{id, name} | null`; `AdminInviteLookupResponse.leagueName` and `CoachTeamDetail.leagueName` become `string | null`. The app renders nothing for null (no gap, dash or "No league"); only the operator list prints "No league".
- **R7. Left joins everywhere in F2**, keeping every function's signature and return columns (`league_name` simply may be null), so no caller changes shape. The re-created bodies are copied from the live definitions (`pg_get_functiondef` on a fresh local reset after migration 55) with only the join changed, and review diffs them.
- **R8. Isolation proof without perturbing the shared world.** A new pgTAP file builds `tests.seed_world()` and then adds Wimberley Youth Football (no league) with an admin and a season, a division and a team, inside the test's transaction. It proves no other persona reads any of Wimberley's rows, Wimberley's admin reads none of the others', and the league rows read by each persona are unchanged. `030`'s pinned counts don't move. The API gets one integration test over a standalone org (Admin list, org page, invite lookup, coach teams, league change events).
- **R9. ADR 0010 amendment** (FR-014): "An org belongs to at most one league; only the operator changes it (`ops.set_org_league`); history is in the audit." Also corrects the stale "League admins (MFA) come in 007" line to 008.
- **R10. No time zone change.** `app.org_time_zone` doesn't read the league (ADR 0013), so a standalone org gets America/Chicago like every org.
