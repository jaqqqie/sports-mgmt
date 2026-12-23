# 0016. Registration links and sharing a child's data with an organization

- Status: Accepted (2026-12-05, 009 plan gate; takes effect when 009 merges)
- Date: 2026-12-05
- Feature: specs/009-registration
- Extends: [0002](0002-tenancy-and-authorization-model.md), [0015](0015-roles-and-permissions-as-data.md); related: [0009](0009-consent-records.md) (amended by 009), [0013](0013-org-local-dates.md), [0014](0014-edit-conflicts-and-idempotent-creates.md)

## Context

- 009 is the first time data from a family's record (a child's name and birth date, the guardians' phone and email) reaches an organization the family doesn't belong to. Until now an org read only its own data, and guardians read only their own family's (06 §4: the child record sits above any one org).
- Families reach a season through a link the org shares with everyone (spec FR-003, user decision 2026-12-05: no org search). The org shares it again and again from the season page, and closing and reopening keep the same link (FR-001).
- 001 and 002 links are single-use invite tokens that grant a role or guardianship: the token is shown once and only its SHA-256 is stored.
- Principle II: the org sees exactly FR-012's fields; coaches and office roles see none (user decision 2026-12-05). Principle I: policies call shared authz functions; every new table joins the matrix. ADR 0015: column-limited reads for a new kind of reader go through narrow definer functions, not wider table policies.
- Later slices (rosters 010, fees 013, documents) hang off the registration and will share more of the family's data with the org.

## Decision

- **A registration is the grant.** `app.season_registration(child, org, season, …, registered_by_adult_id, registered_at, sharing_wording_version, status)` records who shared what with which org and under which wording. The org's reads of the family's data are scoped to the org's **active** registrations and end when the registration is withdrawn or removed. Later slices that share more data with an org extend this record (or add their own), never a table policy on family tables.
- **Org reads of family data go through column-limited definer reads only**: `app.season_registration_rows`, `app.registration_for_org`, `app.registration_guardians_for_org`, each returning zero rows unless `authz.has_permission(org, 'registrations.read')`, and only the columns the spec names. The policies on `app.child`, `app.child_sensitive`, `app.adult`, `app.adult_private` and `app.guardianship` don't change. Sensitive values (the birth date) are read from their sensitive table, never copied onto the registration.
- **Shareable links are per-season codes stored in plain text.** 16 random bytes, base64url (22 characters, 128 bits), made by the API on the first open, stored in `app.registration_window.code` (unique), readable through RLS only by `registrations.read` holders. Link `{base}r#c=<code>`. The code unlocks only the season's public details and registering the opener's **own** children (which the org sees and can remove); it grants no role and reads no one else's data. Single-use credentials (invites) stay hashed and shown once (0004, 002).
- **Signed-in adults with no org relationship reach a season only through a definer lookup by code**: `app.registration_link(code)` (state, org and season names, sport, dates, as-of date, close date, divisions; nothing else in any state) and `app.registration_link_children(code)` (the caller's own active children). The code travels in a POST body, under a lookup rate limit. An unknown code and a missing season look the same.
- **Registration state is computed with the org's date** (0013): open until the end of the close date, the season's end date, or archive; an admin close and an archive are stored.

## Alternatives considered

- **Hash the code, like invite tokens**: the org could never re-share the same link; each share would mint a new one and break FR-001's "same link". The thing it protects (public season details, registering one's own children) doesn't justify it.
- **Columns on `app.season`**: `season_select` lets registrar and treasurer read seasons, so they would read the link and counts; it also moves every season pin.
- **Policy branches on `child`, `child_sensitive`, `adult`, `adult_private` for registration readers**: hands the org whole rows (preferred name, every guardian's row, the age-attestation fields) for a four-field need; 008b's first plan made the same mistake on `audit.entry`.
- **Copy the child's name, birth date and guardian contacts onto the registration**: a second copy of sensitive data that goes stale, against Principle II and the spec's "read from there, never copied".
- **Org search instead of links**: rejected by the user (board F2).

## Consequences

- Every later slice that shows family data to an org (rosters, fees, documents, emergency contacts) adds a definer read scoped to active registrations, and the isolation tests check coaches and office roles against it.
- A leaked link exposes the season's public details to any signed-in adult and lets them register their own children; the org can remove those. Replacing a link is a later feature.
- Retention of the org's access after a season ends is open (009 plan gate Q2); deciding it changes the three reads, not the tables.
- The link works only where the app's links work: the custom-scheme form isn't tappable everywhere and does nothing without the app. The https form and a web fallback for `/r` are release work (release blockers 1 and 25).

## Amendment (Accepted at the 010 plan gate, 2026-12-05, specs/010-rosters; takes effect when 010 merges)

- **A registration's current team is a column of the registration**, `season_registration.team_id`, with a composite foreign key to `team (id, division_id, organization_id)`. The database itself refuses a team outside the registration's current division or org, a division change that keeps the team, and a team move or delete while it has players. Ended places are kept in `app.team_spot` (who, when, why), written only by a trigger on that column, and kept when an empty team is deleted (`team_id` set null). Later slices that hang data off "who is on the team" (play counts, attendance, schedules) read the current team from the registration and history from `team_spot`.
- **Coaches see children only through a team-scoped, column-limited definer read**, `app.my_team_roster(team)`: first name, last name, the grade entered at registration, and age in whole years on the season's as-of date. It returns no ids, birth date, "Outside range" mark, registration details or guardians, and only for a team in `authz.my_team_ids_with('own_team_rosters.read')`. No policy on `child`, `child_sensitive`, `season_registration` or `team_spot` gains a coach branch.
- **Guardians see the team and its staff's names** through `app.my_child_registrations(child)`: team name and, for each active staff member in a role that holds `own_teams.read` (the Teams tab's definition of a coach, named by permission, never by role key), first and last name, head flag and role label (analysis fix F8, 2026-12-05). No contact details, ids or teammates.
- **Age is computed in one place, `app.age_on(dob, on)`, in SQL.** A reader who must not see birth dates is never sent one, even by a function its own session can call. The API's list and link paths stop reading the birth date. The TypeScript copy (`@sm/domain` `ageOn`) is removed.

## Amendment (2026-12-22, specs/046-find-a-club; takes effect when 046 merges)

- **"No org search" is reversed by [ADR 0028](0028-public-club-listings.md).** A club its admin made Public is found by name, and any signed-in adult can read its open seasons' codes. Private clubs stay as described above.
