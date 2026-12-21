-- 84 (specs/031-event-posts): a team chat post can be about one event of the same team (ADR 0027). Adds only: a nullable column, a unique
-- key and a composite foreign key on the event (set null on delete), an index, `p_event` on send_chat_post, `event` on every post read
-- (one source, chat_post_rows) and app.chat_event_posts. Function bodies are copied from pg_get_functiondef at migration 83; changed lines
-- are marked "-- 031". chat_queue_push is untouched: a push carries no event details (Principle VII).

alter table app.team_event add constraint team_event_id_team_id_key unique (id, team_id);

alter table app.chat_post add column event_id uuid;
alter table app.chat_post add constraint chat_post_event_id_team_id_fkey
  foreign key (event_id, team_id) references app.team_event (id, team_id) on delete set null (event_id);
create index chat_post_by_event on app.chat_post (event_id, created_at desc) where event_id is not null;

-- the delete of an event nulls event_id on its posts, removed ones too, and moves rev so live readers see the tag go
create or replace function app.chat_post_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.removed_at is not null then
    -- a removed post changes in no column; the one exception is the cascade of a deleted adult (removed_by_adult_id set null)
    if new.removed_by_adult_id is null and old.removed_by_adult_id is not null
       and (to_jsonb(new) - 'removed_by_adult_id') = (to_jsonb(old) - 'removed_by_adult_id') then
      return new;
    end if;
    -- 031: deleting the event drops the tag of a removed post as well (set null on event_id), and nothing else changes
    if new.event_id is null and old.event_id is not null
       and (to_jsonb(new) - 'event_id') = (to_jsonb(old) - 'event_id') then
      return new;
    end if;
    raise exception 'chat_post_removed' using errcode = 'SM051';
  end if;
  if new.id is distinct from old.id or new.team_id is distinct from old.team_id or new.organization_id is distinct from old.organization_id
     or new.seq is distinct from old.seq or new.sender_adult_id is distinct from old.sender_adult_id
     or new.sender_place is distinct from old.sender_place or new.sender_tag is distinct from old.sender_tag
     or new.quote_post_id is distinct from old.quote_post_id or new.created_at is distinct from old.created_at then
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if new.event_id is distinct from old.event_id and new.event_id is not null then   -- 031: a tag is set when the post is sent, only the event delete drops it
    raise exception 'validation_failed' using errcode = 'SM009';
  end if;
  if new.event_id is null and old.event_id is not null then
    new.rev := nextval('app.chat_rev_seq');   -- 031: readers pick the dropped tag up through chat_changes
  end if;
  return new;
end $function$;

drop function app.chat_changes(uuid, bigint, int, timestamptz);
drop function app.chat_posts(uuid, bigint, bigint, uuid, text, int, timestamptz);
drop function app.chat_post(uuid, timestamptz);
drop function app.chat_post_rows(uuid, uuid[], timestamptz);
drop function app.send_chat_post(uuid, uuid, text, uuid, uuid[]);

create function app.chat_post_rows(p_team uuid, p_ids uuid[], p_at timestamp with time zone)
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
                                                'cancelled', e.cancelled_at is not null, 'ended', e.ends_at <= p_at)
                        from app.team_event e where e.id = p.event_id and e.team_id = p.team_id) end
      from app.chat_post p
      left join app.chat_post q on q.id = p.quote_post_id
     where p.team_id = p_team and p.id = any (p_ids)
     order by p.seq;
end $function$;

create function app.chat_post(p_post uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS TABLE(post_id uuid, seq text, rev text, version integer, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text, created_at timestamp with time zone, local_date date, local_time text, body text, removed boolean, edited boolean, quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean, mentions jsonb, reactions jsonb, editable_until timestamp with time zone, can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean, event jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_team uuid;
begin
  select x.team_id into v_team from app.chat_post x where x.id = p_post;
  if v_team is null or not authz.can_read_chat(v_team) then
    return;
  end if;
  return query select * from app.chat_post_rows(v_team, array[p_post], p_at);
end $function$;

create function app.chat_posts(p_team uuid, p_before bigint, p_after bigint, p_around uuid, p_anchor text, p_limit integer, p_at timestamp with time zone DEFAULT now())
 RETURNS TABLE(post_id uuid, seq text, rev text, version integer, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text, created_at timestamp with time zone, local_date date, local_time text, body text, removed boolean, edited boolean, quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean, mentions jsonb, reactions jsonb, editable_until timestamp with time zone, can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean, event jsonb, more_before boolean, more_after boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

create function app.chat_changes(p_team uuid, p_since_rev bigint, p_limit integer, p_at timestamp with time zone DEFAULT now())
 RETURNS TABLE(post_id uuid, seq text, rev text, version integer, sender_adult_id uuid, sender_name text, sender_place app.chat_place, sender_tag text, created_at timestamp with time zone, local_date date, local_time text, body text, removed boolean, edited boolean, quote_post_id uuid, quote_seq text, quote_sender_name text, quote_body text, quote_removed boolean, mentions jsonb, reactions jsonb, editable_until timestamp with time zone, can_edit boolean, can_remove boolean, can_report boolean, can_react boolean, reported_by_me boolean, event jsonb, max_rev text, more boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

create function app.send_chat_post(p_team uuid, p_post uuid, p_text text, p_quote uuid, p_mentions uuid[], p_event uuid DEFAULT NULL)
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
end $function$;

-- the latest posts about one event (newest first) and how many there are; nothing for someone who can't read the room
create function app.chat_event_posts(p_team uuid, p_event uuid, p_limit int default 3, p_at timestamptz default now())
returns table (posts jsonb, total int)
language plpgsql stable security definer set search_path = ''
as $function$
declare v_n int := greatest(1, least(coalesce(p_limit, 3), 100)); v_ids uuid[];
begin
  if p_team is null or p_event is null or not authz.can_read_chat(p_team) then
    return;
  end if;
  select array_agg(x.id order by x.seq desc) into v_ids
    from (select p.id, p.seq from app.chat_post p
           where p.team_id = p_team and p.event_id = p_event and p.removed_at is null
           order by p.seq desc limit v_n) x;
  return query
    select coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('id', r.post_id) order by r.seq::bigint desc)
                       from app.chat_post_rows(p_team, coalesce(v_ids, '{}'::uuid[]), p_at) r), '[]'::jsonb),
           (select count(*)::int from app.chat_post p where p.team_id = p_team and p.event_id = p_event and p.removed_at is null);
end $function$;

revoke all on function app.chat_post_rows(uuid, uuid[], timestamptz) from public, anon, authenticated, service_role, api_service, sm_operator;
revoke all on function app.send_chat_post(uuid, uuid, text, uuid, uuid[], uuid), app.chat_post(uuid, timestamptz),
  app.chat_posts(uuid, bigint, bigint, uuid, text, int, timestamptz), app.chat_changes(uuid, bigint, int, timestamptz),
  app.chat_event_posts(uuid, uuid, int, timestamptz)
  from public, anon, authenticated, service_role, api_service, sm_operator;
grant execute on function app.send_chat_post(uuid, uuid, text, uuid, uuid[], uuid), app.chat_post(uuid, timestamptz),
  app.chat_posts(uuid, bigint, bigint, uuid, text, int, timestamptz), app.chat_changes(uuid, bigint, int, timestamptz),
  app.chat_event_posts(uuid, uuid, int, timestamptz)
  to authenticated;

comment on column app.chat_post.event_id is 'The event of the room''s own team this post is about, or null; set when the post is sent, never edited, dropped when the event is deleted. Sensitivity: none (its details reach only readers of the team''s schedule).';
