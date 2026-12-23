# 0028. Public club and league listings

- Status: Accepted (2026-12-22, 046 plan gate; takes effect when 046 merges)
- Date: 2026-12-22
- Feature: specs/046-find-a-club
- Amends: [0016](0016-registration-links-and-sharing-child-data.md) (its "no org search" decision); related: [0010](0010-scopes-and-admin-memberships.md), [0015](0015-roles-and-permissions-as-data.md)

## Context

- 0016 rejected org search, so a parent without a link had no way in. The owner reversed that on 2026-12-22 (`docs/registration-plan.md`): search by name, private by default.
- Principle I wants cross-organization access to be explicit, scoped, expiring and recorded.

## Decision

- A club or league is found only while its own admin has set it Public (`app.org_listing`, `app.league_listing`). No row means private. The setting is the recorded grant; every change is audited. It ends when switched off, with no end date: it covers facts about the club, never family data.
- Any signed-in adult reads public listings only through column-limited definer functions: name, town, sports and open seasons with their dates, fee, divisions and sign-up code. No table policy widens. Private and unknown look the same.
- A league's setting never exposes a member club; its page lists only clubs that are public themselves.
- The sign-up code (0016) is shown to any signed-in adult while the club is public and the season open. Going private does not replace codes already seen.

## Alternatives considered

- **A column on `organization` and `league`**: moves those tables' readers and pins, and puts the default on existing rows.
- **Register by season id for public clubs**: a second way into `register_child` to keep safe, for no gain to the family.
- **A new code when a club goes private**: breaks links the club shared itself; 0016 leaves replacing a link to a later feature.

## Consequences

- Anything added to a public page later is a change to these functions and needs a security review.
- A public club may get sign-ups from strangers; the admin can remove them, as with a leaked link. `POST /registrations` is limited to 10 a minute and 50 a day per person.
- Home offers a club's later open seasons, with their codes, to any family with an active sign-up there (016). To cut off a stranger, going private is not enough: remove their sign-up too.
