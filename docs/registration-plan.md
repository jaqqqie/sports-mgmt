# Registration, end to end: starting notes

Written 2026-12-22 from a conversation with the owner. This is the hand-off for the session that starts roadmap item 10. It records what was decided and what is still open; it is not a spec. Each slice gets its own brief on the full lane (`/leanflow:feature`).

## Why

Registration is the first big buy-in for a league. The owner wants the whole path "crisp and working": an admin sets a league up with its registration settings, a parent registers a child and everything they enter lands in the right place, and payment happens with no friction between parent, admin and app.

## Where it stands today

- **Getting in:** only through the season's sign-up link, or a "Needs you" row on Home for a family already registered with that organization. A new parent who adds a child has nowhere to go next. Nothing in Family or on the child's page offers a sign-up.
- **The parent's sign-up** (037): three steps. Choose or add the child; the season's form (grade and the sharing consent); pay the fee or pay later.
- **Afterwards:** the child's page shows Registered, Paid or Unpaid, and "Team not assigned yet" until an admin places the child.
- **The admin's side:** open registration with a close date and one fee per season, share the link, then work the Sign-ups list (place, move, withdraw, mark paid). Divisions have a grade or age range and a weight limit; there is no cap and no waitlist.
- **Not in the app at all:** document uploads, signed waivers, add-ons, discounts, payment plans, saved cards, more than one child per checkout, a "program" level above the season, any way to find a league.

## The owner's checklist

Google Sheet "Sideline360 — League Registration Setup & Data Collection Checklist" (owner's Drive, one tab): 44 items in five steps, each marked typed, signed or uploaded, with the programs it applies to (All, Football, Cheer) and whether it is required (14), an admin toggle that defaults on (26) or optional (4).

| Step | Items | What |
|---|---|---|
| 1 Season and divisions | 1–6 | Account holder's name, email, mobile; child's name; grade; eligible division or waitlist; sibling pairing (cheer); player photo |
| 2 Player, medical, documents | 7–28 | Photo; birth date and upcoming grade; school and district; home address; guardian 1 and 2; T-shirt, shorts, jersey, pants and helmet sizes; height and weight; tackle experience; emergency contacts 1 and 2; insurance; physician; allergies, conditions and medications; uploads: birth certificate, proof of residency, report card, physical |
| 3 Add-ons and merchandise | 29–33 | Preferred jersey numbers; printed program (+$20); yard sign (+$20, custom name); equipment bag (+$75, personalization +$15); scholarship donation |
| 4 Waivers and equipment | 34–40 | Concussion acknowledgement; liability waiver; parent code of conduct; photo and media release; volunteer roles and acknowledgement; equipment non-return policy ($250, editable) |
| 5 Pricing, plans, checkout | 41–44 | Automatic sibling discount; pay in full or two payments; card on file and auto-charge authorization; order review, "register another player" |

## Decided by the owner

- **All of it is in scope.** Setup, sign-up and payment must all work.
- **Two parts.** Some things an admin switches on or off for their league; the rest is what the parent does while registering.
- **Ask once.** What belongs to the family or the child (birth date, address, contacts, medical notes, a birth certificate) is set up on their profile and fills the registration form. The parent is prompted only for what cannot be filled in.
- **Find a league by search.** Parents can search for a league or organization by name and reach its open seasons, so a missing or dead link is never a dead end. A league or organization can be public or private; a private one is joined by link only.
- **Children are added from the Family tab only** (042), and a date of birth is picked, not typed (044).

## Proposed, not yet confirmed by the owner

These are the assistant's recommendations from the review of the sheet. The owner heard them and did not object; none is a decision.

- **Slices, in order,** each usable on its own:
  - 10a Find a league, eligibility by grade or age, and the division (items 2–4, 8).
  - 10b The configurable form: admin toggles, the typed fields, profile data that fills itself in (1, 5–7, 9–24, 29, 38).
  - 10c Signed waivers (34–37, 39, the signature part of 40).
  - 10d Document uploads, with "finish later" (25–28).
  - 10e Caps and waitlist, add-ons and donations, sibling discount, payment plans, card on file (4's waitlist, 30–33, 40–44).
- **Before any slice, one design pass** that all five depend on: where each of the 44 items lives (family, child, or this season's registration), who can see it (parent, admin, coach), and mockups of the admin setup and the parent's steps.
- **Fewer defaults on.** 26 toggles on by default makes a long first form. Default to the required items plus a football or cheer preset.
- **Don't block payment on uploads.** Register and pay, then "3 documents still needed" on the child's page; the admin sees who is incomplete.
- **Guardian 2 is an invite, not access.** Typing a second guardian's email sends the existing guardian invite; it does not grant chat or schedule access by itself.
- **No outside document check at first.** The sheet's "silent background document quality check" would send children's documents to another service (`docs/rules.md`, data leaving the system). Admins mark a document accepted or rejected.
- **Collect now, sync later.** SidelineTrack, SidelineEvals, Coach Sideline Tools, the Volunteers hub and Finances pre-orders don't exist; registration stores the answers.
- **Parent's order of steps:** child, division, details, waivers, extras, pay. The sheet's five steps read as the admin's setup order; the owner has not said whether parents follow the same order.

## Bigger than it looks

- Division caps and the waitlist: neither exists.
- More than one child in one checkout, and a discount across them.
- Football and cheer under one roof: a season has one sport today.
- Saved cards and later charges (installments, the equipment fee): Stripe supports it; the authorization wording and disputes need legal care.
- Whether "open the PDF before Sign unlocks" satisfies a league's insurer.

## Open questions for the owner

1. Which medical and contact details does a coach see at the field?
2. Does a new league start public or private, and who can change it?
3. Is card on file with automatic charges in for the first season?
4. Does the first league need one cart and one discount across football and cheer, or is one program at a time enough to start?
5. Do parents follow the sheet's five-step order, or the order proposed above?

## Rules this touches

Children's personal and sensitive data, documents (every view logged), money, who can read whose data, and data leaving the system: all in `docs/rules.md`'s risky areas. Legal questions (COPPA, e-signatures, retention, stored cards) go to the owner, not into code by guesswork.
