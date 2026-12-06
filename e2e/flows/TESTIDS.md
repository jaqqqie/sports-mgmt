# Test IDs and runner conventions for 001 flows and mobile tests

Screen lanes MUST put these `testID`s on the elements named. The jest tests (`apps/mobile/test/**`) and the
Maestro flows (`e2e/flows/**`) both use them; Maestro `id:` matches `testID` on iOS. Where a name ends in
`<id>` it is followed by the entity uuid (`kid-row-<childId>`, `guardian-row-<guardianshipId>`, ...); flows match
those with a regex (`id: "guardian-remove-.*"`). Visible copy quoted in the spec (e.g. "Invited, pending",
"That's not who I invited", "You no longer have access to <first name>") is asserted as text.

Conventions that are decisions of the tests (change test and screen together):

- Text primitive style prop is `variant` (display, title, heading, body, label, caption); `role` stays accessibility.
- Native stack headers set `headerBackTitle: "Back"`; Maestro taps the back button by that label.
- No auto-submit on the code screen: the user presses `code-submit`.
- DOB is typed as `YYYY-MM-DD` in a text field (a picker may replace it only if it keeps the same `testID` and accepts typed text).
- Relationship choices are radios `relationship-<mother|father|parent|step_parent|grandparent|legal_guardian|other>` (add child, invite).
- Tab bar buttons: `tab-kids`, `tab-activity`, `tab-account`.
- Secure-store keys the tests read: `biometricEnabled.<adultId>` (per adult, FR-003; a second adult on the phone gets their own biometric offer and setting; also `onboarded.<adultId>`), `pendingInvite`, `pushEnabled` ("true"/"false", the phone's push state; the API has no GET for it),
  `pushConsentAdult` (auth user id of the adult whose latest push consent on this phone is yes; a local mirror), `pushPromptDue` ("true" after a sign-out until the next sign-in settles push: silent re-registration or the pre-prompt), `lastActiveAt` (stamped only while unlocked or with the lock off).
- A push-opened notice detail route carries `from=push`; for `confirm_acceptance` it replaces itself with the child profile and pushes the confirm screen (Back lands on the child).

## Shared

| testID                                                                             | Element                                                                      |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `banner`                                                                           | Banner primitive root (live region / alert); `banner-retry` its Retry button |
| `screen` / `screen-content`                                                        | Screen primitive: background wrapper / the centred, max-width column         |
| `discard-dialog`, `discard-confirm` ("Discard"), `discard-cancel` ("Keep editing") | discard confirmation on Add child, Edit child, Invite, Edit my profile       |
| `tab-kids`, `tab-activity`, `tab-account`                                          | tab buttons                                                                  |
| `tab-teams` (006)                                                                  | the Teams tab, after Kids, only while `GET /v1/me` `teams.count > 0`         |

## Lock

`lock-screen`, `lock-unlock` (focus target; re-runs the prompt), `lock-use-email` ("Sign in with email instead", only in fallback),
`lock-content` (wrapper of the app content; hidden from accessibility while locked), `privacy-cover` (opaque cover on `inactive`/`background`).

## Auth and onboarding

| Screen                   | testIDs                                                                                                                                                                                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign in                  | `sign-in-email` (focus), `sign-in-submit`, `sign-in-error`                                                                                                                                                                                                                                                     |
| Code                     | `code-input` (focus; `textContentType=oneTimeCode`, number pad, maxLength 6), `code-submit`, `code-error`, `code-resend`                                                                                                                                                                                       |
| Profile setup            | `profile-first-name` (focus), `profile-last-name`, `profile-phone`, `profile-age-adult` and `profile-age-minor` (radios, neither preselected), `profile-submit`, `profile-sign-out`, errors `profile-first-name-error`, `profile-last-name-error`, `profile-phone-error`, `profile-age-error`, `profile-error` |
| Under 18                 | `under-18-message`, `under-18-done` (back to sign-in)                                                                                                                                                                                                                                                          |
| Biometric offer          | `biometric-offer-heading` (focus), `biometric-offer-enable`, `biometric-offer-skip`, `biometric-offer-error`                                                                                                                                                                                                   |
| Notifications pre-prompt | `notifications-heading` (focus), `notifications-explanation` (says what is sent, no names), `notifications-allow`, `notifications-skip`                                                                                                                                                                        |

## Kids

| Screen             | testIDs                                                                                                                                                                                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kids               | `kids-title` (focus), `kid-row-<childId>`, `kids-add`, `kids-empty`                                                                                                                                                                                                                                  |
| Add child          | `add-child-first-name` (focus), `add-child-last-name`, `add-child-preferred-name`, `add-child-dob`, `add-child-submit`, errors `add-child-first-name-error`, `add-child-last-name-error`, `add-child-dob-error`                                                                                      |
| Child profile      | `child-heading` (focus), `guardian-row-<guardianshipId>`, `guardian-remove-<guardianshipId>`, `guardian-handoff-<guardianshipId>`, `child-invite`, `child-invite-limit`, `child-edit`, `child-leave`, `invite-row-<inviteId>`, `activity-item-<activityId>`, `child-activity-see-all`                |
| Edit child         | `edit-child-first-name` (focus), `-last-name`, `-preferred-name`, `-dob`, `edit-child-submit`, errors `edit-child-first-name-error`, `edit-child-dob-error`                                                                                                                                          |
| Child activity     | `child-activity-title` (focus), `activity-item-<id>`, `child-activity-empty`                                                                                                                                                                                                                         |
| Invite             | `invite-name` (focus), `invite-contact-email`, `invite-contact-phone`, `invite-contact`, `invite-submit`, `invite-sent`, `invite-copy-link`, `invite-copied`, `invite-share-again`, `invite-revoke`, `invite-error`, errors `invite-name-error`, `invite-relationship-error`, `invite-contact-error` |
| Accept invite      | `accept-sentence` (focus), `accept-submit`, `accept-decline`, `accept-close`, `accept-waiting`, `accept-invalid`, `accept-already`, `accept-own`                                                                                                                                                     |
| Confirm acceptance | `confirm-sentence` (focus), `confirm-accept`, `confirm-reject`, `confirm-error`, `confirm-expired`                                                                                                                                                                                                   |
| Remove / hand-off  | `remove-heading` (focus), `remove-sentence`, `remove-confirm`, `remove-cancel`, `remove-error`; `handoff-heading` (focus), `handoff-sentence`, `handoff-confirm`, `handoff-cancel`, `handoff-error`                                                                                                  |
| Leave              | `leave-dialog`, `leave-confirm`, `leave-cancel`, `leave-error`, `leave-handoff-first`, `leave-go-handoff`                                                                                                                                                                                            |

## Activity and Account

`activity-title` (focus), `notice-row-<noticeId>` (label says "unread" when unread), `activity-empty`; `notice-sentence` (focus),
`notice-open-child`, `notice-open-confirm`; `account-name`, `account-edit-profile`, `account-biometric` (switch), `account-notifications`
(switch), `account-sign-out`, `account-sign-out-everywhere`; `edit-profile-first-name` (focus), `edit-profile-last-name`,
`edit-profile-phone`, `edit-profile-submit`, errors `edit-profile-first-name-error`, `edit-profile-phone-error`. There is no `edit-profile-email`.

## 002 Admin (org admin with MFA) test ids

Shared by the mobile lanes and the `admin-*` / `a11y-02` flows (plan Appendix B). Tab bar adds `tab-admin` (shown only when `GET /v1/me` `admin.orgCount > 0`).

- Accept admin invite: `admin-accept-sentence` (focus; names inviter, org, league and says the role needs a second sign-in step; the "already an admin" state keeps this id and its text contains "already an admin"), `admin-accept-button`, `admin-decline-button`, `admin-accept-waiting`, `admin-accept-invalid` (text contains "no longer valid", names nothing about the org).
- MFA setup: `mfa-setup-heading` (focus), `mfa-setup-passkey`, `mfa-setup-totp-link` (authenticator fallback; shown only when the phone cannot save a passkey (e2e mode `unsupported`) or a save failed, FR-009), `mfa-setup-cancel`, `mfa-setup-stop-confirm` ("Stop setting up?" confirm). TOTP: `mfa-totp-heading`, `mfa-totp-open-app`, `mfa-totp-copy-key` (copies the base32 key to the pasteboard), `mfa-totp-code`, `mfa-totp-confirm`.
- After setup (recovery codes were dropped 2026-12-01; setup ends on the org page): the one-time notifications pre-prompt `admin-push-allow`, `admin-push-later`.
- Check / recover: `mfa-check-heading` (focus), `mfa-check-passkey`, `mfa-check-code`, `mfa-check-submit`, `mfa-check-error`, `mfa-check-cant-use`, `mfa-check-cancel`; "I can't use Face ID here" (no code entry): `mfa-recover`, `mfa-recover-heading` (focus), `mfa-recover-ask-admin` (ask a co-admin to reset), `mfa-recover-only-admin` (sole admin: the Sports app team), `mfa-recover-back`.
- Org: `admin-org-list`, `admin-org-row`, `org-name-heading` (focus), `org-league`, `org-admins-card`, `org-admin-row` (one per admin, sorted by first name then last name; flows pick them with `index`), `org-invite-row`, `org-invite-button`, `org-backup-admin-card` (only while the org has exactly one admin and no pending/awaiting invite; "Add a backup admin so you're never locked out.") with `org-backup-admin-invite` (opens the same invite screen as `org-invite-button`), `org-invite-limit`, `org-activity-card`, `org-activity-item`, `org-activity-see-all`, `org-activity-title` (focus).
- Invite a co-admin: `admin-invite-name` (focus), `admin-invite-kind-email`, `admin-invite-kind-phone`, `admin-invite-contact`, `admin-invite-submit`, `admin-invite-copy-link` (visible on the sent state, after the share sheet closes). Invite row actions (an in-app sheet, not a native action sheet): `org-invite-share-again`, `org-invite-sheet-close`, `org-invite-revoke`, `org-invite-revoke-confirm`.
- Confirm: `admin-confirm-sentence` (focus; names the accepter and sign-in email), `admin-confirm-button`, `admin-reject-button`. Detail: `admin-detail-name` (focus), `admin-detail-second-step`, `admin-detail-reset`, `admin-detail-reset-confirm`, `admin-detail-remove`, `admin-detail-remove-confirm`, `admin-detail-leave`, `admin-detail-leave-confirm`. Account: `account-admin-notifications-switch`.

Conventions the 002 flows rely on (change flow and screen together):

- Tapping a notice that targets the confirmation opens it directly (after the lock and the MFA check), like 001's confirm notice; Back returns to Activity.
- The own admin detail always offers `admin-detail-leave`; with one admin the refusal text is "An organization needs at least one admin. Ask the Sports app team for help."
- "Invited, pending" is the text of an `org-invite-row`; the org limit text contains "up to 10 admins and pending invites".
- After removal elsewhere the next load shows "You're no longer an admin of <org>." then Kids, and `tab-admin` is gone. After five wrong codes the check shows "Too many tries. Wait a few minutes."
- Sign-out keeps the e2e software passkey (it models a synced passkey); only `sportsmgmt://e2e/passkey?mode=forget` or a reinstall clears it.
- Activity wording asserted: "Sports app team invited <name>", "<name> joined as an admin", "<name> set up a second sign-in step" (the signed-in admin sees "You" for their own actions, so Hal reads "You joined as an admin" and "You set up a second sign-in step").

Runner additions: `# RUNNER: xcrun simctl pbpaste -> ADMIN_INVITE_URL` (checks `sportsmgmt://a#t=<43>`; kept in `c.copied`/`ADMIN_INVITE_URL`). `TOTP_URL` is passed to every flow: the runner serves `GET http://127.0.0.1:${E2E_HELPER_PORT:-8788}/totp/<udid>` -> `{"code":"123456"}` from the setup key last copied on that simulator (`_lib/totp.js`; Maestro `http.get` from the simulator is UNCONFIRMED until research S2(b)). `pnpm --filter @sm/e2e e2e:validate` checks flows against the plans offline.

## Runner contract (for T035)

Each flow is one YAML file, run as segments. A comment line starting `# RUNNER:` is a segment boundary and an instruction.
The runner splits the file there, prepends the header (`appId`, `name`, `tags`, `---`) to every segment, runs the segments in
order with `maestro test`, and does what the comment says between them. App state persists between segments, so only the
first segment launches with `clearState`; later segments never relaunch unless the flow says `launchApp`.
Instructions that are not between two commands (the first lines of a flow) describe the **seed** the runner/harness creates
before launch. Env passed with `-e`:

| Env                            | Meaning                                                                                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL`, `CODE`                | the primary actor's address and the 6-digit code read from Mailpit (newest message for that address)                                                                                                      |
| `EMAIL2`, `CODE2`              | the second actor (flows with two people share one simulator and take turns)                                                                                                                               |
| `MAGIC_LINK`                   | `sportsmgmt://auth/confirm#th=<hash>` rewritten from the Mailpit email                                                                                                                                    |
| `SESSION_LINK`                 | `sportsmgmt://e2e/session?rt=<refresh token>&uid=<uuid>[&lock=1]`, minted by `# RUNNER: session link for $EMAIL[2] -> SESSION_LINK` (add `lock on` for the biometric lock); only the e2e build handles it |
| `INVITE_URL`, `INVITE_URL_NEW` | invite link rewritten to the custom scheme (`sportsmgmt://i#t=<token>`); `INVITE_URL_NEW` only in `us2-08` (the link after Share again)                                                                   |

Extra env beyond the four the orchestrator listed: `EMAIL2`, `CODE2`, `INVITE_URL_NEW`. The 60 s gap (`max_frequency`) between two
code requests for one address now applies only to `us1-04`; the runner waits where a comment says so. Biometric events are sent with
`xcrun simctl spawn <udid> notifyutil -p com.apple.BiometricKit_Sim.pearl.match` (or `.nomatch`) after the prompt is on screen.
Sub-flows live in `_lib/` and take their inputs as `env:` on `runFlow`; the runner must not run `_lib/` as a suite.
The share sheet is opened and dismissed (tap at `50%,6%`) but never driven (research S2); the in-app Copy link plus `simctl pbpaste` is the checked path.

## 004 Seasons and divisions test ids

Plan Appendix A; shared by the mobile screens and the `admin-seasons-*` / `a11y-03` flows. Every id was grepped in `apps/mobile/src`.

- Org page (Seasons card, above Admins): `org-seasons-card`, `org-seasons-empty` ("No seasons yet"), `org-season-row` (one per season not archived; its text starts with the name and carries sport, dates, status and division count), `org-season-status` (text: "Current", "Upcoming" or "Ended <date>"), `org-season-new`, `org-seasons-archived-row` ("Archived seasons (N)", only when N > 0).
- Wizard: `season-new-step` ("Step 1 of 2" / "Step 2 of 2"), `season-new-name`, `season-new-sport-<tackle_football|flag_football|cheer>` (radios), `season-new-start`, `season-new-end`, `season-new-asof` (each a date field, below), `season-new-next`, `season-new-cancel`; step 2: `season-new-step2-heading` (focus), `season-new-start-empty`, `season-new-copy` ("Copy <source>'s divisions"), `season-new-copy-choose`, `season-new-copy-source` (one per source while choosing), `season-new-preview` (the "You'll get" card), `season-new-preview-row`, `season-new-back`, `season-new-create`, `season-new-error`; also `season-new-copy-none`, `season-new-source-gone`, `season-new-sport-error`. The discard dialog is 001's `discard-dialog` / `discard-confirm` ("Discard") / `discard-cancel` ("Keep editing"), titled "Discard this season?" in the wizard.
- Date field (`<id>` is the field, a button named "<label>, <long date>" or "<label>, not set"): `<id>-sheet` (the iOS bottom sheet), `<id>-sheet-title`, `<id>-picker` (the native calendar), `<id>-done`, `<id>-cancel`, `<id>-error`. Used with `season-new-start|end|asof` and `season-edit-start|end|asof`. Android opens the system dialog instead of the sheet (the flows are iOS).
- Season page: `season-name-heading` (focus), `season-meta`, `season-status`, `season-asof`, `season-archived-banner`, `season-divisions-card`, `season-divisions-empty`, `season-division-row`, `season-add-division`, `season-division-limit` (shown instead of Add at 30), `season-edit`, `season-archive`, `season-archive-dialog` / `season-archive-confirm` / `season-archive-cancel`, `season-restore`, `season-delete`, `season-delete-dialog` / `season-delete-confirm` / `season-delete-cancel`, `season-error`, `season-conflict` (also on the edit form).
- Edit season: `season-edit-name`, `season-edit-sport-<sport>`, `season-edit-start`, `season-edit-end`, `season-edit-asof` (and their `-error`s), `season-edit-save`, `season-edit-error`.
- Division form: `division-name`, `division-basis-grade`, `division-basis-age`, steppers `division-from` and `division-to` (each the adjustable element, with `-dec`, `-inc` and `-value`), `division-to-error`, `division-weight`, `division-save`, `division-error`, `division-conflict`. **Retired in 005** (Remove moved to the division page as `division-page-remove*`): `division-remove`, `division-remove-dialog`, `division-remove-confirm`, `division-remove-cancel`. Division rows (`season-division-row`) now open the division page; Edit division is `division-edit` on that page.
- Archived list: `archived-seasons-title` (focus), `archived-season-row`.

004 flow conventions: Hal (EMAIL, co-admin, no second step) is on the phone and sets his passkey up in the flow; Ida (EMAIL2, harness) seeds and, in the conflict and removed-while-open flows, acts through the admin API (`Harness.createSeason`, `addDivision`, `updateSeasonAs`, `updateDivisionAs`, `seasonCommandAs`, `orgToday`). Calendar days are picked by `_lib/pick-date.yaml`
from a regex the runner puts in env (`START_LABEL`, `END_LABEL`, ...), built from the org's today; that sub-flow is UNVERIFIED (plan R6, release blocker 1(e)). Steppers are set by `_lib/add-division.yaml` with `-inc` / `-dec` taps: also unverified, since the buttons sit inside an accessible element.
`admin-seasons-us3-02` runs twice (variants `one-org` and `two-orgs`; env `ORGS`).

## 005 Teams test ids

Plan Appendix A; shared by the mobile screens and the `admin-teams-*` / `a11y-04` flows and the changed 004 flows. Text in quotes is what the flows assert.

- Season page (changed): `season-division-row` (always pressable; text "<name>, <summary> · <count>"), `season-teams-line` ("8 teams in 4 divisions" / "No teams yet"), plus 004's `season-name-heading`, `season-divisions-card`, `season-add-division`.
- **Changed in 006:** a `division-team-row` (and an `archived-team-row`) now opens the team page (`team-page-heading`); Edit team is `team-page-edit` on that page, and the form below is the route under it. Edit team's Back, Save and Archive return to the team page (Back once more for the division page); Delete returns to the division page; Restore returns to the team page. The flows tap `division-team-row`, wait for `team-page-heading`, then tap `team-page-edit`.
- Division page: `division-page-heading` (focus), `division-page-limits`, `division-page-season`, `division-page-notice`, `division-page-conflict`, `division-page-error`, `division-teams-card`, `division-teams-heading`, `division-teams-empty`, `division-team-row` (one per active team; text = name), `division-add-team`, `division-team-limit`, `division-archived-teams-row` ("Archived teams (N)"), `division-edit`, `division-page-remove`, `division-page-remove-dialog` / `-confirm` / `-cancel`, `division-remove-refused-dialog` / `division-remove-refused-confirm` (the OK button).
- Add / Edit team: `team-name`, `team-name-hint`, `team-name-error`, `team-save` ("Add team" or "Save"), `team-new-cancel` (header Cancel on Add), `team-error`, `team-conflict`; Division choice `team-division-choice` (group), `team-division-option` (one per division; text = name), `team-division-error`; `team-archive`, `team-archive-dialog` / `-confirm` / `-cancel`, `team-delete`, `team-delete-dialog` / `-confirm` / `-cancel`; discard is 001's `discard-dialog` / `discard-confirm` / `discard-cancel` ("Discard this team?" on Add).
- Archived teams: `archived-teams-title` (focus), `archived-team-row`.
- Team view (read-only): `team-view-heading` (focus), `team-view-line`, `team-restore`, `team-view-error`.
- Wizard step 2 (changed): `season-new-copy-teams` (checkbox, "Also copy team names (N teams)"; its description is the names-only line, no separate id); the preview row's caption gains " · N teams" while ticked.

005 flow conventions: as 004 (Hal on the phone, Ida seeds and acts through the API). New harness helpers: `Harness.addTeam`, `updateTeamAs` (name and/or divisionId at the current version), `teamCommandAs` (archive, restore, delete) and `removeDivisionAs`. New sub-flows: `_lib/open-season.yaml` (Admin tab, passkey setup, open the season from the org page), `_lib/open-division.yaml` (season row to division page) and `_lib/add-team.yaml` (Add a team on a division page, back on it after).
Flows not in plan Appendix A's list that rely on text rather than an id: the refused move into a full division ("5th already has 20 teams. Choose another division.") is asserted by text because the plan does not name its id. `admin-teams-us1-01-add` joins `SE_SMOKE`. None of these flows has been run (simulator runs paused 2026-12-01); selectors that depend on the screens (the `below:` order check, the Division choice option taps) are UNVERIFIED until a run.

## 006 Staff and coaches

Plan Appendix A; shared by the mobile screens, the `admin-staff-*`, `coach-*` and `a11y-05` flows and the changed 005 flows. Rows are found by `id` + `text`, as in 005. `<x>-dialog` is a `ConfirmDialog`; its buttons are `<x>-confirm` and `<x>-cancel`.

- **Org page (changed):** `org-staff-row` (text = `staffRowText`: "Staff · 5 coaches, 3 teams without a coach"), below the Admins card. 002's `org-admins-card`, `org-activity-card` and 004's `org-season-row` are each absent without their permission.
- **Staff page:** `staff-heading` (focus), `staff-season-choice`, `staff-season-option` (text = season name), `staff-view-by-role`, `staff-view-by-team`, `staff-invite`, `staff-notice`, `staff-error`, `staff-no-seasons`. By role: `staff-section` (one per role; heading text = plural label), `staff-person-row` (text "<name>, <line>"), `staff-invite-row` (text "<name> · invite pending · <team>"), `staff-gaps-card`, `staff-gap-row` (text = team name), `staff-gaps-none`. By team: `staff-division-heading`, `staff-team-row` (text "<team>, <staff or No coach>"), `staff-team-add`.
- **Staff member page:** `staff-member-name` (focus), `staff-member-roles`, `staff-member-season` (heading per season), `staff-member-team-row`, `staff-member-remove`, `staff-member-remove-dialog` / `-confirm` / `-cancel`, `staff-member-error`.
- **Invite step 1:** `staff-invite-step1-title` (focus), `staff-invite-role-option` (text = label; accessibility hint = description), `staff-invite-next`, `staff-invite-cancel`.
- **Invite step 2:** `staff-invite-name` (focus), 002's `admin-invite-kind-email` / `admin-invite-kind-phone` / `admin-invite-contact`, `staff-invite-season-option` (hidden when the team is preset), `staff-invite-team-choice`, `staff-invite-team-option` (text "<team>, <staff or No coach>"), `staff-invite-position-head`, `staff-invite-position-assistant`, `staff-invite-position-reason`, `staff-invite-submit`, `staff-invite-error`; discard is 001's `discard-dialog` / `discard-confirm` / `discard-cancel` ("Discard this invite?").
- **Team page (admin):** `team-page-heading` (focus), `team-page-division`, `team-page-season`, `team-page-notice`, `team-staff-card`, `team-staff-heading`, `team-staff-row` (text "<name> · <position>[ · invite pending]"), `team-staff-empty`, `team-staff-add`, `team-staff-limit`, `team-page-edit`, `team-page-error`.
- **Picker:** `staff-picker-title` (focus), `staff-picker-invite-new`, `staff-picker-row` (text "<name>, <caption>"), `staff-picker-position-head`, `staff-picker-position-assistant`, `staff-picker-position-reason`, `staff-picker-add`, `staff-picker-error`.
- **Coach-on-team sheet:** `staff-sheet` (overlay), `staff-sheet-title` (focus), `staff-sheet-make-head`, `staff-sheet-make-assistant`, `staff-sheet-remove`, `staff-sheet-see-all`, `staff-sheet-close`, `staff-sheet-conflict`, `staff-sheet-error`; dialogs `staff-swap-dialog` / `-confirm` / `-cancel` and `staff-remove-dialog` / `-confirm` / `-cancel`.
- **Edit team (moved, changed):** 005's ids; new `team-delete-refused-dialog` / `team-delete-refused-confirm` (OK).
- **Pending invite sheet:** 002's `org-invite-sheet`, `org-invite-share-again`, `admin-invite-copy-link`, `org-invite-revoke`, `org-invite-revoke-confirm`, `org-invite-sheet-close`; new `org-invite-team-line`.
- **Acceptance (changed):** 002's ids plus `admin-accept-role-line`, `admin-accept-mfa-line`, `admin-accept-already-on-team`. **Confirm (changed):** 002's `admin-confirm-sentence`, `admin-confirm-button`, `admin-reject-button`, plus `admin-confirm-no-team`, `admin-confirm-head-taken`, `admin-confirm-as-assistant`, `admin-confirm-blocked`.
- **Teams tab:** `tab-teams`, `my-teams-heading` (focus), `my-teams-org-heading`, `my-teams-season-heading` (text "<season> · <status>"), `my-teams-row` (text "<team>, <caption>"), `my-teams-empty`, `my-teams-notice`.
- **Staff alerts ask (one component, two places):** on the acceptance screen `invite-notifications-prompt` (screen), `invite-notifications-heading` (focus), `invite-notifications-allow`, `invite-notifications-not-now`, `invite-notifications-error`; on the Teams tab `teams-notifications-prompt`, `teams-notifications-heading` (focus), `teams-notifications-allow`, `teams-notifications-not-now`, `teams-notifications-error`.
- **Account (changed):** `account-staff-notifications-switch`. **Notice detail (changed):** 001's `notice-sentence`, `notice-note`; new `notice-open-team` (target `my_team`) and `notice-open-teams` (target `my_teams`).
- **Coach team page:** `coach-team-heading` (focus), `coach-team-division`, `coach-team-season`, `coach-team-staff-card`, `coach-team-staff-row` (text "<name>[ (you)] · <position>"), `coach-team-admins-card`, `coach-team-admin-row`, `coach-team-step-down`, `coach-team-step-down-dialog` / `-confirm` / `-cancel`, `coach-team-banner`, `coach-team-error`.
- **Roster card (010, team page):** `roster-card`, `roster-heading` (text "Roster · N"), `roster-no-team-line`, `roster-add`, `roster-row-<registrationId>` (text "<name> · Grade g · Age a"), `roster-remove-<registrationId>`, `roster-empty`, `roster-notice`, `roster-conflict`, `roster-error`; Remove confirm (`ConfirmDialog` prefix `roster-remove`): `-dialog` / `-words` / `-confirm` / `-cancel`. Maestro `id` is a full-match regex, so flows select rows as `roster-row-.*`.
- **Add players (010):** `add-players-title` (focus), `add-players-cancel` (body button; the native back is hidden), `add-players-filter-none`, `add-players-filter-other`, `add-players-row-<registrationId>`, `add-players-empty`, `add-players-needs-division`, `add-players-submit`, `add-players-conflict`, `add-players-error`.
- **Registrations and registration view (010):** `registrations-filter-all`, `registrations-filter-none`, `registrations-none-left`; Team card `registration-team-card`, `registration-team-heading`, `registration-team-picker`, `registration-team-option-<teamId|none>`, `registration-team-save` (the "<name> is on <team>." line is an announcement only; the saved team shows as the "now" badge on its option), `registration-team-needs-division`, `registration-team-text`, `registration-team-conflict`, `registration-team-error`.
- **Division page, No team yet (010):** `division-noteam-card`, `division-noteam-heading`, `division-noteam-row-<registrationId>`, `division-assign-<registrationId>`, `division-noteam-conflict`, `division-noteam-error`; Assign sheet `assign-sheet`, `assign-sheet-title`, `assign-sheet-team-<teamId>`, `assign-sheet-cancel`.
- **Coach roster (010):** `coach-roster-card`, `coach-roster-heading`, `coach-roster-row` (name, grade, age only), `coach-roster-empty`. Child page Seasons card: `child-season-team`, `child-season-staff`.
- **Team has players (010, team form refusal; `ConfirmDialog` prefix `team-has-players`):** `team-has-players-dialog` / `-words` / `-confirm`. The archive and delete confirms (`team-archive-dialog`, `team-delete-dialog`) stay absent when it shows.

006 flow conventions: Hal (EMAIL, co-admin, no second step) is the admin on the phone and Ida (harness, MFA-checked) seeds and acts through the API, as in 005. The coach on the phone is EMAIL2 (EMAIL in the `coach-*` flows with no admin); a second person on the phone takes turns through `_lib/sign-out.yaml`, a session-link marker and `_lib/switch-user.yaml`. The spec's example people (Luis Ortega, Kendra Price, Ray Dawson, Marcus Reyes, Ashley Moore) are harness adults. New harness helpers: `Harness.inviteStaff`, `confirmStaffInvite`, `addCoach`, `seasonStaff`, `teamStaff`, `assignStaffAs`, `setPositionAs`, `unassignAs`, `staffPage`, `removeFromStaffAs` (the role key `coach` is `COACH_ROLE` in the harness; the app never names it). New sub-flows: `_lib/open-team.yaml` (org page to a team page), `_lib/open-staff.yaml` (Admin tab, passkey setup, Staff page), `_lib/invite-coach.yaml` (Invite step 2 to the share sheet), `_lib/copy-reshared-link.yaml` (a pending invite row: Share again, Copy link; the flow's `simctl pbpaste -> ADMIN_INVITE_URL` marker reads it), `_lib/accept-coach.yaml` (open the link on the phone, check the role line, accept, answer the alerts ask "Not now") and `_lib/open-teams.yaml` (the Teams tab; "Not now" on the first-open ask when it shows). `coach-*` flows join the main pass (`MAIN` in `runner/run.ts`); `admin-staff-us1-01-invite-coach` and `coach-us3-01-teams-tab` join `SE_SMOKE`. None of these flows has been run (simulator runs paused 2026-12-01). UNVERIFIED until a run: whether the e2e build counts push as available (the two alerts asks only show then; `open-teams.yaml` and `accept-coach.yaml` handle both), where the two "You're no longer ..." messages show for a coach (the flows expect `my-teams-notice`), where Edit team's save notice shows now that the form returns to the team page (the changed 005 flows no longer assert it), and `admin-invite-copy-link` on the pending invite sheet.

## Runner notes (T035, written while making the flows pass)

- `tsx runner/run.ts` (`pnpm --filter @sm/e2e e2e:ios`) reads each flow, splits it at `# RUNNER:` comments and acts on the
  comment text: "read ... code for $EMAIL[2]" (Mailpit, newest message), "take the link" (magic link), "wait until 60 s",
  "xcrun simctl pbpaste" (`INVITE_URL`, or `INVITE_URL_NEW` when the text says so), "biometric ... MATCH / NON-MATCH"
  (`notifyutil`; NON-MATCH is followed by a Maestro tap on the system sheet's "Cancel"), anything else ("via the API",
  "with the admin API") runs the next check listed for that flow in `runner/plans.ts`. The seed of each flow is also in
  `plans.ts`. `us2-06` runs four times (`revoked`, `declined`, `confirmed`, `expired`).
- Starting signed in (003): a flow outside `REAL_SIGN_IN` (list in `runner/validate.ts`) begins with the seed marker, then
  `# RUNNER: session link for $EMAIL -> SESSION_LINK` (in seed position it still runs, after the plan's seed), then
  `runFlow: _lib/start-signed-in.yaml` with `env: LINK: ${SESSION_LINK}`. That launches with a clean state, opens the link
  and waits for Kids; the link also marks the phone onboarded, so no biometric offer or
  notifications pre-prompt follows and `skip-onboarding.yaml` is not needed. A second user on the same phone:
  `_lib/sign-out.yaml`, a new session-link marker for `$EMAIL2`, then `_lib/switch-user.yaml` (no `launchApp`). The
  link carries a live refresh token: the runner passes it to Maestro by env only, logs nothing, and blanks it in
  Maestro's log files. Flows in `REAL_SIGN_IN` keep `enter-email.yaml` and `enter-code.yaml`. No "Open" dialog appears
  on iOS 26.5 (spike S2), so there is no tap for it.
- Face ID is enrolled only for `us1-01`, `us1-03`, `us1-04`, `admin-nav-01` (the others must not meet the biometric offer).
- The first sign-in on a phone is followed by the biometric offer (when enrolled) and the notifications pre-prompt (once per
  phone, plan §Sign-in), so only the `REAL_SIGN_IN` flows that sign a seeded adult in run `_lib/skip-onboarding.yaml` after the code (the others start from the session link).
- Keyboards: `hideKeyboard` fails on iOS for the number pad, the punctuation pad and "next" keys, and the keyboard covers the
  fields below it on the small phone. Forms are filled with the keyboard down before each field
  (`_lib/dismiss-keyboard.yaml`: a tap in the empty left margin, which the scroll view treats as a tap outside).
- On the small phone controls near the bottom start under the tab bar, where a tap lands on a tab: scroll them into view
  (`scrollUntilVisible` with `centerElement: true`) before tapping. After a sheet closes, a profile comes back at the scroll
  position it had (navigation contract), so flows scroll up before looking for the heading.
- The share sheet is closed by dragging it down (a tap above it works on the large phone only).
- Screenshots (`takeScreenshot`) and failure screenshots go to `.e2e/logs/<pass>__<flow>__aN/` (gitignored).
