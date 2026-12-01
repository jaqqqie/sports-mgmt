-- 09 invariants enforced in the database (data-model §5.1, §5.4, §5.5, §5.7)
-- Trigger functions are SECURITY DEFINER so they see every row whatever role is active when a deferred
-- trigger fires at commit.

-- §5.1 exactly one managing guardian and at least one active guardian per child, checked at commit.
create function app.assert_child_guardians() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_child uuid; v_active int; v_managing int;
begin
  if tg_table_name = 'child' then
    v_child := new.id;
  elsif tg_op = 'DELETE' then
    v_child := old.child_id;
  else
    v_child := new.child_id;
  end if;
  if not exists (select 1 from app.child c where c.id = v_child) then
    return null;
  end if;
  select count(*) filter (where g.status = 'active'), count(*) filter (where g.is_managing)
    into v_active, v_managing
    from app.guardianship g where g.child_id = v_child;
  if v_active < 1 or v_managing <> 1 then
    raise exception 'child_guardian_invariant' using errcode = 'SM012';
  end if;
  return null;
end $$;
revoke all on function app.assert_child_guardians() from public;

create constraint trigger guardianship_assert_guardians
  after insert or update or delete on app.guardianship
  deferrable initially deferred for each row execute function app.assert_child_guardians();
create constraint trigger child_assert_guardians
  after insert on app.child
  deferrable initially deferred for each row execute function app.assert_child_guardians();

-- §5.4 at most 8 guardians plus open invites (post-change state, effective status for invites).
create function app.enforce_guardian_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_count int; v_counts_new boolean;
begin
  perform 1 from app.child c where c.id = new.child_id for update;

  if tg_table_name = 'guardianship' then
    v_counts_new := new.status = 'active';
    select (select count(*) from app.guardianship g
             where g.child_id = new.child_id and g.status = 'active' and g.id <> new.id)
         + (select count(*) from app.guardian_invite i
             where i.child_id = new.child_id
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      into v_count;
  else
    v_counts_new := app.invite_effective_status(new.status, new.expires_at, new.acceptance_expires_at, now())
                    in ('pending', 'awaiting_confirmation');
    select (select count(*) from app.guardianship g
             where g.child_id = new.child_id and g.status = 'active')
         + (select count(*) from app.guardian_invite i
             where i.child_id = new.child_id and i.id <> new.id
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      into v_count;
  end if;

  if v_counts_new and v_count + 1 > 8 then
    raise exception 'guardian_limit' using errcode = 'SM003';
  end if;
  return new;
end $$;
revoke all on function app.enforce_guardian_limit() from public;

create trigger guardianship_enforce_limit
  before insert or update of status on app.guardianship
  for each row execute function app.enforce_guardian_limit();
create trigger guardian_invite_enforce_limit
  before insert or update of status on app.guardian_invite
  for each row execute function app.enforce_guardian_limit();

-- §5.5 invite state machine. Callers set accepted_by / closed_by / decided_by; the trigger checks them and
-- stamps the times. Every transition not listed raises SM007; terminal states cannot change.
create function app.enforce_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status;
begin
  if new.status = old.status then
    return new;
  end if;
  v_eff := app.invite_effective_status(old.status, old.expires_at, old.acceptance_expires_at, now());

  if old.status = 'pending' and new.status = 'awaiting_confirmation' then
    if v_eff <> 'pending' or new.accepted_by_adult_id is null then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.accepted_by_adult_id = old.invited_by_adult_id then
      raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
    end if;
    if exists (select 1 from app.guardianship g
                where g.child_id = old.child_id and g.adult_id = new.accepted_by_adult_id and g.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := now();
    new.acceptance_expires_at := new.accepted_at + interval '7 days';

  elsif old.status = 'pending' and new.status = 'declined' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'pending' and new.status = 'revoked' then
    if v_eff <> 'pending' then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.close_reason = 'already_guardian' and not exists (
         select 1 from app.guardianship g
          where g.child_id = old.child_id and g.adult_id = new.closed_by_adult_id and g.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'awaiting_confirmation' and new.status in ('confirmed', 'rejected') then
    if v_eff <> 'awaiting_confirmation' or not exists (
         select 1 from app.guardianship g
          where g.child_id = old.child_id and g.adult_id = new.decided_by_adult_id
            and g.status = 'active' and g.is_managing) then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.decided_at := coalesce(new.decided_at, now());

  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function app.enforce_invite_transition() from public;

create trigger guardian_invite_enforce_transition
  before update of status on app.guardian_invite
  for each row execute function app.enforce_invite_transition();

-- §5.7 no unaudited change: at commit this transaction must hold at least one audit entry.
create function audit.require_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from audit.entry e where e.txid = txid_current()) then
    raise exception 'unaudited_change' using errcode = 'SM013';
  end if;
  return null;
end $$;
revoke all on function audit.require_entry() from public;

create constraint trigger adult_require_audit after insert or update or delete on app.adult
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger adult_private_require_audit after insert or update or delete on app.adult_private
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_require_audit after insert or update or delete on app.child
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger child_sensitive_require_audit after insert or update or delete on app.child_sensitive
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger guardianship_require_audit after insert or update or delete on app.guardianship
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger guardian_invite_require_audit after insert or update or delete on app.guardian_invite
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger guardian_invite_contact_require_audit after insert or update or delete on app.guardian_invite_contact
  deferrable initially deferred for each row execute function audit.require_entry();
