# Quickstart: 009, registration

1. `nvm use && pnpm install`; start the local stack as in `CLAUDE.md` (Docker running); `pnpm exec supabase db reset` (migrations through 63).
2. Set up an org with the operator CLI (`OPERATOR_DATABASE_URL` as `sm_operator`, `specs/002-org-admin-mfa/quickstart.md` §4): `org:create`, `admin:invite` for the first admin; accept it through the API with a signed-in test user and pass the second step. Through the API as that admin, create "Fall 2027" (`POST /v1/admin/orgs/<org>/seasons`) with grade divisions K–2nd (0–2), 3rd–4th (3–4), 5th (5), 6th (6).
3. As the admin:
   - `POST …/seasons/<fall>/registration/open` `{"expectedVersion": null, "closeDate": null}` → `SeasonDetail.registration`: `state: "open"`, `link` = `sportsmgmt://r#c=<22 chars>`, `shareLine` = `Register for <org> Fall 2027`, `version: 1`.
   - Again with `"expectedVersion": 1` → 422 `fields.state: "already_open"`; with `null` → 409 `edit_conflict` (a window exists now). With a season that has no divisions → 409 `no_divisions`.
   - `GET …/seasons/<fall>` as a registrar or treasurer of the org (007 world) → `registration: null`, every `registeredCount: null`.
4. As a guardian with one child (001: `POST /v1/children`):
   - `POST /v1/registration-links/lookup` `{"code": "<code>"}` → `state: "open"`, four divisions, the child with `ageOnAsOf` and `registration: null`. A made-up 22-char code → `{"state": "invalid"}` only.
   - `POST /v1/registrations` `{"id": "<new uuid>", "code": "<code>", "childId": "<child>", "grade": "3", "divisionId": "<3rd–4th>", "sharingWordingVersion": "registration.sharing.v1"}` → 201; the same body again → 200 (replay); a new id → 409 `already_registered`.
   - `GET /v1/children/<child>/registrations` → one item, `division.name` `3rd–4th`, `can.withdraw: true`.
   - The other guardian's `GET /v1/notices` → `registration_made`, target `child`; the child's activity → "You registered Leo for Fall 2027 with <org>" for the registering guardian.
5. As the admin: `GET …/registrations` → the row under 3rd–4th; `GET …/registrations/<id>` → birth date, age on Sep 1, 2027, grade 3, both guardians' phone and email. Register a 7th-grader with `divisionId: null` → under `needsDivision`; its detail says no division takes grade 7. `POST …/registrations/<id>/division` with the loaded version and 6th → placed; the same request again with the old version → 409 `edit_conflict` with `changedBy` and no `current`.
6. `POST …/divisions/<3rd–4th>/remove` while it holds a registration → 409 `division_has_registrations`, `registrationCount: 1`. `POST …/seasons/<fall>/delete` with any registration → 409 `season_has_registrations`.
7. Withdraw on or after the start date: create a season starting today, register, then `POST /v1/children/<child>/registrations/<id>/withdraw` → 409 `season_started`; the admin's `…/remove` with the version → 204, and each guardian gets `registration_removed`.
8. Close: `POST …/registration/close` → `state: "closed"`, `closedReason: "admin"`; the lookup now answers `{"state": "closed", orgName, seasonName}` and `POST /v1/registrations` → 409 `registration_closed`. Archive the season → reopen is refused (`season_archived`); restore → still closed (research R8).
9. On the iOS simulator (paused: skip until runs resume, plan "Phone flows"): open the link from Notes or Messages; signed out, it returns to the link page after sign-in.
10. `scripts/verify --quick` while working; `VERIFY_E2E=0 scripts/verify` at stage 6 (not green: e2e skipped, simulator paused). Record the three measurements in plan "Measurements".
