-- 31 audit changes for feature 005 (data-model 005 §3.3, §3.4). Additive: a nullable column without a default rewrites no rows
-- and fires no row trigger. No foreign key: an audit row must never be changed by a cascade (Principle IV).

alter table audit.entry add column team_id uuid;
create index audit_entry_by_team on audit.entry (team_id, occurred_at desc, id) where team_id is not null;

-- Migration 26's list plus the five team actions (a superset: every existing row still passes).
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
  'team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted'));
