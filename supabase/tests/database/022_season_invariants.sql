-- 022_season_invariants.sql  (T010, tests-first; FR-001, FR-004, FR-005, FR-007, FR-009, FR-014, Principle IV; US1-6, US3-4, US3-5)
-- Database-enforced invariants of feature 004 that must hold even when a command is bypassed: every statement here is
-- direct DML as the table owner. Source: data-model 004 §3.1, §3.2 (constraints, indexes), §5.1-§5.7.
--   names unique (season per org, archived included, case-insensitive; division per season), check constraints,
--   at most 30 divisions (SM025), archived seasons frozen (SM026), keys do not move (SM009), version bump on tracked
--   columns only, copied_from set null without a bump, season delete with divisions (23503), unaudited change (SM013).
-- The world is built HERE (its own league, two orgs, one admin each; names outside the data-model §9 seed), so this file
-- passes before and after tests.seed_seasons() exists. The SM013 section runs first and uses tests.forget_audit_txid(),
-- which hides this transaction's audit entries from audit.require_entry (that trigger looks at txid_current(), and the
-- world's own commands wrote entries in this same transaction).
begin;
select plan(107);

-- ---------------------------------------------------------------------------------------------------------
-- Test machinery (lives only in this transaction)
-- ---------------------------------------------------------------------------------------------------------
create function tests.w022() returns void language plpgsql as $f$
declare v_l uuid; w text;
begin
  perform tests.become_owner();
  foreach w in array array['pia', 'quin'] loop
    perform tests.make_user(w);
    perform tests._ensure_session(w, 'main');
  end loop;
  perform tests.profile('pia', 'Pia', 'Park', '+14155550221');
  perform tests.profile('quin', 'Quin', 'Quade', '+14155550222');
  perform tests.become_owner();
  v_l := ops.create_league('League 022');
  perform ops.create_org(v_l, 'Falcons 022');
  perform ops.create_org(v_l, 'Hornets 022');
  perform tests.add_first_admin('Falcons 022', 'pia');
  perform tests.enroll_mfa('pia');
  perform tests.pass_mfa('pia');
  perform tests.add_first_admin('Hornets 022', 'quin');
  perform tests.enroll_mfa('quin');
  perform tests.pass_mfa('quin');
  perform tests.become_owner();
end $f$;

-- Pretend the audit entries written so far belong to an earlier transaction (test-only; audit.entry is append-only, so
-- the guard trigger is switched off for the one UPDATE; both are transactional and roll back with the file).
create function tests.forget_audit_txid() returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  alter table audit.entry disable trigger entry_forbid_mutation;
  update audit.entry set txid = txid - 1 where txid = txid_current();
  alter table audit.entry enable trigger entry_forbid_mutation;
end $f$;

create function tests.u_(p text) returns text language sql immutable as $f$
  select case when p is null then 'null::uuid' else format('tests.uid(%L)', 's022:' || p) end
$f$;

-- direct INSERT of a season (owner); updated_at one day back so a bump to now() is visible
create function tests.s_ins(p_id text, p_name text, p_org text default 'Falcons 022', p_start text default '2027-08-03',
                            p_end text default '2027-11-14', p_asof text default '2027-09-01', p_sport text default 'tackle_football',
                            p_arch boolean default false) returns text language sql as $f$
  select format($q$insert into app.season (id, organization_id, name, sport, start_date, end_date, age_as_of, created_by_adult_id,
                                          updated_by_adult_id, updated_at, archived_at, archived_by_adult_id)
                   values (%s, tests.org_id(%L), %L, %L::app.sport, %L::date, %L::date, %L::date, tests.uid('pia'), tests.uid('pia'),
                           now() - interval '1 day', %s, %s)$q$,
                tests.u_(p_id), p_org, p_name, p_sport, p_start, p_end, p_asof,
                case when p_arch then 'now()' else 'null' end, case when p_arch then 'tests.uid(''pia'')' else 'null' end)
$f$;

-- direct INSERT of a division (owner)
create function tests.d_ins(p_id text, p_season text, p_name text, p_basis text default 'grade', p_from int default 0, p_to int default 2,
                            p_weight int default null, p_org text default 'Falcons 022') returns text language sql as $f$
  select format($q$insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, weight_limit_lb,
                                             created_by_adult_id, updated_by_adult_id, updated_at)
                   values (%s, %s, tests.org_id(%L), %L, %L::app.division_basis, %L::int, %L::int, %L::int, tests.uid('pia'), tests.uid('pia'),
                           now() - interval '1 day')$q$,
                tests.u_(p_id), tests.u_(p_season), p_org, p_name, p_basis, p_from, p_to, p_weight)
$f$;

-- the command, as the admin (used only to leave real audit entries; the invariants are tested with direct DML)
create function tests.cs(p_id text, p_name text) returns text language sql as $f$
  select format('select * from app.create_season(tests.org_id(%L), %s, %L, ''tackle_football''::app.sport, ''2027-08-03''::date, ''2027-11-14''::date, ''2027-09-01''::date, null::uuid)',
                'Falcons 022', tests.u_(p_id), p_name)
$f$;
create function tests.ad(p_id text, p_season text, p_name text) returns text language sql as $f$
  select format('select * from app.add_division(tests.org_id(%L), %s, %s, %L, ''grade''::app.division_basis, 0, 2, null)',
                'Falcons 022', tests.u_(p_season), tests.u_(p_id), p_name)
$f$;

-- run p_sql, then report p_probe (or ERROR:<sqlstate> of p_sql)
create function tests.after(p_sql text, p_probe text) returns text language plpgsql as $f$
declare v_e text := tests.err(p_sql);
begin
  if v_e <> 'none' then return 'ERROR:' || v_e; end if;
  return tests.q(p_probe);
end $f$;

select is(tests.err($$select tests.w022()$$), 'none', 'fixture: two orgs in one league, pia (Falcons) and quin (Hornets) with a fresh MFA check');

-- ---------------------------------------------------------------------------------------------------------
-- A. No unaudited change (data-model 004 §5.7, Principle IV). The constraint triggers fire at commit; deferred_err
--    forces them. The world's entries are hidden first, then one real command writes the entry that satisfies them.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_trigger t
                     where t.tgrelid in ('app.season'::regclass, 'app.division'::regclass) and t.tgfoid = 'audit.require_entry'::regproc
                       and t.tgdeferrable and t.tginitdeferred and not t.tgisinternal$$), '2',
  '[Principle IV, §5.7] app.season and app.division each carry a deferrable, initially deferred audit.require_entry constraint trigger');
select tests.err($$select tests.forget_audit_txid()$$);
select is(tests.q($$select count(*) from audit.entry where txid = txid_current()$$), '0',
  'machinery: the world''s audit entries are hidden from audit.require_entry (test-only txid shift), so the SM013 checks below test the trigger');
select is(tests.deferred_err(tests.s_ins('a0', 'Orphan 022')), 'SM013',
  '[Principle IV, §5.7] a season inserted with no audit entry in the transaction fails at commit with SM013');
select is(tests.err_as('pia', tests.cs('a', 'Alpha 022')), 'none', 'fixture: pia creates Alpha 022 through the command (writes its audit entry)');
select is(tests.err_as('pia', tests.ad('da', 'a', 'Div A 022')), 'none', 'fixture: pia adds a division to Alpha 022 through the command');
select tests.become_owner();
select is(tests.deferred_err($$select 1$$), 'none',
  '[§5.7] after the commands the same transaction commits: the entries satisfy the constraint triggers (control for the SM013 checks)');
select tests.err($$select tests.forget_audit_txid()$$);
select is(tests.deferred_err(tests.d_ins('db', 'a', 'Div B 022', 'grade', 3, 4)), 'SM013',
  '[Principle IV, §5.7] a division inserted with no audit entry fails at commit with SM013');
select is(tests.deferred_err(format($$update app.season set name = 'Alpha 022 x' where id = %s$$, tests.u_('a'))), 'SM013',
  '[Principle IV, §5.7] a season changed with no audit entry fails at commit with SM013');
select is(tests.deferred_err(format($$update app.division set name = 'Div A 022 x' where id = %s$$, tests.u_('da'))), 'SM013',
  '[Principle IV, §5.7] a division changed with no audit entry fails at commit with SM013');
select is(tests.deferred_err(format($$delete from app.division where id = %s$$, tests.u_('da'))), 'SM013',
  '[Principle IV, §5.7] a division deleted with no audit entry fails at commit with SM013');

-- ---------------------------------------------------------------------------------------------------------
-- B. Names are unique (Edge Cases "Same name twice"; §5.1). Direct DML from here on.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.s_ins('b1', 'Beta 022')), 'none', 'fixture: season Beta 022 (Falcons)');
select is(tests.err(tests.s_ins('b1x', 'Beta 022')), '23505', '[Edge Cases, §5.1] the same season name twice in one org: unique violation');
select is(tests.err(tests.s_ins('b1y', 'BETA 022')), '23505', '[Edge Cases, §5.1] ... case-insensitively');
select is(tests.err(tests.s_ins('g', 'Gamma 022', p_arch => true)), 'none', 'fixture: an archived season Gamma 022');
select is(tests.err(tests.s_ins('gx', 'gamma 022')), '23505', '[Edge Cases, §5.1] archived seasons still hold their name');
select is(tests.err(tests.s_ins('y1', 'Beta 022', 'Hornets 022')), 'none', '[Edge Cases, §3.1] the same name in another org is fine (names are per org)');
select is(tests.err(tests.s_ins('b2', 'Delta 022')), 'none', 'fixture: season Delta 022');
select is(tests.err(tests.d_ins('db1', 'b1', 'Div A')), 'none', 'fixture: division Div A in Beta 022');
select is(tests.err(tests.d_ins('db1x', 'b1', 'Div A')), '23505', '[Edge Cases, §5.1] the same division name twice in one season: unique violation');
select is(tests.err(tests.d_ins('db1y', 'b1', 'DIV a')), '23505', '[Edge Cases, §5.1] ... case-insensitively');
select is(tests.err(tests.d_ins('db2', 'b2', 'Div A')), 'none', '[Edge Cases, §3.2] the same division name in another season is fine (names are per season)');

-- ---------------------------------------------------------------------------------------------------------
-- C. Season checks (§3.1)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.s_ins('c1', '')), '23514', '[FR-001, §3.1] an empty season name violates the check');
select is(tests.err(tests.s_ins('c2', ' Pad 022')), '23514', '[FR-001, §3.1] a name with a leading space violates the check (stored trimmed)');
select is(tests.err(tests.s_ins('c3', 'Pad 022 ')), '23514', '[FR-001, §3.1] a name with a trailing space violates the check');
select is(tests.err(tests.s_ins('c4', repeat('x', 61))), '23514', '[FR-001, §3.1] 61 characters is too long (limit 60)');
select is(tests.err(tests.s_ins('c5', repeat('y', 60))), 'none', '[FR-001, §3.1] 60 characters is fine');
select is(tests.err(tests.s_ins('c6', 'Backwards 022', p_start => '2027-11-14', p_end => '2027-08-03')), '23514', '[FR-001, US1-6, §3.1] end before start violates the check');
select is(tests.err(tests.s_ins('c7', 'Early 022', p_start => '1999-12-31', p_end => '2000-01-02', p_asof => '2000-01-01')), '23514',
  '[SI-5, §3.1] a start date before 2000-01-01 violates the bounds');
select is(tests.err(tests.s_ins('c8', 'Late 022', p_start => '2099-12-30', p_end => '2100-01-01', p_asof => '2099-12-31')), '23514',
  '[SI-5, §3.1] an end date after 2099-12-31 violates the bounds');
select is(tests.err(tests.s_ins('c9', 'AsOf Early 022', p_asof => '1999-12-31')), '23514', '[SI-5, §3.1] an "as of" date before 2000-01-01 violates the bounds');
select is(tests.err(tests.s_ins('c10', 'AsOf Late 022', p_asof => '2100-01-01')), '23514', '[SI-5, §3.1] an "as of" date after 2099-12-31 violates the bounds');
select is(tests.err(tests.s_ins('c11', 'Lowest 022', p_start => '2000-01-01', p_end => '2000-01-01', p_asof => '2000-01-01')), 'none',
  '[SI-5, §3.1] the lowest dates and a one-day season (end = start) are valid');
select is(tests.err(tests.s_ins('c12', 'Highest 022', p_start => '2099-12-31', p_end => '2099-12-31', p_asof => '2099-12-31')), 'none', '[SI-5, §3.1] the highest dates are valid');
select is(tests.err(tests.s_ins('c13', 'Winter 022', p_start => '2027-11-01', p_end => '2028-02-28', p_asof => '2027-12-01')), 'none',
  '[Edge Cases, §3.1] a season across New Year is valid (only end >= start is required)');
select is(tests.err(tests.s_ins('c14', 'AsOf Outside 022', p_start => '2027-09-15', p_end => '2027-11-14', p_asof => '2027-09-01')), 'none',
  '[Edge Cases, §3.1] an "as of" date before the start is valid');
select is(tests.err(tests.s_ins('c15', 'AsOf After 022', p_start => '2027-09-15', p_end => '2027-11-14', p_asof => '2027-12-31')), 'none',
  '[Edge Cases, §3.1] an "as of" date after the end is valid');
select is(tests.err(format($$update app.season set archived_at = now() where id = %s$$, tests.u_('b2'))), '23514',
  '[FR-005, §3.1] check: archived_at set without archived_by');
select is(tests.err(format($$update app.season set archived_by_adult_id = tests.uid('pia') where id = %s$$, tests.u_('b2'))), '23514',
  '[FR-005, §3.1] check: archived_by set without archived_at');
select is(tests.err(format($$update app.season set copied_from_season_id = id where id = %s$$, tests.u_('b2'))), '23514', '[§3.1] a season cannot be copied from itself');
select is(tests.err(format($$update app.season set copied_from_season_id = %s where id = %s$$, tests.u_('y1'), tests.u_('b2'))), '23503',
  '[FR-001, Principle I, §3.1] a season cannot name another org''s season as its source (composite foreign key)');
select is(tests.err($$insert into app.season (organization_id, name, sport, start_date, end_date, age_as_of, created_by_adult_id, updated_by_adult_id)
                      values (gen_random_uuid(), 'Nowhere 022', 'cheer', '2027-08-01', '2027-11-30', '2027-09-01', tests.uid('pia'), tests.uid('pia'))$$), '23503',
  '[FR-001, §3.1] a season belongs to an organization that exists');
select is(tests.err(tests.s_ins('c16', 'Rugby 022', p_sport => 'rugby')), '22P02', '[FR-001, §2] the sport is one of the three labels of app.sport');

-- ---------------------------------------------------------------------------------------------------------
-- D. Division checks (§3.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.d_ins('e1', 'b2', '')), '23514', '[FR-007, §3.2] an empty division name violates the check');
select is(tests.err(tests.d_ins('e2', 'b2', ' Pad')), '23514', '[FR-007, §3.2] a division name with a leading space violates the check');
select is(tests.err(tests.d_ins('e3', 'b2', repeat('z', 41))), '23514', '[FR-007, §3.2] 41 characters is too long (limit 40)');
select is(tests.err(tests.d_ins('e4', 'b2', repeat('z', 40))), 'none', '[FR-007, §3.2] 40 characters is fine');
select is(tests.err(tests.d_ins('e5', 'b2', 'Grade 13', 'grade', 0, 13)), '23514', '[FR-007, US1-6, §3.2] grades go up to 12');
select is(tests.err(tests.d_ins('e6', 'b2', 'Grade -1', 'grade', -1, 2)), '23514', '[FR-007, §3.2] there is no grade below K (0); pre-K is out of scope');
select is(tests.err(tests.d_ins('e7', 'b2', 'Grades K-12', 'grade', 0, 12)), 'none', '[FR-007, §3.2] grades 0 to 12 are valid');
select is(tests.err(tests.d_ins('e8', 'b2', 'Age 2', 'age', 2, 8)), '23514', '[FR-007, §3.2] ages start at 3');
select is(tests.err(tests.d_ins('e9', 'b2', 'Age 20', 'age', 3, 20)), '23514', '[FR-007, §3.2] ages end at 19');
select is(tests.err(tests.d_ins('e10', 'b2', 'Ages 3-19', 'age', 3, 19)), 'none', '[FR-007, §3.2] ages 3 to 19 are valid');
select is(tests.err(tests.d_ins('e11', 'b2', 'Reversed grades', 'grade', 5, 4)), '23514', '[FR-007, US1-6, §3.2] from after to violates the check (grades)');
select is(tests.err(tests.d_ins('e12', 'b2', 'Reversed ages', 'age', 9, 8)), '23514', '[FR-007, US1-6, §3.2] from after to violates the check (ages)');
select is(tests.err(tests.d_ins('e13', 'b2', 'Light', 'grade', 0, 2, 39)), '23514', '[FR-007, §3.2] a weight limit of 39 lb is below the range');
select is(tests.err(tests.d_ins('e14', 'b2', 'Heavy', 'grade', 0, 2, 301)), '23514', '[FR-007, §3.2] a weight limit of 301 lb is above the range');
select is(tests.err(tests.d_ins('e15', 'b2', 'Low limit', 'grade', 0, 2, 40)), 'none', '[FR-007, §3.2] 40 lb is valid');
select is(tests.err(tests.d_ins('e16', 'b2', 'High limit', 'grade', 0, 2, 300)), 'none', '[FR-007, §3.2] 300 lb is valid');
select is(tests.err(tests.d_ins('e17', 'b1', 'Wrong org', p_org => 'Hornets 022')), '23503',
  '[Principle I, §3.2] a division carries its season''s organization (composite foreign key): another org''s id is refused');

-- ---------------------------------------------------------------------------------------------------------
-- E. At most 30 divisions per season (FR-009, §5.2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.s_ins('lim', 'Limit 022')), 'none', 'fixture: season Limit 022');
select is(tests.after($$insert into app.division (id, season_id, organization_id, name, basis, range_from, range_to, created_by_adult_id, updated_by_adult_id)
                         select gen_random_uuid(), tests.uid('s022:lim'), tests.org_id('Falcons 022'), 'L' || g, 'grade', 0, 1, tests.uid('pia'), tests.uid('pia')
                           from generate_series(1, 30) g$$,
                      $$select count(*) from app.division where season_id = tests.uid('s022:lim')$$), '30', '[FR-009, §5.2] thirty divisions fit in a season');
select is(tests.err(tests.d_ins('lim31', 'lim', 'Thirty-first', 'grade', 3, 4)), 'SM025', '[FR-009, §5.2] the 31st division is refused with SM025');
select is(tests.err(tests.d_ins('lim32', 'b1', 'Other season', 'grade', 3, 4)), 'none', '[FR-009] the limit is per season: another season still takes divisions');
select is(tests.after($$delete from app.division where season_id = tests.uid('s022:lim') and name = 'L7'$$,
                      $$select count(*) from app.division where season_id = tests.uid('s022:lim')$$), '29', '[FR-009] removing one leaves 29');
select is(tests.err(tests.d_ins('lim30', 'lim', 'Thirtieth', 'grade', 3, 4)), 'none', '[FR-009, §5.2] ... and the 30th fits again');
select is(tests.err(tests.d_ins('lim31b', 'lim', 'Thirty-first again', 'grade', 3, 4)), 'SM025', '[FR-009, §5.2] ... and the next is refused again');

-- ---------------------------------------------------------------------------------------------------------
-- F. Archived seasons are frozen (FR-004, FR-005, US3-4; §5.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.s_ins('fz', 'Frozen 022')), 'none', 'fixture: season Frozen 022');
select is(tests.err(tests.d_ins('fzd', 'fz', 'Frozen div')), 'none', 'fixture: a division in Frozen 022');
select is(tests.err(format($$update app.season set archived_at = now(), archived_by_adult_id = tests.uid('pia') where id = %s$$, tests.u_('fz'))), 'none',
  '[FR-005, §5.3] archiving (archived_at null -> set) is allowed');
select is(tests.err(format($$update app.season set name = 'Frozen 022 renamed' where id = %s$$, tests.u_('fz'))), 'SM026', '[FR-004, US3-4, §5.3] an archived season''s name is frozen: SM026');
select is(tests.err(format($$update app.season set sport = 'cheer' where id = %s$$, tests.u_('fz'))), 'SM026', '[FR-004, §5.3] ... its sport');
select is(tests.err(format($$update app.season set start_date = start_date - 1 where id = %s$$, tests.u_('fz'))), 'SM026', '[FR-004, §5.3] ... its start date');
select is(tests.err(format($$update app.season set end_date = end_date + 1 where id = %s$$, tests.u_('fz'))), 'SM026', '[FR-004, §5.3] ... its end date');
select is(tests.err(format($$update app.season set age_as_of = age_as_of + 1 where id = %s$$, tests.u_('fz'))), 'SM026', '[FR-004, §5.3] ... its "as of" date');
select is(tests.err(tests.d_ins('fz2', 'fz', 'Added while archived', 'grade', 3, 4)), 'SM026', '[FR-005, US3-4, §5.3] no division can be added to an archived season');
select is(tests.err(format($$update app.division set name = 'Changed while archived' where id = %s$$, tests.u_('fzd'))), 'SM026', '[FR-005, §5.3] no division of an archived season can change');
select is(tests.err(format($$delete from app.division where id = %s$$, tests.u_('fzd'))), 'SM026', '[FR-005, §5.3] no division of an archived season can be removed');
select is(tests.err(format($$update app.season set archived_at = null, archived_by_adult_id = null where id = %s$$, tests.u_('fz'))), 'none',
  '[FR-005, US3-5, §5.3] restoring (archived_at -> null) passes the freeze');
select is(tests.err(format($$update app.season set name = 'Frozen 022 renamed' where id = %s$$, tests.u_('fz'))), 'none', '[US3-5] a restored season can be edited again');
select is(tests.err(tests.d_ins('fz3', 'fz', 'Added after restore', 'grade', 3, 4)), 'none', '[US3-5] ... and takes divisions again');

-- ---------------------------------------------------------------------------------------------------------
-- G. Keys do not move (§5.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(format($$update app.season set organization_id = tests.org_id('Hornets 022') where id = %s$$, tests.u_('b2'))), 'SM009',
  '[Principle I, §5.4] a season cannot move to another organization: SM009');
select is(tests.err(format($$update app.division set season_id = %s where id = %s$$, tests.u_('b2'), tests.u_('db1'))), 'SM009',
  '[§5.4] a division cannot move to another season (even in the same org): SM009');
select is(tests.err(format($$update app.division set organization_id = tests.org_id('Hornets 022') where id = %s$$, tests.u_('db1'))), 'SM009',
  '[Principle I, §5.4] a division cannot change organization: SM009');

-- ---------------------------------------------------------------------------------------------------------
-- H. Version and changed-at bump on tracked columns only (FR-014, §5.5). updated_at was inserted one day back.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.s_ins('vs', 'Version 022')), 'none', 'fixture: season Version 022');
select is(tests.q(format($$select version || '/' || (updated_at = now())::text from app.season where id = %s$$, tests.u_('vs'))), '1/false', '[FR-014, §3.1] a new season is version 1');
select is(tests.after(format($$update app.season set updated_by_adult_id = tests.uid('quin') where id = %s$$, tests.u_('vs')),
                      format($$select version || '/' || (updated_at = now())::text from app.season where id = %s$$, tests.u_('vs'))), '1/false',
  '[FR-014, §5.5] changing only updated_by_adult_id (not a tracked column) bumps nothing');
select is(tests.after(format($$update app.season set name = name where id = %s$$, tests.u_('vs')),
                      format($$select version || '/' || (updated_at = now())::text from app.season where id = %s$$, tests.u_('vs'))), '1/false',
  '[FR-014, §5.5] an update that changes no value bumps nothing');
select is(tests.after(format($$update app.season set name = 'Version 022 b' where id = %s$$, tests.u_('vs')),
                      format($$select version || '/' || (updated_at = now())::text from app.season where id = %s$$, tests.u_('vs'))), '2/true',
  '[FR-014, §5.5] a new name: version 2, updated_at = now()');
select is(tests.after(format($$update app.season set sport = 'flag_football' where id = %s$$, tests.u_('vs')),
                      format($$select version from app.season where id = %s$$, tests.u_('vs'))), '3', '[FR-014, §5.5] sport is tracked: version 3');
select is(tests.after(format($$update app.season set start_date = start_date + 1 where id = %s$$, tests.u_('vs')),
                      format($$select version from app.season where id = %s$$, tests.u_('vs'))), '4', '[FR-014, §5.5] start_date is tracked: version 4');
select is(tests.after(format($$update app.season set end_date = end_date + 1 where id = %s$$, tests.u_('vs')),
                      format($$select version from app.season where id = %s$$, tests.u_('vs'))), '5', '[FR-014, §5.5] end_date is tracked: version 5');
select is(tests.after(format($$update app.season set age_as_of = age_as_of + 1 where id = %s$$, tests.u_('vs')),
                      format($$select version from app.season where id = %s$$, tests.u_('vs'))), '6', '[FR-014, §5.5] age_as_of is tracked: version 6');
select is(tests.after(format($$update app.season set archived_at = now(), archived_by_adult_id = tests.uid('pia') where id = %s$$, tests.u_('vs')),
                      format($$select version from app.season where id = %s$$, tests.u_('vs'))), '7', '[FR-014, §5.5] archiving is tracked: version 7');
select is(tests.after(format($$update app.season set archived_at = null, archived_by_adult_id = null where id = %s$$, tests.u_('vs')),
                      format($$select version from app.season where id = %s$$, tests.u_('vs'))), '8', '[FR-014, §5.5] restoring is tracked: version 8');

select is(tests.err(tests.d_ins('vd', 'vs', 'Version div', 'grade', 0, 2, 75)), 'none', 'fixture: a division in Version 022');
select is(tests.after(format($$update app.division set updated_by_adult_id = tests.uid('quin') where id = %s$$, tests.u_('vd')),
                      format($$select version || '/' || (updated_at = now())::text from app.division where id = %s$$, tests.u_('vd'))), '1/false',
  '[FR-014, §5.5] a division''s updated_by alone bumps nothing');
select is(tests.after(format($$update app.division set name = 'Version div b' where id = %s$$, tests.u_('vd')),
                      format($$select version || '/' || (updated_at = now())::text from app.division where id = %s$$, tests.u_('vd'))), '2/true',
  '[FR-014, §5.5] a division''s name is tracked: version 2, updated_at = now()');
select is(tests.after(format($$update app.division set basis = 'age', range_from = 7, range_to = 8 where id = %s$$, tests.u_('vd')),
                      format($$select version from app.division where id = %s$$, tests.u_('vd'))), '3', '[FR-014, §5.5] basis and range changed in one statement: one bump (version 3)');
select is(tests.after(format($$update app.division set range_from = 6 where id = %s$$, tests.u_('vd')),
                      format($$select version from app.division where id = %s$$, tests.u_('vd'))), '4', '[FR-014, §5.5] range_from is tracked: version 4');
select is(tests.after(format($$update app.division set range_to = 9 where id = %s$$, tests.u_('vd')),
                      format($$select version from app.division where id = %s$$, tests.u_('vd'))), '5', '[FR-014, §5.5] range_to is tracked: version 5');
select is(tests.after(format($$update app.division set weight_limit_lb = null where id = %s$$, tests.u_('vd')),
                      format($$select version from app.division where id = %s$$, tests.u_('vd'))), '6', '[FR-014, §5.5] weight_limit_lb is tracked (75 lb -> none): version 6');

-- ---------------------------------------------------------------------------------------------------------
-- I. copied_from is set null when the source goes, with no version bump (§3.1, §5.5); deleting a season with divisions (§5.6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err(tests.s_ins('src', 'Source 022')), 'none', 'fixture: an empty season Source 022');
select is(tests.err(tests.s_ins('cp', 'Copy 022')), 'none', 'fixture: season Copy 022');
select is(tests.after(format($$update app.season set copied_from_season_id = %s where id = %s$$, tests.u_('src'), tests.u_('cp')),
                      format($$select (copied_from_season_id = %s)::text || '/' || version from app.season where id = %s$$, tests.u_('src'), tests.u_('cp'))), 'true/1',
  '[Key Entities, §5.5] a copy records its source (same org) and recording it is no tracked change (version 1)');
select is(tests.after(format($$delete from app.season where id = %s$$, tests.u_('src')),
                      format($$select coalesce(copied_from_season_id::text, 'null') || '/' || version || '/' || (updated_at = now())::text from app.season where id = %s$$, tests.u_('cp'))),
  'null/1/false', '[Key Entities, §3.1, §5.5] deleting the source nulls copied_from_season_id on the copy and does not bump its version or changed-at');
select is(tests.err(format($$delete from app.season where id = %s$$, tests.u_('b1'))), '23503', '[FR-005, §5.6] a season with divisions cannot be deleted (restrict)');

select * from finish();
rollback;
