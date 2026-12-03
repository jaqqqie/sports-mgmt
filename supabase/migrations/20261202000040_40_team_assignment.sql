-- 40 team assignments (data-model 006 §3.6): who coaches what. RLS and the select grant come in migration 42; the
-- triggers (shape, freeze, limits, version, audit) in migration 43. No DML grant to any role.

create table app.team_assignment (
  id                  uuid primary key default gen_random_uuid(),   -- the app supplies it on assign (ADR 0014)
  organization_id     uuid not null,
  team_id             uuid not null,
  membership_id       uuid not null,
  adult_id            uuid not null,                                -- = membership's (FK); for the unique index
  role_key            text not null,                                -- = membership's role (FK); for the unique indexes
  position            app.team_position,                            -- null exactly when the role has no positions (§6.3)
  status              app.assignment_status not null default 'active',
  source_invite_id    uuid references app.admin_invite (id) on delete restrict,
  created_by_adult_id uuid not null references app.adult (id) on delete restrict,
  created_at          timestamptz not null default now(),
  updated_by_adult_id uuid not null references app.adult (id) on delete restrict,
  updated_at          timestamptz not null default now(),
  version             integer not null default 1 check (version >= 1),
  ended_at            timestamptz,
  ended_by_adult_id   uuid references app.adult (id) on delete restrict,
  ended_reason        app.assignment_end_reason,
  check ((status = 'active') = (ended_at is null)),
  check ((status = 'active') = (ended_reason is null)),
  check ((status = 'active') = (ended_by_adult_id is null)),
  foreign key (team_id, organization_id) references app.team (id, organization_id) on delete restrict,
  foreign key (membership_id, organization_id, adult_id, role_key)
    references app.membership (id, organization_id, adult_id, role) on delete restrict
);
create unique index team_assignment_one_head on app.team_assignment (team_id, role_key)
  where status = 'active' and position = 'head';                                  -- SC-007 backstop
create unique index team_assignment_once on app.team_assignment (team_id, adult_id, role_key)
  where status = 'active';                                                        -- "already on this team"
create index team_assignment_active_by_adult on app.team_assignment (adult_id) where status = 'active';
create index team_assignment_active_by_team on app.team_assignment (team_id) where status = 'active';
create index team_assignment_by_membership on app.team_assignment (membership_id) where status = 'active';
create index team_assignment_by_org on app.team_assignment (organization_id);
