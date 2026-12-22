-- 113_chat_event_cards.sql  (036 tests-first; brief A1, A2, A3; Principles I, VI, VII)
-- A post's event (app.chat_post_rows, one source for every chat read) also says where it is now, whether it was cancelled (and whether that
-- came after the post) and whether it changed after the post; a change to an event moves `rev` on its posts so open rooms read them again.
-- World: the 012 world. Navy (org A, Chargers): head luis, guardians alice and bob, org admin hal. Wim (org B, Wimberley): admin pia.
-- now() is constant inside a transaction, so "before the cancel" and "after it" are made by setting the post's created_at to now() -/+ 1 hour.
begin;
select plan(29);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
create function tests.snd113(p_who text, p_team text, p_body text, p_event uuid, p_at interval default '-1 hour') returns uuid language plpgsql as $f$
declare v_id uuid := tests.chat_id(p_team, p_who, p_body);
begin
  perform tests.authenticate_as_adult(p_who);
  perform app.send_chat_post(tests.chat_team(p_team), v_id, p_body, null, '{}'::uuid[], p_event);
  perform tests.become_owner();
  perform tests.chat_set_created_at(v_id, now() + p_at);
  return v_id;
end $f$;
create function tests.e1() returns uuid language sql as $f$ select tests.practice_id('Navy', 1) $f$;
create function tests.id113(p_body text) returns uuid language sql as $f$ select tests.chat_id('Navy', 'luis', p_body) $f$;
-- the schedule's own commands, as an org admin
create function tests.cancel113(p_event uuid, p_reason text default 'lightning', p_text text default null, p_who text default 'hal', p_org text default 'Chargers')
returns void language plpgsql as $f$
begin
  perform tests.authenticate_as_adult(p_who);
  perform app.cancel_team_event(tests.org_id(p_org), p_event, 'org', tests.event_version(p_event), p_reason::app.event_cancel_reason, p_text);
  perform tests.become_owner();
end $f$;
create function tests.change113(p_event uuid, p_patch jsonb) returns void language plpgsql as $f$
begin
  perform tests.authenticate_as_adult('hal');
  perform app.change_team_event(tests.org_id('Chargers'), p_event, 'org', tests.event_version(p_event), p_patch);
  perform tests.become_owner();
end $f$;
create function tests.delete113(p_event uuid) returns void language plpgsql as $f$
begin
  perform tests.authenticate_as_adult('hal');
  perform app.delete_team_event(tests.org_id('Chargers'), p_event, 'org', tests.event_version(p_event));
  perform tests.become_owner();
end $f$;
-- one patch per field that must reach the cards
create function tests.patch113(p_field text) returns jsonb language sql security definer as $f$
  select case p_field
           when 'date' then jsonb_build_object('date', (e.event_date + 1)::text)
           when 'startTime' then jsonb_build_object('startTime', to_char(e.start_time + interval '5 minutes', 'HH24:MI'))
           when 'endTime' then jsonb_build_object('endTime', to_char(e.end_time + interval '5 minutes', 'HH24:MI'))
           when 'arriveTime' then jsonb_build_object('arriveTime', to_char(e.start_time - interval '25 minutes', 'HH24:MI'))
           when 'location' then jsonb_build_object('location', 'Field 9')
           when 'notes' then jsonb_build_object('notes', 'Bring water')
         end
    from app.team_event e where e.id = tests.e1() $f$;
-- '<null>' for event = null, 'NOROW' when the post is not returned, else the value at the path ('cancel' is printed as json, so json null reads 'null')
create function tests.ev113(p_who text, p_post uuid, p_expr text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce((select case when event is null or event = 'null'::jsonb then '<null>' else (%s)::text end
                                                       from app.chat_post(%L)), 'NOROW')$q$, p_expr, p_post)) $f$;
-- cancel reason|reasonText|afterPost, and changed
create function tests.state113(p_who text, p_post uuid) returns text language sql as $f$
  select tests.ev113(p_who, p_post, $e$concat_ws('|', event ->> 'cancelled',
           case when event -> 'cancel' = 'null'::jsonb then 'none'
                else concat_ws(':', event #>> '{cancel,reason}', coalesce(event #>> '{cancel,reasonText}', '-'), event #>> '{cancel,afterPost}') end,
           event ->> 'changed', event ->> 'location')$e$) $f$;
create function tests.loc113(p_event uuid) returns text language sql security definer as $f$ select location from app.team_event where id = p_event $f$;

-- the touch: which posts moved `rev`, and whether seq and version stayed
create table tests.snap113 (label text, id uuid, seq bigint, rev bigint, version int);
create table tests.live113 (team uuid);
-- A1 (luis) and A2 (alice) about E1, R about E1 and removed, G about the Navy game, U about nothing, W about a Wim practice. Then every rev is noted
-- and app.chat_live is replaced by a recorder (all of it is undone by tests.rb).
create function tests.world113() returns void language plpgsql as $f$
declare v uuid;
begin
  perform tests.snd113('luis', 'Navy', 'A1', tests.e1());
  perform tests.snd113('alice', 'Navy', 'A2', tests.e1());
  v := tests.snd113('luis', 'Navy', 'R', tests.e1());
  perform tests.authenticate_as_adult('luis');
  perform app.remove_chat_post(v, null);
  perform tests.become_owner();
  perform tests.snd113('luis', 'Navy', 'G', tests.game_id('Navy'));
  perform tests.snd113('luis', 'Navy', 'U', null);
  perform tests.snd113('pia', 'Wim', 'W', tests.practice_id('Wim', 1));
  insert into tests.snap113
    select x.label, p.id, p.seq, p.rev, p.version
      from (values ('A1', tests.chat_id('Navy', 'luis', 'A1')), ('A2', tests.chat_id('Navy', 'alice', 'A2')), ('R', tests.chat_id('Navy', 'luis', 'R')),
                   ('G', tests.chat_id('Navy', 'luis', 'G')), ('U', tests.chat_id('Navy', 'luis', 'U')), ('W', tests.chat_id('Wim', 'pia', 'W'))) x (label, id)
      join app.chat_post p on p.id = x.id;
  execute $q$create or replace function app.chat_live(p_team uuid) returns void language sql security definer set search_path = ''
             as 'insert into tests.live113 values (p_team)'$q$;
end $f$;
create function tests.moved113() returns text language sql as $f$
  select coalesce(string_agg(s.label, ',' order by s.label), '<none>') from tests.snap113 s join app.chat_post p on p.id = s.id where p.rev > s.rev $f$;
create function tests.kept113() returns text language sql as $f$
  select bool_and(p.seq = s.seq and p.version = s.version)::text from tests.snap113 s join app.chat_post p on p.id = s.id $f$;
create function tests.live_of113() returns text language sql as $f$
  select coalesce(string_agg(distinct case l.team when tests.chat_team('Navy') then 'Navy' when tests.chat_team('Wim') then 'Wim' else 'other' end, ','), '<none>')
    from tests.live113 l $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise: the events the file uses are upcoming, never cancelled and never changed
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*)::text from app.team_event e where e.id in (tests.e1(), tests.game_id('Navy'), tests.practice_id('Wim', 1))
                     and e.cancelled_at is null and e.last_change_at is null and e.starts_at > now()$$), '3', 'premise: three untouched upcoming events');

-- ---------------------------------------------------------------------------------------------------------
-- 2. A1: what a reader of the schedule gets
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.world113()$$, $$tests.state113('alice', tests.id113('A1'))$$),
  'false|none|false|' || tests.loc113(tests.e1()), '[A1] an untouched event: its place, cancel null, changed false');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1())$$, $$tests.state113('alice', tests.id113('A1'))$$),
  'true|lightning:-:true|false|' || tests.loc113(tests.e1()), '[A1] cancelled after the post: reason, afterPost true');
select is(tests.rb($$select tests.cancel113(tests.e1()); select tests.snd113('luis', 'Navy', 'Late', tests.e1(), '1 hour')$$, $$tests.state113('alice', tests.id113('Late'))$$),
  'true|lightning:-:false|false|' || tests.loc113(tests.e1()), '[A1] cancelled before the post was written: afterPost false');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1(), 'other', 'Gym floor wet')$$, $$tests.state113('luis', tests.id113('A1'))$$),
  'true|other:Gym floor wet:true|false|' || tests.loc113(tests.e1()), '[A1] reason "other" carries its text (coach)');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1())$$,
                   $$tests.ev113('alice', tests.id113('A1'), $e$(select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(event -> 'cancel') k)$e$)$$),
  'afterPost,reason,reasonText', '[A1, Principle I] the cancel object is exactly these keys (nothing about who cancelled)');
select is(tests.rb($$select tests.world113(); select tests.change113(tests.e1(), tests.patch113('location'))$$, $$tests.state113('alice', tests.id113('A1'))$$),
  'false|none|true|Field 9', '[A1] changed after the post: changed true and the new place');
select is(tests.rb($$select tests.change113(tests.e1(), tests.patch113('location')); select tests.snd113('luis', 'Navy', 'Late', tests.e1(), '1 hour')$$,
                   $$tests.state113('alice', tests.id113('Late'))$$), 'false|none|false|Field 9', '[A1] changed before the post was written: changed false');
select is(tests.rb($$select tests.world113(); select tests.change113(tests.e1(), tests.patch113('location')); select tests.cancel113(tests.e1(), 'weather')$$,
                   $$tests.state113('alice', tests.id113('A1'))$$), 'true|weather:-:true|true|Field 9', '[A1] changed and then cancelled: both are told');

-- ---------------------------------------------------------------------------------------------------------
-- 3. A2: who gets nothing (the guard is the one of 031)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1());
                     select ops.define_role('chatreader', 'Chat reader', 'Chat readers', 'Reads team chats', 'org', true, null, null, 90::smallint, array['season_setup.read', 'team_chats.read']::app.permission_key[]);
                     select tests.add_staff('Chargers', 'hal', 'olga', 'chatreader', null, null, 'olga_cr')$$,
                   $$tests.ev113('olga', tests.id113('A1'), 'event') || '/' || (tests.ev113('alice', tests.id113('A1'), $e$event ->> 'cancelled'$e$))$$),
  '<null>/true', '[A2, Principle I] a moderator without schedules.read gets event = null on a cancelled event''s post (the guardian gets it)');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1())$$, $$tests.ev113('alice', tests.id113('R'), 'event')$$),
  '<null>', '[A2] a removed post has no event');
select is(tests.rb($$select tests.world113(); select tests.delete113(tests.e1())$$, $$tests.ev113('alice', tests.id113('A1'), 'event')$$),
  '<null>', '[A2] after the event is deleted its post has no event');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1())$$,
                   $$tests.ev113('pia', tests.id113('A1'), 'event') || '/' || tests.ev113('dana', tests.id113('A1'), 'event')$$),
  'NOROW/NOROW', '[A2, Principle I] adults of another organization do not get the post at all');

-- ---------------------------------------------------------------------------------------------------------
-- 4. A3: the touch
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.e1())$$,
                   $$concat_ws('/', tests.moved113(), tests.kept113(), tests.live_of113())$$), 'A1,A2/true/Navy',
  '[A3] a cancel moves rev on the event''s unremoved posts only (not the removed one, the game''s, the untagged or the other org''s), keeps seq and version, and signals the room');
select is(tests.rb(format($$select tests.world113(); select tests.change113(tests.e1(), tests.patch113(%L))$$, f),
                   $$concat_ws('/', tests.moved113(), tests.kept113(), tests.live_of113())$$), 'A1,A2/true/Navy',
          '[A3] a change of ' || f || ' does the same')
  from unnest(array['date', 'startTime', 'endTime', 'arriveTime', 'location']) f;
select is(tests.rb($$select tests.world113(); select tests.change113(tests.e1(), tests.patch113('notes'))$$,
                   $$concat_ws('/', tests.moved113(), tests.live_of113())$$), '<none>/<none>', '[A3] control: a notes-only edit moves nothing and signals nothing');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.practice_id('Wim', 1), 'weather', null, 'pia', 'Wimberley')$$,
                   $$concat_ws('/', tests.moved113(), tests.live_of113())$$), 'W/Wim', '[A3, Principle I] the other org''s cancel touches its own post and room only');
select is(tests.rb($$select tests.world113(); select tests.cancel113(tests.event_id('Gold', 1))$$,
                   $$concat_ws('/', tests.moved113(), tests.live_of113())$$), '<none>/<none>', '[A3] control: an event nobody posted about touches nothing');
select is(tests.rb($$select tests.world113(); select tests.delete113(tests.e1())$$, $$tests.live_of113()$$), 'Navy',
  '[A3] a delete signals the room');

-- no new push, nothing unread: the chat queue gets no row from a change, a cancel or a delete
select is(tests.rb($$select tests.world113(); delete from app.push_outbox; select tests.mark(); select tests.change113(tests.e1(), tests.patch113('location'));
                     select tests.cancel113(tests.e1()); select tests.delete113(tests.game_id('Navy'))$$,
                   $$tests.q('select count(*) from tests.new_chat_outbox()')$$), '0', '[A3, Principle VII] control: no chat push is queued');

select is(tests.q(format($q$select has_function_privilege(%L, 'app.team_event_touch_posts()', 'execute')::text$q$, r)), 'false',
          '[A3] ' || r || ' cannot execute the trigger function')
  from unnest(array['anon', 'authenticated', 'service_role', 'api_service', 'sm_operator']) r;

select * from finish();
rollback;
