-- 100 start a league or club (051, ADR 0033): commands, reads and the operator's decisions. Re-created functions are copied
-- from their live bodies; changed lines are marked "-- 051". Refusals name a field, never a value.
-- Lock order: the creator's adult row, then league, then organization.

------------------------------------------------------------------------------------------------------------
-- permission
------------------------------------------------------------------------------------------------------------
insert into app.permission (key, description, area) values
  ('league_clubs.manage', 'Add clubs to the league, invite their first admin, and correct the league''s name.', 'league');

-- every league role that administers the league gains it (role.changed audit)
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                       || 'league_clubs.manage'::app.permission_key)
  from app.role r
 where r.scope = 'league'
   and exists (select 1 from app.role_permission rp where rp.role_key = r.key and rp.permission_key = 'league_admins.read')
 order by r.key;

------------------------------------------------------------------------------------------------------------
-- internal
------------------------------------------------------------------------------------------------------------
create function app.check_approval_kind(p_kind text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_kind is null or p_kind not in ('league', 'org') then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'kind';
  end if;
end $$;

-- What counts against the limit of three: leagues, and clubs with no league.
create function app.waiting_count(p_adult uuid) returns int
language sql stable security definer set search_path = '' as $$
  select (select count(*) from app.league l where l.created_by_adult_id = p_adult and l.approval = 'waiting')::int
       + (select count(*) from app.organization o
           where o.created_by_adult_id = p_adult and o.approval = 'waiting' and o.league_id is null)::int
$$;

-- May correct the name and send again.
create function app.may_correct(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind when 'league' then authz.has_league_permission(p_id, 'league_clubs.manage')
                     else coalesce(authz.has_permission(p_id, 'staff.manage'), false) end
$$;

create function app.had_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.membership m where m.organization_id = p_org and app.role_is_admin(m.role))
$$;

-- Stands for exactly the waiting clubs, by name, that approving a league would approve; null when there are none.
create function app.league_check_code(p_league uuid) returns text
language sql stable security definer set search_path = '' as $$
  select left(encode(sha256(convert_to(jsonb_agg(jsonb_build_array(o.id, o.name) order by o.id)::text, 'UTF8')), 'hex'), 20)
    from app.organization o where o.league_id = p_league and o.approval = 'waiting'
$$;

-- Closes what a league's admin invited to a club, except one just accepted. p_by null: the operator.
create function app.close_league_invites(p_org uuid, p_by uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v app.admin_invite%rowtype; v_kind text := case when p_by is null then 'operator' else 'adult' end;
begin
  for v in
    select * from app.admin_invite i
     where i.organization_id = p_org and i.inviter_kind = 'adult' and app.role_is_admin(i.role)
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) = 'pending'
     order by i.created_at, i.id for update
  loop
    update app.admin_invite set status = 'revoked', closed_by_kind = v_kind::app.admin_inviter_kind, closed_by_adult_id = p_by
     where id = v.id;
    perform app.write_org_audit('admin_invite.revoked', v_kind, p_by, array[p_org], p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked') || app.invite_snapshot(v));
  end loop;
end $$;

-- A league may invite only while a club has never had an admin, so its open invites end when the first one joins, however they
-- joined, and when the club leaves the league.
create function app.end_league_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'membership' then
    if app.role_is_admin(new.role) and not exists (
         select 1 from app.membership m where m.organization_id = new.organization_id and m.id <> new.id and app.role_is_admin(m.role)) then
      perform app.close_league_invites(new.organization_id, new.adult_id);
    end if;
  elsif not app.had_admin(new.id) then
    perform app.close_league_invites(new.id, null);
  end if;
  return null;
end $$;
create trigger membership_end_league_invites after insert on app.membership
  for each row execute function app.end_league_invites();
create trigger organization_end_league_invites after update of league_id on app.organization
  for each row when (old.league_id is distinct from new.league_id) execute function app.end_league_invites();

-- Names are read by people who decide on them, so what can't be seen is refused: control characters, line separators and
-- direction overrides. From the live body; the one new condition is marked.
create or replace function app.valid_name(p_value text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or char_length(btrim(p_value)) not between 1 and 100
     or p_value ~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]' then   -- 051
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return btrim(p_value);
end $$;

revoke all on function app.check_approval_kind(text), app.waiting_count(uuid), app.may_correct(text, uuid), app.had_admin(uuid),
  app.league_check_code(uuid), app.close_league_invites(uuid, uuid), app.end_league_invites()
  from public, anon, authenticated, service_role, api_service;

------------------------------------------------------------------------------------------------------------
-- start
------------------------------------------------------------------------------------------------------------
create function app.start_league(p_id uuid, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v_name text; v_role text; v_membership uuid;
begin
  perform 1 from app.adult a where a.id = v_actor for no key update;
  if exists (select 1 from app.league l where l.id = p_id and l.created_by_adult_id = v_actor) then
    return true;
  end if;
  if p_id is null or exists (select 1 from app.league l where l.id = p_id) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  v_name := app.valid_name(p_name);
  if app.waiting_count(v_actor) >= 3 then
    raise exception 'waiting_limit' using errcode = 'SM070';
  end if;
  v_role := app.default_league_invite_role();
  if v_role is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
  end if;
  insert into app.league (id, name, created_by_adult_id, approval_sent_at)
  values (p_id, v_name, v_actor, now()) on conflict (id) do nothing;
  if not found then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  insert into app.league_membership (league_id, adult_id, role) values (p_id, v_actor, v_role) returning id into v_membership;
  perform app.write_org_audit('league.created', 'adult', v_actor, null, p_league => p_id, p_subject => v_actor,
    p_membership => v_membership, p_after => jsonb_build_object('name', v_name, 'creatorRole', v_role),
    p_league_ids => array[p_id]);
  return false;
end $$;

create function app.start_club(p_id uuid, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v_name text; v_role text; v_membership uuid;
begin
  perform 1 from app.adult a where a.id = v_actor for no key update;
  if exists (select 1 from app.organization o where o.id = p_id and o.created_by_adult_id = v_actor) then
    return true;
  end if;
  if p_id is null or exists (select 1 from app.organization o where o.id = p_id) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  v_name := app.valid_name(p_name);
  if app.waiting_count(v_actor) >= 3 then
    raise exception 'waiting_limit' using errcode = 'SM070';
  end if;
  v_role := app.default_invite_role();
  if v_role is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
  end if;
  insert into app.organization (id, name, created_by_adult_id, approval_sent_at)
  values (p_id, v_name, v_actor, now()) on conflict (id) do nothing;
  if not found then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  insert into app.membership (organization_id, adult_id, role) values (p_id, v_actor, v_role) returning id into v_membership;
  perform app.write_org_audit('org.created', 'adult', v_actor, array[p_id], p_subject => v_actor,
    p_membership => v_membership, p_after => jsonb_build_object('name', v_name, 'leagueId', null, 'creatorRole', v_role));
  return false;
end $$;

create function app.add_league_club(p_league uuid, p_id uuid, p_name text, p_i_run_it boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v_name text; v_role text; v_membership uuid;
  v_league_approval app.approval_status; o app.organization;
begin
  if p_league is null or not authz.has_league_permission(p_league, 'league_clubs.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  -- the league's lock orders this against approving it and against another add
  select l.approval into v_league_approval from app.league l where l.id = p_league for update;
  if not authz.has_league_permission(p_league, 'league_clubs.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select * into o from app.organization x where x.id = p_id;
  if found and o.created_by_adult_id = v_actor and o.league_id = p_league then
    return true;
  end if;
  if p_id is null or o.id is not null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  v_name := app.valid_name(p_name);
  if (select count(*) from app.organization x where x.league_id = p_league) >= 50 then
    raise exception 'club_limit' using errcode = 'SM071';
  end if;
  insert into app.organization (id, league_id, name, approval, created_by_adult_id, approval_sent_at)
  values (p_id, p_league, v_name,
          case when v_league_approval = 'approved' then 'approved'::app.approval_status else 'waiting'::app.approval_status end,
          v_actor, now())
  on conflict (id) do nothing;
  if not found then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  if p_i_run_it then
    v_role := app.default_invite_role();
    if v_role is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
    end if;
    insert into app.membership (organization_id, adult_id, role) values (p_id, v_actor, v_role) returning id into v_membership;
  end if;
  perform app.write_org_audit('org.created', 'adult', v_actor, array[p_id], p_league => p_league,
    p_subject => case when v_membership is not null then v_actor end, p_membership => v_membership,
    p_after => jsonb_build_object('name', v_name, 'leagueId', p_league, 'creatorRole', v_role),
    p_league_ids => array[p_league]);
  return false;
end $$;

------------------------------------------------------------------------------------------------------------
-- the first admin of a club someone else runs
------------------------------------------------------------------------------------------------------------
create function app.invite_club_admin(p_league uuid, p_org uuid, p_id uuid, p_name text, p_email text, p_token_hash bytea)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v app.admin_invite%rowtype; v_name text; v_contact text; v_role text; v_org uuid;
begin
  if p_league is null or not authz.has_league_permission(p_league, 'league_clubs.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.league l where l.id = p_league for update;
  if not authz.has_league_permission(p_league, 'league_clubs.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  -- only a club made in the app that is in this league now
  perform 1 from app.organization o
    where o.id = p_org and o.league_id = p_league and o.created_by_adult_id is not null for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  select i.organization_id into v_org from app.admin_invite i where i.id = p_id and i.invited_by_adult_id = v_actor;
  if v_org = p_org then
    return true;
  end if;
  if app.had_admin(p_org) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_id is null or exists (select 1 from app.admin_invite i where i.id = p_id) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'id';
  end if;
  v_name := app.valid_name(p_name);
  begin
    v_contact := app.valid_contact('email', p_email);
  exception when sqlstate 'SM009' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'contact';
  end;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  v_role := app.default_invite_role();
  if v_role is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'no_default_role';
  end if;
  for v in
    select * from app.admin_invite i
     where i.organization_id = p_org and app.role_is_admin(i.role)
       and app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) = 'pending'
     order by i.created_at, i.id for update
  loop
    update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = v_actor where id = v.id;
    perform app.write_org_audit('admin_invite.revoked', 'adult', v_actor, array[p_org], p_invite => v.id,
      p_before => jsonb_build_object('status', 'pending'),
      p_after => jsonb_build_object('status', 'revoked') || app.invite_snapshot(v));
  end loop;
  insert into app.admin_invite (id, organization_id, role, inviter_kind, invited_by_adult_id, invitee_name, token_hash)
  values (p_id, p_org, v_role, 'adult', v_actor, v_name, p_token_hash)
  returning * into v;
  insert into app.admin_invite_contact (invite_id, organization_id, contact_kind, contact_value)
  values (v.id, p_org, 'email', v_contact);
  perform app.write_org_audit('admin_invite.created', 'adult', v_actor, array[p_org], p_invite => v.id,
    p_after => jsonb_build_object('inviteeName', v_name, 'status', 'pending', 'inviterKind', 'adult') || app.invite_snapshot(v),
    p_sens_after => jsonb_build_object('contact_kind', 'email', 'contact_value', v_contact));
  return false;
end $$;

-- The invite the league admin just made: they hold no role in the club, so RLS shows them no invite row.
create function app.league_club_invite(p_league uuid, p_id uuid)
returns table (invite_id uuid, invitee_name text, expires_at timestamptz, inviter_name text, role_key text, role_label text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.invitee_name, i.expires_at, app.display_name(i.invited_by_adult_id), i.role, r.label
    from app.admin_invite i
    join app.organization o on o.id = i.organization_id and o.league_id = p_league
    join app.role r on r.key = i.role
   where i.id = p_id and i.invited_by_adult_id = authz.current_adult_id()
     and authz.has_league_permission(p_league, 'league_clubs.manage')
$$;

------------------------------------------------------------------------------------------------------------
-- correct the name, send again, the gate's check, what a page shows
------------------------------------------------------------------------------------------------------------
create function app.rename_waiting(p_kind text, p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v_name text; v_old text; v_approval app.approval_status; v_league uuid; v_orgs uuid[];
begin
  perform app.check_approval_kind(p_kind);
  if not app.may_correct(p_kind, p_id) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_kind = 'league' then
    select l.name, l.approval into v_old, v_approval from app.league l where l.id = p_id for update;
  else
    select o.name, o.approval, o.league_id into v_old, v_approval, v_league from app.organization o where o.id = p_id for update;
  end if;
  if not app.may_correct(p_kind, p_id) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if v_approval = 'approved' then
    raise exception 'already_approved' using errcode = 'SM072';
  end if;
  v_name := app.valid_name(p_name);
  if v_name = v_old then
    return;
  end if;
  if p_kind = 'league' then
    select coalesce(array_agg(o.id order by o.name, o.id), '{}'::uuid[]) into v_orgs from app.organization o where o.league_id = p_id;
    update app.league set name = v_name, updated_at = now() where id = p_id;
    perform app.write_org_audit('league.renamed', 'adult', v_actor, v_orgs, p_league => p_id,
      p_before => jsonb_build_object('name', v_old), p_after => jsonb_build_object('name', v_name),
      p_league_ids => array[p_id]);
  else
    update app.organization set name = v_name, updated_at = now() where id = p_id;
    perform app.write_org_audit('org.renamed', 'adult', v_actor, array[p_id], p_league => v_league,
      p_before => jsonb_build_object('name', v_old), p_after => jsonb_build_object('name', v_name));
  end if;
end $$;

create function app.send_again(p_kind text, p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor(); v_name text; v_old text; v_approval app.approval_status; v_league uuid;
  v_creator uuid;
begin
  perform app.check_approval_kind(p_kind);
  if not app.may_correct(p_kind, p_id) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_kind = 'league' then
    select l.created_by_adult_id into v_creator from app.league l where l.id = p_id;
  else
    select o.created_by_adult_id into v_creator from app.organization o where o.id = p_id;
  end if;
  perform 1 from app.adult a where a.id = v_creator for no key update;
  if p_kind = 'league' then
    select l.name, l.approval into v_old, v_approval from app.league l where l.id = p_id for update;
  else
    select o.name, o.approval, o.league_id into v_old, v_approval, v_league from app.organization o where o.id = p_id for update;
  end if;
  if not app.may_correct(p_kind, p_id) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if v_approval = 'approved' then
    raise exception 'already_approved' using errcode = 'SM072';
  elsif v_approval = 'waiting' then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'not_declined';
  end if;
  v_name := app.valid_name(p_name);
  if v_league is null and app.waiting_count(v_creator) >= 3 then
    raise exception 'waiting_limit' using errcode = 'SM070';
  end if;
  if p_kind = 'league' then
    update app.league set name = v_name, approval = 'waiting', approval_sent_at = now(), approval_decided_at = null,
           decline_reason = null, updated_at = now() where id = p_id;
    perform app.write_org_audit('league.sent_again', 'adult', v_actor, null, p_league => p_id,
      p_before => jsonb_build_object('name', v_old, 'approval', 'declined'),
      p_after => jsonb_build_object('name', v_name, 'approval', 'waiting'), p_league_ids => array[p_id]);
  else
    update app.organization set name = v_name, approval = 'waiting', approval_sent_at = now(), approval_decided_at = null,
           decline_reason = null, updated_at = now() where id = p_id;
    perform app.write_org_audit('org.sent_again', 'adult', v_actor, array[p_id], p_league => v_league,
      p_before => jsonb_build_object('name', v_old, 'approval', 'declined'),
      p_after => jsonb_build_object('name', v_name, 'approval', 'waiting'));
  end if;
end $$;

create function app.require_org_approved(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_actor();
  if p_org is null or not authz.holds_permission(p_org, 'fees.manage') then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if not exists (select 1 from app.organization o where o.id = p_org and o.approval = 'approved') then
    raise exception 'not_approved' using errcode = 'SM069';
  end if;
end $$;

create function app.approval_of(p_kind text, p_id uuid) returns table (state text, reason text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.check_approval_kind(p_kind);
  if p_kind = 'league' then
    if not authz.has_league_permission(p_id, 'league.read') then
      return;
    end if;
    return query
      select l.approval::text, case when app.may_correct('league', l.id) then l.decline_reason end
        from app.league l where l.id = p_id;
  else
    return query
      select case when o.approval = 'waiting' and l.id is not null and l.approval <> 'approved' then 'with_league'
                  else o.approval::text end,
             case when app.may_correct('org', o.id) then o.decline_reason end
        from app.organization o
        left join app.league l on l.id = o.league_id
       where o.id = p_id and o.id in (select authz.my_admin_area_org_ids());
  end if;
end $$;

-- The return type grows, so the function is dropped and made again.
drop function app.league_member_orgs(uuid);
create function app.league_member_orgs(p_league uuid)
returns table (org_id uuid, org_name text, admin_state text, invitee_name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not authz.has_league_permission(p_league, 'league.read') then
    return;
  end if;
  return query
    select o.id, o.name,
           case when a.open then case when i.invitee_name is null then 'none' else 'invited' end end,   -- 051
           i.invitee_name   -- 051
      from app.organization o
     cross join lateral (select o.created_by_adult_id is not null and not app.had_admin(o.id) as open) a   -- 051
      left join lateral (select x.invitee_name from app.admin_invite x   -- 051
                          where a.open and x.organization_id = o.id and app.role_is_admin(x.role)
                            and app.invite_effective_status(x.status, x.expires_at, x.acceptance_expires_at, now())
                                in ('pending', 'awaiting_confirmation')
                          order by x.created_at desc, x.id limit 1) i on true
     where o.league_id = p_league order by o.name, o.id;
end $$;

revoke all on function app.start_league(uuid, text), app.start_club(uuid, text), app.add_league_club(uuid, uuid, text, boolean),
  app.invite_club_admin(uuid, uuid, uuid, text, text, bytea), app.league_club_invite(uuid, uuid),
  app.rename_waiting(text, uuid, text), app.send_again(text, uuid, text), app.require_org_approved(uuid),
  app.approval_of(text, uuid), app.league_member_orgs(uuid) from public, anon, authenticated, service_role, api_service;
grant execute on function app.start_league(uuid, text), app.start_club(uuid, text), app.add_league_club(uuid, uuid, text, boolean),
  app.invite_club_admin(uuid, uuid, uuid, text, text, bytea), app.league_club_invite(uuid, uuid),
  app.rename_waiting(text, uuid, text), app.send_again(text, uuid, text), app.require_org_approved(uuid),
  app.approval_of(text, uuid), app.league_member_orgs(uuid) to authenticated;

------------------------------------------------------------------------------------------------------------
-- the operator: what is waiting, approve, decline
------------------------------------------------------------------------------------------------------------
create function ops.list_waiting()
returns table (kind text, id uuid, name text, created_by_name text, created_by_email text, sent_at timestamptz, clubs text[], code text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform ops.require_operator();
  return query
    select w.kind, w.id, w.name, app.display_name(w.creator), (select u.email::text from auth.users u where u.id = w.creator),
           w.sent_at, w.clubs, case when w.kind = 'league' then app.league_check_code(w.id) end
      from (select 'league'::text as kind, l.id, l.name, l.created_by_adult_id as creator,
                   coalesce(l.approval_sent_at, l.created_at) as sent_at,
                   array(select o.name from app.organization o where o.league_id = l.id order by o.name, o.id) as clubs
              from app.league l where l.approval = 'waiting'
            union all
            select 'org'::text, o.id, o.name, o.created_by_adult_id, coalesce(o.approval_sent_at, o.created_at), '{}'::text[]
              from app.organization o
              left join app.league l on l.id = o.league_id
             where o.approval = 'waiting' and (l.id is null or l.approval = 'approved')) w
     order by w.sent_at, w.id;
end $$;

-- p_code: from the list, for a league with waiting clubs. A club added or renamed since then changes it.
create function ops.approve(p_kind text, p_id uuid, p_name text, p_code text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; v_approval app.approval_status; v_league uuid; v_audit bigint; v_told uuid[]; v_adult uuid; c record; v_code text;
  v_actor jsonb := jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator');
  v_before jsonb := jsonb_build_object('approval', 'waiting');
begin
  perform ops.require_operator();
  perform app.check_approval_kind(p_kind);
  if p_kind = 'league' then
    select l.name, l.approval into v_name, v_approval from app.league l where l.id = p_id for update;
  else
    perform 1 from app.league l where l.id = (select o.league_id from app.organization o where o.id = p_id) for share;
    select o.name, o.approval, o.league_id into v_name, v_approval, v_league
      from app.organization o where o.id = p_id for update;
  end if;
  if v_approval is distinct from 'waiting'::app.approval_status then
    raise exception 'not_found' using errcode = 'SM001', detail = 'not_waiting';
  end if;
  if exists (select 1 from app.league l where l.id = v_league and l.approval <> 'approved') then
    raise exception 'not_found' using errcode = 'SM001', detail = 'with_league';
  end if;
  if p_kind = 'league' then
    -- held before they are read, so none is renamed between this check and its approval
    perform 1 from app.organization o where o.league_id = p_id order by o.id for update;
    v_code := app.league_check_code(p_id);
  end if;
  if v_name is distinct from btrim(p_name) or v_code is distinct from p_code then
    raise exception 'edit_conflict' using errcode = 'SM022';
  end if;

  if p_kind = 'org' then
    update app.organization set approval = 'approved', approval_decided_at = now(), updated_at = now() where id = p_id;
    v_audit := app.write_org_audit('org.approved', 'operator', null, array[p_id], p_league => v_league,
      p_before => v_before, p_after => jsonb_build_object('name', v_name, 'approval', 'approved'));
    perform app.notify_org_admins(p_id, 'admin_approved', 'admin', null, null, v_audit, v_actor);
    return;
  end if;

  update app.league set approval = 'approved', approval_decided_at = now(), updated_at = now() where id = p_id;
  v_audit := app.write_org_audit('league.approved', 'operator', null, null, p_league => p_id,
    p_before => v_before, p_after => jsonb_build_object('name', v_name, 'approval', 'approved'), p_league_ids => array[p_id]);
  v_told := array(select distinct m.adult_id from app.league_membership m
                   where m.league_id = p_id and m.status = 'active'
                     and app.role_holds_permission(m.role, 'league_clubs.manage'));
  foreach v_adult in array v_told loop
    perform app.notify_admin(v_adult, 'admin_approved', 'admin', null, null, v_audit,
      v_actor || jsonb_build_object('leagueName', v_name));
  end loop;
  for c in
    select o.id, o.name from app.organization o
     where o.league_id = p_id and o.approval = 'waiting' order by o.name, o.id for update
  loop
    update app.organization set approval = 'approved', approval_decided_at = now(), updated_at = now() where id = c.id;
    v_audit := app.write_org_audit('org.approved', 'operator', null, array[c.id], p_league => p_id,
      p_before => v_before, p_after => jsonb_build_object('name', c.name, 'approval', 'approved'), p_league_ids => array[p_id]);
    -- each person is told once, however many clubs they run
    for v_adult in
      select m.adult_id from app.membership m
       where m.organization_id = c.id and m.status = 'active' and app.role_is_admin(m.role) and m.adult_id <> all (v_told)
       order by m.started_at, m.id
    loop
      perform app.notify_admin(v_adult, 'admin_approved', 'admin', c.id, null, v_audit, v_actor);
      v_told := v_told || v_adult;
    end loop;
  end loop;
end $$;

-- The reason goes to those who can act on it: the notice and the row. The audit keeps it in the sensitive part.
create function ops.decline(p_kind text, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; v_approval app.approval_status; v_league uuid; v_audit bigint; v_adult uuid; v_reason text := btrim(p_reason);
  v_params jsonb;
begin
  perform ops.require_operator();
  perform app.check_approval_kind(p_kind);
  if p_kind = 'league' then
    select l.name, l.approval into v_name, v_approval from app.league l where l.id = p_id for update;
  else
    perform 1 from app.league l where l.id = (select o.league_id from app.organization o where o.id = p_id) for share;
    select o.name, o.approval, o.league_id into v_name, v_approval, v_league
      from app.organization o where o.id = p_id for update;
  end if;
  if v_approval is distinct from 'waiting'::app.approval_status then
    raise exception 'not_found' using errcode = 'SM001', detail = 'not_waiting';
  end if;
  if exists (select 1 from app.league l where l.id = v_league and l.approval <> 'approved') then
    raise exception 'not_found' using errcode = 'SM001', detail = 'with_league';
  end if;
  if v_reason is null or char_length(v_reason) not between 1 and 300 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'reason';
  end if;
  v_params := jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'reason', v_reason);
  if p_kind = 'org' then
    update app.organization set approval = 'declined', decline_reason = v_reason, approval_decided_at = now(), updated_at = now()
     where id = p_id;
    v_audit := app.write_org_audit('org.declined', 'operator', null, array[p_id], p_league => v_league,
      p_before => jsonb_build_object('approval', 'waiting'),
      p_after => jsonb_build_object('name', v_name, 'approval', 'declined'),
      p_sens_after => jsonb_build_object('reason', v_reason));
    perform app.notify_org_admins(p_id, 'admin_declined', 'admin', null, null, v_audit, v_params);
    return;
  end if;
  update app.league set approval = 'declined', decline_reason = v_reason, approval_decided_at = now(), updated_at = now()
   where id = p_id;
  v_audit := app.write_org_audit('league.declined', 'operator', null, null, p_league => p_id,
    p_before => jsonb_build_object('approval', 'waiting'),
    p_after => jsonb_build_object('name', v_name, 'approval', 'declined'),
    p_sens_after => jsonb_build_object('reason', v_reason), p_league_ids => array[p_id]);
  for v_adult in
    select distinct m.adult_id from app.league_membership m
     where m.league_id = p_id and m.status = 'active' and app.role_holds_permission(m.role, 'league_clubs.manage')
  loop
    perform app.notify_admin(v_adult, 'admin_declined', 'admin', null, null, v_audit,
      v_params || jsonb_build_object('leagueName', v_name));
  end loop;
end $$;

revoke all on function ops.list_waiting(), ops.approve(text, uuid, text, text), ops.decline(text, uuid, text)
  from public, anon, authenticated, service_role, api_service;
grant execute on function ops.list_waiting(), ops.approve(text, uuid, text, text), ops.decline(text, uuid, text) to sm_operator;

------------------------------------------------------------------------------------------------------------
-- replaced from their live bodies
------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops.create_league(p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text; v_id uuid;
begin
  perform ops.require_operator();
  v_name := app.valid_name(p_name);
  insert into app.league (name, approval) values (v_name, 'approved') returning id into v_id;   -- 051
  perform app.write_org_audit('league.created', 'operator', null, null, p_league => v_id,
    p_after => jsonb_build_object('name', v_name),
    p_league_ids => array[v_id]);   -- 008b
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION ops.create_org(p_league uuid, p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text; v_id uuid;
begin
  perform ops.require_operator();
  if p_league is not null then
    perform 1 from app.league l where l.id = p_league for share;
    if not found then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
  end if;
  v_name := app.valid_name(p_name);
  insert into app.organization (league_id, name, approval) values (p_league, v_name, 'approved') returning id into v_id;   -- 051
  perform app.write_org_audit('org.created', 'operator', null, array[v_id], p_league => p_league,
    p_after => jsonb_build_object('name', v_name, 'leagueId', p_league),
    p_league_ids => case when p_league is not null then array[p_league] end);   -- 008b
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION app.notify_admin(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_org uuid, p_admin_invite uuid, p_audit_entry bigint, p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_params jsonb := p_params;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' or exists (
       select 1 from jsonb_object_keys(p_params) k
        where k <> all (array['actorName', 'subjectName', 'orgName', 'leagueName', 'oldName', 'newName', 'method', 'actorKind',
                         'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole', 'needsMfa', 'scope', 'actorElsewhere',
                         'headTaken', 'reason']))   -- 051
     or (p_params ? 'method' and (p_params ->> 'method') <> all (array['passkey', 'totp', 'co_admin', 'operator']))
     or (p_params ? 'actorKind' and (p_params ->> 'actorKind') <> all (array['adult', 'operator']))
     or exists (select 1 from jsonb_each(p_params) e
                 where (e.key in ('teamName', 'seasonName', 'positionLabel', 'reason') and jsonb_typeof(e.value) <> 'string')
                    or (e.key = 'roleLabel' and jsonb_typeof(e.value) not in ('string', 'null')))
     or (p_params ? 'position' and jsonb_typeof(p_params -> 'position') not in ('string', 'null'))
     or (p_params ? 'position' and (p_params ->> 'position') <> all (array['head', 'assistant']))
     or (p_params ? 'isAdminRole' and jsonb_typeof(p_params -> 'isAdminRole') <> 'boolean')
     or (p_params ? 'needsMfa' and jsonb_typeof(p_params -> 'needsMfa') <> 'boolean')
     or (p_params ? 'actorElsewhere' and jsonb_typeof(p_params -> 'actorElsewhere') <> 'boolean')
     or (p_params ? 'headTaken' and (jsonb_typeof(p_params -> 'headTaken') <> 'boolean' or (p_params -> 'headTaken') <> 'true'::jsonb))
     or (p_params ? 'scope' and (jsonb_typeof(p_params -> 'scope') <> 'string' or (p_params ->> 'scope') <> all (array['org', 'team']))) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_org is not null and not (v_params ? 'orgName') then
    v_params := v_params || jsonb_build_object('orgName', (select o.name from app.organization o where o.id = p_org));
  end if;
  -- clock_timestamp(): several notices of one transaction keep their order in the list
  insert into app.notice (recipient_adult_id, kind, audience, organization_id, admin_invite_id, audit_entry_id, params, created_at)
  values (p_recipient, p_kind, p_audience, p_org, p_admin_invite, p_audit_entry, v_params, clock_timestamp())
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION app.league_activity(p_league uuid, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 20)
 RETURNS TABLE(entry_id bigint, occurred_at timestamp with time zone, at_iso text, action text, actor_kind text, actor_name text, actor_is_me boolean, actor_elsewhere boolean, subject_name text, role_label text, org_name text, name_before text, name_after text, league_before text, league_after text, mfa_kind text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id(); v_league_name text;
begin
  if not authz.has_league_permission(p_league, 'league_activity.read') then
    return;
  end if;
  select l.name into v_league_name from app.league l where l.id = p_league;
  return query
    select e.id, e.occurred_at,
           to_char(e.occurred_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
           e.action, e.actor_kind,
           case when e.actor_kind = 'adult' and not x.elsewhere then e.actor_display_name end,
           coalesce(e.actor_adult_id = v_me, false),
           x.elsewhere,
           coalesce(
             (select app.display_name(e.subject_adult_id)
               where exists (select 1 from app.league_membership m
                              where m.adult_id = e.subject_adult_id and m.league_id = p_league)),
             (select s.actor_display_name from audit.entry s
               where e.subject_adult_id is not null and s.actor_adult_id = e.subject_adult_id
                 and s.league_ids @> array[p_league]
               order by s.id desc limit 1),
             (select i.invitee_name from app.league_invite i where i.id = e.invite_id),
             e.after ->> 'inviteeName'),
           coalesce(e.after #>> '{role,label}', e.before #>> '{role,label}'),
           case e.action when 'org.league_changed' then e.after ->> 'orgName'
                         when 'org.created' then e.after ->> 'name' end,
           case e.action when 'league.renamed' then e.before ->> 'name'
                         when 'league.sent_again' then e.before ->> 'name'   -- 051
                         -- 046: a listing entry's name_* hold "public" or "private" (no row yet = private) ...
                         when 'league.listing_changed' then case when e.before ->> 'isPublic' = 'true' then 'public' else 'private' end end,   -- 046
           case e.action when 'league.renamed' then e.after ->> 'name'
                         when 'league.sent_again' then e.after ->> 'name'   -- 051
                         when 'league.listing_changed' then case when e.after ->> 'isPublic' = 'true' then 'public' else 'private' end end,   -- 046
           case e.action when 'org.league_changed' then e.before ->> 'leagueName'
                         -- ... and its league_* the town, so the result type stays
                         when 'league.listing_changed' then nullif(concat_ws(', ', e.before ->> 'city', e.before ->> 'state'), '') end,   -- 046
           case e.action when 'org.league_changed' then e.after ->> 'leagueName'
                         when 'org.created' then v_league_name
                         when 'league.listing_changed' then nullif(concat_ws(', ', e.after ->> 'city', e.after ->> 'state'), '') end,   -- 046
           case when e.action = 'admin.mfa_enrolled' then e.after ->> 'kind' end
      from audit.entry e
     cross join lateral (select e.actor_kind = 'adult' and e.action like 'admin.mfa\_%'
                                and not exists (select 1 from app.league_membership m
                                                 where m.adult_id = e.actor_adult_id and m.league_id = p_league) as elsewhere) x
     where e.league_ids @> array[p_league]
       and e.action in ('league_invite.created', 'league_invite.accepted', 'league_invite.declined', 'league_invite.revoked',
                        'admin.mfa_enrolled', 'admin.mfa_locked_out', 'admin.mfa_reset',
                        'league.created', 'league.renamed', 'org.created', 'org.league_changed',
                        'league.listing_changed',   -- 046
                        'league.sent_again', 'league.approved', 'league.declined')   -- 051
       and (p_before_at is null or (e.occurred_at, e.id) < (p_before_at, coalesce(p_before_id, 9223372036854775807)))
     order by e.occurred_at desc, e.id desc
     limit least(greatest(coalesce(p_limit, 20), 0), 100);
end $function$;
