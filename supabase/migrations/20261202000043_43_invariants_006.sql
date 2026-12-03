-- 43 invariants enforced in the database (data-model 006 §6.2-§6.8). Commands check first and raise the specific code;
-- these triggers are the backstop when a command is bypassed (pgTAP 024, 025). SECURITY DEFINER so they see every row
-- whatever role is active. BEFORE triggers on one table fire in name order, so the names below sort in the order of §6:
-- bump_version, check_role_open, check_rules (shape, freeze), enforce_head, enforce_limit.

-- §6.2 a retired role takes no new membership, invite or assignment. Updates are not checked: existing holders keep their
-- rows, and revoking or removing still works.
create function app.enforce_role_open() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  if tg_table_name = 'team_assignment' then
    v_role := new.role_key;
  else
    v_role := new.role;
  end if;
  if exists (select 1 from app.role r where r.key = v_role and r.retired_at is not null) then
    raise exception 'role_retired' using errcode = 'SM036';
  end if;
  return new;
end $$;
revoke all on function app.enforce_role_open() from public;
create trigger membership_check_role_open before insert on app.membership
  for each row execute function app.enforce_role_open();
create trigger admin_invite_check_role_open before insert on app.admin_invite
  for each row execute function app.enforce_role_open();
create trigger team_assignment_check_role_open before insert on app.team_assignment
  for each row execute function app.enforce_role_open();

-- §6.3 assignment shape and freezing.
create function app.enforce_assignment_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_status app.membership_status; v_scope app.role_scope; v_head text; v_season uuid; v_team_archived timestamptz;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'ended' then
      raise exception 'staff_invariant' using errcode = 'SM038';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if (new.organization_id, new.team_id, new.membership_id, new.adult_id, new.role_key, new.source_invite_id)
       is distinct from (old.organization_id, old.team_id, old.membership_id, old.adult_id, old.role_key, old.source_invite_id) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    if old.status = 'ended' and new is distinct from old then
      raise exception 'staff_invariant' using errcode = 'SM038';
    end if;
  end if;

  select r.scope, r.head_label into v_scope, v_head from app.role r where r.key = new.role_key;
  if tg_op = 'INSERT' then
    select m.status into v_status from app.membership m where m.id = new.membership_id;
    if v_status is distinct from 'active' or v_scope is distinct from 'team' or new.status <> 'active' then
      raise exception 'staff_invariant' using errcode = 'SM038';
    end if;
  end if;
  if (new.position is null) is distinct from (v_head is null) then
    raise exception 'staff_invariant' using errcode = 'SM038';
  end if;

  -- freeze: a team of an archived season and an archived team take no insert or change. Remove from staff may still end an
  -- assignment there (research R12).
  if tg_op = 'UPDATE' and old.status = 'active' and new.status = 'ended' and new.ended_reason = 'left_staff'
     and new.position is not distinct from old.position then
    return new;
  end if;
  select t.season_id, t.archived_at into v_season, v_team_archived from app.team t where t.id = new.team_id;
  if exists (select 1 from app.season s where s.id = v_season and s.archived_at is not null) then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if v_team_archived is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  return new;
end $$;
revoke all on function app.enforce_assignment_rules() from public;
create trigger team_assignment_check_rules before insert or update on app.team_assignment
  for each row execute function app.enforce_assignment_rules();
create trigger team_assignment_check_rules_delete before delete on app.team_assignment
  for each row execute function app.enforce_assignment_rules();

-- §6.4 version and changed-at bump on tracked columns only (updated_by is not tracked). Replaces migration 33's function
-- (same signature, so the other triggers and the ACL stay) with one more branch.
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
  elsif tg_table_name = 'team_assignment' then
    v_changed := (new.position, new.status) is distinct from (old.position, old.status);
  else
    v_changed := (new.name, new.division_id, new.archived_at) is distinct from (old.name, old.division_id, old.archived_at);
  end if;
  if v_changed then
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger team_assignment_bump_version before update on app.team_assignment
  for each row execute function app.bump_version();

-- §6.5 invite shape (§3.5): the role exists and is open; a team-scoped role needs a team (and a position exactly when the
-- role has positions), an org-scoped role needs neither. The team's season or the team itself archived: SM026 / SM030.
create function app.enforce_admin_invite_shape() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r app.role; v_season uuid; v_team_archived timestamptz;
begin
  select * into r from app.role x where x.key = new.role;
  if not found then
    return new;   -- the foreign key refuses it
  end if;
  if r.retired_at is not null then
    raise exception 'role_retired' using errcode = 'SM036';
  end if;
  if r.scope = 'team' then
    if new.team_id is null or (new.position is null) is distinct from (r.head_label is null) then
      raise exception 'validation_failed' using errcode = 'SM009';
    end if;
    select t.season_id, t.archived_at into v_season, v_team_archived from app.team t where t.id = new.team_id;
    if exists (select 1 from app.season s where s.id = v_season and s.archived_at is not null) then
      raise exception 'season_archived' using errcode = 'SM026';
    end if;
    if v_team_archived is not null then
      raise exception 'team_archived' using errcode = 'SM030';
    end if;
  elsif new.team_id is not null or new.position is not null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return new;
end $$;
revoke all on function app.enforce_admin_invite_shape() from public;
create trigger admin_invite_check_shape before insert on app.admin_invite
  for each row execute function app.enforce_admin_invite_shape();

-- §6.5 at most 6 staff per team and role, counting open invites. Locks the team row, so concurrent changes to one team are
-- counted one after the other. Only a row that counts is checked: an active assignment, or an effectively open invite.
create function app.enforce_team_staff_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_counts boolean; v_count int;
begin
  if tg_table_name = 'team_assignment' then
    v_role := new.role_key;
    v_counts := new.status = 'active';
  else
    v_role := new.role;
    v_counts := app.invite_effective_status(new.status, new.expires_at, new.acceptance_expires_at, now())
                in ('pending', 'awaiting_confirmation');
  end if;
  if not v_counts then
    return new;
  end if;
  perform 1 from app.team t where t.id = new.team_id for update;
  select (select count(*) from app.team_assignment a
           where a.team_id = new.team_id and a.role_key = v_role and a.status = 'active'
             and (tg_table_name <> 'team_assignment' or a.id <> new.id))
       + (select count(*) from app.admin_invite i
           where i.team_id = new.team_id and i.role = v_role
             and (tg_table_name <> 'admin_invite' or i.id <> new.id)
             and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                 in ('pending', 'awaiting_confirmation'))
    into v_count;
  if v_count >= 6 then
    raise exception 'team_staff_limit' using errcode = 'SM034';
  end if;
  return new;
end $$;
revoke all on function app.enforce_team_staff_limit() from public;
create trigger team_assignment_enforce_limit before insert on app.team_assignment
  for each row execute function app.enforce_team_staff_limit();
create trigger admin_invite_enforce_team_limit before insert or update of status on app.admin_invite
  for each row when (new.team_id is not null) execute function app.enforce_team_staff_limit();

-- §6.5 one head per team and role, open invites included. Same lock as the limit. It also runs before an update of position
-- on an assignment, so a swap must demote the old head first.
create function app.enforce_one_head() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_counts boolean;
begin
  if new.position is distinct from 'head' then
    return new;
  end if;
  if tg_table_name = 'team_assignment' then
    v_role := new.role_key;
    v_counts := new.status = 'active';
  else
    v_role := new.role;
    v_counts := app.invite_effective_status(new.status, new.expires_at, new.acceptance_expires_at, now())
                in ('pending', 'awaiting_confirmation');
  end if;
  if not v_counts then
    return new;
  end if;
  perform 1 from app.team t where t.id = new.team_id for update;
  if exists (select 1 from app.team_assignment a
              where a.team_id = new.team_id and a.role_key = v_role and a.status = 'active' and a.position = 'head'
                and (tg_table_name <> 'team_assignment' or a.id <> new.id))
     or exists (select 1 from app.admin_invite i
                 where i.team_id = new.team_id and i.role = v_role and i.position = 'head'
                   and (tg_table_name <> 'admin_invite' or i.id <> new.id)
                   and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                       in ('pending', 'awaiting_confirmation')) then
    raise exception 'position_taken' using errcode = 'SM035';
  end if;
  return new;
end $$;
revoke all on function app.enforce_one_head() from public;
create trigger team_assignment_enforce_head before insert or update of position on app.team_assignment
  for each row execute function app.enforce_one_head();
create trigger admin_invite_enforce_head before insert or update of status on app.admin_invite
  for each row when (new.team_id is not null) execute function app.enforce_one_head();

-- §6.6 at least one active admin (an admin role: one that holds staff.manage) per organization, checked at commit. Only the
-- end of an admin-role membership matters. The operator may take the last admin away (002 FR-017): the transaction must carry
-- the marker that ops.remove_admin sets AND the session must belong to sm_operator with no other role set.
create or replace function app.assert_org_admins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not app.role_is_admin(old.role) then
    return null;
  end if;
  if exists (select 1 from app.membership m
              where m.organization_id = new.organization_id and m.status = 'active' and app.role_is_admin(m.role)) then
    return null;
  end if;
  if current_setting('app.actor', true) = 'operator'
     and pg_has_role(session_user, 'sm_operator', 'MEMBER')
     and current_setting('role') in ('sm_operator', 'none') then
    return null;
  end if;
  raise exception 'org_admin_invariant' using errcode = 'SM021';
end $$;

-- §6.6 two pools by app.role_is_admin(role): admin roles (active memberships plus open invites) at most 10 (SM017); every
-- other role at most 100 (SM033). Each count covers only rows of the new row's pool. Locks the organization row, so
-- concurrent changes to one organization are counted one after the other.
create or replace function app.enforce_admin_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_count int; v_counts_new boolean; v_admin boolean; v_role text;
begin
  perform 1 from app.organization o where o.id = new.organization_id for update;
  v_role := new.role;
  v_admin := app.role_is_admin(v_role);

  if tg_table_name = 'membership' then
    v_counts_new := new.status = 'active';
    select (select count(*) from app.membership m
             where m.organization_id = new.organization_id and m.status = 'active' and m.id <> new.id
               and app.role_is_admin(m.role) = v_admin)
         + (select count(*) from app.admin_invite i
             where i.organization_id = new.organization_id and app.role_is_admin(i.role) = v_admin
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      into v_count;
  else
    v_counts_new := app.invite_effective_status(new.status, new.expires_at, new.acceptance_expires_at, now())
                    in ('pending', 'awaiting_confirmation');
    select (select count(*) from app.membership m
             where m.organization_id = new.organization_id and m.status = 'active'
               and app.role_is_admin(m.role) = v_admin)
         + (select count(*) from app.admin_invite i
             where i.organization_id = new.organization_id and i.id <> new.id and app.role_is_admin(i.role) = v_admin
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      into v_count;
  end if;

  if v_counts_new and v_admin and v_count + 1 > 10 then
    raise exception 'admin_limit' using errcode = 'SM017';
  end if;
  if v_counts_new and not v_admin and v_count + 1 > 100 then
    raise exception 'staff_limit' using errcode = 'SM033';
  end if;
  return new;
end $$;

-- §6.6 the admin invite state machine, the 002 transitions with these rules changed: the "already holds it" test follows the
-- role scope (membership in the role for an org role, an active assignment to the invite team for a team role); a retired
-- role cannot be accepted (SM007) or confirmed (SM036), rejecting is allowed, and the closer of an already_on_team invite must be
-- on the team; the decider must hold staff.manage.
create or replace function app.enforce_admin_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status; v_scope app.role_scope; v_retired boolean; v_holds boolean; v_already boolean;
begin
  if new.status = old.status then
    return new;
  end if;
  v_eff := app.invite_effective_status(old.status, old.expires_at, old.acceptance_expires_at, now());
  select r.scope, r.retired_at is not null into v_scope, v_retired from app.role r where r.key = old.role;
  -- the accepter already holds what the invite grants (a plpgsql IF cannot hold a CASE with its own THENs)
  if new.accepted_by_adult_id is not null and old.status = 'pending' then
    if v_scope = 'team' then
      select exists (select 1 from app.team_assignment a
                      where a.team_id = old.team_id and a.adult_id = new.accepted_by_adult_id
                        and a.role_key = old.role and a.status = 'active') into v_already;
    else
      select exists (select 1 from app.membership m
                      where m.organization_id = old.organization_id and m.adult_id = new.accepted_by_adult_id
                        and m.role = old.role and m.status = 'active') into v_already;
    end if;
  end if;

  if old.status = 'pending' and new.status = 'awaiting_confirmation' then
    if v_eff <> 'pending' or old.inviter_kind <> 'adult' or new.accepted_by_adult_id is null or v_retired then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.accepted_by_adult_id = old.invited_by_adult_id then
      raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
    end if;
    if v_already then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := now();
    new.acceptance_expires_at := new.accepted_at + interval '7 days';

  elsif old.status = 'pending' and new.status = 'confirmed' then
    -- an operator's first-admin invite: no in-app confirmation step (US1-2)
    if v_eff <> 'pending' or old.inviter_kind <> 'operator' or new.accepted_by_adult_id is null or v_retired
       or v_already then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := coalesce(new.accepted_at, now());
    new.decided_at := coalesce(new.decided_at, now());
    new.decided_by_adult_id := null;

  elsif old.status = 'pending' and new.status = 'declined' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_by_kind := coalesce(new.closed_by_kind, 'adult');
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'pending' and new.status = 'revoked' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.close_reason = 'already_admin' and not exists (
         select 1 from app.membership m
          where m.organization_id = old.organization_id and m.adult_id = new.closed_by_adult_id
            and m.role = old.role and m.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.close_reason = 'already_on_team' and not exists (
         select 1 from app.team_assignment a
          where a.team_id = old.team_id and a.adult_id = new.closed_by_adult_id
            and a.role_key = old.role and a.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'awaiting_confirmation' and new.status in ('confirmed', 'rejected') then
    select exists (select 1 from app.membership m
                    where m.organization_id = old.organization_id and m.adult_id = new.decided_by_adult_id
                      and m.status = 'active' and app.role_is_admin(m.role))
      into v_holds;
    if v_eff <> 'awaiting_confirmation' or not v_holds then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.status = 'confirmed' and v_retired then
      raise exception 'role_retired' using errcode = 'SM036';
    end if;
    new.decided_at := coalesce(new.decided_at, now());

  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- §6.7 a membership cannot end while an assignment on it is active (checked at commit, so one transaction may end both).
create function app.assert_membership_no_assignments() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.team_assignment a where a.membership_id = new.id and a.status = 'active') then
    raise exception 'staff_invariant' using errcode = 'SM038';
  end if;
  return null;
end $$;
revoke all on function app.assert_membership_no_assignments() from public;
create constraint trigger membership_assert_no_assignments
  after update of status on app.membership
  deferrable initially deferred for each row
  when (old.status = 'active' and new.status <> 'active')
  execute function app.assert_membership_no_assignments();

-- §6.8 no unaudited change (audit.require_entry from migration 09).
create constraint trigger team_assignment_require_audit after insert or update or delete on app.team_assignment
  deferrable initially deferred for each row execute function audit.require_entry();
