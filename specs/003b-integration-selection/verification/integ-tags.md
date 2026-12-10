# Integration test tags (T012)

First line of each `apps/api/test/integration/*.test.ts`: `// areas: ...`. Tag rule: the areas a test asserts, not the ones its set-up passes through. Route owners from `e2e/selection/areas.ts` (admin.ts, admin-invites.ts, operator -> admin; mfa -> admin-mfa; me, health, links -> auth; activity, notices, push-registrations, push dispatcher -> notices; /admin/orgs/:id/seasons* -> seasons; teams routes -> teams; /teams (coach) -> coach).

| file | areas | reason |
|---|---|---|
| access-after-removal.test.ts | auth, kids, guardian-invites, guardians, notices | removal/leave/hand-off and invite routes, /me, children, notices and push after access ends |
| admin-consent.test.ts | notices | POST /consent and push-registrations for admin_notices |
| admin-invites.test.ts | admin, guardian-invites, admin-mfa | admin-invites lookup/accept/decline, /admin/invites/*, /admin/orgs invite creation; /v1/invites/accept 410 and /lookup for an admin token; /mfa/enroll 403 not_admin |
| admins.test.ts | admin, admin-mfa | /admin/orgs/:id/admins remove/leave/reset-mfa and activity; reset ends the second step (/mfa status) |
| chat-concurrency.test.ts | chat | parallel sends to one chat room |
| chat-consent.test.ts | chat, notices | /chat/consent-asks; chat push consent wording (/consent, push-registrations) |
| chat-isolation.test.ts | chat | rooms, posts, reports hidden from outsiders (set-up routes of staff/orgs not tagged) |
| chat-live.test.ts | chat | the live socket GET /chat/live |
| chat-membership.test.ts | chat | room membership derived from team, staff and guardian changes (those routes only trigger it) |
| chat-posts.test.ts | chat | post edit, remove, react, quote |
| chat-push.test.ts | chat, notices | chat push through the dispatcher and claim rules |
| chat-reports.test.ts | chat, notices | report a post, report page, notices to admins and reporter |
| chat-rooms.test.ts | chat | badge, room list, posts, read point, mute, people |
| children-coedit.test.ts | kids, notices | PATCH /children/:id co-editing and the child's activity and notices |
| children-create.test.ts | kids, guardian-invites, guardians | POST/GET/PATCH /children, leave; invites and leave refused as an outsider (404) |
| coach-isolation.test.ts | admin, admin-mfa, seasons, teams, staff, coach | every org route (org, seasons, teams, staff, invites, activity, MFA status) called as a coach, plus /teams |
| coach-teams.test.ts | coach | GET /teams, GET /teams/:id, step-down |
| consent.test.ts | notices | POST /consent |
| cursor-micros.test.ts | notices | keyset paging of /notices |
| guardians.test.ts | guardians, kids | remove, leave, hand-off of guardians; ChildDetail.guardians from GET /children/:id |
| invites.test.ts | guardian-invites, kids, guardians | child invites: create, lookup, accept, decline, confirm, reject, revoke; GET /children asserted; hand-off and leave status |
| league-admin.test.ts | league, admin, staff | /admin/leagues routes and the league admin's first-admin invite accept (admin-invites); GET /roles |
| league-isolation.test.ts | league, admin | /admin/leagues vs /admin/orgs reads by league and org admins |
| me-teams.test.ts | auth, coach, admin-mfa | GET /me teams and admin counts, GET /mfa adminOrgCount |
| me.test.ts | auth | /me, /me/profile, /me/age-declined |
| mfa-enroll.test.ts | admin-mfa, admin | /mfa enrol, recovery; admin reset-mfa/remove |
| mfa-hardening.test.ts | admin-mfa, admin | /mfa challenge/verify limits; reset-mfa ends sessions |
| mfa-lockout.test.ts | admin-mfa | /mfa challenge/verify lockout |
| mfa-verify.test.ts | admin-mfa | the MFA check (/mfa/*) and the gate on an admin read |
| office-staff-access.test.ts | admin, staff, seasons, teams, coach | registrar/treasurer reach: seasons only; staff, people, invites, activity, admins, season/team writes refused; GET /teams |
| office-staff-invite.test.ts | admin, staff, notices | registrar/treasurer invite via /admin/orgs/:id/invites, staff notices and push |
| office-staff-lifecycle.test.ts | admin | revoke, reshare, accept, decline, expiry of an org-wide invite |
| office-staff-remove.test.ts | staff, admin, notices, coach | remove-from-staff by role and person, reset-mfa, one notice per change; GET /teams/:id after removal |
| operator-cli.test.ts | admin, admin-mfa, league | operator CLI: org, league, first-admin invite, org:join/leave-league, mfa:reset, admin:remove |
| org-isolation.test.ts | admin, staff | every /admin/orgs, /admin/invites route and people/remove-from-staff as outsiders |
| otp-single-use.test.ts | auth | email code works once |
| push-dispatcher.test.ts | notices | push dispatcher and push-registrations |
| registrations-isolation.test.ts | registration, guardians | registrations visible only to the right people; guardian removal |
| registrations-notices.test.ts | registration, notices | notices and push for register, withdraw, remove |
| registrations-org.test.ts | registration | registrations list, detail, place, move, refusals |
| registrations-race.test.ts | registration, seasons | parallel registers; register racing division removal |
| registrations-register.test.ts | registration | link page and register a child |
| registrations-window.test.ts | registration | open and close registration |
| registrations-withdraw-remove.test.ts | registration | withdraw and remove |
| review-fixes.test.ts | admin, seasons, teams, staff, coach | nobody confirms own acceptance, season copy drops coaches, team move keeps coaches, invite default role; GET /teams and /teams/:id |
| role-as-data.test.ts | staff, admin, seasons, teams, coach | a role defined as data gives access on staff, org, season, team and coach routes |
| rosters-bulk.test.ts | rosters | add players all or nothing |
| rosters-coach.test.ts | rosters, coach | GET /teams/:id roster for the coach |
| rosters-consistency.test.ts | rosters, registration, teams | withdraw/remove/move end the spot; team with players cannot move, archive or delete |
| rosters-guardian.test.ts | rosters, registration | child's registrations gain team and staff groups |
| rosters-isolation.test.ts | rosters, registration, coach, league, admin | rosters and team spots hidden across orgs, leagues, roles |
| rosters-notices.test.ts | rosters, notices | put-on, move, take-off: audit, activity, notices |
| rosters-org.test.ts | rosters, registration, teams | division roster, add players, team choice, counts |
| rosters-race.test.ts | rosters, registration | parallel put-ons, add players, withdraw |
| sc004-season-events.test.ts | seasons | one audit entry and activity line per season change |
| sc005-admin-gate.test.ts | admin, admin-mfa, seasons, teams, staff, coach | every admin route without a fresh check, as non-admin and as coach |
| sc005-events.test.ts | kids, guardian-invites, guardians, notices | one audit entry, notice and push per guardian event |
| sc006-admin-events.test.ts | admin, notices | one audit entry, notice and push per admin event |
| schedules-change-cancel-delete.test.ts | schedules | change, cancel, delete an event |
| schedules-coach.test.ts | schedules, coach | coach adds, changes, cancels practices; the coach view |
| schedules-consistency.test.ts | schedules, teams, seasons | team move/archive/delete and season dates with events |
| schedules-guardian.test.ts | schedules | child's schedule and event reads |
| schedules-isolation.test.ts | schedules, coach | events hidden across orgs, coaches, guardians |
| schedules-notices.test.ts | schedules, notices | notices, audit, activity for schedule saves |
| schedules-org.test.ts | schedules | schedule card, preview, refusals, season schedule |
| schedules-push.test.ts | schedules, notices | push for schedule notices and consent versions |
| schedules-race.test.ts | schedules | parallel changes and adds |
| schedules-repeat.test.ts | schedules | repeat and idempotent adds |
| seasons-copy.test.ts | seasons | copy-sources and create from last season |
| seasons-edit.test.ts | seasons | edit, archive, restore, delete season and division |
| seasons-idempotency.test.ts | seasons | replay of season create |
| seasons.test.ts | seasons | set up a season and divisions |
| staff-assign.test.ts | staff | assign staff to a team |
| staff-events.test.ts | staff, admin | audit and activity for staff changes and invite events |
| staff-invite.test.ts | staff, admin | staff invites via /admin/orgs/:id/invites, lookup, accept, confirm, roles |
| staff-notices.test.ts | staff, notices | notices and push to the coach concerned |
| staff-page.test.ts | staff | Staff page and org Staff row |
| staff-position.test.ts | staff | change a coach's position |
| staff-race.test.ts | staff | one head coach under races |
| staff-remove.test.ts | staff, coach | remove from team and staff, person page; access ends on /teams |
| standalone-org.test.ts | league, admin, notices, coach | org with no league, join/move/leave league, org page, notice per admin; GET /teams and /teams/:id as the coach |
| sweep.test.ts | auth | abandoned sign-up sweep (/me) |
| teams-copy.test.ts | teams, seasons | carry teams into a new season |
| teams-division-remove.test.ts | teams, seasons | remove a division that has teams |
| teams-edit.test.ts | teams | rename, move, archive, restore, delete a team |
| teams-events.test.ts | teams, seasons | audit and activity for team changes and a season copy |
| teams-idempotency.test.ts | teams, seasons | replay of add team and create season with teams |
| teams.test.ts | teams | add teams to divisions |

## Files with 3+ areas

- access-after-removal (5): removal/leave/hand-off and invite routes, /me, children, notices and push after access ends
- coach-isolation (6): every org route (org, seasons, teams, staff, invites, activity, MFA status) called as a coach, plus /teams
- me-teams (3): GET /me teams and admin counts, GET /mfa adminOrgCount
- office-staff-access (4): registrar/treasurer reach: seasons only; staff, people, invites, activity, admins, season/team writes refused
- office-staff-invite (3): registrar/treasurer invite via /admin/orgs/:id/invites, staff notices and push
- office-staff-remove (3): remove-from-staff by role and person, reset-mfa, one notice per change
- operator-cli (3): operator CLI: org, league, first-admin invite, org:join/leave-league, mfa:reset, admin:remove
- review-fixes (4): nobody confirms own acceptance, season copy drops coaches, team move keeps coaches, invite default role
- role-as-data (5): a role defined as data gives access on staff, org, season, team and coach routes
- rosters-consistency (3): withdraw/remove/move end the spot; team with players cannot move, archive or delete
- rosters-isolation (5): rosters and team spots hidden across orgs, leagues, roles
- rosters-org (3): division roster, add players, team choice, counts
- sc005-admin-gate (6): every admin route without a fresh check, as non-admin and as coach
- sc005-events (4): one audit entry, notice and push per guardian event
- schedules-consistency (3): team move/archive/delete and season dates with events
- standalone-org (3): org with no league, join/move/leave league, org page, notice per admin

## Hard calls

- `sc005-admin-gate`, `coach-isolation`, `org-isolation`, `office-staff-access`, `role-as-data`: every-route sweeps. Tagged with the areas of the routes they call and assert on; they also run in the core set.
- `operator-cli`: the CLI code maps to `admin`; tagged `admin-mfa` (mfa:reset) and `league` (league and org-league commands) because it asserts those commands' effects.
- `chat-membership`, `chat-isolation`: call staff, season, guardian and registration routes only to change or build the world, so tagged `chat` alone. A change to those routes does not select them, apart from the core set.
- `registrations-org`, `schedules-guardian`, `rosters-bulk`: archive, withdraw and registration calls are set-up there; one area each.
- `league-admin`: asserts the league admin's accept through `/admin-invites/accept` (admin) as well as `/admin/leagues`.
- `children-create` is `kids` only; `children-coedit` also asserts the child's activity and notices.
- No file is tagged `navigation` or `a11y`.
