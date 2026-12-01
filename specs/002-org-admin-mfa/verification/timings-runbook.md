# Stopwatch runbook: SC-001, SC-002, SC-003

You time only your own taps. Everything else (making invites, opening links on the other phone) is done by commands you paste. **Do the whole runbook once for practice; record times only from the second run** (/feature stage 2e).

## Setup (once)

1. Docker running; local stack up (`CLAUDE.md` key commands).
2. Build and install the **e2e** app on two simulators (it uses the software passkey, so "Face ID" is one tap with no OS sheet; the real sheet is release blocker 7):
   - Phone A = iPhone 15 (first admin, "Hal"); Phone B = iPhone 15 Pro (co-admin, "Ida").
   - `bash e2e/runner/build-ios.sh <udid-A>` then `xcrun simctl install <udid-A|udid-B> .e2e/derived/Build/Products/Release-iphonesimulator/SportsMgmte2e.app`
3. Start the API the way the e2e runner does (`e2e/runner/run.ts`; or `scripts/verify --flows admin-us1-01` once, which leaves the stack seeded).
4. Sign-in codes come from Mailpit: http://127.0.0.1:54324 (newest email at the top).
5. Operator env: `quickstart.md` §2 (sets `OPERATOR_DATABASE_URL`).
6. When a permission prompt appears (notifications), tap **Allow**.

## SC-001: first admin, invite link → org page with MFA and recovery saved (target < 4 min)

Precondition: Hal already has a profile on Phone A (signed up once, any child or none).

1. Paste: `pnpm --filter @sm/api operator league:create --name HCYFL` then `… org:create --league <id> --name "Boerne Youth Chargers"` then `… admin:invite --org <id> --name "Hal Admin" --email <Hal's email>`.
2. Paste: `xcrun simctl openurl <udid-A> "<the printed link>"` — **start the stopwatch when the accept screen appears.**
3. Accept → Use Face ID → (Not now on the notifications prompt).
4. **Stop when the org page shows "Boerne Youth Chargers".**

## SC-002: co-admin invite < 1 min; accept < 2 min; confirm from the notice < 1 min

1. Phone A, org page. **Start** → Invite an admin → name "Ida", email → Share → (share sheet) close → **stop** when "Invited, pending" shows. (Invite time.)
2. Paste: `xcrun simctl openurl <udid-B> "$(xcrun simctl pbpaste <udid-A>)"` (the Copy link button puts the link on A's pasteboard; tap it first).
3. Phone B: **start** when the accept screen shows → sign in (code from Mailpit) → profile if new → Accept → **stop** at "Waiting for confirmation". (Accept time.)
4. Phone A: **start** when the push banner or Activity notice appears → open it → Face ID check if asked → Confirm → **stop** at the confirmation. (Confirm time.)
5. Not timed: Phone B → Admin → Use Face ID → (Not now on the notifications prompt).

## SC-003: lost phone → back to the org page on a new phone, once a co-admin has reset (target < 5 min)

1. Paste: `xcrun simctl openurl <udid-B> "sportsmgmt://e2e/passkey?mode=forget"` (Phone B now has no passkey = a new phone without sync). Sign Ida out on B if signed in.
2. Phone A (Hal, not timed): org page → Ida → Reset second sign-in step → confirm.
3. **Start** → Phone B: sign in as Ida (code from Mailpit) → Admin → Use Face ID → (Not now if asked) → **stop** at the org page.

## Record

Write the second run's times in `timings.md` next to the targets, with device names and the date.
