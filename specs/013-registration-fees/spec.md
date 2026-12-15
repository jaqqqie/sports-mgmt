# Feature Specification: Registration fees (payments, first slice)

**Feature Branch**: `013-registration-fees`

**Created**: 2026-12-13

**Status**: Approved 2026-12-13. Owner, same day: "if you have any further questions, pls move forward with any recommendations you have until the slice is complete" — later gates take the recommended option; each such decision is marked "Decided by recommendation:" and listed under "Changed after approval" when it changes this spec.

**Input**: Owner brief 2026-12-13 (`/feature` arguments): a parent pays the season fee while registering a child, and the org admin sees who has paid. Stripe Connect with direct charges; the org is the merchant of record; no card data on our servers; Stripe's own payment screens; the org connects Stripe through Stripe's hosted onboarding in an in-app browser, returning by a deep link; Stripe webhooks are the record of truth. One PR to `main`.

Layouts chosen by the owner on 2026-12-13 from canvas https://claude.ai/artifact/2PM1Ev6rjs9wRFfXAKUQDc:
- **P1**: the sign-up page shows the season fee.
- **P2 option B**: register as today, then a separate pay step ("Pay $150" / "Pay later"). Option A (pay on the register form) was rejected.
- **P3**: Stripe's payment sheet (Stripe draws it; Apple Pay and card).
- **P4**: the child page's season row shows Unpaid / Paid / Refunded beside Registered, with a Pay button while unpaid.
- **A1**: the season page's Fees card (Connect Stripe the first time; then the fee, "N of M paid", Who has paid, Change fee).
- **A2**: set one fee per season.
- **A3 option B**: a Payments page of its own. Option A (a label on the registrations list) was rejected.
- **A4**: mark paid by cash or cheque.

Owner answers, 2026-12-13: one fee per season (not per division); when the fee changes, unpaid registrations owe the new amount and paid ones are never charged again.

**Sources**:
- Constitution v1.0.0: Principles I, II, IV, V, VIII, IX, XI, XIII; Additional Constraints (Secrets, Admin authentication, Law follows the user, Outbound requests).
- ADR 0015 (permissions as data; column-limited definer reads for a new kind of reader), ADR 0016 (fees hang off the registration), ADR 0013 (org-local dates).
- `docs/beginnings.md` (payments during registration).
- `docs/research/2026-11/`:
  - 03 §2, §6 (Texas surcharge ban, Tex. Bus. & Com. Code 604A.0021; counsel questions);
  - 04 §1, §2.5 (direct charges, account configuration);
  - 05 §3 row on Stripe, §4 decisions 1–2, §7 points 5–6, guardrail 8.
- Earlier specs: 009 (registration, the sign-up page and register form), 018 (child page, Teams & seasons), 020 (Manage root, season page), 002 (admin MFA, org activity).

## Decided by the owner (brief, 2026-12-13)

- The platform charges orgs, not families. There is no platform fee or markup on what families pay. Schedule, RSVP and chat are never behind a payment.
- Stripe Connect, direct charges: the org is the merchant of record, and the platform never holds families' money (Principle VIII). Card details are entered only into Stripe's own screens.
- Refunds happen in Stripe, by the org; the app shows the result.

## User Scenarios & Testing *(mandatory)*

Every scenario runs on a phone-sized screen (Principle XIII).

Example data (as 009):
- **Boerne Youth Chargers**, admins Dana Whitfield and Marcus Reyes; coach Ray Dawson (3rd–4th Chargers).
- **Fall 2027**, tackle, Aug 3 – Nov 14, 2027, four divisions (K–2nd, 3rd–4th, 5th, 6th), sign-ups close Jul 15, 2027.
- **Season fee**: $150.00.
- **Priya and Sam Ortega**, guardians of Leo (3rd grade) and Sofia (5th grade).

### User Story 1: A parent registers a child and pays the season fee (Priority: P1)

Dana connects the Chargers to Stripe once, from the Fall 2027 season page, and sets the season fee to $150. Priya opens the Chargers' sign-up link: the page shows "Season fee $150", per child, paid to the Chargers in the app. She registers Leo exactly as today. The next screen says Leo is signed up for Fall 2027 and offers **Pay $150** or **Pay later**. She taps Pay $150, Stripe's payment sheet opens, and she pays with Apple Pay. The app shows Leo's Fall 2027 row as **Registered · Paid**. Had she tapped Pay later, or had the card been declined, Leo would still be registered, his row would say **Unpaid**, and a **Pay $150** button on his page would let Priya or Sam pay at any time. Back on the season page, Dana opens **Who has paid** and sees Leo under Paid; she marks Mateo Garza's family, who handed her cash, as paid. Coach Ray sees none of this.

**Why this priority**: it is the slice. Each part (connect, fee, pay, see who paid) is useless without the others, so they ship together (owner: one PR).

**Independent Test**: in Stripe's test mode, with a test org connected through Stripe's hosted onboarding: register a child, pay with a Stripe test card, receive the webhook, see Paid on the child page and on the Payments page; mark another registration paid by cash; refund the card payment in Stripe's dashboard and see Refunded. API integration tests replay Stripe events (signed with a test secret) twice and out of order. pgTAP isolation tests check every role against the new reads.

**Acceptance Scenarios**:

*Connecting Stripe and setting the fee (A1, A2)*

1. **Given** Dana holds the new fees permission and the Chargers have never connected Stripe, **When** she opens Fall 2027, **Then** the season page shows a **Fees** card: "To take card payments, connect Boerne Youth Chargers to Stripe. Stripe pays families' money straight to your bank. Stripe will ask you to sign in, or to create a Stripe account for Boerne Youth Chargers." and **Connect Stripe**, and also **Set fee**.
2. **Given** that card, **When** Dana taps **Connect Stripe**, **Then** Stripe's hosted onboarding opens in an in-app browser; when she finishes (or leaves) it, the app returns to the Fall 2027 season page through a deep link, and the Fees card shows the org's Stripe state: **Connected**, **Stripe needs more details** (with **Finish Stripe setup**), or, when she left before starting, the first-time card again.
3. **Given** the Chargers connected Stripe while setting up Fall 2027, **When** Dana opens Spring 2028, **Then** its Fees card already shows Stripe as connected (one connection per org).
4. **Given** the Fees card, **When** Dana taps **Set fee** (or **Change fee**), enters 150 and saves, **Then** the card shows "$150", "0 of 58 paid" (paid count of the season's active registrations) and **Who has paid**. The fee screen says families pay exactly this amount, no extra charges are added, Stripe's processing fee comes out of what the org receives, and the app takes nothing.
5. **Given** an amount below $1.00, above $2,000.00, or with more than two decimal places, **When** Dana saves, **Then** the fee screen says what is allowed and saves nothing. **Given** she clears the field and saves, **Then** the season has no fee.
6. **Given** a fee is set but Stripe isn't connected (or needs more details), **Then** the fee still applies: families see it and owe it, they're told to pay the org directly, and Dana can mark payments made outside the app. Card payments start working once Stripe is connected.

*The parent pays (P1–P4)*

7. **Given** Fall 2027 has a $150 fee, **When** Priya opens the sign-up link, **Then** the page shows a **Season fee** card: "$150" and "Per child, paid to Boerne Youth Chargers in the app." (or "Per child, paid to Boerne Youth Chargers directly." when card payments aren't available), in place of today's line "Fees are paid to Boerne Youth Chargers outside the app.". **Given** no fee is set, **Then** today's line shows unchanged.
8. **Given** the register form, **When** Priya registers Leo, **Then** registration works exactly as today (same form, same rules, same record); if the season has a fee that Leo owes and card payments are available, the **pay step** opens over Leo's page: "Leo is signed up for Fall 2027", "3rd–4th · Boerne Youth Chargers", "Season fee $150", "Card details go to Stripe, not to this app.", **Pay $150**, **Pay later**, and "Leo stays registered either way. You can pay any time from Leo's page." Without a fee, or without card payments, the app lands on Leo's page as today.
9. **Given** the pay step, **When** Priya taps **Pay $150**, **Then** Stripe's payment sheet opens for exactly $150.00 to Boerne Youth Chargers, offering Apple Pay where the phone has it and a card. **When** Stripe confirms the payment to our server, **Then** the pay step says "Paid. Thank you." and Leo's row shows **Paid**. Until Stripe's confirmation arrives, the app never shows Paid; if it hasn't arrived after the sheet closes successfully, the pay step says "Payment sent. It will show as Paid once Stripe confirms it." and returns to Leo's page, which updates when it arrives.
10. **Given** the payment sheet, **When** Priya cancels it, or the card is declined and she gives up, **Then** she is back on the pay step, nothing is recorded as paid, and Leo stays **Registered · Unpaid**.
11. **Given** Leo is Unpaid, **When** Sam (Leo's other guardian) opens Leo's page, **Then** the Fall 2027 row shows **Registered** and **Unpaid**, "Season fee $150, not paid yet." and **Pay $150**, which opens the same pay step (heading "Pay Leo's Fall 2027 fee"). Any guardian of the child can pay (Principle V).
12. **Given** Leo's fee is paid by card, **Then** his row shows **Paid** and "Paid $150 on Jun 2, 2027"; **given** it was marked paid by the org, "Paid to Boerne Youth Chargers on Jun 3, 2027" (never the admin's name or note); no Pay button shows.
13. **Given** the Chargers fully refunded Leo's card payment in Stripe, **Then** his row shows **Refunded** and "Boerne Youth Chargers refunded $150 on Jul 20, 2027", with no Pay button. **Given** a partial refund of $50, **Then** the row shows **Paid** and "Refunded $50 of $150".
14. **Given** the fee is set, **When** Priya opens Sofia's page (registered before the fee was set), **Then** Sofia's row also shows **Unpaid** and **Pay $150**.

*Who has paid (A3, A4)*

15. **Given** the fee is set, **When** Dana taps **Who has paid**, **Then** the **Payments** page for Fall 2027 shows one emphasised summary block with three counts and totals (**Paid** 41 · $6,150; **Unpaid** 17 · $2,550 owed; **Refunded** 1 · $150), filter buttons **Unpaid** (selected first), **Paid**, **Refunded**, and one row per registration in that group: the child's first and last name, the division (or "Needs a division"), "registered Jun 2" for unpaid rows, and for paid rows how and when ("Card · Jun 2", "Cash · Jun 3", "Cheque · Jun 3").
16. **Given** a row, **When** Dana taps it, **Then** a **payment** page for that registration shows the child's name, division, the fee, its status, and its history: each card payment (amount, date), each refund (amount, date), and each org mark (cash or cheque, who marked it, when, the note). Unpaid: **Mark as paid**. Marked paid by the org: **Undo mark paid**.
17. **Given** **Mark as paid**, **When** Dana picks **Cash** or **Cheque**, optionally types a note ("Cheque 1042"), and taps **Mark paid**, **Then** the registration is Paid, the family sees Paid (AS-12), and an audit entry records who marked it, when, how and the note. **Undo mark paid** returns it to Unpaid and is audited the same way.
18. **Given** a registration was withdrawn or removed, **Then** it leaves the Payments page if it never had a payment; one with a card payment, a refund or an org mark stays, with "Withdrawn" or "Removed" after the division, so money is never hidden.

*Who can see it*

19. **Given** Ray is head coach of the 3rd–4th Chargers, **Then** nothing he can open (roster, team, schedules, chat, season pages) shows a fee status, amount or payment; the new reads return nothing to him. The same holds for registrar, treasurer and every other role that doesn't hold the fees permission, and for adults with no role in the org.
20. **Given** a guardian, **Then** they see the fee status of their own children's registrations only.
21. **Given** an admin without a verified MFA session, **Then** the Fees card, the Payments page and every fee action are refused as other admin-area permissions are (002).

*Stripe as the record of truth*

22. **Given** Stripe sends the same payment event twice, **Then** the second changes nothing. **Given** Stripe sends a refund event before the payment's success event, **Then** once both have arrived the registration shows the state Stripe holds (Refunded), not the order they came in. **Given** an event whose signature doesn't check, **Then** it is refused and nothing is recorded. **Given** a correctly signed event for an account or payment the app doesn't know, **Then** it is acknowledged and recorded as ignored, and no registration changes.
23. **Given** an org mark of Paid and then a card payment that also succeeds (or two guardians paying at once), **Then** both are recorded, the status is Paid, and the payment page shows "Paid twice. Refund one in Stripe." for the org. The parent's pay step won't start a new payment once the registration is Paid.

### Edge Cases

- **Fee changes after families registered** (owner answer): unpaid registrations owe the new amount (pay step, child page and the Payments page use the current fee); paid ones stay Paid and are never asked for more, whatever the new amount. A payment already started at the old amount and confirmed by Stripe counts as Paid. Clearing the fee leaves paid rows Paid and takes the Unpaid label off the rest.
- **Fee set for the first time mid-season**: every active registration without a payment becomes Unpaid.
- **Stripe disconnected or restricted by Stripe later**: card payments stop (pay step not offered; "paid to … directly" wording); recorded payments stay; the Fees card shows **Stripe needs more details**.
- **Archived season**: payment records stay readable; no new card payments, marks or fee changes.
- **Registration window closed**: paying an existing registration's fee still works.
- **Leaving the pay step during the sheet** (app backgrounded, killed): whatever Stripe confirms is recorded by the webhook; the parent sees the result the next time the page loads.
- **A dispute (chargeback)**: not handled in this slice; the payment stays Paid in the app; the org handles it in Stripe.
- **Two guardians tap Pay at the same moment**: both may succeed; AS-23.
- **Large text, VoiceOver**: every new screen follows Principle XI as today's screens (2× text cap, status labels spoken with their text, the summary block read as "Paid, 41, 6,150 dollars" and so on).
- **Loading and failures**: each new read shows the 014 placeholder while loading and its own error box with Try again (014).

### Navigation and focus contract

| View | Opened by a tap | Returned to by Back | Loaded fresh from a link/notice |
|---|---|---|---|
| **Pay step** (`/(tabs)/kids/[childId]/pay`, new) | After Register: opened over the child page (which carries today's after-Register card); focus on its heading "Leo is signed up for Fall 2027". From the child page's **Pay $150**: heading "Pay Leo's Fall 2027 fee", focus on it | Back (or **Pay later**) → child page: after Register, focus on today's after-Register card; otherwise on the row's **Pay $150** (or its status line once paid). After "Paid. Thank you." **Done** → child page, focus on the row's status line | Not a link target |
| **Stripe payment sheet** (Stripe's) | Over the pay step | Closing it returns to the pay step, focus on **Pay $150** (or on the result line) | — |
| **Season page** Fees card (existing page) | As today | Back from Set fee / Payments → season page, focus on the button that opened it | **Stripe return link** (new link kind, carrying org and season): the season page for that season, scrolled to the Fees card, focus on the Fees heading; MFA check as today's admin pages; an unknown or inaccessible season → today's admin fallback |
| **Set fee** (sheet) | Focus on the fee field's label | Save or Cancel → season page, focus on **Set fee** / **Change fee** | Not a link target |
| **Payments page** (`/(tabs)/admin/[orgId]/seasons/[seasonId]/payments`, new) | Focus on heading "Fall 2027 payments"; scroll at top; Unpaid selected | Back from a payment page → Payments page, same filter, focus on that row | Not a link target |
| **Payment page** (`…/payments/[registrationId]`, new) | Focus on the child's name heading | Back from Mark paid → payment page, focus on the status line | Not a link target |
| **Mark paid** (sheet) | Focus on its heading | Mark paid or Cancel → payment page, focus on the status line | — |

Leaving controls, from every page above: a **tab** goes to that tab as left (015); tapping the current tab returns to its root as today. The in-app browser for Stripe onboarding is closed by its own Done button, returning to the season page with focus on **Connect Stripe** / **Finish Stripe setup**. A user who loses the fees permission (or the child) while a page is open gets today's lost-access handling for that stack.

## Requirements *(mandatory)*

### Functional Requirements

*Money and Stripe*

- **FR-001**: Payments MUST be Stripe direct charges on the org's own connected Stripe account; the org is the merchant of record. The platform MUST NOT take an application fee, add any amount to the fee, hold, pool or move families' money (Principle VIII; owner).
- **FR-002**: Card details MUST be entered only into Stripe's own payment sheet (Apple Pay and card; Google Pay where available). The app's server and database MUST NOT receive or store card numbers, card security codes or bank details.
- **FR-003**: What the app sends Stripe MUST be limited to: the amount and currency (USD), the org's connected account, an opaque registration reference, and a description naming the season and the org ("Fall 2027 · Boerne Youth Chargers"). No child's name, birth date, grade or any other child data (Principle IX). What the payer types into Stripe's sheet goes to Stripe only. The ADR names exactly this list.
- **FR-004**: An org MUST connect its own Stripe account through Stripe's hosted onboarding, opened in an in-app browser and returning to the app by a deep link. One connection per org; the app stores only the connected account's identifier and its state as Stripe reports it (ready to take payments or not), never the org's bank details.
- **FR-005**: A registration's payment state MUST come only from Stripe's signed events (webhooks) and from org marks (FR-012). A client's report that the sheet succeeded MUST NOT mark anything paid.
- **FR-006**: Event handling MUST be idempotent (an event replayed any number of times changes nothing after the first) and order-independent (the stored state equals Stripe's current state of each payment, whatever order the events arrived in). Events failing signature checks MUST be refused; events for unknown accounts or payments MUST be recorded as ignored and acknowledged.

*Fees*

- **FR-007**: A season MUST have at most one fee, the same for every division, in USD, from $1.00 to $2,000.00 in whole cents, or none. Only holders of `fees.manage` (FR-014) MUST be able to set, change or clear it; each change MUST write an audit entry (Principle IV) with the old and new amounts.
- **FR-008**: A registration's fee status MUST be exactly one of: no fee (the season has none and the registration has no payment), **Unpaid**, **Paid**, **Refunded**, computed as: Refunded when every card payment is fully refunded and there's no org mark; Paid when any card payment isn't fully refunded or an org mark stands; otherwise Unpaid if the season has a fee. Unpaid registrations owe the season's current fee.
- **FR-009**: A guardian of the child MUST be able to pay an Unpaid active registration's fee, in a non-archived season, when the org can take card payments; the amount MUST be the season's current fee at the moment the payment starts. The server MUST refuse to start a payment for a registration that is Paid.

*Screens*

- **FR-010**: The sign-up page (009) MUST show the Season fee card per AS-7, the pay step per AS-8–10, the child page's Teams & seasons rows per AS-11–14 (status labels: Paid tone `neutral`, Unpaid tone `warning`, Refunded tone `info`, beside today's Registered tone `positive`).
- **FR-011**: The season page MUST show the Fees card (AS-1–6) to holders of `fees.read`; actions on it need `fees.manage`. The Payments page and payment page (AS-15–18) MUST need `fees.read`; Mark paid and Undo need `fees.manage`.
- **FR-012**: An org mark MUST record how (cash or cheque), an optional note (at most 200 characters), who and when; Undo MUST record who and when. Both MUST write audit entries and show in the payment page's history (AS-16). Whether org activity (002) lists them follows what it does for registration actions today (the plan reads it and copies its sentence style). Card payments and refunds recorded from Stripe events MUST also write audit entries (actor: Stripe).
- **FR-013**: Wording MUST be plain and match the canvas and AS above; money MUST show as "$150" when whole and "$150.50" otherwise; dates in the org's time zone (ADR 0013).

*Access*

- **FR-014**: Two new permissions MUST be added as data (ADR 0015), area `admin`, needing MFA: `fees.read` (see a season's fee, the Stripe connection state, the Payments page and payment pages: per registration only the child's first and last name, the division name, the registration's status and date, and the payment records) and `fees.manage` (connect Stripe, set the fee, mark and undo). `fees.manage` MUST come with `fees.read`. Only `org_admin` MUST hold them in this slice.
- **FR-015**: Fee readers MUST go through column-limited definer reads (ADR 0015/0016) returning exactly FR-014's columns; no existing table policy gains a branch. A `fees.read` holder MUST NOT gain birth dates, grades, guardians or contact details through them. Coaches' reads (`my_team_roster` and every other) MUST NOT gain payment data.
- **FR-016**: A guardian's read of their child's registrations MUST gain the fee status, the current fee, and the paid/refunded amounts and dates, for their own children only; never the org mark's note or the admin's name.
- **FR-017**: The webhook endpoint MUST accept Stripe's signed events without a user session and write only through narrow definer functions granted to the API's service role, which can record Stripe-reported facts and nothing else.

*Never behind a payment*

- **FR-018**: Unpaid status MUST NOT block anything else in the app: team placement, schedules, RSVP, chat, notices and every other function work the same for Unpaid, Paid and Refunded registrations (owner).

### Key Entities

- **Season fee**: the season's one amount (or none), who set it and when; changes audited.
- **Org Stripe connection**: one per org: the connected account's identifier, whether Stripe says it can take payments, when it last changed.
- **Card payment**: one per payment attempt Stripe reports for a registration: Stripe's payment identifier, amount, currency, state (succeeded, refunded amount), when; who started it (the guardian).
- **Org mark**: a registration's cash or cheque mark: how, note, who, when; undone (who, when).
- **Stripe event record**: each event's identifier, type, when received, whether applied or ignored; makes replays harmless.

## Success Criteria *(mandatory)*

- **SC-001**: In Stripe's test mode, a parent who has the link can register a child and pay in under 2 minutes on a phone (target; measured in stage 6).
- **SC-002**: In tests, every payment Stripe confirms shows Paid; replaying each event 3 times and in reverse order produces the same final status as delivering them once in order (0 differences).
- **SC-003**: No card number, security code or bank account number appears in the app's database, logs or API traffic (security review; tests that our requests to Stripe carry only FR-003's fields).
- **SC-004**: For every role without `fees.read` (coach, registrar, treasurer, office roles, other orgs' admins, adults with no role), every new read returns nothing (pgTAP isolation matrix).
- **SC-005**: From the season page, an admin reaches the list of who hasn't paid in one tap and marks a cash payment in three more.
- **SC-006**: The amount each family is charged equals the season fee to the cent, with no application fee (checked in the spike against Stripe's record of the test charge, and in tests of the request).

## Needs counsel or a Stripe account setting (release blockers, not code)

These go to `docs/release-blockers.md` at wrap-up:

1. **Counsel**: confirm direct charges with no application fee keep the platform outside money transmission (Principle VIII); review the terms orgs accept at Stripe onboarding and what the app tells families about who they're paying; confirm no fee wording reads as a card surcharge (Texas 604A.0021; we add none).
2. **Stripe platform (live mode)**: platform profile and Connect review; which account setup the ADR picks (e.g. Accounts v2 with Stripe-owned fees and losses, still marked preview per 04 §2.5) confirmed for live; Connect onboarding branding (name, icon, colours); the live webhook endpoint and its signing secret in the secret store.
3. **Stripe settings per org or platform**: payment methods on connected accounts (cards, Apple Pay, Google Pay); Apple Pay domain/merchant registration for connected accounts; statement descriptor; whether Stripe emails receipts to payers; payouts are the org's.
4. **Apple**: an Apple Pay merchant ID and the Apple Pay capability in the release build's signing.
5. **Store privacy labels**: payment information handled by Stripe, declared before release.

## Assumptions

- Families pay in US dollars; all orgs are in the US.
- Disputes, receipts from the app, push notices about payments, and the admin's To do rows for unpaid fees are not in this slice; Stripe's own emails and dashboard cover the org.
- "Only org admins" in this slice: the treasurer role keeps only `season_setup.read`; giving it `fees.*` is a data change later (memory: new access to org admins first). Its description ("Payments and reports come later") stays true.
- The `$1.00`–`$2,000.00` range is a sanity bound, not a business rule; widening it is a one-line change.
- A Stripe test account (the owner's) and Stripe's test mode are available for the spike, the integration tests' fixtures and stage 6's live smoke test.

## Out of scope (later slices)

- In-season charges, instalment plans, discounts and siblings, scholarships, per-division fees.
- Refunds from the app (the org refunds in Stripe; the app shows the result), disputes.
- Finance reports and exports, payouts view.
- The org's yearly platform subscription.
- Payment reminders (push, Home's Needs you, Manage To do).
- Fees permissions for roles other than org admin.

## Changed after approval

Each item below was decided by recommendation under the owner's rule (Status line). Every one can be undone until the PR merges.

1. **Payments-page totals** (AS-15, 2026-12-13, plan "Spec points"): Paid = card payments net of refunds plus standing org marks at the fee when marked; Unpaid owed = count × current fee; Refunded = the sum of refunds on rows whose status is Refunded only (amended 2026-12-13 at stage 3, M13: a partial refund on a Paid row lowers its Paid amount and isn't counted under Refunded).
2. **Refunded rows' second line** on the Payments page: "Refunded · Jul 20".
3. **Marks only on active, Unpaid registrations** (AS-16/17 made explicit).
4. **A guardian doesn't see the fee of a withdrawn or removed registration**: the child page lists active registrations only (009, unchanged).
5. **More than one card payment**: the child row's "Paid $150 on …" uses the first.
6. **Org activity** (FR-012, plan Q2): all six fee events (fee set/changed/cleared, Stripe connected, marked paid, mark undone, card payment, refund) are listed to `fees.read` holders only, never on the child's Activity page.
7. **Two admins changing the fee at once**: the second gets today's edit-conflict message (ADR 0014).
8. **Server without Stripe configured** (tests, other features): the pay step isn't offered; the admin sees "Card payments aren't set up on this server." Never seen in production.
9. **A Stripe account that Stripe closes or rejects** (stage 3, 2026-12-13, M11; edge case "Stripe disconnected or restricted later" narrowed): a *restricted* account still shows **Stripe needs more details**, but a *closed or rejected* one shows the first-time **Connect Stripe** card again, and connecting replaces the org's stored account (audited `fee.stripe_connected` with the old and new account ids). Payments already recorded keep the account they were charged on. Spec "one connection per org" still holds: one at a time.
10. **FR-003 wording** (stage 3, 2026-12-13, L2): "an opaque registration reference" is precisely **an opaque payment reference: our payment row's UUID** (`metadata.sm_payment`), which maps to the registration only in our database. Stripe never receives the registration's id.
11. **AS-2 "left before starting"** (plan Q4 fallback, stage 5, 2026-12-13): Stripe's newer accounts expose no field that says the admin never started onboarding, so after an admin leaves Stripe's pages without finishing, the Fees card shows **Stripe needs more details** with **Finish Stripe setup**, not the first-time card. (The fake Stripe used in tests can still show the first-time card; the live smoke test, T123, checks the real wording.)
12. **SC-005 tap count** (stage 7, 2026-12-13): Mark paid has no default method, so a parent's cash or cheque is never recorded as the wrong one by default. From the season page that is one tap to the list, then the row, **Mark as paid**, the method (Cash or Cheque) and **Mark paid**: one tap more than SC-005's "three more".
13. **Fee edit conflict** (stage 7, 2026-12-13): the conflict message names who changed the fee and when from the fee's own record. If the other admin cleared the fee meanwhile, the message names no one.
14. **Marks only on Unpaid registrations, enforced by the server** (stage 7, 2026-12-13): a Refunded registration or one in a season with no fee can't be marked paid (item 3 made a server rule).
15. **A closed or not-yet-open sign-up link shows no fee** (stage 3, 2026-12-13, P29): the link page shows the fee and whether card payment is offered only while registration is open; a closed, not-open or invalid link still shows names only (009 FR-022).
16. **No new database key for fees** (stage 3, 2026-12-13, P42): the fee tables reuse the registration's existing (id, season, org) key from 010. No behaviour change.
17. **Where the Fees card sits** (stage 5, 2026-12-13): on the season page, right under the Registration card and above the schedule and divisions, since a fee belongs with registration. The divisions now start lower on the page; older phone tests scroll to them.
18. **Manage tab while the app starts** (stage 6, 2026-12-13): after a cold start, until the app knows the person's roles, the Manage button is hidden but its pages stay reachable, so Stripe's return link (and a notice) opened with the app closed lands on the season page, not Home. Before, the whole tab was removed until then.
19. **Test-mode spike and live smoke test deferred** (stage 6, 2026-12-14): both need the owner's Stripe test keys (`STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` in the repo-root env file), which weren't there when the slice finished. Card payment and webhooks are proven against the fake gateway and signed test events. The spike script is ready to run once the keys are in; ADR 0024 then takes its corrections (tasks T080, T113, T123; release blocker 37(e)). **Update 2026-12-15:** the spike ran (T080, T113 done; ADR 0024 "Spike results"). It found one bug the fake couldn't: the account link sent a `configurations` field Stripe refuses, so Connect Stripe would have failed for every org; removed. The in-app smoke test (T123) still waits for a simulator run.
20. **Fees card: Stripe's sign-in** (2026-12-15, after the spike): the not-connected line gains "Stripe will ask you to sign in, or to create a Stripe account for {Org}.", because the hosted onboarding of a full-dashboard account opens on a Stripe sign-in screen, which puzzled the owner in the spike's click-through.
