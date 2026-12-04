-- 074_standalone_org.sql  (T005, tests-first; specs/008-league-layer FR-001, FR-002, FR-007, FR-008, FR-012, SC-004, US1-AS1/2/6/7, Principle I)
-- The persona matrix extension: tests.seed_world() (3 orgs in 2 leagues: Chargers and Mustangs in HCYFL, Rams in Hill Country) PLUS a standalone org,
-- built inside this file so 030's pinned counts do not move (plan R8, analyze I1):
--   Wimberley Youth Football   no league.  ana (Ana Salazar) first admin, passkey, fresh check.  Fall 2027 with divisions 8U and 10U, team "8U Navy".
--   wes (Wes Tanner) head coach of 8U Navy (invite, accept, confirm); a second coach invite "Walt Pending" is left pending (phone contact).
-- Hand counts (all from this file's own setup):
--   admin invites of Wimberley 3 = the first-admin invite 'wimb_first' + 'wes' + 'Walt Pending'; memberships 2 = ana (org_admin) + wes (coach);
--   seasons 1, divisions 2, teams 1, assignments 1 (wes), adults ana sees 2 (herself + staff name wes, as hal sees his staff, 006).
-- Premises: ops.create_org(null, ...) does not exist yet (migration 57), so every check below fails at the seed until the DB lane lands it.
begin;
select plan(47);

select tests.seed_world_or_diag();

create function tests.leaks(p_sql text) returns text language plpgsql as $f$
declare v text := ''; p text; r text;
begin
  -- every adult persona of the world (030's list minus the non-adult roles); p_sql returns ONE count of Wimberley rows
  foreach p in array array['alice', 'bob', 'gus', 'dana', 'evan', 'fay', 'olga', 'nina', 'hal', 'hal_stale', 'hal_nocheck', 'ida', 'jon', 'kim', 'lee', 'mia',
                           'luis', 'kendra', 'ray', 'cody', 'rex'] loop
    r := tests.q_as(p, p_sql);
    if r <> '0' then v := v || p || '=' || r || ' '; end if;
  end loop;
  return coalesce(nullif(trim(v), ''), 'none');
end $f$;

-- stage 1: the org and its first-admin invite
select tests.mark();
select is(tests.audit_delta_as('sm_operator', $$select ops.create_org(null, 'Wimberley Youth Football')$$), '1/0/org.created',
  '[FR-002, US1-AS1] the operator creates an organization with no league: exactly one org.created entry');
select is(tests.q($$select (league_id is null)::text || '/' || (organization_ids = array[tests.org_id('Wimberley Youth Football')])::text || '/' || (after ->> 'name') || '/' || (after ? 'leagueId')::text
                           || '/' || (after -> 'leagueId' = 'null'::jsonb)::text || '/' || actor_kind || '/' || actor_display_name
                      from audit.entry where action = 'org.created' and after ->> 'name' = 'Wimberley Youth Football'$$),
  'true/true/Wimberley Youth Football/true/true/operator/Sports app team',
  '[FR-001, US1-AS1, data-model 008 §3] the entry has no league (league_id null; after = {name, leagueId: null}), names its org once, and the operator as actor');
select is(tests.q($$select (league_id is null)::text from app.organization where id = tests.org_id('Wimberley Youth Football')$$), 'true', '[FR-001] the organization exists with no league');
select is(tests.q($$select count(*) from app.organization where league_id is not null$$), '3', '[FR-013] the three seed organizations keep their league');

select is(tests.err_as('sm_operator', $$select ops.create_admin_invite(tests.org_id('Wimberley Youth Football'), 'wimb_first', 'email', 'ana@invite.example.test', tests.admin_token('wimb_first'))$$), 'none',
  '[US1-AS2] the operator invites the first admin of an org with no league');

-- (c) lookup_admin_invite for a standalone org's invite: valid, league_name null (FR-007, US1-AS2)
select tests.make_user('ana');
select tests._ensure_session('ana', 'main');
select tests.profile('ana', 'Ana', 'Salazar', '+14155550141');
select is(tests.q_as('ana', $$select state || '/' || org_name || '/' || (league_name is null)::text || '/' || role_key || '/' || coalesce(needs_confirmation::text, 'null')
                                from app.lookup_admin_invite(tests.admin_token('wimb_first'))$$),
  'valid/Wimberley Youth Football/true/org_admin/false',
  '[FR-007, US1-AS2] the first-admin invite of a standalone org is valid and carries no league name (not an invalid invite, not an empty string)');

-- accept, second step, season, divisions, team, coach
select is(tests.q_as('ana', $$select app.accept_admin_invite(tests.admin_token('wimb_first'))$$), 'admin',
  '[US1-AS2] ana accepts: an admin of Wimberley at once (operator invites need no confirmation)');
select tests.err($$select tests.enroll_mfa('ana')$$);
select tests.err($$select tests.pass_mfa('ana')$$);
select tests.authenticate_as_adult('ana');
select is(tests.err($$select app.create_season(tests.org_id('Wimberley Youth Football'), tests.uid('season:Wimberley:Fall 2027'), 'Fall 2027', 'tackle_football', date '2027-08-03', date '2027-11-14', date '2027-09-01', null)$$), 'none',
  '[US1-AS5] ana creates Fall 2027 in an org with no league');
select is(tests.err($$select app.add_division(tests.org_id('Wimberley Youth Football'), tests.uid('season:Wimberley:Fall 2027'), tests.uid('division:Wimberley:8U'), '8U', 'age', 7, 8, null)$$), 'none', '[US1-AS5] ... a division 8U');
select is(tests.err($$select app.add_division(tests.org_id('Wimberley Youth Football'), tests.uid('season:Wimberley:Fall 2027'), tests.uid('division:Wimberley:10U'), '10U', 'age', 9, 10, null)$$), 'none', '[US1-AS5] ... and 10U');
select is(tests.err($$select app.add_team(tests.org_id('Wimberley Youth Football'), tests.uid('division:Wimberley:8U'), tests.uid('team:Wimberley:8U Navy'), '8U Navy')$$), 'none', '[US1-AS5] ... and the team 8U Navy');
select tests.become_owner();
select tests.make_user('wes');
select tests._ensure_session('wes', 'main');
select tests.profile('wes', 'Wes', 'Tanner', '+14155550142');

-- the coach's invite is looked up while pending (a team-role invite also carries no league)
select tests.err($$select tests.make_staff_invite('Wimberley Youth Football', 'ana', 'wes', 'coach', tests.uid('team:Wimberley:8U Navy'), 'head')$$);
select is(tests.q_as('wes', $$select state || '/' || org_name || '/' || (league_name is null)::text || '/' || coalesce(team_name, '-')
                                from app.lookup_admin_invite(tests.admin_token('wes'))$$),
  'valid/Wimberley Youth Football/true/8U Navy', '[FR-007, US1-AS5] a coach invite of a standalone org is valid, with the team and no league name');
select tests.authenticate_as_adult('wes');
select is(tests.q($$select app.accept_admin_invite(tests.admin_token('wes'))$$), 'awaiting_confirmation', '[US1-AS5] wes accepts');
select tests.authenticate_as_adult('ana');
select is(tests.err($$select app.confirm_admin_acceptance(tests.admin_invite_id('wes'))$$), 'none', '[US1-AS5] ana confirms wes');
select tests.become_owner();
select tests.err($$select tests.make_staff_invite('Wimberley Youth Football', 'ana', 'Walt Pending', 'coach', tests.uid('team:Wimberley:8U Navy'), 'assistant', 'phone')$$);
select tests.become_owner();
select tests.mark();

-- the world must exist for the rest to mean anything (these also fail, for the right reason, while the seed does)
select is(tests.q_as('ana', $$select count(*) from app.organization$$) || '/' || tests.q_as('ana', $$select count(*) from app.season$$) || '/'
          || tests.q_as('ana', $$select count(*) from app.division$$) || '/' || tests.q_as('ana', $$select count(*) from app.team$$), '1/1/2/1',
  '[US1-AS3, US1-AS5] ana reads Wimberley, its season, its two divisions and its team (hand count)');
select is(tests.q_as('ana', $$select count(*) from app.membership$$) || '/' || tests.q_as('ana', $$select count(*) from app.admin_invite$$) || '/' || tests.q_as('ana', $$select count(*) from app.team_assignment$$),
  '2/3/1', '[US1-AS5] ... its two memberships (ana, wes), three invites (first admin, wes, Walt Pending) and one assignment');

-- ---------------------------------------------------------------------------------------------------------
-- (a) no persona of the world reads any Wimberley row, table by table (FR-012, SC-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.leaks($$select count(*) from app.organization where id = tests.org_id('Wimberley Youth Football')$$), 'none', '[FR-012] nobody of the world reads the Wimberley organization row');
select is(tests.leaks($$select count(*) from app.membership where organization_id = tests.org_id('Wimberley Youth Football')$$), 'none', '[FR-012] ... its memberships');
select is(tests.leaks($$select count(*) from app.admin_invite where organization_id = tests.org_id('Wimberley Youth Football')$$) || '/' || tests.leaks($$select count(*) from app.admin_invite_v where organization_id = tests.org_id('Wimberley Youth Football')$$)
          || '/' || tests.leaks($$select count(*) from app.admin_invite_contact where organization_id = tests.org_id('Wimberley Youth Football')$$), 'none/none/none', '[FR-012] ... its invites, the invite view and the invitees'' contacts');
select is(tests.leaks($$select count(*) from app.season where organization_id = tests.org_id('Wimberley Youth Football')$$) || '/' || tests.leaks($$select count(*) from app.division where organization_id = tests.org_id('Wimberley Youth Football')$$)
          || '/' || tests.leaks($$select count(*) from app.team where organization_id = tests.org_id('Wimberley Youth Football')$$) || '/' || tests.leaks($$select count(*) from app.team_assignment where organization_id = tests.org_id('Wimberley Youth Football')$$),
  'none/none/none/none', '[FR-012] ... its seasons, divisions, teams and assignments');
select is(tests.leaks($$select count(*) from audit.entry where organization_ids && array[tests.org_id('Wimberley Youth Football')]$$), 'none', '[FR-012, Principle I] ... its audit entries (org.created, invites, season, team ...)');
select is(tests.leaks($$select count(*) from app.notice where organization_id = tests.org_id('Wimberley Youth Football')$$), 'none', '[FR-012] ... its notices');
select is(tests.leaks($$select count(*) from app.adult where id in (tests.uid('ana'), tests.uid('wes'))$$) || '/' || tests.leaks($$select count(*) from app.mfa_factor where adult_id = tests.uid('ana')$$),
  'none/none', '[FR-012, Principle II] ... nor Ana''s or Wes''s name, nor Ana''s second-step factor');

-- ... and Wimberley's admin reads none of theirs
select is(tests.q_as('ana', $$select count(*) from app.organization where id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$)
          || '/' || tests.q_as('ana', $$select count(*) from app.membership where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$)
          || '/' || tests.q_as('ana', $$select count(*) from app.admin_invite where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$),
  '0/0/0', '[FR-012] ana reads no other org, no membership and no invite of them');
select is(tests.q_as('ana', $$select count(*) from app.season where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$)
          || '/' || tests.q_as('ana', $$select count(*) from app.division where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$)
          || '/' || tests.q_as('ana', $$select count(*) from app.team where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$)
          || '/' || tests.q_as('ana', $$select count(*) from app.team_assignment where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$),
  '0/0/0/0', '[FR-012] ... no season, division, team or assignment of them');
select is(tests.q_as('ana', $$select count(*) from audit.entry where organization_ids && array[tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams')]$$)
          || '/' || tests.q_as('ana', $$select count(*) from app.notice where organization_id in (tests.org_id('Chargers'), tests.org_id('Mustangs'), tests.org_id('Rams'))$$),
  '0/0', '[FR-012, Principle I] ... no audit entry and no notice of them (the league line of the other orgs is no bridge)');
select is(tests.q_as('ana', $$select count(*) from app.adult$$) || '/' || tests.q_as('ana', $$select count(*) from app.child$$), '2/0',
  '[FR-012, Principle II] ana reads two adults (herself and her coach, as an admin reads her staff''s names) and no child');

-- (b) a standalone org's admin reads no league row (nothing above the org)
select is(tests.q_as('ana', $$select count(*) from app.league$$), '0', '[FR-001, FR-012, US1-AS3] ana, whose org has no league, reads no league row');
select is(tests.q_as('hal', $$select count(*) from app.league$$) || '/' || tests.q_as('ida', $$select count(*) from app.league$$) || '/' || tests.q_as('dana', $$select count(*) from app.league$$),
  '1/2/1', '[FR-012, SC-004] the existing admins still read their leagues (hal HCYFL; ida HCYFL and Hill Country; dana HCYFL): nothing changed for orgs in a league');

-- (c) lookup and (d) my_coached_teams for the coach
select is(tests.q_as('wes', $$select count(*) from app.my_coached_teams()$$), '1', '[US1-AS6] wes, coach of a Wimberley team, gets that team from my_coached_teams');
select is(tests.q_as('wes', $$select org_name || '/' || team_name || '/' || (league_name is null)::text || '/' || season_name from app.my_coached_teams()$$),
  'Wimberley Youth Football/8U Navy/true/Fall 2027', '[FR-007, US1-AS6] ... with a null league name (not the empty string), the season and the org');
select is(tests.q_as('luis', $$select count(*) from app.my_coached_teams() where league_name is null$$), '0', '[FR-013] a coach in a league still gets the league name (luis, Chargers)');
select is(tests.q_as('luis', $$select count(*) from app.my_coached_teams() where org_name = 'Wimberley Youth Football'$$), '0', '[FR-012] ... and no Wimberley team');
select is(tests.q_as('wes', $$select count(*) from app.my_coached_teams() where org_name <> 'Wimberley Youth Football'$$), '0', '[FR-012] wes gets no team of another org');

-- (e) done above; (f) the operator's list
select is(tests.qrows_as('sm_operator', $$select coalesce(league_id::text, 'null') || '/' || coalesce(league_name, 'null') || '/' || org_name || ':' || active_admins || ':' || open_invites
                                            from ops.list_orgs() where org_name = 'Wimberley Youth Football'$$),
  'null/null/Wimberley Youth Football:1:0', '[FR-008, US1-AS7] ops.list_orgs lists Wimberley with a null league and the same counts as for any org: one active admin (ana), no open ADMIN invite (the column counts admin-role invites only, as since 002; Walt Pending is a coach invite)');
select is(tests.q_as('sm_operator', $$select count(*) from ops.list_orgs()$$), '4', '[SC-005] ... and still lists the three seed orgs: four in all');
select is(tests.q_as('sm_operator', $$select t.org_name from ops.list_orgs() with ordinality t(league_id, league_name, org_id, org_name, active_admins, open_invites, n) order by n desc limit 1$$),
  'Wimberley Youth Football', '[FR-008] the org with no league is grouped last (data-model §2.2: l.name nulls last)');
select is(tests.qrows_as('sm_operator', $$select org_name from ops.list_orgs() where league_name is not null$$), tests.srt('Chargers', 'Mustangs', 'Rams'), '[SC-005] the orgs in a league are listed as before');
select is(tests.qrows_as('sm_operator', $$select kind || ':' || name from ops.org_overview(tests.org_id('Wimberley Youth Football')) where kind ilike '%admin%' and kind not ilike '%invite%'$$) ~ 'Ana Salazar', true,
  '[FR-008] the operator''s org overview works for an org with no league');

-- the operator still needs a league that exists when it names one (data-model §2.2), and a blank name is still refused
select is(tests.err_as('sm_operator', $$select ops.create_org(gen_random_uuid(), 'Orphan 2')$$), 'SM001', '[FR-002] an unknown league id is still refused: SM001 (only null means "no league")');
select is(tests.err_as('sm_operator', $$select ops.create_org(null, '  ')$$), 'SM009', '[FR-002] an org with no league still needs a name: SM009');

-- the league's own functions and rows treat Wimberley as absent from every league
select tests.mark();
select is(tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL'), 'HCYFL 2')$$), 'none', 'fixture step: the operator renames HCYFL');
select is(tests.qrows($$select recipient from tests.new_admin_notices() where recipient in ('ana', 'wes')$$), '<none>',
  '[FR-009, FR-012] a league rename tells nobody at Wimberley (it is in no league)');
select is(tests.q($$select count(*) from audit.entry where action = 'league.renamed' and organization_ids @> array[tests.org_id('Wimberley Youth Football')]$$), '0',
  '[FR-009] ... and the rename entry does not name Wimberley');

-- persona matrix cells for the standalone org's own people
select is(tests.matrix_check('ana', 'app.organization', 'SELECT', '1'), '1', '[SC-004] matrix: ana SELECT app.organization = 1');
select is(tests.matrix_check('ana', 'app.membership', 'INSERT', '42501'), '42501', '[SC-004] matrix: nobody writes a table directly, ana included');
select is(tests.matrix_check('wes', 'app.membership', 'SELECT', '1'), '1', '[SC-004] matrix: wes reads his own membership only');

select * from finish();
rollback;
