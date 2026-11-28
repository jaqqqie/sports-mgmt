# Architecture Decision Records

One file per decision that outlives a single feature: stack/platform choices, persistence, auth/tenancy model, cross-cutting patterns, anything a future contributor would otherwise ask "why is it like this?" about. Feature-local design stays in `specs/<feature>/plan.md`.

- Filename: `NNNN-short-title.md` (sequential, zero-padded: `0001-choose-stack.md`)
- Status: `Proposed` → `Accepted` (user approved) → optionally `Superseded by NNNN`
- Never rewrite an accepted ADR's decision — supersede it with a new one.

## Template

```markdown
# NNNN. <Title>

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD
- Feature: specs/<feature> (if any)

## Context
What forces are at play — requirements, constraints, what we know and don't.

## Decision
What we're doing, stated concretely.

## Alternatives considered
Each option and why it lost.

## Consequences
What becomes easier, what becomes harder, what we'll need to revisit and when.
```
