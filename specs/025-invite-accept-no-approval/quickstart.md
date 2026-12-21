# Quickstart: checking 025 by hand

These are validation steps, not code. Run them from the repo root. Contracts and data shapes are in [contracts/api.md](contracts/api.md) and [data-model.md](data-model.md).

## 1. Prerequisites

- `nvm use`, `pnpm install`, Docker running.
- The local stack: `pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta`.
- The API: `pnpm --filter @sm/api dev` (port 8787).
- Demo data, when wanted: `pnpm --filter @sm/e2e seed:demo --reset --serve` (`docs/demo-data.md`).

## 2. Spike S1: can someone sign up with a password for an address they don't own? (first task of the tasks stage)

Risk K1, research R2. About 10 minutes. Read the local URL and the public anon key from `pnpm exec supabase status`, and keep them in shell variables; never paste a key into a file. Use a fresh, made-up address:

```bash
curl -s -X POST "$SUPABASE_URL/auth/v1/signup" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d '{"email":"s1-probe-'"$(date +%s)"'@example.test","password":"probe-Password-123"}' | head -c 400
```

- **The answer holds `access_token`:** a session came back without any code being sent. K1 is real. Record it in research R2 "Measured", choose fix (a) or (b) there with the owner, and add the task.
- **No session**, or an error saying signups are off: K1 is closed for local. Record the answer.

Then the owner checks staging (plan Q1). Don't run this probe against staging without the owner's go-ahead.

## 3. The database rules (pgTAP)

`scripts/verify --quick` with the stack up runs pgTAP. The new files must pass:

- `supabase/tests/database/109_invite_accept_direct.sql`: one-step accept for every kind, address check (case and spaces, wrong address, unconfirmed email, phone invite), decline by a wrong address refused, one audit entry, notices, limits net zero, head taken, archived team, retired role.
- `supabase/tests/database/110_close_waiting_acceptances.sql`: FR-011.

To time a query by hand, follow CLAUDE.md (reset with a `--flows` run, then load the two helper files with psql).

## 4. The API (integration)

```bash
pnpm --filter @sm/api exec vitest run test/integration/invite-accept-direct.test.ts
pnpm --filter @sm/api exec vitest run test/integration/invites.test.ts test/integration/admin-invites.test.ts
```

What they check:

- `POST /v1/invites/accept` as the invited address returns `{ state: "guardian", childId }`, and `GET /v1/children/{childId}` then answers 200 for the accepter.
- As another address: 403 `invite_wrong_address`. A following lookup returns `{ state: "wrong_address", maskedEmail: "c•••@example.test" }` and no child name. The invite is still pending (a second accept by the right address works).
- The old routes `POST /v1/invites/{id}/confirm` and `POST /v1/admin/invites/{id}/confirm` answer 404.

## 5. By hand on the local API (no phone)

Use the demo data or the harness personas. Each line is one check:

1. **FR-001, US1:** Priya invites a new address for Leo. That address signs in and accepts. Leo is in their `GET /v1/children`. Priya's `GET /v1/notices` shows "<name> is now a guardian of Leo."
2. **FR-004, US1 AS-2:** a different signed-in adult calls lookup with the same kind of link and sees only `wrong_address` and the mask.
3. **FR-005:** `POST /v1/children/{id}/invites` with `contact: { kind: "phone", ... }` answers 422.
4. **FR-006:** a legacy phone invite (planted as in pgTAP 109) answers lookup `no_email` and accept 410 `invite_no_email`.
5. **FR-002, FR-010:** Dana invites a coach as head of a team; someone else is planted as head (`plantHead` in the harness); the coach accepts and gets `{ state: "staff", headTaken: true, position: "assistant" }`. Dana's notice says the head place was taken.
6. **FR-011:** on a database migrated before 79 with a waiting acceptance, apply 79 and 80. The invite reads `revoked` / `acceptance_closed`, with one `invite.revoked` entry and notices to both sides. pgTAP 110 is the repeatable form of this check.
7. **Operator CLI:** `pnpm --filter @sm/api operator admin:invite --org <id> --name "Test" --phone +15125550100` refuses with `Give --email: invites are for an email address.`

## 6. Phone (paused: TestFlight only)

Simulators are paused. The flows listed in contracts §11 are repaired in one later pass (release row 38). On a TestFlight build the owner checks:

- **Guardian:** accept with the invited address. The app goes straight to the child, with no "waiting" screen.
- **Wrong address:** open the same kind of link signed in with another address. The screen says it's for a different address and shows `g•••@…`.
- **Coach:** accept a coach invite. The team page opens.
