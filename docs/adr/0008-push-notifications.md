# 0008. Push notifications: provider and data in payloads

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- FR-024:
  - Each guardian or child event notifies the other guardians and the person it concerns.
  - Notices go to the in-app Activity list, and also as push to every phone where the recipient is signed in and allows notifications.
  - Push text must not contain names, dates of birth or other personal details.
- Constitution IX: each third party receiving personal data is listed in an ADR naming exactly what it receives.
- Additional Constraints: outbound requests carry no personal details beyond what the provider's ADR allows.
- Push becomes the main channel later (05 §7), and messaging tiers come with the messaging feature.
- Expo push service facts (docs, accessed 2026-11-28):
  - It's free. The limits are 600 notifications per second per project, 100 messages per request and a 4096-byte payload.
  - Tickets and receipts: receipts should be checked after about 15 minutes, and they're cleared after 24 h.
  - `DeviceNotRegistered` means the device should no longer be sent to.
  - Enhanced security requires an access token.
  - Expo says it "doesn't store the contents of push notifications any longer than it takes to deliver them", holding them "only in memory and in message queues, not in databases".
  - Tokens never expire but can change.
  - Sending directly through FCM and APNs is also possible.
  - A standard DPA and a push subprocessor schedule were **not found**: they need a request to Expo.

## Decision

- **Provider**: the Expo push service, through `expo-server-sdk` from the API's in-process dispatcher, with enhanced push security (`EXPO_ACCESS_TOKEN`, server-side only). Expo hands messages to **APNs** (Apple) and **FCM** (Google) for delivery.
- **Data sent to Expo, and onward to APNs and FCM**:
  - the recipient phone's Expo push token, a device identifier;
  - the constant title (the app's display name);
  - the constant body "You have a new update.";
  - `data: { v: 1, noticeId: <random uuid> }`.
  - **Nothing else.** No names, child data, dates, emails, phones or org names. The message builder is the only producer and validates against a strict schema, and a unit test asserts it holds no personal data.
- **Data Expo doesn't get**: notice contents. The app fetches those from our API after the user taps (`GET /v1/notices/{id}`), behind the biometric lock if it's on.
- **Token lifecycle**:
  - registered per (adult, app installation) after a recorded consent (ADR 0009);
  - refreshed on each app start;
  - moved if the same token appears under a different adult (a phone signed in by someone else);
  - deleted on sign-out on that phone, on sign-out everywhere (all phones), on an in-app opt-out, when the OS permission is revoked, and on `DeviceNotRegistered`.
- **Delivery**: a Postgres outbox (`app.push_outbox`). Rows are claimed with `skip locked` and retried with backoff (0 s, 30 s, 2 min, 10 min, then failed). Receipts are checked after 15 minutes, and terminal rows are deleted after 24 h. Logs keep only ticket ids and Expo error codes.
- **Consent is checked at send time**, so an opt-out stops already-queued messages.
- **Future**: putting the child's first name in push text (spec Assumptions) needs an amendment to this ADR. That requires the provider terms to be checked first, and counsel's view on minors' names in third-party payloads.

## Alternatives considered

- **Direct APNs and FCM**: removes Expo as a processor. But it means two provider integrations and credential handling, and losing Expo's token abstraction. **Switch trigger**: Expo can't provide an acceptable DPA, or counsel objects.
- **OneSignal, Knock or Courier**: they add analytics and profiles we don't want (Principle IX), and pricing steps up (04 §2.4).
- **Richer push text** (who did what): better user experience, but it sends personal data to three processors. Rejected by FR-024.

## Consequences

- Push text is deliberately uninformative. The user opens the app to read the notice, and SC-002 (confirm from push in under 30 s) has to absorb that.
- A free Expo account and an EAS `projectId` are required. iOS device push needs a paid Apple Developer account and APNs credentials. Android needs FCM v1 credentials.
- The e2e suite runs the API with `PUSH_SENDER=fake` and delivers `.apns` fixtures with `xcrun simctl push`; tapping a push banner is covered by `simctl openurl` plus a unit test, since Maestro can't drive the banner. Real delivery is verified manually on devices.
- A `personal` app variant (free-team device builds, plan D4) requests no push token and drops the `aps-environment` entitlement.
- The store privacy labels must list the push token as a device identifier used for app functionality.

## Amendments

- **2026-12-02 (specs/006-staff-roles, user decision on staff notices):** the push body is still a constant with no names, dates, org or team, but it is now chosen by notice kind from a fixed list in `packages/contracts/src/push.ts` (`PUSH_BODIES`). Every existing kind keeps "You have a new update."; the six `staff_*` kinds have their own sentence (for example "You've been added to a team. Open the app to see it."). The lock screen therefore shows the kind of staff event, never who or where. `app.dispatch_claim` returns the notice kind so the dispatcher can pick the body; `data` stays `{ v: 1, noticeId }`.

## Amendment (Accepted, 011 plan gate, 2026-12-06, specs/011-schedules)

- **Urgent notices are sent time-sensitive.** `app.notice.urgent` (true when a schedule change, cancellation or deletion hits an event starting within 24 hours) is returned by `app.dispatch_claim`. The builder then adds `interruptionLevel: "time-sensitive"` to the message. This is an iOS field (`UNNotificationInterruptionLevel`, supported by `expo-server-sdk` 8.0.0 and Expo's push service). It needs the app's `com.apple.developer.usernotifications.time-sensitive` entitlement, which means a client rebuild; the `personal` variant drops it with the other paid entitlements. On Android the message is unchanged (already `priority: "high"`).
- **What the providers learn**: that this notice is urgent, and nothing else. There are still no names, team, place or time. The flag is the only new field, and `PushMessage` stays a strict schema.
- **Staff schedule bodies**: the four `staff_schedule_event_*` kinds get constant bodies in `STAFF_PUSH_BODIES`: "A team event was added.", "…was changed.", "…was cancelled.", "…was removed.", each followed by " Open the app to see it.". The lock screen shows that a team event changed, never which team or when (as 006's staff bodies).
- **Guardian bodies stay "You have a new update."** for the four `schedule_event_*` kinds, as `push.guardian_notices.v1` promises (011 FR-016).

## Amendment (Accepted, 012 plan gate, 2026-12-07, specs/012-team-chat)

- **Chat posts push without a notice.** A post queues `app.push_outbox` rows keyed by `chat_post_id` (`notice_id` becomes nullable; a CHECK requires exactly one of the two). The recipients are each member and each admin who has posted in the room, except the sender and anyone who muted the room without being mentioned. Rows cascade with the post.
- **Every rule is checked again at send.** `app.dispatch_claim` decides each chat row through `app.chat_push_purpose(post, adult)`:
  - the recipient must still be in the room (012 FR-021);
  - not muted, unless the post mentions them;
  - not viewing the room right now (`app.chat_viewer`, ADR 0018);
  - the room not archived.

  A failed rule marks the row `skipped_chat_rule` (a new `push_status`). A recipient who passes needs a consent for the purpose that fits their place in the room (ADR 0009 amendment), or the row ends `skipped_no_consent`.
- **Data**: `{ v: 1, chatPostId: <random uuid> }`, a second strict branch of `PushData`. **Body**: the constant `PUSH_BODY` ("You have a new update."). The message has no names, team, text, time or mention flag, and no `interruptionLevel`. The app fetches the post through `GET /v1/chat/posts/{postId}/room` and opens the room behind the biometric lock.
- **What the providers learn**: the same as for a notice, an opaque id and a constant sentence. Posts, mentions and reactions never leave our API and database.
- The four report notice kinds (`admin_chat_post_reported` and the three `*chat_report_closed`) are ordinary notices with `PUSH_BODY`.
