-- 25 seasons and divisions (data-model 004 §3.1, §3.2). Written only through the app.* commands (migration 29).

create table app.season (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references app.organization (id) on delete restrict,
  name                  text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  sport                 app.sport not null,
  start_date            date not null,
  end_date              date not null,
  age_as_of             date not null,
  archived_at           timestamptz,
  archived_by_adult_id  uuid references app.adult (id) on delete restrict,
  copied_from_season_id uuid,
  created_by_adult_id   uuid not null references app.adult (id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_by_adult_id   uuid not null references app.adult (id) on delete restrict,
  updated_at            timestamptz not null default now(),
  version               integer not null default 1 check (version >= 1),
  check (end_date >= start_date),
  check (start_date >= date '2000-01-01' and end_date <= date '2099-12-31'
         and age_as_of between date '2000-01-01' and date '2099-12-31'),
  check ((archived_at is null) = (archived_by_adult_id is null)),
  check (copied_from_season_id is distinct from id),
  unique (id, organization_id),
  foreign key (copied_from_season_id, organization_id)
    references app.season (id, organization_id) on delete set null (copied_from_season_id)
);
create unique index season_name_per_org on app.season (organization_id, lower(name));   -- archived ones included
create index season_by_org on app.season (organization_id, start_date desc);

create table app.division (
  id                  uuid primary key default gen_random_uuid(),
  season_id           uuid not null,
  organization_id     uuid not null,
  name                text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  basis               app.division_basis not null,
  range_from          smallint not null,
  range_to            smallint not null,
  weight_limit_lb     smallint check (weight_limit_lb between 40 and 300),
  created_by_adult_id uuid not null references app.adult (id) on delete restrict,
  created_at          timestamptz not null default now(),
  updated_by_adult_id uuid not null references app.adult (id) on delete restrict,
  updated_at          timestamptz not null default now(),
  version             integer not null default 1 check (version >= 1),
  check (range_from <= range_to),
  check ((basis = 'grade' and range_from between 0 and 12 and range_to between 0 and 12)
      or (basis = 'age'   and range_from between 3 and 19 and range_to between 3 and 19)),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete restrict,
  unique (id, organization_id)
);
create unique index division_name_per_season on app.division (season_id, lower(name));   -- also serves season_id lookups
create index division_by_org on app.division (organization_id);
