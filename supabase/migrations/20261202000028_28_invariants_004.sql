-- 28 invariants enforced in the database (data-model 004 §5). Commands check first and raise the specific code; these
-- triggers are the backstop when a command is bypassed. SECURITY DEFINER so they see every row whatever role is active.

-- §5.2 at most 30 divisions per season. Locks the season row, so concurrent inserts are counted one after the other.
create function app.enforce_division_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from app.season s where s.id = new.season_id for update;
  if (select count(*) from app.division d where d.season_id = new.season_id) >= 30 then
    raise exception 'division_limit' using errcode = 'SM025';
  end if;
  return new;
end $$;
revoke all on function app.enforce_division_limit() from public;
create trigger division_enforce_limit before insert on app.division
  for each row execute function app.enforce_division_limit();

-- §5.3 and §5.4 on season: keys do not move; an archived season's own fields are frozen (restore and the FK's
-- set null of copied_from_season_id pass).
create function app.enforce_season_frozen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if old.archived_at is not null and new.archived_at is not null
     and (new.name, new.sport, new.start_date, new.end_date, new.age_as_of)
         is distinct from (old.name, old.sport, old.start_date, old.end_date, old.age_as_of) then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  return new;
end $$;
revoke all on function app.enforce_season_frozen() from public;
create trigger season_enforce_frozen before update on app.season
  for each row execute function app.enforce_season_frozen();

-- §5.3 and §5.4 on division: keys do not move; no division of an archived season is added, changed or removed.
create function app.enforce_division_season_open() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_season uuid;
begin
  if tg_op = 'UPDATE'
     and (new.season_id is distinct from old.season_id or new.organization_id is distinct from old.organization_id) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  v_season := case when tg_op = 'DELETE' then old.season_id else new.season_id end;
  if exists (select 1 from app.season s where s.id = v_season and s.archived_at is not null) then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function app.enforce_division_season_open() from public;
create trigger division_enforce_season_open before insert or update or delete on app.division
  for each row execute function app.enforce_division_season_open();

-- §5.5 version and changed-at bump on tracked columns only (updated_by and copied_from_season_id are not tracked).
create function app.bump_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_changed boolean;
begin
  if tg_table_name = 'season' then
    v_changed := (new.name, new.sport, new.start_date, new.end_date, new.age_as_of, new.archived_at)
                 is distinct from (old.name, old.sport, old.start_date, old.end_date, old.age_as_of, old.archived_at);
  else
    v_changed := (new.name, new.basis, new.range_from, new.range_to, new.weight_limit_lb)
                 is distinct from (old.name, old.basis, old.range_from, old.range_to, old.weight_limit_lb);
  end if;
  if v_changed then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;
revoke all on function app.bump_version() from public;
create trigger season_bump_version before update on app.season
  for each row execute function app.bump_version();
create trigger division_bump_version before update on app.division
  for each row execute function app.bump_version();

-- §5.7 no unaudited change (audit.require_entry from migration 09).
create constraint trigger season_require_audit after insert or update or delete on app.season
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger division_require_audit after insert or update or delete on app.division
  deferrable initially deferred for each row execute function audit.require_entry();
