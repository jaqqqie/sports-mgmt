---
name: status
description: Report where the active feature stands in the /feature pipeline — stage, artifacts, task progress, verify state, branch and uncommitted changes, and the next step. Read-only. Use when the user asks "where are we", "status", or when resuming work.
---

# /status

Read-only. Gather, then report in ~10 lines. Don't fix anything.

1. Active feature: `.specify/feature.json` → feature dir. None → say so, list existing `specs/*` dirs, suggest `/feature <description>`.
2. Artifacts present in the feature dir (spec, plan, research, data-model, contracts, tasks, checklists). Note any `[NEEDS CLARIFICATION` markers left in `spec.md`.
3. Tasks: count `- [x]` vs `- [ ]` in `tasks.md`; name the next 3 open task IDs and which phase they belong to.
4. Repo: current branch (and whether it matches the feature), `git status --short` summary, commits ahead of `main`.
5. Verify: run `scripts/verify --quick` and report pass or fail, saying it isn't green (one line of the failure if it fails).
6. Stage: apply the stage table in the `feature` skill and name the current stage.

**Output format:**
```
Feature:  <dir>  (branch <name>)
Stage:    <n> <name> — <why>
Artifacts: spec ✓ plan ✓ tasks ✓ ...
Tasks:    <done>/<total> — next: T012, T013, T014
Verify:   green | red: <first failure>
Tree:     <n> files changed, <k> commits ahead of main
Next:     <the one concrete next step>
```
