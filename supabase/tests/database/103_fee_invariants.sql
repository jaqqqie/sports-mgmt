-- 103_fee_invariants.sql  (013 T011, tests-first; FR-004, FR-006, FR-007, FR-012, FR-014, FR-017, SC-004, Principle I; data-model 013 §2.1-§2.3, §3.6, §7 row 103; tasks P42)
-- The five fee tables: RLS on, no policy and no grant for any role; the columns; the keys (the composite FKs of card_payment and fee_mark reference the EXISTING
-- season_registration_id_season_org_key: no second unique key, P42); every CHECK by its SQLSTATE (23514), uniqueness (23505), foreign keys (23503); the one standing
-- mark per registration (fee_mark_one_standing); season_fee goes with its season (cascade) while the audit entries stay; the two permission rows (area admin, MFA);
-- assert_role_definitions refusing fees.manage without fees.read and fees.read without season_setup.read (SM031); only org_admin holds either key.
-- World: seed_all_009 + the fee world (tests.seed_fees_world(), helpers-013.sql): season_fee 2 (Chargers 15000, Mustangs 9000), org_stripe_account 1 (Chargers),
-- card_payment 2 (R1 refunded, R2 paid), fee_mark 1 (R5), stripe_event 2. Fixtures for the control writes use Wimberley (no fee, no account) and R6, inside rolled-back blocks.
begin;
select plan(127);

select tests.seed_fees_world();

-- the SQLSTATE of one owner-side statement after an optional setup, in a block that is rolled back (tests.rb): a control write never leaks into a later check
create function tests.ck103(p_setup text, p_sql text) returns text language sql as $f$
  select tests.rb(p_setup, format('tests.err(%L)', p_sql)) $f$;
-- tests.t24's shape (the deferred role-definition assert runs at "set constraints all immediate"; the block is rolled back)
create function tests.t103(p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  begin
    execute p_sql;
    execute 'set constraints all immediate';
    v := 'none';
    raise exception 'rollback' using errcode = 'SMZZZ';
  exception when others then
    if sqlstate <> 'SMZZZ' then v := sqlstate; end if;
  end;
  execute 'set constraints all deferred';
  return v;
end $f$;
create function tests.dr103(p_key text, p_mfa boolean, p_scope text, p_perms text) returns text language sql as $f$
  select format('select ops.define_role(%L, %L, %L, %L, %s, %L::app.role_scope, true, null, null, 50::smallint, %L::app.permission_key[])',
                p_key, 'Label ' || p_key, 'Labels ' || p_key, 'Description of ' || p_key, p_mfa::text, p_scope, p_perms) $f$;
-- season_fee insert for Wimberley's 'Reg Fall' (it has no fee)
create function tests.fee103(p_amount text, p_version text default '1') returns text language sql as $f$
  select format('insert into app.season_fee (season_id, organization_id, amount_cents, version, updated_by_adult_id) values (tests.season_id(''Wimberley'', ''Reg Fall''), tests.org_id(''Wimberley''), %s, %s, tests.uid(''pia''))', p_amount, p_version) $f$;
-- org_stripe_account insert for Wimberley (it has no account)
create function tests.acct103(p_account text, p_status text default 'pending', p_org text default 'Wimberley') returns text language sql as $f$
  select format('insert into app.org_stripe_account (organization_id, stripe_account_id, card_payments_status, connected_by_adult_id) values (tests.org_id(%L), %L, %L, tests.uid(''pia''))', p_org, p_account, p_status) $f$;
-- card_payment insert for R6 (Wimberley); every argument is SQL text so a test can pass null or now()
create function tests.card103(p_pi text default '''pi_abc1''', p_amount text default '15000', p_status text default '''requires_payment_method''', p_refunded text default '0',
                              p_succeeded text default 'null', p_currency text default '''usd''', p_id text default 'gen_random_uuid()',
                              p_reg text default 'tests.fee_reg(''R6'')', p_org text default 'tests.org_id(''Wimberley'')', p_season text default 'tests.season_id(''Wimberley'', ''Reg Fall'')')
returns text language sql as $f$
  select format('insert into app.card_payment (id, organization_id, season_id, registration_id, stripe_account_id, stripe_payment_intent_id, amount_cents, currency, status, amount_refunded_cents, succeeded_at, started_by_adult_id) values (%s, %s, %s, %s, ''acct_abc'', %s, %s, %s, %s, %s, %s, tests.uid(''alice''))',
                p_id, p_org, p_season, p_reg, p_pi, p_amount, p_currency, p_status, p_refunded, p_succeeded) $f$;
-- fee_mark insert for R6; every argument is SQL text
create function tests.mark103(p_method text default '''cash''', p_note text default 'null', p_amount text default '15000', p_undone_by text default 'null', p_undone_at text default 'null', p_reg text default 'tests.fee_reg(''R6'')')
returns text language sql as $f$
  select format('insert into app.fee_mark (organization_id, season_id, registration_id, method, note, amount_cents, marked_by_adult_id, undone_by_adult_id, undone_at) values (tests.org_id(''Wimberley''), tests.season_id(''Wimberley'', ''Reg Fall''), %s, %s, %s, %s, tests.uid(''hal''), %s, %s)',
                p_reg, p_method, p_note, p_amount, p_undone_by, p_undone_at) $f$;
-- stripe_event insert
create function tests.evt103(p_id text default '''evt_ok1''', p_endpoint text default '''payments''', p_type text default '''payment_intent.succeeded''', p_outcome text default '''applied''', p_reason text default 'null')
returns text language sql as $f$
  select format('insert into app.stripe_event (id, endpoint, type, outcome, reason) values (%s, %s, %s, %s, %s)', p_id, p_endpoint, p_type, p_outcome, p_reason) $f$;

select is(tests.q($$select (select count(*) from app.season_fee) || '/' || (select count(*) from app.org_stripe_account) || '/' || (select count(*) from app.card_payment)
                           || '/' || (select count(*) from app.fee_mark) || '/' || (select count(*) from app.stripe_event)$$), '2/1/2/1/2',
  'premise: the 013 world exists (2 fees, 1 account, 2 card payments, 1 mark, 2 events), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Principle I: RLS on, no policy, no grant (data-model §2.3)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) filter (where c.relrowsecurity) || '/' || count(*) from pg_class c
                     where c.relnamespace = 'app'::regnamespace and c.relkind = 'r' and c.relname in ('season_fee', 'org_stripe_account', 'card_payment', 'fee_mark', 'stripe_event')$$), '5/5',
  '[Principle I, SC-004] all five fee tables exist with row-level security enabled');
select is(tests.q($$select count(*) from pg_policies where schemaname = 'app' and tablename in ('season_fee', 'org_stripe_account', 'card_payment', 'fee_mark', 'stripe_event')$$), '0',
  '[SC-004, ADR 0015] no policy on any of them: reads go through the definer functions only');
select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, t.oid, p.priv) or has_any_column_privilege(r.rolname, t.oid, p.priv))
                      from (values ('anon'), ('authenticated'), ('service_role'), ('api_service'), ('sm_operator')) r(rolname)
                      cross join (values ('app.season_fee'::regclass), ('app.org_stripe_account'::regclass), ('app.card_payment'::regclass), ('app.fee_mark'::regclass), ('app.stripe_event'::regclass)) t(oid)
                      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p(priv)$$), '0',
  '[SC-004, FR-017] no role holds a SELECT, INSERT, UPDATE or REFERENCES grant on any of them (table or column level)');
select is(tests.q($$select count(*) filter (where has_table_privilege(r.rolname, t.oid, p.priv))
                      from (values ('anon'), ('authenticated'), ('service_role'), ('api_service'), ('sm_operator')) r(rolname)
                      cross join (values ('app.season_fee'::regclass), ('app.org_stripe_account'::regclass), ('app.card_payment'::regclass), ('app.fee_mark'::regclass), ('app.stripe_event'::regclass)) t(oid)
                      cross join (values ('DELETE'), ('TRUNCATE'), ('TRIGGER')) p(priv)$$), '0',
  '[SC-004] ... nor DELETE, TRUNCATE or TRIGGER');
select is(tests.err_as('hal', format('select count(*) from app.%I', t)), '42501', '[SC-004, FR-015] hal (a fresh Chargers admin) cannot read app.' || t || ' directly: 42501')
  from unnest(array['season_fee', 'org_stripe_account', 'card_payment', 'fee_mark', 'stripe_event']) t;
select is(tests.err_as('hal', tests.fee103('15000')), '42501', '[SC-004] an admin cannot write season_fee directly: only app.set_season_fee does');
select is(tests.err_as('api_service', tests.evt103()), '42501', '[FR-017] api_service cannot write stripe_event directly: only the six service functions do');

-- ---------------------------------------------------------------------------------------------------------
-- 2. The columns (data-model §2.3): nothing else, in particular no card data (FR-002, SC-003)
-- ---------------------------------------------------------------------------------------------------------
create function tests.cols103(p_table text) returns text language sql as $f$
  select tests.qrows(format($q$select column_name::text from information_schema.columns where table_schema = 'app' and table_name = %L$q$, p_table)) $f$;
select is(tests.cols103('season_fee'), tests.srt('season_id', 'organization_id', 'amount_cents', 'version', 'updated_by_adult_id', 'updated_at'), '[FR-007, §2.3] season_fee columns');
select is(tests.cols103('org_stripe_account'), tests.srt('organization_id', 'stripe_account_id', 'card_payments_status', 'details_submitted', 'connected_by_adult_id', 'connected_at', 'status_synced_at'),
  '[FR-004, §2.3] org_stripe_account columns: the account id and its state, never bank details');
select is(tests.cols103('card_payment'), tests.srt('id', 'organization_id', 'season_id', 'registration_id', 'stripe_account_id', 'stripe_payment_intent_id', 'amount_cents', 'currency', 'status',
  'amount_refunded_cents', 'refunds', 'succeeded_at', 'started_by_adult_id', 'created_at', 'stripe_synced_at'), '[FR-002, SC-003, §2.3] card_payment columns: no card number, security code or bank detail');
select is(tests.cols103('fee_mark'), tests.srt('id', 'organization_id', 'season_id', 'registration_id', 'method', 'note', 'amount_cents', 'marked_by_adult_id', 'marked_at', 'undone_by_adult_id', 'undone_at'),
  '[FR-012, §2.3] fee_mark columns');
select is(tests.cols103('stripe_event'), tests.srt('id', 'endpoint', 'type', 'stripe_account_id', 'object_id', 'outcome', 'reason', 'received_at'), '[FR-006, §2.3] stripe_event columns');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Keys: composite FKs onto the EXISTING unique key (P42), the cascade, the standing-mark index
-- ---------------------------------------------------------------------------------------------------------
create function tests.fk103(p_table text, p_def text) returns text language sql as $f$
  select tests.q(format($q$select count(*) from pg_constraint where conrelid = ('app.' || %L)::regclass and contype = 'f' and pg_get_constraintdef(oid) = %L$q$, p_table, p_def)) $f$;
select is(tests.fk103('season_fee', 'FOREIGN KEY (season_id, organization_id) REFERENCES app.season(id, organization_id) ON DELETE CASCADE'), '1',
  '[§2.3] season_fee (season_id, organization_id) references app.season(id, organization_id) on delete cascade');
select is(tests.fk103('card_payment', 'FOREIGN KEY (registration_id, season_id, organization_id) REFERENCES app.season_registration(id, season_id, organization_id) ON DELETE RESTRICT'), '1',
  '[§2.3, P42] card_payment references the existing season_registration (id, season_id, organization_id) key, on delete restrict');
select is(tests.fk103('fee_mark', 'FOREIGN KEY (registration_id, season_id, organization_id) REFERENCES app.season_registration(id, season_id, organization_id) ON DELETE RESTRICT'), '1',
  '[§2.3, P42] fee_mark references the same key, on delete restrict');
select is(tests.fk103('org_stripe_account', 'FOREIGN KEY (organization_id) REFERENCES app.organization(id) ON DELETE RESTRICT'), '1', '[§2.3] org_stripe_account.organization_id references organization, on delete restrict');
select is(tests.q($$select (select count(*) from pg_constraint where conrelid = 'app.season_fee'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%REFERENCES app.adult(id)%')
                 || '/' || (select count(*) from pg_constraint where conrelid = 'app.org_stripe_account'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%REFERENCES app.adult(id)%')
                 || '/' || (select count(*) from pg_constraint where conrelid = 'app.card_payment'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%REFERENCES app.adult(id)%')
                 || '/' || (select count(*) from pg_constraint where conrelid = 'app.fee_mark'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%REFERENCES app.adult(id)%')$$), '1/1/1/2',
  '[§2.3] the adult columns are foreign keys: updated_by, connected_by, started_by, marked_by and undone_by');
select is(tests.q($$select count(*) from pg_constraint where conrelid = 'app.season_registration'::regclass and contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (id, season_id, organization_id)'$$)
          || '/' || tests.q($$select conname from pg_constraint where conrelid = 'app.season_registration'::regclass and contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (id, season_id, organization_id)'$$)
          || '/' || tests.q($$select count(*) from pg_indexes where schemaname = 'app' and tablename = 'season_registration' and indexdef like '%UNIQUE%(id, season_id, organization_id)%'$$),
  '1/season_registration_id_season_org_key/1', '[P42, §2.3] the existing key is the only unique constraint and the only unique index on (id, season_id, organization_id): 013 adds none');
select is(tests.q($$select indexdef from pg_indexes where schemaname = 'app' and indexname = 'fee_mark_one_standing'$$),
  'CREATE UNIQUE INDEX fee_mark_one_standing ON app.fee_mark USING btree (registration_id) WHERE (undone_at IS NULL)', '[FR-012, §2.3] one standing mark per registration (partial unique index)');
select is(tests.q($$select count(*) from pg_indexes where schemaname = 'app' and indexname in ('card_payment_by_registration', 'card_payment_by_season')$$), '2', '[§2.3] the two card_payment indexes exist');

-- ---------------------------------------------------------------------------------------------------------
-- 4. CHECKs, uniqueness and foreign keys by SQLSTATE (owner-side writes, each in a rolled-back block)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.ck103('', v.sql), v.expect, '[FR-007, §2.3] season_fee: ' || v.label)
  from (values
    ('99 cents is below $1.00',              tests.fee103('99'),     '23514'),
    ('100 cents ($1.00) is the lowest fee',  tests.fee103('100'),    'none'),
    ('200000 cents ($2,000.00) is the highest', tests.fee103('200000'), 'none'),
    ('200001 cents is above $2,000.00',      tests.fee103('200001'), '23514'),
    ('0 cents',                              tests.fee103('0'),      '23514'),
    ('a null amount (a cleared fee keeps its row: principal 6)', tests.fee103('null'), 'none'),
    ('version 0',                            tests.fee103('15000', '0'), '23514'),
    ('a second fee for a season that has one', format('insert into app.season_fee (season_id, organization_id, amount_cents, updated_by_adult_id) values (tests.season_id(''Chargers'', ''Reg Fall''), tests.org_id(''Chargers''), 5000, tests.uid(''hal''))'), '23505'),
    ('a season of another organization',      format('insert into app.season_fee (season_id, organization_id, amount_cents, updated_by_adult_id) values (tests.season_id(''Wimberley'', ''Reg Fall''), tests.org_id(''Chargers''), 5000, tests.uid(''hal''))'), '23503')
  ) v(label, sql, expect);

select is(tests.ck103('', v.sql), v.expect, '[FR-004, §2.3] org_stripe_account: ' || v.label)
  from (values
    ('a plain account id',                    tests.acct103('acct_abc123'), 'none'),
    ('64 letters after acct_',                tests.acct103('acct_' || repeat('a', 64)), 'none'),
    ('65 letters after acct_',                tests.acct103('acct_' || repeat('a', 65)), '23514'),
    ('nothing after acct_',                   tests.acct103('acct_'), '23514'),
    ('no acct_ prefix',                       tests.acct103('xacct_1'), '23514'),
    ('a card number is no account id',        tests.acct103('4242424242424242'), '23514'),
    ('status active',                         tests.acct103('acct_s1', 'active'), 'none'),
    ('status pending',                        tests.acct103('acct_s2', 'pending'), 'none'),
    ('status restricted',                     tests.acct103('acct_s3', 'restricted'), 'none'),
    ('status unsupported',                    tests.acct103('acct_s4', 'unsupported'), 'none'),
    ('status inactive',                       tests.acct103('acct_s5', 'inactive'), 'none'),
    ('status closed',                         tests.acct103('acct_s6', 'closed'), 'none'),
    ('an unknown status',                     tests.acct103('acct_s7', 'weird'), '23514'),
    ('the same Stripe account for two orgs',  tests.acct103('acct_testchargers'), '23505'),
    ('a second account for one org',          tests.acct103('acct_second', 'pending', 'Chargers'), '23505')
  ) v(label, sql, expect);

select is(tests.ck103('', v.sql), v.expect, '[FR-005, FR-009, §2.3] card_payment: ' || v.label)
  from (values
    ('a plain row',                           tests.card103(), 'none'),
    ('a payment intent without id',           tests.card103(p_pi => '''pi_'''), '23514'),
    ('a payment intent with no pi_ prefix',   tests.card103(p_pi => '''xpi_1'''), '23514'),
    ('amount 0',                              tests.card103(p_amount => '0'), '23514'),
    ('a negative amount',                     tests.card103(p_amount => '-5'), '23514'),
    ('currency eur (USD only, FR-001)',       tests.card103(p_currency => '''eur'''), '23514'),
    ('status requires_payment_method',        tests.card103(p_status => '''requires_payment_method'''), 'none'),
    ('status requires_confirmation',          tests.card103(p_status => '''requires_confirmation'''), 'none'),
    ('status requires_action',                tests.card103(p_status => '''requires_action'''), 'none'),
    ('status processing',                     tests.card103(p_status => '''processing'''), 'none'),
    ('status requires_capture',               tests.card103(p_status => '''requires_capture'''), 'none'),
    ('status canceled',                       tests.card103(p_status => '''canceled'''), 'none'),
    ('status succeeded (with succeeded_at)',  tests.card103(p_status => '''succeeded''', p_succeeded => 'now()'), 'none'),
    ('an unknown status',                     tests.card103(p_status => '''paid'''), '23514'),
    ('succeeded with no succeeded_at',        tests.card103(p_status => '''succeeded'''), '23514'),
    ('succeeded_at on a payment that has not succeeded', tests.card103(p_status => '''processing''', p_succeeded => 'now()'), '23514'),
    ('a negative refunded amount',            tests.card103(p_status => '''succeeded''', p_succeeded => 'now()', p_refunded => '-1'), '23514'),
    ('refunded more than the amount',         tests.card103(p_status => '''succeeded''', p_succeeded => 'now()', p_refunded => '15001'), '23514'),
    ('refunded exactly the amount',           tests.card103(p_status => '''succeeded''', p_succeeded => 'now()', p_refunded => '15000'), 'none'),
    ('a payment intent already stored (pi_testr2)', tests.card103(p_pi => '''pi_testr2'''), '23505'),
    ('an id already stored',                  tests.card103(p_id => 'tests.uid(''card:testr2'')'), '23505'),
    ('a registration of another organization (org says Chargers)', tests.card103(p_org => 'tests.org_id(''Chargers'')'), '23503'),
    ('a registration of another season (season says Chargers)', tests.card103(p_season => 'tests.season_id(''Chargers'', ''Reg Fall'')'), '23503'),
    ('a registration that does not exist',    tests.card103(p_reg => 'gen_random_uuid()'), '23503')
  ) v(label, sql, expect);

select is(tests.ck103(v.setup, v.sql), v.expect, '[FR-012, §2.3] fee_mark: ' || v.label)
  from (values
    ('cash with no note',                     '', tests.mark103(), 'none'),
    ('cheque with a note',                    '', tests.mark103('''cheque''', '''Cheque 1042'''), 'none'),
    ('method card is not a mark',             '', tests.mark103('''card'''), '23514'),
    ('method is case-sensitive',              '', tests.mark103('''Cash'''), '23514'),
    ('an empty note',                         '', tests.mark103(p_note => ''''''), '23514'),
    ('a note with a leading space',           '', tests.mark103(p_note => ''' x'''), '23514'),
    ('a note with a trailing space',          '', tests.mark103(p_note => '''x '''), '23514'),
    ('a note of 200 characters',              '', tests.mark103(p_note => quote_literal(repeat('n', 200))), 'none'),
    ('a note of 201 characters',              '', tests.mark103(p_note => quote_literal(repeat('n', 201))), '23514'),
    ('amount 0',                              '', tests.mark103(p_amount => '0'), '23514'),
    ('no amount (a mark on a season with no fee)', '', tests.mark103(p_amount => 'null'), 'none'),
    ('undone_at without undone_by',           '', tests.mark103(p_undone_at => 'now()'), '23514'),
    ('undone_by without undone_at',           '', tests.mark103(p_undone_by => 'tests.uid(''hal'')'), '23514'),
    ('an undone mark (both set)',             '', tests.mark103(p_undone_by => 'tests.uid(''hal'')', p_undone_at => 'now()'), 'none'),
    ('a second standing mark for one registration', tests.mark103(), tests.mark103('''cheque'''), '23505'),
    ('a standing mark on R5, which has one',  '', tests.mark103(p_reg => 'tests.fee_reg(''R5'')'), '23505'),
    ('a new standing mark after the first was undone', tests.mark103(p_undone_by => 'tests.uid(''hal'')', p_undone_at => 'now()'), tests.mark103(), 'none'),
    ('two undone marks of one registration',  tests.mark103(p_undone_by => 'tests.uid(''hal'')', p_undone_at => 'now()'), tests.mark103(p_undone_by => 'tests.uid(''hal'')', p_undone_at => 'now()'), 'none')
  ) v(label, setup, sql, expect);

select is(tests.ck103('', v.sql), v.expect, '[FR-006, §2.3] stripe_event: ' || v.label)
  from (values
    ('a plain applied event',                 tests.evt103(), 'none'),
    ('an id with underscores',                tests.evt103('''evt_a_b'''), 'none'),
    ('an id with no evt_ prefix',             tests.evt103('''abc'''), '23514'),
    ('an id with nothing after evt_',         tests.evt103('''evt_'''), '23514'),
    ('an id with a hyphen',                   tests.evt103('''evt_a-b'''), '23514'),
    ('an id already stored (evt_test_seed_1)', tests.evt103('''evt_test_seed_1'''), '23505'),
    ('endpoint accounts',                     tests.evt103(p_endpoint => '''accounts'''), 'none'),
    ('an unknown endpoint',                   tests.evt103(p_endpoint => '''other'''), '23514'),
    ('an empty type',                         tests.evt103(p_type => ''''''), '23514'),
    ('a type of 201 characters',              tests.evt103(p_type => quote_literal(repeat('t', 201))), '23514'),
    ('an unknown outcome',                    tests.evt103(p_outcome => '''weird'''), '23514'),
    ('ignored with no reason',                tests.evt103('''evt_ig1''', p_outcome => '''ignored'''), '23514'),
    ('applied with a reason',                 tests.evt103(p_reason => '''unhandled_type'''), '23514'),
    ('ignored: unhandled_type',               tests.evt103('''evt_ig2''', p_outcome => '''ignored''', p_reason => '''unhandled_type'''), 'none'),
    ('ignored: unknown_account',              tests.evt103('''evt_ig3''', p_outcome => '''ignored''', p_reason => '''unknown_account'''), 'none'),
    ('ignored: unknown_payment',              tests.evt103('''evt_ig4''', p_outcome => '''ignored''', p_reason => '''unknown_payment'''), 'none'),
    ('ignored: account_mismatch',             tests.evt103('''evt_ig5''', p_outcome => '''ignored''', p_reason => '''account_mismatch'''), 'none'),
    ('ignored with an unknown reason',        tests.evt103('''evt_ig6''', p_outcome => '''ignored''', p_reason => '''weird'''), '23514')
  ) v(label, sql, expect);

-- ---------------------------------------------------------------------------------------------------------
-- 5. A deleted season takes its fee with it; the audit entries stay (data-model §2.3)
-- ---------------------------------------------------------------------------------------------------------
create function tests.delsetup103() returns text language sql as $f$
  select $s$select tests.authenticate_as_adult('pia');
    select app.create_season(tests.org_id('Wimberley'), tests.uid('season:Wimberley:Del 103'), 'Del 103', 'tackle_football',
      (now() at time zone 'America/Chicago')::date + 60, (now() at time zone 'America/Chicago')::date + 150, (now() at time zone 'America/Chicago')::date + 90, null);
    select app.set_season_fee(tests.org_id('Wimberley'), tests.uid('season:Wimberley:Del 103'), null, 10000);
    select tests.become_owner() $s$ $f$;
select is(tests.rb(tests.delsetup103(), $c$tests.q($$select count(*) from app.season_fee where season_id = tests.uid('season:Wimberley:Del 103')$$)$c$), '1',
  'control: the fee of a fresh empty season exists');
select is(tests.rb(tests.delsetup103() || $$; select tests.authenticate_as_adult('pia'); select app.delete_season(tests.org_id('Wimberley'), tests.uid('season:Wimberley:Del 103'), tests.season_version('Wimberley', 'Del 103')); select tests.become_owner()$$,
                   $c$tests.q($$select count(*) from app.season_fee where season_id = tests.uid('season:Wimberley:Del 103')$$) || '/' || tests.q($$select count(*) from audit.entry where action = 'fee.amount_changed' and season_id = tests.uid('season:Wimberley:Del 103')$$)$c$), '0/1',
  '[§2.3] deleting the season deletes its fee row (cascade); the fee.amount_changed entry stays in the audit log');

-- ---------------------------------------------------------------------------------------------------------
-- 6. The two permission rows and who holds them (FR-014, §2.1, §2.5)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select concat_ws('|', key, area, needs_mfa::text, description) from app.permission where key = 'fees.read'$$),
  'fees.read|admin|true|See a season''s fee, whether Stripe is connected, and who has paid: each registration''s child name, division, status and date, and its payments.',
  '[FR-014, §2.1] fees.read: admin area, needs the second step, its description');
select is(tests.q($$select concat_ws('|', key, area, needs_mfa::text, description) from app.permission where key = 'fees.manage'$$),
  'fees.manage|admin|true|Connect the organization to Stripe, set a season''s fee, and mark fees paid by cash or cheque or undo that.',
  '[FR-014, §2.1] fees.manage: admin area, needs the second step, its description');
select is(tests.q($$select string_agg(e::text, ',' order by e) from (select e from unnest(enum_range(null::app.permission_key)) e offset 23) x$$), 'fees.read,fees.manage',
  '[§1] the two labels follow the 23 existing ones, in the order of PERMISSION_KEYS');
select is(tests.qrows($$select role_key || ':' || permission_key::text from app.role_permission where permission_key::text in ('fees.read', 'fees.manage')$$),
  tests.srt('org_admin:fees.read', 'org_admin:fees.manage'), '[FR-014, §2.5, Assumptions] only org_admin holds either key: no coach, registrar, treasurer or league admin');
select is(tests.q($$select count(*) from app.role_permission where role_key = 'org_admin'$$), '17', '[§2.5] the org admin holds seventeen permissions (the fifteen of 012 and the two fee keys)');
select is(tests.q($$select count(*) from app.role_position_permission where permission_key::text in ('fees.read', 'fees.manage')$$), '0', '[§2.2] no position grants a fee permission (admin-area keys are refused there: rule 011-1)');
select is(tests.q($$select count(*) from audit.entry where action = 'role.changed' and actor_kind = 'operator' and organization_ids is null and after ->> 'key' = 'org_admin' and after -> 'permissions' ? 'fees.manage'$$), '1',
  '[§2.5] migration 77 wrote one role.changed entry for the org admin that adds the fee keys');

-- ---------------------------------------------------------------------------------------------------------
-- 7. assert_role_definitions (data-model §2.2): fees.manage needs fees.read; fees.read needs season_setup.read (SM031 at commit)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.t103(tests.dr103('fee_a', true, 'org', '{fees.manage,season_setup.read}')), 'SM031', '[FR-014, §2.2] a role with fees.manage and no fees.read is refused (SM031)');
select is(tests.t103(tests.dr103('fee_a', true, 'org', '{fees.manage,fees.read}')), 'SM031', '[FR-014, §2.2] fees.manage and fees.read without season_setup.read is refused (SM031)');
select is(tests.t103(tests.dr103('fee_a', true, 'org', '{fees.read}')), 'SM031', '[FR-014, §2.2] fees.read alone, without season_setup.read, is refused (SM031: the fee routes check the season under RLS)');
select is(tests.t103(tests.dr103('fee_a', true, 'org', '{fees.read,season_setup.read}')), 'none', '[§2.2] control: fees.read with season_setup.read is accepted');
select is(tests.t103(tests.dr103('fee_a', true, 'org', '{fees.manage,fees.read,season_setup.read}')), 'none', '[§2.2] control: fees.manage with fees.read and season_setup.read is accepted');
select is(tests.t103(tests.dr103('fee_a', false, 'org', '{fees.read,season_setup.read}')), 'SM031', '[FR-014, 002] a role holding a fee permission must need the second step (SM031)');
select is(tests.t103(tests.dr103('fee_a', true, 'team', '{fees.read,season_setup.read}')), 'SM031', '[FR-014] a team-scoped role cannot hold an admin-area fee permission (SM031)');
select is(tests.t103($$select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable, r.head_label, r.assistant_label, r.sort_order,
                          array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key and rp.permission_key <> 'fees.read')) from app.role r where r.key = 'org_admin'$$), 'SM031',
  '[§2.2] the org admin role itself cannot lose fees.read while it keeps fees.manage');
select is(tests.t103($$select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable, r.head_label, r.assistant_label, r.sort_order,
                          array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key and rp.permission_key not in ('fees.read', 'fees.manage'))) from app.role r where r.key = 'org_admin'$$), 'none',
  '[§2.2] control: dropping both fee keys together is accepted (the pair rule holds, nothing else depends on them)');

select * from finish();
rollback;
