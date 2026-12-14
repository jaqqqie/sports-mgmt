# 0007. Audit logging

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- Constitution IV:
  - Every change to eligibility, weight, play counts, money, roles and guardianship writes an audit entry (who, when, what, before and after).
  - Every view of a document is logged.
  - No application role can change or delete audit entries.
  - Sideline data is stored as events.
- FR-026 and FR-027:
  - Each guardian or child event, plus profile creation, writes an append-only entry.
  - Guardians see the child's activity in plain language.
  - Date-of-birth values never appear in activity text.
- SC-005: exactly one audit entry per event.
- Constitution II: sensitive values live in separate tables.

## Decision

- **Two tables in schema `audit`**:
  - `audit.entry`: `id` identity, `occurred_at`, `txid`, `request_id`, `actor_kind`, `actor_adult_id`, `actor_display_name` (a snapshot), `action`, and subject ids (`child_id`, `subject_adult_id`, `guardianship_id`, `invite_id`). Its `before` and `after` JSONB hold **only guardian-visible fields**.
  - `audit.entry_sensitive (entry_id, before, after)`: sensitive values such as date of birth, phone and an invitee's intended contact. **No application role can read it in this slice.** A later admin, legal or export feature will name who may.
- **One entry per domain event.** The command function performing the event writes it, in the same transaction. Generic per-row triggers are not used, so multi-row events such as a handoff still give one entry.
- **Coverage is enforced.** A deferred constraint trigger on every covered table fails any transaction that changes such a table without writing an audit entry (`txid_current()` match).
- **Append-only, enforced three ways**:
  1. UPDATE, DELETE and TRUNCATE are revoked from `public`, `anon`, `authenticated`, `service_role` and `api_service`.
  2. `BEFORE UPDATE OR DELETE` row triggers and a `BEFORE TRUNCATE` statement trigger raise errors. These also stop the owner, short of the owner deliberately disabling triggers.
  3. Audit tables have no foreign keys to mutable tables, so cascades can never try to update them.
- **Reading**: guardians read `audit.entry` rows for their active children through RLS. The API projects them into activity items: a date-of-birth change is `{field:'dateOfBirth', changed:true}`, and contact fields are never shown. Text is rendered on the phone from a pure function with unit tests.
- **System events** (`actor_kind = 'system'`, for example the deletion of an under-18 auth user) carry no identifying data.
- **Retention** of audit rows is not set here. The constitution defers retention periods. When they're set, deletion must be a scheduled job with receipts (Principle III style), and it must not break the append-only guarantees for rows still in retention.
- Later slices reuse these tables for money, eligibility and role changes. Document views and sideline events get their own append-only tables, with the same enforcement.

## Alternatives considered

- **Generic row-level audit triggers** (`old`/`new` to JSON for every table): simple, but multi-row events give several entries (breaking SC-005), the plain-language activity loses its meaning, and sensitive and visible values end up in the same row.
- **pgaudit / statement logging**: logs SQL rather than domain events, writes to server logs (where personal data must not go), and isn't queryable for activity.
- **Storing only "date of birth changed" with no values**: fails "before and after" for a field that becomes eligibility-relevant later.
- **A separate audit database or service**: more operations for no gain at this scale.

## Consequences

- Every new command must write exactly one entry. The coverage trigger and pgTAP tests catch omissions.
- `entry_sensitive` keeps growing with sensitive history and has no reader yet. Its retention needs a decision before production data accumulates.
- Snapshotting actor names in the entries keeps activity readable after people leave. It also means a later name change doesn't rewrite history, which is intended.

## Amendment (Accepted, 013 plan gate, 2026-12-13, specs/013-registration-fees; takes effect when 013 merges)

- **Fee audit entries (`fee.*`) carry no `child_id`.** The guardian branch of `audit_entry_select` reads by `child_id`, so a family never sees the admin's name or the note on a "paid" or "waived" mark. Staff read them through `activity.read` plus `fees.read` ([0015](0015-roles-and-permissions-as-data.md)).
- **Changes Stripe reports** (payment succeeded, refunded, account updated) are written with actor `system`, shown as "Stripe". No person is named for them.
- Each fee command still writes exactly one entry, and the coverage trigger covers the new actions.
