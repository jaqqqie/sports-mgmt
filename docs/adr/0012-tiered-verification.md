# 0012. Tiered verification: precise PR check, full suite overnight

- Status: Accepted (2026-12-09, with PR B: the PR-check tier; the overnight tier is deferred, see the amendment)
- Date: 2026-12-01
- Feature: specs/003-precise-testing
- Amendment (2026-12-09, with PR B): the overnight tier is **deferred** by the user until the features and the phone-test rebalance are finished (another project shares the simulators, and the flows are about to change). Until it ships, phone tests the PR check doesn't choose run only in `scripts/verify --all`, before a release or when the user asks; a regression outside a PR's areas is found at that run, not the next morning. To narrow that gap, a changed file also selects the areas of every file that imports it (transitively, stopping at `shared` files). The overnight sections below stay as the target design.
- Amendment (2026-12-09, 003b): the PR check also chooses the **API integration tests** by area, with the same map and import expansion. Each integration file names its areas on line 1; only changes that can reach the server count (the API, the database, `packages/contracts` and `packages/domain`, root build files); shared server code, the test helpers and root build files run all of them; six cross-org security files run with every chosen set. The database (pgTAP) tests still run in full. Unchosen integration files run in `--all`. Measured: 22 min for all 88 files; a one-area change about 2–7 min.
- Supersedes: [0006](0006-monorepo-tooling-and-verify-contract.md)'s PR rule (Amendment 2026-11-30, "Before a PR: full `scripts/verify` (core set)"). The rest of 0006 stands: tooling, `--fast`, `--quick`, `--flows`, the Turbo task graph.

## Context

- The full check before every PR took 2 h 18 min after 002 (2026-12-01), 2 h 12 min of it e2e. After 001 it took 1 h 15 min. Every feature adds about an hour.
- One laptop, one simulator at a time, one local Supabase stack (spec FR-011). GitHub's macOS runners can't run Docker, so a cloud run needs a different database setup, which is deferred.
- All 51 flows signed in through the email-code screens: about 29 s of a 111 s average run. Only about a dozen flows are about sign-in.
- The constitution says "`scripts/verify` is the single definition of green". It doesn't say what that command must run.

## Decision

- **Three tiers, one script:**
  - `scripts/verify` is the **PR check** and the only green for a PR. It runs every non-phone check: static checks, typecheck, lint, unit, jest-expo, release-bundle check, pgTAP, DB lint and advisors, API integration. It then runs the phone tests **selected from the branch's changes** against the merge base with `origin/main` (uncommitted and untracked files included), plus a short list of core journeys, and prints what it chose and why.
  - `scripts/verify --all` runs every check and every phone test on every phone setup. It's the release check (release-blockers item 6) and the overnight check.
  - `--quick`, `--fast` and `--flows` are unchanged and never green. `--quick` now also fails on unmapped files and untagged flows.
- **Selection** comes from one map file, `e2e/selection/areas.ts`. It sends every repository path to areas, `shared` or `none`, and every flow's `tags:` names its areas.
  - A `shared` change (app shell, UI kit, API client, session storage, authz/RLS migrations, runner, build and dependency files) runs every flow on iPhone 15.
  - Only `none` changes (docs, specs, agent tooling, tests) run no phone tests.
  - A file that no rule matches fails the check.
- **Overnight run:**
  - A user-installed LaunchAgent runs `scripts/verify --all` in a detached worktree of `origin/main` when `main` has changed since the last green run. It runs at 01:00 or the next wake after, on AC power only, waiting for any running check through a lock in the git common dir.
  - Results go to `<git-common-dir>/sm-verify/nightly/latest.json`, and the SessionStart hook shows them.
  - A red or missing result is fixed before new feature work.
- **E2e sign-in shortcut:** flows not about sign-in start from a real session minted by the runner (password grant on the local stack), delivered through a link only the `e2e` build handles (Metro alias), with a release-bundle check proving it's absent elsewhere.

## Alternatives considered

- **Keep the full check before each PR** (0006): 2 h+, growing about 1 h per feature.
- **Run e2e only overnight, none on PRs:** a PR could break a flow in its own area and merge green.
- **Parallel simulators:** the machine can't (spec).
- **Cloud e2e (EAS Workflows, macOS CI):** no Docker on GitHub's Macs, and it costs money. Deferred to before launch.
- **Selecting by Turbo's affected-package graph:** too coarse. Almost every change touches `@sm/mobile`, which would select every flow.

## Consequences

- PR wait becomes about 15–30 min for a one-area change (estimate, plan D6) instead of 2 h+, and grows with the size of the touched area, not with the whole suite.
- A flow outside the selection that breaks is found the next morning, not at the PR. Small-screen (SE), largest-text and iPad regressions in non-shared changes move from the PR to overnight and release. That's accepted as part of this decision, and partly so already under 0006 for non-smoke SE flows.
- Every new source file must be claimed in the area map, and every new flow tagged. `--quick` enforces it.
- Release = a green `--all` on the release commit. An overnight green on that exact commit counts.
- The overnight run shares the stack, port 8787 and the simulators with daytime work. It must not overlap a running check (the lock), and it stops the stack when done.
- Revisit when CI with a macOS e2e runner exists (run `--all` there per merge), or when the PR check passes 30 min on typical changes (split areas, prune duplicate flows).
