-- 99 start a league or club (051, ADR 0033): each league and club stores our approval, and a trigger keeps one that isn't
-- approved from opening sign-ups, being listed or holding a Stripe account.

create type app.approval_status as enum ('waiting', 'approved', 'declined');

-- Rows that exist take the first default (approved); later ones wait unless a command says otherwise. No row is rewritten.
-- authenticated could read these two tables whole; it now reads named columns, so the new ones (who made it, why we declined)
-- come only from a function that checks who asks.
revoke select on app.league, app.organization from authenticated;
grant select (id, name, created_at, updated_at) on app.league to authenticated;
grant select (id, league_id, name, created_at, updated_at) on app.organization to authenticated;

alter table app.league
  add column approval app.approval_status not null default 'approved',
  add column created_by_adult_id uuid references app.adult (id),
  add column approval_sent_at timestamptz,
  add column approval_decided_at timestamptz,
  add column decline_reason text check (char_length(btrim(decline_reason)) between 1 and 300),
  add constraint league_decline_reason_when_declined check ((approval = 'declined') = (decline_reason is not null));
alter table app.league alter column approval set default 'waiting';

alter table app.organization
  add column approval app.approval_status not null default 'approved',
  add column created_by_adult_id uuid references app.adult (id),
  add column approval_sent_at timestamptz,
  add column approval_decided_at timestamptz,
  add column decline_reason text check (char_length(btrim(decline_reason)) between 1 and 300),
  add constraint organization_decline_reason_when_declined check ((approval = 'declined') = (decline_reason is not null));
alter table app.organization alter column approval set default 'waiting';

-- The limit of three counts by creator.
create index league_waiting_by_creator on app.league (created_by_adult_id) where approval = 'waiting';
create index organization_waiting_by_creator on app.organization (created_by_adult_id) where approval = 'waiting';

-- The gate, for every database role and every command that writes these tables.
create function app.enforce_approved() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_approval app.approval_status;
begin
  if tg_table_name = 'registration_window' then
    if new.status <> 'open' then
      return new;
    end if;
  elsif tg_table_name in ('org_listing', 'league_listing') then
    if not new.is_public then
      return new;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.stripe_account_id is not distinct from old.stripe_account_id then
      return new;
    end if;
  end if;
  if tg_table_name = 'league_listing' then
    select l.approval into v_approval from app.league l where l.id = new.league_id;
  else
    select o.approval into v_approval from app.organization o where o.id = new.organization_id;
  end if;
  if v_approval is distinct from 'approved'::app.approval_status then
    raise exception 'not_approved' using errcode = 'SM069';
  end if;
  return new;
end $$;
revoke all on function app.enforce_approved() from public, anon, authenticated, service_role, api_service;

create trigger registration_window_enforce_approved before insert or update on app.registration_window
  for each row execute function app.enforce_approved();
create trigger org_listing_enforce_approved before insert or update on app.org_listing
  for each row execute function app.enforce_approved();
create trigger league_listing_enforce_approved before insert or update on app.league_listing
  for each row execute function app.enforce_approved();
create trigger org_stripe_account_enforce_approved before insert or update on app.org_stripe_account
  for each row execute function app.enforce_approved();

------------------------------------------------------------------------------------------------------------
-- audit: the live action list plus six (league.sent_again/approved/declined, org.sent_again/approved/declined)
------------------------------------------------------------------------------------------------------------
alter table audit.entry drop constraint entry_action_check;
alter table audit.entry add constraint entry_action_check check (action in (
  'adult.profile_created', 'adult.profile_updated', 'child.created', 'child.updated', 'invite.created',
  'invite.link_reissued', 'invite.revoked', 'invite.accepted', 'invite.declined', 'invite.closed_already_guardian',
  'invite.confirmed', 'invite.rejected', 'guardian.removed', 'guardian.left', 'guardian.managing_handed_off',
  'account.age_declined', 'account.abandoned_signups_deleted', 'league.created', 'league.renamed', 'org.created',
  'org.renamed', 'admin_invite.created', 'admin_invite.link_reissued', 'admin_invite.revoked',
  'admin_invite.declined', 'admin_invite.accepted', 'admin_invite.accepted_direct',
  'admin_invite.closed_already_admin', 'admin_invite.confirmed', 'admin_invite.rejected', 'admin.removed',
  'admin.left', 'admin.restored', 'admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out', 'season.created',
  'season.updated', 'season.archived', 'season.restored', 'season.deleted', 'division.added', 'division.updated',
  'division.removed', 'team.added', 'team.updated', 'team.archived', 'team.restored', 'team.deleted',
  'admin_invite.closed_already_on_team', 'staff.assigned', 'staff.position_changed', 'staff.unassigned',
  'staff.stepped_down', 'staff.removed', 'role.defined', 'role.changed', 'role.retired', 'staff.role_removed',
  'org.league_changed', 'league_invite.created', 'league_invite.accepted', 'league_invite.declined',
  'league_invite.revoked', 'league_invite.closed_already_admin', 'registration_window.opened',
  'registration_window.closed', 'registration_window.close_date_changed', 'registration.created',
  'registration.withdrawn', 'registration.placed', 'registration.moved', 'registration.removed',
  'registration.team_put_on', 'registration.team_moved', 'registration.team_taken_off', 'team_event.added',
  'team_event.changed', 'team_event.cancelled', 'team_event.deleted', 'chat_post.edited', 'chat_post.removed',
  'chat_report.made', 'chat_report.closed', 'fee.amount_changed', 'fee.stripe_connected', 'fee.marked_paid',
  'fee.mark_undone', 'fee.card_paid', 'fee.card_refunded', 'org.listing_changed', 'league.listing_changed',
  'season.questions_changed', 'child.details_changed', 'registration.private_opened', 'registration.address_hidden',
  'registration.address_shown', 'registration.emergency_sent', 'registration.emergency_opened',
  'season.waivers_changed', 'registration.waivers_signed', 'registration.waiver_opened',
  'registration.waitlist_joined', 'registration.waitlist_left', 'registration.waitlist_offered',
  'registration.waitlist_offer_taken_back', 'registration.waitlist_removed', 'season.waitlist_changed',
  'league.sent_again', 'league.approved', 'league.declined', 'org.sent_again', 'org.approved', 'org.declined'));
