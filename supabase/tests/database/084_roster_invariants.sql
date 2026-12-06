-- 084_roster_invariants.sql  (010 T002, tests-first; FR-001, FR-002, FR-006, FR-007, FR-008, FR-009, Principle I, IV; data-model §2.3-§2.7)
-- What the schema guarantees on its own, whoever writes: the new column and its CHECKs, the composite FKs, the team_spot table (its CHECKs, the one
-- current spot per registration, the transition trigger), the sync trigger's end reason for every path, the version bump on team_id, the
-- history that survives a team's deletion, and no DML for any app role. Control writes are owner DML inside tests.rb blocks (rolled back), so
-- nothing leaks into a later check. After every write that matters the current spot must equal season_registration.team_id (tests.spot_mismatches).
-- World: seed_all_010 (helpers-010.sql). Rows after seeding: Chargers C1 on Navy, C4 on Gold (Navy ended 'moved'), C2 no division, C3 5th no team;
-- Wimberley C1 on Wim; Mustangs C3 on 8U Reg. team_spot: 5 rows, 4 current.
begin;
select plan(62);

select tests.seed_all_010();

-- control-write builders (text, run by tests.rb as the owner; the owner's updates keep updated_by_adult_id unless set)
create function tests.upd084(p_reg text, p_set text) returns text language sql as $f$
  select format('update app.season_registration set %s where id = tests.rid(%L)', p_set, p_reg) $f$;
create function tests.ins084(p_reg text, p_team text, p_ended_at text, p_ended_by text, p_reason text) returns text language sql as $f$
  select format($q$insert into app.team_spot (organization_id, season_id, registration_id, team_id, started_by_adult_id, ended_at, ended_by_adult_id, end_reason)
                   select r.organization_id, r.season_id, r.id, %s, tests.uid('hal'), %s, %s, %s from app.season_registration r where r.id = tests.rid(%L)$q$,
    case when p_team = 'null' then 'null::uuid' else format('tests.tm(%L)', p_team) end, p_ended_at, p_ended_by, p_reason, p_reg) $f$;
-- the SQLSTATE of a control write (first part of tests.con)
create function tests.st084(p_sql text) returns text language sql as $f$ select split_part(tests.con(p_sql), ':', 1) $f$;
-- the current spot of a registration, one text
create function tests.cur084(p_reg text) returns text language sql as $f$
  select tests.q(format($q$select t.name || '/' || (s.started_by_adult_id = r.updated_by_adult_id)::text || '/' || (s.organization_id = r.organization_id and s.season_id = r.season_id)::text
                           from app.team_spot s join app.team t on t.id = s.team_id join app.season_registration r on r.id = s.registration_id
                          where s.registration_id = tests.rid(%L) and s.ended_at is null$q$, p_reg)) $f$;
-- a hal-made team change inside a rolled-back setup
create function tests.hal084(p_reg text, p_team text) returns text language sql as $f$
  select 'select tests.authenticate_as_adult(''hal''); ' || tests.set_team_sql('Chargers', tests.rid(p_reg), case when p_team = 'null' then null else tests.tm(p_team) end) $f$;

select is(tests.q($$select count(*) from app.team_spot$$) || '/' || tests.q($$select count(*) from app.team_spot where ended_at is null$$) || '/' || tests.spot_mismatches()::text, '5/4/0',
  'premise: the 010 world exists (5 spots, 4 current) and every current spot equals its registration''s team');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Shape: columns, types, keys, indexes, triggers, grants (data-model §2.3-§2.7)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'app.team_spot'::regclass and attnum > 0 and not attisdropped$$),
  'id,organization_id,season_id,registration_id,team_id,started_at,started_by_adult_id,ended_at,ended_by_adult_id,end_reason',
  '[Key Entity Team spot, §2.5] team_spot holds exactly these columns: no name, grade or age copied (Principle II)');
select is(tests.q($$select format_type(atttypid, atttypmod) || '/' || (not attnotnull)::text from pg_attribute where attrelid = 'app.season_registration'::regclass and attname = 'team_id'$$), 'uuid/true',
  '[FR-001, §2.4] season_registration.team_id is a nullable uuid (null = no team)');
select is(tests.q($$select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'app.season_registration'::regclass and attnum > 0 and not attisdropped$$),
  'id,organization_id,season_id,division_id,child_id,grade,status,registered_by_adult_id,registered_at,sharing_wording_version,ended_by_adult_id,ended_at,updated_by_adult_id,updated_at,version,team_id',
  '[FR-012, Principle II, §2.4] the registration table gains only team_id (still no birth date, no guardian contact, no copy of a name)');
select is(tests.q($$select string_agg(e::text, ',' order by e) from unnest(enum_range(null::app.team_spot_end_reason)) e$$), 'taken_off,moved,registration_ended,division_changed',
  '[Key Entity, §2.1] the end reasons, in order: taken off, moved to another team, the registration ended, the division changed');
select is(tests.qrows($$select indexname from pg_indexes where schemaname = 'app' and tablename = 'team_spot'$$),
  tests.srt('team_spot_pkey', 'team_spot_one_current', 'team_spot_current_by_team', 'team_spot_by_registration', 'team_spot_by_org', 'team_spot_by_team'),
  '[§2.5] the five named indexes and the primary key');
select ok((select indexdef ~ 'UNIQUE.*\(registration_id\).*ended_at IS NULL' from pg_indexes where indexname = 'team_spot_one_current'),
  '[FR-001, §2.5] team_spot_one_current is unique on (registration_id) where ended_at is null: at most one current spot');
select ok((select indexdef ~ '\(team_id\).*team_id IS NOT NULL' from pg_indexes where indexname = 'season_registration_by_team'),
  '[§2.4] season_registration_by_team is on (team_id) where team_id is not null');
select is(tests.qrows($$select conname from pg_constraint where conname in ('team_id_division_org_key', 'team_id_season_org_key', 'season_registration_id_season_org_key') and contype = 'u'$$),
  tests.srt('team_id_division_org_key', 'team_id_season_org_key', 'season_registration_id_season_org_key'), '[§2.3] the three unique keys the composite FKs point at');
select is(tests.qrows($$select conname from pg_constraint where conname in ('season_registration_team_needs_division', 'season_registration_team_only_active') and contype = 'c'$$),
  tests.srt('season_registration_team_needs_division', 'season_registration_team_only_active'), '[FR-002, FR-006, §2.4] the two CHECKs exist under their names');
select is(tests.qrows($$select tgname from pg_trigger where tgrelid = 'app.team_spot'::regclass and not tgisinternal$$),
  tests.srt('team_spot_enforce_transition', 'team_spot_require_audit'), '[§2.6] team_spot has the transition trigger and the audit-required trigger, and no others');
select is(tests.qrows($$select tgname from pg_trigger where tgrelid = 'app.season_registration'::regclass and not tgisinternal$$),
  tests.srt('season_registration_bump_version', 'season_registration_enforce_transition', 'season_registration_require_audit', 'season_registration_sync_team_spot'),
  '[§2.6] season_registration gains exactly one trigger: season_registration_sync_team_spot');
select ok((select pg_get_triggerdef(oid) ~ 'AFTER UPDATE ON app.season_registration FOR EACH ROW' from pg_trigger where tgname = 'season_registration_sync_team_spot'),
  '[§2.6] the sync trigger is AFTER UPDATE, for each row (no INSERT trigger: a registration starts with no team)');
select ok((select pg_get_triggerdef(oid) ~ 'BEFORE UPDATE ON app.team_spot' from pg_trigger where tgname = 'team_spot_enforce_transition'),
  '[§2.6] the transition trigger is BEFORE UPDATE on team_spot');
select is(tests.q($$select tgdeferrable::text || '/' || tginitdeferred::text from pg_trigger where tgname = 'team_spot_require_audit'$$), 'true/true',
  '[Principle IV, §2.6] the audit-required trigger on team_spot is deferrable, initially deferred');
select is(tests.q($$select relrowsecurity::text from pg_class where oid = 'app.team_spot'::regclass$$), 'true', '[Principle I, §2.7] row-level security is enabled on team_spot');
select is(tests.q($$select has_table_privilege('authenticated', 'app.team_spot', 'SELECT')::text || '/' || has_any_column_privilege('authenticated', 'app.team_spot', 'INSERT, UPDATE')::text
                    || '/' || has_table_privilege('authenticated', 'app.team_spot', 'DELETE')::text || '/' || has_table_privilege('api_service', 'app.team_spot', 'SELECT')::text$$), 'true/false/false/false',
  '[§2.7] authenticated may SELECT (RLS decides rows) and has no INSERT, UPDATE or DELETE; api_service gets nothing directly');
select is(tests.qrows($$select policyname from pg_policies where schemaname = 'app' and tablename = 'team_spot'$$), 'team_spot_select',
  '[§2.7] one policy on team_spot: team_spot_select');

-- ---------------------------------------------------------------------------------------------------------
-- 2. The CHECKs and composite FKs on season_registration (FR-002, FR-006, FR-007, FR-008)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.con(tests.upd084('C2', 'team_id = tests.tm(''Navy'')'))$c$), '23514:season_registration_team_needs_division',
  '[FR-002, §2.4] a registration in "Needs a division" cannot hold a team (the FK is MATCH SIMPLE: this CHECK is what stops it)');
select is(tests.rb('', $c$tests.con(tests.upd084('C3', 'team_id = tests.tm(''5thNavy'')'))$c$), 'none',
  '[FR-002] control: a team of the registration''s own division is accepted');
select is(tests.rb('', $c$tests.st084(tests.upd084('C1', 'team_id = tests.tm(''5thNavy'')'))$c$), '23503',
  '[FR-002, §2.4] a team of ANOTHER division of the same org and season: refused by the composite FK, whatever path writes');
select is(tests.rb('', $c$tests.st084(tests.upd084('C1', 'team_id = tests.tm(''Wim'')'))$c$), '23503',
  '[FR-002, Principle I] a team of another org: refused by the FK');
select is(tests.rb('', $c$tests.st084(tests.upd084('C1', 'team_id = tests.tm(''Navy27'')'))$c$), '23503',
  '[FR-002] a team of another season (same org, a division of the same name): refused by the FK');
select is(tests.rb('', $c$tests.st084(tests.upd084('C1', 'division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th'')'))$c$), '23503',
  '[FR-007, §2.4] moving a registration to another division WITHOUT clearing its team in the same UPDATE fails');
select is(tests.rb('', $c$tests.con(tests.upd084('C1', 'division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th''), team_id = null'))$c$), 'none',
  '[FR-007] ... and with the team cleared in the same UPDATE it works');
select is(tests.rb(tests.upd084('C1', 'division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th''), team_id = null, updated_by_adult_id = tests.uid(''ida'')'),
                   $c$tests.spots(tests.rid('C1')) || '/' || tests.q('select (ended_by_adult_id = tests.uid(''ida''))::text from app.team_spot where registration_id = tests.rid(''C1'')') || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Navy=division_changed/true/0', '[FR-007, §2.6] a division change ends the spot with reason division_changed, by the actor, and the spot follows the column');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('White')),
                   $c$tests.st084('update app.team set division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th'') where id = tests.tm(''White'')')$c$), '23503',
  '[FR-008, §2.4] a team WITH a player cannot move to another division (the backstop under update_team''s SM046)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('White')),
                   $c$tests.st084('delete from app.team where id = tests.tm(''White'')')$c$), '23503',
  '[FR-008, §2.4] a team WITH a player cannot be deleted (the backstop under delete_team''s SM046)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), null),
                   $c$tests.st084('update app.team set division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th'') where id = tests.tm(''White'')')$c$), 'none',
  '[FR-008] control: the same move works once the team has no player (White was never used; C1 left Navy)');
select is(tests.rb('', $c$tests.con(tests.upd084('C1', 'status = ''withdrawn'', ended_by_adult_id = tests.uid(''bob''), ended_at = now()'))$c$), '23514:season_registration_team_only_active',
  '[FR-006, §2.4] an ended registration cannot keep its team (the CHECK; withdraw and remove clear it in their own UPDATE)');
select is(tests.rb(tests.upd084('C1', 'status = ''withdrawn'', ended_by_adult_id = tests.uid(''bob''), ended_at = now(), team_id = null, updated_by_adult_id = tests.uid(''bob'')'),
                   $c$tests.spots(tests.rid('C1')) || '/' || tests.q('select (ended_by_adult_id = tests.uid(''bob''))::text from app.team_spot where registration_id = tests.rid(''C1'')') || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Navy=registration_ended/true/0', '[FR-006, §2.6] ending the registration with the team cleared ends the spot (registration_ended), by the actor');
select is(tests.rb(tests.upd084('C1', 'status = ''removed'', ended_by_adult_id = tests.uid(''hal''), ended_at = now(), division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th''), team_id = null'),
                   $c$tests.spots(tests.rid('C1'))$c$), '3rd–4th Navy=registration_ended',
  '[§2.6] the end reason when the status AND the division change together: registration_ended wins over division_changed');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The sync trigger: one spot per team change, the reason from the same UPDATE (data-model §2.6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.upd084('C3', 'team_id = tests.tm(''5thNavy''), updated_by_adult_id = tests.uid(''ida'')'),
                   $c$tests.spots(tests.rid('C3')) || '/' || tests.cur084('C3') || '/' || tests.spot_mismatches()::text$c$), '5th Navy=current/5th Navy/true/true/0',
  '[§2.6] no team to a team: a current spot, started by the actor (updated_by_adult_id), in the registration''s org and season');
select is(tests.rb(tests.upd084('C4', 'team_id = tests.tm(''White''), updated_by_adult_id = tests.uid(''ida'')'),
                   $c$tests.spots(tests.rid('C4')) || '/' || tests.cur084('C4') || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Gold=moved,3rd–4th Navy=moved,3rd–4th White=current/3rd–4th White/true/true/0',
  '[§2.6] team to another team: the old spot ends (moved), a new one starts; C4''s earlier ended spot is untouched (history stays)');
select is(tests.rb(tests.upd084('C1', 'team_id = null, updated_by_adult_id = tests.uid(''ida'')'),
                   $c$tests.spots(tests.rid('C1')) || '/' || tests.q('select (ended_by_adult_id = tests.uid(''ida'') and ended_at is not null)::text from app.team_spot where registration_id = tests.rid(''C1'')') || '/' || tests.spot_mismatches()::text$c$),
  '3rd–4th Navy=taken_off/true/0', '[§2.6] team to no team: the spot ends (taken_off), by the actor');
select is(tests.rb(tests.upd084('C1', 'updated_by_adult_id = tests.uid(''ida'')'), $c$tests.spots(tests.rid('C1')) || '/' || tests.spot_mismatches()::text$c$), '3rd–4th Navy=current/0',
  '[§2.6] an UPDATE that leaves team_id alone changes no spot');
select is(tests.rb('', $c$tests.spots(tests.rid('C4')) || '|' || tests.spots(tests.rid('C3')) || '|' || tests.spots(tests.rid('C2'))$c$), '3rd–4th Gold=current,3rd–4th Navy=moved|<none>|<none>',
  '[§2.5] the seed''s history: C4 has its ended Navy spot and its current Gold spot; C3 (Chargers) and C2 have never been on a team');
select is(tests.q($$select count(*) from app.team_spot where end_reason = 'taken_off' or end_reason = 'registration_ended' or end_reason = 'division_changed'$$), '0',
  'control: no seed command ended a spot but the one move (the other three reasons are exercised in rolled-back blocks above)');

-- ---------------------------------------------------------------------------------------------------------
-- 4. team_spot on its own: CHECKs, one current spot, the FK, the transition trigger (data-model §2.5, §2.6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.st084(tests.ins084('C3', '5thNavy', 'now()', 'null', 'null'))$c$), '23514', '[§2.5] ended_at without ended_by_adult_id: refused by the CHECK');
select is(tests.rb('', $c$tests.st084(tests.ins084('C3', '5thNavy', 'null', 'tests.uid(''hal'')', 'null'))$c$), '23514', '[§2.5] ended_by_adult_id without ended_at: refused');
select is(tests.rb('', $c$tests.st084(tests.ins084('C3', '5thNavy', 'null', 'null', '''moved''::app.team_spot_end_reason'))$c$), '23514', '[§2.5] an end reason on a current spot: refused');
select is(tests.rb('', $c$tests.st084(tests.ins084('C3', '5thNavy', 'now()', 'tests.uid(''hal'')', 'null'))$c$), '23514', '[§2.5] an ended spot with no end reason: refused');
select is(tests.rb('', $c$tests.st084(tests.ins084('C3', 'null', 'null', 'null', 'null'))$c$), '23514', '[§2.5] a current spot always has its team: refused');
select is(tests.rb('', $c$tests.con(tests.ins084('C3', '5thNavy', 'null', 'null', 'null'))$c$), 'none', '[§2.5] control: a current spot with a team is accepted by the table');
select is(tests.rb('', $c$tests.con(tests.ins084('C3', 'null', 'now()', 'tests.uid(''hal'')', '''taken_off''::app.team_spot_end_reason'))$c$), 'none',
  '[§2.5, R4] an ENDED spot may have no team (the shape a deleted team leaves behind)');
select is(tests.rb('', $c$tests.st084(tests.ins084('C1', 'Gold', 'null', 'null', 'null'))$c$), '23505',
  '[FR-001, §2.5] a second current spot for a registration that already has one: refused by team_spot_one_current');
select is(tests.rb('', $c$tests.st084(tests.ins084('C3', 'Wim', 'null', 'null', 'null'))$c$), '23503', '[Principle I, §2.5] a spot on another org''s team: refused by the composite FK');
select is(tests.rb('', $c$tests.st084(replace(tests.ins084('C3', '5thNavy', 'null', 'null', 'null'), 'r.season_id', 'tests.season_id(''Chargers'', ''Fall 2027'')'))$c$), '23503',
  '[§2.5] a spot whose season is not the registration''s season: refused by the FK (registration_id, season_id, organization_id)');
select is(tests.rb('', $c$tests.st084('update app.team_spot set started_at = started_at - interval ''1 day'' where registration_id = tests.rid(''C1'')')$c$), 'SM009',
  '[§2.6] a current spot''s start time cannot be edited (SM009)');
select is(tests.rb('', $c$tests.st084('update app.team_spot set team_id = tests.tm(''Gold'') where registration_id = tests.rid(''C1'')')$c$), 'SM009',
  '[§2.6] a spot cannot be re-pointed at another team (the registration''s team_id is the one source)');
select is(tests.rb('', $c$tests.st084('update app.team_spot set started_by_adult_id = tests.uid(''ida'') where registration_id = tests.rid(''C1'')')$c$), 'SM009', '[§2.6] nor change who started it');
select is(tests.rb('', $c$tests.st084('update app.team_spot set ended_at = now() where registration_id = tests.rid(''C1'')')$c$), 'SM009',
  '[§2.6] ending needs ended_at, ended_by_adult_id and end_reason set together (SM009 for a part)');
select is(tests.rb('', $c$tests.con('update app.team_spot set ended_at = now(), ended_by_adult_id = tests.uid(''hal''), end_reason = ''taken_off'' where registration_id = tests.rid(''C1'')')$c$), 'none',
  '[§2.6] control: a current spot ends with the three set together and nothing else changing');
select is(tests.rb('', $c$tests.st084('update app.team_spot set ended_at = null, ended_by_adult_id = null, end_reason = null where registration_id = tests.rid(''C4'') and ended_at is not null')$c$), 'SM009',
  '[§2.6] an ended spot cannot be reopened');
select is(tests.rb('', $c$tests.st084('update app.team_spot set end_reason = ''taken_off'' where registration_id = tests.rid(''C4'') and ended_at is not null')$c$), 'SM009',
  '[§2.6] an ended spot''s reason cannot be rewritten (history)');
select is(tests.rb('', $c$tests.st084('update app.team_spot set team_id = tests.tm(''Gold'') where registration_id = tests.rid(''C4'') and ended_at is not null')$c$), 'SM009',
  '[§2.6] an ended spot cannot be re-pointed at another team');
select is(tests.rb('', $c$tests.con('update app.team_spot set team_id = null where registration_id = tests.rid(''C4'') and ended_at is not null')$c$), 'none',
  '[§2.6, R4] control: an ended spot''s team_id may go to null alone (the FK''s set-null action when a team is deleted)');
-- (A behavioural "a spot without an audit entry fails at commit (SM013)" check is impossible here: the seed's entries share this transaction's txid,
-- and audit.require_entry only looks for one entry with the current txid. The structural check in section 1 pins the deferred trigger instead.)

-- ---------------------------------------------------------------------------------------------------------
-- 5. The version moves on a team change; history survives a team's deletion (research R4, R5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.upd084('C1', 'team_id = tests.tm(''Gold'')'), format('(tests.reg_version(tests.rid(''C1'')) - %s)::text', tests.reg_version(tests.rid('C1')))), '1',
  '[R5, FR-003] a change to team_id alone bumps the registration''s version (so a stale Team card or Add players save is a conflict)');
select is(tests.rb(tests.upd084('C1', 'updated_by_adult_id = tests.uid(''ida'')'), format('(tests.reg_version(tests.rid(''C1'')) - %s)::text', tests.reg_version(tests.rid('C1')))), '0',
  'control: an update that changes neither the division, the status nor the team does not bump the version');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('White')) || '; ' || tests.set_team_sql('Chargers', tests.rid('C1'), null) || $$;
                     select app.delete_team(tests.org_id('Chargers'), tests.tm('White'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th White'))$$,
                   $c$tests.spots(tests.rid('C1')) || '/' || tests.spot_mismatches()::text || '/' || tests.q('select count(*) from app.team where name = ''3rd–4th White'' and season_id = tests.season_id(''Chargers'', ''Reg Fall'')')$c$),
  '3rd–4th Navy=moved,<deleted>=taken_off/0/0',
  '[Key Entity, R4, FR-008] an emptied team can be deleted; its ended spot stays as history with team_id null (the audit entries keep the name)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); $$ || tests.set_team_sql('Chargers', tests.rid('C1'), tests.tm('White')) || '; ' || tests.set_team_sql('Chargers', tests.rid('C1'), null) || $$;
                     select app.delete_team(tests.org_id('Chargers'), tests.tm('White'), tests.team_version('Chargers', 'Reg Fall', '3rd–4th White'))$$,
                   $c$tests.q('select count(*) from audit.entry where action = ''registration.team_moved'' and after ->> ''teamName'' = ''3rd–4th White''')$c$), '1',
  '[Principle IV, R4] the entry that put the child on the deleted team still names it');
select is(tests.rb('', $c$tests.spot_mismatches()::text$c$), '0', 'control: after all the rolled-back blocks above the world is exactly as seeded (no leak)');

select * from finish();
rollback;
