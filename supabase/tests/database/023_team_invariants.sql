-- 023_team_invariants.sql  (T020, tests-first; FR-001..FR-004, FR-007, FR-012, FR-013, Principle I, IV)
-- Database-enforced invariants of feature 005 that hold even when a command is bypassed: direct DML as the table owner.
-- Source: data-model 005 §3.1, §3.2, §5.1-§5.7.
--   no unaudited change (SM013), names unique per season (archived included, case-insensitive), check constraints,
--   at most 20 teams per division (SM028; insert and move), archived season frozen (SM026), archived team frozen (SM030),
--   keys do not move (SM009), the three-column FK (23503), version bump on name/division/archive only.
-- The world is built HERE (own league, two orgs; names outside the data-model §9 seed).
begin;
select plan(76);

create function tests.w023() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['tia', 'tom'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('tia', 'Tia', 'Tate', '+14155550231');
  perform tests.profile('tom', 'Tom', 'Tran', '+14155550232');
  perform tests.become_owner();
  v_l := ops.create_league('League 023');
  perform ops.create_org(v_l, 'Lions 023');
  perform ops.create_org(v_l, 'Tigers 023');
  perform tests.add_first_admin('Lions 023', 'tia');
  perform tests.enroll_mfa('tia');
  perform tests.pass_mfa('tia');
  perform tests.add_first_admin('Tigers 023', 'tom');
  perform tests.enroll_mfa('tom');
  perform tests.pass_mfa('tom');
  perform tests.become_owner();
end $f$;

create function tests.forget_audit_txid() returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  alter table audit.entry disable trigger entry_forbid_mutation;
  update audit.entry set txid = txid - 1 where txid = txid_current();
  alter table audit.entry enable trigger entry_forbid_mutation;
end $f$;

create function tests.u_(p text) returns text language sql immutable as $f$
  select format('tests.uid(%L)', 's023:' || p)
$f$;

-- season / division through the commands (they leave real audit entries)
create function tests.cs(p_id text, p_name text, p_org text default 'Lions 023') returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, ''tackle_football''::app.sport, ''2027-08-03''::date, ''2027-11-14''::date, ''2027-09-01''::date, null::uuid)',
                p_org, tests.u_(p_id), p_name)
$f$;
create function tests.ad(p_season text, p_id text, p_name text, p_org text default 'Lions 023') returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), %s, %s, %L, ''grade''::app.division_basis, 0, 2, null)',
                p_org, tests.u_(p_season), tests.u_(p_id), p_name)
$f$;

-- direct INSERT of a team (owner); updated_at one day back so a bump to now() is visible
create function tests.t_ins(p_id text, p_season text, p_div text, p_name text, p_org text default 'Lions 023',
                            p_arch boolean default false, p_by text default 'tia') returns text language sql as $f$
  select format($q$insert into app.team (id, organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id,
                                        updated_at, archived_at, archived_by_adult_id)
                   values (%s, tests.org_id(%L), %s, %s, %L, tests.uid(%L), tests.uid(%L), now() - interval '1 day', %s, %s)$q$,
                tests.u_(p_id), p_org, tests.u_(p_season), tests.u_(p_div), p_name, p_by, p_by,
                case when p_arch then 'now()' else 'null' end, case when p_arch then format('tests.uid(%L)', p_by) else 'null' end)
$f$;
create function tests.tupd(p_id text, p_set text) returns text language sql as $f$
  select format('update app.team set %s where id = %s', p_set, tests.u_(p_id))
$f$;

select is(tests.err($$select tests.w023()$$), 'none', 'fixture: two orgs in one league, tia (Lions) and tom (Tigers) with a fresh MFA check');

-- fixtures through the commands
select is(tests.err_as('tia', tests.cs('s1', 'Spring 023')), 'none', 'fixture: season Spring 023 (Lions)');
select is(tests.err_as('tia', tests.cs('s2', 'Summer 023')), 'none', 'fixture: season Summer 023 (Lions)');
select is(tests.err_as('tia', tests.cs('s4', 'Archive 023')), 'none', 'fixture: season Archive 023 (Lions)');
select is(tests.err_as('tom', tests.cs('s3', 'Spring 023', 'Tigers 023')), 'none', 'fixture: season Spring 023 (Tigers)');
select is(tests.err_as('tia', tests.ad('s1', 'd1', 'Div One')), 'none', 'fixture: division Div One in Spring');
select is(tests.err_as('tia', tests.ad('s1', 'd2', 'Div Two')), 'none', 'fixture: division Div Two in Spring');
select is(tests.err_as('tia', tests.ad('s2', 'd3', 'Div Three')), 'none', 'fixture: division Div Three in Summer');
select is(tests.err_as('tia', tests.ad('s4', 'd5', 'Div Five')), 'none', 'fixture: division Div Five in Archive 023');
select is(tests.err_as('tom', tests.ad('s3', 'd4', 'Div Four', 'Tigers 023')), 'none', 'fixture: division Div Four in the Tigers season');
select tests.become_owner();

-- ---------------------------------------------------------------------------------------------------------
-- A. No unaudited change (§5.7, Principle IV)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_trigger t
                     where t.tgrelid = 'app.team'::regclass and t.tgfoid = 'audit.require_entry'::regproc
                       and t.tgdeferrable and t.tginitdeferred and not t.tgisinternal$$), '1',
  '[Principle IV, §5.7] app.team carries a deferrable, initially deferred audit.require_entry constraint trigger');
select tests.err($$select tests.forget_audit_txid()$$);
select is(tests.deferred_err(tests.t_ins('a0', 's1', 'd1', 'Orphan')), 'SM013',
  '[Principle IV, §5.7] a team inserted with no audit entry in the transaction fails at commit with SM013');
-- a real entry for the same transaction: fixture team through a direct insert plus one command's entry
select is(tests.err(tests.t_ins('t1', 's1', 'd1', 'Navy')), 'none', 'fixture: team Navy in Div One (direct)');
select is(tests.err_as('tia', format('select * from app.add_team(tests.org_id(%L), %s, %s, %L)', 'Lions 023', tests.u_('d1'), tests.u_('ta'), 'Audit Probe')),
  'none', 'fixture: add_team writes an audit entry in this transaction');
select tests.become_owner();
select is(tests.deferred_err($$select 1$$), 'none', '[§5.7] with an entry in the transaction the constraint triggers pass (control for the SM013 checks)');
select tests.err($$select tests.forget_audit_txid()$$);
select is(tests.deferred_err(tests.tupd('t1', $$name = 'Navy x'$$)), 'SM013', '[Principle IV, §5.7] a team changed with no audit entry fails at commit with SM013');
select is(tests.deferred_err(format($$delete from app.team where id = %s$$, tests.u_('t1'))), 'SM013',
  '[Principle IV, §5.7] a team deleted with no audit entry fails at commit with SM013');

-- ---------------------------------------------------------------------------------------------------------
-- B. Names unique per season, archived included, case-insensitive (FR-001, §5.1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.t_ins('t1x', 's1', 'd2', 'navy')), '23505', '[FR-001, §5.1] the same name in the same season (another division): unique violation, case-insensitive');
select is(tests.err(tests.t_ins('t1y', 's1', 'd1', 'NAVY')), '23505', '[FR-001, §5.1] ... in the same division too');
select is(tests.err(tests.t_ins('t2', 's1', 'd2', 'Gold', p_arch => true)), 'none', 'fixture: an archived team Gold in Div Two');
select is(tests.err(tests.t_ins('t2x', 's1', 'd1', 'gold')), '23505', '[FR-001, §5.1] archived teams still hold their name');
select is(tests.err(tests.t_ins('t3', 's2', 'd3', 'Navy')), 'none', '[FR-001, §5.1] the same name in another season is fine');
select is(tests.err(tests.t_ins('t4', 's3', 'd4', 'Navy', 'Tigers 023', false, 'tom')), 'none', '[FR-001, §5.1] the same name in another org is fine');

-- ---------------------------------------------------------------------------------------------------------
-- C. Checks (§3.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.t_ins('c1', 's1', 'd1', '')), '23514', '[FR-001, §3.2] an empty name violates the check');
select is(tests.err(tests.t_ins('c2', 's1', 'd1', ' Pad')), '23514', '[FR-001, §3.2] a leading space violates the check');
select is(tests.err(tests.t_ins('c3', 's1', 'd1', 'Pad ')), '23514', '[FR-001, §3.2] a trailing space violates the check');
select is(tests.err(tests.t_ins('c4', 's1', 'd1', repeat('x', 41))), '23514', '[FR-001, §3.2] 41 characters is too long (limit 40)');
select is(tests.err(tests.t_ins('c5', 's1', 'd1', repeat('y', 40))), 'none', '[FR-001, §3.2] 40 characters is fine');
select is(tests.err(tests.tupd('t3', 'archived_at = now()')), '23514', '[FR-004, §3.2] check: archived_at set without archived_by');
select is(tests.err(tests.tupd('t3', 'archived_by_adult_id = tests.uid(''tia'')')), '23514', '[FR-004, §3.2] check: archived_by set without archived_at');

-- ---------------------------------------------------------------------------------------------------------
-- D. The three-column FK and keys that do not move (§3.2, §5.3 step 1, §5.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.tupd('t1', format('division_id = %s', tests.u_('d3')))), '23503',
  '[FR-003, §3.2] moving to a division of another season (season_id unchanged) violates the composite foreign key');
select is(tests.err(tests.tupd('t1', format('division_id = %s', tests.u_('d4')))), '23503',
  '[Principle I, §3.2] moving to another org''s division violates the composite foreign key');
select is(tests.err(tests.t_ins('f1', 's2', 'd1', 'Wrong season')), '23503', '[§3.2] a team whose season is not its division''s is refused');
select is(tests.err(tests.t_ins('f2', 's1', 'd4', 'Wrong org division')), '23503', '[Principle I, §3.2] a team whose division is another org''s is refused');
select is(tests.err(tests.tupd('t1', format('season_id = %s', tests.u_('s2')))), 'SM009', '[§5.4] a team''s season does not change');
select is(tests.err(tests.tupd('t1', 'organization_id = tests.org_id(''Tigers 023'')')), 'SM009', '[§5.4] a team''s organization does not change');
select is(tests.err(tests.tupd('t1', format('division_id = %s', tests.u_('d2')))), 'none', '[FR-003, §3.2] moving within the season is fine');
select is(tests.err(tests.tupd('t1', format('division_id = %s', tests.u_('d1')))), 'none', 'machinery: moved back');
select is(tests.err(format($$delete from app.division where id = %s$$, tests.u_('d1'))), '23503',
  '[FR-007, §5.6] a division with a team cannot be deleted (restrict)');
select is(tests.err(format($$delete from app.division where id = %s$$, tests.u_('d4'))), '23503', '[FR-007, §5.6] ... in another org too (Navy there)');

-- ---------------------------------------------------------------------------------------------------------
-- E. At most 20 teams per division, archived included (FR-002, §5.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(format($$insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id, archived_at, archived_by_adult_id)
                              select tests.org_id('Lions 023'), %s, %s, 'L' || g, tests.uid('tia'), tests.uid('tia'),
                                     case when g <= 2 then now() end, case when g <= 2 then tests.uid('tia') end
                                from generate_series(1, 20) g$$, tests.u_('s2'), tests.u_('d3'))) , 'SM028',
  '[FR-002, §5.2] a division holding 1 team already: inserting 20 more (the 21st) is refused (SM028), the statement is atomic');
select is(tests.q(format($$select count(*) from app.team where division_id = %s$$, tests.u_('d3'))), '1', 'machinery: the failed statement left only the earlier Navy');
select is(tests.err(format($$insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id, archived_at, archived_by_adult_id)
                              select tests.org_id('Lions 023'), %s, %s, 'L' || g, tests.uid('tia'), tests.uid('tia'),
                                     case when g <= 2 then now() end, case when g <= 2 then tests.uid('tia') end
                                from generate_series(1, 19) g$$, tests.u_('s2'), tests.u_('d3'))), 'none',
  'fixture: 19 more teams (2 of them archived) make 20 in Div Three');
select is(tests.err(tests.t_ins('e21', 's2', 'd3', 'Twenty-first')), 'SM028', '[FR-002, §5.2] the 21st team (archived included) is refused with SM028');
select is(tests.err(tests.t_ins('e22', 's1', 'd1', 'S1 filler')), 'none', 'machinery: Spring is not limited by Summer');
-- a move into a full division: fill Spring Div Two to 20 (Gold archived + 19)
select is(tests.err(format($$insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id)
                              select tests.org_id('Lions 023'), %s, %s, 'M' || g, tests.uid('tia'), tests.uid('tia') from generate_series(1, 19) g$$,
                           tests.u_('s1'), tests.u_('d2'))), 'none', 'fixture: Div Two (Spring) now holds 20 teams (Gold archived + 19)');
select is(tests.err(tests.tupd('t1', format('division_id = %s', tests.u_('d2')))), 'SM028', '[FR-002, §5.2] moving a team into a division with 20 is refused with SM028');
select is(tests.err(tests.tupd('t1', $$name = 'Navy renamed'$$)), 'none', '[§5.2] a rename in a division is not a limit check');
select is(tests.err(format($$update app.team set division_id = division_id, name = 'Navy' where id = %s$$, tests.u_('t1'))), 'none',
  '[§5.2] an update that sets division_id to its current value is not counted twice');
select is(tests.err(format($$update app.team set name = name || '.' where id = %s$$, tests.u_('t2'))), 'SM030', 'machinery: Gold (archived) cannot be renamed (see F)');
select is(tests.err(format($$update app.team set division_id = %s where id = %s$$, tests.u_('d1'), tests.u_('t2'))), 'SM030', '[FR-004, §5.3] an archived team cannot be moved either');

-- ---------------------------------------------------------------------------------------------------------
-- F. Archived team frozen; restore passes (FR-004, §5.3 steps 3-4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.tupd('t2', $$name = 'Gold 2'$$)), 'SM030', '[FR-004, §5.3] an archived team cannot be renamed (SM030)');
select is(tests.err(format($$delete from app.team where id = %s$$, tests.u_('t2'))), 'SM030', '[FR-004, §5.3] an archived team cannot be deleted before it is restored (SM030)');
select is(tests.err(tests.tupd('t2', 'archived_at = null, archived_by_adult_id = null')), 'none', '[FR-004, §5.3] restore (archived_at null) passes');
select is(tests.q(format($$select version from app.team where id = %s$$, tests.u_('t2'))), '2', '[FR-012, §5.5] restoring bumped the version');
select is(tests.err(tests.tupd('t2', $$name = 'Gold 2'$$)), 'none', '[FR-004, §5.3] a restored team is editable again');
select is(tests.err(format($$delete from app.team where id = %s$$, tests.u_('t2'))), 'none', '[FR-004, §5.3] an active team can be deleted');

-- ---------------------------------------------------------------------------------------------------------
-- G. Archived season frozen (§5.3 step 2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.t_ins('z1', 's4', 'd5', 'Frozen')), 'none', 'fixture: a team in Archive 023 while it is open');
select is(tests.err(tests.t_ins('z2', 's4', 'd5', 'Frozen Archived', p_arch => true)), 'none', 'fixture: an archived team in Archive 023');
select is(tests.err_as('tia', format('select app.archive_season(tests.org_id(%L), %s, 1)', 'Lions 023', tests.u_('s4'))), 'none', 'fixture: Archive 023 is archived');
select tests.become_owner();
select is(tests.err(tests.t_ins('z3', 's4', 'd5', 'Late')), 'SM026', '[Edge Cases, §5.3] a team cannot be added to an archived season');
select is(tests.err(tests.tupd('z1', $$name = 'Frozen x'$$)), 'SM026', '[Edge Cases, §5.3] a team of an archived season cannot be renamed');
select is(tests.err(tests.tupd('z2', 'archived_at = null, archived_by_adult_id = null')), 'SM026', '[Edge Cases, §5.3] ... nor restored');
select is(tests.err(format($$delete from app.team where id = %s$$, tests.u_('z1'))), 'SM026', '[Edge Cases, §5.3] ... nor deleted');

-- ---------------------------------------------------------------------------------------------------------
-- H. Version and changed-at bump (FR-012, §5.5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.t_ins('v1', 's1', 'd1', 'Versioned')), 'none', 'fixture: team Versioned (version 1, updated a day ago)');
create temp table v023 as select
  (select version from app.division where id = tests.uid('s023:d1')) dv,
  (select version from app.season where id = tests.uid('s023:s1')) sv;
select is(tests.q(format($$select version::text || '/' || (updated_at > now() - interval '1 hour')::text from app.team where id = %s$$, tests.u_('v1'))), '1/false', 'machinery: starting point');
select is(tests.err(tests.tupd('v1', $$updated_by_adult_id = tests.uid('tom')$$)), 'none', 'machinery: change only updated_by');
select is(tests.q(format($$select version::text || '/' || (updated_at > now() - interval '1 hour')::text from app.team where id = %s$$, tests.u_('v1'))), '1/false',
  '[§5.5] updated_by alone does not bump the version or changed-at');
select is(tests.err(tests.tupd('v1', $$name = 'Versioned 2'$$)), 'none', 'machinery: rename');
select is(tests.q(format($$select version::text || '/' || (updated_at > now() - interval '1 hour')::text from app.team where id = %s$$, tests.u_('v1'))), '2/true', '[FR-012, §5.5] a rename bumps the version and changed-at');
select is(tests.err(format($$delete from app.team where division_id = %s and name = 'M1'$$, tests.u_('d2'))), 'none', 'machinery: make room in Div Two');
select is(tests.err(tests.tupd('v1', format('division_id = %s', tests.u_('d2')))), 'none', 'machinery: move');
select is(tests.q(format($$select version from app.team where id = %s$$, tests.u_('v1'))), '3', '[FR-012, §5.5] a move bumps the version');
select is(tests.err(tests.tupd('v1', 'archived_at = now(), archived_by_adult_id = tests.uid(''tia'')')), 'none', 'machinery: archive');
select is(tests.q(format($$select version from app.team where id = %s$$, tests.u_('v1'))), '4', '[FR-012, §5.5] archiving bumps the version');
select is(tests.q($$select (select version from app.division where id = tests.uid('s023:d1')) || '/' || (select version from app.season where id = tests.uid('s023:s1'))$$),
  (select dv || '/' || sv from v023), '[FR-012, §5.5] team writes bump neither the division''s nor the season''s version');

select * from finish();
rollback;
