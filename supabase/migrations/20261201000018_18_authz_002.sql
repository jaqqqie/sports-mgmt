-- 18 authz functions for admin access (data-model 002 §5.1, §6.1). STABLE SECURITY DEFINER, search_path = ''.
-- Nothing is cached: every statement reads the memberships, our MFA records and gotrue's tables live.

-- Roles that need a fresh second step to act. 004 adds treasurer (true) and decides registrar and coach.
create function app.role_requires_mfa(p_role app.membership_role) returns boolean
language sql immutable set search_path = '' as $$
  select p_role in ('org_admin')
$$;
revoke all on function app.role_requires_mfa(app.membership_role) from public;

-- The freshness rule for an explicit (adult, session): the API-side attestation functions use it where there is no JWT.
-- All of (data-model §5.1): a live session of this adult; the adult's active factor is a verified gotrue factor of
-- theirs; our own check for this session and this factor within 7 days (it went through our API); gotrue's own claim
-- for this session with the method of the factor's kind, within 7 days and not older than the factor.
-- Never null.
create function app.mfa_fresh_for(p_adult uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select true
      from app.mfa_factor f
      join auth.mfa_factors g on g.id = f.auth_factor_id and g.user_id = f.adult_id and g.status = 'verified'
     where f.adult_id = p_adult and f.status = 'active'
       and exists (select 1 from auth.sessions s
                    where s.id = p_session and s.user_id = p_adult and (s.not_after is null or s.not_after > now()))
       and exists (select 1 from app.mfa_check c
                    where c.session_id = p_session and c.adult_id = p_adult and c.factor_id = f.id
                      and c.passed_at > now() - interval '7 days')
       and exists (select 1 from auth.mfa_amr_claims a
                    where a.session_id = p_session
                      and a.authentication_method = case f.kind when 'passkey' then 'mfa/webauthn' else 'totp' end
                      and a.updated_at > now() - interval '7 days'
                      and a.updated_at >= g.created_at)
  ), false)
$$;
revoke all on function app.mfa_fresh_for(uuid, uuid) from public;

create function authz.current_session_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when authz.current_auth_user_id() is not null
              then (auth.jwt() ->> 'session_id')::uuid end
$$;

create function authz.mfa_fresh() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.mfa_fresh_for(authz.current_adult_id(), authz.current_session_id()), false)
$$;

-- Orgs where I hold an active role (any role), no MFA: the Admin tab, GET /v1/mfa, notice targets, 404-vs-403.
create function authz.my_admin_org_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.organization_id from app.membership m
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
$$;

-- The same, but only with a fresh check for roles that need one. An admin without a fresh check gets nothing.
create function authz.my_admin_org_ids_mfa() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.organization_id from app.membership m
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
     and (not app.role_requires_mfa(m.role) or authz.mfa_fresh())
$$;

create function authz.my_admin_league_ids_mfa() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct o.league_id from app.organization o
   where o.id in (select authz.my_admin_org_ids_mfa())
$$;

-- Adults (myself included) with an active membership in an org I may read under a fresh check.
create function authz.my_co_admin_adult_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.adult_id from app.membership m
   where m.status = 'active' and m.organization_id in (select authz.my_admin_org_ids_mfa())
$$;

create function authz.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_org in (select authz.my_admin_org_ids()), false)
$$;

create function authz.is_org_admin_mfa(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_org in (select authz.my_admin_org_ids_mfa()), false)
$$;

revoke all on all functions in schema authz from public, anon, service_role;
grant execute on function authz.current_session_id(), authz.mfa_fresh(), authz.my_admin_org_ids(),
  authz.my_admin_org_ids_mfa(), authz.my_admin_league_ids_mfa(), authz.my_co_admin_adult_ids(),
  authz.is_org_admin(uuid), authz.is_org_admin_mfa(uuid) to authenticated, api_service;
