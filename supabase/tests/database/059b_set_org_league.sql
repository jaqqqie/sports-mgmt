-- 059b_set_org_league.sql  (T015, tests-first; specs/008-league-layer FR-003, FR-004, FR-005, FR-006, FR-009, FR-010, FR-011, SC-002, US2-AS1..9, Principles I and IV)
-- World: tests.seed_world() (Chargers and Mustangs in HCYFL; Rams in Hill Country; ida administers Chargers and Rams) plus, built here, "Joiner":
--   an org created with no league, admins ana and bea (passkey, fresh), cal (admin, then removed by ana), wes (head coach of a team), rita (registrar, fresh check).
-- Recipients (FR-006): the ACTIVE holders of an admin role: ana and bea. Not cal (removed), wes (coach), rita (registrar).
begin;
select plan(69);

select tests.seed_world_or_diag();

create function tests.refusal(p_sql text) returns text language plpgsql as $f$
declare e int := tests.audit_total(); r text;
begin
  perform tests.mark();
  r := tests.err_detail_as('sm_operator', p_sql);
  -- '<sqlstate>:<detail>/<audit entries added>/<notices added>'
  return r || '/' || (tests.audit_total() - e) || '/' || (select count(*) from tests.new_admin_notices());
end $f$;

-- ---------------------------------------------------------------------------------------------------------
-- 0. Who may call it (FR-003: the operator only), and the catalog says the same
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(p.persona, 'select ops.set_org_league(gen_random_uuid(), null, gen_random_uuid())'), '42501', format('[FR-003, Principle I] %s cannot execute ops.set_org_league', p.persona))
  from (values ('anon'), ('hal'), ('api_service'), ('service_role')) p(persona) order by p.persona;
select is(tests.q($$select has_function_privilege('authenticated', 'ops.set_org_league(uuid,uuid,uuid)', 'execute')::text || '/' || has_function_privilege('anon', 'ops.set_org_league(uuid,uuid,uuid)', 'execute')::text
          || '/' || has_function_privilege('sm_operator', 'ops.set_org_league(uuid,uuid,uuid)', 'execute')::text$$), 'false/false/true',
  '[FR-003] only sm_operator holds execute on ops.set_org_league (010''s grant list)');
select is(tests.q($$select pg_get_function_result('ops.set_org_league(uuid,uuid,uuid)'::regprocedure)$$), 'void', '[data-model §2.2] ops.set_org_league(p_org, p_from, p_to) returns void');

-- ---------------------------------------------------------------------------------------------------------
-- The world of this file
-- ---------------------------------------------------------------------------------------------------------
select tests.make_user('ana'); select tests._ensure_session('ana', 'main'); select tests.profile('ana', 'Ana', 'Salazar', '+14155550141');
select tests.make_user('bea'); select tests._ensure_session('bea', 'main'); select tests.profile('bea', 'Bea', 'Barnes', '+14155550143');
select tests.make_user('cal'); select tests._ensure_session('cal', 'main'); select tests.profile('cal', 'Cal', 'Cruz', '+14155550144');
select tests.make_user('wes'); select tests._ensure_session('wes', 'main'); select tests.profile('wes', 'Wes', 'Tanner', '+14155550142');
select tests.make_user('rita'); select tests._ensure_session('rita', 'main'); select tests.profile('rita', 'Rita', 'Reyes', '+14155550145');
select is(tests.q_as('sm_operator', $$select (ops.create_org(null, 'Joiner') is not null)::text$$), 'true', 'fixture (T003): the operator creates Joiner with no league');
select is(tests.err($$select tests.add_first_admin('Joiner', 'ana')$$), 'none', 'fixture: ana is the first admin of Joiner');
select tests.err($$select tests.enroll_mfa('ana')$$);
select tests.err($$select tests.pass_mfa('ana')$$);
select is(tests.err($$select tests.add_admin('Joiner', 'ana', 'bea')$$), 'none', 'fixture: bea is a second admin');
select tests.err($$select tests.enroll_mfa('bea')$$);
select tests.err($$select tests.pass_mfa('bea')$$);
select is(tests.err($$select tests.add_admin('Joiner', 'ana', 'cal')$$), 'none', 'fixture: cal is a third admin ...');
select tests.err($$select tests.authenticate_as_adult('ana')$$);
select is(tests.err($$select app.remove_admin(tests.membership_id('cal', 'Joiner'))$$), 'none', 'fixture: ... removed by ana, so she holds no admin role now');
select tests.err($$select tests.become_owner()$$);
select tests.err($$select tests.authenticate_as_adult('ana')$$);
select tests.err($$select app.create_season(tests.org_id('Joiner'), tests.uid('season:Joiner'), 'Fall 2027', 'tackle_football', date '2027-08-03', date '2027-11-14', date '2027-09-01', null)$$);
select tests.err($$select app.add_division(tests.org_id('Joiner'), tests.uid('season:Joiner'), tests.uid('division:Joiner:8U'), '8U', 'age', 7, 8, null)$$);
select tests.err($$select app.add_team(tests.org_id('Joiner'), tests.uid('division:Joiner:8U'), tests.uid('team:Joiner:8U Navy'), '8U Navy')$$);
select tests.err($$select tests.become_owner()$$);
select is(tests.err($$select tests.add_staff('Joiner', 'ana', 'wes', 'coach', tests.uid('team:Joiner:8U Navy'), 'head')$$), 'none', 'fixture: wes is head coach of 8U Navy');
select is(tests.err($$select tests.add_staff('Joiner', 'ana', 'rita', 'registrar', null, null, 'rita_reg')$$), 'none', 'fixture: rita is registrar');
select tests.err($$select tests.enroll_mfa('rita')$$);
select tests.err($$select tests.pass_mfa('rita')$$);
select is(tests.qrows($$select m.adult_id::text from app.membership m where m.organization_id = tests.org_id('Joiner') and m.status = 'active' and m.role = 'org_admin'$$),
  tests.srt(tests.uid('ana')::text, tests.uid('bea')::text), 'fixture: Joiner''s active admins are ana and bea (cal removed; wes and rita hold other roles)');
select is(tests.q_as('ana', $$select count(*) from app.league$$) || '/' || tests.q_as('rita', $$select count(*) from app.league$$), '0/0',
  '[FR-010] before any change: neither an admin nor the registrar of a standalone org reads a league row');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Join: from nothing to HCYFL (US2-AS1)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.set_org_league(tests.org_id('Joiner'), null, tests.league_id('HCYFL'))$$), '1/0/org.league_changed',
  '[FR-003, FR-005, SC-002, US2-AS1] adding an org to a league writes exactly one org.league_changed entry');
select is(tests.q($$select league_id::text from app.organization where id = tests.org_id('Joiner')$$), tests.league_id('HCYFL')::text, '[FR-003] the org now belongs to HCYFL');
select is(tests.q($$select (league_id = tests.league_id('HCYFL'))::text || '/' || (organization_ids = array[tests.org_id('Joiner')])::text || '/' || actor_kind || '/' || (actor_adult_id is null)::text
                           || '/' || actor_display_name from audit.entry where action = 'org.league_changed' order by id desc limit 1$$),
  'true/true/operator/true/Sports app team', '[FR-005, data-model §3] the entry names the league after (HCYFL), exactly the one org, and the operator ("Sports app team", no adult)');
select is(tests.q($$select (before = jsonb_build_object('leagueId', null, 'leagueName', null))::text from audit.entry where action = 'org.league_changed' order by id desc limit 1$$), 'true',
  '[FR-005, data-model §3] before = {leagueId: null, leagueName: null}: keys present, null for "no league"');
select is(tests.q($$select (after = jsonb_build_object('leagueId', tests.league_id('HCYFL'), 'leagueName', 'HCYFL', 'orgName', 'Joiner'))::text from audit.entry where action = 'org.league_changed' order by id desc limit 1$$), 'true',
  '[FR-005, data-model §3] after = {leagueId, leagueName: HCYFL, orgName: Joiner}');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience || ':' || org_name from tests.new_admin_notices()$$),
  tests.srt('ana:org_league_changed:admin:Joiner', 'bea:org_league_changed:admin:Joiner'),
  '[FR-006, SC-002, US2-AS1, US2-AS9] one org_league_changed notice per ACTIVE admin (ana, bea), audience admin, org Joiner; none to cal (removed), wes (coach), rita (registrar)');
select is(tests.q($$select (params = jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'orgName', 'Joiner', 'newName', 'HCYFL'))::text
                      from app.notice where recipient_adult_id = tests.uid('ana') and kind::text = 'org_league_changed' order by created_at desc, id limit 1$$), 'true',
  '[data-model §2.2 step 8] params are exactly {actorName, actorKind, orgName, newName}: oldName is ABSENT (not null) when the org had no league');
select is(tests.q($$select (audit_entry_id = (select max(id) from audit.entry where action = 'org.league_changed'))::text from app.notice where recipient_adult_id = tests.uid('bea') and kind::text = 'org_league_changed'$$), 'true',
  '[FR-006] the notice points at the audit entry');
select is(tests.q_as('ana', $$select name from app.league$$), 'HCYFL', '[FR-010, US2-AS1] from the next statement ana reads the league row she joined (HCYFL)');
select is(tests.q_as('rita', $$select name from app.league$$) || '/' || tests.q_as('rita', $$select league_id::text from app.organization where id = tests.org_id('Joiner')$$),
  'HCYFL/' || tests.league_id('HCYFL')::text, '[US2-AS9, 007 FR-004] the registrar sees the new league (name and id) on the org, without being told');
select is(tests.q_as('wes', $$select count(*) from app.my_coached_teams() where league_name = 'HCYFL'$$), '1', '[FR-007] the coach''s team now carries the league name');
select is(tests.qrows_as('sm_operator', $$select league_name from ops.list_orgs() where org_name = 'Joiner'$$), 'HCYFL', '[FR-008] the operator''s list shows Joiner under HCYFL');
select is(tests.q_as('hal', $$select count(*) from app.organization where id = tests.org_id('Joiner')$$), '0', '[Principle I] joining HCYFL gives hal (an HCYFL org admin) no read of Joiner: shared league membership is not access');
select is(tests.q_as('ana', $$select count(*) from app.organization where id <> tests.org_id('Joiner')$$), '0', '[Principle I] ... nor does it give ana a read of hal''s orgs');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Move: HCYFL to Hill Country (US2-AS3)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.set_org_league(tests.org_id('Joiner'), tests.league_id('HCYFL'), tests.league_id('Hill Country'))$$), '1/0/org.league_changed',
  '[FR-003, FR-005, SC-002, US2-AS3] a move is ONE change: one entry (not a leave plus a join)');
select is(tests.q($$select (league_id = tests.league_id('Hill Country'))::text || '/' || (organization_ids = array[tests.org_id('Joiner')])::text
                      from audit.entry where action = 'org.league_changed' order by id desc limit 1$$), 'true/true', '[data-model §3] the entry names the league AFTER and the one org');
select is(tests.q($$select (before = jsonb_build_object('leagueId', tests.league_id('HCYFL'), 'leagueName', 'HCYFL'))::text || '/'
                           || (after = jsonb_build_object('leagueId', tests.league_id('Hill Country'), 'leagueName', 'Hill Country', 'orgName', 'Joiner'))::text
                      from audit.entry where action = 'org.league_changed' order by id desc limit 1$$), 'true/true', '[FR-005] before and after carry both leagues, ids and names');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$), tests.srt('ana:org_league_changed:admin', 'bea:org_league_changed:admin'),
  '[FR-006, SC-002, US2-AS3] one notice per admin, again');
select is(tests.q($$select (params = jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'orgName', 'Joiner', 'oldName', 'HCYFL', 'newName', 'Hill Country'))::text
                      from app.notice where recipient_adult_id = tests.uid('ana') and kind::text = 'org_league_changed' order by created_at desc, id limit 1$$), 'true',
  '[data-model §2.2 step 8] params carry orgName, oldName HCYFL and newName Hill Country');
select is(tests.q_as('ana', $$select name from app.league$$), 'Hill Country', '[FR-010] from the next statement ana reads Hill Country and no longer HCYFL');
select is(tests.q_as('bea', $$select count(*) from app.league where name = 'HCYFL'$$), '0', '[FR-010] ... bea too: an org that left a league can no longer read its row');
select is(tests.q_as('ida', $$select count(*) from app.league$$), '2', '[FR-010] ida (admin of Chargers in HCYFL and Rams in Hill Country) still reads both leagues');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Leave: out of Hill Country (US2-AS2), then history (US2-AS7, US2-AS8, FR-009, FR-011)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.set_org_league(tests.org_id('Joiner'), tests.league_id('Hill Country'), null)$$), '1/0/org.league_changed',
  '[FR-003, FR-005, SC-002, US2-AS2] taking an org out of its league writes one entry');
select is(tests.q($$select (league_id = tests.league_id('Hill Country'))::text || '/' || (organization_ids = array[tests.org_id('Joiner')])::text || '/'
                           || (before = jsonb_build_object('leagueId', tests.league_id('Hill Country'), 'leagueName', 'Hill Country'))::text || '/'
                           || (after = jsonb_build_object('leagueId', null, 'leagueName', null, 'orgName', 'Joiner'))::text
                      from audit.entry where action = 'org.league_changed' order by id desc limit 1$$), 'true/true/true/true',
  '[data-model §3] leaving: league_id is the league BEFORE (coalesce(to, from)); after = {leagueId: null, leagueName: null, orgName}');
select is(tests.qrows($$select recipient || ':' || kind from tests.new_admin_notices()$$), tests.srt('ana:org_league_changed', 'bea:org_league_changed'), '[FR-006, SC-002, US2-AS2] one notice per admin');
select is(tests.q($$select (params = jsonb_build_object('actorName', 'Sports app team', 'actorKind', 'operator', 'orgName', 'Joiner', 'oldName', 'Hill Country'))::text
                      from app.notice where recipient_adult_id = tests.uid('bea') and kind::text = 'org_league_changed' order by created_at desc, id limit 1$$), 'true',
  '[data-model §2.2 step 8] params: orgName and oldName only (newName ABSENT, not null)');
select is(tests.q($$select (league_id is null)::text from app.organization where id = tests.org_id('Joiner')$$), 'true', '[FR-003] the org has no league again');
select is(tests.q_as('ana', $$select count(*) from app.league$$) || '/' || tests.q_as('rita', $$select count(*) from app.league$$), '0/0', '[FR-010, US2-AS2] no league row is readable by Joiner''s admins or registrar any more');
select is(tests.q_as('wes', $$select count(*) from app.my_coached_teams() where league_name is null$$), '1', '[FR-007] the coach''s team shows no league name');

select tests.mark();
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('Hill Country'), 'Hill Country Region')$$), 'none', 'fixture step: the operator renames the league Joiner left');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), 'ida', '[FR-009, US2-AS7] only ida (admin of Rams, still in it) is told; ana and bea, whose org left, hear nothing');
select is(tests.q($$select (organization_ids = array[tests.org_id('Rams')])::text from audit.entry where action = 'league.renamed' order by id desc limit 1$$), 'true',
  '[FR-009, US2-AS7] the rename entry names Rams only: it never shows in Joiner''s activity');
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL'), 'HCYFL Two')$$), 'none', 'fixture step: and the first league, which Joiner passed through');
select is(tests.qrows($$select recipient from tests.new_admin_notices() where recipient in ('ana', 'bea', 'wes', 'rita')$$), '<none>', '[FR-009] ... still nothing for Joiner''s people');
select is(tests.q($$select count(*) from audit.entry where action = 'league.renamed' and organization_ids @> array[tests.org_id('Joiner')]$$), '0', '[FR-009, US2-AS7] no rename entry names Joiner');
select is(tests.q($$select count(*) from audit.entry where action = 'org.league_changed' and organization_ids = array[tests.org_id('Joiner')]$$), '3',
  '[SC-002] Joiner has exactly three league-change entries: join, move, leave');
-- string_agg skips the null leagueName of the leave entry: three entries, two names
select is(tests.q($$select string_agg(after ->> 'leagueName', ',' order by id) from audit.entry where action = 'org.league_changed'$$), 'HCYFL,Hill Country',
  '[FR-011, US2-AS8, Principle IV] the entries keep the names they were written with (HCYFL, Hill Country; the leave has none), after both leagues were renamed');
select is(tests.q($$select (params ->> 'newName') from app.notice where recipient_adult_id = tests.uid('ana') and kind::text = 'org_league_changed' order by created_at, id limit 1$$), 'HCYFL',
  '[FR-011, US2-AS8] ana''s first notice still says HCYFL: history is not rewritten when the league is renamed to "HCYFL Two"');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Refusals change nothing (FR-004, US2-AS4..6): SQLSTATE:detail / entries added / notices added
-- ---------------------------------------------------------------------------------------------------------
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Chargers'), tests.league_id('HCYFL Two'), tests.league_id('HCYFL Two'))$$), 'SM001:unchanged/0/0',
  '[FR-004, US2-AS4] asking for the league the org is already in: SM001, detail unchanged, no entry, no notice');
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Joiner'), null, null)$$), 'SM001:unchanged/0/0',
  '[FR-004, US2-AS5] taking an org with no league out of its league: SM001 unchanged (from = to = none), no entry, no notice');
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Chargers'), tests.league_id('Hill Country Region'), tests.league_id('Hill Country Region'))$$), 'SM001:unchanged/0/0',
  '[data-model §2.2 step 3 before step 4] from = to is "unchanged" even when the org is not in that league (the check order is pinned)');
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Chargers'), tests.league_id('Hill Country Region'), null)$$), 'SM001:league_mismatch/0/0',
  '[FR-004, edge: stale take-out] taking Chargers out of a league it is not in (it is in HCYFL Two): SM001, detail league_mismatch');
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Joiner'), tests.league_id('HCYFL Two'), tests.league_id('Hill Country Region'))$$), 'SM001:league_mismatch/0/0',
  '[FR-004, edge: stale move] moving an org with no league "from" a league: SM001 league_mismatch');
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Joiner'), tests.league_id('HCYFL Two'), null)$$), 'SM001:league_mismatch/0/0',
  '[FR-004, edge: the same org changed twice quickly] a take-out after the org already left: league_mismatch, not a wrong change');
select is(tests.refusal($$select ops.set_org_league(gen_random_uuid(), null, tests.league_id('HCYFL Two'))$$) ~ '^SM001:(?!unchanged|league_mismatch).*/0/0$', true,
  '[FR-004, US2-AS6] an unknown org: SM001 ("not found"), none of the two "no change" details, nothing written');
select is(tests.refusal($$select ops.set_org_league(tests.org_id('Joiner'), null, gen_random_uuid())$$) ~ '^SM001:(?!unchanged|league_mismatch).*/0/0$', true,
  '[FR-004, US2-AS6] an unknown league to join: SM001 not found, no entry, no notice');
select is(tests.q($$select (league_id is null)::text from app.organization where id = tests.org_id('Joiner')$$), 'true', '[FR-004] ... and Joiner is still outside any league after every refusal');
select is(tests.q($$select (league_id = tests.league_id('HCYFL Two'))::text from app.organization where id = tests.org_id('Chargers')$$), 'true', '[FR-013, FR-004] Chargers is still in HCYFL after the refusals');
select is(tests.err_as('sm_operator', $$select ops.set_org_league(null, null, tests.league_id('HCYFL Two'))$$) in ('SM001', '22004', '23502'), true, '[FR-004] a null org id is refused, never a stray change');

-- ---------------------------------------------------------------------------------------------------------
-- 5. A league with no orgs and an org with no league are both fine (edge cases)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.q_as('sm_operator', $$select (ops.create_league('Empty League') is not null)::text$$), 'true', 'fixture: a league with no orgs');
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('Empty League'), 'Empty League 2')$$), 'none', '[edge: a league with no orgs] renaming it is allowed ...');
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), '<none>', '[edge] ... and tells nobody');
select is(tests.audit_delta_as('sm_operator', $$select ops.set_org_league(tests.org_id('Joiner'), null, tests.league_id('Empty League 2'))$$), '1/0/org.league_changed',
  '[FR-001, FR-003] an org can join a league that had none, and one entry is written');
select is(tests.audit_delta_as('sm_operator', $$select ops.set_org_league(tests.org_id('Joiner'), tests.league_id('Empty League 2'), null)$$), '1/0/org.league_changed', '[FR-003] ... and leave it again');

select * from finish();
rollback;
