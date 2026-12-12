# Data model: 015 Home, Schedule list and the five icon tabs

No new tables, columns, enum labels or role rows. No new personal data (constitution II). One new read function.

## `app.my_family_events`

```sql
create function app.my_family_events(
  p_after_at timestamptz, p_after_id uuid, p_limit int, p_at timestamptz default now())
returns table (<the E columns of app.team_event_rows>, team_name text, org_today date, children jsonb)
language sql stable security definer set search_path = ''
```

- **Teams:** `distinct team_id` from `app.season_registration` where `child_id in (select authz.my_active_child_ids())`, `status = 'active'` and `team_id is not null`. Same rule as `app.my_child_schedules` (migration 69).
- **Events:** `app.team_event_rows(array(<teams>), p_at)` where `not ended`. The cursor clause is `(p_after_at is null or (starts_at, id) > (p_after_at, p_after_id))`. Ordered by `starts_at, id`, limited to `p_limit + 1`. The API trims the extra row and makes `nextCursor` from the last kept row.
- **`children`:** `jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(c.preferred_name, c.first_name)) order by coalesce(c.preferred_name, c.first_name), c.id)` over the caller's active children with an active registration on the event's team.
- **`org_today`:** `app.org_today(t.organization_id, p_at)`.
- **Grants:** `revoke all … from public; grant execute … to authenticated`. Not granted to `api_service` directly (NOINHERIT, CLAUDE.md).
- **Index used:** `team_event_by_team (team_id, starts_at, id)` (migration 68). No new index unless stage 6's timing on seed data says so.

## Functions that branch on anything this feature adds

None. No enum label, role row or permission key is added (feature skill 5b).

## Who may see what (feature skill 5c)

A guardian already sees these events, team names and their own children's names on the per-child pages. The new reader sees exactly those columns (the E columns, team name, org today, own children's id and display name) and no others: no audience, history, who-changed or other families' children.

## pgTAP (`supabase/tests/database/101_family_events.sql`)

Two orgs and two families. It checks:
- a guardian sees exactly the union of `my_child_schedules`' teams' upcoming events;
- the other family sees none of them;
- a removed guardian, a withdrawn registration and a registration with no team give no rows;
- siblings on one team give one row whose `children` holds both, in name order;
- ended events are left out;
- the cursor is strict (no repeats, no gaps across pages, with two events at the same `starts_at`);
- `has_function_privilege('authenticated', …)` is true and `has_function_privilege('anon', …)` is false.
