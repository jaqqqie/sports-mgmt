# Registration, end to end

The design pass of 2026-12-22 (`specs/045-registration-design`) is the last section, "The shared design". The owner approved it on 2026-12-22. The sections before it are the starting notes; where they differ, the shared design wins.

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

## Proposed at the start (settled since by "The shared design")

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

## Open questions for the owner (answered 2026-12-22, see "Decisions")

1. Which medical and contact details does a coach see at the field?
2. Does a new league start public or private, and who can change it?
3. Is card on file with automatic charges in for the first season?
4. Does the first league need one cart and one discount across football and cheer, or is one program at a time enough to start?
5. Do parents follow the sheet's five-step order, or the order proposed above?

## Rules this touches

Children's personal and sensitive data, documents (every view logged), money, who can read whose data, and data leaving the system: all in `docs/rules.md`'s risky areas. Legal questions (COPPA, e-signatures, retention, stored cards) go to the owner, not into code by guesswork.

## The shared design (approved by the owner, 2026-12-22)

Mockups (private to the owner): https://claude.ai/artifact/WRkovEMFb5wbcf3zbHaRP7. A1–A7 admin, P1–P10 parent, C1 coach.

### Decisions

1. **Coach at the field:** coaches of the child's current team see allergies, conditions and medicines, emergency contacts, and guardians' names and phones. Not insurance, doctor, address, birth date or documents.
2. **Public or private:** a new club or league starts private. Any admin of that club or league can change it; the change is recorded.
3. **Card on file:** not in the first season. Families can pay in two parts, the second by reminder. The $250 equipment policy is signed; nothing is charged automatically.
4. **One cart across football and cheer:** not yet. One child and one season at a time, then "Sign Sofia up too". The sibling discount applies by itself within one season, not across football and cheer.
5. **Parent's steps:** child, division, details, waivers, extras, pay. The sheet's order stays for admins.

### Where each item lives

There is no "family" record in the database, only adults, children and who is guardian of whom, and two guardians of one child may live apart. So "family" items are kept **on each child**; the app offers "same as Leo's" for a brother or sister. The parent still types them once.

| Kind | Items | What the parent does each season |
|---|---|---|
| **Parent's own account**, asked once | 1 and 11 (the same thing: name, email, mobile) | Nothing |
| **Child**, asked once | 2 name; 8 birth date; 6 and 7 photo (one photo, not two); 12 second guardian (an invite); 25 birth certificate | Nothing. A new club checks the birth certificate for itself |
| **Child**, "Still right?" | 9 school and district; 10 address; 20 and 21 emergency contacts; 22 insurance; 23 doctor; 24 allergies, conditions, medicines | One tap, or change it |
| **Child**, runs out | 26 proof of address (each season); 27 report card (each season); 28 physical (each year) | Uploads a new one when the old one has run out |
| **This season's sign-up**, filled in from last time | 3 and 8 grade (moved up a year); 13–17 sizes; 18 height and weight; 19 tackle experience | Checks and changes |
| **This season's sign-up**, asked fresh | 4 division or waitlist; 5 keep siblings together (cheer); 29 jersey numbers; 30–33 extras and donation; 34–37 waivers; 38 and 39 volunteering; 40 equipment return; 41–44 discount, plan, payment, final check | Answers, signs, pays |

Sizes sit on the season because an order placed in July must not change when a parent edits a profile in September.

### Who sees what

"Parent" is every guardian of that child. "Admin" is an org admin of a club where the child has an active sign-up; that access ends when the sign-up ends (ADR 0016). "Coach" is a coach of the child's current team. League admins, registrars and treasurers get none of the new fields. **S** = sensitive: its own table, never in logs.

| Data | Parent | Admin | Coach | Why it is collected |
|---|---|---|---|---|
| Name, grade, age | yes | yes | yes (today) | Roster |
| Birth date **S** | yes | yes | no, age only | Eligibility |
| Guardians' names and phones | yes | yes | **new: yes** | Reach a parent from the field |
| Guardians' emails | yes | yes | no | Club contact |
| Emergency contacts | yes | yes | **new: yes** | Emergency at the field |
| Allergies, conditions, medicines **S** | yes | yes | **new: yes**, each opening recorded | Emergency at the field |
| Doctor, insurance **S** | yes | yes | no | Injury claims; off unless the club needs it |
| Home address **S** | yes | yes | no | Residency |
| Documents **S** | yes | yes, each opening recorded | no, not even "missing" | Eligibility |
| Photo **S** | yes | yes | yes | Roster, printed program |
| Sizes, height, weight, experience, jersey numbers | yes | yes | no at first | Ordering gear, weight limits |
| Signed waivers | yes | yes | no | Proof of agreement |
| Extras, donation, payments | yes | yes; treasurers see no payments today either | no | Money owed |

The sheet sends documents to "Coach Sideline Tools". This design does not (rule II).

### Rules every slice follows

- A club's settings belong to one season and start from a football or cheer list. Copying a season copies them.
- Turning a question off stops asking it. It never deletes answers.
- A family sees one form: filled in, "Still right?", then what is missing.
- Unpaid fees and missing documents never cost a child their place.
- A signature stores who, when, and the exact PDF. A changed PDF is a new version.
- Private is the default. Search shows a club's name, town, sports and open seasons; never a child, family, team or schedule. A private club inside a public league is not listed.
- "Add your own question" (sheet item 9) waits: a free question could collect anything, a Social Security number included (rule II).

### Slices, in order

| Slice | A person can now | Items | Was |
|---|---|---|---|
| 10a Find a club | Search, open a club's page and sign up from it; admins choose public or private | 2, 3, 4 (without waitlist), 8 | 10a |
| 10b The form | Switch questions on or off; details fill themselves in; an admin can hide an address under a court order | 1, 5, 9–24, 29, 38 | 10b, without the photo |
| 10b-2 The coach's emergency page | See health notes and who to call, without signal | mockup C1 | part of 10b |
| 10c Waivers | Upload PDFs; parents read and sign | 34–37, 39, 40 | 10c |
| 10d Places and waitlist | Limit a division; join a waitlist; offer a place | 4 (waitlist) | part of 10e |
| 10e Extras and two payments | Extras, donation, sibling discount, pay in two parts | 30–33, 41, 42, 44 | part of 10e |
| 10f Documents and photo | Upload, check, accept or reject; see who is missing what | 6, 7, 25–28 | 10d |
| Later | Card on file, automatic charges, one cart for several children | 43, rest of 44 | part of 10e |

Changed from the first proposal: 10e is split because places and money are separate risks; the photo moves to documents because both need file storage, which the app does not have; documents go last because they need that storage, automatic deletion, and counsel's answer on how long to keep them. A club can check papers by hand until then.

The coach's emergency page is its own slice: with it, 10b's brief did not fit two pages (`specs/047-sign-up-questions`).

### To settle before the slice named

- **10b:** rule V says an admin can hide an address from a guardian under a court order. That does not exist yet. Collecting addresses without it could show one parent where the other lives, so 10b must build it.
- **10b-2:** the emergency page must work without signal, so health notes sit on coaches' phones. Proposed, for that slice's gate:
  - **Kept:** only the coach's current teams, and only names, health notes, contacts, and guardians' names and phones. Saved in the phone's own encrypted store (the one that holds the sign-in: readable only while the phone is unlocked, and it doesn't move to another phone), behind the app's lock, never in the ordinary cache. Whether a full roster fits there is unmeasured: try it before the gate.
  - **Cleared:** at sign-out; on a fresh install; as soon as the app learns the coach left the team, the child left it, or the season ended; and after 7 days without a refresh, when the page says to connect. A phone that stays offline keeps the notes until then.
  - **Recorded:** each opening, offline too: saved on the phone and sent when the signal returns, without duplicates.
- **10c (counsel):** whether typed names count as signatures, whether a child can sign on the parent's phone, whether "open, then sign" satisfies the insurer.
- **10e:** the organization is the merchant (ADR 0024); the second payment is a reminder, not a charge.
- **10f (counsel):** how long images are kept. After that only "checked by, on this date, accepted" stays (rule III), which is less than `docs/beginnings.md`'s "available at any time". Needs an ADR for storage.
- **All (counsel):** parental consent for children's data (COPPA).
