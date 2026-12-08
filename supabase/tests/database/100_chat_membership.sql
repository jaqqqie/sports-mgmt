-- 100_chat_membership.sql  (012 T010, tests-first; FR-001, FR-002, FR-003, FR-020, FR-021, FR-022, FR-023, US5, SC-003, Principle I; data-model §3.1 (chat_member_rooms, chat_people), §3.2, §8 row 100; research R9, R14; plan Risk R2 and LG1)
-- LG1 / Risk R2: a person reads a room, has it in their rooms list, and is in its people list in the SAME cases, on the seed and after each change that adds or takes away a way into a room.
-- Per persona, over all twelve teams of the world:
--   A = the teams where authz.can_read_chat is true (as the persona);   B = the teams in app.my_chat_rooms (as the persona);   C = the teams whose app.chat_people has the persona (internal, as the owner).
-- For everyone who is not an org admin A = B = C. For an admin with a fresh check B = C (members, plus rooms where they have posted) and A is every team of the org on top.
-- Each change below is made through the public commands (the way a person would be taken into or out of a room) and the three sets are read again IN THE SAME TRANSACTION: no access the same
-- statement it happens (LG1). Then: archived season or team (read yes, post no), an admin who posted and loses the admin role, an admin who also coaches (team_staff, once), a parent who is
-- also a coach (staff wins, once), a second child on the same team and a coach re-assigned (Risk R14's joined_at cases).
-- Labels: Navy = Chargers Reg Fall 3rd-4th Navy; Navy27 = its Fall 2027 namesake; K2Navy27 = Fall 2027 K-2nd Navy; Gold, Gold27, White, White27 (archived), 5thNavy; Wim; Reg8U; Mustang27 (8U Navy, Fall 2027); Stars.
-- World: seed_all_012. Every object is named inside a string (red state).
begin;
select plan(38);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
create function tests.all_teams100() returns uuid[] language plpgsql security definer set search_path = '' as $f$
begin return array(select t.id from app.team t order by t.id); end $f$;
create function tests.lab100(p_id uuid) returns text language sql stable as $f$
  select case p_id when tests.chat_team('Navy') then 'Navy' when tests.chat_team('Gold') then 'Gold' when tests.chat_team('White') then 'White' when tests.chat_team('Wim') then 'Wim'
    when tests.chat_team('Reg8U') then 'Reg8U' when tests.chat_team('Navy27') then 'Navy27' when tests.chat_team('Gold27') then 'Gold27' when tests.chat_team('K2Navy27') then 'K2Navy27'
    when tests.chat_team('White27') then 'White27' when tests.chat_team('Stars') then 'Stars' when tests.chat_team('Mustang27') then 'Mustang27' when tests.tm('5thNavy') then '5thNavy' else 'unknown' end $f$;
create function tests.sets100(p_who text) returns text language plpgsql as $f$
declare a text; b text; c text;
begin
  a := tests.q_as(p_who, $q$select coalesce(string_agg(tests.lab100(t.id), ',' order by tests.lab100(t.id) collate "C"), '-') from unnest(tests.all_teams100()) t(id) where authz.can_read_chat(t.id)$q$);
  b := tests.q_as(p_who, $q$select coalesce(string_agg(tests.lab100(team_id), ',' order by tests.lab100(team_id) collate "C"), '-') from app.my_chat_rooms(now())$q$);
  c := tests.q(format($q$select coalesce(string_agg(tests.lab100(t.id), ',' order by tests.lab100(t.id) collate "C"), '-') from unnest(tests.all_teams100()) t(id)
                          where exists (select 1 from app.chat_people(t.id) p where p.adult_id = tests.uid(%L))$q$, case when p_who in ('hal_stale', 'hal_nocheck') then 'hal' else p_who end));   -- the same adult, another session
  return a || '|' || b || '|' || c;
end $f$;
-- 'persona=expected' pairs, '<none>' or the disagreements
create function tests.cmp100(p_fn text, variadic p_pairs text[]) returns text language plpgsql as $f$
declare v_pair text; v_who text; v_have text; v_out text := '';
begin
  foreach v_pair in array p_pairs loop
    v_who := split_part(v_pair, '=', 1);
    execute format('select %s(%L)', p_fn, v_who) into v_have;
    if v_have is distinct from substr(v_pair, length(v_who) + 2) then v_out := v_out || v_who || ': have ' || coalesce(v_have, 'null') || ' want ' || substr(v_pair, length(v_who) + 2) || '; '; end if;
  end loop;
  return coalesce(nullif(v_out, ''), '<none>');
end $f$;
create function tests.nposts100(p_who text, p_team text default 'Navy') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select count(*) from app.chat_posts(tests.chat_team(%L), null::bigint, null::bigint, null::uuid, 'latest', 100, now())$q$, p_team)) $f$;
create function tests.hdr100(p_who text, p_team text, p_cols text) returns text language sql as $f$
  select tests.q_as(p_who, format('select %s from app.chat_room_header(tests.chat_team(%L))', p_cols, p_team)) $f$;
-- setups
create function tests.hal100(p_sql text) returns text language sql as $f$ select 'select tests.authenticate_as_adult(''hal''); ' || p_sql || '; select tests.become_owner()' $f$;
create function tests.reg100() returns text language sql as $f$ select 'tests.uid(''reg:C1:Chargers:2'')' $f$;
create function tests.moveto100(p_team text) returns text language sql as $f$
  select tests.hal100(format('select app.set_registration_team(tests.org_id(''Chargers''), %s, tests.reg_version(%s), %s)', tests.reg100(), tests.reg100(), case when p_team is null then 'null' else format('tests.chat_team(%L)', p_team) end)) $f$;
create function tests.arch_season100() returns text language sql as $f$
  select tests.hal100('select app.archive_season(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), tests.season_version(''Chargers'', ''Reg Fall''))') $f$;
create function tests.arch_team100() returns text language sql as $f$
  select tests.hal100('select app.archive_team(tests.org_id(''Chargers''), tests.chat_team(''Navy27''), tests.team_version(''Chargers'', ''Fall 2027'', ''3rd–4th Navy''))') $f$;

create function tests.un100(p_who text, p_team text) returns text language sql as $f$
  select tests.q_as(p_who, format('select unread::text from app.my_chat_rooms(now()) where team_id = tests.chat_team(%L)', p_team)) $f$;
create function tests.st100(p_who text, p_team text) returns text language plpgsql as $f$
declare v text;
begin
  select (s.admin_posted_at is not null)::text into v from app.chat_room_state s where s.team_id = tests.chat_team(p_team) and s.adult_id = tests.uid(p_who);
  return case when v = 'false' then '<none>' else coalesce(v, '<none>') end;
end $f$;
create function tests.add100() returns text language sql as $f$ select $s$select tests.add_staff('Chargers', 'hal', 'alice', 'coach', tests.tm('Navy'), 'assistant')$s$ $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. the seed: the three sets agree
-- ---------------------------------------------------------------------------------------------------------
-- Members (A = B = C): luis and kendra Navy + Navy27; ray Gold + Gold27 + Stars; alice Gold (C4) + Navy + Wim (C1); bob Navy + Wim; priya K2Navy27 (a coach of an empty room).
select is(tests.cmp100('tests.sets100', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'kendra=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'ray=Gold,Gold27,Stars|Gold,Gold27,Stars|Gold,Gold27,Stars',
                          'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim', 'bob=Navy,Wim|Navy,Wim|Navy,Wim', 'priya=K2Navy27|K2Navy27|K2Navy27'), '<none>',
  '[LG1, R2, FR-001] on the seed, for coaches and guardians: can_read_chat = the rooms list = chat_people, team by team');
select is(tests.cmp100('tests.sets100', 'gus=-|-|-', 'olga=-|-|-', 'rex=-|-|-', 'cody=-|-|-', 'tom=-|-|-', 'carla=-|-|-', 'evan=-|-|-', 'fay=-|-|-', 'kim=-|-|-', 'lee=-|-|-', 'mia=-|-|-', 'jon=-|-|-'), '<none>',
  '[LG1, SC-003] for everyone with no way into a room the three sets are empty: a removed guardian, no role, ended assignments, treasurer, league admin, pending invites, a removed admin and an admin without a fresh check');
-- Admins with a fresh check: B = C (members, plus rooms they posted in); A adds every team of the org. hal posted in Navy; ida did not post; dana is a member of Reg8U; pia posted in Wim.
select is(tests.cmp100('tests.sets100',
    'hal=5thNavy,Gold,Gold27,K2Navy27,Navy,Navy27,White,White27|Navy|Navy',
    'ida=5thNavy,Gold,Gold27,K2Navy27,Navy,Navy27,Stars,White,White27|Gold,K2Navy27|Gold,K2Navy27',
    'dana=Mustang27,Reg8U|Reg8U|Reg8U', 'pia=Wim|Wim|Wim'), '<none>',
  '[LG1, US4-1, FR-003] admins: can_read_chat covers every team of their orgs (hal 8 Chargers teams; ida those plus Rams'' Mini Stars; dana Mustangs'' two; pia Wimberley''s one); the rooms list and chat_people hold the rooms they are in or posted in');
select is(tests.cmp100('tests.sets100', 'hal_stale=-|Navy|Navy', 'hal_nocheck=-|Navy|Navy'), '<none>',
  '[LG1, research R18] without a fresh check hal reads nothing, but the room he posted in is still in his list (needs_check) and in chat_people (a push can still be queued for him and the claim decides)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. a child taken off, moved, withdrawn or removed: the guardians lose the room in the same statement (LG1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.moveto100(null), $$tests.cmp100('tests.sets100', 'alice=Gold,Wim|Gold,Wim|Gold,Wim', 'bob=Wim|Wim|Wim', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'ray=Gold,Gold27,Stars|Gold,Gold27,Stars|Gold,Gold27,Stars')$$), '<none>',
  '[LG1, FR-021, US5-2] C1 taken off Navy: alice and bob lose Navy in all three views at once (alice keeps Gold for C4 and Wim; bob keeps Wim); the coaches and ray are unchanged');
select is(tests.rb(tests.moveto100(null), $$tests.nposts100('alice') || '/' || tests.nposts100('bob') || '/' || tests.hdr100('alice', 'Navy', 'count(*)') || '/' || tests.nposts100('luis')$$), '0/0/0/6',
  '[LG1, SC-003, FR-021] and they read none of its posts and get no header, the same statement; luis still reads six');
select is(tests.rb(tests.moveto100('Gold'), $$tests.cmp100('tests.sets100', 'alice=Gold,Wim|Gold,Wim|Gold,Wim', 'bob=Gold,Wim|Gold,Wim|Gold,Wim', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27')$$), '<none>',
  '[LG1, US5-2] C1 moved from Navy to Gold: both guardians have Gold (alice already had it through C4) and not Navy');
select is(tests.rb(tests.moveto100('Gold'), $$tests.nposts100('bob', 'Gold') || '/' || tests.nposts100('bob') || '/' || tests.nposts100('ray', 'Gold')$$), '1/0/1',
  '[US5-2] bob reads Gold''s one post and none of Navy''s; ray still reads Gold');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.withdraw_registration(tests.uid('reg:C1:Chargers:2')); select tests.become_owner()$$,
                   $$tests.cmp100('tests.sets100', 'alice=Gold,Wim|Gold,Wim|Gold,Wim', 'bob=Wim|Wim|Wim', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27')$$), '<none>',
  '[LG1, US5-3] the registration withdrawn by a guardian: both guardians lose Navy (the team spot ended); the Wimberley registration is a different room and stays');
select is(tests.rb(tests.hal100('select app.remove_registration(tests.org_id(''Chargers''), tests.uid(''reg:C1:Chargers:2''), tests.reg_version(tests.uid(''reg:C1:Chargers:2'')))'),
                   $$tests.cmp100('tests.sets100', 'alice=Gold,Wim|Gold,Wim|Gold,Wim', 'bob=Wim|Wim|Wim')$$), '<none>',
  '[LG1, US5-3] the registration removed by an admin: the same');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob')); select tests.become_owner()$$,
                   $$tests.cmp100('tests.sets100', 'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim', 'bob=-|-|-')$$), '<none>',
  '[LG1, US5-4] a guardian removed from the child: bob loses every room at once (both of C1''s), alice keeps hers');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob')); select tests.become_owner()$$, $$tests.nposts100('bob') || '/' || tests.nposts100('bob', 'Wim')$$), '0/0',
  '[LG1, FR-021] bob''s next read of either room is empty');
-- coaches
select is(tests.rb(tests.hal100('select app.unassign_staff(tests.org_id(''Chargers''), tests.assignment_id(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''), tests.assignment_version(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))'),
                   $$tests.cmp100('tests.sets100', 'luis=Navy27|Navy27|Navy27', 'kendra=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim')$$), '<none>',
  '[LG1, US5-1] luis unassigned from Navy of Reg Fall: he keeps Navy of Fall 2027 only; kendra and the families are unchanged');
select is(tests.rb(tests.hal100('select app.unassign_staff(tests.org_id(''Chargers''), tests.assignment_id(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''), tests.assignment_version(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''))'),
                   $$tests.nposts100('luis') || '/' || tests.err_as('luis', 'select app.send_chat_post(tests.chat_team(''Navy''), gen_random_uuid(), ''hello'', null, ''{}''::uuid[])')$$), '0/SM001',
  '[LG1, FR-005] and he reads none of its posts and cannot post there, the same statement');
select is(tests.rb(tests.hal100('select app.remove_staff(tests.org_id(''Chargers''), tests.role_membership_id(''kendra'', ''Chargers'', ''coach''), array(select a.id from app.team_assignment a where a.adult_id = tests.uid(''kendra'') and a.status = ''active''))'),
                   $$tests.cmp100('tests.sets100', 'kendra=-|-|-', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27')$$), '<none>',
  '[LG1, US5-1] a coach whose staff role is removed (both assignments end): out of every view; the head coach is unchanged');
-- an admin who posted and loses the admin role
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.remove_admin(tests.membership_id('hal', 'Chargers')); select tests.become_owner()$$,
                   $$tests.cmp100('tests.sets100', 'hal=-|-|-', 'ida=5thNavy,Gold,Gold27,K2Navy27,Navy,Navy27,Stars,White,White27|Gold,K2Navy27|Gold,K2Navy27')$$), '<none>',
  '[LG1, FR-003, US4-4] an admin who has posted loses the admin role: out of A, B and chat_people; his messages stay; the other admin is unchanged');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.remove_admin(tests.membership_id('hal', 'Chargers')); select tests.become_owner()$$,
                   $$tests.q_as('alice', 'select count(*) from app.chat_room_people(tests.chat_team(''Navy'')) where name = ''Hal Hill''') || '/' || tests.q_as('alice', 'select count(*) from app.chat_posts(tests.chat_team(''Navy''), null::bigint, null::bigint, null::uuid, ''latest'', 100, now()) where sender_name = ''Hal Hill''')$$), '0/1',
  '[FR-003, spec Edge Cases] and he is gone from the people list, while his one post stays in the room');

-- ---------------------------------------------------------------------------------------------------------
-- 3. archived season or team: read yes, post no (FR-020, US5-5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.arch_season100(), $$tests.cmp100('tests.sets100', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim', 'bob=Navy,Wim|Navy,Wim|Navy,Wim')$$), '<none>',
  '[FR-002, US5-5] a room of an archived season is still in all three views (archived rooms are included)');
select is(tests.rb(tests.arch_season100(), $$tests.nposts100('alice') || '/' || tests.hdr100('alice', 'Navy', 'can_post::text || ''/'' || can_mute::text || ''/'' || season_archived::text') || '/' || tests.err_as('luis', 'select app.send_chat_post(tests.chat_team(''Navy''), gen_random_uuid(), ''hello'', null, ''{}''::uuid[])')$$),
  '6/false/true/true/SM026', '[FR-020, US5-5] read yes (6 posts), post no (the header says so, the send is SM026); muting stays available');
select is(tests.rb(tests.arch_season100(), $$tests.q_as('luis', 'select authz.can_read_chat(tests.chat_team(''Navy''))::text || ''/'' || authz.can_post_chat(tests.chat_team(''Navy''))::text')$$), 'true/true',
  '[data-model §3.2] authz.can_post_chat ignores archive state (the commands and the header check it separately): true for a member');
select is(tests.rb(tests.arch_team100(), $$tests.cmp100('tests.sets100', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'kendra=Navy,Navy27|Navy,Navy27|Navy,Navy27')$$), '<none>', '[FR-002, US5-5] an archived team''s room is still in all three views');
select is(tests.rb(tests.arch_team100(), $$tests.hdr100('luis', 'Navy27', 'can_post::text || ''/'' || team_archived::text') || '/' || tests.err_as('luis', 'select app.send_chat_post(tests.chat_team(''Navy27''), gen_random_uuid(), ''hello'', null, ''{}''::uuid[])') || '/' || tests.hdr100('luis', 'Navy', 'can_post::text')$$),
  'false/true/SM030/true', '[FR-020] the archived team''s header: cannot post, team_archived; the send is SM030; the same persona''s other room (Navy) is live');
select is(tests.rb(tests.arch_season100(), $$tests.q_as('luis', 'select string_agg(season_name || '':'' || archived::text, '','' order by season_name) from app.my_chat_rooms(now())')$$), 'Fall 2027:false,Reg Fall:true',
  '[US5-5] the Reg Fall room says archived (its season is) and the Fall 2027 room does not: the flag is per room');

-- ---------------------------------------------------------------------------------------------------------
-- 4. one person, two ways in
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) || '/' || min(place::text) || '/' || min(grp) from app.chat_people(tests.chat_team('Gold')) where adult_id = tests.uid('ida')$$), '1/team_staff/1',
  '[FR-023, data-model §3.1] ida is an admin of the org and an assistant coach of Gold: one row in chat_people, as team_staff in group 1 (coaches), never twice');
select is(tests.rb($$select tests.chat_send('ida', 'Gold', 'Ida in Gold')$$, $$tests.q('select count(*) || ''/'' || min(place::text) from app.chat_people(tests.chat_team(''Gold'')) where adult_id = tests.uid(''ida'')') || '/' || tests.st100('ida', 'Gold')$$), '1/team_staff/<none>',
  '[FR-023, FR-003] after she posts in Gold as a member her place is unchanged and admin_posted_at stays unset (she posted as a member, not as an admin)');
select is(tests.rb($$select tests.chat_send('ida', 'Navy', 'Ida in Navy')$$, $$tests.q('select count(*) || ''/'' || min(place::text) || ''/'' || min(grp) from app.chat_people(tests.chat_team(''Navy'')) where adult_id = tests.uid(''ida'')')$$), '1/org_moderator/2',
  '[FR-003, US3-1] in Navy, where she is not a member, her post makes her an org_moderator in group 2 (admins who have posted)');
select is(tests.rb($$select tests.chat_send('ida', 'Navy', 'Ida in Navy')$$, $$tests.cmp100('tests.sets100', 'ida=5thNavy,Gold,Gold27,K2Navy27,Navy,Navy27,Stars,White,White27|Gold,K2Navy27,Navy|Gold,K2Navy27,Navy')$$), '<none>',
  '[LG1] and Navy joins her rooms list and chat_people together (A already had it)');
select is(tests.rb(tests.add100(), $$tests.q('select count(*) || ''/'' || min(place::text) || ''/'' || min(coalesce(tag, ''-'')) from app.chat_people(tests.chat_team(''Navy'')) where adult_id = tests.uid(''alice'')')$$), '1/team_staff/Coach',
  '[FR-023] alice is a parent of C1 and now an assistant coach of Navy: one row in chat_people, team_staff, tag Coach (staff wins the place)');
select is(tests.rb(tests.add100(), $$tests.hdr100('alice', 'Navy', 'my_place::text || ''/'' || my_tag')$$), 'team_staff/Coach', '[FR-023] and she posts there as staff with the role''s label');
select is(tests.rb(tests.add100(), $$tests.cmp100('tests.sets100', 'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim', 'bob=Navy,Wim|Navy,Wim|Navy,Wim')$$), '<none>', '[LG1] the three sets are unchanged by a second way into the same room');
select is(tests.rb(tests.add100() || '; ' || tests.moveto100(null), $$tests.cmp100('tests.sets100', 'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim', 'bob=Wim|Wim|Wim')$$), '<none>',
  '[LG1, R14] and when the child leaves the team alice stays through her coach role while bob, who is only a parent, loses the room: each way is independent');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Risk R14: joined_at, a second child and a coach re-assigned
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select tests.chat_age_paths()', $$tests.un100('alice', 'Navy')$$), '1',
  'control for the next two checks: with every join three days old, alice has one unread post in Navy (hal''s, after her own last post)');
select is(tests.rb('select tests.chat_age_paths(); ' || tests.hal100('select app.set_registration_team(tests.org_id(''Chargers''), tests.uid(''reg:C4:Chargers:1''), tests.reg_version(tests.uid(''reg:C4:Chargers:1'')), tests.chat_team(''Navy''))'),
                   $$tests.un100('alice', 'Navy')$$), '1',
  '[R14, gate Q6] a SECOND child (C4) put on Navy: alice''s joined_at is the earlier of her two paths (C1''s, three days old), so her unread is not reset: still 1 (hal''s post)');
select is(tests.rb('select tests.chat_age_paths(); ' || tests.hal100('select app.set_registration_team(tests.org_id(''Chargers''), tests.uid(''reg:C4:Chargers:1''), tests.reg_version(tests.uid(''reg:C4:Chargers:1'')), tests.chat_team(''Navy''))'),
                   $$tests.cmp100('tests.sets100', 'alice=Navy,Wim|Navy,Wim|Navy,Wim')$$), '<none>',
  '[LG1] C4 moved from Gold to Navy: alice''s only way into Gold ended, so Gold leaves all three views while Navy (now through two children) and Wim stay');
select is(tests.rb('select tests.chat_age_paths(); ' || tests.hal100('select app.unassign_staff(tests.org_id(''Chargers''), tests.assignment_id(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''), tests.assignment_version(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''));
                                   select app.assign_staff(tests.org_id(''Chargers''), tests.uid(''t100:luis''), tests.chat_team(''Navy''), tests.uid(''luis''), ''coach'', ''head'')'),
                   $$tests.un100('luis', 'Navy') || '/' || tests.hdr100('luis', 'Navy', 'coalesce(first_unread_seq, ''-'')') || '/' || tests.nposts100('luis') || '/' || tests.cmp100('tests.sets100', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27')$$), '0/-/6/<none>',
  '[R14, gate Q6] a coach unassigned and assigned again is a NEW assignment: joined at the re-assignment, so 0 unread and no divider, with all six posts still readable');
select is(tests.rb('select tests.chat_age_paths(); ' || tests.hal100('select app.unassign_staff(tests.org_id(''Chargers''), tests.assignment_id(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''), tests.assignment_version(''luis'', ''Chargers'', ''Reg Fall'', ''3rd–4th Navy''));
                                   select app.assign_staff(tests.org_id(''Chargers''), tests.uid(''t100:luis''), tests.chat_team(''Navy''), tests.uid(''luis''), ''coach'', ''head'')'),
                   $$tests.hdr100('luis', 'Navy', 'my_tag')$$), 'Head coach', '[FR-023] the re-assigned head coach posts with the head label again');
select is(tests.rb('select tests.chat_age_paths(); ' || tests.moveto100('Gold') || '; ' || tests.moveto100('Navy'), $$tests.un100('bob', 'Navy') || '/' || tests.un100('alice', 'Navy')$$), '0/0',
  '[R14, gate Q6] a child moved away and back: both guardians'' paths to Navy are new, so nothing before the return is unread (alice''s C4 is on Gold, so it does not keep her older Navy path alive)');
select is(tests.rb('select tests.chat_age_paths()', $$tests.cmp100('tests.sets100', 'luis=Navy,Navy27|Navy,Navy27|Navy,Navy27', 'alice=Gold,Navy,Wim|Gold,Navy,Wim|Gold,Navy,Wim', 'hal=5thNavy,Gold,Gold27,K2Navy27,Navy,Navy27,White,White27|Navy|Navy')$$), '<none>',
  'control: moving join times back changes no view (membership does not depend on when someone joined)');

select * from finish();
rollback;
