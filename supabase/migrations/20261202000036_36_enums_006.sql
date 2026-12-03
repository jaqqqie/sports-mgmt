-- 36 enums for feature 006 (data-model 006 §2, §3.8). Only types and added labels: a label added by `alter type ... add value`
-- cannot be used in the transaction that adds it, so nothing here uses them (migrations 37+ do).
-- app.membership_role is dropped in migration 39, after the two columns that use it become text.

create type app.permission_key as enum (
  'season_setup.read', 'season_setup.manage',
  'staff.read', 'staff.manage',
  'activity.read', 'admin_mfa.manage',
  'own_teams.read');
create type app.role_scope            as enum ('org', 'team');
create type app.team_position         as enum ('head', 'assistant');
create type app.assignment_status     as enum ('active', 'ended');
create type app.assignment_end_reason as enum ('removed', 'stepped_down', 'left_staff');

-- Staff notices: operational, separate from guardian_notices and admin_notices (ADR 0009, ADR 0015).
alter type app.consent_purpose add value 'staff_notices';
alter type app.notice_kind add value 'staff_confirmed';
alter type app.notice_kind add value 'staff_assigned';
alter type app.notice_kind add value 'staff_position_changed';
alter type app.notice_kind add value 'staff_unassigned';
alter type app.notice_kind add value 'staff_removed';
alter type app.notice_kind add value 'staff_invite_rejected';
