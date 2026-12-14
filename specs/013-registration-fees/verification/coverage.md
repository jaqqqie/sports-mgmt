# 013 registration fees: coverage audit (T121)

Run 2026-12-13 on branch 013-registration-fees. Run by me: contracts fees (36 pass), domain fees + feesActivity (49 pass), api unit fees-errors, fees-log-redaction, stripe-gateway-requests (37 pass), mobile jest for all fee screens, links and alias (14 suites, 255 pass). NOT run (by instruction): pgTAP (read only), API integration (needs DB; read only), Maestro flows, scripts/verify. "COVERED" for those means the assertions were read and match the requirement; not executed here.

Short names: P103..P108 = supabase/tests/database/103..108_*.sql. API-adm/-gp/-iso/-off/-wh/-act = apps/api/test/integration/fees-{admin,guardian-pay,isolation,mode-off,webhooks,activity}.test.ts. M = mobile jest under apps/mobile/test/screens (card = fees-card, onb = fees-onboarding, stack = fees-stack, astack = fees-admin-stack, a11y = fees-admin-a11y, pay = pay-step, sign = sign-up-fee, child = child-season-fee, pmt = payment-page, pmts = payments-page, setfee = set-fee). E2E = e2e/flows/fees-013-*.yaml (not run here).

## Acceptance scenarios

| ID | Tests | Status |
|---|---|---|
| AS-1 first-time Fees card + Set fee | M card (first time), API-adm (new season), P107, P105; E2E connect-and-fee | COVERED |
| AS-2 Connect Stripe, return link, states | M onb (open, done, needs details, refresh once), links/fees-native-intent, M astack stack 9/10/17, API-adm (connect chain, 302 return), API-wh (thin events), P108; E2E nav-01 | PARTIAL: "scrolled to the Fees card" is only a code comment in astack (line 127), no assertion |
| AS-3 second season already connected | API-adm AS-3/M14 (Spring 2028), card "connected", P107 | COVERED |
| AS-4 set fee, "0 of 58 paid", help text | setfee (help text exact, cents, version), card, API-adm (counts over active), P105/P107 | COVERED |
| AS-5 range, clear | setfee (422 sentence, clear), API-adm (1.00/2000.00 edges, 0.99, 2000.01, fractions, string), P105, contracts | COVERED |
| AS-6 fee without Stripe | card, API-gp (no Stripe, restricted), API-off, P104/P107, sign | COVERED |
| AS-7 sign-up Season fee card | sign (both wordings, replaces old line, $1,250, no fee unchanged), API-gp link `fee`, P104 | COVERED |
| AS-8 register then pay step | stack 1/3, pay (ready step text, no-division, current fee), API-gp, P105 | COVERED |
| AS-9 pay sheet, Paid only after Stripe | pay (FR-005: sheet "completed" is not Paid; Confirming; "Payment sent" after 10 s), API-gp (client never marks Paid, replay), P108 (never Paid before succeeded), stack 5 | COVERED |
| AS-10 cancel / decline | pay (cancel, decline, same attempt id), API-gp (decline records nothing), stack 2 | COVERED |
| AS-11 Sam sees Unpaid + Pay | child, API-gp (both guardians), P104 (bob), pay (heading "Pay Leo's Fall 2027 fee"), stack 4 | COVERED |
| AS-12 Paid by card / by org | child, API-gp (no name/note), P104 (note "Cheque 1042" absent), P107 | COVERED |
| AS-13 refunded / partial | child, API-gp, API-wh (refund states), P107, P108; E2E refund-shows | COVERED |
| AS-14 Sofia registered before fee | child, API-gp, P104, domain fees | COVERED |
| AS-15 Payments page summary, filters, rows | pmts, API-adm (totals rule, row order), P107, domain fees (M13), a11y (spoken phrase); E2E who-has-paid | COVERED |
| AS-16 payment page + history | pmt, API-adm, P104, P107; E2E | COVERED |
| AS-17 Mark / Undo, audited | pmt (method, trimmed note, null note, confirm undo, races), API-adm (201 chars, double mark, undo twice), P105, P106 | COVERED |
| AS-18 withdrawn/removed rows | pmts, API-adm, P104, P107 | COVERED |
| AS-19 coach and other roles see nothing | API-iso (8 routes 404 for 6 personas; coach reads carry no money key; before/after equality), P104 (full role matrix), P105, P107; card (no card without fees.read) | COVERED |
| AS-20 guardian sees own children only | API-gp (404 for other family), API-iso, P104 | COVERED |
| AS-21 admin without MFA refused | API-adm (all fee routes 403 mfa_required), P104 (hal_stale/hal_nocheck), P105 (SM016), card/pmt/pmts (invalidate MFA status) | COVERED |
| AS-22 replay, reverse order, bad signature, unknown | API-wh (3x, reversed, refund-first, bad signature, unknown, no-account), P108, P103 | COVERED |
| AS-23 paid twice, parallel pay | API-adm (mark then card, paidTwice), API-gp (second guardian), pmt ("Paid twice..."), fees-errors, P105 | COVERED |

## Functional requirements

| ID | Tests | Status |
|---|---|---|
| FR-001 direct charge, no application fee | stripe-gateway-requests (exact field list), API-gp gateway describe, P108, contracts | COVERED |
| FR-002 no card data stored | P103 (no card/bank columns), P106 (no card-like values), fees-log-redaction, contracts | COVERED |
| FR-003 what Stripe is sent | stripe-gateway-requests, API-gp (no child/registration data), contracts; Changed-10 (`metadata.sm_payment`) in gateway test | COVERED |
| FR-004 hosted onboarding, deep link, store only id/state | API-adm connect chain + sync, onb, P103, P107, P108 | COVERED |
| FR-005 state only from webhooks/marks | API-wh (signed "succeeded" for unpaid payment changes nothing), pay, P108, P105 (M2) | COVERED |
| FR-006 idempotent, order-independent, refuse/ignore | API-wh, P108 | COVERED |
| FR-007 fee bounds, permission, audit old/new | API-adm, P103, P105, P106, setfee | COVERED |
| FR-008 status computation | domain fees, contracts, P104, P107, API-gp, child | COVERED |
| FR-009 who may pay, current fee, refuse if Paid | API-gp (409/404/410/archived/replay), P105 | COVERED |
| FR-010 screens + tones | sign, pay, child (labels; tones neutral/warning/info/positive), domain | COVERED |
| FR-011 fees.read / fees.manage on screens | card (`can.*`), pmt (no buttons without manage), API-iso, P105 | COVERED |
| FR-012 marks, undo, audit, history, activity | P106, API-adm, API-act, pmt, fees-activity-text, domain feesActivity | COVERED |
| FR-013 money and date format | domain fees ($150 / $150.50), card, child, API (org-local dates) | COVERED |
| FR-014 permissions as data, MFA, manage implies read, admin only | P103 (SM031 cases), P104, API-iso (roles unchanged) | COVERED |
| FR-015 column-limited reads, no policy branch, coach unchanged | P103/P104 (only the listed functions granted; 013 adds no policy), API-iso (coach reads) | COVERED |
| FR-016 guardian read, no note/name | P104 (no mark column), API-gp, API-adm | COVERED |
| FR-017 webhook without session, narrow service functions | P103, P108, API-wh | COVERED |
| FR-018 unpaid blocks nothing | P105 (data-level: placement, schedules, chat), API-gp (registration list counts it) | COVERED |

## Success criteria

| ID | Tests | Status |
|---|---|---|
| SC-001 under 2 minutes | none by design | manual, pending (T123 runbook) |
| SC-002 replays and reverse order equal | API-wh, P108 | COVERED |
| SC-003 no card/bank data in db, logs, traffic | P103, P106, fees-log-redaction, stripe-gateway-requests, API-gp | COVERED (security review of real traffic is manual) |
| SC-004 every role without fees.read sees nothing | P104 (matrix), API-iso, P105 | COVERED |
| SC-005 one tap to unpaid list, three more to mark | card ("Who has paid" opens Payments), pmt, E2E who-has-paid | PARTIAL: tap count is asserted only in the E2E flow, not run here; no jest journey test |
| SC-006 charge equals fee to the cent, no app fee | stripe-gateway-requests, API-gp ("fee to the cent") | COVERED (the Stripe-record check from the spike is manual, pending) |

## Edge cases

| Edge case | Tests | Status |
|---|---|---|
| Fee changes after registration | API-gp (edge: fee changes), domain, child | COVERED |
| Fee first set mid-season | API-gp, P104, domain | COVERED |
| Stripe disconnected/restricted later | API-gp (restricted), API-wh (closed), card (`not_connected`, needs details), M11 | COVERED |
| Archived season | API-adm, API-gp, P105 (set, begin, record, mark, undo all SM026) | COVERED |
| Registration window closed, pay still works | API-gp (M14) | COVERED |
| App backgrounded during sheet | pay (polling window), API-wh (webhook records it) | COVERED |
| Dispute not handled | none (nothing to test) | n/a |
| Two guardians pay at once | API-gp, API-adm (AS-23) | COVERED |
| Large text / VoiceOver | a11y, pay a11y, child a11y; E2E a11y.yaml (dark/xxxl tour) | PARTIAL: jest covers labels only; the 2x text fit is a simulator check, not run, and not in the open xxxl list |
| Loading and failure states (014) | card, pay, pmt, pmts ("Loading", error box with Try again) | COVERED |

## Navigation and focus contract

| Row | Tests | Status |
|---|---|---|
| Pay step (after Register; from child page; Back; Done focus) | stack 1, 2, 4, 5, 13, pay (heading focus) | COVERED |
| Payment sheet closes to pay step with focus on Pay | pay (cancel/decline, Pay focused) | COVERED |
| Season Fees card, Back focus to opener | astack stack 7, 8 | COVERED |
| Stripe return link (cold start, season on top, unknown season, MFA) | astack stack 9, 10, 16; links/fees-native-intent | PARTIAL: scroll-to-card not asserted (see AS-2) |
| Set fee sheet focus in/out | setfee, a11y, astack stack 8 | COVERED |
| Payments page (focus, filter kept, row focus on Back) | pmts, astack stack 7 | COVERED |
| Payment page / Mark paid sheet focus | pmt, a11y, astack stack 8 | COVERED |
| Tab leaving, current tab re-press | stack 12, astack stack 14 | COVERED |
| In-app browser Done returns focus to Connect/Finish | onb | COVERED |
| Lost access (permission/child gone) | stack 6, astack stack 11, 15, pmt, pmts | COVERED |

## "Changed after approval"

| # | Tests | Status |
|---|---|---|
| 1 totals rule | API-adm (totals), domain (M13), pmts | COVERED |
| 2 "Refunded · Jul 20" | pmts | COVERED |
| 3 marks only on active, unpaid | API-adm (410 / 409), P105 | COVERED |
| 4 guardian doesn't see withdrawn/removed fee | no direct assertion; relies on 009's active-only list | PARTIAL |
| 5 first card payment used | child (H2), API-gp | COVERED |
| 6 six activity events, fees.read only | API-act, P106, fees-activity-text, feesActivity | COVERED |
| 7 edit conflict | API-adm, setfee | COVERED |
| 8 server without Stripe | API-off, card | COVERED |
| 9 closed/rejected account | API-adm (M11), API-wh, card | COVERED |
| 10 `metadata.sm_payment` only | stripe-gateway-requests (metaKeys equal), API-gp | COVERED |

## Gaps (UNCOVERED / PARTIAL) and what would close each

1. AS-2 / Stripe-return nav row: scroll to the Fees card is unasserted. Add to astack stack 9/10 an assertion that the season page's scroll ref is called (or the card's layout offset is scrolled to) when `focus=fees` arrives.
2. Changed-after-approval 4: add a jest or pgTAP case where a guardian's `my_child_registrations` read after the registration is withdrawn or removed (with a fee set and a card payment) returns no row/fee. Cheapest: one case in P104 or API-gp.
3. SC-005: add a jest journey (season page -> Who has paid -> row -> Mark paid -> Mark paid) counting taps, or accept the E2E who-has-paid flow as the proof and confirm it asserts the one-tap and three-tap steps in the stage-6 run.
4. Large text: the xxxl tour of the new screens stays open (E2E a11y.yaml needs the dark/xxxl pass); jest covers labels only.
5. Manual, pending (T123): SC-001 timing; Stripe-record check of the test charge for SC-006; live Stripe items (hosted onboarding, Apple Pay sheet, 3-D Secure redirect, real signed webhooks, refund in dashboard) and the release blockers in the spec's counsel/Stripe/Apple list.
6. Not executed in this audit: pgTAP 103..108, API integration (fees-*), Maestro flows. Their status comes from reading assertions; scripts/verify (T122) is the proof they pass.

No weak tests found among those read: the unit and component tests assert specific strings, tones, payloads and nav stacks; webhook tests compare against gateway state rather than the event body. Fixtures include two tenants (Chargers/Mustangs/Wimberley) and multiple persona roles in P104.
