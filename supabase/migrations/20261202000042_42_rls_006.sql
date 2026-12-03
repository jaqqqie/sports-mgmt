-- 42 row-level security for 006 (data-model 006 §4). Every policy that read a role-shaped function is dropped and
-- recreated on the permission functions; no policy names a role key (FR-003). Org admins, who hold all seven
-- permissions, read exactly what they read before (FR-007, SC-004). No DML grant on any new table to any role.

alter table app.permission      enable row level security;
alter table app.role            enable row level security;
alter table app.role_permission enable row level security;
alter table app.team_assignment enable row level security;

drop policy league_select on app.league;
create policy league_select on app.league for select to authenticated
  using (id in (select authz.my_admin_area_league_ids_mfa()));

drop policy organization_select on app.organization;
create policy organization_select on app.organization for select to authenticated
  using (id in (select authz.my_admin_area_org_ids_mfa()));

drop policy membership_select on app.membership;
create policy membership_select on app.membership for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('staff.read'))
         or adult_id = (select authz.current_adult_id()));

drop policy admin_invite_select on app.admin_invite;
create policy admin_invite_select on app.admin_invite for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('staff.read')));

drop policy admin_invite_contact_select on app.admin_invite_contact;
create policy admin_invite_contact_select on app.admin_invite_contact for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('staff.read')));

drop policy mfa_factor_select on app.mfa_factor;
create policy mfa_factor_select on app.mfa_factor for select to authenticated
  using (adult_id = (select authz.current_adult_id()) or adult_id in (select authz.my_mfa_managed_adult_ids()));

drop policy adult_select on app.adult;
create policy adult_select on app.adult for select to authenticated
  using (id = (select authz.current_adult_id())
         or id in (select authz.my_co_guardian_adult_ids())
         or id in (select authz.my_staff_adult_ids()));

drop policy audit_entry_select on audit.entry;
create policy audit_entry_select on audit.entry for select to authenticated
  using (child_id in (select authz.my_active_child_ids())
         or organization_ids && array(select authz.my_org_ids_with('activity.read')));

drop policy season_select on app.season;
create policy season_select on app.season for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('season_setup.read')));

drop policy division_select on app.division;
create policy division_select on app.division for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('season_setup.read')));

drop policy team_select on app.team;
create policy team_select on app.team for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('season_setup.read')));

create policy team_assignment_select on app.team_assignment for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('staff.read'))
         or team_id in (select authz.my_team_ids_with('own_teams.read')));

-- Definitions are not secret: any signed-in person may read them (the app shows role and permission names).
create policy permission_select on app.permission for select to authenticated using (true);
create policy role_select on app.role for select to authenticated using (true);
create policy role_permission_select on app.role_permission for select to authenticated using (true);

grant select on app.permission, app.role, app.role_permission, app.team_assignment to authenticated;
