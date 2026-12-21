-- 040_audit.sql  (T019, tests-first; FR-026, FR-027, SC-005, Principle IV)
-- Every command writes exactly one audit.entry (plus entry_sensitive exactly when DOB, phone or contact changed);
-- DOB, phone and contact values never appear in audit.entry; audit rows cannot be changed by any role.
-- Format of tests.audit_delta: '<entries>/<sensitive entries>/<action>'. Source: data-model §3.12, §3.13, §5.8.
begin;
select plan(42);

select tests.seed_or_diag();
select tests.mark();

-- ---------------------------------------------------------------------------------------------------------
-- 1. One entry per command (data-model §3.13)
-- ---------------------------------------------------------------------------------------------------------
select tests.authenticate_as_adult('zed');   -- auth user + session only
select is(tests.audit_delta($$select app.create_adult_profile('Zed', 'Zimmer', '+14155550199', 'age18.v1')$$), '1/1/adult.profile_created',
  '[FR-026] create_adult_profile: one entry, phone goes to entry_sensitive');
select is(tests.audit_delta($$select app.update_adult_profile('{"firstName":"Zedd"}'::jsonb)$$), '1/0/adult.profile_updated',
  '[FR-026] update_adult_profile (name only): one entry, nothing sensitive');
select is(tests.audit_delta($$select app.update_adult_profile('{"phone":"+14155550198"}'::jsonb)$$), '1/1/adult.profile_updated',
  '[FR-026] update_adult_profile (phone): one entry plus one entry_sensitive');
select is(tests.audit_delta($$select app.create_child('Zoe', 'Zimmer', null, current_date - 1000)$$), '1/1/child.created',
  '[FR-026, US1-5] create_child: one entry, DOB goes to entry_sensitive');

select tests.authenticate_as_adult('alice');
select is(tests.audit_delta($$select app.update_child(tests.child_id('C1'), '{"firstName":"C1x"}'::jsonb)$$), '1/0/child.updated',
  '[FR-026, US2-9] update_child (non-DOB): one entry, nothing sensitive');
select is(tests.audit_delta($$select app.update_child(tests.child_id('C1x'), jsonb_build_object('dateOfBirth', (current_date - 3000)::text))$$), '1/1/child.updated',
  '[FR-026, FR-027] update_child (DOB only): one entry plus one entry_sensitive');
select is(tests.audit_delta($$select app.update_child(tests.child_id('C1x'), '{"firstName":"C1x"}'::jsonb)$$), '0/0/-',
  '[FR-026] a no-op patch writes no audit entry (data-model §6.2)');
select is(tests.audit_delta($$select app.create_invite(tests.child_id('C1x'), 'hank', 'other', 'email', 'hank@invite.example.test', tests.token_hash('hank'))$$),
  '1/1/invite.created', '[FR-026] create_invite: one entry, the contact goes to entry_sensitive');
select is(tests.audit_delta($$select app.reshare_invite(tests.invite_id('hank'), tests.token_hash('hank2'))$$), '1/0/invite.link_reissued',
  '[US2-8] reshare_invite: one entry');
select is(tests.audit_delta($$select app.revoke_invite(tests.invite_id('hank'))$$), '1/0/invite.revoked', '[US2-7] revoke_invite: one entry');

select tests.err($$select tests.make_invite('C1x', 'alice', 'ivy', 'other', 'email', 'olga@pgtap.example.test')$$);
select tests.authenticate_as_adult('olga');
select is(tests.audit_delta($$select app.accept_invite(tests.token_hash('ivy'))$$), '1/0/invite.confirmed', '[US2-3, 025] accept_invite: one entry, and the accepter is a guardian at once');
select tests.authenticate_as_adult('alice');
select tests.err($$select tests.make_invite('C1x', 'alice', 'mo')$$);
select tests.authenticate_as_adult('olga');
select is(tests.audit_delta($$select app.accept_invite(tests.token_hash('mo'))$$), 'ERROR:SM058',
  '[025, FR-004] accepting with another address raises SM058 and writes no entry');

select tests.err($$select tests.make_invite('C1x', 'alice', 'jo', 'other', 'email', 'olga@pgtap.example.test')$$);
select tests.authenticate_as_adult('olga');
select is(tests.audit_delta($$select app.decline_invite(tests.token_hash('jo'))$$), '1/0/invite.declined', '[US2-5] decline_invite: one entry');

select tests.err($$select tests.make_invite('C1x', 'alice', 'kim', 'other', 'email', 'bob@pgtap.example.test')$$);
select tests.authenticate_as_adult('bob');
select is(tests.audit_delta($$select app.accept_invite(tests.token_hash('kim'))$$), '1/0/invite.closed_already_guardian',
  '[Edge: already a guardian] an invite accepted by an existing guardian closes with one entry');

select tests.err($$select tests.make_invite('C1x', 'alice', 'lee', 'other', 'email', 'zed@pgtap.example.test')$$);
select tests.authenticate_as_adult('zed');
select is(tests.audit_delta($$select app.accept_invite(tests.token_hash('lee'))$$), '1/0/invite.confirmed', '[US2-3, 025] accept_invite by another adult: one entry');
select tests.authenticate_as_adult('alice');
select is(tests.audit_delta($$select app.hand_off_managing(tests.child_id('C1x'), tests.gship_id('C1x','olga'))$$), '1/0/guardian.managing_handed_off',
  '[US3-3] hand_off_managing: one entry');
select tests.authenticate_as_adult('olga');
select is(tests.audit_delta($$select app.remove_guardian(tests.gship_id('C1x','alice'))$$), '1/0/guardian.removed', '[US3-1] remove_guardian: one entry');
select tests.authenticate_as_adult('bob');
select is(tests.audit_delta($$select app.leave_child(tests.child_id('C1x'))$$), '1/0/guardian.left', '[US3-4] leave_child: one entry');

-- not audited: read flag and push registration are not in the §3.13 list
select tests.authenticate_as_adult('olga');
select is(tests.audit_delta($$select app.register_push(tests.installation('olga'), tests.push_token('olga'), 'ios', 'push.guardian_notices.v1')$$), '0/0/-',
  '[data-model §3.13] push registration is not an audited event');
select is(tests.audit_delta($$select app.unregister_push(tests.installation('olga'), true)$$), '0/0/-',
  '[data-model §3.13] push opt-out is recorded as consent, not as an audit entry');

-- ---------------------------------------------------------------------------------------------------------
-- 2. System events (api_service only)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.audit_delta_as('api_service', $$select app.record_system_event('account.age_declined')$$), '1/0/account.age_declined',
  '[US1-7, SC-005] age declined: one system entry');
select is(tests.audit_delta_as('api_service', $$select app.record_system_event('account.abandoned_signups_deleted', '{"count": 3}'::jsonb)$$), '1/0/account.abandoned_signups_deleted',
  '[Principle II] abandoned sign-ups: one system entry');
select tests.become_owner();
select is(tests.q($$select actor_kind || '/' || (actor_adult_id is null)::text || '/' || (subject_adult_id is null)::text || '/' || (child_id is null)::text
                      || '/' || coalesce(after::text, '-')
                      from audit.entry where action = 'account.abandoned_signups_deleted'$$), 'system/true/true/true/{"count": 3}',
  '[Principle II] the system entry holds no ids and only the count');
select is(tests.q($$select actor_kind || '/' || coalesce(after::text, '-') from audit.entry where action = 'account.age_declined'$$), 'system/-',
  '[Principle II] the age-declined entry identifies nothing');
select is(tests.err_as('api_service', $$select app.record_system_event('child.updated')$$) ~ '^(SM[0-9]{3}|22[0-9]{3}|23[0-9]{3}|P0001)$', true,
  '[data-model §6.2] record_system_event accepts only the two account actions');
select is(tests.err_as('api_service', $$select app.record_system_event('account.abandoned_signups_deleted', '{"email":"x@pgtap.example.test"}'::jsonb)$$) ~ '^(SM[0-9]{3}|22[0-9]{3}|23[0-9]{3}|P0001)$', true,
  '[Principle II] p_after may hold only {"count": n}');
select is(tests.err_as('alice', $$select app.record_system_event('account.age_declined')$$), '42501',
  '[data-model §6.2] an adult cannot write system events');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Entry content
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select actor_kind || '/' || actor_display_name || '/' || (actor_adult_id = tests.uid('alice'))::text
                      from audit.entry where action = 'child.updated' and actor_adult_id = tests.uid('alice') order by id limit 1$$),
  'adult/Alice Adams/true', '[FR-027, US2-9] who: the actor id and a display-name snapshot; when: occurred_at is set');
select is(tests.q($$select count(*) from audit.entry where occurred_at is null or txid is null$$), '0', '[Principle IV] every entry has when and txid');

select tests.become_owner();
select is(tests.q($$select count(*) || '/' || (select count(*) > 0 from app.child_sensitive) from audit.entry e join app.child_sensitive s
                       on e.before::text like '%' || s.date_of_birth::text || '%' or e.after::text like '%' || s.date_of_birth::text || '%'$$), '0/true',
  '[FR-027, Principle II] no date of birth value appears in audit.entry (activity text is built from this table)');
select is(tests.q($$select count(*) from audit.entry where before::text ~ '\+1[0-9]{10}' or after::text ~ '\+1[0-9]{10}'
                       or before::text like '%example.test%' or after::text like '%example.test%'$$), '0',
  '[Principle II] no phone number, email or invite contact in audit.entry');
select is(tests.q($$select count(*) > 0 from audit.entry_sensitive where after ? 'date_of_birth'$$), 'true',
  '[Principle IV] the DOB before/after values are kept in entry_sensitive');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Append-only: nobody mutates audit rows (data-model §5.8; constitution IV check)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('alice',        $$update audit.entry set action = 'x'$$), '42501', '[Principle IV] authenticated cannot UPDATE audit.entry');
select is(tests.err_as('alice',        $$delete from audit.entry$$), '42501', '[Principle IV] authenticated cannot DELETE audit.entry');
select is(tests.err_as('anon',         $$truncate audit.entry$$), '42501', '[Principle IV] anon cannot TRUNCATE audit.entry');
select is(tests.err_as('service_role', $$delete from audit.entry_sensitive$$), '42501', '[Principle IV] service_role cannot DELETE audit.entry_sensitive');
select is(tests.err_as('api_service',  $$update audit.entry set action = 'x'$$), '42501', '[Principle IV] api_service cannot UPDATE audit.entry');
select is(tests.err($$update audit.entry set action = 'account.age_declined'$$), 'SM014', '[Principle IV] even the owner is stopped: UPDATE raises SM014');
select is(tests.err($$delete from audit.entry$$), 'SM014', '[Principle IV] even the owner is stopped: DELETE raises SM014');
select is(tests.err($$truncate audit.entry$$) in ('SM014', '0A000'), true,
  '[Principle IV] even the owner cannot TRUNCATE audit.entry (SM014 from the trigger, or 0A000 because entry_sensitive references it)');
select is(tests.q($$select count(*) from pg_trigger t where t.tgrelid = 'audit.entry'::regclass and not t.tgisinternal
                      and (t.tgtype & 32) = 32$$), '1',
  '[Principle IV, data-model §5.8] a BEFORE TRUNCATE statement trigger exists on audit.entry');
select is(tests.err($$update audit.entry_sensitive set after = null$$), 'SM014', '[Principle IV] the sensitive side is append-only too');

select * from finish();
rollback;
