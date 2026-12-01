-- 060_consent.sql  (T022, tests-first; FR-034, Principle VII, research R10)
-- consent_event is append-only; push is dispatched only on a latest "yes" per phone; dispatch_claim marks the rest
-- skipped_no_consent. Source: data-model §3.10, §3.11, §6.2; contracts/push.md "Delivery lifecycle" step 2.
begin;
select plan(21);

select tests.seed_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. Append-only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('alice',        $$update app.consent_event set granted = false$$), '42501', '[Principle VII] authenticated cannot UPDATE consent_event');
select is(tests.err_as('alice',        $$delete from app.consent_event$$), '42501', '[Principle VII] authenticated cannot DELETE consent_event');
select is(tests.err_as('alice',        $$insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
                                          values (tests.uid('alice'), 'push', 'guardian_notices', tests.installation('alice'), true, 'x')$$), '42501',
  '[Principle VII] consent is written only by the commands, never directly');
select is(tests.err_as('api_service',  $$update app.consent_event set granted = false$$), '42501', '[Principle VII] the dispatcher cannot change consent');
select is(tests.err_as('service_role', $$delete from app.consent_event$$), '42501', '[Principle VII] service_role cannot delete consent');
select is(tests.err($$update app.consent_event set granted = false$$), 'SM014', '[Principle VII] even the owner cannot UPDATE a consent row');
select is(tests.err($$delete from app.consent_event where adult_id = tests.uid('alice')$$), 'SM014', '[Principle VII] even the owner cannot DELETE a consent row');
-- cascade on adult deletion is allowed (trigger depth > 1)
select tests.authenticate_as_adult('olga');
select tests.err($$select app.register_push(tests.installation('olga'), tests.push_token('olga'), 'ios', 'push.guardian_notices.v1')$$);
select tests.become_owner();
select is(tests.q($$select count(*) from app.consent_event where adult_id = tests.uid('olga')$$), '1', '[Principle VII] Olga has a consent record');
select is(tests.q($$with d as (delete from auth.users where id = tests.uid('olga') returning 1)
                      select (select count(*) from app.consent_event where adult_id = tests.uid('olga')) || '/' || count(*) from d$$), '1/1', '[data-model §3.10] deleting an account cascades through consent_event');
select is(tests.q($$select count(*) from app.consent_event where adult_id = tests.uid('olga')$$), '0', '[data-model §3.10] ... and its consent rows went with the adult');

-- ---------------------------------------------------------------------------------------------------------
-- 2. dispatch_claim (api_service only)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('alice');
select is(tests.err($$select * from app.dispatch_claim(10)$$), '42501', '[data-model §6.2] an adult cannot claim outbox rows');
select tests.become_owner();
-- Alice (granted, 1 phone), Gus (registered with consent in the seed, then no-consent phone 2), Bob (opted out)
select tests.authenticate_as_adult('gus');
select tests.err($$select app.register_push(tests.installation('gus', 2), tests.push_token('gus', 2), 'android', null)$$);   -- registered, never consented
select tests.authenticate_as_adult('bob');
select tests.err($$select app.unregister_push(tests.installation('bob'), true)$$);                                         -- opted out (row deleted)
select tests.err($$select app.register_push(tests.installation('bob'), tests.push_token('bob'), 'ios', null)$$);           -- phone back, no wording: latest consent is NO
select tests.become_owner();
select tests.mark();
-- one notice for each of Alice, Gus, Bob: Dana edits C3? no. Use C1: Alice manages, Bob is a guardian; Gus has no access.
-- Notices to alice/bob come from Alice/Bob edits; Gus' phones get notices through the hand-off of his own re-add.
select tests.authenticate_as_adult('bob');
select tests.err($$select app.update_child(tests.child_id('C1'), '{"firstName":"C1b"}'::jsonb)$$);              -- notice to Alice
select tests.authenticate_as_adult('alice');
select tests.err($$select app.update_child(tests.child_id('C1b'), '{"firstName":"C1a"}'::jsonb)$$);             -- notice to Bob
select tests.err($$select tests.add_guardian('C1a', 'alice', 'gus', 'grandparent', 'gus3')$$);                  -- notices to Bob (+Gus subject)
select tests.become_owner();
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox() where notice_kind = 'child_updated'$$),
  tests.srt('alice:pending', 'bob:pending'),
  '[FR-024, §3.13] queued rows exist for Alice and Bob (consent is checked at dispatch, not at insert)');

select is(tests.q($$select count(*) from app.push_outbox where status <> 'pending'$$), '0', '[§3.11] nothing is sent or skipped before the dispatcher runs');
select is(tests.q_as('api_service', $$select count(*) from app.dispatch_claim(100)$$) ~ '^[0-9]+$', true, '[data-model §6.2] api_service can claim');
select is(tests.qrows($$select u.raw_user_meta_data ->> 'test_identifier' || ':' || o.status::text
                          from app.push_outbox o join app.push_registration r on r.id = o.push_registration_id
                          join auth.users u on u.id = r.adult_id where o.id not in (select id from tests.seen_outbox)
                           and o.notice_id in (select id from app.notice where kind = 'child_updated')
                           and r.adult_id = tests.uid('bob')$$), 'bob:skipped_no_consent',
  '[FR-034, Principle VII] Bob''s latest consent is a no: his queued push is marked skipped_no_consent and nothing is sent');
select is(tests.qrows($$select u.raw_user_meta_data ->> 'test_identifier' || ':' || o.status::text
                          from app.push_outbox o join app.push_registration r on r.id = o.push_registration_id
                          join auth.users u on u.id = r.adult_id where o.id not in (select id from tests.seen_outbox)
                           and r.id = (select id from app.push_registration where installation_id = tests.installation('gus', 2))$$),
  tests.srt('gus:skipped_no_consent', 'gus:skipped_no_consent'),
  '[Principle VII] a phone that never consented is skipped for each of the two notices Gus received (awaiting, confirmed)');
select is(tests.qrows($$select u.raw_user_meta_data ->> 'test_identifier' || ':' || (o.status::text <> 'skipped_no_consent')::text
                          from app.push_outbox o join app.push_registration r on r.id = o.push_registration_id
                          join auth.users u on u.id = r.adult_id where o.id not in (select id from tests.seen_outbox)
                           and o.notice_id in (select id from app.notice where kind = 'child_updated')
                           and r.adult_id = tests.uid('alice')$$), 'alice:true',
  '[Principle VII] Alice''s granted consent: her row is not skipped');

-- Claim output for the consenting phone
select tests.mark();
select tests.authenticate_as_adult('bob');
select tests.err($$select app.update_child(tests.child_id('C1a'), '{"firstName":"C1c"}'::jsonb)$$);
select is(tests.q_as('api_service', $$select count(*) from app.dispatch_claim(100) where expo_push_token = tests.push_token('alice') and consent_granted$$), '1',
  '[contracts/push.md] the claim returns the token and consent_granted = true for Alice''s phone');
select is(tests.q_as('api_service', $$select count(*) from app.dispatch_claim(100) where expo_push_token = tests.push_token('bob') and consent_granted$$), '0',
  '[Principle VII] and never a granted row for Bob''s phone');

-- opt back in, latest consent wins
select tests.authenticate_as_adult('bob');
select tests.err($$select app.register_push(tests.installation('bob'), tests.push_token('bob'), 'ios', 'push.guardian_notices.v1')$$);
select tests.become_owner();
select is(tests.q($$select granted::text from app.consent_event where adult_id = tests.uid('bob') and installation_id = tests.installation('bob') order by id desc limit 1$$), 'true',
  '[Principle VII] the latest row per phone decides: a new yes after the no');

-- due time and limit
select tests.mark();
select tests.err($$select tests.add_guardian('C1a', 'alice', 'olga2', 'mother')$$);
select tests.become_owner();
select tests.err($$update app.push_outbox set next_attempt_at = now() + interval '1 hour'$$);
select is(tests.q_as('api_service', $$select count(*) from app.dispatch_claim(100) where outbox_id in (select id from app.push_outbox where next_attempt_at > now())$$), '0',
  '[contracts/push.md] rows not yet due are not claimed');

select * from finish();
rollback;
