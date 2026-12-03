# Data model: Office staff (registrar and treasurer)

Binding for the implementing lanes. This extends `specs/006-staff-roles/data-model.md`; anything not named here is unchanged. Migrations 50–54 are new files; 1–49 are untouched.

## 1. No new tables or columns

Nothing personal is stored (Principle II). Changes:

| Object | Change | Migration |
|---|---|---|
| `app.notice_kind` | `+ 'staff_role_removed'` | 50 |
| `audit.entry_action_check` | `+ 'staff.role_removed'` (the 006 list plus one) | 50 |
| `app.permission` | `+ constraint permission_admin_area_needs_mfa check (area <> 'admin' or needs_mfa)` | 51 |
| `app.role` rows | `+ registrar`, `+ treasurer` via `ops.define_role` (2 `role.defined` audit entries, operator) | 51 |
| functions | `app.confirm_admin_invite` and `app.reject_admin_acceptance` (re-created, subject notice by admin role) | 52 |
| functions | `app.remove_staff` (re-created), `app.remove_person_from_staff` (new) | 53 |
| functions | `ops.rename_league` (re-created) | 54 |

`alter type … add value` must commit before use, so it goes in its own migration (50), as 006 did in 36.

## 2. Role rows (migration 51)

```sql
alter table app.permission add constraint permission_admin_area_needs_mfa check (area <> 'admin' or needs_mfa);

select ops.define_role('registrar', 'Registrar', 'Registrars',
  'Sees seasons, divisions and teams. Registrations and eligibility documents come later. Needs the Face ID step.',
  true, 'org', true, null, null, 12::smallint, array['season_setup.read']::app.permission_key[]);
select ops.define_role('treasurer', 'Treasurer', 'Treasurers',
  'Sees seasons, divisions and teams. Payments and reports come later. Needs the Face ID step.',
  true, 'org', true, null, null, 14::smallint, array['season_setup.read']::app.permission_key[]);
```

- The keys appear only in this migration and in tests. `scripts/checks/no-role-literals.sh` covers server and shared code, and the pgTAP scan (§6) covers functions and policies.
- `role_mfa_named_pin` already holds for `treasurer`. The deferred trigger holds for both (an MFA permission requires `needs_mfa`).
- Neither holds `staff.manage`, so neither is an admin role (ADR 0015). They count toward the 100 staff limit and fall outside 002's admin rules.

## 3. Commands (migrations 52–54; one file per story so lanes don't share one)

### 3.1 `app.remove_staff(p_org uuid, p_membership uuid, p_expected_assignment_ids uuid[]) returns void`: Remove as <role>

One change to 006's order: before locking the target, it locks **all** of the adult's active non-admin memberships in the org, `order by id for update`. Two concurrent removals of one person's two roles then wait on the same first row instead of deadlocking. The target is among the rows locked. The rest is 006's (SM023, SM015, SM009 and SM022 as before), then:

```text
v_left := exists (active membership of m.adult_id in p_org, id <> m.id, not app.role_is_admin(role))   -- rows already locked
if v_left:
  audit 'staff.role_removed'  before {status:'active', role: snapshot}  after {status:'removed', role: snapshot, teams: [...]}
  notify_staff(adult, 'staff_role_removed', org, null, audit, {actorName, orgName, roleLabel})
else:
  audit 'staff.removed' (006 payload, unchanged)
  notify_staff(adult, 'staff_removed', …) (unchanged)
```

Lock order: every command that ends a non-admin membership locks the person's non-admin memberships in id order before anything else. This covers `remove_staff`, `remove_person_from_staff` and 006's `step_down`. Step down locks only assignments, so it doesn't change. Concurrent calls on one person run one after the other without deadlock. A test pins the race (§6).

### 3.2 `app.remove_person_from_staff(p_org uuid, p_adult uuid, p_expected_membership_ids uuid[], p_expected_assignment_ids uuid[]) returns void`: Remove from staff

```text
v_actor := app.require_actor()
perform app.require_permission(p_org, 'staff.manage')            -- SM001 / SM016
lock: select … from app.membership where organization_id = p_org and adult_id = p_adult
        and status = 'active' and not app.role_is_admin(role) order by id for update
if none: raise 'gone' SM023
if sorted(ids) <> sorted(distinct p_expected_membership_ids): raise 'edit_conflict' SM022
lock their active assignments (order by id for update)
if sorted(ids) <> sorted(distinct p_expected_assignment_ids): raise 'edit_conflict' SM022
end assignments: status 'ended', ended_reason 'left_staff', ended_by_adult_id v_actor
end memberships: status 'removed', ended_by_kind 'adult', ended_by_adult_id v_actor
audit 'staff.removed' (one entry, subject p_adult, membership = null)
   before {status:'active', roles:[snapshot…]}
   after  {status:'removed', roles:[snapshot…], teams:[{teamId, name, seasonName, role, position}…]}
notify_staff(p_adult, 'staff_removed', p_org, null, audit, {actorName, orgName, roleLabel: null})
```

- `roles` is in role `sort_order`; `teams` is ordered as in 006 (season start, team name).
- `p_adult = v_actor` is allowed, consistent with 006, where an admin may remove their own coach role. The admin role is never touched, so 002's last-admin rule is unaffected.
- Grants: as every 006 command: `authenticated` (which `api_service` belongs to), never `anon`.

### 3.3 `app.confirm_admin_invite` and `app.reject_admin_acceptance`: subject notice by admin role

Only the subject's notice changes (research R3):

| Branch | Subject notice now | Subject notice after |
|---|---|---|
| admin role (any scope) | `admin_acceptance_confirmed` / `…_rejected` (audience subject) | unchanged |
| non-admin, team scope | `staff_confirmed` / `staff_invite_rejected` | unchanged |
| non-admin, org scope | `admin_acceptance_confirmed` / `…_rejected` | `staff_confirmed` / `staff_invite_rejected`, params `{actorName, orgName, roleLabel, needsMfa, position: null, isAdminRole: false}`, team null |

Admins' notices (`notify_org_admins`) are unchanged. The bodies are copied from migration 49 (confirm) and 47 (reject), with only the branch condition changed. The pgTAP function fingerprints in `039` are updated with them.

### 3.4 `ops.rename_league`

Re-created from migration 23 with `app.role_is_admin(m.role)` in both places it reads `m.role = 'org_admin'`. Same recipients.

## 4. Reads (API, no new SQL function required)

- **`StaffMember.memberships[].secondStep`**: for a membership whose role `needs_mfa`, when the caller holds `admin_mfa.manage` in the org, it is `exists(active mfa_factor for adult)` mapped to `set_up` or `not_set_up`. Otherwise null. It is read in the caller's transaction, so `mfa_factor` RLS (`my_mfa_managed_adult_ids`) applies. No definer function is needed.
- **`StaffMember.can.removeRole`**: `staff.manage` usable and at least 2 non-admin memberships.
- **`MeResponse.admin.receivesUpdates`**: `exists (active membership of me where app.role_is_admin(role))`.
- **`MeResponse.teams.memberOrgCount`**: distinct orgs where I hold an active membership with `not app.role_is_admin(role)`. It was team-scoped roles only.

## 5. Audit payloads and activity (FR-015, SC-005)

| Action | Payload | Activity line |
|---|---|---|
| `staff.role_removed` (new) | as 006's `staff.removed`: `role` snapshot (+ `teams` for a team role) | org-wide role: "Dana Whitfield removed Priya Natarajan as registrar". Team role: "Dana Whitfield removed Priya Natarajan as coach (was coach of K–2nd Navy)" |
| `staff.removed` (006, single `role`) | unchanged | unchanged: "(was registrar)", "(was coach of …)" |
| `staff.removed` (007, `roles` array) | `roles[]` + `teams[]` with `role` per team | "Dana Whitfield removed Priya Natarajan from staff (was registrar, and coach of K–2nd Navy)". One role: identical to the single-role line |

List joining: one item → as is. Two → "A, and B". Three or more → "A, B, and C". Each item is the lower-case label, plus " of <teams>" for a team role with teams (006 `listAnd` for the teams).

Notice text (in app; push text carries no names, 001 FR-024):
- `staff_confirmed`, org-wide: "Dana Whitfield confirmed you as registrar of Boerne Youth Chargers. You'll set up your second sign-in step next time you open Admin." The second sentence appears only when `needsMfa`. Push: 006's constant "You've joined a club's staff. Open the app to see it."
- `staff_role_removed`: "Dana Whitfield removed you as registrar of Boerne Youth Chargers." Push: "Your staff role changed. Open the app to see it." (the same constant as `staff_removed`)
- `staff_removed` with `roleLabel: null`: 006's "Dana Whitfield removed you from the staff of Boerne Youth Chargers."
- `staff_invite_rejected`, org-wide: "Your registrar invite for Boerne Youth Chargers wasn't confirmed." (006 text).

## 6. Tests the data model needs (for the tasks)

- **pgTAP `024`:**
  - the role count becomes 4 (registrar, treasurer);
  - the treasurer pin tests insert a fresh key (`treasurer` now exists): change them to update the existing row to `needs_mfa = false` and expect `23514`;
  - new: the `permission_admin_area_needs_mfa` CHECK refuses `insert … ('x', …, false, 'admin')` and an update of an admin-area permission to `needs_mfa = false`.
- **pgTAP `037`:**
  - registrar and treasurer rows in the permission-gate matrix;
  - the role-literal scan widens to `app` and `ops` functions, except `ops.define_role` and `ops.retire_role` bodies, which name no role key anyway.
- **pgTAP new `072_office_access.sql` (confirm/reject notices, isolation) and `073_office_removal.sql` (removals, race):**
  - remove_staff picks `staff.role_removed` or `staff.removed`;
  - remove_person_from_staff ends all memberships with one entry, gives 409 on changed sets and 410 on none, and never touches the admin role;
  - confirm and reject send staff kinds to non-admin org-wide subjects;
  - registrar and treasurer isolation over 3 orgs in 2 leagues (SC-003): season setup only after MFA, every write refused, no staff, invite contact, activity, audit or MFA rows.
- **006 world:** unchanged. The new `tests.seed_office()` (R13) adds registrar Priya (also assistant coach on a K–2nd team) and treasurer Tom per seeded org, inside the new tests only. Tom has an MFA factor and Priya none.
- **API integration:**
  - `role-as-data.test.ts:366-389` changes as in `024`;
  - new `office-staff.test.ts` with route-level isolation, both removal routes, 409/410, notices and their push purposes, `me` flags;
  - a race: concurrent Remove as on a person's two roles leaves exactly one `staff.removed` and one `staff.role_removed`.

## 7. Built beyond §1 (recorded 2026-12-03, converge T051 and review fixes)

- **Migration 52 also re-creates:**
  - `app.accept_admin_invite`: no subject notice for a non-admin role;
  - `app.record_consent_for`: `push.staff_notices.invite_org.v1`;
  - `app.notify_admin`: params whitelist gains `needsMfa`, a null `roleLabel`, `scope` and `actorElsewhere`;
  - `app.lookup_admin_invite`: dropped and re-created with a new column `role_is_admin`; the already-held states return the invite's role;
  - `app.invite_notice_params`: role label for org-wide non-admin roles (T058).
- **Migration 53:** removals compare only non-archived assignments, and frozen ones still end (T057).
- **Migration 55:** `app.notify_subject_orgs_admins` masks the actor for recipient orgs the actor never belonged to (T059).
- **Grants:** as every 006 command (`authenticated`; `api_service` is NOINHERIT and runs each request as `authenticated`).
