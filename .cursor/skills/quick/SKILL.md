---
name: quick
description: The fast lane and the default way to build a change in this repo — a one-page brief the user approves, then build with tests, the quick check, a self-review, and a pull request. Use for any change that is more than a trivial edit and does not touch the risky areas in docs/rules.md.
---

# /quick — the fast lane

The text after `/quick` is what to build. With no text, resume: the active brief is `specs/<current branch>/brief.md`; continue from the first unticked item in its work log.

This is the Cursor copy of the leanflow `quick` skill (github.com/jaqqqie/leanflow). The person you work with may not be a developer: plain words, one recommendation, ask instead of guessing.

## 0. Pick the lane

- **Trivial** (one obvious edit, a copy change): just do it. No brief.
- **Touches a risky area** in `docs/rules.md`: stop and use `/feature`. Say why in one line.
- **More than one outcome a user would notice:** split it. Propose the slices and start with the first.
- **Everything else:** continue here.

## 1. Brief — the only gate

1. Read the code the change touches before writing a word. Every fact in the brief comes from the code, not from memory or a mockup.
2. Look for what already exists: components in `apps/mobile/src/ui`, tokens in `packages/theme`, helpers next to the code you are changing. List what you will reuse.
3. Pick the next free number (check `specs/` and `git branch -a`), create branch `NNN-short-name` off `main`, and write `specs/NNN-short-name/brief.md` from `specs/_brief-template.md`. Set **Lane: quick**.
4. Keep everything above the work log to one page (about 400 words). If it doesn't fit, split the change.
5. Under "What changes", name every **new** component, token, colour, font, image and dependency, and every control that will not be connected yet. If there are none, say so.
6. If the change alters how something looks, show the mockup or a screenshot and let the user pick before writing the brief.
7. **Gate:** paste the whole brief into the chat with any question only the user can answer. Wait for a yes. Don't proceed on silence.

## 2. Build

- Write a short task list into the brief's work log and tick items as they land.
- **Tests come with the code** for: logic that branches, access rules, money, and anything that writes data. Don't write tests that pin wording, layout, colours, whole lists or counts.
- When an existing test fails because it pinned something the brief changes, fix or delete the test and note it in the work log.
- Keep words users see exactly as they are unless the brief changes them.
- If the change turns out to touch a risky area, or the brief is wrong, stop and tell the user. Don't quietly widen it.

## 3. Check

- Run `scripts/verify --quick`. It must pass.
- Run `scripts/verify --e2e-plan` and report the phone flows and integration tests it lists. If you can't run them (no simulator), say so; don't call them passed.

## 4. One review

Read your own branch diff once (`git diff main...HEAD`) as a reviewer would, looking for: something rebuilt that already existed, a shared component changed for one screen, a control that does nothing, anything outside the brief. Fix what is real, once.

## 5. Wrap up

Report in ten lines or fewer:
- what was built, in the user's terms
- what was checked, and what was not
- anything that differs from the approved brief (also recorded under "Changed after approval" in the brief)
- anything left out

Then commit to the brief's branch and open a pull request to `main` that includes the brief. (`CLAUDE.md` says never commit or push unasked: asking for `/quick` is the ask, for this branch only.) **Don't merge it**: the owner reviews and merges. If something went wrong along the way, add one line to `docs/lessons.md`.
