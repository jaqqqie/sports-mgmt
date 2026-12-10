# Specification Quality Checklist: UI building blocks

**Created**: 2026-12-10 · **Feature**: [spec.md](../spec.md)

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable (each FR maps to a component test or a grep: SC-001, SC-002)
- [x] Success criteria are measurable
- [x] Edge cases identified (cached data, cards inside pages, accent colours, reduced motion, chat rows)
- [x] Scope bounded: today's look, no tab change, no new screens; later slices listed
- [x] Navigation and focus contract stated (no views added; focus and Loading announcement)
- [x] Facts in "Why" come from a code survey on 2026-12-10, not estimates

Note: the spec names existing components (ListItem, LoadError, test ids) on purpose, because the phone tests pin their ids and labels.
