-- 17 changes to 001's notice and audit tables (data-model 002 §3.10). Additive: nullable columns without a default
-- rewrite no rows and fire no row trigger.

alter table app.notice
  add column organization_id uuid references app.organization (id) on delete set null,
  add column admin_invite_id uuid references app.admin_invite (id) on delete set null;
create index notice_by_org on app.notice (organization_id) where organization_id is not null;

-- No foreign keys: an audit row must never be changed by a cascade (Principle IV).
alter table audit.entry
  add column organization_ids uuid[],
  add column league_id uuid,
  add column membership_id uuid;
create index audit_entry_by_orgs on audit.entry using gin (organization_ids);

alter table audit.entry drop constraint entry_actor_kind_check;
alter table audit.entry add constraint entry_actor_kind_check check (actor_kind in ('adult', 'system', 'operator'));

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
  'admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out'));
