-- 41 authorization by permission (data-model 006 §5, §7.1). All STABLE SECURITY DEFINER, search_path = ''. They read
-- live: nothing is cached (ADR 0002), the MFA check is read per statement. The old role-shaped functions stay until
-- migration 46 (every caller is replaced by then).

create function authz.my_org_ids_with(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh),
       p as (select x.needs_mfa from app.permission x where x.key = p_permission)
  select distinct m.organization_id
    from app.membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   cross join p cross join f
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
     and (not p.needs_mfa or f.fresh)
$$;

-- As my_org_ids_with, MFA ignored: "do I hold it" (404-vs-403, the Admin tab, notice targets).
create function authz.my_org_ids_holding(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.organization_id
    from app.membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
$$;

create function authz.has_permission(p_org uuid, p_permission app.permission_key) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_org in (select authz.my_org_ids_with(p_permission)), false)
$$;

create function authz.holds_permission(p_org uuid, p_permission app.permission_key) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_org in (select authz.my_org_ids_holding(p_permission)), false)
$$;

-- Orgs where I hold any admin-area permission, MFA ignored: the Admin tab.
create function authz.my_admin_area_org_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.organization_id
    from app.membership m
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
     and exists (select 1 from app.role_permission rp join app.permission p on p.key = rp.permission_key
                  where rp.role_key = m.role and p.area = 'admin')
$$;

-- The same, counting only permissions usable now: an admin without a fresh check gets nothing.
create function authz.my_admin_area_org_ids_mfa() returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh)
  select distinct m.organization_id
    from app.membership m cross join f
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
     and exists (select 1 from app.role_permission rp join app.permission p on p.key = rp.permission_key
                  where rp.role_key = m.role and p.area = 'admin' and (not p.needs_mfa or f.fresh))
$$;

create function authz.my_admin_area_league_ids_mfa() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct o.league_id from app.organization o
   where o.id in (select authz.my_admin_area_org_ids_mfa())
$$;

-- Teams I am actively assigned to through a role that holds the permission (team and season not archived).
create function authz.my_team_ids_with(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh),
       p as (select x.needs_mfa from app.permission x where x.key = p_permission)
  select distinct a.team_id
    from app.team_assignment a
    join app.membership m on m.id = a.membership_id and m.status = 'active'
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
    join app.team t on t.id = a.team_id and t.archived_at is null
    join app.season s on s.id = t.season_id and s.archived_at is null
   cross join p cross join f
   where a.adult_id = authz.current_adult_id() and a.status = 'active'
     and (not p.needs_mfa or f.fresh)
$$;

-- Adults (myself included) with an active membership in an org where I may see staff.
create function authz.my_staff_adult_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.adult_id from app.membership m
   where m.status = 'active' and m.organization_id in (select authz.my_org_ids_with('staff.read'))
$$;

-- Adults with an active membership in a role that needs MFA, in an org where I may reset second steps.
create function authz.my_mfa_managed_adult_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.adult_id from app.membership m join app.role r on r.key = m.role
   where m.status = 'active' and r.needs_mfa
     and m.organization_id in (select authz.my_org_ids_with('admin_mfa.manage'))
$$;

grant execute on function authz.my_org_ids_with(app.permission_key), authz.my_org_ids_holding(app.permission_key),
  authz.has_permission(uuid, app.permission_key), authz.holds_permission(uuid, app.permission_key),
  authz.my_admin_area_org_ids(), authz.my_admin_area_org_ids_mfa(), authz.my_admin_area_league_ids_mfa(),
  authz.my_team_ids_with(app.permission_key), authz.my_staff_adult_ids(), authz.my_mfa_managed_adult_ids()
  to authenticated, api_service;

------------------------------------------------------------------------------------------------------------
-- app helpers
------------------------------------------------------------------------------------------------------------

-- True when the role holds staff.manage (research R4): an "admin role". A pure function of the public definitions.
create function app.role_is_admin(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.role_permission rp where rp.role_key = p_role and rp.permission_key = 'staff.manage')
$$;
grant execute on function app.role_is_admin(text) to authenticated;

-- The caller must hold the permission in the org (SM001 otherwise: existence not revealed). Locks the organization row,
-- so commands on one organization run one after the other and the limit triggers count a settled state; the check is
-- repeated after the lock, so a concurrent removal is seen. SM016 unless this session holds a fresh second-step check
-- when the permission needs one. Granted to no role.
create function app.require_permission(p_org uuid, p_permission app.permission_key) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_actor();
  if p_org is null or not authz.holds_permission(p_org, p_permission) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = p_org for update;
  if not authz.holds_permission(p_org, p_permission) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if (select x.needs_mfa from app.permission x where x.key = p_permission) and not authz.mfa_fresh() then
    raise exception 'mfa_required' using errcode = 'SM016';
  end if;
end $$;
revoke all on function app.require_permission(uuid, app.permission_key) from public;
