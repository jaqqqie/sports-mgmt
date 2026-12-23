# 046 — Find a club (registration slice 10a)

**Lane:** full: it changes who can read what across organizations, and adds permissions and audit entries.

## What and why

Today a parent reaches a sign-up only by its link, or from Home if the family already plays there. After this, any signed-in parent can search for a club or league by name, open its page and sign up for an open season. Admins choose whether theirs can be found. Everyone starts private.

## Done when

- A1. Family has "Find a club or league". Two or more letters list matching public clubs and leagues: name, town, sports, how many seasons are open. No match says some clubs are private and to ask for the link.
- A2. A club's page lists its open seasons (grades or ages, dates, fee, closing date). Sign up opens today's sign-up for that season; Back returns to the club.
- A3. A league's page lists its public clubs only.
- A4. A private club or league is never in search, on a league's page, or openable by its id; the answer is the same as for one that doesn't exist. Its sign-up links still work.
- A5. "Who can find us", in admin mode and on the league page: Private or Public, the town, and what parents will see. Only that club's or league's admins can open or change it. Each change is in its activity.
- A6. Search and club pages never show a child, family, staff member, team or schedule.
- A7. A dead or closed sign-up link, and a child's page with no sign-ups, offer "Find a club or league".

## Out of scope

- "Opens Jan 10" and the "Later" list in mockups P1 and P2: a season has no opening date in the app; an admin opens it by hand. Only open seasons show.
- New sign-up steps (P3–P10). Child, grade and the recommended division (items 2, 3, 4, 8) already work and stay as they are.
- Search by town, map or distance; hiding one open season of a public club; a web page.

## Questions, answered

Approved by the owner with both recommendations (2026-12-22).

1. **Town.** The admin types city and state; both are required to go public.
2. **Leagues.** Included. A league's setting never makes its clubs public; each club chooses.

## Plan

**Approach.** Two small settings tables, one for clubs and one for leagues. No row means private, so nothing existing changes and nobody becomes public by accident. Parents read only through functions that return the listed columns for public rows. The club page returns each open season's existing link code, so sign-up, its checks and its consent wording are untouched. Not built: a search index (name match over a small table; speed unmeasured) or a second way to register.

**Data** (migrations 86 enum labels, 87 the rest)
- Permissions `listing.manage` (area admin, given to `org_admin`) and `league_listing.manage` (area league, given to `league_admin`).
- `app.org_listing(organization_id pk, is_public bool, city text, state text, version int, updated_by_adult_id, updated_at)`; `app.league_listing`, the same with `league_id`. City 1–60 characters, state a two-letter US code; both required when public. RLS select for holders of the permission; no direct writes.
- `app.set_org_listing(p_org, p_expected_version, p_public, p_city, p_state) returns int`; `app.set_league_listing(p_league, …)`. Audit actions `org.listing_changed`, `league.listing_changed`, with before and after.
- Reads for any adult with a profile: `app.find_clubs(p_query)` (at most 20, plus whether there are more; `%` and `_` are plain characters), `app.public_club(p_org)`, `app.public_club_seasons(p_org)`, `app.public_league(p_league)`, `app.public_league_clubs(p_league)`. "Open" is `app.registration_state`.

**API**
- `POST /clubs/search {query}` → `{items: [{kind: "org"|"league", id, name, city, state, sports, openSeasonCount}], more}`; 30 a minute and 300 a day per person.
- `GET /clubs/orgs/:orgId` → the club plus `seasons: [{id, name, sport, startDate, endDate, closeDate, feeCents, divisions, code}]`. `GET /clubs/leagues/:leagueId` → the league plus `clubs`. Private or unknown: 404.
- `GET` and `PUT /admin/orgs/:orgId/listing`, `/admin/leagues/:leagueId/listing`: `{isPublic, city, state, version}`; a stale version is 409.

**Screens.** `kids/find`, `kids/clubs/[orgId]`, `kids/leagues/[leagueId]`, `admin/[orgId]/listing`, `admin/league/[leagueId]/listing`, drawn as P1, P2 and A6, plus the town fields.

**Rules kept**
- **I:** no policy on organization, league, season or window tables widens; the public reads are column-limited; both tables join the persona matrix. Rule I asks for a recorded grant across organizations: the club's own Public setting is that record, and it covers only the club's facts, no family data. It ends when switched off, not on a date (ADR 0028).
- **II:** town is the only new field, about the club, to tell clubs apart. Search words are not logged.
- **IV:** every change writes an audit entry. **XI, XIII:** phone screens, 2× text, labels.

**Accepted:** a code seen while a club was public keeps working after it goes private, like any shared link; the admin can close the season.

**Tests first:** A3, A4, A5 and A6 in the database and API: two clubs in two leagues plus one with no league; parent, coach, registrar, treasurer, club admin, league admin, another club's admin; private, public, and public then private; closed, ended and archived seasons; stale and repeated saves.

**Keys needed from you:** none.

---

## Interfaces (the tests and the build both follow these exactly)

SQL, all `security definer`, `search_path = ''`, execute granted to `authenticated` only. A caller with no signed-in user gets SM001, one with no profile SM008.

- `app.set_org_listing(p_org uuid, p_expected_version int, p_public boolean, p_city text, p_state text) returns int` and `app.set_league_listing(p_league uuid, ...)` with the same other arguments. No permission: SM001. No row yet: `p_expected_version` must be null; else it must equal `version`; otherwise SM022. Bad or missing input: SM009 with detail `city`, `state` or `isPublic`. City is trimmed; empty becomes null; 1-60 characters. State is null or one of the 50 states or DC, upper case. A private listing may keep or drop its town. An identical save returns the same version and writes no audit entry.
- Audit `before`/`after`: `{isPublic, city, state}` (before is null on the first save). The org's entry has `organization_ids = {org}` and no `league_ids`; the league's has `league_ids = {league}` and `league_id`.
- `app.find_clubs(p_query text) returns table (kind text, id uuid, name text, city text, state text, sports app.sport[], open_season_count int)`: trimmed query of 2-100 characters, else SM009 detail `query`; case-insensitive "contains"; names that start with the query first, then by name, then id; returns at most 21 rows (the API sends 20 and `more`). `sports` = distinct sports of the club's seasons that are not archived and not ended, in enum order; `{}` when none. A league's sports and count cover its public clubs only.
- `app.public_club(p_org uuid)` and `app.public_league(p_league uuid)` return `(id uuid, name text, city text, state text, sports app.sport[])`; no row when private or unknown.
- `app.public_club_seasons(p_org uuid) returns table (season_id uuid, name text, sport app.sport, start_date date, end_date date, close_date date, fee_cents int, divisions jsonb, code text)`: open seasons only, by start date, name, id; `divisions` as in `app.registration_link`.
- `app.public_league_clubs(p_league uuid)` returns the columns of `find_clubs`, by name; no rows unless the league is public.

API (camelCase, schemas in `packages/contracts/src/api/clubs.ts`), all under the same base path as `/registration-links/lookup`:

- `POST /clubs/search {query}` -> 200 `{items: ClubSummary[], more: boolean}`; `ClubSummary = {kind: "org"|"league", id, name, city, state, sports, openSeasonCount}`. Limits `CLUB_SEARCH_RULES`: 30 a minute, 300 a day.
- `GET /clubs/orgs/:orgId` -> `{id, name, city, state, sports, seasons: [{id, name, sport, startDate, endDate, closeDate|null, feeCents|null, divisions: RegistrationDivision[], code}]}`; 404 `not_found` when private or unknown.
- `GET /clubs/leagues/:leagueId` -> `{id, name, city, state, sports, clubs: ClubSummary[]}`; same 404.
- `GET /admin/orgs/:orgId/listing` and `GET /admin/leagues/:leagueId/listing` -> `{name, isPublic, city|null, state|null, version|null, preview: {sports, openSeasons: [{name, feeCents|null}], publicClubCount|null}}`. Never saved: `isPublic: false`, nulls. A league's `openSeasons` is `[]` and `publicClubCount` a number; a club's `publicClubCount` is null.
- `PUT` on the same paths with `{isPublic, city|null, state|null, expectedVersion|null}` -> 200 with the same body as GET. No permission: 404. Stale: 409 `edit_conflict` with `conflict: {changedBy, changedAt}`. Bad input: the API's usual validation error with `fields`.

## Work log

- [x] Tests first (separate agent): pgTAP 114, 115 and the matrix; API `clubs-search`, `clubs-listing`. Failed on the missing feature before the build
- [x] Database: migrations 86 and 87, matrix, area map
- [x] API and contracts, activity wording
- [x] Parent screens and entry points
- [x] Admin screens
- [x] Demo data has a public and a private club
- [x] `/code-review` and security review, one fix round (below)
- [x] Full check without phone flows (`VERIFY_E2E=0`, not a full pass), once: all green but 4 of 1,344 API tests. Two pinned the admin's permission list (loosened); two race tests met the new sign-up limit (given a moving clock). Those 4 files then passed; no second full run. Demo data seeded and checked. Flows not run: `docs/release-blockers.md` row 48

### Changed after approval

- 2026-12-22: small differences from mockups P1, P2 and A6. Dates carry the year ("closes Jul 15, 2027"); sports use the app's own labels ("Tackle football, cheer"); state is a checked two-letter field. Empty, not-found and league wording is new: `apps/mobile/src/features/clubs/wording.ts`.

- 2026-12-22, after the reviews. Fixed: sign-ups limited to 10 a minute and 50 a day per person (security); a town with line breaks, invisible characters or no letter is refused (security); a league's 409 takes its time from the listing (security); a save that ends after the admin left the page no longer closes the page in front (code review); the admin preview uses the database's own "open" rule through one more function, `app.org_listing_preview(p_org)`, for `listing.manage` holders only. Not changed, recorded in ADR 0028: Home keeps offering a club's later seasons to a family with an active sign-up after the club goes private. No limit added to adding children.

### Deferred

- Phone flow and the unrun flows: `docs/release-blockers.md` rows 47 (a) and 48, on the Mac.
- `EditSeason.tsx` has the same older "save closes the page in front" pattern: row 48 (c).
