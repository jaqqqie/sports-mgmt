-- 097_commands_chat.sql  (012 T007, tests-first; FR-005..FR-013, FR-018, FR-020, FR-030, US2, US6, SC-001, SC-002, Principle IV; data-model §3.4 (each command's checks IN ITS ORDER), §8 row 097; quickstart step 8)
-- Every command of §3.4 through its public signature as the persona, one check per refusal in the order the data model lists them, and the success and no-op paths: send (replay, postId:taken,
-- place and tag, the archive checks, the text rule, quote, mentions, the sender's read point, admin_posted_at), edit (own post only, removed, version, archive, the 15 minute window at
-- 14:59 / 15:00 / 15:01 with created_at set by the owner under session_replication_role = replica, text, no-op), remove (own, head coach by position, admin, assistant and guardian SM001,
-- already removed is a no-op, archived rooms SM026/SM030 for every caller and never SM001, reportId), reactions (set semantics and rev), mark read, mute, report (once SM053, own post, removed
-- post, archived accepted, note) and close (version, already closed). Every check that writes runs in a tests.rb block (rolled back). The audit and push sides are in 098, reads in 099.
-- Posts of Navy by seq: P1 luis (L1, 3 reactions), P2 alice (replies to P1), P3 kendra (mentions luis; reported by bob), P4 alice (REMOVED by luis), P5 alice (edited, version 2), P6 hal (org_moderator).
-- Errors are 'SQLSTATE:detail' (tests.err_detail_as), 'none' on success. Every object is named inside a string (red state: the chat objects do not exist yet).
begin;
select plan(108);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
-- 'none', or 'SM009:<detail>' / 'SM022:<detail>' (the two codes whose detail the contract names), or 'SMxxx:' for every other code (its detail, if any, is not pinned)
create function tests.norm097(p_r text) returns text language sql as $f$
  select case when p_r = 'none' then p_r when p_r ~ '^SM0(09|22):' then p_r else split_part(p_r, ':', 1) || ':' end $f$;
create function tests.c097(p_who text, p_sql text, p_setup text default 'select 1') returns text language sql as $f$
  select tests.rb(p_setup, format('tests.norm097(tests.err_detail_as(%L, %L))', p_who, p_sql)) $f$;
-- command text builders
create function tests.snd097(p_team text, p_post text default 'gen_random_uuid()', p_text text default '''hello''', p_quote text default 'null', p_mentions text default '''{}''::uuid[]') returns text language sql as $f$
  select format('select app.send_chat_post(tests.chat_team(%L), %s, %s, %s, %s)', p_team, p_post, p_text, p_quote, p_mentions) $f$;
create function tests.edt097(p_post text, p_ver text, p_text text, p_mentions text default '''{}''::uuid[]') returns text language sql as $f$
  select format('select app.edit_chat_post(%s, %s, %s, %s)', p_post, p_ver, p_text, p_mentions) $f$;
create function tests.rmv097(p_post text, p_report text default 'null') returns text language sql as $f$ select format('select app.remove_chat_post(%s, %s)', p_post, p_report) $f$;
create function tests.rct097(p_post text, p_emoji text, p_on boolean) returns text language sql as $f$ select format('select app.set_chat_reaction(%s, %L::app.chat_emoji, %s)', p_post, p_emoji, p_on::text) $f$;
create function tests.rpt097(p_report text, p_post text, p_note text default 'null') returns text language sql as $f$ select format('select app.report_chat_post(%s, %s, %s)', p_report, p_post, p_note) $f$;
-- setups
create function tests.arch_season097() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall')); select tests.become_owner()$s$ $f$;
-- An archived TEAM needs a team with no player (app.archive_team refuses one with players, SM046): 3rd-4th Navy of Fall 2027 (luis head, kendra assistant, no child). luis posts there
-- first ('Archived hello'), then hal archives the team.
create function tests.arch_team097() returns text language sql as $f$
  select $s$select tests.chat_send('luis', 'Navy27', 'Archived hello'); select tests.authenticate_as_adult('hal'); select app.archive_team(tests.org_id('Chargers'), tests.chat_team('Navy27'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Navy')); select tests.become_owner()$s$ $f$;
create function tests.archp097() returns text language sql as $f$ select 'tests.chat_id(''Navy27'', ''luis'', ''Archived hello'')' $f$;
create function tests.old097(p_post text, p_ago text) returns text language sql as $f$
  select format('select tests.chat_set_created_at(%s, now() - interval %L)', p_post, p_ago) $f$;
-- the revision of a post before and after a command, and the command's error: 'err|changed' where changed = 'bumped' or 'same'
create function tests.revd097(p_who text, p_sql text, p_post uuid) returns text language plpgsql as $f$
declare v0 bigint; v1 bigint; v_err text;
begin
  select p.rev into v0 from app.chat_post p where p.id = p_post;
  v_err := tests.err_as(p_who, p_sql);
  select p.rev into v1 from app.chat_post p where p.id = p_post;
  return v_err || '|' || case when v1 > v0 then 'bumped' when v1 = v0 then 'same' else 'lower' end;
end $f$;
-- a column of the room's state row of a persona, as the owner
create function tests.st097(p_who text, p_team text, p_col text) returns text language plpgsql as $f$
declare v text;
begin
  execute format('select %I::text from app.chat_room_state where team_id = tests.chat_team(%L) and adult_id = tests.uid(%L)', p_col, p_team, p_who) into v;
  return coalesce(v, '<none>');
exception when others then
  return 'ERROR:' || sqlstate;
end $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.chat_post where team_id = tests.chat_team('Navy')$$) || '/' || tests.q($$select count(*) from app.chat_post where team_id = tests.chat_team('Navy') and removed_at is not null$$)
          || '/' || tests.q($$select version from app.chat_post where id = tests.chat_post('Navy', 5)$$), '6/1/2', 'premise: Navy has six posts, one removed, and P5 is at version 2 (edited once)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. send_chat_post, in §3.4's order
-- ---------------------------------------------------------------------------------------------------------
-- step 1: postId required, replay and taken (research R20)
select is(tests.c097('luis', tests.snd097('Navy', 'null')), 'SM009:postId:required', '[FR-007, step 1] a null postId is SM009 postId:required');
select is(tests.rb('select 1', $$tests.q_as('luis', 'select (select replayed from app.send_chat_post(tests.chat_team(''Navy''), ''00000000-0000-4000-8000-000000000097'', ''Replay me'', null, ''{}''::uuid[]))::text')$$), 'false',
  '[FR-007] a first send answers replayed = false');
select is(tests.rb($$select tests.authenticate_as_adult('luis'); select app.send_chat_post(tests.chat_team('Navy'), '00000000-0000-4000-8000-000000000097', 'Replay me', null, '{}'::uuid[]); select tests.become_owner()$$,
                   $$tests.q_as('luis', 'select (select replayed from app.send_chat_post(tests.chat_team(''Navy''), ''00000000-0000-4000-8000-000000000097'', ''Replay me'', null, ''{}''::uuid[]))::text')
                     || '/' || tests.q('select count(*) from app.chat_post where team_id = tests.chat_team(''Navy'')')$$), 'true/7',
  '[FR-007, SC-001, ADR 0014] the same postId again by the same sender in the same room: replayed = true and still one post (7 in all, not 8)');
select is(tests.c097('alice', tests.snd097('Navy', 'tests.chat_post(''Navy'', 1)')), 'SM009:postId:taken', '[R20, step 1] a postId that is another adult''s post is SM009 postId:taken');
select is(tests.c097('luis', tests.snd097('Navy27', 'tests.chat_post(''Navy'', 1)')), 'SM009:postId:taken', '[R20, step 1] the same sender with the id of their own post in ANOTHER room is also taken (same sender AND same room replays)');
-- step 2: place and tag
select is(tests.qrows($$select sender_place::text || ':' || coalesce(sender_tag, '-') from app.chat_post where id in (tests.chat_post('Navy', 1), tests.chat_post('Navy', 2), tests.chat_post('Navy', 3), tests.chat_post('Navy', 6))$$),
  tests.srt('team_staff:Head coach', 'family:-', 'team_staff:Coach', 'org_moderator:Admin'),
  '[FR-023, step 2] place and tag at send: the head coach "Head coach", the assistant "Coach", a guardian family with no tag, an admin who is not a member org_moderator "Admin"');
select is(tests.rb($$select tests.chat_send('ida', 'Gold', 'Ida in Gold'); select tests.chat_send('ida', 'Navy', 'Ida in Navy')$$,
                   $$tests.q($i$select string_agg(sender_place::text || ':' || sender_tag, ',' order by sender_place::text) from app.chat_post where sender_adult_id = tests.uid('ida')$i$)$$),
  'org_moderator:Admin,team_staff:Coach', '[FR-023, step 2] ida is an admin and an assistant coach: in Gold (a member) she posts as team_staff "Coach", in Navy (not a member) as org_moderator "Admin"');
select is(tests.q($$select sender_place::text from app.chat_post where team_id = tests.chat_team('Reg8U')$$), 'family',
  '[FR-023, step 2] dana is a Mustangs admin and a guardian of a child on 8U Reg: the member place wins, her post is family with no tag');
-- steps 2-4: access before archive
select is(tests.c097('gus', tests.snd097('Navy'), tests.arch_season097()), 'SM001:', '[FR-005, steps 2 and 4] someone with no right to the room gets SM001, not SM026, even when its season is archived');
select is(tests.c097('luis', tests.snd097('Navy'), tests.arch_season097()) || '/' || tests.c097('alice', tests.snd097('Navy'), tests.arch_season097()) || '/' || tests.c097('hal', tests.snd097('Navy'), tests.arch_season097()),
  'SM026:/SM026:/SM026:', '[FR-020, step 4] sending to a room of an archived season is SM026 for a coach, a guardian and an admin alike');
select is(tests.c097('luis', tests.snd097('Navy27'), tests.arch_team097()) || '/' || tests.c097('kendra', tests.snd097('Navy27'), tests.arch_team097()) || '/' || tests.c097('hal', tests.snd097('Navy27'), tests.arch_team097()),
  'SM030:/SM030:/SM030:', '[FR-020, step 4] sending to an archived team''s room is SM030 for the head coach, the assistant and an admin');
select is(tests.c097('luis', tests.snd097('Navy27'), tests.arch_team097() || '; select tests.authenticate_as_adult(''hal''); select app.archive_season(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Fall 2027''), tests.season_version(''Chargers'', ''Fall 2027'')); select tests.become_owner()'),
  'SM026:', '[step 4] the season is checked before the team: the team archived first, then its season: SM026');
-- step 5: the text rule (R22)
select is(tests.c097('luis', tests.snd097('Navy', p_text => '''''')) || '/' || tests.c097('luis', tests.snd097('Navy', p_text => 'E'' \n\t\n ''')), 'SM009:text:required/SM009:text:required',
  '[FR-006, step 5] empty and all-blank text are SM009 text:required');
select is(tests.c097('luis', tests.snd097('Navy', p_text => 'repeat(''a'', 1001)')) || '/' || tests.c097('luis', tests.snd097('Navy', p_text => 'repeat(''a'', 1000)')), 'SM009:text:too_long/none',
  '[FR-006, step 5] 1,001 characters are too_long, 1,000 are accepted');
select is(tests.c097('luis', tests.snd097('Navy', p_text => 'repeat(''🙂'', 1000)')) || '/' || tests.c097('luis', tests.snd097('Navy', p_text => 'repeat(''🙂'', 1001)')), 'none/SM009:text:too_long',
  '[FR-006, R22] characters are code points: 1,000 emoji are accepted, 1,001 are too_long (the contracts test counts them the same way)');
select is(tests.rb($$select tests.chat_send('luis', 'Navy', E'\n\n  Hello team\n\n')$$, $$tests.q($i$select body from app.chat_post where id = tests.chat_id('Navy', 'luis', E'\n\n  Hello team\n\n')$i$)$$), '  Hello team',
  '[FR-006, R22] the stored text has no blank line at either end and keeps the typed indent');
-- step 6: quote
select is(tests.c097('luis', tests.snd097('Navy', p_quote => 'tests.chat_post(''Navy'', 4)')), 'SM051:', '[US6-7, step 6] quoting a removed post is SM051');
select is(tests.c097('luis', tests.snd097('Navy', p_quote => 'tests.chat_post(''Gold'', 1)')) || '/' || tests.c097('luis', tests.snd097('Navy', p_quote => 'gen_random_uuid()')), 'SM009:quotePostId:invalid/SM009:quotePostId:invalid',
  '[US2-2, step 6] a quote must be a post of the same room: another room''s post and a post that does not exist are SM009 quotePostId:invalid');
select is(tests.c097('luis', tests.snd097('Navy', p_quote => 'tests.chat_post(''Navy'', 2)')) || '/' || tests.c097('luis', tests.snd097('Navy', p_quote => 'tests.chat_post(''Navy'', 5)')), 'none/none',
  '[US2-2, step 6] a quote of a post in the room is accepted, an edited one too');
-- step 7: mentions
select is(tests.c097('luis', tests.snd097('Navy', p_text => '''@Kendra Price hello''', p_mentions => 'array[tests.uid(''kendra'')]')), 'none', '[FR-013, step 7] a member mentioned by their full name as typed is accepted');
select is(tests.c097('luis', tests.snd097('Navy', p_text => '''hello''', p_mentions => 'array[tests.uid(''kendra'')]')), 'SM009:mentions:invalid', '[FR-013, step 7] a mention whose "@name" is not in the text is SM009 mentions:invalid');
select is(tests.c097('luis', tests.snd097('Navy', p_text => '''@Gus Green hello''', p_mentions => 'array[tests.uid(''gus'')]')) || '/' || tests.c097('luis', tests.snd097('Navy', p_text => '''@Dana Davis hello''', p_mentions => 'array[tests.uid(''dana'')]')),
  'SM009:mentions:invalid/SM009:mentions:invalid', '[FR-013, step 7] someone who is not in the room (a removed guardian, an admin of another org) cannot be mentioned');
select is(tests.c097('luis', tests.snd097('Navy', p_text => '''@Hal Hill hello''', p_mentions => 'array[tests.uid(''hal'')]')), 'none', '[FR-003, step 7] an admin who has posted in the room is in chat_people and can be mentioned');
select is(tests.c097('ida', tests.snd097('Navy', p_text => '''@Ida Ito noting this''', p_mentions => 'array[tests.uid(''ida'')]')), 'none', '[step 7] posting as org_moderator, mentioning yourself is accepted (the actor exception)');
select is(tests.c097('ida', tests.snd097('Navy', p_text => '''@Hal Hill''', p_mentions => 'array[tests.uid(''luis''), tests.uid(''luis'')]')), 'SM009:mentions:invalid',
  '[step 7] mentions are distinct first (one luis), and luis''s "@Luis Ortega" is not in this text: invalid, not too_many');
select is(tests.c097('luis', tests.snd097('Navy', p_mentions => 'array(select gen_random_uuid() from generate_series(1, 21))')), 'SM009:mentions:too_many', '[FR-013, step 7] 21 mentions are too_many (counted before each is checked)');
-- step 9: the sender's own state
select is(tests.rb($$select tests.chat_send('bob', 'Navy', 'Bob speaks')$$, $$tests.q($i$select (s.read_seq = p.seq)::text from app.chat_room_state s join app.chat_post p on p.id = tests.chat_id('Navy', 'bob', 'Bob speaks')
                                                               where s.team_id = p.team_id and s.adult_id = tests.uid('bob')$i$)$$), 'true',
  '[FR-015, step 9] a sender''s own post is not unread for them: their read point moves to it (the state row is created by the send)');
select is(tests.q($$select (admin_posted_at is not null)::text from app.chat_room_state where team_id = tests.chat_team('Navy') and adult_id = tests.uid('hal')$$)
          || '/' || tests.q($$select (admin_posted_at is null)::text from app.chat_room_state where team_id = tests.chat_team('Navy') and adult_id = tests.uid('luis')$$), 'true/true',
  '[FR-003, step 9] an admin''s first post sets admin_posted_at (hal); a member''s post leaves it null (luis)');
select is(tests.rb($$select tests.chat_send('ida', 'Navy', 'Ida first'); select pg_sleep(0.01); select tests.chat_send('ida', 'Navy', 'Ida second')$$, $$tests.q($i$select (admin_posted_at = (select min(created_at) from app.chat_post where sender_adult_id = tests.uid('ida')))::text
                                                                      from app.chat_room_state where team_id = tests.chat_team('Navy') and adult_id = tests.uid('ida')$i$)$$), 'true',
  '[FR-003, step 9] admin_posted_at is set once, by the first post (coalesce): the second post does not move it');

-- ---------------------------------------------------------------------------------------------------------
-- 3. edit_chat_post, in §3.4's order
-- ---------------------------------------------------------------------------------------------------------
-- step 1-2: another adult's post is not theirs to edit (US2-6)
select is(tests.c097('kendra', tests.edt097('tests.chat_post(''Navy'', 5)', '2', '''x''')) || '/' || tests.c097('luis', tests.edt097('tests.chat_post(''Navy'', 5)', '2', '''x'''))
          || '/' || tests.c097('hal', tests.edt097('tests.chat_post(''Navy'', 5)', '2', '''x''')), 'SM001:/SM001:/SM001:',
  '[US2-6, FR-008, step 2] nobody edits another adult''s post: not the assistant, not the head coach, not an admin: SM001');
select is(tests.c097('gus', tests.edt097('tests.chat_post(''Navy'', 5)', '2', '''x''')), 'SM001:', '[FR-005, step 1] an outsider is SM001');
-- step 3-4: removed, then version
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 4)', '1', '''x''')), 'SM051:', '[FR-009, step 3] editing one''s own removed post is SM051');
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 4)', '99', '''x''')), 'SM051:', '[step 3 before 4] a removed post with a wrong version is SM051, not SM022');
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', 'null', '''x''')), 'SM009:', '[step 4] a null expected version is SM009');
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', '1', '''x''')) = 'SM022:' || tests.q($$select tests.chat_post('Navy', 5)::text$$), true,
  '[FR-008, step 4] a stale version is SM022 with the post id as the detail (the app refetches the post)');
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', '2', '''x'''), tests.arch_season097()), 'SM026:', '[FR-020, step 5] editing in an archived season is SM026');
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', '1', '''x'''), tests.arch_season097()) = 'SM022:' || tests.q($$select tests.chat_post('Navy', 5)::text$$), true,
  '[step 4 before 5] a stale version in an archived room is SM022 (the version is checked before the archive)');
select is(tests.c097('luis', tests.edt097(tests.archp097(), '1', '''x'''), tests.arch_team097()), 'SM030:', '[FR-020, step 5] editing in an archived team''s room is SM030');
-- step 6: the 15 minute window, by the server clock (FR-008); created_at set by the owner
select is(tests.c097('luis', tests.edt097('tests.chat_post(''Navy'', 1)', '1', '''Moved to Field 5'''), tests.old097('tests.chat_post(''Navy'', 1)', '14 minutes 59 seconds')), 'none',
  '[FR-008, SC-002, step 6] an edit at 14:59 is accepted');
select is(tests.c097('luis', tests.edt097('tests.chat_post(''Navy'', 1)', '1', '''Moved to Field 5'''), tests.old097('tests.chat_post(''Navy'', 1)', '15 minutes')), 'none',
  '[FR-008, step 6] at exactly 15:00 it is still accepted (now() > created_at + 15 minutes is false)');
select is(tests.c097('luis', tests.edt097('tests.chat_post(''Navy'', 1)', '1', '''Moved to Field 5'''), tests.old097('tests.chat_post(''Navy'', 1)', '15 minutes 1 second')), 'SM052:',
  '[FR-008, SC-002, step 6] an edit at 15:01 is SM052 chat_edit_window_closed');
select is(tests.c097('luis', tests.edt097('tests.chat_post(''Navy'', 1)', '1', ''''''), tests.old097('tests.chat_post(''Navy'', 1)', '16 minutes')), 'SM052:', '[step 6 before 7] past the window an empty text is SM052, not SM009');
select is(tests.c097('luis', tests.edt097('tests.chat_post(''Navy'', 1)', '1', '''x'''), tests.old097('tests.chat_post(''Navy'', 1)', '16 minutes') || '; ' || tests.arch_season097()), 'SM026:', '[step 5 before 6] archived and past the window is SM026');
select is(tests.rb(tests.old097('tests.chat_post(''Navy'', 1)', '14 minutes 59 seconds'), $$tests.q_as('luis', 'select (editable_until is not null)::text || ''/'' || can_edit::text from app.chat_post(tests.chat_post(''Navy'', 1))')$$), 'true/true',
  '[FR-008, data-model §3.5] inside the window the post is editable (editable_until set, can_edit true)');
select is(tests.rb(tests.old097('tests.chat_post(''Navy'', 1)', '15 minutes 1 second'), $$tests.q_as('luis', 'select (editable_until is not null)::text || ''/'' || can_edit::text from app.chat_post(tests.chat_post(''Navy'', 1))')$$), 'false/false',
  '[FR-008] after 15:01 editable_until is null and can_edit is false');
-- step 7: text and mentions, as for send
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', '2', ''''''))  || '/' || tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', '2', 'repeat(''a'', 1001)')), 'SM009:text:required/SM009:text:too_long',
  '[FR-006, step 7] an edit follows the send text rule');
select is(tests.c097('alice', tests.edt097('tests.chat_post(''Navy'', 5)', '2', '''Practice at 6''', 'array[tests.uid(''kendra'')]')), 'SM009:mentions:invalid', '[step 7] an edit''s mentions follow the send rule');
-- step 8: unchanged is a no-op
select is(tests.rb('select 1', $$tests.q_as('alice', 'select app.edit_chat_post(tests.chat_post(''Navy'', 5), 2, ''Practice is at 5:30 on Thursday'', ''{}''::uuid[])') || '/' || tests.q('select count(*) from app.chat_post_history')$$), '2/2',
  '[step 8] the same text and the same mentions return the current version (2) and write no history row');
-- steps 9-11: a real edit
select is(tests.rb('select 1', $$tests.q_as('luis', 'select app.edit_chat_post(tests.chat_post(''Navy'', 1), 1, ''Moved to Field 5'', ''{}''::uuid[])') || '/'
                      || tests.q('select version::text || ''/'' || (edited_at is not null)::text || ''/'' || body from app.chat_post where id = tests.chat_post(''Navy'', 1)') || '/'
                      || tests.q('select count(*) from app.chat_post_history where kind = ''edited'' and body like ''Thursday%''')$$),
  '2/2/true/Moved to Field 5/1', '[FR-008, FR-011, steps 9-11] an edit returns version 2, sets version, edited_at and the new text, and keeps the replaced text in history');
select is(tests.rb('select 1', $$tests.revd097('luis', 'select app.edit_chat_post(tests.chat_post(''Navy'', 1), 1, ''Moved to Field 5'', ''{}''::uuid[])', tests.chat_post('Navy', 1))$$), 'none|bumped',
  '[data-model §2.5] an edit gives the post a new rev (the changes read picks it up)');
select is(tests.c097('hal', tests.edt097('tests.chat_post(''Navy'', 6)', '1', '''Welcome, families!''')), 'none',
  '[step 7] an admin edits their own post with a fresh check (the sender keeps the stored place; no new moderator right is needed)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. remove_chat_post, in §3.4's order
-- ---------------------------------------------------------------------------------------------------------
-- step 4: who may remove (a: the sender, b: a head coach by position, c: an admin)
select is(tests.rb('select 1', $$tests.err_as('alice', 'select app.remove_chat_post(tests.chat_post(''Navy'', 5), null)') || '|' || tests.q('select (body is null)::text || ''/'' || (removed_by_adult_id = tests.uid(''alice''))::text from app.chat_post where id = tests.chat_post(''Navy'', 5)')$$),
  'none|true/true', '[FR-009, step 4a] the sender removes their own post: the text is gone and removed_by is the sender');
select is(tests.rb('select 1', $$tests.err_as('luis', 'select app.remove_chat_post(tests.chat_post(''Navy'', 3), null)') || '|' || tests.q('select (body is null)::text || ''/'' || (removed_by_adult_id = tests.uid(''luis''))::text from app.chat_post where id = tests.chat_post(''Navy'', 3)')$$),
  'none|true/true', '[US2-5, step 4b] the head coach removes another adult''s post (own_team_chat.moderate by the head position)');
select is(tests.rb('select 1', $$tests.err_as('hal', 'select app.remove_chat_post(tests.chat_post(''Navy'', 5), null)') || '|' || tests.q('select (removed_by_adult_id = tests.uid(''hal''))::text from app.chat_post where id = tests.chat_post(''Navy'', 5)')$$),
  'none|true', '[US4-3, step 4c] an admin with a fresh check removes any post of a room in their org, though not a member');
select is(tests.c097('kendra', tests.rmv097('tests.chat_post(''Navy'', 5)')) || '/' || tests.c097('bob', tests.rmv097('tests.chat_post(''Navy'', 5)')) || '/' || tests.c097('alice', tests.rmv097('tests.chat_post(''Navy'', 1)'))
          || '/' || tests.c097('ray', tests.rmv097('tests.chat_post(''Navy'', 5)')), 'SM001:/SM001:/SM001:/SM001:',
  '[US2-6, step 4] the assistant coach, another guardian, a guardian on a coach''s post and another team''s head coach cannot remove: SM001');
select is(tests.c097('hal_stale', tests.rmv097('tests.chat_post(''Navy'', 5)')), 'SM001:', '[Principle IV, step 1] an admin without a fresh check cannot read the room, so cannot remove: SM001');
select is(tests.rb('select 1', $$tests.q('select count(*) from app.chat_reaction where post_id = tests.chat_post(''Navy'', 1)') || '/' || tests.err_as('luis', 'select app.remove_chat_post(tests.chat_post(''Navy'', 1), null)')
                      || '/' || tests.q('select count(*) from app.chat_reaction where post_id = tests.chat_post(''Navy'', 1)') || '/' || tests.q('select count(*) from app.chat_post_history where kind = ''removed''')$$), '3/none/0/2',
  '[FR-009, FR-011, step 6] 3 reactions before, 0 after; the removed text is a second history row (1 before from the world, 2 now)');
-- step 2: already removed is a no-op, before the rights check
select is(tests.rb('select 1', $$tests.err_as('luis', 'select app.remove_chat_post(tests.chat_post(''Navy'', 4), null)') || '/' || tests.err_as('alice', 'select app.remove_chat_post(tests.chat_post(''Navy'', 4), null)')
                      || '/' || tests.q('select count(*) from app.chat_post_history where kind = ''removed''')$$), 'none/none/1', '[R20, step 2] removing an already removed post is a no-op for the remover and for the author: no error, no second history row');
select is(tests.c097('kendra', tests.rmv097('tests.chat_post(''Navy'', 4)')), 'none', '[R20, step 2 before 4] even someone with no right to remove gets the no-op on an already removed post (step 2 comes first); an outsider is SM001 at step 1');
select is(tests.c097('gus', tests.rmv097('tests.chat_post(''Navy'', 4)')), 'SM001:', '[FR-005, step 1] an outsider is SM001 even for a removed post');
-- step 3: archived, before the rights check; SM026/SM030, never SM001
select is(tests.c097('alice', tests.rmv097('tests.chat_post(''Navy'', 5)'), tests.arch_season097()) || '/' || tests.c097('luis', tests.rmv097('tests.chat_post(''Navy'', 3)'), tests.arch_season097())
          || '/' || tests.c097('hal', tests.rmv097('tests.chat_post(''Navy'', 5)'), tests.arch_season097()) || '/' || tests.c097('kendra', tests.rmv097('tests.chat_post(''Navy'', 5)'), tests.arch_season097()),
  'SM026:/SM026:/SM026:/SM026:', '[FR-020, step 3] in an archived season the sender, the head coach, an admin and even an assistant with no right get SM026 and never SM001 (my_team_ids_with drops archived teams)');
select is(tests.c097('luis', tests.rmv097(tests.archp097()), tests.arch_team097()) || '/' || tests.c097('kendra', tests.rmv097(tests.archp097()), tests.arch_team097())
          || '/' || tests.c097('hal', tests.rmv097(tests.archp097()), tests.arch_team097()), 'SM030:/SM030:/SM030:',
  '[FR-020, step 3] in an archived team''s room: SM030 for the sender who is also the head coach, for the assistant with no right to remove, and for an admin (never SM001)');
select is(tests.c097('gus', tests.rmv097('tests.chat_post(''Navy'', 5)'), tests.arch_season097()), 'SM001:', '[FR-005, step 1] someone who cannot read the archived room still gets SM001');
-- step 5: reportId
select is(tests.c097('hal', tests.rmv097('tests.chat_post(''Navy'', 3)', 'tests.uid(''seed012:report'')')), 'none', '[US6-5, step 5] an admin removes the reported post with its report id');
select is(tests.c097('hal', tests.rmv097('tests.chat_post(''Navy'', 3)', 'gen_random_uuid()')) || '/' || tests.c097('hal', tests.rmv097('tests.chat_post(''Navy'', 5)', 'tests.uid(''seed012:report'')')),
  'SM009:reportId:invalid/SM009:reportId:invalid', '[step 5] a report id that does not exist, or is a report of another post, is SM009 reportId:invalid');
select is(tests.c097('luis', tests.rmv097('tests.chat_post(''Navy'', 3)', 'tests.uid(''seed012:report'')')), 'SM001:',
  '[FR-030, step 5] the head coach may remove (step 4b) but holds no chat_reports.manage: remove with a reportId is SM001');
select is(tests.c097('kendra', tests.rmv097('tests.chat_post(''Navy'', 3)', 'tests.uid(''seed012:report'')')), 'SM009:reportId:invalid',
  '[FR-030, step 5] the sender of the reported post cannot remove it "through the report": SM009 reportId:invalid');
-- a head coach elsewhere, by position
select is(tests.rb($$select tests.chat_send('ida', 'Gold', 'Ida in Gold')$$, $$tests.err_as('ray', 'select app.remove_chat_post(tests.chat_id(''Gold'', ''ida'', ''Ida in Gold''), null)')$$), 'none',
  '[US2-5, ADR 0017] ray, head coach of Gold, removes the assistant''s post in Gold');
select is(tests.rb($$select tests.chat_send('ray', 'Gold', 'Ray in Gold')$$, $$tests.err_as('ida', 'select app.remove_chat_post(tests.chat_id(''Gold'', ''ray'', ''Ray in Gold''), null)')$$), 'none',
  '[US4-3, step 4c] ida is only an assistant in Gold (no position right) but an admin of the org with a fresh check: she removes the head coach''s post through the admin right, not the position');
select is(tests.rb($$select tests.chat_send('ray', 'Gold', 'Ray in Gold')$$, $$tests.err_as('hal_stale', 'select app.remove_chat_post(tests.chat_id(''Gold'', ''ray'', ''Ray in Gold''), null)')$$), 'SM001',
  '[Principle IV, step 1] the same admin without a fresh check cannot read the room: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 5. reactions: set semantics and rev
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select 1', $$tests.revd097('alice', 'select app.set_chat_reaction(tests.chat_post(''Navy'', 1), ''heart''::app.chat_emoji, true)', tests.chat_post('Navy', 1))$$), 'none|bumped',
  '[FR-012, US2-3] a new reaction gives the post a new rev (so /changes carries it)');
select is(tests.rb('select 1', $$tests.revd097('bob', 'select app.set_chat_reaction(tests.chat_post(''Navy'', 1), ''thumbs_up''::app.chat_emoji, true)', tests.chat_post('Navy', 1))$$), 'none|same',
  '[FR-012] set semantics: bob''s thumbs-up is already there; putting it again changes nothing (no new row, no rev bump)');
select is(tests.rb('select 1', $$tests.revd097('bob', 'select app.set_chat_reaction(tests.chat_post(''Navy'', 1), ''heart''::app.chat_emoji, false)', tests.chat_post('Navy', 1))$$), 'none|bumped',
  '[FR-012] taking a reaction away is a change (bob''s heart): the rev moves');
select is(tests.rb('select 1', $$tests.revd097('bob', 'select app.set_chat_reaction(tests.chat_post(''Navy'', 1), ''pray''::app.chat_emoji, false)', tests.chat_post('Navy', 1))$$), 'none|same',
  '[FR-012] taking away a reaction that is not there changes nothing');
select is(tests.q_as('bob', $$select string_agg(e ->> 'emoji' || ':' || (e ->> 'count') || ':' || (e ->> 'mine'), ',') from app.chat_post(tests.chat_post('Navy', 1)) p, jsonb_array_elements(p.reactions) e$$),
  'thumbs_up:2:true,heart:1:true', '[FR-012, data-model §3.5] reactions in enum order with counts and "mine" for the reader: thumbs_up 2 (bob and kendra), heart 1 (bob)');
select is(tests.q_as('luis', $$select string_agg(e ->> 'emoji' || ':' || (e ->> 'count') || ':' || (e ->> 'mine'), ',') from app.chat_post(tests.chat_post('Navy', 1)) p, jsonb_array_elements(p.reactions) e$$),
  'thumbs_up:2:false,heart:1:false', '[FR-012] and for the author, who reacted to nothing: mine is false');
select is(tests.c097('alice', tests.rct097('tests.chat_post(''Navy'', 4)', 'heart', true)), 'SM051:', '[FR-009, US6-7] reacting to a removed post is SM051');
select is(tests.c097('alice', tests.rct097('tests.chat_post(''Navy'', 1)', 'heart', true), tests.arch_season097()) || '/' || tests.c097('kendra', tests.rct097(tests.archp097(), 'heart', true), tests.arch_team097()), 'SM026:/SM030:',
  '[FR-020] reacting in an archived season is SM026, in an archived team SM030');
select is(tests.c097('gus', tests.rct097('tests.chat_post(''Navy'', 1)', 'heart', true)), 'SM001:', '[FR-005] an outsider is SM001');
select is(tests.rb('select 1', $$tests.q_as('alice', 'select count(*) from app.chat_unread_floor(tests.chat_team(''Navy''), 0, null) f') $$), 'ERROR:42501',
  '[data-model §3.7] chat_unread_floor is internal: not callable by a persona');

-- ---------------------------------------------------------------------------------------------------------
-- 6. mark read and mute
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select 1', $$tests.err_as('alice', 'select app.mark_chat_read(tests.chat_team(''Navy''), tests.chat_seq(tests.chat_post(''Navy'', 6)))') || '|'
                      || (tests.st097('alice', 'Navy', 'read_seq') = tests.chat_seq(tests.chat_post('Navy', 6))::text)::text$$), 'none|true',
  '[FR-015] marking read moves the read point to that post''s seq');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.mark_chat_read(tests.chat_team('Navy'), tests.chat_seq(tests.chat_post('Navy', 6))); select tests.become_owner()$$,
                   $$tests.err_as('alice', 'select app.mark_chat_read(tests.chat_team(''Navy''), tests.chat_seq(tests.chat_post(''Navy'', 1)))') || '|' || (tests.st097('alice', 'Navy', 'read_seq') = tests.chat_seq(tests.chat_post('Navy', 6))::text)::text$$),
  'none|true', '[FR-015, step "only grows"] an older post never moves the read point back (greatest)');
select is(tests.rb('select 1', $$tests.err_as('bob', 'select app.mark_chat_read(tests.chat_team(''Navy''), tests.chat_seq(tests.chat_post(''Navy'', 6)))') || '|' || tests.st097('bob', 'Navy', 'muted')$$), 'none|false',
  '[FR-015] a member with no state row yet gets one (bob), not muted');
select is(tests.c097('alice', 'select app.mark_chat_read(tests.chat_team(''Navy''), tests.chat_seq(tests.chat_post(''Gold'', 1)))') || '/' || tests.c097('alice', 'select app.mark_chat_read(tests.chat_team(''Navy''), 987654321)'),
  'SM009:through:invalid/SM009:through:invalid', '[data-model §3.4] "through" must be a post of this room: another room''s seq and an unknown seq are SM009 through:invalid');
select is(tests.rb('select 1', $$tests.err_as('hal', 'select app.mark_chat_read(tests.chat_team(''Navy''), tests.chat_seq(tests.chat_post(''Navy'', 1)))') || '|' || (tests.st097('alice', 'Navy', 'read_seq') = tests.chat_seq(tests.chat_post('Navy', 5))::text)::text$$),
  'none|true', '[US4-2] an admin reading a room they are not in marks their own state only: alice''s read point (her own last post, P5) is untouched');
select is(tests.rb('select 1', $$tests.err_as('bob', 'select app.set_chat_mute(tests.chat_team(''Navy''), true)') || '|' || tests.st097('bob', 'Navy', 'muted') || '|' || tests.err_as('bob', 'select app.set_chat_mute(tests.chat_team(''Navy''), false)') || '|' || tests.st097('bob', 'Navy', 'muted')$$),
  'none|true|none|false', '[FR-018] a member mutes and unmutes the room');
select is(tests.c097('alice', 'select app.set_chat_mute(tests.chat_team(''Navy''), true)', tests.arch_season097()), 'none', '[FR-018, data-model §3.4] muting is allowed in an archived room');
select is(tests.c097('hal', 'select app.set_chat_mute(tests.chat_team(''Navy''), true)'), 'none', '[FR-018, data-model §3.4] an admin who has posted in the room (hal) can mute it');
select is(tests.c097('ida', 'select app.set_chat_mute(tests.chat_team(''Navy''), true)'), 'SM001:', '[FR-018, data-model §3.4] an admin who has NOT posted in a room they are not in (ida, Navy) cannot mute it: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 7. report_chat_post, in §3.4's order
-- ---------------------------------------------------------------------------------------------------------
select is(tests.c097('alice', tests.rpt097('null', 'tests.chat_post(''Navy'', 3)')), 'SM009:', '[step 1] a null reportId is SM009');
select is(tests.rb('select 1', $$tests.q_as('bob', 'select (select replayed from app.report_chat_post(tests.uid(''seed012:report''), tests.chat_post(''Navy'', 3), ''Not appropriate for this chat''))::text') || '/' || tests.q('select count(*) from app.chat_report')$$), 'true/1',
  '[FR-007, ADR 0014, step 1] the same reportId by the same reporter on the same post replays: replayed = true and still one report');
select is(tests.c097('alice', tests.rpt097('tests.uid(''seed012:report'')', 'tests.chat_post(''Navy'', 3)')) || '/' || tests.c097('bob', tests.rpt097('tests.uid(''seed012:report'')', 'tests.chat_post(''Navy'', 6)')),
  'SM009:reportId:taken/SM009:reportId:taken', '[step 1] a reportId that is another adult''s report, or the same reporter''s report of another post, is SM009 reportId:taken');
select is(tests.c097('alice', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 5)')) || '/' || tests.c097('luis', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 5)')), 'SM009:postId:own/none',
  '[US6-3, step 3] reporting your own post is SM009 postId:own; the head coach may report someone else''s post (alice''s)');
select is(tests.c097('bob', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 4)')), 'SM051:', '[US6-7, step 3] reporting a removed post is SM051');
select is(tests.c097('bob', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 3)')), 'SM053:', '[US6-2, FR-030, step 4] a second report of the same post by the same adult, with a new reportId, is SM053 chat_already_reported');
select is(tests.c097('alice', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 3)', 'repeat(''n'', 501)')) || '/' || tests.c097('alice', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 3)', 'repeat(''n'', 500)')), 'SM009:note:too_long/none',
  '[FR-030, step 5] a note of 501 characters is SM009 note:too_long, 500 is accepted');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.report_chat_post(tests.uid('r097'), tests.chat_post('Navy', 3), E'   hello  '); select app.report_chat_post(tests.uid('r097b'), tests.chat_post('Navy', 1), '   '); select tests.become_owner()$$,
                   $$tests.qrows($i$select coalesce(note, '<null>') from app.chat_report where reporter_adult_id = tests.uid('alice')$i$)$$), tests.srt('hello', '<null>'),
  '[FR-030, step 5] the note is trimmed; an empty note becomes null');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.report_chat_post(tests.uid('r097'), tests.chat_post('Navy', 3), null); select tests.authenticate_as_adult('kendra'); select app.report_chat_post(tests.uid('r097k'), tests.chat_post('Navy', 1), null);
                     select tests.authenticate_as_adult('hal'); select app.report_chat_post(tests.uid('r097h'), tests.chat_post('Navy', 1), null); select tests.become_owner()$$,
                   $$tests.qrows($i$select u.raw_user_meta_data ->> 'test_identifier' || ':' || r.reporter_place::text from app.chat_report r join auth.users u on u.id = r.reporter_adult_id where r.post_id in (tests.chat_post('Navy', 3), tests.chat_post('Navy', 1))$i$)$$),
  tests.srt('alice:family', 'bob:family', 'kendra:team_staff', 'hal:org_moderator'), '[step 6] the reporter''s place is stored: a guardian family, an assistant team_staff, an admin reading as org_moderator');
select is(tests.c097('kendra', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 1)'), tests.arch_season097()) || '/' || tests.c097('kendra', tests.rpt097('gen_random_uuid()', tests.archp097()), tests.arch_team097()),
  'none/none', '[research R19, step 9] archived rooms accept reports: kendra reports luis''s post in an archived season (Navy) and in an archived team (Navy27)');
select is(tests.c097('gus', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 3)')) || '/' || tests.c097('dana', tests.rpt097('gen_random_uuid()', 'tests.chat_post(''Navy'', 3)')), 'SM001:/SM001:', '[FR-005, step 2] an outsider, and another org''s admin, get SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 8. close_chat_report
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select 1', $$tests.q_as('hal', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''seed012:report''), 1)') || '|'
                      || tests.q('select (closed_at is not null)::text || ''/'' || (closed_by_adult_id = tests.uid(''hal''))::text || ''/'' || version::text from app.chat_report where id = tests.uid(''seed012:report'')')$$), '2|true/true/2',
  '[FR-030, US6-5] closing records when and by whom and moves the version to 2');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.close_chat_report(tests.org_id('Chargers'), tests.uid('seed012:report'), 1); select tests.become_owner()$$,
                   $$tests.err_as('ida', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''seed012:report''), 1)') || '|' || tests.q_as('ida', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''seed012:report''), 2)')$$), 'SM022|2',
  '[step "Version → SM022. Already closed → return version"] a stale version after a close is SM022; the current version of an already closed report returns it and writes nothing');
select is(tests.c097('hal', 'select app.close_chat_report(tests.org_id(''Chargers''), gen_random_uuid(), 1)') || '/' || tests.c097('hal', 'select app.close_chat_report(tests.org_id(''Mustangs''), tests.uid(''seed012:report''), 1)')
          || '/' || tests.c097('dana', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''seed012:report''), 1)'), 'SM023:/SM001:/SM001:',
  '[FR-030, §3.4] a report that does not exist is SM023 (gone); an org the caller does not administer is SM001 (permission first) and so is another org''s admin on this org');

-- ---------------------------------------------------------------------------------------------------------
-- 9. own_team_chat.moderate by the head position (ADR 0017)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('luis', $$select authz.my_team_ids_with('own_team_chat.moderate')$$), tests.srt(tests.chat_team('Navy')::text, tests.chat_team('Navy27')::text),
  '[ADR 0017, FR-009] luis (head of both Navy teams) moderates exactly those two teams through my_team_ids_with');
select is(tests.qrows_as('kendra', $$select authz.my_team_ids_with('own_team_chat.moderate')$$) || '/' || tests.qrows_as('ida', $$select authz.my_team_ids_with('own_team_chat.moderate')$$) || '/' || tests.qrows_as('alice', $$select authz.my_team_ids_with('own_team_chat.moderate')$$),
  '<none>/<none>/<none>', '[ADR 0017] an assistant, an assistant who is also an admin, and a guardian moderate no team by position');
select is(tests.qrows_as('ray', $$select authz.my_team_ids_with('own_team_chat.moderate')$$), tests.srt(tests.chat_team('Gold')::text, tests.chat_team('Gold27')::text, tests.chat_team('Stars')::text),
  '[ADR 0017] ray (head of Gold twice and of Mini Stars) moderates those three');
select is(tests.qrows_as('luis', $$select authz.my_team_ids_with('own_team_chat.participate')$$), tests.srt(tests.chat_team('Navy')::text, tests.chat_team('Navy27')::text),
  '[FR-001] and participates in the same two (own_team_chat.participate is held role-wide by the coach role)');

select * from finish();
rollback;
