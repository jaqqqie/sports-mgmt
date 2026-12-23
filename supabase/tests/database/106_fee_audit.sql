-- 106_fee_audit.sql  (013 T013, tests-first; FR-007, FR-012, FR-014, Principle IV, Principle II; data-model 013 §2.4, §7 row 106; Assumptions "no notices"; "Changed after approval" 6)
-- One audit entry per money change with the payloads of §2.4: fee.amount_changed, fee.stripe_connected, fee.marked_paid, fee.mark_undone, fee.card_paid, fee.card_refunded;
-- child_id null on every fee.* entry (never on a child's Activity page); the actor display name "Stripe" for the system; the names are snapshots; no card data in any payload;
-- the narrowed audit_entry_select: an activity.read holder WITHOUT fees.read reads no fee.* entry, a fees.read holder reads the org's, a guardian none; the writer and the
-- table are closed to every app role (append-only); the action CHECK accepts the six actions and nothing else under fee.; this slice sends no notice and no push.
-- World: tests.seed_fees_world() (009 world + fee world). The seed's fee.* entries (7): amount_changed x2 (Chargers by hal, Mustangs by dana), stripe_connected x1 (hal),
-- marked_paid x1 (hal: R5, cash, "Cheque 1042"), card_paid x2 (R1, R2: system), card_refunded x1 (R1, 15000: system). Names: C1 Alpha, C2 Alpha, C3 Beta; R2 and R1 are in 3rd-4th, R5 in 5th, R3 has no division.
begin;
select plan(67);

select tests.seed_fees_world();

create function tests.n106(p_where text default 'true') returns text language sql as $f$
  select tests.q(format($q$select count(*) from audit.entry where action like 'fee.%%' and %s$q$, p_where)) $f$;
create function tests.cnt106(p_action text) returns text language sql as $f$ select tests.q(format($q$select count(*) from audit.entry where action = %L$q$, p_action)) $f$;
-- the newest entry of an action as one text; p_where narrows it (e.g. to an org)
create function tests.ent106(p_action text, p_expr text, p_where text default 'true') returns text language sql as $f$
  select tests.q(format($q$select %s from audit.entry where action = %L and %s order by id desc limit 1$q$, p_expr, p_action, p_where)) $f$;
-- the sorted key names of a jsonb column of the newest entry of an action
create function tests.keys106(p_action text, p_col text, p_where text default 'true') returns text language sql as $f$
  select tests.q(format($q$select coalesce(string_agg(k, ',' order by k), 'null') from (select * from audit.entry where action = %L and %s order by id desc limit 1) e left join lateral jsonb_object_keys(e.%I) k on true$q$, p_action, p_where, p_col)) $f$;
-- setup text: a role holding exactly p_perms, given to olga in Chargers (as 087's aud087)
create function tests.aud106(p_perms text) returns text language sql as $f$
  select format($q$select ops.define_role('aud106', 'Auditor 106', 'Auditors 106', 'Reads the activity log.', 'org'::app.role_scope, true, null, null, 60::smallint, %L::app.permission_key[]);
                   select tests.add_staff('Chargers', 'hal', 'olga', 'aud106', null, null, 'aud106')$q$, p_perms) $f$;
-- a command as p_who inside a rolled-back setup
create function tests.do106(p_who text, p_sql text) returns void language plpgsql as $f$
begin
  perform tests.become_owner();
  perform tests.act_as(p_who);
  execute p_sql;
  perform tests.become_owner();
end $f$;
create function tests.as106(p_who text, p_sql text) returns text language sql as $f$ select format('select tests.do106(%L, %L)', p_who, p_sql) $f$;
-- the SQLSTATE of an owner-side insert of a minimal audit entry of the given action, in a rolled-back block
create function tests.ck106(p_action text) returns text language sql as $f$
  select tests.rb('', format('tests.err(%L)', format('insert into audit.entry (actor_kind, action) values (''system'', %L)', p_action))) $f$;

select is(tests.n106(), '7', 'premise: the fee world wrote 7 fee.* entries (2 fee changes, 1 connection, 1 mark, 2 card payments, 1 refund), so the checks below are not vacuous');

-- ---------------------------------------------------------------------------------------------------------
-- 1. The seed's entries: one per money change, the right columns (§2.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.cnt106('fee.amount_changed') || '/' || tests.cnt106('fee.stripe_connected') || '/' || tests.cnt106('fee.marked_paid') || '/' || tests.cnt106('fee.mark_undone')
          || '/' || tests.cnt106('fee.card_paid') || '/' || tests.cnt106('fee.card_refunded'), '2/1/1/0/2/1',
  '[FR-007, FR-012, Principle IV] exactly one entry per change: 2 fee settings, 1 connection, 1 mark, 0 undos, 2 card payments, 1 refund (the repeated set of the same value and the replays wrote none)');
select is(tests.n106('child_id is not null') || '/' || tests.n106('subject_adult_id is not null') || '/' || tests.n106('guardianship_id is not null') || '/' || tests.n106('league_ids is not null'), '0/0/0/0',
  '[§2.4, "Changed after approval" 6] no fee.* entry belongs to a child, an adult subject, a guardianship or a league: never on a child''s Activity page');
select is(tests.n106('cardinality(organization_ids) = 1 and (season_id is not null or action = ''fee.stripe_connected'') and organization_ids <@ array[tests.org_id(''Chargers''), tests.org_id(''Mustangs'')]'), '7',
  '[§2.4] every fee.* entry names exactly one org (Chargers or Mustangs here) and its season, except the connection, which belongs to the org and no season');
select is(tests.ent106('fee.amount_changed', $$coalesce(before ->> 'amountCents', 'null') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'seasonName') || '/' || actor_kind || '/' || (actor_adult_id = tests.uid('hal'))::text || '/' || actor_display_name || '/' || (division_id is null)::text || '/' || (season_id = tests.season_id('Chargers', 'Reg Fall'))::text$$,
                    $$organization_ids = array[tests.org_id('Chargers')]$$), 'null/15000/Reg Fall/adult/true/Hal Hill/true/true',
  '[FR-007, §2.4] fee.amount_changed (Chargers, first set): before amountCents null, after the amount and the season name, by the admin, with no division');
select is(tests.ent106('fee.amount_changed', $$coalesce(before ->> 'amountCents', 'null') || '/' || (after ->> 'amountCents') || '/' || actor_display_name$$, $$organization_ids = array[tests.org_id('Mustangs')]$$), 'null/9000/Dana Davis',
  '[FR-007] ... and Mustangs'' fee, by dana');
select is(tests.keys106('fee.amount_changed', 'after') || '|' || tests.keys106('fee.stripe_connected', 'after') || '|' || tests.keys106('fee.stripe_connected', 'before'), 'amountCents,seasonName|orgName,stripeAccountId|null',
  '[§2.4] after keys: amountCents, seasonName (fee) / orgName, stripeAccountId (connection); the first connection has no before');
select is(tests.ent106('fee.stripe_connected', $$(before is null)::text || '/' || (after ->> 'orgName') || '/' || (after ->> 'stripeAccountId') || '/' || (actor_adult_id = tests.uid('hal'))::text || '/' || (division_id is null)::text$$),
  'true/Chargers/acct_testchargers/true/true', '[FR-004, §2.4] fee.stripe_connected: before null, after the org name and the account id');
select is(tests.ent106('fee.marked_paid', $$(before is null)::text || '/' || (after ->> 'registrationId' = tests.fee_reg('R5')::text)::text || '/' || (after ->> 'method') || '/' || (after ->> 'note') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'childFirstName')
                                          || '/' || (after ->> 'childLastName') || '/' || (after ->> 'seasonName') || '/' || (after ->> 'divisionName') || '/' || (division_id = tests.division_id('Chargers', 'Reg Fall', '5th'))::text || '/' || actor_display_name$$),
  'true/true/cash/Cheque 1042/15000/C3/Beta/Reg Fall/5th/true/Hal Hill', '[FR-012, AS-17, §2.4] fee.marked_paid: the registration, how, the note, the amount, the child''s and the division''s names as a snapshot, who');
select is(tests.keys106('fee.marked_paid', 'after'), 'amountCents,childFirstName,childLastName,divisionName,method,note,registrationId,seasonName', '[§2.4] fee.marked_paid after keys, exactly');
select is(tests.ent106('fee.card_paid', $$(before ->> 'status') || '/' || (after ->> 'paymentIntentId') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'childFirstName') || '/' || (after ->> 'childLastName') || '/' || (after ->> 'seasonName') || '/' || (after ->> 'divisionName')
                                          || '/' || (after ->> 'registrationId' = tests.fee_reg('R2')::text)::text$$, $$after ->> 'paymentIntentId' = 'pi_testr2'$$),
  'requires_payment_method/pi_testr2/15000/C1/Alpha/Reg Fall/3rd–4th/true', '[FR-005, §2.4] fee.card_paid: before {status}, after the PaymentIntent, the amount, the registration and the names');
select is(tests.keys106('fee.card_paid', 'after') || '|' || tests.keys106('fee.card_paid', 'before'), 'amountCents,childFirstName,childLastName,divisionName,paymentIntentId,registrationId,seasonName|status', '[§2.4] fee.card_paid keys, exactly');
select is(tests.ent106('fee.card_refunded', $$(before ->> 'amountRefundedCents') || '/' || (after ->> 'paymentIntentId') || '/' || (after ->> 'amountRefundedCents') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'childFirstName') || '/' || (after ->> 'registrationId' = tests.fee_reg('R1')::text)::text$$),
  '0/pi_testr1/15000/15000/C1/true', '[FR-008, §2.4] fee.card_refunded: before the amount refunded so far, after the new total, the payment amount and the names');
select is(tests.keys106('fee.card_refunded', 'after') || '|' || tests.keys106('fee.card_refunded', 'before'),
  'amountCents,amountRefundedCents,childFirstName,childLastName,divisionName,paymentIntentId,registrationId,seasonName|amountRefundedCents', '[§2.4] fee.card_refunded keys, exactly');
select is(tests.q($$select string_agg(distinct e.actor_kind || ':' || coalesce(e.actor_display_name, '~') || ':' || (e.actor_adult_id is null)::text, ',' order by e.actor_kind || ':' || coalesce(e.actor_display_name, '~') || ':' || (e.actor_adult_id is null)::text)
                      from audit.entry e where e.action in ('fee.card_paid', 'fee.card_refunded')$$), 'system:Stripe:true',
  '[§2.4] events from Stripe are written by the system: actor kind system, display name "Stripe", no adult');
select is(tests.q($$select string_agg(distinct e.actor_kind || ':' || (e.actor_adult_id is not null)::text, ',') from audit.entry e where e.action in ('fee.amount_changed', 'fee.stripe_connected', 'fee.marked_paid', 'fee.mark_undone')$$), 'adult:true',
  '[§2.4] the four admin actions are written by an adult');
select is(tests.q($$select coalesce(string_agg(distinct k, ',' order by k), 'none') from audit.entry e, jsonb_object_keys(e.after) k where e.action like 'fee.%'$$),
  'amountCents,amountRefundedCents,childFirstName,childLastName,divisionName,method,note,orgName,paymentIntentId,registrationId,seasonName,stripeAccountId',
  '[FR-002, SC-003, Principle II] every key of every fee.* payload (after): money, names, ids and the note; no card number, security code, last four digits, bank detail, birth date or contact');
select is(tests.q($$select count(*) from audit.entry e where e.action like 'fee.%' and (e.before::text ~* '[0-9]{12,}|cvc|last4|brand|iban|routing|birth|phone|email' or e.after::text ~* '[0-9]{12,}|cvc|last4|brand|iban|routing|birth|phone|email')$$), '0',
  '[SC-003] ... and no value looks like a card or bank number');
select is(tests.q($$select count(*) from audit.entry_sensitive where entry_id in (select id from audit.entry where action like 'fee.%')$$), '0', '[Principle II] no sensitive audit row is written for a fee action');

-- ---------------------------------------------------------------------------------------------------------
-- 2. The commands' entries (rolled-back blocks): marked_paid and mark_undone payloads, and one entry per change
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb(tests.as106('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'), 'cheque', 'Cheque 7')),
                   $c$tests.ent106('fee.marked_paid', $$(before is null)::text || '/' || (after ->> 'registrationId' = tests.fee_reg('R3')::text)::text || '/' || (after ->> 'method') || '/' || (after ->> 'note') || '/' || (after ->> 'amountCents') || '/' || (after ->> 'childFirstName')
                                                   || '/' || (after ->> 'childLastName') || '/' || coalesce(after ->> 'divisionName', 'null') || '/' || (division_id is null)::text$$, $$after ->> 'method' = 'cheque'$$)$c$),
  'true/true/cheque/Cheque 7/15000/C2/Alpha/null/true', '[FR-012, AS-17, §2.4] marking C2''s registration (no division yet): the payload has the child, the note and divisionName null, and the entry no division');
select is(tests.rb(tests.as106('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))),
                   $c$tests.n106('action = ''fee.marked_paid'' and (after ->> ''registrationId'')::uuid = tests.fee_reg(''R3'')') || '/' || tests.n106()$c$), '1/8', '[Principle IV] one mark, one entry (8 fee entries in all)');
select is(tests.rb(tests.as106('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))),
                   $c$tests.ent106('fee.mark_undone', $$(before ->> 'method') || '/' || (before ->> 'note') || '/' || ((before ->> 'markedAt') is not null)::text || '/' || (after ->> 'registrationId' = tests.fee_reg('R5')::text)::text || '/' || (after ->> 'childFirstName') || '/' || (after ->> 'childLastName')
                                                   || '/' || (after ->> 'seasonName') || '/' || (after ->> 'divisionName') || '/' || (division_id = tests.division_id('Chargers', 'Reg Fall', '5th'))::text || '/' || (child_id is null)::text$$)$c$),
  'cash/Cheque 1042/true/true/C3/Beta/Reg Fall/5th/true/true', '[FR-012, AS-17, §2.4] fee.mark_undone: before the method, note and time of the mark; after the registration and the names; no child_id');
select is(tests.rb(tests.as106('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))), $c$tests.keys106('fee.mark_undone', 'before') || '|' || tests.keys106('fee.mark_undone', 'after') || '|' || tests.n106('action = ''fee.mark_undone''')$c$),
  'markedAt,method,note|childFirstName,childLastName,divisionName,registrationId,seasonName|1', '[§2.4] fee.mark_undone keys, exactly, and one entry');
select is(tests.rb(tests.as106('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5'))) || '; ' || tests.as106('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R5'), 'cheque', 'Again')),
                   $c$tests.cnt106('fee.marked_paid') || '/' || tests.cnt106('fee.mark_undone')$c$), '2/1', '[§2.3, FR-012] mark, undo, mark again: three entries in order (the old mark is never rewritten)');
select is(tests.rb(tests.as106('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))), $c$tests.ent106('fee.marked_paid', $$(organization_ids = array[tests.org_id('Chargers')])::text || '/' || (season_id = tests.season_id('Chargers', 'Reg Fall'))::text || '/' || (child_id is null)::text$$)$c$), 'true/true/true',
  '[§2.4] a command entry is scoped to the org and the season, not the child');
select is(tests.rb(tests.as106('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))) || '; update app.season set name = ''Renamed 106'' where id = tests.season_id(''Chargers'', ''Reg Fall'')',
                   $c$tests.ent106('fee.marked_paid', $$(after ->> 'seasonName')$$, $$after ->> 'registrationId' = tests.fee_reg('R3')::text$$) || '/' || tests.ent106('fee.amount_changed', $$(after ->> 'seasonName')$$, $$organization_ids = array[tests.org_id('Chargers')]$$)$c$),
  'Reg Fall/Reg Fall', '[§2.4 "names are snapshots at write time"] renaming the season later changes no entry');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Who reads fee.* entries: the narrowed audit_entry_select (§2.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.q($$select count(*) from pg_policies where schemaname = 'audit' and tablename = 'entry'$$) || '/' ||
          tests.q($$select qual from pg_policies where schemaname = 'audit' and tablename = 'entry' and policyname = 'audit_entry_select'$$),
  '1/(((child_id IN ( SELECT authz.my_active_child_ids() AS my_active_child_ids)) AND (NOT ((action = ''child.details_changed''::text) AND ((((after -> ''changedFields''::text) ? ''address''::text) AND authz.address_hidden_from_me(child_id)) OR (((after -> ''changedFields''::text) ? ''school''::text) AND authz.address_hidden_from_me(child_id, true)))))) OR ((organization_ids && ARRAY( SELECT authz.my_org_ids_with(''activity.read''::app.permission_key) AS my_org_ids_with)) AND ((action !~~ ''registration%''::text) OR (organization_ids && ARRAY( SELECT authz.my_org_ids_with(''registrations.read''::app.permission_key) AS my_org_ids_with))) AND ((action !~~ ''fee.%''::text) OR (organization_ids && ARRAY( SELECT authz.my_org_ids_with(''fees.read''::app.permission_key) AS my_org_ids_with)))))',
  '[§2.4, P13] audit_entry_select is migration 63''s text plus one condition for fees (and 047''s for hidden addresses): fee.% entries need fees.read in the org; it is still the only policy on audit.entry (see patches.md §6 for how the DB lane confirms the printed form)');
select is(tests.n106('true') || '/' || tests.q_as(v.who, $$select count(*) from audit.entry where action like 'fee.%'$$), '7/' || v.expect, '[FR-012, SC-004, "Changed after approval" 6] ' || v.who || ' reads ' || v.expect || ' fee.* entries: ' || v.why)  /* n=18 */
  from (values
    ('hal',         '6', 'an admin of Chargers: the six Chargers entries (not Mustangs'' fee)'),
    ('ida',         '6', 'a co-admin of Chargers'),
    ('dana',        '1', 'the admin of Mustangs: Mustangs'' one entry (she is also a guardian of C3: no fee entry is a child''s)'),
    ('jon',         '1', 'the other admin of Mustangs: the same one entry'),
    ('luis',        '0', 'head coach'),
    ('kendra',      '0', 'assistant coach'),
    ('priya',       '0', 'registrar'),
    ('carla',       '0', 'a league admin'),
    ('pia',         '0', 'the admin of Wimberley (no fee entry there)'),
    ('alice',       '0', 'the guardian of C1 and C2: no fee entry is on a child'),
    ('bob',         '0', 'the guardian of C1'),
    ('gus',         '0', 'a removed guardian'),
    ('olga',        '0', 'an outsider'),
    ('nina',        '0', 'an auth user without a profile'),
    ('alice_revoked', '0', 'a revoked session'),
    ('evan',        '0', 'a pending invitee')
  ) v(who, expect, why);
select is(tests.q_as('alice', $$select count(*) from audit.entry where child_id = tests.child_id('C1') and action like 'fee.%'$$) || '/' || tests.q_as('hal', $$select count(*) from audit.entry where action = 'registration.created'$$),
  '0/5', '[FR-012] a child''s Activity (alice, C1) has no fee entry, while the org''s other activity is still read: hal reads the five Chargers registration.created entries (the narrowing removes only fee entries)');
select is(tests.rb(tests.aud106('{activity.read}'), $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''fee.%''') || '/' || tests.q_as('olga', 'select (count(*) > 0)::text from audit.entry where organization_ids = array[tests.org_id(''Chargers'')] and action not like ''fee.%'' and action not like ''registration%''')$c$),
  '0/true', '[FR-012, ADR 0015] a role holding activity.read WITHOUT fees.read reads none of the fee entries, while still reading the org''s other activity (the check is not vacuous)');
select is(tests.rb(tests.aud106('{activity.read,season_setup.read,registrations.read}'), $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''fee.%''') || '/' || tests.q_as('olga', 'select count(*) from audit.entry where action = ''registration.created''')$c$), '0/5',
  '[FR-012] ... and registrations.read does not open them (the registrar''s view): the 5 registration entries are read, no fee entry');
select is(tests.rb(tests.aud106('{activity.read,season_setup.read,fees.read}'), $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''fee.%''') || '/' || tests.q_as('olga', 'select count(*) from audit.entry where action = ''registration.created''')$c$), '6/0',
  '[FR-012, ADR 0015] a role holding activity.read AND fees.read reads the 6 Chargers fee entries (the gate is the permission, not a role name) and, without registrations.read, no registration entry');
select is(tests.rb(tests.aud106('{season_setup.read,fees.read}'), $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''fee.%''')$c$), '0',
  '[FR-012] fees.read alone does not open the activity log: activity.read is still needed');
select is(tests.rb(tests.aud106('{activity.read,season_setup.read,fees.read}'), $c$tests.q_as('olga', 'select count(*) from audit.entry where action like ''fee.%'' and organization_ids <> array[tests.org_id(''Chargers'')]')$c$), '0',
  '[SC-004] a fees.read holder of Chargers reads no other org''s fee entry');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Append-only, the writer closed, the action CHECK (§2.4)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.err_as(v.who, $$delete from audit.entry where action like 'fee.%'$$) || '/' || tests.err_as(v.who, $$update audit.entry set action = action where action like 'fee.%'$$) || '/' || tests.err_as(v.who, $$insert into audit.entry (actor_kind, action) values ('system', 'fee.card_paid')$$),
  '42501/42501/42501', '[Principle IV] ' || v.who || ' cannot delete, update or insert audit entries')  /* n=4 */
  from (values ('hal'), ('alice'), ('api_service'), ('anon')) v(who);
select isnt(tests.err($$update audit.entry set action = action where action like 'fee.%'$$), 'none', '[Principle IV] even the table owner cannot rewrite an entry (the forbid-mutation trigger)');
select isnt(tests.err($$delete from audit.entry where action like 'fee.%'$$), 'none', '[Principle IV] ... or delete one');
select is(tests.q($$select count(*) filter (where has_function_privilege(r.rolname, p.oid, 'EXECUTE')) || '/' || count(*) from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role'), ('api_service')) r(rolname)
                     where p.pronamespace = 'app'::regnamespace and p.proname = 'write_fee_audit'$$), '0/4', '[§2.4] app.write_fee_audit exists and no app role can execute it');
select is(tests.err_as('hal', $$select app.write_fee_audit('fee.amount_changed', 'adult', tests.uid('hal'), tests.org_id('Chargers'), tests.season_id('Chargers', 'Reg Fall'), null, null, '{}'::jsonb)$$), '42501',
  '[§2.4, Principle IV] an admin cannot write an entry himself: only the commands and the service functions do');
select is(tests.ck106(v.action), v.expect, '[§2.4] the action CHECK on audit.entry: ' || v.action || ' is ' || case v.expect when 'none' then 'accepted' else 'refused (23514)' end)  /* n=9 */
  from (values ('fee.amount_changed', 'none'), ('fee.stripe_connected', 'none'), ('fee.marked_paid', 'none'), ('fee.mark_undone', 'none'), ('fee.card_paid', 'none'), ('fee.card_refunded', 'none'),
               ('fee.bogus', '23514'), ('fee.', '23514'), ('fee.card_charged', '23514')) v(action, expect);

-- ---------------------------------------------------------------------------------------------------------
-- 5. This slice sends no notice and no push (spec Assumptions)
-- ---------------------------------------------------------------------------------------------------------
select is(tests.rb('select tests.mark(); ' || tests.as106('hal', tests.fee_sql_set('Chargers', '1', '12000')) || '; ' || tests.as106('alice', tests.fee_sql_begin('b106', 'C2', tests.fee_reg('R3'))) || '; ' || tests.as106('hal', tests.fee_sql_mark('Chargers', tests.fee_reg('R3'))) || '; ' || tests.as106('hal', tests.fee_sql_undo('Chargers', tests.fee_reg('R5')))
                   || '; ' || tests.as106('pia', tests.fee_sql_connect('Wimberley', 'acct_testwimberley')),
                   $c$tests.q('select count(*) from tests.new_notices()') || '/' || tests.q('select count(*) from tests.new_outbox()')$c$), '0/0',
  '[Assumptions] setting a fee, marking, undoing and connecting (and starting a payment) create no notice and no push row, for anyone');

select * from finish();
rollback;
