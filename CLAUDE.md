# sports-mgmt

Youth sports management platform: leagues, organizations, teams and players (with portfolios), registration with eligibility documents, multi-guardian access, communications (SMS/push), play-count and weigh-in tracking, coach certifications and background checks, scheduling, reporting, and payments. **Mobile-first:** the phone app is the product, admin work included; a browser portal for some admin tasks comes later (`docs/research/2026-11/05-synthesis.md` §7). Rough notes: **`docs/beginnings.md`** and `docs/Sports_App_Business_Plan.docx` (read them before specifying or planning anything; a product brief will replace them).

## Stack

Not chosen yet — it gets decided in the first feature's plan and recorded as an ADR in `docs/adr/`. Until then, don't assume a language or framework. When chosen, list it here with the key commands.

## How work flows here

- **Features / substantial changes:** `/feature <description>` — the pipeline (specify → plan → tasks → tests → implement → verify → review). Resume with `/feature`, check progress with `/status`, close out with `/retro`.
- **Delegation rules:** the `orchestrate` skill (triage, parallelism, cost). Small, obvious changes are done inline — no pipeline.
- **Spec Kit is the planning system for this repo.** Don't use other plan/execute skills (e.g. claude-mem's `make-plan` / `do` / `build`) for features here; mixing them splits state across two systems.
- **Project rules:** `.specify/memory/constitution.md` — non-negotiable; every agent reads it. Ratified v1.0.0 (2026-11-28).
- **Decisions that outlive a feature:** `docs/adr/`.

## Verification contract

`scripts/verify` is the only definition of green. Agents, hooks, and humans call it rather than stack-specific commands.
- `scripts/verify --fast <files>` runs after every edit (PostToolUse hook).
- `scripts/verify --quick` runs before the main session ends a turn with uncommitted changes (Stop hook), unless only specs, docs or `.claude/` tooling changed. It skips slow tests and is never green. Use it while working.
- `scripts/verify` is the full check. Run it at the start of `/feature` stage 6, after review fixes, and before committing a code change.
- It's a stub until the stack is chosen (today it only runs the guard hook's test cases); filling it in is part of the plan stage that picks the stack.

## Guardrails (enforced by `.claude/hooks/guard.sh`)

Secret files (`.env*` except `.env.example`, `*.pem`, `*.key`) are unreadable to agents; a `.pem`/`.key` name in a command is blocked only when it is an existing file, a redirect target or a `$VAR/` path. Force-push, `reset --hard`, `clean -f`, `git stash`, discarding all changes, and `--no-verify` are blocked — ask the user. If a block is wrong, fix the hook (and add a case to `.claude/hooks/test-guard.sh`) rather than working around it.

## Git

- One branch per feature, named after its spec dir (`001-short-name`), off `main`.
- Commits: imperative subject ≤ 72 chars, body explains why; reference the spec dir.
- Never commit or push unless the user asks. PRs go through the review gate in `/feature` first.
