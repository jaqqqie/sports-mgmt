# 008a: phone checks (release blocker 23)

| Flow | Covers | Result |
|---|---|---|
| `admin-008-standalone-org` | A standalone org's first admin accepts (no bracketed league), passes the second step, sees the org page with no league line, creates Fall 2027 | pass, iPhone 15 and SE (2026-12-08) |

## First run (2026-12-08)

Run with `scripts/verify --flows admin-008-,admin-008b-` (iPhone 15) and `pnpm --filter @sm/e2e e2e:ios --only
admin-008-,admin-008b- --pass light-se --all --no-retry` (SE), together with 008b's flows (blocker 24). The flow passed
first time on both phones; no change. No a11y tour covers 008a. Load: see 008b's notes.

## Still open (by hand)

- [ ] After `org:join-league`, `org:move-league` and `org:leave-league` on a seeded org, its admin sees one notice per
  change with the sentence from `specs/008-league-layer/contracts/api.md`, and the org page's league line appears,
  changes and disappears on refresh (blocker 23 (b)).
