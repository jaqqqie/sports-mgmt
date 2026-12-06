# Specification Quality Checklist: Schedules

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-06
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- The spec names project conventions where the reader needs them: 409 edit conflict, consent wording versions, ADR numbers, `back()`, `headerBackTitle`. These follow 009/010's style and are not stack choices.
- To confirm at the spec gate (recommendations written into the spec):
  1. Coach push consent: new staff wording version, asked again; Activity-only until agreed (FR-016).
  2. Guardian push text stays "You have a new update." (FR-016, US5-6).
  3. A team with events can't be deleted, only archived (US6-2); season dates can't shrink past events (US6-3).
  4. Coach role description wording (FR-018).
  5. Head-coach permission by position is new data shape (FR-008): designed in the plan.
- Example counts checked against the example data: Navy on Sep 6, 2027 = 19 practices to come (20 minus the cancelled Sep 9) + 9 games = "28 to come · 9 games"; Tue/Thu from Sep 7 to Nov 11 = 20.
