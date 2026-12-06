-- 087_roster_audit_notices.sql  (010 T002, tests-first; FR-015, FR-016, FR-017, SC-006, Principle II, IV; data-model §4, §5, §7 "Correct untouched, pinned by tests")
-- Exactly one audit entry per put-on, move and take-off (none for a repeat), the columns and payloads the activity wording reads, the three notice kinds reach
-- every OTHER active guardian of the child and no one else (organization_id and team_id null, the target is the child; purpose guardian_notices; push follows),
-- none to coaches or admins; withdraw, remove and a division move add NO roster entry and NO second notice (FR-017), and carry the team left only when
-- the child was on a team (so 009's payloads stay byte-identical otherwise); audit_entry_select hides the new actions from a role without registrations.read.
-- Counts use tests.reg_counts() ('registration' entries except windows / 'registration' notices): a stray extra entry or notice from a 010 change shows up.
-- World: seed_all_010 (helpers-010.sql header: 5 roster entries put_on x4, moved x1; 6 roster notices) plus K1..K3 of alice in Chargers 3rd–4th (no team).
-- Counts at the start: 009's non-window entries 9 (created x7, withdrawn, removed) + C4's registration 1 + roster 5 = 15, plus K1..K3's three registration.created = 18; notices 5 (009) + 6 = 11.
begin;
select plan(63);

select tests.seed_all_010();

create function tests.kids087() returns text language plpgsql as $f$
declare i int;
begin
  for i in 1..3 loop perform tests.reg_kid('K' || i, 'Chargers', '3rd–4th', '3'); end loop;
  perform tests.become_owner();
  perform tests.mark();
  return '# three children registered';
end $f$;
select tests.kids087();

create function tests.n087(p_action text) returns text language sql as $f$ select tests.q(format('select count(*) from audit.entry where action = %L', p_action)) $f$;
-- who got which roster notice since mark(): 'recipient:kind', sorted
create function tests.new087() returns text language sql as $f$
  select tests.qrows($$select recipient || ':' || kind from tests.new_notices() where kind like 'registration%'$$) $f$;
create function tests.sv087(p_reg text, p_team text) returns text language sql as $f$
  select tests.set_team_sql('Chargers', tests.rid(p_reg), case when p_team = 'null' then null else tests.tm(p_team) end) $f$;
create function tests.hal087(p_sql text) returns text language sql as $f$ select 'select tests.mark(); select tests.authenticate_as_adult(''hal''); ' || p_sql $f$;
-- the newest entry of an action for a child as one text
create function tests.ent087(p_action text, p_child text, p_cols text) returns text language sql as $f$
  select tests.q(format($q$select %s from audit.entry e where e.action = %L and e.child_id = tests.child_id(%L) and e.organization_ids = array[tests.org_id('Chargers')] order by e.id desc limit 1$q$, p_cols, p_action, p_child)) $f$;
create function tests.keys087(p_col text, p_action text, p_child text) returns text language sql as $f$
  select tests.q(format($q$select coalesce(string_agg(k, ',' order by k), 'none') from (select jsonb_object_keys(l.%I) k from (select e.* from audit.entry e where e.action = %L and e.child_id = tests.child_id(%L) and e.organization_ids = array[tests.org_id('Chargers')] order by e.id desc limit 1) l) x$q$, p_col, p_action, p_child)) $f$;

select is(tests.reg_counts(), '18/11', 'premise: the 010 world exists, so the counts below are not vacuous (18 registration entries, 11 registration notices)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. The seed's entries: one per change, the right columns and payloads (data-model §4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.n087('registration.team_put_on') || '/' || tests.n087('registration.team_moved') || '/' || tests.n087('registration.team_taken_off'), '4/1/0',
  '[FR-015, SC-006] the seed made exactly one entry per roster change: 4 put-ons (C1 Navy, C4 Navy, C1 Wim, C3 8U Reg), 1 move (C4 Navy to Gold)');
select is(tests.q($$select count(*) from audit.entry where action like 'registration.team%'$$), '5', '[FR-015] ... and no other roster action');
select is(tests.ent087('registration.team_put_on', 'C1', $$e.action || '/' || (e.organization_ids = array[tests.org_id('Chargers')])::text || '/' || (e.season_id = tests.season_id('Chargers', 'Reg Fall'))::text
                    || '/' || (e.division_id = tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))::text || '/' || (e.team_id = tests.tm('Navy'))::text || '/' || e.actor_kind || '/' || (e.actor_adult_id = tests.uid('hal'))::text || '/' || e.actor_display_name$$),
  'registration.team_put_on/true/true/true/true/adult/true/Hal Hill', '[FR-015, §4] put_on: the org, season, division, the NEW team, the actor and the name shown in the org activity');
select is(tests.q($$select count(*) from audit.entry where action like 'registration.team%' and child_id is null$$), '0', '[FR-015, §4] every roster entry carries child_id (the child''s activity reads it)');
select is(tests.ent087('registration.team_put_on', 'C1', $$(e.before = '{"teamId": null, "teamName": null}'::jsonb)::text$$), 'true', '[§4] put_on: before is {teamId: null, teamName: null}');
select is(tests.keys087('after', 'registration.team_put_on', 'C1'), 'childFirstName,childLastName,divisionId,divisionName,orgName,seasonName,teamId,teamName',
  '[§4] put_on: after holds the team and the names the activity wording is built from (a snapshot, never read from tables later): child, division, season, org, team');
select is(tests.ent087('registration.team_put_on', 'C1', $$(e.after ->> 'teamName') || '/' || (e.after ->> 'divisionName') || '/' || (e.after ->> 'seasonName') || '/' || (e.after ->> 'orgName') || '/' || (e.after ->> 'childFirstName') || '/' || (e.after ->> 'childLastName')
                    || '/' || (e.after ->> 'teamId' = tests.tm('Navy')::text)::text || '/' || (e.after ->> 'divisionId' = tests.division_id('Chargers', 'Reg Fall', '3rd–4th')::text)::text$$),
  '3rd–4th Navy/3rd–4th/Reg Fall/Chargers/C1/Alpha/true/true', '[§4] put_on: after values');
select is(tests.ent087('registration.team_moved', 'C4', $$(e.team_id = tests.tm('Gold'))::text || '/' || (e.before ->> 'teamName') || '/' || (e.after ->> 'teamName') || '/' || (e.before ->> 'teamId' = tests.tm('Navy')::text)::text || '/' || (e.after ->> 'teamId' = tests.tm('Gold')::text)::text$$),
  'true/3rd–4th Navy/3rd–4th Gold/true/true', '[§4] moved: the entry''s team is the NEW one; before is the old team, after the new');
select is(tests.keys087('before', 'registration.team_moved', 'C4') || '|' || tests.keys087('after', 'registration.team_moved', 'C4'),
  'teamId,teamName|childFirstName,childLastName,divisionId,divisionName,orgName,seasonName,teamId,teamName', '[§4] moved: before is {teamId, teamName} only; after as put_on');
select is(tests.q($$select coalesce((select string_agg(distinct k, ',' order by k) from audit.entry e, lateral (select jsonb_object_keys(e.before) k union all select jsonb_object_keys(e.after)) x
                                       where e.action like 'registration.team%' and k ~* 'birth|dob|phone|email|contact|token|guardian|grade|age'), 'none')$$), 'none',
  '[Principle II, §4] no roster entry payload carries a birth date, a phone, an email, a contact, a guardian or a grade');
select is(tests.q($$select count(*) from audit.entry_sensitive where entry_id in (select id from audit.entry where action like 'registration.team%')$$), '0', '[Principle II] no sensitive audit row for a roster entry');

-- ---------------------------------------------------------------------------------------------------------
-- 2. One entry per change, none for a repeat (FR-015, SC-006)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.sv087('K1', 'Navy'))), 'none/1/1', '[FR-015, SC-006] a put-on: 1 entry and 1 notice (K1 has one guardian, alice)');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.sv087('C1', 'Gold'))), 'none/1/2', '[FR-015, SC-006] a move: 1 entry and 2 notices (alice and bob, C1''s two guardians)');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.sv087('C1', 'null'))), 'none/1/2', '[FR-015, SC-006] a take-off: 1 entry and 2 notices');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.sv087('C1', 'Navy'))), 'none/0/0', '[FR-015] a repeat (the child is already on that team, current version): no entry, no notice');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.sv087('K1', 'null'))), 'none/0/0', '[FR-015] taking off a child who has no team: no entry, no notice');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.add_sql('Chargers', tests.tm('Navy'), tests.items(tests.rid('K1'), tests.rid('K2'), tests.rid('K3'))))), 'none/3/3',
  '[FR-015, US1-AS3] Add players with three children: one entry and one notice per child (3 and 3)');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.add_sql('Chargers', tests.tm('Gold'), tests.items(tests.rid('C1'), tests.rid('K1'))))), 'none/2/3',
  '[FR-015, US1-AS4] a mixed save: C1 moved (2 notices: alice and bob) and K1 added (1 notice: alice): 2 entries, 3 notices');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', tests.add_sql('Chargers', tests.tm('Navy'), tests.items(tests.rid('C1'), tests.rid('K1'))))), 'none/1/1',
  '[FR-015] ... and when one of the two is already on the team: only the other writes (1 entry, 1 notice)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv087('K1', 'Navy'), $c$tests.n087('registration.team_put_on')$c$), '5',
  '[FR-015] control: a put-on adds exactly one put_on entry (4 in the seed + 1)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C1', 'null'),
                   $c$tests.n087('registration.team_taken_off') || '/' || tests.ent087('registration.team_taken_off', 'C1', $q$(e.team_id = tests.tm('Navy'))::text || '/' || (e.before ->> 'teamName') || '/' || (e.before ->> 'teamId' = tests.tm('Navy')::text)::text$q$)$c$),
  '1/true/3rd–4th Navy/true', '[§4] taken_off: the entry''s team is the team LEFT; before names it');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C1', 'null'),
                   $c$tests.ent087('registration.team_taken_off', 'C1', $q$(e.after ->> 'teamId' is null)::text || '/' || (e.after ? 'teamId')::text || '/' || (e.after ->> 'teamName' is null)::text || '/' || (e.after ? 'teamName')::text || '/' || (e.after ->> 'divisionName') || '/' || (e.after ->> 'orgName')$q$) || '/' || tests.keys087('after', 'registration.team_taken_off', 'C1')$c$),
  'true/true/true/true/3rd–4th/Chargers/childFirstName,childLastName,divisionId,divisionName,orgName,seasonName,teamId,teamName', '[§4] taken_off: after has teamId and teamName as explicit nulls, and the same other keys');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); $$ || tests.sv087('K1', 'Navy'), $c$tests.ent087('registration.team_put_on', 'K1', $q$e.actor_display_name || '/' || (e.actor_adult_id = tests.uid('ida'))::text$q$)$c$), 'Ida Ito/true',
  '[FR-015] an entry names whoever made the change (ida), not a fixed admin');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv087('K1', 'Navy') || $$; select tests.authenticate_as_adult('hal'); $$ || tests.sv087('K1', 'Gold'),
                   $c$tests.n087('registration.team_put_on') || '/' || tests.n087('registration.team_moved')$c$), '5/2', '[FR-015] a put-on then a move: one put_on and one moved entry (not two of one kind)');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Notices: every OTHER active guardian and no one else (FR-016, SC-006; data-model §5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select u.raw_user_meta_data ->> 'test_identifier' || ':' || n.kind::text from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.kind::text like 'registration_team%'$$),
  tests.srt('alice:registration_team_put_on', 'alice:registration_team_put_on', 'alice:registration_team_put_on', 'bob:registration_team_put_on', 'bob:registration_team_put_on', 'alice:registration_team_moved'),
  '[FR-016, SC-006] the seed''s roster notices: alice 3 put_on (C1 Navy, C4 Navy, C1 Wim) and 1 moved (C4), bob 2 put_on (C1 twice); NOT dana for C3 (she made the change and is C3''s only active guardian)');
select is(tests.q($$select count(*) from app.notice where kind::text like 'registration_team%' and recipient_adult_id in (select tests.uid(p) from unnest(array['hal', 'ida', 'pia', 'dana', 'luis', 'kendra', 'ray', 'priya', 'tom', 'carla', 'olga', 'gus', 'evan', 'fay']) p)$$), '0',
  '[FR-016, spec "Changed after approval"] no admin, coach, office or league person, no removed guardian and no pending invitee gets a roster notice');
select is(tests.q($$select (select count(*) from app.notice n where n.kind::text like 'registration_team%' and (n.audience <> 'guardian' or n.organization_id is not null or n.team_id is not null or n.child_id is null or n.audit_entry_id is null or n.invite_id is not null or n.admin_invite_id is not null))::text
                    || '/' || (select count(*) from app.notice n where n.kind::text like 'registration_team%')$$), '0/6',
  '[data-model §5, 009 R3] every roster notice: audience guardian, child_id set, organization_id and team_id NULL (so the target is the child, never the Admin tab), an audit entry');
select is(tests.q($$select count(*) from app.notice n join audit.entry e on e.id = n.audit_entry_id
                     where n.kind::text like 'registration_team%' and e.action <> case n.kind::text when 'registration_team_put_on' then 'registration.team_put_on' when 'registration_team_moved' then 'registration.team_moved' when 'registration_team_taken_off' then 'registration.team_taken_off' end$$), '0',
  '[data-model §5] each notice points at the entry of its own action');
select is(tests.q($$select count(*) from app.notice n join audit.entry e on e.id = n.audit_entry_id where n.kind::text like 'registration_team%' and e.child_id is distinct from n.child_id$$), '0', '[data-model §5] ... and at an entry of the same child');
select is(tests.q($$select string_agg(distinct k, ',' order by k) from app.notice n, jsonb_object_keys(n.params) k where n.kind in ('registration_team_put_on')$$), 'childFirstName,orgName,seasonName,teamName',
  '[FR-016, §5] registration_team_put_on carries the child''s first name, the org, the season and the team: nothing else (no admin name: the org tells the guardian)');
select is(tests.q($$select string_agg(distinct k, ',' order by k) from app.notice n, jsonb_object_keys(n.params) k where n.kind in ('registration_team_moved')$$), 'childFirstName,fromTeamName,orgName,seasonName,teamName',
  '[§5] registration_team_moved adds fromTeamName');
select is(tests.q($$select (params ->> 'childFirstName') || '/' || (params ->> 'orgName') || '/' || (params ->> 'seasonName') || '/' || (params ->> 'fromTeamName') || '/' || (params ->> 'teamName') from app.notice where kind = 'registration_team_moved'$$),
  'C4/Chargers/Reg Fall/3rd–4th Navy/3rd–4th Gold', '[FR-016] "Boerne Youth Chargers moved Leo from 3rd–4th Gold to 3rd–4th Navy for Fall 2027": the params say who, from where, to where, which season');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C1', 'null'),
                   $c$tests.q('select string_agg(distinct k, '','' order by k) from app.notice n, jsonb_object_keys(n.params) k where n.kind = ''registration_team_taken_off''') || '/' || tests.q('select distinct params ->> ''teamName'' from app.notice where kind = ''registration_team_taken_off''')$c$),
  'childFirstName,orgName,seasonName,teamName/3rd–4th Navy', '[§5] registration_team_taken_off: the same four keys, the team named is the team LEFT');
select is(tests.q($$select (select count(*) from app.notice n, jsonb_object_keys(n.params) k where n.kind::text like 'registration_team%' and k ~* 'birth|dob|phone|email|contact|token|grade|lastName|actor')::text
                    || '/' || (select count(*) from app.notice n where n.kind::text like 'registration_team%' and n.params ? 'childFirstName')$$), '0/6',
  '[Principle II] no roster notice carries a birth date, a contact, a grade, a last name or the acting admin''s name');
select is(tests.q($$select app.notice_purpose('registration_team_put_on')::text || '/' || app.notice_purpose('registration_team_moved')::text || '/' || app.notice_purpose('registration_team_taken_off')::text$$),
  'guardian_notices/guardian_notices/guardian_notices', '[FR-016, data-model §7] all three kinds fall to the guardian_notices purpose (so push follows the existing guardian push consent)');
select is(tests.q($$select count(*) from app.push_outbox o join app.notice n on n.id = o.notice_id where n.kind::text like 'registration_team%'$$), '6',
  '[FR-016, 001] each of the 6 notices went to a guardian with a registered phone and granted guardian_notices consent: 6 queued pushes');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C1', 'Gold'), 'tests.new087()'), tests.srt('alice:registration_team_moved', 'bob:registration_team_moved'),
  '[FR-016, SC-006] hal moves C1: EVERY guardian of C1 is told (alice and bob), hal (the admin) is not a recipient');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob')); select tests.mark(); select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C1', 'Gold'), 'tests.new087()'),
  'alice:registration_team_moved', '[FR-016, Principle V] bob, removed from C1 before the move, is not told');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C3', '5thNavy'), 'tests.new087()'), 'dana:registration_team_put_on',
  '[FR-016] C3: dana (the one active guardian) is told; evan (a pending invite) and fay (accepted, awaiting confirmation) are not');
select is(tests.rb($$select tests.mark(); select tests.add_guardian('K1', 'alice', 'hal', 'grandparent'); select tests.mark(); select tests.authenticate_as_adult('hal'); $$ || tests.sv087('K1', 'Navy'), 'tests.new087()'),
  'alice:registration_team_put_on', '[FR-016, spec "Changed after approval"] hal is also K1''s guardian and makes the change: he gets no notice for his own action; alice (the other guardian) does');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('dana'); select app.place_registration(tests.org_id('Mustangs'), tests.rid('M3'), tests.reg_version(tests.rid('M3')), tests.division_id('Mustangs', 'Reg Fall', '8U'))$$, 'tests.new087()'), '<none>',
  'control: a no-op division save by dana tells nobody');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('dana'); $$ || tests.set_team_sql('Mustangs', tests.rid('M3'), null), 'tests.new087()'), '<none>',
  '[FR-016] dana takes C3 off 8U Reg: C3 has no other active guardian, so no one is told (the acting guardian is excluded)');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); $$ || tests.sv087('C1', 'Navy'), 'tests.new087()'), '<none>', '[FR-015, FR-016] a repeat tells nobody');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); $$ || tests.sv087('K1', 'Navy') || $$; select tests.authenticate_as_adult('hal'); $$ || tests.sv087('K2', 'Navy'),
                   $c$tests.q('select count(*) from tests.new_notices() where kind like ''registration_team%'' and recipient in (''luis'', ''kendra'', ''ray'', ''hal'', ''ida'')')$c$), '0',
  '[FR-016] the coaches of the team Navy (luis, kendra) and of Gold, and the admins, get nothing when children are put on Navy');

-- ---------------------------------------------------------------------------------------------------------
-- 4. FR-017: withdraw, remove and a division move end the spot WITHOUT a roster entry or a second notice
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select t.name from app.team t join app.season_registration r on r.team_id = t.id where r.id = tests.rid('C1')$$), '3rd–4th Navy',
  'premise for this section: C1 is on 3rd–4th Navy (so each 009 command below ends a real spot, and its counts are not those of a child on no team)');
select is(tests.rb('', format('tests.run(%L, %L)', 'bob', 'select app.withdraw_registration(tests.rid(''C1''))')), 'none/1/1',
  '[FR-017, US5-AS1] a guardian withdraws C1 (on Navy): one entry (009''s) and one notice (alice; 009''s registration_withdrawn), no roster entry or notice');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.rid('C1'))$$, 'tests.new087()'), 'alice:registration_withdrawn',
  '[FR-017] ... and it is the 009 notice, nothing named registration_team_*');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.rid('C1'))$$,
                   $c$tests.n087('registration.withdrawn') || '/' || tests.n087('registration.team_taken_off') || '/' || tests.ent087('registration.withdrawn', 'C1', $q$(e.before ->> 'teamName') || '/' || (e.before ->> 'teamId' = tests.tm('Navy')::text)::text || '/' || (e.before ->> 'status') || '/' || (e.before ->> 'divisionName')$q$)$c$),
  '2/0/3rd–4th Navy/true/active/3rd–4th', '[FR-017, §3.3] the withdrawn entry records the team the child left (teamId, teamName in before); no taken_off entry (2 withdrawn: C1 and the seed''s first)');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', 'select app.remove_registration(tests.org_id(''Chargers''), tests.rid(''C1''), tests.reg_version(tests.rid(''C1'')))')), 'none/1/2',
  '[FR-017, US5-AS1] an admin removes C1 (on Navy): one entry, one notice per guardian (alice, bob: 009''s registration_removed), no roster entry');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')))$$, 'tests.new087()'),
  tests.srt('alice:registration_removed', 'bob:registration_removed'), '[FR-017] ... the notices are 009''s registration_removed, nothing named registration_team_*');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')))$$,
                   $c$tests.ent087('registration.removed', 'C1', $q$(e.before ->> 'teamName') || '/' || (e.before ->> 'teamId' = tests.tm('Navy')::text)::text$q$)$c$), '3rd–4th Navy/true', '[FR-017] the removed entry records the team left');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', format('select app.place_registration(tests.org_id(''Chargers''), tests.rid(''C1''), tests.reg_version(tests.rid(''C1'')), %L::uuid)', tests.division_id('Chargers', 'Reg Fall', 'K–2nd')))), 'none/1/2',
  '[FR-007, FR-017, US5-AS2] an admin moves C1 (on Navy) to K–2nd: ONE entry and one notice per guardian (alice, bob): the spot ends in the same change with no roster entry and no second notice');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')), tests.division_id('Chargers', 'Reg Fall', 'K–2nd'))$$, 'tests.new087()'),
  tests.srt('alice:registration_moved', 'bob:registration_moved'), '[FR-007] ... both notices are 009''s registration_moved');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C1'), tests.reg_version(tests.rid('C1')), tests.division_id('Chargers', 'Reg Fall', 'K–2nd'))$$,
                   $c$tests.q('select distinct params ->> ''fromTeamName'' from tests.new_notices() where kind = ''registration_moved''') || '/' || tests.ent087('registration.moved', 'C1', $q$(e.before ->> 'teamName') || '/' || (e.before ->> 'teamId' = tests.tm('Navy')::text)::text$q$)$c$),
  '3rd–4th Navy/3rd–4th Navy/true', '[FR-007, §5] registration_moved carries fromTeamName (the team the child left), and the moved entry records it');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.rid('C3'), tests.reg_version(tests.rid('C3')), tests.division_id('Chargers', 'Reg Fall', '6th'))$$,
                   $c$tests.q('select count(*) from tests.new_notices() where kind = ''registration_moved'' and params ? ''fromTeamName''') || '/' || tests.q('select count(*) from tests.new_notices() where kind = ''registration_moved''') || '/'
                      || tests.ent087('registration.moved', 'C3', $q$(e.before ? 'teamId')::text || '/' || (e.before ? 'teamName')::text || '/' || (e.after ? 'teamName')::text$q$)$c$),
  '0/1/false/false/false', '[R9] a division move of a child on NO team: the notice has no fromTeamName and the entry no teamId or teamName: 009''s payloads stay byte-identical');
select is(tests.rb($$select tests.authenticate_as_adult('dana'); select app.withdraw_registration(tests.rid('C3'))$$, $c$tests.ent087('registration.withdrawn', 'C3', $q$(e.before ? 'teamId')::text || '/' || (e.before ? 'teamName')::text$q$)$c$), 'false/false',
  '[R9] withdrawing a child on no team: no teamId or teamName in the entry');
select is(tests.rb('', format('tests.run(%L, %L)', 'hal', format('select app.place_registration(tests.org_id(''Chargers''), tests.rid(''C1''), tests.reg_version(tests.rid(''C1'')), %L::uuid)', tests.division_id('Chargers', 'Reg Fall', '3rd–4th')))), 'none/0/0',
  '[FR-007] "moving" C1 to the division it is in (a team stays): no entry, no notice (009''s no-op)');
select is(tests.reg_counts(), '18/11', 'control: every block above was rolled back (18 entries, 11 notices)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. audit_entry_select: the new actions need registrations.read (data-model §2.7, §7)
-- ---------------------------------------------------------------------------------------------------------
create function tests.aud087(p_perms text, p_who text default 'olga') returns text language sql as $f$
  select format($q$select ops.define_role('aud087', 'Auditor 087', 'Auditors 087', 'Reads the activity log.', true, 'org'::app.role_scope, true, null, null, 60::smallint, %L::app.permission_key[]);
                   select tests.add_staff('Chargers', 'hal', %L, 'aud087', null, null, 'aud087');
                   select tests.enroll_mfa(%L); select tests.pass_mfa(%L)$q$, p_perms, p_who, p_who, p_who) $f$;
select is(tests.rb(tests.aud087('{activity.read}'),
                   $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''registration.team%''') || '/' || tests.q_as('olga', 'select (count(*) > 0)::text from audit.entry where organization_ids = array[tests.org_id(''Chargers'')] and action not like ''registration%''')$c$),
  '0/true', '[FR-014, data-model §7] a role holding activity.read WITHOUT registrations.read reads none of the roster entries, while still reading the org''s other activity (the check is not vacuous)');
select is(tests.rb(tests.aud087('{activity.read,season_setup.read,registrations.read}'), $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''registration.team%''')$c$), '3',
  '[FR-010, ADR 0015] ... and a role holding activity.read AND registrations.read reads the 3 Chargers roster entries: the gate is the permission, not a role name');
select is(tests.rb($$select ops.define_role('aud087', 'Auditor 087', 'Auditors 087', 'Reads.', true, 'org'::app.role_scope, true, null, null, 60::smallint, array['activity.read']::app.permission_key[]);
                     select tests.add_staff('Chargers', 'hal', 'olga', 'aud087', null, null, 'aud087'); select tests.enroll_mfa('olga'); select tests.pass_mfa('olga')$$,
                   $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''registration%'' and action not like ''registration\_window%''')$c$), '0',
  '[FR-014] ... no registration entry of any kind for the activity.read-only role (009''s prefix gate covers the three new actions without a policy change)');
select is(tests.q($$select count(*) from audit.entry where action like 'registration.team%'$$), '5', 'control: after the rolled-back blocks, 5 roster entries');

select * from finish();
rollback;
