-- 15 leagues, organizations, admin invites, memberships (data-model 002 §3.1-§3.5)

create table app.league (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table app.organization (
  id         uuid primary key default gen_random_uuid(),
  league_id  uuid not null references app.league (id) on delete restrict,
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index organization_by_league on app.organization (league_id);

create table app.admin_invite (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references app.organization (id) on delete restrict,
  role                  app.membership_role not null default 'org_admin',
  inviter_kind          app.admin_inviter_kind not null,
  invited_by_adult_id   uuid references app.adult (id),
  invitee_name          text not null check (char_length(btrim(invitee_name)) between 1 and 100),
  status                app.invite_status not null default 'pending',
  token_hash            bytea not null unique check (octet_length(token_hash) = 32),
  created_at            timestamptz not null default now(),
  expires_at            timestamptz not null default now() + interval '7 days',
  accepted_by_adult_id  uuid references app.adult (id),
  accepted_at           timestamptz,
  acceptance_expires_at timestamptz,
  decided_by_adult_id   uuid references app.adult (id),
  decided_at            timestamptz,
  closed_by_kind        app.admin_inviter_kind,
  closed_by_adult_id    uuid references app.adult (id),
  closed_at             timestamptz,
  close_reason          text check (close_reason in ('already_admin')),
  updated_at            timestamptz not null default now(),
  check ((inviter_kind = 'adult') = (invited_by_adult_id is not null))
);
create index admin_invite_open_by_org on app.admin_invite (organization_id)
  where status in ('pending', 'awaiting_confirmation');

create table app.admin_invite_contact (
  invite_id       uuid primary key references app.admin_invite (id) on delete cascade,
  organization_id uuid not null references app.organization (id),
  contact_kind    app.contact_kind not null,
  contact_value   text not null,
  check (
    (contact_kind = 'email' and contact_value = lower(btrim(contact_value))
       and contact_value ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    or (contact_kind = 'phone' and contact_value ~ '^\+[1-9][0-9]{7,14}$')
  )
);

create table app.membership (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references app.organization (id) on delete restrict,
  adult_id           uuid not null references app.adult (id) on delete restrict,
  role               app.membership_role not null default 'org_admin',
  status             app.membership_status not null default 'active',
  started_at         timestamptz not null default now(),
  ended_at           timestamptz,
  ended_by_kind      app.admin_inviter_kind,
  ended_by_adult_id  uuid references app.adult (id),
  source_invite_id   uuid references app.admin_invite (id),
  restored_from_id   uuid references app.membership (id),
  check ((status = 'active') = (ended_at is null)),
  check ((status = 'active') = (ended_by_kind is null))
);
create unique index membership_one_active on app.membership (organization_id, adult_id, role) where status = 'active';
create index membership_active_by_adult on app.membership (adult_id, organization_id) where status = 'active';
create index membership_active_by_org on app.membership (organization_id) where status = 'active';

-- Everything except token_hash, plus the effective status (lazy expiry, as app.guardian_invite_v).
create view app.admin_invite_v with (security_invoker = true) as
  select i.id, i.organization_id, i.role, i.inviter_kind, i.invited_by_adult_id, i.invitee_name, i.status,
         i.created_at, i.expires_at, i.accepted_by_adult_id, i.accepted_at, i.acceptance_expires_at,
         i.decided_by_adult_id, i.decided_at, i.closed_by_kind, i.closed_by_adult_id, i.closed_at, i.close_reason,
         i.updated_at,
         app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) as effective_status
    from app.admin_invite i;
