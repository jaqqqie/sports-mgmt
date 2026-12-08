-- 73 team chat review fixes (specs/012-team-chat tasks T105, T106, T108, T117): column comments, no preview for a room that needs a fresh check,
-- the viewer expiry index, the report policy that hides a report from its own sender, and app.chat_room_max_rev.

------------------------------------------------------------------------------------------------------------
-- T106 chat_my_rooms_core: a row with needs_check (an admin-only room without a fresh check) shows no sender, no preview, no unread, no mention.
-- Body as migration 72; each changed line is marked "-- T106". my_chat_rooms and my_chat_badge read it and need no change.
------------------------------------------------------------------------------------------------------------
create or replace function app.chat_my_rooms_core(p_at timestamptz)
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
    ), base as (   -- T106
    select t.id as team_id, t.name as team_name, s.name as season_name, o.name as org_name,
           (t.archived_at is not null or s.archived_at is not null) as archived,
           coalesce(st.muted, false) as muted,
           (r.admin_only and not authz.has_permission(r.organization_id, 'team_chats.read')) as needs_check,
           app.org_today(r.organization_id, p_at) as today,
           (select count(*)::int from (select 1 from app.chat_post p
                                        where p.team_id = r.team_id and p.sender_adult_id <> v_me and p.removed_at is null
                                          and p.seq > app.chat_unread_floor(r.team_id, coalesce(st.read_seq, 0), r.joined_at) limit 100) u) as unread,
           (select count(*)::int from (select 1 from app.chat_post p
                                        where p.team_id = r.team_id and p.sender_adult_id <> v_me and p.removed_at is null
                                          and p.seq > app.chat_unread_floor(r.team_id, coalesce(st.read_seq, 0), r.joined_at)
                                          and exists (select 1 from app.chat_mention mn where mn.post_id = p.id and mn.adult_id = v_me) limit 100) u) as mention_unread,
           lp.created_at as last_at, (lp.created_at at time zone app.org_time_zone(r.organization_id))::date as last_local_date,
           to_char(lp.created_at at time zone app.org_time_zone(r.organization_id), 'HH24:MI') as last_local_time,
           case when lp.id is not null then app.display_name(lp.sender_adult_id) end as last_sender_name,
           (lp.removed_at is not null) as last_removed,
           case when lp.removed_at is null then left(split_part(lp.body, E'\n', 1), 80) end as last_preview
      from rooms r
      join app.team t on t.id = r.team_id
      join app.season s on s.id = t.season_id
      join app.organization o on o.id = r.organization_id
      left join app.chat_room_state st on st.team_id = r.team_id and st.adult_id = v_me
      left join lateral (select * from app.chat_post p where p.team_id = r.team_id order by p.seq desc limit 1) lp on true
    )   -- T106
    select b.team_id, b.team_name, b.season_name, b.org_name, b.archived, b.muted, b.needs_check, b.today,   -- T106
           case when b.needs_check then 0 else b.unread end,   -- T106
           case when b.needs_check then 0 else b.mention_unread end,   -- T106
           b.last_at, b.last_local_date, b.last_local_time,   -- T106
           case when b.needs_check then null else b.last_sender_name end,   -- T106
           b.last_removed,   -- T106
           case when b.needs_check then null else b.last_preview end   -- T106
      from base b;   -- T106
end $$;

------------------------------------------------------------------------------------------------------------
-- T108 the viewer sweep's index; a report is hidden from the sender of the reported post
------------------------------------------------------------------------------------------------------------
create index chat_viewer_by_expiry on app.chat_viewer (expires_at);

-- true when the caller sent the post. Definer so the policy reads app.chat_post without going through its own policy.
create function app.chat_report_post_is_mine(p_post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.chat_post p where p.id = p_post and p.sender_adult_id = authz.current_adult_id())
$$;
revoke all on function app.chat_report_post_is_mine(uuid) from public, anon, authenticated, service_role, api_service, sm_operator;
grant execute on function app.chat_report_post_is_mine(uuid) to authenticated;

drop policy chat_report_select on app.chat_report;
create policy chat_report_select on app.chat_report for select to authenticated
  using (organization_id in (select authz.my_org_ids_with('chat_reports.manage')) and not app.chat_report_post_is_mine(post_id));

------------------------------------------------------------------------------------------------------------
-- T117 the room's newest change number, for the API's changes read
------------------------------------------------------------------------------------------------------------
create function app.chat_room_max_rev(p_team uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select (select max(p.rev) from app.chat_post p where p.team_id = p_team) where authz.can_read_chat(p_team)
$$;
revoke all on function app.chat_room_max_rev(uuid) from public, anon, authenticated, service_role, api_service, sm_operator;
grant execute on function app.chat_room_max_rev(uuid) to authenticated;

------------------------------------------------------------------------------------------------------------
-- T105 purpose and sensitivity of every chat column (data-model 012 §2.5, FR-029)
------------------------------------------------------------------------------------------------------------
comment on column app.chat_room.team_id is 'The room is the team: one room per team, created by the first write. Sensitivity: none.';
comment on column app.chat_room.organization_id is 'Org that owns the room; the policy key. Sensitivity: none.';
comment on column app.chat_room.season_id is 'The team''s season, for the archive check. Sensitivity: none.';
comment on column app.chat_room.created_at is 'When the first write created the room. Sensitivity: none.';
comment on column app.chat_post.id is 'The app-made post id (idempotent send). Sensitivity: none.';
comment on column app.chat_post.team_id is 'Which room the post is in; never changes. Sensitivity: none.';
comment on column app.chat_post.organization_id is 'Org that owns the room; the policy key. Sensitivity: none.';
comment on column app.chat_post.seq is 'Post order in the room, for paging and the read point. Sensitivity: none.';
comment on column app.chat_post.rev is 'Change order, re-assigned on every change; feeds the changes read. Sensitivity: none.';
comment on column app.chat_post.sender_adult_id is 'The adult who sent the post. Sensitivity: personal: name comes by join.';
comment on column app.chat_post.sender_place is 'The sender''s place in the room at send time (staff, moderator, family). Sensitivity: none.';
comment on column app.chat_post.sender_tag is 'Role tag shown at send, such as Head coach or Admin; null for families. Sensitivity: none.';
comment on column app.chat_post.body is 'The current message text; null once removed. Sensitivity: free text written by adults, may hold anything.';
comment on column app.chat_post.quote_post_id is 'The post this one quotes, in the same room. Sensitivity: none.';
comment on column app.chat_post.created_at is 'Send time; starts the edit window. Sensitivity: none.';
comment on column app.chat_post.edited_at is 'When the text was last edited, for the Edited label. Sensitivity: none.';
comment on column app.chat_post.version is 'Bumped by each edit, for edit conflicts. Sensitivity: none.';
comment on column app.chat_post.removed_at is 'When the post was removed, for the Message removed label. Sensitivity: none.';
comment on column app.chat_post.removed_by_adult_id is 'Who removed the post; audit and report detail only, never returned by room reads. Sensitivity: personal.';
comment on column app.chat_post_history.id is 'Row id. Sensitivity: none.';
comment on column app.chat_post_history.post_id is 'The post this entry belongs to. Sensitivity: none.';
comment on column app.chat_post_history.team_id is 'Room of the post. Sensitivity: none.';
comment on column app.chat_post_history.organization_id is 'Org that owns the room. Sensitivity: none.';
comment on column app.chat_post_history.kind is 'Whether the text was replaced by an edit or removed. Sensitivity: none.';
comment on column app.chat_post_history.body is 'The text as it was before the edit or removal. Sensitivity: free text, the most sensitive column of the slice: may hold another family''s phone number; read only by chat_report_detail.';
comment on column app.chat_post_history.recorded_at is 'When the edit or removal happened. Sensitivity: none.';
comment on column app.chat_post_history.by_adult_id is 'Who edited or removed. Sensitivity: personal.';
comment on column app.chat_mention.post_id is 'The post that mentions the adult. Sensitivity: none.';
comment on column app.chat_mention.adult_id is 'The mentioned adult. Sensitivity: personal.';
comment on column app.chat_mention.team_id is 'Room of the post. Sensitivity: none.';
comment on column app.chat_mention.organization_id is 'Org that owns the room. Sensitivity: none.';
comment on column app.chat_mention.snapshot is 'The display name as written in the body, to find it in the text. Sensitivity: personal: a name.';
comment on column app.chat_reaction.post_id is 'The post reacted to. Sensitivity: none.';
comment on column app.chat_reaction.adult_id is 'Who reacted. Sensitivity: personal.';
comment on column app.chat_reaction.emoji is 'Which of the six reactions. Sensitivity: none.';
comment on column app.chat_reaction.team_id is 'Room of the post. Sensitivity: none.';
comment on column app.chat_reaction.organization_id is 'Org that owns the room. Sensitivity: none.';
comment on column app.chat_reaction.created_at is 'When the reaction was made; orders the who-reacted list. Sensitivity: none.';
comment on column app.chat_room_state.team_id is 'The team whose room this state is for; may exist before the first post. Sensitivity: none.';
comment on column app.chat_room_state.adult_id is 'The adult the state belongs to. Sensitivity: none.';
comment on column app.chat_room_state.organization_id is 'Org of the team; the policy key. Sensitivity: none.';
comment on column app.chat_room_state.read_seq is 'The adult''s read point (post seq), shared across devices; only grows. Sensitivity: none.';
comment on column app.chat_room_state.muted is 'Whether the adult muted the room. Sensitivity: none.';
comment on column app.chat_room_state.admin_posted_at is 'Set once by the first post of an adult who is not a member; makes the room theirs. Sensitivity: none.';
comment on column app.chat_room_state.updated_at is 'When the state last changed. Sensitivity: none.';
comment on column app.chat_report.id is 'The app-made report id. Sensitivity: none.';
comment on column app.chat_report.post_id is 'The reported post. Sensitivity: none.';
comment on column app.chat_report.team_id is 'Room of the post. Sensitivity: none.';
comment on column app.chat_report.organization_id is 'Org that owns the room; the policy key. Sensitivity: none.';
comment on column app.chat_report.reporter_adult_id is 'The admin who reported; never shown to the sender. Sensitivity: personal.';
comment on column app.chat_report.reporter_place is 'The reporter''s place, to choose the closed notice kind. Sensitivity: none.';
comment on column app.chat_report.note is 'The reporter''s optional note. Sensitivity: free text.';
comment on column app.chat_report.created_at is 'When the report was made. Sensitivity: none.';
comment on column app.chat_report.closed_at is 'When the report was closed; null while open. Sensitivity: none.';
comment on column app.chat_report.closed_by_adult_id is 'Who closed the report. Sensitivity: personal.';
comment on column app.chat_report.version is 'Bumped on close, for conflicts. Sensitivity: none.';
comment on column app.chat_viewer.id is 'The app-made id of one opened room screen. Sensitivity: none.';
comment on column app.chat_viewer.adult_id is 'The adult who has the room open. Sensitivity: low: which room an adult has open, for at most 35 s.';
comment on column app.chat_viewer.team_id is 'The room that is open. Sensitivity: none.';
comment on column app.chat_viewer.expires_at is 'When the presence lapses unless renewed; suppresses push meanwhile. Sensitivity: none.';
