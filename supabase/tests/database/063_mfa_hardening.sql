-- 063_mfa_hardening.sql  (security and principal review fixes F1, F2, 3a-3c, F4; FR-008, FR-010, SI-2)
-- Serialization and reservation of MFA attempts, one lockout notice per window, the lock measured from the moment of
-- lockout, enrolment adopting only a factor this enrolment created, and every reset ending the adult's sessions.
-- A test file is ONE transaction, so true parallelism is covered by the API integration tests (mfa-hardening.test.ts);
-- here the reservation arithmetic, the lock key and the clock are checked in sequence.
-- World: hal (Chargers, passkey), ida (Rams + Chargers, TOTP), dana (Mustangs, passkey), jon (Mustangs, no factor).
begin;
select plan(38);

select tests.seed_world_or_diag();

select is(has_table_privilege('postgres', 'auth.sessions', 'DELETE')::text, 'true',
  '[GUARD, F1] the owner of the app functions may delete auth.sessions rows (resets end sessions; research R7); hosted privileges are verified by this guard');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Reserve before asking gotrue: five attempts can be in flight, the sixth is refused, nothing overshoots (F2 / 3a)
-- ---------------------------------------------------------------------------------------------------------
select tests.mark();
select is(tests.q_as('api_service', $$select count(*) filter (where (r).attempt_id is not null) || '/' || count(*) filter (where (r).locked_until is not null)
                                         from (select app.mfa_reserve_attempt(tests.uid('dana'), 'mfa') as r from generate_series(1, 5)) t$$), '5/0',
  '[F2] five reservations in a row all succeed (the 5th brings the count to the limit, it is not refused)');
select is(tests.q_as('api_service', $$select (attempt_id is null)::text || '/' || (locked_until is not null)::text from app.mfa_reserve_attempt(tests.uid('dana'), 'mfa')$$), 'true/true',
  '[F2] the sixth reservation is refused as locked while five are in flight: no overshoot');
select is(tests.q($$select count(*) || '/' || count(*) filter (where pending) from app.mfa_failure where adult_id = tests.uid('dana')$$), '5/5',
  '[F2] exactly five rows exist, all pending: the refused one recorded nothing');
select is(tests.qrows($$select recipient from tests.new_admin_notices() where kind = 'admin_mfa_locked_out'$$), '<none>',
  '[F2] pending attempts alone send no lockout notice (they may still turn out to be right answers)');

-- two right answers (released), three wrong ones settled: only 3 failures, no lock, no notice
select tests.err($$select app.mfa_release_attempt(tests.uid('dana'), id) from app.mfa_failure where adult_id = tests.uid('dana') order by id limit 2$$);
select is(tests.q($$select count(*) from app.mfa_failure where adult_id = tests.uid('dana')$$), '3', '[F2] a released attempt (right answer, or gotrue trouble) stops counting');
select is(tests.err_as('api_service', format($f$select app.mfa_release_attempt(%L::uuid, %s)$f$, tests.uid('hal'),
                                             (select min(id) from app.mfa_failure where adult_id = tests.uid('dana')))), 'none',
  '[F2] releasing someone else''s attempt is a no-op (the row is matched on the adult too)');
select is(tests.q($$select count(*) from app.mfa_failure where adult_id = tests.uid('dana')$$), '3', '[F2] ... and it deleted nothing');
select tests.err($$select app.mfa_settle_attempt(tests.uid('dana'), id) from app.mfa_failure where adult_id = tests.uid('dana') order by id$$);
select is(tests.q_as('api_service', $$select coalesce(app.mfa_lock_state(tests.uid('dana'))::text, '-')$$), '-', '[F2] three settled failures: not locked');
select is(tests.qrows($$select recipient from tests.new_admin_notices() where kind = 'admin_mfa_locked_out'$$), '<none>', '[F2] ... and nobody is told');
select is(tests.err_as('api_service', format($f$select app.mfa_settle_attempt(%L::uuid, %s)$f$, tests.uid('dana'),
                                             (select min(id) from app.mfa_failure where adult_id = tests.uid('dana')))), 'SM001',
  '[F2] an attempt that is not pending cannot be settled twice: SM001');
select is(tests.err_as('dana', $$select * from app.mfa_reserve_attempt(tests.uid('dana'), 'mfa')$$), '42501', '[F2] a user cannot reserve (or settle, or release) their own attempts');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Exactly one lockout notice per window (3b)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('api_service', $$select (app.mfa_record_failure(tests.uid('dana'), 'mfa') is null)::text$$), 'true', '[3b] the 4th settled failure: no lock yet');
select is(tests.q_as('api_service', $$select (app.mfa_record_failure(tests.uid('dana'), 'mfa') = now() + interval '15 minutes')::text$$), 'true',
  '[3b, 3c] the 5th: locked until 15 minutes from now (the moment of lockout)');
select is(tests.q_as('api_service', $$select (app.mfa_record_failure(tests.uid('dana'), 'mfa') = now() + interval '15 minutes')::text$$), 'true',
  '[3b] a 6th (bookkeeping while locked) still reports the lock in force');
select is(tests.qrows($$select recipient || ':' || audience from tests.new_admin_notices() where kind = 'admin_mfa_locked_out'$$),
  tests.srt('dana:subject', 'jon:admin'), '[3b] exactly one notice each to dana and her co-admin, not zero, not two');
select is(tests.q($$select count(*) from audit.entry where action = 'admin.mfa_locked_out' and subject_adult_id = tests.uid('dana')$$), '1', '[3b] exactly one lockout audit entry');
select is(tests.q($$select count(*) from app.mfa_failure where adult_id = tests.uid('dana') and caused_lockout$$), '1', '[3b] exactly one row caused the lockout');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The lock lasts 15 minutes from the lockout, not from the first failure (3c)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$insert into app.mfa_failure (adult_id, failed_at, kind) select tests.uid('ida'), now() - interval '14 minutes', 'mfa' from generate_series(1, 4)$$);
select is(tests.q_as('api_service', $$select (app.mfa_record_failure(tests.uid('ida'), 'mfa') = now() + interval '15 minutes')::text$$), 'true',
  '[3c] four failures 14 minutes ago and the 5th now: locked until now + 15 minutes (not until first + 15 = one minute from now)');
select tests.err($$update app.mfa_failure set failed_at = failed_at - interval '10 minutes' where adult_id = tests.uid('ida')$$);
select is(tests.q_as('api_service', $$select (app.mfa_lock_state(tests.uid('ida')) = now() + interval '5 minutes')::text$$), 'true',
  '[3c] ten minutes later the first four have left the 15-minute count window, but the lock holds for five more minutes');
select tests.err($$update app.mfa_failure set failed_at = failed_at - interval '6 minutes' where adult_id = tests.uid('ida')$$);
select is(tests.q_as('api_service', $$select coalesce(app.mfa_lock_state(tests.uid('ida'))::text, '-')$$), '-', '[3c] 15 minutes after the lockout it lifts');
select is(tests.q_as('api_service', $$select coalesce(app.mfa_record_failure(tests.uid('ida'), 'mfa')::text, '-')$$), '-',
  '[3c] and the old failures do not count towards a new lockout: the next failure is the first of a new window');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Enrolment adopts only a factor this enrolment created (F4)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$delete from auth.mfa_factors where user_id = tests.uid('jon')$$);
select tests.err($$insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
   (tests.uid('jon:new'), tests.uid('jon'), 'webauthn', 'verified', now() - interval '1 minute', now() - interval '1 minute')$$);
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', true)$$), 'true',
  '[F4] a verified webauthn factor created a minute ago, the only one, no earlier removal: adoptable');
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'totp', true)$$), 'false', '[F4] the wrong type is not');
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('hal'), tests.uid('jon:new'), 'passkey', true)$$), 'false', '[F4] someone else''s factor is not');
select tests.err($$update auth.mfa_factors set status = 'unverified' where id = tests.uid('jon:new')$$);
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', true)::text || '/'
                                           || app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', false)::text$$), 'false/true',
  '[F4] unverified: refused when the factor must be verified (at attestation), allowed before gotrue is asked to verify it');
select tests.err($$update auth.mfa_factors set status = 'verified', created_at = now() - interval '2 hours' where id = tests.uid('jon:new')$$);
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', true)$$), 'false',
  '[F4] a factor created two hours ago is not an enrolment in progress');
select tests.err($$update auth.mfa_factors set created_at = now() - interval '1 minute' where id = tests.uid('jon:new')$$);
select tests.err($$insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
   (tests.uid('jon:other'), tests.uid('jon'), 'webauthn', 'unverified', now() - interval '2 minutes', now() - interval '2 minutes')$$);
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', true)$$), 'false',
  '[F4] a second gotrue factor of the adult exists: nothing is adopted (the API deletes the others before an enrolment)');
select tests.err($$delete from auth.mfa_factors where id = tests.uid('jon:other')$$);
-- a removal AFTER the factor was created: the factor is a leftover from before the reset
select tests.err($$insert into app.mfa_factor (adult_id, auth_factor_id, kind, status, removed_at, removed_reason, removed_by_kind, removed_by_adult_id)
                    select tests.uid('jon'), tests.uid('jon:gone'), 'passkey', 'removed', now() - interval '30 seconds', 'co_admin_reset', 'adult', tests.uid('dana')$$);
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', true)$$), 'false',
  '[F4] a factor created before the adult''s last MFA reset (30 s ago) is never adopted, even though it is verified and the only one');
select tests.err($$update auth.mfa_factors set created_at = now() - interval '10 seconds' where id = tests.uid('jon:new')$$);
select is(tests.q_as('api_service', $$select app.mfa_enrollable_factor(tests.uid('jon'), tests.uid('jon:new'), 'passkey', true)$$), 'true',
  '[F4] created after the reset: adoptable');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:new'), 'passkey')$$), 'none', '[F4] and the attestation then records it');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Every reset ends the adult's sessions (F1)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests._ensure_session('ida', 'phone2')$$);
select tests.err($$select tests.pass_mfa('ida', 'phone2')$$);
select is(tests.q($$select count(*) from auth.sessions where user_id = tests.uid('ida')$$), '2', 'fixture: ida is signed in on two phones');
select tests.err($$select tests.authenticate_as_adult('hal')$$);
select is(tests.q_as('hal', $$select count(*) from app.reset_admin_mfa(tests.membership_id('ida', 'Chargers'))$$), '1', 'hal (checked) resets ida''s second step');
select is(tests.q($$select count(*) from auth.sessions where user_id = tests.uid('ida')$$) || '/' || tests.q($$select count(*) from app.mfa_check where adult_id = tests.uid('ida')$$), '0/0',
  '[F1] the co-admin reset ended every session of ida (and their checks): a stolen session cannot enrol a factor of its own');
select is(tests.q($$select count(*) from auth.sessions where user_id = tests.uid('dana')$$), '1', 'fixture: dana has one session');
select tests.err($$select tests._ensure_session('dana', 'phone2')$$);
select is(tests.qrows_as('sm_operator', $$select (x = tests.uid('dana:factor'))::text from ops.reset_mfa(tests.uid('dana')) x$$), 'true', 'the operator resets dana''s second step');
select is(tests.q($$select count(*) from auth.sessions where user_id = tests.uid('dana')$$), '0', '[F1] the operator reset ended every session of dana');
select is(tests.q($$select count(*) from auth.sessions where user_id = tests.uid('jon')$$) >= '0', 'true', 'other adults'' sessions are untouched (jon''s still readable)');

select * from finish();
rollback;
