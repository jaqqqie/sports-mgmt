# Local demo data

One command fills the local database with a realistic world so you can sign into the app as each person and click
through registration, rosters, teams, staff, schedule, chat and fees. It is dev tooling: `supabase/seed.sql` stays
empty and tests never see this data. Everything is fake (`@example.com` addresses, fake Stripe, no real call).

## Commands (from the repo root, Docker running)

```
pnpm --filter @sm/e2e seed:demo --reset --serve    # wipe the local DB, seed it, leave the API running (Ctrl-C stops it)
pnpm --filter @sm/e2e seed:demo --serve-only       # later: just the API, on the data already seeded
pnpm --filter @sm/e2e seed:demo --codes            # the admins' current authenticator codes (valid ~30 s)
pnpm --filter @sm/e2e seed:demo --reset --stop     # reseed and stop the local stack afterwards
```

Without `--reset` the seed refuses if the demo accounts already exist. `--reset` runs `supabase db reset`, so it
erases everything in the local database. The seed starts the local Supabase stack if it is down, builds the API and
starts it with `STRIPE_MODE=fake` (the fake gateway lives in that API process's memory, so run the app against this
API; a plain `pnpm --filter @sm/api dev` has no fake Stripe). It takes about 1 to 2 minutes.

## The world

Org **Boerne Youth Chargers** (league: Hill Country Youth Football League). Season **Fall 2027**, tackle, Aug 3 to
Nov 14 2027, sign-ups open until Jul 15 2027, fee **$150**, Stripe connected (fake). Divisions K–2nd, 3rd–4th, 5th,
6th (6th has no children). Teams: K–2nd Chargers, 3rd–4th Chargers, 3rd–4th Blue, 5th Chargers. Tuesday/Thursday
practices and a few Saturday games on three teams; chat posts in 3rd–4th Chargers and 5th Chargers.

| Name | Email | Role | What they see |
|---|---|---|---|
| Dana Whitfield | dana.whitfield@example.com | Org admin | Admin tab: season, Payments, registrations, staff, schedule |
| Marcus Reyes | marcus.reyes@example.com | Org admin (co-admin) | Same as Dana |
| Ray Dawson | ray.dawson@example.com | Head coach, 3rd–4th Chargers | Roster (Leo, Ella), schedule, team chat |
| Kendra Price | kendra.price@example.com | Assistant coach, 3rd–4th Chargers | Same team as Ray |
| Luis Ortega | luis.ortega@example.com | Head coach, 5th Chargers | Roster (Sofia), schedule, chat |
| Priya Ortega | priya.ortega@example.com | Parent | Leo (3rd–4th, **Paid** by card), Sofia (5th, **Unpaid**) |
| Sam Ortega | sam.ortega@example.com | Parent, second guardian | Same two children as Priya |
| Rob Brooks | rob.brooks@example.com | Parent | Ella (3rd–4th Chargers, **Paid** by cheque, note "Cheque 1042") |
| Tanya Brooks | tanya.brooks@example.com | Parent, second guardian | Ella |
| Carlos Garza | carlos.garza@example.com | Parent | Mateo (3rd–4th Blue, **Refunded**), Nico (K–2nd, **Unpaid**) |
| Rosa Castillo | rosa.castillo@example.com | Parent | Mia (registered, no team yet, **Paid** by cash), Diego (not registered yet) |

Admin Payments page: 3 paid, 2 unpaid, 1 refunded.

To try an invite yourself, invite one of these emails (or a new one) from the app, then sign in as that address to accept. Accepting gives access at once; there is no confirm step, and an invite can only be for an email address (025).

## Signing in

1. Start the app (dev build on the simulator) pointed at the local stack: `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8787`,
   `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and
   `EXPO_PUBLIC_LINKS_HOST` as the seed prints at the end (set them in your own mobile env file, which agents can't read).
2. Enter one of the emails above. The sign-in code arrives in Mailpit: <http://127.0.0.1:54324>.
3. Wait about a minute after the seed before the first sign-in: the seed's own session links put a 60 s limit on
   code requests for those addresses.
4. **Admins (Dana, Marcus) need a second step.** The software passkey exists only in the e2e build, so the seed enrols
   each admin's **authenticator app (TOTP)** instead, through the API, and prints the setup keys. Add a key to an
   authenticator app (or an iOS Passwords verification code: "Set up code" then "Enter setup key"), or run
   `seed:demo --codes` for the current 6-digit code. The app then asks for that code after the email code. The keys
   are also saved in `.e2e/demo-totp.json` (git-ignored). Coaches and parents need only the email code.

## Fees in the dev app

Statuses (Paid, Unpaid, Refunded, cash and cheque marks, the admin Payments page and fee card) display normally against
the fake API. **Paying by card from the dev app does not work**: the dev build uses Stripe's real payment sheet, which
can't take the fake gateway's keys. Admins can still mark a child paid (cash or cheque), and Unpaid children (Sofia,
Nico) stay available for that.
