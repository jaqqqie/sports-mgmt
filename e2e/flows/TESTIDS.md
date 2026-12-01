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

## Runner contract (for T035)

Each flow is one YAML file, run as segments. A comment line starting `# RUNNER:` is a segment boundary and an instruction.
The runner splits the file there, prepends the header (`appId`, `name`, `tags`, `---`) to every segment, runs the segments in
order with `maestro test`, and does what the comment says between them. App state persists between segments, so only the
first segment launches with `clearState`; later segments never relaunch unless the flow says `launchApp`.
Instructions that are not between two commands (the first lines of a flow) describe the **seed** the runner/harness creates
before launch. Env passed with `-e`:

| Env                            | Meaning                                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL`, `CODE`                | the primary actor's address and the 6-digit code read from Mailpit (newest message for that address)                                    |
| `EMAIL2`, `CODE2`              | the second actor (flows with two people share one simulator and take turns)                                                             |
| `MAGIC_LINK`                   | `sportsmgmt://auth/confirm#th=<hash>` rewritten from the Mailpit email                                                                  |
| `INVITE_URL`, `INVITE_URL_NEW` | invite link rewritten to the custom scheme (`sportsmgmt://i#t=<token>`); `INVITE_URL_NEW` only in `us2-08` (the link after Share again) |

Extra env beyond the four the orchestrator listed: `EMAIL2`, `CODE2`, `INVITE_URL_NEW`. Same-address re-sign-in needs a 60 s gap
(`max_frequency`); the runner waits where a comment says so. Biometric events are sent with
`xcrun simctl spawn <udid> notifyutil -p com.apple.BiometricKit_Sim.pearl.match` (or `.nomatch`) after the prompt is on screen.
Sub-flows live in `_lib/` and take their inputs as `env:` on `runFlow`; the runner must not run `_lib/` as a suite.
The share sheet is opened and dismissed (tap at `50%,6%`) but never driven (research S2); the in-app Copy link plus `simctl pbpaste` is the checked path.

## Runner notes (T035, written while making the flows pass)

- `tsx runner/run.ts` (`pnpm --filter @sm/e2e e2e:ios`) reads each flow, splits it at `# RUNNER:` comments and acts on the
  comment text: "read ... code for $EMAIL[2]" (Mailpit, newest message), "take the link" (magic link), "wait until 60 s",
  "xcrun simctl pbpaste" (`INVITE_URL`, or `INVITE_URL_NEW` when the text says so), "biometric ... MATCH / NON-MATCH"
  (`notifyutil`; NON-MATCH is followed by a Maestro tap on the system sheet's "Cancel"), anything else ("via the API",
  "with the admin API") runs the next check listed for that flow in `runner/plans.ts`. The seed of each flow is also in
  `plans.ts`. `us2-06` runs four times (`revoked`, `declined`, `confirmed`, `expired`).
- Face ID is enrolled only for `us1-01`, `us1-03`, `us1-04` (the others must not meet the biometric offer).
- The first sign-in on a phone is followed by the biometric offer (when enrolled) and the notifications pre-prompt (once per
  phone, plan §Sign-in), so every flow that signs a seeded adult in runs `_lib/skip-onboarding.yaml` after the code.
- Keyboards: `hideKeyboard` fails on iOS for the number pad, the punctuation pad and "next" keys, and the keyboard covers the
  fields below it on the small phone. Forms are filled with the keyboard down before each field
  (`_lib/dismiss-keyboard.yaml`: a tap in the empty left margin, which the scroll view treats as a tap outside).
- On the small phone controls near the bottom start under the tab bar, where a tap lands on a tab: scroll them into view
  (`scrollUntilVisible` with `centerElement: true`) before tapping. After a sheet closes, a profile comes back at the scroll
  position it had (navigation contract), so flows scroll up before looking for the heading.
- The share sheet is closed by dragging it down (a tap above it works on the large phone only).
- Screenshots (`takeScreenshot`) and failure screenshots go to `.e2e/logs/<pass>__<flow>__aN/` (gitignored).
