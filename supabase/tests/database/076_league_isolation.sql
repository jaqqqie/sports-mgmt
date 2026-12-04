-- 076_league_isolation.sql  (008b T008, tests-first; FR-015, FR-016, FR-018, SC-002, US1-AS4/5/6, US2-AS3/4/5/6, Principle I)
-- League personas x the three new relations (own expectation rows, tests.matrix_check), named access checks across three orgs in two leagues plus a
-- standalone org, and the I1 checks: no league admin reads another org's ids, or the name or id of another org's admin, through audit.entry or
-- app.league_activity. World: tests.seed_world() + tests.seed_leagues() (00002_league_helpers.sql):
--   HCYFL {Chargers (hal), Mustangs (dana, jon)}   Hill Country {Rams (ida)}   Wimberley (no league; pia)
--   league admins: HCYFL carla (league-only), dana (also admin of Mustangs); Hill Country otto (league-only), pia (also admin of Wimberley)
--   open league invite: glenn (HCYFL), an account, no role.   carla_stale = carla's session whose check is 7 days + 1 minute old.
-- Hand counts (data-model §2.4 policies; seed above):
--   league_membership_select = rows of the leagues where I hold league_admins.read under a FRESH check, plus my own rows.
--     HCYFL rows: carla, dana (2).  Hill Country rows: otto, pia (2).  carla/dana/otto/pia fresh -> 2.  carla_stale: own row only -> 1.  glenn: no row -> 0.
--   league_invite_select = invites (every status) of those same leagues.  HCYFL: carla (confirmed), dana_l1 (confirmed), glenn (pending) = 3.
--     Hill Country: otto, pia = 2.  carla_stale and glenn: 0 (no fresh check / no league role).
--   league_invite_contact: no policy and no grant for any role: hidden.  Writes: 42501 for everyone.
begin;
select plan(225);

select tests.seed_world_or_diag();

-- what four org admins read in every org-side relation BEFORE anyone holds a league role (FR-016: nothing changes after)
create function tests.fp76(p text) returns text language plpgsql as $f$
declare v text := ''; t text;
begin
  foreach t in array array['app.adult', 'app.organization', 'app.membership', 'app.admin_invite', 'app.admin_invite_contact', 'app.mfa_factor', 'app.season', 'app.division',
                           'app.team', 'app.team_assignment', 'app.notice', 'audit.entry', 'app.child', 'app.guardianship', 'app.league'] loop
    v := v || t || '=' || tests.q_as(p, format('select count(*) from %s', t)) || ' ';
  end loop;
  return trim(v);
end $f$;
create temp table fp76_before (persona text primary key, fp text);
insert into fp76_before select p, tests.fp76(p) from unnest(array['dana', 'hal', 'ida', 'jon']) p;

select tests.seed_leagues_or_diag();
select is(tests.q($$select count(*) from app.league_membership where status = 'active'$$) || '/' || tests.q($$select count(*) from app.league_invite where status = 'pending'$$) || '/'
          || tests.q($$select count(*) from app.organization where league_id is null$$), '4/1/1',
  'premise: the league world exists (4 active league memberships: carla, dana, otto, pia; 1 open invite: glenn; 1 standalone org: Wimberley), so the "reads nothing" checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. The matrix rows for the three new relations (FR-018, SC-002)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.matrix_check(s.persona, t.tbl, 'SELECT', t.expect), t.expect, format('[FR-018, SC-002] matrix: %s SELECT %s = %s', s.persona, t.tbl, t.expect))
  from (values ('carla', '2', '3'), ('carla_stale', '1', '0'), ('otto', '2', '2'), ('pia', '2', '2'), ('glenn', '0', '0'), ('dana', '2', '3'),
               ('hal', '0', '0'), ('alice', '0', '0'), ('olga', '0', '0'), ('nina', '0', '0'),
               ('anon', 'hidden', 'hidden'), ('service_role', 'hidden', 'hidden'), ('sm_operator', 'hidden', 'hidden'), ('api_service', 'hidden', 'hidden')) s(persona, mem, inv)
  cross join lateral (values ('app.league_membership', s.mem), ('app.league_invite', s.inv), ('app.league_invite_contact', 'hidden')) t(tbl, expect)
 order by s.persona, t.tbl;

select is(tests.matrix_check(p, t, o, '42501'), '42501', format('[FR-018, SC-002] matrix: %s %s %s = 42501 (writes only through the command functions)', p, o, t))
  from unnest(array['carla', 'carla_stale', 'otto', 'pia', 'glenn', 'dana', 'hal', 'alice', 'olga', 'nina', 'anon', 'service_role', 'sm_operator', 'api_service']) p
  cross join unnest(array['app.league_membership', 'app.league_invite', 'app.league_invite_contact']) t
  cross join unnest(array['INSERT', 'UPDATE', 'DELETE']) o
 order by p, t, o;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Carla and Otto: league-only admins read their own league and nothing of any org (FR-015, US1-AS4, US1-AS5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.fp76('carla'), 'app.adult=1 app.organization=0 app.membership=0 app.admin_invite=0 app.admin_invite_contact=0 app.mfa_factor=1 app.season=0 app.division=0 app.team=0 app.team_assignment=0 app.notice=0 audit.entry=0 app.child=0 app.guardianship=0 app.league=1',
  '[FR-015, US1-AS4] carla (league-only, fresh) reads: herself and her own factor, her league''s name, and no org row, no season, division, team, staff, invite, contact, notice, audit entry, child or other person');
select is(tests.fp76('otto'), 'app.adult=1 app.organization=0 app.membership=0 app.admin_invite=0 app.admin_invite_contact=0 app.mfa_factor=1 app.season=0 app.division=0 app.team=0 app.team_assignment=0 app.notice=0 audit.entry=0 app.child=0 app.guardianship=0 app.league=1',
  '[FR-015] otto (league-only, Hill Country): the same, for his league');
select is(tests.fp76('carla_stale'), 'app.adult=1 app.organization=0 app.membership=0 app.admin_invite=0 app.admin_invite_contact=0 app.mfa_factor=1 app.season=0 app.division=0 app.team=0 app.team_assignment=0 app.notice=0 audit.entry=0 app.child=0 app.guardianship=0 app.league=0',
  '[FR-007, FR-017] carla on a session whose check is 7 days + 1 minute old reads not even the league name');
select is(tests.fp76('glenn'), 'app.adult=1 app.organization=0 app.membership=0 app.admin_invite=0 app.admin_invite_contact=0 app.mfa_factor=0 app.season=0 app.division=0 app.team=0 app.team_assignment=0 app.notice=0 audit.entry=0 app.child=0 app.guardianship=0 app.league=0',
  '[FR-015] glenn, who holds an open league invite and no role, reads nothing');

select is(tests.qrows_as('carla', $$select name from app.league$$) || '/' || tests.qrows_as('otto', $$select name from app.league$$), 'HCYFL/Hill Country',
  '[FR-015] each league-only admin reads only their own league''s name');
select is(tests.qrows_as('carla', $$select org_name from app.league_member_orgs(tests.league_id('HCYFL'))$$), tests.srt('Chargers', 'Mustangs'),
  '[FR-015, FR-011, US1-AS6] carla reads her league''s member organizations by name: Chargers and Mustangs');
select is(tests.qrows_as('otto', $$select org_name from app.league_member_orgs(tests.league_id('Hill Country'))$$), 'Rams', '[FR-015] otto reads Hill Country''s: Rams');
select is(tests.q_as('carla', $$select count(*) from app.league_member_orgs(tests.league_id('Hill Country'))$$) || '/' || tests.q_as('otto', $$select count(*) from app.league_member_orgs(tests.league_id('HCYFL'))$$) || '/'
          || tests.q_as('carla', $$select count(*) from app.league_member_orgs(gen_random_uuid())$$) || '/' || tests.q_as('carla', $$select count(*) from app.league_member_orgs(null)$$),
  '0/0/0/0', '[FR-015] ... and the member list of another league, an unknown league or null is zero rows, never an error');
select is(tests.qrows_as('carla', $$select first_name || ':' || is_me::text from app.league_admins(tests.league_id('HCYFL'))$$), tests.srt('Carla:true', 'Dana:false'),
  '[FR-015, US1-AS5] carla reads her league''s admins by name, "you" beside herself');
select is(tests.qrows_as('otto', $$select first_name || ':' || is_me::text from app.league_admins(tests.league_id('Hill Country'))$$), tests.srt('Otto:true', 'Pia:false'),
  '[FR-015] otto reads Hill Country''s: Otto (you), Pia');
select is(tests.q_as('carla', $$select count(*) from app.league_admins(tests.league_id('Hill Country'))$$) || '/' || tests.q_as('otto', $$select count(*) from app.league_admins(tests.league_id('HCYFL'))$$), '0/0',
  '[FR-015] the admins of another league are zero rows');
select is(tests.qrows_as('carla', $$select invitee_name from app.league_invite where status = 'pending'$$), 'Glenn Hartley', '[FR-015, US1-AS5] carla reads the open invite by name: Glenn Hartley');
select is(tests.qrows_as('otto', $$select invitee_name from app.league_invite where status = 'pending'$$), '<none>', '[FR-015] otto reads none of HCYFL''s invites');
select is(tests.err_as('carla', $$select contact_value from app.league_invite_contact$$) || '/' || tests.err_as('carla', $$select token_hash from app.league_invite$$), '42501/42501',
  '[FR-015, Principle II] no contact and no token hash is readable by a league admin');
select is(tests.q($$select pg_get_function_result('app.league_member_orgs(uuid)'::regprocedure)$$) || '|' || tests.q($$select pg_get_function_result('app.league_admins(uuid)'::regprocedure)$$),
  'TABLE(org_id uuid, org_name text)|TABLE(membership_id uuid, adult_id uuid, first_name text, last_name text, role_label text, started_at timestamp with time zone, is_me boolean)',
  '[FR-015, data-model §3.4] the two read functions return only ids, names, the role label and dates (no contact, no factor status, nothing of an org)');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Dana: Mustangs admin and HCYFL league admin. Nothing crosses over either way (FR-016, US2-AS3/4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.fp76('dana'), (select b.fp from fp76_before b where b.persona = 'dana'),
  '[FR-016, US2-AS4] dana reads exactly what she read before she was a league admin (every org-side relation, counts and the league count)');
select is(tests.fp76('hal'), (select b.fp from fp76_before b where b.persona = 'hal'), '[FR-016] hal (Chargers admin) reads exactly what he read before the league roles existed');
select is(tests.fp76('ida'), (select b.fp from fp76_before b where b.persona = 'ida'), '[FR-016] ida (Rams and Chargers admin) the same');
select is(tests.fp76('jon'), (select b.fp from fp76_before b where b.persona = 'jon'), '[FR-016] jon (Mustangs co-admin, no league role) the same');
select is(tests.qrows_as('dana', $$select org_name from app.league_member_orgs(tests.league_id('HCYFL'))$$), tests.srt('Chargers', 'Mustangs'), '[US2-AS1] dana''s league page lists both member orgs by name');
select is(tests.qrows_as('dana', $$select first_name || ':' || is_me::text from app.league_admins(tests.league_id('HCYFL'))$$), tests.srt('Carla:false', 'Dana:true'), '[US2-AS1] ... and the two league admins');
select is(tests.qrows_as('dana', $$select name from app.organization$$), 'Mustangs', '[FR-016] dana reads one org row, her own (Mustangs); the Chargers are a name on the league page only');
select is(tests.q_as('dana', $$select count(*) from app.season where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('dana', $$select count(*) from app.division where organization_id = tests.org_id('Chargers')$$) || '/'
          || tests.q_as('dana', $$select count(*) from app.team where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('dana', $$select count(*) from app.team_assignment where organization_id = tests.org_id('Chargers')$$) || '/'
          || tests.q_as('dana', $$select count(*) from app.membership where organization_id = tests.org_id('Chargers')$$) || '/' || tests.q_as('dana', $$select count(*) from app.admin_invite where organization_id = tests.org_id('Chargers')$$) || '/'
          || tests.q_as('dana', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Chargers')]$$) || '/' || tests.q_as('dana', $$select count(*) from app.adult where id in (tests.uid('hal'), tests.uid('ida'))$$),
  '0/0/0/0/0/0/0/0', '[FR-015, US2-AS4] dana, a league admin of HCYFL, reads no season, division, team, assignment, membership, invite, audit entry or admin of the Chargers (a member org of her league)');
select is(tests.q_as('dana', $$select count(*) from app.league_member_orgs(tests.league_id('Hill Country'))$$) || '/' || tests.q_as('dana', $$select count(*) from app.league_admins(tests.league_id('Hill Country'))$$), '0/0',
  '[FR-015] dana reads nothing of Hill Country through the league functions');
select is(tests.qrows_as('dana', $$select o.name from app.organization o where o.id in (select authz.my_admin_area_org_ids_mfa())$$) || '/' || tests.qrows_as('dana', $$select authz.my_org_ids_with('staff.read')$$),
  'Mustangs/' || tests.org_id('Mustangs')::text, '[FR-016] her league role added nothing to her org permissions: her admin-area orgs and staff.read are Mustangs only');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Hal: Chargers admin, not a league admin: the league's name and nothing else (FR-016, US2-AS5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select name from app.league$$), 'HCYFL', '[FR-016, US2-AS5] hal reads HCYFL''s name, as today');
select is(tests.q_as('hal', $$select count(*) from app.league_member_orgs(tests.league_id('HCYFL'))$$) || '/' || tests.q_as('hal', $$select count(*) from app.league_admins(tests.league_id('HCYFL'))$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.league_invite$$) || '/' || tests.q_as('hal', $$select count(*) from app.league_membership$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$), '0/0/0/0/0',
  '[FR-016, US2-AS5] hal reads none of HCYFL''s member list, admins, invites, memberships or activity');
select is(tests.qrows_as('hal', $$select authz.my_league_ids_with('league.read')$$) || '/' || tests.q_as('hal', $$select authz.has_league_permission(tests.league_id('HCYFL'), 'league.read')$$) || '/'
          || tests.q_as('hal', $$select authz.holds_league_permission(tests.league_id('HCYFL'), 'league.read')$$), '<none>/false/false',
  '[FR-016] an org admin holds no league permission (false, never null)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Pia: Hill Country league admin AND Wimberley (standalone) admin: the spec's Luis case (US2 edge case)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('pia', $$select org_name from app.league_member_orgs(tests.league_id('Hill Country'))$$), 'Rams', '[FR-015, SC-002] pia''s Hill Country page lists Rams, not Wimberley');
select is(tests.qrows_as('pia', $$select first_name || ':' || is_me::text from app.league_admins(tests.league_id('Hill Country'))$$), tests.srt('Otto:false', 'Pia:true'), '[FR-015] ... and its two league admins');
select is(tests.qrows_as('pia', $$select name from app.league$$), 'Hill Country', '[FR-016] pia reads one league: Hill Country (Wimberley has no league)');
select is(tests.qrows_as('pia', $$select name from app.organization$$), 'Wimberley', '[FR-016] ... and one org: Wimberley, not Rams (her league''s member)');
select is(tests.q_as('pia', $$select count(*) from app.membership where organization_id in (tests.org_id('Rams'), tests.org_id('Chargers'), tests.org_id('Mustangs'))$$) || '/'
          || tests.q_as('pia', $$select count(*) from app.admin_invite where organization_id in (tests.org_id('Rams'), tests.org_id('Chargers'), tests.org_id('Mustangs'))$$) || '/'
          || tests.q_as('pia', $$select count(*) from app.season where organization_id in (tests.org_id('Rams'), tests.org_id('Chargers'), tests.org_id('Mustangs'))$$) || '/'
          || tests.q_as('pia', $$select count(*) from app.team where organization_id in (tests.org_id('Rams'), tests.org_id('Chargers'), tests.org_id('Mustangs'))$$) || '/'
          || tests.q_as('pia', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Rams'), tests.org_id('Chargers'), tests.org_id('Mustangs')]$$) || '/'
          || tests.q_as('pia', $$select count(*) from app.adult$$), '0/0/0/0/0/1',
  '[FR-015, FR-016] pia reads no row of Rams, Chargers or Mustangs, and one person only (herself: the league admin names come through the read function, not app.adult)');
select is(tests.q_as('pia', $$select count(*) from app.league_member_orgs(tests.league_id('HCYFL'))$$) || '/' || tests.q_as('pia', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$), '0/0',
  '[FR-015] nothing of HCYFL');
select is(tests.q_as('pia', $$select count(*) from audit.entry where not coalesce(organization_ids && array[tests.org_id('Wimberley')], false)$$) || '/'
          || tests.q_as('pia', $$select (count(*) > 0)::text from audit.entry$$) || '/' || tests.q_as('pia', $$select count(*) from audit.entry where action like 'league%'$$), '0/true/0',
  '[FR-015, Principle I] every audit entry pia reads belongs to Wimberley (the policy is unchanged), she reads some, and none is a league entry');
select is(tests.q_as('dana', $$select count(*) from audit.entry where action like 'league%'$$) || '/' || tests.q_as('dana', $$select count(*) from audit.entry where organization_ids is null and child_id is null$$), '0/0',
  '[FR-015, Principle I] dana''s league invite and acceptance are in no entry she reads through audit.entry (and every entry she reads is tied to her org or her child)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. The standalone org is in no league view (SC-002, FR-011)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('carla', $$select count(*) from app.league_member_orgs(tests.league_id('HCYFL')) where org_name = 'Wimberley'$$) || '/' || tests.q_as('dana', $$select count(*) from app.league_member_orgs(tests.league_id('HCYFL')) where org_name = 'Wimberley'$$) || '/'
          || tests.q_as('otto', $$select count(*) from app.league_member_orgs(tests.league_id('Hill Country')) where org_name = 'Wimberley'$$) || '/' || tests.q_as('pia', $$select count(*) from app.league_member_orgs(tests.league_id('Hill Country')) where org_name = 'Wimberley'$$),
  '0/0/0/0', '[FR-011, SC-002] Wimberley is in no league''s member list');
select is(tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('HCYFL')) a where to_jsonb(a)::text like '%Wimberley%'$$) || '/'
          || tests.q_as('otto', $$select count(*) from app.league_activity(tests.league_id('Hill Country')) a where to_jsonb(a)::text like '%Wimberley%'$$), '0/0',
  '[FR-012, SC-002] ... nor in any league''s activity');
select is(tests.q_as('carla', $$select count(*) from app.organization where name = 'Wimberley'$$) || '/' || tests.q_as('otto', $$select count(*) from app.organization where name = 'Wimberley'$$), '0/0',
  '[FR-015] ... and refused as a row to every league admin');

-- ---------------------------------------------------------------------------------------------------------
-- 7. A standalone org joins a league and leaves again; an org moves between leagues: the lists follow on the next request (FR-011, SC-002)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('sm_operator', $$select ops.set_org_league(tests.org_id('Wimberley'), null, tests.league_id('HCYFL'))$$), 'none', 'fixture step: the operator puts Wimberley into HCYFL');
select is(tests.qrows_as('carla', $$select org_name from app.league_member_orgs(tests.league_id('HCYFL'))$$), tests.srt('Chargers', 'Mustangs', 'Wimberley'), '[FR-011] carla now lists Wimberley');
select is(tests.qrows_as('pia', $$select name from app.league$$), tests.srt('HCYFL', 'Hill Country'),
  '[FR-016] pia, a Wimberley admin, reads HCYFL''s name now (an org admin of a member reads its league''s name, as today) and Hill Country''s through her league role');
select is(tests.q_as('pia', $$select count(*) from app.league_member_orgs(tests.league_id('HCYFL'))$$) || '/' || tests.q_as('pia', $$select count(*) from app.league_admins(tests.league_id('HCYFL'))$$), '0/0',
  '[FR-016] ... and nothing else of it: being an org admin of a member gives nothing in the league');
select is(tests.err_as('sm_operator', $$select ops.set_org_league(tests.org_id('Wimberley'), tests.league_id('HCYFL'), null)$$), 'none', 'fixture step: the operator takes Wimberley out again');
select is(tests.qrows_as('carla', $$select org_name from app.league_member_orgs(tests.league_id('HCYFL'))$$), tests.srt('Chargers', 'Mustangs'), '[FR-011] it disappears from carla''s list on the next request');
select is(tests.err_as('sm_operator', $$select ops.set_org_league(tests.org_id('Mustangs'), tests.league_id('HCYFL'), tests.league_id('Hill Country'))$$), 'none', 'fixture step: the operator moves Mustangs from HCYFL to Hill Country');
select is(tests.qrows_as('carla', $$select org_name from app.league_member_orgs(tests.league_id('HCYFL'))$$) || '/' || tests.qrows_as('otto', $$select org_name from app.league_member_orgs(tests.league_id('Hill Country'))$$),
  'Chargers/' || tests.srt('Mustangs', 'Rams'), '[FR-011, spec edge case] a move updates both member lists: out of HCYFL, into Hill Country');
select is(tests.qrows_as('dana', $$select name from app.league$$) || '/' || tests.q_as('dana', $$select count(*) from app.league_member_orgs(tests.league_id('Hill Country'))$$) || '/'
          || tests.qrows_as('dana', $$select first_name from app.league_admins(tests.league_id('HCYFL'))$$),
  tests.srt('HCYFL', 'Hill Country') || '/0/' || tests.srt('Carla', 'Dana'),
  '[FR-016, US2-AS6] dana, whose org moved: reads the names of both leagues (HCYFL by her league role, Hill Country as an org admin of a member), the member list of neither Hill Country, and her HCYFL role is unaffected');

-- ---------------------------------------------------------------------------------------------------------
-- 8. I1: pia's factor is reset by a Wimberley co-admin (the entry names Wimberley, Wanda, and pia's league). A Hill Country league admin
--    reads none of that through audit.entry or app.league_activity (FR-015, Principle I)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.reset_pia_by_wanda()$$);
select is(tests.q($$select count(*) from audit.entry where action = 'admin.mfa_reset' and subject_adult_id = tests.uid('pia') and actor_adult_id = tests.uid('wanda')$$), '1',
  'fixture step: wanda reset pia''s second sign-in step (one entry, actor wanda, subject pia)');
select is(tests.q_as('otto', $$select count(*) from audit.entry$$) || '/' || tests.q_as('carla', $$select count(*) from audit.entry$$) || '/' || tests.q_as('carla_stale', $$select count(*) from audit.entry$$) || '/' || tests.q_as('glenn', $$select count(*) from audit.entry$$),
  '0/0/0/0', '[FR-015, I1] audit.entry read as any league-only persona returns nothing (the policy has no league branch)');
select is(tests.q($$select count(*) from pg_policies where schemaname = 'audit' and tablename = 'entry' and (coalesce(qual, '') ilike '%league%' or coalesce(with_check, '') ilike '%league%')$$), '0',
  '[FR-015, I1] no policy on audit.entry mentions a league');
select is(tests.q_as('otto', $$select count(*) filter (where action = 'admin.mfa_reset') from app.league_activity(tests.league_id('Hill Country'))$$), '1',
  '[FR-012, FR-013] otto sees the reset in Hill Country''s activity (pia holds a league role there)');
select is(tests.q_as('otto', $$select count(*) from app.league_activity(tests.league_id('Hill Country')) a
                                where to_jsonb(a)::text ~* ('(' || tests.org_id('Wimberley')::text || '|' || tests.uid('wanda')::text || '|' || tests.uid('pia')::text || '|Wanda|Webb|Wimberley)')$$), '0',
  '[FR-015, I1] ... and no row of it carries Wimberley''s id or name, the resetting admin''s name or id, or even pia''s id');
select is(tests.q_as('otto', $$select count(*) from app.league_activity(tests.league_id('Hill Country')) a, jsonb_object_keys(to_jsonb(a)) k
                                where k in ('organization_ids', 'actor_adult_id', 'subject_adult_id', 'invite_id', 'before', 'after', 'league_ids', 'membership_id')$$), '0',
  '[FR-015, I1, data-model §3.4] the function never returns the id columns or a raw payload');
select is(tests.q_as('otto', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$) || '/' || tests.q_as('carla', $$select count(*) from app.league_activity(tests.league_id('Hill Country'))$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$) || '/' || tests.q_as('carla_stale', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$) || '/'
          || tests.q_as('glenn', $$select count(*) from app.league_activity(tests.league_id('HCYFL'))$$) || '/' || tests.q_as('otto', $$select count(*) from app.league_activity(gen_random_uuid())$$),
  '0/0/0/0/0/0', '[FR-015, I1] league_activity for a league the caller does not hold (or holds on a stale check, or only an invite to) is zero rows');
select is(tests.q_as('carla', $$select (count(*) > 0)::text from app.league_activity(tests.league_id('HCYFL'))$$), 'true', 'control: carla reads HCYFL''s activity (the zero rows above are about access, not an empty league)');

select * from finish();
rollback;
