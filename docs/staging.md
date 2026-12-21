# Staging and the TestFlight beta

A small hosted copy of the app for the owner and one co-member, installed through TestFlight. It uses demo data. **It is not for real families**: it has no custom domain, no push, no Apple Pay, no passkeys and the plain Supabase mailer, and the release blockers in `docs/release-blockers.md` still stand.

What runs where:

| Piece | Where | Set up in |
|---|---|---|
| Database and sign-in | Supabase project `sideline360-staging` (us-west-2, Oregon) | steps 2 to 4 |
| The API | Render web service, built from the `Dockerfile`, blueprint `render.yaml` | step 5 |
| Card payments | Stripe sandbox (test mode) | step 6 |
| Demo data | the seed command | step 7 |
| The iPhone app | EAS build, TestFlight | steps 8 to 10 |

Who does what: **[you]** needs you at a keyboard (a login, a dashboard, a decision). **[agent ok]** is a command an agent can run for you once you are logged in on this machine.

## Where it stands (2026-12-19)

Steps 0 to 7 are done and the first half of step 8. **No build has been made or uploaded yet.** Update this section when that changes.

Done:

- The staging API is live at `https://sideline360-staging-api.onrender.com`. `/healthz` answered `{"ok":true,"db":"ok"}` on 2026-12-19. That service is in Ohio and the Supabase project is in us-west-2, which makes every request slow (measured in 034), so it is being replaced by one in Oregon: "Moving the API to Oregon" below.
- The database is loaded, the Supabase dashboard settings and the Stripe sandbox webhooks are set, and the demo data is seeded with the owner as a real admin.
- The EAS project exists: `@jaqqqies-team/sports-mgmt`, project id `41616880-8329-4b4e-8650-3ce7c070c9cf`. The six public build values of step 8 are set on its `preview` environment.

Blocked, and only the co-member can clear it (he holds the Apple Developer account):

1. His Apple ID was locked (Apple error -20209) after repeated sign-in attempts from `eas build`. He unlocks it at iforgot.apple.com. Do not retry the interactive Apple sign-in until he has: more tries can extend the lock.
2. He creates an App Store Connect API key (Users and Access, Integrations, Team Keys, role Admin) and hands over the `.p8` file, the Key ID and the Issuer ID. The `.p8` file is a secret: keep it outside the repo (for example `~/Documents/apple/`). Agents cannot read `.p8`-style key files inside the repo by design, and do not need to read it: the tool takes its path.

The owner's own Apple ID is on no developer team (an individual account cannot share portal access), so signing in with it cannot work.

Next, once the key exists. The key replaces the interactive Apple sign-in of step 8. From `apps/mobile`:

```
export APP_VARIANT=beta
export EAS_PROJECT_ID=41616880-8329-4b4e-8650-3ce7c070c9cf
export EXPO_ASC_API_KEY_PATH=<path to the .p8 file, outside the repo>
export EXPO_ASC_KEY_ID=<Key ID>
export EXPO_ASC_ISSUER_ID=<Issuer ID>
export EXPO_APPLE_TEAM_ID=<the team id, the same value as APPLE_TEAM_ID on the preview environment>
export EXPO_APPLE_TEAM_TYPE=INDIVIDUAL
npx eas-cli build --profile beta --platform ios
npx eas-cli submit --profile beta --platform ios --latest
```

Then step 9 (the internal testing group with both testers) and step 10.

Not yet tried, so check as you go: the `EXPO_ASC_*` and `EXPO_APPLE_TEAM_*` names are the ones EAS documents for builds without an interactive sign-in, but they have not been run here, and `eas submit` may want the key in the `submit.beta.ios` block of `eas.json` (`ascApiKeyPath`, `ascApiKeyId`, `ascApiKeyIssuerId`) or ask for it. Nothing about an EAS build of this repo has been tried either: see "Not verified without the cloud" at the end. `eas` is not installed globally on the owner's machine, which is why the commands use `npx eas-cli`. The uploader must be logged in to Expo (`npx eas-cli login`) with access to the `jaqqqies-team` account.

## 0. Before you start

- **[you]** Accounts: Supabase (have), GitHub (have), Render (sign up with GitHub), Stripe (a sandbox, have), Expo (expo.dev), and the co-member's Apple Developer Program account (an individual account, paid). You are App Manager on his team.
- **[you]** Add both of you as members of the Supabase organization (Organization settings, Team). Supabase's built-in mailer only sends to organization members (see step 3).
- **[agent ok]** On this machine: `nvm use`, `pnpm install`. Have `psql` not required; Docker not required.
- Work from branch `staging-beta` (or `main` once it is merged).

Make three passwords now and keep them in your password manager (each from `openssl rand -hex 24`): the database password (Supabase asks for it when the project is created, or reset it under Project Settings, Database), `API_SERVICE_PASSWORD` and `SM_OPERATOR_PASSWORD`. All three are different.

## 1. Collect the Supabase values

**[you]** In the Supabase dashboard, click **Connect** at the top of the project and note:

- the project reference (20 letters, also in the project URL);
- the **Session pooler** connection string (port **5432**). It looks like `postgresql://postgres.<ref>:[YOUR-PASSWORD]@<pooler-host>:5432/postgres`. Use this form, not "Direct" (direct is IPv6 only) and not the Transaction pooler (port 6543: chat live needs a session connection, release blocker 9, ADR 0018);
- Project Settings, **API Keys**: the publishable key and the secret key; Project Settings, **Data API**: the project URL `https://<ref>.supabase.co`.

## 2. Load the database

**[you]** log in and link (opens a browser once):

```
pnpm exec supabase login
pnpm exec supabase link --project-ref <ref>
```

**[agent ok]** after that, with the values from step 1 in your shell (type them at the prompt; do not put them in a file in the repo):

```
export SUPABASE_DB_PASSWORD='...'
export STAGING_OWNER_DATABASE_URL='postgresql://postgres.<ref>:<db password>@<pooler-host>:5432/postgres'
export API_SERVICE_PASSWORD='...'
export SM_OPERATOR_PASSWORD='...'
scripts/staging/db-setup.sh
```

The script applies every migration (`supabase db push`, it asks you to confirm), then sets the two role passwords and lets the database owner act as `sm_operator` (the seed needs that; undo with `revoke sm_operator from postgres`). It is safe to run again. Nothing is printed except what it did.

Things the migrations assume that I could not test against a hosted project: `drop extension if exists pg_graphql` (migration 01) may be refused to the `postgres` role (if so, turn the extension off in Database, Extensions, and run the script again); foreign keys and functions reading `auth.users` (should work for `postgres`), and migration 81, a trigger on `auth.users` (025: it empties a password set before the address was proven; check it exists after the push: `select tgname from pg_trigger where tgrelid = 'auth.users'::regclass`). If a migration fails, send the first error line.

## 3. Supabase dashboard settings

**[you]**, all in the Supabase dashboard:

1. **Data API off.** Project Settings, Data API: turn it off. The app and API never use PostgREST (CLAUDE.md, ADR 0001).
2. **Multi-factor: nothing to do.** Admins have no second sign-in step since 026 (ADR 0026); leave the Multi-Factor settings as they are. Factors enrolled before 026 are inert.
3. **Email sign-in.** Authentication, Sign In / Providers: Email on, "Confirm email" on. Set the OTP length to 6 and the expiry to 600 seconds (the app says codes last 10 minutes).
4. **Email templates, both of them.** Authentication, Email Templates. Open **Magic Link**, set the subject to `Your sign-in code` and paste in the whole of `supabase/templates/magic_link.html`. Then do exactly the same for **Confirm signup**. A person who has never signed in gets the Confirm signup email (because "Confirm email" is on); everyone after their first sign-in gets the Magic Link one. If Confirm signup is left as Supabase wrote it, a new person's first email has no code and a web link that confirms them in a browser and signs in nobody; the second email they ask for works (this happened on 2026-12-19, specs/024-first-sign-in-email). The app signs in with the 6 digit code, which only appears if the template contains `{{ .Token }}`.
5. **Signing keys.** Project Settings, JWT Keys: use the new asymmetric signing keys (a current ECC key is the default for new projects). The API checks tokens against `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` and never uses the old shared secret in production. Make sure a key shows as "Current".
6. **Rate limits.** Authentication, Rate Limits: raise **token verifications** to 300 per 5 minutes for staging (the seed makes many sessions in a row; it also waits between them, step 7). All API calls reach Supabase from one address, so these limits are shared by every user.
7. **Email sending.** The built-in mailer sends only to addresses of your Supabase organization, and only a few emails an hour. That is enough for two people who are both members (step 0). If sign-in codes stop arriving, wait an hour or add a custom sender under Authentication, SMTP Settings (a free Resend account works).

8. **Check the sign-in emails (required).** After any change on this page, and before anyone new signs in:

   ```
   read -s SUPABASE_ACCESS_TOKEN && export SUPABASE_ACCESS_TOKEN   # paste the token, press Enter; nothing shows
   node scripts/staging/check-auth-email.mjs
   ```

   It reads the project's settings once, compares "Confirm email", both email subjects and bodies, the code length and the code life with this repo, and prints `ok` or `DIFFERENT` for each; it also fails if another way to sign in is on (any provider but email, phone, anonymous, SAML or manual linking), because an invite is tied to a code-proven email. It changes nothing. The token is a personal access token from supabase.com/dashboard/account/tokens; it can change every project on the account, so paste it as shown (that keeps it out of the shell history) and delete it in the dashboard when the check is done. Go on only when it ends with "all sign-in email settings match". "could not check" is not a pass.

Another read-only look: `pnpm exec supabase config diff`. It does not compare the email bodies, so it cannot replace step 8. Do **not** run `supabase config push`: it would copy the local development settings (localhost site URL, WebAuthn) onto the hosted project.

## 4. Put the Stripe sandbox keys somewhere safe

**[you]** In the Stripe dashboard, sandbox: Developers, API keys: copy the publishable key (`pk_test_...`) and the secret key (`sk_test_...`). Connect must be turned on for the platform with Accounts v2 (ADR 0024). The API refuses live keys on staging.

## 5. Deploy the API on Render

**[you]**

1. Sign up at render.com with GitHub. Authorize the repository.
2. New, **Blueprint**, pick this repository. Render reads `render.yaml`: one web service, Docker, plan Starter (about $7 a month, always on; the free plan sleeps, which breaks chat and background sweeps), region Oregon, the same as the Supabase project (neither Render nor Supabase can change a region later). Until `staging-beta` is merged, pick the branch `staging-beta` in the Blueprint screen and edit `branch:` in `render.yaml` to match (it is `main`). After the merge it stays `main` and **every merge to `main` redeploys**.
3. Render asks for the values left empty in the blueprint. `deploy/staging/api.env.example` is the list with a comment on each. Paste:
   - `DATABASE_URL` and `DATABASE_LISTEN_URL`: the session pooler string with the user `api_service.<ref>` and `API_SERVICE_PASSWORD`, port 5432 (the same string twice);
   - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`;
   - `APPLE_TEAM_ID`: the co-member's 10 character team id (Apple Developer, Membership details);
   - the Stripe keys from step 4. For the two webhook secrets put a placeholder (`whsec_placeholder_placeholder_1`) now; step 6 replaces them. The API will not start with them missing;
   - the address fields (`LINKS_HOST`, `STRIPE_RETURN_BASE_URL`): you do not know the address until the service exists. Put `x.invalid` and `https://x.invalid`, let it deploy (it may fail its first health check, that is fine), read the real address at the top of the service page (`https://<name>.onrender.com`), then edit those two to the real host (host only for the first, with `https://` for the second) and save. The `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_ORIGINS` and `MFA_TOTP_ISSUER` variables are no longer read (026); delete them if they are set. Render redeploys.
4. Open `https://<name>.onrender.com/healthz`. It answers `{"ok":true,"db":"ok"}`. Open `https://<name>.onrender.com/.well-known/apple-app-site-association`: it shows your team id and `com.sideline360.app.beta`.

The Blueprint sets `NODE_ENV=production` and `DEPLOY_ENV=staging`. That is the closest to real: every production rule stays on (https links, no HS256 secret, Stripe required, `LINKS_FORM=https`) except two, which `DEPLOY_ENV=staging` changes: fake push is allowed and no Expo token is needed (no push on this Apple account), and **Stripe test keys are required** instead of live keys (so staging cannot move real money). See `apps/api/src/config.ts` and `apps/api/test/unit/config-staging.test.ts`.

### Moving the API to Oregon

Render can't change a service's region, so `render.yaml` names a new service, `sideline360-staging-api-west`. The database stays where it is; no data moves. All steps are **[you]** unless marked.

1. Merge the change to `render.yaml`. The Blueprint sync creates the new service (about $7 a month). It does not delete the old one, which keeps running for installed builds but may no longer be redeployed.
2. On the new service, fill in the environment values. Copy them from the Ohio service, except `LINKS_HOST` and `STRIPE_RETURN_BASE_URL`, which take the new address (step 5.3 above).
3. Open `https://<new address>/healthz` and `https://<new address>/.well-known/apple-app-site-association`, as in step 5.4.
4. In the Stripe sandbox, change the address of both webhook endpoints (step 6). If you make new endpoints instead, put their signing secrets in the new service.
5. **[agent ok]** On EAS, `preview` environment, update `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_LINKS_HOST` (step 8), then make and submit a new TestFlight build: the address is built into the app.
6. When both testers have the new build and it works, delete the Ohio service in the Render dashboard. Then update "Where it stands" with the new address and remove this section.

## 6. Stripe webhooks

**[you]** In the Stripe sandbox, Developers, Webhooks, add two endpoints (ADR 0024). Each has its own signing secret:

| Endpoint URL | Listens to | Events |
|---|---|---|
| `https://<name>.onrender.com/stripe/webhooks/payments` | events from **connected accounts** (snapshot payload) | `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `refund.updated`, `refund.failed` |
| `https://<name>.onrender.com/stripe/webhooks/accounts` | your account (the platform), **thin** events | `v2.core.account[configuration.merchant].capability_status_updated`, `v2.core.account[requirements].updated`, `v2.core.account.updated`, `v2.core.account.closed` |

Copy each endpoint's signing secret (`whsec_...`) into Render as `STRIPE_WEBHOOK_SECRET` (the payments endpoint) and `STRIPE_ACCOUNTS_WEBHOOK_SECRET` (the accounts endpoint). Save; Render redeploys.

## 7. Seed the demo data

**[you]** Put these in your shell (not in a file that git tracks; a file named `.env.something` in the repo root is ignored by git if you prefer one). The names are in `deploy/staging/seed.env.example`:

```
export STAGING_API_BASE_URL='https://<name>.onrender.com'
export STAGING_SUPABASE_URL='https://<ref>.supabase.co'
export STAGING_SUPABASE_SECRET_KEY='...'
export STAGING_SUPABASE_PUBLISHABLE_KEY='...'
export STAGING_OWNER_DATABASE_URL='postgresql://postgres.<ref>:<db password>@<pooler-host>:5432/postgres'
```

**[agent ok]** then the seed, with the real addresses of the two of you (they exist only in this command):

```
pnpm --filter @sm/e2e seed:demo --target staging --real-admin you@example.com --real-parent cofriend@example.com
```

Without `--yes` it only shows where it would write (the hosts, not the passwords) and the addresses, and stops. Check the line, then run the same command with `--yes` added. It takes about 6 to 8 minutes: it pauses 12 seconds before each new sign-in to stay under Supabase's rate limit (`SEED_PACE_MS=0` turns that off if you raised the limits). It refuses to run twice (there is no reset for staging; to start over delete the users and data in the dashboard or make a new project), refuses addresses on this machine, and never starts or resets a local stack.

What it makes: the "Boerne Youth Chargers" world in `docs/demo-data.md`, without the fake Stripe parts (Leo is paid in cash, Ella by cheque, Mia in cash, the rest unpaid). The `@example.com` people are fake and get no email. Each real address becomes a guardian of Leo and Sofia. `--real-admin` addresses also become org co-admins; the command prints an **authenticator setup key** for each (and for Dana and Marcus). `--real-admin` and `--real-parent` take comma lists or can be repeated; `a@x.com:First Last` sets the name (otherwise the name comes from the address). Later, for Dana's and Marcus's codes: `... seed:demo --target staging --codes`.

Admins are asked for the authenticator code after the email code, so on the phone: sign in with your email, enter the 6 digit email code, then add the printed setup key to an authenticator app and enter its code.

To use card payments, sign in as Dana (or as yourself, the co-admin), open Payments and **Connect Stripe**: this goes through Stripe's real sandbox onboarding (test data, release blocker 37(e) lists what is not yet confirmed on a phone).

## 8. Build the app with EAS

**[you]** once: `npm install -g eas-cli`, then in `apps/mobile`:

```
eas login
eas init
```

`eas init` creates the project on expo.dev and prints a project id. (The app's config is a TypeScript file, so the tool cannot write the id into it: it is passed as the variable `EAS_PROJECT_ID`.) Put the public build values on EAS as environment variables of the `preview` environment (the `beta` profile uses it). They are public (the app bundle contains them) so none of them is secret, and nothing staging-specific is committed to the repo:

```
eas env:create --environment preview --visibility plaintext --name EAS_PROJECT_ID --value <project id>
eas env:create --environment preview --visibility plaintext --name APPLE_TEAM_ID --value <10 character team id>
eas env:create --environment preview --visibility plaintext --name EXPO_PUBLIC_API_BASE_URL --value https://<name>.onrender.com
eas env:create --environment preview --visibility plaintext --name EXPO_PUBLIC_LINKS_HOST --value <name>.onrender.com
eas env:create --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value https://<ref>.supabase.co
eas env:create --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value <the publishable key>
```

Do **not** set `APPLE_MERCHANT_ID` (no Apple Pay) and do not add the secret key anywhere in EAS.

Then build. **[you]**, interactive: the first run asks you to sign in with the co-member's Apple ID, to pick his team, and creates the certificate, provisioning profile and app id (including the Associated Domains capability) in his account. He may need to be at the keyboard for the two factor code. If you cannot be there when it asks, he can run this step himself on his own computer.

```
eas build --profile beta --platform ios
```

The profile (`apps/mobile/eas.json`): store distribution, `APP_VARIANT=beta`, the build number goes up by itself (`autoIncrement`, stored on Expo's servers). It takes 15 to 30 minutes in Expo's queue. When it finishes:

```
eas submit --profile beta --platform ios --latest
```

This also asks for the Apple sign in, and creates the app in App Store Connect ("Sideline360 Beta", bundle id `com.sideline360.app.beta`) if it is not there. If it asks for an app name that is taken, pick another name in App Store Connect; the home screen name stays "Sideline360 Beta".

## 9. App Store Connect and TestFlight

**[you]** (the co-member's account, you as App Manager) in appstoreconnect.apple.com:

1. Users and Access: the co-member is the account holder and is already a user. Add yourself with your own Apple ID if you are not on the team yet (App Manager).
2. The app, TestFlight, wait for the build to finish "Processing" (10 to 30 minutes, an email arrives).
3. **Internal Testing**: create a group, add yourself and the co-member as testers (internal testers must be users on the team) and add the build. No Apple review is needed for internal testers.
4. Install **TestFlight** from the App Store on each iPhone, sign in with the Apple ID that was invited, and install "Sideline360 Beta".

Each new build: `eas build --profile beta --platform ios`, `eas submit ...`, then add the build to the group (or turn on automatic distribution for it).

## 10. Check it works

On the phone: sign in with your email; the code arrives from Supabase's mailer; admins add the authenticator key. You should see Boerne Youth Chargers, the Fall season, the schedule and the chat. Test a Stripe card payment as Priya: you cannot sign in as her (fake address), so test payments as yourself, a guardian of Leo and Sofia: Sofia is unpaid and shows Pay (card `4242 4242 4242 4242`, any future date, any code).

## Intentionally skipped

- A custom domain (the links host is the `onrender.com` address; release blocker 1: the real domain and the links must be redone for real users);
- Push notifications (no APNs key on that Apple account): the beta build asks for no push token, and the API runs with `PUSH_SENDER=fake` (blockers 3, 13, 20);
- Apple Pay (`APPLE_MERCHANT_ID` unset);
- A real email sender (Supabase's built-in one, limited);
- Android, a store release, monitoring, backups beyond Supabase's defaults.

This environment holds demo data only. Do not put real children's information in it.

## Not verified without the cloud

- That `supabase db push` succeeds on a hosted project (`drop extension pg_graphql`, the foreign key to `auth.users`).
- Hosted auth: the rate limits, the mailer limits. (Sign-in emails: step 3.8 checks them. The names of the settings the check reads were not confirmed against a hosted project when it was written; if it says "could not check: the answer has no …", the check needs fixing, not the project.)
- Render: the Docker build (it builds locally and boots against a local database, see the report), the health check, `TRUST_PROXY_HOPS=1` (the number of proxies in front of the API on Render is not confirmed; if the rate limit counts the wrong address, change that one value).
- Apple fetching the links file from an `onrender.com` host (it is a normal https host with a valid certificate and no redirect, and `onrender.com` is on the public suffix list like `fly.dev`, which does not stop Apple, but I could not test it). If the associated domain gives trouble, set the variable `EXPO_PUBLIC_LINKS_HOST` anyway and remove the `associatedDomains` line for `beta` in `apps/mobile/app.config.ts`; sign-in does not depend on it (links use the custom scheme, release blocker 1).
- EAS: `corepack` and `node` fields of the build profile (`eas.json`) with pnpm 12 in a monorepo, and a build that downloads the whole workspace (it installs the Supabase CLI binary as a root dev dependency; slow but harmless).
- The Stripe sandbox flow on a phone (release blocker 37(e)).
