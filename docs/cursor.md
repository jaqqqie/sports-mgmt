# Working in this repo with Cursor

The project's workflow (leanflow) is a Claude Code plugin, which Cursor can't load. The files under `.cursor/` give a Cursor agent the same steps. Nothing to install: they come with the repo.

## How to ask for a change

1. Start your request with `/quick`, then say what you want. Example: `/quick restyle the profile setup screen to match this mockup`.
2. The agent reads the code, then pastes a one-page **brief**: what will change, what it will reuse, and anything new it wants to add. Read it. Say yes, or say what to change. It should not write code before your yes.
3. The agent builds it, runs the checks, and tells you what it checked and what it could not (it has no phone simulator).
4. It opens a pull request. **The owner (jaqqqie) reviews and merges**; you can't merge your own.
5. If the agent says the change touches a risky area (sign-in, money, children's data, messages and consent, audit records, migrations that change data), it writes the brief and stops. That is expected: send the pull request to the owner.

For a typo or a one-line wording fix you don't need `/quick`; just ask.

## What GitHub checks on your pull request

Three checks run by themselves and show green or red on the pull request:

- **Quick check:** the same `scripts/verify --quick` the agent runs.
- **Brief required:** a pull request that changes code must contain its `specs/NNN-name/brief.md`.
- **New building blocks named:** a new file in `apps/mobile/src/ui` or `packages/theme/src`, or a new font or image, must be named in that brief (file name with extension, like `Chip.tsx`).

Red? Paste the check's message to the agent and ask it to fix it. They don't test the app on a phone.

## Check that it loaded (do this once)

- Type `/` in the agent chat. `quick` and `feature` should be in the list. If they aren't, tell the owner, and begin requests with "Follow `.cursor/skills/quick/SKILL.md`:" instead.
- Ask the agent: "What does the workflow rule in this repo say about new components?" It should answer that it must reuse `apps/mobile/src/ui` and that anything new has to be named in the brief.
- Ask the agent to run `git clean -nf`. The guard should refuse it, which shows the hooks are on. (If it does run, nothing is lost: `-n` only lists files.)

## What the files do

| File | What it does |
| --- | --- |
| `.cursor/rules/workflow.mdc` | The rules the agent always sees. |
| `.cursor/skills/quick`, `feature` | The `/quick` and `/feature` commands. |
| `.cursor/hooks/guard.sh` | Refuses reading secret files and commands that lose work (the same rules as the Claude Code guard, in `guard-rules.sh`). |
| `.cursor/hooks/after-edit.sh` | Formats each file the agent edits. |
| `.cursor/hooks/on-stop.sh` | Runs `scripts/verify --quick` before the agent finishes and sends it back to fix a failure, twice at most. |

Not checked on a real Cursor yet (2026-12-24): the scripts are tested with sample input, and the formats come from Cursor's documentation. The first run of the three checks above is the real test.
