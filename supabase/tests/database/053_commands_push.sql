-- 053_commands_push.sql  (T022, tests-first; FR-024, FR-034, Principle VII)
-- Push registration commands and the outbox rows notices create. Source: data-model §3.9, §3.10, §3.11, §6.2.
begin;
select plan(31);

select tests.seed_or_diag();

-- ---------------------------------------------------------------------------------------------------------
-- 1. register_push (FR-024, FR-034)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('olga');
select is(tests.err($$select app.register_push(tests.installation('olga'), tests.push_token('olga'), 'ios', 'push.guardian_notices.v1')$$), 'none',
  '[FR-024] an adult registers a phone');
select is(tests.q($$select platform::text || '/' || (adult_id = tests.uid('olga'))::text from app.push_registration where installation_id = tests.installation('olga')$$), 'ios/true',
  '[FR-024] the registration belongs to the caller');
select is(tests.q($$select channel::text || '/' || purpose::text || '/' || granted::text || '/' || wording_version || '/' || (installation_id = tests.installation('olga'))::text
                      from app.consent_event where adult_id = tests.uid('olga')$$), 'push/guardian_notices/true/push.guardian_notices.v1/true',
  '[FR-034, Principle VII] the yes is stored per adult, phone, channel and purpose with the wording version');
select is(tests.err($$select app.register_push(tests.installation('olga'), tests.push_token('olga', 2), 'android', null)$$), 'none',
  '[FR-024] re-registering the same phone updates the row (token refresh, no consent sent)');
select is(tests.q($$select count(*) from app.push_registration where adult_id = tests.uid('olga')$$) || '/' || tests.q($$select count(*) from app.consent_event where adult_id = tests.uid('olga')$$),
  '1/1', '[FR-034] one row per (adult, installation); a call without wording adds no consent record');
select is(tests.q($$select expo_push_token from app.push_registration where installation_id = tests.installation('olga')$$), tests.push_token('olga', 2),
  '[FR-024] the token was replaced');
select is(tests.err($$select app.register_push(tests.installation('olga', 2), 'not-a-token', 'ios', null)$$) ~ '^(SM009|23514)$', true,
  '[§3.9] a malformed Expo token is refused (SM009 or the table check)');
select is(tests.err_as('anon', $$select app.register_push(gen_random_uuid(), 'ExponentPushToken[x]', 'ios', null)$$), '42501', '[FR-028] anon cannot register');
select is(tests.err_as('nina', $$select app.register_push(gen_random_uuid(), 'ExponentPushToken[nina]', 'ios', null)$$) in ('SM008', 'SM001'), true,
  '[API: profile gate] no profile: SM008');
select tests.authenticate_as_adult('olga');
select is(tests.q($$select count(*) from app.push_registration$$), '1', '[FR-028] an adult sees only their own registrations');

-- a token handed over to another adult moves (data-model §3.9)
select tests.authenticate_as_adult('evan');
select is(tests.err(format($$select app.register_push(tests.installation('evan'), %L, 'ios', 'push.guardian_notices.v1')$$, tests.push_token('olga', 2))), 'none',
  '[§3.9] Evan signs in on the phone Olga used and registers its token');
select tests.become_owner();
select is(tests.q($$select count(*) from app.push_registration where expo_push_token = tests.push_token('olga', 2) and adult_id = tests.uid('evan')$$) || '/'
          || tests.q($$select count(*) from app.push_registration where adult_id = tests.uid('olga')$$), '1/0',
  '[§3.9] the token moved: the other adult''s row is deleted in the same transaction');

-- ---------------------------------------------------------------------------------------------------------
-- 2. unregister (sign out vs opt-out) and unregister_all
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('bob');
select is(tests.err($$select app.register_push(tests.installation('bob', 2), tests.push_token('bob', 2), 'android', null)$$), 'none', '[FR-024] a second phone');
select is(tests.q($$select count(*) from app.push_registration$$), '2', '[FR-024] Bob has two registrations');
select is(tests.err($$select app.unregister_push(tests.installation('bob', 2), false)$$), 'none', '[FR-005] sign out on this phone');
select is(tests.q($$select count(*) from app.push_registration$$) || '/' || tests.q($$select count(*) from app.consent_event$$), '1/1',
  '[FR-024] the registration is gone, the consent record is unchanged (sign-out is not an opt-out)');
select is(tests.err($$select app.unregister_push(tests.installation('bob'), true)$$), 'none', '[FR-034] turning notifications off records a no');
select tests.become_owner();
select is(tests.q($$select string_agg(granted::text, ',' order by id) from app.consent_event where adult_id = tests.uid('bob') and installation_id = tests.installation('bob')$$), 'true,false',
  '[FR-034, Principle VII] append-only: the yes stays, a no is added after it');
select is(tests.q($$select count(*) from app.push_registration where adult_id = tests.uid('bob')$$), '0', '[FR-034] the registration is deleted by the opt-out');
select tests.authenticate_as_adult('alice');
select tests.err($$select app.register_push(tests.installation('alice', 2), tests.push_token('alice', 2), 'ios', null)$$);
select is(tests.err($$select app.unregister_all_push()$$), 'none', '[FR-005] sign out everywhere removes all the caller''s registrations');
select is(tests.q($$select count(*) from app.push_registration$$), '0', '[FR-005] none left for Alice');
select tests.become_owner();
select is(tests.q($$select count(*) from app.push_registration where adult_id in (tests.uid('gus'), tests.uid('dana'))$$), '2', '[FR-028] other adults'' registrations are untouched');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Outbox rows come with the notice, one per registration (data-model §3.13)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('dana');
select tests.err($$select app.register_push(tests.installation('dana', 2), tests.push_token('dana', 2), 'android', 'push.guardian_notices.v1')$$);
select tests.err($$select tests.add_guardian('C3', 'dana', 'olga', 'mother')$$);
select tests.mark();
select tests.authenticate_as_adult('olga');
select tests.err($$select app.update_child(tests.child_id('C3'), '{"firstName":"C3x"}'::jsonb)$$);
select is(tests.qrows($$select recipient || ':' || kind from tests.new_notices()$$), 'dana:child_updated',
  '[FR-024] the edit notifies Dana');
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox()$$), tests.srt('dana:pending', 'dana:pending'),
  '[FR-024, §3.13] one pending outbox row per registration of the recipient (Dana has two phones)');
select tests.mark();
select tests.authenticate_as_adult('dana');
select tests.err($$select app.update_child(tests.child_id('C3x'), '{"firstName":"C3y"}'::jsonb)$$);
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox()$$), '<none>',
  '[FR-024] Olga has no registration (her token moved to Evan), so nothing is queued for her');
select is(tests.qrows($$select recipient from tests.new_notices()$$), 'olga', '[FR-024] ... but the notice itself is always written (Activity shows every notice)');
select tests.become_owner();
select is(tests.q($$select count(*) from app.push_outbox o where not exists (select 1 from app.notice n where n.id = o.notice_id)$$), '0', '[§3.11] every outbox row points at a notice');

-- a pending row whose registration was deleted becomes undeliverable on the next claim (§3.11, §7b.10)
select tests.become_owner();
select tests.err($$delete from app.push_registration where id = (select o.push_registration_id from app.push_outbox o where o.status = 'pending' and o.push_registration_id is not null limit 1)$$);
select is(tests.q($$select count(*) from app.push_outbox where status = 'pending' and push_registration_id is null$$), '2',
  '[§3.11] deleting a registration leaves its pending outbox rows with a null registration');
select tests.q_as('api_service', $$select count(*) from app.dispatch_claim(100)$$);
select is(tests.q($$select count(*) from app.push_outbox where status = 'pending' and push_registration_id is null$$) || '/'
          || tests.q($$select count(*) from app.push_outbox where status = 'undeliverable' and push_registration_id is null and receipt_checked_at is not null$$), '0/2',
  '[§3.11, §7b.10] dispatch_claim marks it undeliverable (stamped, so the 24 h cleanup deletes it)');

select is(tests.q($$select pg_get_function_result('app.dispatch_claim(integer)'::regprocedure) ~ 'chat_post_id uuid\)$'$$), 'true', '[012 §3.6, 011 §3.5, R15] the claim result ends with the chat_post_id column (appended last)');
select is(tests.q($$select count(*) from app.notice where urgent and kind::text !~ 'schedule_event'$$), '0', '[011 §2.10, R15] urgent is false for every notice kind that existed before 011: only a schedule change, cancel or delete sets it');

select * from finish();
rollback;
