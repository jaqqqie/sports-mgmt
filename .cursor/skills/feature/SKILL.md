---
name: feature
description: The full lane, for changes that touch the risky areas in docs/rules.md (sign-in, who can see whose data, children's data, money, messages and consent, audit, new outside services, migrations that change data). In Cursor this writes the brief and plan and then stops, because only the owner approves risky work and it is built in Claude Code.
---

# /feature — the full lane (brief only, in Cursor)

The text after `/feature` is what to build.

This is the Cursor copy of the leanflow `feature` skill (github.com/jaqqqie/leanflow). The full lane needs steps Cursor does not run here: tests written first by a separate agent, a security review and the full check. So in Cursor this skill does the first step and hands over.

## 1. Brief and plan

1. Say in one line which risky area in `docs/rules.md` the change touches.
2. Read the code the change touches. Every fact in the brief comes from the code.
3. Pick the next free number (check `specs/` and `git branch -a`), create branch `NNN-short-name` off `main`, and write `specs/NNN-short-name/brief.md` from `specs/_brief-template.md`. Set **Lane: full — <the risky area>**.
4. Fill in the **Plan** section:
   - the approach, in a few sentences, and what you chose not to build
   - data and interface changes, written exactly (names, types)
   - for each rule in `docs/rules.md` the change touches: how the design keeps it
   - which "Done when" items need a test written before any code
5. Mark anything you did not measure or verify as unverified. Name every decision only the owner can make under "Open questions".
6. Keep the brief and plan together under two pages.

## 2. Stop

1. Paste the brief and plan into the chat.
2. Commit only the brief to its branch and open a pull request titled `Brief: <title>`. Don't merge it. (`CLAUDE.md` says never commit or push unasked: asking for `/feature` is the ask, for the brief only.)
3. Tell the user, in these words: "This touches a risky area, so only the owner (jaqqqie) can approve it, and it is built in Claude Code. I have written the brief and stopped."

**Do not write application code, migrations or tests for this change**, even if asked to continue. If the user wants the look of a screen built while the risky part waits, that is a separate `/quick` brief in which the risky control is left out or clearly not connected.
