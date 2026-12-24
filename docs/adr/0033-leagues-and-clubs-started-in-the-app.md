# 0033. Leagues and clubs are started in the app and approved once by us

- Status: Accepted (2026-12-23, 051 plan gate; takes effect when 051 merges)
- Date: 2026-12-23
- Feature: specs/051-start-a-league
- Amends: [0010](0010-scopes-and-admin-memberships.md) (only the operator creates leagues and clubs, and invites the first admin); related: [0024](0024-stripe-connect-direct-charges.md), [0025](0025-invites-bound-to-sign-in-email.md), [0028](0028-public-club-listings.md)

## Context

- Under 0010 a league or club exists only after we run a command, so nobody can start alone.
- Whoever creates one becomes its admin, and an admin can later collect children's data and take payments. Someone could use a real club's name.

## Decision

- **Any adult with a profile can start a league or a standalone club** and is its admin at once. A league's admin can add clubs to it.
- **Each league and club stores an approval: `waiting`, `approved`, `declined`.** Until approved it can be set up fully, but can't open sign-ups, be listed publicly or connect Stripe. New rows are `waiting` unless a command says otherwise. Those that existed before, and those the operator creates, are `approved`.
- **The gate is a trigger on the tables that hold those three states,** not a check in each command. A child's data reaches a club only through a sign-up or waitlist entry, and both need opened sign-ups.
- **Approval is one-way.** `approved` never returns to `waiting`, so nothing already open has to be shut.
- **The league vouches for its clubs.** A club added to an approved league starts approved; approving a league approves its waiting clubs. The value is stored on the club, not worked out from its league, so a club that leaves a league keeps its approval.
- **The operator approves names, not just an id:** approval is refused if the name changed after it was listed, or, for a league, if a waiting club was added or renamed since. After approval only the operator renames.
- **A league role still gives nothing inside a club.** A league's admin becomes a club's admin only by saying so while adding it. They may invite a first admin only to a club made in the app, in their league, that has never had an admin. A club that lost its admins stays the operator's to repair.
- Limits: 3 leagues or standalone clubs waiting per person; 50 clubs per league when added in the app.

## Alternatives considered

- **Our approval before anything exists:** safest, but a new person meets a wall before seeing the product.
- **No approval:** anyone could pose as a real club and collect children's details within minutes.
- **A check in each command:** three places today, and the next way to open a club could forget it.
- **Working out a club's approval from its league:** leaving the league would silently un-approve a club with families in it.
- **A separate table of approval requests:** history is already in the audit trail; one current state per row is enough.

## Consequences

- Someone on our side has to run the list command, or new clubs wait unseen. Nothing alerts us yet.
- There is no way to suspend an approved club in the app's own rules; that needs its own decision, since families would be affected.
- An approved league can add clubs we never looked at.
- Moving a club between leagues stays with the operator (0010, amendment 7).
