-- 04 guardianship and invites (data-model §3.5-§3.7)

create table app.guardian_invite (
  id                    uuid primary key default gen_random_uuid(),
  child_id              uuid not null references app.child (id) on delete cascade,
  invited_by_adult_id   uuid not null references app.adult (id),
  invitee_name          text not null check (char_length(btrim(invitee_name)) between 1 and 100),
  relationship          app.relationship not null,
  status                app.invite_status not null default 'pending',
  token_hash            bytea not null unique check (octet_length(token_hash) = 32),
  created_at            timestamptz not null default now(),
  expires_at            timestamptz not null default now() + interval '7 days',
  accepted_by_adult_id  uuid references app.adult (id),
  accepted_at           timestamptz,
  acceptance_expires_at timestamptz,
  decided_by_adult_id   uuid references app.adult (id),
  decided_at            timestamptz,
  closed_by_adult_id    uuid references app.adult (id),
  closed_at             timestamptz,
  close_reason          text check (close_reason in ('already_guardian')),
  updated_at            timestamptz not null default now()
);
create index invite_open_by_child on app.guardian_invite (child_id)
  where status in ('pending', 'awaiting_confirmation');

create table app.guardianship (
  id                uuid primary key default gen_random_uuid(),
  child_id          uuid not null references app.child (id) on delete restrict,
  adult_id          uuid not null references app.adult (id) on delete restrict,
  relationship      app.relationship,   -- null only for the creator's row (SI-2, FR-033)
  is_managing       boolean not null default false,
  status            app.guardianship_status not null default 'active',
  started_at        timestamptz not null default now(),
  managing_since    timestamptz,
  ended_at          timestamptz,
  ended_by_adult_id uuid references app.adult (id),
  source_invite_id  uuid references app.guardian_invite (id),
  check ((status = 'active') = (ended_at is null)),
  check (not is_managing or status = 'active')
);
create unique index guardianship_one_active_per_adult on app.guardianship (child_id, adult_id) where status = 'active';
create unique index guardianship_one_managing on app.guardianship (child_id) where is_managing;
create index guardianship_active_by_adult on app.guardianship (adult_id, child_id) where status = 'active';
create index guardianship_active_by_child on app.guardianship (child_id) where status = 'active';

create table app.guardian_invite_contact (
  invite_id     uuid primary key references app.guardian_invite (id) on delete cascade,
  child_id      uuid not null references app.child (id),
  contact_kind  app.contact_kind not null,
  contact_value text not null,
  check (
    (contact_kind = 'email' and contact_value = lower(btrim(contact_value))
       and contact_value ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    or (contact_kind = 'phone' and contact_value ~ '^\+[1-9][0-9]{7,14}$')
  )
);

-- Expiry is lazy (§3.6): callers pass now().
create function app.invite_effective_status(
  p_status app.invite_status, p_expires_at timestamptz, p_acceptance_expires_at timestamptz, p_at timestamptz)
returns app.invite_status
language sql immutable set search_path = '' as $$
  select case
    when p_status = 'pending' and p_at >= p_expires_at then 'expired'::app.invite_status
    when p_status = 'awaiting_confirmation' and p_at >= p_acceptance_expires_at then 'expired'::app.invite_status
    else p_status
  end
$$;
revoke all on function app.invite_effective_status(app.invite_status, timestamptz, timestamptz, timestamptz) from public;
grant execute on function app.invite_effective_status(app.invite_status, timestamptz, timestamptz, timestamptz)
  to authenticated;

-- Everything except token_hash, plus the effective status. All reads go through it.
create view app.guardian_invite_v with (security_invoker = true) as
  select i.id, i.child_id, i.invited_by_adult_id, i.invitee_name, i.relationship, i.status,
         i.created_at, i.expires_at, i.accepted_by_adult_id, i.accepted_at, i.acceptance_expires_at,
         i.decided_by_adult_id, i.decided_at, i.closed_by_adult_id, i.closed_at, i.close_reason, i.updated_at,
         app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) as effective_status
    from app.guardian_invite i;
