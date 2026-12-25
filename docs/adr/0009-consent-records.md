# 0009. Consent records

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- Constitution VII:
  - Consent is recorded per guardian, per channel (SMS, push, email) and per purpose, with a timestamp and the version of the wording shown.
  - Operational and marketing messages are kept apart.
  - An opt-out takes effect immediately, before the next send.
  - Tests prove that nothing goes out without a matching consent.
- Slice 001 sends push (ADR 0008). SMS and email arrive with messaging, and TCPA consent matters then (03 §3.4).
- The spec's entity list doesn't name consent (plan spec issue SI-1).

## Decision

- **`app.consent_event` is an append-only table** with these fields: `adult_id`, `channel` (enum; slice 001 has `push` only), `purpose` (enum; slice 001 has `guardian_notices`, which is operational), `installation_id` (required for push, because push consent is per phone), `granted`, `wording_version` and `recorded_at`.
- **The current consent** is the latest row per `(adult, channel, purpose, installation)`. Rows are never updated or deleted, except by cascade when the adult is deleted.
- **Capture**: a pre-prompt screen shows versioned wording (`push.guardian_notices.v1`) before the OS permission request. Accepting it, with the OS permission granted, records `granted = true` together with the push registration.
- **Declined at the pre-prompt**: "Not now" records `granted = false` for that phone with `POST /v1/consent` (`app.record_consent`), with no token and no registration (FR-034). A yes goes through `PUT /v1/push-registrations/{installationId}`.
- **Opt-out**: Account → "Notifications on this phone" off records `granted = false` and deletes that phone's registration in the same transaction. If the OS permission is revoked, the registration is deleted and the consent history stays unchanged.
- **Enforcement at send**: the dispatcher joins the latest consent at claim time. Rows without a granted consent become `skipped_no_consent` and are never sent.
- **Phone-side mirror**: SecureStore `pushConsentAdult` records which adult said yes on this phone (the API has no read for consent). It only decides whether to skip the pre-prompt and silently re-register after a re-sign-in on a phone onboarded before. It is not the record of consent and never causes a send: `app.dispatch_claim` still checks the latest `consent_event` at send time. See `specs/001-family-profiles/contracts/push.md` "Client side".
  - Known limits: it goes stale if a server-side opt-out is ever added that the phone did not make. A local sign-out while offline cannot remove the previous adult's registration; pushes are content-free and a later registration replaces the token.
  - Follow-up: have `PUT /v1/push-registrations` or `GET /v1/me` return the current consent for the installation, and drop other adults' registrations for an installation when a new one is made.
- **Extension**: SMS and email add enum values and their own wording versions.
  - SMS consent must also record the phone number and honour STOP immediately (TCPA).
  - Marketing purposes are separate enum values and are never implied by operational consent.

## Alternatives considered

- **Treat the OS notification permission as consent**: no wording version, no timestamp we control, and no purpose. Fails Principle VII's check.
- **A mutable per-user preferences row**: loses history, and Principle VII treats consent as data, so the history is the record.
- **Per-adult (not per-phone) push consent**: the spec says users turn push off "on the phone". A per-phone row records that, and stays per guardian.

## Consequences

- Every new channel or purpose needs an enum value, a wording version and a send-time check.
- The wording text for `push.guardian_notices.v1` needs approval as product copy before release.
- Tests: an API integration test shows no send without consent and that an opt-out applies before the next send. pgTAP shows the table is append-only.

## Amendments

- **2026-12-02 (specs/006-staff-roles):** a third operational purpose, `staff_notices`, with wording version `push.staff_notices.v1`, per installation, checked at send through `app.notice_purpose` (every `staff_*` notice kind). It is asked once with the explanation-screen pattern the first time the Teams tab opens, and is independent of `admin_notices`: an adult who is both admin and coach has two separate choices.
- **Accepted, 2026-12-05 (specs/009-registration plan gate; takes effect when 009 merges):** consent to share a child's data with an organization is recorded **on the record it authorises**, not in `app.consent_event` (which stays channel × purpose for messages). The registration row holds who agreed (`registered_by_adult_id`), when (`registered_at`) and the wording version shown (`sharing_wording_version`, `registration.sharing.vN`). The wording text and its version live together in `@sm/domain` (`sharingLines`, `SHARING_WORDING_VERSION`); a unit test pins the text per version, so the text can't change without a new version, and the API accepts only the current version. Registration notices use the existing `guardian_notices` purpose (no new purpose). The v1 text needs product sign-off before real families (release blocker at 009 wrap-up). See [0016](0016-registration-links-and-sharing-child-data.md).
- **Accepted, 011 plan gate, 2026-12-06 (specs/011-schedules): wording versions are checked per notice kind at send.**
  - A purpose's consent covers what its wording said. When a slice adds kinds that the wording didn't name, it adds a new wording version, and `app.notice_wordings(kind)` lists the versions that cover those kinds.
  - `app.dispatch_claim` counts the latest consent as granted only when it is granted **and**, for such a kind, its `wording_version` is in that list. Every other kind returns null from `notice_wordings` and accepts any version.
  - First use: the four `staff_schedule_event_*` kinds need `push.staff_notices.v2` or `push.staff_notices.invite.v2`. A coach who agreed to v1 keeps 006's pushes and gets schedule notices in Activity only, until the Teams tab asks again and they agree.
  - The phone remembers which version this adult last answered (`staffPushPromptVersion`) only to decide whether to ask. The server stays the record and the check.

## Amendment (Accepted, 012 plan gate, 2026-12-07, specs/012-team-chat)

- **A chat push's purpose is the recipient's place in the room at send time**, not the kind: a family member uses `guardian_notices`, a coach `staff_notices`, and an admin who has posted (and isn't a member) `admin_notices`. An adult who is both a parent and a coach of the team is judged as a coach.
- **Chat-naming wording versions** (012 FR-017), checked at send by `app.chat_push_wordings(purpose)`: `push.guardian_notices.v2`; `push.staff_notices.v3` or `push.staff_notices.invite.v3`; `push.admin_notices.v2`. Until an adult agrees to one, their chat posts count as unread and don't push. Everything their earlier version covered keeps pushing.
- **v3 widens v2**: `app.notice_wordings` for the staff schedule kinds and `SCHEDULE_PUSH_WORDINGS` include v3 and invite.v3. A wording version that adds a kind must keep covering what the version before it covered.
- **The new versions are the default everywhere**: the onboarding ask, the Teams-tab and Account switches, invite acceptance and the Admin gate's ask. 007's org-wide invite wording (`push.staff_notices.invite_org.v1`) stays: registrars and treasurers are never in a room (gate Q4).
- **Who to ask comes from the server.** `GET /v1/chat/consent-asks?installationId=` (`app.my_chat_consent_asks`) lists each purpose that applies to the adult's rooms whose latest answer on that phone is missing or to a non-chat wording. The Chat tab asks those, in order, before the phone's own permission prompt. This is this ADR's earlier follow-up ("return the current consent for the installation"), scoped to chat. The phone mirrors (`pushConsentAdult`, `staffPushPromptVersion`, …) are still written by the shared prompt code but don't decide the chat asks.
- **A "no" is a no for the purpose** (as 001 and 011), recorded with the chat wording version, so the Chat tab doesn't ask again; Account turns it back on (gate Q3). `app.unregister_push`'s opt-out now records the current guardian version (v2).
- **2026-12-20 (specs/026-no-second-sign-in): `push.admin_notices.v3`.** The second sign-in step was removed (ADR 0026), so
  the admin prompt no longer says admins are told when others "change their second sign-in step". The new text is v3, and
  it is the only version the app and `/v1/consent` send. v3 names a subset of v2: `app.record_consent_for` accepts v1, v2
  and v3, `app.chat_push_wordings('admin_notices')` lists v2 and v3, and a v2 consent keeps every push it had (migration 83).
- **2026-12-21 (specs/037-sign-up-flow): the sharing text has a version 2, and the API accepts every version an installed build still shows.** `registration.sharing.v2` says the same as v1 in the sign-up's last step (`sharingWording` in `@sm/domain`). The 009 rule "the API accepts only the current version" would have stopped sign-ups from phones not yet updated, so `ACCEPTED_SHARING_VERSIONS` lists v1 and v2 and the row stores the one that was shown. v1's text stays in code as the record of what those families agreed to. A version leaves the list only when no installed build shows it. The API must be deployed before a build that sends a new version.
- **Proposed, 2026-12-25 (specs/057-alerts-switch; drafted unattended, for the owner to accept or change at merge): the alerts switch on create account is a preference, not consent.** It is push only and starts off. Left off, first sign-in does not show the notifications pre-prompt: this step writes no `consent_event` row, does not ask the OS and registers no phone. "Off" is not recorded as a no, because the consent wording was never shown (Principle VII) and a recorded no would stop the Chat tab from asking (012 amendment). Turned on, the pre-prompt is shown as before and stays the only place a guardian yes is recorded. The choice lives in memory for the address it was typed for and is gone once used. Consequence: fewer new families are asked at first sign-in; they are still asked by the Chat tab, at their next sign-in on the phone, and can turn notifications on in Account.
- **Proposed, 2026-12-25 (specs/058-terms-acceptance; owner reviews at merge): acceptance of the terms is its own record, not a consent event.** Ticking the box on create account is recorded per adult in an append-only table, `app.terms_acceptance`, with the version of the wording and the time. It is not in `app.consent_event` because it is not a channel x purpose consent and has no phone. One version covers the checkbox sentence, the Terms and the Privacy Policy; the placeholder text is `account.terms.placeholder.v1`, and a test stops the words changing without a new version. The row is deleted with the adult. People without a row are not asked yet (release blockers).
