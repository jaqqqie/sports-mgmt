# Feature Specification: Choose API integration tests from a branch's changes

**Feature Branch**: `003b-integration-selection`

**Created**: 2026-12-09

**Status**: Approved by the owner 2026-12-09

**Input**: User description: "Choose API integration tests from a branch's changes, like 003 PR B chose phone tests. Today scripts/verify runs all 88 test files in apps/api/test/integration one at a time: 22.4 min of the 24.4 min before the first phone test on every PR check. Reuse the area map; a PR check runs only the files for the changed areas, all of them when shared code changes, and `scripts/verify --all` runs all. Goal: a one-area PR check back to about 15–30 min (SC-001 of 003). Cross-area DB regressions then wait for `--all` before a release."

## Who this is for

The owner and the agents who run the PR check (`scripts/verify`) several times per feature. 003 cut the phone tests a PR runs; this cuts the other big fixed cost, so the time targets the owner set in 003 (SC-001: about 20 min for a small area, 30 for a mid-size one, 35 for the largest) can hold.

## Why (measured, not estimated)

- T033 (2026-12-09, load about 4 at the start): the PR check spent **24.4 min before the first phone test**, 22.4 of them in the API integration tests (`verification/timings.md` of 003). 003's plan had assumed about 6.
- The 88 integration test files run one after another, because they share one local database. A PR changing one area runs all of them.
- Per-file times (measured 2026-12-09 at load about 3, `verification/integ-times.md`): 22 min 11 s wall clock, of which 18.6 min is the files themselves and 3.6 min start-up and per-file set-up (about 2.5 s a file). By file-name prefix the largest groups are rosters (about 4.1 min), staff with office staff (about 4.4 min) and registrations (about 2.1 min); 29 of the 88 files take under 10 s each.

## User Scenarios & Testing *(mandatory)*

### User Story 1: The PR check runs only the integration tests the change can affect (Priority: P1)

An agent finishes a rosters change and runs the PR check. The check works out which areas the branch changed (the same map 003 uses for phone tests) and runs only the integration test files that cover those areas. It prints which files it chose and why, next to the phone-test report. A change to shared server code, the database's shared parts or the test harness runs all of them; a change that can't reach the server (a phone screen, phone-test tooling, docs) runs none.

**Why this priority**: it is the whole feature; every later PR (the UI redo included) pays the 22 minutes until it lands.

**Independent Test**: on a scratch branch, change one rosters server file and run the plan-only mode: it lists only the rosters integration files (plus those of areas that import the changed file); change a shared file and it lists all; change only a phone screen and it lists none.

**Acceptance Scenarios**:

1. **Given** a branch that changes only one area's server code (a route, a query or a migration of that area), **When** the PR check runs, **Then** it runs that area's integration files plus the core security set (FR-009) and no others, and its report names the changed file and the area.
2. **Given** a branch that changes a shared server file, a shared migration, the shared packages, the API's build or test configuration, or the integration test helpers, **When** the PR check runs, **Then** it runs every integration file and says why.
3. **Given** a branch that changes only phone code, phone-test tooling or documentation, **When** the PR check runs, **Then** it runs no integration files and says so.
4. **Given** a branch that changes an integration test file itself, **When** the PR check runs, **Then** that file runs, whatever its areas.
5. **Given** `scripts/verify --all`, **When** it runs, **Then** every integration file runs, as today.
6. **Given** a new integration test file that names no area, or names one that doesn't exist, **When** the fast check (`--quick`) runs, **Then** it fails and names the file.

### Edge Cases

- A changed file the map doesn't know already fails `--quick` (003); the integration choice never runs on an unmapped file.
- A branch whose changes select integration files of several areas runs the union, each file once.
- An integration file that covers several areas (for example an isolation test across orgs and leagues) names them all, and runs when any of them changes.
- Selection finds no base to compare against (no `origin/main` or `main`): the check fails with that reason, as the phone selection does, rather than running nothing.
- A selected run that turns out to be empty (the area has no integration files) passes the step and says "none for these areas", not "green" for files that never ran.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every integration test file MUST name the areas it checks, using the 18 area names of 003's map. Reading a feed (org activity, notices, `/me`, `/teams`) only to check a result doesn't count as checking that area, unless the file is about that feed (owner's decision 2026-12-09). A file with no areas, or an unknown area, MUST fail `--quick`, naming the file. The test helpers (setup, harness, shared utilities) are not test files and name none.
- **FR-002**: The PR check MUST choose integration files from the branch's changes against `main` with the same map and import expansion the phone selection uses, with three differences:
  - a change that can't reach the server (phone app code, phone-test tooling, flow files) chooses no integration files, even when it would choose phone tests;
  - a change to the integration test helpers or the API's test configuration chooses every integration file;
  - a changed integration file is chosen by name.
- **FR-003**: A change the map calls **shared** for the server or database (shared server code, shared migrations, the shared packages the server imports, the API's build files) MUST choose every integration file.
- **FR-004**: `scripts/verify --all` MUST run every integration file, and `--e2e-all` with it.
- **FR-005**: The PR check MUST print the integration choice before running it: the mode (`none`, `selected` or `all`), the files and the reason, in the same report as the phone choice.
- **FR-006**: The plan-only mode that prints the phone choice without running it MUST print the integration choice too.
- **FR-007**: The database tests (pgTAP, including the tenant-isolation matrix of Principle I) MUST keep running in full on every PR check: this feature narrows the API integration tests only.
- **FR-008**: The verification rules MUST say that integration tests the PR check doesn't choose run only in `scripts/verify --all`, in the same places 003 changed (`CLAUDE.md`, the feature skill, the tester agent, ADR 0012 as an amendment, `docs/release-blockers.md`).
- **FR-009** (decided by the owner 2026-12-09): whenever the PR check chooses any integration files, it MUST also run a fixed **core set** of cross-org security tests, whatever the area: `org-isolation`, `league-isolation`, `coach-isolation`, `access-after-removal`, `sc005-admin-gate` and `role-as-data` (about 1 min together, measured). They prove through the server that one org can't see or change another's data (Principle I). In `none` mode (no server change) they don't run.

### Key Entities

- **Integration file's areas**: the list each integration test file declares, the counterpart of a flow's `tags:`.
- **Integration choice**: mode, chosen files and reason for one PR check; printed, and recorded with the run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For a PR that changes one area's server code, the integration step takes at most 6 min on this machine at low load (today 22.2 min), core security set included, measured on the three largest areas (rosters, staff, registration); the per-file times above put them at about 2.5–5 min.
- **SC-002**: A PR that changes only phone code or docs spends no time on integration tests.
- **SC-003**: With 003's phone selection, the PR check for a one-area change meets 003's SC-001 bands (about 20 min for areas of up to 4 phone tests, 30 up to about 10, 35 for the largest), measured once on a quiet machine after merge.
- **SC-004**: Every integration file declares its areas, and the declarations match what the file asserts: checked by review against a sample of at least 20 files, with no file whose areas miss a route it asserts on directly (feed read-backs excepted, FR-001).

## Assumptions

- The integration files keep running one at a time; running them in parallel (a database per worker) is a separate option the owner deferred (retro of 003, option 3).
- A cross-area server regression that only an unchosen integration file would catch is found at the next `--all` run (before a release), not in the PR. The owner accepted this for phone tests in 003 and for integration tests when choosing this option.
- The area names and map stay as 003 decided; this feature adds no areas.

## Out of Scope / Follow-ups

- Parallel integration runs (a database per worker).
- Choosing pgTAP files by area (they take about 1 min in full).
- The overnight `--all` run (003 Story 3, deferred by the owner).
- The phone-test rebalance (with the UI redo).

## Changed after approval

| What | Approved | Now | Why |
|---|---|---|---|
| SC-001 (6 min for the three largest areas) | at most 6 min | measured (T018) 6:03 (staff), 6:29 (registration), 6:29 (admin) for a route change, down from 22:11 | the area tags (T012) put more files on these areas than the plan's prefix estimate; the plan allowed up to about 7 min for the largest area. Undo: narrow those tags in review (until merge) |
| Import expansion for integration (FR-002) | as for phones | kept (**owner's decision 2026-12-09**) | 23 of 192 server files then cost 8–20 min; the owner chose safety over those minutes |
| Tag rule (FR-001, SC-004) | every route a file calls | feed read-backs (org activity, notices, `/me`, `/teams`) excepted, unless the file is about the feed (**owner's decision 2026-12-09**) | the principal's sample found ~25 files reading feeds untagged; tagging them all would put admin changes at about 10.9 min and 53 of 192 server files over 7 min. The 9 files that test another area directly were tagged |
| Server reach (FR-002) | API, database, contracts, domain, root build files | also `packages/test-authenticator`, `pnpm-workspace.yaml` and `e2e/selection/**` run all | review: the integration helpers import the test authenticator; the selector's own changes must test the full set |
