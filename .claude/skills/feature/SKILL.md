---
name: feature
description: Drive a feature end to end through this project's pipeline — specify → clarify → plan → tasks → analyze → tests-first → implement → verify → review gates → wrap-up — stopping for user approval at the gates. Resumable: detects the current stage from the active feature's artifacts and continues from there. Use for any new feature or substantial change; invoke with a description to start, or with no arguments to resume.
---

# /feature — the development pipeline

You are the orchestrator (see the `orchestrate` skill for triage, parallelization, and cost rules — they apply throughout). This skill fixes the **order** and the **gates**; `orchestrate` decides **who** does each step.

Arguments: `$ARGUMENTS` — a feature description to start a new feature, or empty to resume the active one.

**Which check when:** use `scripts/verify --quick` while working. Run the PR check (`scripts/verify`; `scripts/verify --all` covers every other phone and integration test before a release) once, after the review fixes (stages 6–7 below); run it again only if fixes land after that run. CI runs it too once CI exists. Don't repeat a full run on an unchanged tree, and don't run one for a docs-only change.

## 0. Locate the stage

- If arguments are given → new feature, start at stage 1. If a feature is already active and unfinished, ask the user whether to park it first.
- If no arguments → read `.specify/feature.json`, then pick the first stage whose exit condition isn't met:

| Stage | Exit condition |
|---|---|
| 1 Specify | `spec.md` exists, no `[NEEDS CLARIFICATION` markers, user approved it |
| 2 Plan | `plan.md` exists, user approved it |
| 3 Tasks | `tasks.md` exists, `speckit-analyze` has no CRITICAL findings open |
| 4 Tests-first | acceptance tests exist and fail for the right reason |
| 5 Implement | no unchecked tasks in `tasks.md` |
| 6 Verify | `scripts/verify` green, `speckit-converge` added nothing, tester audit has no UNCOVERED requirements |
| 7 Review | security-reviewer + principal-engineer findings triaged |
| 8 Wrap-up | summary delivered |

Tell the user in one line which stage you're resuming at and why.

**A parked feature:** if commits that touch its scope merged to `main` after its plan was written, re-check spec, plan and tasks against `main` and re-run `speckit-analyze` before resuming. 003's Dec 1 plan sat while 004–012 merged: 50 migrations, nine features' files and 114 flows were missing from it.

**Preconditions (check once):** `.specify/memory/constitution.md` has no `[PLACEHOLDER]`-style tokens left — if it does, run `speckit-constitution` with the user first. Repo is a git repo.

## 1. Specify  — GATE

0. One user story per feature. If the description holds more, split it into a sequence of small PRs, each usable on its own, and confirm the first slice with the user before specifying. A large feature in one PR is slow to review and gives nothing usable until it all lands; the same work split in three gives something usable after each step.
0b. If the feature changes how something looks, let the user choose from mockups drawn with realistic data (a design canvas artifact, phone and laptop) before specifying, and write the spec from the chosen board. Picking a look up front lets the spec and plan gates pass first time.
0c. If the feature adds a page or view to a client app, its contract states focus and scroll for each one in three cases: opened by a tap, returned to by Back, and loaded fresh from a link. For each control that leaves a view (a tab, a back bar), the contract also states where it goes from every page reachable inside that view (search, a detail page opened over it), not only from the view's own page. Left unstated, these get decided in review instead of in the contract. Stage 4 then proves each screen that closes or replaces itself (`dismissTo`, `replace`, a push from a notice) with a navigation-stack test (mobile `test/stack-sim.ts`): in 005 and 006 review found screens that left users on a stale page, and the simulation catches that before review. The contract names where Back goes and where focus lands, never the Back bar's label: the app's label is "Back" everywhere (`headerBackTitle` in `apps/mobile/src/ui/navigation.ts`, which the phone flows tap). 008b's contract named "Admin" and the league name, and tests and flows hedged until review caught it.
1. Run `speckit-specify` with the description.
2. Create and switch to a branch named after the feature directory (e.g. `git switch -c 001-player-registration`) unless already on it. Spec Kit doesn't do this without its git extension. The number must be free among branches too (`git branch -a`), not only among `specs/` folders: an open branch can already hold the next free folder number.
3. If `[NEEDS CLARIFICATION]` markers remain, or the spec is thin on edge cases, run `speckit-clarify`. Then, before the gate:
   - Where the spec says "as today", read the code that does it today and confirm it really does.
   - Where the spec reuses a stored field or flag, grep its other readers and read how they use it; a field can mean something narrower than its name.
   - Where the spec reads a stored record for a case, check on real (or realistic seed) records that it exists for that case and that the key it assumes is unique.
   - State any date or deadline the feature promises only after running the code that decides it.
   - Compute each named example in the spec ("X's row shows Y") by running the draft rule with every filter the spec states, not from a mockup.
   - When the spec writes a sentence for an actor or subject the app already names (the operator, an admin of another org), copy the wording from the existing text helper. 008a's spec wrote "Sports app team added…" where the app says "The Sports app team", and the tests pinned the wrong one.
4. **Gate:** give the user a short summary of the spec (user stories, key requirements, explicit out-of-scope) and the file path. Wait for approval or edits. Don't proceed on silence.

## 2. Plan  — GATE

1. Triage per `orchestrate`: if the solution shape, stack, or data model is genuinely open → dispatch `architect` to produce the plan artifacts (it follows `speckit-plan`'s structure and writes into the feature dir). Otherwise run `speckit-plan` yourself.
2. Any decision that outlives this feature (stack choice, persistence, auth/tenancy model, payments provider, messaging provider, cross-cutting pattern) gets an ADR in `docs/adr/` — see `docs/adr/README.md`.
3. If the plan settles the stack for the first time, update `scripts/verify` (`--fast`, `--quick` and full) and the stack section of `CLAUDE.md` as part of this stage — every later gate depends on it.
4. If a target names CI or another machine, don't estimate it from the laptop. Mark it unknown and ask to push the branch and start a measuring run now (e.g. `gh workflow run ci.yml --ref <branch>`), while the plan can still change.
5. When the plan adds a payload key, notice param or response field, the contracts doc names every schema it passes through on the way to the screen (for example the notice params, the activity item and the error envelope), not only the endpoint. In 007, three keys the DB sent were stripped or refused by schemas the plan didn't name, and each cost a round trip between lanes. When the plan adds output that names things (a CLI line, a notice, a screen), it also checks that the caller's role can read every name it prints: in 008a the operator role could read nothing outside `ops`, and `ops.list_leagues()` was added mid-build. Likewise every database function the plan has the API call is granted to `authenticated`, or the plan adds a granted read: in 009 the plan said the window state came from an internal function "via a SQL call", and the API lane wrote a TypeScript copy of the rule that review then flagged.
5b. When the plan adds an enum label or a role row, it lists every live function that branches on that enum or role (`pg_get_functiondef` of the current bodies, not old migrations), especially one with a default case a new value falls into silently. In 008a `app.notice_purpose` sent any unlisted notice kind to the guardian consent, and a lane found it by chance in stage 5.
5c. When the plan lets a new kind of reader see rows of an existing table, it lists the columns that reader may see. Narrower than the whole row means a definer read function that returns only those columns (ADR 0015), and the table's policy gets no new branch. 008b's first plan added a league branch to `audit_entry_select`, which would have handed league admins other orgs' ids and admins' names; the stage-3 analyze caught it.
5d. For each route the plan adds, the contracts doc lists the tables the route reads under RLS, and the plan checks the caller's role can read each one; when it can't, the plan uses a granted definer read instead. In 011 the contract had the coach routes read `app.team` under RLS, which a coach can't, and every coach route answered 404 until a fix lane found it. A new enum label, command argument value or path name never equals a role key (`coach`, `registrar`, …): 011's `p_as = 'coach'` tripped both role-literal checks and needed exemptions.
6. If the design depends on what real data or a real provider looks like, run a throwaway spike (on a copy of the data, or against the provider's sandbox) before the gate, and state facts about the data only once measured. Any time or limit the plan or a runbook relies on (a migration, a job step, a provider rate limit) is measured in this feature or marked unmeasured; never copied from an older feature. A target the user decides on rests only on measured figures: if a figure takes under about an hour to measure, measure it before the gate. 003's PR-check time bands assumed 7.5 min before the first phone test, marked unmeasured; it was 24. When the plan bounds requests made per item of a list, read where the server builds that list and the client's refetch defaults before quoting a number.
7. **Gate:** summarize the approach, key decisions/ADRs, and risks. Wait for approval. When the goal is speed or cost, list the options considered with their cost and what each gives up before asking, not only the recommended one.

## 3. Tasks

1. Run `speckit-tasks`.
2. A new shared test world (a session or module fixture that builds a database or seeds data) is built once per test worker that draws it, so reuse an existing world where you can, and when you add one, compare the full check's time before and after.
3. Search the tests for pinned lists the new names will hit (registered tables, allowed imports, route lists, enum counts) and give each to the lane that adds the name. Also grep the tests for the new names themselves (`grep -rn "<name>" tests`) and read each hit: a test may use one as its "doesn't exist" example, or ban it outright. If the feature adds to a command's or endpoint's output, grep the tests for whole-output comparisons (golden files, snapshot tests, `== expected_json`) and give each to the lane that changes the output. If the feature cuts, merges or renames tests, grep the tests for the old test names too. When a migration changes an enum, adds rows to a seeded table, or changes a function's signature or return columns, grep the tests (helpers included) for the enum, table or function name itself (`enum_range(null::app.x)`, `from app.x`, `app.f(`). When an endpoint's response gains fields, grep for exact-object assertions on that endpoint. In 007 the new-names grep missed seven such pins, including a matrix kept in a helper file, and each surfaced later as a red run. When the feature appends to an existing list (a role's permissions, an enum, a seeded set), also grep for the list's current last entry (e.g. `"registrations.manage"`): a pin of the whole list holds only old names, so the new-names grep can't find it (010's `staff-invite` role pins). Grep for the list's current length too (`toHaveLength(14)`, `.length).toBe(14)`): 011 missed `PERMISSION_KEYS` at 14 in `leagues.test.ts`. Grep product copy and role data for "later" near the feature's subject too: a description that promises it "later" is wrong once it ships (010's coach role).
3b. When the spec counts the files a change applies to ("35 of 41 screens show a blank list"), the tasks list every file from a code search (e.g. every screen that reads a query and renders nothing while it is pending), and any per-file test table is built from that list, not from the spec's examples. In 014 the tasks took the spec's list, and review found nine more screens blank while loading.
4. Run `speckit-analyze`. Fix CRITICAL/HIGH issues in the artifacts before going on; mention MEDIUM ones to the user.
No gate unless analyze surfaced a scope question only the user can answer.

## 4. Tests-first

Dispatch `tester` in **write** mode for the feature. Confirm the new tests fail for the right reason. Skip only for changes with no testable behavior (pure config/docs) — say so explicitly.

Acceptance tests usually import modules that don't exist yet, which would turn `scripts/verify` (and the Stop hook) red for every agent. Exclude their directory from verify temporarily (e.g. the test runner's ignore list and the type checker's exclude, each marked `TEMPORARY (stage 4 → 6)`); they stay runnable by explicit path. Each implementing lane removes the exclusion for its own test files as soon as its modules land, and runs the typecheck on them then; stage 6 removes whatever is left. Held out until the end, the same type error surfaced twice at stage 6 in 004. E2e flows written before their screens exist use the same idea for test ids: a marked temporary allowlist file that `e2e:validate` reads, which each screen lane shrinks as its ids render and stage 6 deletes (006). pgTAP files can't be excluded from verify, so the tester writes them into `supabase/tests/pending-<feature>/` (helpers in a file there to paste into `00001_helpers.sql`), and the DB lane moves them into `supabase/tests/database/` with the migrations (008b). When component tests and e2e flows are written by separate testers, the e2e flows take their test ids from the component tests (their fake API or a shared id list): write those first, or hand both testers one list. In 010 the two picked different ids for nine elements, and the e2e lane spent a pass renaming them.

## 5. Implement

- Small feature / mostly sequential tasks → `speckit-implement` inline, or one `implementer`.
- To check a story's e2e flows while building, use `scripts/verify --flows <words>` (minutes), not the PR check (plain `scripts/verify`: about 30 min for a one-area change, over 3 h when shared code changed). The PR check comes at stage 6.
- Otherwise → group `[P]` tasks by file/module boundary and dispatch parallel `implementer`s (one message, multiple Agent calls), each with: task IDs, explicit file boundary, pointer to spec/plan/contracts, and "run `scripts/verify --quick` before reporting". Use `isolation: "worktree"` when boundaries overlap.
- Frontend tasks with real design decisions → `ui-ux-designer`.
- Check off tasks in `tasks.md` as they land. Sequential phases wait for the prior phase.
- Only the orchestrator edits `tasks.md`. Give files that several stories touch (entrypoints, route tables, shared registries, migrations) a single owner, or split them per story in the task plan, so parallel lanes never share a file.
- When one lane must wait for another (the API lanes for the DB lane's migrations), the lane that finishes creates the hand-off marker itself as its last step, and the waiting lanes poll for it. Never make the orchestrator create it: in 011 the DB lane reported while a user question was open, the orchestrator never created the file, and both API lanes waited 80–90 minutes, then reported without running a single integration test.
- Each lane owns the stage-4 tests of its tasks. The brief says: a test that is clearly wrong (asserts the wrong value, or tests a harness artifact rather than the app) is yours to fix; list each change with the reason in your report. In 011 two mobile lanes left four such tests for the orchestrator, and one fix needed the user's go-ahead.
- While lanes run, a peer's half-written file can make the check red. Tell each implementer: before reporting, run `scripts/verify --quick`; if it's red only in files outside your boundary, report the error instead of editing them. The orchestrator doesn't edit a running agent's files either. When the Stop hook fires for that reason, tell the user which lane owns the failure and that it clears when the lane reports.
- Write shared interfaces into each brief verbatim (signatures, field names, which module owns them) when two lanes depend on each other; it is cheaper than reconciling afterwards.
- A change to a shared contract's shape lands in the same lane as the server code that produces it. If it must land first, that consumer's tests get a stage-4-style `TEMPORARY` exclusion until the server lane removes it. In 006 the contract changed ahead of the API, and integration tests showed red in 17 of 33 files for most of implementation, for every lane.
- When code ports a rule measured in scratch (eligibility rules, a spike's formula), keep a script that runs the scratch rule and the ported code over the full measured data and counts differences. Run it after the port and again after every later change to the rule, including review fixes; it must report 0.

## 6. Verify

1. **One PR-check run (`scripts/verify`), after the review fixes (the default since 011).** When stage 5 ends with `scripts/verify --quick` green, start the stage-7 reviewers, `speckit-converge` (read-only report), the `tester` audit and any timings together, do one fix round, and only then run the PR check (`scripts/verify`). In 011 a full run before review and another after the fixes cost two ~20-minute runs for one result. Before that run, remove any stage-4 test exclusions with exact edits, not a regex (a regex can break the config file), then run `scripts/verify`. Red → fix (inline or follow-up implementer) before anything else. Also run it the way CI will (e.g. with the CI environment variables set) if CI differs from local. Report timing only from a full run with no agent running tests beside it. A full run prints the machine's load averages and other checkouts' verify runs at its start and end. When another project is loading the machine (the user often runs one in parallel), don't re-run the full check to get a comparable time or to see a load-driven timeout pass: re-run only the failing files alone, and if they pass, report the run's result with its load and call the timing not comparable. In 008b four full runs (13–22 min each) chased timeouts in files the feature didn't touch while another project's tests held the load at 13–22. "Passes alone" is not proof of a flaky test: before calling a failure flaky, read its assertion's diff. A timeout or a setup error can be load; a lost, repeated or reordered row is a bug until shown otherwise. In 011 a league-activity page that lost one entry passed alone, and review traced it to keyset cursors losing their microseconds through postgres.js, which could drop notices in production.
2. Run `speckit-converge`. If it appended tasks → back to stage 5 for those.
2b. If the feature touches real external systems (payments, SMS/push/email providers, file storage, schedulers), run a live smoke test against them (their sandbox/test mode where one exists) before deploy, including a **write**. Mocks and emulators hide provider quirks. Before loading any unattended job, dry-run what it would do at that moment. If the feature changes what an unattended job runs, run the trial in the job's own environment, not only in a shell. In the wrap-up, list any deploy or job change as a user step, with the exact commands filled in for the user to paste as `! …`: moving a live deploy or job is the user's action.
2c. If the feature ingests or transforms real data (imports, migrations, document uploads), run its full pipeline once on **realistic inputs** before stage 7, then its own checks on the result. Any finding is a stage-6 failure. The run reaches the pipeline's last step; if a path can't be exercised yet (e.g. no data for the upcoming period), also run it on a case that can.
2d. If the feature changes a client UI, take every screenshot and preview from the branch's own build on a spare port, never from a server running another branch. Take and look at the screenshots (375 and 1440 px at least) before the stage-7 reviewers run: they catch visual defects no test does.
2e. Before handing the user any step they do by hand (a stopwatch run, a device pass), write it as a numbered runbook: which device is which persona, where each code or link comes from (e.g. Mailpit's URL), and what permission prompts to accept. Script every wait that isn't the user's own action (opening a link on the other device, sending a push) so the user only does what's being measured. The first time through is practice; record times only from a second run. A first run without this (001) gave times the user rejected.
3. Dispatch `tester` in **audit** mode. UNCOVERED or failing requirements → fix, or get the user's explicit agreement to defer (record it in `spec.md` under out-of-scope/follow-ups).

## 7. Review gate

Dispatch `security-reviewer` and `principal-engineer` **in parallel** against the branch diff. They run alongside `speckit-converge` (as a read-only report the orchestrator appends from) and the `tester` audit, as soon as stage 5 ends with `--quick` green: four read-only agents, one fix round, then the single full run of stage 6 (004 did this, and converge found its worst bug). Synthesize: fix what's worth fixing (inline or implementer), and list what you deliberately didn't fix and why. Before that re-run, run the suites each fix touches by explicit path and get them green: in 008a an inline review fix broke a neighbouring case, and the 10-minute full run had to be repeated. Then run the full `scripts/verify` (stage 6, step 1). If a fix touches the pipeline from 2c, run that trial again on a scratch copy, so a permanent real write is never the fixes' first run on real data. Skip only for trivial changes, and say so.

Once review fixes are in and the full check passes, run `scripts/verify --stress` once if it's wired (random test order, shifted clock); say so if it isn't. A failure there is a real bug in a test or the code, so fix its cause. Final timings and long proofs come last, so review fixes don't make them stale.

## 8. Wrap-up

Report to the user:
- First, every change made to an approved spec or plan after its gate (most likely in unattended work), listed in a "Changed after approval" section of `spec.md` with the date by which each can still be undone.
- What was built (user-visible terms), branch name, files/areas touched
- Verification: `scripts/verify` result, coverage matrix summary, review findings and their disposition
- Anything deferred, and open questions. Add each deferred item that must happen before real users to `docs/release-blockers.md`, and say whether any item already there is now done.
- Once the PR's CI has run: its duration against its `timeout-minutes`, flagged above 80%.

Clean up before reporting (the `orchestrate` skill, "Cleaning up resources"): stop every finished agent and background command of this session, delete scratch logs, stop the local Supabase stack unless the next step needs it, and name anything large kept on purpose.

Before the PR, `tasks.md` has no unchecked task: each is done, or deferred in `spec.md` with a reason. Then offer — don't do unprompted — to commit and open a PR (see commit conventions in `CLAUDE.md`), and suggest `/retro` to fold lessons back into the framework.
