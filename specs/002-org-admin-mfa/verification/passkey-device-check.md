# Manual check S4: real passkeys on real phones (release blocker 7)

Automated tests use a software passkey (`@sm/test-authenticator`) behind the same client interface. This check proves the real OS passkey sheet works with the auth server. It can't run until release blockers 1 and 3 are done: a real links domain and the Apple Developer Program.

## Before you start

1. The links domain is live over https and serves:
   - `/.well-known/apple-app-site-association` with `webcredentials.apps` listing the app's team-prefixed bundle id (the API serves this: `apps/api/src/links/aasa.ts`).
   - `/.well-known/assetlinks.json` with `delegate_permission/common.get_login_creds` for the Android package and signing-certificate fingerprint (`apps/api/src/links/assetlinks.ts`).
2. `LINKS_HOST` and `WEBAUTHN_RP_ID` are the real domain, and `WEBAUTHN_RP_ORIGINS` lists `https://<domain>` and the Android origin `android:apk-key-hash:<base64url sha256 of the signing cert>`.
3. The auth server has `auth.mfa.web_authn` enroll/verify on and `auth.webauthn` rp settings set to the same RP ID and origins.
4. The app is built signed (development or TestFlight build), not the `personal` variant (it strips associated domains).

## Steps (one iPhone, one Android phone, one second iPhone or iPad on the same Apple account)

| # | Phone | Do | Expect |
|---|---|---|---|
| 1 | Operator laptop | `pnpm --filter @sm/api operator admin:invite --org <id> --name "Test Admin" --email <your test email>` | A link `https://<domain>/a#t=…` |
| 2 | iPhone | Open the link, sign in, accept | MFA setup "Turn on Face ID for Admin" |
| 3 | iPhone | Tap Use Face ID, approve the Face ID sheet | The passkey sheet names the domain; the admin notifications prompt appears |
| 4 | iPhone | Not now on the prompt | Org page, with the "Add a backup admin" card |
| 5 | iPhone | Sign out, sign in, open Admin | "Confirm it's you for Admin"; Face ID sheet; org page |
| 6 | Second iPhone/iPad, same Apple account | Sign in as the same adult, open Admin | The synced passkey works without recovery (spec edge case "new phone, same account") |
| 7 | Android phone | Repeat 1–5 with a second test admin using Google Password Manager | Same results; the API accepts the `apk-key-hash` origin |
| 8 | Any | In the auth server's logs, check no passkey verify returned 500 | Native JSON accepted unchanged (plan risk R2) |

Record the date, devices, OS versions and results here, and mark release blocker 7 done in `docs/release-blockers.md`.
