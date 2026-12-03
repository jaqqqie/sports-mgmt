# Quickstart: Office staff (007)

How to run and check this slice locally. Setup, operator commands and MFA are as in [006's quickstart](../006-staff-roles/quickstart.md) and the slices it links. Design detail is in [plan.md](plan.md), [data-model.md](data-model.md) and [contracts/api.md](contracts/api.md).

## 1. What's new to set up

- **Nothing to install or configure.** There is no new dependency, env variable or config change.
- Apply migrations 50–54 after pulling the branch:

```bash
pnpm exec supabase db reset          # then re-run 001's and 002's env snippets (the reset drops the role passwords)
pnpm exec supabase db query "select key, label, needs_mfa, scope, sort_order from app.role order by sort_order"
# expect: org_admin 10, registrar 12, treasurer 14, coach 20; registrar and treasurer need MFA, org scope
pnpm exec supabase db query "select role_key, permission_key from app.role_permission where role_key in ('registrar','treasurer')"
# expect: each with season_setup.read only
```

## 2. Checks that need no simulator

```bash
scripts/verify --quick                    # lint, types, unit, jest; pgTAP too if the stack is up
pnpm --filter @sm/e2e e2e:validate        # new and changed flows parse; NOT run (simulator paused)
VERIFY_E2E=0 scripts/verify               # everything except e2e; not green by definition
```

Expected, in addition to everything from 006:
- **pgTAP:** `024` (4 roles, the admin-area CHECK), `037` (registrar and treasurer in the gate matrix, wider role-literal scan), `039` (fingerprints) and the new `072_office_access` and `073_office_removal`.
- **API:** `office-staff.test.ts`, the changed `role-as-data.test.ts`, and `me` (flags).
- **jest:** `staff-page` (O2 cards), `staff-member` (role cards, Remove as, second step), `admin-gate` (no admin-updates prompt for office staff), `account` (toggles), `admin-accept-invite` (description, org-wide alerts prompt), `seasons-card` and `team-page` (no write controls without `season_setup.manage`), and the read-only season, division and team screens with a registrar fixture.
- **domain:** `orgActivity.test.ts` (role_removed, multi-role removed) and `staff.test.ts` (`officeRowText`).

## 3. The database rules by hand

As the owner, in `pnpm exec supabase db query`. pgTAP `024` and `072` are the full checks, and they leave nothing behind.

```sql
-- FR-003: an admin-area permission must need MFA
update app.permission set needs_mfa = false where key = 'season_setup.read';   -- ERROR 23514 permission_admin_area_needs_mfa
-- FR-004 (006) still holds for the new rows
update app.role set needs_mfa = false where key = 'registrar';                   -- ERROR SM031 at commit
update app.role set needs_mfa = false where key = 'treasurer';                   -- ERROR 23514 role_mfa_named_pin
```

## 4. A registrar by hand (API only, no simulator)

1. As Dana (admin, MFA fresh): `POST /v1/admin/orgs/{org}/invites` with `role: "registrar"` (006 body). The share message reads "… invited you to be a registrar on …".
2. As the invitee: `POST /v1/admin-invites/accept` with the token. Then, as Dana: `POST /v1/admin/invites/{inviteId}/confirm`.
3. As the invitee, `GET /v1/me` should show `admin.orgCount: 1`, `admin.receivesUpdates: false`, `teams.memberOrgCount: 1`. `GET /v1/notices` holds `staff_confirmed` with the second-step sentence.
4. Still as the invitee, without MFA: `GET …/seasons` answers `403 mfa_required`. After enrolling and passing the check it answers 200. `GET …/staff`, `…/activity` and `…/people/{id}` answer 404. Any `POST` under `…/seasons` answers 404.
5. As Dana: `POST …/people/{adultId}/remove-from-staff` with the expected ids answers 204, and the activity shows "… removed … from staff (was registrar)". Repeating the call answers 410.
