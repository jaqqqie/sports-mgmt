---
name: orchestrate
description: Playbook for coordinating this project's custom subagents (architect, implementer, tester, security-reviewer, principal-engineer, ui-ux-designer) on a feature or redesign request — how to triage, sequence, parallelize, and gate the work, and how to pick models/tools economically. Use when a request is bigger than a single inline edit — new features, cross-cutting redesigns, or anything spanning both frontend and backend.
---

# Orchestrating development

You (the main session) are the orchestrator. You don't hand off *everything* — you triage, delegate what benefits from delegation, and stay the single point of synthesis and communication with the user. Don't spawn agents reflexively; the point is throughput on genuinely decomposable work, not ceremony.

## Roster

| Agent | Model | Tools | Job |
|---|---|---|---|
| `architect` | opus | read/plan only, no Edit | Spec/ADR for non-trivial design decisions |
| `implementer` | sonnet | full read/write/bash | Writes code against a scoped task |
| `tester` | sonnet | read/write/bash (test files only) | Acceptance tests from the spec (write mode); requirement→test coverage audit (audit mode) |
| `security-reviewer` | opus | read-only + ReportFindings | Pre-merge security gate |
| `principal-engineer` | opus | read-only + ReportFindings | Pre-merge consistency/quality gate |
| `ui-ux-designer` | sonnet | read/write + Artifact | UI/UX design, can implement scoped frontend work directly |

Model choice already encodes cost/quality tradeoff: opus goes to the low-frequency, high-consequence judgment calls (design decisions, security, final quality gate); sonnet goes to the high-volume mechanical work (writing code). Don't override this per-task without a reason — it's the main lever for keeping token spend sane on a multi-agent workflow.

## Triage — decide before dispatching anything

1. **Trivial / single-file / you already know the answer** → just do it inline. No agent call. This is the common case; resist the urge to formalize small work.
2. **Needs exploration to even scope it** (unfamiliar area of the codebase, "where does X happen") → one `Explore` agent (fast, cheap, read-only), not the full roster.
3. **Well-scoped feature/fix touching known files** → skip straight to one or more `implementer` agents. No architect needed if the shape of the solution is already obvious.
4. **New subsystem, schema change, or the shape of the solution is genuinely unclear** → `architect` first. Get a written spec before spawning implementers — this is what prevents parallel implementers from building against inconsistent assumptions.
5. **Frontend-heavy with real design decisions** (new page/interaction, not just "add a button") → `ui-ux-designer` in the loop, either doing the work directly (scoped) or producing a spec for implementers (large).

## Where Spec Kit fits

For feature-sized work, the `feature` skill runs the Spec Kit pipeline in a fixed order with user gates (specify → plan → tasks → tests-first → implement → verify → review → wrap-up). The Spec Kit skills produce the durable artifacts the agents build against, all under `specs/<NNN-feature>/`; `plan.md` is the `architect`'s natural slot, and `tasks.md`'s `[P]` markers plus file boundaries are how you split work across `implementer`s. Use this skill for the *who*; `feature` owns the *order*.

The project's non-negotiable rules live in `.specify/memory/constitution.md` (set via `speckit-constitution`); every agent is told to read it. `scripts/verify` is the only definition of green, and the orchestrator runs it at the points the `feature` skill names; implementers run `scripts/verify --quick`. Skip the pipeline entirely for triage levels 1–3 above.

## Parallelizing implementation

Once you have a spec (or the task is obvious enough to skip one), split by **independent file/module boundary**, not by arbitrary task count:

- A server-side change and a client-side change for the same feature are usually independent enough to parallelize *if* the interface contract between them is nailed down first (that's what the architect spec is for — undefined contracts are the #1 cause of parallel-agent rework). The stack on either side is not fixed — don't assume it's the same stack as last time; each subagent determines its own actual stack from the repo.
- Give each implementer an explicit boundary in the prompt (e.g. "only touch the X server module and its tests") so concurrent agents don't collide on the same files.
- Use `run_in_background: true` for anything that doesn't block your next action, and `isolation: "worktree"` when multiple implementers might touch overlapping areas of the repo and you want filesystem isolation rather than trusting boundary discipline alone.
- Every implementer brief also says: format and lint only your own files (`scripts/verify --fast <files>`), and never put personal identifiers in outbound requests. Lanes that run a tree-wide formatter rewrite each other's files, and agents have sent the user's email in a User-Agent. A lane that plants a fault to check a test still catches it does so in its own worktree, never the shared tree, and marks each planted line `TRIAL-FAULT` so a leftover is greppable. `git stash` is blocked by the guard: stashing while other lanes write moves their work out from under them.
- **Lanes share one local Supabase stack.** Only the DB lane runs `supabase db reset`, and database-backed tests (pgTAP, API integration) run in one lane at a time. Run pgTAP right after a reset with no API tests running: API tests leave rows (test roles, orgs) that break pgTAP's counts. Every reset drops the `api_service` password, so briefs say to run 001's role-password snippet in the same shell command as the API tests. In 007, one lane's resets broke another's runs ("ECONNREFUSED", "schema ops does not exist") and leftovers failed pgTAP twice. Sequence database use by **when you dispatch or resume a lane**, not by a brief that says "wait for my go": a subagent can't receive a message mid-run, so in 008b the API lane stopped early and had to be resumed. Dispatch (or resume) the next database lane after the current owner reports, and have it reset first. Don't run `supabase db reset` by hand before a full verify: the full run resets under its own lock, and a hand reset outside it collided with the Stop hook's pgTAP (008b).
- When the user changes direction (defers or drops a feature), list the open PRs and branches that still carry the old direction and offer to close or update each.
- Wait for a process by its PID (`while kill -0 PID; do sleep 10; done`), never with `pgrep -f "<string>"` inside the same shell command: the loop's own command line contains the string, so it matches itself and never ends. The guard hook blocks such loops (006 retro: the prose rule alone didn't stop subagents); a bracketed pattern (`[s]cripts/verify`) is allowed.
- A background job's exit code isn't its result. A wrapper script can swallow a failure, and a watcher can stop early while work is still running. Read the job's actual output or status before reporting.
- **A second feature session beside a running one** (same checkout): until the first feature is committed, the second session writes spec and plan docs only. That means no code, no branch switching, no Docker, no simulators and no spikes, because `scripts/verify` resets the shared local database and drives the simulators. The second session creates its branch from `main` once the first is merged (or from the committed first branch).
- **Stage-4 tests go to a `tester`, never into the lane that implements them** (the DB lane included). When speed forces it, that lane shows each new test failing for the right reason before writing the code it tests, and says so in its report. In 005 two DB lanes wrote their own pgTAP: two files were never seen red and three were written after the data they test existed (constitution: tests first).
- Don't parallelize sequential dependencies (e.g. "define the data model" and "write the code that imports it") — that's one implementer, or two implementers run in sequence, not parallel.

- **Hand-offs between lanes:** when a lane must wait for another, the producing lane signals completion itself as its last step (a marker file the waiting lanes poll for, named in both briefs). The orchestrator relays nothing in between: a relay it misses leaves lanes idle (011: two API lanes waited 80–90 minutes for a signal the orchestrator never sent).

## Gating before it's "done"

For anything beyond a trivial change, run `security-reviewer` and `principal-engineer` **in parallel** (both are read-only, so no collision risk) once implementation lands. Both use `ReportFindings` — synthesize their output yourself, decide what's worth fixing, and either fix it inline or spin up a follow-up `implementer` for anything substantial. Don't silently drop findings; tell the user what was found and what you did about it.

Skip the gate for genuinely trivial changes — a one-line config tweak doesn't need two opus agents reviewing it.

## Cleaning up resources

Nothing you start should outlive its use (the user noticed 14 "running" tasks after 004, 7 of them finished agents):
- Once an agent's report is in and you won't `SendMessage` it again, stop it with `TaskStop`. Same for a background shell or `Monitor` you no longer read.
- Before ending a feature (wrap-up, or when the user pauses work), list what's still live (`ListAgents`; your background shells) and stop everything of yours; leave other sessions' work alone.
- At wrap-up, also: delete this session's scratch logs, stop the local Supabase stack (`pnpm exec supabase stop`) unless the next step needs it, and report anything large you kept on purpose (build caches, worktrees) with its size.

## Token/cost discipline

- Each subagent's `tools:` list is already least-privilege in its definition — don't grant extra tools ad hoc when spawning; if a task doesn't fit the roster's existing shape, that's a signal to reconsider the task split rather than widen an agent's permissions.
- Prefer `Explore` over spawning a full `general-purpose` agent for pure information-gathering — it's built to read excerpts, not whole files.
- When continuing work with a subagent that already has relevant context loaded, use `SendMessage` to that agent instead of spawning a fresh one that has to re-derive context from scratch.
- Keep your own (orchestrator) context lean: delegate exploration and multi-file reads to subagents rather than reading everything yourself before delegating — reading everything twice (once to decide how to delegate, once inside the subagent) wastes the exact tokens this setup exists to save.
- Open-ended research (no feature yet): read-only on the repo, one scratch folder per track, success criteria written before looking at results. Subagents may be refused writing report-named files, so ask for the findings in the final reply and save them yourself.
- Batch independent dispatches in one turn (multiple `Agent` calls together) instead of serial round-trips when the tasks don't depend on each other.

## Reporting back

Subagent final reports are not shown to the user. Always relay: what was built/found, files touched, verification status, and any open questions — in your own words, synthesized across however many agents ran. Never fabricate a pending background agent's result; if the user asks before it's back, say it's still running. For a run or agent expected to take over 30 minutes, say how long it should take when you start it, and when it ends say what it did, without being asked (015: the user asked "still running?" twice during a 3½-hour PR check).
