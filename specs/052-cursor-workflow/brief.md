# 052 — The leanflow workflow for Cursor agents

**Lane:** quick

## What and why

A collaborator builds with Cursor cloud agents. Cursor can't load the leanflow plugin, so his agent skipped the brief, rebuilt components the app already has and merged without the checks (PRs #90, #91). This puts the same steps into files Cursor does read, kept in this repo, so his agent writes a brief first, reuses what exists and runs the checks.

## Done when

- A1. Typing `/quick <description>` in Cursor starts the fast lane: read the code, write `specs/NNN-name/brief.md` from `specs/_brief-template.md`, paste it and stop for a yes, then build with tests, run `scripts/verify --quick`, report.
- A2. Typing `/feature <description>` in Cursor writes a full-lane brief and stops. It says only the owner approves it and that the build happens in Claude Code.
- A3. An always-applied Cursor rule states, in under 250 words: pick a lane before any change; no code before an approved brief; reuse `apps/mobile/src/ui` and `packages/theme` before adding a component, token, font or image; anything new of those is named in the brief; say what was not run; never merge.
- A4. The Cursor guard refuses the same shell commands and secret-file reads as the leanflow guard. A test script feeds it sample inputs (blocked and allowed) and runs inside `scripts/verify --quick`.
- A5. After a file edit, Cursor runs `scripts/verify --fast <file>`; when the agent finishes, `scripts/verify --quick`. Failures are shown to the agent as far as Cursor allows.
- A6. `CLAUDE.md` tells a Cursor agent to use `/quick` and `/feature` in place of the plugin, within its 800-word limit.
- A7. `docs/cursor.md` gives the collaborator five plain steps: what to type, what he will be asked, and how to check that the skills and hooks loaded.

## Out of scope

- Pull request checks on GitHub (quick check, brief required). Next brief.
- Changes to the leanflow plugin repo.
- Subagents, tests-first and the security review in Cursor: the full lane stays in Claude Code.
- Rolling back or fixing PRs #90 and #91.

## What changes

- **New files:** `.cursor/skills/quick/SKILL.md`, `.cursor/skills/feature/SKILL.md`, `.cursor/rules/workflow.mdc`, `.cursor/hooks.json`, `.cursor/hooks/guard.sh`, `.cursor/hooks/after-edit.sh`, `.cursor/hooks/on-stop.sh`, `.cursor/hooks/test-guard.sh`, `docs/cursor.md`.
- **Edited:** `CLAUDE.md` (one line), `e2e/selection/areas.ts` (map `.cursor/**`), `scripts/verify` (run the guard test).
- The guard's rules are copied from the plugin's `hooks/guard.sh`; only the input and output format differs. Two copies can drift, so each file names the other at its top.

## Limits to know before approving

- I can't run Cursor here. The scripts are tested with sample inputs; whether Cursor loads them is checked by the collaborator using `docs/cursor.md`. Cursor's hook format is taken from its docs at build time.
- Cursor's docs suggest the after-edit and finish hooks may only report a failure, not force a fix. The guard on shell commands can block.
- A cloud agent may lack what `scripts/verify --quick` needs. His agent reported running it, so I expect it works.
- These files guide an agent; they can't force it. Your review on every pull request stays the gate.

## Open questions

- `CLAUDE.md` is owner-only: is the one-line change in A6 approved as part of this brief?

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Cursor formats read from its docs (cursor.com/docs now redirects to docs.grok.com/build/agents-window)
- [x] `.cursor/hooks.json`, `guard.sh` (adapter), `guard-rules.sh` (copy of the plugin's guard), `after-edit.sh`, `on-stop.sh`
- [x] `.cursor/hooks/test-guard.sh`, run from `scripts/verify` static checks
- [x] `.cursor/skills/quick`, `.cursor/skills/feature`, `.cursor/rules/workflow.mdc` (238 words)
- [x] `docs/cursor.md`, `CLAUDE.md` line (800 words), `e2e/selection/areas.ts`, `biome.json`
- [x] One review (fresh agent), seven findings, all fixed
- [ ] The collaborator runs the three load checks in `docs/cursor.md` on a real Cursor agent

### Changed after approval

- 2026-12-24: the guard is two files, not one. `guard-rules.sh` is the plugin's guard unchanged and `guard.sh` converts Cursor's input, so updating the rules is a file copy.
- 2026-12-24: `biome.json` also changed: `.cursor` is left out of formatting, like `.claude` (the formatter breaks the skills' front matter).
- 2026-12-24: the after-edit hook cannot report to the agent (Cursor ignores its output), so it only formats; the finish hook does the reporting and sends the agent back at most twice.
- 2026-12-24: the guard refuses everything when `jq` is missing, and `scripts/verify --quick` now needs `jq`.

### Deferred

- Pull request checks on GitHub (work state list `onboarding-hookups`, item 3).
- Blocking writes to secret files from Cursor's edit tool: only shell commands and file reads are guarded.
