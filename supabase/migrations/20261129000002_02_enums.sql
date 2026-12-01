-- 02 enums (data-model §2)

create type app.relationship as enum ('mother','father','parent','step_parent','grandparent','legal_guardian','other');
create type app.guardianship_status as enum ('active','removed','left');
create type app.invite_status as enum ('pending','awaiting_confirmation','confirmed','rejected','declined','revoked','expired');
create type app.contact_kind as enum ('email','phone');
create type app.notice_kind as enum (
  'child_updated','invite_sent','invite_revoked','invite_accepted','invite_declined',
  'acceptance_awaiting_confirmation','acceptance_confirmed','acceptance_rejected',
  'guardian_removed','guardian_left','managing_handed_off','possible_duplicate_child');
create type app.notice_audience as enum ('managing','guardian','subject');
create type app.push_platform as enum ('ios','android');
create type app.push_status as enum ('pending','sent','delivered','failed','undeliverable','skipped_no_consent');
create type app.consent_channel as enum ('push');
create type app.consent_purpose as enum ('guardian_notices');
