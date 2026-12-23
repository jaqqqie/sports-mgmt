-- 93 signed waivers (049, ADR 0031): the clubs' PDFs, what a season asks to be signed, who was sent which PDF, and the
-- signatures. Nobody reads these tables directly: everything goes through migration 94's functions.

-- Order = WAIVER_KINDS.
create type app.waiver_kind as enum ('concussion', 'liability', 'conduct', 'photo', 'equipment', 'volunteer');

-- The PDF itself. A changed PDF is a new row, so a signature always points at the bytes that were signed.
create table app.waiver_file (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references app.organization (id) on delete restrict,
  name                  text not null check (char_length(name) between 1 and 120),
  bytes                 bytea not null check (octet_length(bytes) <= 5242880 and substring(bytes from 1 for 5) = '\x255044462d'::bytea),
  byte_size             integer not null generated always as (octet_length(bytes)) stored,
  sha256                bytea not null generated always as (sha256(bytes)) stored,
  uploaded_by_adult_id  uuid not null references app.adult (id),
  uploaded_at           timestamptz not null default now(),
  unique (id, organization_id)
);
create index waiver_file_by_org on app.waiver_file (organization_id);
alter table app.waiver_file alter column bytes set storage external;   -- a PDF is compressed already

create sequence app.season_waiver_version as integer;
revoke all on sequence app.season_waiver_version from public, anon, authenticated, service_role, api_service;

create table app.season_waiver (
  season_id            uuid not null,
  kind                 app.waiver_kind not null,
  organization_id      uuid not null,
  file_id              uuid not null,
  child_signs          boolean not null,
  amount_cents         integer check (amount_cents between 100 and 200000),
  version              integer not null default nextval('app.season_waiver_version'),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  primary key (season_id, kind),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete cascade,
  foreign key (file_id, organization_id) references app.waiver_file (id, organization_id),
  check ((kind = 'equipment') = (amount_cents is not null))
);
create index season_waiver_by_org on app.season_waiver (organization_id);
create index season_waiver_by_file on app.season_waiver (file_id);

-- The server sent this PDF to this adult for this season. No foreign key on the season: these rows are never deleted, and an
-- empty season may be.
create table app.waiver_opening (
  id         bigint generated always as identity primary key,
  adult_id   uuid not null references app.adult (id),
  season_id  uuid not null,
  file_id    uuid not null references app.waiver_file (id),
  opened_at  timestamptz not null default now()
);
create index waiver_opening_latest on app.waiver_opening (adult_id, season_id, file_id, opened_at desc);

create table app.waiver_signature (
  id                uuid primary key default gen_random_uuid(),
  registration_id   uuid not null references app.season_registration (id) on delete restrict,
  organization_id   uuid not null,   -- through file_id: a direct key would lock the club after the season, and deadlock with an admin command
  child_id          uuid not null references app.child (id) on delete restrict,
  adult_id          uuid not null references app.adult (id) on delete restrict,
  kind              app.waiver_kind not null,
  file_id           uuid not null,
  sha256            bytea not null,
  answer            text not null check (answer in ('signed', 'declined')),
  typed_name        text,
  child_typed_name  text,
  child_too_young   boolean not null default false,
  amount_cents      integer,
  child_name        text not null,
  signer_name       text not null,
  signer_email      text,
  wording_version   text not null check (wording_version ~ '^waiver\.sign\.v[0-9]+$'),
  opened_at         timestamptz,
  signed_at         timestamptz not null default now(),
  unique (registration_id, kind),
  foreign key (file_id, organization_id) references app.waiver_file (id, organization_id),
  check ((answer = 'signed') = (typed_name is not null)),
  check ((answer = 'signed') = (opened_at is not null)),
  check (answer = 'signed' or (kind = 'photo' and child_typed_name is null and not child_too_young)),
  check (child_typed_name is null or not child_too_young)
);
create index waiver_signature_by_org on app.waiver_signature (organization_id);
create index waiver_signature_by_child on app.waiver_signature (child_id);

alter table app.waiver_file enable row level security;
alter table app.season_waiver enable row level security;
alter table app.waiver_opening enable row level security;
alter table app.waiver_signature enable row level security;
revoke all on app.waiver_file, app.season_waiver, app.waiver_opening, app.waiver_signature
  from public, anon, authenticated, service_role, api_service;

-- Never changed or deleted, not even by the owner (SM014).
do $$
declare t text;
begin
  foreach t in array array['waiver_file', 'waiver_opening', 'waiver_signature'] loop
    execute format('create trigger %I before update or delete on app.%I for each row execute function audit.forbid_mutation()',
                   t || '_forbid_mutation', t);
    execute format('create trigger %I before truncate on app.%I for each statement execute function audit.forbid_mutation()',
                   t || '_forbid_truncate', t);
  end loop;
end $$;

create constraint trigger season_waiver_require_audit after insert or update or delete on app.season_waiver
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger waiver_signature_require_audit after insert on app.waiver_signature
  deferrable initially deferred for each row execute function audit.require_entry();

------------------------------------------------------------------------------------------------------------
-- audit: the live action list plus three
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
  'registration.waivers_signed', 'registration.waiver_opened'   -- 049
));
