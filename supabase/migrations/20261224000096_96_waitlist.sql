-- 96 places and waitlist (050, ADR 0032): a division's limit, the season's two switches and the line. Nobody reads the new
-- tables directly: everything goes through migration 97's functions. A waitlist entry is never a sign-up, so nothing that
-- treats an active sign-up as permission to see a family's data sees one.

alter table app.division add column place_limit smallint check (place_limit between 1 and 999);

-- Copied from migration 9's live body; the division line gains the limit.
CREATE OR REPLACE FUNCTION app.bump_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_changed boolean;
begin
  if tg_table_name = 'season' then
    v_changed := (new.name, new.sport, new.start_date, new.end_date, new.age_as_of, new.archived_at)
                 is distinct from (old.name, old.sport, old.start_date, old.end_date, old.age_as_of, old.archived_at);
  elsif tg_table_name = 'division' then
    v_changed := (new.name, new.basis, new.range_from, new.range_to, new.weight_limit_lb, new.place_limit)   -- 050
                 is distinct from (old.name, old.basis, old.range_from, old.range_to, old.weight_limit_lb, old.place_limit);   -- 050
  elsif tg_table_name = 'team_assignment' then
    v_changed := (new.position, new.status) is distinct from (old.position, old.status);
  elsif tg_table_name = 'registration_window' then   -- 009
    v_changed := (new.status, new.close_date) is distinct from (old.status, old.close_date);   -- 009
  elsif tg_table_name = 'season_registration' then   -- 009
    v_changed := (new.division_id, new.status, new.team_id) is distinct from (old.division_id, old.status, old.team_id);   -- 010
  else
    v_changed := (new.name, new.division_id, new.archived_at) is distinct from (old.name, old.division_id, old.archived_at);
  end if;
  if v_changed then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION app.division_fields_json(d app.division)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('divisionId', d.id, 'name', d.name, 'basis', d.basis, 'rangeFrom', d.range_from,
                            'rangeTo', d.range_to, 'weightLimitLb', d.weight_limit_lb,
                            'placeLimit', d.place_limit)   -- 050
$function$
;

-- No row: on, not after closing, 3 days, version 0.
create table app.season_waitlist (
  season_id            uuid primary key,
  organization_id      uuid not null,
  is_on                boolean not null,
  after_close          boolean not null,
  offer_days           smallint not null check (offer_days between 1 and 14),
  version              integer not null default 1,
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete cascade
);
create index season_waitlist_by_org on app.season_waitlist (organization_id);

create type app.waitlist_status as enum ('waiting', 'offered', 'signed_up', 'left', 'removed');

-- No direct key to the club: a sign-up writes here and must not lock the club row an admin command holds.
create table app.waitlist_entry (
  id                       uuid primary key,
  organization_id          uuid not null,
  season_id                uuid not null,
  division_id              uuid,   -- null only once the entry has ended and its division was removed
  child_id                 uuid not null references app.child (id) on delete restrict,
  grade                    app.school_grade not null,
  status                   app.waitlist_status not null default 'waiting',
  joined_by_adult_id       uuid not null references app.adult (id),
  joined_at                timestamptz not null default now(),
  sharing_wording_version  text not null check (sharing_wording_version ~ '^waitlist\.sharing\.v[0-9]+$'),
  offered_by_adult_id      uuid references app.adult (id),
  offered_at               timestamptz,
  offer_last_day           date,
  registration_id          uuid references app.season_registration (id) on delete restrict,
  ended_by_adult_id        uuid references app.adult (id),
  ended_at                 timestamptz,
  version                  integer not null default 1,
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete restrict,
  foreign key (division_id, season_id, organization_id) references app.division (id, season_id, organization_id)
    on delete set null (division_id),
  check (status <> 'waiting' or num_nonnulls(offered_by_adult_id, offered_at, offer_last_day) = 0),
  check (status not in ('offered', 'signed_up') or num_nonnulls(offered_by_adult_id, offered_at, offer_last_day) = 3),
  check ((status = 'signed_up') = (registration_id is not null)),
  check ((status in ('waiting', 'offered')) = (ended_at is null)),
  check (status not in ('waiting', 'offered') or division_id is not null)
);
create unique index waitlist_entry_one_live on app.waitlist_entry (child_id, season_id) where status in ('waiting', 'offered');
create index waitlist_entry_by_division on app.waitlist_entry (division_id, joined_at, id);
create index waitlist_entry_by_season on app.waitlist_entry (season_id);
create index waitlist_entry_by_org on app.waitlist_entry (organization_id);
create index waitlist_entry_by_registration on app.waitlist_entry (registration_id);

alter table app.season_waitlist enable row level security;
alter table app.waitlist_entry enable row level security;
revoke all on app.season_waitlist, app.waitlist_entry from public, anon, authenticated, service_role, api_service;

-- An ended entry never changes (SM023), except that its division goes empty when the division is removed.
create function app.enforce_waitlist_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status not in ('waiting', 'offered') then
    if new.division_id is null and to_jsonb(new) - 'division_id' = to_jsonb(old) - 'division_id' then
      return new;
    end if;
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if (new.status, new.offered_by_adult_id, new.offered_at, new.offer_last_day)
     is distinct from (old.status, old.offered_by_adult_id, old.offered_at, old.offer_last_day) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
revoke all on function app.enforce_waitlist_transition() from public, anon, authenticated, service_role, api_service;
create trigger waitlist_entry_enforce_transition before update on app.waitlist_entry
  for each row execute function app.enforce_waitlist_transition();

create constraint trigger season_waitlist_require_audit after insert or update or delete on app.season_waitlist
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger waitlist_entry_require_audit after insert or update or delete on app.waitlist_entry
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- audit: the live action list plus six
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
  'registration.address_shown', 'registration.emergency_sent', 'registration.emergency_opened', 'season.waivers_changed',
  'registration.waivers_signed', 'registration.waiver_opened',   -- 049
  'registration.waitlist_joined', 'registration.waitlist_left', 'registration.waitlist_offered',   -- 050
  'registration.waitlist_offer_taken_back', 'registration.waitlist_removed', 'season.waitlist_changed'   -- 050
));
