# 045 — Registration, end to end: the shared design pass (roadmap item 10)

**Lane:** full: children's personal data, documents, money and who can read whose data; and the design is open.

## What and why

Six slices will build registration. This pass settles once what they share: where each of the 44 checklist items lives, who sees it, what the screens look like, and the order. No app code.

## Done when

- A1. All 44 items have a home, marked asked once or each season (`docs/registration-plan.md`, "Where each item lives").
- A2. Every kind of data says whether a parent, admin and coach sees it, with the sensitive ones marked ("Who sees what").
- A3. The owner has reacted to the mockups of the admin set-up and the parent's steps: https://claude.ai/artifact/WRkovEMFb5wbcf3zbHaRP7
- A4. The five questions below are answered and recorded as decisions.
- A5. The slice order is confirmed; the roadmap says so.

## Out of scope

- App, API or database changes. Each slice gets its own brief, plan and security review.

## Questions, answered

The owner approved all five recommendations, the slice order and the mockups as drawn (2026-12-22).

1. **Coach at the field (C1).** Recommended: coaches of the child's team see allergies, conditions and medicines, emergency contacts, and guardians' names and phones. Not insurance, doctor, address, birth date or documents.
2. **Public or private (A6).** Recommended: new clubs start private; any admin of that club or league can change it, and the change is recorded.
3. **Card on file (P8).** Recommended: not in the first season. Two payments, the second by reminder. The $250 equipment policy is signed, not charged automatically.
4. **One cart for football and cheer (P9).** Recommended: not yet. One child and one season at a time, with "Sign Sofia up too" next and the sibling discount applied by itself within a season.
5. **Order of steps (P3–P8).** Recommended: child, division, details, waivers, extras, pay. The sheet's order stays for admins.

## Plan

**Approach.** The design lives in `docs/registration-plan.md`, so later sessions read one file. Exact tables, permissions and routes are left to each slice's plan, against the code of that day.

**Rules kept.** I and V: org reads stay tied to an active sign-up (ADR 0016), and all guardians have equal access. II: each kind of data names its purpose; sensitive ones get their own table. III: images expire, the record of the check stays. IV: opening a document or a health note is recorded. VI: children have no accounts. VIII: no saved cards; clubs are paid directly. IX: no outside document check.

**Tests first.** None: no code.

---

## Work log

- [x] Sheet read in full (44 items), code and rules checked
- [x] Mockups drawn, rendered in a browser at phone width: 18 screens, nothing cut off or too wide
- [x] Items, access table and slices drafted
- [x] Owner's answers recorded in the plan and roadmap; the mockups already show them

### Changed after approval

### Deferred

- Phone flows the slices will need: `docs/release-blockers.md` row 47.
