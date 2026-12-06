# Quickstart: 011, schedules

1. `nvm use && pnpm install`. Start the local stack as in `CLAUDE.md` (Docker running), then `pnpm exec supabase db reset` (migrations through 69).
2. Set up as 010's quickstart steps 2–3:
   - an org with an admin who passed the second step;
   - "Fall 2027" with grade divisions, whose start date is **today or earlier** (so you can test "ended" and "within 24 hours");
   - teams `3rd–4th Navy` and `3rd–4th Gold`;
   - two children registered by a guardian and put on Navy;
   - a coach invited to Navy as head and accepted, and a second coach as assistant.
3. As the admin, under `/v1/admin/orgs/<org>/seasons/<fall>`:
   - `GET …/teams/<navy>/event-form` → `locations: []`, `can.addGame: true`.
   - `POST …/teams/<navy>/events/preview` `{"firstDate": "<a Tuesday>", "untilDate": "<+9 weeks>", "weekdays": [2, 4]}` → `count: 20`, `issue: null`. With 7 weekdays over 18 weeks → `issue: "too_many"` and the count.
   - `POST …/teams/<navy>/events` with `addId` (a new uuid), `kind: "practice"`, the same `repeat`, `startTime: "18:00"`, `endTime: "19:30"`, `arriveTime: null`, `location: "Boerne City Park, Field 3"`, `notes: null` → 201, `added.count: 20`. The same body again → 200 `replayed: true`, and no second audit entry.
   - A game: `kind: "game"`, `date`, `startTime: "09:00"`, `endTime: "10:30"`, `arriveTime: "08:15"`, `opponent: "Helotes Hawks"`, `homeAway: "home"`, `repeat: null` → 201.
   - `GET …/teams/<navy>/schedule` → `counts.toCome: 21`, `gamesToCome: 1`. Every `upcoming[]` item has **exactly** `ScheduleEvent`'s keys (no who, no timestamps).
   - `GET …/teams/<navy>/event-form` → `locations` lists both places, most used first.
   - Change the game: `PATCH …/events/<game>` `{"expectedVersion": 1, "patch": {"startTime": "10:00", "endTime": "11:30"}}` → `version: 2`. The schedule shows `changed.was.startTime: "09:00"`. The same body again → 409 `edit_conflict`, with `changedBy.isMe: true`.
   - A notes-only patch → 200; the guardians get no new notice (`GET /v1/notices` as the guardian).
   - Cancel a practice starting within 24 hours: `POST …/events/<p>/cancel` `{"expectedVersion": 1, "reason": "lightning", "reasonText": null}`. The guardians' and coaches' notices have `urgent: true`. The guardian's `GET /v1/notices` lists it under `pinned`, not `items`. After `POST /v1/notices/<id>/read` it is in `items`.
   - Delete a practice → 204. A `GET` of that event → 410. Its "removed" notice opens `child_schedule` or `team_schedule`.
   - An event that has ended (insert one as the owner, quickstart step 7): change → 409 `event_ended`.
   - `GET …/schedule?divisionId=<3rd–4th>` → `items` by day; `counts` follow the filter. `GET …/schedule/summary` → `toCome`, `cancelledToCome`.
   - `GET …/teams/<navy>/events/<game>` → `history` oldest first.
4. Consistency:
   - `POST …/teams/<navy>/archive` with players → 409 `team_has_players` (010) first. Take the players off, then → 409 `team_has_events` with `eventCount`.
   - `POST …/teams/<navy>/delete` → 409 `team_has_events`.
   - `PATCH …/seasons/<fall>` with an end date before the last practice → 409 `season_events_outside` with `eventCount`.
5. As the head coach (`/v1/teams/<navy>`):
   - `GET …/schedule` → `can.addPractice: true`.
   - `POST …/events` with a practice → 201, and the guardians' notice reads "Coach <Name> added a practice …".
   - `PATCH` the game → 404.
   - `GET /v1/teams/<gold>/schedule` → 404.
   As the assistant: `can.addPractice: false`; every write → 404.
6. As the guardian:
   - `GET /v1/children/<child>/schedules` → `next` (and `nextOpen` when `next` is cancelled);
   - `GET /v1/children/<child>/teams/<navy>/schedule` → the same events;
   - `…/teams/<gold>/schedule` → 404;
   - the push rows in `app.push_outbox` for guardian notices carry no text: the dispatcher builds "You have a new update.".
7. Database checks:
   - `select app.org_local_instant(<org>, '2027-03-14', '02:30')` → null;
   - `select app.org_local_instant(<org>, '2027-11-07', '01:30')` → `2027-11-07 06:30:00+00` (the CDT reading);
   - `select kind, urgent, team_event_id from app.notice order by created_at desc limit 10`;
   - `select app.notice_purpose('staff_schedule_event_cancelled')` → `staff_notices`;
   - a coach whose latest staff consent is `push.staff_notices.v1`: their schedule outbox rows end `skipped_no_consent`, and a `staff_assigned` row is sent;
   - an ended event for step 3: as the owner, `insert into app.team_event (...)` with a past date, plus an `audit.entry` in the same transaction (`tests.past_event` in pgTAP does the same).
8. On the iOS simulator: paused. Skip until runs resume (plan "Phone flows").
9. Use `scripts/verify --quick` while working. At stage 6 run `VERIFY_E2E=0 scripts/verify` (not green: e2e is skipped while the simulator is paused). Record the measurements in plan "Performance".
