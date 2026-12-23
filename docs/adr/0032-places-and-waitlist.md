# 0032. Places and the waitlist: a separate record, offers that run out when read

- Status: Accepted (2026-12-23, 050 plan gate; takes effect when 050 merges)
- Date: 2026-12-23
- Feature: specs/050-places-and-waitlist
- Extends: [0016](0016-registration-links-and-sharing-child-data.md); related: [0009](0009-consent-records.md)

## Context

- Clubs need to limit a division and keep a line when it is full.
- An active `season_registration` is the grant that lets a club read a family's data (0016). Rosters, chat, fees, health notes and waivers all test for it.

## Decision

- **A waitlist entry is its own table**, never a registration status. It grants the club less: the child's name, grade and age, when they joined, and who joined them, under its own wording (`waitlist.sharing.v1`). The grant ends with the entry or the season; the club's activity history, which can't be edited, keeps the child's name and what happened, as it does for ended sign-ups.
- **A place is held by an active registration or a running offer.** Counting happens under a lock on the division row.
- **While anyone waits, a free place goes only by offer.** The club chooses whom; the order of joining is shown, not enforced.
- **An offer is accepted by the normal sign-up**, also after registration has closed. It lasts the number of days the club set for the season (1–14, 3 to start), to the end of the last day in the club's time zone, computed when read: no job, and no message when it ends.
- **The line is a buffer, not only a queue for single places:** a club may add a team, raise the limit and offer several places in one step, all or none.
- **The offer's last day is also shown as "Pay by".** Nothing is charged or removed when it passes.
- **The limit binds families, not admins.** An admin may go over it by confirming.
- **0016's "never a count" is relaxed:** someone with the link sees places left when five or fewer, and the length of a full division's line.

## Alternatives considered

- **A `waiting` registration status:** every function that reads registrations would need checking, and one miss would show a waiting family's data or charge them a fee.
- **Automatic offers to the next in line:** needs a timed job, and clubs weigh siblings and coaches' children by hand.
- **First come, first served when a place opens:** makes the line meaningless.

## Consequences

- Automatic offers, reminders and "a place opened" alerts can be added later on the same records, with a job.
- A forgotten line keeps a division closed to new families until the admin offers or removes; the Sign-ups page must make that visible.
