-- 56 enums and audit for feature 008 (data-model 008 §1). The new notice label is not used in this transaction.
alter type app.notice_kind add value 'org_league_changed';

-- Migration 50's list plus org.league_changed (a superset: every existing row still passes).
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
  'role.defined', 'role.changed', 'role.retired',
  'staff.role_removed',
  'org.league_changed'));
