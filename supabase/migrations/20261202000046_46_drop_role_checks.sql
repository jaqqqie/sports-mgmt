-- 46 drop the role-shaped authorization functions (data-model 006 section 5, section 10). Every caller was replaced in migrations 42,
-- 44 and 45. Postgres tracks policy dependencies but not the text of function bodies, so the check below looks for any remaining
-- use first and fails loudly. This is the point of no return for a caller of the old functions.

do $$
declare v_name text;
begin
  select n.nspname || '.' || p.proname into v_name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('app', 'authz', 'ops', 'audit')
     and p.proname not in ('my_admin_org_ids', 'my_admin_org_ids_mfa', 'my_admin_league_ids_mfa', 'my_co_admin_adult_ids',
                           'is_org_admin', 'is_org_admin_mfa', 'require_org_admin', 'require_org_admin_mfa')
     and p.prosrc ~ '(my_admin_org_ids|my_admin_league_ids_mfa|my_co_admin_adult_ids|is_org_admin|require_org_admin)'
   limit 1;
  if v_name is not null then
    raise exception 'migration 46: % still uses a role-shaped function', v_name;
  end if;
end $$;

drop function authz.my_admin_org_ids();
drop function authz.my_admin_org_ids_mfa();
drop function authz.my_admin_league_ids_mfa();
drop function authz.my_co_admin_adult_ids();
drop function authz.is_org_admin(uuid);
drop function authz.is_org_admin_mfa(uuid);
drop function app.require_org_admin(uuid);
drop function app.require_org_admin_mfa(uuid);
