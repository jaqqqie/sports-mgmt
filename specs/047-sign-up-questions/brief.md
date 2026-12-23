# 047 — Sign-up questions and a child's details (registration slice 10b)

**Lane:** full: it stores children's health notes and addresses, and changes who can read them.

## What and why

An admin chooses what each season's sign-up asks. A parent answers once; next time the form is filled in and asks "Still right?". Because addresses are now stored, an admin can hide one from a guardian under a court order.

**Split:** the coach's emergency page did not fit and is the next slice, 10b-2. How health notes are protected on coaches' phones, and when they are cleared, is in `docs/registration-plan.md`.

## Done when

- A1. "Questions" on a season (mockup A2): always-asked items are locked, the rest are switches. A new season starts from a football or cheer list; a copied season copies them.
- A2. Sign-up gains step 3 of 4, "Details" (P5): what we already have, "Still right?", then what is missing. Grade is moved up a year; sizes come from last time. "Same as Leo's" fills in a brother or sister.
- A3. Only address, first emergency contact and a health answer ("Nothing to tell" counts) are required. Anything else can be skipped, and the admin sees "Not given".
- A4. "Details" on a child's page lets any guardian see, change or clear these answers. The others are told what kind of thing changed, never its content.
- A5. An admin sees a sign-up's answers. Address, health, doctor and insurance open with one more tap, and each opening is recorded.
- A6. Admins see only what that family agreed to share at that sign-up. Earlier sign-ups share nothing new. Registrars, treasurers, coaches, league admins and other clubs see none of it.
- A7. An admin can hide a child's address from one guardian, after entering the order's date and confirming the club holds a copy. That guardian sees "Hidden under a court order. Ask <club>." everywhere, and can't change the address or invite guardians to that child. Every other guardian sees that it is on.
- A8. The address question warns which other guardians will see it, and offers "Don't enter it here: we have a court order". The sign-up goes through and the admin is told to speak to the family.

## Out of scope

- Player photo and uploading the court order (10f); "add your own question".
- Changing season answers after signing up; asking families already signed up when a question is switched on later.

## Each new field: why, and who sees it

Admin: an org admin of a club where the child has an active sign-up. **S** = sensitive, own table.

| Field | Why | Seen by |
|---|---|---|
| Home address **S** | Residency | Parent unless hidden; admin |
| Emergency contacts 1, 2: name, relationship, phone | Someone to call at the field | Parent, admin; coach in 10b-2 |
| Health note, or "nothing to tell" **S** | Emergency at the field | Parent, admin; coach in 10b-2 |
| Doctor: name, phone **S**; insurance: company, policy number **S** | Injury claims | Parent, admin |
| School, district | District eligibility | Parent unless hidden; admin |
| Shirt, shorts, jersey, pants sizes; head size; height, weight | Ordering gear, weight limits | Parent, admin |
| Seasons of tackle; three jersey numbers; keep siblings together; volunteer roles | Balancing teams, planning | Parent, admin |
| Court order: guardian, date, who set it **S** | Proof the hiding was allowed (rule V) | Admins of the club that set it |

## Questions, answered

Approved by the owner with all three recommendations (2026-12-22).

1. **School.** Hiding an address can hide the school too: a separate tick, off unless the order says so.
2. **End of access.** A club loses sight of these details 30 days after the season's end date.
3. **Volunteer roles.** Team parent, chain crew, concessions, field set-up, assistant coach.

**For counsel (not guessed; before real users):** (a) Does a signed-in parent agreeing on screen count as parental consent for a child's health note and address under COPPA, and is one guardian enough? (b) May we store an emergency contact who has not agreed? (c) How long may we and the club keep each field? (d) What must a club hold before hiding an address, and may it also stop that guardian inviting others? (e) Do medical-privacy laws, Texas's included, apply to health notes held by us or a club?

## Plan

**Approach.** Answers about the child live once, on the child; answers about the season live on the sign-up. The sign-up records which items the family agreed to share, and every club read is limited to that list. Not built: per-club copies, a general custody system.

**Data** (migrations 88 enum labels, 89 tables, 90 commands)
- `app.signup_item`: `address, contact_1, health` (always); `second_guardian, contact_2, school, doctor, insurance, jersey, pants, helmet, height_weight, tshirt, shorts, tackle, jersey_numbers, volunteer, siblings`.
- `app.season_questions(season_id pk, organization_id, items signup_item[], version, updated_by_adult_id, updated_at)`. No row means the sport's list. Football: second guardian, jersey, pants, helmet, height and weight. Cheer: second guardian, T-shirt, shorts, siblings. Health is always asked, unlike A2's switch: "never asked" must not look like "no allergies".
- `app.child_address`, `child_contact (child_id, slot)`, `child_health`, `child_doctor`, `child_insurance`, `child_school`: each with `version, confirmed_at, updated_by_adult_id, updated_at`. Guardians read them under RLS.
- `app.registration_answers(registration_id pk, shared signup_item[], address_withheld bool, …season answers)`.
- `app.address_restriction(id, child_id, adult_id, organization_id, hides_school bool, order_date, set_by_adult_id, set_at, lifted_by_adult_id, lifted_at)`.
- Permissions, `org_admin` only: `registration_details.read`, `guardian_restrictions.manage`. Questions use `registrations.manage`.
- Commands: `set_season_questions`, `save_child_details` (all or nothing, a version per item), `register_child` (extended), `open_private_details`, `hide_address`, `show_address`.

**API**
- `GET|PUT /admin/orgs/:orgId/seasons/:seasonId/questions`
- `GET|PUT /children/:childId/details`
- `POST /registrations` adds `questionsVersion`, `seen`, `answers`, `addressWithheld`. Anything changed meanwhile: 409.
- `POST …/registrations/:registrationId/private-details` (records, then returns); `PUT|DELETE …/registrations/:registrationId/guardians/:adultId/address-restriction`

**The address rule, and the ways round it that are closed**
- One function, `authz.address_hidden_from_me(child)`, decides for the policy and every read. A hidden address gives the same answer whether or not one is stored.
- It also covers brothers and sisters who share another guardian with the child: they may share the home.
- It holds if the hidden guardian is an admin of the club. An admin who is the child's guardian can't set or lift one.
- It survives removal and re-adding, and the end of the sign-up. Only the club that set it can lift it; if two clubs set one, both must.
- Setting it cancels that guardian's open invites for the child. They get no notice or activity line when the address changes.

**Rules kept**
- **I:** no organization branch on any child table; clubs read through column-limited functions tied to an active sign-up. Every table joins the persona matrix.
- **II:** purposes above; sensitive fields have their own tables; checks run before the insert, so no value reaches an error or log.
- **IV:** every change, opening, hiding and lifting is audited. Audit rows name the item, never its content: they can't be deleted.
- **V:** all guardians stay equal except under a restriction. Stopping a hidden guardian's invites is a narrow exception, recorded in ADR 0029 with the restriction design.
- **VII:** new sharing wording, version 3, lists exactly what is asked and says the team's coaches will see contacts and health notes, so nobody is asked twice.
- **XI, XIII:** phone screens, labels, 2× text. The Details page and the hide sheet have no mockup.

**Accepted:** until 10b-2 ships, coaches can't yet see the health notes families are told they will, so 10b-2 becomes a release blocker. An address seen before it was hidden can't be unseen.

**Tests first** (database and API; two clubs, two families, separated parents, siblings): A3, A5, A6, A7, A8; every closed way round; versions 1–2 sharing nothing; questions or details changing mid-form; repeated and stale saves; the 30-day end; no value in audit rows.

**Keys needed from you:** none.

---

## Interfaces (the tests and the build both follow these exactly)

All SQL functions are `security definer`, `search_path = ''`, execute for `authenticated` only. No signed-in user: SM001. No profile: SM008. New codes: **SM060** `address_hidden` (403), **SM061** `own_child` (403). SM022 now carries a detail the API returns in `fields` (`questions` or `details`: `"changed"`).

**Item values** (camelCase jsonb, the same in SQL, API and app; text is trimmed, empty becomes null, invisible and control characters are refused):
- `address {line1 1-100, line2 null|1-100, city 1-60, state US code, zip 12345 or 12345-6789}`
- `contact_1`, `contact_2 {name 1-100, relationship 1-40, phone E.164}`
- `health {nothing: bool, note: null|1-1000}`: exactly one of `nothing = true` or a note
- `doctor {name 1-100, phone}`, `insurance {company 1-100, policyNumber 1-50}`, `school {school 1-100, district null|1-100}`

**Season answers** (every key may be null = skipped; an unknown key, or a value for an item that is not asked, is SM009 with the key as detail): `jersey, pants, tshirt, shorts` one of `ys ym yl yxl as am al axl a2xl`; `headIn` 15-30, one decimal (item `helmet`); `heightIn` 24-90 and `weightLb` 20-400 whole (item `height_weight`); `tackleSeasons` 0-15 (`tackle`); `jerseyNumbers` 1-3 different numbers 0-99 (`jersey_numbers`); `volunteer` subset of `team_parent chain_crew concessions field_setup assistant_coach`; `siblingsTogether` bool (`siblings`).

**Questions**
- `app.season_items(p_season uuid) returns app.signup_item[]` (internal): the three always-asked items plus the row's, or the sport's list. Flag football: second guardian, jersey, shorts.
- `app.season_questions_for_org(p_org, p_season) returns table (version int, items app.signup_item[])`: version 0 when no row; items without the three always-asked. Needs `registrations.manage`; SM001 without it, SM023 when the season is not the club's.
- `app.set_season_questions(p_org uuid, p_season uuid, p_expected_version int, p_items text[]) returns int`: version 0 = no row yet. Stale SM022 `questions`; unknown, repeated or always-asked item SM009 `items`; archived season as other season writes. Same items: same version, no audit entry. Audit `season.questions_changed`, `{items}` before and after.
- `create_season` with a copy stores the source season's items as a row on the new season (version 1).

**Child's details**
- `app.my_child_details(p_child uuid) returns jsonb`: null unless an active guardian. `{items: {<child item>: {value, version, confirmedAt} | null}, hidden: null | {orgNames: [..], school: bool}, hiddenFrom: [{guardianName, orgName, school: bool}], last: null | {grade, ageAsOf, answers}}`. For a hidden guardian `items.address` (and `items.school` when hidden) is null and `hidden` is set, the same whether or not one is stored; `hiddenFrom` is `[]`. `last` is the child's newest sign-up of any club.
- `app.save_child_details(p_child uuid, p_items jsonb) returns void`: `{<item>: {version: int|null, value: {..}|null}}`, null value clears, null version = none stored. All or nothing. Not a guardian SM001; stale SM022 `details`; bad value SM009 with the item as detail; address or hidden school by a hidden guardian SM060, whether or not one is stored. Versions come from one sequence, so a cleared and re-entered item never repeats one. An unchanged value writes nothing.
- Audit `child.details_changed`, `after {changedFields: [items]}`, never a value, before null. Address, school and the rest each get their own row and their own `child_updated` notice to the other guardians. A guardian the address (or school) is hidden from gets no notice and can't read that row.

**Sign-up**
- `app.register_child(p_id, p_code, p_child, p_grade, p_division, p_wording_version, p_details jsonb default null)`, returning as today. Versions 1 and 2: `p_details` must be null; nothing new is shared. Version 3 and later: `p_details {questionsVersion int, seen {<child item asked>: version|null}, addressWithheld bool, answers {..}}`, else SM009.
- Checks, in order after today's: questions version (SM022 `questions`); every child item asked is in `seen` and equals the stored version, null when none (SM022 `details`; for a hidden item `seen` must be null and nothing is compared); `contact_1` and `health` present (SM009, item as detail); address present, or withheld, or hidden from the caller (SM009 `address`); `addressWithheld` with a stored address, or by a hidden guardian, SM009 `addressWithheld`; answers.
- Stores `shared` = every item asked, stamps `confirmed_at` on the items seen. `registration.created` and its notices never mention `addressWithheld`, and no guardian read returns it: it would warn the other guardian.
- `app.registration_link` adds `questions_version int, items app.signup_item[]`.

**Club reads** need `registration_details.read`, an active sign-up in that club, and org today no later than 30 days after the season's end date.
- `app.registration_details_for_org(p_org, p_registration) returns jsonb`: null when any of those fails or the sign-up shared nothing. `{shared: [items], answers, contacts: {contact_1, contact_2: value|null}, school: value|null, given: [private items that have a value], hidden: [items hidden from the caller], addressWithheld, hiddenFrom: [{guardianId, guardianName, orgName, school, mine: bool, orderDate, setAt, setByName}]}`; the last three only when `mine`, else null. Private items: `address, health, doctor, insurance`.
- `app.open_private_details(p_org, p_registration) returns jsonb {address, health, doctor, insurance, hidden: []}`, only shared items. Audit `registration.private_opened` every time. No permission or nothing shared SM001; ended or past the 30 days SM023.

**Hiding** needs `guardian_restrictions.manage`.
- `app.hide_address(p_org, p_registration, p_adult, p_order_date date, p_holds_order bool, p_school bool) returns uuid`: active sign-up else SM023; caller has or had a guardianship of the child SM061; `p_adult` not an active guardian SM023 `guardianId`; date in the future or before 1990 SM009 `orderDate`; `p_holds_order` not true SM009 `holdsOrder`. Repeated: same id, nothing written; changed date or school: same row updated, audited. Revokes the adult's open invites for every child the address is now hidden for.
- `app.show_address(p_org, p_registration, p_adult) returns void`: the sign-up may have ended; none active from this club SM023; SM061 as above.
- Audit `registration.address_hidden`, `registration.address_shown`: `{orgName, seasonName, childFirstName, childLastName, guardianName, school}`; the order date only in `audit.entry_sensitive`.
- `create_invite` and `reshare_invite` by a hidden guardian: SM060. Accepting an invite made by one: as an invalid invite.
- `authz.address_hidden_from(p_child uuid, p_adult uuid, p_school bool default false) returns boolean`: an unlifted restriction on that adult for this child, or for a child who shares another adult's guardianship (any status) with it. `authz.address_hidden_from_me(p_child, p_school)` calls it.

**API** (schemas in `packages/contracts/src/api/details.ts` and `questions.ts`)
- `GET .../seasons/:seasonId/questions` -> `{seasonName, sport, version, items}`; `PUT {expectedVersion, items}` -> the same.
- `GET /children/:childId/details` -> `my_child_details`; `PUT {items}` -> 200 the same. 404 when not mine. Limit `DETAILS_RULES` 30 a minute, 200 a day.
- `POST /registrations` adds optional `details` (as `p_details`; required with version 3). The lookup page's open state adds `questions {version, items}`.
- `GET .../registrations/:registrationId` adds `details` (null as above), `guardians[].id`, `can.openPrivate`, `can.hideAddress`.
- `POST .../registrations/:registrationId/private-details` -> `open_private_details`. Limit `PRIVATE_DETAILS_RULES` 60 a minute, 500 a day.
- `PUT .../registrations/:registrationId/guardians/:guardianId/address-restriction {orderDate, holdsOrder, school}` and `DELETE` -> 200 the registration.

**Sharing wording, version 3** (`registration.sharing.v3`; versions 1 and 2 stay accepted and recorded): heading and guardian lines as version 2; the child line lists name, birth date, grade and each item asked; a line "Coaches of <child>'s team will see health notes, emergency contacts, and guardians' names and phones."; closing "Nothing else on <child>'s profile is shared."

## Work log

- [x] Owner's yes on the brief, all three recommendations (2026-12-22)
- [x] ADR 0029 and the exact interfaces (below)
- [x] Tests first (separate agent), each seen failing on the missing feature
- [x] Database: migrations 88–90, matrix, area map
- [x] API, contracts, sharing wording version 3, activity wording
- [x] Parent screens: sign-up step 3, child's Details
- [x] Admin screens: Questions, answers and private details, hide the address
- [x] Demo data
- [x] Pinned lists and heavy callers searched (permissions, rate limits)
- [x] `/code-review` and security review, one fix round
- [x] Full check without phone flows (2026-12-22: everything else passes; no simulator here); flows not run, 10b-2 and counsel's questions are in `docs/release-blockers.md`

### Changed after approval

- An admin who is, or was, the child's guardian is not told that the family left the address out: they could be the person it is kept from.
- An invite cancelled by hiding an address, and every opening, shows in the child's activity under the club's name, not the admin's.
- "Same as Leo's" never copies a health note: one child's allergy must not land on another.
- "Hide address" is offered only on a sign-up that shared details, where the page can also show and lift it.
- After the reviews:
  - A sign-up never shares an address (or school) that is hidden from the guardian who made it, or that was left out at sign-up. This also covers sign-ups made before the hiding. The admin is told to speak with the family. To give that club the address later, the family signs up again.
  - A new sport brings its own list, unless an admin chose another, and moves the questions version.
  - A removed guardian's restriction still shows, so it can be lifted; a lift after the sign-up ended answers 204.
  - `my_child_details` adds `seenBy`; `registration_details_for_org` adds `hiddenBy`. The child's Details page warns who will see the address too.

### Deferred

- Lifting a hidden address after the child has left the club: the command allows it, no screen reaches it.
- Changing the date or the school tick of a hidden address: the command allows it; the app needs "Stop hiding" first.
