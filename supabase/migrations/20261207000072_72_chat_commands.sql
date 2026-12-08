-- 72 team chat: membership core, session helpers, commands, reads, re-created functions, grants (data-model 012 §3).
-- Re-created functions are copied from their live bodies (migration 69 state, pg_get_functiondef after a reset), changing only what the
-- data model names: each changed line is marked "-- 012".
--
-- Lock order (data-model §3.4): the org row (app.require_permission, when an admin acts) -> the chat_room row -> the posts. Team and org
-- commands never take a chat lock, so no path takes the org row or a team row after a chat lock.

------------------------------------------------------------------------------------------------------------
-- 3.1 membership core (internal, granted to no app role; research R9)
-- (app.chat_normalize_text is in migration 71: chat_post's CHECK calls it)
------------------------------------------------------------------------------------------------------------
-- One row per team the adult is in. Staff = an active assignment of an active membership whose role holds own_team_chat.participate
-- role-wide (never by position: research R10 rule 5); family = an active guardian of a child with an active registration on the team.
-- joined_at = the earliest start over every current path (gate Q6). Archived teams and seasons are included.
create function app.chat_member_rooms(p_adult uuid)
returns table (team_id uuid, organization_id uuid, place app.chat_place, tag text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with paths as (
    select a.team_id, a.organization_id, 'team_staff'::app.chat_place as place,
           coalesce(case when a.position = 'head' then r.head_label else r.label end, r.label) as tag,
           greatest(a.created_at, m.started_at) as started
      from app.team_assignment a
      join app.membership m on m.id = a.membership_id and m.status = 'active'
      join app.role r on r.key = m.role
     where a.adult_id = p_adult and a.status = 'active'
       and exists (select 1 from app.role_permission rp where rp.role_key = m.role and rp.permission_key = 'own_team_chat.participate')
    union all
    select s.team_id, s.organization_id, 'family'::app.chat_place, null::text, greatest(g.started_at, sp.started_at)
      from app.guardianship g
      join app.season_registration s on s.child_id = g.child_id and s.status = 'active' and s.team_id is not null
      join app.team_spot sp on sp.registration_id = s.id and sp.ended_at is null
     where g.adult_id = p_adult and g.status = 'active'
  )
  select distinct on (p.team_id) p.team_id, p.organization_id, p.place, p.tag,
         min(p.started) over (partition by p.team_id) as joined_at
    from paths p
   order by p.team_id, (p.place = 'family'), p.tag
$$;

create function app.chat_member_place(p_team uuid, p_adult uuid)
returns table (place app.chat_place, tag text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.place, m.tag, m.joined_at from app.chat_member_rooms(p_adult) m where m.team_id = p_team
$$;

-- The seq below which nothing counts as unread. A null join time (an admin reading without having posted) gives the room's max seq.
create function app.chat_unread_floor(p_team uuid, p_read_seq bigint, p_joined_at timestamptz) returns bigint
language sql stable security definer set search_path = '' as $$
  select greatest(coalesce(p_read_seq, 0),
                  coalesce((select min(p.seq) - 1 from app.chat_post p where p.team_id = p_team and p.created_at > p_joined_at),
                           (select coalesce(max(p.seq), 0) from app.chat_post p where p.team_id = p_team)))
$$;

-- Sessionless: no MFA freshness. Used only for pushes, the admins-who-posted list and report recipients (research R18).
create function app.adult_holds_permission(p_adult uuid, p_org uuid, p_permission app.permission_key) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.membership m
                  where m.adult_id = p_adult and m.organization_id = p_org and m.status = 'active'
                    and app.role_holds_permission(m.role, p_permission))
$$;

-- "Admin" from role data: the label of the adult's active role in the org that holds team_chats.moderate, first by sort order.
create function app.chat_moderator_tag(p_org uuid, p_adult uuid) returns text
language sql stable security definer set search_path = '' as $$
  select r.label
    from app.membership m
    join app.role r on r.key = m.role
   where m.adult_id = p_adult and m.organization_id = p_org and m.status = 'active'
     and app.role_holds_permission(m.role, 'team_chats.moderate')
   order by r.sort_order, r.key
   limit 1
$$;

-- Members of the team (staff and families), plus admins who have posted and still hold team_chats.read.
-- grp: 1 staff, 2 admins, 3 families (US3-1 order). The one source for push recipients, mention validation and the people read.
create function app.chat_people(p_team uuid)
returns table (adult_id uuid, place app.chat_place, tag text, grp int, position_rank int)
language sql stable security definer set search_path = '' as $$
  with t as (select x.id, x.organization_id from app.team x where x.id = p_team),
  staff as (
    select a.adult_id, 'team_staff'::app.chat_place as place,
           coalesce(case when a.position = 'head' then r.head_label else r.label end, r.label) as tag,
           1 as grp, case when a.position = 'head' then 0 else 1 end as position_rank
      from app.team_assignment a
      join app.membership m on m.id = a.membership_id and m.status = 'active'
      join app.role r on r.key = m.role
     where a.team_id = p_team and a.status = 'active'
       and app.role_holds_permission(m.role, 'own_team_chat.participate')
  ), fam as (
    select g.adult_id, 'family'::app.chat_place as place, null::text as tag, 3 as grp, 1 as position_rank
      from app.season_registration s
      join app.team_spot sp on sp.registration_id = s.id and sp.ended_at is null
      join app.guardianship g on g.child_id = s.child_id and g.status = 'active'
     where s.team_id = p_team and s.status = 'active'
  ), mem as (
    select distinct on (u.adult_id) u.adult_id, u.place, u.tag, u.grp, u.position_rank
      from (select * from staff union all select * from fam) u
     order by u.adult_id, u.grp, u.position_rank, u.tag
  ), adm as (
    select s.adult_id, 'org_moderator'::app.chat_place as place, app.chat_moderator_tag(t.organization_id, s.adult_id) as tag,
           2 as grp, 1 as position_rank
      from app.chat_room_state s cross join t
     where s.team_id = p_team and s.admin_posted_at is not null
       and app.adult_holds_permission(s.adult_id, t.organization_id, 'team_chats.read')
       and s.adult_id not in (select m.adult_id from mem m)
  )
  select m.adult_id, m.place, m.tag, m.grp, m.position_rank from mem m
  union all
  select a.adult_id, a.place, a.tag, a.grp, a.position_rank from adm a
$$;

-- The room's lock and anchor (research R9): created by the first write, then locked for update.
create function app.chat_room_lock(p_team uuid) returns app.chat_room
language plpgsql security definer set search_path = '' as $$
declare r app.chat_room;
begin
  insert into app.chat_room (team_id, organization_id, season_id)
  select t.id, t.organization_id, t.season_id from app.team t where t.id = p_team
  on conflict do nothing;
  select * into r from app.chat_room x where x.team_id = p_team for update;
  if not found then
    raise exception 'not_found' using errcode = 'SM023';
  end if;
  return r;
end $$;

-- 'season' when the season is archived, 'team' when the team is, else null (the season first).
create function app.chat_room_archived(p_team uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when s.archived_at is not null then 'season' when t.archived_at is not null then 'team' end
    from app.team t join app.season s on s.id = t.season_id
   where t.id = p_team
$$;

-- The live hint (research R1): under 100 bytes, no content.
create function app.chat_live(p_team uuid) returns void
language sql security definer set search_path = '' as $$
  select pg_notify('sm_chat', json_build_object('k', 'changed', 'teamId', p_team)::text)
$$;

create function app.chat_push_wordings(p_purpose app.consent_purpose) returns text[]
language sql immutable set search_path = '' as $$
  select case p_purpose
           when 'guardian_notices' then array['push.guardian_notices.v2']
           when 'staff_notices' then array['push.staff_notices.v3', 'push.staff_notices.invite.v3']
           when 'admin_notices' then array['push.admin_notices.v2']
         end
$$;

-- The consent purpose a chat push to this adult is judged by, or null when no push is wanted (FR-021, research R5).
create function app.chat_push_purpose(p_post uuid, p_adult uuid) returns app.consent_purpose
language plpgsql stable security definer set search_path = '' as $$
declare p app.chat_post; v_place app.chat_place; v_state app.chat_room_state;
begin
  select * into p from app.chat_post x where x.id = p_post;
  if not found or p.removed_at is not null then
    return null;
  end if;
  if app.chat_room_archived(p.team_id) is not null or p_adult = p.sender_adult_id then
    return null;
  end if;
  select m.place into v_place from app.chat_member_place(p.team_id, p_adult) m;
  select * into v_state from app.chat_room_state s where s.team_id = p.team_id and s.adult_id = p_adult;
  if v_place is null then
    if v_state.admin_posted_at is not null and app.adult_holds_permission(p_adult, p.organization_id, 'team_chats.read') then
      v_place := 'org_moderator';
    else
      return null;
    end if;
  end if;
  if coalesce(v_state.muted, false)
     and not exists (select 1 from app.chat_mention mn where mn.post_id = p.id and mn.adult_id = p_adult) then
    return null;
  end if;
  if exists (select 1 from app.chat_viewer v where v.team_id = p.team_id and v.adult_id = p_adult and v.expires_at > now()) then
    return null;
  end if;
  return case v_place when 'family' then 'guardian_notices' when 'team_staff' then 'staff_notices' else 'admin_notices' end::app.consent_purpose;
end $$;

-- One outbox row per registration of each person in the room (not the sender; not a muted one unless mentioned), restricted to p_only
-- when given (an edit's newly mentioned adults, US2-4). Consent is not checked here; the claim decides (ADR 0009: at send).
create function app.chat_queue_push(p_post uuid, p_only uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare p app.chat_post; v_n int;
begin
  select * into p from app.chat_post x where x.id = p_post;
  if not found then
    return 0;
  end if;
  insert into app.push_outbox (chat_post_id, push_registration_id)
  select p.id, r.id
    from app.chat_people(p.team_id) cp
    join app.push_registration r on r.adult_id = cp.adult_id
    left join app.chat_room_state st on st.team_id = p.team_id and st.adult_id = cp.adult_id
   where cp.adult_id <> p.sender_adult_id
     and (p_only is null or cp.adult_id = any (p_only))
     and (not coalesce(st.muted, false)
          or exists (select 1 from app.chat_mention mn where mn.post_id = p.id and mn.adult_id = cp.adult_id));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create function app.write_chat_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_team uuid, p_before jsonb, p_after jsonb)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_id bigint;
begin
  begin
    v_request := nullif(current_setting('app.request_id', true), '')::uuid;
  exception when others then
    v_request := null;
  end;
  insert into audit.entry (request_id, actor_kind, actor_adult_id, actor_display_name, action,
                           organization_ids, season_id, team_id, before, after)
  values (v_request, 'adult', p_actor, app.display_name(p_actor), p_action,
          array[p_org], p_season, p_team, p_before, p_after)
  returning id into v_id;
  return v_id;
end $$;

-- Whitelisted notices of the report flow (data-model §5). organization_id is set only for the admin report notice, so a closed notice
-- to an admin never reads as admin_org (research F18).
create function app.notify_chat(p_kind app.notice_kind, p_recipient uuid, p_org uuid, p_team uuid, p_report uuid, p_entry bigint, p_params jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_kind <> all (array['admin_chat_post_reported', 'chat_report_closed', 'staff_chat_report_closed', 'admin_chat_report_closed']::app.notice_kind[])
     or p_params is null or jsonb_typeof(p_params) <> 'object'
     or (select array_agg(k order by k) from jsonb_object_keys(p_params) k) is distinct from array['orgName', 'teamName']
     or jsonb_typeof(p_params -> 'orgName') <> 'string' or jsonb_typeof(p_params -> 'teamName') <> 'string' then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.notice (recipient_adult_id, kind, audience, organization_id, team_id, chat_report_id, audit_entry_id, params, created_at)
  values (p_recipient, p_kind,
          case when p_kind::text like 'admin\_%' then 'admin'::app.notice_audience else 'subject'::app.notice_audience end,
          case when p_kind = 'admin_chat_post_reported' then p_org end,
          p_team, p_report, p_entry, p_params, clock_timestamp())
  returning id into v_id;
  insert into app.push_outbox (notice_id, push_registration_id)
  select v_id, r.id from app.push_registration r where r.adult_id = p_recipient;
  return v_id;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.2 session helpers (authz, stable security definer, granted to authenticated and api_service)
------------------------------------------------------------------------------------------------------------
create function authz.can_read_chat(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from app.chat_member_place(p_team, authz.current_adult_id()))
                  or exists (select 1 from app.team t where t.id = p_team and authz.has_permission(t.organization_id, 'team_chats.read')), false)
$$;

-- Ignores archive state; the commands check it separately.
create function authz.can_post_chat(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from app.chat_member_place(p_team, authz.current_adult_id()))
                  or exists (select 1 from app.team t where t.id = p_team and authz.has_permission(t.organization_id, 'team_chats.moderate')), false)
$$;

------------------------------------------------------------------------------------------------------------
-- 3.3 chat_room_access: member, moderator, needs_check (held, not fresh) or null (the same as a team that doesn't exist)
------------------------------------------------------------------------------------------------------------
create function app.chat_room_access(p_team uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from app.chat_member_place(p_team, authz.current_adult_id())) then 'member'
              when exists (select 1 from app.team t where t.id = p_team and authz.has_permission(t.organization_id, 'team_chats.read')) then 'moderator'
              when exists (select 1 from app.team t where t.id = p_team and authz.holds_permission(t.organization_id, 'team_chats.read')) then 'needs_check'
         end
$$;

------------------------------------------------------------------------------------------------------------
-- 3.4 commands (granted to authenticated). Each starts with app.require_actor().
------------------------------------------------------------------------------------------------------------
-- Mentions of a post: distinct, at most 20, each in the room's people (or the sender, posting as an admin) and named in the text.
create function app.chat_check_mentions(p_team uuid, p_actor uuid, p_place app.chat_place, p_text text, p_mentions uuid[])
returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v_ids uuid[]; v_id uuid;
begin
  if p_mentions is not null and exists (select 1 from unnest(p_mentions) u where u is null) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'mentions:invalid';
  end if;
  v_ids := array(select distinct u from unnest(coalesce(p_mentions, '{}'::uuid[])) u order by u);
  if coalesce(array_length(v_ids, 1), 0) > 20 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'mentions:too_many';
  end if;
  foreach v_id in array v_ids loop
    if not (exists (select 1 from app.chat_people(p_team) cp where cp.adult_id = v_id)
            or (v_id = p_actor and p_place = 'org_moderator'))
       or strpos(p_text, '@' || app.display_name(v_id)) = 0 then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'mentions:invalid';
    end if;
  end loop;
  return v_ids;
end $$;

create function app.send_chat_post(p_team uuid, p_post uuid, p_text text, p_quote uuid, p_mentions uuid[])
returns table (post_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor();
  v_existing app.chat_post; v_org uuid; v_place app.chat_place; v_tag text; v_room app.chat_room;
  v_text text; v_quote app.chat_post; v_mentions uuid[]; v_seq bigint; v_arch text; v_m uuid;
begin
  if p_post is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'postId:required';
  end if;
  select * into v_existing from app.chat_post x where x.id = p_post;
  if found then
    if v_existing.sender_adult_id = v_actor and v_existing.team_id = p_team then
      return query select p_post, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'postId:taken';
  end if;

  select m.place, m.tag into v_place, v_tag from app.chat_member_place(p_team, v_actor) m;
  if v_place is null then
    select t.organization_id into v_org from app.team t where t.id = p_team;
    if v_org is null then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    perform app.require_permission(v_org, 'team_chats.moderate');
    v_place := 'org_moderator';
    v_tag := app.chat_moderator_tag(v_org, v_actor);
  end if;

  v_room := app.chat_room_lock(p_team);
  v_arch := app.chat_room_archived(p_team);
  if v_arch = 'season' then
    raise exception 'season_archived' using errcode = 'SM026';
  elsif v_arch = 'team' then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;

  v_text := app.chat_normalize_text(p_text);
  if v_text is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'text:required';
  end if;
  if char_length(v_text) > 1000 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'text:too_long';
  end if;

  if p_quote is not null then
    select * into v_quote from app.chat_post q where q.id = p_quote and q.team_id = p_team;
    if not found then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'quotePostId:invalid';
    end if;
    if v_quote.removed_at is not null then
      raise exception 'chat_post_removed' using errcode = 'SM051';
    end if;
  end if;

  v_mentions := app.chat_check_mentions(p_team, v_actor, v_place, v_text, p_mentions);

  insert into app.chat_post (id, team_id, organization_id, sender_adult_id, sender_place, sender_tag, body, quote_post_id)
  values (p_post, p_team, v_room.organization_id, v_actor, v_place, v_tag, v_text, p_quote)
  returning seq into v_seq;
  foreach v_m in array v_mentions loop
    insert into app.chat_mention (post_id, adult_id, team_id, organization_id, snapshot)
    values (p_post, v_m, p_team, v_room.organization_id, app.display_name(v_m));
  end loop;

  insert into app.chat_room_state (team_id, adult_id, organization_id, read_seq, admin_posted_at)
  values (p_team, v_actor, v_room.organization_id, v_seq, case when v_place = 'org_moderator' then now() end)
  on conflict (team_id, adult_id) do update
    set read_seq = greatest(app.chat_room_state.read_seq, excluded.read_seq),
        admin_posted_at = coalesce(app.chat_room_state.admin_posted_at, excluded.admin_posted_at),
        updated_at = now();

  perform app.chat_queue_push(p_post, null);
  perform app.chat_live(p_team);
  return query select p_post, false;
end $$;

create function app.edit_chat_post(p_post uuid, p_expected_version int, p_text text, p_mentions uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_team uuid; p app.chat_post; v_room app.chat_room; v_arch text; v_text text; v_mentions uuid[]; v_old uuid[]; v_added uuid[];
  v_m uuid; v_version int;
begin
  select x.team_id into v_team from app.chat_post x where x.id = p_post;
  if v_team is null or not authz.can_read_chat(v_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_room := app.chat_room_lock(v_team);
  select * into p from app.chat_post x where x.id = p_post for update;
  if p.sender_adult_id <> v_actor then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p.removed_at is not null then
    raise exception 'chat_post_removed' using errcode = 'SM051';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> p.version then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = p_post::text;
  end if;
  v_arch := app.chat_room_archived(v_team);
  if v_arch = 'season' then
    raise exception 'season_archived' using errcode = 'SM026';
  elsif v_arch = 'team' then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  if now() > p.created_at + interval '15 minutes' then
    raise exception 'chat_edit_window_closed' using errcode = 'SM052';
  end if;

  v_text := app.chat_normalize_text(p_text);
  if v_text is null then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'text:required';
  end if;
  if char_length(v_text) > 1000 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'text:too_long';
  end if;
  -- the sender keeps their stored place: an admin's edit is not a new moderator post
  v_mentions := app.chat_check_mentions(v_team, v_actor, p.sender_place, v_text, p_mentions);
  v_old := array(select mn.adult_id from app.chat_mention mn where mn.post_id = p_post order by mn.adult_id);

  if v_text = p.body and v_mentions = v_old then
    return p.version;
  end if;

  insert into app.chat_post_history (post_id, team_id, organization_id, kind, body, by_adult_id)
  values (p_post, p.team_id, p.organization_id, 'edited', p.body, v_actor);
  update app.chat_post set body = v_text, edited_at = now(), version = version + 1, rev = nextval('app.chat_rev_seq')
   where id = p_post returning version into v_version;
  delete from app.chat_mention mn where mn.post_id = p_post;
  foreach v_m in array v_mentions loop
    insert into app.chat_mention (post_id, adult_id, team_id, organization_id, snapshot)
    values (p_post, v_m, p.team_id, p.organization_id, app.display_name(v_m));
  end loop;

  v_added := array(select u from unnest(v_mentions) u where u <> all (v_old));
  perform app.chat_queue_push(p_post, v_added);

  perform app.write_chat_audit('chat_post.edited', v_actor, p.organization_id, v_room.season_id, v_team,
    jsonb_build_object('postId', p_post, 'version', p.version),
    jsonb_build_object('postId', p_post, 'version', v_version,
                       'teamName', (select t.name from app.team t where t.id = v_team),
                       'seasonName', (select s.name from app.season s where s.id = v_room.season_id),
                       'mentionsAdded', coalesce(array_length(v_added, 1), 0)));
  perform app.chat_live(v_team);
  return v_version;
end $$;

create function app.remove_chat_post(p_post uuid, p_report uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_team uuid; p app.chat_post; v_room app.chat_room; v_arch text; v_by_mod boolean;
begin
  select x.team_id into v_team from app.chat_post x where x.id = p_post;
  if v_team is null or not authz.can_read_chat(v_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_room := app.chat_room_lock(v_team);
  select * into p from app.chat_post x where x.id = p_post for update;
  if p.removed_at is not null then
    return;
  end if;
  v_arch := app.chat_room_archived(v_team);
  if v_arch = 'season' then
    raise exception 'season_archived' using errcode = 'SM026';
  elsif v_arch = 'team' then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;

  v_by_mod := true;
  if p.sender_adult_id = v_actor then
    v_by_mod := false;
  elsif v_team in (select authz.my_team_ids_with('own_team_chat.moderate')) then
    null;
  else
    perform app.require_permission(p.organization_id, 'team_chats.moderate');
  end if;

  if p_report is not null then
    if not exists (select 1 from app.chat_report r where r.id = p_report and r.post_id = p_post) or p.sender_adult_id = v_actor then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'reportId:invalid';
    end if;
    perform app.require_permission(p.organization_id, 'chat_reports.manage');
  end if;

  insert into app.chat_post_history (post_id, team_id, organization_id, kind, body, by_adult_id)
  values (p_post, p.team_id, p.organization_id, 'removed', p.body, v_actor);
  update app.chat_post set body = null, removed_at = now(), removed_by_adult_id = v_actor, rev = nextval('app.chat_rev_seq')
   where id = p_post;
  delete from app.chat_reaction rx where rx.post_id = p_post;

  perform app.write_chat_audit('chat_post.removed', v_actor, p.organization_id, v_room.season_id, v_team,
    jsonb_build_object('postId', p_post),
    jsonb_build_object('postId', p_post,
                       'teamName', (select t.name from app.team t where t.id = v_team),
                       'seasonName', (select s.name from app.season s where s.id = v_room.season_id),
                       'senderName', app.display_name(p.sender_adult_id),
                       'byModerator', v_by_mod,
                       'reportId', p_report));
  perform app.chat_live(v_team);
end $$;

create function app.set_chat_reaction(p_post uuid, p_emoji app.chat_emoji, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  v_team uuid; p app.chat_post; v_arch text; v_n int;
begin
  select x.team_id into v_team from app.chat_post x where x.id = p_post;
  if v_team is null or not authz.can_read_chat(v_team) or not authz.can_post_chat(v_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform app.chat_room_lock(v_team);
  select * into p from app.chat_post x where x.id = p_post for update;
  if p.removed_at is not null then
    raise exception 'chat_post_removed' using errcode = 'SM051';
  end if;
  v_arch := app.chat_room_archived(v_team);
  if v_arch = 'season' then
    raise exception 'season_archived' using errcode = 'SM026';
  elsif v_arch = 'team' then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  if p_emoji is null or p_on is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_on then
    insert into app.chat_reaction (post_id, adult_id, emoji, team_id, organization_id)
    values (p_post, v_actor, p_emoji, p.team_id, p.organization_id)
    on conflict do nothing;
  else
    delete from app.chat_reaction rx where rx.post_id = p_post and rx.adult_id = v_actor and rx.emoji = p_emoji;
  end if;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    update app.chat_post set rev = nextval('app.chat_rev_seq') where id = p_post;
    perform app.chat_live(v_team);
  end if;
end $$;

create function app.mark_chat_read(p_team uuid, p_seq bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v_org uuid;
begin
  if p_team is null or not authz.can_read_chat(p_team) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_seq is null or not exists (select 1 from app.chat_post p where p.team_id = p_team and p.seq = p_seq) then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'through:invalid';
  end if;
  select t.organization_id into v_org from app.team t where t.id = p_team;
  insert into app.chat_room_state (team_id, adult_id, organization_id, read_seq)
  values (p_team, v_actor, v_org, p_seq)
  on conflict (team_id, adult_id) do update
    set read_seq = greatest(app.chat_room_state.read_seq, excluded.read_seq), updated_at = now();
end $$;

create function app.set_chat_mute(p_team uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor(); v_org uuid; v_member boolean; v_posted boolean;
begin
  select t.organization_id into v_org from app.team t where t.id = p_team;
  if v_org is null or p_muted is null then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  v_member := exists (select 1 from app.chat_member_place(p_team, v_actor));
  v_posted := exists (select 1 from app.chat_room_state s where s.team_id = p_team and s.adult_id = v_actor and s.admin_posted_at is not null)
              and app.adult_holds_permission(v_actor, v_org, 'team_chats.read');
  if not (v_member or v_posted) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  insert into app.chat_room_state (team_id, adult_id, organization_id, muted)
  values (p_team, v_actor, v_org, p_muted)
  on conflict (team_id, adult_id) do update set muted = excluded.muted, updated_at = now();
end $$;

create function app.report_chat_post(p_report uuid, p_post uuid, p_note text)
returns table (report_id uuid, replayed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor();
  v_existing app.chat_report; p app.chat_post; v_note text; v_place app.chat_place; v_entry bigint;
  v_org_name text; v_team_name text; v_season_name text; v_season uuid; v_to uuid;
begin
  if p_report is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select * into v_existing from app.chat_report r where r.id = p_report;
  if found then
    if v_existing.reporter_adult_id = v_actor and v_existing.post_id = p_post then
      return query select p_report, true;
      return;
    end if;
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'reportId:taken';
  end if;

  select * into p from app.chat_post x where x.id = p_post;
  if not found or not authz.can_read_chat(p.team_id) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p.sender_adult_id = v_actor then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'postId:own';
  end if;
  if p.removed_at is not null then
    raise exception 'chat_post_removed' using errcode = 'SM051';
  end if;
  if exists (select 1 from app.chat_report r where r.post_id = p_post and r.reporter_adult_id = v_actor) then
    raise exception 'chat_already_reported' using errcode = 'SM053';
  end if;
  v_note := nullif(btrim(p_note), '');
  if char_length(v_note) > 500 then
    raise exception 'validation_failed' using errcode = 'SM009', detail = 'note:too_long';
  end if;
  select m.place into v_place from app.chat_member_place(p.team_id, v_actor) m;
  v_place := coalesce(v_place, 'org_moderator');

  insert into app.chat_report (id, post_id, team_id, organization_id, reporter_adult_id, reporter_place, note)
  values (p_report, p_post, p.team_id, p.organization_id, v_actor, v_place, v_note);

  select t.name, t.season_id, s.name into v_team_name, v_season, v_season_name
    from app.team t join app.season s on s.id = t.season_id where t.id = p.team_id;
  select o.name into v_org_name from app.organization o where o.id = p.organization_id;
  v_entry := app.write_chat_audit('chat_report.made', v_actor, p.organization_id, v_season, p.team_id, null,
    jsonb_build_object('reportId', p_report, 'postId', p_post, 'teamName', v_team_name, 'seasonName', v_season_name,
                       'hasNote', v_note is not null));
  -- FR-030: the sender is never told, even when they hold chat_reports.manage
  for v_to in
    select distinct m.adult_id from app.membership m
     where m.organization_id = p.organization_id and m.status = 'active'
       and app.role_holds_permission(m.role, 'chat_reports.manage')
       and m.adult_id <> v_actor and m.adult_id <> p.sender_adult_id
     order by m.adult_id
  loop
    perform app.notify_chat('admin_chat_post_reported', v_to, p.organization_id, p.team_id, p_report, v_entry,
                            jsonb_build_object('orgName', v_org_name, 'teamName', v_team_name));
  end loop;
  return query select p_report, false;
end $$;

create function app.close_chat_report(p_org uuid, p_report uuid, p_expected_version int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.require_actor();
  r app.chat_report; v_team_name text; v_season uuid; v_season_name text; v_org_name text; v_entry bigint; v_kind app.notice_kind;
begin
  perform app.require_permission(p_org, 'chat_reports.manage');
  select x.* into r
    from app.chat_report x join app.chat_post p on p.id = x.post_id
   where x.id = p_report and x.organization_id = p_org and p.sender_adult_id <> v_actor
     for update of x;
  if not found then
    raise exception 'not_found' using errcode = 'SM023';
  end if;
  if p_expected_version is null or p_expected_version <> r.version then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = p_report::text;
  end if;
  if r.closed_at is not null then
    return r.version;
  end if;
  update app.chat_report set closed_at = now(), closed_by_adult_id = v_actor, version = version + 1 where id = p_report;
  select t.name, t.season_id, s.name into v_team_name, v_season, v_season_name
    from app.team t join app.season s on s.id = t.season_id where t.id = r.team_id;
  select o.name into v_org_name from app.organization o where o.id = p_org;
  v_entry := app.write_chat_audit('chat_report.closed', v_actor, p_org, v_season, r.team_id,
    jsonb_build_object('reportId', p_report, 'closed', false),
    jsonb_build_object('reportId', p_report, 'postId', r.post_id, 'teamName', v_team_name, 'seasonName', v_season_name));
  v_kind := case r.reporter_place when 'family' then 'chat_report_closed' when 'team_staff' then 'staff_chat_report_closed'
                                  else 'admin_chat_report_closed' end::app.notice_kind;
  perform app.notify_chat(v_kind, r.reporter_adult_id, p_org, r.team_id, p_report, v_entry,
                          jsonb_build_object('orgName', v_org_name, 'teamName', v_team_name));
  return r.version + 1;
end $$;

-- Typing is a hint, never stored (FR-014).
create function app.chat_typing(p_team uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  if p_team is null or not authz.can_post_chat(p_team) or app.chat_room_archived(p_team) is not null then
    return false;
  end if;
  perform pg_notify('sm_chat', json_build_object('k', 'typing', 'teamId', p_team, 'adultId', v_actor)::text);
  return true;
end $$;

create function app.chat_watch(p_team uuid, p_viewer uuid) returns table (can_read boolean, can_post boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_actor uuid := app.require_actor();
begin
  if p_viewer is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  delete from app.chat_viewer v where v.expires_at < now() - interval '1 minute';
  if p_team is null or not authz.can_read_chat(p_team) then
    delete from app.chat_viewer v where v.id = p_viewer and v.adult_id = v_actor;
    return query select false, false;
    return;
  end if;
  insert into app.chat_viewer (id, adult_id, team_id, expires_at)
  values (p_viewer, v_actor, p_team, now() + interval '35 seconds')
  on conflict (id) do update set expires_at = excluded.expires_at, team_id = excluded.team_id
   where app.chat_viewer.adult_id = v_actor;
  if not found then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  return query select true, authz.can_post_chat(p_team) and app.chat_room_archived(p_team) is null;
end $$;

create function app.chat_unwatch(p_viewer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := app.require_actor();
begin
  delete from app.chat_viewer v where v.id = p_viewer and v.adult_id = v_actor;
end $$;

-- Called by the maintenance loop (api_service only).
create function app.chat_viewer_sweep() returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  delete from app.chat_viewer v where v.expires_at < now();
  get diagnostics v_n = row_count;
  return v_n;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.5 reads (granted to authenticated). Columns P: a post as the caller sees it; one source, chat_post_rows.
-- Never returned: removed_by_adult_id, any chat_post_history text, report notes or reporters, chat_viewer rows, other adults' state.
------------------------------------------------------------------------------------------------------------
create function app.chat_post_rows(p_team uuid, p_ids uuid[], p_at timestamptz)
returns table (
  post_id uuid, seq text, rev text, version int, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text,
  created_at timestamptz, local_date date, local_time text, body text, removed boolean, edited boolean,
  quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean,
  mentions jsonb, reactions jsonb, editable_until timestamptz,
  can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_me uuid := authz.current_adult_id();
  v_org uuid; v_zone text; v_archived boolean; v_head boolean; v_admin boolean; v_can_post boolean;
begin
  select t.organization_id into v_org from app.team t where t.id = p_team;
  v_zone := app.org_time_zone(v_org);
  v_archived := app.chat_room_archived(p_team) is not null;
  v_head := p_team in (select authz.my_team_ids_with('own_team_chat.moderate'));
  v_admin := authz.has_permission(v_org, 'team_chats.moderate');
  v_can_post := authz.can_post_chat(p_team);
  return query
    with people as materialized (select cp.adult_id from app.chat_people(p_team) cp)
    select p.id, p.seq::text, p.rev::text, p.version, p.sender_adult_id, app.display_name(p.sender_adult_id), p.sender_place, p.sender_tag,
           p.created_at, (p.created_at at time zone v_zone)::date, to_char(p.created_at at time zone v_zone, 'HH24:MI'),
           p.body, p.removed_at is not null, p.edited_at is not null,
           p.quote_post_id, q.seq::text, case when q.id is not null then app.display_name(q.sender_adult_id) end, q.body, q.removed_at is not null,
           case when p.removed_at is not null then '[]'::jsonb
                else coalesce((select jsonb_agg(jsonb_build_object('adultId', mn.adult_id, 'name', app.display_name(mn.adult_id),
                                                                    'snapshot', mn.snapshot,
                                                                    'inRoom', mn.adult_id in (select pe.adult_id from people pe))
                                                order by mn.snapshot, mn.adult_id)
                                 from app.chat_mention mn where mn.post_id = p.id), '[]'::jsonb) end,
           case when p.removed_at is not null then '[]'::jsonb
                else coalesce((select jsonb_agg(jsonb_build_object('emoji', e.emoji, 'count', e.n, 'mine', e.mine) order by e.emoji)
                                 from (select rx.emoji, count(*) as n, bool_or(rx.adult_id = v_me) as mine
                                         from app.chat_reaction rx where rx.post_id = p.id group by rx.emoji) e), '[]'::jsonb) end,
           case when p.sender_adult_id = v_me and p.removed_at is null and p.created_at + interval '15 minutes' > p_at
                then p.created_at + interval '15 minutes' end,
           p.sender_adult_id = v_me and p.removed_at is null and not v_archived and p.created_at + interval '15 minutes' > p_at,
           p.removed_at is null and not v_archived and (p.sender_adult_id = v_me or v_head or v_admin),
           p.sender_adult_id <> v_me and p.removed_at is null
             and not exists (select 1 from app.chat_report r where r.post_id = p.id and r.reporter_adult_id = v_me),
           p.removed_at is null and not v_archived and v_can_post,
           exists (select 1 from app.chat_report r where r.post_id = p.id and r.reporter_adult_id = v_me)
      from app.chat_post p
      left join app.chat_post q on q.id = p.quote_post_id
     where p.team_id = p_team and p.id = any (p_ids)
     order by p.seq;
end $$;

create function app.chat_post(p_post uuid, p_at timestamptz default now())
returns table (
  post_id uuid, seq text, rev text, version int, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text,
  created_at timestamptz, local_date date, local_time text, body text, removed boolean, edited boolean,
  quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean,
  mentions jsonb, reactions jsonb, editable_until timestamptz,
  can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_team uuid;
begin
  select x.team_id into v_team from app.chat_post x where x.id = p_post;
  if v_team is null or not authz.can_read_chat(v_team) then
    return;
  end if;
  return query select * from app.chat_post_rows(v_team, array[p_post], p_at);
end $$;

create function app.chat_room_header(p_team uuid, p_at timestamptz default now())
returns table (
  team_name text, team_archived boolean, season_id uuid, season_name text, season_archived boolean, org_id uuid, org_name text, today date,
  access text, my_place app.chat_place, my_tag text, can_post boolean, can_moderate boolean, can_mute boolean, muted boolean,
  admin_posted boolean, first_unread_seq text, last_at timestamptz, last_local_date date, last_local_time text, family_count int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_me uuid := authz.current_adult_id();
  t app.team; s app.season; v_org_name text; v_zone text;
  v_member record; v_state app.chat_room_state; v_access text; v_place app.chat_place; v_tag text;
  v_joined timestamptz; v_arch boolean; v_first bigint; v_last app.chat_post; v_posted boolean;
begin
  if p_team is null or not authz.can_read_chat(p_team) then
    return;
  end if;
  select * into t from app.team x where x.id = p_team;
  select * into s from app.season x where x.id = t.season_id;
  select o.name into v_org_name from app.organization o where o.id = t.organization_id;
  v_zone := app.org_time_zone(t.organization_id);
  select * into v_member from app.chat_member_place(p_team, v_me);
  select * into v_state from app.chat_room_state st where st.team_id = p_team and st.adult_id = v_me;
  v_access := case when v_member.place is not null then 'member' else 'moderator' end;
  if v_member.place is not null then
    v_place := v_member.place; v_tag := v_member.tag; v_joined := v_member.joined_at;
  else
    v_place := 'org_moderator'; v_tag := app.chat_moderator_tag(t.organization_id, v_me); v_joined := v_state.admin_posted_at;
  end if;
  v_arch := t.archived_at is not null or s.archived_at is not null;
  v_posted := v_state.admin_posted_at is not null and app.adult_holds_permission(v_me, t.organization_id, 'team_chats.read');
  select min(p.seq) into v_first from app.chat_post p
   where p.team_id = p_team and p.sender_adult_id <> v_me and p.removed_at is null
     and p.seq > app.chat_unread_floor(p_team, coalesce(v_state.read_seq, 0), v_joined);
  select * into v_last from app.chat_post p where p.team_id = p_team order by p.seq desc limit 1;
  return query select
    t.name, t.archived_at is not null, s.id, s.name, s.archived_at is not null, t.organization_id, v_org_name, app.org_today(t.organization_id, p_at),
    v_access, v_place, v_tag,
    authz.can_post_chat(p_team) and not v_arch,
    not v_arch and (p_team in (select authz.my_team_ids_with('own_team_chat.moderate')) or authz.has_permission(t.organization_id, 'team_chats.moderate')),
    v_member.place is not null or v_posted,
    coalesce(v_state.muted, false), coalesce(v_state.admin_posted_at is not null, false), v_first::text,
    v_last.created_at, (v_last.created_at at time zone v_zone)::date, to_char(v_last.created_at at time zone v_zone, 'HH24:MI'),
    (select count(*)::int from app.chat_people(p_team) cp where cp.place = 'family');
end $$;

create function app.chat_posts(p_team uuid, p_before bigint, p_after bigint, p_around uuid, p_anchor text, p_limit int, p_at timestamptz default now())
returns table (
  post_id uuid, seq text, rev text, version int, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text,
  created_at timestamptz, local_date date, local_time text, body text, removed boolean, edited boolean,
  quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean,
  mentions jsonb, reactions jsonb, editable_until timestamptz,
  can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean,
  more_before boolean, more_after boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_me uuid := authz.current_adult_id();
  v_n int := greatest(1, least(coalesce(p_limit, 50), 100));
  v_modes int := (p_before is not null)::int + (p_after is not null)::int + (p_around is not null)::int + (p_anchor is not null)::int;
  v_anchor text := p_anchor;
  v_at_seq bigint; v_ids uuid[]; v_min bigint; v_max bigint; v_state app.chat_room_state; v_joined timestamptz; v_first bigint;
begin
  if p_team is null or not authz.can_read_chat(p_team) then
    return;
  end if;
  if v_modes <> 1 or (p_anchor is not null and p_anchor <> all (array['unread', 'latest'])) then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_before is not null then
    select array_agg(x.id), min(x.seq), max(x.seq) into v_ids, v_min, v_max
      from (select p.id, p.seq from app.chat_post p where p.team_id = p_team and p.seq < p_before order by p.seq desc limit v_n) x;
  elsif p_after is not null then
    select array_agg(x.id), min(x.seq), max(x.seq) into v_ids, v_min, v_max
      from (select p.id, p.seq from app.chat_post p where p.team_id = p_team and p.seq > p_after order by p.seq limit v_n) x;
  elsif p_around is not null then
    select p.seq into v_at_seq from app.chat_post p where p.team_id = p_team and p.id = p_around;
    if v_at_seq is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'around:invalid';
    end if;
    select array_agg(x.id), min(x.seq), max(x.seq) into v_ids, v_min, v_max
      from ((select p.id, p.seq from app.chat_post p where p.team_id = p_team and p.seq <= v_at_seq order by p.seq desc limit 26)
            union all
            (select p.id, p.seq from app.chat_post p where p.team_id = p_team and p.seq > v_at_seq order by p.seq limit 25)) x;
  else
    if v_anchor = 'unread' then
      select * into v_state from app.chat_room_state st where st.team_id = p_team and st.adult_id = v_me;
      select coalesce((select m.joined_at from app.chat_member_place(p_team, v_me) m), v_state.admin_posted_at) into v_joined;
      select min(p.seq) into v_first from app.chat_post p
       where p.team_id = p_team and p.sender_adult_id <> v_me and p.removed_at is null
         and p.seq > app.chat_unread_floor(p_team, coalesce(v_state.read_seq, 0), v_joined);
      if v_first is null then
        v_anchor := 'latest';
      end if;
    end if;
    if v_anchor = 'unread' then
      select array_agg(x.id), min(x.seq), max(x.seq) into v_ids, v_min, v_max
        from ((select p.id, p.seq from app.chat_post p where p.team_id = p_team and p.seq < v_first order by p.seq desc limit 25)
              union all
              (select p.id, p.seq from app.chat_post p where p.team_id = p_team and p.seq >= v_first order by p.seq limit v_n)) x;
    else
      select array_agg(x.id), min(x.seq), max(x.seq) into v_ids, v_min, v_max
        from (select p.id, p.seq from app.chat_post p where p.team_id = p_team order by p.seq desc limit v_n) x;
    end if;
  end if;
  if v_ids is null then
    return;
  end if;
  return query
    select r.*,
           exists (select 1 from app.chat_post p where p.team_id = p_team and p.seq < v_min),
           exists (select 1 from app.chat_post p where p.team_id = p_team and p.seq > v_max)
      from app.chat_post_rows(p_team, v_ids, p_at) r;
end $$;

-- Posts changed since a rev, by rev. max_rev is the next since: the last returned rev when more rows wait, else the room's current max.
create function app.chat_changes(p_team uuid, p_since_rev bigint, p_limit int, p_at timestamptz default now())
returns table (
  post_id uuid, seq text, rev text, version int, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text,
  created_at timestamptz, local_date date, local_time text, body text, removed boolean, edited boolean,
  quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean,
  mentions jsonb, reactions jsonb, editable_until timestamptz,
  can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean,
  max_rev text, more boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_n int := greatest(1, least(coalesce(p_limit, 200), 200));
  v_ids uuid[]; v_last bigint; v_more boolean; v_current bigint;
begin
  if p_team is null or not authz.can_read_chat(p_team) then
    return;
  end if;
  select array_agg(x.id), max(x.rev) into v_ids, v_last
    from (select p.id, p.rev from app.chat_post p where p.team_id = p_team and p.rev > coalesce(p_since_rev, 0) order by p.rev limit v_n) x;
  if v_ids is null then
    return;
  end if;
  v_more := exists (select 1 from app.chat_post p where p.team_id = p_team and p.rev > v_last);
  select max(p.rev) into v_current from app.chat_post p where p.team_id = p_team;
  return query
    select r.*, (case when v_more then v_last else v_current end)::text, v_more
      from app.chat_post_rows(p_team, v_ids, p_at) r
     order by r.rev::bigint;
end $$;

-- The rooms and the badge share one computation (internal): the caller's member rooms, plus rooms where they have posted as an admin
-- and still hold team_chats.read. Unread counts from when the adult joined (gate Q6), capped at 100.
create function app.chat_my_rooms_core(p_at timestamptz)
returns table (
  team_id uuid, team_name text, season_name text, org_name text, archived boolean, muted boolean, needs_check boolean, today date,
  unread int, mention_unread int, last_at timestamptz, last_local_date date, last_local_time text, last_sender_name text,
  last_removed boolean, last_preview text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id();
begin
  return query
    with mem as (select m.team_id, m.organization_id, m.joined_at from app.chat_member_rooms(v_me) m),
    adm as (
      select st.team_id, st.organization_id, st.admin_posted_at as joined_at
        from app.chat_room_state st
       where st.adult_id = v_me and st.admin_posted_at is not null
         and st.team_id not in (select m.team_id from mem m)
         and app.adult_holds_permission(v_me, st.organization_id, 'team_chats.read')
    ), rooms as (
      select m.team_id, m.organization_id, m.joined_at, false as admin_only from mem m
      union all
      select a.team_id, a.organization_id, a.joined_at, true from adm a
    )
    select t.id, t.name, s.name, o.name, (t.archived_at is not null or s.archived_at is not null),
           coalesce(st.muted, false),
           r.admin_only and not authz.has_permission(r.organization_id, 'team_chats.read'),
           app.org_today(r.organization_id, p_at),
           (select count(*)::int from (select 1 from app.chat_post p
                                        where p.team_id = r.team_id and p.sender_adult_id <> v_me and p.removed_at is null
                                          and p.seq > app.chat_unread_floor(r.team_id, coalesce(st.read_seq, 0), r.joined_at) limit 100) u),
           (select count(*)::int from (select 1 from app.chat_post p
                                        where p.team_id = r.team_id and p.sender_adult_id <> v_me and p.removed_at is null
                                          and p.seq > app.chat_unread_floor(r.team_id, coalesce(st.read_seq, 0), r.joined_at)
                                          and exists (select 1 from app.chat_mention mn where mn.post_id = p.id and mn.adult_id = v_me) limit 100) u),
           lp.created_at, (lp.created_at at time zone app.org_time_zone(r.organization_id))::date,
           to_char(lp.created_at at time zone app.org_time_zone(r.organization_id), 'HH24:MI'),
           case when lp.id is not null then app.display_name(lp.sender_adult_id) end,
           lp.removed_at is not null,
           case when lp.removed_at is null then left(split_part(lp.body, E'\n', 1), 80) end
      from rooms r
      join app.team t on t.id = r.team_id
      join app.season s on s.id = t.season_id
      join app.organization o on o.id = r.organization_id
      left join app.chat_room_state st on st.team_id = r.team_id and st.adult_id = v_me
      left join lateral (select * from app.chat_post p where p.team_id = r.team_id order by p.seq desc limit 1) lp on true;
end $$;

create function app.my_chat_rooms(p_at timestamptz default now())
returns table (
  team_id uuid, team_name text, season_name text, org_name text, archived boolean, muted boolean, needs_check boolean, today date,
  unread int, mention boolean, last_at timestamptz, last_local_date date, last_local_time text, last_sender_name text,
  last_removed boolean, last_preview text)
language sql stable security definer set search_path = '' as $$
  select c.team_id, c.team_name, c.season_name, c.org_name, c.archived, c.muted, c.needs_check, c.today, c.unread, c.mention_unread > 0,
         c.last_at, c.last_local_date, c.last_local_time, c.last_sender_name, c.last_removed, c.last_preview
    from app.chat_my_rooms_core(p_at) c
   order by c.archived, c.last_at desc nulls last, c.team_name
$$;

create function app.my_chat_badge() returns table (show_tab boolean, unread int, mention boolean)
language sql stable security definer set search_path = '' as $$
  with c as (select * from app.chat_my_rooms_core(now()))
  select exists (select 1 from c) or exists (select 1 from authz.my_org_ids_holding('team_chats.read')),
         least(100, coalesce((select sum(case when c.muted then c.mention_unread else c.unread end)::int from c where not c.archived), 0)),
         coalesce((select bool_or(c.mention_unread > 0) from c where not c.archived), false)
$$;

create function app.chat_room_people(p_team uuid)
returns table (adult_id uuid, name text, place app.chat_place, tag text, grp int)
language sql stable security definer set search_path = '' as $$
  select cp.adult_id, app.display_name(cp.adult_id), cp.place, cp.tag, cp.grp
    from app.chat_people(p_team) cp
   where authz.can_read_chat(p_team)
   order by cp.grp, cp.position_rank, app.display_name(cp.adult_id), cp.adult_id
$$;

create function app.chat_post_reactors(p_post uuid)
returns table (emoji app.chat_emoji, adult_id uuid, name text, place app.chat_place, tag text)
language sql stable security definer set search_path = '' as $$
  select rx.emoji, rx.adult_id, app.display_name(rx.adult_id), coalesce(cp.place, 'family'::app.chat_place), case when cp.adult_id is not null then cp.tag end
    from app.chat_reaction rx
    left join app.chat_people(rx.team_id) cp on cp.adult_id = rx.adult_id
   where rx.post_id = p_post and authz.can_read_chat(rx.team_id)
   order by rx.emoji, rx.created_at, rx.adult_id
$$;

-- Only the team id: the resolver then opens the room, whose header answers 403 for an admin without a fresh check.
create function app.chat_post_room(p_post uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.team_id from app.chat_post p where p.id = p_post and app.chat_room_access(p.team_id) is not null
$$;

-- Each purpose that applies (research R7) whose latest consent on this installation is missing or not a chat wording.
create function app.my_chat_consent_asks(p_installation uuid) returns setof app.consent_purpose
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := app.require_actor(); v_purpose app.consent_purpose; v_applies boolean;
begin
  foreach v_purpose in array array['guardian_notices', 'staff_notices', 'admin_notices']::app.consent_purpose[] loop
    v_applies := case v_purpose
      when 'guardian_notices' then exists (select 1 from app.chat_member_rooms(v_me) m where m.place = 'family')
      when 'staff_notices' then exists (select 1 from app.chat_member_rooms(v_me) m where m.place = 'team_staff')
      else exists (select 1 from app.chat_room_state st
                    where st.adult_id = v_me and st.admin_posted_at is not null
                      and app.adult_holds_permission(v_me, st.organization_id, 'team_chats.read')
                      and st.team_id not in (select m.team_id from app.chat_member_rooms(v_me) m))
    end;
    if v_applies and coalesce((select c.wording_version = any (app.chat_push_wordings(v_purpose))
                                 from app.consent_event c
                                where c.adult_id = v_me and c.channel = 'push' and c.purpose = v_purpose and c.installation_id = p_installation
                                order by c.recorded_at desc, c.id desc limit 1), false) is not true then
      return next v_purpose;
    end if;
  end loop;
end $$;

-- The only reader of chat_post_history (FR-011).
create function app.chat_report_detail(p_org uuid, p_report uuid, p_at timestamptz default now())
returns table (
  report_id uuid, version int, created_at timestamptz, local_date date, local_time text, note text, reporter_name text,
  reporter_place app.chat_place, reporter_tag text, closed_at timestamptz, closed_local_date date, closed_local_time text,
  closed_by_name text, team_id uuid, team_name text, season_name text, archived boolean, post_id uuid, post_seq text,
  sender_name text, sender_place app.chat_place, sender_tag text, post_created_at timestamptz, post_local_date date,
  post_local_time text, removed boolean, current_text text, removed_text text, earlier_texts jsonb, can_remove boolean, can_close boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_me uuid := authz.current_adult_id(); v_zone text;
begin
  -- p_at is the caller's clock, as every chat read takes; a null clock reads nothing
  if p_at is null or p_org is null or not authz.has_permission(p_org, 'chat_reports.manage') then
    return;
  end if;
  v_zone := app.org_time_zone(p_org);
  return query
    select r.id, r.version, r.created_at, (r.created_at at time zone v_zone)::date, to_char(r.created_at at time zone v_zone, 'HH24:MI'),
           r.note, app.display_name(r.reporter_adult_id), r.reporter_place,
           (select cp.tag from app.chat_people(r.team_id) cp where cp.adult_id = r.reporter_adult_id),
           r.closed_at, (r.closed_at at time zone v_zone)::date, to_char(r.closed_at at time zone v_zone, 'HH24:MI'),
           app.display_name(r.closed_by_adult_id),
           t.id, t.name, s.name, (t.archived_at is not null or s.archived_at is not null),
           p.id, p.seq::text, app.display_name(p.sender_adult_id), p.sender_place, p.sender_tag,
           p.created_at, (p.created_at at time zone v_zone)::date, to_char(p.created_at at time zone v_zone, 'HH24:MI'),
           p.removed_at is not null, p.body,
           (select h.body from app.chat_post_history h where h.post_id = p.id and h.kind = 'removed' order by h.id desc limit 1),
           coalesce((select jsonb_agg(jsonb_build_object('text', h.body, 'localDate', (h.recorded_at at time zone v_zone)::date,
                                                          'localTime', to_char(h.recorded_at at time zone v_zone, 'HH24:MI')) order by h.id)
                       from app.chat_post_history h where h.post_id = p.id and h.kind = 'edited'), '[]'::jsonb),
           p.removed_at is null and (t.archived_at is null and s.archived_at is null) and authz.has_permission(p_org, 'team_chats.moderate'),
           r.closed_at is null
      from app.chat_report r
      join app.chat_post p on p.id = r.post_id
      join app.team t on t.id = r.team_id
      join app.season s on s.id = t.season_id
     where r.id = p_report and r.organization_id = p_org and p.sender_adult_id <> v_me;
end $$;

------------------------------------------------------------------------------------------------------------
-- 3.6 re-created functions (live bodies of migration 69; only the lines marked "-- 012" change)
------------------------------------------------------------------------------------------------------------
-- dispatch_claim: the result gains chat_post_id (appended last, so the result type still ends in the new column) and notice_id may be null.
-- `due` takes outbox rows of both kinds. A chat row is judged by app.chat_push_purpose (null: skipped_chat_rule) and, when a purpose
-- applies, by the latest consent for that purpose being granted on a chat wording. Dropped and created; re-granted to api_service only.
drop function app.dispatch_claim(integer);
create function app.dispatch_claim(p_limit integer)
returns table (outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind, urgent boolean,
               chat_post_id uuid)   -- 012
language plpgsql security definer set search_path = '' as $function$
#variable_conflict use_column
begin
  update app.push_outbox o set status = 'undeliverable', receipt_checked_at = now()
   where o.status = 'pending' and o.push_registration_id is null;
  return query
  with due as (
    select o.id, o.notice_id, o.chat_post_id, o.push_registration_id   -- 012
      from app.push_outbox o
     where o.status = 'pending' and o.next_attempt_at <= now()
     order by o.next_attempt_at, o.id
     limit greatest(coalesce(p_limit, 0), 0)
       for update of o skip locked
  ), base as (   -- 012
    select d.id, d.notice_id, d.chat_post_id, n.kind as kind, r.expo_push_token as token, coalesce(n.urgent, false) as urgent,   -- 012
           r.adult_id, r.installation_id,   -- 012
           case when d.chat_post_id is not null then app.chat_push_purpose(d.chat_post_id, r.adult_id)   -- 012
                else app.notice_purpose(n.kind) end as purpose   -- 012
      from due d
      join app.push_registration r on r.id = d.push_registration_id
      left join app.notice n on n.id = d.notice_id   -- 012
  ), info as (   -- 012
    select b.id, b.notice_id, b.chat_post_id, b.kind, b.token, b.urgent,   -- 012
           (b.chat_post_id is not null and b.purpose is null) as chat_skip,   -- 012
           coalesce((select c.granted and (case when b.chat_post_id is not null   -- 012
                                                then c.wording_version = any (app.chat_push_wordings(b.purpose))   -- 012
                                                else (app.notice_wordings(b.kind) is null or c.wording_version = any (app.notice_wordings(b.kind))) end)   -- 012
                       from app.consent_event c
                      where c.adult_id = b.adult_id and c.channel = 'push'
                        and c.purpose = b.purpose
                        and c.installation_id = b.installation_id
                      order by c.recorded_at desc, c.id desc limit 1), false) as granted
      from base b
  ), chat_skipped as (   -- 012
    update app.push_outbox o set status = 'skipped_chat_rule'   -- 012
      from info i where o.id = i.id and i.chat_skip   -- 012
    returning o.id   -- 012
  ), skipped as (
    update app.push_outbox o set status = 'skipped_no_consent'
      from info i where o.id = i.id and not i.granted and not i.chat_skip   -- 012
    returning o.id
  ), leased as (
    update app.push_outbox o set next_attempt_at = now() + interval '5 minutes'
      from info i where o.id = i.id and i.granted and not i.chat_skip   -- 012
    returning o.id
  )
  select i.id, i.token, i.notice_id, i.granted, i.kind, i.urgent, i.chat_post_id   -- 012
    from info i where i.id in (select l.id from leased l);
end $function$;
revoke all on function app.dispatch_claim(integer) from public, anon, authenticated, service_role, sm_operator;
grant execute on function app.dispatch_claim(integer) to api_service;

create or replace function app.dispatch_mark(p_outbox_id bigint, p_status app.push_status, p_ticket_id text default null, p_error_code text default null, p_retry_in interval default null)
returns void
language plpgsql security definer set search_path = '' as $function$
begin
  if p_status is null or p_status in ('skipped_no_consent', 'skipped_chat_rule') then   -- 012
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  update app.push_outbox o
     set status = p_status,
         ticket_id = coalesce(p_ticket_id, o.ticket_id),
         last_error_code = coalesce(p_error_code, o.last_error_code),
         attempts = case when p_status = 'pending' then least(o.attempts + 1, 10) else o.attempts end,
         next_attempt_at = case when p_status = 'pending' then now() + coalesce(p_retry_in, interval '0')
                                else o.next_attempt_at end,
         sent_at = case when p_status = 'sent' then now() else o.sent_at end,
         receipt_checked_at = case when p_status in ('delivered', 'undeliverable') and o.sent_at is not null
                                   then now() else o.receipt_checked_at end
   where o.id = p_outbox_id;
end $function$;

-- v3 widens v2: a coach who agrees to the chat wording keeps 011's schedule pushes (research R6)
create or replace function app.notice_wordings(p_kind app.notice_kind) returns text[]
language sql immutable set search_path = '' as $function$
  select case when p_kind::text like 'staff\_schedule\_%'
              then array['push.staff_notices.v2', 'push.staff_notices.invite.v2', 'push.staff_notices.v3', 'push.staff_notices.invite.v3'] end   -- 012
$function$;

create or replace function app.record_consent_for(p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)
returns void
language plpgsql security definer set search_path = '' as $function$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null or p_purpose is null or p_granted is null
     or p_wording is null or char_length(btrim(p_wording)) = 0 then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'admin_notices' and btrim(p_wording) <> all (array['push.admin_notices.v1', 'push.admin_notices.v2']) then   -- 012
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'staff_notices'
     and btrim(p_wording) <> all (array['push.staff_notices.v1', 'push.staff_notices.invite.v1', 'push.staff_notices.invite_org.v1',
                                        'push.staff_notices.v2', 'push.staff_notices.invite.v2',
                                        'push.staff_notices.v3', 'push.staff_notices.invite.v3']) then   -- 012
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_purpose = 'guardian_notices' and p_granted then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
  values (v_actor, 'push', p_purpose, p_installation, p_granted, btrim(p_wording));
end $function$;

create or replace function app.unregister_push(p_installation uuid, p_record_opt_out boolean) returns void
language plpgsql security definer set search_path = '' as $function$
declare v_actor uuid := app.require_actor();
begin
  if p_installation is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  delete from app.push_registration r where r.adult_id = v_actor and r.installation_id = p_installation;
  if coalesce(p_record_opt_out, false) then
    insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
    values (v_actor, 'push', 'guardian_notices', p_installation, false, 'push.guardian_notices.v2');   -- 012
  end if;
end $function$;

------------------------------------------------------------------------------------------------------------
-- 3.7 grants
------------------------------------------------------------------------------------------------------------
revoke all on function app.chat_member_rooms(uuid), app.chat_member_place(uuid, uuid),
  app.adult_holds_permission(uuid, uuid, app.permission_key), app.chat_moderator_tag(uuid, uuid), app.chat_people(uuid),
  app.chat_room_lock(uuid), app.chat_room_archived(uuid), app.chat_live(uuid), app.chat_push_wordings(app.consent_purpose),
  app.chat_push_purpose(uuid, uuid), app.chat_queue_push(uuid, uuid[]), app.write_chat_audit(text, uuid, uuid, uuid, uuid, jsonb, jsonb),
  app.notify_chat(app.notice_kind, uuid, uuid, uuid, uuid, bigint, jsonb), app.chat_post_rows(uuid, uuid[], timestamptz),
  app.chat_unread_floor(uuid, bigint, timestamptz), app.chat_check_mentions(uuid, uuid, app.chat_place, text, uuid[]),
  app.chat_my_rooms_core(timestamptz)
  from public, anon, authenticated, service_role, api_service, sm_operator;
revoke all on function app.send_chat_post(uuid, uuid, text, uuid, uuid[]), app.edit_chat_post(uuid, int, text, uuid[]),
  app.remove_chat_post(uuid, uuid), app.set_chat_reaction(uuid, app.chat_emoji, boolean),
  app.mark_chat_read(uuid, bigint), app.set_chat_mute(uuid, boolean),
  app.report_chat_post(uuid, uuid, text), app.close_chat_report(uuid, uuid, int),
  app.chat_typing(uuid), app.chat_watch(uuid, uuid), app.chat_unwatch(uuid),
  app.chat_room_access(uuid), app.chat_room_header(uuid, timestamptz),
  app.chat_posts(uuid, bigint, bigint, uuid, text, int, timestamptz), app.chat_changes(uuid, bigint, int, timestamptz),
  app.my_chat_rooms(timestamptz), app.my_chat_badge(), app.chat_room_people(uuid), app.chat_post_reactors(uuid),
  app.chat_post_room(uuid), app.chat_post(uuid, timestamptz), app.my_chat_consent_asks(uuid), app.chat_report_detail(uuid, uuid, timestamptz),
  authz.can_read_chat(uuid), authz.can_post_chat(uuid)
  from public, anon, authenticated, service_role, api_service, sm_operator;
grant execute on function
  app.send_chat_post(uuid, uuid, text, uuid, uuid[]), app.edit_chat_post(uuid, int, text, uuid[]),
  app.remove_chat_post(uuid, uuid), app.set_chat_reaction(uuid, app.chat_emoji, boolean),
  app.mark_chat_read(uuid, bigint), app.set_chat_mute(uuid, boolean),
  app.report_chat_post(uuid, uuid, text), app.close_chat_report(uuid, uuid, int),
  app.chat_typing(uuid), app.chat_watch(uuid, uuid), app.chat_unwatch(uuid),
  app.chat_room_access(uuid), app.chat_room_header(uuid, timestamptz),
  app.chat_posts(uuid, bigint, bigint, uuid, text, int, timestamptz), app.chat_changes(uuid, bigint, int, timestamptz),
  app.my_chat_rooms(timestamptz), app.my_chat_badge(), app.chat_room_people(uuid), app.chat_post_reactors(uuid),
  app.chat_post_room(uuid), app.chat_post(uuid, timestamptz), app.my_chat_consent_asks(uuid), app.chat_report_detail(uuid, uuid, timestamptz)
  to authenticated;
grant execute on function authz.can_read_chat(uuid), authz.can_post_chat(uuid) to authenticated, api_service;
revoke all on function app.chat_viewer_sweep() from public, anon, authenticated, service_role, sm_operator;
grant execute on function app.chat_viewer_sweep() to api_service;
