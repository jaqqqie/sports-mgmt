# Quickstart: Org admin with MFA (002)

How to run and check this slice locally, including the operator commands. Machine setup, install and the env snippet are [001's quickstart](../001-family-profiles/quickstart.md) §1–§3; only the differences are here. Design detail: [plan.md](plan.md), [data-model.md](data-model.md), [contracts/](contracts/).

## 1. Config already in the repo

`supabase/config.jsonc` enables TOTP and WebAuthn MFA and sets the passkey relying party (spike S1):

```jsonc
"webauthn": { "rp_display_name": "Sports app", "rp_id": "links.example.invalid", "rp_origins": ["https://links.example.invalid"] },
"mfa": { "totp": { "enroll_enabled": true, "verify_enabled": true }, "web_authn": { "enroll_enabled": true, "verify_enabled": true } }
```

After pulling this branch, restart the stack so Auth picks it up: `pnpm exec supabase stop && pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta`, then `pnpm exec supabase db reset`.

## 2. Environment additions

Source 001's env snippet first (it sets `api_service`'s password), then in the same shell:

```bash
s=$(pnpm exec supabase status -o env 2>/dev/null)
v() { printf '%s\n' "$s" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
export SUPABASE_PUBLISHABLE_KEY=$(v PUBLISHABLE_KEY)
export WEBAUTHN_RP_ID=$LINKS_HOST WEBAUTHN_RP_ORIGINS=https://$LINKS_HOST MFA_TOTP_ISSUER="Sports app"
# Operator role: a fresh random password per reset, never committed
op=$(openssl rand -hex 16)
pnpm exec supabase db query "alter role sm_operator with login password '$op'" >/dev/null
export OPERATOR_DATABASE_URL="postgresql://sm_operator:$op@127.0.0.1:54322/postgres"
unset s op
```

Run it again after every `supabase db reset` (the reset drops the password). The API server never reads `OPERATOR_DATABASE_URL`; only the CLI does.

## 3. Run

```bash
pnpm --filter @sm/api dev                         # API on :8787
pnpm --filter @sm/mobile ios                      # dev build: native passkeys (simulator: see §6)
APP_VARIANT=e2e pnpm --filter @sm/mobile ios      # e2e variant: software authenticator, no OS sheet
```

## 4. Operator commands (`pnpm --filter @sm/api operator <command>`)

All print ids, never tokens other than the one invite link they create. Every command is audited with actor "Sports app team" and notifies the org's admins where the spec says so.

| Command | Does |
|---|---|
| `league:create --name "HCYFL"` | creates a league; prints its id |
| `league:rename --league <id> --name "<new>"` | renames; admins of every org in the league are notified |
| `org:create --league <id> --name "Boerne Youth Chargers"` | creates an org; prints its id |
| `org:rename --org <id> --name "<new>"` | renames; the org's admins are notified |
| `orgs:list` | leagues and orgs with admin and open-invite counts |
| `org:show --org <id>` | admins (name, status, since, second step set up?) and open invites |
| `admin:invite --org <id> --name "Jane Doe" --email a@b.c` | first-admin invite for an email address (refused if the org already has an admin); prints the link and its expiry. Send it yourself. Only a person signed in with that address can accept it. (025: `--phone` was removed.) |
| `admin:revoke-invite --invite <id>` | revokes an open invite |
| `adult:find --email a@b.c` | prints adult id and name (for the next three) |
| `mfa:reset --adult <id> --identity-checked` | removes the adult's second step (gotrue factor deleted); they set up a new one next time |
| `admin:remove --membership <id> --identity-checked` | removes an admin; may remove the last one |
| `admin:restore --membership <id> --identity-checked` | restores a removed or departed admin |

`--identity-checked` is required for the last three: confirm the person's identity outside the app first (FR-004).

## 5. Manual walk-through (maps to the spec's independent tests; e2e variant)

Sign-in emails in Mailpit at `http://127.0.0.1:54324`.

1. **US1**:
   - `league:create --name HCYFL` → `org:create --league <id> --name Chargers` → `admin:invite --org <id> --name "Hal Admin" --email hal@example.test`.
   - `xcrun simctl openurl booted "<printed link>"` → sign in as `hal@example.test` → profile → the accept screen names Chargers, HCYFL, "Sports app team" and the second-step requirement → Accept.
   - The Admin tab appears; setup → "Use Face ID" (the e2e variant answers without an OS sheet) → admin notifications prompt → org page with Admins (Hal), the "Add a backup admin" card and Activity ("Sports app team invited Hal Admin", "Hal Admin joined", "Hal Admin set up a second sign-in step").
   - Fallback: `xcrun simctl openurl booted "sportsmgmt://e2e/passkey?mode=unsupported"`, then for a new admin the setup shows "Use an authenticator app instead"; "Copy setup key", compute a code with `node -e "…"` using `@sm/test-authenticator`'s `totpCode`, or add the key to the simulator's Passwords app.
   - As `olga@example.test` (no role): no Admin tab.
2. **US2**: as Hal, Invite a co-admin (Ida, `ida@example.test`) → Copy link → sign out → open it as Ida → Accept (signed in as `ida@example.test`; she is an admin at once) → setup → sees Chargers. As Hal, Activity shows the notice that Ida joined. (025: the waiting and confirm steps were removed.) As Hal, open Ida → Remove → Ida's next screen load says "You're no longer an admin of Chargers." and the tab disappears.
3. **US3**: as Hal, `sportsmgmt://e2e/passkey?mode=forget` (new phone, no synced passkey) → sign out and in → Admin → check fails to find a passkey → "I can't use Face ID here" explains asking a co-admin (or the Sports app team for a sole admin). As Ida: Hal's detail → Reset second sign-in step → as Hal, Admin → set up Face ID again. Sole admin: `pnpm --filter @sm/api operator mfa:reset --adult <id> --identity-checked` (§4).
4. **Lockout**: with a TOTP admin, enter a wrong code 5 times → "Too many tries. Wait a few minutes."; the co-admin's Activity shows the lockout notice.

## 6. Manual checks that need a real phone (recorded in `verification/passkey-device-check.md`; release blocker)

Need: a real domain as `LINKS_HOST` serving `/.well-known/apple-app-site-association` (with `webcredentials`) and `/.well-known/assetlinks.json` (with `get_login_creds`) over HTTPS from this API, the Apple Developer Program team id in `APPLE_TEAM_ID`, the Android signing cert fingerprint in `ANDROID_SHA256_FINGERPRINTS`, and `rp_id`/`rp_origins` updated in `supabase/config.jsonc` and the API env (Android origin `android:apk-key-hash:…`). Then on an iPhone and an Android phone: set up with Face ID / fingerprint, sign out and in, pass the check, and confirm the passkey appears in iCloud Keychain / Google Password Manager and works on a second device signed in to the same account. On the iOS simulator the OS sheet may appear for a dev build with associated domains, but the `.invalid` placeholder domain can never be verified, so the simulator can't complete it.

## 7. Verify

As 001: `scripts/verify --fast <file>`, `scripts/verify --quick`, full `scripts/verify` (resets the local DB), `scripts/verify --flows admin-us1` while building. The DB, integration and e2e steps share one local stack: run them one lane at a time.

Expected outcomes are the spec's acceptance scenarios; per-scenario test locations are in [plan.md](plan.md) §Testing strategy. Timings (SC-001..SC-003) are measured in the recorded pass and written to `verification/timings.md`; none are claimed yet.
