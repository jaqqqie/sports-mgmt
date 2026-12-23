-- 107_fee_reads.sql  (013 T014, tests-first; FR-008, FR-009, FR-013, FR-014, FR-015, FR-016, FR-022 (009), AS-4, AS-7, AS-12, AS-13, AS-15, AS-16, AS-18, AS-23, M13, M14, H2, P29; data-model 013 §3.1, §3.3, §3.4, §3.6, §7 row 107)
-- The pinned result types, signatures, attributes and grants of every new and re-created read; FR-008's table for every combination of fee, card payments, refunds and marks;
-- the fee-change rule (unpaid owe the current fee, paid stay paid, clearing, a first fee mid-season); the Fees card's counts and Stripe state; the Payments page's rows, order,
-- totals inputs and org-local dates; AS-18 (ended registrations with money stay); the payment page's history (newest first, a mark's undo, "paid twice"); a guardian's nine
-- appended columns (active registrations only; H2 first_card_paid_cents); registration_link's fee columns, null outside state open (P29).
-- World: tests.seed_fees_world() (009 + fee world). Chargers 'Reg Fall' fee 15000, connected and active; R1 (C1, withdrawn) card 15000 fully refunded (charge 2026-12-01 02:30Z = 2026-11-30 20:30 Chicago;
-- refund 2026-12-05 15:00Z); R2 (C1) card 15000 (2026-12-02 17:04:11Z = 11:04 Chicago); R3 (C2) unpaid; R4 (C3) removed, nothing; R5 (C3) cash mark "Cheque 1042" (today);
-- Mustangs fee 9000, not connected, R7 unpaid; Wimberley no fee, R6. America/Chicago is UTC-6 in December (CST): the dates below are hand-computed from that.
-- Every write a check makes is inside tests.rb.
begin;
select plan(158);

select tests.seed_fees_world();

create function tests.fr107(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.fa107(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select pg_get_function_arguments(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.attr107(p_fn text) returns text language sql as $f$
  select tests.q(format($q$select p.prosecdef::text || '/' || p.provolatile::text || '/' || coalesce((p.proconfig = array['search_path=""'])::text, '-') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = %L$q$, p_fn)) $f$;
create function tests.do107(p_who text, p_sql text) returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  perform tests.act_as(p_who);
  execute p_sql;
  perform tests.become_owner();
end $f$;
create function tests.as107(p_who text, p_sql text) returns text language sql as $f$ select format('select tests.do107(%L, %L)', p_who, p_sql) $f$;
-- the fee state of a registration (internal core), after a setup, in a rolled-back block
create function tests.st107(p_setup text, p_cols text default 'status, fee_cents, card_paid_cents, refunded_cents, net_paid_cents', p_reg text default 'R3') returns text language sql as $f$
  select tests.rb(p_setup, format('tests.fee_state(tests.fee_reg(%L), %L)', p_reg, p_cols)) $f$;
-- setup texts
create function tests.arch107() returns text language sql as $f$
  select tests.as107('hal', 'select app.archive_season(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), tests.season_version(''Chargers'', ''Reg Fall''))') $f$;
create function tests.refunded107() returns text language sql as $f$
  select $s$update app.card_payment set amount_refunded_cents = amount_cents, refunds = '[{"id":"re_r107","amountCents":15000,"at":"2026-12-05T15:00:00Z"}]'::jsonb where registration_id = tests.fee_reg('R2')$s$ $f$;
create function tests.acctst107(p_status text) returns text language sql as $f$
  select format('update app.org_stripe_account set card_payments_status = %L where organization_id = tests.org_id(''Chargers'')', p_status) $f$;
-- an expression over the payment page's columns (history etc.) for one registration
create function tests.hq107(p_who text, p_reg text, p_expr text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select %s from app.registration_payment_detail(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.fee_reg(%L))$q$, p_expr, p_reg)) $f$;
create function tests.today107(p_org text default 'Chargers') returns text language sql as $f$ select app.org_today(tests.org_id(p_org))::text $f$;
-- the Fees card as one text
create function tests.card107(p_who text, p_org text, p_cols text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select %s from app.season_fee_card(tests.org_id(%L), tests.season_id(%L, 'Reg Fall'))$q$, tests.fee_cols(p_cols), p_org, p_org)) $f$;
-- the Payments page: one text per row, in the read's own order, joined by ';' ('<none>' for no row)
create function tests.rows107(p_who text, p_org text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select coalesce(string_agg(child_first_name || '|' || child_last_name || '|' || coalesce(division_name, '~') || '|' || registration_status::text || '|' || registered_on::text || '|' || fee_status || '|' || coalesce(paid_via, '~')
                                        || '|' || coalesce(paid_on::text, '~') || '|' || net_paid_cents || '|' || coalesce(refunded_cents, 0) || '|' || coalesce(refunded_on::text, '~'), ';'), '<none>')
                                    from app.season_payment_rows(tests.org_id(%L), tests.season_id(%L, 'Reg Fall'))$q$, p_org, p_org)) $f$;
-- a payment page
create function tests.det107(p_who text, p_org text, p_reg text, p_cols text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select %s from app.registration_payment_detail(tests.org_id(%L), tests.season_id(%L, 'Reg Fall'), tests.fee_reg(%L))$q$, tests.fee_cols(p_cols), p_org, p_org, p_reg)) $f$;
create function tests.hist107(p_who text, p_org text, p_reg text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select history::text from app.registration_payment_detail(tests.org_id(%L), tests.season_id(%L, 'Reg Fall'), tests.fee_reg(%L))$q$, p_org, p_org, p_reg)) $f$;
-- a guardian's registrations of a child
create function tests.mcr107(p_who text, p_child text, p_cols text default 'fee_status, fee_cents, paid_via, card_paid_cents, paid_on, refunded_cents, refunded_on, can_pay, first_card_paid_cents') returns text language sql as $f$
  select tests.q_as(p_who, format($q$select string_agg(org_name || ':' || %s, ';' order by org_name) from app.my_child_registrations(tests.child_id(%L))$q$, tests.fee_cols(p_cols), p_child)) $f$;
-- registration_link as an outsider: 'state/fee_cents/card_payments' (null = ~)
create function tests.lk107(p_code text) returns text language sql as $f$
  select tests.q_as('olga', format($q$select state || '/' || coalesce(fee_cents::text, '~') || '/' || coalesce(card_payments::text, '~') from app.registration_link(%s)$q$, p_code)) $f$;
create function tests.lkkeys107(p_code text) returns text language sql as $f$
  select tests.q_as('olga', format($q$select coalesce(string_agg(e.key, ',' order by e.key), 'none') from app.registration_link(%s) t, jsonb_each(to_jsonb(t)) e where e.value <> 'null'::jsonb$q$, p_code)) $f$;

select is(tests.fee_state(tests.fee_reg('R2'), 'status') || '/' || tests.fee_state(tests.fee_reg('R3'), 'status') || '/' || tests.fee_state(tests.fee_reg('R1'), 'status'), 'paid/unpaid/refunded',
  'premise: the fee world exists (R2 paid, R3 unpaid, R1 refunded), so the reads below answer real rows');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Pinned result types, signatures, attributes, grants (data-model §3.1-§3.4, §3.6; a column added later without a test fails here)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.fr107('org_stripe_connection'), 'TABLE(stripe_account_id text, card_payments_status text, details_submitted boolean, stripe_state text)', '[FR-014, §3.3] org_stripe_connection returns exactly the account id, its status, whether details were submitted and the one-rule Stripe state');
select is(tests.fr107('season_fee_card'),
  'TABLE(amount_cents integer, version integer, updated_at timestamp with time zone, updated_by_name text, updated_by_is_me boolean, stripe_state text, paid_count integer, active_count integer, has_payments boolean, season_archived boolean)',
  '[FR-014, §3.3] season_fee_card returns exactly its ten columns');
select is(tests.fr107('season_payment_rows'),
  'TABLE(registration_id uuid, child_first_name text, child_last_name text, division_name text, registration_status app.registration_status, registered_on date, fee_status text, paid_via text, paid_on date, net_paid_cents integer, refunded_cents integer, refunded_on date, pay_by date)',
  '[FR-014, FR-015, §3.3] season_payment_rows returns the child''s first and last name, the division, the registration''s status and date, and the payment facts: no birth date, grade, guardian or contact');
select is(tests.fr107('registration_payment_detail'),
  'TABLE(registration_id uuid, child_first_name text, child_last_name text, division_name text, registration_status app.registration_status, fee_cents integer, fee_status text, standing_count integer, season_archived boolean, history jsonb)',
  '[FR-014, §3.3] registration_payment_detail returns exactly its ten columns');
select is(tests.fr107('registration_link'),
  'TABLE(state text, season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date, age_as_of date, close_date date, divisions jsonb, fee_cents integer, card_payments boolean, questions_version integer, items app.signup_item[], waivers jsonb, sign_ups_closed boolean, waitlist_open boolean)',
  '[AS-7, §3.4, P14] registration_link: today''s ten columns, then fee_cents and card_payments');
select is(tests.fr107('my_child_registrations'),
  'TABLE(registration_id uuid, season_name text, season_start_date date, org_name text, division_name text, registered_by_name text, registered_by_is_me boolean, registered_at timestamp with time zone, org_today date, team_name text, team_staff jsonb, fee_status text, fee_cents integer, paid_via text, card_paid_cents integer, paid_on date, refunded_cents integer, refunded_on date, can_pay boolean, first_card_paid_cents integer, pay_by date)',
  '[FR-016, §3.4, H2, P14] my_child_registrations: today''s eleven columns, then the nine fee columns in this order, ending with first_card_paid_cents; never a note, a method or an admin');
select is(tests.fr107('season_fee_states'),
  'TABLE(registration_id uuid, status text, fee_cents integer, card_paid_cents integer, refunded_cents integer, net_paid_cents integer, first_card_paid_at timestamp with time zone, first_card_paid_cents integer, last_refund_at timestamp with time zone, mark_method text, mark_at timestamp with time zone, standing_count integer, paid_via text, paid_at timestamp with time zone)',
  '[§3.1, principal 3] the fee-state core returns the twelve columns of its table and the derived paid_via and paid_at');
select is(tests.fr107('org_card_payments_ready') || '|' || tests.fr107('org_stripe_state') || '|' || tests.fr107('write_fee_audit'), 'boolean|text|bigint', '[§3.1, §2.4] the helpers: ready is boolean, state is text, the audit writer returns the entry id');
select is(tests.fr107('set_season_fee') || '|' || tests.fr107('record_org_stripe_account') || '|' || tests.fr107('mark_fee_paid') || '|' || tests.fr107('undo_fee_mark') || '|' || tests.fr107('record_card_payment') || '|' || tests.fr107('begin_card_payment'),
  'integer|text|uuid|void|void|TABLE(outcome text, amount_cents integer, stripe_account_id text, stripe_payment_intent_id text, description text, org_name text)', '[§3.2] the commands'' result types');
select is(tests.fa107('set_season_fee') || '|' || tests.fa107('record_org_stripe_account') || '|' || tests.fa107('begin_card_payment') || '|' || tests.fa107('record_card_payment') || '|' || tests.fa107('mark_fee_paid') || '|' || tests.fa107('undo_fee_mark'),
  'p_org uuid, p_season uuid, p_expected_version integer, p_amount_cents integer|p_org uuid, p_account text|p_attempt uuid, p_child uuid, p_registration uuid|p_attempt uuid, p_registration uuid, p_account text, p_payment_intent text, p_amount_cents integer|p_org uuid, p_season uuid, p_registration uuid, p_method text, p_note text|p_org uuid, p_season uuid, p_registration uuid',
  '[§3.2] the commands'' signatures');
select is(tests.fa107('org_stripe_connection') || '|' || tests.fa107('season_fee_card') || '|' || tests.fa107('season_payment_rows') || '|' || tests.fa107('registration_payment_detail'),
  'p_org uuid|p_org uuid, p_season uuid|p_org uuid, p_season uuid|p_org uuid, p_season uuid, p_registration uuid', '[§3.3] the reads'' signatures');
select is(tests.attr107('org_stripe_connection') || '|' || tests.attr107('season_fee_card') || '|' || tests.attr107('season_payment_rows') || '|' || tests.attr107('registration_payment_detail') || '|' || tests.attr107('registration_link') || '|' || tests.attr107('my_child_registrations'),
  'true/s/true|true/s/true|true/s/true|true/s/true|true/s/true|true/s/true', '[§3.3, §3.4] the six reads are security definer, stable, with an empty search_path');
select is(tests.attr107('set_season_fee') || '|' || tests.attr107('record_org_stripe_account') || '|' || tests.attr107('begin_card_payment') || '|' || tests.attr107('record_card_payment') || '|' || tests.attr107('mark_fee_paid') || '|' || tests.attr107('undo_fee_mark'),
  'true/v/true|true/v/true|true/v/true|true/v/true|true/v/true|true/v/true', '[§3.2] the six commands are security definer, volatile, with an empty search_path (begin_card_payment writes nothing, but takes a share lock)');
select is(tests.attr107('season_fee_states') || '|' || tests.attr107('org_card_payments_ready') || '|' || tests.attr107('org_stripe_state'), 'true/s/true|true/s/true|true/s/true',
  '[§3.1] the internal fee-state functions are security definer, stable, with an empty search_path');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace
                           and p.proname in ('set_season_fee', 'record_org_stripe_account', 'begin_card_payment', 'record_card_payment', 'mark_fee_paid', 'undo_fee_mark', 'org_stripe_connection', 'season_fee_card', 'season_payment_rows', 'registration_payment_detail', 'registration_link', 'my_child_registrations')
                           and has_function_privilege('authenticated', p.oid, 'EXECUTE')$$),
  tests.srt('set_season_fee', 'record_org_stripe_account', 'begin_card_payment', 'record_card_payment', 'mark_fee_paid', 'undo_fee_mark', 'org_stripe_connection', 'season_fee_card', 'season_payment_rows', 'registration_payment_detail', 'registration_link', 'my_child_registrations'),
  '[§3.6, P27] authenticated can execute the twelve: ten new names and the two re-created reads');
select is(tests.q($$select (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace
                     and p.proname in ('set_season_fee', 'record_org_stripe_account', 'begin_card_payment', 'record_card_payment', 'mark_fee_paid', 'undo_fee_mark', 'org_stripe_connection', 'season_fee_card', 'season_payment_rows', 'registration_payment_detail', 'registration_link', 'my_child_registrations')
                     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE')))::text
                   || '/' || (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace
                     and p.proname in ('set_season_fee', 'record_org_stripe_account', 'begin_card_payment', 'record_card_payment', 'mark_fee_paid', 'undo_fee_mark', 'org_stripe_connection', 'season_fee_card', 'season_payment_rows', 'registration_payment_detail', 'registration_link', 'my_child_registrations'))$$), '0/12',
  '[Principle I, §3.6] anon, public, service_role and api_service (NOINHERIT: it runs each request as authenticated) cannot execute any of the twelve');
select is(tests.q($$select (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('season_fee_states', 'registration_fee_state', 'org_card_payments_ready', 'org_stripe_state', 'write_fee_audit')
                     and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('service_role', p.oid, 'EXECUTE') or has_function_privilege('api_service', p.oid, 'EXECUTE')))::text
                   || '/' || (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('season_fee_states', 'registration_fee_state', 'org_card_payments_ready', 'org_stripe_state', 'write_fee_audit'))$$), '0/5',
  '[§3.1, §3.6] the five internal functions exist and are granted to no app role');

-- ---------------------------------------------------------------------------------------------------------
-- 2. FR-008: the fee status of R3 (Chargers, active, fee 15000, nothing paid) for every combination (§3.1's rule: paid when a card payment is not fully refunded or a mark stands;
--    else refunded when every card payment is fully refunded; else unpaid when active with a fee; else none)
-- ---------------------------------------------------------------------------------------------------------
-- columns: status|fee_cents|card_paid_cents|refunded_cents|net_paid_cents   ('~' = null)   fee_card(label, reg, amount, status, refunded): helpers-013
select is(tests.st107(v.setup), v.expect, '[FR-008, §3.1] ' || v.label)  /* n=29 */
  from (values
    ('no payment, a fee: Unpaid',                                               'select 1',                                                                                                                                'unpaid|15000|0|0|0'),
    ('no payment, no fee: none',                                                'delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall'')',                                              'none|~|0|0|0'),
    ('a card payment of the fee: Paid',                                         'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000)',                                                                              'paid|15000|15000|0|15000'),
    ('a card payment partly refunded ($50 of $150): still Paid, net $100',      'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 5000)',                                                         'paid|15000|15000|5000|10000'),
    ('a card payment refunded to the last cent but one: still Paid',            'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 14999)',                                                        'paid|15000|15000|14999|1'),
    ('a card payment fully refunded: Refunded, net $0',                         'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000)',                                                        'refunded|15000|15000|15000|0'),
    ('a standing mark only: Paid by the org',                                   'select tests.fee_mark_row(tests.fee_reg(''R3''))',                                                                                        'paid|15000|0|0|15000'),
    ('a fully refunded card payment AND a standing mark: Paid',                 'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000); select tests.fee_mark_row(tests.fee_reg(''R3''))',  'paid|15000|15000|15000|15000'),
    ('an undone mark only: Unpaid again',                                       'select tests.fee_mark_row(tests.fee_reg(''R3'')); select tests.fee_undo_row(tests.fee_reg(''R3''))',                                       'unpaid|15000|0|0|0'),
    ('an undone mark AND a fully refunded card payment: Refunded',              'select tests.fee_mark_row(tests.fee_reg(''R3'')); select tests.fee_undo_row(tests.fee_reg(''R3'')); select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000)', 'refunded|15000|15000|15000|0'),
    ('two live card payments: Paid, both counted',                              'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000)',                   'paid|15000|30000|0|30000'),
    ('two card payments, one fully refunded: Paid, net one payment',            'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000)', 'paid|15000|30000|15000|15000'),
    ('two card payments both fully refunded: Refunded',                         'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000)', 'refunded|15000|30000|30000|0'),
    ('a payment that is still requires_payment_method does not count',          'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''requires_payment_method'')',                                                  'unpaid|15000|0|0|0'),
    ('a payment that is processing does not count (the app never shows Paid before Stripe says so)', 'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''processing'')',                                                 'unpaid|15000|0|0|0'),
    ('a payment that was canceled does not count',                              'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''canceled'')',                                                                'unpaid|15000|0|0|0'),
    ('requires_action does not count',                                          'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''requires_action'')',                                                         'unpaid|15000|0|0|0'),
    ('requires_capture does not count',                                         'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''requires_capture'')',                                                        'unpaid|15000|0|0|0'),
    ('requires_confirmation does not count',                                    'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''requires_confirmation'')',                                                   'unpaid|15000|0|0|0'),
    ('a succeeded payment plus an attempt in flight: Paid, only the succeeded counts', 'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000, ''processing'')', 'paid|15000|15000|0|15000'),
    ('paid by card, then the fee is cleared: Paid stays, no fee shown',          'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', 'paid|~|15000|0|15000'),
    ('paid by card, then the fee goes up to $200: Paid stays Paid (never asked for more)', 'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); update app.season_fee set amount_cents = 20000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', 'paid|20000|15000|0|15000'),
    ('paid by card, then the fee goes down to $100: Paid stays Paid (no refund owed)', 'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); update app.season_fee set amount_cents = 10000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', 'paid|10000|15000|0|15000'),
    ('refunded in full, then the fee is cleared: still Refunded',                'select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000); delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', 'refunded|~|15000|15000|0'),
    ('marked at $150, then the fee goes up to $200: Paid, net the amount marked ($150)', 'select tests.fee_mark_row(tests.fee_reg(''R3'')); update app.season_fee set amount_cents = 20000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', 'paid|20000|0|0|15000'),
    ('unpaid and the fee goes up to $200: owes the new amount',                  'update app.season_fee set amount_cents = 20000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')',                            'unpaid|20000|0|0|0'),
    ('unpaid and the fee goes down to $100: owes the new amount',                'update app.season_fee set amount_cents = 10000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')',                            'unpaid|10000|0|0|0'),
    ('a mark on a season with no fee (amount null): Paid, nothing counted',      'delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall''); select tests.fee_mark_row(tests.fee_reg(''R3''))', 'paid|~|0|0|0'),
    ('a payment of an older, lower fee ($120) and the fee now $150: Paid, nothing more owed', 'select tests.fee_card(''a'', tests.fee_reg(''R3''), 12000)',                                                                'paid|15000|12000|0|12000')
  ) v(label, setup, expect);
-- registrations that are not active
select is(tests.fee_state(tests.fee_reg('R4'), 'status, fee_cents, card_paid_cents, net_paid_cents'), 'none|15000|0|0', '[FR-008, AS-18] an ended registration (R4, removed) with no payment: none (no Unpaid label for an ended registration)');
select is(tests.fee_state(tests.fee_reg('R1'), 'status, fee_cents, card_paid_cents, refunded_cents, net_paid_cents'), 'refunded|15000|15000|15000|0', '[AS-13, AS-18] a withdrawn registration whose card payment was fully refunded: Refunded (money is never hidden)');
select is(tests.st107('update app.card_payment set amount_refunded_cents = 0, refunds = ''[]''::jsonb where registration_id = tests.fee_reg(''R1'')', 'status, net_paid_cents, standing_count', 'R1'), 'paid|15000|1',
  '[AS-18] a withdrawn registration with a live card payment: Paid (it stays on the Payments page)');
select is(tests.st107('select tests.fee_mark_row(tests.fee_reg(''R4''))', 'status, net_paid_cents, mark_method', 'R4'), 'paid|15000|cash', '[AS-18] a removed registration with a standing mark: Paid by the org');
select is(tests.st107('select tests.fee_mark_row(tests.fee_reg(''R4'')); select tests.fee_undo_row(tests.fee_reg(''R4''))', 'status, net_paid_cents, mark_method', 'R4'), 'none|0|~', '[AS-18] ... an undone mark on an ended registration leaves nothing: none');
select is(tests.fee_state(tests.fee_reg('R6'), 'status, fee_cents') || '/' || tests.fee_state(tests.fee_reg('R7'), 'status, fee_cents'), 'none|~/unpaid|9000', '[FR-008] another org''s states are computed from that org''s own fee: Wimberley none, Mustangs unpaid at $90');
select is(tests.st107('insert into app.season_fee (season_id, organization_id, amount_cents, updated_by_adult_id) values (tests.season_id(''Wimberley'', ''Reg Fall''), tests.org_id(''Wimberley''), 5000, tests.uid(''pia''))', 'status, fee_cents', 'R6'), 'unpaid|5000',
  '[edge "fee set for the first time mid-season"] a fee set after families registered makes every active registration without a payment Unpaid');

-- standing_count, first card payment (H2), last refund, AS-23
select is(tests.st107('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); select tests.fee_mark_row(tests.fee_reg(''R3''))', 'status, standing_count, card_paid_cents, net_paid_cents'), 'paid|2|15000|30000',
  '[AS-23, M14] a card payment AND a standing mark (the org marked it, then the card succeeded): Paid, standing_count 2, both recorded');
select is(tests.st107('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000, ''succeeded'', 0, ''2026-12-03 10:00:00+00'', ''bob'')', 'status, standing_count'), 'paid|2',
  '[AS-23, M14] two guardians'' card payments (alice''s and bob''s): standing_count 2');
select is(tests.st107('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000)', 'standing_count'), '1', '[§3.1] standing_count counts succeeded payments that are not fully refunded: one of two');
select is(tests.st107('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000); select tests.fee_mark_row(tests.fee_reg(''R3''))', 'standing_count'), '1', '[§3.1] a fully refunded payment does not count, the standing mark does: 1');
select is(tests.st107('select 1', 'standing_count', 'R3') || '/' || tests.fee_state(tests.fee_reg('R2'), 'standing_count') || '/' || tests.fee_state(tests.fee_reg('R5'), 'standing_count') || '/' || tests.fee_state(tests.fee_reg('R1'), 'standing_count'), '0/1/1/0', '[§3.1] standing_count in the seeded world: unpaid 0, card 1, mark 1, refunded 0');
-- H2: the first succeeded payment (earliest charge; ties: the lower id) gives first_card_paid_at and first_card_paid_cents
select is(tests.st107('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 0, ''2026-12-02 17:04:11+00''); update app.season_fee set amount_cents = 12000 where season_id = tests.season_id(''Chargers'', ''Reg Fall''); select tests.fee_card(''b'', tests.fee_reg(''R3''), 12000, ''succeeded'', 0, ''2026-12-03 09:00:00+00'')',
                      'first_card_paid_cents, first_card_paid_at at time zone ''UTC'', card_paid_cents'), '15000|2026-12-02 17:04:11|27000',
  '[H2, §3.1] two payments of different amounts: the first one''s amount and instant are reported ($150 on 2026-12-02), the total is both');
select is(tests.st107('select tests.fee_card(''b'', tests.fee_reg(''R3''), 12000, ''succeeded'', 0, ''2026-12-02 17:04:11+00''); select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 0, ''2026-12-02 17:04:11+00'')', 'first_card_paid_cents'),
  (select case when tests.uid('card:a') < tests.uid('card:b') then '15000' else '12000' end), '[H2, §3.1] two payments at the same instant: the one with the lower id is "first" (the answer never depends on row order)');
select is(tests.st107('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 3000, ''2026-12-02 17:04:11+00'', ''alice'', ''2026-12-09 10:00:00+00''); update app.card_payment set amount_refunded_cents = 5000, refunds = ''[{"id":"re_a","amountCents":3000,"at":"2026-12-05T15:00:00Z"},{"id":"re_b","amountCents":2000,"at":"2026-12-09T10:00:00Z"}]''::jsonb where id = tests.uid(''card:a'')',
                      'last_refund_at at time zone ''UTC'', refunded_cents'), '2026-12-09 10:00:00|5000', '[§3.1] last_refund_at is the newest of the refund times (refunds oldest first in the row)');
select is(tests.fee_state(tests.fee_reg('R2'), 'first_card_paid_at at time zone ''UTC'', first_card_paid_cents, last_refund_at at time zone ''UTC'''), '2026-12-02 17:04:11|15000|~', '[§3.1] the seeded R2: first charge 2026-12-02 17:04:11Z, $150, no refund');
select is(tests.fee_state(tests.fee_reg('R1'), 'first_card_paid_at at time zone ''UTC'', last_refund_at at time zone ''UTC'''), '2026-12-01 02:30:00|2026-12-05 15:00:00', '[§3.1] the seeded R1: charge 2026-12-01 02:30Z, refunded 2026-12-05 15:00Z');
select is(tests.fee_state(tests.fee_reg('R5'), 'mark_method, mark_at is not null, status'), 'cash|true|paid', '[§3.1] the standing mark''s method and time');
select is(tests.q($$select (select count(*) from app.season_fee_states(tests.season_id('Chargers', 'Reg Fall'))) || '/' || (select count(*) from app.season_fee_states(tests.season_id('Mustangs', 'Reg Fall'))) || '/' || (select count(*) from app.season_fee_states(tests.season_id('Rams', 'Reg Fall')))$$),
  '5/1/0', '[§3.1] one row per registration of the season, any status: Chargers 5 (R1-R5), Mustangs 1, Rams 0');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The Fees card (§3.3): amounts, who changed it, the Stripe state, counts (AS-1-4, AS-6, M13)
-- ---------------------------------------------------------------------------------------------------------
-- columns: amount_cents|version|updated_by_name|updated_by_is_me|stripe_state|paid_count|active_count|has_payments|season_archived
select is(tests.card107('hal', 'Chargers', 'amount_cents, version, updated_by_name, updated_by_is_me, stripe_state, paid_count, active_count, has_payments, season_archived'), '15000|1|Hal Hill|true|connected|2|3|true|false',
  '[AS-4, AS-3] Chargers as hal: $150, version 1, set by him, Stripe connected, 2 of 3 active registrations paid (R2 card, R5 mark; R3 unpaid; R1 and R4 are not active), payments exist');
select is(tests.card107('ida', 'Chargers', 'updated_by_name, updated_by_is_me'), 'Hal Hill|false', '[§3.3] the same card for ida: set by Hal Hill, not by her');
select is(tests.card107('dana', 'Mustangs', 'amount_cents, version, updated_by_name, updated_by_is_me, stripe_state, paid_count, active_count, has_payments'), '9000|1|Dana Davis|true|not_connected|0|1|true',
  '[AS-1, AS-6] Mustangs as dana: $90, Stripe not connected, 0 of 1 paid; R7 is Unpaid so payments "exist" (a fee state other than none)');
select is(tests.card107('pia', 'Wimberley', 'amount_cents, stripe_state, paid_count, active_count, has_payments'), '~|not_connected|0|1|false', '[AS-1] Wimberley as pia: no fee, not connected, 0 of 1, no payments (R6 has state none)');
select is(tests.card107('ida', 'Rams', 'amount_cents, stripe_state, paid_count, active_count, has_payments'), '~|not_connected|0|0|false', '[AS-1] Rams as ida: nothing yet');
select is(tests.rb(tests.as107('ida', tests.fee_sql_set('Chargers', '1', '12000')), $c$tests.card107('hal', 'Chargers', 'amount_cents, version, updated_by_is_me')$c$), '12000|2|false', '[ADR 0014, §3.3] after another admin changes the fee: the new amount, version 2, and "set by me" is false for hal');
select is(tests.rb(tests.arch107(), $c$tests.card107('hal', 'Chargers', 'amount_cents, season_archived, paid_count, active_count')$c$), '15000|true|2|3', '[edge "archived season"] an archived season''s card still reads: the fee, archived true, the counts');
select is(tests.card107(v.who, 'Chargers', 'amount_cents'), '<null>', '[SC-004] the card of ' || v.who || ' is no row (zero rows: nothing to read)')  /* n=4 */
  from (values ('luis'), ('alice'), ('priya'), ('kim')) v(who);
-- the Stripe state (§3.1 org_stripe_state): not_connected / needs_details / connected
select is(tests.rb(format('update app.org_stripe_account set card_payments_status = %L, details_submitted = %s where organization_id = tests.org_id(''Chargers'')', v.status, v.details),
                   $c$tests.card107('hal', 'Chargers', 'stripe_state')$c$), v.expect, '[AS-2, M11, §3.1] account ' || v.status || ', details submitted ' || v.details || ': ' || v.expect)  /* n=11 */
  from (values
    ('active',      'true',  'connected'),
    ('active',      'false', 'connected'),
    ('pending',     'true',  'needs_details'),
    ('pending',     'false', 'not_connected'),
    ('restricted',  'true',  'needs_details'),
    ('restricted',  'false', 'not_connected'),
    ('unsupported', 'true',  'needs_details'),
    ('inactive',    'true',  'needs_details'),
    ('inactive',    'false', 'not_connected'),
    ('closed',      'true',  'not_connected'),
    ('closed',      'false', 'not_connected')
  ) v(status, details, expect);
select is(tests.rb('delete from app.org_stripe_account where organization_id = tests.org_id(''Chargers'')', $c$tests.card107('hal', 'Chargers', 'stripe_state')$c$), 'not_connected', '[AS-1] no account row: not_connected');
select is(tests.q_as('hal', $$select count(*) from app.org_stripe_connection(tests.org_id('Chargers'))$$) || '/' || tests.q_as('hal', $$select stripe_account_id || '/' || card_payments_status || '/' || details_submitted::text from app.org_stripe_connection(tests.org_id('Chargers'))$$),
  '1/acct_testchargers/active/true', '[§3.3] the connect and sync routes'' read: the account id, its status and whether details were submitted');
-- has_payments and the paid count under changes
select is(tests.rb('delete from app.card_payment where registration_id in (tests.fee_reg(''R1''), tests.fee_reg(''R2'')); delete from app.fee_mark', $c$tests.card107('hal', 'Chargers', 'paid_count, active_count, has_payments')$c$), '0|3|true',
  '[§3.3] with no payment and no mark, the unpaid active registrations (a fee exists) still count as "payments exist" (state unpaid is not none)');
select is(tests.rb('delete from app.card_payment; delete from app.fee_mark; delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', $c$tests.card107('hal', 'Chargers', 'amount_cents, paid_count, active_count, has_payments')$c$), '~|0|3|false',
  '[§3.3, L11] no fee and no payment anywhere: no registration has a fee state, so has_payments is false (the fee can be cleared with no history behind it)');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R6''), 5000); delete from app.season_fee where season_id = tests.season_id(''Wimberley'', ''Reg Fall'')', $c$tests.card107('pia', 'Wimberley', 'has_payments, paid_count')$c$), 'true|1',
  '[§3.3] a payment on a season with no fee counts as payments (R6 paid, active)');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 15000)', $c$tests.card107('hal', 'Chargers', 'paid_count')$c$), '2', '[M13] a fully refunded payment on an active registration is Refunded, not paid: R3 refunded, paid_count stays R2 and R5 = 2');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 5000)', $c$tests.card107('hal', 'Chargers', 'paid_count')$c$), '3', '[M13] a partly refunded payment is still Paid: R3 joins R2 and R5 = 3');

-- ---------------------------------------------------------------------------------------------------------
-- 4. The Payments page (§3.3, AS-15, AS-18): rows, order, org-local dates, who stays
-- ---------------------------------------------------------------------------------------------------------
-- row text: first|last|division|status|registered_on|fee_status|paid_via|paid_on|net_paid|refunded|refunded_on
select is(tests.rows107('hal', 'Chargers'),
  case when tests.fee_reg('R1') < tests.fee_reg('R2')
       then 'C1|Alpha|3rd–4th|withdrawn|' || tests.today107() || '|refunded|~|~|0|15000|2026-12-05;C1|Alpha|3rd–4th|active|' || tests.today107() || '|paid|card|2026-12-02|15000|0|~'
       else 'C1|Alpha|3rd–4th|active|' || tests.today107() || '|paid|card|2026-12-02|15000|0|~;C1|Alpha|3rd–4th|withdrawn|' || tests.today107() || '|refunded|~|~|0|15000|2026-12-05' end
  || ';C2|Alpha|~|active|' || tests.today107() || '|unpaid|~|~|0|0|~;C3|Beta|5th|active|' || tests.today107() || '|paid|cash|' || tests.today107() || '|15000|0|~',
  '[AS-15, AS-18, §3.3] Chargers'' Payments page: ordered by lower(last name), lower(first name), registration id; R1 (withdrawn, refunded) stays, R4 (removed, nothing) is not there; the C1 pair is in registration-id order');
select is(tests.rows107('dana', 'Mustangs'), 'C3|Beta|8U|active|' || tests.today107('Mustangs') || '|unpaid|~|~|0|0|~', '[AS-15] Mustangs'' page: its one registration, Unpaid');
select is(tests.rows107('pia', 'Wimberley'), '<none>', '[AS-18, §3.3] Wimberley''s page: R6 (no fee, no payment) has state none and is not listed');
select is(tests.q_as('hal', $$select count(*) from app.season_payment_rows(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall')) where registration_id = tests.fee_reg('R4')$$), '0', '[AS-18] the removed registration with nothing is not on the page');
select is(tests.rb('select tests.fee_mark_row(tests.fee_reg(''R4''))', $c$tests.q_as('hal', 'select child_first_name || ''|'' || registration_status::text || ''|'' || fee_status || ''|'' || paid_via || ''|'' || net_paid_cents from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R4'')')$c$),
  'C3|removed|paid|cash|15000', '[AS-18] a removed registration with an org mark stays, flagged removed and Paid by the org');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R4''), 15000)', $c$tests.q_as('hal', 'select registration_status::text || ''|'' || fee_status || ''|'' || paid_via from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R4'')')$c$),
  'removed|paid|card', '[AS-18] a removed registration with a card payment stays');
select is(tests.rb('delete from app.card_payment where registration_id = tests.fee_reg(''R1'')', $c$tests.q_as('hal', 'select count(*) from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R1'')')$c$), '0',
  '[AS-18] a withdrawn registration that never had a payment leaves the page');
select is(tests.rb('update app.card_payment set succeeded_at = ''2026-12-03 03:30:00+00'' where registration_id = tests.fee_reg(''R2'')', $c$tests.q_as('hal', 'select paid_on::text from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R2'')')$c$), '2026-12-02',
  '[FR-013, ADR 0013] 2026-12-03 03:30Z is 21:30 on 2 December in Chicago: the org-local date is 2026-12-02, not the UTC date');
select is(tests.rb('update app.card_payment set succeeded_at = ''2026-12-03 06:00:00+00'' where registration_id = tests.fee_reg(''R2'')', $c$tests.q_as('hal', 'select paid_on::text from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R2'')')$c$), '2026-12-03',
  '[FR-013] 06:00Z is midnight in Chicago: the new local day starts (2026-12-03)');
select is(tests.rb('update app.card_payment set succeeded_at = ''2026-12-03 05:59:59+00'' where registration_id = tests.fee_reg(''R2'')', $c$tests.q_as('hal', 'select paid_on::text from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R2'')')$c$), '2026-12-02',
  '[FR-013] one second earlier it is still the 2nd');
select is(tests.rb('update app.card_payment set amount_refunded_cents = 5000, refunds = ''[{"id":"re_x","amountCents":5000,"at":"2026-12-20T05:59:00Z"}]''::jsonb where registration_id = tests.fee_reg(''R2'')',
                   $c$tests.q_as('hal', 'select fee_status || ''|'' || net_paid_cents || ''|'' || refunded_cents || ''|'' || refunded_on::text from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R2'')')$c$),
  'paid|10000|5000|2026-12-19', '[AS-13, M13] a partial refund of $50 on a Paid row: still Paid, net $100, refunded $50 on the org-local date of the refund (05:59Z on the 20th is 23:59 on the 19th in Chicago)');
select is(tests.rb('select 1', $c$tests.q_as('hal', 'select count(*) from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) t where t::text ~* ''(birth|dob|grade|guardian|phone|email|note|cheque|stripe|acct_|pi_)''')$c$), '0',
  '[FR-014, FR-015, FR-016] a payment row mentions no birth date, grade, guardian, contact, mark note, method detail or Stripe id');
select is(tests.rb(tests.arch107(), $c$tests.q_as('hal', 'select count(*) from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''))')$c$), '4', '[edge "archived season"] payment records stay readable in an archived season');

-- ---------------------------------------------------------------------------------------------------------
-- 5. The payment page (§3.3, AS-16): fee, status, standing_count, the history newest first, org-local dates
-- ---------------------------------------------------------------------------------------------------------
select is(tests.det107('hal', 'Chargers', 'R2', 'child_first_name, child_last_name, division_name, registration_status, fee_cents, fee_status, standing_count, season_archived'), 'C1|Alpha|3rd–4th|active|15000|paid|1|false',
  '[AS-16] the payment page of R2: the child''s name, division, the fee, its status, one standing payment');
select is(tests.hist107('hal', 'Chargers', 'R2'), '[{"on": "2026-12-02", "kind": "card", "amountCents": 15000}]', '[AS-16, §3.3] R2''s history: one card payment, $150 on 2026-12-02 (no status key, no id)');
select is(tests.hist107('hal', 'Chargers', 'R1'), '[{"on": "2026-12-05", "kind": "refund", "amountCents": 15000}, {"on": "2026-11-30", "kind": "card", "amountCents": 15000}]',
  '[AS-13, AS-16] R1''s history, newest first: the refund (2026-12-05), then the card payment, whose org-local date is 2026-11-30 (02:30Z on 1 December is 20:30 on 30 November in Chicago)');
select is(tests.hist107('hal', 'Chargers', 'R5'), jsonb_build_array(jsonb_build_object('kind', 'mark', 'method', 'cash', 'note', 'Cheque 1042', 'by', 'Hal Hill', 'on', tests.today107(), 'undone', 'null'::jsonb))::text,
  '[AS-16, AS-17] R5''s history: the mark, its method, its note, who marked it (a name only a fees.read holder sees) and when; not undone');
select is(tests.rb(tests.as107('ida', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))), $c$tests.hist107('hal', 'Chargers', 'R5')$c$),
  jsonb_build_array(jsonb_build_object('kind', 'mark', 'method', 'cash', 'note', 'Cheque 1042', 'by', 'Hal Hill', 'on', tests.today107(), 'undone', jsonb_build_object('by', app.display_name(tests.uid('ida')), 'on', tests.today107())))::text,
  '[AS-17] an undone mark stays in the history, with who undid it and when');
select is(tests.rb(tests.as107('ida', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))), $c$tests.det107('hal', 'Chargers', 'R5', 'fee_status, standing_count')$c$), 'unpaid|0', '[AS-17] ... and the registration is Unpaid again with no standing payment');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R5''), 15000)', $c$tests.det107('hal', 'Chargers', 'R5', 'fee_status, standing_count')$c$), 'paid|2',
  '[AS-23, M14] marked paid, then a card payment succeeds: Paid, standing_count 2 (the page says "Paid twice. Refund one in Stripe.")');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R5''), 15000)', $c$tests.hq107('hal', 'R5', $$(history -> 0 ->> 'kind') || '/' || (history -> 1 ->> 'kind') || '/' || jsonb_array_length(history)$$)$c$), 'mark/card/2',
  '[AS-16] ... and the history lists both, the later (the mark, made today) first');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000); select tests.fee_card(''b'', tests.fee_reg(''R3''), 15000, ''succeeded'', 0, ''2026-12-03 10:00:00+00'', ''bob'')', $c$tests.hq107('hal', 'R3', $$fee_status || '|' || standing_count || '/' || jsonb_array_length(history)$$)$c$), 'paid|2/2',
  '[AS-23] two guardians'' payments: Paid, standing_count 2, two history items');
select is(tests.hist107('hal', 'Chargers', 'R3') || '/' || tests.det107('hal', 'Chargers', 'R3', 'fee_status, standing_count'), '[]/unpaid|0', '[AS-16] an unpaid registration: an empty history, standing_count 0');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''processing'')', $c$tests.hist107('hal', 'Chargers', 'R3')$c$), '[]', '[§3.3] "succeeded payments only": a payment still processing is not in the history');
select is(tests.rb('select tests.fee_card(''a'', tests.fee_reg(''R3''), 15000, ''succeeded'', 5000); update app.card_payment set refunds = ''[{"id":"re_a","amountCents":2000,"at":"2026-12-05T15:00:00Z"},{"id":"re_b","amountCents":3000,"at":"2026-12-09T10:00:00Z"}]''::jsonb where id = tests.uid(''card:a'')',
                   $c$tests.hq107('hal', 'R3', $$(select string_agg(i.item ->> 'kind' || ':' || (i.item ->> 'amountCents') || ':' || (i.item ->> 'on'), ',' order by i.o) from jsonb_array_elements(history) with ordinality i(item, o))$$)$c$),
  'refund:3000:2026-12-09,refund:2000:2026-12-05,card:15000:2026-12-02', '[AS-13, §3.3] one history item per refund, newest first, then the card payment');
select is(tests.rb(tests.arch107(), $c$tests.det107('hal', 'Chargers', 'R2', 'season_archived, fee_status')$c$), 'true|paid', '[edge "archived season"] the payment page of an archived season: archived true, the record readable');
select is(tests.det107('hal', 'Chargers', 'R1', 'registration_status, fee_status, standing_count'), 'withdrawn|refunded|0', '[AS-18] the payment page of a withdrawn registration says so');

-- ---------------------------------------------------------------------------------------------------------
-- 6. A guardian's nine appended columns (§3.4, FR-016, H2); active registrations only ("Changed after approval" 4)
-- ---------------------------------------------------------------------------------------------------------
-- columns: fee_status|fee_cents|paid_via|card_paid_cents|paid_on|refunded_cents|refunded_on|can_pay|first_card_paid_cents  (null = ~)
select is(tests.mcr107('alice', 'C1', 'org_name'), 'Chargers:Chargers;Wimberley:Wimberley', 'premise: alice''s C1 rows are the two active registrations, R2 and R6; the withdrawn R1 (with a refunded payment) is not listed (009: active only)');
select is(tests.mcr107(v.who, v.child), v.expect, '[FR-016, AS-12, AS-13, §3.4] ' || v.label)  /* n=9 */
  from (values
    ('alice', 'C1', 'Chargers:paid|15000|card|15000|2026-12-02|~|~|false|15000;Wimberley:none|~|~|~|~|~|~|false|~', 'C1 as seeded: paid by card, no Pay button; Wimberley no fee'),
    ('alice', 'C2', 'Chargers:unpaid|15000|~|~|~|~|~|true|~', 'C2: Unpaid, may pay'),
    ('dana',  'C3', 'Chargers:paid|15000|org|~|' || tests.today107() || '|~|~|false|~;Mustangs:unpaid|9000|~|~|~|~|~|false|~', 'C3: Chargers marked by the org (paid_via org, the mark''s date, no card amount); Mustangs Unpaid without a Pay button (not connected)'),
    ('bob',   'C1', 'Chargers:paid|15000|card|15000|2026-12-02|~|~|false|15000;Wimberley:none|~|~|~|~|~|~|false|~', 'bob reads what alice reads'),
    ('olga',  'C1', '<null>', 'an outsider reads nothing'),
    ('hal',   'C2', '<null>', 'an admin who is not the child''s guardian reads nothing (the admin reads are the Payments pages)'),
    ('gus',   'C1', '<null>', 'a removed guardian reads nothing'),
    ('evan',  'C3', '<null>', 'a pending invitee reads nothing'),
    ('alice', 'C3', '<null>', 'another family''s child')
  ) v(who, child, expect, label);
select is(tests.rb('update app.card_payment set amount_refunded_cents = 5000, refunds = ''[{"id":"re_x","amountCents":5000,"at":"2026-12-05T15:00:00Z"}]''::jsonb where registration_id = tests.fee_reg(''R2'')', $c$tests.mcr107('alice', 'C1')$c$),
  'Chargers:paid|15000|card|15000|2026-12-02|5000|2026-12-05|false|15000;Wimberley:none|~|~|~|~|~|~|false|~', '[AS-13] a partial refund of $50: still Paid, "Refunded $50 of $150" (refunded_cents 5000 on 2026-12-05), no Pay button');
select is(tests.rb(tests.refunded107(), $c$tests.mcr107('alice', 'C1', 'fee_status, fee_cents, paid_via, card_paid_cents, refunded_cents, refunded_on, can_pay, first_card_paid_cents')$c$),
  'Chargers:refunded|15000|~|15000|15000|2026-12-05|false|15000;Wimberley:none|~|~|~|~|~|false|~', '[AS-13] fully refunded: Refunded, the refunded total and date, no Pay button (the card was the org''s to refund, not a reason to charge again)');
select is(tests.rb('select tests.fee_card(''b'', tests.fee_reg(''R2''), 12000, ''succeeded'', 0, ''2026-12-03 09:00:00+00'')', $c$tests.mcr107('alice', 'C1', 'fee_status, paid_via, card_paid_cents, paid_on, first_card_paid_cents')$c$),
  'Chargers:paid|card|27000|2026-12-02|15000;Wimberley:none|~|~|~|~', '[H2, "Changed after approval" 5] two card payments: the row says "Paid $150 on 2026-12-02" (the first), the total of the card payments is 27000');
select is(tests.rb('select tests.fee_mark_row(tests.fee_reg(''R2''))', $c$tests.mcr107('alice', 'C1', 'fee_status, paid_via, card_paid_cents, paid_on')$c$), 'Chargers:paid|card|15000|2026-12-02;Wimberley:none|~|~|~',
  '[AS-23] a card payment AND an org mark: the row reads as paid by card (a live card payment wins), with its date');
select is(tests.rb('delete from app.card_payment where registration_id = tests.fee_reg(''R2''); select tests.fee_mark_row(tests.fee_reg(''R2''))', $c$tests.mcr107('alice', 'C1', 'fee_status, paid_via, card_paid_cents, paid_on, first_card_paid_cents')$c$),
  'Chargers:paid|org|~|' || tests.today107() || '|~;Wimberley:none|~|~|~|~', '[FR-016, AS-12] marked by the org only: paid_via org, the org-local date of the mark, no card amounts');
select is(tests.rb('delete from app.card_payment where registration_id = tests.fee_reg(''R2''); select tests.fee_mark_row(tests.fee_reg(''R2'')); select tests.fee_undo_row(tests.fee_reg(''R2'')); select tests.fee_card(''z'', tests.fee_reg(''R2''), 15000, ''succeeded'', 15000)', $c$tests.mcr107('alice', 'C1', 'fee_status')$c$), 'Chargers:refunded;Wimberley:none', 'control: an undone mark does not count toward Paid in the guardian''s view either');
select is(tests.rb(tests.as107('alice', 'select app.withdraw_registration(tests.fee_reg(''R2''))'), $c$tests.mcr107('alice', 'C1', 'org_name')$c$), 'Wimberley:Wimberley',
  '["Changed after approval" 4] after the guardian withdraws R2 (paid by card), the child page no longer lists it: a guardian does not see the fee of a withdrawn or removed registration');
select is(tests.rb(tests.arch107(), $c$tests.mcr107('alice', 'C2', 'fee_status, fee_cents, can_pay')$c$), 'Chargers:unpaid|15000|false', '[FR-009, edge "archived season"] no Pay button in an archived season');
select is(tests.rb(tests.acctst107('restricted'), $c$tests.mcr107('alice', 'C2', 'fee_status, can_pay')$c$), 'Chargers:unpaid|false', '[AS-6] with the account restricted: still Unpaid, no Pay button');
select is(tests.rb(tests.acctst107('active') || '; update app.org_stripe_account set details_submitted = false', $c$tests.mcr107('alice', 'C2', 'fee_status, can_pay')$c$), 'Chargers:unpaid|true', 'control: an active account can take cards whatever its details flag says (Stripe''s capability is the truth)');
select is(tests.rb('delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', $c$tests.mcr107('alice', 'C2', 'fee_status, fee_cents, can_pay')$c$), 'Chargers:none|~|false', '[AS-5] a cleared fee takes the Unpaid label and the Pay button away');
select is(tests.rb('update app.season_fee set amount_cents = 12000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', $c$tests.mcr107('alice', 'C2', 'fee_status, fee_cents, can_pay')$c$), 'Chargers:unpaid|12000|true', '[FR-008, AS-14] the unpaid row owes the CURRENT fee');

-- principal 3: paid_via / paid_at are derived once (fee_state_rows) and both reads use them. R2 paid by card on 2026-12-02, that payment then fully
-- refunded, and a cash mark standing since today: the guardian reads "paid to the org on the mark's date" (no card amount), the admin "cash on the mark's date".
select is(tests.rb(tests.refunded107() || '; select tests.fee_mark_row(tests.fee_reg(''R2''))', $c$tests.mcr107('alice', 'C1', 'fee_status, paid_via, paid_on, first_card_paid_cents')$c$),
  'Chargers:paid|org|' || tests.today107() || '|~;Wimberley:none|~|~|~',
  '[principal 3, §3.4] card paid, fully refunded, then a mark: the guardian sees Paid to the org on the mark''s date, not the card''s date, and no card amount');
select is(tests.rb(tests.refunded107() || '; select tests.fee_mark_row(tests.fee_reg(''R2''))', $c$tests.q_as('hal', 'select fee_status || ''|'' || paid_via || ''|'' || paid_on::text from app.season_payment_rows(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall'')) where registration_id = tests.fee_reg(''R2'')')$c$),
  'paid|cash|' || tests.today107(), '[principal 3, §3.3] the same registration on the admin''s Payments page: Cash on the mark''s date (the same derivation)');

-- ---------------------------------------------------------------------------------------------------------
-- 7. registration_link: fee_cents and card_payments are null unless state = 'open' (P29, FR-022 of 009: "names only")
-- ---------------------------------------------------------------------------------------------------------
select is(tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')') || '|' || tests.lk107('tests.reg_code(''Mustangs'', ''Reg Fall'')') || '|' || tests.lk107('tests.reg_code(''Wimberley'', ''Reg Fall'')'), 'open/15000/true|open/9000/false|open/~/false',
  '[AS-7, AS-6] open: the fee and whether cards are available (Chargers connected: true; Mustangs not: false; Wimberley no fee: null fee)');
select is(tests.lkkeys107('tests.reg_code(''Chargers'', ''Reg Fall'')'), 'age_as_of,card_payments,close_date,divisions,end_date,fee_cents,items,org_name,questions_version,season_id,season_name,sign_ups_closed,sport,start_date,state,waitlist_open,waivers', '[AS-7] open: every column of the page is set (Chargers has a close date and a fee)');
select is(tests.lkkeys107('tests.reg_code(''Mustangs'', ''Reg Fall'')'), 'age_as_of,card_payments,divisions,end_date,fee_cents,items,org_name,questions_version,season_id,season_name,sign_ups_closed,sport,start_date,state,waitlist_open,waivers', '[AS-7] open, no close date: close_date null, the rest set');
select is(tests.lkkeys107('tests.reg_code(''Wimberley'', ''Reg Fall'')'), 'age_as_of,card_payments,divisions,end_date,items,org_name,questions_version,season_id,season_name,sign_ups_closed,sport,start_date,state,waitlist_open,waivers', '[AS-7] open with no fee: fee_cents is null, card_payments false (not null)');
select is(tests.rb(tests.as107('hal', format('select app.close_registration(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), %s)', tests.window_version('Chargers', 'Reg Fall'))),
                   $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')') || '|' || tests.lkkeys107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'closed/~/~|org_name,season_name,state',
  '[P29, FR-022 of 009] an admin-closed window with a fee set and Stripe connected: state closed, names only, fee_cents and card_payments null');
select is(tests.rb('update app.registration_window set close_date = (now() at time zone ''America/Chicago'')::date - 1 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')',
                   $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')') || '|' || tests.lkkeys107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'closed/~/~|org_name,season_name,state', '[P29] a close date that has passed: closed, names only');
select is(tests.rb('update app.season set start_date = (now() at time zone ''America/Chicago'')::date - 20, end_date = (now() at time zone ''America/Chicago'')::date - 1 where id = tests.season_id(''Chargers'', ''Reg Fall'')',
                   $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')') || '|' || tests.lkkeys107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'not_open/~/~|org_name,season_name,state', '[P29] a season that has ended: not_open, names only');
select is(tests.rb(tests.arch107(), $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')') || '|' || tests.lkkeys107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'not_open/~/~|org_name,season_name,state', '[P29] an archived season: not_open, names only');
select is(tests.lk107('''doesnotexist00000000000''') || '|' || tests.lkkeys107('''doesnotexist00000000000''') || '|' || tests.lk107('null'), 'invalid/~/~|state|invalid/~/~', '[P29, FR-004 of 009] an unknown or null code: invalid, nothing else');
select is(tests.rb(tests.acctst107('restricted'), $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'open/15000/false', '[AS-6] open, the account restricted: the fee shows, cards are not available');
select is(tests.rb('delete from app.org_stripe_account', $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'open/15000/false', '[AS-6] open, Stripe never connected: the fee shows, cards are not available');
select is(tests.rb('delete from app.season_fee where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', $c$tests.lk107('tests.reg_code(''Chargers'', ''Reg Fall'')')$c$), 'open/~/true', '[AS-7] no fee: the page keeps today''s line (fee_cents null); the org can still take cards');

select * from finish();
rollback;
