# 054 — Pull request checks on GitHub

**Lane:** quick

## What and why

Today `scripts/verify` only runs on the machine of whoever remembers it, and nothing on GitHub looks at a pull request. PRs #90 and #91 merged with rebuilt components and no brief. This adds one GitHub Actions workflow that runs on every pull request to `main` and reports three checks, so a PR shows red before the owner reviews it.

## Done when

- A1. **Quick check:** the workflow runs `scripts/verify --quick` (Node from `.nvmrc`, pnpm through corepack, jq) and is red when it fails. No Docker stack, no simulators.
- A2. **Brief required:** red when the PR changes code and neither adds nor edits a `specs/NNN-name/brief.md`. Green without one when every changed file is under `docs/`, `specs/`, `.cursor/`, `.claude/`, `.leanflow/`, `.github/` or is a `*.md`, or when the PR has the `trivial` label. Adding or removing the label re-runs the check.
- A3. **New building blocks named:** red when the PR adds a file under `apps/mobile/src/ui/` or `packages/theme/src/`, or a font or image under `apps/mobile/assets/`, and no brief in the PR contains that file's name with its extension (`Chip.tsx`). A renamed file counts as new; test files don't count. The `trivial` label does not switch this off.
- A4. A2 and A3 are two scripts in `scripts/checks/` that also run locally against `origin/main`. Each failure names the files and says what to do in plain words.
- A5. A test script proves the red and the green side of each rule on throwaway git repos, and runs inside `scripts/verify --quick`.
- A6. The workflow uses the `pull_request` event, read-only permissions, no secrets, and actions pinned to a commit.
- A7. The exact ruleset change that makes the three checks required is written in the work log and applied only after the owner says yes.

## Out of scope

- Phone flows, pgTAP, integration tests and the full check on GitHub.
- Running the two new checks inside `scripts/verify --quick` on local branches.
- Checking that a brief was approved or is any good. That stays the owner's review.

## What changes

- **New files:** `.github/workflows/pr-checks.yml`, `scripts/checks/pr-brief-required.sh`, `scripts/checks/pr-new-blocks-named.sh`, `scripts/checks/test-pr-checks.sh`.
- **Edited:** `scripts/verify` (one line, runs the test script), `docs/cursor.md` (what the PR checks expect).
- **GitHub:** a `trivial` label is created. `e2e/selection/areas.ts` already maps `.github/**` and `scripts/checks/**`.

## Limits to know before approving

- The workflow can't run until it is pushed. Its first real run is this branch's own pull request; I read that run and fix what it shows. That needs your go-ahead to commit, push and open the PR.
- A pull request can edit the workflow and the check scripts, and GitHub runs the edited copy. Anyone with write access can add the `trivial` label. Your review remains the gate.
- First use of GitHub Actions here (GitHub's own checkout and setup-node). The run gets no secrets and no personal data.

## Open questions

- Is creating the `trivial` label on GitHub approved as part of this brief?

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] the two check scripts
- [x] test script, wired into `scripts/verify`
- [x] workflow file
- [x] `docs/cursor.md` lines
- [x] quick check, one review (3 findings, all fixed; 32 test cases)
- [x] first run on the PR read (PR #96, 2026-12-24): all three green, nothing to fix; the quick check took 9 min, pgTAP skipped itself
- [x] ruleset change prepared (below); applied on 2026-12-24, after PR #96 merged and the owner's yes

### Ruleset change (A7): applied on 2026-12-24, after the owner's yes and after the three checks had gone green once on a pull request

Adds one rule to ruleset `pr-to-main` (id 30444872); the three existing rules are sent back unchanged because the
API replaces the whole list. `integration_id` 15368 is GitHub Actions, so only a result from Actions counts.

```sh
gh api -X PUT repos/jaqqqie/sports-mgmt/rulesets/30444872 --input - <<'JSON'
{
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 1, "dismiss_stale_reviews_on_push": true,
        "required_reviewers": [], "require_code_owner_review": true,
        "require_last_push_approval": false, "required_review_thread_resolution": false,
        "require_extra_approval_for_unattributed_changes": true,
        "allowed_merge_methods": ["merge", "squash", "rebase"] } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          { "context": "Quick check", "integration_id": 15368 },
          { "context": "Brief required", "integration_id": 15368 },
          { "context": "New building blocks named", "integration_id": 15368 } ] } }
  ]
}
JSON
```

Effect: a pull request to `main` can't merge while any of the three is red or missing. The owner can still bypass
on a pull request (the ruleset's existing bypass). Pull requests open before the workflow reaches `main` (for
example #93) show the checks as "expected" until they merge or rebase onto a `main` that has the workflow.
Undo: the same command without the fourth rule.

### Changed after approval

- 2026-12-24, from the review: the workflow also runs on `edited`, so a pull request retargeted to `main` gets
  its checks. A title or description edit therefore re-runs them too.
- 2026-12-24, from the review: "named" means the whole file name (a brief that says `FilterChip.tsx` does not
  name `Chip.tsx`), and a new `index.*` file must be named with its folder (`chip/index.ts`).

### Deferred
