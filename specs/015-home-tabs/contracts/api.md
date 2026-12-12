# Contracts: 015 Home, Schedule list and the five icon tabs

## API

### `GET /v1/family/events`

The signed-in adult's family events (spec FR-007, research R4). Profile gate only, like `GET /v1/children/{id}/schedules`. No permission key: what it returns is decided by the caller's own children.

Query (`FamilyEventsQuery`, new, in `packages/contracts/src/api/schedules.ts`):

| Param | Schema | Notes |
|---|---|---|
| `cursor` | `z.string().min(1).optional()` | the `nextCursor` of the previous page |
| `limit` | `z.coerce.number().int().min(1).max(100).default(50)` | not `CursorQuery`: its max of 50 stays for the other lists |

Response (`FamilyEventsResponse`, new):

```ts
FamilyEvent = ScheduleEvent.extend({
  team: z.object({ id: Uuid, name: z.string() }),
  /** The event's org's today (ADR 0013): the banner is the events whose `date` equals it. */
  orgToday: IsoDate,
  /** The caller's children on the team, by display name; at least one. */
  children: z.array(z.object({ id: Uuid, name: z.string() })).min(1),
})
FamilyEventsResponse = z.object({ items: z.array(FamilyEvent), nextCursor: z.string().nullable() })
```

`ScheduleEvent` is today's 011 schema, unchanged. Items are events that haven't ended, ordered by start (`starts_at`, then id). A bad cursor is `422 validation_failed` with `fields.cursor: invalid_cursor` (as the chat cursor routes; `packages/contracts/src/errors.ts`). No children or no events: `{ items: [], nextCursor: null }`.

**Tables read under RLS by the route:** none. The route makes one call to the definer function `app.my_family_events`, granted to `authenticated` (feature skill 5d). That function reads `app.season_registration`, `app.child`, `app.team` and `app.team_event` (through `app.team_event_rows`), each limited to the caller's `authz.my_active_child_ids()`.

**Schemas the new fields pass through on the way to the screen** (feature skill 5): `FamilyEvent` → `FamilyEventsResponse` → the mobile `features/home/familyApi.ts` parse → `queryKeys.familyEvents` → `features/home/*`. No notice, push or error-envelope schema changes.

**Names printed:** team name, the caller's own children's display names. The caller can read both today (guardian schedule pages and the Kids list).

### Unchanged reads used by Home

- `GET /v1/me` (avatar initials, Manage visibility: `admin.orgCount + admin.leagueCount > 0 || teams.count > 0`).
- `GET /v1/chat/badge`, `GET /v1/chat/rooms` (the Chat section and tab, as today).
- `GET /v1/children` (the Family list's read): Home and Schedule show "No children yet" when it is empty; with children and no events they show "Nothing scheduled".

## Mobile routes (Expo Router)

| Path | Tab | Screen | Notes |
|---|---|---|---|
| `/(tabs)/home` | Home | `HomeScreen` (new) | the landing route |
| `/(tabs)/home/account`, `…/account/edit` | Home | today's Account pages | moved from `/(tabs)/account` |
| `/(tabs)/home/activity`, `…/activity/[noticeId]`, `…/activity/chat-report/[reportId]`, `…/activity/chat-room/[teamId]` | Home | today's Activity pages | moved from `/(tabs)/activity`; Activity's own `initialRouteName` stays `index` inside `home/activity` |
| `/(tabs)/home/chat/[teamId]` | Home | `RoomScreen` (`context="home"`) | a room opened from Home |
| `/(tabs)/home/kids/[childId]/teams/[teamId]/events/[eventId]`, `…/schedule` | Home | `EventPage`, `TeamSchedulePage` (guardian scope, `stack: "home"`) | R7 |
| `/(tabs)/schedule` | Schedule | `ScheduleListScreen` (new) | |
| `/(tabs)/schedule/kids/[childId]/teams/[teamId]/events/[eventId]`, `…/schedule` | Schedule | as above, `stack: "schedule"` | R7 |
| `/(tabs)/chat/**` | Chat | unchanged | |
| `/(tabs)/kids/**` | Family | unchanged | title "Family", test id `tab-family` |
| `/(tabs)/admin` | Manage | `ManageRoot` (new): My teams + admin row, or today's Admin root | R2 |
| `/(tabs)/admin/orgs` | Manage | today's Admin root list (`AdminList`) | new path, for coach-admins; gated |
| `/(tabs)/admin/teams/[teamId]/**` | Manage | today's coach pages | moved from `/(tabs)/teams/**` |
| `/(tabs)/admin/[orgId]/**`, `/(tabs)/admin/league/**` | Manage | unchanged | gated |

Notice and push targets (`features/notices/openNotice.ts`, `push/handlers.ts`) that named `/(tabs)/activity/…` or `/(tabs)/teams/…` now name the moved paths. A notice opened from a push lands with `home/activity` under it and Home under that (spec contract table).

## Wording (new strings; everything else is today's)

| Where | Text |
|---|---|
| Home heading | `"Saturday, Dec 12"` (phone's date: weekday name, then `monthDay`) |
| Under it | `"2 events today"` / `"1 event today"` / `"Nothing on today"` |
| Card kind | `"Game"` / `"Practice"` |
| Card title | `"<team> · <eventTitle>"`, e.g. `"Hawks 10U · Game vs Riverside"` |
| Card arrive | `"Arrive 8:30 AM"` |
| Card position (spoken) | `", card 1 of 2"` |
| Many cards | `"3 of 9"` |
| No event today, next shown | `"Nothing on today"` heading on the banner, card day `dayLabel(date)` e.g. `"Tue, Dec 15"` |
| Nothing scheduled | title `"Nothing scheduled"`, body `SCHEDULE_EMPTY_BODY` (today's) |
| No children | title `"No children yet"`, body `"Add a child to see their games and practices here."`, action `"Add a child"` |
| Sections | `"Next up"`, `"Full schedule"`, `"Chat"`, `"All chats"` |
| Schedule heading | `"Schedule"` |
| Row child names | `listAnd(names)` (`@sm/domain`), e.g. `"Ava and Ben"` |
| Changed label | `"Changed"` (warning); cancelled `CANCELLED_WORD` (danger) |
| Avatar / bell (spoken) | `"Account"` / `"Activity"` |
| Manage admin row | `"Organizations and leagues"` |
| Tab labels | `"Home"`, `"Schedule"`, `"Chat"`, `"Family"`, `"Manage"` |

## Test ids (new)

`tab-home`, `tab-schedule`, `tab-chat` (kept), `tab-family`, `tab-manage`; `home-title`, `home-avatar`, `home-bell`, `home-banner`, `home-card-<eventId>`, `home-banner-empty`, `home-next`, `home-next-row-<eventId>`, `home-full-schedule`, `home-chat`, `home-chat-row-<teamId>`, `home-all-chats`, `home-no-children`; `schedule-title`, `schedule-day-<yyyy-mm-dd>`, `schedule-row-<eventId>`, `schedule-empty`; `manage-my-teams`, `manage-admin-row`. Also, from the stage-4 tests: `home-banner-dots` (hidden from accessibility, one child per card; the "3 of 9" counter is found by its words); `home-banner` also holds the banner's placeholder card and error box (014 `banner`/`banner-retry` inside it); `home-chat` holds the Chat part's error box. Add a child does `navigate("/(tabs)/kids")` then pushes `/(tabs)/kids/add`. Screens moved as they are keep their ids (`account-*`, `notice-row-*`, `kids-*`, coach and admin ids).
