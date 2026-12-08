-- 099_chat_reads.sql  (012 T009, tests-first; FR-002, FR-009, FR-011, FR-013, FR-015, FR-018, FR-023, US1-1, US1-2, US1-5, US1-10, US2-2, US4, US5; data-model §3.1 (chat_unread_floor), §3.5 (every read, "Columns P"), §8 row 099;
-- plan gate Q6, research R11, R12, R14, R23, R25, analyze fixes)
-- What each read returns, from the data model's columns: the unread count counted only from when the adult joined the room (gate Q6) for a child put on the team late, moved away and back, a
-- guardian added later, a coach assigned later and an admin from the first post; the result types of Columns P (no removed_by, no history); paging (before, after, around, unread; more_before,
-- more_after); /changes by rev; the rooms list (order, cap of 100, mention, mute, archived) and the badge; the unread floor with no join time; the report detail's texts; the consent asks.
-- JOIN TIMES: one pgTAP file is one transaction, so every post, assignment and guardianship carries the SAME now(). A post counts as unread only when created_at > joined_at. So the blocks below
-- call tests.chat_age_paths() (every join moved three days back) for "joined before the chat started" and tests.chat_later(post) (a post created after everything) for "sent after the join"
-- (helpers-012.sql). Rows added after tests.chat_age_paths() start at now(): the posts that exist are "before they joined".
-- Navy posts by seq: P1 luis, P2 alice (replies to P1), P3 kendra (mentions luis), P4 alice (removed), P5 alice (edited, v2), P6 hal (admin). Read points: each sender's is their last post.
-- Every object is named inside a string (red state).
begin;
select plan(107);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
create function tests.arch_season099() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall')); select tests.become_owner()$s$ $f$;
create function tests.age099() returns text language sql as $f$ select 'select tests.chat_age_paths()' $f$;
-- 'unread/mention/show_tab' of the badge
create function tests.badge099(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, 'select unread::text || ''/'' || mention::text || ''/'' || show_tab::text from app.my_chat_badge()') $f$;
-- the room row of a team label: 'unread/mention/muted/archived'
create function tests.row099(p_who text, p_team text) returns text language sql as $f$
  select tests.q_as(p_who, format('select unread::text || ''/'' || mention::text || ''/'' || muted::text || ''/'' || archived::text from app.my_chat_rooms(now()) where team_id = tests.chat_team(%L)', p_team)) $f$;
-- the header's first unread, as a post index of Navy ('-' when null)
create function tests.fu099(p_who text, p_team text default 'Navy') returns text language plpgsql as $f$
declare v text;
begin
  v := tests.q_as(p_who, format('select coalesce(first_unread_seq, ''-'') from app.chat_room_header(tests.chat_team(%L))', p_team));
  if v in ('-', '<null>') or v like 'ERROR%' then return v; end if;
  return coalesce((select tests.chat_idx(p.id)::text from app.chat_post p where p.team_id = tests.chat_team(p_team) and p.seq::text = v), 'unknown:' || v);
end $f$;
-- how many posts of the room the persona reads (anchor latest, limit 100)
create function tests.nposts099(p_who text, p_team text default 'Navy') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select count(*) from app.chat_posts(tests.chat_team(%L), null::bigint, null::bigint, null::uuid, 'latest', 100, now())$q$, p_team)) $f$;
-- a page of Gold as ray or alice: 'count:more_before:more_after:first index:last index'
create function tests.pg099(p_who text, p_before text, p_after text, p_around text, p_anchor text, p_limit text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$with r as (select * from app.chat_posts(tests.chat_team('Gold'), %s, %s, %s, %s, %s, now()))
      select count(*)::text || ':' || bool_or(more_before)::text || ':' || bool_or(more_after)::text || ':' || (select tests.chat_idx(post_id) from r limit 1)::text
             || ':' || (select tests.chat_idx(post_id) from r offset (select count(*) - 1 from r) limit 1)::text from r$q$,
      coalesce(p_before, 'null::bigint'), coalesce(p_after, 'null::bigint'), coalesce(p_around, 'null::uuid'), coalesce(p_anchor, 'null::text'), coalesce(p_limit, 'null::int'))) $f$;
create function tests.gs099(p_n int) returns text language sql as $f$ select format('tests.chat_seq(tests.chat_post(''Gold'', %s))', p_n) $f$;
create function tests.gp099(p_n int) returns text language sql as $f$ select format('tests.chat_post(''Gold'', %s)', p_n) $f$;
-- 120 more posts by ray in Gold (121 in all; Gold's first is the world's G1)
create function tests.bulk099() returns text language sql as $f$ select $s$select count(tests.chat_send('ray', 'Gold', 'Gold post ' || g)) from generate_series(1, 120) g$s$ $f$;
-- the names of a function's result columns, or 'name type' pairs, from pg_get_function_result
create function tests.cols099(p_sig text, p_types boolean default false) returns text language plpgsql as $f$
declare v_res text; v_part text; v_out text[] := '{}';
begin
  v_res := pg_get_function_result(p_sig::regprocedure);
  v_res := regexp_replace(v_res, '^TABLE\((.*)\)$', '\1');
  foreach v_part in array string_to_array(v_res, ', ') loop
    v_out := v_out || case when p_types then v_part else split_part(v_part, ' ', 1) end;
  end loop;
  return tests.srt(variadic v_out);
exception when others then
  return 'ERROR:' || sqlstate;
end $f$;

create function tests.cmp099(p_fn text, variadic p_pairs text[]) returns text language plpgsql as $f$
declare v_pair text; v_who text; v_have text; v_out text := '';
begin
  foreach v_pair in array p_pairs loop
    v_who := split_part(v_pair, '=', 1);
    execute format('select %s(%L)', p_fn, v_who) into v_have;
    if v_have is distinct from substr(v_pair, length(v_who) + 2) then v_out := v_out || v_who || ': have ' || coalesce(v_have, 'null') || ' want ' || substr(v_pair, length(v_who) + 2) || '; '; end if;
  end loop;
  return coalesce(nullif(v_out, ''), '<none>');
end $f$;
create function tests.g099(p_who text, p_version text, p_granted boolean default true) returns text language sql as $f$
  select format('select tests.authenticate_as_adult(%L); select app.record_consent(tests.installation(%L), %L, %L); select tests.become_owner()', p_who, p_who, p_granted, p_version) $f$;
create function tests.ph099(p_who text, p_version text, p_granted boolean default true) returns text language sql as $f$
  select format('select tests.authenticate_as_adult(%L); select app.record_consent_for(tests.installation(%L), ''staff_notices''::app.consent_purpose, %L, %L); select tests.become_owner()', p_who, p_who, p_granted, p_version) $f$;
create function tests.pa099(p_who text, p_version text) returns text language sql as $f$
  select format('select tests.authenticate_as_adult(%L); select app.record_consent_for(tests.installation(%L), ''admin_notices''::app.consent_purpose, true, %L); select tests.become_owner()', p_who, p_who, p_version) $f$;
create function tests.add099() returns text language sql as $f$ select $s$select tests.add_staff('Chargers', 'hal', 'alice', 'coach', tests.tm('Navy'), 'assistant')$s$ $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.chat_post$$) || '/' || tests.nposts099('alice') || '/' || tests.nposts099('alice', 'Gold') || '/' || tests.nposts099('hal'), '9/6/1/6',
  'premise: 9 posts; alice reads the 6 of Navy and the 1 of Gold, hal the 6 of Navy');

-- ---------------------------------------------------------------------------------------------------------
-- 2. result types of Columns P: no removed_by, no history, nothing about reporters (data-model §3.5; FR-011)
-- ---------------------------------------------------------------------------------------------------------
-- Columns P in order of the data model (types: seq and rev are text, the local time is HH24:MI text, the date is a date). The three post reads return P, with their extras.
select is(tests.cols099('app.chat_post(uuid, timestamptz)', true),
  tests.srt('post_id uuid', 'seq text', 'rev text', 'version integer', 'sender_adult_id uuid', 'sender_name text', 'sender_place app.chat_place', 'sender_tag text', 'created_at timestamp with time zone',
            'local_date date', 'local_time text', 'body text', 'removed boolean', 'edited boolean', 'quote_post_id uuid', 'quote_seq text', 'quote_sender_name text', 'quote_body text', 'quote_removed boolean',
            'mentions jsonb', 'reactions jsonb', 'editable_until timestamp with time zone', 'can_edit boolean', 'can_remove boolean', 'can_report boolean', 'can_react boolean', 'reported_by_me boolean'),
  '[data-model §3.5, FR-011] app.chat_post returns exactly Columns P with these types, and none of removed_by, history, notes or reporters');
select is(tests.cols099('app.chat_posts(uuid, bigint, bigint, uuid, text, integer, timestamptz)'),
  tests.srt('post_id', 'seq', 'rev', 'version', 'sender_adult_id', 'sender_name', 'sender_place', 'sender_tag', 'created_at', 'local_date', 'local_time', 'body', 'removed', 'edited', 'quote_post_id', 'quote_seq',
            'quote_sender_name', 'quote_body', 'quote_removed', 'mentions', 'reactions', 'editable_until', 'can_edit', 'can_remove', 'can_report', 'can_react', 'reported_by_me', 'more_before', 'more_after'),
  '[data-model §3.5] app.chat_posts: Columns P plus more_before and more_after');
select is(tests.cols099('app.chat_changes(uuid, bigint, integer, timestamptz)'),
  tests.srt('post_id', 'seq', 'rev', 'version', 'sender_adult_id', 'sender_name', 'sender_place', 'sender_tag', 'created_at', 'local_date', 'local_time', 'body', 'removed', 'edited', 'quote_post_id', 'quote_seq',
            'quote_sender_name', 'quote_body', 'quote_removed', 'mentions', 'reactions', 'editable_until', 'can_edit', 'can_remove', 'can_report', 'can_react', 'reported_by_me', 'max_rev', 'more'),
  '[data-model §3.5] app.chat_changes: Columns P plus max_rev and more');
select is(tests.qrows($$select c from unnest(string_to_array(regexp_replace(pg_get_function_result('app.chat_changes(uuid, bigint, integer, timestamptz)'::regprocedure) || ', ' || pg_get_function_result('app.chat_posts(uuid, bigint, bigint, uuid, text, integer, timestamptz)'::regprocedure)
                        || ', ' || pg_get_function_result('app.chat_post(uuid, timestamptz)'::regprocedure), '(^|, )TABLE\(', ', ', 'g'), ', ')) c
                      where c ~ '(removed_by|history|reporter|note|earlier|viewer)'$$), '<none>',
  '[data-model §3.5 "Never returned", FR-011] no result column of the three post reads names the remover, history, a reporter, a note or presence');
select is(tests.cols099('app.my_chat_badge()'), tests.srt('show_tab', 'unread', 'mention'), '[data-model §3.5] my_chat_badge: show_tab, unread, mention');
select is(tests.cols099('app.my_chat_rooms(timestamptz)'),
  tests.srt('team_id', 'team_name', 'season_name', 'org_name', 'archived', 'muted', 'needs_check', 'today', 'unread', 'mention', 'last_at', 'last_local_date', 'last_local_time', 'last_sender_name', 'last_removed', 'last_preview'),
  '[data-model §3.5] my_chat_rooms: the columns of ChatRoomRow');
select is(tests.cols099('app.chat_room_header(uuid, timestamptz)'),
  tests.srt('team_name', 'team_archived', 'season_id', 'season_name', 'season_archived', 'org_id', 'org_name', 'today', 'access', 'my_place', 'my_tag', 'can_post', 'can_moderate', 'can_mute', 'muted', 'admin_posted',
            'first_unread_seq', 'last_at', 'last_local_date', 'last_local_time', 'family_count'),
  '[data-model §3.5] chat_room_header: the columns of ChatRoomHeader');
select is(tests.cols099('app.chat_room_people(uuid)'), tests.srt('adult_id', 'name', 'place', 'tag', 'grp'), '[data-model §3.5] chat_room_people: adult_id, name, place, tag, grp');
select is(tests.cols099('app.chat_post_reactors(uuid)'), tests.srt('emoji', 'adult_id', 'name', 'place', 'tag'), '[data-model §3.5] chat_post_reactors: emoji, adult_id, name, place, tag');
select is(tests.cols099('app.chat_report_detail(uuid, uuid, timestamptz)'),
  tests.srt('report_id', 'version', 'created_at', 'local_date', 'local_time', 'note', 'reporter_name', 'reporter_place', 'reporter_tag', 'closed_at', 'closed_local_date', 'closed_local_time', 'closed_by_name', 'team_id', 'team_name',
            'season_name', 'archived', 'post_id', 'post_seq', 'sender_name', 'sender_place', 'sender_tag', 'post_created_at', 'post_local_date', 'post_local_time', 'removed', 'current_text', 'removed_text', 'earlier_texts', 'can_remove', 'can_close'),
  '[data-model §3.5] chat_report_detail: the columns of ChatReportDetail; the only read with earlier_texts and removed_text');

-- ---------------------------------------------------------------------------------------------------------
-- 3. unread from joining (gate Q6): posts before an adult joined a room never count
-- ---------------------------------------------------------------------------------------------------------
-- In the aged world (everyone joined 3 days ago) every post is after every join, so the counts are plain "posts by others, not removed, after my read point":
--   Navy: luis read through P1, so P2, P3, P5, P6 = 4 (P4 is removed); kendra through P3: P5, P6 = 2; alice through P5: P6 = 1; bob has no read point: P1, P2, P3, P5, P6 = 5.
--   hal is an admin who posted H1 (P6): his join is his first post, the same instant as every post here, so 0. Gold: ray 0 (his own post), ida (assistant) G1 = 1, alice G1 = 1. Wim: alice 1, bob 1, pia 0.
select is(tests.rb(tests.age099(), $$tests.row099('luis', 'Navy') || ' ' || tests.row099('kendra', 'Navy') || ' ' || tests.row099('alice', 'Navy') || ' ' || tests.row099('bob', 'Navy') || ' ' || tests.row099('hal', 'Navy')$$),
  '4/true/true/false 2/false/false/false 1/false/false/false 5/false/false/false 0/false/false/false',
  '[US1-1, US1-2, FR-015] unread per room from the read point: luis 4 (muted, mentioned in P3), kendra 2, alice 1, bob 5, hal 0 (an admin counts from his first post)');
select is(tests.rb(tests.age099(), $$tests.row099('ida', 'Gold') || ' ' || tests.row099('alice', 'Gold') || ' ' || tests.row099('ray', 'Gold') || ' ' || tests.row099('alice', 'Wim') || ' ' || tests.row099('pia', 'Wim')$$),
  '1/false/false/false 1/false/false/false 0/false/false/false 1/false/false/false 0/false/false/false', '[US1-2] Gold: ida and alice 1, ray 0; Wim: alice 1, pia 0');
select is(tests.rb(tests.age099(), $$tests.badge099('alice') || ' ' || tests.badge099('bob') || ' ' || tests.badge099('kendra') || ' ' || tests.badge099('ida') || ' ' || tests.badge099('hal') || ' ' || tests.badge099('gus')$$),
  '3/false/true 6/false/true 2/false/true 1/false/true 0/false/true 0/false/false',
  '[US1-1] the badge adds the rooms: alice 1+1+1 = 3, bob 5+1 = 6, kendra 2, ida 1 (Gold), hal 0 with the tab shown (an admin with a room), gus 0 and no tab');
select is(tests.rb(tests.age099(), $$tests.badge099('luis')$$), '1/true/true',
  '[US1-10, FR-018] luis muted Navy: its 4 unread posts do not count, but the one that mentions him does (P3): badge 1, mention true');
select is(tests.rb(tests.age099(), $$tests.fu099('luis') || ' ' || tests.fu099('kendra') || ' ' || tests.fu099('alice') || ' ' || tests.fu099('bob') || ' ' || tests.fu099('hal')$$), '2 5 6 1 -',
  '[US1-5, data-model §3.5] first_unread_seq is the first post by someone else, not removed, after the read point: luis P2, kendra P5, alice P6, bob P1 (no read point), hal none');
-- a child put on Navy after the posts: a guardian added later (olga), counted from her own start
select is(tests.rb(tests.age099() || '; select tests.add_guardian(''C1'', ''alice'', ''olga'', ''grandparent'')', $$tests.row099('olga', 'Navy') || ' ' || tests.fu099('olga') || ' ' || tests.nposts099('olga')$$), '0/false/false/false - 6',
  '[FR-015, gate Q6, R14] olga became a guardian of C1 after the six posts: 0 unread, no "New messages" divider, yet all six posts are readable');
select is(tests.rb(tests.age099() || '; select tests.add_guardian(''C1'', ''alice'', ''olga'', ''grandparent'')' || '; select tests.chat_later(tests.chat_send(''luis'', ''Navy'', ''After olga''))',
                   $$tests.row099('olga', 'Navy') || ' ' || tests.fu099('olga') || ' ' || tests.row099('alice', 'Navy')$$), '1/false/false/false 7 2/false/false/false',
  '[gate Q6] a post sent after olga joined counts for her (1) and is her first unread (P7); alice, who joined earlier, has it on top of P6 (2)');
select is(tests.rb(tests.age099() || '; select tests.add_guardian(''C1'', ''alice'', ''olga'', ''grandparent'')', $$tests.row099('alice', 'Navy') || ' ' || tests.row099('bob', 'Navy')$$), '1/false/false/false 5/false/false/false',
  '[gate Q6] a second guardian added later changes nobody else''s count');
-- moved away and back: only posts after the return (R14)
create function tests.moveback099() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal');
            select app.set_registration_team(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), tests.reg_version(tests.uid('reg:C1:Chargers:2')), tests.chat_team('Gold'));
            select app.set_registration_team(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), tests.reg_version(tests.uid('reg:C1:Chargers:2')), tests.chat_team('Navy'));
            select tests.become_owner()$s$ $f$;
select is(tests.rb(tests.age099() || '; ' || tests.moveback099(), $$tests.row099('bob', 'Navy') || ' ' || tests.fu099('bob') || ' ' || tests.nposts099('bob')$$), '0/false/false/false - 6',
  '[R14, gate Q6] C1 moved to Gold and back to Navy: bob''s Navy path is new, so 0 unread and no divider, with all six posts still readable');
select is(tests.rb(tests.age099() || '; ' || tests.moveback099() || '; select tests.chat_later(tests.chat_send(''luis'', ''Navy'', ''After return''))', $$tests.row099('bob', 'Navy') || ' ' || tests.fu099('bob') || ' ' || tests.row099('alice', 'Navy')$$),
  '1/false/false/false 7 1/false/false/false', '[R14] only the post after the return counts: bob 1 (first unread P7). alice''s Navy path is C1 too, so hers is new as well: 1, not 2');
-- a coach assigned later: counted from the assignment
select is(tests.rb(tests.age099() || $s$; select tests.authenticate_as_adult('hal'); select app.assign_staff(tests.org_id('Chargers'), tests.uid('t099:priya'), tests.chat_team('Navy'), tests.uid('priya'), 'coach', 'assistant'); select tests.become_owner()$s$,
                   $$tests.row099('priya', 'Navy') || ' ' || tests.fu099('priya') || ' ' || tests.nposts099('priya')$$), '0/false/false/false - 6',
  '[R14, gate Q6] a coach assigned to Navy later (priya): 0 unread and all six posts readable');
select is(tests.rb(tests.age099() || $s$; select tests.authenticate_as_adult('hal'); select app.assign_staff(tests.org_id('Chargers'), tests.uid('t099:priya'), tests.chat_team('Navy'), tests.uid('priya'), 'coach', 'assistant'); select tests.become_owner();
                     select tests.chat_later(tests.chat_send('luis', 'Navy', 'After priya'))$s$, $$tests.row099('priya', 'Navy') || ' ' || tests.fu099('priya')$$), '1/false/false/false 7', '[gate Q6] and the post after her assignment counts for her');
-- an admin counts from the first post
select is(tests.rb(tests.age099() || '; select tests.chat_later(tests.chat_send(''luis'', ''Navy'', ''After hal''))', $$tests.row099('hal', 'Navy') || ' ' || tests.fu099('hal') || ' ' || tests.fu099('ida')$$), '1/false/false/false 7 -',
  '[FR-003, gate Q6] hal posted P6, so only P7 counts for him; ida, an admin who has not posted in Navy, has no unread and no divider');
select is(tests.rb(tests.age099() || '; select tests.chat_later(tests.chat_send(''luis'', ''Navy'', ''After hal''))', $$tests.nposts099('ida') || ' ' || tests.q_as('ida', 'select count(*) from app.my_chat_rooms(now()) where team_id = tests.chat_team(''Navy'')')$$), '7 0',
  '[FR-003, US4-1] ida reads all seven posts but Navy is not in her rooms list (she has not posted there)');
-- read marks
select is(tests.rb(tests.age099() || $s$; select tests.authenticate_as_adult('bob'); select app.mark_chat_read(tests.chat_team('Navy'), tests.chat_seq(tests.chat_post('Navy', 6))); select tests.become_owner()$s$, $$tests.row099('bob', 'Navy') || ' ' || tests.fu099('bob')$$),
  '0/false/false/false -', '[FR-015] marking read through the last post clears the unread and the divider');
select is(tests.rb(tests.age099() || $s$; select tests.authenticate_as_adult('bob'); select app.mark_chat_read(tests.chat_team('Navy'), tests.chat_seq(tests.chat_post('Navy', 3))); select tests.become_owner()$s$, $$tests.row099('bob', 'Navy') || ' ' || tests.fu099('bob')$$),
  '2/false/false/false 5', '[FR-015] through P3: P5 and P6 are left (P4 is removed); the divider moves to P5');
select is(tests.rb(tests.age099(), $$tests.row099('luis', 'Navy27') || ' ' || tests.row099('luis', 'Navy')$$), '0/false/false/false 4/true/true/false', '[US1-2] a room with no post has unread 0; luis''s Navy row says muted');
-- the unread floor (internal)
select is(tests.q($$select app.chat_unread_floor(tests.chat_team('Gold'), 0::bigint, null::timestamptz)$$), tests.q($$select max(seq)::text from app.chat_post where team_id = tests.chat_team('Gold')$$),
  '[analyze fix, data-model §3.1] chat_unread_floor with no join time (an admin who has not posted) is the room''s current max seq: nothing counts as unread');
select is(tests.q($$select app.chat_unread_floor(tests.chat_team('Navy27'), 0::bigint, null::timestamptz)$$), '0', '[data-model §3.1] and 0 for a room with no post');
select is(tests.q($$select app.chat_unread_floor(tests.chat_team('Navy'), 0::bigint, now() - interval '1 day') = (min(seq) - 1) from app.chat_post where team_id = tests.chat_team('Navy')$$), 'true',
  '[gate Q6] joined before every post: the floor is just below the first post (0 or the read point)');
select is(tests.q($$select app.chat_unread_floor(tests.chat_team('Navy'), 0::bigint, now()) = max(seq) from app.chat_post where team_id = tests.chat_team('Navy')$$), 'true',
  '[gate Q6] joined at the instant of every post (not "after" it): the floor is the room''s max seq, so nothing is unread');
select is(tests.q($$select app.chat_unread_floor(tests.chat_team('Navy'), tests.chat_seq(tests.chat_post('Navy', 3)), now() - interval '1 day') = tests.chat_seq(tests.chat_post('Navy', 3)) from app.chat_post limit 1$$), 'true',
  '[gate Q6] the read point wins when it is later than the join (greatest)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. the rooms list and the badge (order, cap, mute, archived)
-- ---------------------------------------------------------------------------------------------------------
-- alice's three rooms ordered by the last post, newest first: Wim, Gold, Navy; luis: Navy then Navy27 (no post last)
select is(tests.rb($$select tests.chat_later(tests.chat_post('Navy', 6), interval '1 minute'); select tests.chat_later(tests.chat_post('Gold', 1), interval '2 minutes'); select tests.chat_later(tests.chat_post('Wim', 1), interval '3 minutes')$$,
                   $$tests.q_as('alice', 'select string_agg(team_name, '','') from app.my_chat_rooms(now())')$$), '3rd–4th Wim,3rd–4th Gold,3rd–4th Navy',
  '[US1-2] the rooms list is the most recent post first (Wim at +3 min, Gold +2, Navy +1)');
select is(tests.rb($$select tests.chat_later(tests.chat_post('Navy', 6), interval '1 minute')$$, $$tests.q_as('luis', 'select string_agg(team_name || ''/'' || season_name, '','') from app.my_chat_rooms(now())')$$), '3rd–4th Navy/Reg Fall,3rd–4th Navy/Fall 2027',
  '[US1-2] a room with no post comes last');
select is(tests.rb($$select tests.chat_send('luis', 'Navy27', 'Archived hello'); select tests.authenticate_as_adult('hal'); select app.archive_team(tests.org_id('Chargers'), tests.chat_team('Navy27'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy')); select tests.become_owner();
                     select tests.chat_later(tests.chat_post('Navy27', 1), interval '5 minutes')$$,
                   $$tests.q_as('luis', 'select string_agg(team_name || ''/'' || season_name || '':'' || archived::text, '','') from app.my_chat_rooms(now())')$$), '3rd–4th Navy/Reg Fall:false,3rd–4th Navy/Fall 2027:true',
  '[US5-5, data-model §3.5] an archived room is listed after the active ones even when its last post is newer (archived first sort key), with archived = true');
select is(tests.rb($$select tests.chat_send('luis', 'Navy27', 'Archived hello'); select tests.authenticate_as_adult('hal'); select app.archive_team(tests.org_id('Chargers'), tests.chat_team('Navy27'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy')); select tests.become_owner()$$,
                   $$tests.q_as('luis', 'select (access || ''/'' || can_post::text) from app.chat_room_header(tests.chat_team(''Navy27''))') || ' ' || tests.nposts099('luis', 'Navy27')$$), 'member/false 1',
  '[US5-5, FR-020] an archived room is still readable by its members (1 post) and the header says they cannot post');
select is(tests.rb(tests.age099() || '; ' || tests.bulk099(), $$tests.row099('alice', 'Gold') || ' ' || tests.badge099('alice')$$), '100/false/false/false 100/false/true',
  '[R25, US1-1] the unread of a room is capped at 100 (alice has 121 unread in Gold), and so is the badge (100 + Navy 1 + Wim 1, capped to 100: "99+")');
select is(tests.rb(tests.age099() || '; ' || tests.bulk099(), $$tests.badge099('ray')$$), '0/false/true', '[FR-015] the sender of the 121 posts has none unread');
select is(tests.rb(tests.age099() || '; ' || tests.arch_season099(), $$tests.badge099('alice') || ' ' || tests.row099('alice', 'Navy') || ' ' || tests.row099('alice', 'Wim')$$), '1/false/true 1/false/false/true 1/false/false/false',
  '[analyze fix, data-model §3.5] archived rooms never count in the badge (alice: Navy and Gold are archived, only Wim counts: 1) while the archived row still shows its own count (Navy 1, archived true)');
select is(tests.rb(tests.age099() || '; ' || tests.arch_season099(), $$tests.badge099('luis')$$), '0/false/true',
  '[analyze fix] an unread mention in an ARCHIVED muted room does not count either: luis''s badge is 0 and mention false');
select is(tests.rb(tests.age099(), $$tests.badge099('jon') || ' ' || tests.badge099('hal_nocheck') || ' ' || tests.badge099('kim') || ' ' || tests.badge099('priya') || ' ' || tests.badge099('dana')$$), '0/false/true 0/false/true 0/false/false 0/false/true 0/false/true',
  '[US1-1, analyze fix] show_tab: jon, an admin with no room and no fresh check, still gets the tab (he holds team_chats.read); hal on an unchecked session too; a removed admin (kim) does not; priya, a coach with an empty room, does; dana (member and admin) does');
select is(tests.q_as('jon', $$select count(*) from app.my_chat_rooms(now())$$) || '/' || tests.q_as('ida', $$select count(*) from app.my_chat_rooms(now())$$), '0/2',
  '[US1-1, FR-003] an admin with no room has an empty list: jon 0 rooms (and an empty-state sentence in the app); ida 2 (Gold, K-2nd Navy) and not every room of the org');
select is(tests.q_as('alice', $$select count(*) from app.my_chat_rooms(now()) where last_preview is not null$$) || '/' || tests.q_as('alice', $$select last_preview from app.my_chat_rooms(now()) where team_id = tests.chat_team('Navy')$$)
          || '/' || tests.q_as('alice', $$select last_removed::text from app.my_chat_rooms(now()) where team_id = tests.chat_team('Navy')$$), '3/Welcome, families. Please keep the chat friendly./false',
  '[data-model §3.5] last_preview is the first 80 characters of the newest post''s first line (H1) and null when removed');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_chat_post(tests.chat_post('Navy', 6), null); select tests.become_owner()$$,
                   $$tests.q_as('alice', 'select coalesce(last_preview, ''null'') || ''/'' || last_removed::text || ''/'' || last_sender_name from app.my_chat_rooms(now()) where team_id = tests.chat_team(''Navy'')')$$), 'null/true/Hal Hill',
  '[US1-2, FR-009] when the newest post is removed the row says removed with no preview');
select is(tests.rb($$select tests.chat_send('luis', 'Navy', E'First line stays\nsecond line goes'); select tests.chat_later(tests.chat_id('Navy', 'luis', E'First line stays\nsecond line goes'), interval '1 minute');
                     select tests.chat_send('luis', 'Navy', repeat('x', 200)); select tests.chat_later(tests.chat_id('Navy', 'luis', repeat('x', 200)), interval '2 minutes')$$,
                   $$tests.q_as('alice', 'select char_length(last_preview) from app.my_chat_rooms(now()) where team_id = tests.chat_team(''Navy'')')$$), '80',
  '[data-model §3.5] a preview is at most 80 characters');
select is(tests.rb($$select tests.chat_send('luis', 'Navy', E'First line stays\nsecond line goes'); select tests.chat_later(tests.chat_id('Navy', 'luis', E'First line stays\nsecond line goes'), interval '1 minute')$$,
                   $$tests.q_as('alice', 'select last_preview from app.my_chat_rooms(now()) where team_id = tests.chat_team(''Navy'')')$$), 'First line stays', '[data-model §3.5] and only its first line');

-- ---------------------------------------------------------------------------------------------------------
-- 5. a post as the caller sees it (removed, quote, mentions, reactions)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('alice', $$select (body is null)::text || '/' || removed::text || '/' || reactions::text || '/' || can_edit::text || '/' || can_report::text from app.chat_post(tests.chat_post('Navy', 4))$$), 'true/true/[]/false/false',
  '[FR-009, US2-5] a removed post hides its text and reactions and can be neither edited nor reported (alice''s own removed post)');
select is(tests.rb($$select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_post('Navy', 1), null); select tests.become_owner()$$,
                   $$tests.q_as('bob', 'select quote_removed::text || ''/'' || coalesce(quote_body, ''null'') || ''/'' || quote_sender_name from app.chat_post(tests.chat_post(''Navy'', 2))')$$), 'true/null/Luis Ortega',
  '[US2-2, spec Edge Cases] a reply to a removed post shows "Message removed" for the quote: quote_removed, no quote text, the quoted sender''s name');
select is(tests.rb($$select tests.authenticate_as_adult('luis'); select app.edit_chat_post(tests.chat_post('Navy', 1), 1, 'Moved to Field 5', '{}'::uuid[]); select tests.become_owner()$$,
                   $$tests.q_as('bob', 'select quote_removed::text || ''/'' || quote_body || ''/'' || (quote_seq = tests.chat_seq(tests.chat_post(''Navy'', 1))::text)::text from app.chat_post(tests.chat_post(''Navy'', 2))')$$), 'false/Moved to Field 5/true',
  '[US2-2] a reply quotes the CURRENT text of an edited post, with the quoted post''s seq (so the app can jump to it)');
select is(tests.q_as('bob', $$select m ->> 'snapshot' || '/' || (m ->> 'inRoom') || '/' || (m ->> 'name') || '/' || (select string_agg(k, ',' order by k) from jsonb_object_keys(m) k) from app.chat_post(tests.chat_post('Navy', 3)) p, jsonb_array_elements(p.mentions) m$$),
  'Luis Ortega/true/Luis Ortega/adultId,inRoom,name,snapshot', '[FR-013, data-model §3.5] a mention carries adultId, the live name, the typed snapshot and inRoom (true while the person can still read the room)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.unassign_staff(tests.org_id('Chargers'), tests.assignment_id('luis', 'Chargers', 'Reg Fall', '3rd–4th Navy'), tests.assignment_version('luis', 'Chargers', 'Reg Fall', '3rd–4th Navy')); select tests.become_owner()$$,
                   $$tests.q_as('bob', 'select (m ->> ''inRoom'') || ''/'' || (m ->> ''snapshot'') from app.chat_post(tests.chat_post(''Navy'', 3)) p, jsonb_array_elements(p.mentions) m')$$), 'false/Luis Ortega',
  '[spec Edge Cases, FR-013] luis is taken off the team: his old mention shows inRoom false (plain text in the app) and keeps its snapshot');
select is(tests.rb($$select tests.authenticate_as_adult('luis'); select app.edit_chat_post(tests.chat_post('Navy', 1), 1, 'Moved to Field 5', '{}'::uuid[]); select tests.become_owner()$$,
                   $$tests.q_as('bob', 'select sender_name || ''/'' || sender_place::text || ''/'' || coalesce(sender_tag, ''-'') || ''/'' || edited::text || ''/'' || version::text from app.chat_post(tests.chat_post(''Navy'', 1))')$$), 'Luis Ortega/team_staff/Head coach/true/2',
  '[FR-023] sender name (live), place and the tag fixed at send, edited and version');
select is(tests.q_as('hal', $$select local_date::text || '/' || local_time from app.chat_post(tests.chat_post('Navy', 1))$$),
  tests.q($$select ((created_at at time zone app.org_time_zone(organization_id))::date)::text || '/' || to_char(created_at at time zone app.org_time_zone(organization_id), 'HH24:MI') from app.chat_post where id = tests.chat_post('Navy', 1)$$),
  '[R23, ADR 0013] local_date and local_time are the post''s instant in the org''s time zone, HH24:MI');
select is(tests.q_as('luis', $$select can_edit::text || '/' || can_remove::text || '/' || can_report::text || '/' || can_react::text from app.chat_post(tests.chat_post('Navy', 1))$$), 'true/true/false/true',
  '[data-model §3.5] luis on his own post: edit, remove, react, not report (own post)');
select is(tests.q_as('luis', $$select can_edit::text || '/' || can_remove::text || '/' || can_report::text || '/' || can_react::text from app.chat_post(tests.chat_post('Navy', 5))$$), 'false/true/true/true',
  '[US2-5, data-model §3.5] luis on alice''s post: no edit, remove (head coach), report, react');
select is(tests.q_as('kendra', $$select can_edit::text || '/' || can_remove::text || '/' || can_report::text || '/' || can_react::text from app.chat_post(tests.chat_post('Navy', 5))$$), 'false/false/true/true',
  '[US2-6] the assistant on alice''s post: no edit, no remove, report, react');
select is(tests.q_as('hal', $$select can_edit::text || '/' || can_remove::text || '/' || can_report::text || '/' || can_react::text from app.chat_post(tests.chat_post('Navy', 5))$$), 'false/true/true/true',
  '[US4-3] an admin on a post of the room: remove, report and react, not edit');
select is(tests.q_as('bob', $$select reported_by_me::text || '/' || can_report::text from app.chat_post(tests.chat_post('Navy', 3))$$) || ' ' || tests.q_as('alice', $$select reported_by_me::text || '/' || can_report::text from app.chat_post(tests.chat_post('Navy', 3))$$),
  'true/false false/true', '[US6-2] the post bob reported: reported_by_me true and report no longer offered to him; alice can');
select is(tests.rb(tests.arch_season099(), $$tests.q_as('alice', 'select can_edit::text || ''/'' || can_remove::text || ''/'' || can_report::text || ''/'' || can_react::text from app.chat_post(tests.chat_post(''Navy'', 6))') || ' ' || tests.q_as('luis', 'select can_remove::text || ''/'' || can_react::text from app.chat_post(tests.chat_post(''Navy'', 6))')$$),
  'false/false/true/false false/false', '[FR-020, data-model §3.5] in an archived room everything but report is false, even for the head coach (alice reads the admin''s post: report only)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. paging: before, after, around, unread, with more_before and more_after (Gold, 121 posts)
-- ---------------------------------------------------------------------------------------------------------
-- Gold holds G1 and 120 more by ray: 121 posts, the n-th by seq is tests.chat_post('Gold', n). Each result 'count:more_before:more_after:first index:last index'.
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, null, null, '''latest''', null)$$), '50:true:false:72:121', '[R25, data-model §3.5] latest: the newest 50 posts (a page is 50 by default), oldest first, more_before true');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, null, null, '''latest''', '500') || ' ' || tests.pg099('ray', null, null, null, '''latest''', '100') || ' ' || tests.pg099('ray', null, null, null, '''latest''', '7')$$), '100:true:false:22:121 100:true:false:22:121 7:true:false:115:121',
  '[R25] the limit is least(limit, 100): 500 gives 100, 7 gives 7');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', tests.gs099(71), null, null, null, null)$$), '50:true:true:21:70', '[data-model §3.5] before post 71: the 50 posts just older (21..70), oldest first; both more_* true');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', tests.gs099(10), null, null, null, null)$$), '9:false:true:1:9', '[data-model §3.5] before post 10: posts 1..9, more_before false at the room''s first post');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, tests.gs099(100), null, null, null)$$), '21:true:false:101:121', '[data-model §3.5] after post 100: 101..121, more_after false at the newest');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, tests.gs099(10), null, null, '5')$$), '5:true:true:11:15', '[data-model §3.5] after post 10, limit 5: 11..15 with more on both sides');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, null, tests.gp099(60), null, null)$$), '51:true:true:35:85', '[data-model §3.5, R25] around post 60: 25 before, the post, 25 after (35..85)');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, null, tests.gp099(1), null, null) || ' ' || tests.pg099('ray', null, null, tests.gp099(121), null, null)$$), '26:false:true:1:26 26:true:false:96:121',
  '[data-model §3.5] around the first post: nothing before it; around the newest: nothing after');
select is(tests.rb(tests.bulk099(), $$tests.q_as('ray', format('select count(*) from app.chat_posts(tests.chat_team(''Gold''), null::bigint, null::bigint, %L::uuid, null::text, null::int, now())', tests.chat_post('Navy', 1)))$$), 'ERROR:SM009',
  '[data-model §3.5] around a post that is not in the room is SM009 (around:invalid)');
select is(tests.rb(tests.age099() || '; ' || tests.bulk099(), $$tests.pg099('alice', null, null, null, '''unread''', null)$$), '50:false:true:1:50',
  '[US1-5] anchor unread with nothing read in Gold: the first unread post is the first post, nothing before it, then up to a page (1..50)');
select is(tests.rb(tests.age099() || '; ' || tests.bulk099() || $s$; select tests.authenticate_as_adult('alice'); select app.mark_chat_read(tests.chat_team('Gold'), tests.chat_seq(tests.chat_post('Gold', 100))); select tests.become_owner()$s$, $$tests.pg099('alice', null, null, null, '''unread''', null)$$),
  '46:true:false:76:121', '[US1-5] after reading through post 100 the first unread is 101: 25 before it (76..100) and 21 from it (101..121)');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, null, null, '''unread''', null)$$), '50:true:false:72:121', '[US1-5] anchor unread when nothing is unread falls back to the latest page (ray wrote them all)');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', null, null, null, null, null)$$), 'ERROR:SM009', '[data-model §3.5] none of before, after, around, anchor is SM009 (exactly one is required of the SQL function; the API defaults the anchor to unread)');
select is(tests.rb(tests.bulk099(), $$tests.pg099('ray', tests.gs099(5), tests.gs099(3), null, null, null)$$), 'ERROR:SM009', '[data-model §3.5] two of them are SM009');
select is(tests.rb('select 1', $$tests.pg099('ray', null, null, null, '''middle''', null)$$), 'ERROR:SM009', '[data-model §3.5] an anchor other than unread and latest is SM009');

-- ---------------------------------------------------------------------------------------------------------
-- 7. /changes by rev (R11)
-- ---------------------------------------------------------------------------------------------------------
create function tests.chg099(p_who text, p_since text, p_limit text default '200') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce(string_agg(tests.chat_idx(post_id)::text, ',' order by rev::bigint), '<none>') || '|' || coalesce(bool_or(more)::text, '-') from app.chat_changes(tests.chat_team('Navy'), %s, %s, now())$q$, p_since, p_limit)) $f$;
select is(tests.chg099('alice', '0::bigint'), '2,1,3,5,6,4|false', '[R11] since 0: every post of the room (the removed and the edited ones too), ordered by rev (test fix: the reactions on P1 and the removal of P4 bumped their revs after the later posts, so the order is by rev, not by seq): the first read after opening');
select is(tests.chg099('alice', '0::bigint', '3'), '2,1,3|true', '[R11, R25] a limit caps the page and says there is more');
select is(tests.chg099('alice', '987654321::bigint'), '<none>|-', '[R11] since a rev in the future: nothing');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.set_chat_reaction(tests.chat_post('Navy', 6), 'pray'::app.chat_emoji, true); select tests.authenticate_as_adult('alice'); select app.edit_chat_post(tests.chat_post('Navy', 5), 2, 'Practice is at 6 on Thursday', '{}'::uuid[]);
                     select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_post('Navy', 2), null); select tests.chat_send('luis', 'Navy', 'A brand new post'); select tests.become_owner()$$,
                   $$tests.chg099('alice', (select max(rev) from app.chat_post where team_id = tests.chat_team('Navy') and id not in (tests.chat_post('Navy', 6), tests.chat_post('Navy', 5), tests.chat_post('Navy', 2), tests.chat_id('Navy', 'luis', 'A brand new post')))::text || '::bigint')$$),
  '6,5,2,7|false', '[FR-012, US2-3, R11] after a reaction (P6), an edit (P5), a removal (P2) and a new post (P7), asking since the highest rev of the untouched posts returns exactly those four, in the order they changed');
select is(tests.rb($$select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_post('Navy', 2), null); select tests.become_owner()$$,
                   $$tests.q_as('alice', 'select (body is null)::text || ''/'' || removed::text || ''/'' || reactions::text from app.chat_changes(tests.chat_team(''Navy''), 0::bigint, 200, now()) where post_id = tests.chat_post(''Navy'', 2)')$$), 'true/true/[]',
  '[FR-009, R11] a removed post comes back through changes without its text and reactions (replace by id)');
select is(tests.q_as('alice', $$select count(distinct max_rev) || '/' || max(max_rev::bigint) from app.chat_changes(tests.chat_team('Navy'), 0::bigint, 200, now())$$), '1/' || tests.q($$select max(p.rev) from app.chat_post p where p.team_id = tests.chat_team('Navy')$$),
  '[R11] max_rev is the room''s current highest rev (the next "since"), the same on every row');
select is(tests.q_as('gus', $$select count(*) from app.chat_changes(tests.chat_team('Navy'), 0::bigint, 200, now())$$), '0', '[SC-003] an outsider''s changes read is empty');
select is(tests.q_as('alice', $$select count(distinct max_rev) || '/' || bool_and(more)::text || '/' || max(max_rev::bigint) || '/' || max(rev::bigint) from app.chat_changes(tests.chat_team('Navy'), 0::bigint, 3, now())$$),
  '1/true/' || tests.q($$select (select p.rev from app.chat_post p where p.team_id = tests.chat_team('Navy') order by p.rev offset 2 limit 1)$$) || '/' || tests.q($$select (select p.rev from app.chat_post p where p.team_id = tests.chat_team('Navy') order by p.rev offset 2 limit 1)$$),
  '[R11, DB tester (a)] when more rows wait, max_rev is the last returned row''s rev, not the room''s highest: a client that follows it as the next since skips nothing');

-- ---------------------------------------------------------------------------------------------------------
-- 8. the report detail: the only read of earlier and removed text (FR-011, US6-4)
-- ---------------------------------------------------------------------------------------------------------
create function tests.rep099(p_who text, p_expr text) returns text language plpgsql as $f$
begin
  return tests.rb($s$select tests.authenticate_as_adult('bob'); select app.report_chat_post(tests.uid('r099'), tests.chat_post('Navy', 5), 'please look'); select tests.become_owner()$s$,
                  format($c$tests.q_as(%L, 'select %s from app.chat_report_detail(tests.org_id(''Chargers''), tests.uid(''r099''), now())')$c$, p_who, replace(p_expr, '''', '''''')));
end $f$;
select is(tests.rep099('hal', $e$(earlier_texts -> 0 ->> 'text') || '/' || jsonb_array_length(earlier_texts)::text || '/' || coalesce(removed_text, 'null') || '/' || coalesce(current_text, 'null') || '/' || removed::text$e$),
  'Practice is at 5 on Thursday/1/null/Practice is at 5:30 on Thursday/false',
  '[FR-011, US6-4] a reported, edited post: the replaced text (oldest first) in earlier_texts, the current text, not removed');
select is(tests.rep099('hal', $e$(select string_agg(k, ',' order by k) from jsonb_object_keys(earlier_texts -> 0) k)$e$), 'localDate,localTime,text', '[contracts ChatReportDetail] each earlier text carries its date and time');
select is(tests.rep099('hal', $e$reporter_name || '/' || reporter_place::text || '/' || coalesce(reporter_tag, 'null') || '/' || note || '/' || post_seq || '/' || sender_name || '/' || sender_place::text || '/' || archived::text || '/' || team_name || '/' || season_name$e$),
  tests.q($$select 'Bob Brown/family/null/please look/' || tests.chat_seq(tests.chat_post('Navy', 5)) || '/Alice Adams/family/false/3rd–4th Navy/Reg Fall'$$),
  '[FR-030, data-model §3.5] the reporter (name, place, tag null for a family reporter), the note, the post''s seq and sender, the team and season');
select is(tests.rep099('hal', $e$can_remove::text || '/' || can_close::text || '/' || version::text || '/' || (closed_at is null)::text$e$), 'true/true/1/true', '[US6-5] an admin can remove (moderate) and close an open report on a live post');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.report_chat_post(tests.uid('r099'), tests.chat_post('Navy', 5), 'please look'); select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_post('Navy', 5), null); select tests.become_owner()$$,
                   $$tests.q_as('hal', 'select coalesce(removed_text, ''null'') || ''/'' || coalesce(current_text, ''null'') || ''/'' || removed::text || ''/'' || jsonb_array_length(earlier_texts)::text || ''/'' || can_remove::text from app.chat_report_detail(tests.org_id(''Chargers''), tests.uid(''r099''), now())')$$),
  'Practice is at 5:30 on Thursday/null/true/1/false', '[FR-011] after the head coach removes it: removed_text is the text as it was (the edited one), no current text, the earlier text still there, and nothing left to remove');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.close_chat_report(tests.org_id('Chargers'), tests.uid('seed012:report'), 1); select tests.become_owner()$$,
                   $$tests.q_as('ida', 'select (closed_at is not null)::text || ''/'' || closed_by_name || ''/'' || can_close::text || ''/'' || version::text from app.chat_report_detail(tests.org_id(''Chargers''), tests.uid(''seed012:report''), now())')$$), 'true/Hal Hill/false/2',
  '[US6-5] a closed report shows who closed it and cannot be closed again');
select is(tests.rep099('hal_stale', 'count(*)') || '/' || tests.rep099('alice', 'count(*)') || '/' || tests.rep099('luis', 'count(*)') || '/' || tests.rep099('dana', 'count(*)'), '0/0/0/0',
  '[FR-011, FR-030] zero rows for an admin without a fresh check, for the guardian who is not the reporter, the head coach, and another org''s admin');
select is(tests.rb($$select tests.chat_send('luis', 'Navy', 'x')$$, $$tests.q_as('hal', format('select count(*) from app.chat_report_detail(tests.org_id(''Chargers''), %L, now())', tests.chat_id('Navy', 'luis', 'x')))$$), '0',
  '[contracts] asking for a report that is a post id, or a report that does not exist, is zero rows (the API answers 410 for every zero-row case)');

-- ---------------------------------------------------------------------------------------------------------
-- 9. who is asked to consent on the Chat tab (R7, FR-017)
-- ---------------------------------------------------------------------------------------------------------
create function tests.ask099(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, format('select coalesce(string_agg(a::text, '',''), ''<none>'') from app.my_chat_consent_asks(tests.installation(%L)) a', p_who)) $f$;
select is(tests.cmp099('tests.ask099', 'alice=guardian_notices', 'bob=guardian_notices', 'dana=guardian_notices', 'luis=staff_notices', 'kendra=staff_notices', 'hal=admin_notices', 'pia=admin_notices', 'ida=staff_notices',
                       'gus=<none>', 'olga=<none>', 'rex=<none>', 'tom=<none>', 'carla=<none>', 'jon=<none>'), '<none>',
  '[R7, FR-017] per place: a family member is asked for guardian notices (alice and bob are on v1, dana too), a coach for staff notices (no consent at all), an admin who has posted for admin notices (hal, pia); ida, an admin who has not posted but coaches Gold, is asked for staff notices only; an outsider and an admin who never posted are asked nothing');
select is(tests.rb(tests.g099('alice', 'push.guardian_notices.v2'), $$tests.ask099('alice') || ' ' || tests.ask099('bob')$$), '<none> guardian_notices', '[R7] guardian v2 granted: not asked again; bob on v1 still is');
select is(tests.rb(tests.g099('alice', 'push.guardian_notices.v2', false), $$tests.ask099('alice')$$), '<none>', '[R7, FR-017] a recorded NO on the chat wording is an answer: not asked again (Account is the way back)');
select is(tests.rb(tests.g099('alice', 'push.guardian_notices.v1', false), $$tests.ask099('alice')$$), 'guardian_notices', '[R7] a no on the OLD wording is not an answer to the chat wording: asked');
select is(tests.rb(tests.ph099('luis', 'push.staff_notices.v3'), $$tests.ask099('luis')$$) || ' ' || tests.rb(tests.ph099('luis', 'push.staff_notices.invite.v3'), $$tests.ask099('luis')$$) || ' ' || tests.rb(tests.ph099('luis', 'push.staff_notices.v2'), $$tests.ask099('luis')$$)
          || ' ' || tests.rb(tests.ph099('luis', 'push.staff_notices.v3', false), $$tests.ask099('luis')$$), '<none> <none> staff_notices <none>',
  '[R7, plan Q3] staff: v3 and invite.v3 answer it; v2 (the schedule wording) does not; a no on v3 is an answer');
select is(tests.rb(tests.pa099('hal', 'push.admin_notices.v2'), $$tests.ask099('hal')$$) || ' ' || tests.rb(tests.pa099('hal', 'push.admin_notices.v1'), $$tests.ask099('hal')$$), '<none> admin_notices',
  '[R7] admin: v2 answers it, v1 does not');
select is(tests.rb(tests.add099(), $$tests.ask099('alice')$$), 'guardian_notices,staff_notices', '[R7, FR-023] alice, a parent and (now) an assistant coach of Navy, is asked for both, in the order guardian then staff');
select is(tests.q_as('alice', $$select count(*) from app.my_chat_consent_asks(tests.installation('bob'))$$), '1', '[R7] the answer is per installation: asked about another phone id, the latest consent for THAT installation decides (bob''s phone is on v1)');

-- ---------------------------------------------------------------------------------------------------------
-- 10. the post and the room for an admin without a fresh check (analyze fix)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal_stale', $$select (app.chat_post_room(tests.chat_post('Navy', 1)) = tests.chat_team('Navy'))::text$$) || '/' || tests.q_as('hal_stale', $$select count(*) from app.chat_post(tests.chat_post('Navy', 1))$$)
          || '/' || tests.q_as('hal_stale', $$select app.chat_room_access(tests.chat_team('Navy'))$$), 'true/0/needs_check',
  '[analyze fix, data-model §3.5] chat_post_room names the team for an admin without a fresh check (the push resolver then shows "confirm it is you"), though chat_post gives him no row');
select is(tests.q_as('alice', $$select count(*) from app.chat_post(tests.chat_post('Navy', 1))$$) || '/' || tests.q_as('gus', $$select count(*) from app.chat_post(tests.chat_post('Navy', 1))$$), '1/0',
  '[analyze fix] chat_post: one row for a member, zero for an outsider');
select is(tests.q_as('alice', $$select count(*) from app.chat_room_people(tests.chat_team('Navy')) where place = 'family'$$) || '/' || tests.q_as('alice', $$select family_count::text from app.chat_room_header(tests.chat_team('Navy'))$$), '2/2',
  '[FR-026, M2] the families of Navy are alice and bob: two people, and family_count says 2');
select is(tests.q_as('alice', $$select string_agg(name || ':' || place::text || ':' || coalesce(tag, '-'), ',' order by ord) from app.chat_room_people(tests.chat_team('Navy')) with ordinality t(adult_id, name, place, tag, grp, ord)$$),
  'Luis Ortega:team_staff:Head coach,Kendra Price:team_staff:Coach,Hal Hill:org_moderator:Admin,Alice Adams:family:-,Bob Brown:family:-', '[US3-1, FR-024] people ordered by group (coaches by position, head first; then admins who have posted; then families by name)');

-- ---------------------------------------------------------------------------------------------------------
-- 11. review fixes (migration 73): T106 needs_check rows say nothing, T117 chat_room_max_rev
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('hal', $$select (last_preview is not null)::text || '/' || (last_sender_name is not null)::text || '/' || needs_check::text from app.my_chat_rooms(now()) where team_id = tests.chat_team('Navy')$$), 'true/true/false',
  'control (T106): hal with a fresh check, whose Navy room is admin-only, sees the preview and the sender');
select is(tests.q_as('hal_stale', $$select coalesce(last_preview, '<null>') || '/' || coalesce(last_sender_name, '<null>') || '/' || needs_check::text || '/' || unread::text || '/' || mention::text from app.my_chat_rooms(now()) where team_id = tests.chat_team('Navy')$$),
  '<null>/<null>/true/0/false', '[T106, FR-003] an admin-only room read without a fresh check has no preview, no sender, no unread and no mention');
select is(tests.rb(tests.age099() || '; select tests.chat_later(tests.chat_send(''luis'', ''Navy'', ''After hal''))', $$tests.row099('hal', 'Navy') || ' ' || tests.row099('hal_stale', 'Navy') || ' ' || tests.badge099('hal') || ' ' || tests.badge099('hal_stale')$$),
  '1/false/false/false 0/false/false/false 1/false/true 0/false/true', '[T106] a new post counts for hal but not for hal_stale, in the room row and in the badge');
select is((tests.q_as('alice', $$select app.chat_room_max_rev(tests.chat_team('Navy'))::text$$) = tests.q($$select max(rev)::text from app.chat_post where team_id = tests.chat_team('Navy')$$))::text || '/'
          || tests.q_as('gus', $$select coalesce(app.chat_room_max_rev(tests.chat_team('Navy'))::text, '<null>')$$) || '/' || tests.q_as('hal_stale', $$select coalesce(app.chat_room_max_rev(tests.chat_team('Navy'))::text, '<null>')$$),
  'true/<null>/<null>', '[T117] chat_room_max_rev gives a member the room''s newest rev, and null to an outsider and to an admin without a fresh check');

select * from finish();
rollback;
