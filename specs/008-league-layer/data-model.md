# Data model: 008a, an org can stand alone

Migrations 56–57. No new table.

## 1. Migration 56: enums and audit

- `alter type app.notice_kind add value 'org_league_changed';` (alone: a new label can't be used in the same transaction).
- `audit.entry_action_check` re-created as migration 50's list plus `'org.league_changed'` (a superset; every row passes).

## 2. Migration 57: the org's league is optional

### 2.1 Table

```sql
alter table app.organization alter column league_id drop not null;
```

FK, `on delete restrict` and `organization_by_league` stay. Existing rows keep their league (FR-013).

### 2.2 Operator functions (`ops`, `security definer`, `search_path = ''`, executable only by `sm_operator`)

- **`ops.create_org(p_league uuid, p_name text) returns uuid`**: unchanged signature; `p_league` may be null. When given, the league row is locked `for share` and must exist (`SM001`). Audit `org.created` with `p_league => p_league` (null allowed) and `after = {name, leagueId}`.
- **`ops.set_org_league(p_org uuid, p_from uuid, p_to uuid) returns void`** (new):
  1. `ops.require_operator()`.
  2. Lock the org row `for update`; missing → `SM001`.
  3. `p_from is not distinct from p_to` → `SM001` (`detail = 'unchanged'`).
  4. Current `league_id is distinct from p_from` → `SM001` (`detail = 'league_mismatch'`).
  5. When `p_to` is not null, lock it `for share`; missing → `SM001`.
  6. `update app.organization set league_id = p_to, updated_at = now()`.
  7. `v_audit := app.write_org_audit('org.league_changed', 'operator', null, array[p_org], p_league => coalesce(p_to, p_from), p_before => {leagueId, leagueName}, p_after => {leagueId, leagueName, orgName})`.
  8. `app.notify_org_admins(p_org, 'org_league_changed', 'admin', null, null, v_audit, {actorName: 'Sports app team', actorKind: 'operator', orgName, oldName?: from name, newName?: to name})` (keys absent, not null, for "no league").
- **`ops.list_leagues() returns table (league_id uuid, league_name text)`** (new, stage 5): every league, including those with no orgs, ordered by name and id. The CLI uses it for league names in its output and to tell "Not found." from an empty league (`sm_operator` reads nothing outside `ops`).
- **`ops.list_orgs()`**: `left join app.league`; order `l.name nulls last, o.name, o.id`. Return columns unchanged; `league_id`/`league_name` null for a standalone org.

Grants: `ops.set_org_league` and `ops.list_leagues` to `sm_operator` only, revoked from public and every other role (the `010` grant list).

### 2.3 App functions re-created with a left join (R7)

Bodies copied from their live definitions; only `join app.league l` → `left join app.league l` changes. Return types unchanged.

| Function | Latest body | Null column |
|---|---|---|
| `app.lookup_admin_invite(bytea)` | migration 52 | `league_name` |
| `app.my_coached_teams()` | migration 48 | `league_name` |

Also re-created (stage 5): `app.notice_purpose(app.notice_kind)` from migration 44's body with `org_league_changed` added to the `admin_notices` list. Without it the kind falls through to `guardian_notices`, so admins would need guardian-notice consent for its push (pinned by `061_admin_consent.sql`).

### 2.4 Unchanged on purpose

- `ops.rename_league`: still collects the league's orgs at rename time (F5), so an org that left isn't told (FR-009).
- `league_select` policy and `authz.my_admin_area_league_ids_mfa()`: follow the org's current league per statement (FR-010).
- `app.org_time_zone`: doesn't read the league (R10).

## 3. Audit and activity

| Action | `league_id` | `organization_ids` | before | after |
|---|---|---|---|---|
| `org.created` (no league) | null | `[org]` | – | `{name, leagueId: null}` |
| `org.league_changed` | the league after; the league before when leaving | `[org]` | `{leagueId, leagueName}` (nulls for none) | `{leagueId, leagueName, orgName}` (nulls for none) |

Activity sentences (`@sm/domain` org activity text; the actor renders as "The Sports app team" (param `actorName` stays "Sports app team"); `<org>` is the org whose activity it is):

| before | after | Sentence |
|---|---|---|
| null | L | `The Sports app team added <org> to <L>` |
| L | null | `The Sports app team took <org> out of <L>` |
| L1 | L2 | `The Sports app team moved <org> from <L1> to <L2>` |

Notice text (`noticeText.ts`, `org_league_changed`): the same three sentences with a full stop, built from `orgName`, `oldName`, `newName`. Target `admin_org` (computed server-side as for `org_renamed`).

## 4. API reads (`apps/api/src/db/queries`)

- `admin.ts` `listOrgs` and `getOrgDetail`: `left join app.league`; `league: r.league_id === null ? null : {id, name}`.
- `admin.ts` `lookupAdminInvite`: drop the `league_name !== null` condition; `leagueName: r.league_name` (null allowed).
- `admin.ts` `toActivityItem`: `org.league_changed` → `changes: [{field: 'league', before: before.leagueName ?? null, after: after.leagueName ?? null}]`.
- `coach.ts`: `leagueName: row.league_name` (null, no longer `""`).

## 5. Tests (owners in plan's lanes)

- pgTAP `010`: notice kind list, audit action list, `ops` function list and grants.
- pgTAP `059` (operator): create without a league; join, leave, move; refusals (unknown org or league, unchanged, mismatch); one audit entry and one notice per admin per change; non-admin staff get none; rename after leaving notifies nobody in the org that left.
- pgTAP new `074_standalone_org.sql` (R8): isolation of a standalone org over `seed_world()` plus Wimberley; league row reads before and after join and leave; `lookup_admin_invite` and `my_coached_teams` return the standalone org's rows with a null league name.
- API integration: new `standalone-org.test.ts`; `operator-cli.test.ts` for the three commands and `orgs:list` "No league".
- Contracts/domain unit tests: nullable leagues; three activity sentences.
- Mobile jest: org page, Admin list row and accept screen with a null league (no line, no gap); the three notice sentences.
