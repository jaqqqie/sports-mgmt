-- 104_fee_isolation.sql  (013 T010, tests-first; SC-004, FR-014, FR-015, FR-016, AS-19, AS-20, AS-21, Principle I, II; data-model 013 §3.3, §3.4, §6, §7 row 104)
-- The isolation matrix rows for the five fee tables live in tests.matrix (helpers-013.sql PART B) and run in 030; this file proves the cells are not vacuous (the
-- tables hold rows, 103) and then walks every persona x every read of §3.3 and §3.4:
--   hal and ida (Chargers admins, fresh check) read Chargers only; dana (Mustangs admin and guardian of C3) Mustangs only; pia Wimberley only; ida also Rams;
--   hal_stale, hal_nocheck (no fresh check), jon (no factor), kim (removed), coaches, the registrar, the treasurer (even after a fresh check), a league admin,
--   guardians, a removed guardian, outsiders: zero rows from every admin read (SC-004, AS-19, AS-21); anon, service_role, sm_operator, api_service: 42501.
--   Guardians read their own children's fee columns and no other child's, never the note, the method or the admin (FR-016, AS-20); an outsider with the link reads
--   the season's fee and whether card payments are available (AS-7) and nothing else.
--   3b: of everything granted to authenticated in app, only seven functions return a fee/payment/stripe/paid/refund column (the four new reads, the two re-created
--   guardian reads, and begin_card_payment, a guardian command that must hand the pay step the account and PaymentIntent): coach reads such as my_team_roster gain none.
-- World (tests.seed_fees_world): Chargers fee 15000, connected and active; R1 refunded (C1, withdrawn), R2 paid by card, R3 unpaid, R4 removed with nothing, R5 paid by a cash mark;
--   Mustangs fee 9000, not connected, R7 unpaid; Wimberley no fee, R6; Rams no fee, no registration.
-- Each read as a persona prints 'connection rows / fee card rows / payment rows / one payment detail' (detail '-' = not asked).
begin;
select plan(70);

select tests.seed_fees_world();

create function tests.reads104(p_who text, p_org text, p_reg uuid default null) returns text language sql as $f$
  select tests.q_as(p_who, format('select count(*) from app.org_stripe_connection(tests.org_id(%L))', p_org))
         || '/' || tests.q_as(p_who, format('select count(*) from app.season_fee_card(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''))', p_org, p_org))
         || '/' || tests.q_as(p_who, format('select count(*) from app.season_payment_rows(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''))', p_org, p_org))
         || '/' || case when p_reg is null then '-' else tests.q_as(p_who, format('select count(*) from app.registration_payment_detail(tests.org_id(%L), tests.season_id(%L, ''Reg Fall''), %L::uuid)', p_org, p_org, p_reg)) end $f$;
-- the guardian read, one text per child: 'org:status|fee|via|card|paid_on|refunded|refunded_on|can_pay|first_card' joined by ';' in org order
create function tests.mcr104(p_who text, p_child text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select string_agg(org_name || ':' || %s, ';' order by org_name) from app.my_child_registrations(tests.child_id(%L))$q$,
         tests.fee_cols('fee_status, fee_cents, paid_via, card_paid_cents, paid_on, refunded_cents, refunded_on, can_pay, first_card_paid_cents'), p_child)) $f$;

select is(tests.q($$select (select count(*) from app.season_fee) || '/' || (select count(*) from app.card_payment) || '/' || (select count(*) from app.fee_mark)$$), '2/2/1',
  'premise: the fee world exists (2 fees, 2 card payments, 1 mark), so every "reads nothing" check below is not vacuous');
select is(tests.reads104('hal', 'Chargers', tests.fee_reg('R2')), '1/1/4/1',
  'premise: hal (fresh Chargers admin) reads the account (1), the fee card (1), four payment rows (R1 refunded, R2 paid, R3 unpaid, R5 paid; R4 has nothing) and a payment detail');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Chargers: who reads what (SC-004, FR-015, AS-19, AS-21)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.reads104(v.who, 'Chargers', tests.fee_reg('R2')), v.expect, '[SC-004, FR-014] Chargers reads as ' || v.who || ': ' || v.why)
  from (values
    ('hal',           '1/1/4/1', 'fresh admin of the org: the account, the fee card, four payment rows, a detail'),
    ('ida',           '1/1/4/1', 'co-admin of Chargers (also Rams, in another league): the same'),
    ('dana',          '0/0/0/0', 'admin of Mustangs (another org of the league) and a guardian of C3, who has a Chargers registration: nothing'),
    ('hal_stale',     '0/0/0/0', 'a check older than 7 days: the admin role grants no fee data (AS-21)'),
    ('hal_nocheck',   '0/0/0/0', 'no check at all (AS-21)'),
    ('jon',           '0/0/0/0', 'admin of Mustangs with no factor'),
    ('kim',           '0/0/0/0', 'removed admin'),
    ('lee',           '0/0/0/0', 'a pending admin invite is no role'),
    ('mia',           '0/0/0/0', 'an accepted invite awaiting confirmation is no role'),
    ('luis',          '0/0/0/0', 'head coach (AS-19)'),
    ('kendra',        '0/0/0/0', 'assistant coach'),
    ('ray',           '0/0/0/0', 'head coach of another team'),
    ('cody',          '0/0/0/0', 'coach'),
    ('rex',           '0/0/0/0', 'coach'),
    ('priya',         '0/0/0/0', 'registrar (and assistant coach) of Chargers: registrations.read is not fees.read (SC-004)'),
    ('carla',         '0/0/0/0', 'league admin of HCYFL'),
    ('carla_stale',   '0/0/0/0', 'league admin, stale session'),
    ('otto',          '0/0/0/0', 'league admin of another league'),
    ('glenn',         '0/0/0/0', 'a league invite is no role'),
    ('pia',           '0/0/0/0', 'admin of Wimberley (standalone org)'),
    ('alice',         '0/0/0/0', 'guardian of C1 and C2, who have Chargers registrations (AS-20: guardians do not use the admin reads)'),
    ('bob',           '0/0/0/0', 'guardian of C1'),
    ('gus',           '0/0/0/0', 'removed guardian'),
    ('evan',          '0/0/0/0', 'pending guardian invite'),
    ('fay',           '0/0/0/0', 'accepted guardian invite awaiting confirmation'),
    ('olga',          '0/0/0/0', 'a signed-in adult with no role'),
    ('nina',          '0/0/0/0', 'an auth user with no profile'),
    ('alice_revoked', '0/0/0/0', 'a revoked session')
  ) v(who, expect, why);
select is(tests.rb('select tests.pass_mfa(''tom'')', 'tests.reads104(''tom'', ''Chargers'', tests.fee_reg(''R2''))'), '0/0/0/0',
  '[SC-004] the treasurer reads nothing even after passing the second-step check: he holds season_setup.read, not fees.read');
select is(tests.rb('select tests.pass_mfa(''tom'')', 'tests.reads104(''tom'', ''Mustangs'', tests.fee_reg(''R7''))'), '0/0/0/0', '[SC-004] ... in Mustangs too (he is treasurer of Chargers, Rams and Mustangs)');
select is(tests.reads104('priya', 'Mustangs', tests.fee_reg('R7')) || '|' || tests.reads104('priya', 'Rams'), '0/0/0/0|0/0/0/-', '[SC-004] the registrar reads nothing in the other two orgs she serves');
select is(tests.reads104('hal', 'Chargers', tests.fee_reg('R1')) || '|' || tests.reads104('hal', 'Chargers', tests.fee_reg('R3')) || '|' || tests.reads104('hal', 'Chargers', tests.fee_reg('R5')),
  '1/1/4/1|1/1/4/1|1/1/4/1', '[AS-16, AS-18] hal opens the payment page of a refunded withdrawn registration (R1), an unpaid one (R3) and one marked paid (R5)');

-- ---------------------------------------------------------------------------------------------------------
-- 2. The other orgs: each admin reads their own org only
-- ---------------------------------------------------------------------------------------------------------
select is(tests.reads104(v.who, v.org, v.reg), v.expect, '[SC-004] ' || v.org || ' reads as ' || v.who || ': ' || v.why)
  from (values
    ('dana',  'Mustangs',  tests.fee_reg('R7'), '0/1/1/1', 'its admin: no account yet (0 rows), the fee card, R7 unpaid, its detail'),
    ('hal',   'Mustangs',  tests.fee_reg('R7'), '0/0/0/0', 'a Chargers admin in the same league reads nothing of Mustangs'),
    ('ida',   'Mustangs',  tests.fee_reg('R7'), '0/0/0/0', 'a co-admin of Chargers and Rams reads nothing of Mustangs'),
    ('jon',   'Mustangs',  tests.fee_reg('R7'), '0/0/0/0', 'co-admin of Mustangs with no factor: nothing'),
    ('carla', 'Mustangs',  tests.fee_reg('R7'), '0/0/0/0', 'the league admin of its league: nothing'),
    ('alice', 'Mustangs',  tests.fee_reg('R7'), '0/0/0/0', 'a guardian of another child'),
    ('pia',   'Wimberley', null,                '0/1/0/-', 'its admin: a fee card with no fee, no account, no payment rows (R6 has nothing: state none)'),
    ('hal',   'Wimberley', null,                '0/0/0/-', 'a Chargers admin'),
    ('dana',  'Wimberley', null,                '0/0/0/-', 'a Mustangs admin'),
    ('olga',  'Wimberley', null,                '0/0/0/-', 'an outsider'),
    ('ida',   'Rams',      null,                '0/1/0/-', 'its admin (Rams never opened registration): a fee card, no rows'),
    ('hal',   'Rams',      null,                '0/0/0/-', 'a Chargers admin')
  ) v(who, org, reg, expect, why);
select is(tests.q_as('hal', $$select count(*) from app.season_fee_card(tests.org_id('Chargers'), tests.season_id('Mustangs', 'Reg Fall'))$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.season_payment_rows(tests.org_id('Chargers'), tests.season_id('Mustangs', 'Reg Fall'))$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.registration_payment_detail(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), tests.fee_reg('R7'))$$)
          || '/' || tests.q_as('hal', $$select count(*) from app.registration_payment_detail(tests.org_id('Chargers'), tests.season_id('Mustangs', 'Reg Fall'), tests.fee_reg('R2'))$$),
  '0/0/0/0', '[SC-004, §3.3] a fresh admin who names another org''s season, or another org''s registration, under his own org id reads zero rows (the season must belong to p_org; the registration to the season)');
select is(tests.q_as('hal', $$select count(*) from app.season_payment_rows(tests.org_id('Mustangs'), tests.season_id('Mustangs', 'Reg Fall'))$$)
          || '/' || tests.q_as('dana', $$select count(*) from app.season_payment_rows(tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'))$$), '0/0',
  '[SC-004] naming the other org''s id and season is no key either: hal on Mustangs 0, dana on Chargers 0');
select is(tests.q_as('hal', $$select count(*) from app.season_payment_rows(null, tests.season_id('Chargers', 'Reg Fall'))$$) || '/' || tests.q_as('hal', $$select count(*) from app.season_fee_card(tests.org_id('Chargers'), null)$$),
  '0/0', '[§3.3] a null org or a null season is no org or season: zero rows, never an error and never another org''s rows');

-- ---------------------------------------------------------------------------------------------------------
-- 3. The four roles (no grant): every admin read is refused, not answered
-- ---------------------------------------------------------------------------------------------------------
select is(tests.reads104(v.who, 'Chargers', tests.fee_reg('R2')), 'ERROR:42501/ERROR:42501/ERROR:42501/ERROR:42501', '[SC-004, §3.6] ' || v.who || ' cannot execute any of the four admin reads: 42501')  /* n=4 */
  from (values ('anon'), ('service_role'), ('sm_operator'), ('api_service')) v(who);

-- ---------------------------------------------------------------------------------------------------------
-- 4. Guardians read their own children's fee columns only (FR-016, AS-20)
-- ---------------------------------------------------------------------------------------------------------
-- columns: fee_status|fee_cents|paid_via|card_paid_cents|paid_on|refunded_cents|refunded_on|can_pay|first_card_paid_cents (null = ~)
-- C1: R2 Chargers paid by card 15000 on 2026-12-02 (2026-12-02 17:04Z is 11:04 in Chicago); R6 Wimberley has no fee -> none. R1 is withdrawn: not listed (009).
select is(tests.mcr104('alice', 'C1'), 'Chargers:paid|15000|card|15000|2026-12-02|~|~|false|15000;Wimberley:none|~|~|~|~|~|~|false|~',
  '[FR-016, AS-12, AS-20] alice reads C1: the Chargers row Paid by card ($150, 2026-12-02, first card payment $150, no Pay button), the Wimberley row with no fee; the withdrawn R1 is not listed');
select is(tests.mcr104('bob', 'C1'), tests.mcr104('alice', 'C1'), '[FR-016, Principle V] bob, the other guardian of C1, reads the same fee columns');
-- C2: R3 Chargers unpaid, fee 15000, Chargers connected and active: can_pay
select is(tests.mcr104('alice', 'C2'), 'Chargers:unpaid|15000|~|~|~|~|~|true|~', '[FR-016, AS-11, AS-14] alice reads C2: Unpaid, $150, may pay (the org takes cards, the season is not archived)');
-- C3: R5 Chargers paid by an org mark (via org, paid_on = the mark's org-local date, no card amount); R7 Mustangs unpaid, Mustangs not connected: cannot pay
select is(tests.mcr104('dana', 'C3'),
  'Chargers:paid|15000|org|~|' || app.org_today(tests.org_id('Chargers'))::text || '|~|~|false|~;Mustangs:unpaid|9000|~|~|~|~|~|false|~',
  '[FR-016, AS-12, AS-6] dana reads C3: Chargers Paid by the org (date of the mark, no card amount), Mustangs Unpaid at $90 with no Pay button (not connected); R4 (removed) is not listed');
select is(tests.mcr104('alice', 'C3') || '/' || tests.mcr104('bob', 'C2') || '/' || tests.mcr104('olga', 'C1') || '/' || tests.mcr104('hal', 'C1') || '/' || tests.mcr104('gus', 'C1') || '/' || tests.mcr104('evan', 'C3') || '/' || tests.mcr104('fay', 'C3'),
  '<null>/<null>/<null>/<null>/<null>/<null>/<null>', '[FR-016, AS-20] no row of another family''s child: alice on C3, bob on C2 (the sibling), an outsider, an admin, a removed guardian, a pending invitee, an awaiting guardian');
select is(tests.rb($$update app.season_fee set amount_cents = 12000 where season_id = tests.season_id('Chargers', 'Reg Fall')$$, $c$tests.mcr104('alice', 'C2')$c$),
  'Chargers:unpaid|12000|~|~|~|~|~|true|~', '[FR-008, AS-14] a guardian reads the CURRENT fee of an unpaid registration');
select is(tests.rb($$update app.season_fee set amount_cents = 12000 where season_id = tests.season_id('Chargers', 'Reg Fall')$$, $c$tests.mcr104('alice', 'C1')$c$),
  'Chargers:paid|12000|card|15000|2026-12-02|~|~|false|15000;Wimberley:none|~|~|~|~|~|~|false|~',
  '[FR-008] ... and a paid registration stays Paid (card_paid_cents is what was paid, 15000), whatever the new fee: no Pay button');
select is(tests.q($$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'my_child_registrations'$$) ~* '(note|method|marked|undone|admin|stripe|account|intent|started)',
  false, '[FR-016, §3.4] my_child_registrations has no column for a mark''s note or method, who marked it, a Stripe account or payment intent');
select is(tests.q_as('dana', $$select count(*) from app.my_child_registrations(tests.child_id('C3')) t where t::text ~* 'cheque|cash|hal|hill|acct_|pi_test'$$), '0',
  '[FR-016, §6] the row of a registration marked paid by cash with the note "Cheque 1042" carries nothing of the note, the method or the admin''s name');

-- ---------------------------------------------------------------------------------------------------------
-- 5. registration_link: the fee and card availability for anyone with the link, nothing more (AS-7, FR-022)
-- ---------------------------------------------------------------------------------------------------------
create function tests.lk104(p_who text, p_org text) returns text language sql as $f$
  select tests.q_as(p_who, format($q$select state || '/' || coalesce(fee_cents::text, '~') || '/' || coalesce(card_payments::text, '~') from app.registration_link(tests.reg_code(%L, 'Reg Fall'))$q$, p_org)) $f$;
select is(tests.lk104('olga', 'Chargers') || '|' || tests.lk104('olga', 'Mustangs') || '|' || tests.lk104('olga', 'Wimberley'), 'open/15000/true|open/9000/false|open/~/false',
  '[AS-7, AS-6] an outsider with the link: Chargers $150 and cards available; Mustangs $90 and cards not available (not connected); Wimberley no fee');
select is(tests.lk104('alice', 'Chargers') || '|' || tests.lk104('hal', 'Chargers'), 'open/15000/true|open/15000/true', '[AS-7] the same for a guardian and for an admin: the link does not know who asks');
select is(tests.rb($$update app.org_stripe_account set card_payments_status = 'restricted' where organization_id = tests.org_id('Chargers')$$, $c$tests.lk104('olga', 'Chargers')$c$), 'open/15000/false',
  '[AS-6] Stripe restricts the account: the fee still shows, card payments are no longer available');
select is(tests.q_as('olga', $$select count(*) from app.registration_link(tests.reg_code('Chargers', 'Reg Fall')) t where t::text ~* 'acct_|stripe|paid|cheque'$$), '0',
  '[FR-022] the link row mentions no account, no payment and no mark');

-- ---------------------------------------------------------------------------------------------------------
-- 6. 3b: nothing else a coach or other role can call returns fee data (FR-015, SC-004, AS-19)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.qrows($$select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                           and pg_get_function_result(p.oid) ~* '(fee|payment|stripe|paid|refund)'$$),
  tests.srt('org_stripe_connection', 'season_fee_card', 'season_payment_rows', 'registration_payment_detail', 'registration_link', 'my_child_registrations', 'begin_card_payment'),
  '[FR-015, SC-004, AS-19] of every app function granted to authenticated, only the four fee reads, the two re-created guardian reads and begin_card_payment return a column named for a fee, payment, Stripe, paid or refund (my_team_roster and every other read gain none)');
select is(tests.q($$select pg_get_function_result(p.oid) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'my_team_roster'$$),
  'TABLE(first_name text, last_name text, grade app.school_grade, age_on_as_of integer)', '[FR-015, 010] the coach''s roster read is still exactly its four columns');
select is(tests.q($$select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'begin_card_payment' and has_function_privilege('authenticated', p.oid, 'EXECUTE')$$), '1',
  '[§3.6] begin_card_payment is a command for guardians (its answer names the account and the PaymentIntent the pay step needs): it checks the guardian itself (105)');

-- ---------------------------------------------------------------------------------------------------------
-- 7. The fee states themselves are not readable through any table either (SC-004)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as('alice', $$select * from app.season_fee_states(tests.season_id('Chargers', 'Reg Fall'))$$) || '/' || tests.err_as('hal', $$select * from app.season_fee_states(tests.season_id('Chargers', 'Reg Fall'))$$)
          || '/' || tests.err_as('hal', $$select app.registration_fee_state(tests.fee_reg('R2'))$$) || '/' || tests.err_as('hal', $$select app.org_card_payments_ready(tests.org_id('Chargers'))$$)
          || '/' || tests.err_as('hal', $$select app.org_stripe_state(tests.org_id('Chargers'))$$), '42501/42501/42501/42501/42501',
  '[§3.1, §3.6] the fee-state core and its three helpers are internal: no grant to authenticated, so even a fresh admin cannot call them');

select * from finish();
rollback;
