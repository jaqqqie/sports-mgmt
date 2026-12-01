# Deep-link and URL contract (001)

Code: `packages/contracts/src/links.ts` exports:
- `buildInviteUrl(token, cfg)`
- `buildMagicLinkTemplateHref(cfg)`, used to generate `supabase/templates/magic_link.html` in a build step;
- `parseIncomingUrl(url, cfg): InternalRoute | { kind: 'unknown' }`.

`apps/mobile/src/app/+native-intent.tsx` calls `parseIncomingUrl` and returns the internal path. Unit tests (Vitest) cover every row below in both URL forms.

## Configuration

| Name | Example | Where |
|---|---|---|
| `LINKS_HOST` | `links.example.invalid` (placeholder until decision D1) | app config (`ios.associatedDomains`, `android.intentFilters`), API env, email template |
| `APP_SCHEME` | `sportsmgmt` | app config `scheme` |
| `LINKS_FORM` | `scheme` (default in 001) or `https` | API env: which form the share message and the magic-link template emit. The parser accepts both. |
| `IOS_BUNDLE_ID` / `ANDROID_PACKAGE` | placeholder `com.example.sportsmgmt` (D1) | app config, AASA, assetlinks |
| `APPLE_TEAM_ID` | from the Apple Developer account (D6) | AASA |

## External link forms

Tokens are always in the **fragment** (`#…`). Browsers don't send fragments to servers, so tokens never reach our access logs, a CDN, or link-preview fetchers (FR-029).

| Purpose | Universal / App Link (shared, emailed) | Custom scheme (fallback button, e2e, dev) | Internal route |
|---|---|---|---|
| Invite | `https://{LINKS_HOST}/i#t={token}` | `{APP_SCHEME}://i#t={token}` | `/invite/accept?t={token}` |
| Magic link sign-in | `https://{LINKS_HOST}/auth/confirm#th={token_hash}` | `{APP_SCHEME}://auth/confirm#th={token_hash}` | `/auth/confirm?th={token_hash}` |
| Anything else on the host | | | `/` (Kids, or sign-in if signed out) |

Parsing rules:
- Accept `t` and `th` from the fragment, and **also** from the query string. That is the fallback if spike S1 shows `redirectSystemPath` drops fragments; links would then be generated with `?`, and the API's access log redacts the query.
- Token charset `[A-Za-z0-9_-]`, invite tokens exactly 43 chars. `token_hash`: hex, 40–64 chars (UNVERIFIED format, S1). Anything else → `unknown`.
- Never throw. On a parse error, return `/`.

## App behaviour on an incoming link

1. If the lock is enabled and engaged, the lock screen shows first. The destination is kept in memory and opened after unlock (navigation contract: "Lock shows first, then the link's destination").
2. Invite link while signed out: store `{ token, savedAt }` in SecureStore key `pendingInvite`, which expires after 1 h. This survives the app being killed while the user fetches the email code. Then go to sign-in, then profile setup if needed, then `/invite/accept`. Clear the key once the accept screen loads.
3. Magic link: `/auth/confirm` calls `supabase.auth.verifyOtp({ token_hash, type: 'email' })`. On success it goes to the saved destination, else profile setup, else Kids. On failure it shows "This sign-in link has expired or was already used" with a button back to the email screen.
4. Magic link while already signed in as someone else: show "You're signed in as a different account". Offer sign-out-and-continue or cancel. The token isn't consumed until the user chooses.

## Link host routes served by `apps/api` (host `LINKS_HOST`)

| Route | Response |
|---|---|
| `GET /.well-known/apple-app-site-association` | `200 application/json`: `{"applinks":{"details":[{"appIDs":["{APPLE_TEAM_ID}.{IOS_BUNDLE_ID}"],"components":[{"/":"/i"},{"/":"/auth/confirm"}]}]}}`. No redirect, served over HTTPS [research S10]. |
| `GET /.well-known/assetlinks.json` | `200 application/json`: `[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"{ANDROID_PACKAGE}","sha256_cert_fingerprints":["{SHA256}"]}}]` [research S11] |
| `GET /i` and `GET /auth/confirm` | The fallback HTML page, shown when the link wasn't intercepted by the app: on a computer, in an in-app browser, or without the app installed. |

The fallback page is static and identical for every token, with `Cache-Control: public, max-age=300`. It contains:
- Headers: `Content-Security-Policy: default-src 'none'; script-src 'sha256-<inline hash>'; style-src 'sha256-<inline hash>'; img-src 'self'`, `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex`.
- Text: "Open this link on your phone". On phones it adds an **Open in app** button and a "Get the app" note (store links come later).
- An inline script that reads `location.hash`. If the user agent is iOS or Android, it sets the button's `href` to `{APP_SCHEME}://<same path>#<same fragment>`.
  - It makes **no network requests** and doesn't put the fragment anywhere else.
  - It never performs account actions (spec edge case: "no account actions in a browser").

## Magic-link email template (`supabase/templates/magic_link.html`, `config.jsonc [auth.email.template.magic_link]`)

- Subject: `Your sign-in code`
- Body:
  - the 6-digit code `{{ .Token }}` in large text;
  - a button linking to `{APP_SCHEME}://auth/confirm#th={{ .TokenHash }}` (the `LINKS_FORM=scheme` form; `https://{LINKS_HOST}/auth/confirm#th=...` when `LINKS_FORM=https`). The committed template is a fixed file; a unit test asserts its href equals `buildMagicLinkTemplateHref`;
  - "This code and link expire in 10 minutes and work once."
- No tracking pixels. No other personal data beyond the recipient's own address.

## Internal routes (Expo Router, `apps/mobile/src/app/`)

| Path | Screen | Linkable from outside |
|---|---|---|
| `/(auth)/sign-in` | Sign in (email) | no |
| `/(auth)/code` | Enter code | no |
| `/auth/confirm` | magic-link handler (no UI beyond progress and error) | yes (via native-intent) |
| `/(onboarding)/profile` | Profile setup + 18+ | no |
| `/(onboarding)/biometric-offer` | offer biometric unlock (first sign-in on each phone) | no |
| `/(onboarding)/notifications` | push pre-prompt with consent wording v1 | no |
| `/(tabs)/kids` | Kids | yes (`/`) |
| `/(tabs)/kids/add` | Add a child | no |
| `/(tabs)/kids/[childId]` | Child profile (details, guardians, open invites, activity section) | from notices only |
| `/(tabs)/kids/[childId]/edit` | Edit child (SI-6) | no |
| `/(tabs)/kids/[childId]/invite` | Invite a guardian | no |
| `/(tabs)/activity` | Activity (notices) | no |
| `/(tabs)/activity/[noticeId]` | Notice detail | from push |
| `/invite/accept` | Accept invite (modal over the tabs) | yes |
| `/(tabs)/kids/[childId]/confirm/[inviteId]` | Confirm acceptance | from a notice or push |
| `/(tabs)/account` | Account (edit profile, biometrics toggle, notifications on this phone, sign out, sign out everywhere) | no |
