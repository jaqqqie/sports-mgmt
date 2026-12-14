-- 108_stripe_service.sql  (013 T015, tests-first; FR-005, FR-006, FR-017, SC-002, AS-22, AS-23, M2, L3, Principle IV; data-model 013 §3.5, §3.6, §7 row 108)
-- The six service functions run as api_service ONLY (authenticated, anon, service_role: 42501); they record Stripe-reported facts and nothing else:
--   stripe_event_ignore: records an ignored event, 'recorded' / 'duplicate'.        stripe_payment_begin: 'duplicate' / 'unknown' (ignored + reason) / 'known' (advisory lock sm_pi:<pi>);
--   a null account (the event carried none, L3) uses the stored payment's own account; a different account is ignored (account_mismatch).
--   stripe_payment_apply: overwrites status, refunds and dates from the snapshot, writes fee.card_paid once (first success) and fee.card_refunded on each change of the refunded total,
--   stores the event 'applied'; a duplicate changes nothing; a snapshot whose currency or amount differs from the stored payment is ignored (account_mismatch) and changes nothing.
--   stripe_account_begin / stripe_account_apply: the same for the org's account (lock sm_acct:<account>; unknown account -> ignored/unknown_account).
--   stripe_account_store (M2): the sync route's write: updates the one known account, no event row, no audit, takes the lock, no-op for an unknown account.
--   SC-002: every event replayed 3 times, in reverse order, or refund-before-payment ends in the same final state as delivering it once in order (0 differences).
-- World: tests.seed_fees_world(). Chargers is connected (acct_testchargers, active). The payment under test is a fresh attempt of R3 (C2, Chargers, fee 15000): pi_t1, requires_payment_method.
-- Every write is inside tests.rb; nothing here reads the secret-bearing parts of Stripe's objects: the snapshot is the contract's webhook snapshot (contracts/api.md 2.2).
begin;
select plan(88);

select tests.seed_fees_world();

create function tests.do108(p_who text, p_sql text) returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  perform tests.act_as(p_who);
  execute p_sql;
  perform tests.become_owner();
end $f$;
-- the webhook snapshot (contracts/api.md 2.2) of pi_t1: status, then the refunds (cents each; refund i is 're_<i>' at 2026-12-(11+i)T15:00:00Z), amountRefundedCents = their sum
create function tests.snap108(p_status text, p_refunds int[] default '{}') returns jsonb language sql as $f$
  select jsonb_build_object('status', p_status, 'amountCents', 15000, 'currency', 'usd', 'amountRefundedCents', coalesce((select sum(r) from unnest(p_refunds) r), 0),
                            'chargeCreatedAt', '2026-12-10T17:04:11Z',
                            'refunds', coalesce((select jsonb_agg(jsonb_build_object('id', 're_' || o, 'amountCents', r, 'at', '2026-12-' || (11 + o) || 'T15:00:00Z') order by o) from unnest(p_refunds) with ordinality u(r, o)), '[]'::jsonb)) $f$;
-- SQL text of the calls
create function tests.pb108(p_event text, p_pi text default 'pi_t1', p_account text default 'acct_testchargers', p_type text default 'payment_intent.succeeded') returns text language sql as $f$
  select format('select outcome from app.stripe_payment_begin(%L, %L, %L, %L)', p_event, p_type, p_account, p_pi) $f$;
-- the same call, both returned columns: 'outcome/stripe_account_id' (the row's account for known, ~ otherwise)
create function tests.pbf108(p_event text, p_pi text default 'pi_t1', p_account text default 'acct_testchargers', p_type text default 'payment_intent.succeeded') returns text language sql as $f$
  select format('select outcome || ''/'' || coalesce(stripe_account_id, ''~'') from app.stripe_payment_begin(%L, %L, %L, %L)', p_event, p_type, p_account, p_pi) $f$;
create function tests.pa108(p_event text, p_snap jsonb, p_pi text default 'pi_t1', p_account text default 'acct_testchargers', p_type text default 'payment_intent.succeeded') returns text language sql as $f$
  select format('select app.stripe_payment_apply(%L, %L, %L, %L, %L::jsonb)', p_event, p_type, p_account, p_pi, p_snap::text) $f$;
create function tests.ab108(p_event text, p_account text default 'acct_testchargers', p_type text default 'v2.core.account.updated') returns text language sql as $f$
  select format('select app.stripe_account_begin(%L, %L, %L)', p_event, p_type, p_account) $f$;
create function tests.aa108(p_event text, p_status text, p_details text default 'true', p_account text default 'acct_testchargers', p_type text default 'v2.core.account.updated') returns text language sql as $f$
  select format('select app.stripe_account_apply(%L, %L, %L, %s, %s)', p_event, p_type, p_account, p_status, p_details) $f$;
create function tests.as108(p_account text, p_status text, p_details text default 'true') returns text language sql as $f$
  select format('select app.stripe_account_store(%L, %L, %s)', p_account, p_status, p_details) $f$;
-- setup text: the in-flight attempt
create function tests.att108() returns text language sql as $f$ select 'select tests.fee_card(''t1'', tests.fee_reg(''R3''), 15000, ''requires_payment_method'')' $f$;
-- setup text: deliver steps [{"e": event id, "s": snapshot}, ...] in order, as the webhook route does: begin, and apply only when begin says 'known'
create function tests.deliver108(p_steps jsonb) returns void language plpgsql as $f$
declare s jsonb; v text;
begin
  for s in select x from jsonb_array_elements(p_steps) x loop
    v := tests.q_as('api_service', tests.pb108(s ->> 'e'));
    if v = 'known' then
      perform tests.do108('api_service', tests.pa108(s ->> 'e', s -> 's'));
    end if;
  end loop;
end $f$;
create function tests.dl108(p_steps jsonb) returns text language sql as $f$ select format('select tests.deliver108(%L::jsonb)', p_steps::text) $f$;
create function tests.step108(p_event text, p_snap jsonb) returns jsonb language sql as $f$ select jsonb_build_object('e', p_event, 's', p_snap) $f$;
-- the payment row and its fee state
create function tests.row108() returns text language sql as $f$
  select tests.q($$select status || '/' || amount_refunded_cents || '/' || jsonb_array_length(refunds) || '/' || coalesce((succeeded_at at time zone 'UTC')::text, '~') || '/' || (stripe_synced_at is not null)::text from app.card_payment where id = tests.uid('card:t1')$$) $f$;
create function tests.final108() returns text language sql as $f$
  select tests.fee_state(tests.fee_reg('R3'), 'status, net_paid_cents, refunded_cents') || '/' || tests.q($$select status || '/' || amount_refunded_cents from app.card_payment where id = tests.uid('card:t1')$$) $f$;
create function tests.ev108(p_id text) returns text language sql as $f$
  select tests.q(format($q$select outcome || '/' || coalesce(reason, '~') || '/' || endpoint || '/' || type || '/' || coalesce(stripe_account_id, '~') || '/' || coalesce(object_id, '~') from app.stripe_event where id = %L$q$, p_id)) $f$;
create function tests.nev108() returns text language sql as $f$ select tests.q('select count(*) from app.stripe_event') $f$;
create function tests.aud108(p_action text) returns text language sql as $f$
  select tests.q(format($q$select count(*) from audit.entry where action = %L and after ->> 'paymentIntentId' = 'pi_t1'$q$, p_action)) $f$;
-- 'result/does the session hold the advisory lock key hashtextextended(<prefix><id>, 0)' after calling a begin/store as api_service
create function tests.lock108(p_sql text, p_key text) returns text language plpgsql as $f$
declare v text; v_has boolean;
begin
  v := tests.q_as('api_service', p_sql);
  select exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and ((classid::bigint << 32) | objid::bigint) = hashtextextended(p_key, 0)) into v_has;
  return v || '/' || v_has::text;
end $f$;

create function tests.unsync108() returns text language sql as $f$ select 'update app.org_stripe_account set status_synced_at = null' $f$;
create function tests.acctst108(p_status text) returns text language sql as $f$
  select format('update app.org_stripe_account set card_payments_status = %L where organization_id = tests.org_id(''Chargers'')', p_status) $f$;
-- 'account/status/details_submitted/synced' of the org's account row (the world's row is "synced" at the seed: tests unsync it first, so the flag shows a write)
create function tests.acctrow108() returns text language sql as $f$
  select tests.q($$select stripe_account_id || '/' || card_payments_status || '/' || details_submitted::text || '/' || (status_synced_at is not null)::text from app.org_stripe_account where organization_id = tests.org_id('Chargers')$$) $f$;
-- the Fees card's Stripe state as hal reads it
create function tests.card_state108() returns text language sql as $f$
  select tests.q_as('hal', $$select stripe_state from app.season_fee_card(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))$$) $f$;
-- as lock108 for a function returning void: the SQLSTATE ('none') instead of a result
create function tests.lockerr108(p_sql text, p_key text) returns text language plpgsql as $f$
declare v text; v_has boolean;
begin
  v := tests.err_as('api_service', p_sql);
  select exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and ((classid::bigint << 32) | objid::bigint) = hashtextextended(p_key, 0)) into v_has;
  return v || '/' || v_has::text;
end $f$;

select is(tests.q($$select count(*) from app.stripe_event$$) || '/' || tests.q($$select count(*) from app.card_payment$$) || '/' || tests.q($$select count(*) from app.org_stripe_account$$), '2/2/1',
  'premise: the fee world exists (2 events, 2 card payments, 1 account), so the replays and refusals below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Grants (FR-017, §3.6): api_service only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q(format($q$select has_function_privilege('api_service', p.oid, 'EXECUTE')::text || '/' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text || '/' || has_function_privilege('anon', p.oid, 'EXECUTE')::text
                                  || '/' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text || '/' || has_function_privilege('public', p.oid, 'EXECUTE')::text || '/' || has_function_privilege('sm_operator', p.oid, 'EXECUTE')::text
                              from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, v.fn)), 'true/false/false/false/false/false',
  '[FR-017, §3.6] app.' || v.fn || ' is executable by api_service and by nobody else')  /* n=6 */
  from (values ('stripe_event_ignore'), ('stripe_payment_begin'), ('stripe_payment_apply'), ('stripe_account_begin'), ('stripe_account_apply'), ('stripe_account_store')) v(fn);
select is(tests.err_as('hal', v.sql) || '/' || tests.err_as('alice', v.sql) || '/' || tests.err_as('anon', v.sql) || '/' || tests.err_as('service_role', v.sql), '42501/42501/42501/42501',
  '[FR-017, M2] ' || v.label || ': a fresh admin, a guardian, anon and service_role are all refused (42501), whatever they pass')  /* n=6 */
  from (values
    ('stripe_event_ignore',   'select app.stripe_event_ignore(''evt_x1'', ''payments'', ''charge.captured'', null, null, ''unhandled_type'')'),
    ('stripe_payment_begin',  tests.pb108('evt_x2')),
    ('stripe_payment_apply',  tests.pa108('evt_x3', tests.snap108('succeeded'))),
    ('stripe_account_begin',  tests.ab108('evt_x4')),
    ('stripe_account_apply',  tests.aa108('evt_x5', '''closed''')),
    ('stripe_account_store',  tests.as108('acct_testchargers', 'closed'))
  ) v(label, sql);
select is(tests.nev108() || '/' || tests.q($$select card_payments_status from app.org_stripe_account$$), '2/active', '[FR-017] the refused calls above changed nothing: still 2 events, the account active');
select is(tests.err_as('api_service', 'select app.write_fee_audit(''fee.amount_changed'', ''adult'', tests.uid(''hal''), tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), null, null, ''{}''::jsonb)'), '42501',
  '[FR-017, §2.4] api_service cannot write an audit entry itself either: only the service functions do, inside their own bodies');
select is(tests.err_as('api_service', 'select count(*) from app.card_payment') || '/' || tests.err_as('api_service', 'select count(*) from app.stripe_event') || '/' || tests.err_as('api_service', 'update app.card_payment set status = ''succeeded''') || '/' || tests.err_as('api_service', 'update app.org_stripe_account set card_payments_status = ''active'''),
  '42501/42501/42501/42501', '[FR-017] api_service can read and write none of the tables directly: the six functions are its only way in (it records Stripe-reported facts and nothing else)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. stripe_event_ignore
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.q_as('api_service', 'select app.stripe_event_ignore(''evt_i1'', ''payments'', ''charge.captured'', ''acct_testchargers'', ''ch_1'', ''unhandled_type'')') || '/' || tests.ev108('evt_i1') || '/' || tests.nev108()$c$),
  'recorded/ignored/unhandled_type/payments/charge.captured/acct_testchargers/ch_1/3', '[FR-006] an event of a type we do not handle is recorded as ignored with its reason, endpoint, account and object');
select is(tests.rb('', $c$tests.q_as('api_service', 'select app.stripe_event_ignore(''evt_test_seed_2'', ''payments'', ''payment_intent.succeeded'', ''acct_other'', ''pi_other'', ''unhandled_type'')') || '/' || tests.ev108('evt_test_seed_2') || '/' || tests.nev108()$c$),
  'duplicate/ignored/unknown_payment/payments/payment_intent.succeeded/acct_testchargers/pi_testunknown/2', '[FR-006] the same event id again: duplicate, the stored row is not overwritten, no new row');
select is(tests.rb('', $c$tests.q_as('api_service', 'select app.stripe_event_ignore(''evt_test_seed_1'', ''payments'', ''payment_intent.succeeded'', null, null, ''unknown_account'')') || '/' || tests.ev108('evt_test_seed_1')$c$),
  'duplicate/applied/~/payments/payment_intent.succeeded/acct_testchargers/pi_testr2', '[FR-006] an event already applied is never turned into an ignored one');
select is(tests.rb('', $c$tests.q_as('api_service', 'select app.stripe_event_ignore(''evt_i2'', ''accounts'', ''v2.core.account.closed'', null, null, ''unknown_account'')') || '/' || tests.ev108('evt_i2')$c$),
  'recorded/ignored/unknown_account/accounts/v2.core.account.closed/~/~', '[FR-006] an event that carried no account and no object is recorded all the same (endpoint accounts)');
select is(tests.rb('', format($c$tests.q_as('api_service', 'select app.stripe_event_ignore(''evt_i3'', ''payments'', ''x.y'', null, null, ''%s'')') || '/' || tests.ev108('evt_i3')$c$, v.reason)), 'recorded/ignored/' || v.reason || '/payments/x.y/~/~',
  '[FR-006, §2.3] every reason is accepted: ' || v.reason)  /* n=4 */
  from (values ('unhandled_type'), ('unknown_account'), ('unknown_payment'), ('account_mismatch')) v(reason);
select ok(tests.rb('', $c$tests.err_as('api_service', 'select app.stripe_event_ignore(''evt_i4'', ''payments'', ''x.y'', null, null, ''because'')') || '/' || tests.nev108()$c$) in ('23514/2', 'SM009/2'),
  '[§2.3] an unknown reason is refused (the CHECK 23514, or SM009) and the event is not stored: still 2 events');

-- ---------------------------------------------------------------------------------------------------------
-- 3. stripe_payment_begin: duplicate / unknown / known, the account rule (L3), the lock
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.q_as('api_service', tests.pb108('evt_test_seed_1', 'pi_testr2')) || '/' || tests.nev108()$c$), 'duplicate/2', '[FR-006, SC-002] an event already stored: duplicate (nothing written)');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pb108('evt_p1', 'pi_nope')) || '/' || tests.ev108('evt_p1')$c$), 'unknown/ignored/unknown_payment/payments/payment_intent.succeeded/acct_testchargers/pi_nope',
  '[FR-006, AS-22] a PaymentIntent we never started: unknown, stored as ignored/unknown_payment with the account and object');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pb108('evt_p2', 'pi_testr2', 'acct_other')) || '/' || tests.ev108('evt_p2')$c$), 'unknown/ignored/account_mismatch/payments/payment_intent.succeeded/acct_other/pi_testr2',
  '[FR-006, FR-005] a known PaymentIntent named under a different account: unknown, stored as ignored/account_mismatch (an event can never move another org''s money)');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pb108('evt_p3', 'pi_testr2', null)) || '/' || tests.nev108()$c$), 'known/2', '[L3, §3.5] an event that carried no account: the payment''s own stored account is used: known (and begin stores no event row)');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pbf108('evt_f1', 'pi_testr2', null))$c$), 'known/acct_testchargers',
  '[T131, L3] an event that carried no account: begin returns the payment row''s own account too, so the webhook re-fetches on the account the money moved on');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pbf108('evt_f2', 'pi_testr2', 'acct_testchargers'))$c$), 'known/acct_testchargers', '[T131] the account the event named agrees with the row: the row''s account is returned');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pbf108('evt_f3', 'pi_nope', null))$c$), 'unknown/~', '[T131] unknown payment: no account returned');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pbf108('evt_f4', 'pi_testr2', 'acct_other'))$c$), 'unknown/~', '[T131] account mismatch: unknown, no account returned');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pbf108('evt_test_seed_1', 'pi_testr2', null))$c$), 'duplicate/~', '[T131] duplicate: no account returned');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pb108('evt_p4', 'pi_testr2', 'acct_testchargers')) || '/' || tests.nev108()$c$), 'known/2', '[§3.5] the right account: known');
select is(tests.rb('', $c$tests.lock108(tests.pb108('evt_p5', 'pi_testr2'), 'sm_pi:pi_testr2')$c$), 'known/true', '[§3.5] known: the session holds the advisory transaction lock hashtextextended(''sm_pi:'' || pi, 0)');
select is(tests.rb('', $c$tests.lock108(tests.pb108('evt_p6', 'pi_nope'), 'sm_pi:pi_nope')$c$), 'unknown/false', '[§3.5] unknown: no lock taken');
select is(tests.rb('', $c$tests.lock108(tests.pb108('evt_test_seed_1', 'pi_testr2'), 'sm_pi:pi_testr2')$c$), 'duplicate/false', '[§3.5] duplicate: no lock taken');
select is(tests.rb('', $c$tests.q_as('api_service', tests.pb108('evt_p7', 'pi_testr1', 'acct_testchargers', 'charge.refunded'))$c$), 'known', '[§3.5] any event type naming a stored PaymentIntent of the org''s account is known (the type only goes into the receipt)');
select is(tests.rb('select 1', $c$tests.q_as('api_service', tests.pb108('evt_p8', 'pi_t1'))$c$), 'unknown', 'control: before the attempt exists, pi_t1 is unknown (so the "known" results below come from the attempt row)');
select is(tests.rb(tests.att108(), $c$tests.q_as('api_service', tests.pb108('evt_p8', 'pi_t1'))$c$), 'known', 'control: with the attempt row, pi_t1 is known');

-- ---------------------------------------------------------------------------------------------------------
-- 4. stripe_payment_apply (FR-005, FR-006, AS-9, AS-13, AS-22, SC-002)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')))), $c$tests.row108() || '/' || tests.ev108('evt_a1') || '/' || tests.final108()$c$),
  'succeeded/0/0/2026-12-10 17:04:11/true/applied/~/payments/payment_intent.succeeded/acct_testchargers/pi_t1/paid|15000|0/succeeded/0',
  '[FR-005, AS-9] the first success: the payment is succeeded at the charge time, synced, the event stored applied, and the registration is Paid');
select is(tests.rb(tests.att108(), $c$tests.q_as('api_service', tests.pb108('evt_a1')) || '/' || tests.q_as('api_service', tests.pa108('evt_a1', tests.snap108('succeeded')))$c$), 'known/applied', '[§3.5] begin says known, apply says applied');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')))),
                   $c$tests.q_as('api_service', tests.pb108('evt_a1')) || '/' || tests.q_as('api_service', tests.pa108('evt_a1', tests.snap108('succeeded', array[5000]))) || '/' || tests.final108() || '/' || tests.nev108()$c$),
  'duplicate/duplicate/paid|15000|0/succeeded/0/3', '[FR-006, AS-22] the same event again, even with a different snapshot in hand: duplicate twice, nothing changes (not even the refund the second snapshot carries), no second event row');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')))), $c$tests.aud108('fee.card_paid') || '/' || tests.aud108('fee.card_refunded')$c$), '1/0',
  '[Principle IV, §2.4] the first success wrote one fee.card_paid and no refund entry');
select is(tests.rb(tests.att108(), $c$tests.audit_delta_as('api_service', tests.pa108('evt_a1', tests.snap108('succeeded')))$c$), '1/0/fee.card_paid', '[Principle IV] applying the first success writes exactly one entry');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')))),
                   $c$tests.q($$select actor_kind || '/' || actor_display_name || '/' || (actor_adult_id is null)::text || '/' || (child_id is null)::text || '/' || (before ->> 'status') || '/' || (after ->> 'paymentIntentId') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'registrationId' = tests.fee_reg('R3')::text)::text
                                  || '/' || (organization_ids = array[tests.org_id('Chargers')])::text from audit.entry where action = 'fee.card_paid' and after ->> 'paymentIntentId' = 'pi_t1'$$)$c$),
  'system/Stripe/true/true/requires_payment_method/pi_t1/15000/true/true', '[§2.4] the fee.card_paid entry: system actor "Stripe", before the status the payment had, after the PaymentIntent and amount, scoped to the org, no child');
-- replays and order (SC-002)
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a1', tests.snap108('succeeded')))),
                   $c$tests.final108() || '/' || tests.aud108('fee.card_paid') || '/' || tests.nev108()$c$), 'paid|15000|0/succeeded/0/1/3', '[SC-002, FR-006] the same event delivered 3 times: one result, one entry, one event row');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a2', tests.snap108('succeeded', array[5000])))),
                   $c$tests.final108() || '/' || tests.aud108('fee.card_paid') || '/' || tests.aud108('fee.card_refunded')$c$), 'paid|10000|5000/succeeded/5000/1/1', '[AS-13, SC-002] a partial refund of $50: Paid, net $100, one refund entry');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a2', tests.snap108('succeeded', array[5000])))),
                   $c$tests.q($$select (before ->> 'amountRefundedCents') || '/' || (after ->> 'amountRefundedCents') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'paymentIntentId') || '/' || actor_display_name from audit.entry where action = 'fee.card_refunded' order by id desc limit 1$$)$c$),
  '0/5000/15000/pi_t1/Stripe', '[§2.4] fee.card_refunded: before the amount refunded so far, after the new total and the payment amount');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a2', tests.snap108('succeeded', array[5000])))),
                   $c$tests.q($$select (refunds -> 0 ->> 'id') || '/' || (refunds -> 0 ->> 'amountCents') || '/' || jsonb_array_length(refunds) from app.card_payment where id = tests.uid('card:t1')$$)$c$), 're_1/5000/1', '[§2.3] the refund is stored for the payment page''s history (id, amount, time)');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a2', tests.snap108('succeeded', array[5000])), tests.step108('evt_a3', tests.snap108('succeeded', array[5000, 10000])))),
                   $c$tests.final108() || '/' || tests.aud108('fee.card_paid') || '/' || tests.aud108('fee.card_refunded')$c$), 'refunded|0|15000/succeeded/15000/1/2', '[AS-13] the rest refunded: Refunded, net $0, two refund entries (5000 then 15000), one payment entry');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')), tests.step108('evt_a2', tests.snap108('succeeded', array[5000])), tests.step108('evt_a3', tests.snap108('succeeded', array[5000])))),
                   $c$tests.aud108('fee.card_refunded') || '/' || tests.nev108()$c$), '1/5', '[§3.5] a new event whose snapshot changes nothing is stored as applied but writes no entry (the refunded total did not change)');
select is(tests.rb(tests.att108(), $c$tests.audit_delta_as('api_service', tests.pa108('evt_a9', tests.snap108('succeeded', array[5000, 10000])))$c$), '2/0/fee.card_refunded',
  '[AS-22, §3.5] the refund event arriving FIRST with the final snapshot: both the payment and the refund are recorded (2 entries)');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a9', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_a8', tests.snap108('succeeded', array[5000, 10000])))),
                   $c$tests.final108() || '/' || tests.aud108('fee.card_paid') || '/' || tests.aud108('fee.card_refunded')$c$), 'refunded|0|15000/succeeded/15000/1/1',
  '[AS-22, SC-002] the refund event, then the payment event, each carrying the state Stripe holds: Refunded; the payment is recorded once, the refund once');
-- (dropped at the DB lane: apply is a plain overwrite from the re-fetched snapshot; a refund can fail or be cancelled, so the refunded amount may legitimately go down)
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('processing')), tests.step108('evt_a2', tests.snap108('succeeded')))), $c$tests.final108() || '/' || tests.aud108('fee.card_paid')$c$), 'paid|15000|0/succeeded/0/1',
  '[FR-005, AS-9] processing first, succeeded later: Paid only at the second event; one entry');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('processing')))), $c$tests.final108() || '/' || tests.row108() || '/' || tests.aud108('fee.card_paid')$c$), 'unpaid|0|0/processing/0/processing/0/0/~/true/0',
  '[FR-005, AS-9] a processing payment is not Paid and writes no entry: the app never shows Paid before Stripe says succeeded');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('canceled')))), $c$tests.final108() || '/' || tests.aud108('fee.card_paid')$c$), 'unpaid|0|0/canceled/0/0',
  '[AS-10] a canceled payment: still Unpaid, no entry');
-- refused snapshots
select is(tests.rb(tests.att108() || '; ' || format('select tests.do108(''api_service'', %L)', tests.pa108('evt_s1', tests.snap108('succeeded') || '{"currency": "eur"}'::jsonb)),
                   $c$tests.ev108('evt_s1') || '/' || tests.q($$select status || '/' || (succeeded_at is null)::text from app.card_payment where id = tests.uid('card:t1')$$) || '/' || tests.aud108('fee.card_paid') || '/' || tests.final108()$c$),
  'ignored/account_mismatch/payments/payment_intent.succeeded/acct_testchargers/pi_t1/requires_payment_method/true/0/unpaid|0|0/requires_payment_method/0',
  '[§3.5] a snapshot in another currency is refused: the event is stored ignored/account_mismatch, the payment row is untouched, nothing is written');
select is(tests.rb(tests.att108() || '; ' || format('select tests.do108(''api_service'', %L)', tests.pa108('evt_s2', tests.snap108('succeeded') || '{"amountCents": 14000}'::jsonb)),
                   $c$tests.ev108('evt_s2') || '/' || tests.q($$select status || '/' || amount_cents from app.card_payment where id = tests.uid('card:t1')$$) || '/' || tests.aud108('fee.card_paid')$c$),
  'ignored/account_mismatch/payments/payment_intent.succeeded/acct_testchargers/pi_t1/requires_payment_method/15000/0', '[FR-001, §3.5] a snapshot whose amount differs from the stored amount is refused: our server never changes an amount after creation');
select is(tests.rb(tests.att108() || '; ' || format('select tests.do108(''api_service'', %L)', tests.pa108('evt_s3', tests.snap108('succeeded'), 'pi_t1', 'acct_other')),
                   $c$tests.ev108('evt_s3') || '/' || tests.q($$select status from app.card_payment where id = tests.uid('card:t1')$$)$c$), 'ignored/account_mismatch/payments/payment_intent.succeeded/acct_other/pi_t1/requires_payment_method',
  '[§3.5] applying under a different account than the payment''s: ignored, unchanged (apply re-checks what begin checked)');
-- a payment of another registration is not touched
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')))), $c$tests.fee_state(tests.fee_reg('R2'), 'status, net_paid_cents') || '/' || tests.fee_state(tests.fee_reg('R1'), 'status, net_paid_cents')$c$),
  'paid|15000/refunded|0', '[FR-006] an event changes only the payment it names: R2 and R1 are as seeded');
select is(tests.rb(tests.att108() || '; ' || tests.dl108(jsonb_build_array(tests.step108('evt_a1', tests.snap108('succeeded')))), $c$tests.q_as('alice', 'select count(*) from app.card_payment') || '/' || tests.q_as('hal', 'select count(*) from app.card_payment')$c$), 'ERROR:42501/ERROR:42501',
  '[SC-004] nobody reads the table through the app (the payment row, its refunds and the event receipts are api_service-written, definer-read only)');

-- ---------------------------------------------------------------------------------------------------------
-- 5. SC-002 as a table: the same final state however the events are delivered
-- ---------------------------------------------------------------------------------------------------------
-- the registration's life: processing, succeeded, $50 refunded, the rest refunded. The final state is Refunded for every delivery order below.
-- Delivery in time order carries each moment's state; a late or repeated delivery carries the state Stripe holds NOW (the route re-fetches), i.e. the final snapshot.
create function tests.life108(p_variant text) returns jsonb language sql as $f$
  select case p_variant
    when 'once, in order'        then jsonb_build_array(tests.step108('evt_e1', tests.snap108('processing')), tests.step108('evt_e2', tests.snap108('succeeded')), tests.step108('evt_e3', tests.snap108('succeeded', array[5000])), tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])))
    when 'each event 3 times'    then jsonb_build_array(tests.step108('evt_e1', tests.snap108('processing')), tests.step108('evt_e1', tests.snap108('processing')), tests.step108('evt_e1', tests.snap108('processing')),
                                                        tests.step108('evt_e2', tests.snap108('succeeded')), tests.step108('evt_e2', tests.snap108('succeeded')), tests.step108('evt_e2', tests.snap108('succeeded')),
                                                        tests.step108('evt_e3', tests.snap108('succeeded', array[5000])), tests.step108('evt_e3', tests.snap108('succeeded', array[5000])), tests.step108('evt_e3', tests.snap108('succeeded', array[5000])),
                                                        tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])))
    when 'reverse order'         then jsonb_build_array(tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e3', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e2', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e1', tests.snap108('succeeded', array[5000, 10000])))
    when 'refund before payment' then jsonb_build_array(tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e2', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e1', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e3', tests.snap108('succeeded', array[5000, 10000])))
    when 'all, then all again'   then jsonb_build_array(tests.step108('evt_e1', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e2', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e3', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])),
                                                        tests.step108('evt_e1', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e2', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e3', tests.snap108('succeeded', array[5000, 10000])), tests.step108('evt_e4', tests.snap108('succeeded', array[5000, 10000])))
  end $f$;
select is(tests.rb(tests.att108() || '; ' || tests.dl108(tests.life108(v.variant)), $c$tests.final108() || '/' || tests.aud108('fee.card_paid')$c$), 'refunded|0|15000/succeeded/15000/1',
  '[SC-002, FR-006] delivered ' || v.variant || ': the registration ends Refunded (net $0, $150 refunded) and the payment is recorded once: 0 differences')  /* n=5 */
  from (values ('once, in order'), ('each event 3 times'), ('reverse order'), ('refund before payment'), ('all, then all again')) v(variant);
select is(tests.rb(tests.att108() || '; ' || tests.dl108(tests.life108('each event 3 times')), $c$tests.nev108()$c$), '6', '[FR-006] four events, each delivered 3 times: four event rows (plus the two seeded), not twelve');

-- ---------------------------------------------------------------------------------------------------------
-- 6. The account side: stripe_account_begin / apply / store (M2, M11). Each block starts with the account's "synced" flag cleared, so a write shows.
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.q_as('api_service', tests.ab108('evt_test_seed_1')) || '/' || tests.nev108()$c$), 'duplicate/2', '[FR-006] an account event already stored: duplicate');
select is(tests.rb('', $c$tests.q_as('api_service', tests.ab108('evt_c1', 'acct_nope')) || '/' || tests.ev108('evt_c1')$c$), 'unknown/ignored/unknown_account/accounts/v2.core.account.updated/acct_nope/acct_nope',
  '[FR-006] an event for an account we never connected: unknown, stored as ignored/unknown_account (the account is also the object)');
select is(tests.rb('', $c$tests.q_as('api_service', tests.ab108('evt_c2')) || '/' || tests.nev108()$c$), 'known/2', '[§3.5] the org''s account: known (begin stores no event row)');
select is(tests.rb('', $c$tests.lock108(tests.ab108('evt_c3'), 'sm_acct:acct_testchargers')$c$), 'known/true', '[§3.5] known: the advisory transaction lock hashtextextended(''sm_acct:'' || account, 0) is held');
select is(tests.rb('', $c$tests.lock108(tests.ab108('evt_c4', 'acct_nope'), 'sm_acct:acct_nope')$c$), 'unknown/false', '[§3.5] unknown account: no lock');
select is(tests.rb(tests.unsync108(), $c$tests.q_as('api_service', tests.aa108('evt_c5', '''restricted''', 'true')) || '/' || tests.ev108('evt_c5') || '/' || tests.acctrow108()$c$),
  'applied/applied/~/accounts/v2.core.account.updated/acct_testchargers/acct_testchargers/acct_testchargers/restricted/true/true',
  '[FR-004, M11] the account update: status and details stored, synced, the event stored applied on the accounts endpoint');
select is(tests.rb(tests.unsync108(), $c$tests.q_as('api_service', tests.aa108('evt_c5', '''restricted''', 'true')) || '/' || tests.q_as('api_service', tests.aa108('evt_c5', '''closed''', 'false')) || '/' || tests.acctrow108()$c$),
  'applied/duplicate/acct_testchargers/restricted/true/true', '[FR-006] the same account event again: duplicate, the stored state is not touched');
select is(tests.rb('', $c$tests.q_as('api_service', tests.aa108('evt_c6', '''closed''', 'true')) || '/' || tests.card_state108()$c$), 'applied/not_connected',
  '[M11, AS-2] Stripe closes the account: the org''s Fees card is the first-time card again (state not_connected)');
select is(tests.rb('', $c$tests.q_as('api_service', tests.aa108('evt_c7', '''pending''', 'false')) || '/' || tests.card_state108()$c$), 'applied/not_connected', '[AS-2] left before starting: pending with no details: not_connected');
select is(tests.rb('', $c$tests.q_as('api_service', tests.aa108('evt_c8', '''restricted''', 'true')) || '/' || tests.card_state108()$c$), 'applied/needs_details', '[AS-2] restricted with details submitted: "Stripe needs more details"');
select is(tests.rb(tests.acctst108('restricted'), $c$tests.q_as('api_service', tests.aa108('evt_c9', '''active''', 'true')) || '/' || tests.card_state108() || '/' || tests.q('select app.org_card_payments_ready(tests.org_id(''Chargers''))')$c$), 'applied/connected/true',
  '[AS-2, FR-004] Stripe says active: connected, and the org can take cards (the last event wins: each event re-fetches the account)');
select is(tests.rb(tests.unsync108(), $c$tests.err_as('api_service', tests.aa108('evt_c10', '''weird''', 'true')) || '/' || tests.acctrow108()$c$), '23514/acct_testchargers/active/true/false', '[§2.3] a status outside the six is refused (the CHECK) and the account is untouched');
-- account_store (M2)
select is(tests.rb(tests.unsync108(), $c$tests.err_as('api_service', tests.as108('acct_testchargers', 'restricted', 'true')) || '/' || tests.acctrow108() || '/' || tests.nev108()$c$), 'none/acct_testchargers/restricted/true/true/2',
  '[M2] the sync route''s write: the known account''s status and details are updated, synced_at set, and no event row is written');
select is(tests.rb('', $c$tests.audit_delta_as('api_service', tests.as108('acct_testchargers', 'restricted', 'true'))$c$), '0/0/-', '[M2] ... and nothing is audited (Stripe-reported state, not money)');
select is(tests.rb(tests.unsync108(), $c$tests.err_as('api_service', tests.as108('acct_nope', 'active', 'true')) || '/' || tests.acctrow108() || '/' || tests.q('select count(*) from app.org_stripe_account') || '/' || tests.nev108()$c$), 'none/acct_testchargers/active/true/false/1/2',
  '[M2] an account we never connected: a no-op (no error), nothing created, nothing changed');
select is(tests.rb('', $c$tests.lockerr108(tests.as108('acct_testchargers', 'restricted', 'true'), 'sm_acct:acct_testchargers')$c$), 'none/true', '[M2, §3.5] the store takes the same sm_acct lock first, so it serialises with the webhook path');
select is(tests.rb(tests.unsync108(), $c$tests.err_as('api_service', tests.as108('acct_testchargers', 'weird', 'true')) || '/' || tests.acctrow108()$c$), '23514/acct_testchargers/active/true/false', '[§2.3] an invalid status is refused and nothing changes');
select is(tests.rb('', $c$tests.err_as('api_service', tests.as108('acct_testchargers', 'closed', 'false')) || '/' || tests.card_state108()$c$), 'none/not_connected', '[M11] a closed account stored through the sync: the card offers Connect Stripe again');
select is(tests.rb('', $c$tests.err_as('api_service', tests.as108('acct_testchargers', 'active', 'true')) || '/' || tests.q_as('hal', 'select count(*) from app.card_payment')$c$), 'none/ERROR:42501',
  '[M2, SC-004] the store is callable by api_service and changes the account only: the card payments stay unreadable to every app role');

select * from finish();
rollback;
