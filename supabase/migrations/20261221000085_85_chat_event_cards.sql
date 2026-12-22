-- 85 (specs/036-event-cards): a post's event also says where it is, whether it changed after the post, and why and when (before or after the
-- post) it was cancelled; same guard as migration 84 (readers of the team's schedule, not on a removed post). And a change to an event moves
-- `rev` on its posts, so an open room reads them again. Functions and triggers only: no row changes here. Bodies copied from migrations 69 and 84;
-- changed lines are marked "-- 036". No push: chat_queue_push is untouched (Principle VII).

create or replace function app.chat_post_rows(p_team uuid, p_ids uuid[], p_at timestamp with time zone)
 RETURNS TABLE(post_id uuid, seq text, rev text, version integer, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text, created_at timestamp with time zone, local_date date, local_time text, body text, removed boolean, edited boolean, quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean, mentions jsonb, reactions jsonb, editable_until timestamp with time zone, can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean, event jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_me uuid := authz.current_adult_id();
  v_org uuid; v_zone text; v_archived boolean; v_head boolean; v_admin boolean; v_can_post boolean; v_sched boolean;   -- 031
begin
  select t.organization_id into v_org from app.team t where t.id = p_team;
  v_zone := app.org_time_zone(v_org);
  v_archived := app.chat_room_archived(p_team) is not null;
  v_head := p_team in (select authz.my_team_ids_with('own_team_chat.moderate'));
  v_admin := authz.has_permission(v_org, 'team_chats.moderate');
  v_can_post := authz.can_post_chat(p_team);
  v_sched := authz.can_read_team_schedule(p_team);   -- 031: event details only for readers of the team's schedule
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
           exists (select 1 from app.chat_report r where r.post_id = p.id and r.reporter_adult_id = v_me),
           case when p.event_id is not null and p.removed_at is null and v_sched   -- 031
                then (select jsonb_build_object('id', e.id, 'kind', e.kind, 'date', e.event_date, 'startTime', to_char(e.start_time, 'HH24:MI'),
                                                'cancelled', e.cancelled_at is not null, 'ended', e.ends_at <= p_at,
                                                'endsAt', to_char(e.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),   -- 036
                                                'location', e.location,   -- 036
                                                'changed', coalesce(e.last_change_at > p.created_at, false),   -- 036
                                                'cancel', case when e.cancelled_at is not null   -- 036
                                                               then jsonb_build_object('reason', e.cancel_reason, 'reasonText', e.cancel_reason_text,
                                                                                       'afterPost', e.cancelled_at > p.created_at) end)
                        from app.team_event e where e.id = p.event_id and e.team_id = p.team_id) end
      from app.chat_post p
      left join app.chat_post q on q.id = p.quote_post_id
     where p.team_id = p_team and p.id = any (p_ids)
     order by p.seq;
end $function$;

-- An open room reads only posts whose `rev` moved, and is told to look by app.chat_live (ids only). Removed posts show no event and may not
-- change (chat_post_guard), so they stay. On a delete the foreign key has already moved `rev` (chat_post_guard), so only the signal is left.
create function app.team_event_touch_posts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform app.chat_live(old.team_id);
    return null;
  end if;
  update app.chat_post set rev = nextval('app.chat_rev_seq') where event_id = new.id and removed_at is null;
  if found then
    perform app.chat_live(new.team_id);
  end if;
  return null;
end $$;
revoke all on function app.team_event_touch_posts() from public, anon, authenticated, service_role, api_service, sm_operator;

create trigger team_event_touch_posts after update on app.team_event
  for each row
  when ((old.event_date, old.start_time, old.end_time, old.arrive_time, old.location, old.cancelled_at)
        is distinct from
        (new.event_date, new.start_time, new.end_time, new.arrive_time, new.location, new.cancelled_at))
  execute function app.team_event_touch_posts();
create trigger team_event_touch_posts_delete after delete on app.team_event
  for each row execute function app.team_event_touch_posts();

-- Lock order: chat room -> organization -> team -> event -> posts. `rev` must be in commit order, or an open room's cursor passes a change that
-- commits later and never reads it; every chat write holds the room for that, so the three schedule commands that open an event now hold it
-- too. First, because a send holds the room when its foreign key needs the event, and a moderator's removal when it needs the organization.
create or replace function app.schedule_event_open(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int, p_allow_cancelled boolean)
returns app.team_event
language plpgsql security definer set search_path = '' as $$
declare e app.team_event; t app.team; v_team uuid;
begin
  if p_as is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  select x.team_id into v_team from app.team_event x where x.id = p_event and x.organization_id = p_org;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  -- 036: the chat room first (see "Lock order" above); only for a caller who may get further, the checks below still refuse the others
  if (p_as = 'org' and authz.holds_permission(p_org, 'schedules.manage'))
     or (p_as <> 'org' and v_team in (select authz.my_team_ids_with('own_team_practices.manage'))) then
    perform 1 from app.chat_room r where r.team_id = v_team for update;
  end if;
  if p_as = 'org' then
    perform app.require_permission(p_org, 'schedules.manage');
    select * into t from app.team x where x.id = v_team for update;
  else
    t := app.require_team_permission(v_team, 'own_team_practices.manage');
    if t.organization_id is distinct from p_org then
      raise exception 'not_found' using errcode = 'SM001';
    end if;
  end if;
  select * into e from app.team_event x where x.id = p_event for update;
  if not found then
    raise exception 'gone' using errcode = 'SM023';
  end if;
  if p_as <> 'org' and e.kind = 'game' then   -- a head coach on a game (the coach path is the only other label; no role key in a function body, 037)
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if p_expected_version is null then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if p_expected_version <> e.version then
    raise exception 'edit_conflict' using errcode = 'SM022', detail = p_event::text;
  end if;
  if (select s.archived_at from app.season s where s.id = e.season_id) is not null then
    raise exception 'season_archived' using errcode = 'SM026';
  end if;
  if t.archived_at is not null then
    raise exception 'team_archived' using errcode = 'SM030';
  end if;
  if e.ends_at <= now() then
    raise exception 'event_ended' using errcode = 'SM049';
  end if;
  if e.cancelled_at is not null and not p_allow_cancelled then
    raise exception 'event_cancelled' using errcode = 'SM050';
  end if;
  return e;
end $$;

create or replace function app.send_chat_post(p_team uuid, p_post uuid, p_text text, p_quote uuid, p_mentions uuid[], p_event uuid DEFAULT NULL)
 RETURNS TABLE(post_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_actor uuid := app.require_actor();
  v_existing app.chat_post; v_org uuid; v_place app.chat_place; v_tag text; v_room app.chat_room;
  v_text text; v_quote app.chat_post; v_event uuid; v_fk text; v_mentions uuid[]; v_seq bigint; v_arch text; v_m uuid;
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
    if not authz.holds_permission(v_org, 'team_chats.moderate') then   -- 036: refused before the room is locked
      raise exception 'not_found' using errcode = 'SM001';
    end if;
    perform app.chat_room_lock(p_team);   -- 036: the room before the organization, like every other command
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

  if p_event is not null then   -- 031: only an event of this room's team; one detail for "missing", "other team" and "other org"
    select e.id into v_event from app.team_event e where e.id = p_event and e.team_id = p_team;
    if v_event is null then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'eventId:invalid';
    end if;
  end if;

  v_mentions := app.chat_check_mentions(p_team, v_actor, v_place, v_text, p_mentions);

  begin   -- 031: the event may be deleted between the check above and this insert; the foreign key then refuses it the same way
    insert into app.chat_post (id, team_id, organization_id, sender_adult_id, sender_place, sender_tag, body, quote_post_id, event_id)
    values (p_post, p_team, v_room.organization_id, v_actor, v_place, v_tag, v_text, p_quote, v_event)
    returning seq into v_seq;
  exception when foreign_key_violation then
    get stacked diagnostics v_fk = constraint_name;
    if v_fk = 'chat_post_event_id_team_id_fkey' then
      raise exception 'validation_failed' using errcode = 'SM009', detail = 'eventId:invalid';
    end if;
    raise;
  end;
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
end $function$
