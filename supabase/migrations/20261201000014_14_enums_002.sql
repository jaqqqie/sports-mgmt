-- 14 enums for feature 002 (data-model 002 §2, §8). Only types and added labels: a label added by `alter type ... add value`
-- cannot be used in the transaction that adds it, so nothing here uses them (migrations 15+ do).

create type app.membership_role     as enum ('org_admin');   -- 004 adds 'registrar', 'treasurer', 'coach'
create type app.membership_status   as enum ('active', 'removed', 'left');
create type app.admin_inviter_kind  as enum ('adult', 'operator');
create type app.mfa_kind            as enum ('passkey', 'totp');   -- gotrue factor_type 'webauthn' | 'totp'
create type app.mfa_factor_status   as enum ('active', 'removed');
create type app.mfa_removal_reason  as enum ('co_admin_reset', 'operator_reset');

alter type app.notice_kind add value 'admin_invite_sent';
alter type app.notice_kind add value 'admin_invite_revoked';
alter type app.notice_kind add value 'admin_invite_declined';
alter type app.notice_kind add value 'admin_acceptance_awaiting_confirmation';
alter type app.notice_kind add value 'admin_acceptance_confirmed';
alter type app.notice_kind add value 'admin_acceptance_rejected';
alter type app.notice_kind add value 'admin_joined';
alter type app.notice_kind add value 'admin_removed';
alter type app.notice_kind add value 'admin_left';
alter type app.notice_kind add value 'admin_restored';
alter type app.notice_kind add value 'admin_mfa_enrolled';
alter type app.notice_kind add value 'admin_mfa_reset';
alter type app.notice_kind add value 'admin_mfa_locked_out';
alter type app.notice_kind add value 'org_renamed';
alter type app.notice_kind add value 'league_renamed';
alter type app.notice_audience add value 'admin';          -- "another admin of the org" (001's 'guardian' analogue)
alter type app.consent_purpose add value 'admin_notices';  -- operational, separate from guardian_notices (FR-020)
