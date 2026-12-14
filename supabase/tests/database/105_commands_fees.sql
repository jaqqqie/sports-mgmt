-- 105_commands_fees.sql  (013 T012, tests-first; FR-004, FR-005, FR-007, FR-009, FR-012, FR-014, FR-018, AS-5, AS-6, AS-11, AS-16, AS-17, AS-21, AS-23, Principle IV; data-model 013 §3.2, §7 row 105; "Changed after approval" 3, 7, 9 (M11); M1, M2, M5, M11)
-- Each command's refusals in data-model §3.2's order, what it writes and audits, and that a refusal writes nothing:
--   permission (SM001 not held / SM016 held without a fresh check) -> season or registration in the org (SM001 / SM023) -> ended registration (SM023) -> archived season (SM026)
--   -> amount range (SM009, detail amountCents) -> version (SM022) -> state (SM054 paid, SM055 no fee, SM056 cards unavailable).
--   set_season_fee: insert, update, no-op, clear, version rules.   record_org_stripe_account: first connect, live statuses kept, a closed account replaced (M11), one account one org.
--   begin_card_payment: guardian only, new / replay, refusals, writes nothing (AS-23: a second guardian's own attempt).   record_card_payment: M1's refusals.
--   mark_fee_paid / undo_fee_mark.   M2: nothing an authenticated user can run writes Stripe-reported state.   FR-018: an Unpaid registration is treated exactly like a Paid or Refunded one.
-- Every write a check makes happens inside tests.rb (rolled back), so no check leaks into the next; a statement that only refuses is run directly.
-- World: tests.seed_all_013() (the 012 world + the fee world; R8 = C4's Chargers registration exists from the 010 world on and is unpaid; R2 is on team Navy, paid by card).
-- SM057 (fee_already_marked) is not reachable through mark_fee_paid: a standing mark makes the state Paid, so SM054 answers first (data-model §3.2's order); the unique index is proved in 103.
begin;
select plan(219);

select tests.seed_all_013();

-- ---- helpers (all SQL-text builders; nothing here writes until it is executed inside a rolled-back block) ----
-- the SQLSTATE of a command run as p_who, then the audit entries it added (the count read immediately before the action): a refusal must read 'SMxxx/0'
create function tests.ref105(p_who text, p_sql text) returns text language plpgsql as $f$
declare v_before int := tests.audit_total(); v_err text;
begin
  v_err := tests.err_as(p_who, p_sql);
  return v_err || '/' || (tests.audit_total() - v_before)::text;
end $f$;
-- runs p_sql as p_who (its own statement, errors propagate) and returns to the owner: the way a rolled-back setup performs a command
create function tests.do105(p_who text, p_sql text) returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  perform tests.act_as(p_who);
  execute p_sql;
  perform tests.become_owner();
end $f$;
create function tests.as105(p_who text, p_sql text) returns text language sql as $f$ select format('select tests.do105(%L, %L)', p_who, p_sql) $f$;
-- a command run as p_who inside a rolled-back block: its result text (v), the audit entries it added (d: 'n/sensitive/action'), its SQLSTATE (e)
create function tests.v105(p_who text, p_sql text) returns text language sql as $f$ select tests.q_as(p_who, p_sql) $f$;
create function tests.d105(p_who text, p_sql text) returns text language sql as $f$ select tests.audit_delta_as(p_who, p_sql) $f$;
create function tests.e105(p_who text, p_sql text) returns text language sql as $f$ select tests.err_as(p_who, p_sql) $f$;
-- the org's 'Reg Fall' season archived by its admin (setup text)
create function tests.arch105(p_org text) returns text language sql as $f$
  select tests.as105(case p_org when 'Chargers' then 'hal' when 'Mustangs' then 'dana' when 'Wimberley' then 'pia' else 'ida' end,
    format('select app.archive_season(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), tests.season_version(%L, ''Reg Fall''))', p_org, p_org, p_org)) $f$;
-- Wimberley connected through the command, then Stripe says active (setup text)
create function tests.wimconn105() returns text language sql as $f$
  select tests.as105('pia', tests.fee_sql_connect('Wimberley', 'acct_testwimberley'))
         || '; update app.org_stripe_account set card_payments_status = ''active'', details_submitted = true where organization_id = tests.org_id(''Wimberley'')' $f$;
-- Chargers' account status as Stripe reports it (setup text, owner write)
create function tests.acctst105(p_status text) returns text language sql as $f$
  select format('update app.org_stripe_account set card_payments_status = %L where organization_id = tests.org_id(''Chargers'')', p_status) $f$;
-- 'account/status/details_submitted/never synced/connected by the org's admin' of the org's account row
create function tests.acctrow105(p_org text default 'Chargers') returns text language sql as $f$
  select tests.q(format($q$select stripe_account_id || '/' || card_payments_status || '/' || details_submitted::text || '/' || (status_synced_at is null)::text || '/' || (connected_by_adult_id = tests.uid(%L))::text
                          from app.org_stripe_account where organization_id = tests.org_id(%L)$q$, case p_org when 'Chargers' then 'hal' when 'Wimberley' then 'pia' else 'dana' end, p_org)) $f$;
-- 'standing marks/all marks' of a registration
create function tests.markrow105(p_reg uuid) returns text language sql as $f$
  select tests.q(format($q$select count(*) filter (where undone_at is null) || '/' || count(*) from app.fee_mark where registration_id = %L$q$, p_reg)) $f$;
create function tests.lastaudit105(p_action text, p_expr text) returns text language sql as $f$
  select tests.q(format($q$select %s from audit.entry where action = %L order by id desc limit 1$q$, p_expr, p_action)) $f$;
-- setup text: a payment attempt row (status requires_payment_method) with the attempt id of that label, started by p_by
create function tests.attempt105(p_label text, p_reg uuid, p_by text default 'alice') returns text language sql as $f$
  select format('select tests.fee_card(%L, %L::uuid, 15000, ''requires_payment_method'', 0, now(), %L); update app.card_payment set id = tests.uid(%L) where id = tests.uid(%L)',
                p_label, p_reg, p_by, 'attempt:' || p_label, 'card:' || p_label) $f$;
-- R2's three states (setup text): paid as seeded; unpaid = its card payment gone; refunded = that payment fully refunded
create function tests.unpaid105() returns text language sql as $f$ select 'delete from app.card_payment where registration_id = tests.fee_reg(''R2'')' $f$;
create function tests.refunded105() returns text language sql as $f$
  select $s$update app.card_payment set amount_refunded_cents = amount_cents, refunds = '[{"id":"re_fr18","amountCents":15000,"at":"2026-12-05T15:00:00Z"}]'::jsonb where registration_id = tests.fee_reg('R2')$s$ $f$;

select is(tests.q($$select (select count(*) from app.season_fee) || '/' || (select count(*) from app.fee_mark) || '/' || (select count(*) from app.card_payment)$$), '2/1/2',
  'premise: the fee world exists on top of the 012 world (2 fees, 1 mark, 2 card payments), so the refusals below are not vacuous');
select is(tests.fee_state(tests.fee_reg('R2')) || '/' || tests.fee_state(tests.fee_reg('R3')) || '/' || tests.fee_state(tests.fee_reg('R8')) || '/' || tests.fee_state(tests.fee_reg('R5')), 'paid/unpaid/unpaid/paid',
  'premise: R2 paid by card, R3 and R8 unpaid, R5 paid by a mark');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Permission: every fee command refuses everyone but a fresh admin of the org, and writes nothing (SC-004, FR-014, AS-19, AS-21)
-- ---------------------------------------------------------------------------------------------------------
-- SM001 = the permission is not held (existence not revealed); SM016 = held, but no fresh second-step check
select is(tests.ref105(p.who, c.sql), p.expect, '[FR-014, AS-19, AS-21] ' || c.label || ' as ' || p.who || ' refused: ' || p.expect)  /* n=52 */
  from (values
    ('set_season_fee',            tests.fee_sql_set('Chargers', '1', '12000')),
    ('record_org_stripe_account', tests.fee_sql_connect('Chargers', 'acct_zzz1')),
    ('mark_fee_paid',             tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))),
    ('undo_fee_mark',             tests.fee_sql_undo('Chargers', tests.fee_reg('R5')))
  ) c(label, sql)
  cross join (values
    ('luis', 'SM001/0'), ('kendra', 'SM001/0'), ('priya', 'SM001/0'), ('olga', 'SM001/0'), ('alice', 'SM001/0'), ('bob', 'SM001/0'), ('dana', 'SM001/0'),
    ('pia', 'SM001/0'), ('carla', 'SM001/0'), ('kim', 'SM001/0'), ('gus', 'SM001/0'), ('hal_stale', 'SM016/0'), ('hal_nocheck', 'SM016/0')
  ) p(who, expect);
select is(tests.rb('select tests.pass_mfa(''tom'')', $c$tests.ref105('tom', tests.fee_sql_set('Chargers', '1', '12000'))$c$), 'SM001/0',
  '[FR-014, Assumptions] the treasurer, even after a fresh check, holds no fee permission: set_season_fee SM001');
select is(tests.rb('select tests.pass_mfa(''tom'')', $c$tests.ref105('tom', tests.fee_sql_mark('Chargers', tests.fee_reg('R3')))$c$), 'SM001/0', '[FR-014] ... and mark_fee_paid SM001');
select is(tests.ref105('jon', tests.fee_sql_set('Mustangs', '1', '5000')), 'SM016/0', '[FR-014, AS-21] jon, an admin of Mustangs with no second factor, holds the permission but has no fresh check: SM016');
select is(tests.ref105('hal', tests.fee_sql_set('Mustangs', '1', '5000')) || '/' || tests.ref105('ida', tests.fee_sql_set('Mustangs', '1', '5000')), 'SM001/0/SM001/0',
  '[SC-004] a fresh admin of a neighbouring org (hal, ida: Chargers) cannot change Mustangs'' fee: SM001');
select is(tests.fee_row('Chargers') || '/' || tests.fee_row('Chargers', 'version') || '/' || tests.fee_row('Mustangs') || '/' || tests.acctrow105(), '15000/1/9000/acct_testchargers/active/true/false/true',
  '[SC-004] every refusal above wrote nothing: the fees and the account are as seeded (synced at the seed, connected by hal)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. set_season_fee (FR-007, AS-4, AS-5, ADR 0014): season, archived, range, version, no-op, clear; one audit entry per change
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ref105('hal', 'select app.set_season_fee(tests.org_id(''Chargers''), tests.season_id(''Mustangs'', ''Reg Fall''), 1, 10000)') || '/'
          || tests.ref105('hal', 'select app.set_season_fee(tests.org_id(''Chargers''), gen_random_uuid(), null, 10000)'), 'SM023/0/SM023/0',
  '[§3.2] a season of another org, or one that does not exist, under hal''s own org id: SM023 (gone)');
select is(tests.rb(tests.arch105('Chargers'), $c$tests.ref105('hal', tests.fee_sql_set('Chargers', '1', '12000'))$c$), 'SM026/0', '[FR-007, edge "archived season"] an archived season''s fee cannot change: SM026');
select is(tests.rb(tests.arch105('Chargers'), $c$tests.ref105('hal', tests.fee_sql_set('Chargers', '7', '99'))$c$), 'SM026/0', '[§3.2 order] archived comes before the range check and the version check');
select is(tests.err_detail_as('hal', tests.fee_sql_set('Chargers', '1', v.amount)), 'SM009:amountCents',
  '[FR-007, AS-5, §3.2] amount ' || v.amount || ' is outside $1.00-$2,000.00: SM009, detail amountCents (422 fields.amountCents = range)')  /* n=5 */
  from (values ('99'), ('0'), ('-1'), ('200001'), ('100000000')) v(amount);
select is(tests.err_detail_as('hal', tests.fee_sql_set('Chargers', '7', '99')), 'SM009:amountCents', '[§3.2 order] the range check comes before the version check (stale version 7 and amount 99: SM009)');
select is(tests.rb('', format($c$tests.v105('hal', tests.fee_sql_set('Chargers', '1', %L)) || '/' || tests.fee_row('Chargers') || '/' || tests.fee_row('Chargers', 'version')$c$, v.amount)), '2/' || v.amount || '/2',
  '[FR-007] ' || v.amount || ' cents is accepted (the bounds are inclusive): version 2 is returned and stored')  /* n=3 */
  from (values ('100'), ('200000'), ('12000')) v(amount);
select is(tests.ref105('hal', tests.fee_sql_set('Chargers', 'null', '12000')) || '/' || tests.ref105('hal', tests.fee_sql_set('Chargers', '2', '12000')) || '/' || tests.ref105('hal', tests.fee_sql_set('Chargers', '0', '12000')),
  'SM022/0/SM022/0/SM022/0', '[ADR 0014] a fee that exists needs its version (1): null, 2 and 0 are the edit conflict SM022 (the code and message open_registration uses)');
select is(tests.ref105('pia', tests.fee_sql_set('Wimberley', '1', '10000')) || '/' || tests.ref105('pia', tests.fee_sql_set('Wimberley', '0', '10000')), 'SM022/0/SM022/0',
  '[§3.2] with no fee row the expected version must be null: 1 and 0 are SM022');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', '12000')), $c$tests.ref105('hal', tests.fee_sql_set('Chargers', '1', '13000'))$c$), 'SM022/0',
  '[ADR 0014, "Changed after approval" 7] two admins changing the fee at once: the second, holding the old version, gets SM022 and nothing is written');
-- first set (pia, Wimberley: no fee)
select is(tests.rb('', $c$tests.v105('pia', tests.fee_sql_set('Wimberley', 'null', '10000')) || '/' || tests.fee_row('Wimberley') || '/' || tests.fee_row('Wimberley', 'version')$c$), '1/10000/1', '[FR-007, AS-4] the first fee of a season is version 1');
select is(tests.rb('', $c$tests.d105('pia', tests.fee_sql_set('Wimberley', 'null', '10000'))$c$), '1/0/fee.amount_changed', '[FR-007, Principle IV] setting a fee writes exactly one fee.amount_changed entry (and nothing sensitive)');
select is(tests.rb(tests.as105('pia', tests.fee_sql_set('Wimberley', 'null', '10000')),
                   $c$tests.lastaudit105('fee.amount_changed', $$coalesce(before ->> 'amountCents', 'null') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'seasonName') || '/' || (organization_ids = array[tests.org_id('Wimberley')])::text$$)$c$),
  'null/10000/Reg Fall/true', '[§2.4] the first set: before amountCents null (no fee), after the amount and the season name, scoped to the org');
-- change 15000 -> 12000 (hal)
select is(tests.rb('', $c$tests.d105('hal', tests.fee_sql_set('Chargers', '1', '12000'))$c$), '1/0/fee.amount_changed', '[FR-007, AS-4, Principle IV] changing a fee writes exactly one entry');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', '12000')),
                   $c$tests.lastaudit105('fee.amount_changed', $$(before ->> 'amountCents') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'seasonName') || '/' || (actor_adult_id = tests.uid('hal'))::text || '/' || actor_display_name || '/' || (child_id is null)::text$$)$c$),
  '15000/12000/Reg Fall/true/Hal Hill/true', '[FR-007, §2.4] the change entry has the old and the new amount, the season name and the admin; it belongs to no child');
-- no-ops
select is(tests.rb('', $c$tests.v105('hal', tests.fee_sql_set('Chargers', '1', '15000')) || '/' || tests.d105('hal', tests.fee_sql_set('Chargers', '1', '15000')) || '/' || tests.fee_row('Chargers', 'version')$c$), '1/0/0/-/1',
  '[§3.2] the same amount again: nothing is written (no entry, no version bump), the current version is returned');
select is(tests.rb('', $c$tests.v105('pia', tests.fee_sql_set('Wimberley', 'null', 'null')) || '/' || tests.d105('pia', tests.fee_sql_set('Wimberley', 'null', 'null')) || '/' || tests.fee_row('Wimberley')$c$), '<null>/0/0/-/<none>',
  '[§3.2] clearing a fee that does not exist: nothing written, null returned');
-- clear
select is(tests.rb('', $c$tests.v105('hal', tests.fee_sql_set('Chargers', '1', 'null')) || '/' || tests.fee_row('Chargers')$c$), '<null>/~', '[FR-007, AS-5] clearing the field removes the fee: null returned; the row stays with no amount (principal 6: the version never repeats)');
select is(tests.rb('', $c$tests.d105('hal', tests.fee_sql_set('Chargers', '1', 'null'))$c$), '1/0/fee.amount_changed', '[FR-007, Principle IV] clearing a fee is audited');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', 'null')),
                   $c$tests.lastaudit105('fee.amount_changed', $$(before ->> 'amountCents') || '/' || coalesce(after ->> 'amountCents', 'null')$$)$c$), '15000/null', '[§2.4] the clearing entry: before 15000, after amountCents null');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', 'null')),
                   $c$tests.fee_state(tests.fee_reg('R2')) || '/' || tests.fee_state(tests.fee_reg('R3')) || '/' || tests.fee_state(tests.fee_reg('R5'))$c$), 'paid/none/paid',
  '[FR-008, edge "clearing the fee"] clearing the fee leaves paid rows Paid and takes the Unpaid label off the rest');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', 'null')) || '; ' || tests.as105('hal', tests.fee_sql_set('Chargers', 'null', '8000')), $c$tests.fee_row('Chargers', 'version')$c$), '3',
  '[principal 6, ADR 0014] a cleared fee set again carries on from the cleared row''s version (1, cleared 2, set 3): a version is never reused');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', 'null')), $c$tests.fee_row('Chargers', 'version') || '/' || tests.q_as('hal', $$select coalesce(amount_cents::text, '~') || '/' || coalesce(version::text, '~') || '/' || coalesce(updated_by_name, '~') from app.season_fee_card(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))$$)$c$), '2/~/~/~',
  '[principal 6] the cleared row bumps the version to 2 but the Fees card reads it as no fee (no amount, no version, no editor)');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', 'null')), $c$tests.ref105('ida', tests.fee_sql_set('Chargers', '1', '9000'))$c$), 'SM022/0',
  '[principal 6, ADR 0014] a second admin who still holds version 1 after the fee was cleared gets SM022 (edit conflict), and nothing is written');
select is(tests.rb(tests.as105('hal', tests.fee_sql_set('Chargers', '1', 'null')) || '; ' || tests.as105('hal', tests.fee_sql_set('Chargers', 'null', '8000')), $c$tests.ref105('ida', tests.fee_sql_set('Chargers', '1', '9000'))$c$), 'SM022/0',
  '[principal 6, ADR 0014] ... and still SM022 after the fee was cleared and set again (before: the new row was version 1 again and the stale edit went through)');

-- ---------------------------------------------------------------------------------------------------------
-- 3. record_org_stripe_account (FR-004, AS-1-3, M11): first connect, live accounts kept, a closed account replaced, one account one org
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_detail_as('pia', tests.fee_sql_connect('Wimberley', v.acct)), 'SM009:stripeAccountId', '[§3.2] "' || v.acct || '" is no Stripe account id: SM009, detail stripeAccountId')  /* n=4 */
  from (values ('acct_'), ('nope'), ('acct_ab-c'), ('4242424242424242')) v(acct);
select is(tests.rb('', $c$tests.v105('pia', tests.fee_sql_connect('Wimberley', 'acct_testwimberley')) || '/' || tests.acctrow105('Wimberley')$c$),
  'acct_testwimberley/acct_testwimberley/pending/false/true/true', '[FR-004, AS-2] the first connection stores the account as pending, details not submitted, never synced, connected by the admin');
select is(tests.rb('', $c$tests.d105('pia', tests.fee_sql_connect('Wimberley', 'acct_testwimberley'))$c$), '1/0/fee.stripe_connected', '[FR-004, Principle IV] connecting writes one fee.stripe_connected entry');
select is(tests.rb(tests.as105('pia', tests.fee_sql_connect('Wimberley', 'acct_testwimberley')),
                   $c$tests.lastaudit105('fee.stripe_connected', $$(before is null)::text || '/' || (after ->> 'orgName') || '/' || (after ->> 'stripeAccountId') || '/' || (child_id is null)::text$$)$c$),
  'true/Wimberley/acct_testwimberley/true', '[§2.4] the first connection: before null, after the org name and the account id');
select is(tests.rb(tests.acctst105(v.status), $c$tests.v105('hal', tests.fee_sql_connect('Chargers', 'acct_zzz2')) || '/' || tests.d105('hal', tests.fee_sql_connect('Chargers', 'acct_zzz3')) || '/' || tests.acctrow105()$c$),
  'acct_testchargers/0/0/-/acct_testchargers/' || v.status || '/true/false/true',
  '[§3.2, research R6] a ' || v.status || ' account is kept: another tap returns the stored account, changes nothing and writes nothing')  /* n=5 */
  from (values ('active'), ('pending'), ('restricted'), ('unsupported'), ('inactive')) v(status);
select is(tests.rb(tests.acctst105('closed'), $c$tests.v105('hal', tests.fee_sql_connect('Chargers', 'acct_newone')) || '/' || tests.acctrow105()$c$),
  'acct_newone/acct_newone/pending/false/true/true', '[M11, FR-004, "Changed after approval" 9] a closed account is replaced: the new id, status pending, details not submitted, never synced, connected by this admin');
select is(tests.rb(tests.acctst105('closed'), $c$tests.d105('hal', tests.fee_sql_connect('Chargers', 'acct_newone'))$c$), '1/0/fee.stripe_connected', '[M11] replacing writes one fee.stripe_connected entry');
select is(tests.rb(tests.acctst105('closed') || '; ' || tests.as105('hal', tests.fee_sql_connect('Chargers', 'acct_newone')),
                   $c$tests.lastaudit105('fee.stripe_connected', $$(before ->> 'stripeAccountId') || '/' || (after ->> 'stripeAccountId') || '/' || (after ->> 'orgName')$$)$c$),
  'acct_testchargers/acct_newone/Chargers', '[M11, §2.4] the replacement entry carries the old and the new account ids');
select is(tests.rb(tests.acctst105('closed') || '; ' || tests.as105('hal', tests.fee_sql_connect('Chargers', 'acct_newone')),
                   $c$tests.q($$select string_agg(distinct stripe_account_id, ',') || '/' || count(*) from app.card_payment where organization_id = tests.org_id('Chargers')$$)$c$),
  'acct_testchargers/2', '[M11, §3.2] payments already recorded keep the account they were charged on');
select is(tests.rb(tests.acctst105('closed'), $c$tests.v105('hal', tests.fee_sql_connect('Chargers', 'acct_testchargers')) || '/' || tests.acctrow105()$c$),
  'acct_testchargers/acct_testchargers/pending/false/true/true', 'a closed account connected again with the same id (a rejected account re-onboarded) re-opens the row as pending');
select is(tests.err_as('pia', tests.fee_sql_connect('Wimberley', 'acct_testchargers')), '23505', '[FR-004, §2.3] a Stripe account already connected to another org cannot be connected to this one (unique)');
select is(tests.q($$select count(*) from app.org_stripe_account$$), '1', '[FR-004] one connection per org, and nothing above leaked: only Chargers is connected');

-- ---------------------------------------------------------------------------------------------------------
-- 4. M2: nothing an authenticated user can run writes Stripe-reported state
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('hal', $$select app.stripe_account_store('acct_testchargers', 'closed', true)$$) || '/' || tests.err_as('alice', $$select app.stripe_account_store('acct_testchargers', 'closed', true)$$)
          || '/' || tests.err_as('anon', $$select app.stripe_account_store('acct_testchargers', 'closed', true)$$), '42501/42501/42501',
  '[M2, FR-017] authenticated (a fresh admin and a guardian) and anon cannot execute app.stripe_account_store');
select is(tests.acctrow105(), 'acct_testchargers/active/true/false/true', '[M2] ... and the stored account state is untouched');
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                           and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+app\.org_stripe_account'$$), 'record_org_stripe_account',
  '[M2] of everything granted to authenticated, only record_org_stripe_account writes org_stripe_account');
select is(tests.q($$select (p.prosrc ~* 'card_payments_status\s*=\s*''active''')::text from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'record_org_stripe_account'$$), 'false',
  '[M2] ... and it never writes an active status: only Stripe''s own report (events, the gateway-backed sync) makes an account active');

-- ---------------------------------------------------------------------------------------------------------
-- 5. begin_card_payment (FR-009, AS-8, AS-11, AS-23): who, new and replay, refusals; it writes nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q_as('alice', tests.fee_sql_begin('b1', 'C2', tests.fee_reg('R3'), 'outcome, amount_cents, stripe_account_id, stripe_payment_intent_id, description, org_name')),
  'new/15000/acct_testchargers/~/Reg Fall · Chargers/Chargers', '[FR-003, FR-009, AS-8] a guardian of C2 may pay R3: the current fee, the org''s account, no PaymentIntent yet, the description "season · org"');
select is(tests.rb('', $c$tests.v105('alice', tests.fee_sql_begin('b1', 'C2', tests.fee_reg('R3'))) || '/' || tests.q('select count(*) from app.card_payment') || '/' || tests.d105('alice', tests.fee_sql_begin('b2', 'C2', tests.fee_reg('R3')))$c$),
  'new/2/0/0/-', '[§3.2] beginning a payment writes nothing: no card_payment row, no audit entry');
select is(tests.q_as('bob', tests.fee_sql_begin('b3', 'C1', tests.fee_reg('R2'))), 'ERROR:SM054', '[FR-009, AS-23] R2 is paid: the server refuses to start a payment (SM054)');
select is(tests.rb(tests.unpaid105(), $c$tests.q_as('bob', tests.fee_sql_begin('b3', 'C1', tests.fee_reg('R2')))$c$), 'new',
  '[AS-11, Principle V] Bob, the other guardian of C1, may pay once C1''s registration is unpaid');
select is(tests.ref105(v.who, tests.fee_sql_begin('r1', v.child, v.reg)), v.expect, '[FR-009, §3.2] begin_card_payment as ' || v.who || ' for ' || v.child || ' (' || v.why || '): ' || v.expect)  /* n=14 */
  from (values
    ('bob',   'C2', tests.fee_reg('R3'), 'SM001/0', 'not C2''s guardian'),
    ('alice', 'C3', tests.fee_reg('R5'), 'SM001/0', 'C3 is dana''s child'),
    ('olga',  'C1', tests.fee_reg('R2'), 'SM001/0', 'an outsider'),
    ('hal',   'C2', tests.fee_reg('R3'), 'SM001/0', 'an admin who is not the child''s guardian'),
    ('gus',   'C1', tests.fee_reg('R2'), 'SM001/0', 'a removed guardian'),
    ('evan',  'C3', tests.fee_reg('R7'), 'SM001/0', 'a pending invitee'),
    ('alice', 'C2', tests.fee_reg('R2'), 'SM001/0', 'the registration is C1''s, not C2''s'),
    ('alice', 'C1', tests.fee_reg('R3'), 'SM001/0', 'the registration is C2''s, not C1''s'),
    ('alice', 'C1', tests.fee_reg('R1'), 'SM023/0', 'C1''s withdrawn registration: gone'),
    ('dana',  'C3', tests.fee_reg('R4'), 'SM023/0', 'C3''s removed registration: gone'),
    ('alice', 'C1', tests.fee_reg('R6'), 'SM055/0', 'Wimberley has no fee: nothing owed'),
    ('alice', 'C1', tests.fee_reg('R2'), 'SM054/0', 'paid by card'),
    ('dana',  'C3', tests.fee_reg('R5'), 'SM054/0', 'paid by an org mark'),
    ('dana',  'C3', tests.fee_reg('R7'), 'SM056/0', 'Mustangs has not connected Stripe')
  ) v(who, child, reg, expect, why);
select is(tests.rb(tests.arch105('Chargers'), $c$tests.ref105('alice', tests.fee_sql_begin('r2', 'C2', tests.fee_reg('R3')))$c$), 'SM026/0', '[edge "archived season"] no new card payment in an archived season: SM026');
select is(tests.rb(tests.acctst105(v.status), $c$tests.ref105('alice', tests.fee_sql_begin('r3', 'C2', tests.fee_reg('R3')))$c$), 'SM056/0',
  '[AS-6, edge "restricted later"] with the account ' || v.status || ' card payments are unavailable: SM056')  /* n=5 */
  from (values ('pending'), ('restricted'), ('unsupported'), ('inactive'), ('closed')) v(status);
select is(tests.rb(tests.acctst105('closed'), $c$tests.ref105('alice', tests.fee_sql_begin('r4', 'C1', tests.fee_reg('R2')))$c$), 'SM054/0', '[§3.2 order] "already paid" is answered before "cards unavailable"');
select is(tests.rb(tests.unpaid105(), $c$tests.q_as('alice', tests.fee_sql_begin('r6', 'C1', tests.fee_reg('R2'), 'outcome, amount_cents'))$c$), 'new/15000', 'control: R2 with its payment gone is payable at the fee ($150)');
select is(tests.rb('update app.season_fee set amount_cents = 12000 where season_id = tests.season_id(''Chargers'', ''Reg Fall'')', $c$tests.q_as('alice', tests.fee_sql_begin('r7', 'C2', tests.fee_reg('R3'), 'outcome, amount_cents'))$c$), 'new/12000',
  '[FR-009, edge "fee changes"] the amount is the season''s CURRENT fee at the moment the payment starts');
select is(tests.rb(tests.as105('hal', format('select app.close_registration(tests.org_id(''Chargers''), tests.season_id(''Chargers'', ''Reg Fall''), %s)', tests.window_version('Chargers', 'Reg Fall'))),
                   $c$tests.q_as('alice', tests.fee_sql_begin('r8', 'C2', tests.fee_reg('R3')))$c$), 'new',
  '[edge "registration window closed"] paying an existing registration''s fee still works when the registration window is closed');
-- replay and other adults' attempts
select is(tests.rb(tests.attempt105('rp1', tests.fee_reg('R3')), $c$tests.q_as('alice', tests.fee_sql_begin('rp1', 'C2', tests.fee_reg('R3'), 'outcome, amount_cents, stripe_payment_intent_id'))$c$), 'replay/15000/pi_rp1',
  '[§3.2, research R17] the same attempt id again, by the same guardian for the same registration: replay, with the stored PaymentIntent and amount');
select is(tests.rb(tests.attempt105('rp2', tests.fee_reg('R3'), 'olga'), $c$tests.ref105('alice', tests.fee_sql_begin('rp2', 'C2', tests.fee_reg('R3')))$c$), 'SM001/0',
  '[§3.2] an attempt id that is another adult''s: SM001 (it does not reveal that the attempt exists)');
select is(tests.rb(tests.attempt105('rp3', tests.fee_reg('R8')), $c$tests.ref105('alice', tests.fee_sql_begin('rp3', 'C2', tests.fee_reg('R3')))$c$), 'SM001/0',
  '[§3.2] an attempt id that belongs to another registration (R8) used for R3: SM001');
select is(tests.rb(tests.unpaid105() || '; ' || tests.attempt105('rp4', tests.fee_reg('R2')),
                   $c$tests.q_as('bob', tests.fee_sql_begin('b9', 'C1', tests.fee_reg('R2'))) || '/' || tests.q_as('alice', tests.fee_sql_begin('b10', 'C1', tests.fee_reg('R2')))$c$), 'new/new',
  '[AS-23, edge "two guardians tap Pay"] Alice has a payment in flight for C1: Bob''s own attempt is allowed, and so is a fresh attempt of Alice''s (both may succeed)');
select is(tests.rb(tests.unpaid105() || '; ' || tests.attempt105('rp5', tests.fee_reg('R2')), $c$tests.ref105('bob', tests.fee_sql_begin('rp5', 'C1', tests.fee_reg('R2')))$c$), 'SM001/0',
  '[§3.2] Bob using Alice''s attempt id: SM001');
select is(tests.rb(tests.unpaid105() || '; ' || tests.attempt105('rp6', tests.fee_reg('R2')) || '; select tests.fee_mark_row(tests.fee_reg(''R2''))', $c$tests.ref105('alice', tests.fee_sql_begin('rp6', 'C1', tests.fee_reg('R2')))$c$), 'SM054/0',
  '[§3.2 order] a replay is answered after the "not paid" check: once the org marks the registration paid, even the same guardian''s same attempt is SM054');

-- ---------------------------------------------------------------------------------------------------------
-- 6. record_card_payment (M1): the insert only after the checks; replay changes nothing
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('', $c$tests.e105('alice', tests.fee_sql_record('rec1', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rec1', '15000'))$c$), 'none', '[FR-005, §3.2] a guardian records the PaymentIntent of her attempt');
select is(tests.rb(tests.as105('alice', tests.fee_sql_record('rec1', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rec1', '15000')),
                   $c$tests.q($$select status || '/' || amount_cents || '/' || (started_by_adult_id = tests.uid('alice'))::text || '/' || stripe_account_id || '/' || stripe_payment_intent_id || '/' || currency || '/' || (succeeded_at is null)::text || '/' || amount_refunded_cents
                                from app.card_payment where id = tests.uid('attempt:rec1')$$)$c$),
  'requires_payment_method/15000/true/acct_testchargers/pi_rec1/usd/true/0', '[FR-005, §3.2] the row: status requires_payment_method (never succeeded: only Stripe''s event does that), the fee, the guardian who started it, the account');
select is(tests.rb('', $c$tests.d105('alice', tests.fee_sql_record('rec1', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rec1', '15000')) || '/' || tests.fee_state(tests.fee_reg('R3'))$c$), '0/0/-/unpaid',
  '[§3.2, FR-005] recording an attempt is not audited and does not make the registration Paid: only Stripe''s signed event does');
select is(tests.rb(tests.as105('alice', tests.fee_sql_record('rec1', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rec1', '15000')),
                   $c$tests.err_as('alice', tests.fee_sql_record('rec1', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rec9', '15000')) || '/'
                      || tests.q($$select stripe_payment_intent_id from app.card_payment where id = tests.uid('attempt:rec1')$$) || '/'
                      || tests.q($$select count(*) from app.card_payment where registration_id = tests.fee_reg('R3')$$)$c$),
  'none/pi_rec1/1', '[§3.2] the same attempt again (even with another PaymentIntent id): no error, nothing changes (on conflict do nothing)');
select is(tests.ref105(v.who, tests.fee_sql_record('rf', v.reg, v.acct, v.pi, v.amount)), v.expect, '[M1, §3.2] record_card_payment as ' || v.who || ': ' || v.label)  /* n=11 */
  from (values
    ('bob',   'not the child''s guardian',               tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '15000', 'SM001/0'),
    ('olga',  'an outsider',                             tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '15000', 'SM001/0'),
    ('hal',   'an admin who is no guardian',             tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '15000', 'SM001/0'),
    ('alice', 'a registration that is another family''s (R5)', tests.fee_reg('R5'), 'acct_testchargers', 'pi_rf1', '15000', 'SM001/0'),
    ('alice', 'a registration that does not exist',      gen_random_uuid(),   'acct_testchargers', 'pi_rf1', '15000', 'SM001/0'),
    ('alice', 'a withdrawn registration (R1)',           tests.fee_reg('R1'), 'acct_testchargers', 'pi_rf1', '15000', 'SM023/0'),
    ('alice', 'an account other than the org''s',        tests.fee_reg('R3'), 'acct_other',        'pi_rf1', '15000', 'SM056/0'),
    ('alice', 'the other account AND the wrong amount: the account comes first', tests.fee_reg('R3'), 'acct_other', 'pi_rf1', '1', 'SM056/0'),
    ('alice', 'an amount that is not the fee',           tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '14999', 'SM009/0'),
    ('alice', 'an amount of zero',                       tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '0', 'SM009/0'),
    ('alice', 'a payment intent id that is no pi_',      tests.fee_reg('R3'), 'acct_testchargers', 'xx_rf1', '15000', 'SM009/0')
  ) v(who, label, reg, acct, pi, amount, expect);
select is(tests.err_detail_as('alice', tests.fee_sql_record('rf', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '14999')) || '/' || tests.err_detail_as('alice', tests.fee_sql_record('rf', tests.fee_reg('R3'), 'acct_testchargers', 'xx_rf1', '15000')),
  'SM009:amountCents/SM009:paymentIntent', '[§3.2] the details: amountCents for an amount other than the fee, paymentIntent for a malformed PaymentIntent id');
select is(tests.rb(tests.arch105('Chargers'), $c$tests.ref105('alice', tests.fee_sql_record('rf', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '15000'))$c$), 'SM026/0', '[§3.2] an archived season: SM026');
select is(tests.rb(tests.acctst105(v.status), $c$tests.ref105('alice', tests.fee_sql_record('rf', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf1', '15000'))$c$), 'SM056/0',
  '[M1, AS-6] the org''s account is ' || v.status || ' (not active): SM056 even with the right account id')  /* n=3 */
  from (values ('pending'), ('restricted'), ('closed')) v(status);
select is(tests.rb(tests.wimconn105(), $c$tests.ref105('alice', tests.fee_sql_record('rf', tests.fee_reg('R6'), 'acct_testwimberley', 'pi_rf2', '15000'))$c$), 'SM055/0',
  '[M1, §3.2] a connected org whose season has no fee: SM055 (fee_not_owed) whatever amount is claimed');
select is(tests.q($$select count(*) from app.card_payment$$), '2', '[§3.2] every refusal above wrote no row: still the two seeded card payments');
select is(tests.rb(tests.attempt105('rf4', tests.fee_reg('R3'), 'olga'), $c$tests.ref105('alice', tests.fee_sql_record('rf4', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf4x', '15000'))$c$), 'SM001/0', '[§3.2] another adult''s attempt id: SM001');
select is(tests.rb(tests.attempt105('rf5', tests.fee_reg('R8')), $c$tests.ref105('alice', tests.fee_sql_record('rf5', tests.fee_reg('R3'), 'acct_testchargers', 'pi_rf5x', '15000'))$c$), 'SM001/0', '[§3.2] an attempt id that belongs to another registration: SM001');

-- ---------------------------------------------------------------------------------------------------------
-- 7. mark_fee_paid and undo_fee_mark (FR-012, AS-16, AS-17, "Changed after approval" 3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ref105('hal', tests.fee_sql_mark(v.org, v.reg)), v.expect, '[§3.2] mark_fee_paid on ' || v.label || ': ' || v.expect)  /* n=7 */
  from (values
    ('Chargers', tests.fee_reg('R6'), 'SM001/0', 'a registration of another org (R6, Wimberley)'),
    ('Chargers', tests.fee_reg('R7'), 'SM001/0', 'a registration of another org (R7, Mustangs)'),
    ('Chargers', gen_random_uuid(),   'SM001/0', 'a registration that does not exist'),
    ('Chargers', tests.fee_reg('R1'), 'SM023/0', 'an ended registration (R1, withdrawn): marks are for active registrations only'),
    ('Chargers', tests.fee_reg('R4'), 'SM023/0', 'an ended registration (R4, removed)'),
    ('Chargers', tests.fee_reg('R2'), 'SM054/0', 'a registration already paid by card (R2)'),
    ('Chargers', tests.fee_reg('R5'), 'SM054/0', 'a registration that already has a standing mark (R5): state paid is answered first')
  ) v(org, reg, expect, label);
select is(tests.ref105('pia', tests.fee_sql_mark('Wimberley', tests.fee_reg('R6'))), 'SM055/0', '[principal 7, §3.2] a registration of a season with no fee (R6): SM055 (fee_not_owed), nothing is marked');
select is(tests.rb(tests.refunded105(), $c$tests.fee_state(tests.fee_reg('R2')) || '/' || tests.ref105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R2')))$c$), 'refunded/SM055/0',
  '[principal 7, §3.2] a Refunded registration cannot be marked paid: SM055 (before: the mark went through and the row read Paid)');
select is(tests.ref105('hal', tests.fee_sql_mark('Mustangs', tests.fee_reg('R3'))), 'SM001/0', '[SC-004] hal marking R3 through Mustangs'' org id: SM001 (his permission is for Chargers)');
select is(tests.rb(tests.arch105('Chargers'), $c$tests.ref105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))) || '/' || tests.ref105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R4')))$c$), 'SM026/0/SM023/0',
  '[edge "archived season", §3.2 order] an archived season: SM026 for an active registration; an ended one is SM023 first');
select is(tests.rb(tests.arch105('Chargers'), $c$tests.ref105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5')))$c$), 'SM026/0', '[edge "archived season"] undo in an archived season: SM026');
select is(coalesce(tests.err_as('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'card')) in ('SM009', '23514'), false)::text || '/' || tests.fee_state(tests.fee_reg('R3')), 'true/unpaid',
  '[FR-012] a method other than cash or cheque is refused (SM009 or the CHECK) and marks nothing');
select is(tests.err_as('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'cash', repeat('n', 201))) in ('SM009', '23514'), true, '[FR-012] a note of 201 characters is refused (SM009 or the CHECK)');
select is(tests.rb('', $c$tests.v105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'cheque', 'Cheque 1042')) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'$c$), 'true', '[FR-012, AS-17] a mark returns its id');
select is(tests.rb(tests.as105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'cheque', 'Cheque 1042')),
                   $c$tests.q($$select method || '/' || note || '/' || amount_cents || '/' || (marked_by_adult_id = tests.uid('hal'))::text || '/' || (undone_at is null)::text from app.fee_mark where registration_id = tests.fee_reg('R3')$$)
                      || '/' || tests.fee_state(tests.fee_reg('R3'), 'status, net_paid_cents, standing_count, mark_method')$c$),
  'cheque/Cheque 1042/15000/true/true/paid|15000|1|cheque', '[FR-012, AS-17] the mark: how, the note, the fee at the time, who; the registration is Paid, with one standing payment');
select is(tests.rb('', $c$tests.d105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'cheque', 'Cheque 1042'))$c$), '1/0/fee.marked_paid', '[FR-012, Principle IV] marking paid writes one fee.marked_paid entry');
select is(tests.rb(tests.as105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'cheque')), $c$tests.q($$select (note is null)::text from app.fee_mark where registration_id = tests.fee_reg('R3')$$)$c$), 'true', '[AS-17] the note is optional');
select is(tests.rb('update app.season_fee set amount_cents = 12000 where season_id = tests.season_id(''Chargers'', ''Reg Fall''); ' || tests.as105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))),
                   $c$tests.q($$select amount_cents from app.fee_mark where registration_id = tests.fee_reg('R3')$$)$c$), '12000', '[FR-012, §3.2] the mark stores the season''s fee at the moment it is made');
select is(tests.rb(tests.as105('ida', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))), $c$tests.markrow105(tests.fee_reg('R3'))$c$), '1/1', '[FR-014] a co-admin (ida) may mark too');
-- undo
select is(tests.ref105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R3'))) || '/' || tests.ref105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R2'))) || '/' || tests.ref105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R7'))),
  'SM023/0/SM023/0/SM023/0', '[§3.2] undo with no standing mark (unpaid R3, card-paid R2, another org''s R7): SM023 (gone)');
select is(tests.rb('', $c$tests.d105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5')))$c$), '1/0/fee.mark_undone', '[FR-012, AS-17, Principle IV] undo writes one fee.mark_undone entry');
select is(tests.rb(tests.as105('ida', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))),
                   $c$tests.q($$select (undone_by_adult_id = tests.uid('ida'))::text || '/' || (undone_at is not null)::text || '/' || (marked_by_adult_id = tests.uid('hal'))::text from app.fee_mark where registration_id = tests.fee_reg('R5')$$)
                      || '/' || tests.fee_state(tests.fee_reg('R5'), 'status, net_paid_cents, standing_count')$c$),
  'true/true/true/unpaid|0|0', '[AS-17] undo records who and when (ida, though hal marked); the registration returns to Unpaid');
select is(tests.rb(tests.as105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))), $c$tests.ref105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5')))$c$), 'SM023/0', '[§3.2] a second undo: SM023 (the mark is no longer standing)');
select is(tests.rb(tests.as105('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))) || '; ' || tests.as105('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R5'), 'cheque', 'Again')),
                   $c$tests.markrow105(tests.fee_reg('R5')) || '/' || tests.fee_state(tests.fee_reg('R5'))$c$), '1/2/paid',
  '[FR-012, §2.3] an undone mark is never redone: marking again is a NEW row (one standing of two); the undone one stays');

-- ---------------------------------------------------------------------------------------------------------
-- 8. FR-018: an Unpaid registration is treated exactly like a Paid or a Refunded one (R2: C1, team Navy, guardians alice and bob)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(v.setup, $c$tests.fee_state(tests.fee_reg('R2'))$c$), v.label, 'premise: R2 is ' || v.label || ' in this variant')  /* n=3 */
  from (values ('paid', 'select 1'), ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
-- team placement: hal moves C1 from Navy to Gold
select is(tests.rb(v.setup, $c$tests.err_as('hal', tests.set_team_sql('Chargers', tests.fee_reg('R2'), tests.tm('Gold'))) || '/' || tests.spots(tests.fee_reg('R2'))$c$), 'none/3rd–4th Gold=current,3rd–4th Navy=moved',
  '[FR-018, M5] team placement: the admin moves R2 to Gold; R2 is ' || v.label)  /* n=3 */
  from (values ('paid', 'select 1'), ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
-- the notice to its guardians
select is(tests.rb(v.setup || '; select tests.mark()',
                   $c$tests.err_as('hal', tests.set_team_sql('Chargers', tests.fee_reg('R2'), tests.tm('Gold'))) || '/' || tests.qrows($q$select recipient || ':' || kind from tests.new_notices() where kind like 'registration_team%'$q$)$c$),
  'none/alice:registration_team_moved,bob:registration_team_moved', '[FR-018, M5] the notice to the child''s guardians (registration_team_moved) goes out; R2 is ' || v.label)  /* n=3 */
  from (values ('paid', 'select 1'), ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
-- a guardian can still withdraw
select is(tests.rb(v.setup, $c$tests.err_as('alice', 'select app.withdraw_registration(tests.fee_reg(''R2''))')$c$), 'none', '[FR-018] a guardian can still withdraw the registration; R2 is ' || v.label)  /* n=3 */
  from (values ('paid', 'select 1'), ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
-- reads, compared with the paid baseline (the same text must come back)
create function tests.reads105() returns text language sql as $f$
  select tests.q_as('alice', $$select count(*) || '/' || md5(coalesce(string_agg(id::text, ',' order by id), '')) from app.team_schedule(tests.tm('Navy'))$$)
         || '|' || tests.q_as('bob', $$select count(*) || '/' || md5(coalesce(string_agg(t::text, ',' order by t::text), '')) from app.my_child_schedules(tests.child_id('C1')) t$$)
         || '|' || tests.q_as('luis', $$select count(*) || '/' || md5(coalesce(string_agg(id::text, ',' order by id), '')) from app.team_schedule(tests.tm('Navy'))$$)
         || '|' || tests.qrows_as('luis', $$select first_name || ' ' || last_name || ' ' || grade::text || ' ' || age_on_as_of::text from app.my_team_roster(tests.tm('Navy'))$$) $f$;
select matches(tests.reads105(), '^[1-9][0-9]*/[0-9a-f]{32}\|[1-9][0-9]*/[0-9a-f]{32}\|[1-9][0-9]*/[0-9a-f]{32}\|C1 Alpha ',
  '[FR-018] premise: the schedules (a guardian''s team read, a guardian''s child read, the coach''s) and the coach''s roster return rows for R2, so the comparisons below are not vacuous');
select is(tests.rb(v.setup, $c$tests.reads105()$c$), tests.reads105(), '[FR-018, FR-015, M5] schedules (alice, bob, luis) and the coach''s roster (luis): the same answers whether R2 is ' || v.label)  /* n=2 */
  from (values ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
select is(tests.rb(v.setup, $c$tests.qrows_as('luis', $$select first_name from app.my_team_roster(tests.tm('Navy'))$$)$c$), 'C1', '[FR-018, FR-015] the coach''s roster lists C1 and shows no fee: R2 is ' || v.label)  /* n=3 */
  from (values ('paid', 'select 1'), ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
select is(tests.qrows_as('ray', $$select first_name from app.my_team_roster(tests.tm('Gold'))$$), 'C4', '[FR-018] control: C4, whose registration (R8) was never paid, is on Gold''s roster');
-- chat: bob is the only guardian of C1
select is(tests.rb(v.setup, $c$tests.err_as('bob', 'select app.send_chat_post(tests.chat_team(''Navy''), tests.uid(''fee105:bob:1''), ''Fee world hello'', null, ''{}''::uuid[])')$c$), 'none',
  '[FR-018, M5] chat: Bob, whose only child is R2, can post in Navy''s room; R2 is ' || v.label)  /* n=3 */
  from (values ('paid', 'select 1'), ('unpaid', tests.unpaid105()), ('refunded', tests.refunded105())) v(label, setup);
select is(tests.rb('', $c$tests.err_as('alice', 'select app.send_chat_post(tests.chat_team(''Gold''), tests.uid(''fee105:alice:gold''), ''Delta says hello'', null, ''{}''::uuid[])')$c$), 'none',
  '[FR-018] chat: Alice posts in Gold''s room, where C4''s registration (R8) has never been paid');
select is(tests.q($$select count(*) from pg_proc where pronamespace = 'app'::regnamespace and proname ilike '%rsvp%'$$), '0',
  '[FR-018, M5] premise: no RSVP command exists at 56b924b (git grep -i rsvp finds none), so there is nothing to assert for RSVP; when one is built this check fails and 105 must gain the paired Unpaid/Paid case');

select * from finish();
rollback;
