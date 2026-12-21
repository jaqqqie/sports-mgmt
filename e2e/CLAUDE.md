# e2e

Maestro phone flows (`flows/`), their runner, and the test selection (`selection/`).

## When to write a flow

- Only for a journey across screens, or for what needs a real device (push, deep links, the keyboard, the largest text on a real screen). Screen details belong in component tests in `apps/mobile`.
- While the UI is being reworked, don't add flows for screens that are about to change. List the flows a change breaks in the brief's "Deferred" section; they are repaired in one pass.

## Writing and running

- Every flow names its areas in `tags:`; the PR check chooses flows by them (`selection/areas.ts`). An untagged flow fails `scripts/verify --quick`.
- Take test ids from the component tests or the screen's code; never invent a second name for an element.
- Seed data must work at any hour of the day, org time: "today" and "in two hours" break late in the evening.
- `scripts/verify --flows <words>` matches words as substrings of flow names: use the full prefix (`roster-010-us1`), and remember the accessibility flows also need the dark and largest-text passes.
- If a change moves where the app lands (after sign-in, relaunch or a link), renames a tab or a test id, or edits a shared step in `flows/_lib/`, list every flow that waits for the old screen or calls that step, and run those with `--flows` before any full check.
- Before fixing a failing flow, run it without your change (`E2E_LOOK=calm scripts/verify --flows <flow>` for a look change, otherwise on `main`). A failure that happens anyway goes in `docs/release-blockers.md`, not in your change.
- A full run owns the simulators and resets the database: never start one beside another project's simulator work, and say how long it should take when you start it.
