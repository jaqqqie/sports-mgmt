# 0013. Org-local dates: the server decides "today" in the org's time zone

- Status: Accepted (2026-12-02)
- Date: 2026-12-01
- Feature: specs/004-seasons-divisions

## Context

- 004 FR-003: a season is Upcoming, Current or "Ended <date>" by **today in the org's time zone**, America/Chicago for every org for now (spec Assumptions). A per-org setting comes with the first org outside that zone or with the league layer.
- Later slices need the same notion: registration windows and deadlines, age cutoffs ("as of" dates), game days, and rules "in force on its date" (constitution X).
- The app avoids `Intl` on purpose (`apps/mobile/src/features/common/format.ts`); Hermes' time-zone data would be a new thing to verify. A phone's clock and zone belong to the person holding it, not to the org.
- Tests must be able to fix the clock.

## Decision

- **Calendar dates are `date` values**, never timestamps: season start/end, "as of" dates and, later, deadlines and cutoffs. On the wire they are `YYYY-MM-DD` strings; comparing them as strings is comparing them as dates.
- **The database is the clock for org dates.** `app.org_today(p_org uuid, p_at timestamptz default now()) returns date` = `(p_at at time zone app.org_time_zone(p_org))::date`. `app.org_time_zone(p_org)` is the only place an org's zone is resolved; today it returns `'America/Chicago'`. When a per-org setting arrives it reads `app.organization.time_zone` there, and nothing else changes.
- **Derived states are pure functions with `today` as an argument**, in `@sm/domain` (e.g. `seasonStatus(startDate, endDate, today)`). The API reads `org_today` once per request and sends the result (and `today`) to the app. The app never computes org-calendar state from the phone's clock.
- **Fixed clock in tests**: pgTAP passes `p_at`; unit tests pass `today`; integration tests read `today` from the response and build data relative to it.

## Alternatives considered

- **The app computes "today" with `Intl.DateTimeFormat(…, { timeZone })`**: depends on Hermes' ICU data and the phone's clock; two phones could disagree. Rejected.
- **A `time_zone` column on `app.organization` now**: a setting with one allowed value, plus a pinned catalog change in 002's tests for nothing. Deferred to the slice that needs a second zone.
- **API computes with Node's `Intl`**: works (Node has full ICU), but then pgTAP couldn't test the same rule the commands will use for deadlines.

## Consequences

- One rule for every slice that asks "what day is it for this org".
- A screen left open over midnight shows yesterday's status until it refetches (refresh on focus covers it).
- Adding a per-org zone is one column and one function body; every caller already passes the org.
- Anything that needs an instant ("the deadline is 11:59 PM org time") converts with the same zone function, server-side.
- `app.org_today` is SECURITY DEFINER and callable by any signed-in user with no admin check. That reveals nothing while every org shares one zone; **when a per-org zone arrives, add an org-membership check (or read the zone through RLS)**, or any signed-in user can learn any org's time zone (security review, 2026-12-02).

## Amendment (Accepted, 011 plan gate, 2026-12-06, specs/011-schedules): wall-clock times

- **Event times are org-local wall times**, stored as `date` + `time` (`event_date`, `start_time`, `end_time`, `arrive_time` on `app.team_event`). On the wire they are `YYYY-MM-DD` and `HH:MM` (24 h). A 6:00 PM practice stays 6:00 PM across a clock change, because the wall time is the record.
- **Instants are derived, never entered.** A BEFORE trigger sets `starts_at` and `ends_at` (`timestamptz`) with `app.org_local_instant(org, date, time)`, which reads the zone from `app.org_time_zone` (still the only place a zone is resolved):
  - `v := (date + time) at time zone tz`;
  - if `v` read back in `tz` isn't the same wall time, the time **doesn't exist** (the spring gap). The function returns null and the command refuses the field (`<field>:nonexistent`);
  - if `v - 1 hour` also reads back as the same wall time, the time is in the **repeated** autumn hour, and the **first** of the two (daylight time) is taken;
  - otherwise `v`.

  Postgres on its own reads both cases as standard time (the second reading, and a shifted gap time), which is why this function exists.
- **"Ended" and "to come" use the server clock**: an event has ended when `ends_at <= now()`, and is to come otherwise (in progress included). Reads take `p_at timestamptz default now()` so tests fix the clock. The API also sends `today` (`org_today`) for week labels; the phone never decides either.
- **Consequences**:
  - When a per-org zone arrives, a zone change must recompute `starts_at`/`ends_at` for that org's rows in the same transaction. A plain `update … set event_date = event_date` does **not** work: `app.team_event_derive` refuses updates to ended, cancelled and archived events, and every update needs an audit entry. The zone change needs a dedicated `ops.` function that sets the instants directly behind a transaction-local flag the trigger checks, writing one audit entry per org (011 security review).
  - The one-hour step assumes a one-hour clock change, true for every US zone. A zone with a 30-minute change would compare offsets instead.
  - Times are whole minutes (CHECK). An event can't cross midnight (`end_time > start_time`).

## Amendment (Accepted, 012 plan gate, 2026-12-07, specs/012-team-chat): instants shown to people

- Chat posts, reports and their edits are **instants** (`timestamptz`), not wall times. Every read that shows one to a person also returns its org-local `localDate` (`YYYY-MM-DD`) and `localTime` (`HH:MM`), computed in SQL with `app.org_time_zone`, plus the org's `today` (`app.org_today`). The phone builds "4:12 PM", "Yesterday", "Sat", "Aug 28" and the day separators from those strings in `@sm/domain`, without `Intl`. It uses the ISO instant only for durations (5-minute grouping, the 15-minute edit window).
- An adult in rooms of two orgs gets each room's own `today`, so the labels stay right when a per-org zone arrives.
