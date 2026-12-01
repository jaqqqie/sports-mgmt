# Deep-link, URL and passkey-domain contract additions (002)

Extends [001 contracts/links.md](../../001-family-profiles/contracts/links.md). Everything there holds: tokens only in the fragment, the parser never throws, both forms accepted, `LINKS_FORM` chooses the emitted form (`scheme` locally, `https` required in production).

## New exports in `packages/contracts/src/links.ts`

```ts
export function buildAdminInviteUrl(token: string, cfg: LinksConfig): string;   // `${linkBase(cfg)}a#t=${token}`
// InternalRoute gains:
  | { kind: "admin_invite"; token: string; path: string }   // path: `/admin-invite/accept?t=${token}`
```

`parseIncomingUrl` handles `/a` exactly like `/i` (same `INVITE_TOKEN_RE`, 43 chars). Unit tests (`packages/contracts/test/links.test.ts`) add every row below in both forms, plus: `/a` without a token → `unknown`; `/a#t=<42 chars>` → `unknown`; an `/i` token is never routed to the admin accept screen.

## External link forms

| Purpose | Universal / App Link | Custom scheme | Internal route |
|---|---|---|---|
| Admin invite (first admin from the operator, or co-admin) | `https://{LINKS_HOST}/a#t={token}` | `{APP_SCHEME}://a#t={token}` | `/admin-invite/accept?t={token}` |

The admin invite token is generated and stored exactly like the 001 invite token (`crypto.randomBytes(32)` → base64url, 43 chars; only `sha256` stored, in `app.admin_invite.token_hash`). The operator CLI prints the URL in the configured `LINKS_FORM`; the co-admin share message carries it.

## App behaviour on an incoming admin invite link

As 001 steps 1–2 with one change: SecureStore `pendingInvite` becomes `{ kind: 'guardian' | 'admin', token, savedAt }` (a value without `kind`, written by a 001 build, is read as `'guardian'`). After sign-in and profile setup the app opens `/invite/accept` or `/admin-invite/accept` by `kind`. Lock first, then sign-in, then the accept screen (navigation contract row "Accept admin invite").

## Internal routes (Expo Router, `apps/mobile/src/app/`), additions

| Path | Screen | Linkable from outside |
|---|---|---|
| `/admin-invite/accept` | Accept admin invite (modal over the tabs, like `/invite/accept`) | yes |
| `/(tabs)/admin` | Admin root: the MFA gate, then the org list (2+ orgs) or the org page (1 org) | from notices only |
| `/(tabs)/admin/[orgId]` | Org page 5A (Admins card, Activity card) | from notices (target `admin_org`) |
| `/(tabs)/admin/[orgId]/activity` | Org activity (See all) | no |
| `/(tabs)/admin/[orgId]/invite` | Invite a co-admin | no |
| `/(tabs)/admin/[orgId]/admins/[membershipId]` | Admin detail (reset second step, remove, leave) | no |
| `/(tabs)/admin/[orgId]/confirm/[inviteId]` | Confirm admin acceptance | from a notice or push (target `confirm_admin_acceptance`) |

The MFA screens (setup, authenticator setup, check, "can't use", admin-notifications pre-prompt) are **not routes**: `AdminGate` (rendered by `(tabs)/admin/_layout.tsx`) shows them in place of the Admin stack until the gate is satisfied, so every Admin destination, including one opened from a push, passes the gate first (research R14).

## e2e-only link (variant `e2e` only; not in contracts)

`{APP_SCHEME}://e2e/passkey?mode=unsupported|supported|forget` is handled in `apps/mobile/src/app/+native-intent.tsx` **only when `extra.appVariant === 'e2e'`** (any other variant routes it to `/`), before `parseIncomingUrl`. It sets the software authenticator's mode (research R10): `unsupported` makes `isSupported()` false (drives US1-4b), `forget` deletes its stored key (a "new phone without sync" for US3), `supported` resets. It is never emitted by the API and isn't part of `parseIncomingUrl`.

## Passkey relying party (research R9, R11)

| Name | Value now | Where |
|---|---|---|
| RP ID | `LINKS_HOST` (`links.example.invalid`, placeholder until decision D1) | `supabase/config.jsonc` `auth.webauthn.rp_id`; API `WEBAUTHN_RP_ID`; app `ios.associatedDomains` `webcredentials:{LINKS_HOST}` |
| RP origins | `https://{LINKS_HOST}` (iOS native passkeys and the e2e software authenticator); production adds `android:apk-key-hash:{base64url SHA-256 of the app signing cert}` | `auth.webauthn.rp_origins`; API `WEBAUTHN_RP_ORIGINS` |
| RP display name | `Sports app` | `auth.webauthn.rp_display_name` |

`apps/mobile/app.config.ts`: `ios.associatedDomains` becomes `[ 'applinks:{LINKS_HOST}', 'webcredentials:{LINKS_HOST}' ]` (still dropped for the `personal` variant). Android needs no manifest change for passkeys; the domain proves the app through `assetlinks.json`.

Link host additions served by `apps/api` (`src/links/aasa.ts`, `src/links/assetlinks.ts`):

```json
// /.well-known/apple-app-site-association
{ "applinks": { "details": [ { "appIDs": ["{APPLE_TEAM_ID}.{IOS_BUNDLE_ID}"],
                                "components": [ {"/": "/i"}, {"/": "/a"}, {"/": "/auth/confirm"} ] } ] },
  "webcredentials": { "apps": ["{APPLE_TEAM_ID}.{IOS_BUNDLE_ID}"] } }
```
```json
// /.well-known/assetlinks.json
[ { "relation": ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
    "target": { "namespace": "android_app", "package_name": "{ANDROID_PACKAGE}", "sha256_cert_fingerprints": ["{SHA256}"] } } ]
```

Changing the RP ID later orphans every enrolled passkey (each admin then needs a co-admin or operator reset; there are no recovery codes since 2026-12-01). The real domain must therefore be chosen before the first real admin enrols (release blocker).
