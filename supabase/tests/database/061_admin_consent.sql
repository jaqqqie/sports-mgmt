-- 061_admin_consent.sql  (T010, tests-first; FR-019, FR-020, FR-034, Principle VII)
-- Admin notices are pushed only under a consent record for their OWN purpose ('admin_notices'), separate from
-- 'guardian_notices'; the dispatcher checks the purpose of the notice it is about to send. Source: data-model 002 §2,
-- §3.11 (notice_purpose), §6.3 (record_consent_for, replaced dispatch_claim); 001 §3.10, §3.11; contracts/push.md.
begin;
select plan(103);

select tests.seed_world_or_diag();
select tests.err($$delete from app.push_outbox$$);   -- the seed queued admin notices for dana's phone; start from an empty queue

-- ---------------------------------------------------------------------------------------------------------
-- 1. Which purpose a notice belongs to (app.notice_purpose, data-model 002 §6.1): every notice kind
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select p.provolatile::text from pg_proc p where p.oid = 'app.notice_purpose(app.notice_kind)'::regprocedure$$), 'i',
  '[data-model 002 §6.1] app.notice_purpose is immutable');
select is(tests.q($$select count(*) from unnest(enum_range(null::app.notice_kind))$$), '62', '[FR-019, 006 §2, 007, 008, 009, 010, 011, 012, 051] 62 notice kinds (the two approval ones follow the admin_ prefix; + the five waitlist and four chat kinds): 12 from 001, 16 admin or org kinds, 7 staff kinds, 5 registration kinds, 3 roster kinds and 8 schedule kinds (the four staff_schedule_ ones follow the staff_ prefix to staff_notices, the four schedule_event_ ones fall to guardian_notices through the generated check below)');
select is(app_purpose, case when k ~ '^admin_' or k in ('org_renamed', 'league_renamed', 'org_league_changed') then 'admin_notices' when k ~ '^staff_' then 'staff_notices' else 'guardian_notices' end,
          format('[FR-020, Principle VII] notice kind %s belongs to purpose %s', k, case when k ~ '^admin_' or k in ('org_renamed', 'league_renamed', 'org_league_changed') then 'admin_notices' when k ~ '^staff_' then 'staff_notices' else 'guardian_notices' end))
  from (select k::text as k, tests.q(format('select app.notice_purpose(%L::app.notice_kind)::text', k)) as app_purpose
          from unnest(enum_range(null::app.notice_kind)) k) t
 order by k;
select is(tests.err_as('hal', $$select app.notice_purpose('admin_joined')$$), '42501', '[data-model 002 §6.1] the helper is granted to no role');

-- ---------------------------------------------------------------------------------------------------------
-- 2. record_consent_for (FR-020, FR-034)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select app.register_push(tests.installation('hal'), tests.push_token('hal'), 'ios', null)$$), 'none',
  '[FR-024] hal registers phone 1 with no wording: no consent record comes with it');
select is(tests.q($$select count(*) from app.consent_event where adult_id = tests.uid('hal')$$), '0', '[FR-034] ... so hal has consented to nothing');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v1')$$), 'none',
  '[FR-020] hal says yes to admin notices on phone 1');
select is(tests.q($$select channel::text || '/' || purpose::text || '/' || granted::text || '/' || wording_version || '/' || (installation_id = tests.installation('hal'))::text
                      from app.consent_event where adult_id = tests.uid('hal')$$), 'push/admin_notices/true/push.admin_notices.v1/true',
  '[FR-020, Principle VII] the yes is stored per adult, phone, channel and PURPOSE with the wording version');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.guardian_notices.v1')$$), 'SM009',
  '[FR-020] admin notices need their own wording (push.admin_notices.v1): the guardian wording is refused');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, '  ')$$), 'SM009', '[FR-034] blank wording is refused');
select is(tests.err_as('hal', $$select app.record_consent_for(null, 'admin_notices', true, 'push.admin_notices.v1')$$), 'SM009', '[FR-034] no installation is refused');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', null, 'push.admin_notices.v1')$$), 'SM009', '[FR-034] no answer is refused');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'guardian_notices', true, 'push.guardian_notices.v1')$$), 'SM009',
  '[data-model 002 §6.3] guardian_notices: a yes goes with the registration (001 rule), not with this call');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'guardian_notices', false, 'push.guardian_notices.v1')$$), 'none',
  '[FR-034] ... a no for guardian_notices is recorded');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', false, 'push.admin_notices.v1')$$), 'none',
  '[FR-020] a no for admin notices is recorded too (append-only)');
select is(tests.q($$select string_agg(purpose::text || ':' || granted::text, ',' order by id) from app.consent_event where adult_id = tests.uid('hal')$$),
  'admin_notices:true,guardian_notices:false,admin_notices:false', '[Principle VII] append-only, per purpose: the yes stays, later rows follow it');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v1')$$), 'none', '[FR-020] and a new yes can follow (latest wins)');
select is(tests.err_as('hal', $$update app.consent_event set granted = false$$) || '/' || tests.err($$update app.consent_event set granted = false$$), '42501/SM014',
  '[Principle VII] nobody rewrites consent: users cannot, the owner is stopped by the trigger');
select is(tests.err_as('nina', $$select app.record_consent_for(gen_random_uuid(), 'admin_notices', true, 'push.admin_notices.v1')$$), 'SM008', '[API: profile gate] no profile: SM008');
select is(tests.err_as('anon', $$select app.record_consent_for(gen_random_uuid(), 'admin_notices', true, 'push.admin_notices.v1')$$), '42501', '[FR-020] anon cannot record consent');
select is(tests.err_as('api_service', $$select app.record_consent_for(gen_random_uuid(), 'admin_notices', true, 'push.admin_notices.v1')$$), '42501', '[FR-020] api_service cannot record anyone''s consent');
select is(tests.err_as('hal', $$select app.record_consent(tests.installation('hal'), false, 'push.guardian_notices.v1')$$), 'none', '[FR-034] 001''s record_consent still works (guardian_notices)');
select is(tests.q($$select purpose::text from app.consent_event where adult_id = tests.uid('hal') order by id desc limit 1$$), 'guardian_notices', '[FR-034] ... and records the guardian purpose');
select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v1')$$), 'none', 'fixture: hal''s latest admin_notices answer is yes again');
select is(tests.q_as('hal', $$select count(*) from app.consent_event$$), '6', '[FR-034] an adult reads their own consent rows only (hal: six so far in this file)');
select is(tests.q_as('hal', $$select count(*) from app.consent_event where adult_id <> tests.uid('hal')$$), '0', '[FR-028] ... never anyone else''s');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The dispatcher checks the consent of the notice's own purpose
-- ---------------------------------------------------------------------------------------------------------
-- hal's second phone never consented to anything
select tests.err_as('hal', $$select app.register_push(tests.installation('hal', 2), tests.push_token('hal', 2), 'android', null)$$);
select tests.mark();
select tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL'), 'HCYFL A')$$);
select is(tests.qrows($$select recipient from tests.new_admin_notices()$$), tests.srt('hal', 'ida', 'dana', 'jon'), 'fixture: renaming the league tells hal, ida, dana and jon (admin notices)');
select is(tests.qrows($$select recipient || ':' || status || ':' || notice_kind from tests.new_outbox()$$),
  tests.srt('hal:pending:league_renamed', 'hal:pending:league_renamed', 'dana:pending:league_renamed'),
  '[FR-024] one outbox row per registration of each recipient: hal two phones, dana one; ida and jon have no phone registered');
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text from app.dispatch_claim(100)$$), tests.srt(tests.push_token('hal') || ':true'),
  '[FR-020, Principle VII] only hal''s phone 1 (a yes for admin_notices) is claimed with consent_granted = true');
select is(tests.qrows($$select recipient || ':' || status from tests.new_outbox() where recipient = 'dana'$$), 'dana:skipped_no_consent',
  '[FR-020, Principle VII] dana consented to GUARDIAN notices only: her admin notice is skipped_no_consent and nothing is sent');
select is(tests.qrows($$select status from tests.new_outbox() o where o.recipient = 'hal' order by 1$$), tests.srt('pending', 'skipped_no_consent'),
  '[FR-020, Principle VII] hal''s phone 2 never consented: skipped; consent is per phone');

-- the reverse: admin consent does not allow guardian notices. hal becomes a guardian of C3.
select tests.err($$select tests.add_guardian('C3', 'dana', 'hal', 'other')$$);
select tests.become_owner();
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select tests.err_as('dana', $$select app.update_child(tests.child_id('C3'), '{"firstName":"C3x"}'::jsonb)$$);
select is(tests.qrows($$select recipient || ':' || notice_kind from tests.new_outbox()$$), tests.srt('hal:child_updated', 'hal:child_updated'),
  '[FR-024] the edit queues a guardian notice for each of hal''s two phones');
select is(tests.qrows_as('api_service', $$select expo_push_token from app.dispatch_claim(100)$$), '<none>',
  '[FR-020, Principle VII, data-model 002 §6.3] hal said yes to ADMIN notices only: a guardian notice is claimed for none of his phones');
select is(tests.qrows($$select status from tests.new_outbox()$$), tests.srt('skipped_no_consent', 'skipped_no_consent'),
  '[Principle VII] ... both rows are skipped_no_consent: the purpose of the notice decides, not "some consent exists"');

-- a phone with both consents gets both kinds; each purpose is independent, latest wins per purpose
select tests.err_as('dana', $$select app.record_consent_for(tests.installation('dana'), 'admin_notices', true, 'push.admin_notices.v1')$$);
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL A'), 'HCYFL B')$$);
select tests.err_as('hal', $$select app.update_child(tests.child_id('C3x'), '{"firstName":"C3y"}'::jsonb)$$);
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text from app.dispatch_claim(100)$$),
  tests.srt(tests.push_token('hal') || ':true', tests.push_token('dana') || ':true', tests.push_token('dana') || ':true'),
  '[FR-020] dana (now yes to both purposes) is claimed for the admin notice AND the guardian notice; hal phone 1 for the admin notice');
select is(tests.qrows($$select recipient || ':' || notice_kind || ':' || status from tests.new_outbox() where recipient = 'hal' and notice_kind = 'child_updated'$$), '<none>',
  'fixture: hal edited C3 himself (no notice to the actor)');

select tests.err_as('dana', $$select app.record_consent_for(tests.installation('dana'), 'admin_notices', false, 'push.admin_notices.v1')$$);
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select tests.err_as('sm_operator', $$select ops.rename_league(tests.league_id('HCYFL B'), 'HCYFL C')$$);
select tests.err_as('hal', $$select app.update_child(tests.child_id('C3y'), '{"firstName":"C3z"}'::jsonb)$$);
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text from app.dispatch_claim(100)$$),
  tests.srt(tests.push_token('hal') || ':true', tests.push_token('dana') || ':true'),
  '[FR-020, FR-034] dana''s later NO for admin notices stops admin pushes only: her guardian notice is still claimed (one claim for dana, for the edit)');
select is(tests.qrows($$select recipient || ':' || notice_kind || ':' || status from tests.new_outbox() where recipient = 'dana' and notice_kind = 'league_renamed'$$),
  'dana:league_renamed:skipped_no_consent', '[FR-020] ... and her admin notice is skipped_no_consent');

-- the claim's shape did not change
select is(tests.q($$select pg_get_function_result('app.dispatch_claim(integer)'::regprocedure)$$),
  'TABLE(outbox_id bigint, expo_push_token text, notice_id uuid, consent_granted boolean, notice_kind app.notice_kind, urgent boolean, chat_post_id uuid)',
  '[data-model 002 §6.3] the replaced app.dispatch_claim keeps its signature and gains notice_kind (006 §3.8) and urgent (011 §3.5) in its result');
select is(tests.err_as('hal', $$select * from app.dispatch_claim(10)$$) || '/' || tests.err_as('anon', $$select * from app.dispatch_claim(10)$$), '42501/42501',
  '[data-model 002 §6.3] still api_service only');

-- 001 rows queued before 002 resolve to guardian_notices, as before
select tests.err($$delete from app.push_outbox$$);
select tests.mark();
select tests.err_as('bob', $$select app.update_child(tests.child_id('C1'), '{"firstName":"C1w"}'::jsonb)$$);
select is(tests.qrows_as('api_service', $$select expo_push_token || ':' || consent_granted::text from app.dispatch_claim(100)$$), tests.srt(tests.push_token('alice') || ':true'),
  '[FR-034, data-model 002 §8] a plain guardian notice still follows a guardian yes: bob edits C1, alice (guardian_notices yes) is claimed, resolved to the guardian purpose as before');

select is(tests.err_as('hal', $$select app.record_consent_for(tests.installation('hal'), 'admin_notices', true, 'push.admin_notices.v2')$$), 'none', '[012 R6, P56] admin v2 is accepted next to v1');

select * from finish();
rollback;
