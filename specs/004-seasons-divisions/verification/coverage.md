# 004 coverage matrix (audit, 2026-12-02)

Basis: `VERIFY_E2E=0 scripts/verify` passed (exit 4 = e2e skipped, not green); jest 70 suites/1009; pgTAP 31 files/4443. T070 e2e not written (waits for PR #4).
Abbrevs: API = apps/api/test/integration; M = apps/mobile/test/screens; D = packages/domain/test/season.test.ts; P = supabase/tests/database.

| Req | Tests | Status |
|---|---|---|
| US1-1 empty card | API seasons "[US1-1]"; M seasons-card "[US1-1]" | covered |
| US1-2 wizard step 1 -> 2 | M season-wizard step1/step2; API seasons "[US1-2..]"; P 064 | covered |
| US1-3 Start empty | M season-wizard "Start empty"; API seasons; P 064 | covered |
| US1-4 grade division row | API seasons; M division-form, season-page; D summarise | covered |
| US1-5 age division, "as of", no weight | API seasons (null weight); D summarise; M division-form/season-page | covered |
| US1-6 validation | API seasons it.each; P 022/064/065; M wizard/division-form/season-edit; D validate* | covered |
| US1-7 Current/Upcoming/Ended | P 066 (DST), API seasons, D seasonStatus, M season-page/seasons-card | covered |
| US2-1 preselect + preview | API seasons-copy; M season-wizard "[US2-1]" | covered |
| US2-2 copy fields, new as-of | API seasons-copy; M season-wizard; P 064 | covered |
| US2-3 independence | API seasons-copy; P 064 | covered |
| US2-4 one entry | API seasons-copy, sc004; P 042 | covered |
| US3-1 edit season | API seasons-edit; M season-edit; P 064 | covered |
| US3-2 edit division | API seasons-edit; M division-form; P 065 | covered |
| US3-3 remove division | API seasons-edit; M division-form (confirm text); P 065 | covered |
| US3-4 archive/restore/read-only | API seasons-edit; M season-page, archived-seasons; P 022 SM026 | covered |
| US3-5 delete rules | API seasons-edit; M season-page; P 022/064 | covered |
| US3-6 stale save (5 min who/when) | API seasons-edit; M season-edit/division-form it.each; P 064/065 | covered |
| FR-001 | API seasons; P 022/064; D validate | covered |
| FR-002 (two-step, atomic) | M wizard; API seasons-copy (name_taken copies nothing); P 064 | covered |
| FR-003 | P 066; D; API; M | covered |
| FR-004 | API/M season-edit; P 064 | covered |
| FR-005 | API seasons-edit; P 022/064 | covered |
| FR-006 (card, order, archived row) | M seasons-card (incl. Seasons above Admins); API seasons | covered |
| FR-007 | API seasons; P 022/065; D | covered |
| FR-008 | D compareDivisions; API seasons; M season-page | covered |
| FR-009 (edit, remove, cap 30) | API seasons (31st), seasons-edit; M division-form/season-page; P 022 SM025/065 | covered |
| FR-010 (stored per season, nothing judges) | copy independence tests; negative requirement, no behaviour to test | covered (by design) |
| FR-011 / SC-003 | P 033, 034, 031, 030, 032; API org-isolation, sc005-admin-gate (11 routes), seasons-edit 410 path ids, seasons-copy cross-org; M card/archive/wizard 2-org tests | covered |
| FR-012 | P 042; API sc004 it.each EVENTS; seasons-copy payload | covered |
| FR-013 (plain-language activity, no push) | API sc004, seasons-copy, seasons-edit; D orgActivity | covered |
| FR-014 | see US3-6; API 409 edit_conflict incl. removed admin name | covered |
| FR-015 (room for teams/league link/rules) | P 010 guards audit.entry season_id/division_id only; no test that the structure leaves room (structural, no behaviour) | WEAK |
| SC-001 / SC-002 timing | M seasons-card "[SC-002] one tap" covers the tap count only; SC-001 timed run | e2e-only (release blocker 1) |
| SC-003 | see FR-011 (3 orgs, 2 leagues, guardians, no-MFA, direct DB calls in 033) | covered |
| SC-004 | P 042; API sc004 (incl. no-write cases), seasons-copy | covered |
| SC-005 automated a11y | itIsAccessible on every new screen: light/dark x phone/ipad | WEAK (see gaps) |
| SC-005 screen-reader pass | none | e2e-only (release blocker 1) |
| Edge: two seasons current / order | API seasons, D compareSeasonsForCard, M seasons-card | covered |
| Edge: names unique ci, archived incl. | API seasons, P 022 | covered |
| Edge: overlap, new-year span, as-of outside, bounds | API seasons "[Edge Cases]"; P 065 | covered |
| Edge: 30 limit text | M division-form, season-page | covered |
| Edge: admin of two orgs | API org-isolation (ida), seasons-copy cross-org, M wizard | covered |
| Edge: removed while editing | API 410; M season-page/season-edit/division-form | covered |
| Edge: offline/retry, no double create | API seasons-idempotency; M wizard retry/offline | covered |
| Nav: focus targets, discard dialogs, Admin-tab tap | M wizard/season-edit/division-form/season-page/archived-seasons/seasons-card | covered |
| Nav: scroll restoration on Back | M season-page only asserts focus is not stolen | e2e-only (jest cannot show scroll) |
| Nav: "You're no longer an admin of <org>" on new views | admin-* tests cover 002 views; none of the 6 new season screens | UNCOVERED |
| Native date picker on device | M date-field/ui with picker mocked; bounds passed | e2e-only |

## Counts
covered 43 / weak 2 / e2e-only 4 / UNCOVERED 1

## Gaps
1. UNCOVERED: lost-admin-access on new views. Add to M season-page.test.tsx (and season-wizard/season-edit/division-form/archived-seasons) a case where the api answers 403/not-admin; expect "You're no longer an admin of <org>." and a return to Kids (pattern in admin-detail.test.tsx).
2. WEAK SC-005: VARIANTS is light/dark x phone/ipad; none renders at the largest text size (fontScale: 2 exists in the render options; used in ui/choice.test.tsx only). Add a fontScale variant in apps/mobile/test/_support.ts itIsAccessible, or per-screen cases.
3. WEAK FR-015: no test beyond audit.entry columns. Optional pgTAP in 010_catalog_guards.sql asserting divisions has a stable id PK and seasons has no columns that block later FKs; low value.
4. Minor: SC-002 asserts one tap on card -> page; the "two taps from org page" count is not asserted end to end (needs e2e).
