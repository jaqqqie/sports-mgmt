# Research: Accepting an invite takes effect at once (025)

Date: 2026-12-20. Every finding below was read from the current code on branch `025-invite-accept-no-approval` (main at `1b97b92`). Migrations are cumulative; "live body" means the last `create or replace` in `supabase/migrations/`. No Docker, simulator or provider was run for this plan (the brief said not to), so nothing here is measured. Anything that needs a run is marked **unmeasured** and has a task.

Each entry: **Decision**, **Why**, **Other options**.

---

## R1. Where the approval's job goes: a server-side address check

**Decision.** An invite can be accepted (or declined) only by a person whose sign-in email equals the invite's email contact, compared with `lower(btrim(...))` on both sides, and only when `auth.users.email_confirmed_at` is set. The check lives in the database:

- in each accept function (`app.accept_invite`, `app.accept_admin_invite`, `app.accept_league_invite`), before anything is written;
- in each lookup function (`app.lookup_invite`, `app.lookup_admin_invite`, `app.lookup_league_invite`), so the screen can say "this invite is for another address" before the person taps anything;
- in each decline function (new, see R9);
- again in each invite transition trigger on the `pending → confirmed` edge, as a backstop, so no future function can grant access without it.

One helper does the comparison: `app.invite_address_state(p_kind, p_value, p_adult)` returns `match`, `wrong_address` or `no_email` (data-model §4.1).

**Why.** Today nothing compares who accepts with who was invited (the only check is the SHA-256 of the link token). The human look at the confirm screen was the only guard (spec "How invites work today"). The spec requires the check on the server (FR-003). Putting it in the database keeps it next to the grant, inside the same transaction, for every caller (API, operator CLI, tests). The trigger copy costs one indexed read per accept.

**Other options.** Check in the API only: rejected, a definer function called another way would skip it (constitution I spirit: the database is the guard). Check only in the trigger: rejected, the error would arrive after the row lock and the screen could not ask the lookup first.

## R2. The check depends on GoTrue proving the address: a gap to close (risk, unmeasured)

**Finding.** `supabase/config.jsonc` has `auth.email.enable_confirmations: false` (mailer autoconfirm on) and the email provider enabled. In that setup GoTrue's public `POST /auth/v1/signup` with an email and a **password** (anon key only) normally returns a session at once with `email_confirmed_at` set, without the person ever receiving a code. If that holds, a stranger who has a forwarded link for `gran@example.com`, while Gran has no account yet, could sign up as Gran with a password and accept. The app never offers password sign-up (ADR 0004 is OTP and magic link only), but the endpoint is public. The spec's assumption "a signed-in address has been proven by a code sent to it" would then be false for new addresses.

**Decision.** Treat it as the top risk of this feature (plan "Risks" K1). The tasks stage runs spike S1 first (quickstart §2): on the local stack, call `/auth/v1/signup` with a password for a fresh address and see whether a session comes back. Then:

- if it does not, record the result and close the risk;
- if it does, pick one fix before real users (release blocker): (a) turn on `enable_confirmations` and give the "confirm signup" template the same 6-digit code the magic-link template carries (ADR 0004 would get an amendment), or (b) refuse, in the API, any token whose `amr` claim has no `otp`/`magiclink` method (the e2e harness signs personas in with admin-set passwords, so (b) needs a test-only escape and is the weaker choice).

The hosted staging project's "Confirm email" setting must be read from its dashboard; only the owner has that access (open question Q1).

**Other options.** Ignore it because the app has no password screen: rejected, the endpoint is reachable with the public anon key.

## R3. Masked address: rule and where it is computed

**Decision.** `app.mask_email(p_email text) returns text`, immutable, internal (no grant to any client role): the first character of the part before `@`, then three bullets (U+2022, written `repeat(chr(8226), 3)` so file encoding cannot change it), then `@` and the whole domain. Always three bullets whatever the length. `gran@example.com` → `g•••@example.com`; `a@b.co` → `a•••@b.co`. Only the lookup functions call it, and only in the `wrong_address` state. The full address never leaves the database.

**Why.** It matches the spec's example (US1 AS-2). A fixed number of bullets hides the length. Showing the domain lets a person with two addresses tell which one to use.

**Other options.** Mask in the API: rejected, the API would then hold the full address in a response path (the brief asked that it never leave the database). Hide the domain too: rejected, the spec shows it.

## R4. State machine: one step for every invite kind

**Decision.** In the guardian and org invite transition triggers (new bodies in migration 79):

- **Added:** `pending → confirmed` for adult-made invites. Conditions: effectively pending, `accepted_by_adult_id` set, not the inviter (SM010), the address matches (SM058/SM059), not already holding what the invite grants (SM007), role not retired (SM007, org invites). The trigger stamps `accepted_at = now()` and `decided_at = now()`, and forces `decided_by_adult_id = null` and `acceptance_expires_at = null`.
- **Removed:** `pending → awaiting_confirmation` and `awaiting_confirmation → confirmed | rejected`. Nothing can enter those states again.
- **Added, narrow:** `awaiting_confirmation → revoked` only with `close_reason = 'acceptance_closed'` (the one-time closure, R6).
- League trigger: its `pending → confirmed` edge gains the address check. Nothing else changes.

`decided_by_adult_id` stays null on new rows, as the operator path already does (no one decides). No code reads `decided_by_*` (checked with `rg`); it stays for old rows.

**Why.** It mirrors the existing operator edge (`inviter_kind = 'operator'`) that 002 already ships, so the shape is proven.

**Other options.** Keep `awaiting_confirmation` as a 0-second step (accept then auto-confirm): rejected, two audit entries per accept (SC-004 wants one) and twice the notices.

## R5. Notices and audit: reuse, no new enum labels

**Decision.** No new `app.notice_kind` label and no new audit action. Each acceptance writes the entry and the notices that confirmation wrote before, with the accepter as actor:

| Invite | Audit action (one entry) | Notice to the accepter | Notice to the inviter's side |
|---|---|---|---|
| Guardian | `invite.confirmed` | `acceptance_confirmed`, audience `subject` | `acceptance_confirmed`, audience `guardian`, every active guardian except the accepter (the managing guardian included) |
| Org, admin role (adult inviter) | `admin_invite.confirmed` | `admin_acceptance_confirmed`, `subject` | `admin_acceptance_confirmed`, `admin`, every active admin except the accepter |
| Org, non-admin org-wide role | `admin_invite.confirmed` | `staff_confirmed` (scope `org`) | as above |
| Org, team role | `admin_invite.confirmed` | `staff_confirmed` (team, or none when archived) | as above |
| Operator first admin | `admin_invite.accepted_direct` (unchanged) | `admin_joined` (unchanged) | `admin_joined` (unchanged) |
| League | `league_invite.accepted` (unchanged) | none (unchanged) | none (unchanged) |

`possible_duplicate_child` moves from confirm to accept (US1 AS-6).

The wording that renders these kinds changes so that no sentence says confirm, waiting or approve (SC-003), and every new sentence also reads true for the old rows of the same kind (contracts §8).

**Why.**

- `audit.entry.action` has a check-constraint list (last rewritten in `20261213000077_77_fees_schema.sql`). Reusing actions avoids rewriting it.
- `staff.ts` builds a person's staff history from `staff.%` or `admin_invite.confirmed` (`apps/api/src/db/queries/staff.ts:551`). A new action would drop new staff from it.
- The org activity line for `admin_invite.confirmed` already says "Name joined as head coach of 5th Navy" (`packages/domain/src/orgActivity.ts:304`).
- `app.notice_purpose` sends any kind it doesn't list to `guardian_notices` (rule 5b). With no new kinds, nothing new can fall into that default.
- The action names the status the invite moves to (`confirmed` is the enum label), so its meaning stays exact. `before.status` tells new rows (`pending`) from old ones (`awaiting_confirmation`).

**Rule 5b: what branches on these kinds/actions today, and what each does with this choice** (live bodies and TS):

| Reader | Branches on | Effect of 025 |
|---|---|---|
| `app.notice_purpose(kind)` (57) | `staff_%`, `admin_%`, three org kinds, default guardian | Unchanged: every kind used is already mapped right |
| `app.notice_wordings(kind)` (72) | `staff_schedule_%` | Unchanged |
| `app.chat_push_wordings(purpose)` (72) | purpose | Unchanged |
| `app.record_consent_for` (72) | wording versions | Gains `push.staff_notices.invite_org.v2` (R11) |
| `app.notify` / `app.notify_admin` param allow-lists (66 / 52) | param keys | `notify_admin` gains `headTaken` (boolean) |
| API `notices.ts` `toItem` | kind sets + `confirmable` / `admin_confirmable` | Both flags and both confirm targets removed; the old kinds fall through to `admin_org` / `child` / `none` |
| `packages/contracts/src/push.ts` `STAFF_PUSH_BODIES` | `staff_*` kinds | `staff_invite_rejected` body reworded (it says "confirmed") |
| mobile `noticeText.ts` `noticeSentence`, `staffSentence`, `staffRoleAdminSentence` | every kind, exhaustive switch | New sentences (contracts §8) |
| mobile `openNotice.ts`, `home/activity/[noticeId].tsx`, `push/handlers.ts` | target type | confirm targets removed |
| `packages/domain/src/activity.ts` `activityLines` | `invite.*` | `invite.accepted`, `invite.confirmed` reworded |
| `packages/domain/src/orgActivity.ts` `staffSentence`, `orgActivitySentence` | `admin_invite.*` | `accepted`, `confirmed` reworded |
| `packages/domain/src/leagueActivity.ts` | `league_invite.*` | Unchanged |
| `apps/api/src/db/queries/admin.ts:700` | `admin_invite.confirmed` + `teamArchived` | Unchanged: new rows carry `teamArchived` too |
| `apps/api/src/db/queries/staff.ts:551` | `admin_invite.confirmed` | Unchanged (new rows join the history) |

**Other options.** New kinds `guardian_joined`, `staff_joined`: rejected. They add enum labels (an enums migration), contract lists, push bodies, consent purpose risk, and two kinds that mean the same thing as old ones.

## R6. FR-011: closing the acceptances that are waiting when this ships

**Decision.** Migration 80 defines `app.close_waiting_acceptances() returns int` (owner-only, no grants) and calls it once. It closes every invite whose **effective** status is `awaiting_confirmation` (an acceptance already past its 7 days reads `expired` and is left alone):

- `status = 'revoked'`, `close_reason = 'acceptance_closed'`; org invites also `closed_by_kind = 'operator'`. It passes the trigger through the narrow edge in R4.
- One audit entry per invite: guardian `invite.revoked` written straight into `audit.entry` with `actor_kind = 'system'` (`app.write_audit` always writes `adult`); org `admin_invite.revoked` through `app.write_org_audit(..., 'operator', null, ...)`. `before = {status: awaiting_confirmation}`, `after = {status: revoked, closeReason: acceptance_closed}`.
- Notices, reusing the kinds reject sent (R5): guardian `acceptance_rejected` to the accepter (`subject`) and to every active guardian (`guardian`); org `admin_acceptance_rejected` (admin role) or `staff_invite_rejected` (other roles) to the accepter, and `admin_acceptance_rejected` (`admin`) to the org's admins. The reworded sentences say the invite "was closed" and to send or ask for a new one.

The function stays in the database so pgTAP can plant a waiting row and prove the closure (110). Staging holds only test data (spec Assumptions); production has none.

**Why.** Revoked is an existing terminal state that every reader already treats as closed. A narrow trigger edge keeps the rule "every status change passes the trigger" (no `disable trigger` in a migration).

**Other options.**

- Disable the transition trigger for one statement: rejected, it routes around the state machine.
- Set `acceptance_expires_at = now()` so the rows read expired: rejected, `status` would stay `awaiting_confirmation` for ever and the notices would say expired.
- Approve them: rejected by the spec (they were accepted unchecked).

## R7. Email-only invites (FR-005, FR-006)

**Decision.**

- `app.create_invite`, `app.create_admin_invite`, `ops.create_admin_invite` and `ops.create_league_admin_invite` keep their signatures but refuse any `p_contact_kind` other than `email`: SM009 with detail `contact`.
- A `NOT VALID` check `contact_kind = 'email'` goes on the three contact tables, so new rows must be email while old phone rows stay readable.
- The `app.contact_kind` enum and its `phone` label stay (old rows).
- The contracts' `InviteContact` narrows to `{ kind: "email", value }`. The shape stays, so every caller that sends `{ kind: "email", ... }` (harness, tests, app) keeps working.
- A pending phone invite made before this change answers `no_email` at lookup and SM059 at accept and decline.

**Operator and league invites.** They do **not** always carry an email today: the operator CLI takes `--email` or `--phone` (`apps/api/src/operator/commands.ts:234-289`) and both `ops.*` functions accept a phone. Recommendation, taken: they get the same rule now. The CLI drops `--phone`, the `ops.*` functions refuse a phone, and accept and lookup check the address. **What breaks:** any operator or league invite still pending with a phone contact can no longer be accepted (staging only). The operator revokes it and sends a new one (`league:revoke-invite` exists; first-admin invites expire in 7 days or the operator makes another, since the "org has admins" guard only counts members). The owner's decision "no approval step for any invite kind; an invite is tied to an email address" covers these invites too, so US2 AS-7 is answered "yes, checked".

**Why keep the parameter.** Dropping `p_contact_kind` changes five SQL signatures, the CLI, the pgTAP helpers and the API test util, for no gain.

## R8. FR-010 at accept

**Decision.** `app.accept_admin_invite` does what `confirm_admin_acceptance` did, without asking anyone:

- **Retired role:** SM007, and lookup answers `invalid`, as today at accept (spec US2 AS-5: "as today"). SM036 stays for create.
- **Already holds it:** closes the invite as today (`already_admin` / `already_on_team`).
- **Team role, team or season archived (or team deleted, `team_id` null):** membership with no team, reusing an active one of that role if there is one. `no_team = true`.
- **Head place taken:** the invite is set `confirmed` first (so it stops counting in `app.head_slot_taken`), then if the slot is still taken the person becomes `assistant`, with `head_taken = true`. The audit's `after` holds `position` (the place given) and `requestedPosition` (head), as confirm did.
- **Limits:** the invite row is updated before the membership, guardianship or assignment is inserted, so each limit trigger sees one unit move from invite to holding (net zero), as confirm did.

The accepter is told in the accept response (`headTaken`, `noTeam`, contracts §4) and in the notice (`staff_confirmed` with `headTaken: true`, or without `teamName`). The admins are told in `admin_acceptance_confirmed`, whose params now describe the place actually given (from `app.team_notice_params`) plus `headTaken`.

## R9. Decline checks the address too (beyond the brief)

**Decision.** `app.decline_invite`, `app.decline_admin_invite` and `app.decline_league_invite` refuse a caller whose address doesn't match (SM058) and a phone invite (SM059).

**Why.** FR-004 says a wrong-address attempt must not close the invite. Today anyone holding the link can decline it, which closes it and tells the inviter it was declined. The accept screen will not show Decline in the wrong-address state, but the server must refuse too (FR-003 logic).

## R10. What is dropped, after checking every reader

| Dropped | Other readers found | Verdict |
|---|---|---|
| `app.get_acceptance`, `app.confirm_acceptance`, `app.reject_acceptance` | API `invites.ts` only; pgTAP 010, 020, 030, 031, 040, 051, 102 and the helper `tests.add_guardian` | Drop; tests change |
| `app.get_admin_acceptance`, `app.confirm_admin_acceptance(uuid, app.team_position)`, `app.reject_admin_acceptance` | API `admin.ts` only; many pgTAP files (contracts §11) | Drop |
| `app.admin_invite_awaiting_for_me(uuid)` | API `notices.ts` `admin_confirmable`; pgTAP 062 | Drop; 062 deleted |
| `app.my_guardian_confirmations(timestamptz)` | API `family.ts`; pgTAP 102 | Drop; `GET /v1/family/needs-you` stays (sign-ups) |
| Routes `GET/POST /v1/invites/:id/{acceptance,confirm,reject}`, `/v1/admin/invites/:id/{acceptance,confirm,reject}` | mobile confirm screens, harness, plans, API tests | Drop |
| Contracts `AcceptanceResponse`, `ConfirmResponse`, `AdminAcceptance`, `AdminConfirmRequest`, `NeedsYouConfirm`, the two confirm `NoticeTarget`s, `needsConfirmation` | mobile, API | Drop |
| Screens `kids/[childId]/confirm/[inviteId].tsx`, `admin/[orgId]/confirm/[inviteId].tsx` | openers in child profile, OrgPage, StaffPage, AdminsCard, GuardianList, manage nav, Home, notice detail, push handler | Delete and remove every opener |

**Kept:** the enum labels `awaiting_confirmation` and `rejected`, the old notice kinds, the `awaiting_confirmation` branch of `app.invite_effective_status`, and the `acceptance_expires_at` columns (old rows read through them). The limit triggers' `in ('pending','awaiting_confirmation')` stays harmless.

## R11. The staff-alerts ask after Accept is consent wording (constitution VII)

**Finding.** The prompt shown right after a staff Accept says "Want a heads-up when an admin confirms you?" (`apps/mobile/src/features/coach/wording.ts:50-60`, versions `push.staff_notices.invite.v3` and `push.staff_notices.invite_org.v1`). It must change (SC-003), and consent records the version of the words shown, so changed words need a new version.

**Decision.**

- A **team role** now shows the Teams-tab ask unchanged (`TEAMS_PROMPT`, version `push.staff_notices.v3`), which already covers schedule and chat pushes. No new version.
- An **org-wide role** gets new words under a new version, `push.staff_notices.invite_org.v2`. Title "Want alerts about your staff role?". Body "We'll tell you on this phone when an admin changes your role or removes you. Alerts never include names. You can turn them off in Account."
- `app.record_consent_for` (live body, 72) gains that version. It covers no schedule or chat pushes, like `.v1`, so `notice_wordings` and `chat_push_wordings` are unchanged.
- Contracts: `STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite_org.v2"`. `STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION` stays exported (history) but the app stops using it.

## R12. Rate limits and what a wrong address can learn

**Decision.** No change. Lookup, accept and decline already share `INVITE_LOOKUP_RULES` (10 a minute, 50 a day per caller, `apps/api/src/middleware/rate-limit.ts:25`). Tokens are 256-bit, so no one guesses a link. A person holding a forwarded link learns only the masked address (US1 AS-2), never the child's or inviter's name (FR-004). For org invites, the spec allows "nothing about the org beyond its name", but the lookup returns no name in the wrong-address state either (stricter).

## R13. Address comparison details

- Both sides go through `lower(btrim(...))`. The invite side is stored that way already (table checks). GoTrue stores emails lower-case, and we lower it again anyway.
- There is no alias folding (no Gmail dots, no `+tag`). "Same address" means the same string (spec edge case "two addresses": sign in with the invited one or get a new invite).
- An `auth.users` row with `email_confirmed_at` null never matches. Every test user today is confirmed: pgTAP `tests.make_user` sets it, and the harness and API tests sign in through `generateLink` + `verifyOtp`.

## R14. Test areas

`e2e/selection/areas.ts` needs:

- a line for `supabase/migrations/*_{79,80}_*.sql` → `area("guardian-invites", "admin", "staff", "notices", "home")`;
- the deleted route glob `${T}/kids/*/confirm/**` removed;
- the two CORE flow names (`us2-03-accept-confirm`, `admin-us2-02-accept-confirm`) kept until the phone repair pass renames them (they will fail until then; simulators are paused, so the PR check runs with `VERIFY_E2E=0` and is not green, as for 024).

`packages/contracts/src/errors.ts` changes, and that file is `shared`, so the PR check selects every flow anyway.
