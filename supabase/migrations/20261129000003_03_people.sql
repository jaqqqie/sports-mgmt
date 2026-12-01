-- 03 people: adult, adult_private, child, child_sensitive (data-model §3.1-§3.4, §5.6)

create table app.adult (
  id          uuid primary key references auth.users (id) on delete cascade,
  first_name  text not null check (char_length(btrim(first_name)) between 1 and 100),
  last_name   text not null check (char_length(btrim(last_name)) between 1 and 100),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table app.adult_private (
  adult_id                uuid primary key references app.adult (id) on delete cascade,
  phone_e164              text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  age_confirmed_at        timestamptz not null,
  age_attestation_version text not null check (char_length(btrim(age_attestation_version)) > 0),
  updated_at              timestamptz not null default now()
);

create table app.child (
  id             uuid primary key default gen_random_uuid(),
  first_name     text not null check (char_length(btrim(first_name)) between 1 and 100),
  last_name      text not null check (char_length(btrim(last_name)) between 1 and 100),
  preferred_name text check (preferred_name is null or char_length(btrim(preferred_name)) between 1 and 100),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table app.child_sensitive (
  child_id      uuid primary key references app.child (id) on delete cascade,
  date_of_birth date not null,
  updated_at    timestamptz not null default now()
);

-- §5.6: not in the future (one day of tolerance for time zones ahead of UTC) and under 19.
create function app.check_child_dob() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'utc')::date;
begin
  if tg_op = 'UPDATE' and new.date_of_birth = old.date_of_birth then
    return new;
  end if;
  if new.date_of_birth > v_today + 1 then
    raise exception 'invalid_dob' using errcode = 'SM006', detail = 'future';
  end if;
  if new.date_of_birth <= (v_today - interval '19 years')::date then
    raise exception 'invalid_dob' using errcode = 'SM006', detail = 'too_old';
  end if;
  return new;
end $$;
revoke all on function app.check_child_dob() from public;

create trigger child_sensitive_check_dob
  before insert or update on app.child_sensitive
  for each row execute function app.check_child_dob();
