-- 27 row-level security for seasons and divisions (data-model 004 §4). Select policies only, in set form, through the
-- MFA-gated authz function: an admin without a fresh check reads zero rows. No DML grant to any role.

alter table app.season   enable row level security;
alter table app.division enable row level security;

create policy season_select on app.season for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()));
create policy division_select on app.division for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()));

grant select on app.season, app.division to authenticated;
