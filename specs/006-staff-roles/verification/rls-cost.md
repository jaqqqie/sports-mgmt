# RLS cost probe (research R3; plan risk R2)

**Measured 2026-12-02.** Local Supabase (Postgres 17, Docker on the dev Mac). The script is quickstart §4: `tests.seed_world()` in a transaction, acting as `hal` (an MFA-checked admin), each query run 7 times. No agents or tests were running alongside it.

`main` was measured at 53fcbb5 in a temporary worktree, using the same script and the same helpers from that tree. The local DB was then reset back to this branch (migration 49).

| Query (as hal) | `main` median (min–max) | `006-staff-roles` median (min–max) | Ratio |
|---|---|---|---|
| `select * from app.team where season_id = <Fall 2027>` | 1.29 ms (1.19–1.55) | 1.57 ms (1.27–2.17) | 1.22× |
| `select * from audit.entry where organization_ids @> array[<Chargers>]` | 2.00 ms (1.83–2.09) | 2.05 ms (1.97–2.53) | 1.03× |

**Result:** both ratios are under the plan's 2× flag, so nothing needs reporting.

**Limits:**
- The test world is small: tens of teams and hundreds of audit rows. These numbers show the per-row cost of the permission functions is small. They don't show how it behaves at production size.
- The permission functions are `STABLE` and are called through `(select …)` in each policy, so they run once per statement, not once per row.
- Re-measure when a production-size seed exists.
