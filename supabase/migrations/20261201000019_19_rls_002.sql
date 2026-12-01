-- 19 row-level security for the new tables, policies and grants (data-model 002 §4). Select policies only, in set form.
-- Org data goes through the MFA-gated authz functions: an admin without a fresh check reads zero rows.

alter table app.league                enable row level security;
alter table app.organization          enable row level security;
alter table app.membership            enable row level security;
alter table app.admin_invite          enable row level security;
alter table app.admin_invite_contact  enable row level security;
alter table app.mfa_factor            enable row level security;
alter table app.mfa_check             enable row level security;   -- read only by definer functions
alter table app.mfa_failure           enable row level security;   -- read only by definer functions

create policy league_select on app.league for select to authenticated
  using (id in (select authz.my_admin_league_ids_mfa()));
create policy organization_select on app.organization for select to authenticated
  using (id in (select authz.my_admin_org_ids_mfa()));
-- My own row (any status) is readable without a check: the Admin tab and GET /v1/mfa need to know I hold a role.
create policy membership_select on app.membership for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()) or adult_id = (select authz.current_adult_id()));
create policy admin_invite_select on app.admin_invite for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()));
create policy admin_invite_contact_select on app.admin_invite_contact for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()));
create policy mfa_factor_select on app.mfa_factor for select to authenticated
  using (adult_id = (select authz.current_adult_id()) or adult_id in (select authz.my_co_admin_adult_ids()));

-- 001 policies, replaced: co-admins' names (FR-024) and org entries (FR-022).
drop policy adult_select on app.adult;
create policy adult_select on app.adult for select to authenticated
  using (id = (select authz.current_adult_id())
         or id in (select authz.my_co_guardian_adult_ids())
         or id in (select authz.my_co_admin_adult_ids()));
drop policy audit_entry_select on audit.entry;
create policy audit_entry_select on audit.entry for select to authenticated
  using (child_id in (select authz.my_active_child_ids())
         or organization_ids && array(select authz.my_admin_org_ids_mfa()));

grant select on app.league, app.organization, app.membership, app.admin_invite_contact to authenticated;
-- token_hash is never granted.
grant select (id, organization_id, role, inviter_kind, invited_by_adult_id, invitee_name, status, created_at, expires_at,
              accepted_by_adult_id, accepted_at, acceptance_expires_at, decided_by_adult_id, decided_at,
              closed_by_kind, closed_by_adult_id, closed_at, close_reason, updated_at)
  on app.admin_invite to authenticated;
grant select on app.admin_invite_v to authenticated;
-- auth_factor_id (gotrue's id) is not granted.
grant select (id, adult_id, kind, status, created_at, removed_at, removed_reason, removed_by_kind, removed_by_adult_id)
  on app.mfa_factor to authenticated;
