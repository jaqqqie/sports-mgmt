-- 058_mfa_attestation.sql  (T010, tests-first; FR-006..FR-011, US1-3..US1-6, US3-1, US3-5, SI-2, SC-005)
-- The app.mfa_* functions the API calls as api_service, WITHOUT user claims, after it verified the caller's JWT and
-- after gotrue accepted a factor or a verify (data-model 002 §6.3). The tests play the API: every call runs as api_service
-- with the ids passed explicitly. Every refusal is a SQLSTATE; a wrong code is NEVER an exception (the failure row must commit).
-- World: hal (passkey, fresh), ida (TOTP, fresh), dana (passkey, fresh), jon (admin of Mustangs, NO factor), kim, olga (no role).
begin;
select plan(64);

select tests.seed_world_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. my_mfa_status (self; no check needed): the Admin gate reads it (US1-3, US1-6)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select pg_get_function_result('app.my_mfa_status()'::regprocedure)$$),
  'TABLE(admin_org_count integer, factor_kind app.mfa_kind, check_fresh boolean, check_expires_at timestamp with time zone, locked_until timestamp with time zone, admin_league_count integer)',
  '[US1-6, 008b §3.2] my_mfa_status returns admin org count, factor kind, freshness and expiry, lockout, and the league count');
select is(tests.q_as('hal', $$select admin_org_count || '/' || factor_kind::text || '/' || check_fresh::text || '/' || (check_expires_at = now() + interval '7 days')::text
                                     || '/' || coalesce(locked_until::text, '-') from app.my_mfa_status()$$),
  '1/passkey/true/true/-', '[FR-007] hal: one admin org, a passkey, fresh, the check lasts 7 days from when it passed, not locked');
select is(tests.q_as('ida', $$select admin_org_count || '/' || factor_kind::text || '/' || check_fresh::text from app.my_mfa_status()$$), '2/totp/true',
  '[US1-6] ida: two admin orgs, an authenticator app, fresh');
select is(tests.q_as('hal_stale', $$select check_fresh::text from app.my_mfa_status()$$), 'false', '[FR-007] a check 7 days + 1 minute old is not fresh');
select is(tests.q_as('jon', $$select admin_org_count || '/' || coalesce(factor_kind::text, '-') || '/' || check_fresh::text from app.my_mfa_status()$$),
  '1/-/false', '[US1-3] jon: an admin with no factor: the gate shows setup');
select is(tests.q_as('kim', $$select admin_org_count || '/' || factor_kind::text from app.my_mfa_status()$$), '0/passkey',
  '[FR-017] kim holds no admin role any more (0 orgs) although her passkey remains');
select is(tests.err_as('anon', $$select * from app.my_mfa_status()$$), '42501', '[FR-006] anon cannot read MFA status');

-- ---------------------------------------------------------------------------------------------------------
-- 2. mfa_record_enrollment (FR-009, FR-011, US1-4, US1-5)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
   (tests.uid('jon:unverified'), tests.uid('jon'), 'webauthn', 'unverified', now() - interval '1 minute', now() - interval '1 minute'),
   (tests.uid('jon:foreign'),    tests.uid('hal'), 'webauthn', 'verified',   now() - interval '1 minute', now() - interval '1 minute'),
   (tests.uid('jon:totp'),       tests.uid('jon'), 'totp',     'verified',   now() - interval '1 minute', now() - interval '1 minute'),
   (tests.uid('jon:factor'),     tests.uid('jon'), 'webauthn', 'verified',   now() - interval '1 minute', now() - interval '1 minute')$$);
select is(tests.q($$select count(*) from auth.mfa_factors where user_id in (tests.uid('jon'), tests.uid('hal')) and id in
                     (tests.uid('jon:unverified'), tests.uid('jon:foreign'), tests.uid('jon:totp'), tests.uid('jon:factor'))$$), '4',
  'fixture: gotrue rows for the refusal cases (unverified, someone else''s, wrong type) and the good one; every column explicit (spike S3)');

select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('hal'), tests.session_id('hal'), tests.uid('hal:factor'), 'passkey')$$), 'SM020',
  '[FR-009] hal already holds an active factor: SM020 mfa_already_enrolled');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('olga'), tests.session_id('olga'), tests.uid('jon:factor'), 'passkey')$$), 'SM019',
  '[FR-006] olga holds no admin role: SM019 not_admin (nothing to protect, nothing recorded)');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('kim'), tests.session_id('kim'), tests.uid('kim:factor'), 'passkey')$$) in ('SM019', 'SM020'), true,
  '[FR-017] kim, removed, cannot enrol a factor for a role she no longer holds (SM019; she already has one so SM020 is the other honest answer)');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('hal'), tests.uid('jon:factor'), 'passkey')$$), 'SM001',
  '[FR-007, data-model 002 §6.3] a session that is not jon''s: SM001');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), gen_random_uuid(), tests.uid('jon:factor'), 'passkey')$$), 'SM001',
  '[FR-007, FR-017] a session that does not exist (signed out): SM001');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:unverified'), 'passkey')$$), 'SM009',
  '[FR-009, data-model 002 §6.3] a gotrue factor that is not verified: SM009');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:foreign'), 'passkey')$$), 'SM009',
  '[FR-009, Principle I] a verified factor that belongs to someone else (hal): SM009');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:totp'), 'passkey')$$), 'SM009',
  '[FR-009] a totp factor recorded as a passkey: SM009 (webauthn <-> passkey, totp <-> totp)');
select is(tests.q($$select count(*) from app.mfa_factor where adult_id = tests.uid('jon')$$), '0',
  '[US1-3] every refusal left nothing behind: no factor for jon');
select is(tests.err_as('jon', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:factor'), 'passkey')$$), '42501',
  '[FR-006, SC-005] jon cannot attest his own enrolment: only api_service can');
select is(tests.err_as('hal', $$select app.mfa_record_check(tests.uid('hal'), tests.session_id('hal', 'nocheck'), tests.uid('hal:factor'))$$), '42501',
  '[FR-006, SC-005] hal cannot attest his own check: no user-level SQL can');

-- An enrolment adopts only the adult's ONLY gotrue factor (app.mfa_enrollable_factor); the API deletes the others first.
select tests.err($$delete from auth.mfa_factors where user_id = tests.uid('jon') and id <> tests.uid('jon:factor')$$);
select tests.mark();
select is(tests.q_as('api_service', $$select (app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:factor'), 'passkey') is not null)::text$$), 'true',
  '[US1-4, FR-009] jon enrols a passkey: the call returns the factor id');
select is(tests.q($$select kind::text || '/' || status::text || '/' || (auth_factor_id = tests.uid('jon:factor'))::text || '/' || (removed_at is null)::text
                      from app.mfa_factor where adult_id = tests.uid('jon')$$), 'passkey/active/true/true', '[FR-009] the factor is recorded active, tied to gotrue''s factor id');
select is(tests.q($$select count(*) from app.mfa_check c join app.mfa_factor f on f.id = c.factor_id
                      where c.adult_id = tests.uid('jon') and c.session_id = tests.session_id('jon') and c.passed_at = now() and f.status = 'active'$$), '1',
  '[US1-4] the session that enrolled counts as checked (with the new factor)');
select is(tests.q_as('jon', $$select authz.mfa_fresh()$$), 'false',
  '[FR-007, data-model 002 §5.1] our check alone is not enough: gotrue''s amr claim for the session must exist too (clause 4)');
select tests.err($$select tests.pass_mfa('jon')$$);
select is(tests.q_as('jon', $$select authz.mfa_fresh()$$) || '/' || tests.q_as('jon', $$select count(*) from app.organization$$), 'true/1',
  '[US1-7] with gotrue''s claim in place jon is fresh and reads Mustangs (the org page after setup)');
select is(tests.err_as('api_service', $$select app.mfa_record_enrollment(tests.uid('jon'), tests.session_id('jon'), tests.uid('jon:factor'), 'passkey')$$), 'SM020',
  '[FR-009] enrolling again: SM020');
select is(tests.qrows($$select recipient || ':' || kind || ':' || audience from tests.new_admin_notices()$$),
  tests.srt('dana:admin_mfa_enrolled:admin', 'jon:admin_mfa_enrolled:subject'), '[FR-019] dana (jon''s co-admin) and jon are told');

-- ---------------------------------------------------------------------------------------------------------
-- 3. mfa_record_check (FR-007)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('api_service', $$select app.mfa_record_check(tests.uid('hal'), tests.session_id('hal', 'nocheck'), tests.uid('hal:factor'))$$), '0/0/-',
  '[data-model 002 §3.8, §5.6] a passed check is a sign-in step, not a change: no audit entry');
select is(tests.q($$select count(*) from app.mfa_check where session_id = tests.session_id('hal', 'nocheck') and passed_at = now() and adult_id = tests.uid('hal')$$), '1',
  '[FR-007] the check is recorded for that session, now');
select is(tests.q_as('hal_nocheck', $$select authz.mfa_fresh()$$), 'false', '[FR-007, data-model 002 §5.1] again our row alone is not enough: no gotrue claim for this session yet');
select tests.err($$select tests.pass_mfa('hal', 'nocheck')$$);
select is(tests.q_as('hal_nocheck', $$select authz.mfa_fresh()$$) || '/' || tests.q_as('hal_nocheck', $$select count(*) from app.organization$$), 'true/1',
  '[FR-007] with both records, the second session is fresh');
select is(tests.err_as('api_service', $$select app.mfa_record_check(tests.uid('hal'), tests.session_id('hal', 'nocheck'), tests.uid('hal:factor'))$$), 'none',
  '[FR-007] a re-check upserts (one row per session, no duplicate-key error)');
select is(tests.q($$select count(*) from app.mfa_check where session_id = tests.session_id('hal', 'nocheck')$$), '1', '[FR-007] ... one row');
select is(tests.err_as('api_service', $$select app.mfa_record_check(tests.uid('hal'), tests.session_id('hal', 'nocheck'), tests.uid('ida:factor'))$$), 'SM001',
  '[FR-007, Principle I] a factor that is not hal''s active factor: SM001');
select is(tests.err_as('api_service', $$select app.mfa_record_check(tests.uid('hal'), tests.session_id('ida'), tests.uid('hal:factor'))$$), 'SM001',
  '[FR-007] a session that is not hal''s: SM001');
select is(tests.err_as('api_service', $$select app.mfa_record_check(tests.uid('olga'), tests.session_id('olga'), tests.uid('hal:factor'))$$), 'SM001', '[FR-007] olga has no factor: SM001');
select tests.err($$select count(*) from ops.reset_mfa(tests.uid('kim'))$$);
select is(tests.err_as('api_service', $$select app.mfa_record_check(tests.uid('kim'), tests.session_id('kim'), tests.uid('kim:factor'))$$), 'SM001',
  '[FR-010] a factor that was removed (reset) is not a trusted factor: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Lockout: mfa_lock_state, mfa_record_failure (FR-008, US3-5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('api_service', $$select coalesce(app.mfa_lock_state(tests.uid('ida'))::text, '-')$$), '-', '[FR-008] ida is not locked');
select is(tests.q_as('api_service', $$select count(*) filter (where app.mfa_record_failure(tests.uid('ida'), 'mfa') is null) from generate_series(1, 4)$$), '4',
  '[FR-008] failures 1..4 within 15 minutes return no lock');
select is(tests.q_as('api_service', $$select coalesce(app.mfa_lock_state(tests.uid('ida'))::text, '-')$$), '-', '[FR-008] four failures do not lock');
select is(tests.q($$select count(*) from app.mfa_failure where adult_id = tests.uid('ida')$$), '4', '[FR-008] each failure committed as its own row (no exception was raised)');
select is(tests.q_as('api_service', $$select (app.mfa_record_failure(tests.uid('ida'), 'mfa') = now() + interval '15 minutes')::text$$), 'true',
  '[FR-008] the 5th failure locks until the 5th-most-recent failure + 15 minutes');
select is(tests.q_as('api_service', $$select (app.mfa_lock_state(tests.uid('ida')) = now() + interval '15 minutes')::text$$), 'true', '[FR-008] mfa_lock_state reports the same');
select is(tests.q($$select count(*) filter (where caused_lockout) || '/' || count(*) from app.mfa_failure where adult_id = tests.uid('ida')$$), '1/5',
  '[FR-008, data-model 002 §3.9] only the failure that reached 5 is marked caused_lockout');
select is(tests.q_as('ida', $$select (locked_until = now() + interval '15 minutes')::text from app.my_mfa_status()$$), 'true', '[US3-5] the admin''s own status says when the lock ends');
select is(tests.q_as('api_service', $$select coalesce(app.mfa_lock_state(tests.uid('hal'))::text, '-')$$), '-', '[FR-008] the limit is per admin: hal is not locked by ida''s failures');
select is(tests.err_as('api_service', $$select app.mfa_record_failure(tests.uid('ida'), 'bogus')$$) in ('SM009', '23514'), true, '[FR-008] a failure kind is mfa');
select is(tests.err_as('ida', $$select app.mfa_record_failure(tests.uid('ida'), 'mfa')$$), '42501', '[FR-008] a user cannot write (or clear) their own failures');
select is(tests.err_as('ida', $$select app.mfa_lock_state(tests.uid('ida'))$$), '42501', '[FR-008] ... nor read the lock through SQL: the API tells them');
select is(tests.err_as('anon', $$select app.mfa_lock_state(tests.uid('ida'))$$), '42501', '[FR-008] anon cannot either');

-- the window: failures older than 15 minutes do not count; the lock ends 15 minutes after the 5th most recent failure
select tests.err($$delete from app.mfa_failure where adult_id = tests.uid('dana')$$);
select tests.err($$insert into app.mfa_failure (adult_id, failed_at, kind) select tests.uid('dana'), now() - interval '16 minutes', 'mfa' from generate_series(1, 4)$$);
select is(tests.q_as('api_service', $$select coalesce(app.mfa_record_failure(tests.uid('dana'), 'mfa')::text, '-')$$), '-',
  '[FR-008] four failures 16 minutes ago plus one now: not locked (5 in 15 minutes is the limit)');
select tests.err($$update app.mfa_failure set failed_at = now() - interval '14 minutes 59 seconds' where adult_id = tests.uid('dana')$$);
select is(tests.q_as('api_service', $$select (app.mfa_lock_state(tests.uid('dana')) = now() + interval '1 second')::text$$), 'true',
  '[FR-008] five failures 14 min 59 s ago: still locked, for one more second');
select tests.err($$update app.mfa_failure set failed_at = now() - interval '15 minutes 1 second' where adult_id = tests.uid('dana')$$);
select is(tests.q_as('api_service', $$select coalesce(app.mfa_lock_state(tests.uid('dana'))::text, '-')$$), '-',
  '[FR-008] five failures 15 min 1 s ago: the lock has ended and they fall outside the window');

-- ---------------------------------------------------------------------------------------------------------
-- 5. mfa_active_auth_factor and mfa_trusted_auth_factor_ids (the API challenges, and cleans stale gotrue factors)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('api_service', $$select (auth_factor_id = tests.uid('ida:factor'))::text || '/' || kind::text from app.mfa_active_auth_factor(tests.uid('ida'))$$), 'true/totp',
  '[FR-007] the active factor of ida: gotrue id and kind');
select is(tests.q_as('api_service', $$select count(*) from app.mfa_active_auth_factor(tests.uid('olga'))$$), '0', '[FR-009] an adult without a factor has none');
select is(tests.q_as('api_service', $$select count(*) from app.mfa_active_auth_factor(tests.uid('kim'))$$), '0', '[FR-010] a factor that was reset is not active (kim''s, above)');
select is(tests.qrows_as('api_service', $$select (x = tests.uid('ida:factor'))::text from app.mfa_trusted_auth_factor_ids(tests.uid('ida')) x$$), 'true',
  '[R7] exactly the active factor''s gotrue id is trusted');
select is(tests.qrows_as('api_service', $$select x::text from app.mfa_trusted_auth_factor_ids(tests.uid('olga')) x$$), '<none>', '[R7] nothing is trusted for an adult without a factor (every gotrue factor of theirs is stale)');
select is(tests.err_as('ida', $$select * from app.mfa_active_auth_factor(tests.uid('ida'))$$), '42501', '[FR-006] not readable through user-level SQL');
select is(tests.err_as('ida', $$select * from app.mfa_trusted_auth_factor_ids(tests.uid('ida'))$$), '42501', '[FR-006] ... neither is the trusted-factor list');

-- ---------------------------------------------------------------------------------------------------------
-- 6. mfa_cleanup (data-model 002 §3.8, §3.9)
-- ---------------------------------------------------------------------------------------------------------
select tests.err($$select tests.revoke_session('ida', 'main')$$);
select tests.err($$insert into app.mfa_failure (adult_id, failed_at, kind) values (tests.uid('jon'), now() - interval '25 hours', 'mfa'), (tests.uid('jon'), now() - interval '23 hours', 'mfa')$$);
select tests.err($$insert into app.mfa_check (session_id, adult_id, factor_id, passed_at)
                    select tests.session_id('jon', 'old'), tests.uid('jon'), f.id, now() - interval '6 days 23 hours' from app.mfa_factor f where f.adult_id = tests.uid('jon') and f.status = 'active'$$);
select tests.err($$select tests._ensure_session('jon', 'old')$$);
select is(tests.q($$select count(*) from app.mfa_check where session_id in (tests.session_id('ida'), tests.session_id('hal', 'stale'), tests.session_id('jon', 'old'), tests.session_id('hal'))$$), '4',
  'fixture: checks of ida (her session is gone: signed out), hal main, hal stale (7 d + 1 min) and jon old (6 d 23 h); ida''s row remains although her session was revoked (no foreign key)');
select is(tests.err_as('ida', $$select app.mfa_cleanup()$$), '42501', '[FR-006] users cannot run the cleanup');
select is(tests.err_as('api_service', $$select app.mfa_cleanup()$$), 'none', '[data-model 002 §6.3] the API''s daily maintenance runs it as api_service');
select is(tests.qrows($$select s::text from (select 'ida_orphan' as s where exists (select 1 from app.mfa_check where adult_id = tests.uid('ida'))
                            union all select 'hal_stale' where exists (select 1 from app.mfa_check where session_id = tests.session_id('hal', 'stale'))
                            union all select 'hal_main' where exists (select 1 from app.mfa_check where session_id = tests.session_id('hal'))
                            union all select 'jon_old' where exists (select 1 from app.mfa_check where session_id = tests.session_id('jon', 'old'))) t$$),
  tests.srt('hal_main', 'jon_old'),
  '[data-model 002 §3.8] cleanup deletes checks whose session is gone (ida) or older than 7 days (hal stale) and keeps the live ones (hal main, jon 6 d 23 h)');
select is(tests.q($$select count(*) || '/' || count(*) filter (where failed_at < now() - interval '24 hours') from app.mfa_failure where adult_id = tests.uid('jon')$$), '1/0',
  '[data-model 002 §3.9] failures older than 24 hours are deleted, newer ones kept');

select * from finish();
rollback;
