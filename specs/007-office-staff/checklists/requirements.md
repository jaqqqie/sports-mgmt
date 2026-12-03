# Specification Quality Checklist: Office staff (registrar and treasurer)

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-03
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

- As in 006, the spec names project patterns the user asked to reuse (409 `edit_conflict`, `dismissTo`, "the service"). These are cross-feature contracts, not a choice of stack.
- Activity examples were checked against `packages/domain/src/orgActivity.ts` (`placeIn`: org-wide roles get no article, "joined as registrar"). The share text was checked against `apps/api/src/routes/admin.ts:63-65` ("be a registrar"). The Staff row was checked against `staffRowText`: 6 coaches (Ashley's pending invite and Priya included), 2 teams without a coach.
- "As today" checks: step 1 already sends org-wide roles to 002's form (`InviteStep1.tsx:33`). By role already makes a card per non-admin role (`StaffPage.tsx:117`). Confirmation already makes org-wide memberships (migration 49). The org page and season pages already hide cards and controls by permission (`admin.ts:196-219`, `seasons.ts:296-298`). Remove from staff ends only the first non-admin role (`StaffMemberPage.tsx:33`), which FR-013 changes. The Admin gate always shows the admin-updates prompt (`gateState.ts`), which FR-009 changes.
