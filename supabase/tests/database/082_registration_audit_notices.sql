-- 082_registration_audit_notices.sql  (009 T010, tests-first; FR-019, FR-020, SC-005, Principle IV, Principle V, research R12-R14; data-model §4, §5)
-- Exactly one audit entry per change (FR-020), none for no-ops and refusals; child_id / organization_ids / season_id / division_id per action; the entry
-- payloads the activity wording reads; the five notice kinds reach every OTHER active guardian and no one else (FR-019, SC-005), with organization_id null
-- (the target is the child, R3), purpose guardian_notices for all five, no admin notice, none for the actor, none for window actions.
-- World: seed_world + seed_office + seed_leagues + seed_registrations (helpers-009.sql). After the seed, the registration entries are:
--   registration_window.opened 3 (Chargers, Mustangs, Wimberley)   registration.created 7 (R1, R2, R3, R4, R5, R6, R7)   registration.withdrawn 1 (R1)
--   registration.removed 1 (R4).   And the notices: bob registration_made x3 (R1, R2, R6), alice registration_withdrawn x1, dana registration_removed x1.
begin;
select plan(64);

select tests.seed_all_009();

-- refusal check: the SQLSTATE and the audit entries it added, the count read immediately before the action
create function tests.refused082(p_who text, p_sql text) returns text language plpgsql as $f$
declare v_before int := tests.audit_total(); v_err text;
begin
  v_err := tests.err_as(p_who, p_sql);
  return v_err || '/' || (tests.audit_total() - v_before)::text;
end $f$;
create function tests.n082(p_action text) returns text language sql as $f$ select tests.q(format('select count(*) from audit.entry where action = %L', p_action)) $f$;
create function tests.notices082() returns text language sql as $f$
  select tests.qrows($$select u.raw_user_meta_data ->> 'test_identifier' || ':' || n.kind::text from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.kind::text like 'registration%'$$) $f$;

select is(tests.q($$select count(*) from app.season_registration$$), '7', 'premise: the 009 world exists, so the counts below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. The seed's entries: one per change, the right columns (data-model §4, R12)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.n082('registration_window.opened') || '/' || tests.n082('registration.created') || '/' || tests.n082('registration.withdrawn') || '/' || tests.n082('registration.removed')
          || '/' || tests.n082('registration.placed') || '/' || tests.n082('registration.moved') || '/' || tests.n082('registration_window.closed') || '/' || tests.n082('registration_window.close_date_changed'),
  '3/7/1/1/0/0/0/0', '[FR-020, SC-005] the seed made exactly one entry per change: 3 openings, 7 registrations, 1 withdrawal, 1 removal, nothing else (the replays and no-ops of the world wrote none)');
select is(tests.q($$select count(*) from audit.entry where action like 'registration%'$$), '12', '[SC-005] ... and 12 entries in all, no other registration action');
select is(tests.q($$select (child_id = tests.child_id('C1'))::text || '/' || (organization_ids = array[tests.org_id('Chargers')])::text || '/' || (season_id = tests.season_id('Chargers', 'Reg Fall'))::text
                    || '/' || (division_id = tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))::text || '/' || actor_kind || '/' || (actor_adult_id = tests.uid('alice'))::text || '/' || actor_display_name
                    from audit.entry where action = 'registration.created' and child_id = tests.child_id('C1') and organization_ids = array[tests.org_id('Chargers')] order by id desc limit 1$$),
  'true/true/true/true/adult/true/Alice Adams', '[FR-020, R12] registration.created carries child_id (the child''s activity), organization_ids (the org''s activity), season_id, division_id, and the actor');
select is(tests.q($$select (child_id is null)::text || '/' || (organization_ids = array[tests.org_id('Chargers')])::text || '/' || (season_id = tests.season_id('Chargers', 'Reg Fall'))::text || '/' || (division_id is null)::text || '/' || (actor_adult_id = tests.uid('hal'))::text
                    from audit.entry where action = 'registration_window.opened' and organization_ids = array[tests.org_id('Chargers')]$$),
  'true/true/true/true/true', '[FR-020, data-model §4] a window entry has no child (it is org activity only), the org, the season, no division');
select is(tests.q($$select after ->> 'status' || '/' || (after ->> 'closeDate' = ((now() at time zone 'America/Chicago')::date + 30)::text)::text || '/' || (after ->> 'seasonName') || '/' || (before is null)::text
                    from audit.entry where action = 'registration_window.opened' and organization_ids = array[tests.org_id('Chargers')]$$),
  'open/true/Reg Fall/true', '[data-model §3.2] opened: before null on the first open; after {status: open, closeDate, seasonName}');
select is(tests.q($$select after ->> 'status' || '/' || (after ->> 'grade') || '/' || (after ->> 'divisionName') || '/' || (after ->> 'seasonName') || '/' || (after ->> 'orgName') || '/' || (after ->> 'childFirstName') || '/' || (after ->> 'childLastName')
                    || '/' || (after ->> 'sharingWordingVersion') || '/' || (after ->> 'divisionId' = tests.division_id('Chargers', 'Reg Fall', '3rd–4th')::text)::text
                    from audit.entry where action = 'registration.created' and child_id = tests.child_id('C1') and organization_ids = array[tests.org_id('Chargers')] order by id desc limit 1$$),
  'active/3/3rd–4th/Reg Fall/Chargers/C1/Alpha/registration.sharing.v1/true',
  '[FR-020, Principle VII, data-model §3.3] created: the after payload holds status, grade, division, season, org, the child''s names (the activity wording is built from the snapshot) and the wording version');
select is(tests.q($$select (after ->> 'divisionId') is null::text from audit.entry where action = 'registration.created' and child_id = tests.child_id('C2')$$), 'true',
  '[FR-006] a "Needs a division" registration: no division id in the entry');
select is(tests.q($$select (before ->> 'status') || '/' || (before ->> 'divisionName') || '/' || (after ->> 'status') || '/' || (after ->> 'seasonName') || '/' || (after ->> 'orgName') || '/' || (after ->> 'childFirstName') || '/' || (actor_adult_id = tests.uid('bob'))::text
                    from audit.entry where action = 'registration.withdrawn'$$), 'active/3rd–4th/withdrawn/Reg Fall/Chargers/C1/true',
  '[US3-AS1, data-model §3.3] withdrawn: before {status, divisionName}, after {status, names}, by bob');
select is(tests.q($$select (before ->> 'status') || '/' || (before ->> 'divisionName') || '/' || (after ->> 'status') || '/' || (after ->> 'childFirstName') || '/' || (actor_adult_id = tests.uid('hal'))::text || '/' || (child_id = tests.child_id('C3'))::text
                    from audit.entry where action = 'registration.removed'$$), 'active/5th/removed/C3/true/true', '[US3-AS3, data-model §3.4] removed: by hal, on the child C3, from 5th');
select is(tests.q($$select coalesce((select string_agg(distinct k, ',' order by k) from audit.entry e, jsonb_object_keys(e.after) k where e.action like 'registration%' and k ~* 'birth|dob|phone|email|contact|token|guardian'), 'none')
                    || '/' || (select count(*) from audit.entry where action like 'registration%')$$), 'none/12',
  '[Principle II, R12] no entry payload carries a birth date, a phone, an email, a contact value or a guardian''s name (only names the activity wording needs: child, division, season, org)');
select is(tests.q($$select (select count(*) from audit.entry_sensitive where entry_id in (select id from audit.entry where action like 'registration%'))::text || '/' || (select count(*) from audit.entry where action like 'registration%')$$), '0/12', '[Principle II] no sensitive audit row is written for a registration');

-- ---------------------------------------------------------------------------------------------------------
-- 2. One entry per command; none for no-ops and refusals (FR-020, SC-005): the counts are read immediately before each action
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.audit_delta_as(''alice'', ' || quote_literal($$select * from app.register_child(tests.uid('x082'), tests.code('Mustangs'), tests.child_id('C2'), '1', null, 'registration.sharing.v1')$$) || ')'), '1/0/registration.created',
  '[FR-020, US1-AS8] registering writes one registration.created');
select is(tests.rb('', 'tests.audit_delta_as(''bob'', ' || quote_literal($$select app.withdraw_registration(tests.uid('reg:C1:Chargers:2'))$$) || ')'), '1/0/registration.withdrawn', '[US3-AS1] withdrawing writes one registration.withdrawn');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 1, tests.division_id('Chargers', 'Reg Fall', '6th'))$$) || ')'), '1/0/registration.placed',
  '[US2-AS4] placing a registration that had no division writes one registration.placed');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1, tests.division_id('Chargers', 'Reg Fall', '5th'))$$) || ')'), '1/0/registration.moved',
  '[US2-AS5] moving a placed one writes one registration.moved');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1, tests.division_id('Chargers', 'Reg Fall', '3rd–4th'))$$) || ')'), '0/0/-',
  '[data-model §4] placing into the division it is already in writes nothing');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 1)$$) || ')'), '1/0/registration.removed', '[US3-AS3] removing writes one registration.removed');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1)$$) || ')'), '1/0/registration_window.closed', '[US3-AS5] closing writes one registration_window.closed');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1)$$,
                   'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 2)$$) || ')'), '0/0/-', '[data-model §4] closing a closed window writes nothing');
select is(tests.rb($$update app.registration_window set close_date = (now() at time zone 'America/Chicago')::date - 1 where season_id = tests.season_id('Chargers', 'Reg Fall')$$,
                   'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 2)$$) || ')'), '0/0/-',
  '[data-model §4] closing a window whose date has passed (not "open") writes nothing');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.set_registration_close_date(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1, (now() at time zone 'America/Chicago')::date + 40)$$) || ')'), '1/0/registration_window.close_date_changed',
  '[US3-AS6] changing the close date writes one registration_window.close_date_changed');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.set_registration_close_date(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1, (now() at time zone 'America/Chicago')::date + 30)$$) || ')'), '0/0/-',
  '[data-model §4] setting the date it already has writes nothing');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.set_registration_close_date(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1, null)$$) || ')'), '1/0/registration_window.close_date_changed',
  '[US3-AS6] removing the close date is one change too');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1)$$,
                   'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.open_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 2, null, tests.code('later'))$$) || ')'), '1/0/registration_window.opened',
  '[US3-AS5] reopening writes one registration_window.opened');
select is(tests.rb('', 'tests.audit_delta_as(''ida'', ' || quote_literal($$select app.open_registration(tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), null, null, tests.code('rams'))$$) || ')'), '1/0/registration_window.opened', '[FR-001] the first open writes one registration_window.opened');
select is(tests.rb('', 'tests.audit_delta_as(''hal'', ' || quote_literal($$select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$) || ')'), '1/0/season.archived',
  '[FR-002, research R8] archiving a season with an open registration writes ONE entry (season.archived), not a second one for closing the window');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   $c$tests.q('select (after ->> ''registrationClosed'') from audit.entry where action = ''season.archived'' and season_id = tests.season_id(''Chargers'', ''Reg Fall'')')$c$), 'true',
  '[R8, data-model §3.6] ... and records registrationClosed: true in its after payload');
select is(tests.rb($$select tests.authenticate_as_adult('pia'); select app.archive_season(tests.org_id('Wimberley'), tests.season_id('Wimberley', 'Reg Fall'), tests.season_version('Wimberley', 'Reg Fall'))$$,
                   $c$tests.q('select (after ? ''registrationClosed'')::text from audit.entry where action = ''season.archived'' and season_id = tests.season_id(''Wimberley'', ''Reg Fall'')')$c$), 'true',
  'control: Wimberley''s window was open, so its archive entry says so too');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.archive_season(tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), tests.season_version('Rams', 'Reg Fall'))$$,
                   $c$tests.q('select (after ? ''registrationClosed'')::text from audit.entry where action = ''season.archived'' and season_id = tests.season_id(''Rams'', ''Reg Fall'')')$c$), 'false',
  '[data-model §3.6] a season that never opened registration: no registrationClosed key (only when it closed one)');
-- refusals write nothing
select is(tests.refused082('hal', $$select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 9, tests.division_id('Chargers', 'Reg Fall', '6th'))$$), 'SM022/0', '[Principle IV] a stale-version refusal writes no entry');
select is(tests.refused082('bob', $$select * from app.register_child(tests.uid('y082'), tests.code('Chargers'), tests.child_id('C1'), '3', null, 'registration.sharing.v1')$$), 'SM041/0', '[FR-008] an already-registered refusal writes no entry');
select is(tests.refused082('olga', $$select app.withdraw_registration(tests.uid('reg:C1:Chargers:2'))$$), 'SM001/0', '[FR-021] a refusal for a non-guardian writes no entry');
select is(tests.refused082('alice', $$select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1)$$), 'SM001/0', '[FR-010] a guardian trying an admin command: refused, no entry');
select is(tests.refused082('hal_nocheck', $$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1)$$), 'SM016/0', '[MFA] no fresh check: refused, no entry');
select is(tests.refused082('alice', $$select * from app.register_child(tests.uid('reg:C1:Chargers:2'), tests.code('Chargers'), tests.child_id('C1'), '3', tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), 'registration.sharing.v1')$$), 'none/0',
  '[ADR 0014] a replay (the seed''s own id, same child, season and adult) answers and writes no entry');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Who reads which entries (R12): the child's guardians and the org's activity readers
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('alice', $$select count(*) from audit.entry where action like 'registration%'$$) || '/' || tests.q_as('bob', $$select count(*) from audit.entry where action like 'registration%'$$), '5/4',
  '[FR-020, 001 style] alice reads the registration entries of C1 (R1 created, R1 withdrawn, R2 created, R6 created) and C2 (R3 created): 5; bob only C1''s: 4');
select is(tests.q_as('hal', $$select count(*) from audit.entry where action like 'registration%'$$) || '/' || tests.q_as('ida', $$select count(*) from audit.entry where action like 'registration%'$$), '8/8',
  '[FR-020] the Chargers'' admins read the org''s entries: 1 opened + 5 created + 1 withdrawn + 1 removed = 8');
select is(tests.q_as('pia', $$select count(*) from audit.entry where action like 'registration%'$$) || '/' || tests.q_as('dana', $$select count(*) from audit.entry where action like 'registration%'$$), '2/5',
  '[FR-021] pia reads Wimberley''s 2 (opened, R6 created); dana Mustangs'' 2 (opened, R7 created) plus, as C3''s guardian, C3''s (R4 created, R4 removed, R5 created) = 5');
select is(tests.q_as('luis', $$select count(*) from audit.entry where action like 'registration%'$$) || '/' || tests.q_as('kendra', $$select count(*) from audit.entry where action like 'registration%'$$)
          || '/' || tests.q_as('priya', $$select count(*) from audit.entry where action like 'registration%'$$) || '/' || tests.q_as('tom', $$select count(*) from audit.entry where action like 'registration%'$$)
          || '/' || tests.q_as('carla', $$select count(*) from audit.entry where action like 'registration%'$$) || '/' || tests.q_as('olga', $$select count(*) from audit.entry where action like 'registration%'$$)
          || '/' || tests.q_as('gus', $$select count(*) from audit.entry where action like 'registration%'$$), '0/0/0/0/0/0/0',
  '[FR-021] coaches, registrar, treasurer, a league admin, an outsider and a removed guardian read no registration entry');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Notices: the seed's (FR-019, SC-005)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.notices082(), tests.srt('alice:registration_withdrawn', 'bob:registration_made', 'bob:registration_made', 'bob:registration_made', 'dana:registration_removed'),
  '[FR-019, SC-005] the seed''s registration notices: bob 3 registration_made (R1, R2, R6: alice registered), alice 1 registration_withdrawn (bob withdrew), dana 1 registration_removed (hal removed). Nobody else, and the registering guardian none');
select is(tests.q($$select (select count(*) from app.notice where kind::text like 'registration%' and recipient_adult_id in (select tests.uid(p) from unnest(array['hal', 'ida', 'pia', 'luis', 'kendra', 'priya', 'tom', 'carla', 'olga', 'gus', 'evan', 'fay']) p))::text || '/' || (select count(*) from app.notice where kind::text like 'registration%')$$), '0/5',
  '[FR-019] no admin, coach, office or league person, no outsider, no removed guardian, no pending invitee gets a registration notice');
select is(tests.q($$select (select count(*) from app.notice where kind::text like 'registration%' and (audience <> 'guardian' or organization_id is not null or child_id is null or audit_entry_id is null or invite_id is not null or admin_invite_id is not null or team_id is not null))::text || '/' || (select count(*) from app.notice where kind::text like 'registration%')$$), '0/5',
  '[R3, data-model §5] every registration notice: audience guardian, child_id set, organization_id NULL (so an admin-guardian''s notice never opens the Admin tab), an audit entry, nothing else');
select is(tests.q($$select (select count(*) from app.notice n join audit.entry e on e.id = n.audit_entry_id where n.kind::text like 'registration%'
                      and e.action <> case n.kind::text when 'registration_made' then 'registration.created' when 'registration_withdrawn' then 'registration.withdrawn' when 'registration_placed' then 'registration.placed'
                                                        when 'registration_moved' then 'registration.moved' when 'registration_removed' then 'registration.removed' end)::text
                    || '/' || (select count(*) from app.notice n join audit.entry e on e.id = n.audit_entry_id where n.kind::text like 'registration%')$$), '0/5',
  '[data-model §5] each notice points at the entry of its own action');
select is(tests.q($$select params ->> 'actorName' || '/' || (params ->> 'childFirstName') || '/' || (params ->> 'seasonName') || '/' || (params ->> 'orgName') from app.notice
                     where kind = 'registration_made' and recipient_adult_id = tests.uid('bob') and params ->> 'orgName' = 'Chargers' order by created_at, id limit 1$$), 'Alice Adams/C1/Reg Fall/Chargers',
  '[US1-AS7, data-model §5] registration_made carries actorName, childFirstName, seasonName, orgName ("Priya Ortega registered Leo for Fall 2027 with Boerne Youth Chargers")');
select is(tests.q($$select string_agg(k, ',' order by k) from app.notice n, jsonb_object_keys(n.params) k where n.kind = 'registration_removed'$$), 'childFirstName,orgName,seasonName',
  '[US3-AS3, R12] registration_removed carries the child, season and org names only: no actor name (guardians are told "the org removed it", never which admin)');
select is(tests.q($$select string_agg(k, ',' order by k) from app.notice n, jsonb_object_keys(n.params) k where n.kind = 'registration_withdrawn'$$), 'actorName,childFirstName,orgName,seasonName',
  '[US3-AS1] registration_withdrawn: actorName, childFirstName, seasonName, orgName');
select is(tests.q($$select (select count(*) from app.notice n, jsonb_object_keys(n.params) k where n.kind::text like 'registration%' and k ~* 'birth|dob|phone|email|contact|token|grade|lastName')::text || '/' || (select count(*) from app.notice n where n.kind::text like 'registration%' and n.params ? 'childFirstName')$$), '0/5',
  '[Principle II] no registration notice carries a birth date, a contact, a grade or a last name');
select is(tests.q($$select app.notice_purpose('registration_made')::text || '/' || app.notice_purpose('registration_withdrawn')::text || '/' || app.notice_purpose('registration_placed')::text
                    || '/' || app.notice_purpose('registration_moved')::text || '/' || app.notice_purpose('registration_removed')::text$$),
  'guardian_notices/guardian_notices/guardian_notices/guardian_notices/guardian_notices', '[FR-019, Assumptions, research F6] all five kinds fall to the guardian_notices purpose (so push follows the existing guardian push consent)');
select is(tests.q($$select count(*) from app.push_outbox o join app.notice n on n.id = o.notice_id where n.kind::text like 'registration%'$$), '5',
  '[FR-019, 001] a notice for a guardian with push consent queues a push (bob 3, alice 1, dana 1: all three have a registered phone with granted guardian_notices consent)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Notices: every other guardian and no one else, per command (SC-005); window actions notify nobody
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('alice'); select * from app.register_child(tests.uid('n082'), tests.code('Mustangs'), tests.child_id('C1'), '3', null, 'registration.sharing.v1')$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), 'bob:registration_made',
  '[FR-019, SC-005] alice registers C1: bob, the other active guardian, is told; alice (the actor), gus (removed) get nothing');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('alice'); select * from app.register_child(tests.uid('n082'), tests.code('Mustangs'), tests.child_id('C2'), '1', null, 'registration.sharing.v1')$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), '<none>',
  '[FR-019] a child with one guardian: nobody else to tell, so no notice (the actor gets none)');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('dana'); select * from app.register_child(tests.uid('n082'), tests.code('Wimberley'), tests.child_id('C3'), '5', null, 'registration.sharing.v1')$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), '<none>',
  '[FR-019, Principle V] dana, an admin of another org and C3''s only guardian: no notice to herself, none to fay (accepted, awaiting) or evan (invited)');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.uid('reg:C1:Chargers:2'))$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), 'alice:registration_withdrawn',
  '[US3-AS1, FR-019] bob withdraws: alice is told, bob (the actor) and gus (removed) are not');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1, tests.division_id('Chargers', 'Reg Fall', '5th'))$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), tests.srt('alice:registration_moved', 'bob:registration_moved'),
  '[US2-AS5, FR-014] hal moves C1: EVERY guardian of C1 is told (alice and bob), hal (the admin) is not a recipient');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 1, tests.division_id('Chargers', 'Reg Fall', '6th'))$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), 'alice:registration_placed',
  '[US2-AS4] hal places C2 (from "Needs a division"): registration_placed to alice, the one guardian ("Boerne Youth Chargers placed Mia in 6th for Fall 2027")');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 1, tests.division_id('Chargers', 'Reg Fall', '6th'))$$,
                   $c$tests.q('select params ->> ''divisionName'' || ''/'' || (params ->> ''childFirstName'') || ''/'' || (params ->> ''seasonName'') || ''/'' || (params ->> ''orgName'') from app.notice where kind = ''registration_placed''')$c$), '6th/C2/Reg Fall/Chargers',
  '[data-model §5] registration_placed carries divisionName, childFirstName, seasonName, orgName');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('ida'); select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1)$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), tests.srt('alice:registration_removed', 'bob:registration_removed'),
  '[US3-AS3] ida removes C1''s registration: alice and bob are told');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C3:Chargers:2'), 1, tests.division_id('Chargers', 'Reg Fall', '6th'))$$,
                   $c$tests.q('select (organization_id is null)::text || ''/'' || audience::text || ''/'' || (child_id = tests.child_id(''C3''))::text from app.notice where recipient_adult_id = tests.uid(''dana'') and kind = ''registration_moved'' order by created_at desc, id limit 1')$c$), 'true/guardian/true',
  '[R3] dana (a Mustangs admin and the Chargers-registered child''s guardian) gets a child-target notice with organization_id null');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1);
                     select app.open_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 2, null, tests.code('z')); select app.set_registration_close_date(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 3, null)$$,
                   $c$tests.q('select count(*) from tests.new_notices()')$c$), '0', '[FR-019, FR-020] opening, closing and changing the close date notify nobody (no admin notices in 009)');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   $c$tests.qrows('select kind from tests.new_notices() where kind like ''registration%''')$c$), '<none>', '[FR-019] closing registration by archiving the season notifies no guardian');
select is(tests.rb($$select tests.mark(); select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob')); select tests.mark(); select tests.authenticate_as_adult('hal');
                     select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1, tests.division_id('Chargers', 'Reg Fall', '5th'))$$,
                   $c$tests.qrows('select recipient || '':'' || kind from tests.new_notices()')$c$), 'alice:registration_moved',
  '[FR-019, Principle V] bob, removed from C1 before the move, is not told');

select is(tests.notices082(), tests.srt('alice:registration_withdrawn', 'bob:registration_made', 'bob:registration_made', 'bob:registration_made', 'dana:registration_removed'),
  'control: every notice above was rolled back (the seed''s five are all there is)');
select is(tests.q($$select count(*) from audit.entry where action like 'registration%'$$), '12', 'control: ... and no new registration entry leaked from the rolled-back blocks');

select * from finish();
rollback;
