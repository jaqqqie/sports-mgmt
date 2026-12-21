# Implementation Plan: Accepting an invite takes effect at once

**Branch**: `025-invite-accept-no-approval` | **Date**: 2026-12-20 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/025-invite-accept-no-approval/spec.md` (approved 2026-12-20)

**Spike S1, measured 2026-12-20 on the local sign-in service (after the plan was drafted):**

- With "Confirm email" **off** (what `main` runs locally today): a password sign-up for an address nobody proved gets a session at once, and the address is marked as proven. **The address check would be beatable.**
- With "Confirm email" **on** (hosted staging today, and local once 024 / PR #50 merges): the same sign-up gets no session, a password sign-in is refused ("Email not confirmed"), and a password set this way stops working once the real owner signs in by link. Anonymous sign-in is off. **The check holds.**

So this feature depends on 024: it is built on top of PR #50 (merge that first, or stack on it), and it adds an integration test that a password sign-up for an invited address gets no session. The hosted check from 024 (`scripts/staging/check-auth-email.mjs`) already fails when a hosted project has "Confirm email" off; that check is now also what keeps invites safe. No simulator or provider was used.

## Summary

Today an invited guardian or staff member accepts, then someone else confirms. That confirm step was the only thing stopping a forwarded link from giving a stranger access. This plan moves the guard to the moment of accepting:

- Every invite is for one email address.
- Only a person signed in with that address can open, accept or decline it. The database checks this; the screen only reports it.
- Accepting grants the guardianship, the role or the team place in the same transaction, with one audit entry and the notices that confirmation used to send.
- The confirm and reject screens, routes and functions go. So do the waiting states and the "Needs you" and "To do" rows for confirming.
- Acceptances still waiting when this ships are closed, and both sides are told.

Decisions with reasons are in [research.md](research.md), the database changes in [data-model.md](data-model.md), and every interface the lanes share in [contracts/api.md](contracts/api.md). The lasting rule gets [ADR 0025](../../docs/adr/0025-invites-bound-to-sign-in-email.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (Node 22, Expo SDK 58 / RN 0.88), SQL (Postgres via Supabase CLI 3.4). No change.

**Primary Dependencies**: Hono 4, zod, Expo Router, TanStack Query, Supabase Auth (GoTrue). No new dependency.

**Storage**: Supabase Postgres. Two new migrations (79, 80); no new table or column.

**Testing**: pgTAP, Vitest (API unit and integration, contracts, domain), jest-expo (mobile screens, stack simulation). Maestro flows are **not** run (simulators paused); they are listed for one repair pass.

**Target Platform**: iOS (TestFlight build from staging), Android later.

**Project Type**: mobile app + API + database (monorepo, unchanged layout).

**Performance Goals**: none new. Accept does one more indexed read (`auth.users` by id) and one contact-row read.

**Constraints**:

- Constitution I, II, IV, V, VII and XI (check below).
- No new notice kinds, so `app.notice_purpose` can't misroute one.
- Old notices and activity rows must stay readable.

**Scale/Scope**:

- Database: 4 invitee function families, 3 triggers, 4 creators and 2 plumbing functions re-created; 8 functions dropped.
- API: 6 routes removed, 9 changed.
- Mobile: 2 screens deleted, 2 reworked, 3 forms changed, about 15 wording and row files changed.
- Tests: about 25 pgTAP files, 20 API integration files and 25 mobile tests touched; about 22 phone flows will need repair.

## Constitution Check

*Gate before research; re-checked after design (same result).*

| Principle | How this plan meets it | Result |
|---|---|---|
| **I Tenant isolation** | No policy changes. The accept, lookup and decline functions are security definer and return only the columns in contracts §1. The new helpers have no client grant. The accepter reads the child or org afterwards through existing policies, because they now hold the guardianship or membership. The isolation matrices (030, 031, 038, 076) are re-run with the seeds kept "no access" for `fay` and `mia` (contracts §11). | Pass |
| **II Data minimization** | No new field. The invite email is now also used to check who accepts (data-model §1). A wrong-address viewer sees only the mask, computed in the database. The full address never leaves it. No one sees another adult's sign-in email any more: the confirm screens that showed it are deleted (001 FR-020's exception ends). No personal data in logs: no new log lines, and the API logs no bodies. | Pass, stricter than before |
| **IV Append-only audit** | Each acceptance writes exactly one entry naming who accepted, which invite and what was granted (data-model §7, SC-004). The FR-011 closure writes one entry per closed invite. No audit row is changed. The action list constraint is untouched (actions reused). | Pass |
| **V Guardians** | Adding a guardian stays a short flow from the child's profile, accepted on the invitee's own login, and the login must now be the invited address. Every added guardian gets equal access at once. The other guardians, the managing one included, are notified of the add (`acceptance_confirmed`, audience `guardian`). Removal is unchanged and is the undo (FR-012). Only the managing guardian invites (unchanged). | Pass. No amendment: V never required a confirmation step |
| **VII Consent is data** | The staff-alerts ask after Accept had words about confirmation. A team role now shows the existing Teams-tab words and records their existing version (`push.staff_notices.v3`). An org-wide role gets new words under a new version (`push.staff_notices.invite_org.v2`), added to `app.record_consent_for` (research R11). Consent is still checked at dispatch. | Pass |
| **IX No child data to third parties** | No new outbound call. The share message carries no child data beyond today's (none). | Pass |
| **XI Accessibility** | Three new accept views (wrong address, no email, joined) and changed forms. Each has a focus target (contracts §9). Stage 4 adds `expectAccessible` tests in light and dark. The VoiceOver pass and the largest-text check on an iPhone SE go to the release list, because simulators are paused (release row 38). | Pass in tests; device pass deferred (recorded) |
| **XIII Mobile-first** | Every changed task is on the phone; nothing moves to a portal. | Pass |
| Admin authentication (constraint) | Unchanged: an admin role still sets up and passes the second step before any Admin screen (Manage's gate after accept). Sending an invite still needs it (slice 6c removes that later). | Pass |
| III, VI, VIII, X, XII | Not touched. | n/a |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/025-invite-accept-no-approval/
├── spec.md
├── plan.md              # this file
├── research.md          # decisions R1–R14
├── data-model.md        # migrations 79 and 80
├── contracts/api.md     # functions, errors, routes, schemas, notices, wording, screens, test map
├── quickstart.md        # spike S1 and the checks to run
├── checklists/
└── tasks.md             # next stage
docs/adr/0025-invites-bound-to-sign-in-email.md   # Proposed
```

### Source code touched

```text
supabase/migrations/20261220000079_79_invite_accept_direct.sql        (new)
supabase/migrations/20261220000080_80_close_waiting_acceptances.sql   (new)
supabase/tests/database/00001_helpers.sql, 010…102 (see contracts §11), 109_*.sql, 110_*.sql (new), 062 (deleted)
packages/contracts/src/{errors.ts,push.ts}, src/api/{invites,admin,common,staff,family,notices,push-registrations}.ts
packages/domain/src/{activity,orgActivity}.ts
apps/api/src/routes/{invites,admin-invites,admin}.ts
apps/api/src/db/{errors.ts,queries/{invites,admin,leagues,notices,family,children,staff,invite-rows}.ts}
apps/api/src/operator/commands.ts
apps/mobile/src/app/invite/accept.tsx, app/admin-invite/accept.tsx
apps/mobile/src/app/(tabs)/kids/[childId]/{invite,index,hand-off}.tsx, (tabs)/kids/[childId]/confirm/ (deleted)
apps/mobile/src/app/(tabs)/admin/[orgId]/invite.tsx, (tabs)/admin/[orgId]/confirm/ (deleted)
apps/mobile/src/app/(tabs)/home/activity/[noticeId].tsx
apps/mobile/src/features/{staff,admin,guardians,manage,home,notices,coach}/…, push/handlers.ts, api/{client,keys}.ts
e2e/runner/{harness,seed-demo,plans-001,plans-002,plans-006,plans-007}.ts, e2e/selection/areas.ts
docs: specs 001/002/006/007/016/020 amendments, docs/release-blockers.md, docs/demo-data.md, specs/002-org-admin-mfa/quickstart.md
```

**Structure decision:** unchanged monorepo layout (ADR 0001, 0006). Nothing new is created outside the paths above.

## Key decisions (details in research.md)

1. **The guard moves to accept, inside the database** (R1). The same helper runs in lookup, accept, decline and the transition triggers. There is no API-only check.
2. **Every invite kind gets it, operator and league included** (R7). They could carry a phone before, so the CLI loses `--phone`.
3. **No new notice kind or audit action** (R5). Acceptance writes `invite.confirmed` / `admin_invite.confirmed` and sends the `*_confirmed` notices that confirmation sent. The sentences change so that none says confirm, waiting or approve, and old rows still read true.
4. **Waiting acceptances are closed as `revoked` with `close_reason = 'acceptance_closed'`** (R6). This goes through one narrow trigger edge, not by switching the trigger off. The notices reuse the `*_rejected` kinds with "was closed" wording.
5. **Decline checks the address too** (R9), so a forwarded link can't be used to close an invite.
6. **FR-010 decided at accept** (R8): head taken → assistant (`headTaken`); archived team → no team (`noTeam`); retired → refused (SM007).
7. **Consent wording for the staff-alerts ask changes version** (R11).
8. **Kept for history:** the enum labels `awaiting_confirmation` and `rejected`, the old notice kinds, and the acceptance-expiry columns (R10).

## Lanes and sequencing

Order:

1. **Lane 0** (contracts package). Small and quick. It goes first because it is the compile-time interface for lanes B, C and D.
2. **Lane A** (database) starts at the same time as lane 0; it needs nothing from it.
3. Once lane 0 has landed, **lanes B, C and D** run in parallel.
4. **Lane E** (docs) can run at any time.
5. The integration point is one `scripts/verify --quick` with the stack up, after A and B, then `VERIFY_E2E=0 scripts/verify` (not green, flows paused).

Stage 4 (tests first) follows the same split. Each lane writes its failing tests against contracts §1 to §9 before its code.

| Lane | Owns (by file boundary) | Needs before it can finish | Shared interface it must match |
|---|---|---|---|
| **0 Contracts** | `packages/contracts/src/**`, `packages/contracts/test/**` | nothing | contracts §2, §4, §8.3, §8.4 verbatim |
| **A Database** | `supabase/migrations/*_79_*`, `*_80_*`, `supabase/tests/database/**` | nothing | contracts §1 (signatures, states, raise order), data-model §2–§7, error codes §2 |
| **B API** | `apps/api/src/**` (routes, queries, `db/errors.ts`, operator CLI), `apps/api/test/**` | lane 0 to compile; lane A to run integration tests | contracts §1 (calls), §3, §5, §6, §9.6, §10 |
| **C Mobile + domain wording** | `apps/mobile/src/**`, `apps/mobile/test/**`, `packages/domain/src/{activity,orgActivity}.ts`, `packages/domain/test/**` | lane 0 to compile (uses the fake API, no server) | contracts §4, §7, §8, §9 |
| **D e2e code** | `e2e/runner/**`, `e2e/selection/areas.ts`, `e2e/test/**` (no flow YAML) | lanes 0, A and B to run `seed:demo` | contracts §3, §4, §11 "e2e" |
| **E Docs** | spec amendments (below), `docs/release-blockers.md`, `docs/demo-data.md`, `specs/002-org-admin-mfa/quickstart.md`, ADR 0025 status after approval | nothing | this plan, contracts §11 phone-flow list |

Inside lane A, the order is fixed: migration 79 (constraints, helpers, then trigger bodies, then functions, then drops), then 80. The pgTAP fixture changes (`00001_helpers.sql`) come before the test files that use them.

Inside lane C, the order is: wording modules and `noticeText` first (pure functions, quick tests), then forms, then the accept screens, then the deletions and openers.

**Split lane C if the load calls for it.** C1: accept screens, forms, wording, `features/coach`. C2: deletions and openers (notices, Home, Manage, Guardian list, Admins card, Staff page, child profile). Their only shared file is `features/staff/wording.ts`: C1 owns it, and C2 only deletes `CONFIRM` from it after C1 lands.

## Spec amendments (lane E; each says "Changed by 025 (2026-12-20)")

| Spec | Requirement IDs to amend |
|---|---|
| `specs/001-family-profiles/spec.md` | FR-015 (email only), FR-018 (replaced: accept grants access; address checked by the app), FR-020 (the email exception removed), US2 Independent Test, US2 AS-3, AS-4 (removed), AS-6 (drop the 7-day acceptance expiry sentence), SC-002 (drop "confirm from the push notice"), navigation table row "Confirm acceptance" (removed), edge case "Same child created twice" ("after confirmed" → "after accept") |
| `specs/002-org-admin-mfa/spec.md` | FR-011 ("pending or awaiting-confirmation" → "pending"), FR-012 (drop "confirm or reject acceptances"), FR-013 (email only), FR-016 (replaced), FR-024 (sign-in emails never shown), US2 Independent Test, US2 AS-1 (email only), AS-2, AS-4 (acceptance expiry), AS-8 (drop "confirm"), navigation row "Confirm admin acceptance" (removed) |
| `specs/006-staff-roles/spec.md` | FR-006 ("accepted or confirmed" → "accepted"), FR-013, FR-014 (decided at accept, no override), US1 narrative (phone number → email), US1 AS-6 and AS-7, edge cases "Team archived or deleted while a coach invite to it is pending" and "Inviting someone already on staff" (now bound to the email) |
| `specs/007-office-staff/spec.md` | US1 narrative and AS-2 (email only), AS-5, FR-006, FR-008 ("Confirmation" → "Accepting"), FR-016 ("confirmed" → "joined"), SC-002 ("A confirmed registrar" → "A registrar who accepted") |
| `specs/016-needs-you/spec.md` | FR-002 (sign-ups only), FR-007 (acceptance wording removed), US1 AS-1, AS-2, edge case "Who sees an acceptance", Key Entities "Needs-you item", the navigation row "Confirm new guardian" |
| `specs/020-manage-root/spec.md` | US1 AS-3(b) (the "Confirm <name>" rows removed), SC-001 ("and every invite to confirm" removed), Assumptions AS-3 |
| `docs/release-blockers.md` | row 31 (b): mark "no longer applies (025: no acceptance waits)"; add row 39 for 025 (38 is 024) (below) |

**Release row 39 (lane E writes it; 38 is 024):**

- (a) The phone flows in contracts §11, repaired and run on the iPhone 15 and SE, the CORE pair renamed.
- (b) The VoiceOver pass and the largest-text SE check of the three new accept views and the changed forms.
- (c) Spike S1's result, and if needed the auth fix (risk K1).
- (d) Owner check of the staging Auth "Confirm email" setting (Q1).

## Risks

| # | Risk | What we do |
|---|---|---|
| **K1** | **GoTrue may give a session to a password sign-up for an address nobody proved** (local `enable_confirmations: false`). Someone with a forwarded link could then sign up as the invited address, if it has no account yet, and accept. It defeats FR-003 for new addresses. **Measured 2026-12-20: true with "Confirm email" off, false with it on (see the top of this plan).** **Fixed 2026-12-20 (migration 81):** the trigger `clear_unproven_password` on `auth.users` (function `app.clear_unproven_password`) empties the stored password in the update that first sets `email_confirmed_at`, so a password a stranger set before the owner proved the address never works. Measured before the fix: the owner using the code (or the app link) from the stranger's own unrequested sign-up email kept the stranger's password valid; after it, all three owner paths (own requested code, the unrequested code, the unrequested email's app link) refuse the stranger's password, and the owner can still sign in by code. Pinned by the S1 tests in `invite-accept-direct.test.ts` and pgTAP 111. | Spike S1 first in the tasks stage (quickstart §2, about 10 minutes with Docker). If confirmed, pick a fix (research R2) before real users. It is release row 38(c), and ADR 0025 names it. Staging today has only test data. |
| K2 | The pgTAP seed changes (fixture addresses, `fay`/`mia` left pending) ripple into the isolation matrices and many counts. | Keep both personas "no access" so the matrices' meaning holds. Lane A runs the full pgTAP suite before handing over. |
| K3 | Phone flows can't run, so the PR check can't be green (`VERIFY_E2E=0`), as for the paused-simulator slices before. Navigation mistakes in the accept landing would show only on a device. | Stack-simulation tests for each landing (contracts §9.3); flows to row 38(a); the owner tests in TestFlight. |
| K4 | `NoticeParams` is strict. If lane A sends `headTaken` before lane 0 adds it, the whole notices list fails to parse in the app. | Lane 0 lands first. A contracts test parses a sample `staff_confirmed` with `headTaken: true`. |
| K5 | `signOut`'s `before` hook may clear storage after the pending invite is saved ("Sign out and use another email"). | Lane C checks `auth/session.tsx` and covers it with a screen test. If it can't be made safe quickly, ship the view without that button: the text alone meets the spec. |
| K6 | Migration 80's pushes reach staging phones with a generic body. | Accepted: test data only, and the body carries no names. |
| K7 | An invitee whose provider rewrites addresses (Gmail dots, `+tags`) fails the exact match. | Accepted (spec: sign in with the invited address or get a new invite); the wrong-address view says so. |

Nothing in this plan relies on a measured time or limit. The migration's run time is **unmeasured** but trivial on staging's handful of rows.

## Owner questions

- **Q1.** In the hosted staging project's Supabase dashboard (Authentication → Providers → Email), is **Confirm email** on or off? It tells us whether risk K1 applies to staging as well as to local.

Everything else is decided in research.md on the owner's 2026-12-19/20 decisions.

## Complexity Tracking

None. No constitution violation.
