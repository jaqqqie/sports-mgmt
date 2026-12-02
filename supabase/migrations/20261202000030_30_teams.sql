-- 30 teams (data-model 005 §3.1, §3.2). The division gains one more unique key so a team's season and organization are
-- database facts: the composite foreign key (division_id, season_id, organization_id) cannot be satisfied by a division of
-- another season or org. id is already the primary key, so the new index cannot fail on existing rows.

alter table app.division add constraint division_id_season_org_key unique (id, season_id, organization_id);

create table app.team (
  id                   uuid primary key default gen_random_uuid(),   -- the app supplies it on add (ADR 0014)
  organization_id      uuid not null,                                -- the policy column; equal to the division's (FK)
  season_id            uuid not null,                                -- equal to the division's (FK); immutable (§5.4)
  division_id          uuid not null,                                -- changes on a move, only within the season (FK)
  name                 text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  archived_at          timestamptz,
  archived_by_adult_id uuid references app.adult (id) on delete restrict,
  created_by_adult_id  uuid not null references app.adult (id) on delete restrict,
  created_at           timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id) on delete restrict,
  updated_at           timestamptz not null default now(),
  version              integer not null default 1 check (version >= 1),
  check ((archived_at is null) = (archived_by_adult_id is null)),
  foreign key (division_id, season_id, organization_id)
    references app.division (id, season_id, organization_id) on delete restrict,
  unique (id, organization_id)                                       -- 006's coach assignments take a composite FK to it
);
create unique index team_name_per_season on app.team (season_id, lower(name));   -- archived included; also serves season_id lookups
create index team_by_division on app.team (division_id);                          -- counts, the FK's restrict check
create index team_by_org on app.team (organization_id);
