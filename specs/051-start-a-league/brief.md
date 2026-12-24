# 051 — Start a league or club

**Lane:** full: a person gives themselves admin access, and what they create can later collect children's data and take payments.

## What and why

Starting from nothing, someone signs up and creates their own league or club (an "organization" in the code) in the app. Today only we can, with a command. A league is the group (like the NFL); clubs sit under it and hold the seasons, divisions, teams and sign-ups. A club can also stand alone.

## Done when

- A1. **First sign-in.** After their name, a new person is asked once: "I'm a parent or guardian" or "I run a league or club". Someone who came by an invite or a sign-up link isn't asked. "Start a league or club" is also always in Account.
- A2. **Choose.** "Just my club" or "A league with several clubs". One name, then Create. They are its admin at once and land in admin mode.
- A3. **Club path.** They land on "Set up your first season".
- A4. **League path.** They land on "Add your clubs". For each club: its name, and who runs it: "I do" (they become its admin) or "Someone else" (they share an invite, as admins are invited today). More clubs can be added later from the league's page.
- A5. **A league admin sees no family data** through the league. In a club someone else runs, they see what they see today: its name.
- A6. **Set up now, open after our check.** Seasons, divisions, teams, fees, waivers, questions and staff work at once. Until we approve, nobody can open sign-ups, appear in search or connect card payments; those buttons say why. A club added to an approved league needs no check of its own.
- A7. **Our side.** Operator commands list what is waiting (name, who, when), approve, and decline with a reason. The admins get a notice either way. A declined league or club can be corrected and sent again.
- A8. **The name** can be corrected by its admin until approval. After that, through us.
- A9. **Limits:** one person can have at most 3 leagues or clubs waiting for a check; a league holds at most 50 clubs. A double tap or a retry creates one, not two.
- A10. Every league and club that exists today counts as approved. Nothing changes for them.
- A11. From scratch: a new person starts a league, adds two clubs, is approved, opens sign-ups in one, and a parent signs up.

## Out of scope

- An existing club joining a league, leaving it or moving: both sides must agree. We do it by command, as now.
- Deleting a league or club, handing a league to someone else, inviting league co-admins in the app.
- Seasons run by the league across its clubs (008c). Charging for the app.
- Checking identity documents. We check by hand.

## Questions, answered (owner, 2026-12-23)

1. **We check each new league or club once** before it can open sign-ups, appear in search or connect card payments (A6).
2. **Clubs added to an approved league skip the check:** the league's admin vouches for them.
3. **We find out by running the list command,** for now. No email to us in this version.

## Plan

**Approach.** Each league and club stores its own approval: `waiting`, `approved` or `declined`. Creating one makes the league or club and its first admin in one step. The gate is a database trigger on the three things that open a club to the public, so no command, present or future, can get round it. ADR 0033 (amends 0010).

**Why this gate is enough.** A child's data reaches a club only through a sign-up or a waitlist entry. Both need a season whose sign-ups have been opened, and opening is what the trigger refuses. Approval never goes back to waiting, so nothing already open can become unapproved.

**Clubs in a league.** A club added to an approved league starts approved. One added to a waiting league waits with it: approving the league approves its waiting clubs. A club joined to a league by our command keeps its own approval.

**Data** (migrations 98 enum labels, 99 tables and triggers, 100 commands)
- `app.approval_status`: `waiting, approved, declined`. `app.league` and `app.organization` each gain `approval` (not null; existing rows `approved`, then the default becomes `waiting`), `created_by_adult_id`, `approval_sent_at`, `approval_decided_at`, `decline_reason` (1–300 characters, only when declined). `ops.create_league` and `ops.create_org` set `approved`.
- Trigger `app.enforce_approved()`: refuses SM069 on `registration_window` with status `open`, `org_listing` and `league_listing` with `is_public`, and any insert or change of account on `org_stripe_account`.
- Permission `league_clubs.manage`, given to the league admin role.
- Notice kinds `admin_approved`, `admin_declined` (params `orgName` or `leagueName`, `reason`).
- Refusals, all 409: SM069 `not_approved`, SM070 `waiting_limit`, SM071 `club_limit`, SM072 `already_approved`.

**Commands** (`authenticated` only; `p_id` is chosen by the phone: same id and same creator is a replay, any other use is SM009)
- `app.start_league(p_id uuid, p_name text)`, `app.start_club(p_id uuid, p_name text)` `returns boolean` (true = replay). Lock the caller's adult row, then count what they created that is waiting: leagues, and clubs with no league. 3 already: SM070.
- `app.add_league_club(p_league uuid, p_id uuid, p_name text, p_i_run_it boolean) returns boolean`: `league_clubs.manage`; locks the league, 50 clubs already: SM071. `p_i_run_it` makes the caller its admin.
- `app.invite_club_admin(p_league uuid, p_org uuid, p_id uuid, p_name text, p_email text, p_token_hash bytea) returns boolean`: only for a club made in the app, now in this league, that has **never** had an admin; else SM001. Closes an earlier open invite. The invite is an ordinary admin invite (ADR 0025).
- `app.rename_waiting(p_kind text, p_id uuid, p_name text)`: its own admin (`staff.manage` or `league_clubs.manage`), until approved; after that SM072 `already_approved`. `app.send_again(p_kind, p_id, p_name)`: declined only; corrects the name and returns it to `waiting`; the limit of 3 applies.
- `app.require_org_approved(p_org uuid)`: SM069. The API calls it before asking Stripe for an account.
- `app.league_member_orgs` adds `admin_state` (`none`, `invited`, or null once it has had an admin) and `invitee_name`.
- Operator: `ops.list_waiting()`, `ops.approve(p_kind, p_id, p_name)`, `ops.decline(p_kind, p_id, p_reason)`. Approve takes the name we checked and refuses if it has changed since. CLI: `check:list` (name, who with sign-in email, when, its clubs), `check:approve`, `check:decline`. A club inside a league that isn't approved is decided with its league.

**API**
- `POST /admin/leagues {id, name}`, `POST /admin/orgs {id, name}`, `POST /admin/leagues/:leagueId/clubs {id, name, iRunIt}` -> 201 `{id}`, 200 on a replay.
- `POST /admin/leagues/:leagueId/clubs/:orgId/invite {id, name, email}` -> the link, shown once, as admin invites do today.
- `PATCH /admin/leagues/:leagueId {name}`, `PATCH /admin/orgs/:orgId {name}`; `POST …/send-again {name}` on both.
- League and club detail add `approval {state: approved | waiting | declined | with_league, reason}`; `reason` only for those who can send it again. League members add `admin {state, inviteeName} | null`.

**Phone.** One screen holds the choice, the name and Create. The question comes right after the profile. The answer is kept on the phone until used, so closing the app halfway loses nothing; an invite or sign-up link skips it, and people who already have a profile never see it. The three blocked buttons stay visible with the reason under them. The club and league pages show the approval state; Home shows nothing.

**Rules kept**
- **I:** league and club roles stay in separate tables. Adding a club gives the league's admin no role in it unless they chose "I do". The "never had an admin" rule stops a league admin from appointing themselves or a friend into a club that already holds families.
- **II:** new personal data is who created it, for our check. We see their name and sign-in email.
- **IV:** creating, renaming, sending again, approving, declining and inviting are audited.
- **VII:** the two notices are operational and use the admin-notices consent.
- **VIII:** no Stripe account is created before approval.
- **XI, XIII:** all on the phone, 2× text, spoken labels.

**Not built.** Taking approval back later, and telling us by email.

**Accepted.** A name can't be corrected in the app once approved, which includes a club added to an approved league: it goes through us from the first minute. A league admin sees the name of the person they invited until that person accepts.

**Tests first** (two leagues, two clubs each, a family in one): every blocked action while waiting and declined, by command and by direct write as the table owner; the same after approval; no Stripe call while waiting; a repeated and a doubled Create, and one id used by two people; the 4th waiting and the 51st club, each raced; adding a club while its league is being approved; approving a name that just changed; a league admin reading or changing a club someone else runs, and inviting an admin to a club that had one, belongs to another league, or was made by us; another league's admin and a plain parent doing each command; existing leagues and clubs unchanged; A11, from a brand-new person.

**Keys needed from you:** none. **Unmeasured:** nothing in the design depends on a timing or on a provider fact.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Questions answered, brief approved (2026-12-23)
- [x] Plan and ADR 0033, approved by the owner with its four noted points (2026-12-23)
- [x] Tests first (separate agent; checked against the plan). Not covered by a test: existing rows becoming approved, proved by hand in the next item
- [x] Database, API, contracts, operator commands (separate agent; read through against the plan). pgTAP green on a fresh database; all API integration files run, 1460 of 1464, the 4 outdated lists fixed and their files re-run green. Backfill proved by hand: rows made at migration 97 read `approved` after 98-100
- [x] Phone (separate agent; read through). Component tests only, no simulator
- [x] Demo data: a waiting league (Tess Harlan) and a declined club (Omar Haddad); seeded once from a reset database
- [x] `/code-review` (7 findings) and security review (4, three the same); all fixed in one round, with tests
- [x] Full check without phone flows, run twice. First: 1 of 1466 API tests red, `office-staff-remove` at its 15 s limit (file: 99 s, against 33 s alone, 19 of 19 three times); cause not found. Second (owner's OK, no code changed between): all passed, 27 min. Phone flows not run: blocker row 55

Notes for the plan:
- `ops.create_league`, `ops.create_org`, `ops.create_admin_invite` (migrations 57, 60, 79) hold today's rules: `app.valid_name`, `write_org_audit`, invites bound to an email (ADR 0025).
- The gate belongs in the database commands: open registration, set listing public (org and league), Stripe connect. Check every other way a child's data can reach a club.
- 042: the owner wants no standing prompt on Home; hence the one question at onboarding and the row in Account.
- `docs/rules.md` I: league membership alone gives no access to a club.
- Extend `apps/api/test/integration/sign-up-journey.test.ts` for A11.

### Changed after approval

- `app.require_org_approved` also needs `fees.manage`, so nobody can ask about a club they can't manage. New read `app.league_club_invite(p_league, p_id)`: the invite the league admin just made, since they hold no role in the club.
- The decline reason is kept in the audit's sensitive part, not its ordinary one.
- **From the reviews** (these win over the Plan and Interfaces): `ops.list_waiting` adds `code`, and `ops.approve(p_kind, p_id, p_name, p_code default null)` refuses (SM022) when a waiting club was added or renamed since the list. A club added while its league is being approved therefore holds the approval. The new columns are granted to nobody; `app.approval_of` is the only reader. `app.valid_name`, so every name in the app, refuses control characters, line separators and direction overrides; `check:list` prints one fact per line, names in quotes. A league's open invites end when the club's first admin joins or the club leaves the league. Club invites have their own limit (200 a day). After a try with no answer the start and add-club forms stay as sent until one comes. The first-sign-in question is kept before the profile is sent. A held button asks again when its screen is back.

### Deferred

## Interfaces (the tests and the build both follow these exactly)

Adds detail to the Plan's Data, Commands and API; it changes nothing there. All functions: `security definer`, `search_path = ''`. Existing refusals as today: SM001 not found or not allowed, SM008 no profile, SM009 not valid, SM022 changed.

- `p_kind` is `'league'` or `'org'`; anything else SM009 `kind`.
- **Order of refusals:** permission (SM001), then a replay returns `true`, then name (SM009), then limits (SM070, SM071). A replay is the same id, creator and (for `add_league_club`) league; the name isn't compared. The id used any other way: SM009 `id`.
- **First roles** come from `app.default_league_invite_role()` and `app.default_invite_role()`, never a literal.
- **`app.enforce_approved()`** fires before insert or update, so a command's own validation comes first. Registration: refused when the new status is `open`. Listings: when `is_public` is true; saving a private listing is allowed. Stripe: insert, or a changed `stripe_account_id`. Applies to every database role.
- **`app.rename_waiting`:** approved SM072; the same name writes nothing. A club waiting with its league can be renamed by the club's own admin. **`app.send_again`:** waiting SM009 `not_declined`, approved SM072. The limit counts what the original creator has waiting.
- **`app.approval_of(p_kind text, p_id uuid) returns table (state text, reason text)`:** no row unless the caller can read the league or club page. `with_league` = the club is waiting and its league isn't approved. `reason` null unless declined and the caller may send it again.
- **`app.invite_club_admin`:** same id again is a replay (`true`) and changes nothing. Bad email SM009 `contact`. The earlier open invite becomes `revoked`. "Had an admin" = any `membership` row, active or ended, in a role where `app.role_is_admin`.
- **`app.league_member_orgs`** returns `org_id, org_name, admin_state text, invitee_name text`. `admin_state` is null for a club we made by command. An invite that expired, was declined or revoked counts as `none`.
- **`ops.list_waiting() returns table (kind text, id uuid, name text, created_by_name text, created_by_email text, sent_at timestamptz, clubs text[])`**, oldest first. A club whose league isn't approved is only in that league's `clubs`.
- **`ops.approve` / `ops.decline` return void.** Not waiting: SM001 detail `not_waiting`. Club whose league isn't approved: SM001 detail `with_league`. Name differs: SM022. Blank or over 300 characters of reason: SM009 `reason`. Approving a league approves its `waiting` clubs, not `declined` ones; declining a league leaves its clubs as they are.
- **Notices.** League approved: each league admin once, and each admin of a club approved with it who isn't a league admin (with `orgName`). League declined: league admins only. Club: its admins.
- **Audit actions:** `league.` and `org.` + `created`, `renamed`, `sent_again`, `approved`, `declined`; a club approved with its league gets its own `org.approved`. Actor is the adult, or `operator`. The invite uses today's `admin_invite.created` and `admin_invite.revoked`.
- **Locks:** adult, then league, then organization.
- **HTTP:** the invite route answers in the shape of today's `POST /admin/orgs/:orgId/invites`. Error codes: `not_approved`, `waiting_limit`, `club_limit`, `already_approved`.
- **Test files:** pgTAP `131_approval_helpers.sql`, `132_approval_isolation.sql`, `133_approval_commands.sql`; API `approval-{start,gate,league-clubs,operator}.test.ts`, and the changed `sign-up-journey.test.ts`.
- **Phone test ids:** `start-intent-parent`, `start-intent-run`, `account-start`, `start-kind-club`, `start-kind-league`, `start-name`, `start-create`, `add-club-name`, `add-club-run-me`, `add-club-run-other`, `add-club-save`, `add-club-done`, `league-add-club`, `league-club-invite-<orgId>`, `club-invite-name`, `club-invite-email`, `club-invite-send`, `approval-state`, `approval-correct`, `approval-name`, `approval-save`, `approval-send-again`, `not-approved-reason`.
