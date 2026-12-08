-- 071_staff_notices.sql  (T010, tests-first; FR-025, Principle VII, ADR 0009; user decision Q2 of the plan gate)
-- The coach concerned is told, in the app and by push under a separate "staff_notices" consent. Fan-out per command, the params allowlist (no ids, no contact),
-- the purpose of each kind, the two wordings, and the dispatcher: consent is per phone and per purpose, latest answer wins, and `admin_notices` consent never
-- covers a staff notice (nor the other way round) -- the admin who also coaches (ida, the Marcus case) has two independent choices.
-- The world is tests.seed_world_or_diag() including tests.seed_staff() (data-model 006 §11). olga, fay and jon (001 / 002 personas with a profile and no Chargers role)
-- are the people invited. Source: data-model 006 §3.8; contracts "Notices" and "Push"; spec FR-025.
begin;
select plan(85);

select tests.seed_world_or_diag();

create function tests.k2() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''K–2nd Navy'')' $f$;
create function tests.navy() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Navy'')' $f$;
create function tests.gold() returns text language sql as $f$ select 'tests.team_id(''Chargers'', ''Fall 2027'', ''3rd–4th Gold'')' $f$;
create function tests.aid(p_who text, p_team text, p_status text default 'active') returns text language sql as $f$
  select format('tests.assignment_id(%L, ''Chargers'', ''Fall 2027'', %L, %L)', p_who, p_team, p_status) $f$;
create function tests.aver(p_who text, p_team text) returns text language sql as $f$
  select format('tests.assignment_version(%L, ''Chargers'', ''Fall 2027'', %L)', p_who, p_team) $f$;
-- params of the newest notice of a kind for a recipient (owner-side), as jsonb; {"error": ...} when none
create function tests.np(p_who text, p_kind text) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare v jsonb;
begin
  select n.params into v from app.notice n where n.recipient_adult_id = tests.uid(p_who) and n.kind::text = p_kind order by n.created_at desc, n.id desc limit 1;
  return coalesce(v, jsonb_build_object('error', 'none'));
exception when others then
  return jsonb_build_object('error', sqlstate);
end $f$;
create function tests.ntarget(p_who text, p_kind text) returns text language plpgsql security definer set search_path = '' as $f$
declare v text;
begin
  select coalesce(t.name, '-') into v from app.notice n left join app.team t on t.id = n.team_id
   where n.recipient_adult_id = tests.uid(p_who) and n.kind::text = p_kind order by n.created_at desc, n.id desc limit 1;
  return coalesce(v, 'none');
exception when others then
  return 'ERROR:' || sqlstate;
end $f$;

-- ---------------------------------------------------------------------------------------------------------
-- A. Confirm (team role): staff_confirmed to the accepter only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n71:i1'), 'olga_k', 'email', 'olgak@invite.example.test', tests.admin_token('olga_k'), 'coach', %s, 'head')$$, tests.k2())), 'none', 'machinery: hal invites olga as head of K–2nd Navy');
select tests.mark();
select is(tests.q_as('olga', $$select app.accept_admin_invite(tests.admin_token('olga_k'))$$), 'awaiting_confirmation', 'machinery: olga accepts');
select is(tests.q($$select count(*) from tests.new_notices() where recipient = 'olga'$$), '0', '[§3.8] a coach invitee gets no admin_acceptance_awaiting_confirmation (or any) subject notice at accept');
select tests.mark();
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('olga_k'))$$), 'none', 'machinery: hal confirms');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'olga'$$), 'olga:staff_confirmed:subject',
  '[FR-025, §3.8] the new coach gets exactly one notice: staff_confirmed, audience subject (and no admin_* kind)');
select is(tests.np('olga', 'staff_confirmed'), jsonb_build_object('actorName', 'Hal Hill', 'orgName', 'Chargers', 'roleLabel', 'Coach', 'teamName', 'K–2nd Navy', 'seasonName', 'Fall 2027', 'positionLabel', 'Head coach', 'position', 'head', 'isAdminRole', false),
  '[§3.8, FR-003] params: actorName, orgName, roleLabel, teamName, seasonName, positionLabel (snapshots, strings) and the keys the app decides on: position "head", isAdminRole false');
select is(tests.ntarget('olga', 'staff_confirmed'), 'K–2nd Navy', '[§3.8] the notice carries team_id (its target)');
select is(tests.q($$select count(*) from tests.new_notices() where recipient in ('hal', 'ida', 'dana', 'jon') and kind like 'staff\_%'$$), '0', '[FR-021, FR-025] admins get no staff_* notice');
select is(tests.q($$select count(*) from tests.new_notices() where recipient = 'olga' and kind like 'admin\_%'$$), '0', '[§3.8] and no admin_* subject notice either');

-- ---------------------------------------------------------------------------------------------------------
-- B. assign_staff: staff_assigned (also for an admin who becomes a coach, SI-19)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('n71:a1'), %s, tests.uid('ray'), 'coach', 'assistant')$$, tests.navy())), 'none', 'machinery: hal adds ray to 3rd–4th Navy as assistant');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'ray:staff_assigned', '[FR-025] one staff_assigned, to ray only');
select is(tests.np('ray', 'staff_assigned'), jsonb_build_object('actorName', 'Hal Hill', 'roleLabel', 'Coach', 'teamName', '3rd–4th Navy', 'seasonName', 'Fall 2027', 'positionLabel', 'Assistant', 'position', 'assistant', 'isAdminRole', false),
  '[§3.8, FR-003] params: actorName, roleLabel, teamName, seasonName, positionLabel, position "assistant", isAdminRole false');
select is(tests.ntarget('ray', 'staff_assigned'), '3rd–4th Navy', '[§3.8] team_id is the team');
select tests.mark();
select is(tests.err_as('ida', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('n71:a2'), %s, tests.uid('hal'), 'coach', 'assistant')$$, tests.gold())), 'none', 'machinery: ida adds hal (an admin) to 3rd–4th Gold');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'hal:staff_assigned', '[SI-19, FR-025] an admin who becomes a coach is told too (staff_assigned, not an admin_* kind)');

-- ---------------------------------------------------------------------------------------------------------
-- C. Position changes: swap = two notices, each with that person's NEW position
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'head', %s)$$, tests.aid('kendra', '3rd–4th Navy'), tests.aver('kendra', '3rd–4th Navy'), tests.aid('luis', '3rd–4th Navy'))), 'none',
  'machinery: hal makes kendra head and luis an assistant (a swap)');
select is(tests.qrows($$select recipient || ':' || kind || ':' || (params ->> 'positionLabel') from tests.new_notices()$$),
  tests.srt('kendra:staff_position_changed:Head coach', 'luis:staff_position_changed:Assistant'), '[FR-025, §3.8] both people in a swap are told, each with their own new position');
select is(tests.np('luis', 'staff_position_changed'), jsonb_build_object('actorName', 'Hal Hill', 'roleLabel', 'Coach', 'teamName', '3rd–4th Navy', 'seasonName', 'Fall 2027', 'positionLabel', 'Assistant', 'position', 'assistant', 'isAdminRole', false),
  '[§3.8, FR-003] params of the position notice (position follows the new position)');
select tests.mark();
select is(tests.err_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'assistant', null)$$, tests.aid('kendra', '3rd–4th Navy'), tests.aver('kendra', '3rd–4th Navy'))), 'none', 'machinery: hal makes kendra an assistant (no swap)');
select is(tests.qrows($$select recipient || ':' || (params ->> 'positionLabel') from tests.new_notices()$$), 'kendra:Assistant', '[FR-025] a demotion without a swap tells only the person concerned');
select tests.mark();
select is(tests.err_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'assistant', null)$$, tests.aid('kendra', '3rd–4th Navy'), tests.aver('kendra', '3rd–4th Navy'))), 'none', 'machinery: the same position again (a no-op)');
select is(tests.q($$select count(*) from tests.new_notices()$$), '0', '[§7.3] a no-op sends nothing');

-- ---------------------------------------------------------------------------------------------------------
-- D. Remove from a team, remove from staff
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.err_as('hal', format($$select app.unassign_staff(tests.org_id('Chargers'), %s, %s)$$, tests.aid('ray', '3rd–4th Navy'), tests.aver('ray', '3rd–4th Navy'))), 'none', 'machinery: hal removes ray from Navy');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'ray:staff_unassigned', '[FR-025] one staff_unassigned to ray');
select is(tests.np('ray', 'staff_unassigned'), jsonb_build_object('actorName', 'Hal Hill', 'orgName', 'Chargers', 'roleLabel', 'Coach', 'teamName', '3rd–4th Navy', 'seasonName', 'Fall 2027', 'position', null, 'isAdminRole', false),
  '[§3.8, FR-003] params: actorName, orgName, roleLabel, teamName, seasonName; position is JSON null (no position in this notice)');
select is(tests.err_as('hal', format($$select * from app.assign_staff(tests.org_id('Chargers'), tests.uid('n71:a3'), %s, tests.uid('ray'), 'coach', 'assistant')$$, tests.navy())), 'none', 'machinery: ray is on Navy again (and on Gold)');
select tests.mark();
select is(tests.err_as('hal', format($$select app.remove_staff(tests.org_id('Chargers'), tests.membership_id('ray', 'Chargers'), array[%s, %s])$$, tests.aid('ray', '3rd–4th Gold'), tests.aid('ray', '3rd–4th Navy'))), 'none',
  'machinery: hal removes ray from staff (two teams)');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'ray:staff_removed', '[FR-025] ONE staff_removed, whatever the number of teams');
select is(tests.np('ray', 'staff_removed'), jsonb_build_object('actorName', 'Hal Hill', 'orgName', 'Chargers', 'roleLabel', 'Coach', 'position', null, 'isAdminRole', false), '[§3.8, FR-003] params: actorName, orgName, roleLabel (no team: there may be several), position null, isAdminRole false');
select is(tests.ntarget('ray', 'staff_removed'), '-', '[§3.8] no team target');

-- ---------------------------------------------------------------------------------------------------------
-- E. Reject (team role), step down, archived team at confirm
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n71:i2'), 'fay_rej', 'email', 'fayrej@invite.example.test', tests.admin_token('fay_rej'), 'coach', %s, 'assistant')$$, tests.k2())), 'none', 'machinery: hal invites fay to K–2nd Navy');
select is(tests.q_as('fay', $$select app.accept_admin_invite(tests.admin_token('fay_rej'))$$), 'awaiting_confirmation', 'machinery: fay accepts');
select tests.mark();
select is(tests.err_as('hal', $$select app.reject_admin_acceptance(tests.admin_invite_id('fay_rej'))$$), 'none', 'machinery: hal rejects');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_notices() where recipient = 'fay'$$), 'fay:staff_invite_rejected:subject', '[FR-025, §3.8] the accepter gets one staff_invite_rejected (no admin_acceptance_rejected)');
select is(tests.np('fay', 'staff_invite_rejected'), jsonb_build_object('orgName', 'Chargers', 'roleLabel', 'Coach', 'position', 'assistant', 'isAdminRole', false), '[§3.8, FR-003] params: orgName, roleLabel, and the invited position (fay was invited as assistant), isAdminRole false');
select tests.mark();
select is(tests.err_as('luis', format($$select app.step_down(%s, %s)$$, tests.aid('luis', '3rd–4th Navy'), tests.aver('luis', '3rd–4th Navy'))), 'none', 'machinery: luis steps down');
select is(tests.q($$select count(*) from tests.new_notices()$$), '0', '[FR-025, §3.8] stepping down sends nobody a notice (not the coach, not the admins)');

select is(tests.err_as('hal', format($$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n71:i3'), 'jon_arch', 'email', 'jonarch@invite.example.test', tests.admin_token('jon_arch'), 'coach', %s, 'assistant')$$, tests.gold())), 'none', 'machinery: hal invites jon to Gold');
select is(tests.q_as('jon', $$select app.accept_admin_invite(tests.admin_token('jon_arch'))$$), 'awaiting_confirmation', 'machinery: jon accepts');
select is(tests.err_as('hal', $$select app.archive_team(tests.org_id('Chargers'), tests.team_id('Chargers', 'Fall 2027', '3rd–4th Gold'), tests.team_version('Chargers', 'Fall 2027', '3rd–4th Gold'))$$), 'none', 'machinery: Gold is archived meanwhile');
select tests.mark();
select is(tests.err_as('hal', $$select app.confirm_admin_acceptance(tests.admin_invite_id('jon_arch'))$$), 'none', 'machinery: hal confirms into the archived team');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices() where recipient = 'jon'$$), 'jon:staff_confirmed', '[FR-014, FR-025] jon is confirmed as a coach with no team');
select is(tests.ntarget('jon', 'staff_confirmed') || '/' || (tests.np('jon', 'staff_confirmed') ? 'teamName')::text, '-/false', '[§3.8] team_id is null and no teamName param when the team was archived');

-- ---------------------------------------------------------------------------------------------------------
-- F. Params allowlist: no ids, no contact (001 FR-024, Principle II)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from app.notice where kind::text like 'staff\_%' and (params::text ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-' or params::text ~ '@' or params::text ~ '\+1[0-9]{6}')$$), '0',
  '[§3.8, Principle II] no staff notice carries an id, an email or a phone number');
select is(tests.q($$select count(*) from app.notice n where kind::text like 'staff\_%' and exists (select 1 from jsonb_object_keys(n.params) k
                       where k not in ('actorName', 'orgName', 'roleLabel', 'teamName', 'seasonName', 'positionLabel', 'position', 'isAdminRole'))$$), '0', '[§3.8] only the allowlisted keys appear (position and isAdminRole added for FR-003)');
select is(tests.q($$select (app.team_notice_params('org_admin', null, null, false)->>'isAdminRole') || '/' || (app.team_notice_params('coach', null, null, false)->>'isAdminRole')$$), 'true/false',
  '[FR-003, research R4] isAdminRole is true exactly when the role holds staff.manage (org_admin yes, coach no), never read from a label');
select is(tests.err($$select app.notify_admin(tests.uid('hal'), 'staff_confirmed', 'subject', tests.org_id('Chargers'), null, null, '{"isAdminRole":"yes"}'::jsonb)$$) || '/' || tests.err($$select app.notify_admin(tests.uid('hal'), 'staff_confirmed', 'subject', tests.org_id('Chargers'), null, null, '{"position":"captain"}'::jsonb)$$), 'SM009/SM009',
  '[FR-003] the notice params check refuses a non-boolean isAdminRole and a position other than head, assistant or null');
select is(tests.q($$select count(*) from app.notice where kind::text like 'staff\_%' and audience <> 'subject'$$), '0', '[§3.8] every staff notice has audience subject');
select is(tests.q($$select count(*) from app.notice where kind::text like 'staff\_%' and organization_id is null$$), '0', '[§3.8] and names its org');

-- ---------------------------------------------------------------------------------------------------------
-- G. Purposes and wordings (ADR 0009)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from unnest(array['staff_confirmed', 'staff_assigned', 'staff_position_changed', 'staff_unassigned', 'staff_removed', 'staff_invite_rejected']::app.notice_kind[]) k
                       where app.notice_purpose(k)::text = 'staff_notices'$$), '6', '[§3.8] every staff_* kind belongs to the staff_notices purpose');
select is(tests.q($$select app.notice_purpose('admin_invite_sent')::text || '/' || app.notice_purpose('org_renamed')::text || '/' || app.notice_purpose('league_renamed')::text || '/' || app.notice_purpose('admin_removed')::text$$),
  'admin_notices/admin_notices/admin_notices/admin_notices', '[§3.8] admin_* kinds, org_renamed and league_renamed stay admin_notices');
select is(tests.q($$select app.notice_purpose('child_updated')::text || '/' || app.notice_purpose('invite_sent')::text$$), 'guardian_notices/guardian_notices', '[§3.8] the 001 kinds stay guardian_notices');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v1')$$), 'none', '[FR-025, ADR 0009] the Teams-tab ask is recorded');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis', 2), 'staff_notices', true, 'push.staff_notices.invite.v1')$$), 'none', '[FR-025] so is the ask on the invite acceptance screen');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.admin_notices.v1')$$), 'SM009', '[ADR 0009] another purpose''s wording is refused (SM009)');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v4')$$), 'SM009', '[ADR 0009] an unknown version is refused (SM009)');
select is(tests.err_as('luis', $$select app.record_consent_for(tests.installation('luis'), 'admin_notices', true, 'push.staff_notices.v1')$$), 'SM009', '[ADR 0009] and a staff wording does not record an admin consent (SM009)');
select is(tests.q($$select string_agg(purpose::text || ':' || granted::text || ':' || wording_version, ',' order by id) from app.consent_event where adult_id = tests.uid('luis')$$),
  'staff_notices:true:push.staff_notices.v1,staff_notices:true:push.staff_notices.invite.v1', '[Principle VII] append-only, per purpose, with the wording version');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', $q$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v2')$q$)), 'none', '[FR-016, 011 §3.5] the Teams-tab re-ask wording v2 is recorded');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', $q$select app.record_consent_for(tests.installation('luis', 2), 'staff_notices', true, 'push.staff_notices.invite.v2')$q$)), 'none', '[FR-016, plan gate Q2] ... and so is the invite ask''s v2');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', $q$select app.record_consent_for(tests.installation('luis'), 'staff_notices', true, 'push.staff_notices.v3')$q$)), 'none', '[012 R6, P47] the chat wording v3 is recorded');
select is(tests.rb('', format('tests.err_as(%L, %L)', 'luis', $q$select app.record_consent_for(tests.installation('luis', 2), 'staff_notices', true, 'push.staff_notices.invite.v3')$q$)), 'none', '[012 R6, P47] ... and so is the invite ask''s v3');

-- ---------------------------------------------------------------------------------------------------------
-- H. Push: one outbox row per registration; the dispatcher checks the consent of the notice's own purpose, per phone
--    ida (admin of O1 and O3, assistant coach of K–2nd Navy) has two phones; only phone 1 ever consents.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('ida', $$select app.register_push(tests.installation('ida'), tests.push_token('ida'), 'ios', null)$$) || '/'
          || tests.err_as('ida', $$select app.register_push(tests.installation('ida', 2), tests.push_token('ida', 2), 'android', null)$$), 'none/none', 'machinery: ida registers two phones, no consent recorded');
select is(tests.err_as('ida', $$select app.record_consent_for(tests.installation('ida'), 'admin_notices', true, 'push.admin_notices.v1')$$), 'none', 'machinery: phone 1 says yes to ADMIN notices only');
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
-- 1: a staff notice with only admin_notices consent
select is(tests.err_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'head', %s)$$, tests.aid('ida', 'K–2nd Navy'), tests.aver('ida', 'K–2nd Navy'), tests.aid('olga', 'K–2nd Navy'))), 'none',
  'machinery: hal makes ida head of K–2nd Navy (swap with olga)');
select is(tests.qrows($$select recipient || ':' || status || ':' || notice_kind from tests.new_outbox() where recipient = 'ida'$$),
  tests.srt('ida:pending:staff_position_changed', 'ida:pending:staff_position_changed'), '[FR-025, 001 FR-024] one outbox row per registration of the recipient (two phones, two rows)');
select is(tests.qrows($$select recipient from tests.new_outbox() where recipient = 'olga'$$), '<none>', '[§3.8] olga has no registration: no outbox row for her notice');
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text from app.dispatch_claim(100)$$), '<none>',
  '[Principle VII, ADR 0009] an admin_notices yes does not cover a staff notice: nothing is claimed for sending');
select is(tests.qrows($$select status from tests.new_outbox() where recipient = 'ida'$$), tests.srt('skipped_no_consent', 'skipped_no_consent'), '[Principle VII] both rows are skipped_no_consent');
-- 2: phone 1 says yes to staff notices
select is(tests.err_as('ida', $$select app.record_consent_for(tests.installation('ida'), 'staff_notices', true, 'push.staff_notices.v1')$$), 'none', 'machinery: phone 1 says yes to staff notices');
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select is(tests.err_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'assistant', null)$$, tests.aid('ida', 'K–2nd Navy'), tests.aver('ida', 'K–2nd Navy'))), 'none', 'machinery: hal makes ida an assistant again');
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text || ':' || notice_kind::text from app.dispatch_claim(100)$$),
  tests.srt(tests.push_token('ida') || ':true:staff_position_changed'), '[FR-025, ADR 0009, §3.8] phone 1 is claimed with consent_granted, and the result carries notice_kind; phone 2 (never consented) is not');
select is(tests.q($$select count(*) from tests.new_outbox() where recipient = 'ida' and status = 'skipped_no_consent'$$), '1', '[Principle VII] consent is per phone: phone 2 (never consented) is skipped_no_consent, phone 1 is not');
-- 3: a later no stops it
select is(tests.err_as('ida', $$select app.record_consent_for(tests.installation('ida'), 'staff_notices', false, 'push.staff_notices.v1')$$), 'none', 'machinery: phone 1 turns staff notices off');
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select is(tests.err_as('hal', format($$select app.set_staff_position(tests.org_id('Chargers'), %s, %s, 'head', null)$$, tests.aid('ida', 'K–2nd Navy'), tests.aver('ida', 'K–2nd Navy'))), 'none', 'machinery: hal makes ida head again (no head to swap with)');
select is(tests.qrows_as('api_service', $$select expo_push_token from app.dispatch_claim(100)$$), '<none>', '[FR-034, ADR 0009] the latest answer wins: a later no stops the next staff push');
-- 4: the reverse: staff yes does not cover an admin notice
select is(tests.err_as('ida', $$select app.record_consent_for(tests.installation('ida'), 'staff_notices', true, 'push.staff_notices.v1')$$) || '/'
          || tests.err_as('ida', $$select app.record_consent_for(tests.installation('ida'), 'admin_notices', false, 'push.admin_notices.v1')$$), 'none/none', 'machinery: staff yes, admin no');
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select is(tests.err_as('hal', $$select * from app.create_admin_invite(tests.org_id('Chargers'), tests.uid('n71:i4'), 'adm_push', 'email', 'admpush@invite.example.test', tests.admin_token('adm_push'), 'org_admin', null, null)$$), 'none',
  'machinery: hal invites an admin: ida gets an admin_invite_sent notice');
select is(tests.qrows($$select notice_kind from tests.new_outbox() where recipient = 'ida'$$), tests.srt('admin_invite_sent', 'admin_invite_sent'), 'fixture: the admin notice queued a row per phone');
select is(tests.qrows_as('api_service', $$select expo_push_token from app.dispatch_claim(100)$$), '<none>', '[Principle VII, ADR 0009] a staff_notices yes does not cover an admin notice: not claimed');
select is(tests.qrows($$select status from tests.new_outbox() where recipient = 'ida'$$), tests.srt('skipped_no_consent', 'skipped_no_consent'), '[Principle VII] skipped_no_consent');
select is(tests.err_as('hal', $$select * from app.dispatch_claim(10)$$) || '/' || tests.err_as('anon', $$select * from app.dispatch_claim(10)$$), '42501/42501', '[data-model §1] still api_service only');
select is(tests.q($$select pg_get_function_result('app.dispatch_claim(integer)'::regprocedure)$$),
  'TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind, urgent boolean, chat_post_id uuid)', '[§3.8, 011 §3.5] the claim''s result gains notice_kind, so the API picks the push body, and urgent');
select is(tests.q($$select has_function_privilege('api_service', 'app.dispatch_claim(integer)', 'EXECUTE')::text || '/' || has_function_privilege('authenticated', 'app.dispatch_claim(integer)', 'EXECUTE')::text$$), 'true/false',
  '[§1, §3.8] re-created with the same grants: api_service only');
select is(tests.q($$select count(*) from app.push_outbox o join app.notice n on n.id = o.notice_id where n.kind::text like 'staff\_%' and n.recipient_adult_id in (tests.uid('luis'), tests.uid('kendra'), tests.uid('ray'), tests.uid('hal'))$$), '0',
  '[§11] personas with no push registration never get outbox rows');

select * from finish();
rollback;
