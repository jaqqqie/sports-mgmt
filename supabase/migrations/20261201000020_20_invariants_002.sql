-- 20 invariants enforced in the database (data-model 002 §5.2-§5.6). Trigger functions are SECURITY DEFINER so they see
-- every row whatever role is active when a deferred trigger fires at commit.

-- §5.2 at least one active admin per organization, checked at commit. Only a status change away from active fires it, so a
-- new organization with no admin yet is fine. The operator may take the last admin away (FR-017): the transaction must carry
-- the marker that ops.remove_admin sets AND the session must belong to sm_operator with no other role set (an
-- application connection can set the GUC but is not a member of sm_operator).
create function app.assert_org_admins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.membership m
              where m.organization_id = new.organization_id and m.role = 'org_admin' and m.status = 'active') then
    return null;
  end if;
  if current_setting('app.actor', true) = 'operator'
     and pg_has_role(session_user, 'sm_operator', 'MEMBER')
     and current_setting('role') in ('sm_operator', 'none') then
    return null;
  end if;
  raise exception 'org_admin_invariant' using errcode = 'SM021';
end $$;
revoke all on function app.assert_org_admins() from public;

create constraint trigger membership_assert_admins
  after update of status on app.membership
  deferrable initially deferred for each row
  when (old.status = 'active' and new.status <> 'active' and old.role = 'org_admin')
  execute function app.assert_org_admins();

-- §5.3 admin invite state machine. Callers set accepted_by / closed_by / decided_by; the trigger checks them and stamps
-- the times. Every transition not listed raises SM007; terminal states cannot change.
create function app.enforce_admin_invite_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_eff app.invite_status;
begin
  if new.status = old.status then
    return new;
  end if;
  v_eff := app.invite_effective_status(old.status, old.expires_at, old.acceptance_expires_at, now());

  if old.status = 'pending' and new.status = 'awaiting_confirmation' then
    if v_eff <> 'pending' or old.inviter_kind <> 'adult' or new.accepted_by_adult_id is null then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    if new.accepted_by_adult_id = old.invited_by_adult_id then
      raise exception 'cannot_accept_own_invite' using errcode = 'SM010';
    end if;
    if exists (select 1 from app.membership m
                where m.organization_id = old.organization_id and m.adult_id = new.accepted_by_adult_id
                  and m.role = old.role and m.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.accepted_at := now();
    new.acceptance_expires_at := new.accepted_at + interval '7 days';

  elsif old.status = 'pending' and new.status = 'confirmed' then
    -- an operator's first-admin invite: no in-app confirmation step (US1-2)
    if v_eff <> 'pending' or old.inviter_kind <> 'operator' or new.accepted_by_adult_id is null
       or exists (select 1 from app.membership m
                   where m.organization_id = old.organization_id and m.adult_id = new.accepted_by_adult_id
                     and m.role = old.role and m.status = 'active') then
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
    new.closed_at := coalesce(new.closed_at, now());

  elsif old.status = 'awaiting_confirmation' and new.status in ('confirmed', 'rejected') then
    if v_eff <> 'awaiting_confirmation' or not exists (
         select 1 from app.membership m
          where m.organization_id = old.organization_id and m.adult_id = new.decided_by_adult_id
            and m.role = 'org_admin' and m.status = 'active') then
      raise exception 'invite_invalid' using errcode = 'SM007';
    end if;
    new.decided_at := coalesce(new.decided_at, now());

  else
    raise exception 'invite_invalid' using errcode = 'SM007';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function app.enforce_admin_invite_transition() from public;

create trigger admin_invite_enforce_transition
  before update of status on app.admin_invite
  for each row execute function app.enforce_admin_invite_transition();

-- §5.4 at most 10 admins plus open invites per organization (post-change state, effective status for invites).
-- Locks the organization row, so concurrent changes to one organization are counted one after the other.
create function app.enforce_admin_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_count int; v_counts_new boolean;
begin
  perform 1 from app.organization o where o.id = new.organization_id for update;

  if tg_table_name = 'membership' then
    v_counts_new := new.status = 'active';
    select (select count(*) from app.membership m
             where m.organization_id = new.organization_id and m.status = 'active' and m.id <> new.id)
         + (select count(*) from app.admin_invite i
             where i.organization_id = new.organization_id
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      into v_count;
  else
    v_counts_new := app.invite_effective_status(new.status, new.expires_at, new.acceptance_expires_at, now())
                    in ('pending', 'awaiting_confirmation');
    select (select count(*) from app.membership m
             where m.organization_id = new.organization_id and m.status = 'active')
         + (select count(*) from app.admin_invite i
             where i.organization_id = new.organization_id and i.id <> new.id
               and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now())
                   in ('pending', 'awaiting_confirmation'))
      into v_count;
  end if;

  if v_counts_new and v_count + 1 > 10 then
    raise exception 'admin_limit' using errcode = 'SM017';
  end if;
  return new;
end $$;
revoke all on function app.enforce_admin_limit() from public;

create trigger membership_enforce_limit
  before insert or update of status on app.membership
  for each row execute function app.enforce_admin_limit();
create trigger admin_invite_enforce_limit
  before insert or update of status on app.admin_invite
  for each row execute function app.enforce_admin_limit();

-- §5.6 no unaudited change (audit.require_entry from migration 09). Not on mfa_check or mfa_failure (sign-in bookkeeping;
-- the lockout itself is audited by the failure that causes it).
create constraint trigger league_require_audit after insert or update or delete on app.league
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger organization_require_audit after insert or update or delete on app.organization
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger membership_require_audit after insert or update or delete on app.membership
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger admin_invite_require_audit after insert or update or delete on app.admin_invite
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger admin_invite_contact_require_audit after insert or update or delete on app.admin_invite_contact
  deferrable initially deferred for each row execute function audit.require_entry();
create constraint trigger mfa_factor_require_audit after insert or update or delete on app.mfa_factor
  deferrable initially deferred for each row execute function audit.require_entry();
