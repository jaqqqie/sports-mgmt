-- 33 invariants enforced in the database (data-model 005 §5). Commands check first and raise the specific code; these
-- triggers are the backstop when a command is bypassed. SECURITY DEFINER so they see every row whatever role is active.
-- Trigger names sort so that team_bump_version, team_check_open run before team_enforce_limit (the order of §5.3 then §5.2).

-- §5.3 and §5.4: keys do not move; a team of an archived season is frozen; an archived team is frozen (restore passes)
-- and cannot be deleted.
create function app.enforce_team_open() returns trigger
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
  if tg_op = 'UPDATE' and old.archived_at is not null and new.archived_at is not null
     and (new.name, new.division_id) is distinct from (old.name, old.division_id) then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  if tg_op = 'DELETE' and old.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function app.enforce_team_open() from public;
create trigger team_check_open before insert or update or delete on app.team
  for each row execute function app.enforce_team_open();

-- §5.2 at most 20 teams per division, archived included. Locks the division row, so concurrent inserts and moves are
-- counted one after the other. The moving row still has its old division, so it is not counted.
create function app.enforce_team_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.division_id is distinct from old.division_id then
    perform 1 from app.division d where d.id = new.division_id for update;
    if (select count(*) from app.team t where t.division_id = new.division_id) >= 20 then
      raise exception 'team_limit' using errcode = 'SM028';
    end if;
  end if;
  return new;
end $$;
revoke all on function app.enforce_team_limit() from public;
create trigger team_enforce_limit before insert or update of division_id on app.team
  for each row execute function app.enforce_team_limit();

-- §5.5 version and changed-at bump on tracked columns only (updated_by is not tracked). Replaces migration 28's function
-- (same signature, so the season and division triggers and the ACL stay) with a third branch for team.
create or replace function app.bump_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_changed boolean;
begin
  if tg_table_name = 'season' then
    v_changed := (new.name, new.sport, new.start_date, new.end_date, new.age_as_of, new.archived_at)
                 is distinct from (old.name, old.sport, old.start_date, old.end_date, old.age_as_of, old.archived_at);
  elsif tg_table_name = 'division' then
    v_changed := (new.name, new.basis, new.range_from, new.range_to, new.weight_limit_lb)
                 is distinct from (old.name, old.basis, old.range_from, old.range_to, old.weight_limit_lb);
  else
    v_changed := (new.name, new.division_id, new.archived_at) is distinct from (old.name, old.division_id, old.archived_at);
  end if;
  if v_changed then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger team_bump_version before update on app.team
  for each row execute function app.bump_version();

-- §5.7 no unaudited change (audit.require_entry from migration 09).
create constraint trigger team_require_audit after insert or update or delete on app.team
  deferrable initially deferred for each row execute function audit.require_entry();
