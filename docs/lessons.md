# Lessons

One dated line per thing that went wrong or cost time. This is a log, not a rulebook: nothing here
is an instruction. `/leanflow:retro` promotes a lesson to a rule or a check only when it shows up
twice, or when it caused lost data, a security hole or a wrong charge.

Format: `YYYY-MM-DD · brief · what happened, in a sentence`

## Before 2026-12-20

Until this date every lesson became a rule in the old pipeline prompts. Those that repeated are now
checks in `scripts/verify` or lines in the `CLAUDE.md` files. The single cases are kept below so a
repeat can be recognised. The full old text is in git history
(`git show b927fa8:.claude/skills/feature/SKILL.md`, and `orchestrate`, `tester.md`, `implementer.md` beside it).

- 2026-12-01 · 001 · A hand-timed run without a written runbook gave times the owner rejected.
- 2026-12-02 · 003 · A plan parked while nine features merged was missing 50 migrations and 114 flows when resumed.
- 2026-12-02 · 003 · The PR-check time target rested on an unmeasured 7.5 min; it was 24.
- 2026-12-02 · 004 · A type error in tests held out until the end surfaced twice at the final check.
- 2026-12-02 · 004 · 14 finished agents and background tasks were left running.
- 2026-12-02 · 005 · A format error reached the session as hundreds of colour codes, about 15 times.
- 2026-12-02 · 005 · Two DB lanes wrote their own tests; two files were never seen failing.
- 2026-12-03 · 006 · A shared contract changed ahead of the server; integration tests were red in 17 of 33 files for every lane.
- 2026-12-03 · 006 · The local DB sat at an older branch's migrations and lanes chased "missing function" errors.
- 2026-12-03 · 007 · About 8 tests written before the code asserted the wrong thing; each cost a fix round.
- 2026-12-03 · 007 · Seven tests that pinned whole lists or enum counts broke when a name was added.
- 2026-12-04 · 008a · The spec wrote its own wording for text the app already had, and tests pinned the wrong one.
- 2026-12-04 · 008a · An inline review fix broke a neighbouring case and the full run had to be repeated.
- 2026-12-04 · 008b · Four full runs chased timeouts caused by another project loading the machine.
- 2026-12-04 · 008b · A hand `supabase db reset` before a full run collided with the Stop hook's database tests.
- 2026-12-05 · 009 · Lanes fixed 12 tests that called existing endpoints without following their rules.
- 2026-12-05 · 009 · A lane reported clean and left 11 format errors in files it changed from the shell.
- 2026-12-06 · 010 · Two testers picked different test ids for the same nine elements.
- 2026-12-06 · 010 · Tests pinning a role's whole permission list broke when one was appended.
- 2026-12-06 · 011 · Two lanes waited 80–90 minutes for a hand-off signal the main session never sent.
- 2026-12-06 · 011 · A test that "passed alone" hid cursors losing microseconds, which dropped notices.
- 2026-12-10 · 014 · Tasks took the spec's list of screens; review found nine more with the same fault.
- 2026-12-12 · 015 · Three full runs of about 3½ h each after one server file pulled in every phone test.
- 2026-12-12 · 015 · Five old flows broke only after sign-out, a user switch or relaunch, found by the 3½ h run.
- 2026-12-12 · 015 · Seed data that put events "today" failed after 21:30 org time.
- 2026-12-13 · 023 · A recommended fix broke an accessibility floor the tests pin; the owner had to answer twice.
- 2026-12-13 · 023 · Only one of six failing flows was caused by the feature; the rest failed without it too.
- 2026-12-14 · 013 · A provider spike waited on keys that never came; the feature was built against the fake.
- 2026-12-20 · 025 · A password-takeover path was missed by hand testing and found by the security review.
- 2026-12-20 (026): `integ-wiring.test.ts` stubbed vitest output with `\x1b` through `/bin/sh printf %b`; dash (Linux) doesn't expand `\x`, so the quick check was red on Linux only. Octal `\033` works in both shells.
- 2026-12-21 (031): API integration tests leave rows in the local DB, which breaks the pgTAP files' clean-start checks in `verify --quick`; run pgTAP before integration tests or `supabase db reset` between.
- 2026-12-21 (032): the builder wrote a screen test asserting the opposite of a brief item (no Month button in the empty state, A6); the review caught it. Check new tests against the brief's Done-when items.
- 2026-12-21 (034): showing a screen before its data was in opened eight gaps (lost posts, hidden sends, doubled errors) that passing tests missed and the review found; list what the old wait was protecting before removing it.
- 2026-12-21 (036): `rev` taken outside the chat room lock could lose a change for open rooms and deadlock; tests passed, both reviews found it. Any new writer of `chat_post.rev` locks the room first.
- 2026-12-21 (037): merging two routes into one lost what the route change gave for free (refetch on return, the discard guard when another link opens, a pause before the next button); tests passed, the reviews found all three. List what a route boundary does before removing it.
- 2026-12-21 (038): the leanflow guard blocked harmless commands whose text held an arrow function returning `.key` (it read `>` + `.key` as a write to a key file). Fix the pattern in the leanflow repo, with a case in `hooks/test-guard.sh`.
- 2026-12-21 (038): a navigation action the real router ignores (a partial `RESET`) only warned; the router double could not show it. Prove custom navigation in the real router (`ExpoRoot`) first.
- 2026-12-21 (040): the guard false positive of 038 again: it refused a shell command writing TypeScript that held `role.key` and `queryKeys`. Second time; still to fix in the leanflow repo.
- 2026-12-21 (040): the same as 037: folding the Edit team route into its page lost the refetch on return, Retry with the current fields and focus on a refusal; tests passed, the review found them. Second time.
- 2026-12-22 (041): four slices of unrun flow edits cost a night to repair; 12 of 16 failures were three shared steps (sign-out from admin mode, the invite form's dropped choice, taps and scrolls that land on a sheet's dimmed area).
- 2026-12-22 (041): the app went light-only in 7a-1 but the runner kept its dark passes; nothing flagged that they had stopped testing anything.
- 2026-12-22 (046): ending the turn while a tests-first agent was resetting the database set off the Stop hook's pgTAP against it ("Failed to acquire connection"). Same as 008b.
- 2026-12-22 (046): a limit added in the review round broke two race tests, and two tests pinned a whole permission list (as in 010); found only by the full run. After adding a limit or a permission, search the tests for callers and lists first.
- 2026-12-22 (047): a hiding rule checked who reads, not who shared: a hidden guardian could sign the child up at a friend's club, whose admin then read the address. Both reviewers found it; the tests-first list had not. When data is hidden from someone, test what they can hand on too.
- 2026-12-22 (048): the Stop hook's pgTAP lost its database when an agent started `supabase db reset` partway through (as 008b, 046; third time). verify skips pgTAP only when a reset is already running.
- 2026-12-22 (048): a pgTAP date built as "Monday + 20" fell on the clock-change Sunday, and failed only after 22:30. Pick a weekday for far-off test dates; it passed an hour earlier.
- 2026-12-23 (049): the Stop hook's pgTAP lost its database again when a tests-first agent reset it partway (as 008b, 046, 048; fourth time). verify looks for a reset only before pgTAP starts; for the retro: a database claim an agent holds for its whole run, which --quick respects.
- 2026-12-23 (050): the Stop hook's pgTAP lost its database again while the build agent was working on it, twice (as 008b, 046, 048, 049; fifth and sixth time). Same fix waiting for the retro: a claim an agent holds for its whole run, which --quick respects.
- 2026-12-23 (051): the build report said new columns on `app.league` were unreadable because "only column grants exist"; the live grant was on the whole table, and I repeated it after reading the migration. Both reviewers caught it. Test a "nobody can read this" claim as that person, never from a comment.
- 2026-12-24 (phone flow repair): back on the Mac after six features built on Linux, `--quick` failed the mobile typecheck on every new screen: `apps/mobile/.expo/types/router.d.ts` is generated, untracked and was three days old. After pulling new routes, run `CI=1 pnpm exec expo customize tsconfig.json` in `apps/mobile` (and delete the `.gitignore` it adds).
