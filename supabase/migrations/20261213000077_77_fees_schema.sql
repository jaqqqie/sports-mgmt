-- 77 registration fees: schema (data-model 013 §2). Permission rows, the role-definition rules, five tables (RLS on, no
-- policy, no grant: reads go through definer functions, ADR 0015), the audit action list, the narrowed audit_entry_select
-- and the org admin's grant (last). Re-created objects are copied from their live bodies (migration 75 state,
-- pg_get_functiondef after a reset), changing only what the data model names: each changed line is marked "-- 013".

------------------------------------------------------------------------------------------------------------
-- 2.1 permission rows
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, needs_mfa, area) values
  ('fees.read',   'See a season''s fee, whether Stripe is connected, and who has paid: each registration''s child name, division, status and date, and its payments.', true, 'admin'),   -- 013
  ('fees.manage', 'Connect the organization to Stripe, set a season''s fee, and mark fees paid by cash or cheque or undo that.', true, 'admin');   -- 013

------------------------------------------------------------------------------------------------------------
-- 2.2 the role check: body as migration 71 (live), plus the fee pair rules
------------------------------------------------------------------------------------------------------------
create or replace function app.assert_role_definitions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1
               from app.role r
               join app.role_permission rp on rp.role_key = r.key
               join app.permission p on p.key = rp.permission_key
              where (not r.needs_mfa and p.needs_mfa)
                 or (r.scope = 'team' and p.area = 'admin')
                 or (r.scope <> 'league' and p.area = 'league')
                 or (r.scope = 'league' and p.area <> 'league')) then
    raise exception 'role_definition_invalid' using errcode = 'SM031';
  end if;
  if exists (select 1
               from app.role r
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.manage')   -- 009
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.read'))   -- 009
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.read')   -- 009
                      or exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.manage'))   -- 009
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))) then   -- 009
    raise exception 'role_definition_invalid' using errcode = 'SM031';
  end if;
  if exists (select 1
               from app.role r
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'rosters.manage')   -- 010
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'registrations.read'))   -- 010
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_rosters.read')   -- 010
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_teams.read'))) then   -- 010
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 010
  end if;
  -- 011 rules 1-3 and 8: a position row sits on a team role with a head label, holds a teams-area permission that is not own_teams.read,
  -- needs no second step unless the role does, and is never own_team_schedules.read (every coach on a team reads its schedule)
  if exists (select 1   -- 011
               from app.role_position_permission pp   -- 011
               join app.role r on r.key = pp.role_key   -- 011
               join app.permission p on p.key = pp.permission_key   -- 011
              where r.scope <> 'team' or r.head_label is null   -- 011
                 or p.area <> 'teams' or pp.permission_key = 'own_teams.read'   -- 011
                 or (p.needs_mfa and not r.needs_mfa)   -- 011
                 or pp.permission_key = 'own_team_schedules.read') then   -- 011
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 011
  end if;   -- 011
  -- 011 rules 4-7: schedules.manage needs schedules.read, which needs season_setup.read; own_team_schedules.read needs own_teams.read;
  -- own_team_practices.manage (role-wide or in any position) needs own_team_schedules.read role-wide
  if exists (select 1   -- 011
               from app.role r   -- 011
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'schedules.manage')   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'schedules.read'))   -- 011
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'schedules.read')   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))   -- 011
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_schedules.read')   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_teams.read'))   -- 011
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_practices.manage')   -- 011
                      or exists (select 1 from app.role_position_permission x where x.role_key = r.key and x.permission_key = 'own_team_practices.manage'))   -- 011
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_schedules.read'))) then   -- 011
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 011
  end if;   -- 011
  -- 012 rules 1-5 (research R10): team_chats.read needs season_setup.read; team_chats.moderate and chat_reports.manage need team_chats.read;
  -- own_team_chat.participate needs own_teams.read; own_team_chat.moderate (role-wide or in any position) needs own_team_chat.participate role-wide
  if exists (select 1   -- 012
               from app.role r   -- 012
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'team_chats.read')   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))   -- 012
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'team_chats.moderate')   -- 012
                      or exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'chat_reports.manage'))   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'team_chats.read'))   -- 012
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.participate')   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_teams.read'))   -- 012
                 or ((exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.moderate')   -- 012
                      or exists (select 1 from app.role_position_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.moderate'))   -- 012
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'own_team_chat.participate'))) then   -- 012
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 012
  end if;   -- 012
  -- 012 rule 5: own_team_chat.participate is never granted by position (app.chat_member_rooms reads role_permission only)
  if exists (select 1 from app.role_position_permission x where x.permission_key = 'own_team_chat.participate') then   -- 012
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 012
  end if;   -- 012
  -- 013: fees.manage needs fees.read; fees.read needs season_setup.read (the fee routes check the season under RLS)
  if exists (select 1   -- 013
               from app.role r   -- 013
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.manage')   -- 013
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.read'))   -- 013
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.read')   -- 013
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))) then   -- 013
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 013
  end if;   -- 013
  -- 013: no position grants a fee permission (role_position_permission already refuses admin-area keys: rule 011-1)
  return null;
end $$;

------------------------------------------------------------------------------------------------------------
-- 2.3 tables. RLS on, no policy, no grant (the default privileges of migration 1 revoke everything).
-- The composite foreign keys onto season_registration use the existing season_registration_id_season_org_key
-- (migration 65): no new unique constraint.
------------------------------------------------------------------------------------------------------------
create table app.season_fee (
  season_id            uuid primary key,
  organization_id      uuid not null,
  amount_cents         integer check (amount_cents between 100 and 200000),   -- null = cleared; the row stays so the version never repeats
  version              integer not null default 1 check (version >= 1),
  updated_by_adult_id  uuid not null references app.adult (id),
  updated_at           timestamptz not null default now(),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete cascade
);

create table app.org_stripe_account (
  organization_id       uuid primary key references app.organization (id) on delete restrict,
  stripe_account_id     text not null unique check (stripe_account_id ~ '^acct_[A-Za-z0-9_]{1,64}$'),
  card_payments_status  text not null default 'pending'
                          check (card_payments_status in ('active', 'pending', 'restricted', 'unsupported', 'inactive', 'closed')),
  details_submitted     boolean not null default false,
  connected_by_adult_id uuid not null references app.adult (id),
  connected_at          timestamptz not null default now(),
  status_synced_at      timestamptz
);

create table app.card_payment (
  id                        uuid primary key,
  organization_id           uuid not null,
  season_id                 uuid not null,
  registration_id           uuid not null,
  stripe_account_id         text not null,
  stripe_payment_intent_id  text not null unique check (stripe_payment_intent_id ~ '^pi_[A-Za-z0-9_]{1,64}$'),
  amount_cents              integer not null check (amount_cents > 0),
  currency                  text not null default 'usd' check (currency = 'usd'),
  status                    text not null default 'requires_payment_method'
                              check (status in ('requires_payment_method', 'requires_confirmation', 'requires_action', 'processing',
                                                'requires_capture', 'canceled', 'succeeded')),
  amount_refunded_cents     integer not null default 0,
  refunds                   jsonb not null default '[]',
  succeeded_at              timestamptz,
  started_by_adult_id       uuid not null references app.adult (id),
  created_at                timestamptz not null default now(),
  stripe_synced_at          timestamptz,
  foreign key (registration_id, season_id, organization_id)
    references app.season_registration (id, season_id, organization_id) on delete restrict,
  check (amount_refunded_cents between 0 and amount_cents),
  check ((status = 'succeeded') = (succeeded_at is not null))
);
create index card_payment_by_registration on app.card_payment (registration_id);
create index card_payment_by_season on app.card_payment (season_id);

create table app.fee_mark (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null,
  season_id            uuid not null,
  registration_id      uuid not null,
  method               text not null check (method in ('cash', 'cheque')),
  note                 text check (note is null or (note = btrim(note) and char_length(note) between 1 and 200)),
  amount_cents         integer check (amount_cents is null or amount_cents > 0),
  marked_by_adult_id   uuid not null references app.adult (id),
  marked_at            timestamptz not null default now(),
  undone_by_adult_id   uuid references app.adult (id),
  undone_at            timestamptz,
  foreign key (registration_id, season_id, organization_id)
    references app.season_registration (id, season_id, organization_id) on delete restrict,
  check ((undone_at is null) = (undone_by_adult_id is null))
);
create unique index fee_mark_one_standing on app.fee_mark (registration_id) where undone_at is null;

create table app.stripe_event (
  id                 text primary key check (id ~ '^evt_[A-Za-z0-9_]{1,255}$'),
  endpoint           text not null check (endpoint in ('payments', 'accounts')),
  type               text not null check (char_length(type) between 1 and 200),
  stripe_account_id  text,
  object_id          text,
  outcome            text not null check (outcome in ('applied', 'ignored')),
  reason             text check (reason in ('unhandled_type', 'unknown_account', 'unknown_payment', 'account_mismatch')),
  received_at        timestamptz not null default now(),
  check ((outcome = 'ignored') = (reason is not null))
);

alter table app.season_fee enable row level security;
alter table app.org_stripe_account enable row level security;
alter table app.card_payment enable row level security;
alter table app.fee_mark enable row level security;
alter table app.stripe_event enable row level security;

------------------------------------------------------------------------------------------------------------
-- 2.4 audit: migration 71's action list plus the six fee actions, and the narrowed read policy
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
  'chat_report.made', 'chat_report.closed',
  'fee.amount_changed', 'fee.stripe_connected', 'fee.marked_paid', 'fee.mark_undone', 'fee.card_paid', 'fee.card_refunded'   -- 013 adds the last six
));

-- As migration 63 with one more condition on the org branch: fee.* entries (their `after` holds children's names and
-- money) also need fees.read. This only removes rows an activity.read holder saw; nobody gains rows.
drop policy audit_entry_select on audit.entry;
create policy audit_entry_select on audit.entry for select to authenticated
  using (child_id in (select authz.my_active_child_ids())
         or (organization_ids && array(select authz.my_org_ids_with('activity.read'))
             and (action not like 'registration%'
                  or organization_ids && array(select authz.my_org_ids_with('registrations.read')))
             and (action not like 'fee.%'                                                          -- 013
                  or organization_ids && array(select authz.my_org_ids_with('fees.read')))));     -- 013

------------------------------------------------------------------------------------------------------------
-- 2.5 the org admin's grant (last: one role.changed entry; the deferred assert_role_definitions sees the final state)
------------------------------------------------------------------------------------------------------------
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['fees.read', 'fees.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
