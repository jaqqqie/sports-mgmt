# 050 — Places and waitlist (registration slice 10d)

**Lane:** full: it changes what a club sees about a child, who gets a scarce place, and sends families new messages.

## What and why

A club can limit how many children a division takes. When it is full, families join a waitlist instead of signing up. The line is a buffer for late families: when a place opens, or enough children wait for a new team, the club makes room and offers places. Item 4's waitlist; mockups A3, A7, P4, P10.

## Done when

- A1. **Limit.** An admin sets "Places" on a division (1–999, or no limit). The division shows "41 of 44 places taken" and how many are waiting. A copied season keeps limits. Lowering a limit below what is taken removes nobody.
- A2. **Parents see it.** In step 2 a division shows "3 places left" at five or fewer, or "Full · waitlist". Two families can never both get the last place.
- A3. **Join.** From a full division a parent sees their place in line and what the club will see, and joins at no cost: no details, waivers or payment. Either guardian can leave the line.
- A4. **Fair line.** While anyone is waiting, free places go only by offer; a new family can't slip in, even if the limit was raised.
- A5. **Offer.** An admin offers a place to one child, or to the first several at once (a new team: raise the limit, then "Offer 12 places"), and can take an offer back. All guardians get a notice and a push.
- A5b. **Days to answer.** The club sets 1–14 days per season; it starts at 3. An offer is held to the end of its last day; changing the setting doesn't move offers already sent. The same date is the "Pay by" date.
- A6. **Accept.** Home and the child's page show the offer and its last day, with "Finish sign-up" and "No thanks". Finishing the sign-up takes the place; "Pay by" then stays on the child's page, and the admin sees who is late. It works even after sign-ups have closed. An offer that runs out frees the place, and the child keeps their spot in line.
- A7. **Going over.** An admin can place or offer beyond the limit, but only after confirming "5th is full".
- A8. **Waitlist off.** One switch per season, on by default. Off: a full division can't be picked and nobody new can join. Those in line stay.
- A9. Only the club's org admins and the child's guardians see a waitlist entry. Coaches, registrars, treasurers, league admins and other clubs don't.

## Out of scope

- Automatic offers, reminders before an offer runs out, telling admins a place opened, email or text messages.
- Waiting for one division while signed up in another. Signing up elsewhere in the season takes the child off the line, and the app says so first.
- Full or free places on a club's public page. A3's "Match children by": each division sets that today.

## Questions, answered (owner, 2026-12-23)

1. **Days:** each club chooses (A5b).
2. **What the waitlist is for:** a buffer that may grow into new teams, so offers can go out several at once (A5).
3. **What the club sees of a waiting child:** name, grade, age, the date, and the name of the guardian who joined. No birth date, phone or email until they sign up.

## Confirmed with the defaults (owner, 2026-12-23)



1. **Signed up but not paid by the date: is the place lost?** **Default: no.** The admin sees "Not paid, was due Jun 4" and decides, as the approved rules say.
2. **May families join the line after sign-ups close?** **Default: the club chooses, with a second switch that starts off.**
3. **"Not sure, let the club choose"** signs a child up without a division. **Default: when every division that fits is full, it is hidden, so the family joins the line instead.** The server refuses it when every division in the season is full.

## Plan

**Approach.** A waitlist entry is its own record, not a kind of sign-up. Everything that treats an active sign-up as permission to see a family's data (rosters, chat, health notes, fees) therefore stays untouched. An offer is accepted by the normal sign-up, which skips the limit for that child and division. Offers run out by the clock when read, so no timed job is needed. ADR 0032.

**Who holds a place:** active sign-ups in the division, plus offers still running. **Open to new families:** no limit or fewer held than the limit, and nobody waiting. An offer that ran out counts as waiting.

**Two families, one place.** Sign-up, place, offer and limit changes lock the division row before counting. Order everywhere: season, window, child, sign-up or entry, division.

**Data** (migrations 95 notice kinds, 96 tables, 97 commands)
- `app.division.place_limit smallint null check (1..999)`; `placeLimit` in `add_division`, `update_division`, `create_season` copy and their audit.
- `app.season_waitlist(season_id pk, organization_id, is_on, after_close, offer_days, version, updated_by_adult_id, updated_at)`; no row = on, not after closing, 3 days, version 0.
- `app.waitlist_status`: `waiting, offered, signed_up, left, removed`.
- `app.waitlist_entry(id, organization_id, season_id, division_id, child_id, grade, status, joined_by_adult_id, joined_at, sharing_wording_version, offered_by_adult_id, offered_at, offer_expires_at, registration_id, ended_by_adult_id, ended_at, version)`. One live entry per child and season. Ended entries never change.
- Commands: `join_waitlist(p_id, p_code, p_child, p_grade, p_division, p_wording_version)`, `leave_waitlist(p_entry)`, `offer_places(p_org, p_season, p_entries [{id, version}], p_over_limit)` (one division, all or none), `take_back_offer(p_org, p_entry, p_expected_version)`, `remove_from_waitlist(p_org, p_entry, p_expected_version)`, `set_season_waitlist(p_org, p_season, p_expected_version, p_on, p_after_close, p_offer_days)`. `place_registration` gains `p_over_limit`. `register_child` checks the limit and closes the entry.
- Reads: `season_waitlist_rows(p_org, p_season)`, `season_places(p_org, p_season)`, `my_waitlist(p_child)`. `registration_link` and `open_waiver` also open, after closing, for a guardian holding an offer.
- A division with children in line can't be removed.
- Refusals: SM064 `division_full`, SM065 `waitlist_off`, SM066 `already_waiting`, SM067 `division_open` (join refused: sign up instead), SM068 `division_has_waitlist`.
- Notices to guardians: `waitlist_joined` (the other guardians), `place_offered`, `place_offer_taken_back`, `waitlist_removed`.
- Permissions: limits and the switch need `season_setup.manage`; offering and removing need `registrations.manage`; seeing the line and the counts needs `registrations.read`. None is new.

**API**
- `POST /registration-links/waitlist {id, code, childId, grade, divisionId, sharingWordingVersion}`; a repeat with the same id changes nothing.
- The sign-up page adds to each division `places {left: 1–5 | null, full, waiting}` (`waiting` only when full), and `waitlistOn`, `offerOnly`; to each child `waitlist {entryId, divisionId, position, offerUntil} | null`.
- `GET /children/:childId/registrations` adds `waitlist`, and `payBy` for an unpaid sign-up that came from an offer; the admin's payment rows add `payBy`; `DELETE /children/:childId/waitlist/:entryId`.
- `GET /admin/orgs/:orgId/seasons/:seasonId/waitlist`; `POST …/waitlist/offers {entries: [{id, expectedVersion}], overLimit}`; `POST …/:entryId/take-back`; `DELETE …/:entryId`; `PUT …/waitlist-setting {expectedVersion, on, afterClose, offerDays}`.
- `GET /needs-you` adds the item `place_offer`. Division pages add `placeLimit` and, for `registrations.read`, `taken` and `waiting`.

**Rules kept**
- **I, II:** row-level security on both tables, no direct reads; functions check the club or guardianship; both join the persona matrix. New personal data is the grade and who joined, for matching and contact. The club's view ends when the entry or season ends.
- **IV:** joining, leaving, offering, taking back, removing, limits and the switch are audited.
- **V:** every guardian can join, leave and accept, and all are told.
- **VII:** the club's view has its own versioned wording, `waitlist.sharing.v1`. Notices are operational and use today's channels.
- **VIII:** joining creates no fee and no payment. "Pay by" is a date shown, never a charge or an automatic removal.
- **XIII, XI:** all on the phone, 2× text, spoken labels.

**Accepted.** A parent with push off learns of an offer only by opening the app. Old app versions don't show "full"; they get a refusal at the end. A family sees how many are ahead of them. Lock time under many sign-ups at once is **unmeasured**; the race tests check correctness, not speed.

**Tests first** (two clubs, two families, two guardians): two sign-ups, a sign-up and an offer, and a placement racing for one place; a limit lowered mid-race; a new family while others wait; several offers at once with too few places, or one of them changed meanwhile; the days setting changed after an offer; joining after closing with the switch on and off; an offer accepted twice, by the other guardian, after it ran out, after being taken back, for another division, after closing, and after archiving; a sibling using that offer; a repeated join; a failed sign-up leaving the offer standing; over the limit with and without confirming; every other role's reads; a removed guardian; no fee while waiting.

**Keys needed from you:** none.

---

## Work log

- [x] Code, plan and mockups read; ADR 0032 (proposed); roadmap
- [x] Owner's answers worked in (configurable days, offers to several at once)
- [x] Owner's yes on the changed brief, all three defaults (2026-12-23)
- [x] Exact interfaces, below
- [x] Tests first (separate agent): pgTAP 127-129, API waitlist-{race,line,offers,access}
- [x] Database, API, contracts (pgTAP all green; integration files 1433/1434, the one failure fixed and its file re-run)
- [x] Phone: parent (step 2, join, offer, child's page, Home); admin (limit, switch, waitlist, over-limit confirm)
- [x] Demo data
- [x] `/code-review` and security review, one fix round
- [x] Full check without phone flows (2026-12-23, 26 min, every step that ran passed; not a full pass); blocker row 54

### Changed after approval

- Waitlist audit entries also carry the entry's id. Taking back an offer and removing a child are refused once the season is archived. An offer that ran out still shows the club its last day.
- From the reviews: the other guardians are told when a child leaves the line (notice `waitlist_left`; the Interfaces said "no notice", against rule V). When someone other than the joiner takes the child off, the club's activity says "A guardian", not a name it was never given. An offer never runs past the season's end. Placing a child in a division with others in line asks the admin first. A replayed join whose entry has ended is SM023. Removing a division after the season's end ends its line (audited, no notice).

### Deferred

Phone checks, retention of ended entries, counsel's look at the words: `docs/release-blockers.md` row 54.

## Interfaces (the tests and the build both follow these exactly)

Where this differs in detail from the Plan (`offer_last_day` for `offer_expires_at`, audit names), this section wins.

SQL functions: `security definer`, `search_path = ''`, execute for `authenticated` only. Refusals as today: SM001 not found or not allowed, SM008 no profile, SM009 not valid, SM022 changed, SM023 gone, SM026 archived, SM040 closed, SM041 already registered. New, all 409:

| Code | Name | When | `fields` |
|---|---|---|---|
| SM064 | `division_full` | no place for this family, or over the limit unconfirmed | `{divisionId: "full"}` |
| SM065 | `waitlist_off` | joining while the switch is off | |
| SM066 | `already_waiting` | the child has a live entry in this season | |
| SM067 | `division_open` | joining a division that takes sign-ups | |
| SM068 | `division_has_waitlist` | removing a division with live entries (detail = count, as SM039) | |

**Words.** *Live* = `waiting` or `offered`. *Running* = `offered`, `offer_last_day >= app.org_today(org)`, season neither archived nor ended. *In line* = live and not running. *Held* = active sign-ups of the division + running offers. *Open to families* = nobody in line and (`place_limit` null or held < `place_limit`). *Free* = `place_limit` - held, never below 0. *Position* = 1 + those in line in the division before it by `(joined_at, id)`.

**Tables** (RLS on, no direct reader or writer)
- `app.division.place_limit smallint check (place_limit between 1 and 999)`. Counts for `bump_version` and `division_fields_json` (`placeLimit`).
- `app.season_waitlist(season_id pk, organization_id, is_on boolean, after_close boolean, offer_days smallint check 1..14, version, updated_by_adult_id, updated_at)`. No row: true, false, 3, version 0. A copied season copies it.
- `app.waitlist_entry(id, organization_id, season_id, division_id, child_id, grade, status app.waitlist_status, joined_by_adult_id, joined_at, sharing_wording_version ~ '^waitlist\.sharing\.v[0-9]+$', offered_by_adult_id, offered_at, offer_last_day date, registration_id, ended_by_adult_id, ended_at, version)`. Unique `(child_id, season_id)` while live. Offer columns set when `offered`, kept on `signed_up`, null when `waiting`. Ended rows refuse changes (SM023), except the division going to null when it is removed. A version bump on every change of status or offer.

**Family** (caller must be an active guardian of the child, else SM001)
- `app.join_waitlist(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid, p_wording_version text) returns table (entry_id uuid, replayed boolean)`. Same id, child, season and adult: replay. An id already used for anything else: SM009. Then in order: season state (allowed: `open`; or `closed`/`closed_date` when on and `after_close`; else SM040), child, SM041, SM066, division of this season (SM023 `divisionId`), SM065, SM067 (only while the state is `open`). Audit `registration.waitlist_joined`; notice `waitlist_joined` to the other guardians.
- `app.leave_waitlist(p_entry uuid) returns void`: live, else SM023. Waiting or offered. Audit `registration.waitlist_left`. No notice.
- `app.my_waitlist(p_child uuid) returns table (entry_id, season_id, season_name, org_name, division_id, division_name, joined_at, joined_by_name, joined_by_is_me, "position" int, offer_last_day date, code text)`: live entries of seasons neither archived nor ended. `offer_last_day` only while running; `position` null then.
- `app.my_place_offers() returns table (entry_id, child_id, child_name, season_id, season_name, org_name, division_name, offer_last_day, code)`: running offers of all my children, soonest first.
- `app.my_open_sign_ups` leaves out a child with a live entry in that season.
- `app.register_child` (same signature). A running offer for this child in `p_division`: allowed in states `open`, `closed`, `closed_date`, no place check, entry becomes `signed_up` with `registration_id`. Otherwise the state must be `open` and the division open to families, else SM064. `p_division` null: SM064 when the season has divisions and none is open to families. Any other live entry of the child in this season ends as `left`, with its own audit entry `registration.waitlist_left` and no notice. All in one transaction. Audit `registration.created` adds `fromWaitlist: true` when an offer was used.
- `app.open_waiver` also works in `closed`/`closed_date` for a guardian with a running offer in the season.
- `app.registration_link(p_code)` adds `sign_ups_closed boolean`, `waitlist_open boolean`; each division adds `places: {left, full, waiting}`: `full` = not open to families, or sign-ups closed; `left` = free when 1-5 and not full, else null; `waiting` = number in line when full, else null. State is also `open` when closed but the caller could join the waitlist or holds a running offer; `sign_ups_closed` is then true. `app.registration_link_children` follows the same rule and adds `waitlist jsonb`: `{entryId, divisionId, divisionName, position, offerUntil}` or null.
- `app.my_child_registrations` adds `pay_by date`: the used offer's `offer_last_day`, only while the fee is `unpaid`.

**Club**
- `app.set_season_waitlist(p_org, p_season, p_expected_version int, p_on boolean, p_after_close boolean, p_offer_days int) returns int`: `season_setup.manage`; stale SM022 `waitlist`; archived SM026; null or out of range SM009 naming `on`, `afterClose` or `offerDays`; no change: same version, no audit. Audit `season.waitlist_changed` `{name, on, afterClose, offerDays}` before and after. `app.season_waitlist_setting(p_org, p_season) returns jsonb` `{on, afterClose, offerDays, version}` needs `season_setup.read`.
- `app.add_division(…, p_weight int, p_place_limit int default null)`; `update_division` patch key `placeLimit` (number or null; bad: SM009), locking the division row before it writes.
- `app.season_places(p_org, p_season) returns table (division_id, place_limit, held int, offered int, waiting int)`: `registrations.read`, else no rows.
- `app.season_waitlist_rows(p_org, p_season) returns table (entry_id, version, division_id, child_first_name, child_last_name, grade, age_on_as_of int, joined_at, joined_by_name, status text, offer_last_day date, offer_ran_out boolean, "position" int)`: `registrations.read`, else no rows; live entries, by division then `(joined_at, id)`; none once the season is archived or ended. `status` is `offered` only while running.
- `app.offer_places(p_org, p_season, p_entries jsonb, p_over_limit boolean) returns date` (the last day): `registrations.manage`. 1-50 distinct `[{id, version}]` of one division, else SM009 `entries`. Archived SM026, ended SM040. Each: missing or ended SM023, another version SM022, already running SM009 `entries`. held + n > `place_limit` and not `p_over_limit`: SM064. All or none. Last day = org today + `offer_days`. Audit `registration.waitlist_offered` per child `{offerLastDay, overLimit}`; notice `place_offered` to every guardian.
- `app.take_back_offer(p_org, p_entry, p_expected_version) returns int`: offered, running or not, else SM009 `status`; back to `waiting` in the same spot. Audit `registration.waitlist_offer_taken_back`; notice `place_offer_taken_back` only if it was running.
- `app.remove_from_waitlist(p_org, p_entry, p_expected_version) returns void`: audit `registration.waitlist_removed`, notice `waitlist_removed`.
- `app.place_registration(…, p_division uuid, p_over_limit boolean default false)`: held >= `place_limit` and not `p_over_limit`: SM064. Nobody in line is considered.
- `app.season_payment_rows` adds `pay_by date`, as above.
- `remove_division`: SM068. `delete_season`: any entry, ended too, SM045.
- Audit entries carry `child_id`, org, season, division and `after {seasonName, orgName, divisionName, childFirstName, childLastName}`, as `registration.created` does. The action names start with `registration` so the existing policy hides them from roles without `registrations.read`.
- Notice params `childFirstName, seasonName, orgName, divisionName`, plus `actorName` (`waitlist_joined`) and `offerUntil` (`place_offered`, a date). Target: the child.

**Locks.** season (share), window (share), child (update), entries (update, by id), division (`for no key update`), then count in a new statement.

**API** (`packages/contracts/src/api/waitlist.ts`, `apps/api/src/routes/waitlist.ts`)
- `POST /registration-links/waitlist {id, code, childId, grade, divisionId, sharingWordingVersion}` -> 201 `{entryId}`, 200 on a replay. Limits as `POST /registrations`.
- Sign-up page (state `open`): `signUpsClosed`, `waitlistOpen`; `divisions[].places {left, full, waiting}`; `children[].waitlist {entryId, divisionId, divisionName, position, offerUntil} | null`.
- `GET /children/:childId/registrations` adds `waitlist [{entryId, seasonName, orgName, divisionName, joinedAt, joinedBy {name, isMe}, position, offerUntil, code}]`; each item's `fee` adds `payBy`. `DELETE /children/:childId/waitlist/:entryId` -> 204.
- `GET /family/needs-you` adds `{kind: "place_offer", entryId, child {id, name}, seasonId, seasonName, orgName, divisionName, offerUntil, code}`, before the sign-ups.
- `GET /admin/orgs/:orgId/seasons/:seasonId/waitlist` -> `{divisions: [{id, name, placeLimit, held, free, rows: [{id, version, child {firstName, lastName}, grade, ageOnAsOf, outsideRange, joinedAt, joinedBy (the name, a string), position, offerUntil, offerRanOut}]}], can {offer}}`; only divisions with rows. Without `registrations.read`: 404.
- `POST …/waitlist/offers {entries: [{id, expectedVersion}], overLimit}` -> 200, the list. `POST …/waitlist/:entryId/take-back {expectedVersion}` and `DELETE …/waitlist/:entryId?expectedVersion=` -> 200, the list.
- Season detail adds `waitlist {on, afterClose, offerDays, version}`; `PUT …/seasons/:seasonId/waitlist-setting {expectedVersion, on, afterClose, offerDays}` -> 200 season detail. Each division adds `placeLimit`, `placesHeld`, `waitingCount` (the last two null without `registrations.read`); create and update take `placeLimit`.
- The existing placing route, `…/registrations/:registrationId/division`, adds optional `overLimit`. Payment rows add `payBy`.

**Words the family agrees to**, `waitlist.sharing.v1`, kept by version in `packages/domain/src/waitlist.ts`: "<club> will see <child>'s name, grade and age, when you joined, and your name. Nothing else is shared until you sign up."

**Test ids:** `register-division-<id>` (as today), `register-places-<id>`, `waitlist-join`, `waitlist-position`, `child-waitlist-<entryId>`, `waitlist-finish-<entryId>`, `waitlist-leave-<entryId>`, `child-pay-by`, `home-needs-action-offer-<entryId>`, `division-places`, `waitlist-on`, `waitlist-after-close`, `waitlist-offer-days`, `waitlist-group-<divisionId>`, `waitlist-offer-<entryId>`, `waitlist-offer-many-<divisionId>`, `waitlist-take-back-<entryId>`, `waitlist-remove-<entryId>`, `over-limit-confirm`.
