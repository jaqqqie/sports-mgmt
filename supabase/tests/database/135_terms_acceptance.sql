-- 135_terms_acceptance.sql  (058, tests-first; Principles I, II, VII)
-- app.terms_acceptance: who agreed to which version of the terms, and when. Own rows only, written only by
-- app.accept_terms, never changed or deleted except by the cascade from the adult.
-- People: hal (Chargers) and jon (Mustangs) are admins of different organizations.
begin;
select plan(33);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. app.accept_terms
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select app.accept_terms('account.terms.placeholder.v1')$$), 'none', '[058 A1] an adult accepts the current version');
select is(tests.q($$select count(*) || '/' || min(terms_version) || '/' || bool_and(accepted_at between now() - interval '1 minute' and clock_timestamp())
                      from app.terms_acceptance where adult_id = tests.uid('hal')$$), '1/account.terms.placeholder.v1/true',
  '[058 A1] one row: the adult, the version and the time');
select is(tests.err_as('hal', $$select app.accept_terms('account.terms.placeholder.v1')$$), 'none', '[058 A2] accepting the same version again is not an error');
select is(tests.q($$select count(*) from app.terms_acceptance where adult_id = tests.uid('hal')$$), '1', '[058 A2] ... and writes nothing');
select is(tests.err_as('jon', $$select app.accept_terms('account.terms.placeholder.v1')$$), 'none', '[058 A1] another adult accepts the same version');
select is(tests.q($$select count(*) from app.terms_acceptance where adult_id = tests.uid('jon')$$), '1', '[058 A1] ... and gets a row of their own');

select is(tests.err_as('hal', $$select app.accept_terms('account.terms.v99')$$), 'SM009', '[058 A5] an unknown version is refused');
select is(tests.err_as('hal', $$select app.accept_terms(null)$$), 'SM009', '[058 A5] no version is refused');
select is(tests.err_as('nina', $$select app.accept_terms('account.terms.placeholder.v1')$$), 'SM008', '[058] a sign-in without a profile cannot accept');
select is(tests.err_as('anon', $$select app.accept_terms('account.terms.placeholder.v1')$$), '42501', '[058] anon cannot execute accept_terms');
select is(tests.q($$select count(*) from app.terms_acceptance$$), '2', '[058 A5] no refused call wrote a row');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Own rows only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows_as('hal', $$select adult_id from app.terms_acceptance$$), tests.uid('hal')::text, '[058 A4] hal reads only his own row');
select is(tests.qrows_as('jon', $$select adult_id from app.terms_acceptance$$), tests.uid('jon')::text, '[058 A4] jon, in the other organization, reads only his own');
select is(tests.q_as('ida', $$select count(*) from app.terms_acceptance$$), '0', '[058 A4] an admin of both organizations reads nobody else''s');
select is(tests.q_as('alice_revoked', $$select count(*) from app.terms_acceptance$$), '0', '[058 A4] a revoked session reads nothing');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Append-only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$insert into app.terms_acceptance (adult_id, terms_version) values (tests.uid('hal'), 'x')$$), '42501',
  '[058 A5] authenticated cannot INSERT directly');
select is(tests.err_as('hal', $$update app.terms_acceptance set terms_version = 'x'$$), '42501', '[058 A4] authenticated cannot UPDATE');
select is(tests.err_as('hal', $$delete from app.terms_acceptance$$), '42501', '[058 A4] authenticated cannot DELETE');
select is(tests.err_as('hal', $$truncate app.terms_acceptance$$), '42501', '[058 A4] authenticated cannot TRUNCATE');
select is(tests.err_as('api_service', $$insert into app.terms_acceptance (adult_id, terms_version) values (tests.uid('hal'), 'x')$$), '42501',
  '[058 A4] api_service cannot INSERT');
select is(tests.err_as('api_service', $$update app.terms_acceptance set terms_version = 'x'$$), '42501', '[058 A4] api_service cannot UPDATE');
select is(tests.err_as('api_service', $$delete from app.terms_acceptance$$), '42501', '[058 A4] api_service cannot DELETE');
select is(tests.err_as('api_service', $$truncate app.terms_acceptance$$), '42501', '[058 A4] api_service cannot TRUNCATE');
select is(tests.err_as('service_role', $$delete from app.terms_acceptance$$), '42501', '[058 A4] service_role cannot DELETE');
select is(tests.err($$update app.terms_acceptance set terms_version = 'x'$$), 'SM014', '[058 A4] even the owner cannot UPDATE a row');
select is(tests.err($$delete from app.terms_acceptance where adult_id = tests.uid('hal')$$), 'SM014', '[058 A4] even the owner cannot DELETE a row');
select is(tests.err($$truncate app.terms_acceptance$$), 'SM014', '[058 A4] even the owner cannot TRUNCATE');

-- ---------------------------------------------------------------------------------------------------------
-- 4. The row goes with the adult's account, and only then
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('olga', $$select app.accept_terms('account.terms.placeholder.v1')$$), 'none', '[058 A4] Olga accepts');
select is(tests.q($$select count(*) from app.terms_acceptance where adult_id = tests.uid('olga')$$), '1', '[058 A4] Olga has a row');
select is(tests.q($$with d as (delete from auth.users where id = tests.uid('olga') returning 1) select count(*) from d$$), '1',
  '[058 A4] her account can still be deleted');
select is(tests.q($$select count(*) from app.terms_acceptance where adult_id = tests.uid('olga')$$), '0', '[058 A4] ... and her row went with it');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The cascade exception stays with the two tables it names (058 security review)
-- ---------------------------------------------------------------------------------------------------------
-- A delete from inside another trigger is what the exception lets through for consent_event and
-- terms_acceptance. The audit trail must still refuse it.
create temp table t058_nested (x int);
create function pg_temp.t058_nested_delete() returns trigger language plpgsql as
  $f$ begin delete from audit.entry; return new; end $f$;
create trigger t058_nested_delete after insert on t058_nested
  for each row execute function pg_temp.t058_nested_delete();
select isnt(tests.q($$select count(*) from audit.entry$$), '0', '[058] there are audit entries to try to delete');
select throws_ok($$insert into t058_nested values (1)$$, 'SM014', null,
  '[058] a delete from inside another trigger is still refused on audit.entry');

select * from finish();
rollback;
