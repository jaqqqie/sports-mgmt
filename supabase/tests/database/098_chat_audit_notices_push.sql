-- 098_chat_audit_notices_push.sql  (012 T008, tests-first; FR-010, FR-011, FR-017, FR-019, FR-021, FR-030, SC-005, Principles II, IV, VII; US1, US2, US6; data-model §3.1 (chat_push_purpose, chat_queue_push, notify_chat),
-- §3.4, §3.6 (dispatch_claim, dispatch_mark, notice_wordings, record_consent_for, unregister_push), §4, §5, §8 row 098; plan gates Q4, Q5; research R5, R6, R13, R17, R18)
-- Four things: (1) the audit entries (one per edit, removal, report and close; none per send, reaction, read or mute; never any text); (2) notices (a chat post makes none; a report notifies
-- the holders of chat_reports.manage except the reporter and the post's sender, even when the sender holds it; the closed kind follows the reporter's place; notice_purpose of the four
-- kinds); (3) the outbox (one row per recipient registration, none for the sender, a muted member only when mentioned, an edit queues only the newly mentioned); (4) dispatch_claim for
-- chat rows: the rule (left the room, muted, viewer present, post removed, season archived) gives skipped_chat_rule, the consent (per place and wording version) gives skipped_no_consent or
-- sends, an adult who is a parent and a coach is judged as staff, and Principle VII (an opt-out after queueing) per purpose; 011's staff schedule pushes still send under v2 and now v3.
-- World: seed_all_012. Writes run in tests.rb blocks (rolled back). In the seed, alice and bob (guardians of C1, Navy) and gus and dana hold phones on push.guardian_notices.v1; nobody
-- else has a phone. tests.mark() makes the world's own outbox rows "seen"; the blocks empty the outbox first. Every object is named inside a string (red state).
begin;
select plan(70);

select tests.seed_all_012();

-- ---------------------------------------------------------------------------------------------------------
-- machinery
-- ---------------------------------------------------------------------------------------------------------
-- 'err|notices added|audit added' for a command run as p_who (the before counts are read immediately before the command)
create function tests.nd098(p_who text, p_sql text) returns text language plpgsql as $f$
declare n0 bigint; a0 bigint; v_err text;
begin
  n0 := (select count(*) from app.notice); a0 := tests.audit_total();
  v_err := tests.err_as(p_who, p_sql);
  return v_err || '|' || ((select count(*) from app.notice) - n0) || '|' || (tests.audit_total() - a0);
end $f$;
-- the outbox emptied and marked (setup of a block)
create function tests.reset098() returns text language sql as $f$ select 'delete from app.push_outbox; select tests.mark()' $f$;
-- consents and phones (setup strings)
create function tests.g098(p_who text, p_version text, p_granted boolean default true) returns text language sql as $f$
  select format('select tests.authenticate_as_adult(%L); select app.record_consent(tests.installation(%L), %L, %L); select tests.become_owner()', p_who, p_who, p_granted, p_version) $f$;
create function tests.ph098(p_who text, p_purpose text, p_version text, p_granted boolean default true) returns text language sql as $f$
  select format('select tests.chat_phone(%L, %L, %L, %L)', p_who, p_purpose, p_version, p_granted) $f$;
create function tests.opt098(p_who text, p_purpose text, p_version text) returns text language sql as $f$
  select format('select tests.authenticate_as_adult(%L); select app.record_consent_for(tests.installation(%L), %L::app.consent_purpose, false, %L); select tests.become_owner()', p_who, p_who, p_purpose, p_version) $f$;
create function tests.luis098() returns text language sql as $f$ select $s$select tests.chat_send('luis', 'Navy', 'Field 4 tonight')$s$ $f$;
-- after the setup: 'claimed:<who,...>|skipped:<who:status,...>' (every non-pending chat row), the claim run as api_service
create function tests.cl098() returns text language plpgsql as $f$
declare v_c text; v_s text;
begin
  v_c := tests.qrows_as('api_service', $q$select regexp_replace(expo_push_token, '^ExponentPushToken\[([a-z_]+)[0-9]+\]$', '\1') from app.dispatch_claim(100)$q$);
  v_s := tests.qrows($q$select recipient || ':' || status from tests.new_chat_outbox() where status <> 'pending'$q$);
  return 'claimed:' || v_c || '|skipped:' || v_s;
end $f$;
create function tests.arch_season098() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall')); select tests.become_owner()$s$ $f$;
-- alice is made an assistant coach of Navy (invite, accept, confirm: the 006 path), so she is a parent AND a coach there
create function tests.add098() returns text language sql as $f$
  select $s$select tests.add_staff('Chargers', 'hal', 'alice', 'coach', tests.tm('Navy'), 'assistant')$s$ $f$;
-- hal adds a Navy practice: the schedule notices (011) of a staff and a guardian kind, with their pushes
create function tests.sched098() returns text language sql as $f$
  select format('select tests.authenticate_as_adult(''hal''); %s; select tests.become_owner()',
                tests.sql_add('Chargers', 'Navy', 'org', tests.uid('t098:event'), tests.ev('practice', tests.sch_monday() + 3, '18:00', '19:30', null, 'Field 9'))) $f$;
-- all the members' phones consented to the current wordings (guardians alice and bob on v2): the base most claim checks start from
create function tests.v2098() returns text language sql as $f$ select tests.g098('alice', 'push.guardian_notices.v2') || '; ' || tests.g098('bob', 'push.guardian_notices.v2') $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. premise
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.chat_post$$) || '/' || tests.q($$select count(*) from app.chat_report$$) || '/' || tests.q($$select count(*) from app.push_registration$$), '9/1/4',
  'premise: the world has 9 posts, 1 report and the 4 seeded phones (alice, bob, gus, dana)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. audit: one entry per edit, removal, report and close; none per send, reaction, read, mute; never text (FR-010, FR-011, SC-005)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select 1', $$tests.audit_delta_as('luis', 'select app.send_chat_post(tests.chat_team(''Navy''), gen_random_uuid(), ''hi'', null, ''{}''::uuid[])') || ' '
    || tests.audit_delta_as('bob', 'select app.set_chat_reaction(tests.chat_post(''Navy'', 1), ''pray''::app.chat_emoji, true)') || ' '
    || tests.audit_delta_as('alice', 'select app.mark_chat_read(tests.chat_team(''Navy''), tests.chat_seq(tests.chat_post(''Navy'', 6)))') || ' '
    || tests.audit_delta_as('alice', 'select app.set_chat_mute(tests.chat_team(''Navy''), true)')$$), '0/0/- 0/0/- 0/0/- 0/0/-',
  '[FR-010, FR-012, FR-015, FR-018] a send, a reaction, a read mark and a mute write no audit entry');
select is(tests.rb('select 1', $$tests.audit_delta_as('luis', 'select app.send_chat_post(tests.chat_team(''Navy''), tests.uid(''seed012:replay''), ''hi'', null, ''{}''::uuid[])') || ' '
    || tests.audit_delta_as('luis', 'select app.send_chat_post(tests.chat_team(''Navy''), tests.uid(''seed012:replay''), ''hi'', null, ''{}''::uuid[])')$$), '0/0/- 0/0/-',
  '[FR-007] a replayed send writes nothing either');
select is(tests.rb('select 1', $$tests.audit_delta_as('alice', 'select app.edit_chat_post(tests.chat_post(''Navy'', 5), 2, ''Practice is at 6 on Thursday'', ''{}''::uuid[])')$$), '1/0/chat_post.edited',
  '[FR-010, SC-005] an edit writes exactly one chat_post.edited entry');
select is(tests.rb('select 1', $$tests.audit_delta_as('alice', 'select app.edit_chat_post(tests.chat_post(''Navy'', 5), 2, ''Practice is at 5:30 on Thursday'', ''{}''::uuid[])')$$), '0/0/-',
  '[step 8] an edit that changes nothing writes no entry');
select is(tests.rb('select 1', $$tests.audit_delta_as('luis', 'select app.remove_chat_post(tests.chat_post(''Navy'', 5), null)')$$), '1/0/chat_post.removed', '[FR-010, SC-005] a removal writes exactly one chat_post.removed entry');
select is(tests.rb('select 1', $$tests.audit_delta_as('luis', 'select app.remove_chat_post(tests.chat_post(''Navy'', 4), null)')$$), '0/0/-', '[R20] removing an already removed post writes nothing');
select is(tests.rb('select 1', $$tests.audit_delta_as('kendra', 'select app.report_chat_post(tests.uid(''r098''), tests.chat_post(''Navy'', 1), ''a note'')')$$), '1/0/chat_report.made', '[FR-030, SC-005] a report writes exactly one chat_report.made entry');
select is(tests.rb('select 1', $$tests.audit_delta_as('kendra', 'select app.report_chat_post(tests.uid(''r098''), tests.chat_post(''Navy'', 1), ''a note'')') || ' ' || tests.audit_delta_as('kendra', 'select app.report_chat_post(tests.uid(''r098''), tests.chat_post(''Navy'', 1), ''a note'')')$$),
  '1/0/chat_report.made 0/0/-', '[FR-007] and its replay writes nothing');
select is(tests.rb('select 1', $$tests.audit_delta_as('hal', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''seed012:report''), 1)') || ' ' || tests.audit_delta_as('hal', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''seed012:report''), 2)')$$),
  '1/0/chat_report.closed 0/0/-', '[FR-030, SC-005] closing writes one chat_report.closed entry; closing a closed report writes none');
-- payloads: no text, no note, no reporter name; the columns of §4
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.edit_chat_post(tests.chat_post('Navy', 5), 2, 'Practice is at 6 on Thursday', '{}'::uuid[]); select tests.become_owner()$$,
                   $$tests.q($i$select (e.before ->> 'version') || '/' || (e.after ->> 'version') || '/' || (e.after ->> 'teamName') || '/' || (e.after ->> 'seasonName') || '/' || (e.after ->> 'mentionsAdded')
                                  || '/' || (e.actor_adult_id = tests.uid('alice'))::text || '/' || (e.organization_ids = array[tests.org_id('Chargers')])::text || '/' || (e.team_id = tests.chat_team('Navy'))::text
                                  || '/' || (e.season_id = tests.season_id('Chargers', 'Reg Fall'))::text || '/' || ((e.before::text || e.after::text) !~ 'Practice|Thursday')::text
                             from audit.entry e where e.action = 'chat_post.edited' order by e.id desc limit 1$i$)$$),
  '2/3/3rd–4th Navy/Reg Fall/0/true/true/true/true/true', '[data-model §4] chat_post.edited: before {postId, version}, after {postId, version, teamName, seasonName, mentionsAdded}, the editor as actor, org, team and season columns, and none of the text');
select is(tests.rb($$select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_post('Navy', 5), null); select tests.authenticate_as_adult('alice'); select app.remove_chat_post(tests.chat_post('Navy', 2), null); select tests.become_owner()$$,
                   $$tests.qrows($i$select (e.after ->> 'byModerator') || ':' || (e.after ->> 'teamName') || ':' || coalesce(e.after ->> 'reportId', 'null') || ':' || (e.after ->> 'senderName') || ':' || ((e.before::text || e.after::text) !~ 'Practice|thank')::text
                                   from (select * from audit.entry where action = 'chat_post.removed' order by id desc limit 2) e$i$)$$),
  tests.srt('true:3rd–4th Navy:null:Alice Adams:true', 'false:3rd–4th Navy:null:Alice Adams:true'),
  '[data-model §4, FR-011] chat_post.removed: byModerator is true for the head coach and false for the author, reportId null, the sender''s name, and no text');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_chat_post(tests.chat_post('Navy', 3), tests.uid('seed012:report')); select tests.become_owner()$$,
                   $$tests.q($i$select (e.after ->> 'byModerator') || ':' || (e.after ->> 'reportId' = tests.uid('seed012:report')::text)::text from audit.entry e where e.action = 'chat_post.removed' order by e.id desc limit 1$i$)$$),
  'true:true', '[data-model §4, US6-5] a removal through a report carries the report id');
select is(tests.rb($$select tests.authenticate_as_adult('kendra'); select app.report_chat_post(tests.uid('r098'), tests.chat_post('Navy', 1), 'secret note words'); select tests.authenticate_as_adult('hal');
                     select app.close_chat_report(tests.org_id('Chargers'), tests.uid('r098'), 1); select tests.become_owner()$$,
                   $$tests.qrows($i$select e.action || ':' || coalesce(e.after ->> 'hasNote', '-') || ':' || coalesce(e.before ->> 'closed', '-') || ':' || (e.after ->> 'reportId' = tests.uid('r098')::text)::text || ':' || ((coalesce(e.before::text, '') || e.after::text) !~ 'secret|Kendra|Luis')::text
                                   from audit.entry e where e.action in ('chat_report.made', 'chat_report.closed') and (e.after ->> 'reportId') = tests.uid('r098')::text$i$)$$),
  tests.srt('chat_report.made:true:-:true:true', 'chat_report.closed:-:false:true:true'),
  '[data-model §4] chat_report.made {reportId, postId, teamName, seasonName, hasNote}, no note text and no names; chat_report.closed before {reportId, closed: false}');

-- ---------------------------------------------------------------------------------------------------------
-- 3. notices: none from posts (FR-019); a report's notices (R17, R18); the closed kind by place; notice_purpose
-- ---------------------------------------------------------------------------------------------------------
select is(tests.nd098('luis', 'select app.send_chat_post(tests.chat_team(''Navy''), gen_random_uuid(), ''hi'', null, ''{}''::uuid[])') || ' '
          || tests.nd098('alice', 'select app.edit_chat_post(tests.chat_post(''Navy'', 5), 2, ''Practice is at 6 on Thursday'', ''{}''::uuid[])') || ' '
          || tests.nd098('luis', 'select app.remove_chat_post(tests.chat_post(''Navy'', 3), null)') || ' ' || tests.nd098('bob', 'select app.set_chat_reaction(tests.chat_post(''Navy'', 6), ''heart''::app.chat_emoji, true)'),
  'none|0|0 none|0|1 none|0|1 none|0|0', '[FR-019] a send, an edit, a removal and a reaction make no notice (the notice count is the same before and after each; the audit column shows which write an entry)');
select is(tests.qrows($$select u.raw_user_meta_data ->> 'test_identifier' from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.kind = 'admin_chat_post_reported'$$), tests.srt('hal', 'ida'),
  '[FR-030, R18] bob''s report of kendra''s post notified the two admins who hold chat_reports.manage: not the reporter (bob), not the sender (kendra), not a coach or guardian');
select is(tests.q($$select count(*) from app.notice where kind in ('admin_chat_post_reported', 'chat_report_closed', 'staff_chat_report_closed', 'admin_chat_report_closed')$$), '2',
  '[FR-019] the only chat notices in the world are those two report notices (9 posts made none)');
select is(tests.q($$select n.audience::text || '/' || (n.organization_id = tests.org_id('Chargers'))::text || '/' || (n.team_id = tests.chat_team('Navy'))::text || '/' || (n.chat_report_id = tests.uid('seed012:report'))::text
                    || '/' || (n.params = jsonb_build_object('orgName', 'Chargers', 'teamName', '3rd–4th Navy'))::text || '/' || (select count(*) from jsonb_object_keys(n.params))
                    from app.notice n where n.kind = 'admin_chat_post_reported' and n.recipient_adult_id = tests.uid('hal')$$), 'admin/true/true/true/true/2',
  '[data-model §5] the report notice: audience admin, organization_id the org, team_id, chat_report_id, params exactly orgName and teamName (no sender, no post text, no note)');
select is(tests.qrows($$select k::text || ':' || app.notice_purpose(k)::text from unnest(array['admin_chat_post_reported', 'chat_report_closed', 'staff_chat_report_closed', 'admin_chat_report_closed']::app.notice_kind[]) k$$),
  tests.srt('admin_chat_post_reported:admin_notices', 'chat_report_closed:guardian_notices', 'staff_chat_report_closed:staff_notices', 'admin_chat_report_closed:admin_notices'),
  '[R17, P44] notice_purpose, unchanged, falls the four kinds to admin, guardian, staff and admin by prefix');
select is(tests.q($$select count(*) from unnest(array['admin_chat_post_reported', 'chat_report_closed', 'staff_chat_report_closed', 'admin_chat_report_closed']::app.notice_kind[]) k where app.notice_wordings(k) is not null$$), '0',
  '[plan gate Q5, P51] notice_wordings is null for all four chat kinds: any version of the purpose counts');
-- the sender holds chat_reports.manage (hal wrote H1): he is never told, can't read the detail, can't close
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.report_chat_post(tests.uid('r098h'), tests.chat_post('Navy', 6), 'about the admin'); select tests.become_owner()$$,
                   $$tests.qrows($i$select u.raw_user_meta_data ->> 'test_identifier' from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.chat_report_id = tests.uid('r098h')$i$)$$), 'ida',
  '[FR-030, US6-3, analyze fix] a report of a post sent by hal, who holds chat_reports.manage: hal gets no notice, ida does (the reporter bob is excluded too)');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.report_chat_post(tests.uid('r098h'), tests.chat_post('Navy', 6), 'about the admin'); select tests.become_owner()$$,
                   $$tests.q_as('hal', 'select count(*) from app.chat_report_detail(tests.org_id(''Chargers''), tests.uid(''r098h''), now())') || '/' || tests.q_as('ida', 'select count(*) from app.chat_report_detail(tests.org_id(''Chargers''), tests.uid(''r098h''), now())')$$), '0/1',
  '[FR-030, analyze fix] chat_report_detail: zero rows for the sender hal, one row for ida');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.report_chat_post(tests.uid('r098h'), tests.chat_post('Navy', 6), 'about the admin'); select tests.become_owner()$$,
                   $$tests.err_as('hal', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''r098h''), 1)') || '/' || tests.err_as('ida', 'select app.close_chat_report(tests.org_id(''Chargers''), tests.uid(''r098h''), 1)')$$), 'SM023/none',
  '[FR-030, analyze fix] close_chat_report: SM023 (the same answer as a missing report) for the sender hal, accepted for ida');
select is(tests.rb($$select tests.authenticate_as_adult('ida'); select app.report_chat_post(tests.uid('r098i'), tests.chat_post('Navy', 1), null); select tests.become_owner()$$,
                   $$tests.qrows($i$select u.raw_user_meta_data ->> 'test_identifier' from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.chat_report_id = tests.uid('r098i')$i$)$$), 'hal',
  '[R18] an admin who reports (ida, reading as a moderator): the other admin (hal) is notified, not the reporter');
-- the closed notice by the reporter's place
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.close_chat_report(tests.org_id('Chargers'), tests.uid('seed012:report'), 1); select tests.become_owner()$$,
                   $$tests.qrows($i$select u.raw_user_meta_data ->> 'test_identifier' || ':' || n.kind::text || ':' || n.audience::text || ':' || coalesce(n.organization_id::text, 'null') || ':' || (n.params = jsonb_build_object('orgName', 'Chargers', 'teamName', '3rd–4th Navy'))::text
                                   from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.kind = 'chat_report_closed'$i$)$$), 'bob:chat_report_closed:subject:null:true',
  '[R17, data-model §5] closing bob''s report (place family): bob gets chat_report_closed, audience subject, no organization_id (so it never reads as an admin notice), params orgName and teamName');
select is(tests.rb($$select tests.authenticate_as_adult('kendra'); select app.report_chat_post(tests.uid('r098k'), tests.chat_post('Navy', 1), null); select tests.authenticate_as_adult('hal'); select app.close_chat_report(tests.org_id('Chargers'), tests.uid('r098k'), 1); select tests.become_owner()$$,
                   $$tests.qrows($i$select u.raw_user_meta_data ->> 'test_identifier' || ':' || n.kind::text || ':' || n.audience::text from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.chat_report_id = tests.uid('r098k') and n.kind <> 'admin_chat_post_reported'$i$)$$),
  'kendra:staff_chat_report_closed:subject', '[R17] a staff reporter (kendra, team_staff) gets staff_chat_report_closed');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.report_chat_post(tests.uid('r098hh'), tests.chat_post('Navy', 1), null); select tests.authenticate_as_adult('ida'); select app.close_chat_report(tests.org_id('Chargers'), tests.uid('r098hh'), 1); select tests.become_owner()$$,
                   $$tests.qrows($i$select u.raw_user_meta_data ->> 'test_identifier' || ':' || n.kind::text || ':' || n.audience::text || ':' || coalesce(n.organization_id::text, 'null') from app.notice n join auth.users u on u.id = n.recipient_adult_id where n.chat_report_id = tests.uid('r098hh') and n.kind = 'admin_chat_report_closed'$i$)$$),
  'hal:admin_chat_report_closed:admin:null', '[R17, research F18] an admin reporter (hal, org_moderator) gets admin_chat_report_closed: audience admin but organization_id null');

-- ---------------------------------------------------------------------------------------------------------
-- 4. the outbox: one row per recipient registration (data-model §3.1 chat_queue_push)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.reset098() || '; ' || tests.luis098(), $$tests.chat_outbox_of(tests.chat_id('Navy', 'luis', 'Field 4 tonight'))$$), 'alice:pending,bob:pending',
  '[FR-016, FR-021] luis''s post queues a push for each other member with a phone (alice, bob): not luis (the sender), not gus (removed guardian) or dana (another org), hal has no phone');
select is(tests.rb(tests.reset098() || $s$; select tests.authenticate_as_adult('alice'); select app.register_push(tests.installation('alice', 2), tests.push_token('alice', 2), 'ios', null); select tests.become_owner(); $s$ || tests.luis098(),
                   $$tests.chat_outbox_of(tests.chat_id('Navy', 'luis', 'Field 4 tonight'))$$), 'alice:pending,alice:pending,bob:pending',
  '[data-model §3.1] one row per registration: alice has two phones, so two rows');
select is(tests.rb(tests.reset098() || $s$; select tests.chat_send('bob', 'Navy', 'Bob here')$s$, $$tests.chat_outbox_of(tests.chat_id('Navy', 'bob', 'Bob here'))$$), 'alice:pending',
  '[FR-021] a guardian''s post goes to the other guardian only: the sender is excluded');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v3') || $s$; select tests.chat_send('kendra', 'Navy', 'No mention here')$s$, $$tests.chat_outbox_of(tests.chat_id('Navy', 'kendra', 'No mention here'))$$),
  'alice:pending,bob:pending', '[FR-018, US1-10] luis muted Navy: a post that does not mention him queues nothing for him');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v3') || $s$; select tests.chat_send('kendra', 'Navy', '@Luis Ortega please confirm', null, array[tests.uid('luis')])$s$,
                   $$tests.chat_outbox_of(tests.chat_id('Navy', 'kendra', '@Luis Ortega please confirm'))$$), 'alice:pending,bob:pending,luis:pending',
  '[FR-018, FR-013] a post that mentions the muted member queues a push for him');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v3') || $s$; select tests.chat_send('kendra', 'Navy', 'Edit me'); select tests.mark();
                     select tests.authenticate_as_adult('kendra'); select app.edit_chat_post(tests.chat_id('Navy', 'kendra', 'Edit me'), 1, '@Luis Ortega edit me', array[tests.uid('luis')]); select tests.become_owner()$s$,
                   $$tests.chat_outbox_of(tests.chat_id('Navy', 'kendra', 'Edit me'))$$), 'luis:pending',
  '[US2-4, step 10] an edit queues a push only for the newly mentioned (luis), not for alice and bob again');
select is(tests.rb(tests.reset098() || $s$; select tests.chat_send('luis', 'Navy', 'Remove me'); select tests.mark(); select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_id('Navy', 'luis', 'Remove me'), null); select tests.become_owner()$s$,
                   $$tests.chat_outbox_of(tests.chat_id('Navy', 'luis', 'Remove me'))$$), '<none>', '[data-model §3.4 remove step 7] removing queues no push');

-- ---------------------------------------------------------------------------------------------------------
-- 5. dispatch_claim for chat rows (data-model §3.6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.dispatch_claim(integer)'::regprocedure)$$),
  'TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind, urgent boolean, chat_post_id uuid)',
  '[P45, P48, P52, P53] the claim gains chat_post_id, appended last (and notice_id may be null)');
select is(tests.q($$select has_function_privilege('api_service', 'app.dispatch_claim(integer)', 'EXECUTE')::text || '/' || has_function_privilege('authenticated', 'app.dispatch_claim(integer)', 'EXECUTE')::text$$), 'true/false',
  '[P15] dropped and created again, it is still granted to api_service only');
select is(tests.err_as('api_service', 'select app.dispatch_mark(1, ''skipped_chat_rule'', null, null, null)') || '/' || tests.err_as('api_service', 'select app.dispatch_mark(1, ''skipped_no_consent'', null, null, null)'), 'SM009/SM009',
  '[data-model §3.6] dispatch_mark refuses skipped_chat_rule as it refuses skipped_no_consent: only the claim sets them');
-- the claim's columns for a chat row (api_service): notice_id null, the post id, no notice kind, not urgent, consent granted
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098(),
                   $$tests.qrows_as('api_service', 'select (notice_id is null)::text || ''/'' || (chat_post_id = tests.chat_id(''Navy'', ''luis'', ''Field 4 tonight''))::text || ''/'' || coalesce(notice_kind::text, ''null'') || ''/'' || urgent::text || ''/'' || consent_granted::text from app.dispatch_claim(100)')$$),
  'true/true/null/false/true,true/true/null/false/true', '[data-model §3.6] two chat rows (alice, bob) are claimed: notice_id null, chat_post_id the post, notice_kind null, urgent false, consent granted');
-- guardians: the wording version decides (FR-017, P25, plan gate Q1)
select is(tests.rb(tests.reset098() || '; ' || tests.luis098(), 'tests.cl098()'), 'claimed:<none>|skipped:alice:skipped_no_consent,bob:skipped_no_consent',
  '[FR-017, Principle VII] guardians on the OLD wording push.guardian_notices.v1 (the seed): their chat pushes are skipped_no_consent and nothing is claimed');
select is(tests.rb(tests.reset098() || '; ' || tests.g098('alice', 'push.guardian_notices.v2') || '; ' || tests.luis098(), 'tests.cl098()'), 'claimed:alice|skipped:bob:skipped_no_consent',
  '[FR-017] alice has agreed to v2 (the chat wording): her push is claimed; bob, still on v1, is skipped');
select is(tests.rb(tests.reset098() || '; ' || tests.g098('alice', 'push.guardian_notices.v2') || '; ' || tests.g098('alice', 'push.guardian_notices.v2', false) || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_no_consent,bob:skipped_no_consent', '[Principle VII] the LATEST consent decides: v2 granted then v2 refused is skipped_no_consent');
-- the rule: left the room, muted, viewing, removed, archived
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098() || $s$; select tests.authenticate_as_adult('hal');
                     select app.set_registration_team(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), tests.reg_version(tests.uid('reg:C1:Chargers:2')), null); select tests.become_owner();
                     delete from app.push_outbox where notice_id is not null$s$, 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_chat_rule,bob:skipped_chat_rule', '[FR-021, LG1] the child is taken off Navy after the post was queued: both guardians have left the room, so both rows are skipped_chat_rule (the rule is judged at the claim, not at the queue)');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098() || $s$; select tests.authenticate_as_adult('alice'); select app.set_chat_mute(tests.chat_team('Navy'), true); select tests.become_owner()$s$, 'tests.cl098()'),
  'claimed:bob|skipped:alice:skipped_chat_rule', '[FR-018, step "muted"] alice muted the room after the row was queued: skipped_chat_rule for her, claimed for bob');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098() || '; select tests.set_viewer(''alice'', ''Navy'')', 'tests.cl098()'),
  'claimed:bob|skipped:alice:skipped_chat_rule', '[research R5, FR-016] alice has the room open (a live viewer row): skipped_chat_rule, so she is not pushed for what she is looking at; bob is');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098() || $s$; select tests.authenticate_as_adult('luis'); select app.remove_chat_post(tests.chat_id('Navy', 'luis', 'Field 4 tonight'), null); select tests.become_owner()$s$, 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_chat_rule,bob:skipped_chat_rule', '[data-model §3.1, step "null when removed"] a row for a post removed before the claim is skipped_chat_rule (the removed text is never pushed)');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098() || '; ' || tests.arch_season098(), 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_chat_rule,bob:skipped_chat_rule', '[FR-020, data-model §3.1] a room archived after the queue gets no push (the post''s team must not be archived)');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.luis098() || '; select tests.set_viewer(''bob'', ''Gold'')', 'tests.cl098()'), 'claimed:alice,bob|skipped:<none>',
  'control: a viewer of ANOTHER room (bob has Gold open: he is not in it, so the row is just a presence row for someone who cannot read it) does not suppress a Navy push');
-- staff and admin consent per place
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v3') || $s$; select tests.chat_send('kendra', 'Navy', '@Luis Ortega please confirm', null, array[tests.uid('luis')])$s$, 'tests.cl098()'),
  'claimed:alice,bob,luis|skipped:<none>', '[FR-017, plan gate Q3] a muted coach who is mentioned, on push.staff_notices.v3: claimed with the guardians');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.invite.v3') || $s$; select tests.chat_send('kendra', 'Navy', '@Luis Ortega please confirm', null, array[tests.uid('luis')])$s$, 'tests.cl098()'),
  'claimed:alice,bob,luis|skipped:<none>', '[FR-017] on the invitation wording push.staff_notices.invite.v3 as well');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v2') || $s$; select tests.chat_send('kendra', 'Navy', '@Luis Ortega please confirm', null, array[tests.uid('luis')])$s$, 'tests.cl098()'),
  'claimed:alice,bob|skipped:luis:skipped_no_consent', '[FR-017, research R6] a coach still on push.staff_notices.v2 (the schedule wording, which does not name chat): skipped_no_consent');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('hal', 'admin_notices', 'push.admin_notices.v1') || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:alice,bob|skipped:hal:skipped_no_consent', '[FR-017, FR-003] an admin who has posted in the room, on push.admin_notices.v1: skipped_no_consent');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('hal', 'admin_notices', 'push.admin_notices.v2') || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:alice,bob,hal|skipped:<none>', '[FR-017, FR-003] on push.admin_notices.v2: claimed (hal is in chat_people because he posted, and still holds team_chats.read)');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('hal', 'admin_notices', 'push.admin_notices.v3') || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:alice,bob,hal|skipped:<none>', '[026, ADR 0009] on push.admin_notices.v3 (the wording without the second sign-in step): claimed, as on v2');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('ida', 'admin_notices', 'push.admin_notices.v2') || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:alice,bob|skipped:<none>', '[FR-003, FR-021] an admin who has NOT posted in the room (ida) is not in it: no row, no push, whatever her consent');
-- a parent who is also a coach: judged as staff_notices (place from chat_member_place: staff wins)
select is(tests.rb(tests.add098() || '; ' || tests.reset098() || '; ' || tests.g098('alice', 'push.guardian_notices.v2') || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_no_consent,bob:skipped_no_consent', '[FR-023, data-model §3.1] alice is now also an assistant coach of Navy: she is judged as staff, so her guardian v2 does not count (and bob is still on v1)');
select is(tests.rb(tests.add098() || '; ' || tests.reset098() || '; ' || tests.g098('alice', 'push.guardian_notices.v1') || '; select tests.authenticate_as_adult(''alice''); select app.record_consent_for(tests.installation(''alice''), ''staff_notices'', true, ''push.staff_notices.v3''); select tests.become_owner(); '
                   || tests.luis098(), 'tests.cl098()'), 'claimed:alice|skipped:bob:skipped_no_consent',
  '[FR-023] with staff v3 (and guardian v1) the same adult is claimed: the staff purpose decides');
-- Principle VII: an opt-out after the row is queued, per purpose
select is(tests.rb(tests.reset098() || '; ' || tests.g098('alice', 'push.guardian_notices.v2') || $s$; select tests.authenticate_as_adult('alice'); select app.unregister_push(tests.installation('alice'), true);
                     select app.register_push(tests.installation('alice'), tests.push_token('alice'), 'ios', null); select tests.become_owner()$s$ || '; ' || tests.luis098(), 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_no_consent,bob:skipped_no_consent', '[Principle VII, ADR 0009, P55] alice turned notifications off (unregister_push with the opt-out records a no) and put the phone back (as 060 does): her chat push is skipped_no_consent');
select is(tests.rb(tests.reset098() || '; ' || tests.g098('alice', 'push.guardian_notices.v2') || '; ' || tests.luis098() || $s$; select tests.authenticate_as_adult('alice'); select app.unregister_push(tests.installation('alice'), true); select tests.become_owner()$s$,
                   $$tests.cl098() || '|' || tests.q('select count(*) from app.push_outbox o where o.chat_post_id = tests.chat_id(''Navy'', ''luis'', ''Field 4 tonight'') and o.push_registration_id is null and o.status = ''undeliverable''')$$),
  'claimed:<none>|skipped:bob:skipped_no_consent|1', '[Principle VII] opting out AFTER the row was queued deletes the phone: the row has no registration left and is undeliverable, never sent (bob''s row, on v1, is skipped_no_consent)');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v3') || $s$; select tests.chat_send('kendra', 'Navy', '@Luis Ortega please confirm', null, array[tests.uid('luis')])$s$ || '; ' || tests.opt098('luis', 'staff_notices', 'push.staff_notices.v3'), 'tests.cl098()'),
  'claimed:<none>|skipped:alice:skipped_no_consent,bob:skipped_no_consent,luis:skipped_no_consent', '[Principle VII, ADR 0009] a coach who opted out of staff notices (record_consent_for granted = false on the chat wording) after the row was queued: skipped_no_consent');
select is(tests.rb(tests.reset098() || '; ' || tests.v2098() || '; ' || tests.ph098('hal', 'admin_notices', 'push.admin_notices.v2') || '; ' || tests.luis098() || '; ' || tests.opt098('hal', 'admin_notices', 'push.admin_notices.v2'), 'tests.cl098()'),
  'claimed:alice,bob|skipped:hal:skipped_no_consent', '[Principle VII] an admin who opted out of admin notices after queueing: skipped_no_consent');
-- 011's staff schedule kinds under v2 and v3 (R6: v3 widens v2)
select is(tests.qrows($$select unnest(app.notice_wordings('staff_schedule_event_added'))$$),
  tests.srt('push.staff_notices.v2', 'push.staff_notices.invite.v2', 'push.staff_notices.v3', 'push.staff_notices.invite.v3'), '[R6, P50] the staff schedule kinds are covered by four wordings: v2 and invite.v2 (011) and v3 and invite.v3');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v2') || '; ' || tests.sched098(), $$tests.qrows_as('api_service', 'select notice_kind::text from app.dispatch_claim(100) where expo_push_token = tests.push_token(''luis'')')$$),
  'staff_schedule_event_added', '[FR-016 of 011, R6] a coach who agreed to push.staff_notices.v2 before this feature still gets schedule pushes');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v3') || '; ' || tests.sched098(), $$tests.qrows_as('api_service', 'select notice_kind::text from app.dispatch_claim(100) where expo_push_token = tests.push_token(''luis'')')$$),
  'staff_schedule_event_added', '[R6] and one on push.staff_notices.v3 gets them too (v3 widens v2)');
select is(tests.rb(tests.reset098() || '; ' || tests.ph098('luis', 'staff_notices', 'push.staff_notices.v1') || '; ' || tests.sched098(), $$tests.qrows_as('api_service', 'select notice_kind::text from app.dispatch_claim(100) where expo_push_token = tests.push_token(''luis'')')$$),
  '<none>', '[011 FR-016] and one on v1 still does not (skipped_no_consent): unchanged');
-- the wording list, the consent function and the opt-out row (data-model §3.1, §3.6)
select is(tests.qrows($$select 'guardian:' || w from unnest(app.chat_push_wordings('guardian_notices'::app.consent_purpose)) w union all select 'staff:' || w from unnest(app.chat_push_wordings('staff_notices'::app.consent_purpose)) w
                         union all select 'admin:' || w from unnest(app.chat_push_wordings('admin_notices'::app.consent_purpose)) w$$),
  tests.srt('guardian:push.guardian_notices.v2', 'staff:push.staff_notices.v3', 'staff:push.staff_notices.invite.v3', 'admin:push.admin_notices.v2', 'admin:push.admin_notices.v3'),
  '[FR-017, plan Q1, contracts CHAT_PUSH_WORDINGS] app.chat_push_wordings: guardian v2; staff v3 and invite.v3; admin v2 and v3 (026) (the contracts test pins a literal copy of this list)');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v3')$$) || '/'
          || tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.invite.v3')$$) || '/'
          || tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v4')$$), 'none/none/SM009',
  '[P47, ADR 0009] staff v3 and invite.v3 are recorded; an unknown version (v4) is refused (071 used v3 here before this feature)');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v1')$$) || '/' || tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v2')$$)
          || '/' || tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.invite_org.v1')$$), 'none/none/none',
  '[R6, P56] the old staff versions are still accepted (history, old builds): v1, v2 and the org-role invite wording');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v2')$$) || '/' || tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v1')$$)
          || '/' || tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v4')$$), 'none/none/SM009',
  '[P56] admin v2 is accepted next to v1; v4 is not a wording');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v3')$$), 'none',
  '[026, ADR 0009] admin v3 (the prompt without the second sign-in step) is recorded');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.unregister_push(tests.installation('alice'), true); select tests.become_owner()$$,
                   $$tests.q($i$select wording_version || ':' || granted::text from app.consent_event where adult_id = tests.uid('alice') and purpose = 'guardian_notices' order by id desc limit 1$i$)$$), 'push.guardian_notices.v2:false',
  '[R6, P55] unregister_push with the opt-out now records the chat wording (v2) as the guardian''s no');

select * from finish();
rollback;
