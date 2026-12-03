# Specification Quality Checklist: Staff roles, starting with coaches

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-02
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

- Some patterns are named on purpose because they are shared with 002–005 and fixed by ADR 0014: `back()`/`dismissTo`, 409 `edit_conflict` and client-chosen ids. The other specs name them the same way.
- These defaults were chosen without asking the user and are flagged at the gate:
  - Roles are defined platform-wide by the operator through migrations.
  - Limits: 6 coaches per team and 100 staff per org.
  - Coaches get no push notices.
  - Deleting a team with coaches is refused.
- Named examples checked against the draft rules:
  - The Staff row reads "5 coaches, 3 teams without a coach". The 5 are Luis, Kendra, Ray, Marcus and the pending Ashley. The 3 teams have no coach and no pending invite.
  - FR-015 picks Fall 2027 as the soonest upcoming season (today is 2026-12-02).
