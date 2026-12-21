# Data model: Accepting an invite takes effect at once (025)

No new table and no new column. Two new migrations (never edit an old one):

| File | What it holds | Order |
|---|---|---|
| `supabase/migrations/20261220000079_79_invite_accept_direct.sql` | constraints, helpers, new trigger bodies, new accept/lookup/decline/create bodies, `notify_admin` and `record_consent_for` re-created, old functions dropped | first |
| `supabase/migrations/20261220000080_80_close_waiting_acceptances.sql` | `app.close_waiting_acceptances()` and one call to it (FR-011) | after 79 (it needs 79's trigger edge and close reason) |

No enum label is added, so no `ALTER TYPE ... ADD VALUE` and no separate enums migration. Every `create or replace` below starts from the **live body** named in its row (read with `pg_get_functiondef` on a migrated database, or from the migration named). Only the marked lines change. A function whose result columns change is dropped and created again, and its `revoke`/`grant` lines are repeated.

---

## 1. Tables: constraint changes only

| Table | Change | Why |
|---|---|---|
| `app.guardian_invite` | `close_reason` check becomes `in ('already_guardian', 'acceptance_closed')` (drop `guardian_invite_close_reason_check`, add it again) | FR-011 closure |
| `app.admin_invite` | `admin_invite_close_reason_check` becomes `in ('already_admin', 'already_on_team', 'acceptance_closed')` | FR-011 closure |
| `app.guardian_invite_contact` | add `guardian_invite_contact_email_only check (contact_kind = 'email') not valid` | FR-005: new rows must be email; old phone rows stay |
| `app.admin_invite_contact` | add `admin_invite_contact_email_only check (contact_kind = 'email') not valid` | same |
| `app.league_invite_contact` | add `league_invite_contact_email_only check (contact_kind = 'email') not valid` | same |

The constraint name of the guardian `close_reason` check must be read from the catalog (`pg_constraint`) when writing 79. It was created inline in 04, so Postgres named it; the usual name is `guardian_invite_close_reason_check`.

**Columns: what each holds from now on (new rows):**

| Column | Guardian / org invite accepted by an adult |
|---|---|
| `status` | `pending` → `confirmed` in one step |
| `accepted_by_adult_id` | the accepter |
| `accepted_at` | `now()` (trigger) |
| `acceptance_expires_at` | null (trigger forces it) |
| `decided_by_adult_id` | null (trigger forces it; no one decides) |
| `decided_at` | `now()` (trigger), equal to `accepted_at` |
| `close_reason` | null; `acceptance_closed` only on the rows migration 80 closes |

`guardianship.source_invite_id`, `membership.source_invite_id` and `team_assignment.source_invite_id` point at the invite, as at confirmation today.

**Personal data (constitution II).** No new field. The contact value (an email) already exists, with the purpose "who the invite is for". It is now also used to check who accepts. The masked form (§4.2) is derived, never stored, and shown only to the holder of a link whose sign-in address doesn't match. Sensitivity is unchanged: contact rows stay readable only through their existing policies and definer functions.

## 2. State machine (new trigger bodies)

`app.enforce_invite_transition()` (live body `09`), `app.enforce_admin_invite_transition()` (live body `49:30-125`) and `app.enforce_league_invite_transition()` (live body `59:164-199`) are re-created.

```text
            accept (address matches)              decline (address matches)
pending ─────────────────────────────▶ confirmed   pending ─────────────▶ declined
pending ──revoke / already holds it──▶ revoked     pending ──(lazy, 7 days)──▶ expired
awaiting_confirmation ──close_waiting_acceptances() only──▶ revoked (close_reason acceptance_closed)
(no edge enters awaiting_confirmation or rejected any more)
```

**`pending → confirmed`** (guardian and org; every `inviter_kind`). It raises, in this order:

1. `v_eff <> 'pending'` or `new.accepted_by_adult_id is null` → SM007.
2. Org only: role retired → SM007.
3. `new.accepted_by_adult_id = old.invited_by_adult_id` → SM010.
4. `app.invite_address_state(<contact kind>, <contact value>, new.accepted_by_adult_id)`: `no_email` → SM059, `wrong_address` → SM058. The contact comes from `app.guardian_invite_contact` / `app.admin_invite_contact` by `invite_id = old.id`; a missing contact row reads as `no_email`.
5. Already holds what the invite grants → SM007 (guardian: an active guardianship of `old.child_id`; org: as `v_already` in 49).

Then it sets `new.accepted_at := now()`, `new.decided_at := now()`, `new.decided_by_adult_id := null`, `new.acceptance_expires_at := null`, `new.updated_at := now()`.

The operator branch of the org trigger merges into this one. An operator invite is checked the same way (R7).

**League `pending → confirmed`:** step 4 is added (contact from `app.league_invite_contact`). The rest is unchanged.

**`awaiting_confirmation → revoked`** (guardian and org) is allowed only when `new.close_reason = 'acceptance_closed'` and `new.closed_by_adult_id is null`. It needs `v_eff = 'awaiting_confirmation'`. It stamps `closed_at := coalesce(new.closed_at, now())`. It is reachable only from `app.close_waiting_acceptances()`.

**Removed edges:** `pending → awaiting_confirmation`, `awaiting_confirmation → confirmed`, `awaiting_confirmation → rejected`. Anything not listed raises SM007, as today. The `pending → declined` and `pending → revoked` branches are unchanged.

## 3. Limits: net zero, unchanged triggers

`app.enforce_guardian_limit`, `app.enforce_admin_limit` and `app.enforce_team_staff_limit` are **not** changed. Each accept function updates the invite to `confirmed` **before** it inserts the guardianship, membership or assignment, as `confirm_*` did. The invite then stops counting as open, and the new holding counts in its place, so the count does not move. `app.head_slot_taken` (counts pending head invites) is called **after** that update, so the invite does not block its own head place.

## 4. Functions

### 4.1 New helpers (internal: `revoke all ... from public, anon, authenticated, service_role, api_service`; no grant)

```sql
-- 'match' | 'wrong_address' | 'no_email'. p_adult is app.adult.id (= auth.users.id).
create function app.invite_address_state(p_kind app.contact_kind, p_value text, p_adult uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_kind is distinct from 'email'::app.contact_kind or p_value is null then 'no_email'
    when exists (select 1 from auth.users u
                  where u.id = p_adult and u.email_confirmed_at is not null
                    and lower(btrim(u.email::text)) = lower(btrim(p_value))) then 'match'
    else 'wrong_address'
  end
$$;

-- First character of the local part, three U+2022 bullets, '@', the whole domain. Never stored.
create function app.mask_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select left(split_part(lower(btrim(p_email)), '@', 1), 1) || repeat(chr(8226), 3) || '@'
         || split_part(lower(btrim(p_email)), '@', 2)
$$;
```

### 4.2 Re-created invitee functions (granted to `authenticated` only, as today)

Signatures are verbatim in `contracts/api.md` §1. What changes in each body:

| Function | Live body | Change |
|---|---|---|
| `app.lookup_invite(bytea)` | `11` | Drop and create: new column `masked_email text`; new states `no_email`, `wrong_address` (order in contracts §1) |
| `app.accept_invite(bytea)` | `11` | Drop and create: returns `table(state text, child_id uuid)`. The address check comes first. Then the `pending → confirmed` update, the guardianship insert, the `invite.confirmed` audit (actor = subject = accepter), the `acceptance_confirmed` notices and the `possible_duplicate_child` check moved from `confirm_acceptance` |
| `app.decline_invite(bytea)` | `11` | Address check (SM058/SM059) before the update |
| `app.lookup_admin_invite(bytea)` | `57:106` | Drop and create: column `needs_confirmation` removed, `masked_email text` added, new states |
| `app.accept_admin_invite(bytea)` | `52:172-253` | Drop and create: returns `table(state text, team_id uuid, "position" app.team_position, position_label text, head_taken boolean, no_team boolean)`. Adult and operator paths merge. Confirm's role, team and head logic moves here (R8) |
| `app.decline_admin_invite(bytea)` | `45:309` | Address check before the update |
| `app.lookup_league_invite(bytea)` | `60:444` | Drop and create: `masked_email text` added, new states |
| `app.accept_league_invite(bytea)` | `60:469` | Address check after the pending and retired checks; return type unchanged (`text`) |
| `app.decline_league_invite(bytea)` | `60:508` | Address check |

### 4.3 Re-created creators (refuse phone)

| Function | Live body | Change |
|---|---|---|
| `app.create_invite(uuid, text, app.relationship, app.contact_kind, text, bytea)` | `11` | `p_contact_kind <> 'email'` → `raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact'` |
| `app.create_admin_invite(uuid, uuid, text, app.contact_kind, text, bytea, text, uuid, app.team_position)` | `49:126-210` | same |
| `ops.create_admin_invite(uuid, text, app.contact_kind, text, bytea)` | `49:212-245` | same |
| `ops.create_league_admin_invite(uuid, text, app.contact_kind, text, bytea)` | `60:347-377` | same |

`app.valid_contact` stays (it still validates the email form).

### 4.4 Re-created plumbing

| Function | Live body | Change |
|---|---|---|
| `app.notify_admin(uuid, app.notice_kind, app.notice_audience, uuid, uuid, bigint, jsonb)` | `52:281-316` | Allow-list gains `headTaken` (must be JSON boolean `true` when present) |
| `app.record_consent_for(uuid, app.consent_purpose, boolean, text)` | `72:1193` | `staff_notices` list gains `push.staff_notices.invite_org.v2` |

### 4.5 Dropped (with their grants)

```sql
drop function app.get_acceptance(uuid);
drop function app.confirm_acceptance(uuid);
drop function app.reject_acceptance(uuid);
drop function app.get_admin_acceptance(uuid);
drop function app.confirm_admin_acceptance(uuid, app.team_position);
drop function app.reject_admin_acceptance(uuid);
drop function app.admin_invite_awaiting_for_me(uuid);
drop function app.my_guardian_confirmations(timestamptz);
```

Every other reader was checked first (research R10).

## 5. The accept bodies, step by step

### 5.1 `app.accept_invite(p_token_hash)`

1. `v_actor := app.require_actor()`. Find the invite by `token_hash` (none → SM007). Lock the child row, then the invite row (as today).
2. Not effectively pending → SM007. Inviter = actor → SM010.
3. `app.invite_address_state` on the contact: `no_email` → SM059; `wrong_address` → SM058. **Nothing has been written yet**, so the invite stays pending and unused (FR-004).
4. Already an active guardian → close as today (`revoked`, `already_guardian`, audit `invite.closed_already_guardian`), return `('already_guardian', null)`.
5. `update app.guardian_invite set status = 'confirmed', accepted_by_adult_id = v_actor where id = v.id;`
6. `insert into app.guardianship (child_id, adult_id, relationship, source_invite_id, started_at) values (v.child_id, v_actor, v.relationship, v.id, clock_timestamp()) returning id into v_gship;`
7. `v_audit := app.write_audit('invite.confirmed', p_child => v.child_id, p_invite => v.id, p_guardianship => v_gship, p_subject => v_actor, p_before => {status: pending}, p_after => {status: confirmed, relationship: v.relationship, role: guardian}, p_actor => v_actor)`. This is the one audit entry (FR-009, SC-004).
8. `v_params := {actorName: display_name(v_actor), subjectName: display_name(v_actor), relationship, childFirstName}`. Then `app.notify(v_actor, 'acceptance_confirmed', 'subject', ...)` and `app.notify_guardians(v.child_id, 'acceptance_confirmed', 'guardian', array[v_actor], ...)`. The managing guardian is included in the second call (FR-008).
9. The possible-duplicate check exactly as in `confirm_acceptance`, with `v_actor` in place of `v.accepted_by_adult_id`.
10. Return `('guardian', v.child_id)`.

### 5.2 `app.accept_admin_invite(p_token_hash)`

1. As today up to the own-invite check (lock org, then invite; pending → else SM007; inviter = actor → SM010).
2. Address check (SM059 / SM058) on `app.admin_invite_contact`.
3. Role retired → SM007.
4. Already holds it → close as today, return `('already_on_team' | 'already_admin', null, null, null, false, false)`.
5. **Operator invite** (`inviter_kind = 'operator'`): unchanged path (`confirmed`, membership, `admin_invite.accepted_direct`, `admin_joined` both ways), return `('admin', null, null, null, false, false)`.
6. **Adult invite, org-scoped role:** same writes as `confirm_admin_acceptance`'s org branch, with `v_actor` in place of the confirming admin and of `v.accepted_by_adult_id`:
   - `update ... set status = 'confirmed', accepted_by_adult_id = v_actor`;
   - insert the membership;
   - `write_org_audit('admin_invite.confirmed', 'adult', v_actor, array[org], p_subject => v_actor, p_membership, p_invite, before {status: pending}, after {status: confirmed} || invite_snapshot(v) || {teamArchived: false, membershipReused: false, assignmentId: null})`;
   - subject notice: `admin_acceptance_confirmed` for an admin role, else `staff_confirmed` (scope `org`, `needsMfa`), params as in 52 with `actorName = display_name(v_actor)`;
   - `notify_org_admins(org, 'admin_acceptance_confirmed', 'admin', array[v_actor], v.id, v_audit, {actorName, subjectName: display_name(v_actor)} || invite_notice_params(v))`.

   Return `(case when app.role_is_admin(v.role) then 'admin' else 'staff' end, null, null, null, false, false)`.
7. **Adult invite, team role:** `confirm_admin_acceptance`'s team branch, with these differences:
   - no `p_position` argument;
   - the update to `confirmed` comes first;
   - `v_usable` as there;
   - reuse or insert the membership;
   - if usable: `already_on_team` raises SM037 as there (it cannot happen after step 4, and stays as a guard). Then, when `v.position = 'head'` and `app.head_slot_taken(t.id, v.role)`, set `v_position := 'assistant'` and `v_head_taken := true`. Insert the assignment with `created_by_adult_id = updated_by_adult_id = v_actor`;
   - audit `admin_invite.confirmed`, `after` exactly as there (`requestedPosition` when the place changed, `teamArchived`, `membershipReused`, `assignmentId`);
   - subject notice `staff_confirmed` with params `{actorName, orgName} || team_notice_params(...) || (case when v_head_taken then {headTaken: true} else {} end)`;
   - admins: `notify_org_admins(org, 'admin_acceptance_confirmed', 'admin', array[v_actor], v.id, v_audit, {actorName, subjectName} || team_notice_params(v.role, case when v_usable then t.id end, v_position, v_usable) || headTaken as above)`.

   Return `('staff', case when v_usable then t.id end, case when v_usable then v_position end, case when v_usable then app.position_label(v.role, v_position) end, v_head_taken, not v_usable)`.

## 6. Migration 80: `app.close_waiting_acceptances()`

```sql
create function app.close_waiting_acceptances() returns int
language plpgsql security definer set search_path = '' as $$ ... $$;
revoke all on function app.close_waiting_acceptances() from public, anon, authenticated, service_role, api_service;
select app.close_waiting_acceptances();
```

The body handles each row of each table in `id` order, where `app.invite_effective_status(status, expires_at, acceptance_expires_at, now()) = 'awaiting_confirmation'`. It returns how many rows it closed.

**Guardian row `v`:**

1. `update app.guardian_invite set status = 'revoked', close_reason = 'acceptance_closed' where id = v.id;`
2. `insert into audit.entry (actor_kind, action, child_id, subject_adult_id, invite_id, before, after) values ('system', 'invite.revoked', v.child_id, v.accepted_by_adult_id, v.id, '{"status":"awaiting_confirmation"}', '{"status":"revoked","closeReason":"acceptance_closed"}') returning id into v_audit;`
3. `v_params := {subjectName: v.invitee_name, childFirstName: <child first name>}`.
4. `app.notify(v.accepted_by_adult_id, 'acceptance_rejected', 'subject', v.child_id, v.id, v_audit, v_params)`.
5. `app.notify_guardians(v.child_id, 'acceptance_rejected', 'guardian', array[v.accepted_by_adult_id], v.id, v_audit, v_params)`.

**Org row `v`:**

1. `update app.admin_invite set status = 'revoked', close_reason = 'acceptance_closed', closed_by_kind = 'operator' where id = v.id;`
2. `v_audit := app.write_org_audit('admin_invite.revoked', 'operator', null, array[v.organization_id], p_subject => v.accepted_by_adult_id, p_invite => v.id, p_before => {status: awaiting_confirmation}, p_after => {status: revoked, closeReason: acceptance_closed} || app.invite_snapshot(v))`.
3. `v_params := {subjectName: v.invitee_name, actorKind: 'operator'} || app.invite_notice_params(v)`.
4. To the accepter: an admin role gets `app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', v.organization_id, v.id, v_audit, v_params)`. Any other role gets `app.notify_staff(v.accepted_by_adult_id, 'staff_invite_rejected', v.organization_id, null, v_audit, {orgName, roleLabel, position, isAdminRole})`, with the same params `reject_admin_acceptance` sent.
5. `app.notify_org_admins(v.organization_id, 'admin_acceptance_rejected', 'admin', array[v.accepted_by_adult_id], v.id, v_audit, v_params)`.

League invites never had a waiting state; nothing to close.

**Compat and data.**

- Staging has only test data (spec). Local databases are reset by `scripts/verify`. No real user is affected.
- The pushes queued by the closure go out on staging through the normal dispatcher with the constant body ("You have a new update.", or the reworded `staff_invite_rejected` body). Consent is checked at dispatch as for any notice (VII).
- The migration takes row locks on the closed invites only. Its run time is **unmeasured**, but staging holds a handful of rows.
- Rollback: none. Revoked is terminal. A wrong closure is undone by sending a new invite (FR-011 says to).

## 7. Audit entries per acceptance (SC-004)

| Path | Entries | Action |
|---|---|---|
| Guardian accept | 1 | `invite.confirmed` |
| Org accept (adult inviter) | 1 | `admin_invite.confirmed` |
| Operator first-admin accept | 1 | `admin_invite.accepted_direct` |
| League accept | 1 | `league_invite.accepted` |
| Already holds it (any) | 1 | `*.closed_already_*` (not an acceptance) |
| Wrong address, no email | 0 | nothing written (the transaction raises) |
| Closure by migration 80 | 1 per invite | `invite.revoked` / `admin_invite.revoked` |

## 8. RLS and readers (constitution I, plan rule 5c)

No policy changes, and no new kind of reader for any table. The accepter reads nothing new under RLS: the accept and lookup functions are security definer and return only the columns listed in contracts §1. After accept, the accepter reads the child, the org or the team through the existing policies, because they now hold the guardianship, membership or assignment.
