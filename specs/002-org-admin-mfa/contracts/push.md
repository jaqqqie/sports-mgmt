# Push contract additions (002)

Extends [001 contracts/push.md](../../001-family-profiles/contracts/push.md) and ADR 0008. **The message is unchanged**: constant title, constant body `"You have a new update."`, `data: { v: 1, noticeId }`. Admin notices carry no org, league or person names in push (FR-019). `packages/contracts/src/push.ts` and `apps/api/src/push/build-message.ts` don't change; `push-message.test.ts` gains a case built from an `admin_removed` notice asserting the same strict shape.

## Consent purpose per notice (FR-020, Principle VII)

- New purpose `admin_notices` (operational), wording version `push.admin_notices.v1` (`ADMIN_PUSH_CONSENT_WORDING_VERSION` in `push-registrations.ts`). Copy needs approval before release, like `push.guardian_notices.v1`.
- `app.notice_purpose(kind)` maps every `admin_*` kind plus `org_renamed` and `league_renamed` to `admin_notices`; the 001 kinds stay `guardian_notices`.
- `app.dispatch_claim` checks the latest `consent_event` for **(adult, push, `app.notice_purpose(notice.kind)`, installation)**. No matching granted consent → `skipped_no_consent`. So a guardian's "yes" never lets an admin notice through, and the reverse.

## Admin notice purposes (what the database sends)

Every kind below is under the `admin_notices` purpose (`app.notice_purpose`), so each needs the adult's `admin_notices` consent for the installation; the push message itself is the constant one above, with no names.

- Invites: `admin_invite_sent`, `admin_invite_revoked`, `admin_invite_declined`, `admin_acceptance_awaiting_confirmation`, `admin_acceptance_confirmed`, `admin_acceptance_rejected`.
- Membership: `admin_joined`, `admin_removed`, `admin_left`, `admin_restored`.
- Second sign-in step: `admin_mfa_enrolled`, `admin_mfa_reset` (params `method`: `co_admin` or `operator`), `admin_mfa_locked_out`.
- Organizations and leagues: `org_renamed`, `league_renamed`.

**`admin_mfa_locked_out`** is written by the failed try that makes the 5th wrong try in 15 minutes (FR-008), once per lockout window, in the same transaction as the `admin.mfa_locked_out` audit entry: one notice to the locked adult (audience `subject`) and one to each active admin of every organization they administer (audience `admin`). Its params are `subjectName` only; it carries no attempt content or count. Further tries while locked add no notice, and a lockout that never completes (four wrong tries, or a right answer among them) sends none. Recipients with no `admin_notices` consent on a phone get the notice in the Activity list but no push (`skipped_no_consent`).

## Client side additions (`apps/mobile/src/push/`)

- **Admin pre-prompt** (`AdminNotificationsPrompt`, shown by `AdminGate` once per adult per installation, after the first time the second step is set up on this phone; SecureStore key `adminPushPromptAnswered:<adultId>`):
  - "Allow" → OS permission if not yet granted → if this installation has no registration, `PUT /v1/push-registrations/{installationId}` without `consentWordingVersion` → `POST /v1/consent { purpose: 'admin_notices', granted: true, consentWordingVersion: 'push.admin_notices.v1' }`.
  - "Not now" → `POST /v1/consent { purpose: 'admin_notices', granted: false, … }`.
  - Wording (draft, needs approval): heading "Get admin updates on this phone?", body "We'll tell you when admins are invited, join, leave, or change their second sign-in step. Notifications never include names."
- **Account**: for adults with `me.admin.orgCount > 0`, a second switch "Admin notifications on this phone" next to 001's switch. Off → `POST /v1/consent` admin `granted: false`. On → as "Allow" above. 001's switch keeps its behaviour, except: turning it off when admin notices are on for this phone records the guardian opt-out with `POST /v1/consent` (guardian, `granted: false`) and **keeps** the registration; the registration is deleted (`DELETE …?optOut=false`) only when both purposes are off.
- **Consent mirror**: SecureStore `pushAdminConsentAdult` (adult id), same semantics and limits as 001's `pushConsentAdult`.
- **Tap handling**: unchanged route `/(tabs)/activity/[noticeId]`; the notice's `target` now may be `admin_org` or `confirm_admin_acceptance`, which open `/(tabs)/admin/[orgId]` or `/(tabs)/admin/[orgId]/confirm/[inviteId]`; the lock, then the MFA gate, apply first (navigation contract).

## e2e

Unchanged mechanism (`xcrun simctl push` with the `"body"` fixture, `simctl openurl` for the response path). The fake sender records admin notices too; the integration test `admin-consent.test.ts` proves an admin notice to an adult with only guardian consent is `skipped_no_consent` and vice versa.
