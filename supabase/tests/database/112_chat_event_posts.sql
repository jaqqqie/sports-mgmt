-- 112_chat_event_posts.sql  (031 tests-first; brief A3, A4, A5, A6; Principles I, VI, VII)
-- A team chat post can be "about" one event of the SAME team (app.chat_post.event_id). Three groups:
--   A3  the command and the column: send_chat_post(..., p_event) keeps only an event of p_team; edit leaves it; deleting the event nulls it; the composite FK refuses a
--       cross-team event_id even for the owner (the database, not only the command, enforces it).
--   A4  event details on a post (chat_post / chat_posts, one source chat_post_rows) reach only a reader who can also read the team's schedule: guardian, head coach, assistant,
--       org admin with schedules.read yes; an org moderator with team_chats.read and NO schedules.read gets the post and event = null. A removed post has none.
--   A5  chat_event_posts(team, event, limit, at): unremoved posts about the event, newest first, limit respected, total counts all unremoved; nothing for anyone who cannot read the room;
--       a tagged post queues the same pushes as an untagged one.
-- World: the 012 world (Chargers = org A: Navy and Gold; Wimberley = org B: Wim). Navy: head luis, assistant kendra, guardians alice and bob; hal is an org admin and not a member.
-- Events: Navy practice 1 (E1) and Navy game (E2), Gold practice 1 (other team, same org), Wim practice 1 (other org).
-- Shape the builder must meet (the brief's "What changes", read as a single row): app.chat_event_posts returns one row (posts jsonb array, total int); each element of posts has "id"
-- (or "post_id"). tests.evp112 reads either that or one row per post with a total column, so only the ORDER, the IDS and the TOTAL are pinned here.
begin;
select plan(41);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
-- sends as p_who (with an optional event) through the public command, back to the owner; the id is the one tests.chat_send would give
create function tests.snd112(p_who text, p_team text, p_body text, p_event uuid default null) returns uuid language plpgsql as $f$
declare v_id uuid := tests.chat_id(p_team, p_who, p_body);
begin
  perform tests.authenticate_as_adult(p_who);
  perform app.send_chat_post(tests.chat_team(p_team), v_id, p_body, null, '{}'::uuid[], p_event);
  perform tests.become_owner();
  return v_id;
end $f$;
-- the command as SQL text (p_event is an SQL expression), for tests.err_detail_as
create function tests.sql112(p_team text, p_post text, p_event text) returns text language sql as $f$
  select format('select app.send_chat_post(tests.chat_team(%L), %s, ''Hello'', null, ''{}''::uuid[], %s)', p_team, p_post, p_event) $f$;
create function tests.nid112(p_who text, p_body text) returns text language sql as $f$ select tests.chat_id('Navy', p_who, p_body)::text $f$;
create function tests.ev_of112(p_post uuid) returns text language plpgsql as $f$
declare v text;
begin
  execute 'select coalesce(event_id::text, ''<none>'') from app.chat_post where id = $1' into v using p_post;
  return coalesce(v, '<missing>');
end $f$;

-- Navy world for A4 and A5. E1 = Navy practice 1, E2 = Navy game. Created times are set so that "newest first" is the same by created_at and by seq:
--   W1 luis E1 (-50m)  W2 alice E1 (-40m)  W3 kendra E1 (-30m)  W4 bob E1 (-20m)  W5 hal E1 (-10m)  W6 luis plain (-9m)  W7 luis E1, then REMOVED (-8m)  W8 luis E2 (-7m)
create function tests.world112() returns void language plpgsql as $f$
declare e1 uuid := tests.practice_id('Navy', 1); e2 uuid := tests.game_id('Navy'); v uuid;
begin
  perform tests.chat_set_created_at(tests.snd112('luis', 'Navy', 'W1', e1), now() - interval '50 minutes');
  perform tests.chat_set_created_at(tests.snd112('alice', 'Navy', 'W2', e1), now() - interval '40 minutes');
  perform tests.chat_set_created_at(tests.snd112('kendra', 'Navy', 'W3', e1), now() - interval '30 minutes');
  perform tests.chat_set_created_at(tests.snd112('bob', 'Navy', 'W4', e1), now() - interval '20 minutes');
  perform tests.chat_set_created_at(tests.snd112('hal', 'Navy', 'W5', e1), now() - interval '10 minutes');
  perform tests.chat_set_created_at(tests.snd112('luis', 'Navy', 'W6'), now() - interval '9 minutes');
  v := tests.snd112('luis', 'Navy', 'W7', e1);
  perform tests.chat_set_created_at(v, now() - interval '8 minutes');
  perform tests.authenticate_as_adult('luis');
  perform app.remove_chat_post(v, null);
  perform tests.become_owner();
  perform tests.chat_set_created_at(tests.snd112('luis', 'Navy', 'W8', e2), now() - interval '7 minutes');
end $f$;
-- a role that reads chat and nothing of the schedule (season_setup.read is the prerequisite of team_chats.read), held by olga (as 039 does)
create function tests.modrole112() returns text language sql as $f$
  select $s$select ops.define_role('chatreader', 'Chat reader', 'Chat readers', 'Reads team chats', 'org', true, null, null, 90::smallint, array['season_setup.read', 'team_chats.read']::app.permission_key[]);
            select tests.add_staff('Chargers', 'hal', 'olga', 'chatreader', null, null, 'olga_cr')$s$ $f$;
-- 'null' | the sorted keys of the event object | 'NOROW' (the post is not returned at all), as the persona, through chat_post
create function tests.evk112(p_who text, p_post text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce((select case when e is null or e = 'null'::jsonb then 'null'
                                                              else (select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(e) k) end
                                                          from (select event as e from app.chat_post(%s)) x), 'NOROW')$q$, p_post)) $f$;
-- how many of the room's latest 100 posts carry an event object, as the persona, through chat_posts
create function tests.evn112(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, $q$select count(*) filter (where event is not null and event <> 'null'::jsonb)::text || '/' || count(*)::text
                               from app.chat_posts(tests.chat_team('Navy'), null::bigint, null::bigint, null::uuid, 'latest', 100, now())$q$) $f$;
-- chat_event_posts as the caller (call it through tests.q_as): 'total|id,id,...' newest first; '0|<none>' when nothing comes back. p_limit null = the default limit.
create function tests.evp112(p_team text, p_event uuid, p_limit int default null) returns text language plpgsql as $f$
declare r record; v_ids text[] := '{}'; v_total text := null; e jsonb;
begin
  for r in execute format('select to_jsonb(t) as j from app.chat_event_posts(tests.chat_team(%L), %L::uuid%s) t', p_team, p_event,
                          case when p_limit is null then '' else ', ' || p_limit end) loop
    if r.j ? 'posts' then
      v_total := r.j ->> 'total';
      for e in select x from jsonb_array_elements(r.j -> 'posts') with ordinality t(x, n) order by n loop
        v_ids := v_ids || coalesce(e ->> 'id', e ->> 'post_id');
      end loop;
    else
      v_total := coalesce(r.j ->> 'total', v_total);
      v_ids := v_ids || coalesce(r.j ->> 'id', r.j ->> 'post_id');
    end if;
  end loop;
  return coalesce(v_total, '0') || '|' || coalesce(nullif(array_to_string(v_ids, ','), ''), '<none>');
end $f$;
create function tests.evpx112(p_who text, p_limit int default null, p_team text default 'Navy', p_event uuid default null) returns text language sql as $f$
  select tests.q_as(p_who, format('select tests.evp112(%L, %L::uuid, %s)', p_team, coalesce(p_event, tests.practice_id('Navy', 1)), coalesce(p_limit::text, 'null'))) $f$;
create function tests.reset098112() returns text language sql as $f$ select 'delete from app.push_outbox; select tests.mark()' $f$;
create function tests.ids112(variadic p_bodies text[]) returns text language sql as $f$
  select string_agg(tests.nid112(split_part(b, ':', 1), split_part(b, ':', 2)), ',' order by n) from unnest(p_bodies) with ordinality t(b, n) $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select (tests.practice_id('Navy', 1) is not null and tests.game_id('Navy') is not null and tests.event_id('Gold', 1) is not null and tests.practice_id('Wim', 1) is not null)::text$$), 'true',
  'premise: Navy has a practice and a game, Gold (same org) has an event and Wim (another org) a practice');

-- ---------------------------------------------------------------------------------------------------------
-- 2. A3: send_chat_post(..., p_event)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.snd112('luis', 'Navy', 'About practice', tests.practice_id('Navy', 1))$$,
                   $$tests.ev_of112(tests.chat_id('Navy', 'luis', 'About practice')) = tests.practice_id('Navy', 1)::text$$), 'true',
  '[A3] a post about an event of the same team stores the event (head coach)');
select is(tests.rb($$select tests.snd112('alice', 'Navy', 'About the game', tests.game_id('Navy'))$$,
                   $$tests.ev_of112(tests.chat_id('Navy', 'alice', 'About the game')) = tests.game_id('Navy')::text$$), 'true',
  '[A3] a guardian can tag too (the game of her child''s team)');
select is(tests.rb($$select 1$$, format($q$tests.err_detail_as('luis', %L) || '/' || tests.q('select count(*) from app.chat_post where id = ''00000000-0000-4000-8000-000000000112''')$q$,
                                        tests.sql112('Navy', '''00000000-0000-4000-8000-000000000112''', 'tests.event_id(''Gold'', 1)'))),
  'SM009:eventId:invalid/0', '[A3] an event of another team of the same org is refused (validation_failed, eventId:invalid) and no post is stored');
select is(tests.rb($$select 1$$, format($q$tests.err_detail_as('luis', %L) || '/' || tests.q('select count(*) from app.chat_post where id = ''00000000-0000-4000-8000-000000000112''')$q$,
                                        tests.sql112('Navy', '''00000000-0000-4000-8000-000000000112''', 'tests.practice_id(''Wim'', 1)'))),
  'SM009:eventId:invalid/0', '[A3] an event of another organization is refused (the same detail: nothing says the event exists)');
select is(tests.rb($$select 1$$, format($q$tests.err_detail_as('luis', %L)$q$, tests.sql112('Navy', 'gen_random_uuid()', 'gen_random_uuid()'))),
  'SM009:eventId:invalid', '[A3] an event id that does not exist is refused with the same detail');
select is(tests.rb($$select 1$$, format($q$tests.err_detail_as('luis', %L)$q$, tests.sql112('Navy', 'gen_random_uuid()', 'null'))), 'none',
  '[A3] control: a null event is accepted, as before');
select is(tests.rb($$select tests.snd112('luis', 'Navy', 'No event')$$, $$tests.ev_of112(tests.chat_id('Navy', 'luis', 'No event'))$$), '<none>',
  '[A3] a post sent without the event argument has no event (the old five-argument call still works)');
-- replay: the same sender and room with the same postId answers replayed = true whatever the event, still one post, the first event stays
select is(tests.rb($$select tests.snd112('luis', 'Navy', 'Replay me', tests.practice_id('Navy', 1))$$,
                   $$tests.q_as('luis', format('select (select replayed from app.send_chat_post(tests.chat_team(''Navy''), %L, ''Replay me'', null, ''{}''::uuid[], tests.game_id(''Navy'')))::text',
                                               tests.chat_id('Navy', 'luis', 'Replay me')))
                     || '/' || tests.q(format('select count(*) from app.chat_post where id = %L', tests.chat_id('Navy', 'luis', 'Replay me')))
                     || '/' || (tests.ev_of112(tests.chat_id('Navy', 'luis', 'Replay me')) = tests.practice_id('Navy', 1)::text)::text$$),
  'true/1/true', '[A3] the same postId again with a different event is the existing replay: replayed = true, one post, the event it was first sent with');
select is(tests.rb($$select tests.snd112('luis', 'Navy', 'Edit me', tests.practice_id('Navy', 1)); select tests.authenticate_as_adult('luis');
                     select app.edit_chat_post(tests.chat_id('Navy', 'luis', 'Edit me'), 1, 'Edited text', '{}'::uuid[]); select tests.become_owner()$$,
                   $$(tests.q(format('select version from app.chat_post where id = %L', tests.chat_id('Navy', 'luis', 'Edit me'))) || '/'
                      || (tests.ev_of112(tests.chat_id('Navy', 'luis', 'Edit me')) = tests.practice_id('Navy', 1)::text)::text)$$),
  '2/true', '[A3] editing a post (version 2) leaves its event unchanged');
create function tests.delflow112() returns text language plpgsql as $f$
declare v_id uuid; v_ev uuid := tests.practice_id('Navy', 1); v_before text; v_after text; v_body text;
begin
  v_id := tests.snd112('luis', 'Navy', 'Gone event', v_ev);
  v_before := (tests.ev_of112(v_id) = v_ev::text)::text;
  perform tests.authenticate_as_adult('hal');
  perform app.delete_team_event(tests.org_id('Chargers'), v_ev, 'org', tests.event_version(v_ev));
  perform tests.become_owner();
  v_after := tests.ev_of112(v_id);
  select coalesce(p.body, '<null>') into v_body from app.chat_post p where p.id = v_id;
  return v_before || '/' || v_after || '/' || coalesce(v_body, '<missing>') || '/' || (select count(*) from app.team_event e where e.id = v_ev)::text;
end $f$;
select is(tests.rb($$select 1$$, $$tests.delflow112()$$), 'true/<none>/Gone event/0',
  '[A3] deleting the event (the schedule delete command) keeps the post and its text and sets its event to null');
-- the database enforces the team match itself: the owner's direct insert of a cross-team or cross-org event is refused by the composite foreign key
select is(tests.rb($$select 1$$, format($q$tests.err(%L) || '/' || tests.err(%L) || '/' || tests.err(%L)$q$,
  $i$insert into app.chat_post (id, team_id, organization_id, sender_adult_id, sender_place, sender_tag, body, event_id)
     values (gen_random_uuid(), tests.chat_team('Navy'), tests.chat_org('Navy'), tests.uid('luis'), 'team_staff', 'Head coach', 'direct', tests.practice_id('Navy', 1))$i$,
  $i$insert into app.chat_post (id, team_id, organization_id, sender_adult_id, sender_place, sender_tag, body, event_id)
     values (gen_random_uuid(), tests.chat_team('Navy'), tests.chat_org('Navy'), tests.uid('luis'), 'team_staff', 'Head coach', 'direct', tests.event_id('Gold', 1))$i$,
  $i$insert into app.chat_post (id, team_id, organization_id, sender_adult_id, sender_place, sender_tag, body, event_id)
     values (gen_random_uuid(), tests.chat_team('Navy'), tests.chat_org('Navy'), tests.uid('luis'), 'team_staff', 'Head coach', 'direct', tests.practice_id('Wim', 1))$i$)),
  'none/23503/23503', '[A3, Principle I] the (event_id, team_id) foreign key accepts the room''s own event and refuses another team''s and another org''s even for the owner');

-- ---------------------------------------------------------------------------------------------------------
-- 3. A4: event details on a post reach only readers of the team's schedule
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select tests.world112()', $$tests.evk112('alice', format('%L', tests.nid112('luis', 'W1')))$$), 'cancel,cancelled,changed,date,ended,endsAt,id,kind,location,startTime',
  '[A4] a guardian of the team gets the event {id, kind, date, startTime, cancelled, ended, endsAt, location, changed, cancel} and nothing more');
select is(tests.rb('select tests.world112()', $$tests.evk112('luis', format('%L', tests.nid112('luis', 'W1')))$$), 'cancel,cancelled,changed,date,ended,endsAt,id,kind,location,startTime', '[A4] the head coach gets the event');
select is(tests.rb('select tests.world112()', $$tests.evk112('kendra', format('%L', tests.nid112('luis', 'W1')))$$), 'cancel,cancelled,changed,date,ended,endsAt,id,kind,location,startTime', '[A4] the assistant coach gets the event');
select is(tests.rb('select tests.world112()', $$tests.evk112('hal', format('%L', tests.nid112('luis', 'W1')))$$), 'cancel,cancelled,changed,date,ended,endsAt,id,kind,location,startTime',
  '[A4] an org admin (schedules.read) who is not a member gets the event');
select is(tests.rb('select tests.world112(); ' || tests.modrole112(), $$tests.evk112('olga', format('%L', tests.nid112('luis', 'W1')))$$), 'null',
  '[A4, Principle I] an org moderator with team_chats.read and no schedules.read reads the post and gets event = null');
select is(tests.rb('select tests.world112(); ' || tests.modrole112(), $$tests.evk112('olga', format('%L', tests.nid112('luis', 'W6')))$$), 'null',
  '[A4] control: the same moderator reads an untagged post (event null as well), so the check above is about the event, not about the post');
select is(tests.rb('select tests.world112(); ' || tests.modrole112(), $$tests.evn112('alice') || '|' || tests.evn112('olga')$$), '6/14|0/14',
  '[A4] chat_posts carries the same rule: the guardian sees six tagged posts of the room, the moderator none (the removed post carries none)');
select is(tests.rb('select tests.world112()', $$tests.evk112('alice', format('%L', tests.nid112('luis', 'W7')))$$), 'null',
  '[A4] a removed post has no event for anyone');
select is(tests.rb('select tests.world112()', $$tests.evk112('luis', format('%L', tests.nid112('luis', 'W7')))$$), 'null', '[A4] a removed post has no event for the head coach either');
-- the values
select is(tests.rb('select tests.world112()', $$tests.q_as('alice', format($q$select (event ->> 'id') || '|' || (event ->> 'kind') || '|' || (event ->> 'date') || '|' || (event ->> 'startTime') || '|' || (event ->> 'cancelled') || '|' || (event ->> 'ended')
                                                                      from app.chat_post(%L)$q$, tests.nid112('luis', 'W8')))$$),
  tests.q($$select e.id::text || '|game|' || e.event_date::text || '|' || to_char(e.start_time, 'HH24:MI') || '|false|false' from app.team_event e where e.id = tests.game_id('Navy')$$),
  '[A4] the event values: id, kind, date (YYYY-MM-DD), startTime (HH:MM), cancelled false, ended false for an upcoming game');
select is(tests.rb($$select tests.snd112('luis', 'Navy', 'About the cancelled one', tests.event_id('Navy', 2))$$,
                   $$tests.q_as('alice', format($q$select (event ->> 'cancelled') || '|' || (event ->> 'kind') from app.chat_post(%L)$q$, tests.chat_id('Navy', 'luis', 'About the cancelled one')))$$),
  'true|practice', '[A4] a cancelled event shows cancelled = true');

-- ---------------------------------------------------------------------------------------------------------
-- 4. A5: chat_event_posts
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select tests.world112()', $$tests.evpx112('alice')$$), '5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5] the default is the 3 newest unremoved posts about the event, newest first, and total counts all 5 (W7 is removed, W6 and W8 are about nothing or another event)');
select is(tests.rb('select tests.world112()', $$tests.evpx112('alice', 2)$$), '5|' || tests.ids112('hal:W5', 'bob:W4'), '[A5] a limit of 2 is respected and total stays 5');
select is(tests.rb('select tests.world112()', $$tests.evpx112('alice', 10)$$), '5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3', 'alice:W2', 'luis:W1'), '[A5] a limit above the count returns all 5, newest first');
select is(tests.rb('select tests.world112()', $$tests.evpx112('luis', null, 'Navy', tests.game_id('Navy'))$$), '1|' || tests.ids112('luis:W8'), '[A5] another event of the team has its own posts and total');
select is(tests.rb('select tests.world112()', $$tests.evpx112('luis', null, 'Navy', tests.event_id('Navy', 2))$$), '0|<none>', '[A5] an event nobody posted about answers total 0 and no posts');
select is(tests.rb('select tests.world112()', $$tests.evpx112('luis')$$), '5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'), '[A5] the head coach reads the same list');
select is(tests.rb('select tests.world112()', $$tests.evpx112('hal')$$), '5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'), '[A5] an org admin who reads the room (not a member) reads the same list');
select is(tests.rb($$select tests.world112(); select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_id('Navy', 'bob', 'W4'), null); select tests.become_owner()$$, $$tests.evpx112('alice')$$),
  '4|' || tests.ids112('hal:W5', 'kendra:W3', 'alice:W2'), '[A5] removing a post takes it out of the list and out of the total at once (5 becomes 4)');
select is(tests.rb('select tests.world112()', $$tests.evpx112('luis', null, 'Navy', tests.event_id('Gold', 1))$$), '0|<none>', '[A5] an event of another team of the same org returns nothing for the Navy room');
select is(tests.rb('select tests.world112()', $$tests.evpx112('ray', null, 'Gold', tests.practice_id('Navy', 1))$$), '0|<none>', '[A5] the Gold coach asking Gold about Navy''s event gets nothing');
-- nobody who cannot read the room gets anything, each paired with the control in the same block
select is(tests.rb('select tests.world112()', $$tests.evpx112('gus') || '/' || tests.evpx112('alice')$$), '0|<none>/5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5, Principle I] a removed guardian of the room gets nothing (control: a guardian gets 5)');
select is(tests.rb('select tests.world112()', $$tests.evpx112('pia') || '/' || tests.evpx112('alice')$$), '0|<none>/5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5, Principle I] an adult of another organization (the Wimberley admin) gets nothing');
select is(tests.rb('select tests.world112()', $$tests.evpx112('dana') || '/' || tests.evpx112('alice')$$), '0|<none>/5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5, Principle I] the Mustangs admin (another organization, same league) gets nothing');
select is(tests.rb('select tests.world112()', $$tests.evpx112('priya') || '/' || tests.evpx112('rex') || '/' || tests.evpx112('luis')$$),
  '0|<none>/0|<none>/5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5, Principle I] an org registrar (no chat permission) and a coach whose membership ended get nothing (control: the head coach gets 5)');
select is(tests.rb('select tests.world112()', $$tests.evpx112('kendra', null, 'Gold') || '/' || tests.evpx112('alice')$$), '0|<none>/5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5, Principle I] the Navy assistant asking for the Gold room gets nothing (a room is read by its own people)');
select is(tests.rb('select tests.world112(); ' || tests.modrole112(), $$tests.evpx112('olga')$$), '5|' || tests.ids112('hal:W5', 'bob:W4', 'kendra:W3'),
  '[A5] a moderator who can read the room (team_chats.read) reads the list: the room check is can_read_chat, the event details inside stay null for them');

-- the pushes of a tagged post are the pushes of an untagged one: same recipients (no event details in the queue)
select is(tests.rb(tests.reset098112() || '; select tests.snd112(''luis'', ''Navy'', ''Plain post'')',
                   $$tests.chat_outbox_of(tests.chat_id('Navy', 'luis', 'Plain post'))$$),
  tests.rb(tests.reset098112() || '; select tests.snd112(''luis'', ''Navy'', ''Tagged post'', tests.practice_id(''Navy'', 1))',
           $$tests.chat_outbox_of(tests.chat_id('Navy', 'luis', 'Tagged post'))$$),
  '[A5, Principle VII] a post about an event queues for exactly the recipients an untagged post queues for');
select is(tests.rb(tests.reset098112() || '; select tests.snd112(''luis'', ''Navy'', ''Tagged post'', tests.practice_id(''Navy'', 1))',
                   $$tests.chat_outbox_of(tests.chat_id('Navy', 'luis', 'Tagged post'))$$), 'alice:pending,bob:pending',
  '[A5] control: the recipients are the other members with a phone (alice, bob), not an empty queue on both sides');

select * from finish();
rollback;
