-- 025_staff_invariants.sql  (T010, tests-first; FR-006, FR-010, FR-011, FR-012, SC-007; Principle IV)
-- Database-enforced invariants of team assignments, retired roles, invite shape and staff limits that hold even when a command is
-- bypassed: direct DML as the table owner. Source: data-model 006 §3.4-§3.6, §6.2-§6.8; plan "025_staff_invariants".
-- Builds its own org (names outside the §11 seed), so it passes before and after tests.seed_staff() exists.
-- Each try runs inside tests.t25: statement(s), force deferred constraints, ALWAYS roll back; the result is the SQLSTATE or 'none'.
--
-- Noted nuance (plan vs data-model): the plan says a second active head is 23505. A direct insert hits the BEFORE trigger
-- enforce_one_head first (SM035, §6.5); the unique index team_assignment_one_head (23505) is only the backstop, so it is tested with
-- the user triggers disabled inside the try.
begin;
select plan(59);

create function tests.w025() returns void language plpgsql as $f$
declare v_l uuid; w text; gi int;
begin
  perform tests.become_owner();
  for gi in 1..8 loop
    perform tests.make_user('k' || gi); perform tests._ensure_session('k' || gi, 'main');
    perform tests.profile('k' || gi, 'Kay' || gi, 'Test', '+1415555026' || gi);
  end loop;
  perform tests.make_user('tia'); perform tests._ensure_session('tia', 'main');
  perform tests.profile('tia', 'Tia', 'Tate', '+14155550250');
  -- 104 + 20 bare adults for the limit tests (direct rows: the limits are what is under test)
  for gi in 1..104 loop perform tests.make_user('x25_' || gi); end loop;
  for gi in 1..20 loop perform tests.make_user('y25_' || gi); end loop;
  perform tests.become_owner();
  v_l := ops.create_league('League 025');
  perform ops.create_org(v_l, 'Lions 025');
  perform tests.add_first_admin('Lions 025', 'tia');
  perform tests.enroll_mfa('tia');
  perform tests.pass_mfa('tia');
  perform tests.become_owner();
  insert into app.adult (id, first_name, last_name)
    select tests.uid(p || g), 'Bare', p || g from (values ('x25_'), ('y25_')) v(p), generate_series(1, 104) g
     where (p = 'x25_') or g <= 20;
  perform ops.define_role('mgr25', 'Manager 025', 'Managers 025', 'No positions', false, 'team'::app.role_scope, true, null, null, 40::smallint,
    array['own_teams.read']::app.permission_key[]);
  perform tests.authenticate_as_adult('tia');
  perform app.create_season(tests.org_id('Lions 025'), tests.uid('s025:season'), 'Fall 025', 'tackle_football'::app.sport,
    date '2027-08-03', date '2027-11-14', date '2027-09-01', null::uuid);
  perform app.add_division(tests.org_id('Lions 025'), tests.uid('s025:season'), tests.uid('s025:div'), 'D1', 'grade'::app.division_basis, 0, 2, null);
  perform app.create_season(tests.org_id('Lions 025'), tests.uid('s025:old'), 'Old 025', 'tackle_football'::app.sport,
    date '2026-08-03', date '2026-11-14', date '2026-09-01', null::uuid);
  perform app.add_division(tests.org_id('Lions 025'), tests.uid('s025:old'), tests.uid('s025:odiv'), 'OD', 'grade'::app.division_basis, 0, 2, null);
  foreach w in array array['a', 'b', 'c', 'd', 'e', 'f', 'x'] loop
    perform app.add_team(tests.org_id('Lions 025'), tests.uid('s025:div'), tests.uid('s025:team:' || w), 'Team ' || w);
  end loop;
  perform app.add_team(tests.org_id('Lions 025'), tests.uid('s025:odiv'), tests.uid('s025:team:r'), 'Relic');
  perform app.archive_team(tests.org_id('Lions 025'), tests.uid('s025:team:x'), 1);
  perform app.archive_season(tests.org_id('Lions 025'), tests.uid('s025:old'), (select version from app.season where id = tests.uid('s025:old')));
  perform tests.become_owner();
  -- k1..k7: coach memberships, direct (commands bypassed); team a already has k1 head and k2 assistant
  insert into app.membership (organization_id, adult_id, role)
    select tests.org_id('Lions 025'), tests.uid('k' || g), 'coach' from generate_series(1, 7) g;
  execute tests.ins25('k1', 'a', 'head');
  execute tests.ins25('k2', 'a', 'assistant');
end $f$;

create function tests.t25(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    execute p_sql;
    execute 'set constraints all immediate';
    v := 'none';
    raise exception 'rollback' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then v := sqlstate; end if;
  end;
  execute 'set constraints all deferred';
  return v;
end $f$;

create function tests.forget_audit_txid() returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  alter table audit.entry disable trigger entry_forbid_mutation;
  update audit.entry set txid = txid - 1 where txid = txid_current();
  alter table audit.entry enable trigger entry_forbid_mutation;
end $f$;

-- SQL text builders (team = short id a..x,r; who = persona; membership found by role)
create function tests.ins25(p_who text, p_team text, p_pos text, p_role text default 'coach', p_status text default 'active') returns text language sql as $f$
  select format($q$insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, status, ended_at, ended_reason, ended_by_adult_id,
                                                   created_by_adult_id, updated_by_adult_id)
                   select m.organization_id, tests.uid(%L), m.id, m.adult_id, m.role, %s, %L::app.assignment_status,
                          case when %L = 'ended' then now() end, case when %L = 'ended' then 'removed'::app.assignment_end_reason end,
                          case when %L = 'ended' then tests.uid('tia') end, tests.uid('tia'), tests.uid('tia')
                     from app.membership m
                    where m.adult_id = tests.uid(%L) and m.organization_id = tests.org_id('Lions 025') and m.role = %L and m.status = 'active'$q$,
                's025:team:' || p_team, case when p_pos is null then 'null' else quote_literal(p_pos) || '::app.team_position' end,
                p_status, p_status, p_status, p_status, p_who, p_role)
$f$;
create function tests.inv25(p_label text, p_role text, p_team text, p_pos text, p_status text default 'pending') returns text language sql as $f$
  select format($q$insert into app.admin_invite (organization_id, role, team_id, position, inviter_kind, invited_by_adult_id, invitee_name, token_hash, status)
                   values (tests.org_id('Lions 025'), %L, %s, %s, 'adult', tests.uid('tia'), %L, tests.admin_token(%L), %L::app.invite_status)$q$,
                p_role, case when p_team is null then 'null' else format('tests.uid(%L)', 's025:team:' || p_team) end,
                case when p_pos is null then 'null' else quote_literal(p_pos) || '::app.team_position' end, p_label, p_label, p_status)
$f$;
create function tests.aid25(p_who text, p_team text) returns text language sql as $f$
  select format($q$(select id from app.team_assignment where adult_id = tests.uid(%L) and team_id = tests.uid(%L) and status = 'active')$q$, p_who, 's025:team:' || p_team)
$f$;

select is(tests.err($$select tests.w025()$$), 'none', 'fixture: Lions 025 with teams a..f, an archived team x, an archived season with team r, coaches k1..k7, k1 head and k2 assistant on a');

-- ---------------------------------------------------------------------------------------------------------
-- A. Head slot and team limit (FR-011, SC-007)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t25(tests.ins25('k3', 'a', 'head')), 'SM035', '[FR-011, SC-007, §6.5] a second active head on a team is refused by the trigger (SM035)');
select is(tests.t25('set constraints all immediate; alter table app.team_assignment disable trigger user; ' || tests.ins25('k3', 'a', 'head')), '23505',
  '[SC-007, §3.6] with the triggers out of the way the unique index team_assignment_one_head still refuses a second head (23505)');
select is(tests.t25(tests.inv25('h1', 'coach', 'a', 'head')), 'SM035', '[FR-011, US1-4, §6.5] a head invite while an active head exists (SM035)');
select is(tests.t25(tests.inv25('h1', 'coach', 'b', 'head') || '; ' || tests.ins25('k3', 'b', 'head')), 'SM035', '[FR-011, §6.5] ... and the other way round: a head assignment while a head invite is open (SM035)');
select is(tests.t25(tests.inv25('h1', 'coach', 'b', 'head') || '; ' || tests.inv25('h2', 'coach', 'b', 'head')), 'SM035', '[FR-011] two open head invites on one team (SM035)');
select is(tests.t25(tests.inv25('h1', 'coach', 'b', 'head')), 'none', 'control: a head invite on a team with no head is fine');
select is(tests.t25(tests.inv25('h1', 'coach', 'b', 'head', 'revoked') || '; ' || tests.ins25('k3', 'b', 'head')), 'none', '[§6.5] a closed head invite does not hold the slot');
select is(tests.t25(tests.ins25('k3', 'a', 'assistant') || '; ' || tests.ins25('k4', 'a', 'assistant')), 'none', 'control: team a takes more assistants');
select is(tests.t25(tests.ins25('k1', 'a', 'assistant')), '23505', '[§3.6] the same person twice on a team (same role): team_assignment_once (23505)');
-- team limit: 6 coaches, invites included. team c: 4 assistants + 2 open invites = 6; the 7th is refused
select is(tests.t25(tests.ins25('k1', 'c', 'assistant') || ';' || tests.ins25('k2', 'c', 'assistant') || ';' || tests.ins25('k3', 'c', 'assistant') || ';'
                    || tests.ins25('k4', 'c', 'assistant') || ';' || tests.inv25('i1', 'coach', 'c', 'assistant') || ';' || tests.inv25('i2', 'coach', 'c', 'assistant')),
  'none', 'control: 4 assistants and 2 open invites make exactly 6');
select is(tests.t25(tests.ins25('k1', 'c', 'assistant') || ';' || tests.ins25('k2', 'c', 'assistant') || ';' || tests.ins25('k3', 'c', 'assistant') || ';'
                    || tests.ins25('k4', 'c', 'assistant') || ';' || tests.inv25('i1', 'coach', 'c', 'assistant') || ';' || tests.inv25('i2', 'coach', 'c', 'assistant') || ';'
                    || tests.ins25('k5', 'c', 'assistant')), 'SM034', '[FR-011, §6.5] the 7th coach on a team, counting 2 open invites, is refused (SM034)');
select is(tests.t25(tests.ins25('k1', 'c', 'assistant') || ';' || tests.ins25('k2', 'c', 'assistant') || ';' || tests.ins25('k3', 'c', 'assistant') || ';'
                    || tests.ins25('k4', 'c', 'assistant') || ';' || tests.inv25('i1', 'coach', 'c', 'assistant') || ';' || tests.inv25('i2', 'coach', 'c', 'assistant') || ';'
                    || tests.inv25('i3', 'coach', 'c', 'assistant')), 'SM034', '[FR-011, §6.5] ... an invite as the 7th is refused too');
select is(tests.t25(tests.ins25('k1', 'c', 'assistant') || ';' || tests.ins25('k2', 'c', 'assistant') || ';' || tests.ins25('k3', 'c', 'assistant') || ';'
                    || tests.ins25('k4', 'c', 'assistant') || ';' || tests.inv25('i1', 'coach', 'c', 'assistant') || ';' || tests.inv25('i2', 'coach', 'c', 'assistant') || ';'
                    || tests.inv25('i3', 'coach', 'c', 'assistant', 'revoked') || ';' || tests.inv25('i4', 'coach', 'c', 'assistant', 'declined')), 'none',
  '[§6.5] closed invites do not count toward the limit');
select is(tests.t25(tests.ins25('k1', 'c', 'assistant') || ';' || tests.ins25('k2', 'c', 'assistant') || ';' || tests.ins25('k3', 'c', 'assistant') || ';'
                    || tests.ins25('k4', 'c', 'assistant') || ';' || tests.inv25('i1', 'coach', 'c', 'assistant') || ';' || tests.inv25('i2', 'coach', 'c', 'assistant') || ';'
                    || 'insert into app.membership (organization_id, adult_id, role) values (tests.org_id(''Lions 025''), tests.uid(''k1''), ''mgr25'');'
                    || tests.ins25('k1', 'c', null, 'mgr25')), 'none', '[SI-4, §6.5] the limit is per role: a 7th person in a different role is fine');

-- ---------------------------------------------------------------------------------------------------------
-- B. Assignment shape and freezing (§6.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t25(tests.ins25('tia', 'b', null, 'org_admin')), 'SM038', '[FR-011, §6.3] an assignment on an org-scoped (admin) membership (SM038)');
select is(tests.t25('insert into app.membership (organization_id, adult_id, role) values (tests.org_id(''Lions 025''), tests.uid(''k8''), ''coach'');
  update app.membership set status = ''removed'', ended_at = now(), ended_by_kind = ''adult'', ended_by_adult_id = tests.uid(''tia'') where adult_id = tests.uid(''k8'');
  insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position, created_by_adult_id, updated_by_adult_id)
    select organization_id, tests.uid(''s025:team:b''), id, adult_id, role, ''assistant'', tests.uid(''tia''), tests.uid(''tia'') from app.membership where adult_id = tests.uid(''k8'')'),
  'SM038', '[§6.3] an assignment on a removed membership (SM038)');
select is(tests.t25(tests.ins25('k3', 'b', null)), 'SM038', '[§6.3] position null on coach (a role with positions) (SM038)');
select is(tests.t25('insert into app.membership (organization_id, adult_id, role) values (tests.org_id(''Lions 025''), tests.uid(''k3''), ''mgr25'');' || tests.ins25('k3', 'b', 'head', 'mgr25')),
  'SM038', '[§6.3] a position on a role that has none (SM038)');
select is(tests.t25('insert into app.membership (organization_id, adult_id, role) values (tests.org_id(''Lions 025''), tests.uid(''k3''), ''mgr25'');' || tests.ins25('k3', 'b', null, 'mgr25')),
  'none', 'control: a role without positions takes an assignment with position null');
select is(tests.t25(tests.ins25('k3', 'b', 'assistant', 'coach', 'ended')), 'SM038', '[§6.3] an assignment is inserted active (SM038)');
select is(tests.t25($$update app.team_assignment set team_id = tests.uid('s025:team:b') where adult_id = tests.uid('k1')$$), 'SM009', '[FR-011, §6.3] team_id is immutable (SM009)');
select is(tests.t25($$update app.team_assignment set adult_id = tests.uid('k3') where adult_id = tests.uid('k1')$$), 'SM009', '[§6.3] the person is immutable (SM009)');
select is(tests.t25($$update app.team_assignment set position = null where adult_id = tests.uid('k2')$$), 'SM038', '[§6.3] position to null on a positional role (SM038)');
select is(tests.t25($$update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'removed', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k2');
                      update app.team_assignment set status = 'active', ended_at = null, ended_reason = null, ended_by_adult_id = null where adult_id = tests.uid('k2')$$),
  'SM038', '[§6.3] an ended row is final: re-activating it (SM038)');
select is(tests.t25($$update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'removed', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k2');
                      update app.team_assignment set position = 'head' where adult_id = tests.uid('k2')$$),
  'SM038', '[§6.3] any change to an ended row (SM038)');
select is(tests.t25('delete from app.team_assignment where adult_id = tests.uid(''k2'')'), 'SM038', '[§6.3] deleting an active assignment (SM038)');
select is(tests.t25($$update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'removed', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k2');
                      delete from app.team_assignment where adult_id = tests.uid('k2')$$), 'none', '[§6.3] an ended row may be deleted (delete_team does)');
select is(tests.t25(tests.ins25('k3', 'x', 'assistant')), 'SM030', '[§6.3, FR-011] an insert into an archived team (SM030)');
select is(tests.t25(tests.ins25('k3', 'r', 'assistant')), 'SM026', '[§6.3] an insert into a team of an archived season (SM026)');
select is(tests.t25(tests.ins25('k3', 'e', 'assistant') || $$; update app.team set archived_at = now(), archived_by_adult_id = tests.uid('tia') where id = tests.uid('s025:team:e');
                      update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'left_staff', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k3')$$),
  'none', '[§6.3, research R12] ending with left_staff passes in an archived team (Remove from staff)');
select is(tests.t25(tests.ins25('k3', 'e', 'assistant') || $$; update app.team set archived_at = now(), archived_by_adult_id = tests.uid('tia') where id = tests.uid('s025:team:e');
                      update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'removed', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k3')$$),
  'SM030', '[§6.3] ... ending with removed there is refused (SM030)');
select is(tests.t25(tests.ins25('k3', 'e', 'assistant') || $$; update app.team set archived_at = now(), archived_by_adult_id = tests.uid('tia') where id = tests.uid('s025:team:e');
                      update app.team_assignment set position = 'head' where adult_id = tests.uid('k3')$$),
  'SM030', '[§6.3] a position change in an archived team is refused (SM030)');

-- ---------------------------------------------------------------------------------------------------------
-- C. Membership end with live assignments (§6.7)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t25($$update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('tia')
                      where adult_id = tests.uid('k1') and role = 'coach'$$), 'SM038', '[FR-017, §6.7] ending a membership with an active assignment fails at commit (SM038)');
select is(tests.t25($$update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'left_staff', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k1');
                      update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('tia')
                      where adult_id = tests.uid('k1') and role = 'coach'$$), 'none', 'control: ending the assignments first lets the membership end');

-- ---------------------------------------------------------------------------------------------------------
-- D. Retired roles (FR-006, §6.2): no new rows, existing rows keep working
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t25($$select ops.retire_role('mgr25'); insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Lions 025'), tests.uid('k3'), 'mgr25')$$),
  'SM036', '[FR-006, §6.2] a new membership in a retired role (SM036)');
select is(tests.t25($$select ops.retire_role('mgr25');$$ || tests.inv25('r1', 'mgr25', 'b', null)), 'SM036', '[FR-006, §6.2] a new invite in a retired role (SM036)');
select is(tests.t25($$insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Lions 025'), tests.uid('k3'), 'mgr25'); select ops.retire_role('mgr25');$$
                    || tests.ins25('k3', 'b', null, 'mgr25')), 'SM036', '[FR-006, §6.2] a new assignment in a retired role (SM036)');
select is(tests.t25($$insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Lions 025'), tests.uid('k3'), 'mgr25');$$ || tests.ins25('k3', 'b', null, 'mgr25')
                    || $$; select ops.retire_role('mgr25');
                      update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'removed', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k3') and role_key = 'mgr25';
                      update app.membership set status = 'removed', ended_at = now(), ended_by_kind = 'adult', ended_by_adult_id = tests.uid('tia') where adult_id = tests.uid('k3') and role = 'mgr25'$$),
  'none', '[FR-006, §6.2] updates of existing rows in a retired role pass: holders keep access until removed, and removal works');
select is(tests.t25($$select ops.retire_role('mgr25'); update app.admin_invite set status = 'revoked', closed_by_kind = 'adult', closed_by_adult_id = tests.uid('tia'), closed_at = now()
                      where invitee_name = 'zzz'$$), 'none', 'machinery: retiring changes nothing else');

-- ---------------------------------------------------------------------------------------------------------
-- E. Invite shape (§3.5, §6.5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t25(tests.inv25('s1', 'coach', null, 'assistant')), 'SM009', '[FR-013, §3.5] a team-scoped invite without a team (SM009)');
select is(tests.t25(tests.inv25('s2', 'org_admin', 'b', null)), 'SM009', '[FR-013, §3.5] an admin invite with a team (SM009)');
select is(tests.t25(tests.inv25('s3', 'coach', 'b', null)), 'SM009', '[§3.5] a coach invite without a position (SM009)');
select is(tests.t25(tests.inv25('s4', 'mgr25', 'b', 'head')), 'SM009', '[§3.5] a position on a role that has none (SM009)');
select is(tests.t25(tests.inv25('s5', 'coach', 'x', 'assistant')), 'SM030', '[§6.5] an invite to an archived team (SM030)');
select is(tests.t25(tests.inv25('s6', 'coach', 'r', 'assistant')), 'SM026', '[§6.5] an invite to a team of an archived season (SM026)');
select is(tests.t25(tests.inv25('s7', 'coach', 'b', 'assistant') || '; ' || tests.inv25('s8', 'mgr25', 'b', null) || '; ' || tests.inv25('s9', 'org_admin', null, null)), 'none',
  'control: valid coach, no-position and admin invites');

-- ---------------------------------------------------------------------------------------------------------
-- F. Bookkeeping (§6.4)
-- ---------------------------------------------------------------------------------------------------------
create function tests.ver25() returns text language plpgsql as $f$
declare v1 int; v2 int; v3 int; v4 int; r text;
begin
  begin
    execute tests.ins25('k3', 'd', 'assistant');
    select version into v1 from app.team_assignment where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    update app.team_assignment set updated_by_adult_id = tests.uid('k1') where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    select version into v2 from app.team_assignment where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    update app.team_assignment set position = 'head' where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    select version into v3 from app.team_assignment where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    update app.team_assignment set status = 'ended', ended_at = now(), ended_reason = 'removed', ended_by_adult_id = tests.uid('tia')
     where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    select version into v4 from app.team_assignment where adult_id = tests.uid('k3') and team_id = tests.uid('s025:team:d');
    r := v1 || '/' || v2 || '/' || v3 || '/' || v4;
    raise exception 'rollback' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then r := 'ERROR:' || sqlstate; end if;
  end;
  return r;
end $f$;
select is(tests.q($$select tests.ver25()$$), '1/1/2/3', '[§6.4, ADR 0014] version bumps on a position change and on an end, not on other columns');
select is(tests.q($$select version from app.team where id = tests.uid('s025:team:a')$$), '1', '[§6.4] assignments never bump the team''s own version (a child row has its own)');

-- ---------------------------------------------------------------------------------------------------------
-- G. Org limits (FR-012, §6.6, F3 regression): 100 staff + staff invites; the 10-admin pool is separate
-- ---------------------------------------------------------------------------------------------------------
-- k1..k7 are 7 staff; 93 more make 100
create function tests.bulk25(p_n int, p_prefix text default 'x25_', p_role text default 'coach') returns text language sql as $f$
  select format($q$insert into app.membership (organization_id, adult_id, role) select tests.org_id('Lions 025'), tests.uid(%L || g), %L from generate_series(1, %s) g$q$, p_prefix, p_role, p_n)
$f$;
select is(tests.t25(tests.bulk25(93)), 'none', '[FR-012] 100 staff memberships are allowed (7 + 93)');
select is(tests.t25(tests.bulk25(94)), 'SM033', '[FR-012, §6.6] the 101st staff membership is refused (SM033)');
select is(tests.t25(tests.bulk25(93) || '; ' || tests.inv25('over', 'coach', 'b', 'assistant')), 'SM033', '[FR-012, §6.6] pending staff invites count toward the 100');
select is(tests.t25(tests.bulk25(93) || '; ' || tests.inv25('adm', 'org_admin', null, null)), 'none', '[FR-012, F3] 100 staff do not use up the admin pool: an admin invite is fine');
select is(tests.t25(tests.bulk25(93) || '; ' || tests.bulk25(9, 'y25_', 'org_admin')), 'none', '[FR-012, F3] ... nor do 10 admins (1 + 9) count as staff');
select is(tests.t25(tests.bulk25(9, 'y25_', 'org_admin') || '; ' || tests.bulk25(10, 'y25_', 'org_admin')), 'SM017', '[§6.6] 002''s limit of 10 admins is unchanged (SM017)');
select is(tests.t25(tests.bulk25(9, 'y25_', 'org_admin') || '; ' || tests.bulk25(1, 'x25_', 'coach')), 'none', '[FR-012, F3] 10 admins do not use up the staff pool');

-- ---------------------------------------------------------------------------------------------------------
-- H. No unaudited change (Principle IV, §6.8). Last: it hides this transaction's audit entries.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t25(tests.ins25('k3', 'b', 'assistant')), 'none', 'control: an assignment commits while the transaction holds an audit entry');
select is(tests.err($$select tests.forget_audit_txid()$$), 'none', 'machinery: the world''s audit entries are hidden from audit.require_entry (test-only txid shift)');
select is(tests.t25(tests.ins25('k3', 'b', 'assistant')), 'SM013', '[Principle IV, §6.8] an assignment inserted with no audit entry fails at commit (SM013)');

select * from finish();
rollback;
