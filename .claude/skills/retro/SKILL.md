---
name: retro
description: After a feature ships (or stalls), review how the pipeline went and propose concrete updates to the framework itself — constitution, agents, skills, hooks, scripts/verify, CLAUDE.md. Use when the user says "retro", "what did we learn", or at the end of /feature.
---

# /retro — fold lessons back into the framework

The goal is a framework that gets better each feature, deliberately rather than by accumulation. Bias toward **fewer, sharper** changes; propose deletions as readily as additions.

## 1. Gather evidence (don't speculate)

- The feature's artifacts (`spec.md`, `plan.md`, `tasks.md`), the branch diff/log, and review findings from this session.
- Where did work go sideways? Look for: spec requirements that changed mid-implementation, tasks added by `speckit-converge`, review findings that recurred, failing verify loops, parallel-agent collisions or contract mismatches, gates the user overrode, steps that were pure ceremony.
- Ask the user one question: what felt slow, wrong, or surprisingly good?

## 2. Classify each lesson by where it belongs

| Lesson type | Home |
|---|---|
| A domain rule that must never break (learned from a real bug) | `.specify/memory/constitution.md` via `speckit-constitution` |
| Something that must hold every time, mechanically | a hook or `scripts/verify` check — prose isn't enforcement |
| How a role should behave | that agent in `.claude/agents/` |
| Pipeline order / gates | `.claude/skills/feature/SKILL.md` |
| Delegation / cost / triage | `.claude/skills/orchestrate/SKILL.md` |
| Project facts / commands | `CLAUDE.md` (keep it short) |
| A decision with lasting consequences | a new ADR in `docs/adr/` |
| One-off, won't recur | nowhere — say so |

Prefer the most deterministic home that fits: hook > verify check > skill > agent prompt > CLAUDE.md.

## 3. Propose, then apply on approval

Present a numbered list: lesson → evidence → proposed change (file + one-line diff summary). Apply only the ones the user approves. Never commit unprompted.
