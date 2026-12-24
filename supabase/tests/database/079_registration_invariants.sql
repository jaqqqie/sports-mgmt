-- 079_registration_invariants.sql  (009 T010, tests-first; FR-002, FR-008, FR-018, Principle IV, research R2, R9, R11; data-model §2.3-§2.5, §3.6)
-- What the two new tables guarantee on their own, whoever writes: CHECKs, the transition trigger, immutable columns, one active registration per
-- child and season (index), the FK set-null, the version bumps, no DML for any app role. Control writes are owner DML inside tests.rb blocks
-- (helpers-009.sql): rolled back, so nothing leaks into a later check. World: seed_world + seed_office + seed_leagues + seed_registrations.
-- Rows after seeding (helpers-009.sql): Chargers R1 C1 withdrawn, R2 C1 active (3rd–4th), R3 C2 active (none), R4 C3 removed, R5 C3 active (5th);
-- Wimberley R6 C1 active; Mustangs R7 C3 active. Windows: Chargers, Mustangs, Wimberley (Rams never opened).
begin;
select plan(146);

select tests.seed_all_009();

-- Builders for control writes (strings, run by tests.rb). Rams' 'Reg Fall' has no window and no registration: free ground for inserts.
create function tests.i079(p_status text default 'active', p_grade text default '4', p_wording text default 'registration.sharing.v1',
                           p_ended text default 'auto', p_version int default 1, p_child text default 'C3', p_id uuid default gen_random_uuid()) returns text
language sql as $f$
  select format($q$insert into app.season_registration (id, organization_id, season_id, child_id, grade, status, registered_by_adult_id, registered_at,
                     sharing_wording_version, ended_by_adult_id, ended_at, updated_by_adult_id, version)
                   values (%L, tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), tests.child_id(%L), %L::app.school_grade, %L::app.registration_status,
                           tests.uid('dana'), now(), %L,
                           %s, %s, tests.uid('dana'), %s)$q$,
    p_id, p_child, p_grade, p_status, p_wording,
    case when (p_ended = 'auto' and p_status <> 'active') or p_ended = 'yes' then 'tests.uid(''hal'')' else 'null' end,
    case when (p_ended = 'auto' and p_status <> 'active') or p_ended = 'yes' then 'now()' else 'null' end,
    p_version)
$f$;
create function tests.iw079(p_code text default null, p_status text default 'open', p_close text default 'null', p_closed_at text default 'auto',
                            p_reason text default 'auto', p_version int default 1) returns text
language sql as $f$
  select format($q$insert into app.registration_window (season_id, organization_id, code, status, close_date, opened_by_adult_id, opened_at,
                     closed_by_adult_id, closed_at, closed_reason, updated_by_adult_id, version)
                   values (tests.season_id('Rams', 'Reg Fall'), tests.org_id('Rams'), %L, %L::app.registration_window_status, %s, tests.uid('ida'), now(),
                           %s, %s, %s, tests.uid('ida'), %s)$q$,
    coalesce(p_code, tests.code('rams-new')), p_status, p_close,
    case when p_status = 'closed' then 'tests.uid(''ida'')' else 'null' end,
    case when (p_closed_at = 'auto' and p_status = 'closed') or p_closed_at = 'now' then 'now()' else 'null' end,
    case when (p_reason = 'auto' and p_status = 'closed') then '''admin''' when p_reason in ('auto', 'null') then 'null' else quote_literal(p_reason) end,
    p_version)
$f$;

select is(tests.q($$select count(*) from app.season_registration$$) || '/' || tests.q($$select count(*) from app.registration_window$$), '7/3',
  'premise: the 009 world exists (7 registrations: 5 in Chargers incl. one withdrawn and one removed, 1 Wimberley, 1 Mustangs; 3 windows), so the checks below are not vacuous');
select is(tests.q($$select string_agg(status::text, ',' order by status::text) from (select status from app.season_registration where season_id = tests.season_id('Chargers', 'Reg Fall')) t$$),
  'active,active,active,removed,withdrawn', '[FR-018] premise: Chargers holds 3 active rows, one withdrawn and one removed (ended rows stay as rows)');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Types, columns, indexes (data-model §2.1, §2.3, §2.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = 'app.school_grade'::regtype$$),
  'pre_k,k,1,2,3,4,5,6,7,8,9,10,11,12,not_in_school', '[data-model §2.1] app.school_grade: 15 labels in this order (the order contracts SCHOOL_GRADES pins)');
select is(tests.q($$select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = 'app.registration_status'::regtype$$),
  'active,withdrawn,removed', '[data-model §2.1] app.registration_status');
select is(tests.q($$select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = 'app.registration_window_status'::regtype$$),
  'open,closed', '[data-model §2.1] app.registration_window_status');
select is(tests.q($$select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'app.season_registration'::regclass and attnum > 0 and not attisdropped$$),
  'id,organization_id,season_id,division_id,child_id,grade,status,registered_by_adult_id,registered_at,sharing_wording_version,ended_by_adult_id,ended_at,updated_by_adult_id,updated_at,version,team_id',
  '[FR-012, Principle II, data-model §2.4, 010 §2.4] season_registration holds exactly these columns (010 appends team_id): no birth date, no guardian contact, no copy of a name');
select is(tests.q($$select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'app.registration_window'::regclass and attnum > 0 and not attisdropped$$),
  'season_id,organization_id,code,status,close_date,opened_by_adult_id,opened_at,closed_by_adult_id,closed_at,closed_reason,created_at,updated_by_adult_id,updated_at,version',
  '[data-model §2.3] registration_window columns');
select is(tests.qrows($$select indexname from pg_indexes where schemaname = 'app' and tablename = 'season_registration' and indexname like 'season_registration%'$$),
  tests.srt('season_registration_one_active', 'season_registration_active_by_season', 'season_registration_active_by_child', 'season_registration_by_org', 'season_registration_pkey',
            'season_registration_by_team', 'season_registration_id_season_org_key'),
  '[data-model §2.4, 010 §2.3, §2.4] the five named indexes, the primary key and 010''s season_registration_by_team and unique key (id, season_id, organization_id)');
select ok((select indexdef ~ 'UNIQUE.*\(child_id, season_id\).*status = ''active''' from pg_indexes where indexname = 'season_registration_one_active'),
  '[FR-008, research R9] season_registration_one_active is unique on (child_id, season_id) where status = active');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Window CHECKs (data-model §2.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.err(tests.iw079())'), 'none', 'control: a valid open window inserts (so the refusals below are about their one change)');
select is(tests.rb('', 'tests.err(tests.iw079(p_code => ''short''))'), '23514', '[data-model §2.3] a 5-character code is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_code => repeat(''a'', 23)))'), '23514', '[data-model §2.3] a 23-character code is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_code => repeat(''a'', 21) || ''+''))'), '23514', '[data-model §2.3] a code with a character outside A-Za-z0-9_- is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_code => tests.reg_code(''Chargers'', ''Reg Fall'')))'), '23505', '[research R4] a code is unique across windows');
select is(tests.rb('', 'tests.err(tests.iw079(p_close => ''date ''''1999-12-31''''''))'), '23514', '[data-model §2.3] a close date before 2000-01-01 is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_close => ''date ''''2100-01-01''''''))'), '23514', '[data-model §2.3] a close date after 2099-12-31 is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_status => ''closed'', p_closed_at => ''null''))'), '23514', '[data-model §2.3] closed without closed_at is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_status => ''open'', p_closed_at => ''now''))'), '23514', '[data-model §2.3] open with closed_at is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_status => ''closed'', p_reason => ''null''))'), '23514', '[data-model §2.3] closed without a closed_reason is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_status => ''open'', p_reason => ''admin''))'), '23514', '[data-model §2.3] open with a closed_reason is refused');
select is(tests.rb('', 'tests.err(tests.iw079(p_status => ''closed'', p_reason => ''season_ended''))'), '23514', '[data-model §2.3] closed_reason is admin or season_archived only (the other reasons are computed, never stored)');
select is(tests.rb('', 'tests.err(tests.iw079(p_status => ''closed'', p_reason => ''season_archived''))'), 'none', '[data-model §2.3] ... season_archived is stored');
select is(tests.rb('', 'tests.err(tests.iw079(p_version => 0))'), '23514', '[ADR 0014] version >= 1');
select is(tests.rb('', $c$tests.err($e$update app.registration_window set season_id = tests.season_id('Chargers', 'Reg Fall') where season_id = tests.season_id('Mustangs', 'Reg Fall')$e$)$c$), '23505',
  'control: a second window for one season is refused (season_id is the primary key)');
select is(tests.rb('', $c$tests.err($e$update app.registration_window set organization_id = tests.org_id('Rams') where season_id = tests.season_id('Chargers', 'Reg Fall')$e$)$c$), '23503',
  '[data-model §2.3] the composite FK (season_id, organization_id) refuses a window whose org is not the season''s org');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Registration CHECKs and the one-active index (data-model §2.4, FR-008)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.err(tests.i079())'), 'none', 'control: a valid active registration inserts');
select is(tests.rb('', 'tests.err(tests.i079(p_wording => ''v1''))'), '23514', '[FR-007, Principle VII] a wording version that is not registration.sharing.vN is refused');
select is(tests.rb('', 'tests.err(tests.i079(p_wording => ''registration.sharing.v''))'), '23514', '[Principle VII] ... including one with no number');
select is(tests.rb('', 'tests.err(tests.i079(p_wording => ''registration.sharing.v12''))'), 'none', '[Principle VII] ... and v12 is a valid shape');
select is(tests.rb('', 'tests.err(tests.i079(p_status => ''active'', p_ended => ''yes''))'), '23514', '[data-model §2.4] an active registration with ended_by / ended_at is refused');
select is(tests.rb('', 'tests.err(tests.i079(p_status => ''withdrawn'', p_ended => ''no''))'), '23514', '[data-model §2.4] a withdrawn registration without ended_by / ended_at is refused');
select is(tests.rb('', 'tests.err(tests.i079(p_status => ''removed''))'), 'none', 'control: a removed row with its ended columns inserts');
select is(tests.rb('', 'tests.err(tests.i079(p_version => 0))'), '23514', '[ADR 0014] version >= 1');
select is(tests.rb('', 'tests.err(tests.i079(p_grade => ''13''))'), '22P02', '[FR-006] a grade outside the 15 labels is refused by the enum');
select is(tests.rb(tests.i079(), 'tests.err(tests.i079())'), '23505',
  '[FR-008, research R9] a second ACTIVE registration for the same child and season is refused by the index (the backstop under the child-row lock)');
select is(tests.rb(tests.i079(), 'tests.err(tests.i079(p_status => ''withdrawn''))'), 'none',
  '[FR-018] ... but an ended row beside the active one is fine');
select is(tests.rb(tests.i079(p_status => 'withdrawn'), 'tests.err(tests.i079())'), 'none', '[FR-018] after a withdrawal a new active row for the same child and season is allowed');
select is(tests.rb(tests.i079(p_status => 'removed'), 'tests.err(tests.i079(p_status => ''removed''))'), 'none', '[FR-018] any number of ended rows pile up');
select is(tests.rb('', 'tests.err(tests.i079(p_child => ''C2''))'), 'none', 'control: another child in the same season is its own row (the index is per child)');
select is(tests.rb('', $c$tests.err($e$insert into app.season_registration (id, organization_id, season_id, child_id, grade, registered_by_adult_id, sharing_wording_version, updated_by_adult_id)
     values (gen_random_uuid(), tests.org_id('Chargers'), tests.season_id('Rams', 'Reg Fall'), tests.child_id('C3'), '4', tests.uid('dana'), 'registration.sharing.v1', tests.uid('dana'))$e$)$c$),
  '23503', '[data-model §2.4] the composite FK refuses a registration whose org is not the season''s org');
select is(tests.rb('', $c$tests.err($e$insert into app.season_registration (id, organization_id, season_id, division_id, child_id, grade, registered_by_adult_id, sharing_wording_version, updated_by_adult_id)
     values (gen_random_uuid(), tests.org_id('Rams'), tests.season_id('Rams', 'Reg Fall'), tests.division_id('Chargers', 'Reg Fall', '5th'), tests.child_id('C3'), '4', tests.uid('dana'), 'registration.sharing.v1', tests.uid('dana'))$e$)$c$),
  '23503', '[FR-014, data-model §2.4] a division of another season (and org) is refused by the composite FK');

-- ---------------------------------------------------------------------------------------------------------
-- 4. The transition trigger (data-model §2.5): immutable columns SM009, ended rows SM023, status moves
-- ---------------------------------------------------------------------------------------------------------
create function tests.u079(p_set text, p_row text default 'R2') returns text language sql as $f$
  select format('update app.season_registration set %s where id = %s', p_set,
    case p_row when 'R2' then 'tests.registration_id(''C1'', ''Chargers'', ''Reg Fall'')'
               when 'R1' then 'tests.registration_id(''C1'', ''Chargers'', ''Reg Fall'', ''withdrawn'')'
               when 'R4' then 'tests.registration_id(''C3'', ''Chargers'', ''Reg Fall'', ''removed'')' end)
$f$;
select is(tests.rb('', 'tests.err(tests.u079($$grade = ''5''$$))'), 'SM009', '[data-model §2.5] the grade never changes (changing it means withdrawing and registering again)');
select is(tests.rb('', 'tests.err(tests.u079($$child_id = tests.child_id(''C2'')$$))'), 'SM009', '[data-model §2.5] child_id never changes');
select is(tests.rb('', 'tests.err(tests.u079($$season_id = tests.season_id(''Chargers'', ''Fall 2027'')$$))'), 'SM009', '[data-model §2.5] season_id never changes');
select is(tests.rb('', 'tests.err(tests.u079($$organization_id = tests.org_id(''Mustangs'')$$))'), 'SM009', '[data-model §2.5] organization_id never changes');
select is(tests.rb('', 'tests.err(tests.u079($$registered_by_adult_id = tests.uid(''bob'')$$))'), 'SM009', '[Principle VII] who registered never changes');
select is(tests.rb('', 'tests.err(tests.u079($$registered_at = registered_at - interval ''1 day''$$))'), 'SM009', '[Principle VII] when it was registered never changes');
select is(tests.rb('', 'tests.err(tests.u079($$sharing_wording_version = ''registration.sharing.v9''$$))'), 'SM009', '[Principle VII] the wording version never changes');
select is(tests.rb('', 'tests.err(tests.u079($$status = ''withdrawn'', ended_by_adult_id = tests.uid(''bob''), ended_at = now()$$))'), 'none', 'control: active -> withdrawn with its ended columns is the allowed move');
select is(tests.rb('', 'tests.err(tests.u079($$status = ''removed'', ended_by_adult_id = tests.uid(''hal''), ended_at = now()$$))'), 'none', 'control: active -> removed likewise');
select is(tests.rb('', 'tests.err(tests.u079($$status = ''withdrawn''$$))'), '23514', '[data-model §2.4] ... without ended_by / ended_at the CHECK refuses it');
select is(tests.rb('', 'tests.err(tests.u079($$status = ''active''$$, ''R1''))'), 'SM023', '[data-model §2.5] a withdrawn registration never changes: back to active is refused');
select is(tests.rb('', 'tests.err(tests.u079($$status = ''active'', ended_by_adult_id = null, ended_at = null$$, ''R4''))'), 'SM023', '[data-model §2.5] ... nor a removed one');
select is(tests.rb('', 'tests.err(tests.u079($$status = ''removed''$$, ''R1''))'), 'SM023', '[data-model §2.5] withdrawn -> removed is refused too (an ended row never changes)');
select is(tests.rb('', 'tests.err(tests.u079($$updated_by_adult_id = tests.uid(''hal'')$$, ''R1''))'), 'SM023', '[data-model §2.5] not even updated_by changes on an ended row');
select is(tests.rb('', 'tests.err(tests.u079($$division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''3rd–4th'')$$, ''R4''))'), 'SM023', '[data-model §2.5] an ended row cannot be moved to a division');
select is(tests.rb('', 'tests.err(tests.u079($$division_id = tests.division_id(''Chargers'', ''Reg Fall'', ''5th'')$$))'), 'none', '[US2-AS5] an active row may change division (within its season: the composite FK)');
select is(tests.rb('', 'tests.err(tests.u079($$division_id = null$$))'), 'none', 'control: an active row may go back to no division');
select is(tests.rb('', 'tests.err(tests.u079($$division_id = tests.division_id(''Mustangs'', ''Reg Fall'', ''8U'')$$))'), '23503', '[FR-014] ... but never into another season''s division');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Version bumps (research R2: bump_version's else-branch would read team columns)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', 'tests.q($$select tests.registration_version(''C1'', ''Chargers'', ''Reg Fall'')$$)'), '1', 'premise: a registration made by the command is version 1');
select is(tests.rb(tests.u079($$division_id = tests.division_id('Chargers', 'Reg Fall', '5th')$$), 'tests.q($$select tests.registration_version(''C1'', ''Chargers'', ''Reg Fall'')$$)'), '2',
  '[ADR 0014, R2] a division change bumps the registration''s version (and does not fail on a team column)');
select is(tests.rb(tests.u079($$status = 'withdrawn', ended_by_adult_id = tests.uid('bob'), ended_at = now()$$), 'tests.q($$select tests.registration_version(''C1'', ''Chargers'', ''Reg Fall'', ''withdrawn'')$$)'), '2',
  '[ADR 0014] a status change bumps it');
select is(tests.rb(tests.u079($$updated_by_adult_id = tests.uid('hal')$$), 'tests.q($$select tests.registration_version(''C1'', ''Chargers'', ''Reg Fall'')$$)'), '1',
  '[R2] an update that changes neither the division nor the status leaves the version alone');
select is(tests.rb($$update app.registration_window set close_date = close_date + 1 where season_id = tests.season_id('Chargers', 'Reg Fall')$$, 'tests.window_version(''Chargers'', ''Reg Fall'')::text'), '2',
  '[ADR 0014] a window''s close date change bumps its version');
select is(tests.rb($$update app.registration_window set status = 'closed', closed_by_adult_id = tests.uid('hal'), closed_at = now(), closed_reason = 'admin' where season_id = tests.season_id('Chargers', 'Reg Fall')$$, 'tests.window_version(''Chargers'', ''Reg Fall'')::text'), '2',
  '[ADR 0014] a window''s status change bumps it');
select is(tests.rb($$update app.registration_window set updated_by_adult_id = tests.uid('ida') where season_id = tests.season_id('Chargers', 'Reg Fall')$$, 'tests.window_version(''Chargers'', ''Reg Fall'')::text'), '1',
  '[R2] a window update that changes neither status nor close date leaves the version alone');
select is(tests.q($$select tests.window_version('Chargers', 'Reg Fall') || '/' || tests.window_version('Mustangs', 'Reg Fall')$$), '1/1',
  'control: the rolled-back blocks left the seeded windows at version 1 (no control write leaked)');
select is(tests.q($$select count(*) from app.season_registration$$) || '/' || tests.q($$select count(*) from app.registration_window$$), '7/3',
  'control: ... and the row counts are the seed''s');

-- ---------------------------------------------------------------------------------------------------------
-- 6. The FK's set-null action (data-model §2.4: "division_id may change ... to null by the FK's set-null action")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.authenticate_as_adult('hal');
                    select app.add_division(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.uid('d079'), 'Temp 079', 'grade', 9, 10, null);
                    select tests.become_owner();
                    insert into app.season_registration (id, organization_id, season_id, division_id, child_id, grade, status, registered_by_adult_id, sharing_wording_version,
                                                         ended_by_adult_id, ended_at, updated_by_adult_id)
                      values (tests.uid('r079'), tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.uid('d079'), tests.child_id('C2'), '9', 'withdrawn',
                              tests.uid('alice'), 'registration.sharing.v1', tests.uid('alice'), now(), tests.uid('alice'));
                    delete from app.division where id = tests.uid('d079')$$,
  $c$tests.q($e$select (division_id is null)::text || '/' || status::text from app.season_registration where id = tests.uid('r079')$e$)$c$),
  'true/withdrawn', '[R11] deleting a division sets the division of an ENDED registration to null (the row stays, history never blocks a removal), without tripping the transition trigger');
select is(tests.rb($$select tests.authenticate_as_adult('hal');
                    select app.add_division(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.uid('d079'), 'Temp 079', 'grade', 9, 10, null);
                    select tests.become_owner();
                    update app.season_registration set division_id = tests.uid('d079') where id = tests.registration_id('C2', 'Chargers', 'Reg Fall');
                    delete from app.division where id = tests.uid('d079')$$,
  $c$tests.q($e$select (division_id is null)::text || '/' || status::text from app.season_registration where id = tests.registration_id('C2', 'Chargers', 'Reg Fall')$e$)$c$),
  'true/active', '[R11] ... and of an active one (the command refuses first, SM039; this is the table-level backstop)');

-- ---------------------------------------------------------------------------------------------------------
-- 7. A season with registrations is never cascaded away (research R11: on delete restrict) ; the window follows its season
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.err($e$delete from app.season where id = tests.season_id('Chargers', 'Reg Fall')$e$)$c$), '23503',
  '[R11, Plan gate Q5] a season with registrations cannot be deleted at table level: season_registration references it on delete restrict');
select is(tests.q($$select string_agg(c.confdeltype::text || ':' || c.confrelid::regclass::text, ',' order by c.conname) from pg_constraint c
                    where c.conrelid = 'app.season_registration'::regclass and c.contype = 'f' and c.confrelid = 'app.child'::regclass$$), 'r:app.child',
  '[data-model §2.4] child_id references app.child on delete RESTRICT (a child with a registration cannot be deleted)');
select is(tests.rb($$delete from app.season_registration where season_id = tests.season_id('Mustangs', 'Reg Fall');
                     delete from app.division where season_id = tests.season_id('Mustangs', 'Reg Fall');
                     delete from app.season where id = tests.season_id('Mustangs', 'Reg Fall')$$,
  $c$tests.q($e$select count(*) from app.registration_window where season_id = tests.season_id('Mustangs', 'Reg Fall')$e$)$c$), '0',
  '[data-model §2.3] a window goes with its season (on delete cascade) once the season is deletable');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Nobody writes the tables directly; the audit-required triggers exist (data-model §2.5, §2.6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.matrix_check(p, t, o, '42501'), '42501', format('[data-model §2.6] %s cannot %s %s directly', p, o, t))
  from unnest(array['alice', 'hal', 'dana', 'pia', 'carla', 'priya', 'tom', 'anon', 'service_role', 'sm_operator', 'api_service']) p
  cross join unnest(array['app.registration_window', 'app.season_registration']) t
  cross join unnest(array['INSERT', 'UPDATE', 'DELETE']) o
 order by p, t, o;
select is(tests.qrows($$select tgname from pg_trigger where tgrelid in ('app.season_registration'::regclass, 'app.registration_window'::regclass) and not tgisinternal$$),
  tests.srt('registration_window_bump_version', 'season_registration_bump_version', 'season_registration_enforce_transition',
            'registration_window_require_audit', 'season_registration_require_audit', 'season_registration_sync_team_spot', 'registration_window_enforce_approved'),
  '[data-model §2.5, 010 §2.6, 051] the seven triggers (051 adds registration_window_enforce_approved), and no others');
select is(tests.q($$select tgdeferrable::text || '/' || tginitdeferred::text from pg_trigger where tgname = 'season_registration_require_audit'$$), 'true/true',
  '[Principle IV, data-model §2.5] the audit-required trigger is deferrable, initially deferred');
select is(tests.q($$select count(*) from pg_trigger where tgname in ('registration_window_require_audit', 'season_registration_require_audit') and tgdeferrable and tginitdeferred$$), '2',
  '[Principle IV] ... on both tables');
select ok((select relrowsecurity from pg_class where oid = 'app.season_registration'::regclass) and (select relrowsecurity from pg_class where oid = 'app.registration_window'::regclass),
  '[Principle I] row-level security is enabled on both tables');
select is(tests.q($$select has_table_privilege('authenticated', 'app.season_registration', 'SELECT')::text || '/' || has_table_privilege('authenticated', 'app.registration_window', 'SELECT')::text$$), 'true/true',
  '[data-model §2.6] authenticated has SELECT on both (and RLS decides rows)');
select is(tests.q($$select has_any_column_privilege('authenticated', 'app.season_registration', 'INSERT, UPDATE')::text || '/' || has_any_column_privilege('authenticated', 'app.registration_window', 'INSERT, UPDATE')::text || '/'
                    || has_table_privilege('authenticated', 'app.season_registration', 'DELETE')::text || '/' || has_table_privilege('authenticated', 'app.registration_window', 'DELETE')::text$$), 'false/false/false/false',
  '[data-model §2.6] no INSERT, UPDATE or DELETE grant to authenticated');
select is(tests.q($$select has_table_privilege('api_service', 'app.season_registration', 'SELECT')::text || '/' || has_table_privilege('api_service', 'app.registration_window', 'SELECT')::text$$), 'false/false',
  '[data-model §2.6] api_service gets nothing directly (it runs each request as authenticated)');

select * from finish();
rollback;
