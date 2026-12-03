-- 39 membership.role and admin_invite.role become text keys of app.role; admin_invite gains team_id and position
-- (data-model 006 §3.4, §3.5, §5). Postgres will not retype a column that a trigger definition or a view mentions, so the
-- trigger (re-created with the role test moved into the function, §6.6) and the view are dropped and re-created.
-- Existing rows hold 'org_admin', which migration 38 seeded, so the foreign keys cannot fail. This rewrites two small tables
-- under an ACCESS EXCLUSIVE lock for the migration's duration (no real users yet).

------------------------------------------------------------------------------------------------------------
-- membership
------------------------------------------------------------------------------------------------------------

drop trigger membership_assert_admins on app.membership;
alter table app.membership alter column role drop default;
alter table app.membership alter column role type text using role::text;
alter table app.membership alter column role set default 'org_admin';
alter table app.membership add constraint membership_role_fkey
  foreign key (role) references app.role (key) on delete restrict;
alter table app.membership add constraint membership_id_org_adult_role_key
  unique (id, organization_id, adult_id, role);                       -- target of team_assignment's composite FK
-- The function (replaced in migration 43) is unchanged here; only a status change away from active fires it, and now for
-- every role: the function itself returns early when the old role is not an admin role.
create constraint trigger membership_assert_admins
  after update of status on app.membership
  deferrable initially deferred for each row
  when (old.status = 'active' and new.status <> 'active')
  execute function app.assert_org_admins();

------------------------------------------------------------------------------------------------------------
-- admin_invite and its view
------------------------------------------------------------------------------------------------------------

drop view app.admin_invite_v;
alter table app.admin_invite alter column role drop default;
alter table app.admin_invite alter column role type text using role::text;
alter table app.admin_invite alter column role set default 'org_admin';
alter table app.admin_invite add constraint admin_invite_role_fkey
  foreign key (role) references app.role (key) on delete restrict;
alter table app.admin_invite
  add column team_id  uuid,
  add column position app.team_position;
alter table app.admin_invite add constraint admin_invite_team_fkey
  foreign key (team_id, organization_id) references app.team (id, organization_id) on delete set null (team_id);
alter table app.admin_invite drop constraint admin_invite_close_reason_check;
alter table app.admin_invite add constraint admin_invite_close_reason_check
  check (close_reason in ('already_admin', 'already_on_team'));
create index admin_invite_open_by_team on app.admin_invite (team_id)
  where team_id is not null and status in ('pending', 'awaiting_confirmation');

create view app.admin_invite_v with (security_invoker = true) as
  select i.id, i.organization_id, i.role, i.team_id, i.position, i.inviter_kind, i.invited_by_adult_id, i.invitee_name,
         i.status, i.created_at, i.expires_at, i.accepted_by_adult_id, i.accepted_at, i.acceptance_expires_at,
         i.decided_by_adult_id, i.decided_at, i.closed_by_kind, i.closed_by_adult_id, i.closed_at, i.close_reason,
         i.updated_at,
         app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) as effective_status
    from app.admin_invite i;
grant select on app.admin_invite_v to authenticated;
grant select (team_id, position) on app.admin_invite to authenticated;   -- token_hash is still never granted

------------------------------------------------------------------------------------------------------------
-- app.role_requires_mfa: the enum overload goes, a text overload reads the definition (granted to no role)
------------------------------------------------------------------------------------------------------------

create function app.role_requires_mfa(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select r.needs_mfa from app.role r where r.key = p_role), false)
$$;
revoke all on function app.role_requires_mfa(text) from public;
drop function app.role_requires_mfa(app.membership_role);
drop type app.membership_role;
