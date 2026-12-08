-- 096_chat_isolation.sql  (012 T006, tests-first; SC-003, FR-005, FR-011, FR-025, Principle I; US1, US4; data-model §3.2-3.5, §6, §8 row 096 and "Named checks in 096")
-- Who can read and who can change the chat, persona by persona, on tests.seed_chat with NON-ZERO expected counts. Three orgs: Chargers and Mustangs (in HCYFL) and the standalone
-- Wimberley; four rooms with posts (Navy and Gold in Chargers, Wim in Wimberley, Reg8U in Mustangs) and three more teams with members and no post yet (Navy27, Gold27, K2Navy27, Stars).
-- Four layers: (1) the eight tables x the four operations; (2) every read of §3.5 per room; (3) every command of §3.4 against a room the persona is not in; (4) the sets
-- "teams I can read" per persona across all twelve teams. The expected values are hand counts from helpers-012.sql's header; each table cites the rule it comes from.
-- Rooms by letter: N = Chargers Reg Fall 3rd-4th Navy (6 posts), G = its Gold (1), W = Wimberley 3rd-4th Wim (1), R = Mustangs 8U Reg (1).
-- Every function is named inside a string, so a missing one fails one test and not the file (red state).
begin;
select plan(54);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
-- p_pairs: 'persona=expected'; runs p_fn(persona) for each; '<none>' when all agree, else the disagreements (so one assertion names every wrong persona)
create function tests.cmp096(p_fn text, variadic p_pairs text[]) returns text language plpgsql as $f$
declare v_pair text; v_who text; v_want text; v_have text; v_out text := '';
begin
  foreach v_pair in array p_pairs loop
    v_who := split_part(v_pair, '=', 1);
    v_want := substr(v_pair, length(v_who) + 2);
    execute format('select %s(%L)', p_fn, v_who) into v_have;
    if v_have is distinct from v_want then v_out := v_out || v_who || ': have ' || coalesce(v_have, 'null') || ' want ' || v_want || '; '; end if;
  end loop;
  return coalesce(nullif(v_out, ''), '<none>');
end $f$;
-- rows each persona sees on the six tables with a policy: room/post/mention/reaction/state/report
create function tests.sel096(p_who text) returns text language sql as $f$
  select string_agg(tests.q_as(p_who, 'select count(*) from app.chat_' || t), '/' order by o)
    from unnest(array['room', 'post', 'mention', 'reaction', 'room_state', 'report']) with ordinality as u(t, o) $f$;
-- 'writes refused': the number of cells (3 operations x 8 tables) that are NOT 42501
create function tests.wr096(p_who text) returns text language plpgsql as $f$
declare t text; o text; v_bad int := 0; v_n int := 0;
begin
  foreach t in array array['app.chat_room', 'app.chat_post', 'app.chat_post_history', 'app.chat_mention', 'app.chat_reaction', 'app.chat_room_state', 'app.chat_report', 'app.chat_viewer'] loop
    foreach o in array array['INSERT', 'UPDATE', 'DELETE'] loop
      v_n := v_n + 1;
      if tests.matrix_check(p_who, t, o, '42501') <> '42501' then v_bad := v_bad + 1; end if;
    end loop;
  end loop;
  return v_n || '/' || v_bad;
end $f$;
-- teams the persona can read among all twelve (authz.can_read_chat)
create function tests.all_teams096() returns uuid[] language plpgsql security definer set search_path = '' as $f$
begin return array(select t.id from app.team t order by t.id); end $f$;
create function tests.rd096(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, 'select count(*) from unnest(tests.all_teams096()) t(id) where authz.can_read_chat(t.id)') $f$;
-- per-room reads for rooms N, G, W, R: header rows; posts (anchor latest); people; changes since 0
create function tests.reads096(p_who text) returns text language plpgsql as $f$
declare r text; h text[] := '{}'; p text[] := '{}'; u text[] := '{}'; c text[] := '{}';
begin
  foreach r in array array['Navy', 'Gold', 'Wim', 'Reg8U'] loop
    h := h || tests.q_as(p_who, format('select count(*) from app.chat_room_header(tests.chat_team(%L))', r));
    p := p || tests.q_as(p_who, format($q$select count(*) from app.chat_posts(tests.chat_team(%L), null::bigint, null::bigint, null::uuid, 'latest', 100, now())$q$, r));
    u := u || tests.q_as(p_who, format('select count(*) from app.chat_room_people(tests.chat_team(%L))', r));
    c := c || tests.q_as(p_who, format('select count(*) from app.chat_changes(tests.chat_team(%L), 0::bigint, 200, now())', r));
  end loop;
  return 'h' || array_to_string(h, ',') || ';p' || array_to_string(p, ',') || ';u' || array_to_string(u, ',') || ';c' || array_to_string(c, ',');
end $f$;
-- expected reads for a set of readable rooms, from the room table: posts N 6, G 1, W 1, R 1 (data-model world: 6+1+1+1); people N 5 (luis, kendra, hal who posted, alice, bob),
-- G 3 (ray, ida, alice), W 3 (pia who posted, alice, bob), R 1 (dana); changes = posts (every post has rev > 0, removed and edited ones included)
create function tests.exp096(p_rooms text) returns text language sql as $f$
  select 'h' || array_to_string(array[(position('N' in p_rooms) > 0)::int, (position('G' in p_rooms) > 0)::int, (position('W' in p_rooms) > 0)::int, (position('R' in p_rooms) > 0)::int], ',')
      || ';p' || array_to_string(array[(position('N' in p_rooms) > 0)::int * 6, (position('G' in p_rooms) > 0)::int, (position('W' in p_rooms) > 0)::int, (position('R' in p_rooms) > 0)::int], ',')
      || ';u' || array_to_string(array[(position('N' in p_rooms) > 0)::int * 5, (position('G' in p_rooms) > 0)::int * 3, (position('W' in p_rooms) > 0)::int * 3, (position('R' in p_rooms) > 0)::int], ',')
      || ';c' || array_to_string(array[(position('N' in p_rooms) > 0)::int * 6, (position('G' in p_rooms) > 0)::int, (position('W' in p_rooms) > 0)::int, (position('R' in p_rooms) > 0)::int], ',') $f$;
create function tests.rooms096(p_who text) returns text language sql as $f$
  select tests.qrows_as(p_who, 'select team_name || ''/'' || season_name from app.my_chat_rooms(now())') $f$;
-- one command by name against a room label; SQLSTATE or 'none'
create function tests.cmd_sql096(p_cmd text, p_team text) returns text language sql as $f$
  select case p_cmd
    when 'send' then format('select app.send_chat_post(tests.chat_team(%L), gen_random_uuid(), ''hello'', null, ''{}''::uuid[])', p_team)
    when 'edit' then format('select app.edit_chat_post(tests.chat_post(%L, 1), 1, ''hello'', ''{}''::uuid[])', p_team)
    when 'remove' then format('select app.remove_chat_post(tests.chat_post(%L, 1), null)', p_team)
    when 'react' then format('select app.set_chat_reaction(tests.chat_post(%L, 1), ''heart''::app.chat_emoji, true)', p_team)
    when 'read' then format('select app.mark_chat_read(tests.chat_team(%L), tests.chat_seq(tests.chat_post(%L, 1)))', p_team, p_team)
    when 'mute' then format('select app.set_chat_mute(tests.chat_team(%L), true)', p_team)
    when 'report' then format('select app.report_chat_post(gen_random_uuid(), tests.chat_post(%L, 1), null)', p_team)
    when 'close' then format('select app.close_chat_report(tests.chat_org(%L), tests.uid(''seed012:report''), 1)', p_team)
  end $f$;
-- the codes of a comma list of commands, as the persona, rolled back (a command that wrongly succeeds must not leak into the next check)
create function tests.cmds096(p_who text, p_team text, p_cmds text) returns text language plpgsql as $f$
declare c text; v text[] := '{}';
begin
  foreach c in array string_to_array(p_cmds, ',') loop
    v := v || tests.rb('select 1', format('tests.err_as(%L, %L)', p_who, tests.cmd_sql096(c, p_team)));
  end loop;
  return array_to_string(v, ',');
end $f$;
-- all pairs 'persona@Team' must give p_want for p_cmds
create function tests.allcmds096(p_pairs text, p_cmds text, p_want text) returns text language plpgsql as $f$
declare v_pair text; v_have text; v_out text := '';
begin
  foreach v_pair in array string_to_array(p_pairs, ',') loop
    v_have := tests.cmds096(split_part(v_pair, '@', 1), split_part(v_pair, '@', 2), p_cmds);
    if v_have <> p_want then v_out := v_out || v_pair || ': have ' || v_have || ' want ' || p_want || '; '; end if;
  end loop;
  return coalesce(nullif(v_out, ''), '<none>');
end $f$;

-- single-value reads per persona, on Navy's first post (L1) and Navy
create function tests.access096(p_who text) returns text language sql as $f$ select tests.q_as(p_who, 'select app.chat_room_access(tests.chat_team(''Navy''))') $f$;
create function tests.postroom096(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, 'select (app.chat_post_room(tests.chat_post(''Navy'', 1)) = tests.chat_team(''Navy''))::text') $f$;
create function tests.onepost096(p_who text) returns text language sql as $f$ select tests.q_as(p_who, 'select count(*) from app.chat_post(tests.chat_post(''Navy'', 1))') $f$;
create function tests.reactors096(p_who text) returns text language sql as $f$ select tests.q_as(p_who, 'select count(*) from app.chat_post_reactors(tests.chat_post(''Navy'', 1))') $f$;
create function tests.reportdetail096(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, 'select count(*) from app.chat_report_detail(tests.chat_org(''Navy''), tests.uid(''seed012:report''), now())') $f$;
-- rows of every room read that carry replaced or removed text, a remover, history or a report note, in Navy (0 expected for everyone)
create function tests.leak096(p_who text) returns text language sql as $f$
  select tests.q_as(p_who, $q$select count(*) from (
            select to_jsonb(x)::text t from app.chat_posts(tests.chat_team('Navy'), null::bigint, null::bigint, null::uuid, 'latest', 100, now()) x
            union all select to_jsonb(x)::text from app.chat_changes(tests.chat_team('Navy'), 0::bigint, 200, now()) x
            union all select to_jsonb(x)::text from app.chat_room_header(tests.chat_team('Navy')) x
            union all select to_jsonb(x)::text from app.chat_room_people(tests.chat_team('Navy')) x
            union all select to_jsonb(x)::text from app.chat_post(tests.chat_post('Navy', 3)) x
            union all select to_jsonb(x)::text from app.chat_post(tests.chat_post('Navy', 5)) x
            union all select to_jsonb(x)::text from app.chat_post(tests.chat_post('Navy', 4)) x
            union all select to_jsonb(x)::text from app.chat_post_reactors(tests.chat_post('Navy', 1)) x) s
          where s.t like '%at 5 on Thursday%' or s.t like '%210-555-0142%' or s.t like '%removed_by%' or s.t like '%history%' or s.t like '%Not appropriate%' or s.t like '%reporter%'$q$) $f$;
-- 'rows the persona got' from the detail read of a report on Navy's edited post, made and then removed inside the rolled-back block
create function tests.detail096(p_who text, p_field text) returns text language plpgsql as $f$
begin
  return tests.rb(
    $s$select tests.authenticate_as_adult('bob'); select app.report_chat_post(tests.uid('r096a'), tests.chat_post('Navy', 5), 'check this');
       select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_post('Navy', 5), null); select tests.become_owner()$s$,
    format($c$tests.q_as(%L, 'select %s from app.chat_report_detail(tests.chat_org(''Navy''), tests.uid(''r096a''), now())')$c$, p_who, p_field));
end $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select (select count(*) from app.chat_room) || '/' || (select count(*) from app.chat_post) || '/' || (select count(*) from app.chat_mention) || '/' || (select count(*) from app.chat_reaction)
                    || '/' || (select count(*) from app.chat_room_state) || '/' || (select count(*) from app.chat_report) || '/' || (select count(*) from app.chat_post_history)$$), '4/9/1/3/7/1/2',
  'premise: the world holds 4 rooms, 9 posts, 1 mention, 3 reactions, 7 state rows, 1 report and 2 history rows (counted as the owner), so the zero cells below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 2. the eight tables x four operations (SC-003)
-- ---------------------------------------------------------------------------------------------------------
-- SELECT through the policies: chat_room, chat_post, chat_mention, chat_reaction by an admin's FRESH team_chats.read (data-model §2.6), chat_room_state by the adult's own row,
-- chat_report by a fresh chat_reports.manage. Columns: room/post/mention/reaction/room_state/report.
--   hal and ida (Chargers, fresh): rooms Navy+Gold = 2; posts 6 (Navy) + 1 (Gold) = 7; mention K1->luis 1; reactions on L1 = 3; report 1. Their own state rows: hal posted H1 so 1; ida never posted: 0.
--   dana (Mustangs, fresh): room Reg8U 1, post D1 1, her own state 1. pia (Wimberley, fresh): room Wim 1, post W1 1, own state 1.
--   hal_stale and hal_nocheck are hal's sessions without a fresh check: no admin policy applies (0), but the state row is the adult's own and a stale session is still a session: 1.
--   jon (Mustangs admin, no factor): 0. Members read through definer functions, never the tables: luis 0 rooms, own state 1 (he posted and muted); kendra 1; alice 1; ray 1 (Gold);
--   bob 0 (reactions and a report write no state row).
select is(tests.cmp096('tests.sel096', 'hal=2/7/1/3/1/1', 'ida=2/7/1/3/0/1', 'dana=1/1/0/0/1/0', 'pia=1/1/0/0/1/0', 'hal_stale=0/0/0/0/1/0', 'hal_nocheck=0/0/0/0/1/0', 'jon=0/0/0/0/0/0'),
  '<none>', '[SC-003, Principle I] admins read the six tables of their own org only, under a fresh check; a stale or unchecked session reads none of the admin tables');
select is(tests.cmp096('tests.sel096', 'luis=0/0/0/0/1/0', 'kendra=0/0/0/0/1/0', 'alice=0/0/0/0/1/0', 'bob=0/0/0/0/0/0', 'ray=0/0/0/0/1/0'),
  '<none>', '[ADR 0015] members never read the chat tables (they read through the definer functions): zero rows, plus their own state row if they have one');
select is(tests.cmp096('tests.sel096', 'gus=0/0/0/0/0/0', 'olga=0/0/0/0/0/0', 'rex=0/0/0/0/0/0', 'cody=0/0/0/0/0/0', 'priya=0/0/0/0/0/0', 'tom=0/0/0/0/0/0', 'carla=0/0/0/0/0/0', 'evan=0/0/0/0/0/0',
                          'fay=0/0/0/0/0/0', 'kim=0/0/0/0/0/0', 'lee=0/0/0/0/0/0', 'mia=0/0/0/0/0/0', 'nina=0/0/0/0/0/0', 'alice_revoked=0/0/0/0/0/0'),
  '<none>', '[SC-003] outsiders (a removed guardian, no role, ended assignments, registrar, treasurer, a league admin, a removed admin, pending invites, no profile, a revoked session) read nothing');
select is(tests.qrows($$select distinct tests.q_as(p, 'select count(*) from app.chat_post_history') || '/' || tests.q_as(p, 'select count(*) from app.chat_viewer')
                         from unnest(array['hal', 'ida', 'luis', 'kendra', 'alice', 'bob', 'dana', 'pia', 'ray', 'jon', 'gus', 'carla']) p$$),
  'ERROR:42501/ERROR:42501', '[FR-011, ADR 0015] chat_post_history and chat_viewer are not readable by any persona, admins included (no grant): 42501, not an empty set');
select is(tests.qrows($$select distinct tests.q_as(p, 'select count(*) from app.chat_post_history') from unnest(array['anon', 'service_role', 'sm_operator', 'api_service']) p$$), 'ERROR:42501',
  '[FR-011] nor by anon, service_role, sm_operator or api_service');
select is(tests.cmp096('tests.wr096', 'hal=24/0', 'ida=24/0', 'dana=24/0', 'pia=24/0', 'luis=24/0', 'alice=24/0', 'bob=24/0', 'gus=24/0', 'jon=24/0', 'hal_stale=24/0'),
  '<none>', '[SC-003, Principle IV] INSERT, UPDATE and DELETE on all eight tables are 42501 for every persona: 24 cells each, none allowed (writes go only through the commands)');
select is(tests.cmp096('tests.wr096', 'anon=24/0', 'service_role=24/0', 'sm_operator=24/0', 'api_service=24/0'),
  '<none>', '[SC-003] and for anon, service_role, sm_operator and api_service (the dispatcher updates push_outbox, never a chat table)');
select is(tests.qrows($$select distinct tests.q_as(p, 'select count(*) from app.chat_post') from unnest(array['anon', 'service_role', 'sm_operator', 'api_service']) p$$), 'ERROR:42501',
  '[SC-003] and they cannot read a chat table either');

-- ---------------------------------------------------------------------------------------------------------
-- 3. the teams a persona can read, across all twelve teams (named checks in 096)
-- ---------------------------------------------------------------------------------------------------------
-- authz.can_read_chat over every team of the world (Chargers 8: Fall 2027 Gold, Navy, White [archived], K-2nd Navy; Reg Fall Gold, Navy, White, 5th Navy; Mustangs 2; Rams 1; Wimberley 1).
--   hal: every Chargers team, archived included = 8 (data-model §3.2: a fresh team_chats.read reads any team of the org). ida: Chargers 8 + Rams Mini Stars 1 = 9 (admin of both; her
--   member teams Gold and K-2nd Navy are among them). dana: Mustangs' two teams as an admin (8U Reg is also hers as a guardian) = 2. pia: Wimberley's one team = 1.
--   luis: Navy of Reg Fall and of Fall 2027 (head of both) = 2; kendra the same; ray: Gold (Reg Fall), Gold (Fall 2027), Mini Stars = 3; alice: Navy and Wim (C1), Gold (C4) = 3;
--   bob: Navy and Wim = 2; priya: K-2nd Navy of Fall 2027 (assistant, coach role) = 1. Everyone else 0: gus (removed guardian), olga, rex and cody (ended assignments), tom, carla,
--   evan, fay, kim, lee, mia, jon (admin without a fresh check: the admin reach needs it), hal_stale, hal_nocheck, alice_revoked, nina.
select is(tests.cmp096('tests.rd096', 'hal=8', 'ida=9', 'dana=2', 'pia=1', 'jon=0', 'hal_stale=0', 'hal_nocheck=0'), '<none>',
  '[SC-003, FR-001] admins read every team of their own org (archived teams included) and no other org''s; without a fresh check they read none');
select is(tests.cmp096('tests.rd096', 'luis=2', 'kendra=2', 'ray=3', 'alice=3', 'bob=2', 'priya=1'), '<none>',
  '[SC-003, FR-001] members read exactly the teams they are on: a coach''s assignments, a guardian''s children''s teams (alice: Navy and Wim for C1, Gold for C4; bob: Navy and Wim)');
select is(tests.cmp096('tests.rd096', 'gus=0', 'olga=0', 'rex=0', 'cody=0', 'tom=0', 'carla=0', 'evan=0', 'fay=0', 'kim=0', 'lee=0', 'mia=0', 'nina=0', 'alice_revoked=0'), '<none>',
  '[SC-003] a removed guardian, no role, ended assignments, a treasurer, a league admin, a removed admin, pending invites, no profile and a revoked session read no team');

-- ---------------------------------------------------------------------------------------------------------
-- 4. every read of §3.5 per room (header, posts, people, changes), by room letter
-- ---------------------------------------------------------------------------------------------------------
select is(tests.cmp096('tests.reads096', 'luis=' || tests.exp096('N'), 'kendra=' || tests.exp096('N'), 'ray=' || tests.exp096('G')), '<none>',
  '[SC-003, FR-005] a coach reads the header, posts, people and changes of their own team''s room and of no other (luis, kendra: Navy; ray: Gold)');
select is(tests.cmp096('tests.reads096', 'alice=' || tests.exp096('NGW'), 'bob=' || tests.exp096('NW')), '<none>',
  '[SC-003, FR-005, FR-001] a guardian reads the rooms of their children''s teams: alice Navy, Gold and Wim; bob Navy and Wim (not Gold: C4 is alice''s alone); neither reads Reg8U');
select is(tests.cmp096('tests.reads096', 'hal=' || tests.exp096('NG'), 'ida=' || tests.exp096('NG')), '<none>',
  '[SC-003, US4-1] an org admin reads every room of the org (Navy 6 posts, Gold 1) and no other org''s (not Wim, not Reg8U)');
select is(tests.cmp096('tests.reads096', 'dana=' || tests.exp096('R'), 'pia=' || tests.exp096('W')), '<none>',
  '[SC-003] the admins of the other two orgs read their own org''s room only; dana''s own child''s team is a Mustangs team: still R only, never Navy');
select is(tests.cmp096('tests.reads096', 'gus=' || tests.exp096(''), 'olga=' || tests.exp096(''), 'rex=' || tests.exp096(''), 'cody=' || tests.exp096(''), 'priya=' || tests.exp096(''),
                       'tom=' || tests.exp096(''), 'carla=' || tests.exp096(''), 'evan=' || tests.exp096(''), 'fay=' || tests.exp096(''), 'jon=' || tests.exp096(''),
                       'kim=' || tests.exp096(''), 'lee=' || tests.exp096(''), 'mia=' || tests.exp096(''), 'hal_stale=' || tests.exp096(''), 'hal_nocheck=' || tests.exp096('')), '<none>',
  '[SC-003] gus, olga, rex, cody, priya, tom, carla and every other outsider read 0 posts, 0 people and 0 changes and get no header; hal without a fresh check gets none either');
select is(tests.q_as('priya', $$select count(*) from app.chat_room_header(tests.chat_team('K2Navy27'))$$) || '/' || tests.q_as('priya', $$select count(*) from app.chat_posts(tests.chat_team('K2Navy27'), null::bigint, null::bigint, null::uuid, 'latest', 100, now())$$),
  '1/0', '[FR-001, FR-002] priya is a coach of K-2nd Navy (Fall 2027): she reads that room (header 1, no post yet, no chat_room row needed), which is why "0 posts" holds for her');
select is(tests.q_as('luis', $$select (access || '/' || my_place || '/' || coalesce(my_tag, '-') || '/' || can_post::text) from app.chat_room_header(tests.chat_team('Navy27'))$$),
  'member/team_staff/Head coach/true', '[FR-002, FR-023] a room with no post and no chat_room row still has a header for its members (luis, head of Navy of Fall 2027)');
select is(tests.q_as('hal', $$select (access || '/' || my_place || '/' || my_tag || '/' || can_post::text || '/' || can_moderate::text) from app.chat_room_header(tests.chat_team('Gold'))$$),
  'moderator/org_moderator/Admin/true/true', '[US4-2, FR-003] an admin reading a room they are not in: access moderator, posts as org_moderator with the tag Admin');
select is(tests.q_as('ida', $$select (access || '/' || my_place || '/' || my_tag) from app.chat_room_header(tests.chat_team('Gold'))$$), 'member/team_staff/Coach',
  '[FR-023, US4] ida is an admin and an assistant coach of Gold: the member place wins (team_staff, the role''s own label Coach, not Head coach and not Admin)');
select is(tests.q_as('ida', $$select count(*) from app.chat_room_header(tests.chat_team('Stars'))$$) || '/' || tests.q_as('hal', $$select count(*) from app.chat_room_header(tests.chat_team('Stars'))$$), '1/0',
  '[SC-003] ida is also an admin of Rams and reads its Mini Stars room; hal, who is not a Rams admin, does not');

-- ---------------------------------------------------------------------------------------------------------
-- 5. the rooms list (my_chat_rooms): members' rooms, plus an admin's rooms they have posted in
-- ---------------------------------------------------------------------------------------------------------
-- luis, kendra: Navy of Reg Fall and of Fall 2027. ray: Gold x2 and Mini Stars. ida: Gold and K-2nd Navy as a member; an admin's other rooms are listed only once they have posted (she
-- has not). hal: Navy, where he posted H1. pia: Wim (posted). dana: Reg8U as a member. alice: Navy, Wim, Gold. bob: Navy, Wim. priya: K-2nd Navy (Fall 2027).
select is(tests.cmp096('tests.rooms096',
    'luis=' || tests.srt('3rd–4th Navy/Reg Fall', '3rd–4th Navy/Fall 2027'), 'kendra=' || tests.srt('3rd–4th Navy/Reg Fall', '3rd–4th Navy/Fall 2027'),
    'ray=' || tests.srt('3rd–4th Gold/Reg Fall', '3rd–4th Gold/Fall 2027', 'Mini Stars/Fall 2027 Cheer'), 'ida=' || tests.srt('3rd–4th Gold/Reg Fall', 'K–2nd Navy/Fall 2027'),
    'hal=3rd–4th Navy/Reg Fall', 'pia=3rd–4th Wim/Reg Fall', 'dana=8U Reg/Reg Fall',
    'alice=' || tests.srt('3rd–4th Navy/Reg Fall', '3rd–4th Wim/Reg Fall', '3rd–4th Gold/Reg Fall'), 'bob=' || tests.srt('3rd–4th Navy/Reg Fall', '3rd–4th Wim/Reg Fall'), 'priya=K–2nd Navy/Fall 2027'),
  '<none>', '[US1-2, US4-1, FR-003] the Chat tab lists the rooms a person is in, and an admin only the rooms they have posted in; nobody gets another org''s room');
select is(tests.cmp096('tests.rooms096', 'gus=<none>', 'olga=<none>', 'rex=<none>', 'cody=<none>', 'tom=<none>', 'carla=<none>', 'evan=<none>', 'fay=<none>', 'jon=<none>', 'kim=<none>', 'hal_nocheck=3rd–4th Navy/Reg Fall'),
  '<none>', '[SC-003, US1-1, research R18] outsiders list nothing; hal on a session without a fresh check still lists the room he posted in (needs_check, he is shown the Go to Admin sentence)');
select is(tests.q_as('hal_nocheck', $$select needs_check::text from app.my_chat_rooms(now())$$) || '/' || tests.q_as('hal', $$select needs_check::text from app.my_chat_rooms(now())$$), 'true/false',
  '[research R18] needs_check is true for the admin-only room without a fresh check and false with one');
select is(tests.q_as('luis', $$select (muted::text || '/' || mention::text) from app.my_chat_rooms(now()) where team_id = tests.chat_team('Navy')$$), 'true/false',
  '[US1-10, FR-018] luis muted Navy: the row says muted (his mention counts only once unread; none is unread in this world)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. every command of §3.4 against a room the persona is not in
-- ---------------------------------------------------------------------------------------------------------
-- The eight commands, in order: send, edit, remove, react, read (mark_chat_read), mute, report, close (close_chat_report). Rolled back one by one (tests.rb), so a command that wrongly
-- succeeds cannot change the world for the next check. SM001 for everyone with no right to the room: existence is never revealed (FR-005).
select is(tests.allcmds096('gus@Navy,olga@Navy,rex@Navy,cody@Navy,priya@Navy,tom@Navy,carla@Navy,evan@Navy,fay@Navy,kim@Navy,lee@Navy,mia@Navy,alice_revoked@Navy',
                           'send,edit,remove,react,read,mute,report,close', 'SM001,SM001,SM001,SM001,SM001,SM001,SM001,SM001'), '<none>',
  '[SC-003, FR-005] gus, olga, rex, cody, priya, tom, carla and the other outsiders get SM001 from every command against Navy (a revoked session too)');
select is(tests.allcmds096('ray@Navy,dana@Navy,pia@Navy,jon@Navy,luis@Gold,kendra@Gold,alice@Reg8U,bob@Gold,hal@Wim,hal@Reg8U,ida@Wim,ida@Reg8U,dana@Gold,pia@Reg8U',
                           'send,edit,remove,react,read,mute,report,close', 'SM001,SM001,SM001,SM001,SM001,SM001,SM001,SM001'), '<none>',
  '[SC-003, FR-005] a member of one room, or an admin of one org, gets SM001 from every command against another room: ray on Navy, luis on Gold, bob on Gold (C4 is alice''s), alice on Reg8U, hal on Wimberley''s and Mustangs'' rooms, dana and pia on Chargers'' rooms');
select is(tests.cmds096('jon', 'Reg8U', 'send,edit,remove,react,read,report'), 'SM016,SM001,SM001,SM001,SM001,SM001',
  '[Principle IV, 032] jon is an admin of Mustangs with no second-step factor: sending as an admin needs a fresh check (SM016), and every other command is SM001 because he cannot read the room');
select is(tests.cmds096('hal_stale', 'Navy', 'send,edit,remove,react,read,report,close'), 'SM016,SM001,SM001,SM001,SM001,SM001,SM016',
  '[Principle IV, 032] hal on a stale session: send-as-admin and closing a report are SM016 (held, not fresh); editing, removing, reacting, marking read and reporting are SM001 (he cannot read the room without a fresh check)');
select is(tests.cmds096('hal_nocheck', 'Gold', 'send,edit,remove,react,read,report,close'), 'SM016,SM001,SM001,SM001,SM001,SM001,SM016',
  '[Principle IV, 032] and on a session that never passed a check, in a room he has not posted in');
select is(tests.cmds096('nina', 'Navy', 'send,edit,remove,react,read,mute,report'), 'SM008,SM008,SM008,SM008,SM008,SM008,SM008',
  '[FR-005] a signed-in user with no profile gets SM008 (profile required) from every command, as every command starts with require_actor');
select is(tests.allcmds096('luis@Navy,kendra@Navy,alice@Navy,bob@Navy', 'close', 'SM001'), '<none>',
  '[FR-030, US6] a coach or a guardian cannot close a report (chat_reports.manage is held by org admins only): SM001');
select is(tests.qrows($$select distinct tests.err_as(r, 'select app.send_chat_post(tests.chat_team(''Navy''), gen_random_uuid(), ''hello'', null, ''{}''::uuid[])') from unnest(array['anon', 'service_role', 'sm_operator', 'api_service']) r$$), '42501',
  '[SC-003, 010 P12] the commands are granted to authenticated only: anon, service_role, sm_operator and api_service get 42501');
select is(tests.qrows($$select distinct tests.err_as(r, 'select * from app.my_chat_badge()') || '/' || tests.err_as(r, 'select * from app.chat_posts(tests.chat_team(''Navy''), null::bigint, null::bigint, null::uuid, ''latest'', 10, now())')
                         from unnest(array['anon', 'service_role', 'sm_operator', 'api_service']) r$$), '42501/42501',
  '[SC-003] and so are the reads');

-- ---------------------------------------------------------------------------------------------------------
-- 7. typing, presence, access, post lookup, reactors
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select distinct tests.q_as(p, 'select app.chat_typing(tests.chat_team(''Navy''))') from unnest(array['gus', 'olga', 'rex', 'cody', 'priya', 'tom', 'carla', 'evan', 'fay', 'ray', 'dana', 'pia', 'kim']) p$$), 'false',
  '[FR-014, FR-005] chat_typing returns false (and notifies nobody) for everyone who cannot post in the room');
select is(tests.q_as('hal_stale', $$select app.chat_typing(tests.chat_team('Navy'))$$), 'false', '[Principle IV] an admin without a fresh check cannot post, so cannot type');
select is(tests.q_as('alice', $$select app.chat_typing(tests.chat_team('Navy'))$$) || '/' || tests.q_as('hal', $$select app.chat_typing(tests.chat_team('Navy'))$$), 'true/true',
  '[FR-014] a member and a fresh admin can type: true');
select is(tests.qrows($$select distinct tests.q_as(p, 'select can_read::text || ''/'' || can_post::text from app.chat_watch(tests.chat_team(''Navy''), tests.uid(''v096''))') from unnest(array['gus', 'olga', 'ray', 'dana', 'pia', 'hal_stale']) p$$),
  'false/false', '[research R5, FR-005] chat_watch for someone who cannot read the room answers (false, false) and leaves no presence row');
select is(tests.q_as('luis', $$select can_read::text || '/' || can_post::text from app.chat_watch(tests.chat_team('Navy'), tests.uid('v096l'))$$), 'true/true', '[research R5] and (true, true) for a member of a live room');
select is(tests.q($$select count(*) from app.chat_viewer$$), '1', 'control: exactly one presence row exists after the checks above (luis''s), written by chat_watch for a reader only');
select is(tests.cmp096('tests.access096', 'luis=member', 'alice=member', 'hal=moderator', 'ida=moderator', 'hal_stale=needs_check', 'hal_nocheck=needs_check', 'gus=<null>', 'dana=<null>', 'pia=<null>', 'jon=<null>', 'tom=<null>', 'carla=<null>'),
  '<none>', '[data-model §3.3] chat_room_access on Navy: member, moderator, needs_check (held, not fresh) or null; null for an admin of another org, as for a team that does not exist');
select is(tests.cmp096('tests.postroom096', 'luis=true', 'alice=true', 'hal=true', 'hal_stale=true', 'gus=<null>', 'dana=<null>', 'pia=<null>', 'ray=<null>', 'bob=true'), '<none>',
  '[data-model §3.5] chat_post_room names the team for anyone with access, an admin without a fresh check included (the push resolver), and nothing for anyone else');
select is(tests.cmp096('tests.onepost096', 'luis=1', 'alice=1', 'bob=1', 'hal=1', 'ida=1', 'hal_stale=0', 'gus=0', 'dana=0', 'pia=0', 'ray=0', 'kim=0'), '<none>',
  '[data-model §3.5] chat_post(post) is one row for a reader and zero rows for anyone else (Navy''s first post)');
select is(tests.cmp096('tests.reactors096', 'luis=3', 'alice=3', 'hal=3', 'gus=0', 'dana=0', 'ray=0', 'hal_stale=0'), '<none>',
  '[FR-012, data-model §3.5] who reacted to the first post: 3 rows (bob 2, kendra 1) for a reader, 0 for anyone else');

-- ---------------------------------------------------------------------------------------------------------
-- 8. reports: the detail read and what it returns (FR-011, FR-030)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.cmp096('tests.reportdetail096', 'hal=1', 'ida=1', 'hal_stale=0', 'hal_nocheck=0', 'luis=0', 'kendra=0', 'alice=0', 'bob=0', 'dana=0', 'pia=0', 'jon=0', 'gus=0', 'carla=0', 'tom=0', 'priya=0'), '<none>',
  '[FR-030, US6] the reported post''s detail: one row for an admin of the org holding chat_reports.manage under a fresh check; zero rows for the sender (kendra), the reporter (bob), every coach, guardian and outsider, and another org''s admin');
select is(tests.q_as('hal', format($$select count(*) from app.chat_report_detail(%L, tests.uid('seed012:report'), now())$$, tests.org_id('Mustangs'))) || '/'
          || tests.q_as('dana', format($$select count(*) from app.chat_report_detail(%L, tests.uid('seed012:report'), now())$$, tests.org_id('Mustangs'))), '0/0',
  '[SC-003] the same report asked through another org''s id returns zero rows for the Chargers admin, and for the Mustangs admin');
select is(tests.detail096('hal', $$earlier_texts::text like ''%Practice is at 5 on Thursday%''$$), 'true',
  '[FR-011, US6-4] the detail of a reported edited post shows its earlier text (oldest first), to the admin who handles reports: the only read of chat_post_history');
select is(tests.detail096('hal', $$removed::text || ''/'' || coalesce(current_text, ''null'') || ''/'' || (removed_text like ''%5:30 on Thursday%'')::text$$), 'true/null/true',
  '[FR-011] after removal the detail has no current text and the text as it was when removed (removed_text)');
select is(tests.detail096('ida', 'count(*)'), '1', '[FR-011] ida, the other admin holding chat_reports.manage, reads it too');
select is(tests.detail096('luis', 'count(*)') || '/' || tests.detail096('alice', 'count(*)') || '/' || tests.detail096('bob', 'count(*)') || '/' || tests.detail096('kendra', 'count(*)'), '0/0/0/0',
  '[FR-011, FR-030] the removing head coach, the author, the reporter and a coach never read earlier or removed text: zero rows');

-- ---------------------------------------------------------------------------------------------------------
-- 9. no read returns history text, the remover or a reporter, except chat_report_detail (FR-011, data-model §3.5 "Never returned")
-- ---------------------------------------------------------------------------------------------------------
-- The rows of every read as JSON, searched for the replaced text of A3 ("at 5 on Thursday"), the removed text of A2 ("210-555-0142"), a removed_by or history key, the report note
-- and a reporter key.
select is(tests.q_as('hal', $$select count(*) from app.chat_posts(tests.chat_team('Navy'), null::bigint, null::bigint, null::uuid, 'latest', 100, now())$$), '6',
  'control: hal reads all six Navy posts, so the search below looks at real rows');
select is(tests.cmp096('tests.leak096', 'hal=0', 'ida=0', 'luis=0', 'kendra=0', 'alice=0', 'bob=0'), '<none>',
  '[FR-011, FR-030] no read of the room returns replaced or removed text, who removed a post, history or a reporter, for any of them (hal and ida read the most)');

-- review fix T108: a report on a post the caller sent is hidden from the caller (the policy goes through a definer helper), still shown to the other admin
select is(tests.rb($s$insert into app.chat_report (id, post_id, team_id, organization_id, reporter_adult_id, reporter_place)
                         select tests.uid('r108'), p.id, p.team_id, p.organization_id, tests.uid('bob'), 'family'
                           from app.chat_post p where p.sender_adult_id = tests.uid('hal') order by p.seq limit 1$s$,
                   $$tests.q_as('hal', 'select count(*) from app.chat_report where id = tests.uid(''r108'')') || '/' || tests.q_as('ida', 'select count(*) from app.chat_report where id = tests.uid(''r108'')')$$),
  '0/1', '[T108] hal does not see a report on his own post; ida does');

select * from finish();
rollback;
