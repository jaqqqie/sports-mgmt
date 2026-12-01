-- 055_record_consent.sql  (FR-034, Principle VII; data-model §3.10, §6.2)
begin;
select plan(9);

select tests.seed_or_diag();

select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.record_consent(tests.installation('olga', 5), false, 'push.guardian_notices.v1')$$), 'none',
  '[FR-034] an adult records a "no" for a phone that has no registration');
select is(tests.q($$select channel::text || '/' || purpose::text || '/' || granted::text || '/' || wording_version || '/' || (adult_id = tests.uid('olga'))::text
                      from app.consent_event where installation_id = tests.installation('olga', 5)$$),
  'push/guardian_notices/false/push.guardian_notices.v1/true', '[FR-034] the row is push, guardian_notices, granted=false, owned by the caller');
select is(tests.q($$select count(*) from app.push_registration where installation_id = tests.installation('olga', 5)$$), '0',
  '[FR-034] no push registration was created');
select is(tests.err($$select app.record_consent(tests.installation('olga', 5), false, '  ')$$), 'SM009', '[§3.10] blank wording is refused');
select is(tests.err($$select app.record_consent(null, false, 'push.guardian_notices.v1')$$), 'SM009', '[§3.10] no installation is refused');

select is(tests.err_as('nina', $$select app.record_consent(gen_random_uuid(), false, 'push.guardian_notices.v1')$$), 'SM008',
  '[API: profile gate] no profile: SM008');
select is(tests.err_as('anon', $$select app.record_consent(gen_random_uuid(), false, 'push.guardian_notices.v1')$$), '42501', '[FR-028] anon cannot record consent');
select is(tests.err_as('api_service', $$select app.record_consent(gen_random_uuid(), false, 'push.guardian_notices.v1')$$), '42501', '[§6.2] api_service cannot either');

-- append-only and own-adult only: Olga cannot see or change Alice's records, nobody can update or delete
select tests.authenticate_as_adult('alice');
select tests.err($$select app.record_consent(tests.installation('alice'), false, 'push.guardian_notices.v1')$$);
select tests.authenticate_as_adult('olga');
select is(tests.q($$select count(*) from app.consent_event where adult_id <> tests.uid('olga')$$)
          || '/' || tests.err($$update app.consent_event set granted = true$$)
          || '/' || tests.err($$delete from app.consent_event$$), '0/42501/42501',
  '[Principle VII] an adult sees only their own consent records and cannot update or delete any');

select * from finish();
rollback;
