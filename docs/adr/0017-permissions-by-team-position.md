# 0017. Permissions held by team position

- Status: Accepted (2026-12-06, 011 plan gate)
- Date: 2026-12-06
- Feature: specs/011-schedules
- Extends: [0015](0015-roles-and-permissions-as-data.md)

## Context

- 011 FR-008: the team's **head coach** adds, changes, cancels and deletes practices; assistants don't. The permission must be given to "a coach in the head position" **as data**, so giving it to assistants later, or taking it away, needs no code or policy change.
- ADR 0015 gives permissions to roles (`app.role_permission`). A team-scoped role is held per team through `app.team_assignment`, whose `position` (`head | assistant`, enum `app.team_position`) is null exactly when the role has no positions. One membership covers many teams, and an adult can be head of one team and assistant of another under the same role.
- Fourteen live functions read `role_permission` (011 research F1). Most of them answer org-wide questions: `my_org_ids_with`, `has_permission`, `require_permission`, the Admin area, and the league helpers. Only `authz.my_team_ids_with` answers "which teams".

## Decision

- **A second link table, `app.role_position_permission(role_key, position, permission_key)`**, primary key over all three. Like `role_permission`, it is product data: everyone signed in can read it, and only the operator writes it.
- **Only `authz.my_team_ids_with(permission)` reads it.** A team counts when the adult's active assignment there is in a role that holds the permission, **or** whose position on that team holds it. The team and season must not be archived (unchanged). Every org-wide helper ignores the table, so a position permission can never grant anything outside the teams where the adult holds that position.
- **`app.assert_role_definitions` keeps the data sane** (deferred, at commit). A position row is allowed only:
  - for a team-scoped role that has positions;
  - for a `teams`-area permission;
  - never for `own_teams.read`, so the Teams tab's definition of a coach stays role-wide;
  - never for `own_team_schedules.read`, so every coach on a team reads its schedule;
  - with the same MFA rule as role-wide permissions.
- **The operator writes it** with `ops.define_role_positions(role, head[], assistant[])`. It writes one `role.changed` audit entry. `ops.role_definition_json` includes `positionPermissions` only for roles that have any.
- **The live read is the check.** Changing an assignment's position (`set_staff_position`) moves the permission on the next statement, with nothing cached (ADR 0002).
- First use (011): the coach role's `head` position holds `own_team_practices.manage`.

## Alternatives considered

- **A nullable `position` column on `role_permission`**: one table, but its primary key changes, and each of the fourteen readers would need `and position is null`. If one were missed, or a later slice added a reader without it, a head-only permission would be granted org-wide. That is a silent privilege bug in every future reader.
- **A separate "head coach" role**: a head is a position on one team, not a role. A role change would need an invite, and one adult couldn't be head here and assistant there under one membership.
- **Checking `position = 'head'` in the commands**: code, not data. FR-008 forbids it, and moving the permission to assistants would need a release.
- **Per-assignment permission overrides** (grant this coach on this team): more flexible, but no one has asked for it. It would also make access depend on one-off rows that no role description explains.

## Consequences

- Giving the practice permission to assistants (or taking it from heads) is one `ops.define_role_positions` call in a migration. 011's pgTAP `039` proves it with no code or policy change.
- Any future team-level permission can be position-scoped the same way. Org-level permissions can't, by construction.
- Team-scoped checks must use `my_team_ids_with` (or a function built on it). A new helper that reads `role_permission` directly for a team question would miss position permissions. Reviews check this.
- `own_team_schedules.read` is never granted by position (`assert_role_definitions` rule 8, 011 data-model §2.3). Schedule notices and the cancel sheet's coach count find a team's coaches through the role-wide grant, so a position-only grant would leave some coaches out.
- The roles list the app reads (`RoleDefinition.permissions`) still shows role-wide permissions only. A screen that ever needs to describe position permissions adds them to that schema.

## Amendment (Accepted, 012 plan gate, 2026-12-07, specs/012-team-chat)

- **Second use**: the coach role's `head` position holds `own_team_chat.moderate` (remove any post in my team's room). It is checked with `authz.my_team_ids_with`, so it follows `set_staff_position` on the next statement, and giving it to assistants is one `ops.define_role_positions` call.
- **`own_team_chat.participate` is never granted by position** (`assert_role_definitions`). Room membership must be computable without a session (pushes are decided by the dispatcher) and must include archived teams (read-only rooms stay readable), so `app.chat_member_rooms(adult)` reads `role_permission` and `team_assignment` directly. That is the case this ADR's consequences warn about ("a new helper that reads `role_permission` directly for a team question would miss position permissions"). The refusal makes it safe, as rule 8 does for `own_team_schedules.read`.
- Any later sessionless or archive-including team reader follows the same pattern: refuse position grants of the permission it reads, or read `role_position_permission` too.
