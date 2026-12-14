-- 080_registration_isolation.sql  (009 T010, tests-first; FR-021, FR-022, FR-012, FR-009, SC-004, US2-AS7, Principle I, II, V)
-- The seed_registrations personas x both tables x 4 operations (own expectation rows, tests.matrix_check), then x the six reads, then the named
-- checks of data-model §8: hal and ida read every Chargers registration and no other org's; dana (Mustangs admin AND a guardian of C3)
-- reads Mustangs' and, as a guardian, C3's rows only; pia reads Wimberley's only; alice and bob read their children's rows; luis, kendra, priya, tom,
-- carla read nothing and get zero rows from every read; olga gets the link's public fields only and zero children; a hal session without a fresh
-- check reads 0 (MFA); a removed guardian (gus) reads nothing.
-- Table rows a persona reads, ANY status (the policies filter by org or child, not by status; the reads filter to active), from helpers-009.sql:
--   season_registration: Chargers R1 C1 withdrawn, R2 C1 active, R3 C2 active, R4 C3 removed, R5 C3 active; Wimberley R6 C1 active; Mustangs R7 C3 active.
--     hal 5 (R1-R5)   ida 5   dana 3 (R7 as Mustangs admin; R4, R5, R7 as C3's guardian: the union is R4, R5, R7)   pia 1 (R6)
--     alice 4 (C1: R1, R2, R6; C2: R3)   bob 3 (C1: R1, R2, R6)   everyone else 0.
--   registration_window: hal 1 (Chargers)  ida 1  dana 1 (Mustangs)  pia 1 (Wimberley)  everyone else 0 (guardians read no window).
-- Active rows (what the reads return): Chargers R2, R3, R5 = 3; Mustangs R7 = 1; Wimberley R6 = 1.
begin;
select plan(247);

select tests.seed_all_009();

select is(tests.q($$select count(*) from app.season_registration$$) || '/' || tests.q($$select count(*) from app.registration_window$$), '7/3',
  'premise: the 009 world exists (7 registrations, 3 windows), so the "reads nothing" checks below are not vacuous');

create temp table a080 as select count(*) as n from audit.entry where action like 'registration%';   -- the seed's registration entries, before any control

-- ---------------------------------------------------------------------------------------------------------
-- 1. The matrix rows for the two new relations (FR-021, SC-004), with this world's rows
-- ---------------------------------------------------------------------------------------------------------
select is(tests.matrix_check(s.persona, t.tbl, 'SELECT', t.expect), t.expect, format('[FR-021, SC-004] matrix: %s SELECT %s = %s', s.persona, t.tbl, t.expect))
  from (values
    ('hal', '5', '1'), ('ida', '5', '1'), ('dana', '3', '1'), ('pia', '1', '1'), ('alice', '4', '0'), ('bob', '3', '0'),
    ('gus', '0', '0'), ('olga', '0', '0'), ('nina', '0', '0'), ('evan', '0', '0'), ('fay', '0', '0'), ('alice_revoked', '0', '0'),
    ('hal_stale', '0', '0'), ('hal_nocheck', '0', '0'), ('jon', '0', '0'), ('kim', '0', '0'), ('lee', '0', '0'), ('mia', '0', '0'),
    ('luis', '0', '0'), ('kendra', '0', '0'), ('ray', '0', '0'), ('cody', '0', '0'), ('rex', '0', '0'),
    ('priya', '0', '0'), ('tom', '0', '0'), ('carla', '0', '0'), ('carla_stale', '0', '0'), ('otto', '0', '0'), ('glenn', '0', '0'),
    ('anon', '42501', '42501'), ('service_role', '42501', '42501'), ('sm_operator', '42501', '42501'), ('api_service', '42501', '42501')) s(persona, regs, win)
  cross join lateral (values ('app.season_registration', s.regs), ('app.registration_window', s.win)) t(tbl, expect)
 order by s.persona, t.tbl;

select is(tests.matrix_check(p, t, o, '42501'), '42501', format('[FR-021, SC-004] matrix: %s %s %s = 42501 (writes only through the command functions)', p, o, t))
  from unnest(array['hal', 'ida', 'dana', 'pia', 'alice', 'bob', 'gus', 'olga', 'luis', 'kendra', 'priya', 'tom', 'carla', 'hal_nocheck', 'anon', 'service_role', 'sm_operator', 'api_service']) p
  cross join unnest(array['app.season_registration', 'app.registration_window']) t
  cross join unnest(array['INSERT', 'UPDATE', 'DELETE']) o
 order by p, t, o;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Named checks across three orgs (two in HCYFL, one standalone) and a fourth that never opened (SC-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select distinct o.name from app.season_registration r join app.organization o on o.id = r.organization_id$$), 'Chargers',
  '[FR-021, SC-004] hal reads rows of the Chargers and of no other org (the join to organization is his own org only)');
select is(tests.q_as('hal', $$select count(*) from app.season_registration where organization_id <> tests.org_id('Chargers')$$)
          || '/' || tests.q_as('ida', $$select count(*) from app.season_registration where organization_id <> tests.org_id('Chargers')$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.registration_window where organization_id <> tests.org_id('Chargers')$$), '0/0/0',
  '[FR-021] hal and ida read no Mustangs, Wimberley or Rams row, and no other org''s window (ida administers Rams too, which never opened)');
select is(tests.qrows_as('dana', $$select organization_id::text || ':' || status::text from app.season_registration$$),
  tests.srt(tests.org_id('Chargers')::text || ':removed', tests.org_id('Chargers')::text || ':active', tests.org_id('Mustangs')::text || ':active'),
  '[FR-021, US2-AS7] dana reads Mustangs'' row (as its admin) and, as C3''s guardian, C3''s two Chargers rows (one removed, one active) and nothing else of the Chargers');
select is(tests.q_as('dana', $$select count(*) from app.season_registration where child_id <> tests.child_id('C3') and organization_id = tests.org_id('Chargers')$$), '0',
  '[FR-021] dana reads none of the Chargers'' other registrations (C1, C2)');
select is(tests.q_as('dana', $$select count(*) from app.registration_window where organization_id = tests.org_id('Chargers')$$), '0',
  '[FR-021, Principle V] dana, a guardian of C3, reads no Chargers window (the code is for registration readers only)');
select is(tests.qrows_as('pia', $$select organization_id from app.season_registration$$), tests.org_id('Wimberley')::text, '[FR-021] pia reads Wimberley''s one registration only');
select is(tests.q_as('pia', $$select count(*) from app.season_registration where child_id = tests.child_id('C1')$$), '1',
  '[FR-021] ... which is C1''s: a child registered in two orgs shows each org only its own row');
select is(tests.qrows_as('alice', $$select organization_id::text || ':' || child_id::text from app.season_registration where status = 'active'$$),
  tests.srt(tests.org_id('Chargers')::text || ':' || tests.child_id('C1')::text, tests.org_id('Wimberley')::text || ':' || tests.child_id('C1')::text,
            tests.org_id('Chargers')::text || ':' || tests.child_id('C2')::text),
  '[FR-021, SC-004] alice reads C1''s two active rows (Chargers, Wimberley) and C2''s one, in both orgs');
select is(tests.qrows_as('bob', $$select organization_id::text || ':' || child_id::text from app.season_registration where status = 'active'$$),
  tests.srt(tests.org_id('Chargers')::text || ':' || tests.child_id('C1')::text, tests.org_id('Wimberley')::text || ':' || tests.child_id('C1')::text),
  '[FR-021, Principle V] bob (guardian of C1 only) reads C1''s two active rows, not C2''s (split household)');
select is(tests.q_as('gus', $$select count(*) from app.season_registration$$), '0', '[Edge: a guardian who loses access] gus, removed from C1 before any registration, reads nothing');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$,
                   $c$tests.q_as('bob', 'select count(*) from app.season_registration')$c$), '0',
  '[Edge: a guardian who loses access, Principle V] bob removed from C1 afterwards: he reads none of C1''s registrations at once (the rows stay)');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$,
                   $c$tests.q('select count(*) from app.season_registration where child_id = tests.child_id(''C1'')')$c$), '3',
  '[Edge: a guardian who loses access] ... and the registrations themselves stay (R1, R2, R6)');
select is(tests.q_as('hal_nocheck', $$select count(*) from app.season_registration$$) || '/' || tests.q_as('hal_stale', $$select count(*) from app.season_registration$$)
          || '/' || tests.q_as('hal_nocheck', $$select count(*) from app.registration_window$$) || '/' || tests.q_as('hal_stale', $$select count(*) from app.registration_window$$), '0/0/0/0',
  '[Additional constraints: admin MFA] a hal session with no check, or a check 7 days old, reads 0 rows of both tables');
select is(tests.q_as('jon', $$select count(*) from app.season_registration$$) || '/' || tests.q_as('kim', $$select count(*) from app.season_registration$$), '0/0',
  '[FR-021] jon (a Mustangs admin with no factor yet) and kim (a removed Chargers admin) read nothing');
select is(tests.q_as('carla', $$select count(*) from app.season_registration$$) || '/' || tests.q_as('carla', $$select count(*) from app.registration_window$$), '0/0',
  '[FR-021] carla, a league admin of HCYFL (which holds Chargers and Mustangs), reads no registration and no window');
select is(tests.q_as('dana', $$select count(*) from app.registration_window where organization_id = tests.org_id('Mustangs')$$), '1',
  '[FR-021] ... while dana, a Mustangs admin, reads Mustangs'' window (so the league admin''s zero is not a seed gap)');
select is(tests.q_as('luis', $$select count(*) from app.season_registration$$) || '/' || tests.q_as('kendra', $$select count(*) from app.season_registration$$)
          || '/' || tests.q_as('luis', $$select count(*) from app.registration_window$$) || '/' || tests.q_as('kendra', $$select count(*) from app.registration_window$$), '0/0/0/0',
  '[FR-021, FR-010] the Chargers coaches read no registration and no window');
select is(tests.q_as('priya', $$select count(*) from app.season_registration$$) || '/' || tests.q_as('tom', $$select count(*) from app.season_registration$$)
          || '/' || tests.q_as('priya', $$select count(*) from app.registration_window$$) || '/' || tests.q_as('tom', $$select count(*) from app.registration_window$$), '0/0/0/0',
  '[FR-010, Assumptions] the registrar (priya) and the treasurer (tom) of the Chargers read nothing: they hold season_setup.read only (and tom has a fresh check)');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The org-side reads (data-model §3.5): zero rows unless registrations.read, active rows of that org only
-- ---------------------------------------------------------------------------------------------------------
create function tests.rd080(p_who text, p_org text, p_what text) returns text language sql as $f$
  select tests.q_as(p_who, case p_what
    when 'rows' then format('select count(*) from app.season_registration_rows(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''))', p_org, p_org)
    when 'R2' then format('select count(*) from app.registration_for_org(tests.org_id(%L), tests.registration_id(''C1'', ''Chargers'', ''Reg Fall''))', p_org)
    when 'R2g' then format('select count(*) from app.registration_guardians_for_org(tests.org_id(%L), tests.registration_id(''C1'', ''Chargers'', ''Reg Fall''))', p_org)
    when 'R3g' then format('select count(*) from app.registration_guardians_for_org(tests.org_id(%L), tests.registration_id(''C2'', ''Chargers'', ''Reg Fall''))', p_org)
    when 'R1' then format('select count(*) from app.registration_for_org(tests.org_id(%L), tests.registration_id(''C1'', ''Chargers'', ''Reg Fall'', ''withdrawn''))', p_org)
    when 'R4' then format('select count(*) from app.registration_for_org(tests.org_id(%L), tests.registration_id(''C3'', ''Chargers'', ''Reg Fall'', ''removed''))', p_org)
    when 'R4g' then format('select count(*) from app.registration_guardians_for_org(tests.org_id(%L), tests.registration_id(''C3'', ''Chargers'', ''Reg Fall'', ''removed''))', p_org)
    when 'R7' then format('select count(*) from app.registration_for_org(tests.org_id(%L), tests.registration_id(''C3'', ''Mustangs'', ''Reg Fall''))', p_org)
    when 'R6' then format('select count(*) from app.registration_for_org(tests.org_id(%L), tests.registration_id(''C1'', ''Wimberley'', ''Reg Fall''))', p_org)
  end)
$f$;
select is(tests.rd080('hal', 'Chargers', 'rows') || '/' || tests.rd080('ida', 'Chargers', 'rows'), '3/3',
  '[FR-013, SC-004] hal and ida read the three ACTIVE Chargers registrations through season_registration_rows (not the withdrawn or the removed)');
select is(tests.rd080('hal', 'Chargers', 'R2') || '/' || tests.rd080('hal', 'Chargers', 'R2g') || '/' || tests.rd080('hal', 'Chargers', 'R3g'), '1/2/1',
  '[FR-012, US2-AS3] hal reads one registration, C1''s two current guardians (alice, bob), and C2''s one (alice)');
select is(tests.rd080('hal', 'Chargers', 'R1') || '/' || tests.rd080('hal', 'Chargers', 'R4') || '/' || tests.rd080('hal', 'Chargers', 'R4g'), '0/0/0',
  '[R4 risk, FR-018] ended registrations give the org nothing: the withdrawn and the removed row, and their guardians, are zero rows');
select is(tests.rd080('dana', 'Mustangs', 'rows') || '/' || tests.rd080('dana', 'Mustangs', 'R7') || '/' || tests.rd080('pia', 'Wimberley', 'rows') || '/' || tests.rd080('pia', 'Wimberley', 'R6'), '1/1/1/1',
  '[FR-013] dana reads Mustangs'' one, pia Wimberley''s one: each org reads its own');
select is(tests.rd080('hal', 'Mustangs', 'rows') || '/' || tests.rd080('hal', 'Wimberley', 'rows') || '/' || tests.rd080('hal', 'Rams', 'rows') || '/' || tests.rd080('hal', 'Mustangs', 'R7') || '/' || tests.rd080('hal', 'Wimberley', 'R6'), '0/0/0/0/0',
  '[FR-021, SC-004] hal asking for another org (the Mustangs, Wimberley, Rams) gets zero rows from every read');
select is(tests.rd080('dana', 'Chargers', 'rows') || '/' || tests.rd080('dana', 'Chargers', 'R2') || '/' || tests.rd080('dana', 'Chargers', 'R2g') || '/' || tests.rd080('pia', 'Chargers', 'rows') || '/' || tests.rd080('pia', 'Chargers', 'R2g'), '0/0/0/0/0',
  '[FR-021, US2-AS7] dana (a Mustangs admin, and C3''s guardian) and pia (Wimberley) ask the Chargers'' reads: zero rows');
select is(tests.rd080('hal', 'Wimberley', 'R2') || '/' || tests.rd080('hal', 'Chargers', 'R7') || '/' || tests.rd080('hal', 'Chargers', 'R6'), '0/0/0',
  '[FR-021] hal''s own org with another org''s registration id: zero rows (the org filter is on the registration, not just on the caller)');
select is(tests.rd080('alice', 'Chargers', 'rows') || '/' || tests.rd080('bob', 'Chargers', 'R2') || '/' || tests.rd080('alice', 'Chargers', 'R2g'), '0/0/0',
  '[FR-009, Principle V] alice and bob, guardians of C1, read nothing through the org reads (not even their own child''s registration)');
select is(tests.rd080('luis', 'Chargers', 'rows') || '/' || tests.rd080('kendra', 'Chargers', 'rows') || '/' || tests.rd080('luis', 'Chargers', 'R2') || '/' || tests.rd080('kendra', 'Chargers', 'R2g'), '0/0/0/0',
  '[FR-021] the coaches get zero rows from every org read for the Chargers');
select is(tests.rd080('priya', 'Chargers', 'rows') || '/' || tests.rd080('tom', 'Chargers', 'rows') || '/' || tests.rd080('priya', 'Mustangs', 'rows') || '/' || tests.rd080('tom', 'Mustangs', 'R7') || '/' || tests.rd080('tom', 'Chargers', 'R2g'), '0/0/0/0/0',
  '[FR-010] the registrar and the treasurer get zero rows from every org read, in every org they serve');
select is(tests.rd080('carla', 'Chargers', 'rows') || '/' || tests.rd080('carla', 'Mustangs', 'rows') || '/' || tests.rd080('carla', 'Chargers', 'R2'), '0/0/0',
  '[FR-021] the league admin gets zero rows for the Chargers and the Mustangs (both members of her league)');
select is(tests.rd080('hal_nocheck', 'Chargers', 'rows') || '/' || tests.rd080('hal_stale', 'Chargers', 'rows') || '/' || tests.rd080('hal_nocheck', 'Chargers', 'R2g') || '/' || tests.rd080('hal_stale', 'Chargers', 'R2'), '0/0/0/0',
  '[MFA] a hal session without a fresh check gets zero rows from the reads, as it reads 0 table rows');
select is(tests.rd080('gus', 'Chargers', 'rows') || '/' || tests.rd080('olga', 'Chargers', 'rows') || '/' || tests.rd080('nina', 'Chargers', 'rows'), '0/0/0', '[FR-021] gus, olga and nina (no profile) get zero rows');
select is(tests.err_as('anon', $$select * from app.season_registration_rows(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))$$) || '/'
          || tests.err_as('anon', $$select * from app.registration_link(tests.reg_code('Chargers', 'Reg Fall'))$$) || '/'
          || tests.err_as('api_service', $$select * from app.registration_link(tests.reg_code('Chargers', 'Reg Fall'))$$), '42501/42501/42501',
  '[Principle I] anon and api_service cannot execute the reads (api_service runs each request as authenticated)');

-- FR-012: the org reads return exactly the columns of data-model §3.5, for every registration
select is(tests.q_as('hal', $$select string_agg(distinct k, ',' order by k) from app.season_registration_rows(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) t, jsonb_object_keys(to_jsonb(t)) k$$),
  'child_first_name,child_last_name,date_of_birth,division_id,grade,guardian_names,registered_at,registration_id',
  '[FR-012, SC-004] 0 fields beyond FR-012 in the list read, for every registration: no phone, no email, no preferred name, no relationship, no other child');
select is(tests.q_as('hal', $$select string_agg(distinct k, ',' order by k) from app.registration_for_org(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall')) t, jsonb_object_keys(to_jsonb(t)) k$$),
  'child_first_name,child_last_name,date_of_birth,division_id,grade,registered_at,registered_by_is_me,registered_by_name,registration_id,season_id,updated_at,updated_by_is_me,updated_by_name,version',
  '[FR-012] ... and in the one-registration read');
select is(tests.q_as('hal', $$select string_agg(distinct k, ',' order by k) from app.registration_guardians_for_org(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall')) t, jsonb_object_keys(to_jsonb(t)) k$$),
  'email,first_name,is_registrant,last_name,phone_e164', '[FR-012] ... and in the guardians read: name, phone, email, who registered, nothing else');
select is(tests.qrows_as('hal', $$select first_name || ' ' || last_name || ':' || phone_e164 || ':' || is_registrant::text from app.registration_guardians_for_org(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall'))$$),
  tests.srt('Alice Adams:+14155550101:true', 'Bob Brown:+14155550102:false'),
  '[FR-012, US2-AS3] C1''s registration shows both current guardians with their phone, and marks alice as the one who registered');
select is(tests.qrows_as('hal', $$select guardian_names::text from app.season_registration_rows(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where child_first_name = 'C1'$$),
  '{"Alice Adams","Bob Brown"}', '[FR-012] the list names the current guardians, in guardianship order (alice started first)');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$,
                   $c$tests.qrows_as('hal', 'select guardian_names::text from app.season_registration_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where child_first_name = ''C1''')$c$),
  '{"Alice Adams"}', '[Edge: A child''s details change after registering] a guardian removed after registering disappears from what the org sees');

-- ---------------------------------------------------------------------------------------------------------
-- 4. The guardian-side reads (data-model §3.5): own children only; the link page reveals nothing else (FR-005, FR-022)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('alice', $$select first_name from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$), tests.srt('C1', 'C2'),
  '[FR-005] alice''s link page lists her two children, both of them');
select is(tests.qrows_as('bob', $$select first_name from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$), 'C1',
  '[FR-005, Principle V] bob''s lists C1 only (he is not a guardian of the sibling C2)');
select is(tests.qrows_as('alice', $$select first_name || ':' || coalesce(division_name, 'NEEDS') from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$),
  tests.srt('C1:3rd–4th', 'C2:NEEDS'), '[US1-AS9, FR-005] "Already registered · 3rd–4th" for C1 and "Needs a division" for C2 (the active rows only)');
select is(tests.qrows_as('dana', $$select first_name || ':' || coalesce(division_name, 'NEEDS') from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$), 'C3:5th',
  '[FR-005, FR-009] dana, an admin of another org, sees her own child C3 on the Chargers'' link page as any parent does (the removed row is not shown, the new one is)');
select is(tests.q_as('olga', $$select count(*) from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$) || '/'
          || tests.q_as('gus', $$select count(*) from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$) || '/'
          || tests.q_as('hal', $$select count(*) from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$), '0/0/0',
  '[FR-005, FR-009] olga (no children), gus (removed) and hal (the org''s admin, no children) see no children: admin rights give no extra view');
select is(tests.q_as('olga', $$select state || '/' || org_name || '/' || season_name from app.registration_link(tests.reg_code('Chargers', 'Reg Fall'))$$), 'open/Chargers/Reg Fall',
  '[FR-022, FR-004] olga, a signed-in outsider with the link, sees the season page');
select is(tests.q_as('olga', $$select string_agg(distinct k, ',' order by k) from app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) t, jsonb_object_keys(to_jsonb(t)) k$$),
  'age_as_of,card_payments,close_date,divisions,end_date,fee_cents,org_name,season_id,season_name,sport,start_date,state',
  '[FR-022] ... and exactly the public columns (013 adds fee_cents and card_payments, null unless the link is open): no count, no registration, no person');
select is(tests.q_as('olga', $$select count(*) from app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) t where t::text ~* '\m(C1|C2|C3|Alpha|Beta|Adams|Brown|Davis)\M|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}.*registered'$$), '0',
  '[FR-022] the link row mentions no child or guardian name');
select is(tests.qrows_as('alice', $$select season_name || ':' || org_name || ':' || coalesce(division_name, 'NEEDS') from app.my_child_registrations(tests.child_id('C1'))$$),
  tests.srt('Reg Fall:Chargers:3rd–4th', 'Reg Fall:Wimberley:3rd–4th'), '[FR-016] alice''s Seasons card for C1: the two active registrations (the withdrawn one is not shown, FR-018)');
select is(tests.q_as('alice', $$select count(*) from app.my_child_registrations(tests.child_id('C2'))$$) || '/' || tests.q_as('bob', $$select count(*) from app.my_child_registrations(tests.child_id('C1'))$$)
          || '/' || tests.q_as('bob', $$select count(*) from app.my_child_registrations(tests.child_id('C2'))$$) || '/' || tests.q_as('dana', $$select count(*) from app.my_child_registrations(tests.child_id('C3'))$$), '1/2/0/2',
  '[FR-016, Principle V] C2: alice 1; C1: bob 2; C2 for bob (not his child) 0; C3: dana 2 (Chargers, Mustangs)');
select is(tests.q_as('gus', $$select count(*) from app.my_child_registrations(tests.child_id('C1'))$$) || '/' || tests.q_as('olga', $$select count(*) from app.my_child_registrations(tests.child_id('C1'))$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.my_child_registrations(tests.child_id('C1'))$$) || '/' || tests.q_as('dana', $$select count(*) from app.my_child_registrations(tests.child_id('C1'))$$), '0/0/0/0',
  '[FR-021, FR-009] gus (removed), olga, hal (the org admin) and dana (another family''s parent) read none of C1''s registrations');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Commands across tenants and roles (the refusals do not reveal; data-model §3.2-§3.4)
-- ---------------------------------------------------------------------------------------------------------
create function tests.cmd080(p_who text, p_what text) returns text language sql as $f$
  select tests.err_as(p_who, case p_what
    when 'open-Chargers' then $$select app.open_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1, null, tests.code('x'))$$
    when 'close-Chargers' then $$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1)$$
    when 'date-Chargers' then $$select app.set_registration_close_date(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), 1, null)$$
    when 'close-Rams-season-as-Chargers' then $$select app.close_registration(tests.org_id('Chargers'), tests.season_id('Rams', 'Reg Fall'), 1)$$
    when 'place-R2' then $$select app.place_registration(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall'), 1, tests.division_id('Chargers', 'Reg Fall', '5th'))$$
    when 'remove-R2' then $$select app.remove_registration(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall'), 1)$$
    when 'place-R7-as-Mustangs-org' then $$select app.place_registration(tests.org_id('Mustangs'), tests.registration_id('C1', 'Chargers', 'Reg Fall'), 1, tests.division_id('Mustangs', 'Reg Fall', '8U'))$$
    when 'remove-R7-in-Chargers' then $$select app.remove_registration(tests.org_id('Chargers'), tests.registration_id('C3', 'Mustangs', 'Reg Fall'), 1)$$
    when 'withdraw-R2' then $$select app.withdraw_registration(tests.registration_id('C1', 'Chargers', 'Reg Fall'))$$
    when 'register-C1-Chargers' then $$select * from app.register_child(gen_random_uuid(), tests.reg_code('Chargers', 'Reg Fall'), tests.child_id('C1'), '3', null, 'registration.sharing.v1')$$
    when 'register-C2-Wimberley' then $$select * from app.register_child(gen_random_uuid(), tests.reg_code('Wimberley', 'Reg Fall'), tests.child_id('C2'), '3', null, 'registration.sharing.v1')$$
  end)
$f$;
select is(tests.cmd080('alice', 'open-Chargers') || '/' || tests.cmd080('alice', 'close-Chargers') || '/' || tests.cmd080('alice', 'date-Chargers') || '/' || tests.cmd080('alice', 'place-R2') || '/' || tests.cmd080('alice', 'remove-R2'),
  'SM001/SM001/SM001/SM001/SM001', '[FR-010, FR-009] a guardian of the child has no org rights: every admin command is SM001 (existence not revealed)');
select is(tests.cmd080('luis', 'close-Chargers') || '/' || tests.cmd080('kendra', 'place-R2') || '/' || tests.cmd080('luis', 'remove-R2') || '/' || tests.cmd080('kendra', 'open-Chargers'),
  'SM001/SM001/SM001/SM001', '[FR-010, FR-021] the Chargers coaches: every admin command is SM001');
select is(tests.cmd080('carla', 'close-Chargers') || '/' || tests.cmd080('carla', 'place-R2') || '/' || tests.cmd080('carla', 'remove-R2'), 'SM001/SM001/SM001',
  '[FR-021] the league admin of the Chargers'' league: SM001');
select is(tests.cmd080('dana', 'close-Chargers') || '/' || tests.cmd080('pia', 'place-R2') || '/' || tests.cmd080('dana', 'remove-R2') || '/' || tests.cmd080('pia', 'open-Chargers'), 'SM001/SM001/SM001/SM001',
  '[FR-021, US2-AS7] an admin of another org (dana, pia) naming the Chargers: SM001');
select is(tests.cmd080('hal', 'place-R7-as-Mustangs-org') || '/' || tests.cmd080('dana', 'remove-R7-in-Chargers'), 'SM001/SM001',
  '[FR-021] hal with the Mustangs'' org id: SM001 (no permission there); dana likewise for Chargers');
select is(tests.cmd080('hal', 'close-Rams-season-as-Chargers'), 'SM023', '[FR-021] hal with his own org id and another org''s season id: SM023 (not in the org), revealing nothing of the other org');
select is(tests.rb('', 'tests.err_as(''hal'', $$select app.remove_registration(tests.org_id(''Chargers''), tests.registration_id(''C3'', ''Mustangs'', ''Reg Fall''), 1)$$)'), 'SM023',
  '[FR-021] hal with his org id and a Mustangs registration id: SM023, nothing is removed');
select is(tests.cmd080('hal_nocheck', 'close-Chargers') || '/' || tests.cmd080('hal_stale', 'place-R2') || '/' || tests.cmd080('hal_nocheck', 'remove-R2') || '/' || tests.cmd080('hal_stale', 'open-Chargers'),
  'SM016/SM016/SM016/SM016', '[Additional constraints: admin MFA] a hal session with no check, or a stale one: every admin command is SM016');
select is(tests.cmd080('hal', 'withdraw-R2') || '/' || tests.cmd080('olga', 'withdraw-R2') || '/' || tests.cmd080('gus', 'withdraw-R2') || '/' || tests.cmd080('dana', 'withdraw-R2'), 'SM001/SM001/SM001/SM001',
  '[FR-009, FR-021] withdrawing C1''s registration: hal (the org''s admin, not a guardian), olga, gus (removed) and dana (another family) all get SM001');
select is(tests.cmd080('hal', 'register-C1-Chargers') || '/' || tests.cmd080('olga', 'register-C1-Chargers') || '/' || tests.cmd080('gus', 'register-C1-Chargers') || '/' || tests.cmd080('bob', 'register-C2-Wimberley'), 'SM001/SM001/SM001/SM001',
  '[FR-009] registering a child that is not mine: hal (admin shortcut: none), olga, gus, bob (C2 is not his child) all get SM001: another family''s child id reveals nothing');
select is(tests.cmd080('priya', 'close-Chargers') || '/' || tests.cmd080('tom', 'remove-R2') || '/' || tests.cmd080('priya', 'open-Chargers') || '/' || tests.cmd080('tom', 'place-R2'), 'SM001/SM001/SM001/SM001',
  '[FR-010] the registrar and the treasurer: SM001 on every command (072 pins the same)');
select is(tests.cmd080('anon', 'close-Chargers') || '/' || tests.cmd080('anon', 'withdraw-R2') || '/' || tests.cmd080('anon', 'register-C1-Chargers') || '/' || tests.cmd080('api_service', 'close-Chargers'), '42501/42501/42501/42501',
  '[Principle I] anon and api_service cannot execute the commands');
select is(tests.cmd080('nina', 'register-C1-Chargers'), 'SM008', '[FR-004] nina (signed in, no profile) registering: SM008 (no profile)');
-- The positive controls, rolled back: the same people CAN do what they are entitled to, so the refusals above are about the person and not about a broken command
select is(tests.rb('', $c$tests.err_as('hal', $e$select app.place_registration(tests.org_id('Chargers'), tests.registration_id('C1', 'Chargers', 'Reg Fall'), 1, tests.division_id('Chargers', 'Reg Fall', '5th'))$e$)$c$), 'none',
  'control: hal can place C1 in 5th (rolled back)');
select is(tests.rb('', $c$tests.err_as('bob', $e$select app.withdraw_registration(tests.registration_id('C1', 'Chargers', 'Reg Fall'))$e$)$c$), 'none',
  'control: bob, the other guardian, can withdraw it (FR-009: either guardian; rolled back)');
select is(tests.rb('', $c$tests.err_as('dana', $e$select * from app.register_child(gen_random_uuid(), tests.reg_code('Wimberley', 'Reg Fall'), tests.child_id('C3'), '5', null, 'registration.sharing.v1')$e$)$c$), 'none',
  'control: dana, an admin of another org, registers her own child in Wimberley like any parent (FR-009; rolled back)');
select is(tests.q($$select count(*) from app.season_registration where status = 'active'$$) || '/' || tests.q($$select count(*) from audit.entry where action like 'registration%'$$),
  '5/' || (select n::text from a080),
  'control: every positive control above was rolled back (5 active registrations still, and no new audit entry since the seed)');

-- ---------------------------------------------------------------------------------------------------------
-- Role as data (039): a role defined later, with season_setup.read + registrations.read, reads Chargers' registrations with no policy or function change
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.enroll_mfa('priya'); select tests.pass_mfa('priya');
                     select ops.define_role('reg_reader', 'Reg reader', 'Reg readers', 'Reads registrations.', true, 'org', true, null, null, 40::smallint,
                                            array['season_setup.read', 'registrations.read']::app.permission_key[]);
                     insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Chargers'), tests.uid('priya'), 'reg_reader')$$,
                   $c$tests.q_as('priya', 'select (select count(*) from app.season_registration)::text || ''/'' || (select count(*) from app.registration_window)::text
                                            || ''/'' || (select count(*) from app.season_registration_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')))::text
                                            || ''/'' || (select count(*) from app.registration_guardians_for_org(tests.org_id(''Chargers''), tests.registration_id(''C1'', ''Chargers'', ''Reg Fall'')))::text')$c$),
  '5/1/3/2', '[039, SC-005] a new role holding season_setup.read + registrations.read reads Chargers'' 5 registration rows, its window, the list of 3 and the 2 guardians of C1: no policy or function was changed');
select is(tests.rb($$select tests.enroll_mfa('priya'); select tests.pass_mfa('priya');
                     select ops.define_role('reg_reader', 'Reg reader', 'Reg readers', 'Reads registrations.', true, 'org', true, null, null, 40::smallint,
                                            array['season_setup.read', 'registrations.read']::app.permission_key[]);
                     insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Chargers'), tests.uid('priya'), 'reg_reader')$$,
                   $c$tests.err_as('priya', 'select app.close_registration(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), 1)')$c$),
  'SM001', '[039] ... and registrations.read alone does not allow a command (registrations.manage is a separate permission): SM001');

-- ---------------------------------------------------------------------------------------------------------
-- Review fix: audit_entry_select hides registration* entries from activity.read holders without registrations.read (migration 63)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select tests.enroll_mfa('priya'); select tests.pass_mfa('priya');
                     select ops.define_role('act_reader', 'Activity reader', 'Activity readers', 'Reads activity only.', true, 'org', true, null, null, 40::smallint,
                                            array['activity.read']::app.permission_key[]);
                     insert into app.membership (organization_id, adult_id, role) values (tests.org_id('Chargers'), tests.uid('priya'), 'act_reader')$$,
                   $c$tests.q_as('priya', 'select (select count(*) from audit.entry where action like ''registration%'')::text || ''/'' || (select (count(*) > 0)::text from audit.entry where action not like ''registration%'')')$c$),
  '0/true', '[audit] an activity.read holder without registrations.read sees no registration* entry of its org, and still sees the org''s other activity');
select is(tests.q_as('hal', $$select (count(*) > 0)::text from audit.entry where action like 'registration%'$$), 'true',
  '[audit] the Chargers admin (activity.read + registrations.read) still sees the registration* entries');
select is(tests.q_as('alice', $$select (count(*) > 0)::text from audit.entry where action like 'registration%' and child_id = tests.child_id('C1')$$), 'true',
  '[audit] a guardian still sees their child''s registration entries (child branch unchanged)');

-- ---------------------------------------------------------------------------------------------------------
-- Moving an org between leagues leaves its registration data alone (008a ops.set_org_league)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb($$select ops.set_org_league(tests.org_id('Chargers'), tests.league_id('HCYFL'), tests.league_id('Hill Country'))$$,
                   $c$tests.q_as('hal', 'select (select count(*) from app.season_registration)::text || ''/'' || (select count(*) from app.registration_window)::text
                                          || ''/'' || (select code from app.registration_window limit 1)')$c$),
  '5/1/' || tests.reg_code('Chargers', 'Reg Fall'),
  '[league move] moving Chargers between leagues leaves its 5 registrations, its window and its link code unchanged, and hal still reads them');

select * from finish();
rollback;
