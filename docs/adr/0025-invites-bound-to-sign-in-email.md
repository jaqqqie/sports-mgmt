# 0025. An invite is bound to a sign-in email; accepting grants access

- Status: Accepted (2026-12-20, owner-approved)
- Date: 2026-12-20
- Feature: specs/025-invite-accept-no-approval

## Context

- Until now, guardian invites and invites an org admin sends took two steps. The invited person accepted. Then the managing guardian, or an org admin, confirmed after comparing by eye the address they typed with the accepter's sign-in email (001 FR-018, 002 FR-016). Operator and league invites took one step and checked nothing.
- The invite link is sent from the inviter's share sheet. Whoever opens it while signed in could accept it. The human look was the only guard against a forwarded or mis-sent link.
- The owner decided on 2026-12-19/20: no approval step for any invite kind; an invite is tied to an email address, and only a person signed in with that address can accept it; invite forms ask for an email only.
- People sign in with an email code or magic link only (ADR 0004). Phone sign-in is out of scope.

## Decision

1. **Every invite is for one email address.** Creating an invite with any other contact is refused in the database (`app.create_invite`, `app.create_admin_invite`, `ops.create_admin_invite`, `ops.create_league_admin_invite`). The contact tables carry a `NOT VALID` check, so new rows must be email while old phone rows stay readable.
2. **Only that address can accept or decline.** The database compares `lower(btrim(auth.users.email))` of the caller, with `email_confirmed_at` set, to the invite's email contact (`app.invite_address_state`). It does this in every lookup, accept and decline function, and again in each invite transition trigger on `pending → confirmed`. A mismatch raises SM058, writes nothing and leaves the invite pending. An invite without an email raises SM059.
3. **Accepting grants access in the same transaction**, for every invite kind (guardian, org roles, operator first admin, league). No state waits for anyone; `awaiting_confirmation` and `rejected` are history only.
4. **What a wrong address may see:** the masked address (first character, three bullets, `@domain`, computed by `app.mask_email` in the database) and nothing about the child, inviter, org or league.
5. **Undoing a mistaken invite is removal** (remove guardian, admin or staff), as for any holder.

## Alternatives considered

- **Keep the approval step** for guardians only: rejected by the owner (TestFlight feedback: the step confused testers and blocks the invitee).
- **Check only in the API:** a definer function called another way (operator CLI, tests, future routes) would skip it.
- **Codes sent by the app** (email or SMS one-time codes in the invite): needs an outbound email provider and consent work (ADR 0009, IX); out of scope while the inviter sends the link.
- **Match on phone numbers too:** nobody signs in with a phone, so it can't be checked.

## Consequences

- The check is only as strong as GoTrue's proof of the address. **Measured 2026-12-20 (spike S1 in spec 025's plan, local sign-in service):** with the auth "Confirm email" setting **off**, a password sign-up for an address nobody proved gets a session at once and the address counts as proven, so the check can be beaten for addresses with no account yet. With "Confirm email" **on**, the same sign-up gets no session, a password sign-in is refused, and anonymous sign-in is off, so the check holds. **The address check is safe only while "Confirm email" is on.** Hosted staging has it on; local has it on once 024 merges. `scripts/staging/check-auth-email.mjs` fails when a hosted project has it off, and is now also what keeps invites safe (release row 38a and 39c). If it ever has to be off, refuse tokens whose `amr` lacks `otp`/`magiclink` first. **Fixed 2026-12-20 (migration 81):** the trigger `clear_unproven_password` on `auth.users` (function `app.clear_unproven_password`) empties the stored password in the update that first sets `email_confirmed_at`, so a password a stranger set before the owner proved the address never works. Measured before the fix: the owner using the code (or the app link) from the stranger's own unrequested sign-up email kept the stranger's password valid; after it, all three owner paths (own requested code, the unrequested code, the unrequested email's app link) refuse the stranger's password, and the owner can still sign in by code. Pinned by the S1 tests in `invite-accept-direct.test.ts` and pgTAP 111.
- A person with two addresses must sign in with the invited one, or be sent a new invite. The app never merges accounts.
- Inviters must know the invitee's email. Invites to phone numbers made before 025 can no longer be used.
- No one sees another adult's sign-in email any more (001 FR-020's one exception goes away).
- Supersedes the confirmation parts of 001 FR-018 and 002 FR-016. This ADR doesn't supersede an older ADR: no earlier ADR recorded the two-step rule.
- Revisit when phone sign-in arrives (bind to a verified phone the same way) or when the app sends invite emails itself.
