# Implementation Plan: Choose API integration tests from a branch's changes

**Branch**: `003b-integration-selection` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Extend 003's selection (`e2e/selection/`) with an integration choice computed from the same changed files, map and
import graph. `scripts/verify` asks for both choices once, before the integration step, runs the chosen integration
files by exact path, and reuses the phone choice for the e2e step. Each integration test file declares its areas in a
first-line comment; `--quick` checks the declarations. `--all` runs everything, as today.

## Technical Context

- Node 22.23.5 runs the selection CLI as plain `.ts` (003 S6); tests are node:test via `tsx --test` in `e2e/`. No new
  dependency.
- Integration tests: `apps/api`, `vitest run test/integration`, `fileParallelism: false`, 88 test files and 10 helpers
  (`_*.ts`, `setup.ts`, `global-lock.ts`). Only `@sm/api` has a `test:integration` task; turbo doesn't cache it.
- Measured (`verification/integ-times.md`, load about 3): 22 min 11 s wall clock; files 18.6 min; start-up and per-file
  set-up about 2.5 s a file.

## Decisions

**D1. How a file declares its areas: a first-line comment.** `// areas: rosters, teams` on line 1 of every
`apps/api/test/integration/*.test.ts`. Same rule as flow tags (003 C2): name the areas the file asserts, not the ones
its set-up passes through. Considered: a map file in `e2e/selection/` (one more list to keep in step with renames,
and the file's author doesn't see it); vitest `describe` tags (vitest 4 has no file-level tags that the CLI can read
without running the file).

**D2. Which changed files reach the server.** A changed file counts for the integration choice only if it's under:
`apps/api/` (except `apps/api/test/unit/`), `supabase/` (except `supabase/tests/`), `packages/contracts/`,
`packages/domain/`, or one of the root build files (`package.json`, `pnpm-lock.yaml`, `tsconfig.base.json`,
`turbo.json`, `.nvmrc`, `scripts/verify`). Everything else (the phone app, `packages/theme`, `e2e/**`, docs) chooses
nothing. A reaching file is then classified with 003's `classify()`:
- `shared` or unmapped → **all** (the unmapped case already fails `--quick`);
- areas → those areas, then 003's reverse-import expansion over the same importer map (a server file imported by
  another area's route adds that area);
- `none` → nothing, with the exceptions below.

Exceptions, checked first:
- a changed integration test file (`apps/api/test/integration/*.test.ts`) → that file, by name;
- a changed integration helper (`apps/api/test/integration/` files that aren't `*.test.ts`),
  `apps/api/vitest.config.ts`, `packages/test-authenticator/**` (the helpers import it), `pnpm-workspace.yaml` or
  `e2e/selection/**` (the selector itself) → **all** (added after review, 2026-12-09).

**D3. The core security set (FR-009, owner's decision).** `INTEG_CORE` in `e2e/selection/areas.ts`, next to `CORE`:
`org-isolation`, `league-isolation`, `coach-isolation`, `access-after-removal`, `sc005-admin-gate`, `role-as-data`.
It joins every `selected` choice. `--quick` fails if a name in it has no file.

**D4. Code location.**
- `e2e/selection/integ.ts` (new, pure): `selectInteg(input) → { mode: "none" | "selected" | "all", files, report }`.
  Its input is `{ changed, files: { name, areas }[], importers? }`.
- `e2e/selection/select.ts`: the import-expansion loop moves into an exported `expandAreas(areaFiles, importers)`,
  used by both choices (no behaviour change for phones; its tests stay green unchanged).
- `e2e/selection/integfiles.ts` (new): reads `apps/api/test/integration/*.test.ts` and their `// areas:` lines.
- `e2e/selection/check.ts`: adds the integration declarations and `INTEG_CORE` to `check` (so `--quick` covers them)
  and to `check-files` (an edited test file).
- `e2e/selection/cli.ts select`: one run prints both reports and adds two stdout lines, `INTEG_MODE=` and
  `INTEG_FILES=` (comma-separated base names), after the four `E2E_*` lines.

**D5. Running the chosen files.** `scripts/verify` calls `cli.ts select` once, before the `integration` step, and keeps
both results (the e2e step stops calling it again). For `selected`, it runs
`pnpm --filter @sm/api exec vitest run test/integration/<a>.test.ts …` (exact paths: vitest treats arguments as
substring filters, and `test/integration` alone would match every file, so the package script can't take the list).
For `all` or `--all`, the step runs as today (`turbo test:integration --concurrency=1`). For `none` it prints
"no integration tests (no server change)" and skips. The failing-files summary and the DB reset after the step stay.
A guard compares the file count vitest reports with the count chosen and fails on a mismatch, so a filter that
matched extra or fewer files can't pass silently.

**D6. Plan-only mode.** `scripts/verify --e2e-plan` (003's undocumented test seam) prints the integration choice and
the command it would run, then the phone choice; it runs neither. Renamed in the help text only as "plan".

**D7. Rule text (FR-008).** `CLAUDE.md` (verification contract: integration tests the PR check doesn't choose run only
in `--all`), `.claude/skills/feature/SKILL.md` (stage 6 time), `.claude/agents/tester.md` (new integration files
declare `// areas:`), ADR 0012 (amendment), `docs/release-blockers.md` item 6 (`--all` also runs every integration file).

## Budget (from the measured per-file times)

| Change | Files | Estimate |
|---|---|---|
| docs, phone code, phone-test tooling | 0 | 0 (was 22 min) |
| one small area (chat, schedules, seasons) | about 5–10 + core 6 | about 2–3 min |
| rosters (largest by time) | about 10 + core | about 5.5 min |
| staff incl. office staff | about 15 + core | about 6 min |
| shared server code, helpers, root build files | 88 | about 22 min (as today) |

The core set's own time is 46 s plus set-up. Staff sits at the SC-001 limit (6 min); if tagging puts more files on it,
the plan's answer is to accept up to about 7 min for that one area and say so at the gate, not to drop core files.
Estimates exclude load; SC-003's end-to-end check is measured after merge.

## Constitution Check

- **I. Tenant isolation:** the pgTAP persona × table matrix still runs in full on every PR check (FR-007), and the API
  core security set runs on every server change (FR-009). A cross-area leak that only an unchosen file would catch
  waits for `--all`, which the owner accepted.
- **Development workflow (verify is the only green):** the PR check stays `scripts/verify`; `--all` is unchanged and
  is the release check. No principle is weakened; nothing to justify.
- Other principles (II–XIII): not touched (tooling only).

## Project Structure

```text
specs/003b-integration-selection/
  spec.md  plan.md  tasks.md  verification/integ-times.md
e2e/selection/
  integ.ts  integfiles.ts           (new)
  select.ts  check.ts  cli.ts  areas.ts   (changed)
e2e/test/selection/
  integ.test.ts  integfiles.test.ts (new); check.test.ts, verify-wiring.test.ts (extended)
apps/api/test/integration/*.test.ts (88 files: first line `// areas: …`)
scripts/verify  CLAUDE.md  docs/adr/0012-tiered-verification.md  docs/release-blockers.md
.claude/skills/feature/SKILL.md  .claude/agents/tester.md
```

## Lanes

1. **L1 selection code** (`e2e/selection/**`, its tests): D2–D6's TypeScript.
2. **L2 declarations** (`apps/api/test/integration/*.test.ts` first lines only): read each file, tag what it asserts.
   Independent of L1 except for the comment format (D1, fixed here).
3. **L3 verify and rule text** (`scripts/verify`, docs): after L1's CLI output is in place.

## Risks

- **Tags that miss an area** let a regression through to `--all`. Mitigation: the tag rule, review of a 20-file
  sample (SC-004), and the core set.
- **vitest filter semantics** (D5): exact paths plus the count guard.
- **Import expansion from shared helpers** inside `apps/api/src` could widen choices more than expected; the plan-only
  mode on three scratch changes (one per largest area) checks the actual lists before the gate of stage 6.
