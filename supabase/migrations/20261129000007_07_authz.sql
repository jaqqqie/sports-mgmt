-- 07 authz functions (data-model §6.1). All STABLE SECURITY DEFINER with search_path = ''.
-- Nothing is cached: every statement reads auth.sessions and app.guardianship live (FR-021, SC-003).

-- Signed in as an authenticated user with a live session (spike S1: sign-out deletes the auth.sessions row).
-- Does not need an adult profile (create_adult_profile uses it).
create function authz.current_auth_user_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select u.uid
    from (select auth.uid() as uid) u
   where u.uid is not null
     and auth.role() = 'authenticated'
     and exists (select 1 from auth.sessions s
                  where s.id::text = auth.jwt() ->> 'session_id'
                    and s.user_id = u.uid
                    and (s.not_after is null or s.not_after > now()))
$$;

create function authz.current_adult_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.id from app.adult a where a.id = authz.current_auth_user_id()
$$;

create function authz.my_active_child_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select g.child_id from app.guardianship g
   where g.adult_id = authz.current_adult_id() and g.status = 'active'
$$;

create function authz.my_managed_child_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select g.child_id from app.guardianship g
   where g.adult_id = authz.current_adult_id() and g.status = 'active' and g.is_managing
$$;

create function authz.my_co_guardian_adult_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select g.adult_id from app.guardianship g
   where g.status = 'active' and g.child_id in (select authz.my_active_child_ids())
$$;

create function authz.is_active_guardian(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_child in (select authz.my_active_child_ids()), false)
$$;

create function authz.is_managing_guardian(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_child in (select authz.my_managed_child_ids()), false)
$$;

revoke all on all functions in schema authz from public, anon, service_role;
grant execute on function authz.current_auth_user_id(), authz.current_adult_id(), authz.my_active_child_ids(),
  authz.my_managed_child_ids(), authz.my_co_guardian_adult_ids(), authz.is_active_guardian(uuid),
  authz.is_managing_guardian(uuid) to authenticated, api_service;
