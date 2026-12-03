# Migration 44: R3 diff (generated bodies vs `pg_get_functiondef` at migration 43)

Method: `defs.json` = `pg_get_functiondef` of every function in `app`, `ops` and `authz` on a database at migration 43.
The migration bodies were generated from it with named substitutions (exact-once, asserted). The check below re-reads the
written migration file, extracts each function and diffs it against the dump. It fails unless the 12 season/team commands
differ by exactly the gate line and every other changed line is one of those data-model 006 section 7.2 / 3.8 names.

| Function | Category | Lines removed | Lines added |
|---|---|---|---|
| `app.create_season` | gate line | 1 | 1 |
| `app.update_season` | gate line | 1 | 1 |
| `app.archive_season` | gate line | 1 | 1 |
| `app.restore_season` | gate line | 1 | 1 |
| `app.delete_season` | gate line | 1 | 1 |
| `app.add_division` | gate line | 1 | 1 |
| `app.update_division` | gate line | 1 | 1 |
| `app.remove_division` | gate line | 1 | 1 |
| `app.add_team` | gate line | 1 | 1 |
| `app.update_team` | gate line | 1 | 1 |
| `app.archive_team` | gate line | 1 | 1 |
| `app.restore_team` | gate line | 1 | 1 |
| `app.reshare_admin_invite` | gate line, section 8 payload | 2 | 2 |
| `app.revoke_admin_invite` | gate line, section 7.2 notice params, section 8 payload | 3 | 3 |
| `app.reject_admin_acceptance` | gate line, section 7.2 subject notice, section 8 payload | 4 | 10 |
| `app.remove_admin` | gate line, section 7.2 target must be an admin role, last-admin count | 3 | 3 |
| `app.leave_org` | gate line, section 7.2 caller membership is the admin-role one, last-admin count | 3 | 3 |
| `app.reset_admin_mfa` | gate line, section 7.2 target role must need MFA | 2 | 2 |
| `app.my_mfa_status` | section 7.2 admin_org_count | 1 | 2 |
| `app.admin_invite_awaiting_for_me` | section 7.2 org test | 1 | 1 |
| `app.subject_org_ids` | section 7.2 recipients/orgs | 1 | 1 |
| `app.notify_org_admins` | section 7.2 recipients | 1 | 1 |
| `app.notify_subject_orgs_admins` | section 7.2 recipients | 2 | 2 |
| `app.notify_admin` | section 3.8 params allowlist | 2 | 5 |
| `app.notice_purpose` | section 3.8 staff kinds | 1 | 2 |
| `app.record_consent_for` | section 3.8 staff wording versions | 0 | 4 |
| `ops.create_admin_invite` | section 7.2 already has an admin | 1 | 1 |
| `ops.remove_admin` | section 7.2 target must be an admin-role membership | 0 | 3 |
| `ops.restore_admin` | section 7.2 target must be an admin-role membership | 1 | 1 |
| `ops.list_orgs` | section 7.2 admin-role count | 2 | 2 |
| `ops.org_overview` | section 7.2 admin-role rows only | 2 | 2 |
| `app.write_org_audit` | section 8: team, season and division of a team-scoped invite on its entries | 3 | 8 |
| `app.dispatch_claim` | result gains notice_kind (drop and create) | 4 | 4 |
| `app.delete_team` (migration 45) | gate line, section 7.3 SM032 and ended rows (migration 45) | 3 | 14 |

Result: 34 re-created functions checked, 0 unexpected differences. The 12 season/team commands differ by the gate line only.

## Changed lines outside the gate-only set

Each block lists the old line(s) (`-`) and the new line(s) (`+`) of one function; everything else in its body is byte-identical to migration 43.

### `app.reshare_admin_invite`

```diff
-  perform app.require_org_admin_mfa(v.organization_id);
-    p_after => jsonb_build_object('expiresAt', v_expires));
+  perform app.require_permission(v.organization_id, 'staff.manage');
+    p_after => jsonb_build_object('expiresAt', v_expires) || app.invite_snapshot(v));
```

### `app.revoke_admin_invite`

```diff
-  perform app.require_org_admin_mfa(v.organization_id);
-      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'revoked')),
-    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name));
+  perform app.require_permission(v.organization_id, 'staff.manage');
+      p_before => jsonb_build_object('status', 'pending'), p_after => jsonb_build_object('status', 'revoked') || app.invite_snapshot(v)),
+    jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name) || app.invite_notice_params(v));
```

### `app.reject_admin_acceptance`

```diff
-  perform app.require_org_admin_mfa(v.organization_id);
-    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected'));
-  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name);
-  perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', v.organization_id, v.id, v_audit, v_params);
+  perform app.require_permission(v.organization_id, 'staff.manage');
+    p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected') || app.invite_snapshot(v));
+  v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name) || app.invite_notice_params(v);
+  if exists (select 1 from app.role r where r.key = v.role and r.scope = 'team') then
+    perform app.notify_staff(v.accepted_by_adult_id, 'staff_invite_rejected', v.organization_id, null, v_audit,
+      jsonb_build_object('orgName', (select o.name from app.organization o where o.id = v.organization_id),
+                         'roleLabel', (select r.label from app.role r where r.key = v.role)));
+  else
+    perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_rejected', 'subject', v.organization_id, v.id, v_audit, v_params);
+  end if;
```

### `app.remove_admin`

```diff
-  perform app.require_org_admin_mfa(m.organization_id);
-  if m.adult_id = v_actor then
-                  where x.organization_id = m.organization_id and x.role = 'org_admin' and x.status = 'active'
+  perform app.require_permission(m.organization_id, 'staff.manage');
+  if m.adult_id = v_actor or not app.role_is_admin(m.role) then
+                  where x.organization_id = m.organization_id and app.role_is_admin(x.role) and x.status = 'active'
```

### `app.leave_org`

```diff
-  perform app.require_org_admin_mfa(p_org);
-   where x.organization_id = p_org and x.adult_id = v_actor and x.role = 'org_admin' and x.status = 'active' for update;
-                  where x.organization_id = p_org and x.role = 'org_admin' and x.status = 'active' and x.id <> m.id) then
+  perform app.require_permission(p_org, 'staff.manage');
+   where x.organization_id = p_org and x.adult_id = v_actor and app.role_is_admin(x.role) and x.status = 'active' for update;
+                  where x.organization_id = p_org and app.role_is_admin(x.role) and x.status = 'active' and x.id <> m.id) then
```

### `app.reset_admin_mfa`

```diff
-  perform app.require_org_admin_mfa(m.organization_id);
-  if m.adult_id = v_actor then
+  perform app.require_permission(m.organization_id, 'admin_mfa.manage');
+  if m.adult_id = v_actor or not app.role_requires_mfa(m.role) then
```

### `app.my_mfa_status`

```diff
-    select (select count(*)::int from authz.my_admin_org_ids()),
+    select (select count(distinct m.organization_id)::int from app.membership m
+             where m.adult_id = v_actor and m.status = 'active' and app.role_requires_mfa(m.role)),
```

### `app.admin_invite_awaiting_for_me`

```diff
-       and i.organization_id in (select authz.my_admin_org_ids())
+       and i.organization_id in (select authz.my_org_ids_holding('staff.manage'))
```

### `app.subject_org_ids`

```diff
-                    and m.status = 'active' and m.role = 'org_admin')
+                    and m.status = 'active' and app.role_requires_mfa(m.role))
```

### `app.notify_org_admins`

```diff
-     where m.organization_id = p_org and m.status = 'active' and m.role = 'org_admin'
+     where m.organization_id = p_org and m.status = 'active' and app.role_is_admin(m.role)
```

### `app.notify_subject_orgs_admins`

```diff
-                              and m2.status = 'active' and m2.role = 'org_admin')
-             where m.organization_id = any (v_orgs) and m.status = 'active' and m.role = 'org_admin') a
+                              and m2.status = 'active' and app.role_holds_permission(m2.role, 'admin_mfa.manage'))
+             where m.organization_id = any (v_orgs) and m.status = 'active' and app.role_holds_permission(m.role, 'admin_mfa.manage')) a
```

### `app.notify_admin`

```diff
-        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind']))
-     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator'])) then
+        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind',
+                         'roleLabel', 'teamName', 'seasonName', 'positionLabel']))
+     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator']))
+     or exists (select 1 from jsonb_each(p_params) e
+                 where e.key in ('roleLabel', 'teamName', 'seasonName', 'positionLabel') and jsonb_typeof(e.value) <> 'string') then
```

### `app.notice_purpose`

```diff
-  select case when p_kind::text like 'admin\_%' or p_kind::text in ('org_renamed', 'league_renamed')
+  select case when p_kind::text like 'staff\_%' then 'staff_notices'::app.consent_purpose
+              when p_kind::text like 'admin\_%' or p_kind::text in ('org_renamed', 'league_renamed')
```

### `app.record_consent_for`

```diff
+  if p_purpose = 'staff_notices'
+     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1']) then
+    raise exception 'validation_failed' using errcode = 'SM009';
+  end if;
```

### `ops.create_admin_invite`

```diff
-              where m.organization_id = p_org and m.role = 'org_admin' and m.status = 'active') then
+              where m.organization_id = p_org and app.role_is_admin(m.role) and m.status = 'active') then
```

### `ops.remove_admin`

```diff
+  if not app.role_is_admin(m.role) then
+    raise exception 'not_eligible_target' using errcode = 'SM015';
+  end if;
```

### `ops.restore_admin`

```diff
-  if m.status = 'active' or exists (select 1 from app.membership x
+  if m.status = 'active' or not app.role_is_admin(m.role) or exists (select 1 from app.membership x
```

### `ops.list_orgs`

```diff
-             where m.organization_id = o.id and m.status = 'active' and m.role = 'org_admin'),
-             where i.organization_id = o.id
+             where m.organization_id = o.id and m.status = 'active' and app.role_is_admin(m.role)),
+             where i.organization_id = o.id and app.role_is_admin(i.role)
```

### `ops.org_overview`

```diff
-     where m.organization_id = p_org and m.status = 'active' and m.role = 'org_admin'
-     where i.organization_id = p_org
+     where m.organization_id = p_org and m.status = 'active' and app.role_is_admin(m.role)
+     where i.organization_id = p_org and app.role_is_admin(i.role)
```

### `app.write_org_audit`

```diff
-declare v_request uuid; v_id bigint;
-                           subject_adult_id, membership_id, invite_id, league_id, organization_ids, before, after)
-          p_action, p_subject, p_membership, p_invite, p_league, p_org_ids, p_before, p_after)
+declare v_request uuid; v_id bigint; v_team uuid; v_season uuid; v_division uuid;
+  if p_invite is not null then
+    select t.id, t.season_id, t.division_id into v_team, v_season, v_division
+      from app.admin_invite i join app.team t on t.id = i.team_id where i.id = p_invite;
+  end if;
+                           subject_adult_id, membership_id, invite_id, league_id, organization_ids, team_id, season_id, division_id,
+                           before, after)
+          p_action, p_subject, p_membership, p_invite, p_league, p_org_ids, v_team, v_season, v_division, p_before, p_after)
```

### `app.dispatch_claim`

```diff
-CREATE OR REPLACE FUNCTION app.dispatch_claim(p_limit integer)
- RETURNS TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean)
-    select d.id, d.notice_id, r.expo_push_token as token,
-  select i.id, i.token, i.notice_id, i.granted
+CREATE FUNCTION app.dispatch_claim(p_limit integer)
+ RETURNS TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind)
+    select d.id, d.notice_id, n.kind as kind, r.expo_push_token as token,
+  select i.id, i.token, i.notice_id, i.granted, i.kind
```

### `app.delete_team (migration 45)`

```diff
-declare v_actor uuid; t app.team; s app.season; d app.division;
-  perform app.require_org_admin_mfa(p_org);
-    jsonb_build_object('seasonName', s.name, 'divisionId', d.id, 'divisionName', d.name, 'teamId', t.id, 'name', t.name), null);
+declare v_actor uuid; t app.team; s app.season; d app.division; v_open bigint; v_ended bigint;
+  perform app.require_permission(p_org, 'season_setup.manage');
+  select (select count(*) from app.team_assignment a where a.team_id = t.id and a.status = 'active')
+       + (select count(*) from app.admin_invite i
+           where i.team_id = t.id
+             and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) in ('pending', 'awaiting_confirmation'))
+    into v_open;
+  if v_open > 0 then
+    raise exception 'team_has_staff' using errcode = 'SM032', detail = v_open::text;
+  end if;
+  select count(*) into v_ended from app.team_assignment a where a.team_id = t.id and a.status = 'ended';
+  delete from app.team_assignment where team_id = t.id and status = 'ended';
+    jsonb_build_object('seasonName', s.name, 'divisionId', d.id, 'divisionName', d.name, 'teamId', t.id, 'name', t.name,
+                       'endedStaffCount', v_ended), null);
```

## Not covered by the diff (and why)

- **New helpers** in migration 44 (`app.role_holds_permission`, `app.invite_snapshot`, `app.invite_notice_params`, `app.notify_staff`) and in 45
  (`position_label`, `position_snapshot`, `role_snapshot`, `assignment_snapshot`, `team_notice_params`, `write_staff_audit`, `head_slot_taken`): no earlier body.
- **Re-signed or rewritten in migration 45** (data-model 7.3 changes their signature or logic, so there is no gate-only diff):
  `create_admin_invite`, `lookup_admin_invite`, `get_admin_acceptance`, `confirm_admin_acceptance` (drop and create) and
  `accept_admin_invite`, `decline_admin_invite` (create or replace, 002 logic kept, the 7.3 rules added). Pinned by pgTAP 056, 069, 044, 071.
- **Unchanged on purpose**: `app.mfa_record_enrollment` (its `app.role_requires_mfa(m.role)` call now resolves to the text overload),
  `ops.rename_league` / `ops.rename_org` (still address the org_admin role, which is the only admin role today), the audit writers other than
  `write_org_audit`.

## Reproduce

On a database at migration 43 (`supabase db reset`, then stop before 44): dump `pg_get_functiondef` for every function in `app`, `ops`, `authz`;
generate migration 44 (and the `delete_team` body of 45) by applying the exact-once substitutions listed in the blocks above; then re-read the
migration files and diff each body against the dump with the whitelist described at the top. The scripts were kept out of the repo (they are one-off
tooling); this file is the record.
