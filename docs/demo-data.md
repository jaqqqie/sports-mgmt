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

Without `--reset` the seed refuses if the demo accounts already exist. `--reset` runs `scripts/db reset`, so it
erases everything in the local database. The seed starts the local Supabase stack if it is down, builds the API and
starts it with `STRIPE_MODE=fake` (the fake gateway lives in that API process's memory, so run the app against this
API; a plain `pnpm --filter @sm/api dev` has no fake Stripe). It takes about 1 to 2 minutes.

## The world

Org **Boerne Youth Chargers** (league: Hill Country Youth Football League). Season **Fall 2027**, tackle, Aug 3 to
Nov 14 2027, sign-ups open until Jul 15 2027, fee **$150**, Stripe connected (fake). Divisions K–2nd, 3rd–4th, 5th,
6th (6th has no children). Teams: K–2nd Chargers, 3rd–4th Chargers, 3rd–4th Blue, 5th Chargers. Tuesday/Thursday
practices and a few Saturday games on three teams; chat posts in 3rd–4th Chargers and 5th Chargers.

**Find a club:** Boerne Youth Chargers (Boerne, TX, with the open season) and the league (Kerrville, TX) are public.
A second club in the league, **Comfort Cougars Youth Football**, stays private: it is never in search or on the
league's page.

| Name | Email | Role | What they see |
|---|---|---|---|
| Dana Whitfield | dana.whitfield@example.com | Org admin | Admin tab: season, Payments, registrations, staff, schedule |
| Marcus Reyes | marcus.reyes@example.com | Org admin (co-admin) | Same as Dana |
| Carla Mendez | carla.mendez@example.com | League admin | The league's page, and who can find the league |
| Ray Dawson | ray.dawson@example.com | Head coach, 3rd–4th Chargers | Roster and emergency details (Leo, Ella, Lucia, Tomas), schedule, team chat |
| Kendra Price | kendra.price@example.com | Assistant coach, 3rd–4th Chargers | Same team as Ray |
| Luis Ortega | luis.ortega@example.com | Head coach, 5th Chargers | Roster (Sofia), schedule, chat |
| Priya Ortega | priya.ortega@example.com | Parent | Leo (3rd–4th, **Paid** by card), Sofia (5th, **Unpaid**) |
| Sam Ortega | sam.ortega@example.com | Parent, second guardian | Same two children as Priya |
| Rob Brooks | rob.brooks@example.com | Parent | Ella (3rd–4th Chargers, **Paid** by cheque, note "Cheque 1042") |
| Tanya Brooks | tanya.brooks@example.com | Parent, second guardian | Ella |
| Carlos Garza | carlos.garza@example.com | Parent | Mateo (3rd–4th Blue, **Refunded**), Nico (K–2nd, **Unpaid**), Lucia (3rd–4th Chargers, **Paid** by cash) |
| Rosa Castillo | rosa.castillo@example.com | Parent | Mia (registered, no team yet, **Paid** by cash), Tomas (3rd–4th Chargers, **Paid** by cash), Diego (not registered yet) |

**Sign-up questions and details (047):** the season also asks for a second contact, school, doctor and gear sizes. Leo has a
full set of answers with a health note; Ella has the required ones and "nothing to tell". Ella's address is hidden from Tanya
under a court order, so sign in as Tanya to see that. Lucia has an address and one contact and no health note. The other children signed up under the earlier wording and share
nothing.

**Emergency details (048):** Ray's and Kendra's team shows all four cases: Leo has a health note, Ella "nothing to tell",
Lucia's note is not given, and Tomas's family signed up under the earlier wording and has shared nothing.

**Signed waivers (049):** the season asks for four papers (concussion, participation, photo, equipment at $250), each a one-page
demo PDF. Lucia's father signed them, said no to photos and marked her too young to sign. Everyone else signed up before
the club added them and shows as not signed. Sign in as Rosa and sign Diego up to try it.

**Places and waitlist (050):** 6th takes 3 and has none signed up, so parents see "3 places left". 3rd–4th takes 7: six
signed up and one place offered, so it is full. Admin sees the line under Sign-ups.

| Name | Email | Child | In line for 3rd–4th |
|---|---|---|---|
| Grace Nguyen | grace.nguyen@example.com | Owen | Offer running: Home and Owen's page show "Finish sign-up" and "No thanks" |
| Amir Patel | amir.patel@example.com | Anya | Offer ran out, keeps the spot (local seed only; on staging just waiting) |
| Dawn Walker | dawn.walker@example.com | Jonah | Waiting |
| Elena Flores | elena.flores@example.com | Camila | Waiting |

**Start a league or club (051):** sign in with any new email to start from nothing. Two are already there:

| Name | Email | What they see |
|---|---|---|
| Tess Harlan | tess.harlan@example.com | Guadalupe Valley Flag League, waiting for our check. Runs Seguin Scouts; Luling Lightning has no admin yet |
| Omar Haddad | omar.haddad@example.com | Bandera FC, declined with a reason: correct the name and send it again |

Our side, with `OPERATOR_DATABASE_URL` set: `pnpm --filter @sm/api operator check:list`, then
`check:approve --league <id> --name "<name>" --code <code>` (the code is in the list; `--org <id>` needs none), or `check:decline --org <id> --reason "<why>"`.

Admin Payments page: 5 paid, 2 unpaid, 1 refunded.

To try an invite yourself, invite one of these emails (or a new one) from the app, then sign in as that address to accept. Accepting gives access at once; there is no confirm step, and an invite can only be for an email address (025).

## Signing in

1. Start the app (dev build on the simulator) pointed at the local stack: `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8787`,
   `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and
   `EXPO_PUBLIC_LINKS_HOST` as the seed prints at the end (set them in your own mobile env file, which agents can't read).
2. Enter one of the emails above. The sign-in code arrives in Mailpit: <http://127.0.0.1:54324>.
3. Wait about a minute after the seed before the first sign-in: the seed's own session links put a 60 s limit on
   code requests for those addresses.
4. Everyone, admins included, needs only the email code (no second sign-in step since 026).

## Fees in the dev app

Statuses (Paid, Unpaid, Refunded, cash and cheque marks, the admin Payments page and fee card) display normally against
the fake API. **Paying by card from the dev app does not work**: the dev build uses Stripe's real payment sheet, which
can't take the fake gateway's keys. Admins can still mark a child paid (cash or cheque), and Unpaid children (Sofia,
Nico) stay available for that.
