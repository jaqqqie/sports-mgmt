-- 53 office removal (data-model 007 3.1, 3.2). Part 1: app.remove_staff ("Remove as <role>") re-created from its live body: it now locks all of the
-- person's active non-admin memberships in id order first, and writes staff.role_removed + staff_role_removed when another non-admin membership
-- remains (otherwise staff.removed + staff_removed, as 006). Part 2: app.remove_person_from_staff ("Remove from staff").

CREATE OR REPLACE FUNCTION app.remove_staff(p_org uuid, p_membership uuid, p_expected_assignment_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := app.require_actor(); m app.membership%rowtype; v_ids uuid[]; v_teams jsonb; v_audit bigint; v_left boolean;
begin
  perform app.require_permission(p_org, 'staff.manage');
  select * into m from app.membership x where x.id = p_membership and x.organization_id = p_org and x.status = 'active';
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if app.role_is_admin(m.role) then
    raise exception 'not_eligible_target' using errcode = 'SM015';
  end if;
  -- 007: lock ALL of the person's active non-admin memberships in this org, in id order, before the target (no deadlock between
  -- two removals of one person's two roles). The target is among them.
  perform 1 from app.membership x
   where x.organization_id = p_org and x.adult_id = m.adult_id and x.status = 'active' and not app.role_is_admin(x.role)
   order by x.id for update;
  select * into m from app.membership x where x.id = p_membership and x.status = 'active';
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_assignment_ids is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  -- lock every active assignment (frozen ones too); compare only the visible ones: team and season both not archived (007 T057)
  select coalesce(array_agg(a.id order by a.id) filter (where a.visible), '{}'::uuid[]) into v_ids
    from (select x.id, (t.archived_at is null and sn.archived_at is null) as visible
            from app.team_assignment x join app.team t on t.id = x.team_id join app.season sn on sn.id = t.season_id
           where x.membership_id = m.id and x.status = 'active' order by x.id for update of x) a;
  if v_ids is distinct from coalesce((select array_agg(distinct e order by e) from unnest(p_expected_assignment_ids) e), '{}'::uuid[]) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'seasonName', s.name,
                                               'position', app.position_snapshot(a.role_key, a.position))
                            order by s.start_date, t.name, t.id), '[]'::jsonb)
    into v_teams
    from app.team_assignment a join app.team t on t.id = a.team_id join app.season s on s.id = t.season_id
   where a.membership_id = m.id and a.status = 'active';
  v_left := exists (select 1 from app.membership x
                     where x.organization_id = p_org and x.adult_id = m.adult_id and x.status = 'active' and x.id <> m.id
                       and not app.role_is_admin(x.role));
  update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = v_actor, ended_reason = 'left_staff',
         updated_by_adult_id = v_actor
   where membership_id = m.id and status = 'active';
  update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = v_actor
   where id = m.id;
  if v_left then
    v_audit := app.write_staff_audit('staff.role_removed', v_actor, p_org, m.adult_id, m.id, null,
      jsonb_build_object('status', 'active', 'role', app.role_snapshot(m.role)),
      jsonb_build_object('status', 'removed', 'role', app.role_snapshot(m.role), 'teams', v_teams));
    perform app.notify_staff(m.adult_id, 'staff_role_removed', p_org, null, v_audit,
      jsonb_build_object('actorName', app.display_name(v_actor),
                         'orgName', (select o.name from app.organization o where o.id = p_org),
                         'roleLabel', (select r.label from app.role r where r.key = m.role)));
  else
    v_audit := app.write_staff_audit('staff.removed', v_actor, p_org, m.adult_id, m.id, null,
      jsonb_build_object('status', 'active', 'role', app.role_snapshot(m.role)),
      jsonb_build_object('status', 'removed', 'role', app.role_snapshot(m.role), 'teams', v_teams));
    perform app.notify_staff(m.adult_id, 'staff_removed', p_org, null, v_audit,
      jsonb_build_object('actorName', app.display_name(v_actor),
                         'orgName', (select o.name from app.organization o where o.id = p_org),
                         'roleLabel', (select r.label from app.role r where r.key = m.role),
                         'position', null,
                         'isAdminRole', app.role_holds_permission(m.role, 'staff.manage')));
  end if;
end $function$;

create function app.remove_person_from_staff(p_org uuid, p_adult uuid, p_expected_membership_ids uuid[], p_expected_assignment_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v_mids uuid[]; v_aids uuid[]; v_vis uuid[]; v_roles jsonb; v_teams jsonb; v_audit bigint;
begin
  perform app.require_permission(p_org, 'staff.manage');
  -- lock every active non-admin membership of the person in this org, in id order (the same order remove_staff uses)
  select coalesce(array_agg(l.id order by l.id), '{}'::uuid[]) into v_mids
    from (select x.id from app.membership x
           where x.organization_id = p_org and x.adult_id = p_adult and x.status = 'active' and not app.role_is_admin(x.role)
           order by x.id for update) l;
  if cardinality(v_mids) = 0 then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_expected_membership_ids is null or p_expected_assignment_ids is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if v_mids is distinct from (select coalesce(array_agg(distinct e order by e), '{}'::uuid[]) from unnest(p_expected_membership_ids) e) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  -- lock every active assignment (frozen ones too); compare only the visible ones: team and season both not archived (007 T057)
  select coalesce(array_agg(l.id order by l.id), '{}'::uuid[]), coalesce(array_agg(l.id order by l.id) filter (where l.visible), '{}'::uuid[])
    into v_aids, v_vis
    from (select a.id, (t.archived_at is null and sn.archived_at is null) as visible
            from app.team_assignment a join app.team t on t.id = a.team_id join app.season sn on sn.id = t.season_id
           where a.membership_id = any (v_mids) and a.status = 'active' order by a.id for update of a) l;
  if v_vis is distinct from (select coalesce(array_agg(distinct e order by e), '{}'::uuid[]) from unnest(p_expected_assignment_ids) e) then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;
  select coalesce(jsonb_agg(app.role_snapshot(m.role) order by r.sort_order, m.id), '[]'::jsonb) into v_roles
    from app.membership m join app.role r on r.key = m.role where m.id = any (v_mids);
  select coalesce(jsonb_agg(jsonb_build_object('teamId', t.id, 'name', t.name, 'seasonName', s.name,
                                               'role', app.role_snapshot(a.role_key),
                                               'position', app.position_snapshot(a.role_key, a.position))
                            order by s.start_date, t.name, t.id, a.id), '[]'::jsonb)
    into v_teams
    from app.team_assignment a join app.team t on t.id = a.team_id join app.season s on s.id = t.season_id
   where a.id = any (v_aids);
  update app.team_assignment set status = 'ended', ended_at = now(), ended_by_adult_id = v_actor, ended_reason = 'left_staff',
         updated_by_adult_id = v_actor
   where id = any (v_aids);
  update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = v_actor
   where id = any (v_mids);
  v_audit := app.write_staff_audit('staff.removed', v_actor, p_org, p_adult, null, null,
    jsonb_build_object('status', 'active', 'roles', v_roles),
    jsonb_build_object('status', 'removed', 'roles', v_roles, 'teams', v_teams));
  perform app.notify_staff(p_adult, 'staff_removed', p_org, null, v_audit,
    jsonb_build_object('actorName', app.display_name(v_actor),
                       'orgName', (select o.name from app.organization o where o.id = p_org),
                       'roleLabel', null, 'position', null, 'isAdminRole', false));
end $$;

revoke all on function app.remove_person_from_staff(uuid, uuid, uuid[], uuid[]) from public, anon, service_role, api_service, sm_operator;
grant execute on function app.remove_person_from_staff(uuid, uuid, uuid[], uuid[]) to authenticated;
