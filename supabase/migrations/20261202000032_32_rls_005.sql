-- 32 row-level security for teams (data-model 005 §4). A select policy only, in set form, through the MFA-gated authz
-- function: an admin without a fresh check reads zero rows. No DML grant to any role.

alter table app.team enable row level security;

create policy team_select on app.team for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()));

grant select on app.team to authenticated;
