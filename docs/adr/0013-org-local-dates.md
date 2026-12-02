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
