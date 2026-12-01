# Push payload contract (001)

Code: `packages/contracts/src/push.ts` exports `PushMessage`, a zod `.strict()` schema. `apps/api/src/push/build-message.ts` is the **only** place a message is built, and it validates against the schema before every send. ADR: [docs/adr/0008-push-notifications.md](../../../docs/adr/0008-push-notifications.md).

## Message sent to the Expo push API (`POST https://exp.host/--/api/v2/push/send`, via `expo-server-sdk`)

```json
{
  "to": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
  "title": "<APP_DISPLAY_NAME>",
  "body": "You have a new update.",
  "data": { "v": 1, "noticeId": "3f1c…-uuid" },
  "sound": "default",
  "priority": "high",
  "ttl": 604800,
  "channelId": "notices"
}
```

Rules (each one is a Vitest test in `apps/api/test/unit/push-message.test.ts`):
- `title` is the constant `APP_DISPLAY_NAME`. `body` is the constant `"You have a new update."`. **No interpolation of any value** (FR-024: no names, DOB or other personal details). Localisation later picks from a fixed per-locale constant.
- `data` has exactly `{ v: 1, noticeId: uuid }`. The notice id is a random uuid with no meaning outside our API.
- No `subtitle`, `badge`, `categoryId`, `mutableContent` or other fields in this slice.
- At most one message per (notice, registration). Up to 100 per request, as the SDK chunks them [research S16].
- Headers: `Authorization: Bearer ${EXPO_ACCESS_TOKEN}` (enhanced push security [S16]). User-Agent is the SDK default. No other headers carry identifiers.
- Requests and responses are never logged in full. Only ticket ids, receipt status and error **codes**.

## Delivery lifecycle (dispatcher in `apps/api/src/push/dispatcher.ts`)

1. **Kick or poll**: a command that created notices kicks the dispatcher in-process after commit. A 5-second poll catches anything missed (crash, other instance).
2. **Claim**: `app.dispatch_claim(100)` claims due `pending` rows with `for update skip locked`, joined to the registration and the latest consent for (adult, push, guardian_notices, installation).
   - Consent not granted: status becomes `skipped_no_consent` and nothing is sent (Principle VII).
3. **Send**: tickets with status ok are marked `sent` with `ticket_id`.
   - Ticket error `DeviceNotRegistered`: delete the registration; the row becomes `undeliverable`.
   - `MessageRateExceeded` or HTTP 429/5xx: `attempts += 1`, back off (0 s, 30 s, 2 min, 10 min), then `failed`.
   - `MessageTooBig` / `InvalidCredentials`: `failed`, with an error-level log of the code only.
4. **Receipts**: every 5 minutes, rows `sent` more than 15 minutes ago with no `receipt_checked_at` are checked through `getPushNotificationReceiptsAsync` (up to 1000 ids per call [S16]). `ok` becomes `delivered`; `DeviceNotRegistered` deletes the registration and marks `undeliverable`.
5. **Cleanup**: terminal rows older than 24 h are deleted.

`PushSender` interface (`send(messages) → tickets`, `receipts(ids) → map`) has two implementations: `ExpoPushSender` and `FakePushSender`. The fake records messages in memory and is used by unit, integration and e2e runs. It is selected by `PUSH_SENDER=fake|expo`. Startup fails if it's `fake` while `NODE_ENV=production`.

## Client side (`apps/mobile/src/push/`)

- Android channel `notices` is created at startup (`setNotificationChannelAsync('notices', { name: 'Updates', importance: DEFAULT })`).
- `setNotificationHandler` shows a banner and plays a sound in the foreground. SDK 58 shows foreground notifications by default [S1], so set it explicitly. On receipt it invalidates the `notices` query.
- **Registration**: after the pre-prompt is accepted and the OS permission is granted, call `getExpoPushTokenAsync({ projectId })` (projectId from `Constants.expoConfig.extra.eas.projectId` [S7]), then `PUT /v1/push-registrations/{installationId}` with `consentWordingVersion`. Re-PUT without consent on each cold start while permitted.
  - Permission revoked in OS settings: detected on start, then `DELETE …?optOut=false` (the OS setting already stops display; the consent record is unchanged).
- **Consent mirror (phone side)**: SecureStore `pushConsentAdult` holds the id of the adult whose latest consent on this phone is yes. It is set after a successful enable and cleared by "Not now" or the Account opt-out. It exists because the API has no read for consent.
  - It only decides whether, after sign-in on a phone onboarded before, the app skips the pre-prompt and silently re-registers (`restorePushIfConsented`: mirror equals the signed-in adult and the OS permission is granted). That re-register sends no consent field.
  - It can never cause a send without consent: `app.dispatch_claim` checks the latest `consent_event` at send time, and a row without a granted consent is `skipped_no_consent`.
  - Known limits: the mirror goes stale if a server-side opt-out is ever added that this phone did not make (the phone would re-register, still never sending, but showing "on"). A local sign-out while offline cannot remove the previous adult's registration; pushes are content-free, and a later registration of the same installation replaces the token.
  - Follow-up: have `PUT /v1/push-registrations` or `GET /v1/me` return the current consent for the installation, so the mirror can be dropped; and delete other adults' registrations for an installation when a new one is made.
- **Tap handling**: `addNotificationResponseReceivedListener`, plus `getLastNotificationResponseAsync` for cold start. Validate `data` with `PushData` (zod). Route to `/(tabs)/activity/[noticeId]`; that screen fetches `GET /v1/notices/{id}` and follows `target` (e.g. to `/invites/[inviteId]/confirm`). The lock gate applies first.
- **Sign out on this phone**: `DELETE /v1/push-registrations/{installationId}?optOut=false`, then `signOut({ scope: 'local' })`.
- **Sign out everywhere**: `DELETE /v1/push-registrations`, then `signOut({ scope: 'global' })`.

## e2e simulation

The e2e runner taps a notice by pushing a local payload to the simulator. This needs no APNs or Expo token:

```
xcrun simctl push booted {IOS_BUNDLE_ID} e2e/payloads/notice.apns
```

The file holds `{"aps":{"alert":{"title":"…","body":"You have a new update."}},"body":{"v":1,"noticeId":"…"}}`. Where expo-notifications reads `data` from an APNs payload is **UNVERIFIED** (S2).

**Simulator fixtures (spike S2):** for `xcrun simctl push`, put the data under `"body"` (`{"aps":{…},"body":{"v":1,"noticeId":"…"}}`) so expo-notifications exposes it as `content.data`. This is the fixture format only; the Expo push request still sends `data: {v:1, noticeId}`.
