# 0014. Edit conflicts and idempotent creates for org setup data

- Status: Accepted (2026-12-02)
- Date: 2026-12-01
- Feature: specs/004-seasons-divisions

## Context

- 004 FR-014: a save based on stale data must be refused, never applied over another admin's change, and the refusal names who changed it and shows the current values. Several admins of one org edit the same seasons and divisions.
- 004 Edge Cases: a wizard that fails on Create keeps the entries and can retry **without creating the season twice**, including when the first attempt committed and only the response was lost.
- 001 chose last-write-wins per field for a child's record (`app.update_child`), which FR-014 rules out for setup data.
- Teams (005), staff assignments (006) and league setup (007) will have the same multi-admin editing and the same retry problem.

## Decision

- **Every editable setup row has `version integer not null default 1`**, bumped by a `before update` trigger whenever a tracked column changes (so no write path can forget), plus `updated_by_adult_id` and `updated_at`.
- **Every change command takes `p_expected_version`** and raises `SM022 edit_conflict` when it differs, after the access checks and before validation. The API answers `409 edit_conflict` with `error.conflict = { changedBy: { name, isMe } | null, changedAt, current }`, read in a second transaction after the failed one. Nothing is written.
- **Create commands take the new row's id from the app** (a random UUID made when the form opens, reused on every retry). When a row with that id already exists in the same org, the command returns it with `replayed = true` and writes nothing (no audit entry); the API answers `200` instead of `201`. An id that exists in another org is refused as a validation error.
- **Commands of one org serialise on the organization row lock** that the admin check already takes (002), so the version check, uniqueness and limits are race-free; constraints and triggers stay as backstops.
- Child rows (a division inside a season) carry their own version; adding a child doesn't bump the parent's version.

## Alternatives considered

- **Last write wins** (001): silently overwrites a co-admin. Rejected by FR-014.
- **Compare `updated_at`**: ties within a transaction or on a clock step, and the wire would need microseconds. Rejected.
- **`Idempotency-Key` header with a stored-response table**: more moving parts (storage, expiry, stored bodies) for the same effect as a client-chosen id. Rejected for setup data; may still suit payments later.
- **Rely on unique names to stop duplicates**: a retry would report "name already used" for the admin's own new season. Rejected.

## Consequences

- The app must keep the `version` it loaded and send it back; a conflict costs one extra read.
- Ids are chosen by the client for these tables; they are random and carry no meaning.
- A replay returns the row as it is now, even if the retried request differed; the screen then shows what exists.
- 005–007 reuse the pattern: a `version` column with the bump trigger, `expectedVersion` on edits, client ids on creates, `409 edit_conflict` / `410 gone`.
