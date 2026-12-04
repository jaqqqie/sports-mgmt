# Quickstart: 008a, an org can stand alone

1. `nvm use && pnpm install`; start the local stack as in `CLAUDE.md` (Docker running); `pnpm exec supabase db reset`.
2. As the operator (`OPERATOR_DATABASE_URL` as `sm_operator`, `specs/002-org-admin-mfa/quickstart.md` §4):
   - `pnpm --filter @sm/api operator org:create --name "Wimberley Youth Football"` → `org <id>` with no league.
   - `… operator orgs:list` → Wimberley under `league: No league`.
   - `… operator admin:invite --org <id> …` → share the link; accept in the app; the accept screen has no bracketed league.
   - `… operator league:create --name "Central Texas Youth Football League"`; `… operator org:join-league --org <id> --league <ctyfl>` → the org page shows the league line; Activity has "The Sports app team added Wimberley Youth Football to Central Texas Youth Football League."
   - `… operator org:join-league` again → `Wimberley Youth Football is already in Central Texas Youth Football League.`, exit 1.
   - `… operator org:leave-league --org <id> --league <ctyfl>` → line gone; notice "… took Wimberley Youth Football out of …".
3. `scripts/verify --quick` while working; `VERIFY_E2E=0 scripts/verify` at stage 6 (not green: e2e skipped, simulator paused).
