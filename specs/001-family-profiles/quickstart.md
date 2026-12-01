# Quickstart: Sign-in and family profiles (001)

How to set up the machine, run the slice locally, and validate it end to end. This is a run guide. Design detail lives in [plan.md](plan.md), [data-model.md](data-model.md) and [contracts/](contracts/).

## 1. One-time machine setup (paste into a terminal)

Measured on 2026-11-29. Already present: Node 22.23.5 (nvm; `.nvmrc`), corepack 0.36.0, pnpm 12.23.0, Docker 24.0.6 (running), Xcode 26.6 with iOS 26.5 simulators, Maestro 2.13.0, openjdk@21 (`JAVA_HOME=/opt/homebrew/opt/openjdk@21`), CocoaPods, Android Studio, gh. The Supabase CLI comes in through `pnpm install`. Missing: psql, eas-cli.

```bash
# pnpm 12 through corepack. Node 22.15 bundles corepack 0.32, which looks for pnpm's old
# bin/pnpm.cjs and fails with MODULE_NOT_FOUND on pnpm 12 (bin/pnpm.mjs). Upgrade it first
# (measured 2026-11-29; corepack 0.36.0 maps pnpm >=11 to bin/pnpm.mjs). With nvm, no sudo.
npm install -g corepack@0.36.0
corepack enable pnpm
corepack prepare pnpm@12.23.0 --activate
pnpm --version                      # expect 12.23.0

# Docker daemon: needed for the local Supabase stack (pgTAP, API integration, e2e)
open -a Docker
docker info >/dev/null && echo "docker ok"

# Maestro CLI (needs Java 17 or newer; we use 21 LTS, also used for Android builds; spike S2 confirms)
brew install openjdk@21
brew tap mobile-dev-inc/tap
brew trust --formula mobile-dev-inc/tap/maestro
brew install mobile-dev-inc/tap/maestro
echo 'export JAVA_HOME=/opt/homebrew/opt/openjdk@21' >> ~/.zshrc && export JAVA_HOME=/opt/homebrew/opt/openjdk@21
maestro --version

# Xcode first-launch tasks (harmless if already done)
xcodebuild -runFirstLaunch

# Optional: psql, for poking at the local DB (verify doesn't need it)
brew install libpq && brew link --force libpq
```

**Android** (for the TalkBack pass and Android builds; not needed for the iOS acceptance runs):
1. Open Android Studio → Settings → Languages & Frameworks → Android SDK.
2. Install **SDK Platform 37** (Expo SDK 58 compiles against 37), **Android SDK Platform-Tools** and **Android Emulator**.
3. In Device Manager, create a Pixel device with an **API 34 "Google Play"** system image (Maestro supports API ≤34; TalkBack comes from Play).
4. Put the tools on your PATH:

```bash
echo 'export ANDROID_HOME=$HOME/Library/Android/sdk' >> ~/.zshrc
echo 'export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH' >> ~/.zshrc
```

The Supabase CLI is **not** installed globally. It comes in with `pnpm install` as a root devDependency, and you run it as `pnpm exec supabase …`. `eas-cli` isn't needed in this slice.

## 2. Accounts (only when the decisions in plan.md D1/D4 say so)

- **Expo account** (free): needed for the push `projectId` before any real-device push test. Not needed for the simulator acceptance runs.
- **Apple Developer Program**: needed for real push on iPhones, universal links on devices, and TestFlight. The VoiceOver pass needs a physical iPhone, which may be possible with a free personal team (spike S2).

## 3. Install and start

```bash
cd ~/Projects/sports-mgmt
pnpm install                          # approve build scripts if pnpm asks (pnpm approve-builds)
pnpm exec supabase start              # first run pulls images; needs Docker
pnpm exec supabase db reset           # apply migrations (no seed file yet; the CLI warns "no files matched pattern: supabase/seed.sql")
```

There are no seeded personas. Sign-in creates the account on first use: enter `alice@example.test`, then read the code in Mailpit.

Local endpoints:
- API gateway: `http://127.0.0.1:54321`
- Postgres: `127.0.0.1:54322`
- Mailpit (sign-in emails): `http://127.0.0.1:54324`

The API and the app read their settings from environment variables, and nothing loads a dotenv file. In each terminal that runs one of them, first source this from the repo root. It reads the stack's values without printing them and sets a fresh `api_service` password (run it again after every `supabase db reset`):

```bash
s=$(pnpm exec supabase status -o env 2>/dev/null)
v() { printf '%s\n' "$s" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" | head -1; }
pw=$(openssl rand -hex 16)
pnpm exec supabase db query "alter role api_service with login password '$pw'" >/dev/null
export DATABASE_URL="postgresql://api_service:$pw@127.0.0.1:54322/postgres"
export SUPABASE_URL=$(v API_URL) SUPABASE_SECRET_KEY=$(v SECRET_KEY)
export LINKS_HOST=links.example.invalid APP_SCHEME=sportsmgmt LINKS_FORM=scheme APP_DISPLAY_NAME=Sports
export APPLE_TEAM_ID=ABCDE12345 IOS_BUNDLE_ID=com.example.sportsmgmt ANDROID_PACKAGE=com.example.sportsmgmt
export ANDROID_SHA256_FINGERPRINTS=00:11:22 PUSH_SENDER=fake
export EXPO_PUBLIC_SUPABASE_URL=$(v API_URL) EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(v PUBLISHABLE_KEY)
export EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8787 EXPO_PUBLIC_LINKS_HOST=$LINKS_HOST
unset s pw
```

Then, each in its own terminal:

```bash
pnpm --filter @sm/api dev             # http://127.0.0.1:8787 ; check: curl http://127.0.0.1:8787/healthz -> {"ok":true,"db":"ok"}
pnpm --filter @sm/mobile ios          # dev build (first build ~5 min); Expo picks a simulator, add `-- --device "iPhone 15"` to choose
```

The Expo build runs `pod install` and signs with a local Apple Development identity if you have one. Both are normal.

To run the API as the e2e runner does (production bundle), stop the dev server and run:

```bash
pnpm --filter @sm/api build           # writes apps/api/dist/index.js in under a second
node apps/api/dist/index.js           # same port and variables; same /healthz
```

## 4. Verify

| Command | What it runs | Needs |
|---|---|---|
| `scripts/verify --fast path/to/file.tsx` | Biome format+lint; ESLint token/a11y rules for mobile files; SQL static check for migrations | `pnpm install` done |
| `scripts/verify --quick` | Guard cases, Biome CI, SQL static, no-secrets check, typecheck, lint, unit tests (Vitest + jest-expo); pgTAP when Supabase is already running | the above (Docker optional) |
| `scripts/verify` | Everything above, plus `supabase db reset`, pgTAP, `db lint`, `db advisors`, API integration and the Maestro e2e core set (every flow on iPhone 15, an SE smoke set, dark/largest-text/iPad; about 1 h; Turbo-cached) | Docker running, Xcode, Maestro |
| `scripts/verify --flows us2,nav-03` | Only the e2e flows whose names contain those words, on iPhone 15 (a few minutes): while building. Never green | same |
| `scripts/verify --e2e-all` | Full check with every e2e flow on both phones (about 2 h): before a release | same |

`VERIFY_E2E=0 scripts/verify` skips e2e and is not green.

### Running tests directly

```bash
pnpm test:unit                                                          # all unit tests (Turbo)
pnpm exec supabase test db                                              # pgTAP; stack running; ~5 s
pnpm --filter @sm/api test:integration   # API integration; stack running; ~40 s
```

`scripts/verify` resets the local database, so anything you typed into the local app is gone afterwards. Sign in again to recreate the accounts.

## 5. Manual validation walk-through (maps to the spec's independent tests)

Use the simulator the app was installed on (step 3). Sign-in emails arrive in Mailpit at `http://127.0.0.1:54324`.

1. **US1**:
   - Sign in as `alice@example.test`: enter the email, then the code from Mailpit. Enter your name and phone and confirm you're 18+.
   - Accept biometrics, then in the Simulator menu choose Features → Face ID → Enrolled.
   - Add a child with first name, last name and a DOB 10 years ago.
   - Background the app for more than 5 minutes (or cold-start it): it should ask for Face ID. Use Features → Face ID → Matching Face. The child is listed.
   - Repeat with Non-matching Face three times. "Sign in with email instead" should appear, and no data should show.
2. **US2**:
   - As Alice, open the child → Invite a guardian (Bob, father, `bob@example.test`). The share sheet opens; choose **Copy**. The list shows "Invited, pending".
   - Sign out. Run `xcrun simctl openurl booted "$(xcrun simctl pbpaste booted | grep -o 'sportsmgmt://[^ ]*')"` to open the copied link (the API emits the custom-scheme form in 001, `LINKS_FORM=scheme`).
   - Sign in as Bob → Accept. The screen should say "Waiting for Alice to confirm".
   - Sign out, sign in as Alice. Activity shows the confirmation request → Confirm. It should name Bob and show `bob@example.test`.
   - Sign in as Bob: he sees the child and can edit it. Alice sees Bob's edit, and the child's Activity section says who made it.
   - Optionally, repeat Bob's part on a second simulator (iPhone 15 Pro) to match the spec's "second device" test, and record it in `verification/`.
3. **US3**:
   - As Alice, remove Bob. As Bob, the child is gone and Activity says "Alice removed you…".
   - Re-invite Bob. Then hand off the managing role to Bob: Bob gets the controls and Alice keeps access without them.
   - As Alice (now not managing), use **Leave**: she loses access.
4. **Link on a computer**: open `http://127.0.0.1:8787/i#t=x` in desktop Safari. The fallback page is deferred (plan D1), so it shows a plain "Not Found" (404): no account actions, nothing echoed.
5. **Push tap simulation**: allow notifications when iOS asks (or in the simulator's Settings → Notifications). On the simulator the app's own "Notifications on this phone" switch reports that it couldn't turn notifications on, because registering needs an Expo `projectId` (§2); the iOS permission alone is enough for simulated banners. Copy `e2e/payloads/notice.apns`, put a real notice id in `body.noticeId` (from the Activity list's notice, or `app.notice` in the local DB), then run `xcrun simctl push booted com.example.sportsmgmt <your copy>`. Tapping the banner should go through the lock (if set) and open the notice. For a confirmation request (`confirm_acceptance`), the tap opens the confirm screen over the child's profile, so Back lands on the profile. Maestro can't tap banners, so this is checked only here and in the jest tests (T078).

Expected outcomes are the spec's acceptance scenarios. Automated coverage per scenario is in [plan.md](plan.md) §Testing.

## 6. Recorded passes (stage 6)

Create these in `specs/001-family-profiles/verification/`:
- `a11y-pass.md`: per screen, an Accessibility Inspector audit (simulator); VoiceOver on a physical iPhone; TalkBack on the API 34 Play emulator; Dynamic Type at max; light and dark themes. Note the device, OS version and date.
- `timings.md`: SC-001 and SC-002 stopwatch times on the simulator, plus the measured `verify --fast`, `--quick` and full durations from this machine.

### The app on your own iPhone (VoiceOver pass, free Apple ID)

No paid Apple Developer account needed (plan D4). The `personal` variant drops push and universal links, which a free "personal team" can't sign; everything else works.

1. Xcode → Settings → Accounts → add your Apple ID (once).
2. Plug the iPhone in, unlock it, tap **Trust**. On iOS 16+ turn on Settings → Privacy & Security → **Developer Mode** (it restarts the phone).
3. The phone must reach the API and the local Supabase on this Mac: same Wi-Fi, and set `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_SUPABASE_URL` in the env snippet (§3) to `http://<this Mac's LAN IP>:…` instead of `127.0.0.1`.
4. Build and install: `APP_VARIANT=personal pnpm --filter @sm/mobile exec expo run:ios --device` and pick the iPhone. When Xcode asks, choose your personal team for signing.
5. First launch: Settings → General → VPN & Device Management → trust your developer certificate.
6. Free-team builds expire after 7 days; re-run step 4 to reinstall.
