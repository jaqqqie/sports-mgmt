# Contracts: 008a, an org can stand alone

No new route. Every change below is in `packages/contracts/src`; the API lane produces it and the mobile lane consumes it (one lane owns contracts + API, see plan).

## Changed schemas

| Schema (file) | Field | Before | After |
|---|---|---|---|
| `OrgSummary` (`api/admin.ts`) — `GET /v1/admin/orgs` | `league` | `{ id, name }` | `{ id, name } \| null` |
| `OrgDetail` (`api/admin.ts`) — `GET /v1/admin/orgs/{orgId}` | `league` | `{ id, name }` | `{ id, name } \| null` |
| `AdminInviteLookupResponse` valid branch (`api/admin.ts`) — invite lookup | `leagueName` | `string` | `string \| null` |
| `CoachTeamDetail` (`api/staff.ts`) | `leagueName` | `string` (`""` when none) | `string \| null` |
| `NOTICE_KINDS` / `NoticeKind` (`api/notices.ts`) | new label | – | `org_league_changed` |
| `NoticeParams` (`api/notices.ts`) | – | unchanged: `orgName`, `oldName`, `newName`, `actorName`, `actorKind` already allowed | – |
| `ORG_AUDIT_ACTIONS` (`api/admin.ts`) → `OrgActivityItem.action` | new action | – | `org.league_changed` |
| `ActivityChangeField` (`api/admin.ts`) → `OrgActivityItem.changes[].field` | new field | – | `league` (before/after: league name or `null`) |

The path of each new key to the screen:
- **Notice**: DB `app.notify_org_admins` params → `audit`/`app.notice` row → API `notices.ts` `toItem` (params passed through `NoticeParams`, strict) → `NoticeItem` → `noticeText.ts`. `NoticeParams` is strict; no new key is sent, so nothing is stripped.
- **Activity**: `audit.entry` before/after → API `admin.ts` `toActivityItem` → `OrgActivityItem` (`action` from `ORG_AUDIT_ACTIONS`, `changes[].field` from `ActivityChangeField`, values `ActivityChangeValue.nullable()`) → `@sm/domain` org activity text → `ActivityCard` / activity page.
- **Push**: constant body (`push.ts`), unchanged.

## Wording

| Where | League | No league |
|---|---|---|
| Admin org list row | subtitle = league name | no subtitle |
| Org page | line under heading (`org-league`) | no line, no space |
| Invite accept (admin role) | `… invited you to be an admin of <org> (<league>).` | `… invited you to be an admin of <org>.` |
| Invite accept (other roles) | `… invited you to join <org> (<league>).` | `… invited you to join <org>.` |
| Notice / activity, added | `The Sports app team added <org> to <league>` (+ `.` in notices) | |
| Notice / activity, taken out | `The Sports app team took <org> out of <league>` | |
| Notice / activity, moved | `The Sports app team moved <org> from <old> to <new>` | |
| Operator `orgs:list` | `league: <name> (<id>)` | `league: No league` |

## Operator CLI (`apps/api/src/operator/commands.ts`)

| Command | SQL | Output |
|---|---|---|
| `org:create --name "<name>" [--league <id>]` | `ops.create_org(league or null, name)` | `org <id>` |
| `org:join-league --org <id> --league <id>` | `ops.set_org_league(org, null, league)` | `org <id> added to <league name>` |
| `org:leave-league --org <id> --league <id>` | `ops.set_org_league(org, league, null)` | `org <id> taken out of <league name>` |
| `org:move-league --org <id> --from <id> --to <id>` | `ops.set_org_league(org, from, to)` | `org <id> moved from <a> to <b>` |

On `SM001` the CLI reads the org's current league (and the league names through `ops.list_leagues()`) and prints one of: `Not found.` (org or league unknown), `<org> is already in <league>.`, `<org> has no league.`, `<org> is in <league>, not <expected>.`; exit code 1, nothing changed.

Refusal precedence (stage 5): unknown org or named league → `Not found.`; `from = to`, or a join to the league the org is in → `<org> is already in <league>.`; current league none → `<org> has no league.`; a join while in another league → `<org> is already in <current>.`; otherwise `<org> is in <current>, not <from>.`
