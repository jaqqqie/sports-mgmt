-- 083_registration_reads.sql  (009 T010, tests-first; FR-004, FR-005, FR-012, FR-013, FR-016, FR-022, SC-004, Principle II; data-model §3.5, §6; plan risk R4)
-- The six reads and the helpers around them: pinned result types (a column added later without a test fails here), FR-012's column list, grants and
-- function attributes, ended registrations give nothing, the order of rows, and registration_link in EVERY state returns nothing beyond §3.5: no count,
-- no registration, no person. World: seed_world + seed_office + seed_leagues + seed_registrations (helpers-009.sql).
begin;
select plan(63);

select tests.seed_all_009();

create function tests.fr083(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.attr083(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select p.prosecdef::text || '/' || p.provolatile::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;

select is(tests.q($$select count(*) from app.season_registration$$), '7', 'premise: the 009 world exists, so the "gives nothing" checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Pinned result types (data-model §3.5, §3.2-§3.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.fr083('season_registration_rows'),
  'TABLE(registration_id uuid, child_first_name text, child_last_name text, date_of_birth date, grade app.school_grade, division_id uuid, registered_at timestamp with time zone, guardian_names text[])',
  '[FR-012, R4] season_registration_rows returns exactly: id, child first and last name, birth date, grade, division, registered at, guardian names');
select is(tests.fr083('registration_for_org'),
  'TABLE(registration_id uuid, season_id uuid, child_first_name text, child_last_name text, date_of_birth date, grade app.school_grade, division_id uuid, registered_by_name text, registered_by_is_me boolean, registered_at timestamp with time zone, version integer, updated_at timestamp with time zone, updated_by_name text, updated_by_is_me boolean)',
  '[FR-012, R4] registration_for_org returns exactly its 14 columns');
select is(tests.fr083('registration_guardians_for_org'), 'TABLE(first_name text, last_name text, phone_e164 text, email text, is_registrant boolean, adult_id uuid)',
  '[FR-012, R4] registration_guardians_for_org returns name, phone, email, who registered and (047) the id: nothing else (no relationship, no preferred name)');
select is(tests.fr083('registration_link'),
  'TABLE(state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date, age_as_of date, close_date date, divisions jsonb, fee_cents integer, card_payments boolean, questions_version integer, items app.signup_item[], waivers jsonb, sign_ups_closed boolean, waitlist_open boolean)',
  '[FR-022, R4] registration_link returns the public columns only: state, ids, names, dates, divisions (013 appends fee_cents and card_payments)');
select is(tests.fr083('registration_link_children'),
  'TABLE(child_id uuid, first_name text, last_name text, preferred_name text, date_of_birth date, registration_id uuid, division_name text, guardians jsonb, waitlist jsonb)',
  '[FR-005, R4] registration_link_children returns the caller''s own children with their registration, if any');
select is(tests.fr083('my_child_registrations'),
  'TABLE(registration_id uuid, season_name text, season_start_date date, org_name text, division_name text, registered_by_name text, registered_by_is_me boolean, registered_at timestamp with time zone, org_today date, team_name text, team_staff jsonb, fee_status text, fee_cents integer, paid_via text, card_paid_cents integer, paid_on date, refunded_cents integer, refunded_on date, can_pay boolean, first_card_paid_cents integer, pay_by date)',
  '[FR-016, R4, 010 §3.4] my_child_registrations returns the Seasons card''s columns (010 appends team_name and team_staff; 013 appends nine fee columns)');
select is(tests.fr083('open_registration') || '|' || tests.fr083('close_registration') || '|' || tests.fr083('set_registration_close_date') || '|' || tests.fr083('place_registration'), 'integer|integer|integer|integer',
  '[data-model §3.2, §3.4] the window commands and place return the new version');
select is(tests.fr083('register_child') || '|' || tests.fr083('withdraw_registration') || '|' || tests.fr083('remove_registration'), 'TABLE(registration_id uuid, replayed boolean)|void|void',
  '[data-model §3.3, §3.4] register_child returns (registration_id, replayed); withdraw and remove return void');
select is(tests.q($$select pg_get_function_arguments(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'register_child'$$),
  'p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid, p_wording_version text, p_details jsonb DEFAULT NULL::jsonb, p_signatures jsonb DEFAULT NULL::jsonb', '[data-model §3.3] register_child''s signature');
select is(tests.q($$select pg_get_function_arguments(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'open_registration'$$),
  'p_org uuid, p_season uuid, p_expected_version integer, p_close_date date, p_code text', '[data-model §3.2] open_registration''s signature');
select is(tests.q($$select pg_get_function_arguments(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'place_registration'$$),
  'p_org uuid, p_registration uuid, p_expected_version integer, p_division uuid, p_over_limit boolean DEFAULT false', '[data-model §3.4] place_registration''s signature');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Attributes and grants (Principle I; CLAUDE.md: authenticated, not api_service)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.attr083('registration_link'), 'true/s/true', '[data-model §3] a read: security definer, stable, search_path empty');
select is(tests.attr083('season_registration_rows') || '|' || tests.attr083('registration_for_org') || '|' || tests.attr083('registration_guardians_for_org') || '|' || tests.attr083('registration_link_children') || '|' || tests.attr083('my_child_registrations'),
  'true/s/true|true/s/true|true/s/true|true/s/true|true/s/true',
  '[data-model §3] all six reads are security definer, stable, with an empty search_path');
select is(tests.attr083('open_registration') || '|' || tests.attr083('close_registration') || '|' || tests.attr083('set_registration_close_date') || '|' || tests.attr083('register_child')
          || '|' || tests.attr083('withdraw_registration') || '|' || tests.attr083('place_registration') || '|' || tests.attr083('remove_registration'),
  'true/v/true|true/v/true|true/v/true|true/v/true|true/v/true|true/v/true|true/v/true',
  '[data-model §3] all seven commands are security definer, volatile, with an empty search_path');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace
                         and p.proname in ('open_registration','close_registration','set_registration_close_date','register_child','withdraw_registration','place_registration','remove_registration',
                                           'season_registration_rows','registration_for_org','registration_guardians_for_org','registration_link','registration_link_children','my_child_registrations')
                         and has_function_privilege('authenticated', p.oid, 'EXECUTE')$$),
  tests.srt('open_registration','close_registration','set_registration_close_date','register_child','withdraw_registration','place_registration','remove_registration',
            'season_registration_rows','registration_for_org','registration_guardians_for_org','registration_link','registration_link_children','my_child_registrations'),
  '[data-model §3.2-§3.5] authenticated can execute the 7 commands and the 6 reads');
select is(tests.q($$select (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace
                     and p.proname in ('open_registration','close_registration','set_registration_close_date','register_child','withdraw_registration','place_registration','remove_registration',
                                       'season_registration_rows','registration_for_org','registration_guardians_for_org','registration_link','registration_link_children','my_child_registrations')
                     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE')
                          or has_function_privilege('api_service', p.oid, 'EXECUTE')))::text
                     || '/' || (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('open_registration','close_registration','set_registration_close_date','register_child','withdraw_registration','place_registration','remove_registration','season_registration_rows','registration_for_org','registration_guardians_for_org','registration_link','registration_link_children','my_child_registrations'))$$), '0/13',
  '[Principle I] anon, public, service_role and api_service (NOINHERIT: it runs each request as authenticated) cannot execute any of them');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('registration_state', 'write_registration_audit', 'enforce_registration_transition')
                     and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))$$)
          || '/' || tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('registration_state', 'write_registration_audit', 'enforce_registration_transition')$$),
  '0/3', '[data-model §3.1, §2.5] the three internal helpers exist and are granted to no app role');

-- ---------------------------------------------------------------------------------------------------------
-- 3. registration_link in every state returns nothing beyond §3.5 (FR-004, FR-022, R4)
-- ---------------------------------------------------------------------------------------------------------
create function tests.lk083(p_who text, p_code_expr text, p_what text) returns text language sql as $f$
  select tests.q_as(p_who, case p_what
    when 'rows' then format($q$select count(*) from app.registration_link(%s)$q$, p_code_expr)
    when 'state' then format($q$select state from app.registration_link(%s)$q$, p_code_expr)
    when 'names' then format($q$select org_name || '/' || season_name from app.registration_link(%s)$q$, p_code_expr)
  end)
$f$;
-- the non-null columns of the row, by name
create function tests.lkkeys083(p_who text, p_code_expr text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce(string_agg(e.key, ',' order by e.key), 'none') from app.registration_link(%s) t, jsonb_each(to_jsonb(t)) e where e.value <> 'null'::jsonb$q$, p_code_expr))
$f$;
select is(tests.lk083('olga', $$tests.reg_code('Chargers', 'Reg Fall')$$, 'rows'), '1', '[FR-004] an open link returns one row, to any signed-in adult (olga has no children and no role)');
select is(tests.lkkeys083('olga', $$tests.reg_code('Chargers', 'Reg Fall')$$), 'age_as_of,card_payments,close_date,divisions,end_date,items,org_name,questions_version,season_id,season_name,sign_ups_closed,sport,start_date,state,waitlist_open,waivers',
  '[FR-022] open: all its columns set (Chargers has a close date), and they are the whole row');
select is(tests.lkkeys083('olga', $$tests.reg_code('Mustangs', 'Reg Fall')$$), 'age_as_of,card_payments,divisions,end_date,items,org_name,questions_version,season_id,season_name,sign_ups_closed,sport,start_date,state,waitlist_open,waivers',
  '[FR-004] open with no close date: close_date is null (the app says "Registration is open until the season ends")');
select is(tests.lkkeys083('olga', $$'doesnotexist00000000000'$$), 'state', '[FR-004] a code that matches nothing: state alone, every other column null, saying nothing about whether a season exists');
select is(tests.lk083('olga', $$'doesnotexist00000000000'$$, 'state') || '/' || tests.lk083('olga', $$'x'$$, 'state') || '/' || tests.lk083('olga', $$null$$, 'state'), 'invalid/invalid/invalid',
  '[FR-004] an unknown, a malformed and a null code all answer invalid (never an error)');
select is(tests.rb($$select tests.authenticate_as_adult('dana'); select app.close_registration(tests.org_id('Mustangs'), tests.season_id('Mustangs', 'Reg Fall'), 1)$$, $c$tests.lk083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')', 'state') || '/' || tests.lkkeys083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')')$c$),
  'closed/org_name,season_name,state', '[FR-004, US3-AS5] an admin-closed window: state closed with the org''s and season''s names only (no dates, no divisions, no ids)');
select is(tests.rb($$update app.registration_window set close_date = (now() at time zone 'America/Chicago')::date - 1 where season_id = tests.season_id('Mustangs', 'Reg Fall')$$, $c$tests.lk083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')', 'state')$c$), 'closed',
  '[FR-002] a close date that has passed (status still open): state closed');
select is(tests.rb($$update app.season set start_date = (now() at time zone 'America/Chicago')::date - 20, end_date = (now() at time zone 'America/Chicago')::date - 1 where id = tests.season_id('Mustangs', 'Reg Fall')$$,
                   $c$tests.lk083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')', 'state') || '/' || tests.lkkeys083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')')$c$), 'not_open/org_name,season_name,state',
  '[FR-004] a season that has ended: not_open, names only');
select is(tests.rb($$select tests.authenticate_as_adult('dana'); select app.archive_season(tests.org_id('Mustangs'), tests.season_id('Mustangs', 'Reg Fall'), tests.season_version('Mustangs', 'Reg Fall'))$$,
                   $c$tests.lk083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')', 'state') || '/' || tests.lkkeys083('olga', 'tests.reg_code(''Mustangs'', ''Reg Fall'')')$c$), 'not_open/org_name,season_name,state',
  '[FR-004] an archived season: not_open, names only');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   $c$tests.q_as('alice', 'select count(*) from app.registration_link_children(tests.reg_code(''Chargers'', ''Reg Fall''))')$c$), '0',
  '[FR-004] and in every state but open, no child is listed (alice has two children registered there)');
select is(tests.q_as('olga', $$select (select count(*) from app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) t where t::text ~ '[0-9]+ registered|registeredCount|needsDivision')$$), '0',
  '[FR-022] the link row carries no count of registrations');
select is(tests.q_as('olga', $$select string_agg(d ->> 'name', ',' order by o) from app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) t, jsonb_array_elements(t.divisions) with ordinality x(d, o)$$), 'K–2nd,3rd–4th,5th,6th',
  '[FR-004, 004 FR-008] the divisions in the season page''s order (grade before age, by start of range)');
select is(tests.q_as('olga', $$select string_agg(distinct k, ',' order by k) from app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) t, jsonb_array_elements(t.divisions) d, jsonb_object_keys(d) k$$),
  'basis,id,name,places,rangeFrom,rangeTo,weightLimitLb', '[FR-022] each division: id, name, basis, range, weight limit: nothing about teams or registrations');
select is(tests.q_as('olga', $$select state || '/' || org_name || '/' || season_name || '/' || sport::text || '/' || (age_as_of = start_date + 30)::text from app.registration_link(tests.reg_code('Chargers', 'Reg Fall'))$$), 'open/Chargers/Reg Fall/tackle_football/true',
  '[US1-AS2] the page says: org, season, sport, and the "as of" date');

-- ---------------------------------------------------------------------------------------------------------
-- 4. registration_link_children (FR-005): own active children, grouped as the page needs; guardians current only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('alice', $$select string_agg(first_name, ',') from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall'))$$), 'C1,C2',
  '[FR-005] by first name, last name, id: C1 then C2');
select is(tests.q_as('alice', $$select (registration_id = tests.uid('reg:C1:Chargers:2'))::text || '/' || division_name from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall')) where first_name = 'C1'$$), 'true/3rd–4th',
  '[FR-018, US1-AS9] C1: the ACTIVE registration (R2), not the withdrawn one (R1)');
select is(tests.q_as('alice', $$select (registration_id is not null)::text || '/' || (division_name is null)::text from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall')) where first_name = 'C2'$$), 'true/true',
  '[US1-AS9] C2: registered, no division: "Needs a division"');
select is(tests.q_as('alice', $$select (registration_id is null)::text || '/' || (division_name is null)::text from app.registration_link_children(tests.reg_code('Wimberley', 'Reg Fall')) where first_name = 'C2'$$), 'true/true',
  '[FR-005] C2 is not registered in Wimberley: registration_id and division_name null (the Register button shows)');
select is(tests.q_as('alice', $$select count(*) from app.registration_link_children(tests.reg_code('Mustangs', 'Reg Fall'))$$) || '/' || tests.q_as('alice', $$select count(*) from app.registration_link_children(tests.reg_code('Mustangs', 'Reg Fall')) where registration_id is not null$$), '2/0',
  '[FR-005] on Mustangs'' link alice sees her two children, neither registered there (C3''s registration is another family''s, not shown to her)');
select is(tests.q_as('alice', $$select g::text from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall')) c, jsonb_array_elements(c.guardians) g where c.first_name = 'C1' and (g ->> 'isMe')::boolean$$),
  '{"isMe": true, "lastName": "Adams", "firstName": "Alice"}', '[FR-007] the guardians list names me with isMe (the form says "You (Alice Adams), Bob Brown")');
select is(tests.q_as('alice', $$select count(distinct g::text)::text || '/' || string_agg(distinct k, ',' order by k) from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall')) c, jsonb_array_elements(c.guardians) g, jsonb_object_keys(g) k where c.first_name = 'C1'$$), '2/firstName,isMe,lastName',
  '[FR-007, Principle II] C1''s guardians: alice and bob (gus, removed, is not listed), keyed by first name, last name, isMe only: no phone, no email');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$,
                   $c$tests.q_as('alice', 'select jsonb_array_length(guardians) from app.registration_link_children(tests.reg_code(''Chargers'', ''Reg Fall'')) where first_name = ''C1''')$c$), '1',
  '[FR-007, Edge: a guardian who loses access] a guardian removed after registering no longer appears in what the form lists');
select is(tests.q_as('alice', $$select (date_of_birth::text = tests.dob_text('C1'))::text from app.registration_link_children(tests.reg_code('Chargers', 'Reg Fall')) where first_name = 'C1'$$), 'true',
  '[FR-012] the read gives the API the birth date (it computes ageOnAsOf and sends only the age: contracts LinkChild has no date)');
select is(tests.q_as('bob', $$select count(*) from app.registration_link_children('doesnotexist00000000000')$$) || '/' || tests.q_as('bob', $$select count(*) from app.registration_link_children(null)$$), '0/0',
  '[FR-004] an unknown or null code: zero rows');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Org reads: values, order, ended registrations give nothing, a past season still reads (R4, FR-013, FR-018, Plan gate Q2)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select child_first_name || ':' || child_last_name || ':' || grade::text || ':' || coalesce((select d.name from app.division d where d.id = r.division_id), 'NONE')
                                    from app.season_registration_rows(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) r$$),
  tests.srt('C1:Alpha:3:3rd–4th', 'C2:Alpha:k:NONE', 'C3:Beta:5:5th'), '[FR-013, US2-AS2] the three active rows: name, grade, division (C2: none = "Needs a division")');
select is(tests.rb($$set constraints all immediate;
                     alter table app.season_registration disable trigger season_registration_enforce_transition;
                     update app.season_registration set registered_at = now() + interval '2 hours' where id = tests.uid('reg:C2:Chargers:1');
                     update app.season_registration set registered_at = now() + interval '1 hour' where id = tests.uid('reg:C1:Chargers:2');
                     alter table app.season_registration enable trigger season_registration_enforce_transition$$,
                   $c$tests.q_as('hal', 'select string_agg(child_first_name, '','') from app.season_registration_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''))')$c$), 'C2,C1,C3',
  '[US2-AS2] newest first (registered_at desc): C2 (+2 h), C1 (+1 h), C3 (the seed)');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.uid('reg:C1:Chargers:2'))$$,
                   $c$tests.q_as('hal', 'select count(*) from app.season_registration_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''))')
                      || '/' || tests.q_as('hal', 'select count(*) from app.registration_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C1:Chargers:2''))')
                      || '/' || tests.q_as('hal', 'select count(*) from app.registration_guardians_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C1:Chargers:2''))')$c$), '2/0/0',
  '[US3-AS1, FR-018, R4] after a withdrawal the registration leaves the org''s list and its detail and guardian reads give nothing');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C3:Chargers:2'), 1)$$,
                   $c$tests.q_as('hal', 'select count(*) from app.season_registration_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''))')
                      || '/' || tests.q_as('hal', 'select count(*) from app.registration_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C3:Chargers:2''))')$c$), '2/0',
  '[US3-AS3, R4] after a removal: likewise');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.archive_season(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.season_version('Chargers', 'Reg Fall'))$$,
                   $c$tests.q_as('hal', 'select count(*) from app.season_registration_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''))')$c$), '3',
  '[Plan gate Q2, release blocker 25] the org keeps reading an archived season''s ACTIVE registrations (retention is decided before real families)');
select is(tests.q_as('hal', $$select (date_of_birth::text = tests.dob_text('C1'))::text || '/' || grade::text || '/' || registered_by_name || '/' || registered_by_is_me::text || '/' || version::text || '/' || updated_by_name || '/' || (season_id = tests.season_id('Chargers', 'Reg Fall'))::text
                               from app.registration_for_org(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'))$$), 'true/3/Alice Adams/false/1/Alice Adams/true',
  '[US2-AS3] the one-registration read: birth date (from the child record), grade, who registered ("Alice Adams", not me), version 1, who last updated');
select is(tests.q_as('hal', $$select registered_by_is_me::text || '/' || updated_by_is_me::text from app.registration_for_org(tests.org_id('Chargers'), tests.uid('reg:C3:Chargers:2'))$$), 'false/false', '[FR-013] hal registered none of them: is_me false');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 1, tests.division_id('Chargers', 'Reg Fall', '6th'))$$,
                   $c$tests.q_as('hal', 'select updated_by_is_me::text || ''/'' || updated_by_name || ''/'' || version::text from app.registration_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C2:Chargers:1''))')$c$), 'true/Hal Hill/2',
  '[US2-AS6] after hal places it: updated by hal (is_me true for hal), version 2 (the next place or remove sends this version)');
select is(tests.qrows_as('hal', $$select first_name || ':' || phone_e164 || ':' || coalesce(email, 'NOEMAIL') || ':' || is_registrant::text
                                   from app.registration_guardians_for_org(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'))$$),
  tests.srt('Alice:+14155550101:alice@pgtap.example.test:true', 'Bob:+14155550102:bob@pgtap.example.test:false'),
  '[FR-012, US2-AS3] each current guardian''s name, phone (adult_private) and email (auth.users); alice is the registrant');
select is(tests.q_as('hal', $$select string_agg(first_name, ',') from app.registration_guardians_for_org(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'))$$), 'Alice,Bob', '[FR-012] ordered by guardianship started_at, id: alice before bob');
select is(tests.rb($$update auth.users set email = null where id = tests.uid('bob')$$,
                   $c$tests.q_as('hal', 'select coalesce(email, ''NULL'') from app.registration_guardians_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C1:Chargers:2'')) where first_name = ''Bob''')$c$), 'NULL',
  '[data-model §3.5] a guardian with no email: email null (the app shows no email line)');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.remove_guardian(tests.gship_id('C1', 'bob'))$$,
                   $c$tests.q_as('hal', 'select string_agg(first_name, '','') from app.registration_guardians_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C1:Chargers:2''))')$c$), 'Alice',
  '[Edge: A child''s details change after registering] a removed guardian disappears from the guardians the org sees');
select is(tests.rb($$select tests.authenticate_as_adult('alice'); select app.update_child(tests.child_id('C1'), '{"firstName":"Cee-One"}'::jsonb)$$,
                   $c$tests.q_as('hal', 'select child_first_name from app.registration_for_org(tests.org_id(''Chargers''), tests.uid(''reg:C1:Chargers:2''))')$c$), 'Cee-One',
  '[Edge: A child''s details change after registering] the org sees the child''s CURRENT name (read live, never copied)');

-- ---------------------------------------------------------------------------------------------------------
-- 6. my_child_registrations (FR-016): the Seasons card
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('alice', $$select registered_by_name || '/' || registered_by_is_me::text || '/' || (org_today = (now() at time zone 'America/Chicago')::date)::text || '/' || (season_start_date = org_today + 60)::text
                                from app.my_child_registrations(tests.child_id('C1')) where org_name = 'Chargers'$$), 'Alice Adams/true/true/true',
  '[FR-016] who registered (alice: is_me true), org today (so the API computes can.withdraw), the season''s start date');
select is(tests.q_as('bob', $$select registered_by_name || '/' || registered_by_is_me::text from app.my_child_registrations(tests.child_id('C1')) where org_name = 'Chargers'$$), 'Alice Adams/false',
  '[FR-016, Principle V] bob sees the same registration, registered by alice (not him)');
select is(tests.rb($$update app.season set start_date = (now() at time zone 'America/Chicago')::date + 70 where id = tests.season_id('Wimberley', 'Reg Fall')$$,
                   $c$tests.q_as('alice', 'select string_agg(org_name, '','') from app.my_child_registrations(tests.child_id(''C1''))')$c$), 'Wimberley,Chargers',
  '[FR-016] newest season first (season start date desc): the later-starting Wimberley season before the Chargers''');
select is(tests.rb($$select tests.authenticate_as_adult('bob'); select app.withdraw_registration(tests.uid('reg:C1:Chargers:2'))$$,
                   $c$tests.q_as('alice', 'select string_agg(org_name, '','') from app.my_child_registrations(tests.child_id(''C1''))')$c$), 'Wimberley',
  '[FR-016, FR-018] a withdrawn registration leaves the Seasons card (it stays in the audit trail)');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.remove_registration(tests.org_id('Chargers'), tests.uid('reg:C2:Chargers:1'), 1)$$,
                   $c$tests.q_as('alice', 'select count(*) from app.my_child_registrations(tests.child_id(''C2''))')$c$), '0', '[FR-016, FR-018] a removed one too');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.place_registration(tests.org_id('Chargers'), tests.uid('reg:C1:Chargers:2'), 1, tests.division_id('Chargers', 'Reg Fall', '5th'))$$,
                   $c$tests.q_as('alice', 'select division_name from app.my_child_registrations(tests.child_id(''C1'')) where org_name = ''Chargers''')$c$), '5th',
  '[FR-016, research R6] the division name is read live: a move shows at once');
select is(tests.rb($$select tests.authenticate_as_adult('hal'); select app.update_division(tests.org_id('Chargers'), tests.division_id('Chargers', 'Reg Fall', '3rd–4th'), tests.division_version('Chargers', 'Reg Fall', '3rd–4th'), '{"name": "Grades 3-4"}'::jsonb)$$,
                   $c$tests.q_as('alice', 'select division_name from app.my_child_registrations(tests.child_id(''C1'')) where org_name = ''Chargers''')$c$), 'Grades 3-4',
  '[R6, Edge: A division is edited after registrations] a renamed division shows its new name; the registration stays in it');

select is(tests.q($$select count(*) from app.season_registration$$) || '/' || tests.q($$select count(*) from app.registration_window$$), '7/3', 'control: every rolled-back block left the seed''s rows (7, 3)');

select * from finish();
rollback;
