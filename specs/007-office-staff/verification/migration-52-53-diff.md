# Migrations 52, 53 and 55: diff of re-created bodies against their previous live definitions (T056)

Method: the previous definition of five functions is their `pg_get_functiondef` dump on the local database before the migration that re-creates them. For the other four the previous text is the current live text with the migration's named substitutions reversed (each asserted to match exactly once), because their earlier dump was not kept. The `+` side is the live definition after `supabase db reset`. `app.remove_person_from_staff` (53) is new and has no previous definition.

| Migration | Function | Change | Previous text from | Lines removed | Lines added |
|---|---|---|---|---|---|
| 52 | `app.confirm_admin_acceptance` | org-wide non-admin subject gets staff_confirmed (params with needsMfa and scope org) instead of admin_acceptance_confirmed (3.3, T061) | dump before 52 | 1 | 9 |
| 52 | `app.reject_admin_acceptance` | branch condition: not role_is_admin instead of scope = 'team' | dump before 52 | 1 | 1 |
| 52 | `app.accept_admin_invite` | subject notice only for an admin role | dump before 52 | 1 | 1 |
| 52 | `app.record_consent_for` | adds wording version push.staff_notices.invite_org.v1 | dump before 52 | 1 | 1 |
| 53 | `app.remove_staff` | locks all non-admin memberships first; staff.role_removed vs staff.removed; compares visible assignments only (T057) | dump before 53 | 13 | 38 |
| 52 | `app.notify_admin` | whitelist gains needsMfa, scope (org or team), actorElsewhere; roleLabel may be JSON null | live text with this migration's substitutions reversed | 3 | 7 |
| 52 | `app.invite_notice_params` | roleLabel and isAdminRole for every non-admin role, org-wide included (T058) | live text with the substitution reversed | 1 | 1 |
| 52 | `app.lookup_admin_invite` | already_admin / already_on_team return the role; new column role_is_admin (function dropped and re-created) | live text with the changes reversed; the live definition was printed before the edit | 5 | 5 |
| 55 | `app.notify_subject_orgs_admins` | actorElsewhere masking per recipient org (T059) | live text with the changes reversed; equals migration 44's body | 2 | 9 |

## app.confirm_admin_acceptance (migration 52)

```diff
--- before
+++ after
@@ -44,5 +44,13 @@
       p_after => jsonb_build_object('status', 'confirmed') || app.invite_snapshot(v)
                  || jsonb_build_object('teamArchived', false, 'membershipReused', false, 'assignmentId', null));
-    perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_confirmed', 'subject', v.organization_id, v.id, v_audit, v_params);
+    if app.role_is_admin(v.role) then
+      perform app.notify_admin(v.accepted_by_adult_id, 'admin_acceptance_confirmed', 'subject', v.organization_id, v.id, v_audit, v_params);
+    else
+      -- an org-wide non-admin role (registrar, treasurer): the same staff notice a coach gets, with no team (007 data-model 3.3)
+      perform app.notify_staff(v.accepted_by_adult_id, 'staff_confirmed', v.organization_id, null, v_audit,
+        jsonb_build_object('actorName', app.display_name(v_actor),
+                           'orgName', (select o.name from app.organization o where o.id = v.organization_id),
+                           'roleLabel', r.label, 'needsMfa', r.needs_mfa, 'scope', 'org', 'position', null, 'isAdminRole', false));
+    end if;
     perform app.notify_org_admins(v.organization_id, 'admin_acceptance_confirmed', 'admin',
       array[v_actor, v.accepted_by_adult_id], v.id, v_audit, v_params);
```

## app.reject_admin_acceptance (migration 52)

```diff
--- before
+++ after
@@ -21,5 +21,5 @@
     p_before => jsonb_build_object('status', 'awaiting_confirmation'), p_after => jsonb_build_object('status', 'rejected') || app.invite_snapshot(v));
   v_params := jsonb_build_object('actorName', app.display_name(v_actor), 'subjectName', v.invitee_name) || app.invite_notice_params(v);
-  if exists (select 1 from app.role r where r.key = v.role and r.scope = 'team') then
+  if not app.role_is_admin(v.role) then
     perform app.notify_staff(v.accepted_by_adult_id, 'staff_invite_rejected', v.organization_id, null, v_audit,
       jsonb_build_object('orgName', (select o.name from app.organization o where o.id = v.organization_id),
```

## app.accept_admin_invite (migration 52)

```diff
--- before
+++ after
@@ -76,5 +76,5 @@
     p_after => jsonb_build_object('status', 'awaiting_confirmation') || app.invite_snapshot(v));
   perform app.notify_org_admins(v.organization_id, 'admin_acceptance_awaiting_confirmation', 'admin', null, v.id, v_audit, v_params);
-  if r.scope <> 'team' then
+  if app.role_is_admin(v.role) then
     perform app.notify_admin(v_actor, 'admin_acceptance_awaiting_confirmation', 'subject', v.organization_id, v.id, v_audit, v_params);
   end if;
```

## app.record_consent_for (migration 52)

```diff
--- before
+++ after
@@ -15,5 +15,5 @@
   end if;
   if p_purpose = 'staff_notices'
-     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1']) then
+     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1', 'push.staff_notices.invite_org.v1']) then
     raise exception 'validation_failed' using errcode = 'SM009';
   end if;
```

## app.remove_staff (migration 53)

```diff
--- before
+++ after
@@ -6,8 +6,8 @@
 AS $function$
 declare
-  v_actor uuid := app.require_actor(); m app.membership%rowtype; v_ids uuid[]; v_teams jsonb; v_audit bigint;
+  v_actor uuid := app.require_actor(); m app.membership%rowtype; v_ids uuid[]; v_teams jsonb; v_audit bigint; v_left boolean;
 begin
   perform app.require_permission(p_org, 'staff.manage');
-  select * into m from app.membership x where x.id = p_membership and x.organization_id = p_org and x.status = 'active' for update;
+  select * into m from app.membership x where x.id = p_membership and x.organization_id = p_org and x.status = 'active';
   if not found then
     raise exception 'gone' using errcode = 'SM023';
@@ -16,9 +16,21 @@
     raise exception 'not_eligible_target' using errcode = 'SM015';
   end if;
+  -- 007: lock ALL of the person's active non-admin memberships in this org, in id order, before the target (no deadlock between
+  -- two removals of one person's two roles). The target is among them.
+  perform 1 from app.membership x
+   where x.organization_id = p_org and x.adult_id = m.adult_id and x.status = 'active' and not app.role_is_admin(x.role)
+   order by x.id for update;
+  select * into m from app.membership x where x.id = p_membership and x.status = 'active';
+  if not found then
+    raise exception 'gone' using errcode = 'SM023';
+  end if;
   if p_expected_assignment_ids is null then
     raise exception 'validation_failed' using errcode = 'SM009';
   end if;
-  select coalesce(array_agg(a.id order by a.id), '{}'::uuid[]) into v_ids
-    from (select x.id from app.team_assignment x where x.membership_id = m.id and x.status = 'active' for update) a;
+  -- lock every active assignment (frozen ones too); compare only the visible ones: team and season both not archived (007 T057)
+  select coalesce(array_agg(a.id order by a.id) filter (where a.visible), '{}'::uuid[]) into v_ids
+    from (select x.id, (t.archived_at is null and sn.archived_at is null) as visible
+            from app.team_assignment x join app.team t on t.id = x.team_id join app.season sn on sn.id = t.season_id
+           where x.membership_id = m.id and x.status = 'active' order by x.id for update of x) a;
   if v_ids is distinct from coalesce((select array_agg(distinct e order by e) from unnest(p_expected_assignment_ids) e), '{}'::uuid[]) then
     raise exception 'edit_conflict' using errcode = 'SM022';
@@ -30,4 +42,7 @@
     from app.team_assignment a join app.team t on t.id = a.team_id join app.season s on s.id = t.season_id
    where a.membership_id = m.id and a.status = 'active';
+  v_left := exists (select 1 from app.membership x
+                     where x.organization_id = p_org and x.adult_id = m.adult_id and x.status = 'active' and x.id <> m.id
+                       and not app.role_is_admin(x.role));
   update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = v_actor, ended_reason = 'left_staff',
          updated_by_adult_id = v_actor
@@ -35,12 +50,22 @@
   update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = v_actor
    where id = m.id;
-  v_audit := app.write_staff_audit('staff.removed', v_actor, p_org, m.adult_id, m.id, null,
-    jsonb_build_object('status', 'active', 'role', app.role_snapshot(m.role)),
-    jsonb_build_object('status', 'removed', 'role', app.role_snapshot(m.role), 'teams', v_teams));
-  perform app.notify_staff(m.adult_id, 'staff_removed', p_org, null, v_audit,
-    jsonb_build_object('actorName', app.display_name(v_actor),
-                       'orgName', (select o.name from app.organization o where o.id = p_org),
-                       'roleLabel', (select r.label from app.role r where r.key = m.role),
-                       'position', null,
-                       'isAdminRole', app.role_holds_permission(m.role, 'staff.manage')));
+  if v_left then
+    v_audit := app.write_staff_audit('staff.role_removed', v_actor, p_org, m.adult_id, m.id, null,
+      jsonb_build_object('status', 'active', 'role', app.role_snapshot(m.role)),
+      jsonb_build_object('status', 'removed', 'role', app.role_snapshot(m.role), 'teams', v_teams));
+    perform app.notify_staff(m.adult_id, 'staff_role_removed', p_org, null, v_audit,
+      jsonb_build_object('actorName', app.display_name(v_actor),
+                         'orgName', (select o.name from app.organization o where o.id = p_org),
+                         'roleLabel', (select r.label from app.role r where r.key = m.role)));
+  else
+    v_audit := app.write_staff_audit('staff.removed', v_actor, p_org, m.adult_id, m.id, null,
+      jsonb_build_object('status', 'active', 'role', app.role_snapshot(m.role)),
+      jsonb_build_object('status', 'removed', 'role', app.role_snapshot(m.role), 'teams', v_teams));
+    perform app.notify_staff(m.adult_id, 'staff_removed', p_org, null, v_audit,
+      jsonb_build_object('actorName', app.display_name(v_actor),
+                         'orgName', (select o.name from app.organization o where o.id = p_org),
+                         'roleLabel', (select r.label from app.role r where r.key = m.role),
+                         'position', null,
+                         'isAdminRole', app.role_holds_permission(m.role, 'staff.manage')));
+  end if;
 end $function$
```

## app.notify_admin (migration 52)

```diff
--- before
+++ after
@@ -10,12 +10,16 @@
        select 1 from jsonb_object_keys(p_params) k
         where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind',
-                         'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole']))
+                         'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole', 'needsMfa', 'scope', 'actorElsewhere']))
      or (p_params ? 'method' and (p_params ->> 'method') <> all (array['passkey', 'totp', 'co_admin', 'operator']))
      or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator']))
      or exists (select 1 from jsonb_each(p_params) e
-                 where e.key in ('roleLabel', 'teamName', 'seasonName', 'positionLabel') and jsonb_typeof(e.value) <> 'string')
+                 where (e.key in ('teamName', 'seasonName', 'positionLabel') and jsonb_typeof(e.value) <> 'string')
+                    or (e.key = 'roleLabel' and jsonb_typeof(e.value) not in ('string', 'null')))
      or (p_params ? 'position' and jsonb_typeof(p_params -> 'position') not in ('string', 'null'))
      or (p_params ? 'position' and (p_params ->> 'position') <> all (array['head', 'assistant']))
-     or (p_params ? 'isAdminRole' and jsonb_typeof(p_params -> 'isAdminRole') <> 'boolean') then
+     or (p_params ? 'isAdminRole' and jsonb_typeof(p_params -> 'isAdminRole') <> 'boolean')
+     or (p_params ? 'needsMfa' and jsonb_typeof(p_params -> 'needsMfa') <> 'boolean')
+     or (p_params ? 'actorElsewhere' and jsonb_typeof(p_params -> 'actorElsewhere') <> 'boolean')
+     or (p_params ? 'scope' and (jsonb_typeof(p_params -> 'scope') <> 'string' or (p_params ->> 'scope') <> all (array['org', 'team']))) then
     raise exception 'validation_failed' using errcode = 'SM009';
   end if;
```

## app.invite_notice_params (migration 52)

```diff
--- before
+++ after
@@ -14,4 +14,4 @@
       left join app.team t on t.id = p_invite.team_id
       left join app.season s on s.id = t.season_id
-     where r.key = p_invite.role and r.scope = 'team'), '{}'::jsonb)
+     where r.key = p_invite.role and not app.role_holds_permission(r.key, 'staff.manage')), '{}'::jsonb)
 $function$
```

## app.lookup_admin_invite (migration 52)

```diff
--- before
+++ after
@@ -1,4 +1,4 @@
 CREATE OR REPLACE FUNCTION app.lookup_admin_invite(p_token_hash bytea)
- RETURNS TABLE(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, needs_confirmation boolean, role_key text, role_label text, role_needs_mfa boolean, team_name text, season_name text, position_label text)
+ RETURNS TABLE(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, needs_confirmation boolean, role_key text, role_label text, role_needs_mfa boolean, role_is_admin boolean, team_name text, season_name text, position_label text)
  LANGUAGE plpgsql
  SECURITY DEFINER
@@ -15,9 +15,9 @@
      or r.retired_at is not null then
     return query select 'invalid'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
-                        null::text, null::text, null::boolean, null::text, null::text, null::text;
+                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text;
     return;
   elsif v.invited_by_adult_id = v_actor then
     return query select 'own_invite'::text, null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
-                        null::text, null::text, null::boolean, null::text, null::text, null::text;
+                        null::text, null::text, null::boolean, null::boolean, null::text, null::text, null::text;
     return;
   end if;
@@ -35,5 +35,5 @@
     return query select case when r.scope = 'team' then 'already_on_team' else 'already_admin' end,
                         null::uuid, null::app.admin_inviter_kind, null::text, null::text, null::text, null::boolean,
-                        null::text, null::text, null::boolean, null::text, null::text, null::text;
+                        r.key, r.label, r.needs_mfa, app.role_is_admin(r.key), null::text, null::text, null::text;
     return;
   end if;
@@ -42,5 +42,5 @@
            (select a.first_name from app.adult a where a.id = v.invited_by_adult_id),
            o.name, l.name, v.inviter_kind = 'adult',
-           r.key, r.label, r.needs_mfa,
+           r.key, r.label, r.needs_mfa, app.role_is_admin(r.key),
            (select t.name from app.team t join app.season s on s.id = t.season_id
              where t.id = v.team_id and t.archived_at is null and s.archived_at is null),
```

## app.notify_subject_orgs_admins (migration 55)

```diff
--- before
+++ after
@@ -5,5 +5,7 @@
  SET search_path TO ''
 AS $function$
-declare v_orgs uuid[] := app.subject_org_ids(p_subject); r record; v_n int := 0;
+declare
+  v_orgs uuid[] := app.subject_org_ids(p_subject); r record; v_n int := 0; v_params jsonb;
+  v_actor uuid := (select e.actor_adult_id from audit.entry e where e.id = p_audit_entry and e.actor_kind = 'adult');
 begin
   if cardinality(v_orgs) = 0 then
@@ -22,7 +24,12 @@
      order by a.adult_id
   loop
+    v_params := p_params;
+    if v_actor is not null and p_params ? 'actorName' and coalesce(p_params ->> 'actorKind', 'adult') <> 'operator'
+       and not exists (select 1 from app.membership m3 where m3.organization_id = r.org_id and m3.adult_id = v_actor) then
+      v_params := (p_params - 'actorName') || jsonb_build_object('actorElsewhere', true);
+    end if;
     perform app.notify_admin(r.adult_id, p_kind,
       case when r.adult_id = p_subject then 'subject'::app.notice_audience else 'admin'::app.notice_audience end,
-      r.org_id, null, p_audit_entry, p_params);
+      r.org_id, null, p_audit_entry, v_params);
     v_n := v_n + 1;
   end loop;
```
