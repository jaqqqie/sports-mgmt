-- 37 audit and notice changes for feature 006 (data-model 006 §3.7, §3.8). Additive: a nullable column without a default
-- rewrites no rows and fires no row trigger. No foreign key on audit.entry: an audit row must never be changed by a cascade.

-- Migration 31's list plus the nine staff and role actions (a superset: every existing row still passes).
alter table audit.entry drop constraint entry_action_check;
alter table audit.entry add constraint entry_action_check check (action in (
  'adult.profile_created', 'adult.profile_updated', 'child.created', 'child.updated',
  'invite.created', 'invite.link_reissued', 'invite.revoked', 'invite.accepted', 'invite.declined',
  'invite.closed_already_guardian', 'invite.confirmed', 'invite.rejected',
  'guardian.removed', 'guardian.left', 'guardian.managing_handed_off',
  'account.age_declined', 'account.abandoned_signups_deleted',
  'league.created', 'league.renamed', 'org.created', 'org.renamed',
  'admin_invite.created', 'admin_invite.link_reissued', 'admin_invite.revoked', 'admin_invite.declined',
  'admin_invite.accepted', 'admin_invite.accepted_direct', 'admin_invite.closed_already_admin',
  'admin_invite.confirmed', 'admin_invite.rejected',
  'admin.removed', 'admin.left', 'admin.restored',
  'admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out',
  'season.created', 'season.updated', 'season.archived', 'season.restored', 'season.deleted',
  'division.added', 'division.updated', 'division.removed',
  'team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted',
  'admin_invite.closed_already_on_team',
  'staff.assigned', 'staff.position_changed', 'staff.unassigned', 'staff.stepped_down', 'staff.removed',
  'role.defined', 'role.changed', 'role.retired'));

-- The notice's target team (a staff notice points at a team); the API decides at read time whether the reader may open it.
alter table app.notice add column team_id uuid references app.team (id) on delete set null;
create index notice_by_team on app.notice (team_id) where team_id is not null;
